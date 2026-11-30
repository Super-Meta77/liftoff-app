import fs from 'node:fs';
import path from 'node:path';
import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import fastifyCookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import { Server, type Socket } from 'socket.io';

import { all, configGet, configSet, get, run, DB_PATH } from './db';
import { config } from './config';
import { hub, setIo } from './hub';
import {
  changeBalance, createSession, getBalance, getPrefs, mergePrefs, otherUser, roleForKey, seedUsers, touchLastSeen,
  userByRole, userForSession, type UserRow,
} from './users';
import { BetError, GameRoom } from './game/room';
import { BotManager } from './game/bots';
import {
  featuresFor, hasFeature, openBox, pushFeatures, resetBoxes, seedGiftBoxes, setBoxState, watchUnlocks,
} from './features';
import {
  chatHistory, chatImage, markRead, postSystem, presenceOf, pushPresence, sendMessage, setScreen, unreadCount,
} from './chat';
import {
  addChangelog, casinoStats, changelogFor, cupStandings, markChangelogSeen, playerStats, recentBets, roundDetails,
  weekendReport, welcomeSummary,
} from './stats';
import type { RoomId } from '../shared/types';

// ───────────────────────── boot ─────────────────────────

seedUsers();
seedGiftBoxes();

const rooms: Record<RoomId, GameRoom> = { main: new GameRoom('main'), turbo: new GameRoom('turbo') };
const botManagers: Record<RoomId, BotManager> = { main: new BotManager(0), turbo: new BotManager(200) };
for (const id of Object.keys(rooms) as RoomId[]) {
  rooms[id].onBetting = (room) => botManagers[id].plan(room);
}

const app = Fastify({ logger: false, trustProxy: true, bodyLimit: 3 * 1024 * 1024 });
await app.register(fastifyCookie);

const CLIENT_DIR = path.resolve('dist/client');
const hasClientBuild = fs.existsSync(path.join(CLIENT_DIR, 'index.html'));
const indexHtml = hasClientBuild
  ? fs.readFileSync(path.join(CLIENT_DIR, 'index.html'), 'utf8')
      .replace('"__CLIENT_NAME__"', jsString(config.clientName))
      .replace('"__BRAND_NAME__"', jsString(config.brandName))
      .replaceAll('__BRAND_NAME__', escapeHtml(config.brandName))
  : '';

