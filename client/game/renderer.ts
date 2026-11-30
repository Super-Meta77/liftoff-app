import { ZONES, zonePosition } from '../../shared/zones';
import { multiplierAt } from '../../shared/fair';
import type { Mood, TrailType } from '../character/parts';

/** What the renderer needs each frame. Game uses live server state; Studio uses a local simulation. */
export interface FrameSource {
  phase: 'BETTING' | 'FLYING' | 'CRASHED';
  now: number; // server-synced ms
  flightStartedAt: number | null;
  doublingMs: number;
  bettingEndsAt: number;
  bettingTotal: number;
  crashedX100: number | null;
  crashedAt: number | null;
  roundId: number;
}

export interface RenderTheme {
  curve: string;
  glow: string;
  text: string;
  danger: string;
  gold: string;
  font: string;
}

interface Particle {
  x: number; y: number; vx: number; vy: number; life: number; max: number;
  size: number; color: string; kind: string; rot: number; vr: number; g: number;
}

interface Options {
  getSource: () => FrameSource;
  getMascot: (mood: Mood) => HTMLImageElement | null;
  getTrail: () => TrailType;
  getTrailOrigin: () => [number, number];
  getTheme: () => RenderTheme;
  reducedMotion: () => boolean;
  compact?: boolean;
  onZone?: (zoneIndex: number) => void;
}

const SKY: Record<string, [string, string]> = {
  night: ['#0a0f2e', '#2a1f5c'],
  dawn: ['#29225a', '#d9837a'],
  day: ['#173a7a', '#3f86d1'],
  dusk: ['#24184d', '#cf5f78'],
  clouds: ['#16306a', '#4a7ec6'],
  strato: ['#0b1844', '#27509c'],
  space: ['#05071a', '#121a40'],
  moon: ['#04050e', '#1b1734'],
  galaxy: ['#0a0419', '#33104a'],
};

function citySky(): [string, string] {
  const h = new Date().getHours();
  if (h < 5 || h >= 21) return SKY.night;
  if (h < 8) return SKY.dawn;
  if (h < 17) return SKY.day;
  return SKY.dusk;
}

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function mix(a: string, b: string, t: number) {
  const [r1, g1, b1] = hexToRgb(a);
  const [r2, g2, b2] = hexToRgb(b);
  return `rgb(${Math.round(r1 + (r2 - r1) * t)},${Math.round(g1 + (g2 - g1) * t)},${Math.round(b1 + (b2 - b1) * t)})`;
}
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const smooth = (t: number) => t * t * (3 - 2 * t);
function rand(seed: number) {
  const x = Math.sin(seed * 9301.7 + 49297.3) * 233280.1;
  return x - Math.floor(x);
}

export function moodFor(mult: number, phase: FrameSource['phase']): Mood {
  if (phase === 'CRASHED') return 'dizzy';
  if (phase === 'BETTING' || mult < 1.5) return 'happy';
  if (mult < 3) return 'focused';
  if (mult < 10) return 'excited';
  if (mult < 50) return 'scared';
  return 'starstruck';
}

export class Renderer {
  private ctx: CanvasRenderingContext2D;
  private w = 0;
  private h = 0;
  private dpr = 1;
  private raf = 0;
  private last = performance.now();
  private particles: Particle[] = [];
  private stars: { x: number; y: number; s: number; p: number }[] = [];
  private snow: { x: number; y: number; s: number; v: number }[] = [];
  private skyline: HTMLCanvasElement | null = null;
  private skylineNight = false;
  private scroll = 0;
  private emitAcc = 0;
  private lastRound = -1;
  private zoneSeen = 0;
  private zoneBanner: { text: string; at: number } | null = null;
  private crashHandled = -1;
  private shakeUntil = 0;
  private tip = { x: 0, y: 0, angle: 0 };
  private snowOn: boolean;
  private resizeObs: ResizeObserver;

