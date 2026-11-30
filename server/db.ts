import './env';
import { DatabaseSync, type StatementSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

const DATA_DIR = path.resolve(process.env.DATA_DIR || './data');
fs.mkdirSync(DATA_DIR, { recursive: true });

export const DB_PATH = path.join(DATA_DIR, 'liftoff.db');
export const db = new DatabaseSync(DB_PATH);

db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
PRAGMA busy_timeout = 5000;

CREATE TABLE IF NOT EXISTS app_config (key TEXT PRIMARY KEY, value TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  role TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  balance INTEGER NOT NULL DEFAULT 0,
  best_x100 INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER,
  last_welcome_at INTEGER
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  user_agent TEXT,
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS ledger (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL,
  type TEXT NOT NULL,
  amount INTEGER NOT NULL,
  balance_after INTEGER NOT NULL,
  ref TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ledger_user ON ledger(user_id, created_at);

CREATE TABLE IF NOT EXISTS preferences (
  user_id INTEGER PRIMARY KEY,
  data TEXT NOT NULL DEFAULT '{}',
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS rooms (
  id TEXT PRIMARY KEY,
  commitment TEXT NOT NULL,
  chain_length INTEGER NOT NULL,
  chain_position INTEGER NOT NULL DEFAULT 0,
  settings TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS rounds (
  id INTEGER PRIMARY KEY,
  room_id TEXT NOT NULL,
  number INTEGER NOT NULL,
  hash TEXT NOT NULL,
  salt TEXT NOT NULL,
  house_edge_bps INTEGER NOT NULL,
  crash_x100 INTEGER NOT NULL,
  status TEXT NOT NULL,
  betting_started_at INTEGER NOT NULL,
  flight_started_at INTEGER,
  crashed_at INTEGER,
  human_wagered INTEGER NOT NULL DEFAULT 0,
  human_paid INTEGER NOT NULL DEFAULT 0,
  bot_count INTEGER NOT NULL DEFAULT 0,
  bot_wagered INTEGER NOT NULL DEFAULT 0,
  bot_paid INTEGER NOT NULL DEFAULT 0,
  UNIQUE(room_id, number)
);
CREATE INDEX IF NOT EXISTS rounds_room_time ON rounds(room_id, crashed_at);
CREATE INDEX IF NOT EXISTS rounds_status ON rounds(status);

CREATE TABLE IF NOT EXISTS bets (
  id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL,
  round_id INTEGER,
  round_number INTEGER,
  user_id INTEGER NOT NULL,
  slot TEXT NOT NULL,
  amount INTEGER NOT NULL,
  auto_x100 INTEGER,
  cashed_x100 INTEGER,
  payout INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  settled_at INTEGER
);
CREATE INDEX IF NOT EXISTS bets_user ON bets(user_id, created_at);
CREATE INDEX IF NOT EXISTS bets_round ON bets(round_id);
CREATE INDEX IF NOT EXISTS bets_status ON bets(status);

CREATE TABLE IF NOT EXISTS notable_wins (
  id INTEGER PRIMARY KEY,
  room_id TEXT NOT NULL,
  round_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  amount INTEGER NOT NULL,
  cashed_x100 INTEGER NOT NULL,
  payout INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS notable_time ON notable_wins(created_at);

CREATE TABLE IF NOT EXISTS settings_audit (
  id INTEGER PRIMARY KEY,
  room_id TEXT NOT NULL,
  user_id INTEGER NOT NULL,
  field TEXT NOT NULL,
  old_value TEXT,
  new_value TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS characters (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL,
  config TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS brand (
  user_id INTEGER PRIMARY KEY,
  logo TEXT,
  palette TEXT,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS chat_messages (
  id INTEGER PRIMARY KEY,
  sender_id INTEGER NOT NULL,
  kind TEXT NOT NULL DEFAULT 'text',
  body TEXT NOT NULL DEFAULT '',
  card TEXT,
  image TEXT,
  created_at INTEGER NOT NULL,
  read_at INTEGER
);

CREATE TABLE IF NOT EXISTS changelog (
  id INTEGER PRIMARY KEY,
  version TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS changelog_seen (
  user_id INTEGER NOT NULL,
  changelog_id INTEGER NOT NULL,
  PRIMARY KEY (user_id, changelog_id)
);

CREATE TABLE IF NOT EXISTS gift_boxes (
  key TEXT PRIMARY KEY,
  unlock_at INTEGER NOT NULL,
  opened_at INTEGER,
  force_state TEXT NOT NULL DEFAULT 'auto'
);
`);

const cache = new Map<string, StatementSync>();
function stmt(sql: string): StatementSync {
  let s = cache.get(sql);
  if (!s) {
    s = db.prepare(sql);
    cache.set(sql, s);
  }
  return s;
}

type Param = string | number | null | bigint | Uint8Array;

export function run(sql: string, ...params: Param[]) {
  return stmt(sql).run(...params);
}
export function get<T = Record<string, unknown>>(sql: string, ...params: Param[]): T | undefined {
  return stmt(sql).get(...params) as T | undefined;
}
export function all<T = Record<string, unknown>>(sql: string, ...params: Param[]): T[] {
  return stmt(sql).all(...params) as T[];
}

let depth = 0;
/** Runs fn inside a transaction (nested calls join the outer transaction). */
export function tx<T>(fn: () => T): T {
  if (depth > 0) return fn();
  depth++;
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  } finally {
    depth--;
  }
}

export function configGet(key: string): string | undefined {
  return get<{ value: string }>('SELECT value FROM app_config WHERE key = ?', key)?.value;
}
export function configSet(key: string, value: string) {
  run('INSERT INTO app_config (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, value);
}
