// End-to-end check of the real server: auth, bets, cash-outs, no crash-point leak,
// persistence across refresh, restart recovery (void + refund), chat, prefs.
// Run: node tests/server-e2e.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { io } from 'socket.io-client';

const PORT = 3199;
const BASE = `http://localhost:${PORT}`;
const DATA = '/tmp/liftoff-e2e';
const ENV = {
  ...process.env, PORT: String(PORT), DATA_DIR: DATA, CHAIN_LENGTH: '5000',
  CLIENT_ACCESS_KEY: 'client-key-123', DEV_ACCESS_KEY: 'dev-key-456', GIFT_START_DATE: '2020-01-01',
};
let server;
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? '✓' : '✗'} ${msg}`); if (!cond) failures++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function start() {
  server = spawn('node', ['--import', 'tsx', 'server/index.ts'], { env: ENV, stdio: ['ignore', 'pipe', 'pipe'] });
  server.stderr.on('data', (d) => { const s = String(d); if (!s.includes('ExperimentalWarning') && !s.includes('trace-warnings')) process.stderr.write(s); });
  return new Promise((resolve) => server.stdout.on('data', (d) => { if (String(d).includes('is running')) resolve(); }));
}
function stop(signal = 'SIGKILL') {
  return new Promise((resolve) => { server.once('exit', resolve); server.kill(signal); });
}
async function login(key) {
  const res = await fetch(`${BASE}/join/${key}`, { redirect: 'manual' });
  return res.headers.get('set-cookie').split(';')[0];
}
async function api(cookie, path, opts = {}) {
  const res = await fetch(`${BASE}${path}`, {
    ...opts, headers: { cookie, 'content-type': 'application/json', ...(opts.headers || {}) },
  });
  return res.json();
}
function connect(cookie) {
  return new Promise((resolve, reject) => {
    const s = io(BASE, { extraHeaders: { cookie }, transports: ['websocket'] });
    s.on('connect', () => resolve(s));
    s.on('connect_error', reject);
  });
}
const emit = (s, ev, payload) => new Promise((r) => s.emit(ev, payload, r));
const waitFor = (s, ev, pred = () => true, timeout = 150000) => new Promise((resolve, reject) => {
  const t = setTimeout(() => reject(new Error(`timeout waiting for ${ev}`)), timeout);
  const h = (p) => { if (p.roomId && p.roomId !== 'main') return; if (pred(p)) { clearTimeout(t); s.off(ev, h); resolve(p); } };
  s.on(ev, h);
});

fs.rmSync(DATA, { recursive: true, force: true });
await start();
try {
  const c = await login('client-key-123');
  const d = await login('dev-key-456');
  ok((await fetch(`${BASE}/api/bootstrap`)).status === 401, 'API rejects requests without a session');
  const boot = await api(c, '/api/bootstrap');
  ok(boot.user.name === 'Cory' && boot.balance === 1_000_000, 'Cory starts with 10,000.00 demo credits');
  ok(boot.features.boxes.length === 4, 'four gift boxes present');

  const cs = await connect(c);
  const ds = await connect(d);
  const leaks = [];
  cs.onAny((ev, p) => leaks.push({ ev, p: JSON.stringify(p) }));
  const join = await emit(cs, 'room:join', { roomId: 'main' });
  ok(join.ok && join.snapshot.crashedX100 === null || join.snapshot.phase === 'CRASHED', 'room snapshot hides crash point mid-round');

  // ---- round 1: auto cash-out 1.01x on A, manual cash-out on B
  const betting = await waitFor(cs, 'round:betting');
  const a = await emit(cs, 'bet:place', { roomId: 'main', slot: 'A', amount: 1000, autoX100: 101, reqId: 'r1' });
  const dup = await emit(cs, 'bet:place', { roomId: 'main', slot: 'A', amount: 1000, autoX100: 101, reqId: 'r1' });
  ok(a.ok && dup.ok && dup.bet.id === a.bet.id, 'duplicate request id is idempotent');
  const b = await emit(cs, 'bet:place', { roomId: 'main', slot: 'B', amount: 500, autoX100: null });
  ok(b.ok && b.bet.status === 'ACTIVE', 'second panel bet accepted');
  const busy = await emit(cs, 'bet:place', { roomId: 'main', slot: 'A', amount: 500 });
  ok(!busy.ok, 'cannot double-bet the same panel');
  const flying = await waitFor(cs, 'round:flying', (p) => p.roundId === betting.roundId);
  ok(!('crashX100' in flying), 'round:flying does not include the crash point');
  await sleep(900);
  const co = await emit(cs, 'bet:cashout', { roomId: 'main', slot: 'B' });
  const crashed = await waitFor(cs, 'round:crashed', (p) => p.roundId === betting.roundId);
  const crashStr = `"crashX100":${crashed.crashX100}`;
  const idx = leaks.findIndex((l) => l.ev === 'round:crashed' && l.p.includes(`"roundId":${betting.roundId}`));
  ok(!leaks.slice(0, idx).some((l) => l.p.includes(crashStr)), 'crash point never sent before the crash');
  const after = await api(c, '/api/bootstrap');
  const ledgerExpected = 1_000_000 - 1500 + (crashed.crashX100 >= 101 ? 1010 : 0) + (co.ok ? co.bet.payout : 0);
  ok(after.balance === ledgerExpected, `balance matches settlement (${after.balance} = ${ledgerExpected}); crash ${crashed.crashX100 / 100}x, manual ${co.ok ? co.bet.cashedX100 / 100 + 'x' : 'missed'}`);
  ok(after.rooms.main.history[0].crashX100 === crashed.crashX100, 'history updated');

  // ---- verify provably fair from the client side
  const { crashPointX100, sha256Hex } = await import('../shared/fair.ts').catch(() => ({}));
  if (crashPointX100) {
    ok(crashPointX100(crashed.hash, crashed.salt, crashed.houseEdgeBps) === crashed.crashX100, 'crash point verifies from revealed hash');
    ok(sha256Hex(crashed.hash) === betting.prevHash, 'revealed hash links to the committed previous hash');
  }

  // ---- chat + prefs
  const got = waitFor(ds, 'chat:message');
  const sent = await emit(cs, 'chat:send', { body: 'Hi Yohan, this looks great!' });
  const recv = await got;
  ok(sent.ok && recv.body === 'Hi Yohan, this looks great!', 'chat delivered in real time');
  await api(c, '/api/prefs', { method: 'PUT', body: JSON.stringify({ theme: 'blackfriday', lastAmountA: 2500 }) });

  // ---- bet then kill the server mid-flight
  await waitFor(cs, 'round:betting');
  const pre = (await api(c, '/api/bootstrap')).balance;
  await emit(cs, 'bet:place', { roomId: 'main', slot: 'A', amount: 2000, autoX100: 100000 });
  const snapMid = (await api(c, '/api/bootstrap')).rooms.main.myBets;
  ok(snapMid.some((x) => x.amount === 2000 && x.status === 'ACTIVE'), 'active bet survives a page refresh');
  await waitFor(cs, 'round:flying');
  await sleep(150);
  cs.close(); ds.close();
  await stop('SIGKILL');
  await start();
  const rebooted = await api(c, '/api/bootstrap');
  ok(rebooted.balance === pre, `server crash mid-round → bet refunded (balance ${rebooted.balance} = ${pre})`);
  ok(rebooted.prefs.theme === 'blackfriday' && rebooted.prefs.lastAmountA === 2500, 'preferences persisted');
  const hist = await api(c, '/api/chat');
  ok(hist.messages.some((m) => m.body.includes('looks great')), 'chat history persisted across restart');
  ok(rebooted.rooms.main.history.length >= 2, 'round history persisted across restart');
} catch (e) {
  console.error(e);
  failures++;
} finally {
  await stop('SIGTERM').catch(() => {});
}
console.log(failures ? `\n${failures} check(s) failed` : '\nAll server checks passed');
process.exit(failures ? 1 : 0);
