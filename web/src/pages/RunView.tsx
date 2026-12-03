import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ArrowRight, Ban, CheckCircle2, CircleHelp, Download, FileJson, Lightbulb, Pencil, RefreshCw, Square, Star, Trash2, TriangleAlert, XCircle } from 'lucide-react';
import type { CaseRow, ModelSummary, Recommendation, Result, RunSummary } from '../../../shared/types';
import { api, type RouterConfig } from '../api';
import { useApp, useAsync } from '../lib/hooks';
import { ago, cx, FAMILY_LABEL, ms, pct, pts, pval, signedPct, signedUsd, usd } from '../lib/format';
import { go, href } from '../lib/router';
import { Badge, Button, Card, CopyButton, Delta, Drawer, Empty, ErrorBox, Input, Loading, Progress, Segmented, Select, SimBadge, Stat, Tabs, Terminal, Tooltip, VariantKey } from '../components/ui';
import { CostQuality, Dumbbell, Heatmap, LatencyBars, SeqLegend, Strip } from '../components/charts';
import { FullPromptDiff, PromptView } from '../components/prompt';
import { StatusPill, useRunEvents } from '../components/runs';

type Tab = 'overview' | 'agreement' | 'cases' | 'prompts' | 'export';

export default function RunView({ id, tab }: { id: string; tab?: string }) {
  const sum = useAsync(() => api.run(id), [id]);
  const t = (['overview', 'agreement', 'cases', 'prompts', 'export'].includes(tab ?? '') ? tab : 'overview') as Tab;
  const setTab = (x: Tab) => go({ name: 'run', id, tab: x });
  const live = useRunEvents(sum.data?.run, () => void sum.reload());
  const { toast } = useApp();
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState('');

  // refresh partial results while running
  useEffect(() => {
    if (!live || live.status !== 'running') return;
    const h = setInterval(() => void sum.reload(), 2500);
    return () => clearInterval(h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live?.status]);

  if (sum.error) return <ErrorBox error={sum.error} />;
  if (!sum.data) return <Loading />;
  const { run, suite } = sum.data;
  const running = run.status === 'running' || run.status === 'queued';
  const done = live?.done ?? run.doneJobs;
  const total = live?.total ?? run.totalJobs;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-line pb-5">
        <div className="min-w-0">
          <div className="eyebrow">
            <a href={href({ name: 'runs' })} className="hover:text-fg">
              Runs
            </a>{' '}
            /{' '}
            <a href={href({ name: 'suite', id: suite.id })} className="hover:text-fg">
              {suite.name}
            </a>
          </div>
          {renaming ? (
            <form
              className="mt-1 flex gap-2"
              onSubmit={async (e) => {
                e.preventDefault();
                await api.renameRun(run.id, name);
                setRenaming(false);
                void sum.reload();
              }}
            >
              <Input value={name} onChange={(e) => setName(e.target.value)} autoFocus className="w-96" />
              <Button type="submit" size="md" variant="primary">
                Save
              </Button>
            </form>
          ) : (
            <h1 className="display group mt-2.5 flex items-center gap-3 text-[34px]">
              {run.name}
              <button
                onClick={() => {
                  setName(run.name);
                  setRenaming(true);
                }}
                className="text-faint opacity-0 group-hover:opacity-100 hover:text-fg"
                aria-label="Rename"
              >
                <Pencil className="size-4" />
              </button>
            </h1>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-2 font-mono text-[11px] text-muted">
            <StatusPill status={run.status} />
            {run.simulated && <SimBadge />}
            <span>
              {run.config.modelIds.length} models × {run.config.variants.length} prompts × {Math.round(run.totalJobs / Math.max(1, run.config.modelIds.length * run.config.variants.length * run.config.repeats))} cases
              {run.config.repeats > 1 && ` × ${run.config.repeats} repeats`}
            </span>
            <span>· {ago(run.createdAt)}</span>
            {!run.simulated && <span>· spend {usd(live?.cost ?? run.totalCost)}</span>}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {running ? (
            <Button variant="danger" icon={<Ban className="size-3.5" />} onClick={() => api.cancelRun(run.id).then(() => toast('Cancelling…', 'info'))}>
              Cancel
            </Button>
          ) : (
            <Button
              icon={<RefreshCw className="size-3.5" />}
              onClick={async () => {
                const r = await api.rerun(run.id);
                toast('Rerun started with current shadow prompts');
                go({ name: 'run', id: r.id });
              }}
            >
              Rerun
            </Button>
          )}
          <a href={`/api/runs/${encodeURIComponent(run.id)}/export.csv`}>
            <Button icon={<Download className="size-3.5" />}>CSV</Button>
          </a>
          <Button variant="primary" icon={<FileJson className="size-3.5" />} onClick={() => setTab('export')}>
            Router config
          </Button>
          <Button
            variant="ghost"
            icon={<Trash2 className="size-3.5" />}
            onClick={async () => {
              if (!confirm('Delete this run and its results? This cannot be undone.')) return;
              await api.deleteRun(run.id);
              go({ name: 'runs' });
            }}
          />
        </div>
      </div>

      {running && (
        <div className="border border-line bg-surface-2 px-4 py-3">
          <div className="mb-2 flex items-center justify-between text-sm">
            <span className="flex items-center gap-2 font-medium">
              <span className="pulse size-2 bg-solar outline outline-1 outline-fg/40" /> Running… results update live
            </span>
            <span className="text-xs text-muted num">
              {done.toLocaleString()} / {total.toLocaleString()} calls{(live?.errors ?? 0) > 0 && ` · ${live?.errors} errors`}
            </span>
          </div>
          <Progress value={total ? done / total : 0} />
        </div>
      )}
      {run.error && <ErrorBox error={run.error} />}
      {run.simulated && !running && (
        <div className="flex items-start gap-2.5 border border-line bg-surface px-4 py-2.5 text-xs leading-relaxed text-muted">
          <TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-warn" />
          <span>
            <b className="text-fg">Simulated run.</b> Outputs come from ShadowBench’s built-in simulator, which models prompt sensitivity from prompt structure (XML, few-shot, output contracts…) per model family. Use it to explore the workflow and
            the analysis — not as evidence about real models. Costs shown are what these calls would cost at the listed prices.
          </span>
        </div>
      )}

      <Tabs
        value={t}
        onChange={setTab}
        tabs={[
          { id: 'overview', label: 'Overview' },
          { id: 'agreement', label: 'Agreement' },
          { id: 'cases', label: 'Cases' },
          { id: 'prompts', label: 'Prompts' },
          { id: 'export', label: 'Router config' },
        ]}
      />

      {t === 'overview' && <Overview s={sum.data} />}
      {t === 'agreement' && <Agreement s={sum.data} />}
      {t === 'cases' && <Cases s={sum.data} running={running} />}
      {t === 'prompts' && <Prompts s={sum.data} />}
      {t === 'export' && <Export s={sum.data} />}
    </div>
  );
}

// ================================================================== Overview
type Metric = 'accuracy' | 'agreement' | 'formatRate';
const METRIC_LABEL: Record<Metric, string> = { accuracy: 'Accuracy', agreement: 'Agreement with reference', formatRate: 'Format compliance' };

function Overview({ s }: { s: RunSummary }) {
  const { headline: h, models } = s;
  const hasAcc = models.some((m) => m.baseline?.accuracy !== null && m.baseline?.accuracy !== undefined);
  const [metric, setMetric] = useState<Metric>(hasAcc ? 'accuracy' : 'agreement');
  const [yMetric, setYMetric] = useState<'accuracy' | 'agreement'>(hasAcc ? 'accuracy' : 'agreement');
  const sorted = useMemo(() => [...models].sort((a, b) => (b.isReference ? 1 : 0) - (a.isReference ? 1 : 0) || (b.delta?.[metric] ?? 0) - (a.delta?.[metric] ?? 0)), [models, metric]);
  const costDelta = h.costBaseline > 0 ? h.costShadow / h.costBaseline - 1 : null;
  const insights = useMemo(() => buildInsights(s), [s]);

  if (!models.some((m) => m.baseline)) return <Empty title="No results yet">Results appear here as calls complete.</Empty>;

  return (
    <div className="space-y-5">
      <div className="stat-grid grid grid-cols-2 gap-px border border-line bg-line lg:grid-cols-3 xl:grid-cols-6">
        <Stat
          label="Portability gap"
          hint="Reference model’s accuracy on its own (canonical) prompt minus the mean accuracy of the other models on that same prompt."
          value={h.portabilityGap !== null ? pts(h.portabilityGap, 1).replace('+', '') : '—'}
          sub={h.portabilityGap !== null && h.portabilityGap <= 0 ? 'others beat the reference' : 'same prompt, ref vs rest'}
        />
        <Stat
          label="Gap closed by shadows"
          hint="Share of the portability gap recovered when each model gets its own shadow prompt. >100% means shadows outperform the reference."
          value={h.gapClosed !== null ? pct(h.gapClosed) : '—'}
          sub={h.gapClosed !== null ? (h.gapClosed >= 1 ? 'shadows match or beat the reference' : 'of the gap recovered') : 'needs a positive gap'}
        />
        <Stat
          label="Agreement with reference"
          hint="How often non-reference models give the same answer as the reference model does on the canonical prompt. The router property: swapping models shouldn’t change answers."
          value={pct(h.fleetAgreementShadow)}
          delta={<Delta value={h.fleetAgreementShadow !== null && h.fleetAgreementBaseline !== null ? h.fleetAgreementShadow - h.fleetAgreementBaseline : null} format={(v) => pts(v, 0)} className="text-xs" />}
          sub={`was ${pct(h.fleetAgreementBaseline)} with the same prompt`}
        />
        <Stat
          label="Mean accuracy"
          value={pct(h.meanAccShadow)}
          delta={<Delta value={h.meanAccShadow !== null && h.meanAccBaseline !== null ? h.meanAccShadow - h.meanAccBaseline : null} format={(v) => pts(v, 0)} className="text-xs" />}
          sub={`was ${pct(h.meanAccBaseline)} with the same prompt`}
        />
        <Stat label="Cost of this eval" hint="Total for each arm at list prices (simulated runs: what it would cost)." value={usd(h.costShadow)} delta={<Delta value={costDelta} goodWhen="down" format={(v) => signedPct(v).replace(/^[+−]/, '')} className="text-xs" />} sub={`shadow arm · same prompt ${usd(h.costBaseline)}`} />
        <Stat
          label="Recommendation"
          value={
            <span>
              {h.adopt}
              <span className="text-[15px] text-muted"> adopt</span>
            </span>
          }
          sub={`${h.inconclusive} inconclusive · ${h.reject} reject`}
        />
      </div>

      {insights.length > 0 && (
        <Card framed eyebrow={<span className="flex items-center gap-1.5"><Lightbulb className="size-3" /> Readout</span>} title="What this run says">
          <ol className="grid gap-x-10 md:grid-cols-2">
            {insights.map((x, i) => (
              <li key={i} className="flex gap-3 border-t border-line py-2.5 text-[13px] leading-relaxed text-muted">
                <span className="pt-[3px] font-mono text-[10.5px] text-faint num">{String(i + 1).padStart(2, '0')}</span>
                <span>{x}</span>
              </li>
            ))}
          </ol>
        </Card>
      )}

      <div className="grid gap-4 xl:grid-cols-2">
        <Card
          title={`${METRIC_LABEL[metric]}: same prompt → shadow prompt`}
          subtitle="Each row is a model. Hollow = canonical prompt, filled = its shadow prompt. Faint bar = 95% CI of the shadow arm."
          actions={
            <Segmented
              options={[...(hasAcc ? [{ id: 'accuracy' as const, label: 'Accuracy' }] : []), { id: 'agreement' as const, label: 'Agreement' }, { id: 'formatRate' as const, label: 'Format' }]}
              value={metric}
              onChange={setMetric}
            />
          }
        >
          <div className="mb-1 flex gap-4">
            <VariantKey variant="baseline" />
            <VariantKey variant="shadow" />
          </div>
          <Dumbbell
            rows={sorted.map((m) => ({
              id: m.modelId,
              label: m.label,
              sub: m.isReference ? '★ reference' : FAMILY_LABEL[m.family],
              a: m.baseline?.[metric] ?? null,
              b: m.shadow?.[metric] ?? null,
              bCI: metric === 'accuracy' ? m.shadow?.accuracyCI : metric === 'agreement' ? m.shadow?.agreementCI : null,
              isRef: m.isReference,
            }))}
            format={(v) => pct(v)}
          />
        </Card>
        <Card
          title="Cost vs quality"
          subtitle="Arrows go from the same prompt to the shadow prompt. Up = better; left = cheaper. The band traces the cheapest shadow option at each quality level."
          actions={hasAcc ? <Segmented options={[{ id: 'accuracy', label: 'Accuracy' }, { id: 'agreement', label: 'Agreement' }]} value={yMetric} onChange={setYMetric} /> : undefined}
        >
          <CostQuality
            points={models.map((m) => ({ id: m.modelId, label: m.label, ax: m.baseline?.costPer1k ?? 0, ay: m.baseline?.[yMetric] ?? null, bx: m.shadow?.costPer1k ?? 0, by: m.shadow?.[yMetric] ?? null, isRef: m.isReference }))}
            yLabel={yMetric === 'accuracy' ? 'Accuracy' : 'Agreement'}
            yFormat={(v) => pct(v)}
            xFormat={(v) => usd(v)}
          />
        </Card>
      </div>

      <ComparisonTable models={models} />

      <Card title="Latency" subtitle="Dot = p50, line extends to p95, per arm. Shadow prompts change latency through prompt length and output length (e.g. reasoning lines).">
        <div className="mb-1 flex gap-4">
          <VariantKey variant="baseline" />
          <VariantKey variant="shadow" />
        </div>
        <LatencyBars
          rows={models.map((m) => ({ id: m.modelId, label: m.label, a: m.baseline && { p50: m.baseline.latencyP50, p95: m.baseline.latencyP95 }, b: m.shadow && { p50: m.shadow.latencyP50, p95: m.shadow.latencyP95 } }))}
          format={ms}
        />
      </Card>
    </div>
  );
}

const REC: Record<Recommendation, { tone: 'good' | 'bad' | 'neutral' | 'warn' | 'solar'; icon: typeof CheckCircle2; label: string }> = {
  adopt: { tone: 'solar', icon: CheckCircle2, label: 'Adopt shadow' },
  reject: { tone: 'bad', icon: XCircle, label: 'Keep canonical' },
  inconclusive: { tone: 'neutral', icon: CircleHelp, label: 'Inconclusive' },
  reference: { tone: 'neutral', icon: Star, label: 'Reference' },
};

type SortKey = 'model' | 'acc' | 'agr' | 'fmt' | 'cost' | 'lat';

function ComparisonTable({ models }: { models: ModelSummary[] }) {
  const [sort, setSort] = useState<SortKey>('acc');
  const hasAcc = models.some((m) => m.baseline?.accuracy != null);
  const maxLat = Math.max(...models.flatMap((m) => [m.baseline?.latencyP95 ?? 0, m.shadow?.latencyP95 ?? 0]), 1);
  const rows = [...models].sort((a, b) => {
    if (a.isReference !== b.isReference) return a.isReference ? -1 : 1;
    const k = (m: ModelSummary) =>
      sort === 'model' ? 0 : sort === 'acc' ? (m.delta?.accuracy ?? -9) : sort === 'agr' ? (m.delta?.agreement ?? -9) : sort === 'fmt' ? (m.delta?.formatRate ?? -9) : sort === 'cost' ? -(m.shadow?.costPer1k ?? 0) : -(m.shadow?.latencyP50 ?? 0);
    return sort === 'model' ? a.label.localeCompare(b.label) : k(b) - k(a);
  });
  const H = ({ k, children, className }: { k: SortKey; children: ReactNode; className?: string }) => (
    <th className={cx('px-3 py-2 font-medium', className)}>
      <button onClick={() => setSort(k)} className={cx('hover:text-fg', sort === k && 'text-fg')}>
        {children}
        {sort === k && ' ↓'}
      </button>
    </th>
  );
  const Pair = ({ a, b, fmt }: { a: number | null | undefined; b: number | null | undefined; fmt: (v: number) => string }) => (
    <span className="num">
      <span className="text-muted">{a == null ? '—' : fmt(a)}</span>
      <span className="mx-1 text-faint">→</span>
      <span className="text-fg">{b == null ? '—' : fmt(b)}</span>
    </span>
  );
  return (
    <Card title="Per-model comparison" subtitle="Δ = shadow − same prompt. Flips: cases the shadow prompt fixed / broke. p = exact McNemar test on paired correctness." pad={false}>
      <div className="overflow-x-auto border-t border-line">
        <table className="w-full text-[13px]">
          <thead className="text-left eyebrow">
            <tr className="border-b border-line bg-surface-2">
              <H k="model">Model</H>
              {hasAcc && <H k="acc">Accuracy</H>}
              <H k="agr">Agreement w/ ref</H>
              <H k="fmt">Format</H>
              <H k="cost">$ / 1k requests</H>
              <H k="lat">Latency p50</H>
              {hasAcc && <th className="px-3 py-2 font-medium">Flips</th>}
              <th className="px-3 py-2 font-medium">Verdict</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((m) => {
              const r = REC[m.recommendation];
              return (
                <tr key={m.modelId} className="border-b border-line align-top last:border-b-0 hover:bg-surface-2/40">
                  <td className="px-3 py-2.5">
                    <div className="flex items-center gap-1.5">
                      {m.isReference && <Star className="size-3.5 fill-current text-fg" />}
                      {m.label}
                    </div>
                    <div className="text-[11px] text-faint">
                      {FAMILY_LABEL[m.family]} · {m.provider}
                    </div>
                  </td>
                  {hasAcc && (
                    <td className="px-3 py-2.5">
                      <Pair a={m.baseline?.accuracy} b={m.shadow?.accuracy} fmt={(v) => pct(v)} />
                      <div className="text-xs">{!m.isReference && <Delta value={m.delta?.accuracy} format={(v) => pts(v)} />}</div>
                    </td>
                  )}
                  <td className="px-3 py-2.5">
                    <Pair a={m.baseline?.agreement} b={m.shadow?.agreement} fmt={(v) => pct(v)} />
                    <div className="text-xs">{!m.isReference && <Delta value={m.delta?.agreement} format={(v) => pts(v)} />}</div>
                  </td>
                  <td className="px-3 py-2.5">
                    <Pair a={m.baseline?.formatRate} b={m.shadow?.formatRate} fmt={(v) => pct(v)} />
                    <div className="text-xs">{!m.isReference && <Delta value={m.delta?.formatRate} format={(v) => pts(v, 0)} />}</div>
                  </td>
                  <td className="px-3 py-2.5">
                    <Pair a={m.baseline?.costPer1k} b={m.shadow?.costPer1k} fmt={usd} />
                    <div className="text-xs">
                      {!m.isReference && <Delta value={m.delta?.costPct} goodWhen="down" format={(v) => signedPct(v).replace(/^[+−]/, '')} />}
                      {!m.isReference && m.delta?.avgInputTokens ? <span className="ml-1.5 text-faint num">{m.delta.avgInputTokens > 0 ? '+' : ''}{Math.round(m.delta.avgInputTokens)} in-tok</span> : null}
                    </div>
                  </td>
                  <td className="px-3 py-2.5">
                    <Pair a={m.baseline?.latencyP50} b={m.shadow?.latencyP50} fmt={ms} />
                    <div className="mt-1 space-y-0.5">
                      {m.baseline && <Strip values={m.baseline.latencies} max={maxLat} tone="baseline" />}
                      {m.shadow && !m.isReference && <Strip values={m.shadow.latencies} max={maxLat} tone="shadow" />}
                    </div>
                  </td>
                  {hasAcc && (
                    <td className="px-3 py-2.5 text-xs">
                      {m.flips && !m.isReference ? (
                        <div className="num">
                          <span className="text-good">+{m.flips.fixed}</span> <span className="text-faint">/</span> <span className="text-bad">−{m.flips.broken}</span>
                          <div className="text-faint">p = {pval(m.flips.mcnemarP)}</div>
                        </div>
                      ) : (
                        <span className="text-faint">—</span>
                      )}
                    </td>
                  )}
                  <td className="max-w-[240px] px-3 py-2.5">
                    <Badge tone={r.tone}>
                      <r.icon className="size-3" /> {r.label}
                    </Badge>
                    <div className="mt-1 text-[11px] leading-snug text-faint">{m.reason}</div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function buildInsights(s: RunSummary): ReactNode[] {
  const out: ReactNode[] = [];
  const { headline: h, models } = s;
  const others = models.filter((m) => !m.isReference && m.delta);
  const ref = models.find((m) => m.isReference);
  if (h.portabilityGap !== null && h.portabilityGap > 0.01 && ref)
    out.push(
      <>
        With the same prompt, the fleet trails <b className="text-fg">{ref.label}</b> by <b className="text-fg">{pts(h.portabilityGap).replace('+', '')}</b>. Shadow prompts recovered{' '}
        <b className="text-fg">{pct(h.gapClosed)}</b> of that gap.
      </>,
    );
  else if (h.portabilityGap !== null && h.portabilityGap <= 0 && ref)
    out.push(
      <>
        Other models already beat the reference (<b className="text-fg">{ref.label}</b>) on its own prompt — prioritize <b className="text-fg">accuracy</b> over agreement here, since agreeing with a weaker reference copies its mistakes.
      </>,
    );
  const byAcc = [...others].filter((m) => m.delta?.accuracy != null).sort((a, b) => (b.delta!.accuracy ?? 0) - (a.delta!.accuracy ?? 0));
  if (byAcc[0] && (byAcc[0].delta!.accuracy ?? 0) > 0.02)
    out.push(
      <>
        Biggest win: <b className="text-fg">{byAcc[0].label}</b> {pts(byAcc[0].delta!.accuracy)} accuracy ({byAcc[0].flips?.fixed} fixed, {byAcc[0].flips?.broken} broken, p = {pval(byAcc[0].flips?.mcnemarP)}).
      </>,
    );
  const worst = byAcc[byAcc.length - 1];
  if (worst && (worst.delta!.accuracy ?? 0) < -0.02)
    out.push(
      <>
        <b className="text-fg">{worst.label}</b> got worse with its shadow ({pts(worst.delta!.accuracy)}). Try shadow search or a hand edit before adopting.
      </>,
    );
  const fmtB = others.map((m) => m.baseline?.formatRate ?? 0);
  const fmtS = others.map((m) => m.shadow?.formatRate ?? 0);
  const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / (xs.length || 1);
  if (others.length && avg(fmtS) - avg(fmtB) > 0.08)
    out.push(
      <>
        Format compliance went from <b className="text-fg">{pct(avg(fmtB))}</b> to <b className="text-fg">{pct(avg(fmtS))}</b> — much of the same-prompt delta is models wrapping answers in prose or code fences, not reasoning errors.
      </>,
    );
  const pricey = [...others].filter((m) => (m.delta?.costPct ?? 0) > 0.2).sort((a, b) => (b.delta!.costPct ?? 0) - (a.delta!.costPct ?? 0));
  if (pricey[0])
    out.push(
      <>
        <b className="text-fg">{pricey[0].label}</b>’s shadow costs {signedPct(pricey[0].delta!.costPct)} per request ({signedUsd(pricey[0].delta!.costPer1k)} per 1k), mostly from {Math.round(pricey[0].delta!.avgInputTokens ?? 0)} extra input tokens (few-shot / structure).
      </>,
    );
  const kb = s.agreement.baseline?.fleissKappa;
  const ks = s.agreement.shadow?.fleissKappa;
  if (kb != null && ks != null)
    out.push(
      <>
        Fleet consistency (Fleiss’ κ across all models) moved from <b className="text-fg">{kb.toFixed(2)}</b> to <b className="text-fg">{ks.toFixed(2)}</b> — {ks > kb + 0.02 ? 'models answer more alike with shadow prompts' : ks < kb - 0.02 ? 'models diverge more with shadow prompts' : 'roughly unchanged'}.
      </>,
    );
  const adopt = models.filter((m) => m.recommendation === 'adopt');
  if (adopt.length) out.push(<>Recommended to route with shadow prompts: {adopt.map((m) => m.label).join(', ')}. Export the router config to ship it.</>);
  return out.slice(0, 6);
}

// ================================================================== Agreement
function Agreement({ s }: { s: RunSummary }) {
  const { baseline, shadow } = s.agreement;
  const { modelById } = useApp();
  if (!baseline || !shadow) return <Empty title="Need at least two models with results in both arms" />;
  const labels = baseline.models.map((id) => modelById(id)?.label ?? id);
  const refIndex = baseline.models.indexOf(s.run.referenceModelId);
  const all = [...baseline.values, ...shadow.values].flatMap((r, i) => r.filter((_, j) => j !== i % baseline.models.length)).filter((v): v is number => v !== null);
  const lo = Math.min(...all);
  const hi = Math.max(...all);
  const delta = baseline.values.map((row, i) => row.map((v, j) => (i === j || v === null || shadow.values[i]?.[j] == null ? null : (shadow.values[i][j] as number) - v)));
  return (
    <div className="space-y-4">
      <div className="stat-grid grid gap-px border border-line bg-line md:grid-cols-3">
        <Stat label="Mean pairwise agreement · same prompt" value={pct(baseline.meanPairwise)} sub={baseline.fleissKappa != null ? `Fleiss’ κ ${baseline.fleissKappa.toFixed(2)}` : undefined} />
        <Stat
          label="Mean pairwise agreement · shadow"
          value={pct(shadow.meanPairwise)}
          delta={<Delta value={shadow.meanPairwise != null && baseline.meanPairwise != null ? shadow.meanPairwise - baseline.meanPairwise : null} format={(v) => pts(v)} className="text-xs" />}
          sub={shadow.fleissKappa != null ? `Fleiss’ κ ${shadow.fleissKappa.toFixed(2)}` : undefined}
        />
        <div className="bg-surface-2 px-4 pt-3 pb-3.5">
          <div className="eyebrow">Why it matters</div>
          <p className="mt-2 text-[13px] leading-relaxed text-muted">A router that swaps models mid-traffic needs them to answer alike. Higher agreement means fewer user-visible behavior changes on failover.</p>
        </div>
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="Same prompt" subtitle="Share of cases where each pair of models gives the same answer" actions={<SeqLegend lo={lo} hi={hi} format={(v) => pct(v)} />}>
          <Heatmap labels={labels} values={baseline.values} format={(v) => pct(v)} domain={[lo, hi]} refIndex={refIndex} />
        </Card>
        <Card title="Shadow prompts" subtitle="Same, with each model on its own shadow prompt" actions={<SeqLegend lo={lo} hi={hi} format={(v) => pct(v)} />}>
          <Heatmap labels={labels} values={shadow.values} format={(v) => pct(v)} domain={[lo, hi]} refIndex={refIndex} />
        </Card>
      </div>
      <Card title="Change in pairwise agreement (shadow − same)" subtitle="Periwinkle = pair agrees more with shadow prompts; terracotta = less. Gray = within ±1–2pt.">
        <div className="max-w-2xl">
          <Heatmap labels={labels} values={delta} mode="div" format={(v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v * 100).toFixed(0)}`} refIndex={refIndex} />
        </div>
      </Card>
    </div>
  );
}

// ================================================================== Cases
type CaseFilter = 'all' | 'disagree' | 'fixed' | 'broken' | 'refwrong' | 'errors';

function Cases({ s, running }: { s: RunSummary; running: boolean }) {
  const rows = useAsync(() => api.runCases(s.run.id), [s.run.id, running ? s.run.doneJobs : -1]);
  const { modelById } = useApp();
  const [filter, setFilter] = useState<CaseFilter>('all');
  const [q, setQ] = useState('');
  const [focus, setFocus] = useState('');
  const [open, setOpen] = useState<CaseRow | null>(null);
  const modelIds = s.run.config.modelIds;
  const ref = s.run.referenceModelId;

  const list = useMemo(() => {
    if (!rows.data) return [];
    return rows.data.filter((r) => {
      if (q && !JSON.stringify(r.case.vars).toLowerCase().includes(q.toLowerCase()) && !(r.case.expected ?? '').toLowerCase().includes(q.toLowerCase())) return false;
      const inFocus = (ids: string[]) => (focus ? ids.includes(focus) : ids.length > 0);
      switch (filter) {
        case 'disagree':
          return r.disagreement > 1;
        case 'fixed':
          return inFocus(r.fixed);
        case 'broken':
          return inFocus(r.broken);
        case 'refwrong':
          return r.results.some((x) => x.modelId === ref && x.variant === 'baseline' && x.correct === false);
        case 'errors':
          return r.results.some((x) => x.error);
        default:
          return true;
      }
    });
  }, [rows.data, filter, q, focus, ref]);

  if (!rows.data) return <Loading />;
  const counts = {
    disagree: rows.data.filter((r) => r.disagreement > 1).length,
    fixed: rows.data.filter((r) => r.fixed.length).length,
    broken: rows.data.filter((r) => r.broken.length).length,
  };
  const useCorrect = rows.data.some((r) => r.results.some((x) => x.correct !== null));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented
          size="md"
          options={[
            { id: 'all', label: `All (${rows.data.length})` },
            { id: 'disagree', label: `Disagreements (${counts.disagree})` },
            { id: 'fixed', label: `Fixed by shadow (${counts.fixed})` },
            { id: 'broken', label: `Broken by shadow (${counts.broken})` },
            { id: 'refwrong', label: 'Reference wrong' },
            { id: 'errors', label: 'Errors' },
          ]}
          value={filter}
          onChange={setFilter}
        />
        <div className="flex gap-2">
          {(filter === 'fixed' || filter === 'broken') && (
            <Select value={focus} onChange={(e) => setFocus(e.target.value)} className="w-48">
              <option value="">Any model</option>
              {modelIds.map((id) => (
                <option key={id} value={id}>
                  {modelById(id)?.label ?? id}
                </option>
              ))}
            </Select>
          )}
          <Input placeholder="Search inputs…" value={q} onChange={(e) => setQ(e.target.value)} className="w-56" />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-4 text-xs text-muted">
        <span>Each cell: left half = same prompt, right half = shadow prompt.</span>
        <span className="flex items-center gap-1.5"><Cell state="ok" /> {useCorrect ? 'correct' : 'agrees with reference'}</span>
        <span className="flex items-center gap-1.5"><Cell state="bad" /> {useCorrect ? 'wrong' : 'disagrees'}</span>
        <span className="flex items-center gap-1.5"><Cell state="err" /> error / unparseable</span>
        <span className="flex items-center gap-1.5"><span className="size-1.5 rounded-full bg-warn" /> format drift</span>
      </div>
      <div className="overflow-x-auto border border-line bg-surface">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-surface text-left text-[11px] text-faint">
            <tr className="border-b border-line bg-surface-2">
              <th className="w-10 px-3 py-2 font-medium">#</th>
              <th className="px-3 py-2 font-medium">Input</th>
              <th className="w-40 px-3 py-2 font-medium">Expected</th>
              {modelIds.map((id) => (
                <th key={id} className="w-16 px-1 py-2 text-center font-medium" title={modelById(id)?.label}>
                  <div className="mx-auto w-16 truncate">
                    {id === ref && '★ '}
                    {(modelById(id)?.label ?? id).replace(/^(Claude|GPT-?|Gemini|DeepSeek|Mistral|Llama)\s*/i, (m) => m.slice(0, 1) + '·')}
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {list.slice(0, 400).map((r) => (
              <tr key={r.case.id} onClick={() => setOpen(r)} className="cursor-pointer border-b border-line last:border-b-0 hover:bg-surface-2/50">
                <td className="px-3 py-2 text-xs text-faint num">{r.case.idx + 1}</td>
                <td className="max-w-0 px-3 py-2">
                  <div className="truncate text-[13px]">{Object.values(r.case.vars).join(' · ')}</div>
                  <div className="mt-0.5 flex gap-1">
                    {r.fixed.length > 0 && <Badge tone="good">fixed ×{r.fixed.length}</Badge>}
                    {r.broken.length > 0 && <Badge tone="bad">broken ×{r.broken.length}</Badge>}
                    {r.case.tags.filter((t) => t !== 'example').map((t) => <Badge key={t}>{t}</Badge>)}
                  </div>
                </td>
                <td className="max-w-40 px-3 py-2">
                  <code className="block truncate text-xs text-muted">{r.case.expected ?? '—'}</code>
                </td>
                {modelIds.map((id) => {
                  const b = r.results.find((x) => x.modelId === id && x.variant === 'baseline' && x.sample === 0);
                  const sh = r.results.find((x) => x.modelId === id && x.variant === 'shadow' && x.sample === 0);
                  return (
                    <td key={id} className="px-1 py-2">
                      <div className="mx-auto flex w-fit gap-0.5">
                        <ResultCell r={b} useCorrect={useCorrect} />
                        <ResultCell r={sh} useCorrect={useCorrect} />
                      </div>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
        {list.length === 0 && <div className="p-8 text-center text-sm text-muted">No cases match.</div>}
        {list.length > 400 && <div className="p-3 text-center text-xs text-faint">Showing first 400 of {list.length}.</div>}
      </div>
      <CaseDrawer row={open} s={s} onClose={() => setOpen(null)} />
    </div>
  );
}

function Cell({ state, drift }: { state: 'ok' | 'bad' | 'err' | 'none'; drift?: boolean }) {
  return (
    <span className="relative inline-block">
      {state === 'ok' && <span className="block size-3.5 rounded-[1px] bg-good/75" />}
      {state === 'bad' && (
        <svg viewBox="0 0 14 14" className="block size-3.5">
          <rect x="1" y="1" width="12" height="12" rx="1" fill="none" stroke="var(--bad)" strokeWidth="1.5" />
          <path d="M4 4 L10 10 M10 4 L4 10" stroke="var(--bad)" strokeWidth="1.75" strokeLinecap="round" />
        </svg>
      )}
      {state === 'err' && <Square className="size-3.5 text-faint" strokeDasharray="2 2" />}
      {state === 'none' && <span className="block size-3.5 rounded-[1px] bg-line" />}
      {drift && <span className="absolute -top-0.5 -right-0.5 size-1.5 rounded-full bg-warn ring-1 ring-surface" />}
    </span>
  );
}

function ResultCell({ r, useCorrect }: { r?: Result; useCorrect: boolean }) {
  if (!r) return <Cell state="none" />;
  if (r.error || r.parsed === null) return <Cell state="err" />;
  const ok = useCorrect ? r.correct : r.agreeRef;
  return <Cell state={ok === null ? 'none' : ok ? 'ok' : 'bad'} drift={!r.formatOk} />;
}

function CaseDrawer({ row, s, onClose }: { row: CaseRow | null; s: RunSummary; onClose: () => void }) {
  const { modelById } = useApp();
  if (!row) return null;
  const modelIds = s.run.config.modelIds;
  return (
    <Drawer open={!!row} onClose={onClose} title={<span>Case #{row.case.idx + 1}</span>}>
      <div className="space-y-4">
        <div className="grid gap-3 md:grid-cols-[1fr_260px]">
          <div className="border border-line bg-bg p-3">
            {Object.entries(row.case.vars).map(([k, v]) => (
              <div key={k} className="mb-2 last:mb-0">
                <div className="mb-1 text-[11px] tok-var">{`{{${k}}}`}</div>
                <div className="prompt-text text-[13px]">{v}</div>
              </div>
            ))}
          </div>
          <div className="border border-line bg-bg p-3">
            <div className="mb-1 eyebrow">Expected</div>
            <div className="prompt-text">{row.case.expected ?? <span className="text-faint">none</span>}</div>
          </div>
        </div>
        {modelIds.map((id) => {
          const m = modelById(id);
          const b = row.results.filter((x) => x.modelId === id && x.variant === 'baseline');
          const sh = row.results.filter((x) => x.modelId === id && x.variant === 'shadow');
          return (
            <div key={id} className="border border-line">
              <div className="flex items-center justify-between border-b border-line px-3 py-2">
                <span className="flex items-center gap-1.5 text-sm font-medium">
                  {id === s.run.referenceModelId && <Star className="size-3.5 fill-current text-fg" />}
                  {m?.label ?? id}
                </span>
                {row.fixed.includes(id) && <Badge tone="good">fixed by shadow</Badge>}
                {row.broken.includes(id) && <Badge tone="bad">broken by shadow</Badge>}
              </div>
              <div className="grid gap-0 md:grid-cols-2">
                {[b, sh].map((rs, k) => (
                  <div key={k} className={cx('p-3', k === 0 && 'md:border-r md:border-line')}>
                    <div className="mb-1.5">
                      <VariantKey variant={k === 0 ? 'baseline' : 'shadow'} />
                    </div>
                    {rs.length === 0 ? (
                      <div className="text-xs text-faint">no result</div>
                    ) : (
                      rs.map((r) => <ResultDetail key={r.id} r={r} />)
                    )}
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </Drawer>
  );
}

function ResultDetail({ r }: { r: Result }) {
  return (
    <div className="mb-2 last:mb-0">
      <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
        {r.error ? (
          <Badge tone="bad">error</Badge>
        ) : (
          <>
            {r.correct !== null && <Badge tone={r.correct ? 'good' : 'bad'}>{r.correct ? '✓ correct' : '✗ wrong'}</Badge>}
            {r.agreeRef !== null && <Badge tone={r.agreeRef ? 'accent' : 'neutral'}>{r.agreeRef ? '= reference' : '≠ reference'}</Badge>}
            <Badge tone={r.formatOk ? 'neutral' : 'warn'}>{r.formatOk ? 'format ok' : 'format drift'}</Badge>
            {r.score !== null && r.score < 1 && r.score > 0 && <Badge>score {r.score.toFixed(2)}</Badge>}
          </>
        )}
        <span className="text-[11px] text-faint num">
          {r.inputTokens}→{r.outputTokens} tok · {ms(r.latencyMs)} · {usd(r.cost)}
          {r.cached && ' · cached'}
        </span>
      </div>
      <div className="prompt-text max-h-48 overflow-auto rounded-[4px] border border-line bg-bg px-2.5 py-2 text-[12px]">{r.error ?? (r.output || <span className="italic text-faint">(empty)</span>)}</div>
      {r.parsed !== null && r.parsed !== r.output.trim() && (
        <div className="mt-1 truncate text-[11px] text-faint">
          parsed → <code className="text-muted">{r.parsed}</code>
        </div>
      )}
    </div>
  );
}

// ================================================================== Prompts
function Prompts({ s }: { s: RunSummary }) {
  const { modelById } = useApp();
  const ids = s.run.config.modelIds.filter((id) => id !== s.run.referenceModelId);
  const [sel, setSel] = useState(ids[0] ?? '');
  const [mode, setMode] = useState<'split' | 'inline'>('split');
  const base = s.run.prompts[`${sel}:baseline`];
  const shadow = s.run.prompts[`${sel}:shadow`];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {ids.map((id) => (
            <button key={id} onClick={() => setSel(id)} className={cx('border px-2.5 py-1 text-sm', sel === id ? 'border-faint bg-surface-2 text-fg' : 'border-line text-muted hover:text-fg')}>
              {modelById(id)?.label ?? id}
            </button>
          ))}
        </div>
        <Segmented options={[{ id: 'split', label: 'Side by side' }, { id: 'inline', label: 'Inline' }]} value={mode} onChange={setMode} />
      </div>
      <p className="text-xs text-muted">Exact prompts used in this run (snapshotted at start, so later edits don’t change history).</p>
      {shadow && shadow.changes.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          <span className="text-xs text-muted">
            v{shadow.version} · {shadow.strategy}:
          </span>
          {shadow.changes.map((c, i) => (
            <Tooltip key={i} content={c.description}>
              <Badge tone="accent" className="cursor-help font-mono">
                {c.transform}
              </Badge>
            </Tooltip>
          ))}
        </div>
      )}
      {base && shadow ? <FullPromptDiff a={base} b={shadow} mode={mode} labels={['Same prompt (canonical)', `Shadow${shadow.version ? ` v${shadow.version}` : ''}`]} /> : <Empty title="No prompts recorded" />}
    </div>
  );
}

// ================================================================== Export
function Export({ s }: { s: RunSummary }) {
  const cfg = useAsync<RouterConfig>(() => api.routerConfig(s.run.id), [s.run.id]);
  if (!cfg.data) return <Loading />;
  const json = JSON.stringify(cfg.data, null, 2);
  const snippet = `import config from './shadowbench-router.json';

// Same model, different spelling per router: "openai/gpt-6.2-sol", "gpt-6.2-sol-2026-11-01"…
const key = (id: string) =>
  id.toLowerCase().split('/').pop()!.replace(/:.*$/, '')
    .replace(/(-v\\d+)?-(\\d{8}|\\d{4}-\\d{2}-\\d{2}|latest|preview)$/, '').replace(/(\\d)\\.(?=\\d)/g, '$1-');

// Pick the prompt for whichever model your router chose.
export function promptFor(model: string, vars: Record<string, string>) {
  const route =
    config.routes.find((r) => r.model === model) ??
    config.routes.find((r) => r.model_key === key(model)) ??
    config.routes.find((r) => r.model_key === config.reference_model_key)!;
  const fill = (t: string) => t.replace(/\\{\\{\\s*([\\w.-]+)\\s*\\}\\}/g, (_, k) => vars[k] ?? '');
  return { system: fill(route.system), user: fill(route.user_template) };
}`;
  return (
    <div className="grid gap-4 xl:grid-cols-[1fr_440px]">
      <Card
        framed
        eyebrow="Export"
        title="Router config"
        subtitle="Per-model prompt map. Models marked “adopt” use their shadow prompt; everything else keeps the canonical prompt."
        pad={false}
        actions={
          <Button
            size="sm"
            variant="primary"
            icon={<Download className="size-3.5" />}
            onClick={() => {
              const a = document.createElement('a');
              a.href = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
              a.download = 'shadowbench-router.json';
              a.click();
            }}
          >
            Download JSON
          </Button>
        }
      >
        {cfg.data.simulated && (
          <div className="mx-4 mb-3 border-l-2 border-warn bg-warn/10 px-3 py-1.5 text-xs text-fg">This config comes from a simulated run. Re-run with live providers before shipping it.</div>
        )}
        <table className="table border-t border-line">
          <thead>
            <tr>
              <th className="w-10">#</th>
              <th>Model</th>
              <th>Model key</th>
              <th className="text-right">Prompt</th>
            </tr>
          </thead>
          <tbody>
            {cfg.data.routes.map((r, i) => (
              <tr key={r.model}>
                <td className="font-mono text-[10.5px] text-faint num">{String(i + 1).padStart(2, '0')}</td>
                <td className="font-mono text-[12px]">{r.model}</td>
                <td className="font-mono text-[12px] text-muted">{r.model_key}</td>
                <td className="text-right">
                  <Badge tone={r.prompt === 'shadow' ? 'solar' : 'neutral'}>{r.prompt === 'shadow' ? `shadow v${r.shadow_version}` : 'canonical'}</Badge>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="p-4">
          <Terminal title="shadowbench-router.json" actions={<TermCopy text={json} />}>
            <pre className="max-h-[520px] overflow-auto px-3.5 py-3 text-[11.5px] leading-relaxed whitespace-pre-wrap">{jsonTokens(json)}</pre>
          </Terminal>
        </div>
      </Card>
      <div className="space-y-4">
        <Terminal title="Use it in your router · TypeScript" actions={<TermCopy text={snippet} />}>
          <pre className="overflow-auto px-3.5 py-3 text-[11.5px] leading-relaxed">{snippet}</pre>
        </Terminal>
        <Card eyebrow="Raw data" title="Downloads">
          <div className="flex flex-col gap-2.5 text-[13px]">
            <a className="link" href={`/api/runs/${encodeURIComponent(s.run.id)}/export.csv`}>
              Every call as CSV (inputs, outputs, scores, tokens, cost, latency) ↗
            </a>
            <a className="link" href={`/api/runs/${encodeURIComponent(s.run.id)}/export.json`}>
              Summary metrics as JSON ↗
            </a>
          </div>
        </Card>
      </div>
    </div>
  );
}

function TermCopy({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      className="border border-[var(--term-line)] px-2 py-0.5 text-[10px] tracking-[0.08em] uppercase t-muted hover:text-[var(--term-fg)]"
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setDone(true);
        setTimeout(() => setDone(false), 1200);
      }}
    >
      {done ? 'Copied' : 'Copy'}
    </button>
  );
}

/** Minimal JSON colouring for the terminal panel: keys, strings, literals. */
function jsonTokens(json: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /("(?:[^"\\]|\\.)*")(\s*:)?|\b(true|false|null)\b|(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let k = 0;
  while ((m = re.exec(json))) {
    if (m.index > last) out.push(json.slice(last, m.index));
    if (m[1] && m[2]) out.push(<span key={k++} className="t-key">{m[1]}</span>, m[2]);
    else if (m[1]) out.push(<span key={k++} className="t-str">{m[1]}</span>);
    else out.push(<span key={k++} className="t-muted">{m[0]}</span>);
    last = m.index + m[0].length;
  }
  if (last < json.length) out.push(json.slice(last));
  return out;
}
