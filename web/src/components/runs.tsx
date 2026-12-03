import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, CircleDashed, Coins, Play, XCircle } from 'lucide-react';
import type { EstimateResult, ModelConfig, Run, RunConfig, RunEvent, ShadowPrompt, Suite } from '../../../shared/types';
import { api } from '../api';
import { useApp, useProviderLabel } from '../lib/hooks';
import { ago, compact, cx, pct, pts, usd } from '../lib/format';
import { go, href } from '../lib/router';
import { Badge, Button, Checkbox, Delta, Empty, Field, Input, Modal, Progress, SimBadge, Toggle } from './ui';

export function StatusPill({ status }: { status: Run['status'] }) {
  const map = {
    queued: { icon: CircleDashed, tone: 'neutral' as const, label: 'Queued' },
    running: { icon: CircleDashed, tone: 'accent' as const, label: 'Running' },
    completed: { icon: CheckCircle2, tone: 'good' as const, label: 'Completed' },
    failed: { icon: XCircle, tone: 'bad' as const, label: 'Failed' },
    cancelled: { icon: XCircle, tone: 'neutral' as const, label: 'Cancelled' },
  }[status];
  return (
    <Badge tone={map.tone}>
      <map.icon className={cx('size-3', status === 'running' && 'animate-spin')} />
      {map.label}
    </Badge>
  );
}

/** Live run progress via SSE. Returns latest progress snapshot; calls onDone when the run finishes. */
export function useRunEvents(run: Run | null | undefined, onDone?: () => void) {
  const [p, setP] = useState<{ done: number; total: number; errors: number; cost: number; status: Run['status'] } | null>(null);
  useEffect(() => {
    if (!run || (run.status !== 'running' && run.status !== 'queued')) {
      setP(null);
      return;
    }
    const es = new EventSource(`/api/runs/${encodeURIComponent(run.id)}/events`);
    const on = (ev: MessageEvent) => {
      const e = JSON.parse(ev.data) as RunEvent;
      setP((cur) => ({
        done: e.doneJobs ?? cur?.done ?? 0,
        total: e.totalJobs ?? cur?.total ?? run.totalJobs,
        errors: e.errorJobs ?? cur?.errors ?? 0,
        cost: e.totalCost ?? cur?.cost ?? 0,
        status: e.status ?? cur?.status ?? 'running',
      }));
      if (e.type === 'status' && e.status && !['running', 'queued'].includes(e.status)) {
        es.close();
        onDone?.();
      }
    };
    es.addEventListener('progress', on);
    es.addEventListener('status', on);
    es.onerror = () => {
      es.close();
      setTimeout(() => onDone?.(), 500);
    };
    return () => es.close();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run?.id, run?.status]);
  return p;
}

const RUN_COLS = 'grid grid-cols-[minmax(0,2.2fr)_120px_100px_130px_100px_90px_80px] items-center gap-4';

export function RunRow({ run, onChange }: { run: Run; onChange?: () => void }) {
  const live = useRunEvents(run, onChange);
  const h = run.headline;
  const done = live?.done ?? run.doneJobs;
  const total = live?.total ?? run.totalJobs;
  return (
    <a href={href({ name: 'run', id: run.id })} className={cx(RUN_COLS, 'border-b border-line px-4 py-3 text-[13px] last:border-b-0 hover:bg-surface-2/60')}>
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <span className="truncate">{run.name}</span>
          {run.simulated && <SimBadge />}
        </div>
        <div className="mt-0.5 truncate font-mono text-[10.5px] text-faint">
          {run.suiteName} · {run.config.modelIds.length} models · {ago(run.createdAt)}
        </div>
      </div>
      <div>
        {run.status === 'running' || run.status === 'queued' ? (
          <div className="space-y-1">
            <Progress value={total ? done / total : 0} />
            <div className="font-mono text-[10.5px] text-faint num">
              {done}/{total}
            </div>
          </div>
        ) : (
          <StatusPill status={run.status} />
        )}
      </div>
      <div className="text-right num">{h?.gapClosed !== null && h?.gapClosed !== undefined ? pct(h.gapClosed) : <span className="text-faint">—</span>}</div>
      <div className="flex items-center justify-end gap-1.5 num">
        {pct(h?.fleetAgreementShadow)}
        {h && <Delta value={h.fleetAgreementShadow !== null && h.fleetAgreementBaseline !== null ? h.fleetAgreementShadow - h.fleetAgreementBaseline : null} format={(v) => pts(v, 0)} className="text-[11px]" />}
      </div>
      <div className="text-right num">{h ? `${h.adopt}/${h.adopt + h.reject + h.inconclusive}` : <span className="text-faint">—</span>}</div>
      <div className="text-right num">{run.simulated ? <span className="text-faint">sim</span> : usd(live?.cost ?? run.totalCost)}</div>
      <div className="text-right text-faint num">{compact(total)}</div>
    </a>
  );
}

