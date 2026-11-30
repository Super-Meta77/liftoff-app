export type Role = 'client' | 'developer';
export type Phase = 'BETTING' | 'FLYING' | 'CRASHED';
export type Slot = 'A' | 'B';
export type RoomId = 'main' | 'turbo';
export type BetStatus = 'QUEUED' | 'ACTIVE' | 'WON' | 'LOST' | 'REFUNDED' | 'CANCELLED';

/** Amounts are integer cents of a credit (100 = 1.00). Multipliers are x100 integers (250 = 2.50x). */
export interface RoomSettings {
  houseEdgeBps: number;
  bettingMs: number;
  crashedMs: number;
  doublingMs: number;
  maxBet: number;
  maxWin: number;
  botsEnabled: boolean;
  botCount: number;
}

export interface BetView {
  id: string;
  roomId: RoomId;
  slot: Slot;
  amount: number;
  autoX100: number | null;
  status: BetStatus;
  cashedX100: number | null;
  payout: number;
  roundNumber: number | null;
}

export interface LiveBet {
  key: string;
  name: string;
  kind: 'bot' | Role;
  color: string;
  amount: number;
  cashedX100: number | null;
  payout: number;
  removed?: boolean;
}

export interface HistoryItem {
  roundId: number;
  number: number;
  crashX100: number;
  hash: string;
  houseEdgeBps: number;
}

export interface LiveTotals {
  players: number;
  totalBet: number;
  activeAmount: number; // not yet cashed out (risk exposure base)
  cashedCount: number;
}

export interface RoomSnapshot {
  roomId: RoomId;
  phase: Phase;
  roundId: number;
  roundNumber: number;
  bettingEndsAt: number;
  flightStartedAt: number | null;
  crashedX100: number | null;
  crashedAt: number | null;
  doublingMs: number;
  prevHash: string;
  houseEdgeBps: number;
  salt: string;
  commitment: string;
  history: HistoryItem[];
  live: LiveBet[];
  totals: LiveTotals;
  myBets: BetView[];
  settings: RoomSettings;
  pendingSettings: Partial<RoomSettings> | null;
}

export interface ChatMessage {
  id: number;
  senderId: number;
  kind: 'text' | 'system';
  body: string;
  card: SystemCard | null;
  imageUrl: string | null;
  createdAt: number;
  readAt: number | null;
}

export type SystemCard =
  | { type: 'changelog'; version: string; title: string }
  | { type: 'gift'; box: string; title: string }
  | { type: 'welcome' }
  | { type: 'notice'; text: string };

export interface GiftBoxState {
  key: 'fri' | 'sat' | 'sun' | 'mon';
  title: string;
  day: string;
  unlockAt: number;
  unlocked: boolean;
  opened: boolean;
  contents: { flag: string; title: string; text: string; link: string }[];
}

export interface FeaturesState {
  boxes: GiftBoxState[];
  flags: string[];
}

export interface ChangelogEntry {
  id: number;
  version: string;
  title: string;
  body: string;
  createdAt: number;
  seen: boolean;
}

export interface PresenceInfo {
  userId: number;
  name: string;
  role: Role;
  online: boolean;
  lastSeenAt: number | null;
  screen: string | null;
}
