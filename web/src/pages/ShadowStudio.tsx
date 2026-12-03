import { useEffect, useMemo, useState } from 'react';
import { Beaker, Check, History, Pencil, Play, Search, Sparkles, Star, Wand2, X } from 'lucide-react';
import type { ModelConfig, SearchCandidate, ShadowPrompt } from '../../../shared/types';
import { api, type FeatureReport, type SuiteBundle, type TryResult } from '../api';
import { useApp, useProviderLabel } from '../lib/hooks';
import { ago, cx, FAMILY_LABEL, FEATURE_LABELS, ms, pct, usd } from '../lib/format';
import { Badge, Button, Card, Empty, Field, Modal, Segmented, Select, SimBadge, TextArea, Tooltip, VariantKey } from '../components/ui';
import { FeatureCompare } from '../components/charts';
import { FullPromptDiff, PromptBlock } from '../components/prompt';

const STRATEGY_LABEL: Record<string, string> = { identity: 'identity', heuristic: 'heuristic', llm: 'LLM rewrite', manual: 'hand-edited', search: 'shadow search' };

export default function ShadowStudio({ bundle, reload }: { bundle: SuiteBundle; reload: () => void }) {
  const { suite, shadows, cases } = bundle;
  const { models, toast, health } = useApp();
  const providerLabel = useProviderLabel();
  const enabled = models.filter((m) => m.enabled);
  const [sel, setSel] = useState<string>(() => enabled.find((m) => m.id !== suite.referenceModelId && m.provider === models.find((x) => x.id === suite.referenceModelId)?.provider)?.id ?? enabled[0]?.id ?? '');
  const [mode, setMode] = useState<'split' | 'inline'>('split');
  const [busy, setBusy] = useState<string | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [llmOpen, setLlmOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [search, setSearch] = useState<SearchCandidate[] | null>(null);
  const [feat, setFeat] = useState<FeatureReport | null>(null);

  const model = models.find((m) => m.id === sel);
  const versions = shadows.filter((s) => s.modelId === sel).sort((a, b) => b.version - a.version);
  const active = versions.find((s) => s.active);
  const canon = { systemPrompt: suite.systemPrompt, userTemplate: suite.userTemplate };
  const shown = active ?? null;
  const isRef = sel === suite.referenceModelId;
  const liveRewriters = models.filter((m) => m.provider !== 'simulated' && health?.providers.find((p) => p.provider === m.provider)?.configured);

  useEffect(() => {
    if (!sel) return;
    const p = shown ?? canon;
    api.features(suite.id, p.systemPrompt, p.userTemplate, sel).then(setFeat).catch(() => setFeat(null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel, shown?.id, suite.id]);

  // Search results belong to the selected model; a search activating a new version must not clear them.
  useEffect(() => setSearch(null), [sel, suite.id]);

  const act = async (key: string, fn: () => Promise<unknown>, ok: string) => {
    setBusy(key);
    try {
      await fn();
      toast(ok);
      reload();
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), 'err');
    } finally {
      setBusy(null);
    }
  };

  const groups = useMemo(() => {
    const g = new Map<string, ModelConfig[]>();
    for (const m of enabled) g.set(m.provider, [...(g.get(m.provider) ?? []), m]);
    return [...g.entries()];
  }, [enabled]);

  const featureRows = feat
    ? (Object.keys(feat.canonical) as (keyof typeof feat.canonical)[])
        .filter((k) => !(suite.taskType !== 'classification' && (k === 'label_enum' || k === 'answer_line')) && !(suite.taskType !== 'extraction' && k === 'json_skeleton'))
        .map((k) => ({ key: k, label: FEATURE_LABELS[k] ?? k, canonical: feat.canonical[k], candidate: feat.candidate[k], pref: feat.prefs ? (feat.prefs[k] ?? 0) : undefined }))
    : [];

  return (
    <div className="grid gap-5 lg:grid-cols-[260px_1fr]">
      {/* model list */}
      <div className="space-y-4">
        <Button
          className="w-full"
          variant="secondary"
          icon={<Wand2 className="size-3.5" />}
          loading={busy === 'all'}
          onClick={() =>
            act(
              'all',
              () => api.generateShadows(suite.id, enabled.filter((m) => m.id !== suite.referenceModelId && m.provider === 'simulated').map((m) => m.id), 'heuristic'),
              'Regenerated heuristic shadows for all simulated models',
            )
          }
        >
          Regenerate all (heuristic)
        </Button>
        {groups.map(([prov, ms]) => (
          <div key={prov}>
            <div className="mb-1 px-1 eyebrow">{providerLabel(prov)}</div>
            <div className="space-y-0.5">
              {ms.map((m) => {
                const a = shadows.find((s) => s.modelId === m.id && s.active);
                const ref = m.id === suite.referenceModelId;
                return (
                  <button key={m.id} onClick={() => setSel(m.id)} className={cx('flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left text-sm transition-colors', sel === m.id ? 'bg-[var(--tab)] text-fg' : 'text-muted hover:bg-surface-2 hover:text-fg')}>
                    <span className="flex min-w-0 items-center gap-1.5">
                      {ref && <Star className="size-3 shrink-0 fill-current text-fg" />}
                      <span className="truncate">{m.label}</span>
                    </span>
                    <span className="shrink-0 text-[10.5px] text-faint">{ref ? 'reference' : a ? `v${a.version}` : '—'}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      {/* detail */}
      {!model ? (
        <Empty title="Pick a model" />
      ) : (
        <div className="min-w-0 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="display text-[26px]">{model.label}</h2>
                <Badge>{FAMILY_LABEL[model.family]} family</Badge>
                {model.provider === 'simulated' && <SimBadge />}
                {isRef && (
                  <Badge tone="warn">
                    <Star className="size-3 fill-current" /> reference
                  </Badge>
                )}
              </div>
              <div className="mt-1 text-xs text-muted">
                {shown ? (
                  <>
                    Active: <b className="text-fg">v{shown.version}</b> · {STRATEGY_LABEL[shown.strategy]} · {ago(shown.createdAt)} {versions.length > 1 && `· ${versions.length} versions`}
                  </>
                ) : isRef ? (
                  'The canonical prompt was tuned on this model, so its shadow arm uses the canonical prompt.'
                ) : (
                  'No shadow prompt yet — this model would get the canonical prompt in both arms.'
                )}
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <Button size="sm" icon={<Wand2 className="size-3.5" />} loading={busy === 'heur'} onClick={() => act('heur', () => api.generateShadows(suite.id, [sel], 'heuristic'), `New heuristic shadow for ${model.label}`)}>
                Heuristic
              </Button>
              <Tooltip content={liveRewriters.length ? 'Rewrite with a real LLM using a meta-prompt + this family’s guidance' : 'Needs a configured provider (API key) for the rewriter model'}>
                <Button size="sm" icon={<Sparkles className="size-3.5" />} disabled={!liveRewriters.length} onClick={() => setLlmOpen(true)}>
                  LLM rewrite
                </Button>
              </Tooltip>
              <Tooltip content="Evaluate ~9 candidate rewrites on a 16-case dev sample and activate the best (by agreement, accuracy, format, cost)">
                <Button
                  size="sm"
                  icon={<Search className="size-3.5" />}
                  loading={busy === 'search'}
                  disabled={isRef}
                  onClick={async () => {
                    setBusy('search');
                    try {
                      const r = await api.searchShadow(suite.id, sel);
                      setSearch(r.candidates);
                      toast(r.reused ? `Shadow search done — best candidate is existing v${r.best.version} (re-activated)` : `Shadow search done — activated new v${r.best.version}`);
                      reload();
                    } catch (e) {
                      toast(e instanceof Error ? e.message : String(e), 'err');
                    } finally {
                      setBusy(null);
                    }
                  }}
                >
                  Shadow search
                </Button>
              </Tooltip>
              <Button size="sm" icon={<Pencil className="size-3.5" />} onClick={() => setEditOpen(true)}>
                Edit
              </Button>
              <Button size="sm" variant="ghost" icon={<History className="size-3.5" />} disabled={!versions.length} onClick={() => setHistoryOpen(true)}>
                History
              </Button>
            </div>
          </div>

          {search && <SearchResults candidates={search} onClose={() => setSearch(null)} />}

          {shown && (shown.changes.length > 0 || shown.rationale) && (
            <Card title="What changed" subtitle={shown.rationale}>
              <div className="flex flex-wrap gap-1.5">
                {shown.changes.map((c, i) => (
                  <Tooltip key={i} content={c.description}>
                    <Badge tone="accent" className="cursor-help font-mono">
                      {c.transform}
                    </Badge>
                  </Tooltip>
                ))}
              </div>
            </Card>
          )}

          <div className="flex items-center justify-between">
            <div className="flex items-center gap-4">
              <VariantKey variant="baseline" label="Canonical (same prompt)" />
              <VariantKey variant="shadow" label={`Shadow for ${model.label}`} />
            </div>
            <Segmented options={[{ id: 'split', label: 'Side by side' }, { id: 'inline', label: 'Inline diff' }]} value={mode} onChange={setMode} />
          </div>
          <FullPromptDiff a={canon} b={shown ?? canon} mode={mode} labels={['Canonical', shown ? `Shadow v${shown.version}` : 'Shadow (= canonical)']} />

          <div className="grid gap-4 xl:grid-cols-2">
            <Card
              title="Prompt features: canonical → shadow"
              subtitle={feat?.prefs ? 'Right column: this simulated model’s preference weight for each feature (what the simulator rewards).' : 'Detected structure in each prompt.'}
            >
              <div className="mb-2 flex gap-4">
                <VariantKey variant="baseline" label="Canonical" />
                <VariantKey variant="shadow" label="Shadow" />
              </div>
              <FeatureCompare rows={featureRows} />
              {feat && !feat.validation.ok && (
                <div className="mt-3 rounded-[4px] border border-bad/30 bg-bad/10 px-2.5 py-1.5 text-xs text-bad">
                  Variable mismatch — missing: {feat.validation.missing.join(', ') || 'none'}; extra: {feat.validation.extra.join(', ') || 'none'}
                </div>
              )}
            </Card>
            <Playground suiteId={suite.id} model={model} cases={cases.filter((c) => !c.isExample)} canon={canon} shadow={shown ?? canon} />
          </div>
        </div>
      )}

      {model && (
        <>
          <EditModal
            open={editOpen}
            onClose={() => setEditOpen(false)}
            base={shown ?? canon}
            onSave={(p) =>
              act('edit', () => api.saveShadow(suite.id, { modelId: sel, ...p, basedOn: shown?.id }), `Saved v${(versions[0]?.version ?? 0) + 1} for ${model.label}`).then(() => setEditOpen(false))
            }
          />
          <LlmModal
            open={llmOpen}
            onClose={() => setLlmOpen(false)}
            rewriters={liveRewriters}
            busy={busy === 'llm'}
            onRun={(rid) => act('llm', () => api.generateShadows(suite.id, [sel], 'llm', rid), `LLM rewrite saved for ${model.label}`).then(() => setLlmOpen(false))}
          />
          <HistoryModal open={historyOpen} onClose={() => setHistoryOpen(false)} versions={versions} onActivate={(id) => act('act', () => api.activateShadow(id), 'Activated')} onDelete={(id) => act('del', () => api.deleteShadow(id), 'Deleted version')} />
        </>
      )}
    </div>
  );
}

function SearchResults({ candidates, onClose }: { candidates: SearchCandidate[]; onClose: () => void }) {
  return (
    <Card title="Shadow search results" subtitle="Each candidate evaluated on the same 16-case dev sample. Highest objective was activated." actions={<Button size="sm" variant="ghost" icon={<X className="size-3.5" />} onClick={onClose} />}>
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="text-left text-faint">
            <tr>
              <th className="py-1.5 pr-3 font-medium">Candidate</th>
              <th className="px-2 py-1.5 text-right font-medium">Accuracy</th>
              <th className="px-2 py-1.5 text-right font-medium">Agreement</th>
              <th className="px-2 py-1.5 text-right font-medium">Format</th>
              <th className="px-2 py-1.5 text-right font-medium">$/1k</th>
              <th className="px-2 py-1.5 text-right font-medium">Objective</th>
            </tr>
          </thead>
          <tbody>
            {candidates.map((c, i) => (
              <tr key={i} className={cx('border-t border-line', i === 0 && 'bg-solar-soft/35')}>
                <td className="py-1.5 pr-3">
                  <div className="flex flex-wrap items-center gap-1">
                    {i === 0 && <Check className="size-3.5 text-good" />}
                    {c.transforms.map((t) => (
                      <code key={t} className={cx('rounded px-1 py-0.5 text-[10.5px]', t === 'canonical' ? 'bg-surface-2 text-muted' : 'bg-accent-soft text-accent')}>
                        {t}
                      </code>
                    ))}
                  </div>
                </td>
                <td className="px-2 text-right num">{pct(c.accuracy)}</td>
                <td className="px-2 text-right num">{pct(c.agreement)}</td>
                <td className="px-2 text-right num">{pct(c.formatRate)}</td>
                <td className="px-2 text-right num">{usd(c.costPer1k)}</td>
                <td className="px-2 text-right font-medium num">{c.objective.toFixed(3)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-[11px] text-faint">Objective = 0.45·agreement + 0.40·accuracy + 0.15·format − 0.05·relative cost increase. Dev-sample wins can overfit — confirm with a full run.</p>
    </Card>
  );
}

function Playground({ suiteId, model, cases, canon, shadow }: { suiteId: string; model: ModelConfig; cases: SuiteBundle['cases']; canon: { systemPrompt: string; userTemplate: string }; shadow: { systemPrompt: string; userTemplate: string } }) {
  const { toast } = useApp();
  const [caseId, setCaseId] = useState(cases[0]?.id ?? '');
  const [res, setRes] = useState<{ a: TryResult; b: TryResult } | null>(null);
  const [busy, setBusy] = useState(false);
  const kase = cases.find((c) => c.id === caseId);
  useEffect(() => setRes(null), [model.id, caseId]);
  return (
    <Card title="Try it" subtitle={`Run one case on ${model.label} with both prompts`} actions={model.provider === 'simulated' ? <SimBadge /> : undefined}>
      <div className="space-y-3">
        <div className="flex gap-2">
          <Select value={caseId} onChange={(e) => setCaseId(e.target.value)} className="min-w-0 flex-1">
            {cases.map((c, i) => (
              <option key={c.id} value={c.id}>
                #{i + 1} · {Object.values(c.vars).join(' ').slice(0, 70)}
              </option>
            ))}
          </Select>
          <Button
            variant="primary"
            icon={<Play className="size-3.5" />}
            loading={busy}
            disabled={!caseId}
            onClick={async () => {
              setBusy(true);
              try {
                const [a, b] = await Promise.all([api.tryPrompt(suiteId, { modelId: model.id, caseId, ...canon }), api.tryPrompt(suiteId, { modelId: model.id, caseId, ...shadow })]);
                setRes({ a, b });
              } catch (e) {
                toast(e instanceof Error ? e.message : String(e), 'err');
              } finally {
                setBusy(false);
              }
            }}
          >
            Run
          </Button>
        </div>
        {kase?.expected && (
          <div className="text-xs text-muted">
            Expected: <code className="rounded bg-surface-2 px-1.5 py-0.5 text-fg">{kase.expected.length > 120 ? kase.expected.slice(0, 120) + '…' : kase.expected}</code>
          </div>
        )}
        {res ? (
          <div className="grid gap-2">
            {(
              [
                ['baseline', res.a],
                ['shadow', res.b],
              ] as const
            ).map(([v, r]) => (
              <div key={v} className="border border-line bg-bg">
                <div className="flex items-center justify-between border-b border-line px-2.5 py-1.5">
                  <VariantKey variant={v} />
                  <div className="flex items-center gap-2 text-[11px] text-faint">
                    {r.correct !== null && <Badge tone={r.correct ? 'good' : 'bad'}>{r.correct ? '✓ correct' : '✗ wrong'}</Badge>}
                    <Badge tone={r.formatOk ? 'neutral' : 'warn'}>{r.formatOk ? 'format ok' : 'format drift'}</Badge>
                    <span className="num">
                      {r.inputTokens}→{r.outputTokens} tok · {ms(r.latencyMs)} · {usd(r.cost)}
                    </span>
                  </div>
                </div>
                <div className="prompt-text max-h-40 overflow-auto px-2.5 py-2">{r.output || <span className="italic text-faint">(empty)</span>}</div>
              </div>
            ))}
            <p className="text-[11px] text-faint">Playground samples are random draws{model.provider === 'simulated' ? ' from the simulator' : ''}; run a full eval for statistics.</p>
          </div>
        ) : (
          <div className="flex items-center gap-2 border border-dashed border-line px-3 py-6 text-xs text-faint">
            <Beaker className="size-4" /> Compare raw outputs before committing to a full run.
          </div>
        )}
      </div>
    </Card>
  );
}

function EditModal({ open, onClose, base, onSave }: { open: boolean; onClose: () => void; base: { systemPrompt: string; userTemplate: string }; onSave: (p: { systemPrompt: string; userTemplate: string; rationale: string }) => void }) {
  const [sys, setSys] = useState(base.systemPrompt);
  const [usr, setUsr] = useState(base.userTemplate);
  const [why, setWhy] = useState('');
  useEffect(() => {
    if (open) {
      setSys(base.systemPrompt);
      setUsr(base.userTemplate);
      setWhy('');
    }
  }, [open, base.systemPrompt, base.userTemplate]);
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Edit shadow prompt"
      width="max-w-4xl"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => onSave({ systemPrompt: sys, userTemplate: usr, rationale: why || 'Edited by hand.' })}>
            Save as new version
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="System prompt">
          <TextArea rows={10} value={sys} onChange={(e) => setSys(e.target.value)} />
        </Field>
        <Field label="User template" hint="must keep every {{variable}} from the canonical prompt">
          <TextArea rows={8} value={usr} onChange={(e) => setUsr(e.target.value)} />
        </Field>
        <Field label="Why this change?" hint="optional, shown in history">
          <TextArea className="min-h-0 font-sans text-sm" rows={2} value={why} onChange={(e) => setWhy(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}

function LlmModal({ open, onClose, rewriters, onRun, busy }: { open: boolean; onClose: () => void; rewriters: ModelConfig[]; onRun: (id: string) => void; busy: boolean }) {
  const [rid, setRid] = useState('');
  useEffect(() => {
    if (open && !rid) setRid(rewriters.find((m) => m.modelId.includes('opus'))?.id ?? rewriters[0]?.id ?? '');
  }, [open, rewriters, rid]);
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="LLM rewrite"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} disabled={!rid} onClick={() => onRun(rid)}>
            Rewrite
          </Button>
        </>
      }
    >
      <div className="space-y-3 text-sm">
        <p className="text-muted">
          The rewriter gets the canonical prompt, the task contract (labels / JSON keys), and the target family’s guidance, and must return a prompt that keeps every <code className="tok-var">{'{{variable}}'}</code>. Invalid outputs are retried
          once with the validation error.
        </p>
        <Field label="Rewriter model">
          <Select value={rid} onChange={(e) => setRid(e.target.value)}>
            {rewriters.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label} · {m.provider}
              </option>
            ))}
          </Select>
        </Field>
      </div>
    </Modal>
  );
}

function HistoryModal({ open, onClose, versions, onActivate, onDelete }: { open: boolean; onClose: () => void; versions: ShadowPrompt[]; onActivate: (id: string) => void; onDelete: (id: string) => void }) {
  const [view, setView] = useState<string | null>(null);
  const v = versions.find((x) => x.id === view);
  return (
    <Modal open={open} onClose={onClose} title="Version history" width="max-w-4xl">
      <div className="grid gap-4 md:grid-cols-[260px_1fr]">
        <div className="space-y-1">
          {versions.map((s) => (
            <button key={s.id} onClick={() => setView(s.id)} className={cx('w-full border px-3 py-2 text-left text-sm', view === s.id ? 'border-faint bg-surface-2' : 'border-line hover:border-line-strong')}>
              <div className="flex items-center justify-between">
                <span className="font-medium">v{s.version}</span>
                {s.active && <Badge tone="good">active</Badge>}
              </div>
              <div className="mt-0.5 text-xs text-faint">
                {STRATEGY_LABEL[s.strategy]} · {ago(s.createdAt)}
                {s.searchScore != null && ` · score ${s.searchScore.toFixed(3)}`}
              </div>
            </button>
          ))}
        </div>
        <div className="min-w-0">
          {v ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs text-muted">{v.rationale}</p>
                <div className="flex shrink-0 gap-2">
                  {!v.active && (
                    <Button size="sm" variant="primary" onClick={() => onActivate(v.id)}>
                      Activate
                    </Button>
                  )}
                  <Button size="sm" variant="danger" onClick={() => onDelete(v.id)}>
                    Delete
                  </Button>
                </div>
              </div>
              <PromptBlock label="System" text={v.systemPrompt} />
              <PromptBlock label="User template" text={v.userTemplate} />
            </div>
          ) : (
            <div className="p-6 text-sm text-faint">Select a version.</div>
          )}
        </div>
      </div>
    </Modal>
  );
}
