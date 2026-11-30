import { all, get, run } from './db';
import { config } from './config';
import { giftPeriod, zonedToUtc } from './features';
import { userByRole } from './users';
import type { ChangelogEntry } from '../shared/types';

function startOfTodayInTz(): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone: config.clientTz, year: 'numeric', month: '2-digit', day: '2-digit' })
      .formatToParts(new Date())
      .map((p) => [p.type, p.value]),
  );
  return zonedToUtc(+parts.year, +parts.month, +parts.day, 0, 0, config.clientTz);
}

interface Agg {
  rounds: number;
  wagered: number;
  paid: number;
  humanWagered: number;
  botBets: number;
}

function aggregate(roomId: string | null, since: number): Agg {
  const row = get<Agg>(
    `SELECT COUNT(*) AS rounds,
            COALESCE(SUM(human_wagered + bot_wagered), 0) AS wagered,
            COALESCE(SUM(human_paid + bot_paid), 0) AS paid,
            COALESCE(SUM(human_wagered), 0) AS humanWagered,
            COALESCE(SUM(bot_count), 0) AS botBets
     FROM rounds WHERE status = 'CRASHED' AND crashed_at >= ? ${roomId ? 'AND room_id = ?' : ''}`,
    ...(roomId ? [since, roomId] : [since]),
  )!;
  return row;
}

/** Operator dashboard data ("Your Casino"). */
export function casinoStats(roomId: string) {
  const today = aggregate(roomId, startOfTodayInTz());
  const total = aggregate(roomId, 0);
  const now = Date.now();
  const hourMs = 3600_000;
  const from = Math.floor(now / hourMs) * hourMs - 23 * hourMs;

  const hourlyRows = all<{ h: number; ggr: number; rounds: number }>(
    `SELECT (crashed_at / ${hourMs}) AS h, SUM(human_wagered + bot_wagered - human_paid - bot_paid) AS ggr, COUNT(*) AS rounds
     FROM rounds WHERE status = 'CRASHED' AND room_id = ? AND crashed_at >= ? GROUP BY h ORDER BY h`,
    roomId, from,
  );
  const byHour = new Map(hourlyRows.map((r) => [r.h, r]));
  const hourly = Array.from({ length: 24 }, (_, i) => {
    const h = from / hourMs + i;
    return { t: h * hourMs, ggr: byHour.get(h)?.ggr ?? 0, rounds: byHour.get(h)?.rounds ?? 0 };
  });

  // RTP convergence: cumulative paid / wagered sampled across the room's history.
  const rows = all<{ w: number; p: number; edge: number }>(
    `SELECT human_wagered + bot_wagered AS w, human_paid + bot_paid AS p, house_edge_bps AS edge
     FROM rounds WHERE status = 'CRASHED' AND room_id = ? ORDER BY id DESC LIMIT 20000`,
    roomId,
  ).reverse();
  const rtp: { i: number; actual: number; target: number }[] = [];
  let cw = 0;
  let cp = 0;
  const step = Math.max(1, Math.floor(rows.length / 60));
  rows.forEach((r, i) => {
    cw += r.w;
    cp += r.p;
    if ((i + 1) % step === 0 || i === rows.length - 1) {
      rtp.push({ i: i + 1, actual: cw ? cp / cw : 0, target: 1 - r.edge / 10000 });
    }
  });

  const buckets: [number, number, string][] = [
    [100, 120, '1–1.2x'], [120, 150, '1.2–1.5x'], [150, 200, '1.5–2x'], [200, 300, '2–3x'], [300, 500, '3–5x'],
    [500, 1000, '5–10x'], [1000, 2000, '10–20x'], [2000, 5000, '20–50x'], [5000, 10000, '50–100x'], [10000, Infinity, '100x+'],
  ];
  const crashes = all<{ c: number }>(
    "SELECT crash_x100 AS c FROM rounds WHERE status = 'CRASHED' AND room_id = ? ORDER BY id DESC LIMIT 2000", roomId,
  );
  const distribution = buckets.map(([lo, hi, label]) => ({ label, count: crashes.filter((r) => r.c >= lo && r.c < hi).length }));

  const biggest = all(
    `SELECT name, kind, amount, cashed_x100 AS x100, payout, created_at AS at FROM notable_wins
     WHERE room_id = ? ORDER BY payout DESC LIMIT 8`, roomId,
  );
  const highest = all(
    `SELECT name, kind, amount, cashed_x100 AS x100, payout, created_at AS at FROM notable_wins
     WHERE room_id = ? ORDER BY cashed_x100 DESC LIMIT 8`, roomId,
  );
  const audit = all(
    `SELECT a.field, a.old_value AS oldValue, a.new_value AS newValue, a.created_at AS at, u.name
     FROM settings_audit a JOIN users u ON u.id = a.user_id WHERE a.room_id = ? ORDER BY a.id DESC LIMIT 10`, roomId,
  );
  return { roomId, today, total, hourly, rtp, distribution, biggest, highest, audit };
}

