import type { BotInfo, GameRoom } from './room';

/**
 * Simulated players. Bots are always labelled BOT in the UI, never chat, never touch the
 * database individually, and use exactly the same bet API (and math) as humans.
 * Their targets are chosen without any knowledge of the crash point.
 */

const HANDLES = [
  'nova', 'kai', 'orbit', 'pixel', 'zephyr', 'luna', 'blaze', 'echo', 'drift', 'comet', 'atlas', 'vega', 'rio', 'sky',
  'jet', 'max', 'zara', 'leo', 'mila', 'finn', 'ivy', 'axel', 'nina', 'otto', 'remy', 'sage', 'theo', 'uma', 'wren',
  'yuki', 'zed', 'aria', 'bodhi', 'cleo', 'dash', 'ezra', 'faye', 'gus', 'hana', 'ike', 'juno', 'koa', 'lux', 'moss',
  'nyx', 'onyx', 'pip', 'quinn', 'rook', 'sol', 'tao', 'vik', 'wolf', 'xen', 'yara', 'zoe', 'ace', 'bram', 'cyra',
  'dex', 'elio', 'fox', 'gem', 'hux', 'indy', 'jax', 'kip', 'lark', 'mav', 'neo', 'opal', 'pax', 'roo', 'suki', 'tex',
  'vale', 'wade', 'yori', 'zane', 'arlo', 'bea', 'cruz', 'dot', 'ember', 'flint', 'gale', 'hero', 'iris', 'jade', 'knox',
];
const SUFFIX = ['', '_88', '.x', '77', '_fly', '99', '_jet', '21', '_go', '42'];
const COLORS = ['#8ecae6', '#ffb4a2', '#cdb4db', '#a7c957', '#f4a261', '#90e0ef', '#e9c46a', '#b5e48c', '#ffafcc', '#bde0fe'];

interface Profile {
  key: string;
  weight: number;
  target: [number, number]; // x100 range, log-uniform
  betMedian: number; // cents
  betSigma: number;
}

const PROFILES: Profile[] = [
  { key: 'cautious', weight: 34, target: [110, 180], betMedian: 20_00, betSigma: 0.9 },
  { key: 'balanced', weight: 30, target: [150, 320], betMedian: 15_00, betSigma: 0.9 },
  { key: 'risky', weight: 21, target: [300, 2000], betMedian: 8_00, betSigma: 0.8 },
  { key: 'dreamer', weight: 10, target: [2000, 25000], betMedian: 2_00, betSigma: 0.6 },
  { key: 'whale', weight: 5, target: [140, 500], betMedian: 400_00, betSigma: 0.5 },
];
const NICE = [1, 2, 3, 5, 8, 10, 15, 20, 25, 30, 40, 50, 75, 100, 150, 200, 250, 300, 400, 500, 750, 1000];

interface Bot extends BotInfo {
  profile: Profile;
  participation: number;
}

function rngFor(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gaussian() {
  const u = 1 - Math.random();
  const v = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

function niceAmount(cents: number): number {
  const credits = Math.max(1, cents / 100);
  let best = NICE[0];
  for (const n of NICE) if (Math.abs(Math.log(n / credits)) < Math.abs(Math.log(best / credits))) best = n;
  return best * 100;
}

function buildBots(): Bot[] {
  const rand = rngFor(20261127);
  const bots: Bot[] = [];
  const used = new Set<string>();
  let id = 1;
  while (bots.length < 400) {
    const name = HANDLES[Math.floor(rand() * HANDLES.length)] + SUFFIX[Math.floor(rand() * SUFFIX.length)];
    if (used.has(name) || name === 'echo_137') continue;
    used.add(name);
    let roll = rand() * 100;
    let profile = PROFILES[0];
    for (const p of PROFILES) {
      if (roll < p.weight) {
        profile = p;
        break;
      }
      roll -= p.weight;
    }
    bots.push({ id: id++, name, color: COLORS[Math.floor(rand() * COLORS.length)], profile, participation: 0.55 + rand() * 0.4 });
  }
  return bots;
}

const BOTS = buildBots();
/** The fraud-monitor demo bot: same amount, same exit, every single round. */
const ECHO: Bot = {
  id: 9999, name: 'echo_137', color: '#ff6b6b', participation: 1,
  profile: { key: 'echo', weight: 0, target: [137, 137], betMedian: 250_00, betSigma: 0 },
};

export class BotManager {
  private timers: NodeJS.Timeout[] = [];

  constructor(private offset: number) {}

  plan(room: GameRoom) {
    for (const t of this.timers) clearTimeout(t);
    this.timers = [];
    const s = room.settings;
    if (!s.botsEnabled || s.botCount <= 0) return;

    const pool = [...BOTS.slice(this.offset), ...BOTS.slice(0, this.offset)].slice(0, Math.min(BOTS.length, Math.round(s.botCount * 1.25)));
    const window = Math.max(500, s.bettingMs - 400);
    const chosen = pool.filter((b) => Math.random() < b.participation).slice(0, s.botCount);
    if (room.id === 'main') chosen.push(ECHO);

    for (const bot of chosen) {
      const p = bot.profile;
      const [lo, hi] = p.target;
      const target = Math.round(Math.exp(Math.log(lo) + Math.random() * (Math.log(hi) - Math.log(lo))));
      const amount = bot === ECHO ? 250_00 : Math.min(s.maxBet, niceAmount(p.betMedian * Math.exp(p.betSigma * gaussian())));
      // Earlier bets are more likely — feels like a real lobby filling up.
      const delay = bot === ECHO ? 1200 : Math.floor(Math.pow(Math.random(), 1.6) * window);
      this.timers.push(setTimeout(() => room.addBotBet(bot, amount, target), delay));
    }
  }
}
