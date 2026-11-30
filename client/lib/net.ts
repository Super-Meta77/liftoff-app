import { io, type Socket } from 'socket.io-client';
import { api } from './api';
import {
  get, hasFlag, logEvent, patchRoom, serverNow, set, toast, toRoomState, upsertMyBet, type SavedCharacter,
} from './store';
import { play, setAudio } from './audio';
import { refreshTheme } from './themeState';
import { credits, fx } from './format';
import type { BetView, ChangelogEntry, ChatMessage, FeaturesState, LiveBet, RoomId, RoomSnapshot, Slot } from '../../shared/types';

declare const __BUILD_ID__: string;

export let socket: Socket;

// ───────────────────────── bootstrap ─────────────────────────

export async function bootstrap() {
  try {
    const data = await api('/api/bootstrap');
    const rooms: Record<string, ReturnType<typeof toRoomState>> = {};
    for (const [id, snap] of Object.entries(data.rooms as Record<string, RoomSnapshot>)) rooms[id] = toRoomState(snap);
    const prefs = data.prefs || {};
    set({
      booted: true,
      user: data.user,
      other: data.other,
      config: data.config,
      balance: data.balance,
      prefs,
      characters: data.characters,
      otherCharacter: data.otherCharacter,
      brand: data.brand,
      features: data.features,
      rooms,
      roomId: prefs.roomId === 'turbo' && rooms.turbo ? 'turbo' : 'main',
      chat: { ...get().chat, unread: data.unread },
      changelog: data.changelog,
      welcome: data.welcome,
      bestX100: data.stats?.bestX100 ?? 0,
      sessionStartBalance: data.balance,
      chatOpen: prefs.chatOpen ?? window.innerWidth > 1100,
      xray: !!prefs.xray && data.features.flags.includes('xray'),
    });
    setAudio(prefs.volume ?? 0.6, !!prefs.muted);
    refreshTheme();
    if (data.welcome) set({ modal: { type: 'welcome' } });
    connect();
  } catch (e) {
    set({ bootError: (e as Error).message });
  }
}

async function softRefresh() {
  try {
    const data = await api('/api/bootstrap');
    const rooms: Record<string, ReturnType<typeof toRoomState>> = {};
    for (const [id, snap] of Object.entries(data.rooms as Record<string, RoomSnapshot>)) rooms[id] = toRoomState(snap);
    set({
      balance: data.balance, rooms, features: data.features, other: data.other, changelog: data.changelog,
      chat: { ...get().chat, unread: data.unread }, characters: data.characters, brand: data.brand,
    });
    refreshTheme();
  } catch {
    /* ignore */
  }
}

// ───────────────────────── socket ─────────────────────────

function emitAck<T = any>(ev: string, payload: unknown, timeout = 6000): Promise<T> {
  return new Promise((resolve, reject) => {
    if (!socket?.connected) return reject(new Error('Reconnecting… please try again'));
    socket.timeout(timeout).emit(ev, payload, (err: Error | null, res: T) => (err ? reject(new Error('Network timeout')) : resolve(res)));
  });
}

async function syncClock() {
  const samples: { offset: number; rtt: number }[] = [];
  for (let i = 0; i < 5; i++) {
    const t0 = Date.now();
    try {
      const serverTime = await emitAck<number>('time:ping', {}, 3000);
      const t1 = Date.now();
      samples.push({ rtt: t1 - t0, offset: serverTime - (t0 + (t1 - t0) / 2) });
    } catch {
      /* skip */
    }
  }
  if (!samples.length) return;
  samples.sort((a, b) => a.rtt - b.rtt);
  const best = samples.slice(0, 3);
  const offset = best.reduce((s, x) => s + x.offset, 0) / best.length;
  set({ clock: { offset, rtt: best[0].rtt } });
}

async function joinRooms() {
  const ids: RoomId[] = ['main'];
  if (hasFlag('turbo')) ids.push('turbo');
  for (const id of ids) {
    try {
      const res = await emitAck<{ ok: boolean; snapshot: RoomSnapshot }>('room:join', { roomId: id });
      if (res.ok) set({ rooms: { ...get().rooms, [id]: toRoomState(res.snapshot) } });
    } catch {
      /* retried on reconnect */
    }
  }
}

let wasConnected = false;

