import { create } from 'zustand';
import type {
  BetView, ChangelogEntry, ChatMessage, FeaturesState, LiveBet, LiveTotals, PresenceInfo, Role, RoomId, RoomSnapshot,
} from '../../shared/types';
import type { CharacterConfig } from '../character/parts';

export interface SavedCharacter {
  id: number;
  config: CharacterConfig;
  active: boolean;
}

export interface RoomState extends Omit<RoomSnapshot, 'live'> {
  live: Record<string, LiveBet>;
}

export interface Toast {
  id: number;
  text: string;
  kind?: 'info' | 'success' | 'error' | 'gift' | 'update';
  action?: { label: string; run: () => void };
  sticky?: boolean;
}

export type Screen = 'play' | 'studio' | 'casino' | 'report' | 'dev' | 'fair' | 'cup' | 'bets' | 'chat' | 'more';

export type Modal =
  | { type: 'round'; roundId: number; roomId: RoomId }
  | { type: 'whatsnew' }
  | { type: 'welcome' }
  | { type: 'gift'; key: string }
  | { type: 'themes' }
  | { type: 'thanks' }
  | { type: 'reality'; minutes: number; net: number }
  | null;

export interface Welcome {
  since: number;
  rounds: number;
  botBets: number;
  ggr: number | null;
  biggest: { name: string; kind: string; x100: number; payout: number } | null;
  highest: { name: string; kind: string; x100: number; payout: number } | null;
  updates: string[];
}

export interface Brand {
  logo: string;
  palette: string[] | null;
}

export interface AppConfig {
  brandName: string;
  clientName: string;
  devName: string;
  clientTz: string;
  buildId: string;
  startingBalance: number;
  minBet: number;
}

export interface State {
  booted: boolean;
  bootError: string | null;
  user: { id: number; role: Role; name: string } | null;
  other: PresenceInfo | null;
  config: AppConfig | null;
  balance: number;
  prefs: Record<string, any>;
  characters: SavedCharacter[];
  otherCharacter: CharacterConfig | null;
  brand: Brand | null;
  features: FeaturesState;
  rooms: Partial<Record<RoomId, RoomState>>;
  roomId: RoomId;
  bestX100: number;
  chat: { messages: ChatMessage[]; hasMore: boolean; loaded: boolean; otherTypingUntil: number; unread: number };
  changelog: ChangelogEntry[];
  welcome: Welcome | null;
  clock: { offset: number; rtt: number };
  net: { connected: boolean; reconnecting: boolean; events: { t: number; ev: string; info?: string }[]; msgTimes: number[] };
  screen: Screen;
  chatOpen: boolean;
  modal: Modal;
  toasts: Toast[];
  xray: boolean;
  autoBet: Record<string, boolean>;
  sessionStart: number;
  sessionStartBalance: number;
}

export const useStore = create<State>(() => ({
  booted: false,
  bootError: null,
  user: null,
  other: null,
  config: null,
  balance: 0,
  prefs: {},
  characters: [],
  otherCharacter: null,
  brand: null,
  features: { boxes: [], flags: [] },
  rooms: {},
  roomId: 'main',
  bestX100: 0,
  chat: { messages: [], hasMore: false, loaded: false, otherTypingUntil: 0, unread: 0 },
  changelog: [],
  welcome: null,
  clock: { offset: 0, rtt: 0 },
  net: { connected: false, reconnecting: false, events: [], msgTimes: [] },
  screen: 'play',
  chatOpen: true,
  modal: null,
  toasts: [],
  xray: false,
  autoBet: {},
  sessionStart: Date.now(),
  sessionStartBalance: 0,
}));

export const set = useStore.setState;
export const get = useStore.getState;

export const serverNow = () => Date.now() + get().clock.offset;
export const hasFlag = (flag: string) => get().features.flags.includes(flag);
export const useFlag = (flag: string) => useStore((s) => s.features.flags.includes(flag));

export function toRoomState(snap: RoomSnapshot): RoomState {
  const live: Record<string, LiveBet> = {};
  for (const b of snap.live) live[b.key] = b;
  return { ...snap, live };
}

export function patchRoom(roomId: RoomId, fn: (r: RoomState) => Partial<RoomState>) {
  const r = get().rooms[roomId];
  if (!r) return;
  set({ rooms: { ...get().rooms, [roomId]: { ...r, ...fn(r) } } });
}

export function upsertMyBet(bet: BetView) {
  patchRoom(bet.roomId, (r) => {
    const rest = r.myBets.filter((b) => b.id !== bet.id);
    if (bet.status === 'CANCELLED' || bet.status === 'REFUNDED') return { myBets: rest };
    return { myBets: [...rest, bet] };
  });
}

let toastId = 1;
export function toast(text: string, opts: Omit<Toast, 'id' | 'text'> & { ttl?: number } = {}) {
  const id = toastId++;
  set({ toasts: [...get().toasts.slice(-3), { id, text, ...opts }] });
  if (!opts.sticky) setTimeout(() => dismissToast(id), opts.ttl ?? 3800);
  return id;
}
export function dismissToast(id: number) {
  set({ toasts: get().toasts.filter((t) => t.id !== id) });
}

export function logEvent(ev: string, info?: string) {
  const s = get();
  const now = Date.now();
  const msgTimes = [...s.net.msgTimes.filter((t) => now - t < 5000), now];
  const events = ev === 'bets:delta' ? s.net.events : [{ t: now, ev, info }, ...s.net.events].slice(0, 14);
  set({ net: { ...s.net, events, msgTimes } });
}

export type { LiveTotals };
