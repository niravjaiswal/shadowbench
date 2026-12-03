import { useMemo, useRef, useState, type ReactNode } from 'react';
import { cx } from '../lib/format';

// Shared conventions (see dataviz method):
// - "Same prompt" = hollow neutral dot; "Shadow prompt" = filled accent dot. Shape + fill carry identity, not color alone.
// - 2px lines, >=8px markers with a 2px surface ring, hairline recessive grid, text in text tokens.
// - Every chart has a hover tooltip; values live in the adjacent table too.

interface Tip {
  x: number;
  y: number;
  content: ReactNode;
}

function useTip() {
  const [tip, setTip] = useState<Tip | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const show = (e: React.MouseEvent, content: ReactNode) => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    setTip({ x: e.clientX - r.left, y: e.clientY - r.top, content });
  };
  const hide = () => setTip(null);
  const node = tip ? (
    <div
      className="pointer-events-none absolute z-20 min-w-40 border border-line-strong bg-surface px-3 py-2 text-xs shadow-[0_12px_32px_-12px_rgba(0,0,0,0.3)]"
      style={{ left: Math.min(tip.x + 12, (ref.current?.clientWidth ?? 600) - 200), top: tip.y + 12 }}
    >
      {tip.content}
    </div>
  ) : null;
  return { ref, show, hide, node };
}

const TipRow = ({ k, v, swatch }: { k: ReactNode; v: ReactNode; swatch?: ReactNode }) => (
  <div className="flex items-center justify-between gap-4 py-0.5">
    <span className="flex items-center gap-1.5 text-muted">
      {swatch}
      {k}
    </span>
    <span className="text-fg num">{v}</span>
  </div>
);

const Hollow = () => <span className="inline-block size-2.5 rounded-full border-[1.5px] border-base" />;
const Filled = () => <span className="inline-block size-2.5 rounded-full bg-shadow" />;

// ------------------------------------------------------------------ Dumbbell
export interface DumbbellRow {
  id: string;
  label: string;
  sub?: string;
  a: number | null; // baseline
  b: number | null; // shadow
  aCI?: [number, number] | null;
  bCI?: [number, number] | null;
  isRef?: boolean;
}

