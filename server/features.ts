import { all, get, run } from './db';
import { config } from './config';
import { hub } from './hub';
import type { FeaturesState, GiftBoxState, Role } from '../shared/types';

type BoxKey = GiftBoxState['key'];

interface BoxDef {
  key: BoxKey;
  dayOffset: number;
  hour: number;
  title: string;
  day: string;
  contents: GiftBoxState['contents'];
}

export const BOXES: BoxDef[] = [
  {
    key: 'fri', dayOffset: 0, hour: 0, day: 'Black Friday', title: 'The Launch',
    contents: [
      { flag: 'game', title: 'Your crash game', text: 'Classic room, live bots, provably fair rounds.', link: '#/play' },
      { flag: 'studio', title: 'Character Studio', text: 'Design your own mascot and brand.', link: '#/studio' },
      { flag: 'themeBlackFriday', title: 'Black Friday theme', text: 'Black, gold and doorbuster red.', link: '#/theme' },
      { flag: 'cup', title: 'Black Friday → Cyber Monday Cup', text: 'Beat the bots on the weekend leaderboard.', link: '#/cup' },
    ],
  },
  {
    key: 'sat', dayOffset: 1, hour: 9, day: 'Saturday', title: 'Your Casino',
    contents: [
      { flag: 'casino', title: 'Operator dashboard', text: 'Live revenue, RTP, house edge controls and a risk meter.', link: '#/casino' },
    ],
  },
  {
    key: 'sun', dayOffset: 2, hour: 9, day: 'Sunday', title: 'Under the Hood',
    contents: [
      { flag: 'turbo', title: 'Turbo room', text: 'Twice the speed, its own hash chain.', link: '#/turbo' },
      { flag: 'xray', title: 'X-ray mode', text: 'See the engine work in real time (press X).', link: '#/xray' },
    ],
  },
  {
    key: 'mon', dayOffset: 3, hour: 9, day: 'Cyber Monday', title: 'The Finale',
    contents: [
      { flag: 'themeCyber', title: 'Cyber Monday theme', text: 'Neon everything.', link: '#/theme' },
      { flag: 'report', title: 'Weekend report', text: 'Your stats, your casino, the final Cup standings.', link: '#/report' },
      { flag: 'thankyou', title: 'A little thank-you', text: 'One last surprise.', link: '#/thanks' },
    ],
  },
];

/** Converts a wall-clock time in a time zone to a UTC epoch (handles DST). */
export function zonedToUtc(y: number, m: number, d: number, h: number, min: number, tz: string): number {
  const guess = Date.UTC(y, m - 1, d, h, min);
  const offset = (t: number) => {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    }).formatToParts(new Date(t));
    const p = Object.fromEntries(parts.map((x) => [x.type, x.value]));
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - t;
  };
  let t = guess - offset(guess);
  t = guess - offset(t);
  return t;
}

export function giftPeriod() {
  const [y, m, d] = config.giftStartDate.split('-').map(Number);
  const start = zonedToUtc(y, m, d, 0, 0, config.clientTz);
  const end = zonedToUtc(y, m, d + 3, 23, 59, config.clientTz) + 59_999;
  return { start, end };
}

export function seedGiftBoxes() {
  const [y, m, d] = config.giftStartDate.split('-').map(Number);
  for (const box of BOXES) {
    const unlockAt = zonedToUtc(y, m, d + box.dayOffset, box.hour, 0, config.clientTz);
    run(
      `INSERT INTO gift_boxes (key, unlock_at) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET unlock_at = excluded.unlock_at`,
      box.key, unlockAt,
    );
  }
}

interface BoxRow {
  key: BoxKey;
  unlock_at: number;
  opened_at: number | null;
  force_state: 'auto' | 'open' | 'locked';
}

function boxRows(): Map<string, BoxRow> {
  return new Map(all<BoxRow>('SELECT * FROM gift_boxes').map((r) => [r.key, r]));
}

function isUnlocked(r: BoxRow, now = Date.now()) {
  if (r.force_state === 'open') return true;
  if (r.force_state === 'locked') return false;
  return now >= r.unlock_at;
}

export function featuresFor(role: Role): FeaturesState {
  const rows = boxRows();
  const now = Date.now();
  const flags = new Set<string>(['chat']);
  const boxes: GiftBoxState[] = BOXES.map((def) => {
    const r = rows.get(def.key)!;
    const unlocked = isUnlocked(r, now);
    const opened = unlocked && r.opened_at !== null;
    if (role === 'developer' || opened) def.contents.forEach((c) => flags.add(c.flag));
    return {
      key: def.key, title: def.title, day: def.day, unlockAt: r.unlock_at, unlocked, opened, contents: def.contents,
    };
  });
  return { boxes, flags: [...flags] };
}

export function hasFeature(role: Role, flag: string) {
  return featuresFor(role).flags.includes(flag);
}

export function openBox(key: string): BoxDef {
  const def = BOXES.find((b) => b.key === key);
  const r = get<BoxRow>('SELECT * FROM gift_boxes WHERE key = ?', key);
  if (!def || !r) throw new Error('Unknown gift box');
  if (!isUnlocked(r)) throw new Error('This box is still locked');
  if (!r.opened_at) run('UPDATE gift_boxes SET opened_at = ? WHERE key = ?', Date.now(), key);
  pushFeatures();
  return def;
}

export function setBoxState(key: string, state: string) {
  if (!['auto', 'open', 'locked'].includes(state)) throw new Error('Invalid state');
  run('UPDATE gift_boxes SET force_state = ? WHERE key = ?', state, key);
  pushFeatures();
}

export function resetBoxes() {
  run('UPDATE gift_boxes SET opened_at = NULL');
  pushFeatures();
}

export function pushFeatures() {
  for (const role of ['client', 'developer'] as const) {
    const u = get<{ id: number }>('SELECT id FROM users WHERE role = ?', role);
    if (u) hub.toUser(u.id, 'features:update', featuresFor(role));
  }
}

/** Push an update the moment a scheduled box unlocks. */
export function watchUnlocks() {
  let last = JSON.stringify(featuresFor('client').boxes.map((b) => b.unlocked));
  setInterval(() => {
    const cur = JSON.stringify(featuresFor('client').boxes.map((b) => b.unlocked));
    if (cur !== last) {
      last = cur;
      pushFeatures();
    }
  }, 10_000);
}