  constructor(private canvas: HTMLCanvasElement, private opts: Options) {
    this.ctx = canvas.getContext('2d')!;
    for (let i = 0; i < 150; i++) this.stars.push({ x: rand(i), y: rand(i + 500), s: 0.4 + rand(i + 900) * 1.6, p: rand(i + 77) * 6.28 });
    const d = new Date();
    this.snowOn = (d.getMonth() === 10 && d.getDate() >= 26) || (d.getMonth() === 11 && d.getDate() <= 2);
    for (let i = 0; i < 70; i++) this.snow.push({ x: rand(i + 3), y: rand(i + 11), s: 1 + rand(i + 21) * 2.2, v: 0.02 + rand(i + 31) * 0.05 });
    this.resizeObs = new ResizeObserver(() => this.resize());
    this.resizeObs.observe(canvas);
    this.resize();
  }

  start() {
    const loop = (t: number) => {
      const dt = Math.min(0.05, (t - this.last) / 1000);
      this.last = t;
      this.frame(dt);
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop() {
    cancelAnimationFrame(this.raf);
    this.resizeObs.disconnect();
  }

  burst(kind: 'confetti' | 'coins', n = 120) {
    const cx = this.w / 2;
    const cy = this.h * 0.42;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 120 + Math.random() * 380;
      this.particles.push({
        x: cx, y: cy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 200, life: 0, max: 1.6 + Math.random(),
        size: 4 + Math.random() * 5, kind, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 12, g: 520,
        color: kind === 'coins' ? '#ffd166' : ['#ff4d6d', '#ffd166', '#22d3ee', '#7c5cff', '#2ee59d', '#ffffff'][i % 6],
      });
    }
  }

  private resize() {
    const r = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.w = Math.max(1, r.width);
    this.h = Math.max(1, r.height);
    this.canvas.width = Math.round(this.w * this.dpr);
    this.canvas.height = Math.round(this.h * this.dpr);
    this.skyline = null;
  }

  // ───────────────────────── frame ─────────────────────────

  private frame(dt: number) {
    const { ctx } = this;
    const src = this.opts.getSource();
    const theme = this.opts.getTheme();
    const reduced = this.opts.reducedMotion();
    const W = this.w;
    const H = this.h;
    const compact = !!this.opts.compact;

    if (src.roundId !== this.lastRound) {
      this.lastRound = src.roundId;
      this.zoneSeen = 0;
      this.zoneBanner = null;
    }

    let elapsed = 0;
    let mult = 1;
    if (src.phase === 'FLYING' && src.flightStartedAt) {
      elapsed = Math.max(0, src.now - src.flightStartedAt);
      mult = multiplierAt(elapsed, src.doublingMs);
    } else if (src.phase === 'CRASHED' && src.crashedX100) {
      mult = src.crashedX100 / 100;
      elapsed = (Math.log(mult) / Math.LN2) * src.doublingMs;
    }

    const flying = src.phase === 'FLYING';
    const speed = flying ? 0.05 + 0.12 * clamp(Math.log(mult) / 4, 0, 1) : 0.006;
    this.scroll += dt * speed;

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.save();
    if (!reduced && performance.now() < this.shakeUntil) {
      const k = (this.shakeUntil - performance.now()) / 350;
      ctx.translate((Math.random() - 0.5) * 10 * k, (Math.random() - 0.5) * 10 * k);
    }

    const zp = zonePosition(mult);
    this.drawSky(zp);
    this.drawStars(zp, src.now);
    this.drawPlanet(zp);
    this.drawMoon(zp);
    this.drawGalaxy(zp, src.now);
    this.drawClouds(zp, src.now);
    this.drawSkyline(zp);
    if (flying && !reduced) this.drawSpeedLines(mult, src.now);

    // graph area
    const pad = compact ? { l: 14, r: 14, t: 14, b: 18 } : { l: 46, r: 26, t: 26, b: 34 };
    const gx = pad.l;
    const gy = pad.t;
    const gw = W - pad.l - pad.r;
    const gh = H - pad.t - pad.b;
    const maxT = Math.max(8000, elapsed / 0.8);
    const maxM = Math.max(2, 1 + (mult - 1) / 0.68);
    const X = (t: number) => gx + (t / maxT) * gw;
    const Y = (m: number) => gy + gh - ((m - 1) / (maxM - 1)) * gh;

    if (!compact) this.drawAxes(gx, gy, gw, gh, maxT, maxM, Y, theme);

    const crashed = src.phase === 'CRASHED';
    if (src.phase !== 'BETTING') {
      this.drawCurve(elapsed, src.doublingMs, X, Y, gy + gh, crashed ? theme.danger : theme.curve, crashed ? theme.danger : theme.glow);
    } else {
      this.tip = { x: gx + gw * 0.08, y: gy + gh - 6, angle: -0.2 };
    }

    // zone banner
    const zi = Math.floor(zp);
    if (flying && zi > this.zoneSeen) {
      this.zoneSeen = zi;
      const z = ZONES[zi];
      this.zoneBanner = { text: `Entering ${z.name} ${z.emoji}`, at: performance.now() };
      this.opts.onZone?.(zi);
    }

    this.updateParticles(dt, src, mult, reduced);
    this.drawParticles();
    this.drawMascot(src, mult, theme, compact);
    if (this.snowOn && !reduced) this.drawSnow(dt, zp);

    ctx.restore();
    this.drawOverlayText(src, mult, theme, compact);
  }

  // ───────────────────────── background ─────────────────────────

  private drawSky(zp: number) {
    const { ctx, w, h } = this;
    const keys = ['city', 'clouds', 'strato', 'space', 'moon', 'galaxy'];
    const i = Math.min(keys.length - 1, Math.floor(zp));
    const f = zp - i;
    const t = smooth(clamp((f - 0.55) / 0.45, 0, 1));
    const a = keys[i] === 'city' ? citySky() : SKY[keys[i]];
    const bKey = keys[Math.min(keys.length - 1, i + 1)];
    const b = bKey === 'city' ? citySky() : SKY[bKey];
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, mix(a[0], b[0], t));
    g.addColorStop(1, mix(a[1], b[1], t));
    ctx.fillStyle = g;
    ctx.fillRect(-10, -10, w + 20, h + 20);
  }

