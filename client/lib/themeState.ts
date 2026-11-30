import { applyTheme, brandTheme, renderThemeFrom, THEMES, type Theme } from './themes';
import { get } from './store';
import type { RenderTheme } from '../game/renderer';

let current: Theme = THEMES[0];
let render: RenderTheme = renderThemeFrom(current);

export function availableThemes(): Theme[] {
  const s = get();
  const list = THEMES.filter((t) => !t.flag || s.features.flags.includes(t.flag));
  if (s.brand?.palette?.length) list.push(brandTheme(s.brand.palette));
  return list;
}

export function refreshTheme() {
  const s = get();
  const want = s.prefs.theme as string | undefined;
  const list = availableThemes();
  const next = list.find((t) => t.id === want) ?? list[0];
  if (next.id !== current.id || JSON.stringify(next.vars) !== JSON.stringify(current.vars)) {
    current = next;
    render = renderThemeFrom(next);
  }
  applyTheme(current);
}

export const currentRenderTheme = () => render;
export const currentTheme = () => current;