function jsString(s: string) {
  return JSON.stringify(s).replace(/</g, '\\u003c');
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

function thankYouMessage() {
  return (
    configGet('thankyou') ||
    `Thanks for spending your Black Friday weekend with ${config.brandName}, ${config.clientName}! Every update you saw this weekend was built for you. I'd love to build the real thing together. — ${config.devName}`
  );
}

// ───────────────────────── auth helpers ─────────────────────────

declare module 'fastify' {
  interface FastifyRequest {
    user: UserRow;
  }
}

app.decorateRequest('user', null as unknown as UserRow);

app.addHook('preHandler', async (req, reply) => {
  if (!req.url.startsWith('/api/')) return;
  const user = userForSession(req.cookies.sid);
  if (!user) return reply.code(401).send({ error: 'Not signed in' });
  req.user = user;
});

function requireDev(req: FastifyRequest, reply: FastifyReply) {
  if (req.user.role !== 'developer') {
    reply.code(403).send({ error: 'Developer only' });
    return false;
  }
  return true;
}

function requireFlag(req: FastifyRequest, reply: FastifyReply, flag: string) {
  if (!hasFeature(req.user.role, flag)) {
    reply.code(403).send({ error: 'Not unlocked yet' });
    return false;
  }
  return true;
}

const PRIVATE_PAGE = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Private demo</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0d1a;color:#e8eaff;font:16px system-ui,sans-serif;text-align:center}
div{padding:32px;border:1px solid #2a2f55;border-radius:18px;background:#12152b;max-width:360px}h1{font-size:20px;margin:0 0 8px}p{color:#9aa0c8;margin:0}</style></head>
<body><div><h1>🔒 Private demo</h1><p>This preview is invite-only. Please open the personal link you were sent.</p></div></body></html>`;

// ───────────────────────── pages ─────────────────────────

app.get('/healthz', async () => ({ ok: true, buildId: config.buildId }));

app.get('/join/:key', async (req, reply) => {
  const role = roleForKey((req.params as { key: string }).key);
  if (!role) return reply.code(404).type('text/html').send(PRIVATE_PAGE);
  const user = userByRole(role);
  const sid = createSession(user.id, req.headers['user-agent']);
  reply.setCookie('sid', sid, {
    path: '/', httpOnly: true, sameSite: 'lax', secure: req.protocol === 'https', maxAge: 180 * 24 * 3600,
  });
  return reply.redirect(role === 'developer' ? '/#/dev' : '/');
});

app.get('/', async (req, reply) => {
  if (!userForSession(req.cookies.sid)) return reply.type('text/html').send(PRIVATE_PAGE);
  if (!hasClientBuild) return reply.redirect('http://localhost:5173/');
  return reply.type('text/html').header('cache-control', 'no-store').send(indexHtml);
});

if (hasClientBuild) {
  await app.register(fastifyStatic, { root: CLIENT_DIR, index: false, wildcard: true, cacheControl: true, maxAge: '7d' });
}

// ───────────────────────── bootstrap & prefs ─────────────────────────

app.get('/api/bootstrap', async (req) => {
  const user = req.user;
  const other = otherUser(user);
  const features = featuresFor(user.role);
  const now = Date.now();
  let welcome = null;
  const friOpened = features.boxes.find((b) => b.key === 'fri')?.opened;
  if (user.role === 'client' && friOpened && user.last_seen_at && now - user.last_seen_at > 30 * 60_000) {
    welcome = welcomeSummary(user.id, user.last_seen_at, features.flags.includes('casino'));
  }
  const roomsSnap: Record<string, unknown> = { main: rooms.main.snapshot(user.id) };
  if (features.flags.includes('turbo')) roomsSnap.turbo = rooms.turbo.snapshot(user.id);
  return {
    serverTime: now,
    user: { id: user.id, role: user.role, name: user.name },
    other: presenceOf(other),
    config: {
      brandName: config.brandName, clientName: config.clientName, devName: config.devName, clientTz: config.clientTz,
      buildId: config.buildId, startingBalance: config.startingBalance, minBet: config.minBet,
    },
    balance: getBalance(user.id),
    prefs: getPrefs(user.id),
    characters: listCharacters(user.id),
    otherCharacter: activeCharacter(other.id),
    brand: brandOf(),
    features,
    rooms: roomsSnap,
    unread: unreadCount(user),
    changelog: changelogFor(user.id),
    welcome,
    stats: { bestX100: user.best_x100 },
  };
});

app.put('/api/prefs', async (req, reply) => {
  const body = req.body as Record<string, unknown>;
  if (!body || typeof body !== 'object' || Array.isArray(body)) return reply.code(400).send({ error: 'Invalid' });
  const prefs = mergePrefs(req.user.id, body);
  hub.toUser(req.user.id, 'prefs:update', prefs);
  return { ok: true };
});

app.post('/api/welcome/seen', async (req) => {
  run('UPDATE users SET last_welcome_at = ? WHERE id = ?', Date.now(), req.user.id);
  return { ok: true };
});

app.post('/api/refill', async (req, reply) => {
  const bal = getBalance(req.user.id);
  if (bal >= config.startingBalance * 0.1) return reply.code(400).send({ error: 'Refill is available when your balance is low' });
  const next = changeBalance(req.user.id, config.startingBalance - bal, 'REFILL', 'manual');
  return { balance: next };
});

// ───────────────────────── chat ─────────────────────────

app.get('/api/chat', async (req) => {
  const before = Number((req.query as { before?: string }).before) || null;
  return chatHistory(before);
});

app.get('/api/chat/image/:id', async (req, reply) => {
  const img = chatImage(Number((req.params as { id: string }).id));
  if (!img) return reply.code(404).send();
  return reply.type(img.mime).header('cache-control', 'private, max-age=86400').send(img.data);
});

// ───────────────────────── characters & brand ─────────────────────────

function listCharacters(userId: number) {
  return all<{ id: number; config: string; is_active: number; updated_at: number }>(
    'SELECT id, config, is_active, updated_at FROM characters WHERE user_id = ? ORDER BY id', userId,
  ).map((r) => ({ id: r.id, config: JSON.parse(r.config), active: !!r.is_active, updatedAt: r.updated_at }));
}

function activeCharacter(userId: number) {
  const r = get<{ config: string }>('SELECT config FROM characters WHERE user_id = ? AND is_active = 1', userId);
  return r ? JSON.parse(r.config) : null;
}

function validCharacter(cfg: unknown) {
  if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) throw new Error('Invalid character');
  const json = JSON.stringify(cfg);
  if (json.length > 4000) throw new Error('Character too large');
  return json;
}

function pushCharacters(user: UserRow) {
  hub.toUser(user.id, 'characters:update', listCharacters(user.id));
  hub.toUser(otherUser(user).id, 'other-character:update', activeCharacter(user.id));
}

app.post('/api/characters', async (req, reply) => {
  const { config: cfg, activate } = req.body as { config: unknown; activate?: boolean };
  const count = get<{ n: number }>('SELECT COUNT(*) AS n FROM characters WHERE user_id = ?', req.user.id)!.n;
  if (count >= 10) return reply.code(400).send({ error: 'You can save up to 10 looks — delete one first' });
  try {
    const json = validCharacter(cfg);
    const now = Date.now();
    const res = run('INSERT INTO characters (user_id, config, created_at, updated_at) VALUES (?, ?, ?, ?)', req.user.id, json, now, now);
    const id = Number(res.lastInsertRowid);
    if (activate || count === 0) {
      run('UPDATE characters SET is_active = (id = ?) WHERE user_id = ?', id, req.user.id);
    }
    pushCharacters(req.user);
    return { id, characters: listCharacters(req.user.id) };
  } catch (e) {
    return reply.code(400).send({ error: (e as Error).message });
  }
});

app.put('/api/characters/:id', async (req, reply) => {
  const id = Number((req.params as { id: string }).id);
  try {
    const json = validCharacter((req.body as { config: unknown }).config);
    run('UPDATE characters SET config = ?, updated_at = ? WHERE id = ? AND user_id = ?', json, Date.now(), id, req.user.id);
    pushCharacters(req.user);
    return { characters: listCharacters(req.user.id) };
  } catch (e) {
    return reply.code(400).send({ error: (e as Error).message });
  }
});

app.post('/api/characters/:id/activate', async (req) => {
  const id = Number((req.params as { id: string }).id);
  run('UPDATE characters SET is_active = (id = ?) WHERE user_id = ?', id, req.user.id);
  pushCharacters(req.user);
  return { characters: listCharacters(req.user.id) };
});

app.delete('/api/characters/:id', async (req) => {
  const id = Number((req.params as { id: string }).id);
  run('DELETE FROM characters WHERE id = ? AND user_id = ?', id, req.user.id);
  pushCharacters(req.user);
  return { characters: listCharacters(req.user.id) };
});

function brandOf() {
  const r = get<{ logo: string | null; palette: string | null; updated_at: number }>(
    'SELECT logo, palette, updated_at FROM brand ORDER BY updated_at DESC LIMIT 1',
  );
  if (!r || !r.logo) return null;
  return { logo: r.logo, palette: r.palette ? JSON.parse(r.palette) : null, updatedAt: r.updated_at };
}

app.post('/api/brand', async (req, reply) => {
  const { logo, palette } = req.body as { logo?: string; palette?: string[] };
  if (typeof logo !== 'string' || !/^data:image\/(png|jpeg|webp|svg\+xml);base64,/.test(logo)) {
    return reply.code(400).send({ error: 'Please upload a PNG, JPG, WEBP or SVG logo' });
  }
  if (logo.length > 700_000) return reply.code(400).send({ error: 'Logo must be under 500 KB' });
  const pal = Array.isArray(palette) ? palette.filter((c) => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c)).slice(0, 6) : [];
  run(
    `INSERT INTO brand (user_id, logo, palette, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET logo = excluded.logo, palette = excluded.palette, updated_at = excluded.updated_at`,
    req.user.id, logo, JSON.stringify(pal), Date.now(),
  );
  hub.toAll('brand:update', brandOf());
  return { brand: brandOf() };
});

app.delete('/api/brand', async (req) => {
  run('DELETE FROM brand WHERE user_id = ?', req.user.id);
  hub.toAll('brand:update', brandOf());
  return { brand: brandOf() };
});

// ───────────────────────── gifts ─────────────────────────

app.post('/api/gifts/:key/open', async (req, reply) => {
  try {
    const key = (req.params as { key: string }).key;
    const wasOpened = featuresFor('client').boxes.find((b) => b.key === key)?.opened;
    const def = openBox(key);
    if (!wasOpened && req.user.role === 'client') {
      postSystem({ type: 'gift', box: def.key, title: `${def.day}: ${def.title}` });
    }
    return { features: featuresFor(req.user.role) };
  } catch (e) {
    return reply.code(400).send({ error: (e as Error).message });
  }
});

// ───────────────────────── game data ─────────────────────────

app.get('/api/mybets', async (req) => ({ bets: recentBets(req.user.id), stats: playerStats(req.user.id) }));

app.get('/api/rounds/:id', async (req, reply) => {
  const r = roundDetails(Number((req.params as { id: string }).id));
  if (!r) return reply.code(404).send({ error: 'Round not found or not finished' });
  return r;
});

app.get('/api/casino', async (req, reply) => {
  if (!requireFlag(req, reply, 'casino')) return;
  const roomId = ((req.query as { room?: string }).room === 'turbo' ? 'turbo' : 'main') as RoomId;
  return casinoStats(roomId);
});

app.put('/api/casino/settings', async (req, reply) => {
  if (!requireFlag(req, reply, 'casino')) return;
  const { roomId, patch } = req.body as { roomId: RoomId; patch: Record<string, unknown> };
  const room = rooms[roomId];
  if (!room) return reply.code(400).send({ error: 'Unknown room' });
  try {
    return room.setSettings(req.user, patch || {});
  } catch (e) {
    return reply.code(400).send({ error: (e as Error).message });
  }
});

app.get('/api/cup', async (req, reply) => {
  if (!requireFlag(req, reply, 'cup')) return;
  return cupStandings();
});

app.get('/api/report', async (req, reply) => {
  if (!requireFlag(req, reply, 'report')) return;
  return weekendReport();
});

app.get('/api/thankyou', async (req, reply) => {
  if (!requireFlag(req, reply, 'thankyou')) return;
  return { message: thankYouMessage() };
});

app.get('/api/changelog', async (req) => ({ entries: changelogFor(req.user.id) }));

app.post('/api/changelog/seen', async (req) => {
  const ids = ((req.body as { ids?: number[] }).ids || []).filter((n) => Number.isInteger(n)).slice(0, 200);
  markChangelogSeen(req.user.id, ids);
  return { ok: true };
});

// ───────────────────────── developer tools ─────────────────────────

app.get('/api/dev/overview', async (req, reply) => {
  if (!requireDev(req, reply)) return;
  const client = userByRole('client');
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return {
    client: { ...presenceOf(client), balance: getBalance(client.id), stats: playerStats(client.id), today: playerStats(client.id, today.getTime()) },
    links: {
      client: `${config.publicUrl}/join/${config.clientAccessKey}`,
      developer: `${config.publicUrl}/join/${config.devAccessKey}`,
    },
    features: featuresFor('client'),
    boxStates: Object.fromEntries(all<{ key: string; force_state: string }>('SELECT key, force_state FROM gift_boxes').map((r) => [r.key, r.force_state])),
    thankYou: thankYouMessage(),
    buildId: config.buildId,
    clientTz: config.clientTz,
  };
});

app.post('/api/dev/changelog', async (req, reply) => {
  if (!requireDev(req, reply)) return;
  const { title, body } = req.body as { title?: string; body?: string };
  if (!title || !title.trim()) return reply.code(400).send({ error: 'Title is required' });
  const entry = addChangelog(title.trim().slice(0, 80), (body || '').trim().slice(0, 1000));
  hub.toAll('changelog:new', entry);
  postSystem({ type: 'changelog', version: entry.version, title: entry.title }, entry.body);
  return { entry };
});

app.post('/api/dev/gifts/:key', async (req, reply) => {
  if (!requireDev(req, reply)) return;
  try {
    setBoxState((req.params as { key: string }).key, (req.body as { state: string }).state);
    return { features: featuresFor('client') };
  } catch (e) {
    return reply.code(400).send({ error: (e as Error).message });
  }
});

app.post('/api/dev/gifts-reset', async (req, reply) => {
  if (!requireDev(req, reply)) return;
  resetBoxes();
  return { features: featuresFor('client') };
});

app.post('/api/dev/grant', async (req, reply) => {
  if (!requireDev(req, reply)) return;
  const amount = Math.round(Number((req.body as { credits?: number }).credits) * 100);
  if (!Number.isFinite(amount) || amount === 0 || Math.abs(amount) > 1_000_000_00) return reply.code(400).send({ error: 'Invalid amount' });
  try {
    return { balance: changeBalance(userByRole('client').id, amount, 'ADJUST', 'developer grant') };
  } catch (e) {
    return reply.code(400).send({ error: (e as Error).message });
  }
});

app.put('/api/dev/thankyou', async (req, reply) => {
  if (!requireDev(req, reply)) return;
  const message = String((req.body as { message?: string }).message || '').slice(0, 1000);
  configSet('thankyou', message);
  return { message: thankYouMessage() };
});

// ───────────────────────── sockets ─────────────────────────

const io = new Server(app.server, { cors: { origin: false }, maxHttpBufferSize: 3e6, pingInterval: 20000 });
setIo(io);

function parseCookie(header: string | undefined, name: string) {
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return undefined;
}

io.use((socket, next) => {
  const user = userForSession(parseCookie(socket.handshake.headers.cookie, 'sid'));
  if (!user) return next(new Error('unauthorized'));
  socket.data.userId = user.id;
  next();
});

const REACTIONS = new Set(['🔥', '😱', '🚀', '👏', '😂', '💰', '❤️', '🎉']);

function limiter(perSecond: number) {
  let tokens = perSecond;
  let last = Date.now();
  return () => {
    const now = Date.now();
    tokens = Math.min(perSecond, tokens + ((now - last) / 1000) * perSecond);
    last = now;
    if (tokens < 1) return false;
    tokens -= 1;
    return true;
  };
}

type Ack = (res: unknown) => void;
const safeAck = (ack: unknown): Ack => (typeof ack === 'function' ? (ack as Ack) : () => {});

io.on('connection', (socket: Socket) => {
  const userId = socket.data.userId as number;
  const freshUser = () => userForSession(parseCookie(socket.handshake.headers.cookie, 'sid'))!;
  socket.join(`user:${userId}`);
  touchLastSeen(userId);
  pushPresence(userId);
  socket.emit('server:hello', { buildId: config.buildId, serverTime: Date.now() });

  const betLimit = limiter(10);
  const chatLimit = limiter(5);
  const reactLimit = limiter(1.2);
  const seenTimer = setInterval(() => touchLastSeen(userId), 60_000);

  socket.on('time:ping', (_: unknown, ack: unknown) => safeAck(ack)(Date.now()));

  socket.on('room:join', (p: { roomId?: string }, ack: unknown) => {
    const roomId = p?.roomId as RoomId;
    const room = rooms[roomId];
    const user = freshUser();
    if (!room || (roomId === 'turbo' && !hasFeature(user.role, 'turbo'))) return safeAck(ack)({ ok: false, error: 'Room locked' });
    socket.join(`room:${roomId}`);
    safeAck(ack)({ ok: true, snapshot: room.snapshot(userId) });
  });

  socket.on('room:leave', (p: { roomId?: string }) => {
    if (p?.roomId) socket.leave(`room:${p.roomId}`);
  });

  const betAction = (kind: 'place' | 'cancel' | 'cashout') => (p: Record<string, unknown>, ack: unknown) => {
    const done = safeAck(ack);
    if (!betLimit()) return done({ ok: false, error: 'Slow down a little' });
    const room = rooms[p?.roomId as RoomId];
    if (!room) return done({ ok: false, error: 'Unknown room' });
    const user = freshUser();
    try {
      const bet =
        kind === 'place' ? room.placeBet(user, p as never)
        : kind === 'cancel' ? room.cancelBet(user, p.slot)
        : room.cashout(user, p.slot);
      done({ ok: true, bet });
    } catch (e) {
      const msg = e instanceof BetError || (e as Error).message === 'Insufficient balance' ? (e as Error).message : 'Something went wrong';
      if (!(e instanceof BetError)) console.error(e);
      done({ ok: false, error: msg });
    }
  };
  socket.on('bet:place', betAction('place'));
  socket.on('bet:cancel', betAction('cancel'));
  socket.on('bet:cashout', betAction('cashout'));

  socket.on('chat:send', (p: { body?: unknown; image?: unknown }, ack: unknown) => {
    const done = safeAck(ack);
    if (!chatLimit()) return done({ ok: false, error: 'Slow down a little' });
    try {
      done({ ok: true, message: sendMessage(freshUser(), p || {}) });
    } catch (e) {
      done({ ok: false, error: (e as Error).message });
    }
  });

  socket.on('chat:typing', () => {
    hub.toUser(otherUser(freshUser()).id, 'chat:typing', { userId });
  });

  socket.on('chat:read', (p: { upToId?: number }) => {
    if (Number.isInteger(p?.upToId)) markRead(freshUser(), p.upToId as number);
  });

  socket.on('reaction:send', (p: { emoji?: string }) => {
    if (!p?.emoji || !REACTIONS.has(p.emoji) || !reactLimit()) return;
    const user = freshUser();
    hub.toUser(otherUser(user).id, 'reaction:show', { emoji: p.emoji, from: user.name });
    socket.emit('reaction:show', { emoji: p.emoji, from: user.name, self: true });
  });

  socket.on('presence:screen', (p: { screen?: string }) => {
    if (typeof p?.screen === 'string') setScreen(userId, p.screen);
  });

  socket.on('disconnect', () => {
    clearInterval(seenTimer);
    touchLastSeen(userId);
    setTimeout(() => pushPresence(userId), 300);
  });
});

// ───────────────────────── start ─────────────────────────

rooms.main.init();
rooms.turbo.init();
watchUnlocks();

await app.listen({ port: config.port, host: '0.0.0.0' });

console.log(`
  ✈  ${config.brandName} is running on port ${config.port}  (build ${config.buildId})
     database: ${DB_PATH}

     ${config.clientName}'s private link:  ${config.publicUrl}/join/${config.clientAccessKey}
     ${config.devName}'s private link:   ${config.publicUrl}/join/${config.devAccessKey}
`);

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => {
    rooms.main.stop();
    rooms.turbo.stop();
    io.close();
    app.close().then(() => process.exit(0));
  });
}

void pushFeatures;
