import { useState } from 'react';

/**
 * Small dependency-free SVG charts for the operator dashboard.
 * Thin marks, rounded data-ends anchored to the baseline, 2px gaps, recessive grid,
 * and a per-mark hover tooltip. Text uses text colours, never the series colour.
 */

interface BarDatum {
  label: string;
  value: number;
  sub?: string;
}

export function BarChart({
  data, height = 180, format, color = 'var(--primary)', negColor = 'var(--muted)', labelEvery = 1, ariaLabel,
}: {
  data: BarDatum[]; height?: number; format: (v: number) => string; color?: string; negColor?: string; labelEvery?: number; ariaLabel: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 600;
  const H = height;
  const pad = { l: 8, r: 8, t: 16, b: 24 };
  const max = Math.max(0, ...data.map((d) => d.value));
  const min = Math.min(0, ...data.map((d) => d.value));
  const span = max - min || 1;
  const gh = H - pad.t - pad.b;
  const y = (v: number) => pad.t + ((max - v) / span) * gh;
  const slot = (W - pad.l - pad.r) / Math.max(1, data.length);
  const bw = Math.max(2, slot - 2);
  const zero = y(0);
  const h = hover !== null ? data[hover] : null;
  return (
    <div className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={ariaLabel} onMouseLeave={() => setHover(null)}>
        <line x1={pad.l} x2={W - pad.r} y1={zero} y2={zero} stroke="var(--border)" strokeWidth="1" />
        {data.map((d, i) => {
          const x = pad.l + i * slot + 1;
          const top = Math.min(y(d.value), zero);
          const hh = Math.max(d.value === 0 ? 0 : 1.5, Math.abs(y(d.value) - zero));
          const r = Math.min(4, bw / 2, hh);
          const neg = d.value < 0;
          const path = neg
            ? `M${x},${top} h${bw} v${hh - r} q0,${r} ${-r},${r} h${-(bw - 2 * r)} q${-r},0 ${-r},${-r} Z`
            : `M${x},${top + hh} v${-(hh - r)} q0,${-r} ${r},${-r} h${bw - 2 * r} q${r},0 ${r},${r} v${hh - r} Z`;
          return (
            <g key={i} onMouseEnter={() => setHover(i)}>
              <rect x={pad.l + i * slot} y={pad.t} width={slot} height={gh} fill="transparent" />
              <path d={path} fill={neg ? negColor : color} opacity={hover === null || hover === i ? 1 : 0.45} />
              {i % labelEvery === 0 && (
                <text x={x + bw / 2} y={H - 6} textAnchor="middle" className="axis-label">{d.label}</text>
              )}
            </g>
          );
        })}
      </svg>
      {h && hover !== null && (
        <div className="chart-tip" style={{ left: `${((pad.l + hover * slot + slot / 2) / W) * 100}%` }}>
          <b>{format(h.value)}</b>
          <span>{h.sub ?? h.label}</span>
        </div>
      )}
    </div>
  );
}

interface LinePoint {
  x: number;
  y: number;
}

export function LineChart({
  series, height = 180, yFormat, xFormat, yMin, yMax, ariaLabel,
}: {
  series: { name: string; color: string; dashed?: boolean; points: LinePoint[] }[];
  height?: number; yFormat: (v: number) => string; xFormat: (v: number) => string; yMin?: number; yMax?: number; ariaLabel: string;
}) {
  const [hx, setHx] = useState<number | null>(null);
  const W = 600;
  const H = height;
  const pad = { l: 46, r: 64, t: 14, b: 24 };
  const all = series.flatMap((s) => s.points);
  if (!all.length) return <div className="chart empty">Not enough rounds yet — check back in a few minutes.</div>;
  const xs = all.map((p) => p.x);
  const ys = all.map((p) => p.y);
  const x0 = Math.min(...xs);
  const x1 = Math.max(...xs) || 1;
  const lo = yMin ?? Math.min(...ys);
  const hi = yMax ?? Math.max(...ys);
  const X = (v: number) => pad.l + ((v - x0) / (x1 - x0 || 1)) * (W - pad.l - pad.r);
  const Y = (v: number) => pad.t + ((hi - v) / (hi - lo || 1)) * (H - pad.t - pad.b);
  const ticks = [lo, (lo + hi) / 2, hi];
  const nearest = (s: (typeof series)[number]) =>
    hx === null ? null : s.points.reduce((best, p) => (Math.abs(p.x - hx) < Math.abs(best.x - hx) ? p : best), s.points[0]);
  return (
    <div className="chart">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={ariaLabel}
        onMouseMove={(e) => {
          const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
          const px = ((e.clientX - r.left) / r.width) * W;
          setHx(x0 + ((px - pad.l) / (W - pad.l - pad.r)) * (x1 - x0));
        }}
        onMouseLeave={() => setHx(null)}
      >
        {ticks.map((t, i) => (
          <g key={i}>
            <line x1={pad.l} x2={W - pad.r} y1={Y(t)} y2={Y(t)} stroke="var(--border)" strokeWidth="1" strokeDasharray={i === 0 ? '' : '2 4'} />
            <text x={pad.l - 6} y={Y(t) + 4} textAnchor="end" className="axis-label">{yFormat(t)}</text>
          </g>
        ))}
        {series.map((s) => {
          const d = s.points.map((p, i) => `${i ? 'L' : 'M'}${X(p.x).toFixed(1)},${Y(p.y).toFixed(1)}`).join(' ');
          const last = s.points[s.points.length - 1];
          return (
            <g key={s.name}>
              <path d={d} fill="none" stroke={s.color} strokeWidth="2" strokeDasharray={s.dashed ? '6 5' : ''} strokeLinejoin="round" />
              <text x={X(last.x) + 6} y={Y(last.y) + 4} className="direct-label">{s.name}</text>
            </g>
          );
        })}
        {hx !== null && (
          <g>
            <line x1={X(Math.max(x0, Math.min(x1, hx)))} x2={X(Math.max(x0, Math.min(x1, hx)))} y1={pad.t} y2={H - pad.b} stroke="var(--muted)" strokeWidth="1" />
            {series.map((s) => {
              const p = nearest(s);
              return p ? <circle key={s.name} cx={X(p.x)} cy={Y(p.y)} r="4.5" fill={s.color} stroke="var(--surface)" strokeWidth="2" /> : null;
            })}
          </g>
        )}
        <text x={pad.l} y={H - 6} className="axis-label">{xFormat(x0)}</text>
        <text x={W - pad.r} y={H - 6} textAnchor="end" className="axis-label">{xFormat(x1)}</text>
      </svg>
      {hx !== null && (
        <div className="chart-tip" style={{ left: `${(X(Math.max(x0, Math.min(x1, hx))) / W) * 100}%` }}>
          {series.map((s) => {
            const p = nearest(s);
            return p ? <span key={s.name}><i style={{ background: s.color }} />{s.name}: <b>{yFormat(p.y)}</b></span> : null;
          })}
          <span>{xFormat(nearest(series[0])?.x ?? 0)}</span>
        </div>
      )}
      <div className="legend">
        {series.map((s) => (
          <span key={s.name}><i className={s.dashed ? 'dashed' : ''} style={{ borderColor: s.color, background: s.dashed ? 'transparent' : s.color }} />{s.name}</span>
        ))}
      </div>
    </div>
  );
}
