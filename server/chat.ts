import { all, get, run } from './db';
import { hub } from './hub';
import { allUsers, otherUser, userByRole, type UserRow } from './users';
import type { ChatMessage, PresenceInfo, SystemCard } from '../shared/types';

interface MsgRow {
  id: number;
  sender_id: number;
  kind: 'text' | 'system';
  body: string;
  card: string | null;
  has_image: number;
  created_at: number;
  read_at: number | null;
}

const COLS = 'id, sender_id, kind, body, card, (image IS NOT NULL) AS has_image, created_at, read_at';
const MAX_IMAGE_CHARS = 2_000_000; // ~1.5 MB binary as base64

function toMessage(r: MsgRow): ChatMessage {
  return {
    id: r.id, senderId: r.sender_id, kind: r.kind, body: r.body,
    card: r.card ? (JSON.parse(r.card) as SystemCard) : null,
    imageUrl: r.has_image ? `/api/chat/image/${r.id}` : null,
    createdAt: r.created_at, readAt: r.read_at,
  };
}

export function chatHistory(beforeId: number | null, limit = 40): { messages: ChatMessage[]; hasMore: boolean } {
  const rows = beforeId
    ? all<MsgRow>(`SELECT ${COLS} FROM chat_messages WHERE id < ? ORDER BY id DESC LIMIT ?`, beforeId, limit + 1)
    : all<MsgRow>(`SELECT ${COLS} FROM chat_messages ORDER BY id DESC LIMIT ?`, limit + 1);
  const hasMore = rows.length > limit;
  return { messages: rows.slice(0, limit).reverse().map(toMessage), hasMore };
}

export function unreadCount(user: UserRow): number {
  return get<{ n: number }>(
    'SELECT COUNT(*) AS n FROM chat_messages WHERE sender_id != ? AND read_at IS NULL', user.id,
  )?.n ?? 0;
}

function broadcast(msg: ChatMessage) {
  for (const u of allUsers()) hub.toUser(u.id, 'chat:message', msg);
}

export function sendMessage(user: UserRow, input: { body?: unknown; image?: unknown }): ChatMessage {
  const body = typeof input.body === 'string' ? input.body.trim().slice(0, 4000) : '';
  let image: string | null = null;
  if (typeof input.image === 'string' && input.image) {
    if (!/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(input.image)) throw new Error('Unsupported image');
    if (input.image.length > MAX_IMAGE_CHARS) throw new Error('Image is too large (max 1.5 MB)');
    image = input.image;
  }
  if (!body && !image) throw new Error('Empty message');
  const res = run(
    "INSERT INTO chat_messages (sender_id, kind, body, image, created_at) VALUES (?, 'text', ?, ?, ?)",
    user.id, body, image, Date.now(),
  );
  const msg = toMessage(get<MsgRow>(`SELECT ${COLS} FROM chat_messages WHERE id = ?`, Number(res.lastInsertRowid))!);
  broadcast(msg);
  return msg;
}

/** System cards appear in the thread for both users (sent "by" the developer). */
export function postSystem(card: SystemCard, body = '') {
  const dev = userByRole('developer');
  const res = run(
    "INSERT INTO chat_messages (sender_id, kind, body, card, created_at, read_at) VALUES (?, 'system', ?, ?, ?, NULL)",
    dev.id, body, JSON.stringify(card), Date.now(),
  );
  broadcast(toMessage(get<MsgRow>(`SELECT ${COLS} FROM chat_messages WHERE id = ?`, Number(res.lastInsertRowid))!));
}

export function markRead(user: UserRow, upToId: number) {
  const now = Date.now();
  const res = run(
    'UPDATE chat_messages SET read_at = ? WHERE sender_id != ? AND read_at IS NULL AND id <= ?', now, user.id, upToId,
  );
  if (Number(res.changes) > 0) {
    const other = otherUser(user);
    hub.toUser(other.id, 'chat:read', { upToId, readAt: now, readerId: user.id });
    hub.toUser(user.id, 'chat:unread', { count: unreadCount(user) });
  }
}

export function chatImage(id: number): { mime: string; data: Buffer } | null {
  const row = get<{ image: string | null }>('SELECT image FROM chat_messages WHERE id = ?', id);
  if (!row?.image) return null;
  const m = /^data:(image\/[a-z]+);base64,(.*)$/.exec(row.image);
  if (!m) return null;
  return { mime: m[1], data: Buffer.from(m[2], 'base64') };
}

// ───────────────────────── presence ─────────────────────────

const screens = new Map<number, string>();

export function setScreen(userId: number, screen: string) {
  screens.set(userId, screen.slice(0, 40));
  pushPresence(userId);
}

export function presenceOf(user: UserRow): PresenceInfo {
  const online = hub.socketsOfUser(user.id) > 0;
  const fresh = get<{ last_seen_at: number | null }>('SELECT last_seen_at FROM users WHERE id = ?', user.id);
  return {
    userId: user.id, name: user.name, role: user.role, online,
    lastSeenAt: fresh?.last_seen_at ?? null, screen: online ? screens.get(user.id) ?? null : null,
  };
}

export function pushPresence(userId: number) {
  const user = allUsers().find((u) => u.id === userId);
  if (!user) return;
  const info = presenceOf(user);
  hub.toUser(otherUser(user).id, 'presence:update', info);
}
