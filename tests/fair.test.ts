import { describe, expect, it } from 'vitest';
import {
  crashPointX100, generateChain, hashForRound, multiplierX100At, sha256Hex,
  timeToReachMs, verifyLink, roomSeed,
} from '../shared/fair';

const SEED = 'a'.repeat(64);

describe('hash chain', () => {
  it('links every round back to the commitment', () => {
    const chain = generateChain(SEED, 1000);
    const commitment = chain[1000];
    expect(verifyLink(hashForRound(chain, 1), commitment)).toBe(true);
    for (let n = 2; n <= 1000; n++) {
      expect(verifyLink(hashForRound(chain, n), hashForRound(chain, n - 1))).toBe(true);
    }
    expect(sha256Hex(chain[0])).toBe(chain[1]);
  });

  it('derives distinct room seeds', () => {
    expect(roomSeed('x', 'main')).not.toBe(roomSeed('x', 'turbo'));
  });
});

describe('crash point', () => {
  it('is deterministic', () => {
    const h = generateChain(SEED, 5)[3];
    expect(crashPointX100(h, 'salt', 300)).toBe(crashPointX100(h, 'salt', 300));
  });

  it('delivers RTP ≈ 1 - edge for any cash-out target (1M rounds)', () => {
    const N = 1_000_000;
    const chain = generateChain(roomSeed(SEED, 'rtp'), N);
    const targets = [150, 200, 1000];
    const wins = targets.map(() => 0);
    let instant = 0;
    for (let n = 1; n <= N; n++) {
      const c = crashPointX100(chain[N - n], 'public-salt', 300);
      if (c === 100) instant++;
      targets.forEach((t, i) => { if (c >= t) wins[i]++; });
    }
    targets.forEach((t, i) => {
      const rtp = (wins[i] * t) / 100 / N;
      expect(Math.abs(rtp - 0.97)).toBeLessThan(0.003 * (t / 100)); // tolerance scales with variance
    });
    // P(crash < 1.01) = 1 - 0.97/1.01 ≈ 3.96%
    expect(instant / N).toBeGreaterThan(0.035);
    expect(instant / N).toBeLessThan(0.044);
  }, 60_000);
});

describe('curve', () => {
  it('multiplier and time are inverses', () => {
    for (const x of [101, 150, 200, 1000, 10000, 100000]) {
      const t = timeToReachMs(x, 6000);
      expect(Math.abs(multiplierX100At(t + 0.01, 6000) - x)).toBeLessThanOrEqual(1);
    }
    expect(multiplierX100At(6000, 6000)).toBe(200);
  });
});
