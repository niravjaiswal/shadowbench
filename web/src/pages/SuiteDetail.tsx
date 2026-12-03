import { useEffect, useMemo, useState } from 'react';
import { Copy, Download, Play, Plus, Save, Star, Trash2, Upload } from 'lucide-react';
import type { Case, Suite } from '../../../shared/types';
import { api, type SuiteBundle } from '../api';
import { useApp, useAsync } from '../lib/hooks';
import { cx, FEATURE_LABELS } from '../lib/format';
import { go, href } from '../lib/router';
import { Badge, Button, Card, Checkbox, Empty, ErrorBox, Field, Input, Loading, Modal, PageHeader, Segmented, Select, SimBadge, Tabs, TextArea } from '../components/ui';
import { NewRunModal, RunTable } from '../components/runs';
import { PromptView } from '../components/prompt';
import ShadowStudio from './ShadowStudio';

type Tab = 'prompt' | 'cases' | 'shadows' | 'runs';

export default function SuiteDetail({ id, tab }: { id: string; tab?: string }) {
  const bundle = useAsync(() => api.suite(id), [id]);
  const { modelById, toast } = useApp();
  const [runOpen, setRunOpen] = useState(false);
  const t = (['prompt', 'cases', 'shadows', 'runs'].includes(tab ?? '') ? tab : 'shadows') as Tab;
  const setTab = (x: Tab) => go({ name: 'suite', id, tab: x });

  if (bundle.error) return <ErrorBox error={bundle.error} />;
  if (!bundle.data) return <Loading />;
  const { suite, cases, shadows, runs } = bundle.data;
  const ref = modelById(suite.referenceModelId);
  const activeShadows = shadows.filter((s) => s.active).length;

  return (
    <div className="space-y-5">
      <PageHeader
        className="mb-0 border-b-0 pb-0"
        eyebrow={
          <>
            <a href={href({ name: 'suites' })} className="hover:text-fg">
              Suites
            </a>{' '}
            / {suite.taskType}
          </>
        }
        title={suite.name}
        subtitle={
          <>
            <p>{suite.description}</p>
            <div className="mt-3 flex items-center gap-2 text-xs text-muted">
              <span className="inline-flex items-center gap-1.5 bg-surface-2 px-2 py-1 font-mono text-[10.5px] tracking-[0.04em] uppercase">
                <Star className="size-3 fill-current text-fg" /> Tuned on <span className="text-fg">{ref?.label ?? suite.referenceModelId}</span>
              </span>
              {ref?.provider === 'simulated' && <SimBadge />}
            </div>
          </>
        }
        actions={
          <>
          <Button
            variant="ghost"
            icon={<Copy className="size-3.5" />}
            onClick={async () => {
              const s = await api.duplicateSuite(suite.id);
              toast('Suite duplicated');
              go({ name: 'suite', id: s.id, tab: 'prompt' });
            }}
          >
            Duplicate
          </Button>
          <Button
            variant="danger"
            icon={<Trash2 className="size-3.5" />}
            onClick={async () => {
              if (!confirm(`Delete suite "${suite.name}" and all of its runs? This cannot be undone.`)) return;
              await api.deleteSuite(suite.id);
              go({ name: 'suites' });
            }}
          >
            Delete
          </Button>
          <Button variant="primary" icon={<Play className="size-3.5" />} onClick={() => setRunOpen(true)}>
            Run eval
          </Button>
          </>
        }
      />

      <Tabs
        value={t}
        onChange={setTab}
        tabs={[
          { id: 'shadows', label: 'Shadow prompts', count: activeShadows },
          { id: 'prompt', label: 'Canonical prompt' },
          { id: 'cases', label: 'Cases', count: cases.length },
          { id: 'runs', label: 'Runs', count: runs.length },
        ]}
      />

      {t === 'prompt' && <PromptTab suite={suite} onSaved={bundle.reload} />}
      {t === 'cases' && <CasesTab suite={suite} cases={cases} onSaved={bundle.reload} />}
      {t === 'shadows' && <ShadowStudio bundle={bundle.data} reload={bundle.reload} />}
      {t === 'runs' && <RunTable runs={runs} onChange={bundle.reload} emptyAction={<Button variant="primary" onClick={() => setRunOpen(true)}>Run eval</Button>} />}

      <NewRunModal suite={suite} shadows={shadows} open={runOpen} onClose={() => setRunOpen(false)} onShadowsChanged={bundle.reload} />
    </div>
  );
}

