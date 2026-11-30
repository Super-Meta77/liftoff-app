/**
 * Provably fair crash math — the single source of truth.
 * Imported by the server (to run rounds) and the browser (to verify them).
 *
 * Hash chain: chain[0] = seed, chain[i] = sha256(chain[i-1]).
 * Round n (1-based) uses chain[length - n]. The commitment chain[length]
 * is published before round 1, so sha256(hash of round n) === hash of round n-1.
 *
 * Crash point: X = first 52 bits of HMAC-SHA256(key = roundHash, msg = salt) / 2^52
 *              crash = max(1.00, floor(100 * (1 - edge) / (1 - X)) / 100)
 * => P(crash >= m) = (1 - edge) / m, so RTP = 1 - edge for every cash-out strategy.
 */
import { sha256 } from '@noble/hashes/sha256';
import { hmac } from '@noble/hashes/hmac';
import { bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils';

export const MAX_CRASH_X100 = 1_000_000; // 10,000.00x cap

export function sha256Hex(hex: string): string {
  return bytesToHex(sha256(hexToBytes(hex)));
}

export function sha256Text(text: string): string {
  return bytesToHex(sha256(utf8ToBytes(text)));
}

/** Per-room seed derived from the master chain seed. */
export function roomSeed(chainSeed: string, roomId: string): string {
  return sha256Text(`${chainSeed}:${roomId}`);
}

/** Returns chain[0..length]; chain[length] is the public commitment. */
export function generateChain(seedHex: string, length: number): string[] {
  const chain = new Array<string>(length + 1);
  let cur = hexToBytes(seedHex);
  chain[0] = bytesToHex(cur);
  for (let i = 1; i <= length; i++) {
    cur = sha256(cur);
    chain[i] = bytesToHex(cur);
  }
  return chain;
}

export function hashForRound(chain: string[], roundNumber: number): string {
  const length = chain.length - 1;
  if (roundNumber < 1 || roundNumber > length) throw new Error('Hash chain exhausted');
  return chain[length - roundNumber];
}

/** True if `hash` is the pre-image of `previousHash` (previous round's hash, or the commitment for round 1). */
export function verifyLink(hash: string, previousHash: string): boolean {
  return sha256Hex(hash) === previousHash;
}

export function crashPointX100(hashHex: string, salt: string, houseEdgeBps: number): number {
  const h = bytesToHex(hmac(sha256, hexToBytes(hashHex), utf8ToBytes(salt)));
  const r = parseInt(h.slice(0, 13), 16); // 52 bits
  const X = r / 2 ** 52;
  const raw = (1 - houseEdgeBps / 10000) / (1 - X);
  const x100 = Math.max(100, Math.floor(raw * 100));
  return Math.min(x100, MAX_CRASH_X100);
}

/** Growth constant per ms for a given doubling time. */
export function growthK(doublingMs: number): number {
  return Math.LN2 / doublingMs;
}

/** Exact (float) multiplier at elapsed ms. */
export function multiplierAt(elapsedMs: number, doublingMs: number): number {
  return Math.exp(growthK(doublingMs) * Math.max(0, elapsedMs));
}

/** Multiplier at elapsed ms, floored to hundredths (x100 integer). */
export function multiplierX100At(elapsedMs: number, doublingMs: number): number {
  return Math.max(100, Math.floor(multiplierAt(elapsedMs, doublingMs) * 100 + 1e-9));
}

/** Milliseconds of flight needed to reach a multiplier. */
export function timeToReachMs(x100: number, doublingMs: number): number {
  return Math.log(x100 / 100) / growthK(doublingMs);
}

export function formatX(x100: number): string {
  return (x100 / 100).toFixed(2) + 'x';
}
