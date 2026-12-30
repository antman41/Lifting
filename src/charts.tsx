import { useState } from 'preact/hooks';

/** Red (bench) and blue (strict): validated dark-mode slots that stay distinct for colour-blind readers. */
export const SERIES = ['#eb6263', '#338ced'];
/** One colour per linked person, me first. Red and green are close for some colour-blind readers, so lines also carry names. */
export const PEOPLE = [...SERIES, '#199e70', '#d5a021'];

export interface LinePoint {
  x: number;
  y: number;
  label: string;
}
export interface LineSeries {
  name: string;
  color: string;
  points: LinePoint[];
}

const W = 340;
const PAD = { l: 40, r: 12, t: 14, b: 24 };

function ticks(min: number, max: number, n = 4): number[] {
  if (min === max) return [min];
  const raw = (max - min) / n;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const out: number[] = [];
  for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) out.push(Math.round(v * 100) / 100);
  return out;
}

const dateLabel = (t: number, span: number) =>
  new Date(t).toLocaleDateString([], span < 75 * 86_400_000 ? { month: 'short', day: 'numeric' } : { month: 'short', year: '2-digit' });

/** Line chart with tap-to-inspect. One y scale only. */
export function LineChart({ series, height = 200, unit = '', endLabels }: { series: LineSeries[]; height?: number; unit?: string; endLabels?: boolean }) {
  const [sel, setSel] = useState<{ s: number; i: number } | null>(null);
  const all = series.flatMap((s) => s.points);
  if (all.length === 0) return <p class="muted small">No data yet.</p>;
  const xs = all.map((p) => p.x);
  const ys = all.map((p) => p.y);
  const x0 = Math.min(...xs);
  const x1 = Math.max(...xs) === x0 ? x0 + 1 : Math.max(...xs);
  const pad = (Math.max(...ys) - Math.min(...ys)) * 0.1 || 5;
  const y0 = Math.min(...ys) - pad;
  const y1 = Math.max(...ys) + pad;
  const H = height;
  const right = endLabels ? 74 : PAD.r;
  const sx = (x: number) => PAD.l + ((x - x0) / (x1 - x0)) * (W - PAD.l - right);
  const sy = (y: number) => H - PAD.b - ((y - y0) / (y1 - y0)) * (H - PAD.t - PAD.b);
  const yt = ticks(y0, y1);
  const xt = ticks(x0, x1, 3);
  // Names at the line ends, pushed apart when lines finish close together.
  const ends = endLabels ? series.flatMap((s) => (s.points.length ? [{ name: s.name, x: sx(s.points.at(-1)!.x), y: sy(s.points.at(-1)!.y) }] : [])).sort((a, b) => a.y - b.y) : [];
  for (let i = 1; i < ends.length; i++) ends[i].y = Math.max(ends[i].y, ends[i - 1].y + 13);

  const pick = (e: PointerEvent) => {
    const svg = e.currentTarget as SVGSVGElement;
    const r = svg.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    const py = ((e.clientY - r.top) / r.height) * H;
    let best: { s: number; i: number; d: number } | null = null;
    series.forEach((s, si) =>
      s.points.forEach((p, i) => {
        const d = Math.hypot(sx(p.x) - px, (sy(p.y) - py) * 0.5);
        if (!best || d < best.d) best = { s: si, i, d };
      }),
    );
    if (best) setSel({ s: (best as { s: number }).s, i: (best as { i: number }).i });
  };

  const selP = sel ? series[sel.s].points[sel.i] : null;
  return (
    <div class="chart">
      {series.length > 1 && (
        <div class="legend">
          {series.map((s) => (
            <span key={s.name}><i style={{ background: s.color }} />{s.name}</span>
          ))}
        </div>
      )}
      <div class="tip">
        {selP ? (
          <>
            <strong>{selP.label}</strong> <span class="muted">{series.length > 1 ? `${series[sel!.s].name} · ` : ''}{new Date(selP.x).toLocaleDateString([], { dateStyle: 'medium' })}</span>
          </>
        ) : (
          <span class="muted">Tap the chart for details</span>
        )}
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} class="svg" onPointerDown={pick} onPointerMove={(e) => e.buttons && pick(e)} role="img">
        {yt.map((v) => (
          <g key={v}>
            <line x1={PAD.l} x2={W - right} y1={sy(v)} y2={sy(v)} class="grid" />
            <text x={PAD.l - 6} y={sy(v) + 4} class="axis" text-anchor="end">{v}{unit}</text>
          </g>
        ))}
        {xt.map((v) => (
          <text key={v} x={sx(v)} y={H - 6} class="axis" text-anchor="middle">{dateLabel(v, x1 - x0)}</text>
        ))}
        {series.map((s) => (
          <g key={s.name}>
            <polyline fill="none" stroke={s.color} stroke-width="2" stroke-linejoin="round" points={s.points.map((p) => `${sx(p.x)},${sy(p.y)}`).join(' ')} />
            {s.points.map((p, i) => (
              <circle key={i} cx={sx(p.x)} cy={sy(p.y)} r={s.points.length > 40 ? 2.5 : 4} fill={s.color} stroke="#111111" stroke-width="2" />
            ))}
          </g>
        ))}
        {ends.map((e) => (
          <text key={e.name} x={e.x + 8} y={e.y + 4} class="axis end">{e.name.length > 9 ? `${e.name.slice(0, 8)}…` : e.name}</text>
        ))}
        {selP && (
          <>
            <line x1={sx(selP.x)} x2={sx(selP.x)} y1={PAD.t} y2={H - PAD.b} class="cross" />
            <circle cx={sx(selP.x)} cy={sy(selP.y)} r={6} fill={series[sel!.s].color} stroke="#e8ebef" stroke-width="2" />
          </>
        )}
      </svg>
    </div>
  );
}

