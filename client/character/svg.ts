import type { CharacterConfig, Mood } from './parts';

const DARK = '#1b1d2e';

/** Lighten (amt > 0) or darken (amt < 0) a hex colour. */
export function shade(hex: string, amt: number): string {
  const n = hex.replace('#', '');
  const full = n.length === 3 ? n.split('').map((c) => c + c).join('') : n.padEnd(6, '0');
  const num = parseInt(full, 16);
  let r = (num >> 16) & 255;
  let g = (num >> 8) & 255;
  let b = num & 255;
  const t = amt < 0 ? 0 : 255;
  const p = Math.abs(amt);
  r = Math.round((t - r) * p + r);
  g = Math.round((t - g) * p + g);
  b = Math.round((t - b) * p + b);
  return '#' + ((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1);
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');

interface Face {
  l: [number, number];
  r: [number, number];
  m: [number, number];
  robot?: boolean;
}

function faceFor(c: CharacterConfig): Face {
  if (c.body === 'fox') return { l: [117, 63], r: [134, 61], m: [140, 89] };
  if (c.body === 'robot') return { l: [110, 66], r: [128, 66], m: [119, 78], robot: true };
  return { l: [115, 67], r: [133, 66], m: [126, 84] };
}

function star(cx: number, cy: number, r: number, fill: string, stroke = 'none') {
  const pts: string[] = [];
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 === 0 ? r : r * 0.45;
    pts.push(`${(cx + Math.cos(a) * rr).toFixed(1)},${(cy + Math.sin(a) * rr).toFixed(1)}`);
  }
  return `<polygon points="${pts.join(' ')}" fill="${fill}" stroke="${stroke}" stroke-width="1.5" stroke-linejoin="round"/>`;
}

function eyes(f: Face, mood: Mood, accent: string): string {
  const [lx, ly] = f.l;
  const [rx, ry] = f.r;
  const out: string[] = [];
  if (f.robot) {
    const g = accent;
    for (const [x, y] of [f.l, f.r]) {
      if (mood === 'happy') out.push(`<path d="M${x - 5} ${y + 2} Q ${x} ${y - 6} ${x + 5} ${y + 2}" stroke="${g}" stroke-width="3.2" fill="none" stroke-linecap="round"/>`);
      else if (mood === 'focused') out.push(`<rect x="${x - 6}" y="${y - 2}" width="12" height="4" rx="2" fill="${g}"/>`);
      else if (mood === 'excited') out.push(`<rect x="${x - 6}" y="${y - 6}" width="12" height="12" rx="3" fill="${g}"/>`);
      else if (mood === 'scared') out.push(`<circle cx="${x}" cy="${y}" r="2.6" fill="${g}"/>`);
      else if (mood === 'starstruck') out.push(star(x, y, 7, g));
      else out.push(`<path d="M${x - 4} ${y - 4} L ${x + 4} ${y + 4} M ${x + 4} ${y - 4} L ${x - 4} ${y + 4}" stroke="${g}" stroke-width="3" stroke-linecap="round"/>`);
    }
    return out.join('');
  }
  const eye = (x: number, y: number, r: number) =>
    `<circle cx="${x}" cy="${y}" r="${r}" fill="${DARK}"/><circle cx="${(x + r * 0.35).toFixed(1)}" cy="${(y - r * 0.38).toFixed(1)}" r="${(r * 0.4).toFixed(1)}" fill="#fff"/>`;
  switch (mood) {
    case 'happy':
      out.push(eye(lx, ly, 4.6), eye(rx, ry, 4.6));
      break;
    case 'focused':
      out.push(
        `<ellipse cx="${lx}" cy="${ly + 1}" rx="4.6" ry="3.2" fill="${DARK}"/><ellipse cx="${rx}" cy="${ry + 1}" rx="4.6" ry="3.2" fill="${DARK}"/>`,
        `<path d="M${lx - 6} ${ly - 9} L ${lx + 5} ${ly - 6} M ${rx - 5} ${ry - 6} L ${rx + 6} ${ry - 10}" stroke="${DARK}" stroke-width="2.6" stroke-linecap="round"/>`,
      );
      break;
    case 'excited':
      out.push(eye(lx, ly, 5.6), eye(rx, ry, 5.6));
      break;
    case 'scared':
      for (const [x, y] of [f.l, f.r]) {
        out.push(`<circle cx="${x}" cy="${y}" r="6" fill="#fff" stroke="${DARK}" stroke-width="1.6"/><circle cx="${x + 1}" cy="${y}" r="2.2" fill="${DARK}"/>`);
      }
      out.push(`<path d="M${lx - 6} ${ly - 10} L ${lx + 5} ${ly - 13} M ${rx - 5} ${ry - 13} L ${rx + 6} ${ry - 10}" stroke="${DARK}" stroke-width="2.4" stroke-linecap="round"/>`);
      break;
    case 'starstruck':
      out.push(star(lx, ly, 7.5, '#ffd166', '#f4a261'), star(rx, ry, 7.5, '#ffd166', '#f4a261'));
      break;
    case 'dizzy':
      for (const [x, y] of [f.l, f.r]) {
        out.push(`<path d="M${x - 4} ${y - 4} L ${x + 4} ${y + 4} M ${x + 4} ${y - 4} L ${x - 4} ${y + 4}" stroke="${DARK}" stroke-width="2.8" stroke-linecap="round"/>`);
      }
      break;
  }
  return out.join('');
}

function mouth(f: Face, mood: Mood, accent: string): string {
  const [mx, my] = f.m;
  const ink = f.robot ? accent : DARK;
  switch (mood) {
    case 'happy':
      return `<path d="M${mx - 7} ${my - 2} Q ${mx} ${my + 6} ${mx + 7} ${my - 2}" stroke="${ink}" stroke-width="3" fill="none" stroke-linecap="round"/>`;
    case 'focused':
      return `<path d="M${mx - 5} ${my} Q ${mx} ${my + 2} ${mx + 5} ${my - 1}" stroke="${ink}" stroke-width="3" fill="none" stroke-linecap="round"/>`;
    case 'excited':
    case 'starstruck':
      if (f.robot) return `<rect x="${mx - 8}" y="${my - 3}" width="16" height="7" rx="3.5" fill="${ink}"/>`;
      return `<path d="M${mx - 9} ${my - 3} Q ${mx} ${my + 13} ${mx + 9} ${my - 3} Z" fill="${DARK}"/><path d="M${mx - 4} ${my + 3} Q ${mx} ${my + 8} ${mx + 4} ${my + 3} Z" fill="#ff6b81"/>`;
    case 'scared':
      return `<path d="M${mx - 8} ${my + 2} q 2.7 -4 5.3 0 t 5.3 0 t 5.3 0" stroke="${ink}" stroke-width="2.6" fill="none" stroke-linecap="round"/>`;
    case 'dizzy':
      return `<circle cx="${mx}" cy="${my + 1}" r="3.6" fill="none" stroke="${ink}" stroke-width="2.6"/>`;
  }
}

function blush(c: CharacterConfig, f: Face, mood: Mood) {
  if (f.robot || !['happy', 'excited', 'starstruck'].includes(mood)) return '';
  const [lx, ly] = f.l;
  const [rx, ry] = f.r;
  return `<ellipse cx="${lx - 6}" cy="${ly + 12}" rx="5" ry="3" fill="#ff8fa3" opacity=".45"/><ellipse cx="${rx + 6}" cy="${ry + 12}" rx="5" ry="3" fill="#ff8fa3" opacity="${c.body === 'fox' ? 0 : 0.45}"/>`;
}

function sweat(mood: Mood) {
  if (mood !== 'scared') return '';
  return `<path d="M100 46 q 6 9 0 12.5 q -6 -3.5 0 -12.5z" fill="#8ecae6" stroke="#5aa9d6" stroke-width="1"/>`;
}

export function buildCharacterSvg(c: CharacterConfig, mood: Mood, logo?: string | null): string {
  const P = c.primary;
  const S = c.secondary;
  const A = c.accent;
  const K = c.skin;
  const out: string[] = [];
  const isFox = c.body === 'fox';
  const isRobot = c.body === 'robot';
  const isAstro = c.body === 'astronaut';
  const suit = isAstro ? '#eef2ff' : isRobot ? shade(P, -0.1) : P;
  const limb = isAstro ? '#dfe5f7' : isRobot ? shade(P, -0.25) : isFox ? shade(P, -0.12) : shade(P, -0.35);
  const hand = isAstro ? '#ffffff' : isRobot ? shade(P, 0.15) : isFox ? shade(P, -0.05) : K;
  const showDecal = c.showLogo && logo;

  // 1. Back layers
  if (c.neck === 'cape') {
    out.push(`<path d="M100 98 C 80 100, 58 112, 34 132 C 46 137, 40 150, 28 162 C 60 158, 86 146, 106 126 Z" fill="${shade(P, -0.3)}"/>`);
  }
  if (isFox) {
    out.push(`<path d="M86 132 C 62 144, 34 140, 22 116 C 36 121, 50 118, 58 108 C 66 124, 76 128, 88 124 Z" fill="${P}"/><path d="M22 116 C 26 126, 34 132, 42 134 C 36 128, 33 122, 34 116 C 30 118, 26 118, 22 116 Z" fill="#fff6ea"/>`);
  }
  if (c.neck === 'scarf') {
    out.push(`<path d="M98 103 C 80 104, 66 97, 48 104 C 57 108, 53 114, 44 121 C 64 120, 84 115, 102 112 Z" fill="${shade(A, -0.12)}"/>`);
  }
  if (c.vehicle === 'jetpack') {
    out.push(
      `<rect x="56" y="92" width="16" height="54" rx="8" fill="${S}"/><rect x="72" y="92" width="16" height="54" rx="8" fill="${shade(S, -0.18)}"/>`,
      `<rect x="59" y="99" width="4" height="38" rx="2" fill="#fff" opacity=".28"/>`,
      `<path d="M58 144 h12 l-2 8 h-8z" fill="${DARK}"/><path d="M74 144 h12 l-2 8 h-8z" fill="${DARK}"/>`,
      `<ellipse cx="64" cy="159" rx="4.5" ry="8" fill="#ffd166"/><ellipse cx="80" cy="159" rx="4.5" ry="8" fill="#ffd166"/>`,
      `<ellipse cx="64" cy="157" rx="2.3" ry="4.5" fill="#fff3c4"/><ellipse cx="80" cy="157" rx="2.3" ry="4.5" fill="#fff3c4"/>`,
    );
    if (showDecal) out.push(`<image href="${esc(logo!)}" x="56" y="110" width="22" height="22" preserveAspectRatio="xMidYMid meet"/>`);
  }
  if (c.vehicle === 'cart') {
    out.push(
      `<rect x="20" y="138" width="42" height="20" rx="10" fill="${A}"/><path d="M30 138 v20 M40 138 v20" stroke="${shade(A, -0.25)}" stroke-width="3"/>`,
      `<path d="M21 141 l-9 -3 v24 l9 -3z" fill="${DARK}"/>`,
    );
  }

  // 2. Legs
  if (c.vehicle === 'jetpack') {
    out.push(
      `<path d="M92 138 L86 161" stroke="${limb}" stroke-width="11" stroke-linecap="round"/><path d="M106 140 L104 163" stroke="${limb}" stroke-width="11" stroke-linecap="round"/>`,
      `<ellipse cx="89" cy="166" rx="9" ry="6" fill="${DARK}"/><ellipse cx="108" cy="168" rx="9" ry="6" fill="${DARK}"/>`,
    );
  } else if (c.vehicle === 'board') {
    out.push(
      `<path d="M92 138 L84 154 L92 166" stroke="${limb}" stroke-width="11" stroke-linecap="round" stroke-linejoin="round" fill="none"/>`,
      `<path d="M106 140 L118 153 L114 166" stroke="${limb}" stroke-width="11" stroke-linecap="round" stroke-linejoin="round" fill="none"/>`,
      `<ellipse cx="96" cy="169" rx="10" ry="5.5" fill="${DARK}"/><ellipse cx="119" cy="169" rx="10" ry="5.5" fill="${DARK}"/>`,
    );
  }

  // 3. Torso
  if (isRobot) {
    out.push(
      `<rect x="80" y="98" width="46" height="46" rx="12" fill="${suit}"/>`,
      `<rect x="92" y="110" width="22" height="14" rx="4" fill="${DARK}"/><circle cx="98" cy="117" r="3" fill="${A}"/><circle cx="108" cy="117" r="3" fill="${S}"/>`,
    );
  } else {
    out.push(`<path d="M78 122 C 78 101, 91 96, 104 96 C 118 96, 127 104, 127 122 C 127 138, 117 146, 102 146 C 88 146, 78 138, 78 122 Z" fill="${suit}"/>`);
    if (isFox) out.push(`<ellipse cx="109" cy="126" rx="12" ry="15" fill="#fff6ea"/>`);
    else if (isAstro) {
      out.push(
        `<path d="M80 128 C 92 132, 112 132, 126 126" stroke="${P}" stroke-width="5" fill="none"/>`,
        `<rect x="98" y="108" width="20" height="13" rx="3" fill="${P}"/><circle cx="104" cy="114.5" r="2.2" fill="${A}"/><circle cx="111" cy="114.5" r="2.2" fill="#fff"/>`,
      );
    } else {
      out.push(
        `<path d="M94 98 L104 110 L114 98" fill="none" stroke="${shade(P, 0.35)}" stroke-width="5" stroke-linejoin="round"/>`,
        `<line x1="104" y1="111" x2="104" y2="144" stroke="${shade(P, -0.25)}" stroke-width="2"/>`,
        star(116, 122, 5, A),
      );
    }
    if (c.vehicle === 'jetpack') out.push(`<path d="M86 102 C 90 112, 90 126, 86 138" stroke="${DARK}" stroke-width="4" fill="none" opacity=".5"/>`);
  }
  if (c.neck === 'scarf') {
    out.push(`<path d="M89 100 C 98 107, 112 107, 121 99 L 123 107 C 112 115, 98 115, 87 108 Z" fill="${A}"/><circle cx="92" cy="106" r="5" fill="${shade(A, -0.15)}"/>`);
  }
  if (isAstro) out.push(`<rect x="88" y="98" width="48" height="10" rx="5" fill="${P}"/>`);

  // 4. Head
  if (isRobot) {
    out.push(
      `<line x1="112" y1="38" x2="112" y2="24" stroke="${shade(P, -0.25)}" stroke-width="4"/><circle cx="112" cy="21" r="5" fill="${A}"/>`,
      `<circle cx="80" cy="70" r="7" fill="${shade(P, -0.25)}"/>`,
      `<rect x="78" y="38" width="68" height="62" rx="18" fill="${shade(P, 0.12)}"/>`,
      `<rect x="96" y="50" width="44" height="36" rx="11" fill="#0b1020"/><rect x="99" y="53" width="12" height="4" rx="2" fill="#fff" opacity=".18"/>`,
    );
  } else if (isFox) {
    out.push(
      `<path d="M84 52 L 88 22 L 106 42 Z" fill="${shade(P, -0.18)}"/>`,
      `<circle cx="112" cy="70" r="32" fill="${P}"/>`,
      `<path d="M112 40 L 126 14 L 137 45 Z" fill="${P}"/><path d="M116 39 L 126 21 L 132 41 Z" fill="#ffc2d1"/>`,
      `<path d="M108 78 C 118 99, 148 97, 152 80 C 143 85, 126 85, 108 78 Z" fill="#fff6ea"/>`,
      `<ellipse cx="141" cy="80" rx="12" ry="8" fill="#fff6ea"/><ellipse cx="151" cy="77" rx="4.6" ry="3.6" fill="${DARK}"/>`,
    );
  } else {
    out.push(`<circle cx="88" cy="74" r="7" fill="${K}"/><circle cx="112" cy="70" r="33" fill="${K}"/>`);
    if (c.hat === 'none' || c.hat === 'headphones' || c.hat === 'crown' || c.hat === 'party') {
      out.push(`<path d="M80 68 C 79 42, 104 31, 124 37 C 140 41, 147 54, 145 62 C 134 52, 118 50, 104 54 C 96 56, 88 62, 84 74 Z" fill="#3b2a20"/>`);
    }
  }

  // 5. Face
  const f = faceFor(c);
  out.push(blush(c, f, mood), eyes(f, mood, A), mouth(f, mood, A), sweat(mood));

  // 6. Hat (on top of the astronaut bubble it sits a little higher)
  const hat: string[] = [];
  switch (c.hat) {
    case 'aviator':
      hat.push(
        `<path d="M80 72 C 75 40, 104 29, 123 33 C 141 37, 149 52, 146 64 C 130 53, 100 52, 82 76 Z" fill="#8b5a2b"/>`,
        `<path d="M80 66 C 75 77, 80 90, 91 92 C 93 83, 91 74, 87 68 Z" fill="#74461f"/>`,
        `<path d="M100 37 C 108 45, 112 51, 114 54" stroke="#5e3818" stroke-width="2" fill="none"/>`,
      );
      break;
    case 'cap':
      hat.push(
        `<path d="M80 63 C 80 38, 104 29, 122 33 C 139 37, 147 50, 147 61 Z" fill="${A}"/>`,
        `<path d="M126 58 C 141 53, 159 55, 168 62 C 157 67, 140 67, 126 64 Z" fill="${shade(A, -0.22)}"/><circle cx="112" cy="32" r="3" fill="${shade(A, -0.3)}"/>`,
      );
      break;
    case 'beanie':
      hat.push(
        `<path d="M80 62 C 80 33, 106 27, 124 31 C 142 35, 149 51, 147 62 Z" fill="${S}"/>`,
        `<rect x="77" y="55" width="72" height="13" rx="6.5" fill="${shade(S, -0.22)}"/><circle cx="114" cy="27" r="7" fill="#fff"/>`,
      );
      break;
    case 'party':
      hat.push(`<g transform="rotate(12 118 42)"><path d="M101 44 L 121 4 L 137 46 Z" fill="${A}"/><path d="M107 32 L 131 31 M113 20 L 127 19" stroke="${S}" stroke-width="4"/><circle cx="121" cy="5" r="5.5" fill="${S}"/></g>`);
      break;
    case 'crown':
      hat.push(
        `<path d="M92 45 L 95 21 L 107 34 L 116 15 L 125 34 L 137 21 L 140 45 Z" fill="#ffd166" stroke="#e09f3e" stroke-width="2" stroke-linejoin="round"/>`,
        `<circle cx="116" cy="38" r="3.5" fill="#ff4d6d"/><circle cx="102" cy="40" r="2.6" fill="#22d3ee"/><circle cx="130" cy="40" r="2.6" fill="#22d3ee"/>`,
      );
      break;
    case 'santa':
      hat.push(
        `<path d="M80 62 C 82 36, 104 26, 126 31 C 141 35, 151 47, 153 56 C 161 70, 163 84, 157 92 C 151 80, 147 70, 145 62 Z" fill="#e63946"/>`,
        `<rect x="77" y="55" width="73" height="13" rx="6.5" fill="#fff"/><circle cx="158" cy="94" r="7" fill="#fff"/>`,
      );
      break;
    case 'headphones':
      hat.push(
        `<path d="M86 68 C 82 34, 141 28, 145 58" stroke="${DARK}" stroke-width="6" fill="none" stroke-linecap="round"/>`,
        `<rect x="77" y="62" width="17" height="25" rx="7.5" fill="${A}"/><rect x="139" y="52" width="11" height="17" rx="5" fill="${shade(A, -0.22)}"/>`,
      );
      break;
  }
  if (hat.length) out.push(isAstro ? `<g transform="translate(0 -9)">${hat.join('')}</g>` : hat.join(''));

  // 7. Eyewear
  const [lx, ly] = f.l;
  const [rx, ry] = f.r;
  if (c.eyewear === 'goggles') {
    out.push(
      `<path d="M80 55 C 100 47, 130 44, 147 50" stroke="#3b2a20" stroke-width="5" fill="none"/>`,
      `<circle cx="116" cy="47" r="8" fill="#9bd1ff" stroke="#6b7280" stroke-width="3"/><circle cx="134" cy="46" r="8" fill="#9bd1ff" stroke="#6b7280" stroke-width="3"/>`,
      `<circle cx="113" cy="44" r="2.4" fill="#fff" opacity=".85"/><circle cx="131" cy="43" r="2.4" fill="#fff" opacity=".85"/>`,
    );
  } else if (c.eyewear === 'sunglasses') {
    const lens = (x: number, y: number) => `<path d="M${x - 9} ${y - 6} h18 q 0 12 -9 12 q -9 0 -9 -12z" fill="${DARK}"/><path d="M${x - 5} ${y - 4} l 5 0" stroke="#fff" stroke-width="2" opacity=".6" stroke-linecap="round"/>`;
    out.push(lens(lx, ly), lens(rx, ry), `<path d="M${lx + 9} ${ly - 5} L ${rx - 9} ${ry - 5}" stroke="${DARK}" stroke-width="3"/><path d="M${lx - 9} ${ly - 5} L 90 ${ly - 8}" stroke="${DARK}" stroke-width="3"/>`);
  } else if (c.eyewear === 'visor') {
    out.push(`<rect x="${lx - 12}" y="${ly - 7}" width="${rx - lx + 26}" height="14" rx="7" fill="${A}" opacity=".78"/><rect x="${lx - 6}" y="${ly - 4}" width="16" height="3" rx="1.5" fill="#fff" opacity=".7"/>`);
  }

  // 8. Astronaut bubble
  if (isAstro) {
    out.push(
      `<circle cx="112" cy="70" r="41" fill="#cfe8ff" opacity=".18" stroke="#e6f0ff" stroke-width="3"/>`,
      `<path d="M85 52 C 91 40, 103 34, 116 33" stroke="#fff" stroke-width="4" opacity=".7" fill="none" stroke-linecap="round"/>`,
    );
  }

  // 9. Vehicle front
  if (c.vehicle === 'board') {
    out.push(
      `<path d="M48 170 L 39 155 L 63 168 Z" fill="${shade(S, -0.22)}"/>`,
      `<path d="M38 172 C 70 164, 130 162, 170 168 C 176 170, 176 178, 168 180 C 128 186, 72 186, 40 182 C 34 180, 33 174, 38 172 Z" fill="${S}"/>`,
      `<path d="M60 176 C 90 172, 130 171, 160 174" stroke="${A}" stroke-width="3" fill="none" stroke-linecap="round"/>`,
      `<path d="M38 171 l-9 2 v8 l9 2 z" fill="${DARK}"/>`,
    );
    if (showDecal) out.push(`<image href="${esc(logo!)}" x="118" y="169" width="34" height="13" preserveAspectRatio="xMidYMid meet"/>`);
  }
  if (c.vehicle === 'cart') {
    const grid = [70, 86, 102, 118, 134, 150].map((x) => `M${x} 136 L ${x - 3} 169`).join(' ');
    out.push(
      `<path d="M78 170 L 84 178 M154 170 L 148 178" stroke="#9aa3b2" stroke-width="4"/>`,
      `<path d="M52 134 L 172 134 L 160 170 L 70 170 Z" fill="${S}"/>`,
      `<path d="${grid} M57 147 L 168 147 M62 159 L 164 159" stroke="#fff" stroke-width="2" opacity=".3"/>`,
      `<rect x="48" y="130" width="128" height="7" rx="3.5" fill="${shade(S, -0.25)}"/>`,
      `<path d="M50 132 L 38 116 L 26 116" stroke="#9aa3b2" stroke-width="5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`,
      `<circle cx="84" cy="181" r="8" fill="${DARK}"/><circle cx="84" cy="181" r="3" fill="#9aa3b2"/><circle cx="148" cy="181" r="8" fill="${DARK}"/><circle cx="148" cy="181" r="3" fill="#9aa3b2"/>`,
    );
    if (showDecal) out.push(`<image href="${esc(logo!)}" x="92" y="140" width="44" height="26" preserveAspectRatio="xMidYMid meet"/>`);
  }

  // 10. Front arm
  const arm =
    c.vehicle === 'cart' ? { d: 'M113 108 C 123 116, 131 123, 139 129', h: [141, 131] }
    : c.vehicle === 'board' ? { d: 'M113 106 C 125 113, 136 119, 146 117', h: [148, 116] }
    : { d: 'M113 106 C 123 110, 132 112, 140 108', h: [142, 107] };
  out.push(
    `<path d="${arm.d}" stroke="${isAstro ? '#e9eefb' : isRobot ? shade(P, -0.05) : suit}" stroke-width="10" stroke-linecap="round" fill="none"/>`,
    `<circle cx="${arm.h[0]}" cy="${arm.h[1]}" r="6.5" fill="${hand}"/>`,
  );

  if (c.golden) {
    out.push(`<g opacity=".9">${star(58, 40, 5, '#fff3b0')}${star(162, 30, 4, '#fff3b0')}${star(170, 120, 3.5, '#fff3b0')}</g>`);
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400" viewBox="0 0 200 200">${out.join('')}</svg>`;
}

export function svgDataUrl(svg: string) {
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}