// ------------------------------------------------------------------ Prompt tab
function PromptTab({ suite, onSaved }: { suite: Suite; onSaved: () => void }) {
  const { models, toast } = useApp();
  const [s, setS] = useState(suite);
  const [busy, setBusy] = useState(false);
  const [feats, setFeats] = useState<Record<string, number> | null>(null);
  useEffect(() => setS(suite), [suite]);
  useEffect(() => {
    const t = setTimeout(() => api.features(suite.id, s.systemPrompt, s.userTemplate).then((r) => setFeats(r.candidate)).catch(() => {}), 250);
    return () => clearTimeout(t);
  }, [suite.id, s.systemPrompt, s.userTemplate]);
  const dirty = JSON.stringify(s) !== JSON.stringify(suite);
  const vars = useMemo(() => [...new Set([...(s.systemPrompt + s.userTemplate).matchAll(/\{\{\s*([\w.-]+)\s*\}\}/g)].map((m) => m[1]))], [s.systemPrompt, s.userTemplate]);

  const save = async () => {
    setBusy(true);
    try {
      await api.updateSuite(suite.id, s);
      toast('Saved. Existing shadow prompts were derived from the old canonical — regenerate them to pick up changes.', 'info');
      onSaved();
    } catch (e) {
      toast(String(e), 'err');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
      <div className="space-y-4">
        <Field label="System prompt">
          <TextArea rows={9} value={s.systemPrompt} onChange={(e) => setS({ ...s, systemPrompt: e.target.value })} />
        </Field>
        <Field label="User template" hint="{{variables}} are filled from each case">
          <TextArea rows={9} value={s.userTemplate} onChange={(e) => setS({ ...s, userTemplate: e.target.value })} />
        </Field>
        <div className="flex justify-end gap-2">
          {dirty && (
            <Button variant="ghost" onClick={() => setS(suite)}>
              Discard
            </Button>
          )}
          <Button variant="primary" icon={<Save className="size-3.5" />} disabled={!dirty} loading={busy} onClick={save}>
            Save canonical prompt
          </Button>
        </div>
      </div>
      <div className="space-y-4">
        <Card title="Task contract">
          <div className="space-y-3">
            <Field label="Name">
              <Input value={s.name} onChange={(e) => setS({ ...s, name: e.target.value })} />
            </Field>
            <Field label="Description">
              <TextArea className="font-sans text-sm" rows={3} value={s.description} onChange={(e) => setS({ ...s, description: e.target.value })} />
            </Field>
            <Field label="Reference model" hint="agreement anchor">
              <Select value={s.referenceModelId} onChange={(e) => setS({ ...s, referenceModelId: e.target.value })}>
                {models.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label} {m.provider === 'simulated' ? '(sim)' : `· ${m.provider}`}
                  </option>
                ))}
              </Select>
            </Field>
            {s.taskType === 'classification' && (
              <Field label="Allowed labels">
                <Input value={s.labels.join(', ')} onChange={(e) => setS({ ...s, labels: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) })} />
              </Field>
            )}
            {s.taskType === 'extraction' && (
              <Field label="JSON fields">
                <Input value={s.fields.join(', ')} onChange={(e) => setS({ ...s, fields: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) })} />
              </Field>
            )}
            {s.taskType === 'freeform' && (
              <Field label="Pass threshold" hint="ROUGE-L F1">
                <Input type="number" step={0.05} min={0} max={1} value={s.passThreshold} onChange={(e) => setS({ ...s, passThreshold: +e.target.value })} />
              </Field>
            )}
          </div>
        </Card>
        <Card title="Variables">
          <div className="flex flex-wrap gap-1.5">
            {vars.length ? vars.map((v) => <code key={v} className="rounded bg-surface-2 px-1.5 py-0.5 text-xs tok-var">{`{{${v}}}`}</code>) : <span className="text-xs text-bad">No variables — every case would get the same prompt.</span>}
          </div>
        </Card>
        <Card title="Detected prompt features" subtitle="What the rewriter and simulator see in this prompt">
          <div className="space-y-1.5">
            {feats &&
              Object.entries(feats).map(([k, v]) => (
                <div key={k} className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-muted">{FEATURE_LABELS[k] ?? k}</span>
                  <div className="h-1.5 w-24 overflow-hidden rounded-full bg-line">
                    <div className="h-full bg-fg" style={{ width: `${v * 100}%` }} />
                  </div>
                </div>
              ))}
          </div>
        </Card>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ Cases tab