  private drawStars(zp: number, now: number) {
    const night = (() => { const hr = new Date().getHours(); return hr < 6 || hr >= 20; })();
    const alpha = clamp((zp - 1.4) / 1.4, 0, 1) * 0.95 + (night ? 0.35 * clamp(1 - zp, 0, 1) : 0);
    if (alpha <= 0.01) return;
    const { ctx, w, h } = this;
    for (const s of this.stars) {
      const y = ((s.y + this.scroll * (0.4 + s.s * 0.25)) % 1) * h;
      const tw = 0.6 + 0.4 * Math.sin(now / 600 + s.p);
      ctx.globalAlpha = alpha * tw;
      ctx.fillStyle = '#fff';
      ctx.fillRect(s.x * w, y, s.s, s.s);
    }
    ctx.globalAlpha = 1;
  }

  private drawClouds(zp: number, now: number) {
    const alpha = clamp(1 - Math.abs(zp - 1.3) / 1.2, 0, 1) * 0.85;
    if (alpha <= 0.01) return;
    const { ctx, w, h } = this;
    for (let i = 0; i < 9; i++) {
      const sx = rand(i + 40);
      const size = (0.12 + rand(i + 60) * 0.16) * w;
      const x = ((sx * (w + size * 2) - now * (0.006 + rand(i) * 0.01)) % (w + size * 2) + (w + size * 2)) % (w + size * 2) - size;
      const y = ((rand(i + 80) + this.scroll * 1.6) % 1.3) * h - h * 0.15;
      ctx.globalAlpha = alpha * (0.5 + rand(i + 90) * 0.5);
      ctx.fillStyle = '#f3f6ff';
      ctx.beginPath();
      ctx.ellipse(x, y, size * 0.5, size * 0.16, 0, 0, Math.PI * 2);
      ctx.ellipse(x - size * 0.18, y - size * 0.08, size * 0.22, size * 0.14, 0, 0, Math.PI * 2);
      ctx.ellipse(x + size * 0.12, y - size * 0.11, size * 0.26, size * 0.17, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  private drawSkyline(zp: number) {
    if (zp > 1.3) return;
    const { ctx, w, h } = this;
    const hr = new Date().getHours();
    const night = hr < 7 || hr >= 18;
    if (!this.skyline || this.skylineNight !== night) {
      const c = document.createElement('canvas');
      c.width = Math.round(w * this.dpr);
      c.height = Math.round(h * 0.42 * this.dpr);
      const g = c.getContext('2d')!;
      g.scale(this.dpr, this.dpr);
      const hh = h * 0.42;
      for (const [layer, color, minH, maxH] of [[0, '#1b1f45', 0.35, 0.95], [1, '#10132e', 0.2, 0.7]] as const) {
        let x = -10;
        let i = layer * 100;
        while (x < w + 10) {
          const bw = 18 + rand(i) * 46;
          const bh = hh * (minH + rand(i + 7) * (maxH - minH));
          g.fillStyle = color;
          g.fillRect(x, hh - bh, bw, bh);
          if (layer === 1 || night) {
            for (let wy = hh - bh + 8; wy < hh - 6; wy += 9) {
              for (let wx = x + 5; wx < x + bw - 5; wx += 8) {
                if (rand(wx * 13 + wy * 7 + i) > (night ? 0.55 : 0.85)) {
                  g.fillStyle = night ? 'rgba(255,214,120,.75)' : 'rgba(180,210,255,.35)';
                  g.fillRect(wx, wy, 3, 4);
                }
              }
            }
          }
          x += bw + 2 + rand(i + 3) * 6;
          i++;
        }
      }
      this.skyline = c;
      this.skylineNight = night;
    }
    const off = smooth(clamp(zp / 1.3, 0, 1)) * h * 0.6;
    ctx.drawImage(this.skyline, 0, h * 0.58 + off, w, h * 0.42);
  }

  private drawPlanet(zp: number) {
    const a = clamp(1 - Math.abs(zp - 3.3) / 0.9, 0, 1);
    if (a <= 0.01) return;
    const { ctx, w, h } = this;
    const x = w * 0.18;
    const y = h * (0.1 + (zp - 2.5) * 0.35);
    const r = Math.min(w, h) * 0.09;
    ctx.globalAlpha = a;
    const g = ctx.createRadialGradient(x - r * 0.4, y - r * 0.4, r * 0.1, x, y, r);
    g.addColorStop(0, '#ffb4a2');
    g.addColorStop(1, '#6d3b8f');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,220,180,.7)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(x, y, r * 1.7, r * 0.4, -0.35, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  private drawMoon(zp: number) {
    const a = clamp((zp - 3.5) / 0.6, 0, 1) * clamp(1 - (zp - 5.2) / 0.6, 0, 1);
    if (a <= 0.01) return;
    const { ctx, w, h } = this;
    const r = Math.min(w, h) * 0.22;
    const x = w * 0.74;
    const y = -r + smooth(clamp((zp - 3.5) / 1.0, 0, 1)) * (h * 0.32 + r);
    ctx.globalAlpha = a;
    const glow = ctx.createRadialGradient(x, y, r * 0.8, x, y, r * 1.8);
    glow.addColorStop(0, 'rgba(255,248,220,.35)');
    glow.addColorStop(1, 'rgba(255,248,220,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(x, y, r * 1.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f4f1de';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(160,150,130,.35)';
    for (const [dx, dy, cr] of [[-0.3, -0.2, 0.18], [0.25, 0.1, 0.13], [-0.05, 0.38, 0.1], [0.35, -0.35, 0.08]]) {
      ctx.beginPath();
      ctx.arc(x + dx * r, y + dy * r, cr * r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  private drawGalaxy(zp: number, now: number) {
    const a = clamp((zp - 4.7) / 0.6, 0, 1);
    if (a <= 0.01) return;
    const { ctx, w, h } = this;
    const cx = w * 0.62;
    const cy = h * 0.4;
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 260; i++) {
      const arm = i % 3;
      const t = (i / 260) * 5;
      const ang = t + arm * 2.09 + now / 4000;
      const rr = t * Math.min(w, h) * 0.09;
      ctx.globalAlpha = a * (1 - t / 6) * 0.8;
      ctx.fillStyle = ['#c77dff', '#4cc9f0', '#ff9ec7'][arm];
      ctx.fillRect(cx + Math.cos(ang) * rr, cy + Math.sin(ang) * rr * 0.55, 2, 2);
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  }

  private drawSpeedLines(mult: number, now: number) {
    const { ctx, w, h } = this;
    const a = clamp(0.04 + Math.log(mult) * 0.06, 0, 0.3);
    ctx.strokeStyle = `rgba(255,255,255,${a})`;
    ctx.lineWidth = 1.2;
    for (let i = 0; i < 18; i++) {
      const len = 40 + rand(i) * 90;
      const p = ((rand(i + 5) + now / (900 + rand(i + 9) * 900)) % 1);
      const x = w * (1.1 - p * 1.4) + rand(i + 3) * 200;
      const y = h * (-0.1 + p * 1.3) - rand(i + 7) * 120;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - len * 0.8, y + len * 0.6);
      ctx.stroke();
    }
  }

  private drawSnow(dt: number, zp: number) {
    if (zp > 2.2) return;
    const { ctx, w, h } = this;
    ctx.fillStyle = 'rgba(255,255,255,.7)';
    for (const s of this.snow) {
      s.y += s.v * dt;
      if (s.y > 1) s.y -= 1;
      const x = (s.x + Math.sin(s.y * 12 + s.s) * 0.01) * w;
      ctx.beginPath();
      ctx.arc(x, s.y * h, s.s, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // ───────────────────────── graph ─────────────────────────

  private drawAxes(gx: number, gy: number, gw: number, gh: number, maxT: number, maxM: number, Y: (m: number) => number, theme: RenderTheme) {
    const { ctx } = this;
    const range = maxM - 1;
    const steps = [0.1, 0.2, 0.25, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000];
    const step = steps.find((s) => range / s <= 5) || 5000;
    ctx.font = `600 11px ${theme.font}`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (let m = 1 + step; m < maxM; m += step) {
      const y = Y(m);
      ctx.strokeStyle = 'rgba(255,255,255,.07)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(gx, y);
      ctx.lineTo(gx + gw, y);
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,.45)';
      ctx.fillText((m < 10 ? m.toFixed(m % 1 ? 1 : 0) : Math.round(m).toString()) + 'x', gx - 8, y);
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const secStep = maxT > 40000 ? 10 : maxT > 20000 ? 5 : 2;
    for (let s = secStep; s * 1000 < maxT; s += secStep) {
      const x = gx + ((s * 1000) / maxT) * gw;
      ctx.fillStyle = 'rgba(255,255,255,.35)';
      ctx.fillText(`${s}s`, x, gy + gh + 10);
    }
  }

  private drawCurve(elapsed: number, doublingMs: number, X: (t: number) => number, Y: (m: number) => number, baseY: number, color: string, glow: string) {
    const { ctx } = this;
    const n = 70;
    const pts: [number, number][] = [];
    for (let i = 0; i <= n; i++) {
      const t = (elapsed * i) / n;
      pts.push([X(t), Y(multiplierAt(t, doublingMs))]);
    }
    const [tx, ty] = pts[n];
    const [px, py] = pts[Math.max(0, n - 3)];
    this.tip = { x: tx, y: ty, angle: elapsed > 50 ? Math.atan2(ty - py, tx - px) : -0.2 };

    const fill = ctx.createLinearGradient(0, ty, 0, baseY);
    fill.addColorStop(0, hexA(color, 0.35));
    fill.addColorStop(1, hexA(color, 0));
    ctx.beginPath();
    ctx.moveTo(pts[0][0], baseY);
    for (const [x, y] of pts) ctx.lineTo(x, y);
    ctx.lineTo(tx, baseY);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();

    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.strokeStyle = color;
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.shadowColor = glow;
    ctx.shadowBlur = 18;
    ctx.stroke();
    ctx.shadowBlur = 0;
  }

  // ───────────────────────── mascot & particles ─────────────────────────

  private mascotSize(compact: boolean) {
    return compact ? Math.min(this.w, this.h) * 0.5 : clamp(Math.min(this.w, this.h) * 0.3, 74, 180);
  }

  private mascotPose(src: FrameSource, compact: boolean) {
    const S = this.mascotSize(compact);
    const bob = Math.sin(performance.now() / 260) * 2.5;
    if (src.phase === 'BETTING') {
      const x = compact ? this.w * 0.5 : this.tip.x + S * 0.15;
      const y = compact ? this.h * 0.55 + bob : this.tip.y - S * 0.42 + bob;
      return { x, y, rot: -0.05, scale: 1, S };
    }
    const rot = clamp(this.tip.angle * 0.55, -0.85, 0.05);
    if (src.phase === 'CRASHED' && src.crashedAt) {
      const t = clamp((src.now - src.crashedAt) / 900, 0, 1);
      const e = t * t;
      return {
        x: this.tip.x - S * 0.1 + e * this.w * 0.7,
        y: this.tip.y - S * 0.38 - e * this.h * 0.9,
        rot: rot + e * 7, scale: 1 - e * 0.55, S,
      };
    }
    return { x: this.tip.x - S * 0.1, y: this.tip.y - S * 0.38 + bob * 0.6, rot, scale: 1, S };
  }

  private drawMascot(src: FrameSource, mult: number, theme: RenderTheme, compact: boolean) {
    const pose = this.mascotPose(src, compact);
    const img = this.opts.getMascot(moodFor(mult, src.phase));
    const { ctx } = this;
    const S = pose.S * pose.scale;
    ctx.save();
    ctx.translate(pose.x, pose.y);
    ctx.rotate(pose.rot);
    if (img && img.complete && img.naturalWidth) {
      ctx.drawImage(img, -S / 2, -S / 2, S, S);
    } else {
      ctx.fillStyle = theme.curve;
      ctx.beginPath();
      ctx.arc(0, 0, S * 0.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private trailWorld(src: FrameSource, compact: boolean): [number, number, number] {
    const pose = this.mascotPose(src, compact);
    const [ox, oy] = this.opts.getTrailOrigin();
    const S = pose.S * pose.scale;
    const dx = ((ox - 100) / 200) * S;
    const dy = ((oy - 100) / 200) * S;
    const c = Math.cos(pose.rot);
    const s = Math.sin(pose.rot);
    return [pose.x + dx * c - dy * s, pose.y + dx * s + dy * c, pose.rot];
  }

  private updateParticles(dt: number, src: FrameSource, mult: number, reduced: boolean) {
    const compact = !!this.opts.compact;
    const trail = this.opts.getTrail();
    const crashed = src.phase === 'CRASHED';
    if (crashed && src.roundId !== this.crashHandled && src.crashedAt && src.now - src.crashedAt < 600) {
      this.crashHandled = src.roundId;
      this.shakeUntil = performance.now() + 350;
      const { x, y } = this.tip;
      for (let i = 0; i < (reduced ? 12 : 40); i++) {
        const a = Math.random() * Math.PI * 2;
        const sp = 40 + Math.random() * 220;
        this.particles.push({
          x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0, max: 0.6 + Math.random() * 0.6,
          size: 6 + Math.random() * 12, kind: 'smoke', rot: 0, vr: 0, g: -20,
          color: ['#ffd166', '#ff9f1c', '#ff4d6d', '#9aa0b5'][i % 4],
        });
      }
    }
    if (!crashed || (src.crashedAt && src.now - src.crashedAt < 900)) {
      const rate = src.phase === 'FLYING' ? (reduced ? 18 : 55) : 14;
      this.emitAcc += dt * rate;
      const [ex, ey, rot] = this.trailWorld(src, compact);
      while (this.emitAcc >= 1) {
        this.emitAcc -= 1;
        this.particles.push(this.makeTrail(trail, ex, ey, rot, src.phase === 'FLYING' ? Math.min(1, 0.5 + Math.log(mult) * 0.25) : 0.35));
      }
    }
    const list = this.particles;
    for (let i = list.length - 1; i >= 0; i--) {
      const p = list[i];
      p.life += dt;
      if (p.life >= p.max) {
        list.splice(i, 1);
        continue;
      }
      p.vy += p.g * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
    }
    if (list.length > 500) list.splice(0, list.length - 500);
  }

  private makeTrail(kind: TrailType, x: number, y: number, rot: number, power: number): Particle {
    const back = rot + Math.PI * 0.62 + (Math.random() - 0.5) * 0.5;
    const sp = (80 + Math.random() * 120) * (0.6 + power);
    const base: Particle = {
      x: x + (Math.random() - 0.5) * 6, y: y + (Math.random() - 0.5) * 6, vx: Math.cos(back) * sp, vy: Math.sin(back) * sp,
      life: 0, max: 0.5 + Math.random() * 0.5, size: 5 + Math.random() * 6, color: '#ffd166', kind, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 8, g: 0,
    };
    switch (kind) {
      case 'fire':
        base.color = ['#fff3b0', '#ffd166', '#ff9f1c', '#ff5d5d'][Math.floor(Math.random() * 4)];
        base.g = -60;
        break;
      case 'coins':
        base.color = '#ffd166';
        base.g = 380;
        base.max = 0.9;
        base.size = 5 + Math.random() * 3;
        break;
      case 'stars':
        base.color = ['#fff3b0', '#ffffff', '#a5f3fc'][Math.floor(Math.random() * 3)];
        base.max = 0.9;
        break;
      case 'neon':
        base.color = ['#00f0ff', '#ff00e5', '#39ff14'][Math.floor(Math.random() * 3)];
        base.size = 2 + Math.random() * 2;
        break;
      case 'confetti':
        base.color = ['#ff4d6d', '#ffd166', '#22d3ee', '#7c5cff', '#2ee59d'][Math.floor(Math.random() * 5)];
        base.g = 200;
        base.max = 1;
        break;
      case 'snow':
        base.color = '#ffffff';
        base.g = 40;
        base.size = 2 + Math.random() * 3;
        base.max = 1.1;
        break;
    }
    return base;
  }

  private drawParticles() {
    const { ctx } = this;
    for (const p of this.particles) {
      const t = p.life / p.max;
      const a = 1 - t;
      ctx.globalAlpha = Math.max(0, a);
      ctx.fillStyle = p.color;
      switch (p.kind) {
        case 'fire':
          ctx.globalAlpha = Math.max(0, a) * 0.9;
          ctx.fillStyle = t < 0.25 ? '#fff3b0' : t < 0.5 ? '#ffd166' : t < 0.75 ? '#ff9f1c' : '#ff5d5d';
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size * (1 - t * 0.6), 0, Math.PI * 2);
          ctx.fill();
          break;
        case 'smoke':
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size * (0.6 + t), 0, Math.PI * 2);
          ctx.fill();
          break;
        case 'coins': {
          const sx = Math.abs(Math.cos(p.rot)) * p.size + 0.5;
          ctx.beginPath();
          ctx.ellipse(p.x, p.y, sx, p.size, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#e09f3e';
          ctx.lineWidth = 1.2;
          ctx.stroke();
          break;
        }
        case 'stars':
          drawStar(ctx, p.x, p.y, p.size * (1 - t * 0.5), p.rot);
          break;
        case 'neon':
          ctx.globalCompositeOperation = 'lighter';
          ctx.strokeStyle = p.color;
          ctx.lineWidth = p.size;
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x - p.vx * 0.06, p.y - p.vy * 0.06);
          ctx.stroke();
          ctx.globalCompositeOperation = 'source-over';
          break;
        case 'confetti':
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
          ctx.restore();
          break;
        default:
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size * 0.5, 0, Math.PI * 2);
          ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }

  // ───────────────────────── text ─────────────────────────

  private drawOverlayText(src: FrameSource, mult: number, theme: RenderTheme, compact: boolean) {
    const { ctx, w, h } = this;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const big = compact ? clamp(w * 0.12, 22, 40) : clamp(w * 0.1, 40, 92);
    const cx = w / 2;
    const cy = compact ? h * 0.2 : h * 0.4;

    if (src.phase === 'BETTING') {
      if (compact) return;
      const remaining = Math.max(0, src.bettingEndsAt - src.now);
      const frac = clamp(remaining / src.bettingTotal, 0, 1);
      const r = clamp(Math.min(w, h) * 0.12, 34, 62);
      ctx.lineWidth = 6;
      ctx.strokeStyle = 'rgba(255,255,255,.12)';
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = theme.curve;
      ctx.shadowColor = theme.glow;
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac);
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.fillStyle = theme.text;
      ctx.font = `800 ${Math.round(r * 0.62)}px ${theme.font}`;
      ctx.fillText((remaining / 1000).toFixed(1), cx, cy + 1);
      ctx.font = `700 ${Math.round(clamp(w * 0.022, 12, 17))}px ${theme.font}`;
      ctx.fillStyle = 'rgba(255,255,255,.85)';
      ctx.fillText('PLACE YOUR BETS', cx, cy + r + 24);
      return;
    }

    const crashed = src.phase === 'CRASHED';
    const label = mult.toFixed(2) + 'x';
    const color = crashed ? theme.danger : mult >= 10 ? theme.gold : theme.text;
    if (crashed) {
      ctx.font = `800 ${Math.round(big * 0.26)}px ${theme.font}`;
      ctx.fillStyle = theme.danger;
      ctx.fillText('FLEW AWAY!', cx, cy - big * 0.62);
    }
    ctx.font = `900 ${Math.round(big)}px ${theme.font}`;
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(4, big * 0.09);
    ctx.strokeStyle = 'rgba(8,10,28,.55)';
    ctx.strokeText(label, cx, cy);
    ctx.shadowColor = crashed ? theme.danger : mult >= 10 ? theme.gold : theme.glow;
    ctx.shadowBlur = 24;
    ctx.fillStyle = color;
    ctx.fillText(label, cx, cy);
    ctx.shadowBlur = 0;

    if (this.zoneBanner && !compact) {
      const t = (performance.now() - this.zoneBanner.at) / 1800;
      if (t < 1) {
        const a = t < 0.15 ? t / 0.15 : t > 0.75 ? (1 - t) / 0.25 : 1;
        ctx.globalAlpha = a;
        ctx.font = `800 ${Math.round(clamp(w * 0.024, 13, 18))}px ${theme.font}`;
        const tw = ctx.measureText(this.zoneBanner.text).width + 32;
        ctx.fillStyle = 'rgba(10,12,30,.6)';
        roundRect(ctx, cx - tw / 2, 14, tw, 32, 16);
        ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.fillText(this.zoneBanner.text, cx, 30);
        ctx.globalAlpha = 1;
      } else this.zoneBanner = null;
    }
  }
}

function hexA(color: string, a: number) {
  if (color.startsWith('#') && color.length === 7) {
    const [r, g, b] = hexToRgb(color);
    return `rgba(${r},${g},${b},${a})`;
  }
  return color;
}

function drawStar(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, rot: number) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = rot + (i * Math.PI) / 5;
    const rr = i % 2 === 0 ? r : r * 0.45;
    ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  ctx.closePath();
  ctx.fill();
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