function connect() {
  socket = io({ withCredentials: true, transports: ['websocket', 'polling'] });

  socket.onAny((ev: string, p: any) => {
    const info = ev === 'round:crashed' ? fx(p.crashX100) : ev === 'round:flying' ? `#${p.roundNumber}` : ev === 'round:betting' ? `#${p.roundNumber}` : undefined;
    logEvent(ev, p?.roomId && p.roomId !== 'main' ? `${info ?? ''} (${p.roomId})` : info);
  });

  socket.on('connect', async () => {
    set({ net: { ...get().net, connected: true, reconnecting: false } });
    await syncClock();
    if (wasConnected) await softRefresh();
    await joinRooms();
    wasConnected = true;
    socket.emit('presence:screen', { screen: get().screen });
  });
  socket.on('disconnect', () => set({ net: { ...get().net, connected: false, reconnecting: true } }));
  socket.on('connect_error', (err) => {
    set({ net: { ...get().net, connected: false, reconnecting: true } });
    if (err.message === 'unauthorized') location.reload();
  });
  setInterval(() => socket.connected && void syncClock(), 60_000);

  socket.on('server:hello', (p: { buildId: string }) => {
    if (p.buildId !== 'dev' && __BUILD_ID__ !== 'dev' && p.buildId !== __BUILD_ID__) {
      toast(`New update from ${get().config?.devName ?? 'the developer'} — tap to reload`, {
        kind: 'update', sticky: true, action: { label: 'Reload', run: () => location.reload() },
      });
    }
  });

  socket.on('round:betting', (p: any) => {
    patchRoom(p.roomId, (r) => ({
      phase: 'BETTING', roundId: p.roundId, roundNumber: p.roundNumber, bettingEndsAt: p.bettingEndsAt,
      flightStartedAt: null, crashedX100: null, crashedAt: null, prevHash: p.prevHash, houseEdgeBps: p.houseEdgeBps,
      doublingMs: p.doublingMs, live: Object.fromEntries((p.live as LiveBet[]).map((b) => [b.key, b])), totals: p.totals,
      myBets: r.myBets.filter((b) => b.status === 'QUEUED' || (b.status === 'ACTIVE' && b.roundNumber === p.roundNumber)),
    }));
    if (p.roomId === get().roomId) runAutoBets(p.roomId);
  });

  socket.on('round:flying', (p: any) => {
    patchRoom(p.roomId, () => ({ phase: 'FLYING', flightStartedAt: p.flightStartedAt, doublingMs: p.doublingMs }));
    if (p.roomId === get().roomId) play('liftoff');
  });

  socket.on('round:crashed', (p: any) => {
    patchRoom(p.roomId, (r) => ({
      phase: 'CRASHED', crashedX100: p.crashX100, crashedAt: p.crashedAt, totals: p.totals,
      history: [{ roundId: p.roundId, number: p.roundNumber, crashX100: p.crashX100, hash: p.hash, houseEdgeBps: p.houseEdgeBps }, ...r.history].slice(0, 30),
    }));
    if (p.roomId === get().roomId) play('crash');
  });

  socket.on('bets:delta', (p: { roomId: RoomId; roundId: number; items: LiveBet[]; totals: any }) => {
    patchRoom(p.roomId, (r) => {
      if (r.roundId !== p.roundId) return {};
      const live = { ...r.live };
      for (const it of p.items) {
        if (it.removed) delete live[it.key];
        else live[it.key] = it;
      }
      return { live, totals: p.totals };
    });
  });

  socket.on('bet:update', (bet: BetView) => {
    const prev = get().rooms[bet.roomId]?.myBets.find((b) => b.id === bet.id);
    upsertMyBet(bet);
    if (bet.status === 'WON' && prev?.status !== 'WON') {
      const big = (bet.cashedX100 ?? 0) >= 5000;
      play(big ? 'bigwin' : 'cashout');
      toast(`Cashed out at ${fx(bet.cashedX100!)} · +${credits(bet.payout)}`, { kind: 'success' });
      if (big) window.dispatchEvent(new CustomEvent('liftoff:bigwin'));
      if ((bet.cashedX100 ?? 0) > get().bestX100) set({ bestX100: bet.cashedX100! });
    }
  });

  socket.on('wallet:balance', (p: { balance: number }) => set({ balance: p.balance }));

  socket.on('notable:win', (p: { roomId: string; name: string; kind: string; x100: number; payout: number }) => {
    if (p.kind === get().user?.role) return;
    const who = p.kind === 'bot' ? `${p.name} (bot)` : p.name;
    if (p.x100 >= 5000) toast(`🚀 ${who} cashed out at ${fx(p.x100)}!`, { ttl: 3000 });
  });

  socket.on('chat:message', (m: ChatMessage) => {
    const s = get();
    if (s.chat.messages.some((x) => x.id === m.id)) return;
    const mine = m.senderId === s.user?.id && m.kind === 'text';
    const visible = s.chatOpen || s.screen === 'chat';
    set({ chat: { ...s.chat, messages: [...s.chat.messages, m], otherTypingUntil: mine ? s.chat.otherTypingUntil : 0, unread: mine || visible ? s.chat.unread : s.chat.unread + 1 } });
    if (!mine) {
      play('msg');
      if (!visible && m.kind === 'text') toast(`💬 ${s.other?.name}: ${m.body || 'sent an image'}`.slice(0, 90), { action: { label: 'Open', run: () => openChat() } });
      notifyBrowser(m);
    }
    updateTitle();
  });
  socket.on('chat:typing', () => set({ chat: { ...get().chat, otherTypingUntil: Date.now() + 3500 } }));
  socket.on('chat:read', (p: { upToId: number; readAt: number }) => {
    const s = get();
    set({ chat: { ...s.chat, messages: s.chat.messages.map((m) => (m.senderId === s.user?.id && m.id <= p.upToId && !m.readAt ? { ...m, readAt: p.readAt } : m)) } });
  });
  socket.on('chat:unread', (p: { count: number }) => {
    set({ chat: { ...get().chat, unread: p.count } });
    updateTitle();
  });
  socket.on('presence:update', (p) => set({ other: p }));
  socket.on('reaction:show', (p: { emoji: string; from: string; self?: boolean }) => {
    window.dispatchEvent(new CustomEvent('liftoff:reaction', { detail: p }));
  });
  socket.on('changelog:new', (entry: ChangelogEntry) => {
    set({ changelog: [entry, ...get().changelog.filter((c) => c.id !== entry.id)] });
    if (get().user?.role === 'client') {
      play('gift');
      toast(`🎁 New from ${get().config?.devName}: ${entry.title}`, { kind: 'gift', ttl: 7000, action: { label: 'See', run: () => set({ modal: { type: 'whatsnew' } }) } });
    }
  });
  socket.on('features:update', (f: FeaturesState) => {
    const before = get().features;
    set({ features: f });
    const newlyUnlocked = f.boxes.filter((b) => b.unlocked && !before.boxes.find((x) => x.key === b.key)?.unlocked);
    for (const b of newlyUnlocked) {
      if (get().user?.role === 'client') {
        play('gift');
        toast(`🎁 Your ${b.day} gift box is ready to open!`, { kind: 'gift', ttl: 8000, action: { label: 'Open', run: () => set({ modal: { type: 'gift', key: b.key } }) } });
      }
    }
    if (f.flags.includes('turbo') && !get().rooms.turbo) void joinRooms();
    if (!f.flags.includes('xray') && get().xray) set({ xray: false });
    refreshTheme();
  });
  socket.on('settings:updated', (p: { roomId: RoomId; settings: any; pending: any }) => {
    patchRoom(p.roomId, () => ({ settings: p.settings, pendingSettings: p.pending }));
  });
  socket.on('prefs:update', (prefs: Record<string, any>) => {
    set({ prefs });
    setAudio(prefs.volume ?? 0.6, !!prefs.muted);
    refreshTheme();
  });
  socket.on('characters:update', (list: SavedCharacter[]) => set({ characters: list }));
  socket.on('other-character:update', (c) => set({ otherCharacter: c }));
  socket.on('brand:update', (b) => {
    set({ brand: b });
    refreshTheme();
  });
}