function CasesTab({ suite, cases, onSaved }: { suite: Suite; cases: Case[]; onSaved: () => void }) {
  const { toast } = useApp();
  const [rows, setRows] = useState(cases);
  const [q, setQ] = useState('');
  const [importOpen, setImportOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => setRows(cases), [cases]);
  const varNames = useMemo(() => {
    const fromT = [...new Set([...(suite.systemPrompt + suite.userTemplate).matchAll(/\{\{\s*([\w.-]+)\s*\}\}/g)].map((m) => m[1]))];
    return fromT.length ? fromT : Object.keys(rows[0]?.vars ?? { input: '' });
  }, [suite, rows]);
  const dirty = JSON.stringify(rows) !== JSON.stringify(cases);
  const filtered = rows.map((r, i) => ({ r, i })).filter(({ r }) => !q || JSON.stringify(r).toLowerCase().includes(q.toLowerCase()));

  const update = (i: number, patch: Partial<Case>) => setRows((rs) => rs.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  const save = async () => {
    setBusy(true);
    try {
      await api.saveCases(suite.id, rows.map(({ vars, expected, tags, isExample }) => ({ vars, expected: expected || null, tags, isExample })));
      toast('Cases saved');
      onSaved();
    } catch (e) {
      toast(String(e), 'err');
    } finally {
      setBusy(false);
    }
  };
  const exportJsonl = () => {
    const text = rows.map(({ vars, expected, tags, isExample }) => JSON.stringify({ vars, expected, tags, isExample })).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'application/jsonl' }));
    a.download = `${suite.id}-cases.jsonl`;
    a.click();
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Input placeholder="Filter cases…" value={q} onChange={(e) => setQ(e.target.value)} className="w-64" />
          <span className="text-xs text-faint">
            {rows.filter((r) => r.isExample).length} examples (used for few-shot, excluded from scoring) · {rows.filter((r) => !r.isExample).length} eval cases
          </span>
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant="ghost" icon={<Download className="size-3.5" />} onClick={exportJsonl}>
            Export JSONL
          </Button>
          <Button size="sm" icon={<Upload className="size-3.5" />} onClick={() => setImportOpen(true)}>
            Import
          </Button>
          <Button size="sm" icon={<Plus className="size-3.5" />} onClick={() => setRows((r) => [...r, { id: `new-${Date.now()}`, suiteId: suite.id, idx: r.length, vars: Object.fromEntries(varNames.map((v) => [v, ''])), expected: '', tags: [], isExample: false }])}>
            Add case
          </Button>
          <Button size="sm" variant="primary" icon={<Save className="size-3.5" />} disabled={!dirty} loading={busy} onClick={save}>
            Save
          </Button>
        </div>
      </div>
      {!rows.length ? (
        <Empty title="No cases yet" action={<Button onClick={() => setImportOpen(true)}>Import CSV / JSONL</Button>}>
          Each case fills the template variables ({varNames.map((v) => `{{${v}}}`).join(', ')}) and optionally carries the expected output.
        </Empty>
      ) : (
        <div className="overflow-hidden border border-line bg-surface">
          <table className="w-full text-sm">
            <thead className="border-b border-line bg-surface-2 text-left eyebrow">
              <tr>
                <th className="w-12 px-3 py-2 font-medium">#</th>
                {varNames.map((v) => (
                  <th key={v} className="px-3 py-2 font-medium">
                    <span className="tok-var normal-case">{`{{${v}}}`}</span>
                  </th>
                ))}
                <th className="w-[28%] px-3 py-2 font-medium">Expected</th>
                <th className="w-20 px-3 py-2 font-medium" title="Few-shot example (excluded from scoring)">
                  Example
                </th>
                <th className="w-10" />
              </tr>
            </thead>
            <tbody>
              {filtered.map(({ r, i }) => (
                <tr key={r.id} className={cx('border-b border-line align-top last:border-b-0', r.isExample && 'bg-solar-soft/35')}>
                  <td className="px-3 py-2 text-xs text-faint num">{i + 1}</td>
                  {varNames.map((v) => (
                    <td key={v} className="px-2 py-1.5">
                      <textarea
                        value={r.vars[v] ?? ''}
                        onChange={(e) => update(i, { vars: { ...r.vars, [v]: e.target.value } })}
                        rows={Math.min(6, Math.max(1, Math.ceil((r.vars[v]?.length ?? 0) / 70), (r.vars[v]?.split('\n').length ?? 1)))}
                        className="w-full resize-y rounded-[4px] border border-transparent bg-transparent px-1.5 py-1 text-[13px] leading-snug hover:border-line focus:border-fg focus:bg-bg"
                      />
                    </td>
                  ))}
                  <td className="px-2 py-1.5">
                    {suite.taskType === 'classification' ? (
                      <select value={r.expected ?? ''} onChange={(e) => update(i, { expected: e.target.value })} className="w-full rounded-[4px] border border-transparent bg-transparent px-1 py-1 text-[13px] hover:border-line focus:border-fg">
                        <option value="">—</option>
                        {suite.labels.map((l) => (
                          <option key={l} value={l}>
                            {l}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <textarea
                        value={r.expected ?? ''}
                        onChange={(e) => update(i, { expected: e.target.value })}
                        rows={Math.min(5, Math.max(1, Math.ceil((r.expected?.length ?? 0) / 60)))}
                        className="w-full resize-y rounded-[4px] border border-transparent bg-transparent px-1.5 py-1 font-mono text-[12px] leading-snug hover:border-line focus:border-fg focus:bg-bg"
                      />
                    )}
                  </td>
                  <td className="px-3 py-2.5">
                    <Checkbox checked={r.isExample} onChange={(v) => update(i, { isExample: v })} />
                  </td>
                  <td className="px-2 py-2">
                    <button onClick={() => setRows((rs) => rs.filter((_, k) => k !== i))} className="rounded p-1 text-faint hover:bg-bad/10 hover:text-bad" aria-label="Delete case">
                      <Trash2 className="size-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <ImportModal suite={suite} open={importOpen} onClose={() => setImportOpen(false)} onDone={onSaved} />
    </div>
  );
}

function ImportModal({ suite, open, onClose, onDone }: { suite: Suite; open: boolean; onClose: () => void; onDone: () => void }) {
  const { toast } = useApp();
  const [format, setFormat] = useState<'csv' | 'jsonl' | 'json'>('csv');
  const [mode, setMode] = useState<'append' | 'replace'>('append');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const sampleVar = [...suite.userTemplate.matchAll(/\{\{\s*([\w.-]+)\s*\}\}/g)][0]?.[1] ?? 'text';
  const placeholder =
    format === 'csv'
      ? `${sampleVar},expected,is_example\n"First input",label_a,false\n"Second input",label_b,false`
      : format === 'jsonl'
        ? `{"${sampleVar}": "First input", "expected": "label_a"}\n{"vars": {"${sampleVar}": "Second input"}, "expected": "label_b", "isExample": true}`
        : `[{"${sampleVar}": "First input", "expected": "label_a"}]`;
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Import cases"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            loading={busy}
            disabled={!text.trim()}
            onClick={async () => {
              setBusy(true);
              try {
                const r = await api.importCases(suite.id, format, text, mode);
                toast(`Imported ${r.imported} cases (${r.total} total)`);
                setText('');
                onClose();
                onDone();
              } catch (e) {
                toast(e instanceof Error ? e.message : String(e), 'err');
              } finally {
                setBusy(false);
              }
            }}
          >
            Import
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <Segmented options={[{ id: 'csv', label: 'CSV' }, { id: 'jsonl', label: 'JSONL' }, { id: 'json', label: 'JSON array' }]} value={format} onChange={setFormat} />
          <Segmented options={[{ id: 'append', label: 'Append' }, { id: 'replace', label: 'Replace all' }]} value={mode} onChange={setMode} />
        </div>
        <p className="text-xs text-muted">
          Columns/keys named <code>expected</code>, <code>label</code>, <code>answer</code> or <code>output</code> become the expected value; <code>is_example</code> and <code>tags</code> are recognized; everything else becomes a template variable.
        </p>
        <div className="flex items-center gap-2">
          <label className="link cursor-pointer text-xs">
            Load a file…
            <input
              type="file"
              accept=".csv,.jsonl,.json,.txt"
              className="hidden"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                setText(await f.text());
                if (f.name.endsWith('.jsonl')) setFormat('jsonl');
                else if (f.name.endsWith('.json')) setFormat('json');
                else if (f.name.endsWith('.csv')) setFormat('csv');
              }}
            />
          </label>
        </div>
        <TextArea rows={12} value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder} />
      </div>
    </Modal>
  );
}

export type { SuiteBundle };
export { PromptView };