export function RunTable({ runs, onChange, emptyAction }: { runs: Run[]; onChange?: () => void; emptyAction?: React.ReactNode }) {
  if (!runs.length) return <Empty title="No runs yet" action={emptyAction}>Run an eval to compare the canonical prompt against per-model shadow prompts.</Empty>;
  return (
    <div className="overflow-hidden border border-line bg-surface">
      <div className={cx(RUN_COLS, 'eyebrow border-b border-line bg-surface-2 px-4 py-2 text-[10px]')}>
        <span>Run</span>
        <span>Status</span>
        <span className="text-right">Gap closed</span>
        <span className="text-right">Agreement</span>
        <span className="text-right">Adopt</span>
        <span className="text-right">Spend</span>
        <span className="text-right">Calls</span>
      </div>
      {runs.map((r) => (
        <RunRow key={r.id} run={r} onChange={onChange} />
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ New run
export function NewRunModal({ suite, shadows, open, onClose, onShadowsChanged }: { suite: Suite; shadows: ShadowPrompt[]; open: boolean; onClose: () => void; onShadowsChanged?: () => void }) {
  const { models, toast, health } = useApp();
  const providerLabel = useProviderLabel();
  const enabled = models.filter((m) => m.enabled);
  const configured = (m: ModelConfig) => m.provider === 'simulated' || !!health?.providers.find((p) => p.provider === m.provider)?.configured;
  const [selected, setSelected] = useState<string[]>([]);
  const [sampleAll, setSampleAll] = useState(true);
  const [sample, setSample] = useState(20);
  const [repeats, setRepeats] = useState(1);
  const [concurrency, setConcurrency] = useState(8);
  const [useCache, setUseCache] = useState(true);
  const [name, setName] = useState('');
  const [est, setEst] = useState<EstimateResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [genBusy, setGenBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    const ref = models.find((m) => m.id === suite.referenceModelId);
    const sameKind = enabled.filter((m) => (ref?.provider === 'simulated' ? m.provider === 'simulated' : m.provider !== 'simulated' && configured(m)));
    setSelected(sameKind.map((m) => m.id));
    setName('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, suite.id]);

  const cfg: RunConfig = useMemo(
    () => ({ modelIds: selected, variants: ['baseline', 'shadow'], sampleSize: sampleAll ? null : sample, repeats, concurrency, useCache, seed: 1 }),
    [selected, sampleAll, sample, repeats, concurrency, useCache],
  );

  useEffect(() => {
    if (!open || !selected.length) return setEst(null);
    const t = setTimeout(() => api.estimate(suite.id, cfg).then(setEst).catch(() => setEst(null)), 200);
    return () => clearTimeout(t);
  }, [open, suite.id, cfg, selected.length]);

  const activeFor = (id: string) => shadows.find((s) => s.modelId === id && s.active);
  const missing = selected.filter((id) => id !== suite.referenceModelId && !activeFor(id));
  const groups = useMemo(() => {
    const g = new Map<string, ModelConfig[]>();
    for (const m of enabled) g.set(m.provider, [...(g.get(m.provider) ?? []), m]);
    return [...g.entries()];
  }, [enabled]);

  const start = async () => {
    setBusy(true);
    try {
      const run = await api.startRun(suite.id, cfg, name || undefined);
      toast('Run started');
      onClose();
      go({ name: 'run', id: run.id });
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), 'err');
    } finally {
      setBusy(false);
    }
  };

  const genMissing = async () => {
    setGenBusy(true);
    try {
      await api.generateShadows(suite.id, missing, 'heuristic');
      toast(`Generated ${missing.length} shadow prompt${missing.length > 1 ? 's' : ''}`);
      onShadowsChanged?.();
    } catch (e) {
      toast(String(e), 'err');
    } finally {
      setGenBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Run eval · ${suite.name}`}
      width="max-w-3xl"
      footer={
        <>
          <div className="mr-auto text-xs text-muted">
            {est && (
              <span className="flex items-center gap-1.5">
                <Coins className="size-3.5" />
                <span className="num">{est.jobs.toLocaleString()}</span> calls
                {est.cachedJobs > 0 && <span className="text-faint">({est.cachedJobs} cached)</span>} · est.{' '}
                <span className="font-medium text-fg num">{est.simulated ? '$0 (simulated)' : usd(est.estCost)}</span> · ~{compact(est.estInputTokens)} in / {compact(est.estOutputTokens)} out tokens
              </span>
            )}
          </div>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" icon={<Play className="size-3.5" />} loading={busy} disabled={!selected.length || !!est?.missingProviders.length} onClick={start}>
            Start run
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <div className="border border-line bg-surface-2/50 px-3 py-2.5 text-xs leading-relaxed text-muted">
          Every selected model runs every case twice: once with the <b className="text-fg">canonical prompt</b> (tuned on{' '}
          <b className="text-fg">{models.find((m) => m.id === suite.referenceModelId)?.label ?? suite.referenceModelId}</b>) and once with its own <b className="text-fg">shadow prompt</b>. Agreement is
          measured against the reference model's canonical output.
        </div>

        <div>
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-medium text-muted">Models ({selected.length})</span>
            <div className="flex gap-1">
              <Button size="sm" variant="ghost" onClick={() => setSelected(enabled.filter((m) => m.provider === 'simulated').map((m) => m.id))}>
                All simulated
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setSelected(enabled.filter((m) => m.provider !== 'simulated' && configured(m)).map((m) => m.id))}>
                All live
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setSelected([])}>
                None
              </Button>
            </div>
          </div>
          <div className="space-y-3">
            {groups.map(([prov, ms]) => (
              <div key={prov}>
                <div className="mb-1 flex items-center gap-2 eyebrow">
                  {providerLabel(prov)}
                  {prov !== 'simulated' && !configured(ms[0]) && <span className="normal-case tracking-normal text-warn">· not configured</span>}
                </div>
                <div className="grid grid-cols-2 gap-1.5 md:grid-cols-3">
                  {ms.map((m) => {
                    const on = selected.includes(m.id);
                    const ok = configured(m);
                    const isRef = m.id === suite.referenceModelId;
                    const sh = activeFor(m.id);
                    return (
                      <label key={m.id} className={cx('flex cursor-pointer items-center gap-2 border px-2.5 py-2 text-sm transition-colors', on ? 'border-faint bg-surface-2' : 'border-line hover:border-line-strong', !ok && 'cursor-not-allowed opacity-50')}>
                        <Checkbox checked={on} disabled={!ok || isRef} onChange={(v) => setSelected((s) => (v ? [...s, m.id] : s.filter((x) => x !== m.id)))} />
                        <div className="min-w-0">
                          <div className="truncate font-medium">{m.label}</div>
                          <div className="truncate text-[11px] text-faint">{isRef ? '★ reference (always included)' : sh ? `shadow v${sh.version} · ${sh.strategy}` : 'no shadow → uses canonical'}</div>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>

        {missing.length > 0 && (
          <div className="flex items-center justify-between gap-3 border border-warn/30 bg-warn/10 px-3 py-2 text-xs">
            <span className="flex items-center gap-1.5 text-fg">
              <AlertTriangle className="size-3.5 text-warn" />
              {missing.length} model{missing.length > 1 ? 's have' : ' has'} no shadow prompt yet — their shadow arm would equal the canonical prompt.
            </span>
            <Button size="sm" variant="secondary" loading={genBusy} onClick={genMissing}>
              Generate heuristic shadows
            </Button>
          </div>
        )}
        {est?.missingProviders.length ? (
          <div className="border border-bad/30 bg-bad/10 px-3 py-2 text-xs text-bad">Missing API keys for: {est.missingProviders.join(', ')}. Deselect those models or add keys.</div>
        ) : null}

        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          <Field label="Cases" hint={sampleAll ? 'all' : `random ${sample}`}>
            <div className="flex items-center gap-2">
              <Toggle checked={sampleAll} onChange={setSampleAll} label={<span className="text-xs text-muted">All</span>} />
              {!sampleAll && <Input type="number" min={1} value={sample} onChange={(e) => setSample(Math.max(1, +e.target.value))} className="w-20" />}
            </div>
          </Field>
          <Field label="Repeats per case" hint="variance">
            <Input type="number" min={1} max={10} value={repeats} onChange={(e) => setRepeats(Math.max(1, Math.min(10, +e.target.value)))} />
          </Field>
          <Field label="Concurrency" hint="per provider">
            <Input type="number" min={1} max={64} value={concurrency} onChange={(e) => setConcurrency(Math.max(1, Math.min(64, +e.target.value)))} />
          </Field>
          <Field label="Response cache">
            <div className="flex h-9 items-center">
              <Toggle checked={useCache} onChange={setUseCache} label={<span className="text-xs text-muted">{useCache ? 'reuse identical calls' : 'always call'}</span>} />
            </div>
          </Field>
        </div>
        <Field label="Run name" hint="optional">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={`${suite.name} · ${new Date().toLocaleDateString()}`} />
        </Field>
        {est && est.perModel.some((p) => !p.simulated) && (
          <div className="border border-line">
            <div className="border-b border-line px-3 py-1.5 eyebrow">Estimated cost by model</div>
            <div className="grid grid-cols-2 gap-x-6 gap-y-1 px-3 py-2 text-xs md:grid-cols-3">
              {est.perModel.map((p) => (
                <div key={p.modelId} className="flex justify-between gap-2">
                  <span className="truncate text-muted">{models.find((m) => m.id === p.modelId)?.label}</span>
                  <span className="num">{p.simulated ? 'sim' : usd(p.estCost)}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