function notifyBrowser(m: ChatMessage) {
  if (!document.hidden || !('Notification' in window) || Notification.permission !== 'granted') return;
  try {
    new Notification(get().other?.name ?? 'New message', { body: m.body || 'Sent an image', silent: false });
  } catch {
    /* ignore */
  }
}

export function updateTitle() {
  const s = get();
  const base = s.config?.brandName ?? 'LIFTOFF';
  document.title = s.chat.unread > 0 ? `(${s.chat.unread}) ${base}` : base;
}

// ───────────────────────── actions ─────────────────────────

let reqCounter = 0;

export async function placeBet(roomId: RoomId, slot: Slot, amount: number, autoX100: number | null) {
  const res = await emitAck<{ ok: boolean; bet?: BetView; error?: string }>('bet:place', {
    roomId, slot, amount, autoX100, reqId: `${Date.now()}-${++reqCounter}`,
  });
  if (!res.ok) throw new Error(res.error);
  upsertMyBet(res.bet!);
  play('bet');
  return res.bet!;
}

export async function cancelBet(roomId: RoomId, slot: Slot) {
  const res = await emitAck<{ ok: boolean; bet?: BetView; error?: string }>('bet:cancel', { roomId, slot });
  if (!res.ok) throw new Error(res.error);
  upsertMyBet(res.bet!);
  play('cancel');
}

