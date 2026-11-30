import crypto from 'node:crypto';
import { all, get, run, tx } from '../db';
import { config } from '../config';
import { hub } from '../hub';
import { changeBalance, type UserRow } from '../users';
import {
  crashPointX100, generateChain, hashForRound, MAX_CRASH_X100, multiplierX100At, roomSeed, timeToReachMs,
} from '../../shared/fair';
import type {
  BetStatus, BetView, HistoryItem, LiveBet, LiveTotals, Phase, RoomId, RoomSettings, RoomSnapshot, Slot,
} from '../../shared/types';

export const DEFAULT_SETTINGS: Record<RoomId, RoomSettings> = {
  main: {
    houseEdgeBps: 300, bettingMs: 7000, crashedMs: 3000, doublingMs: 6000,
    maxBet: 1000_00, maxWin: 100_000_00, botsEnabled: true, botCount: 120,
  },
  turbo: {
    houseEdgeBps: 300, bettingMs: 4500, crashedMs: 2500, doublingMs: 3000,
    maxBet: 1000_00, maxWin: 100_000_00, botsEnabled: true, botCount: 60,
  },
};

const SETTINGS_LIMITS: { [K in keyof RoomSettings]: [number, number] } = {
  houseEdgeBps: [100, 1000],
  bettingMs: [3000, 15000],
  crashedMs: [1500, 6000],
  doublingMs: [2000, 12000],
  maxBet: [100, 100_000_00],
  maxWin: [1000_00, 10_000_000_00],
  botsEnabled: [0, 1],
  botCount: [0, 300],
};

interface HumanBet {
  id: string;
  userId: number;
  userName: string;
  role: UserRow['role'];
  slot: Slot;
  amount: number;
  autoX100: number | null;
  status: BetStatus;
  cashedX100: number | null;
  payout: number;
  roundId: number | null;
  roundNumber: number | null;
}

export interface BotInfo {
  id: number;
  name: string;
  color: string;
}

interface BotBet {
  bot: BotInfo;
  amount: number;
  targetX100: number;
  cashedX100: number | null;
  payout: number;
}

interface CurrentRound {
  id: number;
  number: number;
  hash: string;
  prevHash: string;
  crashX100: number;
  houseEdgeBps: number;
  doublingMs: number;
  bettingStartedAt: number;
  bettingEndsAt: number;
  flightStartedAt: number | null;
  crashAt: number | null;
  crashedAt: number | null;
}

export class BetError extends Error {}

export class GameRoom {
  readonly id: RoomId;
  settings: RoomSettings;
  pending: Partial<RoomSettings> | null = null;
  commitment = '';
  phase: Phase = 'CRASHED';
  round!: CurrentRound;
  history: HistoryItem[] = [];
  onBetting: ((room: GameRoom) => void) | null = null;
  onCrashed: ((room: GameRoom) => void) | null = null;

  private chain: string[] = [];
  private position = 0;
  private human = new Map<string, HumanBet>();
  private queued = new Map<string, HumanBet>();
  private bots = new Map<number, BotBet>();
  private delta = new Map<string, LiveBet>();
  private tickTimer: NodeJS.Timeout | null = null;
  private phaseTimer: NodeJS.Timeout | null = null;
  private flushTimer: NodeJS.Timeout | null = null;
  private recentRequests = new Map<string, { at: number; result: unknown }>();

  constructor(id: RoomId) {
    this.id = id;
    this.settings = { ...DEFAULT_SETTINGS[id] };
  }

  // ───────────────────────── lifecycle ─────────────────────────

  init() {
    const started = Date.now();
    this.chain = generateChain(roomSeed(config.chainSeed, this.id), config.chainLength);
    this.commitment = this.chain[config.chainLength];
    const row = get<{ commitment: string; chain_position: number; settings: string }>(
      'SELECT commitment, chain_position, settings FROM rooms WHERE id = ?', this.id,
    );
    if (!row) {
      run(
        'INSERT INTO rooms (id, commitment, chain_length, chain_position, settings, updated_at) VALUES (?, ?, ?, 0, ?, ?)',
        this.id, this.commitment, config.chainLength, JSON.stringify(this.settings), Date.now(),
      );
    } else {
      if (row.commitment !== this.commitment) {
        throw new Error(
          `[${this.id}] Hash-chain commitment mismatch. CHAIN_SEED or CHAIN_LENGTH changed after the first deploy — restore the original values.`,
        );
      }
      this.position = row.chain_position;
      this.settings = { ...DEFAULT_SETTINGS[this.id], ...JSON.parse(row.settings) };
    }
    this.recover();
    this.loadHistory();
    this.loadQueued();
    console.log(`[room:${this.id}] ready at round ${this.position} (chain built in ${Date.now() - started} ms)`);
    this.flushTimer = setInterval(() => this.flushDelta(), 250);
    this.startBetting();
  }

