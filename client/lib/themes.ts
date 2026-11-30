import type { RenderTheme } from '../game/renderer';

export interface Theme {
  id: string;
  name: string;
  flag: string | null;
  vars: Record<string, string>;
}

const FONT = `'Outfit', 'Inter', system-ui, -apple-system, 'Segoe UI', sans-serif`;

export const THEMES: Theme[] = [
  {
    id: 'midnight', name: 'Midnight', flag: null,
    vars: {
      bg: '#0b0d1a', surface: '#12152b', surface2: '#1a1e3a', border: '#272c55', text: '#eef0ff', muted: '#9298c4',
      primary: '#7c5cff', primary2: '#4f8bff', accent: '#22d3ee', success: '#2ee59d', danger: '#ff4d6d', gold: '#ffd166', onPrimary: '#ffffff',
    },
  },
  {
    id: 'blackfriday', name: 'Black Friday', flag: 'themeBlackFriday',
    vars: {
      bg: '#070707', surface: '#121212', surface2: '#1c1c1c', border: '#2e2a22', text: '#fff7e6', muted: '#b4a78c',
      primary: '#ffc531', primary2: '#ff9f1c', accent: '#ff3b3b', success: '#34d399', danger: '#ff3b3b', gold: '#ffc531', onPrimary: '#1a1300',
    },
  },
  {
    id: 'cyber', name: 'Cyber Monday', flag: 'themeCyber',
    vars: {
      bg: '#05010f', surface: '#0d0620', surface2: '#170b33', border: '#33206a', text: '#f0f5ff', muted: '#9d90d6',
      primary: '#00f0ff', primary2: '#ff00e5', accent: '#ff00e5', success: '#39ff14', danger: '#ff2e63', gold: '#f9f871', onPrimary: '#04121a',
    },
  },
];

function lum(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
export function contrast(a: string, b: string) {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
function mixHex(a: string, b: string, t: number) {
  const pa = parseInt(a.slice(1), 16);
  const pb = parseInt(b.slice(1), 16);
  const ch = (s: number) => [(s >> 16) & 255, (s >> 8) & 255, s & 255];
  const [r1, g1, b1] = ch(pa);
  const [r2, g2, b2] = ch(pb);
  const m = (x: number, y: number) => Math.round(x + (y - x) * t);
  return '#' + ((1 << 24) | (m(r1, r2) << 16) | (m(g1, g2) << 8) | m(b1, b2)).toString(16).slice(1);
}

/** Builds an accessible dark theme from a brand palette (from the uploaded logo). */
export function brandTheme(palette: string[]): Theme {
  const p = palette.length ? palette : ['#7c5cff'];
  const primary = p[0];
  const accent = p[1] || mixHex(primary, '#22d3ee', 0.5);
  const bg = mixHex(primary, '#05060c', 0.9);
  let text = '#f2f4ff';
  if (contrast(text, bg) < 7) text = '#ffffff';
  const onPrimary = contrast('#ffffff', primary) >= 3 ? '#ffffff' : '#0b0d1a';
  return {
    id: 'brand', name: 'Your brand', flag: null,
    vars: {
      bg, surface: mixHex(primary, '#0b0d18', 0.84), surface2: mixHex(primary, '#11142a', 0.78), border: mixHex(primary, '#2a2f55', 0.7),
      text, muted: mixHex(text, bg, 0.38), primary, primary2: accent, accent, success: '#2ee59d', danger: '#ff4d6d', gold: '#ffd166', onPrimary,
    },
  };
}

export function applyTheme(theme: Theme) {
  const root = document.documentElement;
  const map: Record<string, string> = {
    bg: '--bg', surface: '--surface', surface2: '--surface-2', border: '--border', text: '--text', muted: '--muted',
    primary: '--primary', primary2: '--primary-2', accent: '--accent', success: '--success', danger: '--danger', gold: '--gold', onPrimary: '--on-primary',
  };
  for (const [k, v] of Object.entries(theme.vars)) root.style.setProperty(map[k], v);
  root.dataset.theme = theme.id;
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', theme.vars.bg);
}

export function renderThemeFrom(theme: Theme): RenderTheme {
  return {
    curve: theme.vars.primary, glow: theme.vars.primary2, text: '#ffffff', danger: theme.vars.danger, gold: theme.vars.gold, font: FONT,
  };
}
