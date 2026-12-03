import { ArrowRight, ArrowUpRight, RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { api } from '../api';
import { useApp, useAsync } from '../lib/hooks';
import { ago, cx, pct, pts } from '../lib/format';
import { href } from '../lib/router';
import { Button, Card, Eyebrow, Loading, SimBadge, Terminal } from '../components/ui';
import { RunTable } from '../components/runs';

const STEPS = [
  { t: 'Canonical prompt + cases', d: 'The prompt as tuned on your reference model, plus test inputs with expected outputs.' },
  { t: 'A shadow prompt per model', d: 'Dialect profiles, an LLM rewriter, shadow search over candidates, or hand edits. Every version kept.' },
  { t: 'Same vs shadow, per model', d: 'Accuracy, agreement with reference, format compliance, cost, latency, and flips with McNemar tests.' },
];

export default function Home() {
  const runs = useAsync(() => api.runs(), []);
  const suites = useAsync(() => api.suites(), []);
  const { health, toast, reloadModels } = useApp();
  const [resetting, setResetting] = useState(false);

  const latest = runs.data?.find((r) => r.status === 'completed' && r.headline);
  const summary = useAsync(() => (latest ? api.run(latest.id) : Promise.resolve(null)), [latest?.id]);

  return (
    <div className="space-y-10">
      <section className="hero frame border border-line">
        <div className="relative grid gap-10 px-10 pt-12 pb-10 xl:grid-cols-[1.15fr_1fr]">
          <div className="flex flex-col">
            <Eyebrow className="flex items-center gap-2 text-fg">
              <span className="size-2 bg-solar outline outline-1 outline-fg/40" /> Prompt portability, measured
            </Eyebrow>
            <h1 className="display mt-5 text-[46px] text-fg">
              Your prompt was tuned for one model. <span className="text-muted">Your router sends it to five.</span>
            </h1>
            <p className="mt-5 max-w-xl text-[15px] leading-relaxed text-muted">
              ShadowBench gives every model its own rewritten <span className="text-fg">shadow prompt</span> and runs it side by side with the canonical one. See where the same prompt breaks, whether the rewrite fixes it, and
              what it costs.
            </p>
            <div className="mt-7 flex flex-wrap items-center gap-2">
              <a href={href({ name: 'suites' })}>
                <Button variant="primary" className="h-10 px-5">
                  Open suites <ArrowRight className="size-4" />
                </Button>
              </a>
              {latest && (
                <a href={href({ name: 'run', id: latest.id })}>
                  <Button className="h-10 bg-surface/70 px-5">Latest results</Button>
                </a>
              )}
              <Button
                variant="ghost"
                icon={<RotateCcw className="size-3.5" />}
                loading={resetting}
                onClick={async () => {
                  if (!confirm('Reset the 4 demo suites to their original prompts, cases and shadow prompts? Runs for those suites are deleted. Your own suites are kept.')) return;
                  setResetting(true);
                  try {
                    await api.resetDemo();
                    await Promise.all([suites.reload(), runs.reload(), reloadModels()]);
                    toast('Demo suites reset');
                  } finally {
                    setResetting(false);
                  }
                }}
              >
                Reset demo data
              </Button>
            </div>
          </div>
          <LatestRunPanel summary={summary.data} loading={summary.loading && !summary.data && !!latest} />
        </div>
        <ol className="relative grid border-t border-line bg-surface/70 md:grid-cols-3">
          {STEPS.map((s, i) => (
            <li key={s.t} className={cx('px-6 py-5', i > 0 && 'border-line md:border-l')}>
              <div className="flex items-baseline gap-3">
                <span className="font-mono text-[11px] text-muted num">{String(i + 1).padStart(2, '0')}</span>
                <div>
                  <div className="text-[15px] tracking-[-0.01em]">{s.t}</div>
                  <div className="mt-1 text-[12.5px] leading-relaxed text-muted">{s.d}</div>
                </div>
              </div>
            </li>
          ))}
        </ol>
      </section>

      {health?.simulatedOnly && (
        <div className="flex items-center justify-between gap-4 border border-line px-4 py-3 text-[13px]">
          <div className="flex items-center gap-3">
            <SimBadge />
            <span className="text-muted">No providers configured, so demo runs use the built-in simulator, a toy model of prompt sensitivity. Point ShadowBench at your router (any OpenAI-compatible gateway) or add a provider key to evaluate real models.</span>
          </div>
          <a href={href({ name: 'providers' })}>
            <Button size="sm">Add keys</Button>
          </a>
        </div>
      )}

      <section>
        <div className="mb-4 flex items-end justify-between border-b border-line pb-3">
          <div>
            <Eyebrow>Suites</Eyebrow>
            <h2 className="display mt-1.5 text-[24px]">Evaluation suites</h2>
          </div>
          <a href={href({ name: 'suites' })} className="link text-[13px]">
            All suites ↗
          </a>
        </div>
        {suites.loading && !suites.data ? (
          <Loading />
        ) : (
          <div className="grid border-t border-l border-line md:grid-cols-2 xl:grid-cols-4">
            {suites.data?.map((s) => {
              const last = runs.data?.find((r) => r.suiteId === s.id && r.headline);
              return (
                <a key={s.id} href={href({ name: 'suite', id: s.id })} className="group flex flex-col border-r border-b border-line bg-surface p-5 transition-colors hover:bg-surface-2">
                  <div className="flex items-center justify-between gap-2">
                    <Eyebrow>{s.taskType}</Eyebrow>
                    <span className="font-mono text-[10.5px] text-faint num">{s.caseCount} cases</span>
                  </div>
                  <div className="mt-3 flex items-start justify-between gap-2 text-[17px] leading-snug tracking-[-0.01em]">
                    {s.name}
                    <ArrowUpRight className="mt-1 size-4 shrink-0 text-faint transition-colors group-hover:text-fg" />
                  </div>
                  <div className="mt-1.5 line-clamp-2 text-[12.5px] leading-relaxed text-muted">{s.description}</div>
                  <div className="mt-auto pt-4">
                    {last?.headline ? (
                      <dl className="grid grid-cols-2 gap-3 border-t border-line pt-3">
                        <div>
                          <dt className="eyebrow text-[9.5px]">Accuracy</dt>
                          <dd className="mt-1 text-[13px] num">
                            <span className="text-muted">{pct(last.headline.meanAccBaseline)}</span> → {pct(last.headline.meanAccShadow)}
                          </dd>
                        </div>
                        <div>
                          <dt className="eyebrow text-[9.5px]">Agreement</dt>
                          <dd className="mt-1 text-[13px] num">
                            <span className="text-muted">{pct(last.headline.fleetAgreementBaseline)}</span> → {pct(last.headline.fleetAgreementShadow)}
                          </dd>
                        </div>
                      </dl>
                    ) : null}
                    <div className="mt-3 font-mono text-[10.5px] text-faint">{last ? `Last run ${ago(last.createdAt)}` : 'Not run yet'}</div>
                  </div>
                </a>
              );
            })}
          </div>
        )}
      </section>

      <Card
        eyebrow="Runs"
        title="Recent runs"
        pad={false}
        actions={
          <a href={href({ name: 'runs' })} className="link text-[13px]">
            All runs ↗
          </a>
        }
      >
        <div className="px-4 pb-4">{runs.data ? <RunTable runs={runs.data.slice(0, 8)} onChange={runs.reload} /> : <Loading />}</div>
      </Card>
    </div>
  );
}

/** Dark readout of the latest run: same prompt vs shadow prompt accuracy per model. */
function LatestRunPanel({ summary, loading }: { summary: Awaited<ReturnType<typeof api.run>> | null; loading: boolean }) {
  if (loading) return <Terminal title="Latest run" className="min-h-64 self-center"><div className="p-4 text-xs t-muted">Loading…</div></Terminal>;
  if (!summary) {
    return (
      <Terminal title="Latest run" className="self-center">
        <div className="p-5 text-[12.5px] leading-relaxed t-muted">No completed runs yet. Open a suite, generate shadow prompts and start a run to see the comparison here.</div>
      </Terminal>
    );
  }
  const h = summary.headline;
  const rows = summary.models.filter((m) => m.baseline || m.shadow).slice(0, 6);
  return (
    <a href={href({ name: 'run', id: summary.run.id })} className="block self-center transition-transform hover:-translate-y-0.5">
      <Terminal
        title={
          <>
            Latest run <span className="opacity-60">·</span> {summary.suite.name}
          </>
        }
        actions={summary.run.simulated ? <span className="text-[9.5px] tracking-[0.08em] uppercase t-muted">Simulated</span> : null}
      >
        <div className="px-4 pt-3 pb-1">
          <div className="mb-2 flex items-center justify-between text-[10px] tracking-[0.06em] uppercase t-muted">
            <span>Accuracy by model</span>
            <span className="flex items-center gap-3">
              <span className="flex items-center gap-1.5">
                <span className="stipple-term h-2 w-3" /> Same
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-3 bg-[#e4f222]" /> Shadow
              </span>
            </span>
          </div>
          <div className="space-y-2.5">
            {rows.map((m) => (
              <div key={m.modelId} className="grid grid-cols-[132px_1fr_68px] items-center gap-3 text-[11.5px]">
                <span className="truncate" title={m.label}>
                  {m.label}
                  {m.isReference && <span className="t-muted"> ★</span>}
                </span>
                <div className="space-y-[3px]">
                  <div className="h-[7px] bg-white/5">
                    <div className="stipple-term h-full" style={{ width: `${(m.baseline?.accuracy ?? 0) * 100}%` }} />
                  </div>
                  <div className="h-[7px] bg-white/5">
                    <div className="h-full bg-[#e4f222]" style={{ width: `${(m.shadow?.accuracy ?? 0) * 100}%` }} />
                  </div>
                </div>
                <span className="text-right num">
                  <span className="t-muted">{pct(m.baseline?.accuracy)}</span> {pct(m.shadow?.accuracy)}
                </span>
              </div>
            ))}
          </div>
        </div>
        <div className="mt-3 grid grid-cols-3 border-t border-[var(--term-line)] text-[11px]">
          {[
            ['Gap closed', pct(h.gapClosed)],
            ['Agreement', `${pts(h.fleetAgreementShadow !== null && h.fleetAgreementBaseline !== null ? h.fleetAgreementShadow - h.fleetAgreementBaseline : null)}`],
            ['Adopt', `${h.adopt} of ${summary.models.filter((m) => !m.isReference).length}`],
          ].map(([k, v], i) => (
            <div key={k} className={cx('px-4 py-2.5', i > 0 && 'border-l border-[var(--term-line)]')}>
              <div className="text-[9.5px] tracking-[0.08em] uppercase t-muted">{k}</div>
              <div className="mt-0.5 text-[15px] num">{v}</div>
            </div>
          ))}
        </div>
      </Terminal>
    </a>
  );
}