  stop() {
    if (this.tickTimer) clearInterval(this.tickTimer);
    if (this.phaseTimer) clearTimeout(this.phaseTimer);
    if (this.flushTimer) clearInterval(this.flushTimer);
  }

  /** Void any round interrupted by a restart and refund its human bets. */
  private recover() {
    const open = all<{ id: number }>(
      "SELECT id FROM rounds WHERE room_id = ? AND status IN ('BETTING', 'FLYING')", this.id,
    );
    for (const r of open) {
      tx(() => {
        run("UPDATE rounds SET status = 'VOID', crashed_at = ? WHERE id = ?", Date.now(), r.id);
        const bets = all<{ id: string; user_id: number; amount: number }>(
          "SELECT id, user_id, amount FROM bets WHERE round_id = ? AND status = 'ACTIVE'", r.id,
        );
        for (const b of bets) {
          run("UPDATE bets SET status = 'REFUNDED', settled_at = ? WHERE id = ?", Date.now(), b.id);
          changeBalance(b.user_id, b.amount, 'REFUND', `void:${r.id}`);
        }
        if (bets.length) console.log(`[room:${this.id}] voided round ${r.id}, refunded ${bets.length} bet(s)`);
      });
    }
  }

  private loadHistory() {
    const rows = all<{ id: number; number: number; crash_x100: number; hash: string; house_edge_bps: number }>(
      "SELECT id, number, crash_x100, hash, house_edge_bps FROM rounds WHERE room_id = ? AND status = 'CRASHED' ORDER BY number DESC LIMIT 40",
      this.id,
    );
    this.history = rows.map((r) => ({
      roundId: r.id, number: r.number, crashX100: r.crash_x100, hash: r.hash, houseEdgeBps: r.house_edge_bps,
    }));
  }

  private loadQueued() {
    const rows = all<{
      id: string; user_id: number; slot: Slot; amount: number; auto_x100: number | null; role: UserRow['role']; name: string;
    }>(
      `SELECT b.id, b.user_id, b.slot, b.amount, b.auto_x100, u.role, u.name
       FROM bets b JOIN users u ON u.id = b.user_id WHERE b.room_id = ? AND b.status = 'QUEUED'`,
      this.id,
    );
    for (const r of rows) {
      this.queued.set(r.id, {
        id: r.id, userId: r.user_id, userName: r.name, role: r.role, slot: r.slot, amount: r.amount,
        autoX100: r.auto_x100, status: 'QUEUED', cashedX100: null, payout: 0, roundId: null, roundNumber: null,
      });
    }
  }

  private startBetting() {
    if (this.pending) {
      this.settings = { ...this.settings, ...this.pending };
      this.pending = null;
      run('UPDATE rooms SET settings = ?, updated_at = ? WHERE id = ?', JSON.stringify(this.settings), Date.now(), this.id);
      hub.toAll('settings:updated', { roomId: this.id, settings: this.settings, pending: null });
    }
    const number = this.position + 1;
    const hash = hashForRound(this.chain, number);
    const prevHash = this.chain[config.chainLength - number + 1];
    const houseEdgeBps = this.settings.houseEdgeBps;
    const crashX100 = crashPointX100(hash, config.publicSalt, houseEdgeBps);
    const now = Date.now();
    const bettingEndsAt = now + this.settings.bettingMs;

    let roundId = 0;
    tx(() => {
      const res = run(
        `INSERT INTO rounds (room_id, number, hash, salt, house_edge_bps, crash_x100, status, betting_started_at)
         VALUES (?, ?, ?, ?, ?, ?, 'BETTING', ?)`,
        this.id, number, hash, config.publicSalt, houseEdgeBps, crashX100, now,
      );
      roundId = Number(res.lastInsertRowid);
      run('UPDATE rooms SET chain_position = ?, updated_at = ? WHERE id = ?', number, now, this.id);
      for (const b of this.queued.values()) {
        run("UPDATE bets SET round_id = ?, round_number = ?, status = 'ACTIVE' WHERE id = ?", roundId, number, b.id);
      }
    });

    this.position = number;
    this.round = {
      id: roundId, number, hash, prevHash, crashX100, houseEdgeBps, doublingMs: this.settings.doublingMs,
      bettingStartedAt: now, bettingEndsAt, flightStartedAt: null, crashAt: null, crashedAt: null,
    };
    this.human.clear();
    this.bots.clear();
    this.delta.clear();
    for (const b of this.queued.values()) {
      b.status = 'ACTIVE';
      b.roundId = roundId;
      b.roundNumber = number;
      this.human.set(b.id, b);
    }
    this.queued.clear();
    this.phase = 'BETTING';

    hub.toRoom(this.id, 'round:betting', {
      roomId: this.id, roundId, roundNumber: number, bettingEndsAt, prevHash, houseEdgeBps,
      doublingMs: this.round.doublingMs, live: this.liveList(), totals: this.totals(),
    });
    for (const b of this.human.values()) hub.toUser(b.userId, 'bet:update', this.betView(b));

    try {
      this.onBetting?.(this);
    } catch (err) {
      console.error('bot planner failed', err);
    }
    this.phaseTimer = setTimeout(() => this.startFlight(), this.settings.bettingMs);
  }

