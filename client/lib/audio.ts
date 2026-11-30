/** Tiny synthesized sound kit — no audio files, no licensing questions. */
let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let volume = 0.6;
let muted = false;

export function initAudio() {
  if (ctx) return;
  try {
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : volume * 0.5;
    master.connect(ctx.destination);
  } catch {
    ctx = null;
  }
}

export function setAudio(vol: number, mute: boolean) {
  volume = vol;
  muted = mute;
  if (master) master.gain.value = muted ? 0 : volume * 0.5;
}

function tone(freq: number, dur: number, type: OscillatorType = 'sine', gain = 0.3, at = 0, slideTo?: number) {
  if (!ctx || !master || muted) return;
  const t = ctx.currentTime + at;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + dur + 0.02);
}

function noise(dur: number, gain = 0.3, from = 3000, to = 200, at = 0) {
  if (!ctx || !master || muted) return;
  const t = ctx.currentTime + at;
  const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * dur), ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const f = ctx.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.setValueAtTime(from, t);
  f.frequency.exponentialRampToValueAtTime(to, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(master);
  src.start(t);
}

export type Sfx = 'bet' | 'tick' | 'liftoff' | 'cashout' | 'crash' | 'bigwin' | 'msg' | 'gift' | 'zone' | 'cancel';

export function play(s: Sfx) {
  if (!ctx) return;
  if (ctx.state === 'suspended') void ctx.resume();
  switch (s) {
    case 'bet': tone(660, 0.07, 'square', 0.12); tone(990, 0.08, 'square', 0.1, 0.05); break;
    case 'cancel': tone(520, 0.08, 'triangle', 0.15); tone(390, 0.1, 'triangle', 0.12, 0.06); break;
    case 'tick': tone(1200, 0.035, 'sine', 0.08); break;
    case 'liftoff': noise(0.6, 0.18, 800, 4000); tone(180, 0.6, 'sawtooth', 0.06, 0, 520); break;
    case 'cashout': tone(988, 0.09, 'square', 0.13); tone(1319, 0.18, 'square', 0.13, 0.08); break;
    case 'crash': noise(0.55, 0.35, 2500, 120); tone(140, 0.5, 'sine', 0.3, 0, 40); break;
    case 'bigwin': [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, 0.22, 'triangle', 0.18, i * 0.08)); break;
    case 'msg': tone(740, 0.06, 'sine', 0.15); tone(990, 0.09, 'sine', 0.13, 0.06); break;
    case 'gift': [1047, 1319, 1568, 2093, 1568, 2637].forEach((f, i) => tone(f, 0.16, 'triangle', 0.12, i * 0.06)); break;
    case 'zone': tone(1175, 0.18, 'triangle', 0.1); tone(1568, 0.22, 'triangle', 0.08, 0.07); break;
  }
}
