/**
 * Character parts registry. Every option here is original art drawn in code.
 * To add a new part: add an entry to the relevant list and a case in svg.ts.
 */
export interface CharacterConfig {
  body: 'pilot' | 'astronaut' | 'robot' | 'fox';
  vehicle: 'jetpack' | 'board' | 'cart';
  hat: 'none' | 'aviator' | 'cap' | 'beanie' | 'party' | 'crown' | 'santa' | 'headphones';
  eyewear: 'none' | 'goggles' | 'sunglasses' | 'visor';
  neck: 'none' | 'scarf' | 'cape';
  trail: TrailType;
  primary: string;
  secondary: string;
  accent: string;
  skin: string;
  name: string;
  showLogo: boolean;
  golden?: boolean;
}

export type TrailType = 'fire' | 'coins' | 'stars' | 'neon' | 'confetti' | 'snow';
export type Mood = 'happy' | 'focused' | 'excited' | 'scared' | 'starstruck' | 'dizzy';
export const MOODS: Mood[] = ['happy', 'focused', 'excited', 'scared', 'starstruck', 'dizzy'];

export const PARTS = {
  body: [
    { id: 'pilot', label: 'Pilot' },
    { id: 'astronaut', label: 'Astronaut' },
    { id: 'robot', label: 'Robot' },
    { id: 'fox', label: 'Fox' },
  ],
  vehicle: [
    { id: 'jetpack', label: 'Jetpack' },
    { id: 'board', label: 'Rocket board' },
    { id: 'cart', label: 'Cart rocket' },
  ],
  hat: [
    { id: 'none', label: 'None' },
    { id: 'aviator', label: 'Aviator' },
    { id: 'cap', label: 'Cap' },
    { id: 'beanie', label: 'Beanie' },
    { id: 'party', label: 'Party hat' },
    { id: 'crown', label: 'Crown' },
    { id: 'santa', label: 'Holiday hat' },
    { id: 'headphones', label: 'Headphones' },
  ],
  eyewear: [
    { id: 'none', label: 'None' },
    { id: 'goggles', label: 'Goggles' },
    { id: 'sunglasses', label: 'Shades' },
    { id: 'visor', label: 'Neon visor' },
  ],
  neck: [
    { id: 'none', label: 'None' },
    { id: 'scarf', label: 'Scarf' },
    { id: 'cape', label: 'Cape' },
  ],
  trail: [
    { id: 'fire', label: 'Fire' },
    { id: 'coins', label: 'Coins' },
    { id: 'stars', label: 'Stars' },
    { id: 'neon', label: 'Neon' },
    { id: 'confetti', label: 'Confetti' },
    { id: 'snow', label: 'Snow' },
  ],
} as const;

export const SKINS = ['#f8d5b8', '#eabf97', '#c68642', '#8d5524'];
export const SWATCHES = [
  '#3a86ff', '#7c5cff', '#ff006e', '#ff4d6d', '#fb5607', '#ffbe0b', '#2ee59d', '#22d3ee',
  '#00b4d8', '#e63946', '#f4a261', '#ffffff', '#1d1d1f', '#c9a227', '#ff9ec7', '#6a994e',
];

export function defaultCharacter(name: string): CharacterConfig {
  return {
    body: 'pilot', vehicle: 'jetpack', hat: 'aviator', eyewear: 'goggles', neck: 'scarf', trail: 'fire',
    primary: '#3a86ff', secondary: '#ff4d6d', accent: '#ffbe0b', skin: SKINS[0],
    name: `Captain ${name}`.slice(0, 16), showLogo: false,
  };
}

export const PRESETS: { label: string; config: Partial<CharacterConfig> }[] = [
  { label: 'Classic pilot', config: { body: 'pilot', vehicle: 'jetpack', hat: 'aviator', eyewear: 'goggles', neck: 'scarf', trail: 'fire', primary: '#3a86ff', secondary: '#ff4d6d', accent: '#ffbe0b' } },
  { label: 'Doorbuster', config: { body: 'pilot', vehicle: 'cart', hat: 'cap', eyewear: 'sunglasses', neck: 'none', trail: 'coins', primary: '#1d1d1f', secondary: '#ffc531', accent: '#ff3b3b' } },
  { label: 'Moonwalker', config: { body: 'astronaut', vehicle: 'jetpack', hat: 'none', eyewear: 'none', neck: 'none', trail: 'stars', primary: '#7c5cff', secondary: '#22d3ee', accent: '#ffbe0b' } },
  { label: 'Neon bot', config: { body: 'robot', vehicle: 'board', hat: 'headphones', eyewear: 'none', neck: 'none', trail: 'neon', primary: '#00b4d8', secondary: '#ff00e5', accent: '#39ff14' } },
  { label: 'Snow fox', config: { body: 'fox', vehicle: 'board', hat: 'santa', eyewear: 'none', neck: 'scarf', trail: 'snow', primary: '#fb5607', secondary: '#3a86ff', accent: '#ffffff' } },
];

export const GOLDEN: Partial<CharacterConfig> = {
  primary: '#c9a227', secondary: '#ffd166', accent: '#fff3b0', hat: 'crown', trail: 'coins', golden: true,
};

/** Where the trail comes out (viewBox coordinates, 0–200). */
export const TRAIL_ORIGIN: Record<CharacterConfig['vehicle'], [number, number]> = {
  jetpack: [73, 160],
  board: [30, 177],
  cart: [14, 147],
};