  private startFlight() {
    const now = Date.now();
    this.phase = 'FLYING';
    this.round.flightStartedAt = now;
    this.round.crashAt = now + timeToReachMs(this.round.crashX100, this.round.doublingMs);
    run("UPDATE rounds SET status = 'FLYING', flight_started_at = ? WHERE id = ?", now, this.round.id);
    this.flushDelta();
    hub.toRoom(this.id, 'round:flying', {
      roomId: this.id, roundId: this.round.id, roundNumber: this.round.number,
      flightStartedAt: now, doublingMs: this.round.doublingMs,
    });
    this.tickTimer = setInterval(() => this.tick(), 50);
    this.tick();
  }

  private tick() {
    if (this.phase !== 'FLYING') return;
    const now = Date.now();
    if (now >= (this.round.crashAt as number)) {
      this.crash();
      return;
    }
    const cur = multiplierX100At(now - (this.round.flightStartedAt as number), this.round.doublingMs);
    for (const b of this.human.values()) {
      if (b.status !== 'ACTIVE' || b.cashedX100 !== null) continue;
      const target = this.effectiveTarget(b.amount, b.autoX100);
      if (target !== null && target <= cur) this.settleHumanWin(b, target);
    }
    for (const b of this.bots.values()) {
      if (b.cashedX100 !== null) continue;
      const target = Math.min(b.targetX100, this.maxWinCap(b.amount));
      if (target <= cur) this.settleBotWin(b, target);
    }
  }

  private crash() {
    if (this.tickTimer) clearInterval(this.tickTimer);
    this.tickTimer = null;
    const crash = this.round.crashX100;
    const now = Date.now();
    this.phase = 'CRASHED';
    this.round.crashedAt = now;

    // Targets exactly at (or below) the crash point still win.
    for (const b of this.human.values()) {
      if (b.status !== 'ACTIVE' || b.cashedX100 !== null) continue;
      const t = this.effectiveTarget(b.amount, b.autoX100);
      if (t !== null && t <= crash) this.settleHumanWin(b, t);
    }
    for (const b of this.bots.values()) {
      if (b.cashedX100 !== null) continue;
      const t = Math.min(b.targetX100, this.maxWinCap(b.amount));
      if (t <= crash) this.settleBotWin(b, t);
    }

    const losers: HumanBet[] = [];
    let humanWagered = 0;
    let humanPaid = 0;
    for (const b of this.human.values()) {
      if (b.status === 'ACTIVE' && b.cashedX100 === null) {
        b.status = 'LOST';
        losers.push(b);
      }
      if (b.status === 'WON' || b.status === 'LOST') {
        humanWagered += b.amount;
        humanPaid += b.payout;
      }
    }
    let botWagered = 0;
    let botPaid = 0;
    for (const b of this.bots.values()) {
      botWagered += b.amount;
      botPaid += b.payout;
    }

    tx(() => {
      for (const b of losers) run("UPDATE bets SET status = 'LOST', settled_at = ? WHERE id = ?", now, b.id);
      run(
        `UPDATE rounds SET status = 'CRASHED', crashed_at = ?, human_wagered = ?, human_paid = ?,
         bot_count = ?, bot_wagered = ?, bot_paid = ? WHERE id = ?`,
        now, humanWagered, humanPaid, this.bots.size, botWagered, botPaid, this.round.id,
      );
      for (const b of this.bots.values()) {
        if (b.cashedX100 !== null && (b.cashedX100 >= 1000 || b.payout >= 500_00)) {
          run(
            'INSERT INTO notable_wins (room_id, round_id, name, kind, amount, cashed_x100, payout, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
            this.id, this.round.id, b.bot.name, 'bot', b.amount, b.cashedX100, b.payout, now,
          );
        }
      }
    });

    this.history.unshift({
      roundId: this.round.id, number: this.round.number, crashX100: crash,
      hash: this.round.hash, houseEdgeBps: this.round.houseEdgeBps,
    });
    if (this.history.length > 40) this.history.length = 40;

    this.flushDelta();
    hub.toRoom(this.id, 'round:crashed', {
      roomId: this.id, roundId: this.round.id, roundNumber: this.round.number, crashX100: crash,
      hash: this.round.hash, salt: config.publicSalt, houseEdgeBps: this.round.houseEdgeBps, crashedAt: now,
      totals: this.totals(),
    });
    for (const b of losers) hub.toUser(b.userId, 'bet:update', this.betView(b));

    try {
      this.onCrashed?.(this);
    } catch (err) {
      console.error('onCrashed failed', err);
    }
    this.phaseTimer = setTimeout(() => this.startBetting(), this.settings.crashedMs);
  }