export interface Bar {
  key: string;
  value: number;
  label: string;
  /** Short label under the bar (optional). */
  tick?: string;
}

/** Vertical bars from a zero baseline; negatives go down. Tap a bar for its value. */
export function BarChart({ bars, color, height = 170, unit = '' }: { bars: Bar[]; color: string; height?: number; unit?: string }) {
  const [sel, setSel] = useState<number | null>(null);
  if (!bars.length) return <p class="muted small">No data yet.</p>;
  const H = height;
  const vals = bars.map((b) => b.value);
  const lo = Math.min(0, ...vals);
  const hi = Math.max(0, ...vals) || 1;
  const sy = (v: number) => H - PAD.b - ((v - lo) / (hi - lo)) * (H - PAD.t - PAD.b);
  const bw = (W - PAD.l - PAD.r) / bars.length;
  const gap = Math.min(2, bw * 0.2);
  const yt = ticks(lo, hi);
  const every = Math.ceil(bars.length / 6);
  return (
    <div class="chart">
      <div class="tip">
        {sel !== null ? <strong>{bars[sel].label}</strong> : <span class="muted">Tap a bar for details</span>}
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} class="svg" role="img">
        {yt.map((v) => (
          <g key={v}>
            <line x1={PAD.l} x2={W - PAD.r} y1={sy(v)} y2={sy(v)} class={v === 0 ? 'base' : 'grid'} />
            <text x={PAD.l - 6} y={sy(v) + 4} class="axis" text-anchor="end">{v}{unit}</text>
          </g>
        ))}
        {bars.map((b, i) => {
          const x = PAD.l + i * bw + gap / 2;
          const y = sy(Math.max(0, b.value));
          const h = Math.max(1, Math.abs(sy(b.value) - sy(0)));
          return (
            <g key={b.key} onPointerDown={() => setSel(i)}>
              <rect x={PAD.l + i * bw} y={PAD.t} width={bw} height={H - PAD.t - PAD.b} fill="transparent" />
              <rect x={x} y={y} width={Math.max(1, bw - gap)} height={h} rx={Math.min(4, (bw - gap) / 2)} fill={color} opacity={sel === null || sel === i ? 1 : 0.45} />
              {b.tick && i % every === 0 && <text x={x + (bw - gap) / 2} y={H - 6} class="axis" text-anchor="middle">{b.tick}</text>}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