export function Dumbbell({ rows, format, domain, height, unitLabel }: { rows: DumbbellRow[]; format: (v: number) => string; domain?: [number, number]; height?: number; unitLabel?: string }) {
  const { ref, show, hide, node } = useTip();
  const W = 640;
  const left = 150;
  const right = 78;
  const rowH = 34;
  const top = 24;
  const H = height ?? top + rows.length * rowH + 26;
  const vals = rows.flatMap((r) => [r.a, r.b, ...(r.aCI ?? []), ...(r.bCI ?? [])]).filter((v): v is number => v !== null && v !== undefined);
  const [lo, hi] = domain ?? [Math.max(0, Math.floor((Math.min(...vals, 1) - 0.05) * 10) / 10), Math.min(1, Math.ceil((Math.max(...vals, 0) + 0.02) * 10) / 10)];
  const x = (v: number) => left + ((v - lo) / (hi - lo || 1)) * (W - left - right);
  const ticks = useMemo(() => {
    const n = 5;
    return Array.from({ length: n + 1 }, (_, i) => lo + ((hi - lo) * i) / n);
  }, [lo, hi]);
  return (
    <div ref={ref} className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Same prompt vs shadow prompt per model">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={x(t)} x2={x(t)} y1={top - 8} y2={H - 22} stroke="var(--grid)" strokeWidth={1} />
            <text x={x(t)} y={H - 6} textAnchor="middle" fontSize={10.5} fill="var(--faint)" className="num">
              {format(t)}
            </text>
          </g>
        ))}
        {unitLabel && (
          <text x={W - right} y={12} textAnchor="end" fontSize={9.5} fill="var(--faint)" className="axis-title">
            {unitLabel}
          </text>
        )}
        {rows.map((r, i) => {
          const cy = top + i * rowH + rowH / 2;
          const has = r.a !== null && r.b !== null;
          const up = has && (r.b as number) >= (r.a as number);
          return (
            <g
              key={r.id}
              onMouseMove={(e) =>
                show(
                  e,
                  <div>
                    <div className="mb-1 font-medium text-fg">
                      {r.label} {r.isRef && <span className="font-normal text-muted">· reference</span>}
                    </div>
                    <TipRow swatch={<Hollow />} k="Same prompt" v={r.a === null ? '—' : format(r.a)} />
                    <TipRow swatch={<Filled />} k="Shadow" v={r.b === null ? '—' : format(r.b)} />
                    {has && <TipRow k="Δ" v={`${(r.b as number) - (r.a as number) >= 0 ? '+' : '−'}${format(Math.abs((r.b as number) - (r.a as number)))}`} />}
                  </div>,
                )
              }
              onMouseLeave={hide}
            >
              <rect x={0} y={cy - rowH / 2} width={W} height={rowH} fill="transparent" />
              {i % 2 === 0 && <rect x={left - 8} y={cy - rowH / 2} width={W - left - right + 16} height={rowH} fill="var(--surface-2)" opacity={0.35} rx={0} />}
              <text x={left - 14} y={cy - (r.sub ? 2 : -4)} textAnchor="end" fontSize={12} fill="var(--fg)" fontWeight={400}>
                {r.label}
              </text>
              {r.sub && (
                <text x={left - 14} y={cy + 11} textAnchor="end" fontSize={10} fill="var(--faint)">
                  {r.sub}
                </text>
              )}
              {r.bCI && <line x1={x(r.bCI[0])} x2={x(r.bCI[1])} y1={cy + 6} y2={cy + 6} stroke="var(--shadow)" strokeOpacity={0.35} strokeWidth={2} strokeLinecap="round" />}
              {has && <line x1={x(r.a as number)} x2={x(r.b as number)} y1={cy} y2={cy} stroke={up ? 'var(--shadow)' : 'var(--bad)'} strokeOpacity={0.55} strokeWidth={2} strokeLinecap="round" />}
              {r.a !== null && <circle cx={x(r.a)} cy={cy} r={5} fill="var(--surface)" stroke="var(--baseline)" strokeWidth={2.25} />}
              {r.b !== null && <circle cx={x(r.b)} cy={cy} r={6} fill="var(--shadow)" stroke="var(--surface)" strokeWidth={2} />}
              {has && (
                <text x={W - 4} y={cy + 4} textAnchor="end" fontSize={11} fill="var(--muted)" className="num">
                  {(r.b as number) - (r.a as number) >= 0 ? '+' : '−'}
                  {format(Math.abs((r.b as number) - (r.a as number)))}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      {node}
    </div>
  );
}

// ------------------------------------------------------------------ Cost vs quality scatter
export interface ScatterPoint {
  id: string;
  label: string;
  ax: number;
  ay: number | null; // baseline
  bx: number;
  by: number | null; // shadow
  isRef?: boolean;
}

export function CostQuality({ points, yLabel, yFormat, xFormat }: { points: ScatterPoint[]; yLabel: string; yFormat: (v: number) => string; xFormat: (v: number) => string }) {
  const { ref, show, hide, node } = useTip();
  const W = 640;
  const H = 360;
  const m = { l: 52, r: 24, t: 18, b: 40 };
  const xs = points.flatMap((p) => [p.ax, p.bx]).filter((v) => v > 0);
  const ys = points.flatMap((p) => [p.ay, p.by]).filter((v): v is number => v !== null);
  if (!xs.length || !ys.length) return <div className="p-6 text-sm text-muted">Not enough data.</div>;
  const lx0 = Math.log10(Math.min(...xs) * 0.7);
  const lx1 = Math.log10(Math.max(...xs) * 1.4);
  const y0 = Math.max(0, Math.floor((Math.min(...ys) - 0.04) * 20) / 20);
  const y1 = Math.min(1, Math.ceil((Math.max(...ys) + 0.02) * 20) / 20);
  const X = (v: number) => m.l + ((Math.log10(Math.max(v, 1e-9)) - lx0) / (lx1 - lx0 || 1)) * (W - m.l - m.r);
  const Y = (v: number) => H - m.b - ((v - y0) / (y1 - y0 || 1)) * (H - m.t - m.b);
  const xticks: number[] = [];
  for (let e = Math.floor(lx0); e <= Math.ceil(lx1); e++) for (const k of [1, 2, 5]) {
    const v = k * 10 ** e;
    if (Math.log10(v) >= lx0 && Math.log10(v) <= lx1) xticks.push(v);
  }
  const yticks = Array.from({ length: 6 }, (_, i) => y0 + ((y1 - y0) * i) / 5);
  // Pareto frontier over shadow points: cheapest for a given quality
  const sh = points.filter((p) => p.by !== null).map((p) => ({ x: p.bx, y: p.by as number, id: p.id })).sort((a, b) => a.x - b.x);
  const frontier: typeof sh = [];
  for (const p of sh) if (!frontier.length || p.y > frontier[frontier.length - 1].y) frontier.push(p);
  // Greedy label placement: try 8 spots around each shadow dot, keep the first that stays inside
  // the plot and clears every dot and already-placed label. Unplaceable labels are dropped
  // (the tooltip still names the point).
  const labelPos = new Map<string, { x: number; y: number; anchor: 'start' | 'end' }>();
  {
    type Box = { x0: number; y0: number; x1: number; y1: number };
    const hit = (a: Box, b: Box) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
    const taken: Box[] = [];
    for (const p of points) {
      if (p.ay !== null) taken.push({ x0: X(p.ax) - 6, y0: Y(p.ay) - 6, x1: X(p.ax) + 6, y1: Y(p.ay) + 6 });
      if (p.by !== null) taken.push({ x0: X(p.bx) - 7, y0: Y(p.by) - 7, x1: X(p.bx) + 7, y1: Y(p.by) + 7 });
    }
    const order = points.filter((p) => p.by !== null).sort((a, b) => (b.by as number) - (a.by as number));
    for (const p of order) {
      const cx = X(p.bx);
      const cy = Y(p.by as number);
      const w = p.label.length * 5.9 + 2;
      const h = 12;
      const spots: { dx: number; dy: number; anchor: 'start' | 'end' }[] = [
        { dx: 9, dy: -7, anchor: 'start' },
        { dx: 9, dy: 12, anchor: 'start' },
        { dx: -9, dy: -7, anchor: 'end' },
        { dx: -9, dy: 12, anchor: 'end' },
        { dx: 10, dy: 4, anchor: 'start' },
        { dx: -10, dy: 4, anchor: 'end' },
        { dx: 9, dy: -19, anchor: 'start' },
        { dx: 9, dy: 24, anchor: 'start' },
        { dx: -9, dy: -19, anchor: 'end' },
        { dx: -9, dy: 24, anchor: 'end' },
        { dx: 9, dy: 36, anchor: 'start' },
        { dx: -9, dy: 36, anchor: 'end' },
        { dx: -9, dy: -31, anchor: 'end' },
        { dx: 9, dy: -31, anchor: 'start' },
      ];
      for (const sp of spots) {
        const x = cx + sp.dx;
        const y = cy + sp.dy;
        const box = { x0: sp.anchor === 'start' ? x : x - w, x1: sp.anchor === 'start' ? x + w : x, y0: y - h + 2, y1: y + 2 };
        if (box.x0 < m.l || box.x1 > W - 2 || box.y0 < 0 || box.y1 > H - m.b) continue;
        if (taken.some((t) => hit(t, box))) continue;
        taken.push(box);
        labelPos.set(p.id, { x, y, anchor: sp.anchor });
        break;
      }
    }
  }
  return (
    <div ref={ref} className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Cost per 1k requests vs quality">
        <defs>
          <marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
            <path d="M 0 0 L 10 5 L 0 10 z" fill="var(--shadow)" opacity={0.6} />
          </marker>
        </defs>
        {yticks.map((t) => (
          <g key={t}>
            <line x1={m.l} x2={W - m.r} y1={Y(t)} y2={Y(t)} stroke="var(--grid)" />
            <text x={m.l - 8} y={Y(t) + 3.5} textAnchor="end" fontSize={10.5} fill="var(--faint)" className="num">
              {yFormat(t)}
            </text>
          </g>
        ))}
        {xticks.map((t) => (
          <g key={t}>
            <line x1={X(t)} x2={X(t)} y1={m.t} y2={H - m.b} stroke="var(--grid)" />
            <text x={X(t)} y={H - m.b + 16} textAnchor="middle" fontSize={10.5} fill="var(--faint)" className="num">
              {xFormat(t)}
            </text>
          </g>
        ))}
        <text x={(W + m.l) / 2} y={H - 4} textAnchor="middle" fontSize={9.5} fill="var(--muted)" className="axis-title">
          Cost per 1,000 requests (log scale) →
        </text>
        <text x={12} y={(H - m.b) / 2} textAnchor="middle" fontSize={9.5} fill="var(--muted)" className="axis-title" transform={`rotate(-90 12 ${(H - m.b) / 2})`}>
          {yLabel} →
        </text>
        {frontier.length > 1 && (
          <polyline points={frontier.map((p) => `${X(p.x)},${Y(p.y)}`).join(' ')} fill="none" stroke="var(--shadow)" strokeOpacity={0.25} strokeWidth={6} strokeLinejoin="round" strokeLinecap="round" />
        )}
        {points.map((p) =>
          p.ay !== null && p.by !== null && (Math.abs(X(p.ax) - X(p.bx)) > 4 || Math.abs(Y(p.ay) - Y(p.by)) > 4) ? (
            <line key={`l-${p.id}`} x1={X(p.ax)} y1={Y(p.ay)} x2={X(p.bx)} y2={Y(p.by)} stroke="var(--shadow)" strokeOpacity={0.5} strokeWidth={1.5} markerEnd="url(#arrow)" />
          ) : null,
        )}
        {points.map((p) => (
          <g
            key={p.id}
            onMouseMove={(e) =>
              show(
                e,
                <div>
                  <div className="mb-1 font-medium text-fg">
                    {p.label}
                    {p.isRef && <span className="font-normal text-muted"> · reference</span>}
                  </div>
                  <TipRow swatch={<Hollow />} k="Same prompt" v={`${p.ay === null ? '—' : yFormat(p.ay)} · ${xFormat(p.ax)}`} />
                  <TipRow swatch={<Filled />} k="Shadow" v={`${p.by === null ? '—' : yFormat(p.by)} · ${xFormat(p.bx)}`} />
                </div>,
              )
            }
            onMouseLeave={hide}
            className="cursor-default"
          >
            {p.ay !== null && <circle cx={X(p.ax)} cy={Y(p.ay)} r={5} fill="var(--surface)" stroke="var(--baseline)" strokeWidth={2.25} />}
            {p.by !== null && <circle cx={X(p.bx)} cy={Y(p.by)} r={6} fill="var(--shadow)" stroke="var(--surface)" strokeWidth={2} />}
            {labelPos.has(p.id) && (
              <text x={labelPos.get(p.id)!.x} y={labelPos.get(p.id)!.y} textAnchor={labelPos.get(p.id)!.anchor} fontSize={10.5} fill="var(--fg)" fontWeight={400}>
                {p.label}
              </text>
            )}
            <circle cx={X(p.bx)} cy={Y(p.by ?? p.ay ?? 0)} r={14} fill="transparent" />
          </g>
        ))}
      </svg>
      {node}
    </div>
  );
}

// ------------------------------------------------------------------ Heatmap (pairwise agreement)
// Sequential: one hue (periwinkle), light → deep. Diverging: terracotta arm ↔ neutral ↔ periwinkle arm.
const seqRamp = ['#e4ebf6', '#c3d3ef', '#9ab4e4', '#6f94dc', '#4a72c2', '#2f5299', '#163566'];

function seqColor(v: number, lo: number, hi: number) {
  const t = Math.max(0, Math.min(0.9999, (v - lo) / (hi - lo || 1)));
  return seqRamp[Math.floor(t * seqRamp.length)];
}

function divColor(v: number, max: number) {
  const neg = ['#f6d4bf', '#ee9b68', '#cf5414'];
  const pos = ['#c3d3ef', '#7f9fdd', '#3b68c0'];
  const t = Math.min(1, Math.abs(v) / (max || 1));
  if (t < 0.12) return 'var(--surface-2)';
  return (v < 0 ? neg : pos)[Math.min(2, Math.floor(t * 3))];
}

// Text ink per cell fill, by luminance: deep fills get white, light fills near-black, neutral cells follow the theme.
function inkFor(fill: string) {
  if (!fill.startsWith('#')) return 'var(--fg)';
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(fill.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.3 ? '#ffffff' : '#0c0a08';
}

export function Heatmap({ labels, values, mode = 'seq', format, domain, refIndex }: { labels: string[]; values: (number | null)[][]; mode?: 'seq' | 'div'; format: (v: number) => string; domain?: [number, number]; refIndex?: number }) {
  const { ref, show, hide, node } = useTip();
  const n = labels.length;
  const cell = 40;
  const left = 132;
  const top = 8;
  const W = left + n * cell + 8;
  const H = top + n * cell + 96;
  const flat = values.flat().filter((v): v is number => v !== null);
  const off = values.flatMap((r, i) => r.filter((_, j) => j !== i)).filter((v): v is number => v !== null);
  const [lo, hi] = domain ?? [Math.min(...off, 1), Math.max(...off, 0)];
  const dmax = Math.max(...flat.map(Math.abs), 0.01);
  return (
    <div ref={ref} className="relative overflow-x-auto">
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', maxWidth: W * 1.25, minWidth: 320 }} role="img" aria-label="Pairwise agreement matrix">
        {labels.map((l, i) => (
          <g key={`r${i}`}>
            <text x={left - 8} y={top + i * cell + cell / 2 + 4} textAnchor="end" fontSize={11} fill={i === refIndex ? 'var(--fg)' : 'var(--muted)'} fontWeight={i === refIndex ? 500 : 400}>
              {l.length > 18 ? l.slice(0, 17) + '…' : l}
              {i === refIndex ? ' ★' : ''}
            </text>
            <text
              x={left + i * cell + cell / 2}
              y={top + n * cell + 10}
              textAnchor="end"
              fontSize={11}
              fill={i === refIndex ? 'var(--fg)' : 'var(--muted)'}
              transform={`rotate(-45 ${left + i * cell + cell / 2} ${top + n * cell + 10})`}
            >
              {l.length > 16 ? l.slice(0, 15) + '…' : l}
            </text>
          </g>
        ))}
        {values.map((row, i) =>
          row.map((v, j) => {
            const diag = i === j && mode === 'seq';
            const fill = v === null ? 'var(--surface-2)' : diag ? 'var(--surface-2)' : mode === 'seq' ? seqColor(v, lo, hi) : divColor(v, dmax);
            return (
              <g key={`${i}-${j}`} onMouseMove={(e) => show(e, <div><div className="text-fg">{labels[i]} × {labels[j]}</div><div className="mt-0.5 text-muted">{v === null ? 'no overlap' : `${mode === 'div' ? 'Δ agreement' : 'Agreement'}: ${format(v)}`}</div></div>)} onMouseLeave={hide}>
                <rect x={left + j * cell + 1} y={top + i * cell + 1} width={cell - 2} height={cell - 2} rx={1} fill={fill} />
                {v !== null && !diag && (
                  <text x={left + j * cell + cell / 2} y={top + i * cell + cell / 2 + 4} textAnchor="middle" fontSize={10.5} fill={inkFor(fill)} className="num" fontWeight={400}>
                    {format(v)}
                  </text>
                )}
              </g>
            );
          }),
        )}
      </svg>
      {node}
    </div>
  );
}

export function SeqLegend({ lo, hi, format }: { lo: number; hi: number; format: (v: number) => string }) {
  return (
    <div className="flex items-center gap-2 text-[11px] text-muted">
      <span className="num">{format(lo)}</span>
      <div className="flex h-2 overflow-hidden rounded-full">
        {seqRamp.map((c) => (
          <span key={c} className="h-full w-5" style={{ background: c }} />
        ))}
      </div>
      <span className="num">{format(hi)}</span>
    </div>
  );
}

// ------------------------------------------------------------------ Latency range bars
export interface LatRow {
  id: string;
  label: string;
  a?: { p50: number; p95: number } | null;
  b?: { p50: number; p95: number } | null;
}

export function LatencyBars({ rows, format }: { rows: LatRow[]; format: (v: number) => string }) {
  const { ref, show, hide, node } = useTip();
  const W = 640;
  const left = 150;
  const right = 20;
  const rowH = 34;
  const H = 16 + rows.length * rowH + 24;
  const max = Math.max(...rows.flatMap((r) => [r.a?.p95 ?? 0, r.b?.p95 ?? 0]), 1) * 1.08;
  const X = (v: number) => left + (v / max) * (W - left - right);
  const step = niceStep(max / 5);
  const ticks: number[] = [];
  for (let t = 0; t <= max; t += step) ticks.push(t);
  return (
    <div ref={ref} className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Latency p50 to p95">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={X(t)} x2={X(t)} y1={8} y2={H - 22} stroke="var(--grid)" />
            <text x={X(t)} y={H - 6} textAnchor="middle" fontSize={10.5} fill="var(--faint)" className="num">
              {format(t)}
            </text>
          </g>
        ))}
        {rows.map((r, i) => {
          const cy = 16 + i * rowH + rowH / 2;
          return (
            <g
              key={r.id}
              onMouseMove={(e) =>
                show(
                  e,
                  <div>
                    <div className="mb-1 font-medium text-fg">{r.label}</div>
                    {r.a && <TipRow swatch={<Hollow />} k="Same prompt p50 / p95" v={`${format(r.a.p50)} / ${format(r.a.p95)}`} />}
                    {r.b && <TipRow swatch={<Filled />} k="Shadow p50 / p95" v={`${format(r.b.p50)} / ${format(r.b.p95)}`} />}
                  </div>,
                )
              }
              onMouseLeave={hide}
            >
              <rect x={0} y={cy - rowH / 2} width={W} height={rowH} fill="transparent" />
              <text x={left - 14} y={cy + 4} textAnchor="end" fontSize={12} fill="var(--fg)" fontWeight={400}>
                {r.label}
              </text>
              {r.a && (
                <g>
                  <line x1={X(r.a.p50)} x2={X(r.a.p95)} y1={cy - 6} y2={cy - 6} stroke="var(--baseline)" strokeWidth={2} strokeOpacity={0.6} strokeLinecap="round" />
                  <circle cx={X(r.a.p50)} cy={cy - 6} r={4.5} fill="var(--surface)" stroke="var(--baseline)" strokeWidth={2} />
                </g>
              )}
              {r.b && (
                <g>
                  <line x1={X(r.b.p50)} x2={X(r.b.p95)} y1={cy + 6} y2={cy + 6} stroke="var(--shadow)" strokeWidth={2} strokeOpacity={0.6} strokeLinecap="round" />
                  <circle cx={X(r.b.p50)} cy={cy + 6} r={5} fill="var(--shadow)" stroke="var(--surface)" strokeWidth={2} />
                </g>
              )}
            </g>
          );
        })}
      </svg>
      {node}
    </div>
  );
}

function niceStep(raw: number) {
  const p = 10 ** Math.floor(Math.log10(raw || 1));
  const n = raw / p;
  return (n < 1.5 ? 1 : n < 3.5 ? 2 : n < 7.5 ? 5 : 10) * p;
}

// ------------------------------------------------------------------ Feature bars (prompt features vs model preference)
export function FeatureCompare({ rows }: { rows: { key: string; label: string; canonical: number; candidate: number; pref?: number }[] }) {
  return (
    <div className="space-y-1.5">
      {rows.map((r) => (
        <div key={r.key} className="grid grid-cols-[150px_1fr_54px] items-center gap-3 text-xs">
          <div className="truncate text-muted">{r.label}</div>
          <div className="relative h-4">
            <div className="absolute inset-y-[7px] left-0 right-0 rounded-full bg-line" />
            <div className="absolute top-1 size-2 -translate-x-1/2 rounded-full border-2 border-base bg-surface" style={{ left: `${r.canonical * 100}%` }} title={`Canonical: ${Math.round(r.canonical * 100)}%`} />
            <div className="absolute top-0.5 size-3 -translate-x-1/2 rounded-full bg-shadow ring-2 ring-surface" style={{ left: `${r.candidate * 100}%` }} title={`Shadow: ${Math.round(r.candidate * 100)}%`} />
          </div>
          <div className={cx('text-right num', r.pref === undefined ? 'text-faint' : r.pref > 0.2 ? 'text-good' : r.pref < -0.05 ? 'text-bad' : 'text-muted')} title="Simulated model's preference weight for this feature">
            {r.pref === undefined ? '' : `${r.pref > 0 ? '+' : ''}${r.pref.toFixed(2)}`}
          </div>
        </div>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ Tiny distribution strip (latencies)
export function Strip({ values, max, tone }: { values: number[]; max: number; tone: 'baseline' | 'shadow' }) {
  return (
    <svg viewBox="0 0 120 14" className="h-3.5 w-28">
      <line x1={0} x2={120} y1={7} y2={7} stroke="var(--line)" />
      {values.map((v, i) => (
        <circle key={i} cx={(v / max) * 116 + 2} cy={7} r={1.6} fill={tone === 'shadow' ? 'var(--shadow)' : 'var(--baseline)'} opacity={0.5} />
      ))}
    </svg>
  );
}