export async function cashOut(roomId: RoomId, slot: Slot) {
  const res = await emitAck<{ ok: boolean; bet?: BetView; error?: string }>('bet:cashout', { roomId, slot });
  if (!res.ok) throw new Error(res.error);
  upsertMyBet(res.bet!);
  return res.bet!;
}

function runAutoBets(roomId: RoomId) {
  const s = get();
  for (const slot of ['A', 'B'] as Slot[]) {
    if (!s.autoBet[`${roomId}:${slot}`]) continue;
    const busy = s.rooms[roomId]?.myBets.some((b) => b.slot === slot && (b.status === 'QUEUED' || (b.status === 'ACTIVE' && b.cashedX100 === null)));
    if (busy) continue;
    const amount = Number(s.prefs[`amount${slot}`] ?? 1000);
    const auto = s.prefs[`autoOn${slot}`] ? Math.round(Number(s.prefs[`autoX${slot}`] ?? 2) * 100) : null;
    if (s.balance < amount) {
      set({ autoBet: { ...get().autoBet, [`${roomId}:${slot}`]: false } });
      toast('Auto bet stopped — not enough credits', { kind: 'error' });
      continue;
    }
    placeBet(roomId, slot, amount, auto).catch((e) => {
      set({ autoBet: { ...get().autoBet, [`${roomId}:${slot}`]: false } });
      toast(e.message, { kind: 'error' });
    });
  }
}

export async function loadChat(before?: number) {
  const res = await api<{ messages: ChatMessage[]; hasMore: boolean }>(`/api/chat${before ? `?before=${before}` : ''}`);
  const s = get();
  const merged = before ? [...res.messages, ...s.chat.messages] : res.messages;
  set({ chat: { ...s.chat, messages: merged, hasMore: res.hasMore, loaded: true } });
}

export async function sendChat(body: string, image?: string) {
  const res = await emitAck<{ ok: boolean; message?: ChatMessage; error?: string }>('chat:send', { body, image }, 15000);
  if (!res.ok) throw new Error(res.error);
}

let lastTyping = 0;
export function sendTyping() {
  if (Date.now() - lastTyping < 2000) return;
  lastTyping = Date.now();
  socket?.emit('chat:typing');
}

export function markChatRead() {
  const s = get();
  const lastOther = [...s.chat.messages].reverse().find((m) => m.senderId !== s.user?.id);
  if (lastOther && s.chat.unread > 0) socket?.emit('chat:read', { upToId: lastOther.id });
  if (s.chat.unread) set({ chat: { ...s.chat, unread: 0 } });
  updateTitle();
}

export function openChat() {
  if (window.innerWidth < 900) navigate('chat');
  else {
    set({ chatOpen: true });
    savePrefs({ chatOpen: true });
  }
}

export function sendReaction(emoji: string) {
  socket?.emit('reaction:send', { emoji });
}

let prefTimer: ReturnType<typeof setTimeout> | null = null;
let pendingPrefs: Record<string, unknown> = {};
export function savePrefs(patch: Record<string, unknown>) {
  set({ prefs: { ...get().prefs, ...patch } });
  pendingPrefs = { ...pendingPrefs, ...patch };
  if (prefTimer) clearTimeout(prefTimer);
  prefTimer = setTimeout(() => {
    const body = pendingPrefs;
    pendingPrefs = {};
    api('/api/prefs', { method: 'PUT', body }).catch(() => {});
  }, 400);
}

export function switchRoom(roomId: RoomId) {
  if (roomId === 'turbo' && !hasFlag('turbo')) return;
  set({ roomId });
  savePrefs({ roomId });
}

export function navigate(screen: string) {
  const target = screen.replace(/^#?\/?/, '');
  if (location.hash !== `#/${target}`) location.hash = `#/${target}`;
}

export function reportScreen(screen: string) {
  socket?.emit('presence:screen', { screen });
}

export { serverNow };