/** Black Friday → Cyber Monday Cup. */
export function cupStandings() {
  const { start, end } = giftPeriod();
  const highest = all(
    `SELECT name, kind, MAX(cashed_x100) AS x100, payout, room_id AS roomId FROM notable_wins
     WHERE created_at BETWEEN ? AND ? GROUP BY name ORDER BY x100 DESC LIMIT 10`, start, end,
  );
  const biggest = all(
    `SELECT name, kind, MAX(payout) AS payout, cashed_x100 AS x100, room_id AS roomId FROM notable_wins
     WHERE created_at BETWEEN ? AND ? GROUP BY name ORDER BY payout DESC LIMIT 10`, start, end,
  );
  const rounds = all(
    `SELECT u.name, u.role AS kind, COUNT(*) AS rounds FROM bets b JOIN users u ON u.id = b.user_id
     WHERE b.created_at BETWEEN ? AND ? AND b.status IN ('WON','LOST') GROUP BY u.id ORDER BY rounds DESC`, start, end,
  );
  return { start, end, highest, biggest, rounds };
}

export function playerStats(userId: number, since = 0) {
  return get<{ bets: number; wagered: number; won: number; paid: number; bestX100: number; biggest: number }>(
    `SELECT COUNT(*) AS bets, COALESCE(SUM(amount), 0) AS wagered,
            COALESCE(SUM(CASE WHEN status = 'WON' THEN 1 ELSE 0 END), 0) AS won,
            COALESCE(SUM(payout), 0) AS paid, COALESCE(MAX(cashed_x100), 0) AS bestX100, COALESCE(MAX(payout), 0) AS biggest
     FROM bets WHERE user_id = ? AND status IN ('WON','LOST') AND created_at >= ?`, userId, since,
  )!;
}

/** "Since your last visit" — shown when Cory comes back after 30+ minutes. */
export function welcomeSummary(userId: number, since: number, includeCasino: boolean) {
  const agg = aggregate(null, since);
  const biggest = get(
    `SELECT name, kind, cashed_x100 AS x100, payout FROM notable_wins WHERE created_at >= ? ORDER BY payout DESC LIMIT 1`, since,
  );
  const highest = get(
    `SELECT name, kind, cashed_x100 AS x100, payout FROM notable_wins WHERE created_at >= ? ORDER BY cashed_x100 DESC LIMIT 1`, since,
  );
  const updates = all<{ title: string }>('SELECT title FROM changelog WHERE created_at >= ? ORDER BY id DESC LIMIT 5', since);
  return {
    since, rounds: agg.rounds, botBets: agg.botBets,
    ggr: includeCasino ? agg.wagered - agg.paid : null,
    biggest: biggest ?? null, highest: highest ?? null, updates: updates.map((u) => u.title),
  };
}

export function weekendReport() {
  const { start, end } = giftPeriod();
  const client = userByRole('client');
  const me = playerStats(client.id, start);
  const casino = aggregate(null, start);
  const cup = cupStandings();
  const changelog = all<{ version: string; title: string; created_at: number }>(
    'SELECT version, title, created_at FROM changelog WHERE created_at >= ? ORDER BY id', start - 86400_000,
  );
  const chat = get<{ n: number }>('SELECT COUNT(*) AS n FROM chat_messages WHERE created_at >= ?', start - 86400_000)!.n;
  const best = get<{ best_x100: number }>('SELECT best_x100 FROM users WHERE id = ?', client.id)!.best_x100;
  return {
    period: { start, end }, generatedAt: Date.now(), isFinal: Date.now() > end,
    player: { ...me, allTimeBestX100: best, name: client.name },
    casino: { ...casino, ggr: casino.wagered - casino.paid, rtp: casino.wagered ? casino.paid / casino.wagered : 0 },
    cup, changelog, chatMessages: chat,
  };
}

export function recentBets(userId: number, limit = 30) {
  return all(
    `SELECT id, room_id AS roomId, round_number AS roundNumber, slot, amount, auto_x100 AS autoX100,
            cashed_x100 AS cashedX100, payout, status, created_at AS createdAt
     FROM bets WHERE user_id = ? AND status IN ('WON','LOST','REFUNDED') ORDER BY created_at DESC LIMIT ?`,
    userId, limit,
  );
}

export function roundDetails(id: number) {
  return get(
    `SELECT id, room_id AS roomId, number, hash, salt, house_edge_bps AS houseEdgeBps, crash_x100 AS crashX100,
            crashed_at AS crashedAt FROM rounds WHERE id = ? AND status = 'CRASHED'`, id,
  );
}

// ───────────────────────── changelog ─────────────────────────

export function changelogFor(userId: number): ChangelogEntry[] {
  return all<{ id: number; version: string; title: string; body: string; created_at: number; seen: number }>(
    `SELECT c.id, c.version, c.title, c.body, c.created_at, (s.user_id IS NOT NULL) AS seen
     FROM changelog c LEFT JOIN changelog_seen s ON s.changelog_id = c.id AND s.user_id = ? ORDER BY c.id DESC`,
    userId,
  ).map((r) => ({ id: r.id, version: r.version, title: r.title, body: r.body, createdAt: r.created_at, seen: !!r.seen }));
}

export function addChangelog(title: string, body: string) {
  const count = get<{ n: number }>('SELECT COUNT(*) AS n FROM changelog')!.n;
  const version = `1.${Math.floor(count / 10)}.${count % 10}`;
  const res = run('INSERT INTO changelog (version, title, body, created_at) VALUES (?, ?, ?, ?)', version, title, body, Date.now());
  return { id: Number(res.lastInsertRowid), version, title, body, createdAt: Date.now(), seen: false };
}

export function markChangelogSeen(userId: number, ids: number[]) {
  for (const id of ids) run('INSERT OR IGNORE INTO changelog_seen (user_id, changelog_id) VALUES (?, ?)', userId, id);
}