  // ───────────────────────── settlement ─────────────────────────

  private maxWinCap(amount: number): number {
    return Math.max(101, Math.min(MAX_CRASH_X100, Math.floor((this.settings.maxWin * 100) / amount)));
  }

  private effectiveTarget(amount: number, autoX100: number | null): number | null {
    const cap = this.maxWinCap(amount);
    if (autoX100 === null) return cap < MAX_CRASH_X100 ? cap : null;
    return Math.min(autoX100, cap);
  }

  private settleHumanWin(b: HumanBet, x100: number) {
    const payout = Math.floor((b.amount * x100) / 100);
    const now = Date.now();
    tx(() => {
      run("UPDATE bets SET status = 'WON', cashed_x100 = ?, payout = ?, settled_at = ? WHERE id = ?", x100, payout, now, b.id);
      changeBalance(b.userId, payout, 'WIN', b.id);
      run(
        'INSERT INTO notable_wins (room_id, round_id, name, kind, amount, cashed_x100, payout, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        this.id, this.round.id, b.userName, b.role, b.amount, x100, payout, now,
      );
      run('UPDATE users SET best_x100 = MAX(best_x100, ?) WHERE id = ?', x100, b.userId);
    });
    b.status = 'WON';
    b.cashedX100 = x100;
    b.payout = payout;
    hub.toUser(b.userId, 'bet:update', this.betView(b));
    this.pushDelta(this.humanLive(b));
    if (x100 >= 5000 || payout >= 1000_00) {
      hub.toAll('notable:win', { roomId: this.id, name: b.userName, kind: b.role, x100, payout });
    }
  }

  private settleBotWin(b: BotBet, x100: number) {
    b.cashedX100 = x100;
    b.payout = Math.floor((b.amount * x100) / 100);
    this.pushDelta(this.botLive(b));
    if (x100 >= 5000 || b.payout >= 2000_00) {
      hub.toAll('notable:win', { roomId: this.id, name: b.bot.name, kind: 'bot', x100, payout: b.payout });
    }
  }

  // ───────────────────────── player actions ─────────────────────────

  private dedupe<T>(userId: number, reqId: unknown, fn: () => T): T {
    if (typeof reqId !== 'string' || reqId.length > 64) return fn();
    const key = `${userId}:${reqId}`;
    const hit = this.recentRequests.get(key);
    if (hit) return hit.result as T;
    const result = fn();
    this.recentRequests.set(key, { at: Date.now(), result });
    if (this.recentRequests.size > 500) {
      const cutoff = Date.now() - 60_000;
      for (const [k, v] of this.recentRequests) if (v.at < cutoff) this.recentRequests.delete(k);
    }
    return result;
  }

