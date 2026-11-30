import crypto from 'node:crypto';
import { all, get, run, tx } from './db';
import { config } from './config';
import { hub } from './hub';
import type { Role } from '../shared/types';

export interface UserRow {
  id: number;
  role: Role;
  name: string;
  balance: number;
  best_x100: number;
  created_at: number;
  last_seen_at: number | null;
  last_welcome_at: number | null;
}

const SESSION_MS = 180 * 24 * 3600 * 1000;

export function seedUsers() {
  tx(() => {
    for (const [role, name] of [['client', config.clientName], ['developer', config.devName]] as const) {
      const existing = get<UserRow>('SELECT * FROM users WHERE role = ?', role);
      if (!existing) {
        run('INSERT INTO users (role, name, balance, created_at) VALUES (?, ?, 0, ?)', role, name, Date.now());
        const u = get<UserRow>('SELECT * FROM users WHERE role = ?', role)!;
        changeBalance(u.id, config.startingBalance, 'REFILL', 'initial');
      } else if (existing.name !== name) {
        run('UPDATE users SET name = ? WHERE id = ?', name, existing.id);
      }
    }
  });
}

export function userById(id: number) {
  return get<UserRow>('SELECT * FROM users WHERE id = ?', id);
}
export function userByRole(role: Role) {
  return get<UserRow>('SELECT * FROM users WHERE role = ?', role)!;
}
export function otherUser(user: UserRow) {
  return userByRole(user.role === 'client' ? 'developer' : 'client');
}

export function roleForKey(key: string): Role | null {
  const eq = (a: string, b: string) =>
    a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
  if (eq(key, config.clientAccessKey)) return 'client';
  if (eq(key, config.devAccessKey)) return 'developer';
  return null;
}

export function createSession(userId: number, userAgent: string | undefined): string {
  const id = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  run(
    'INSERT INTO sessions (id, user_id, user_agent, created_at, last_seen_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)',
    id, userId, (userAgent || '').slice(0, 200), now, now, now + SESSION_MS,
  );
  return id;
}

export function userForSession(sid: string | undefined): UserRow | null {
  if (!sid || !/^[a-f0-9]{64}$/.test(sid)) return null;
  const s = get<{ user_id: number; expires_at: number; last_seen_at: number }>(
    'SELECT user_id, expires_at, last_seen_at FROM sessions WHERE id = ?', sid,
  );
  if (!s || s.expires_at < Date.now()) return null;
  if (Date.now() - s.last_seen_at > 60_000) {
    run('UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE id = ?', Date.now(), Date.now() + SESSION_MS, sid);
  }
  return userById(s.user_id) ?? null;
}

/** Every balance change goes through here and writes a ledger row in the same transaction. */
export function changeBalance(userId: number, amount: number, type: string, ref: string): number {
  return tx(() => {
    const u = get<{ balance: number }>('SELECT balance FROM users WHERE id = ?', userId);
    if (!u) throw new Error('User not found');
    const next = u.balance + amount;
    if (next < 0) throw new Error('Insufficient balance');
    run('UPDATE users SET balance = ? WHERE id = ?', next, userId);
    run(
      'INSERT INTO ledger (user_id, type, amount, balance_after, ref, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      userId, type, amount, next, ref, Date.now(),
    );
    queueMicrotask(() => hub.toUser(userId, 'wallet:balance', { balance: next }));
    return next;
  });
}

export function getBalance(userId: number): number {
  return get<{ balance: number }>('SELECT balance FROM users WHERE id = ?', userId)?.balance ?? 0;
}

export function getPrefs(userId: number): Record<string, unknown> {
  const row = get<{ data: string }>('SELECT data FROM preferences WHERE user_id = ?', userId);
  try {
    return row ? JSON.parse(row.data) : {};
  } catch {
    return {};
  }
}

export function mergePrefs(userId: number, patch: Record<string, unknown>) {
  const next = { ...getPrefs(userId), ...patch };
  const json = JSON.stringify(next);
  if (json.length > 50_000) throw new Error('Preferences too large');
  run(
    `INSERT INTO preferences (user_id, data, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`,
    userId, json, Date.now(),
  );
  return next;
}

export function touchLastSeen(userId: number) {
  run('UPDATE users SET last_seen_at = ? WHERE id = ?', Date.now(), userId);
}

export function allUsers() {
  return all<UserRow>('SELECT * FROM users');
}
