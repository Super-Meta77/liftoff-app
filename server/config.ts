import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { configGet, configSet } from './db';

const env = process.env;

/** Secrets come from env; otherwise they are generated once and stored in the database. */
function secret(name: string, bytes: number): string {
  if (env[name]) return env[name] as string;
  const stored = configGet(`secret:${name}`);
  if (stored) return stored;
  const value = crypto.randomBytes(bytes).toString(bytes >= 32 ? 'hex' : 'base64url');
  configSet(`secret:${name}`, value);
  return value;
}

function readBuildId(): string {
  if (env.BUILD_ID) return env.BUILD_ID;
  try {
    const file = path.resolve('dist/client/build-id.json');
    return JSON.parse(fs.readFileSync(file, 'utf8')).buildId as string;
  } catch {
    return 'dev';
  }
}

export const config = {
  port: Number(env.PORT || 3000),
  publicUrl: (env.PUBLIC_URL || `http://localhost:${env.PORT || 3000}`).replace(/\/$/, ''),
  clientName: env.CLIENT_NAME || 'Cory',
  devName: env.DEV_NAME || 'Yohan',
  brandName: env.BRAND_NAME || 'LIFTOFF',
  clientTz: env.CLIENT_TZ || 'America/New_York',
  /** First gift box day (YYYY-MM-DD in CLIENT_TZ). Boxes open day 0 00:00, then days 1–3 at 09:00. */
  giftStartDate: env.GIFT_START_DATE || '2026-11-27',
  startingBalance: Number(env.STARTING_BALANCE || 10000) * 100,
  chainLength: Number(env.CHAIN_LENGTH || 200000),
  minBet: 100,
  clientAccessKey: secret('CLIENT_ACCESS_KEY', 18),
  devAccessKey: secret('DEV_ACCESS_KEY', 18),
  chainSeed: secret('CHAIN_SEED', 32),
  publicSalt: secret('PUBLIC_SALT', 16),
  buildId: readBuildId(),
  isProd: env.NODE_ENV === 'production',
};

export type AppConfig = typeof config;