  placeBet(user: UserRow, input: { slot: unknown; amount: unknown; autoX100: unknown; reqId?: unknown }): BetView {
    return this.dedupe(user.id, input.reqId, () => {
      const slot = input.slot;
      if (slot !== 'A' && slot !== 'B') throw new BetError('Invalid slot');
      const amount = Number(input.amount);
      if (!Number.isInteger(amount) || amount < config.minBet) throw new BetError('Minimum bet is 1.00');
      if (amount > this.settings.maxBet) throw new BetError(`Maximum bet is ${(this.settings.maxBet / 100).toLocaleString()}`);
      let autoX100: number | null = null;
      if (input.autoX100 !== null && input.autoX100 !== undefined && input.autoX100 !== '') {
        autoX100 = Number(input.autoX100);
        if (!Number.isInteger(autoX100) || autoX100 < 101 || autoX100 > MAX_CRASH_X100) {
          throw new BetError('Auto cash-out must be between 1.01x and 10,000x');
        }
      }
      for (const b of this.human.values()) {
        if (b.userId === user.id && b.slot === slot && b.status === 'ACTIVE' && b.cashedX100 === null) {
          throw new BetError('This panel already has a bet');
        }
      }
      for (const b of this.queued.values()) {
        if (b.userId === user.id && b.slot === slot) throw new BetError('This panel already has a bet for the next round');
      }

      const now = Date.now();
      const id = crypto.randomUUID();
      const forCurrent = this.phase === 'BETTING';
      const bet: HumanBet = {
        id, userId: user.id, userName: user.name, role: user.role, slot, amount, autoX100,
        status: forCurrent ? 'ACTIVE' : 'QUEUED', cashedX100: null, payout: 0,
        roundId: forCurrent ? this.round.id : null, roundNumber: forCurrent ? this.round.number : null,
      };
      tx(() => {
        changeBalance(user.id, -amount, 'BET', id);
        run(
          `INSERT INTO bets (id, room_id, round_id, round_number, user_id, slot, amount, auto_x100, status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          id, this.id, bet.roundId, bet.roundNumber, user.id, slot, amount, autoX100, bet.status, now,
        );
      });
      if (forCurrent) {
        this.human.set(id, bet);
        this.pushDelta(this.humanLive(bet));
      } else {
        this.queued.set(id, bet);
      }
      const view = this.betView(bet);
      hub.toUser(user.id, 'bet:update', view);
      return view;
    });
  }

  cancelBet(user: UserRow, slot: unknown): BetView {
    let target: HumanBet | undefined;
    for (const b of this.queued.values()) if (b.userId === user.id && b.slot === slot) target = b;
    if (!target && this.phase === 'BETTING') {
      for (const b of this.human.values()) {
        if (b.userId === user.id && b.slot === slot && b.status === 'ACTIVE') target = b;
      }
    }
    if (!target) throw new BetError('Nothing to cancel');
    const bet = target;
    tx(() => {
      run("UPDATE bets SET status = 'CANCELLED', settled_at = ? WHERE id = ?", Date.now(), bet.id);
      changeBalance(user.id, bet.amount, 'REFUND', `cancel:${bet.id}`);
    });
    bet.status = 'CANCELLED';
    if (this.queued.has(bet.id)) this.queued.delete(bet.id);
    else {
      this.human.delete(bet.id);
      this.pushDelta({ ...this.humanLive(bet), removed: true });
    }
    const view = this.betView(bet);
    hub.toUser(user.id, 'bet:update', view);
    return view;
  }

  cashout(user: UserRow, slot: unknown): BetView {
    if (this.phase !== 'FLYING') throw new BetError('Round is not in flight');
    let bet: HumanBet | undefined;
    for (const b of this.human.values()) {
      if (b.userId === user.id && b.slot === slot && b.status === 'ACTIVE' && b.cashedX100 === null) bet = b;
    }
    if (!bet) throw new BetError('No active bet in this panel');
    const now = Date.now();
    if (now >= (this.round.crashAt as number)) throw new BetError('Too late — it flew away!');
    const cur = multiplierX100At(now - (this.round.flightStartedAt as number), this.round.doublingMs);
    const x100 = Math.min(cur, this.maxWinCap(bet.amount));
    this.settleHumanWin(bet, x100);
    return this.betView(bet);
  }

  /** Used by the bot manager during the betting phase. */
  addBotBet(bot: BotInfo, amount: number, targetX100: number) {
    if (this.phase !== 'BETTING' || this.bots.has(bot.id)) return;
    const b: BotBet = { bot, amount, targetX100: Math.max(101, targetX100), cashedX100: null, payout: 0 };
    this.bots.set(bot.id, b);
    this.pushDelta(this.botLive(b));
  }

  setSettings(user: UserRow, patch: Record<string, unknown>) {
    const next: Partial<RoomSettings> = { ...(this.pending || {}) };
    for (const [key, raw] of Object.entries(patch)) {
      if (!(key in SETTINGS_LIMITS)) continue;
      const k = key as keyof RoomSettings;
      const [min, max] = SETTINGS_LIMITS[k];
      if (k === 'botsEnabled') {
        (next as Record<string, unknown>)[k] = Boolean(raw);
      } else {
        const v = Math.round(Number(raw));
        if (!Number.isFinite(v) || v < min || v > max) throw new BetError(`${k} must be between ${min} and ${max}`);
        (next as Record<string, unknown>)[k] = v;
      }
      run(
        'INSERT INTO settings_audit (room_id, user_id, field, old_value, new_value, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        this.id, user.id, k, String(this.settings[k]), String((next as Record<string, unknown>)[k]), Date.now(),
      );
    }
    this.pending = next;
    hub.toAll('settings:updated', { roomId: this.id, settings: this.settings, pending: this.pending });
    return { settings: this.settings, pending: this.pending };
  }

  // ───────────────────────── views ─────────────────────────

  private betView(b: HumanBet): BetView {
    return {
      id: b.id, roomId: this.id, slot: b.slot, amount: b.amount, autoX100: b.autoX100, status: b.status,
      cashedX100: b.cashedX100, payout: b.payout, roundNumber: b.roundNumber,
    };
  }

  private humanLive(b: HumanBet): LiveBet {
    return {
      key: `h:${b.id}`, name: b.userName, kind: b.role, color: b.role === 'client' ? '#ffd166' : '#7af0c8',
      amount: b.amount, cashedX100: b.cashedX100, payout: b.payout,
    };
  }

  private botLive(b: BotBet): LiveBet {
    return {
      key: `b:${b.bot.id}`, name: b.bot.name, kind: 'bot', color: b.bot.color,
      amount: b.amount, cashedX100: b.cashedX100, payout: b.payout,
    };
  }

  private pushDelta(item: LiveBet) {
    this.delta.set(item.key, item);
  }

  private flushDelta() {
    if (!this.delta.size) return;
    const items = [...this.delta.values()];
    this.delta.clear();
    hub.toRoom(this.id, 'bets:delta', { roomId: this.id, roundId: this.round?.id, items, totals: this.totals() });
  }

  liveList(): LiveBet[] {
    const list: LiveBet[] = [];
    for (const b of this.human.values()) if (b.status !== 'CANCELLED') list.push(this.humanLive(b));
    for (const b of this.bots.values()) list.push(this.botLive(b));
    return list;
  }

  totals(): LiveTotals {
    let players = 0;
    let totalBet = 0;
    let activeAmount = 0;
    let cashedCount = 0;
    for (const b of this.human.values()) {
      if (b.status === 'CANCELLED') continue;
      players++;
      totalBet += b.amount;
      if (b.cashedX100 === null && b.status === 'ACTIVE') activeAmount += b.amount;
      else if (b.cashedX100 !== null) cashedCount++;
    }
    for (const b of this.bots.values()) {
      players++;
      totalBet += b.amount;
      if (b.cashedX100 === null) activeAmount += b.amount;
      else cashedCount++;
    }
    if (this.phase === 'CRASHED') activeAmount = 0;
    return { players, totalBet, activeAmount, cashedCount };
  }

  snapshot(userId: number): RoomSnapshot {
    const mine: BetView[] = [];
    for (const b of this.human.values()) if (b.userId === userId && b.status !== 'CANCELLED') mine.push(this.betView(b));
    for (const b of this.queued.values()) if (b.userId === userId) mine.push(this.betView(b));
    return {
      roomId: this.id,
      phase: this.phase,
      roundId: this.round.id,
      roundNumber: this.round.number,
      bettingEndsAt: this.round.bettingEndsAt,
      flightStartedAt: this.round.flightStartedAt,
      crashedX100: this.phase === 'CRASHED' ? this.round.crashX100 : null,
      crashedAt: this.round.crashedAt,
      doublingMs: this.round.doublingMs,
      prevHash: this.round.prevHash,
      houseEdgeBps: this.round.houseEdgeBps,
      salt: config.publicSalt,
      commitment: this.commitment,
      history: this.history.slice(0, 30),
      live: this.liveList(),
      totals: this.totals(),
      myBets: mine,
      settings: this.settings,
      pendingSettings: this.pending,
    };
  }
}
