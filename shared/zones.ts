export interface Zone {
  key: string;
  name: string;
  emoji: string;
  fromX100: number;
}

/** Altitude zones by multiplier. */
export const ZONES: Zone[] = [
  { key: 'city', name: 'City', emoji: '🏙️', fromX100: 100 },
  { key: 'clouds', name: 'Clouds', emoji: '☁️', fromX100: 200 },
  { key: 'strato', name: 'Stratosphere', emoji: '🌤️', fromX100: 500 },
  { key: 'space', name: 'Space', emoji: '🚀', fromX100: 2000 },
  { key: 'moon', name: 'The Moon', emoji: '🌕', fromX100: 10000 },
  { key: 'galaxy', name: 'New Galaxy', emoji: '🌌', fromX100: 100000 },
];

export function zoneIndexFor(x100: number): number {
  let idx = 0;
  for (let i = 0; i < ZONES.length; i++) if (x100 >= ZONES[i].fromX100) idx = i;
  return idx;
}

/** Continuous zone position (e.g. 1.5 = halfway through zone 1 in log space). */
export function zonePosition(mult: number): number {
  const x = Math.max(1, mult) * 100;
  const i = zoneIndexFor(x);
  const from = ZONES[i].fromX100;
  const to = ZONES[i + 1]?.fromX100 ?? from * 10;
  const f = Math.log(x / from) / Math.log(to / from);
  return i + Math.min(1, Math.max(0, f));
}
