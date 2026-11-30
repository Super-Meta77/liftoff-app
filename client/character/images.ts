import { buildCharacterSvg, svgDataUrl } from './svg';
import { defaultCharacter, MOODS, TRAIL_ORIGIN, type CharacterConfig, type Mood } from './parts';
import { get } from '../lib/store';

const cache = new Map<string, HTMLImageElement>();

function keyOf(c: CharacterConfig, mood: Mood, logo: string | null) {
  return JSON.stringify(c) + '|' + mood + '|' + (c.showLogo && logo ? logo.length + logo.slice(-24) : '');
}

export function mascotImage(c: CharacterConfig, mood: Mood): HTMLImageElement {
  const logo = get().brand?.logo ?? null;
  const k = keyOf(c, mood, logo);
  let img = cache.get(k);
  if (!img) {
    img = new Image();
    img.decoding = 'async';
    img.src = svgDataUrl(buildCharacterSvg(c, mood, logo));
    cache.set(k, img);
    if (cache.size > 400) cache.delete(cache.keys().next().value as string);
  }
  return img;
}

export function preloadMoods(c: CharacterConfig) {
  for (const m of MOODS) mascotImage(c, m);
}

export function myCharacter(): CharacterConfig {
  const s = get();
  const active = s.characters.find((c) => c.active);
  return active?.config ?? defaultCharacter(s.user?.name ?? 'Pilot');
}

export function trailOrigin(c: CharacterConfig): [number, number] {
  return TRAIL_ORIGIN[c.vehicle] ?? [73, 160];
}
