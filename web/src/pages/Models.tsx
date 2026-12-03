import { useMemo, useState } from 'react';
import { CloudDownload, Plus, Trash2 } from 'lucide-react';
import type { Family, ModelConfig, Provider } from '../../../shared/types';
import { api } from '../api';
import { useApp, useProviderLabel } from '../lib/hooks';
import { cx, FAMILY_LABEL, FEATURE_LABELS, usd } from '../lib/format';
import { Badge, Button, Field, Input, Modal, PageHeader, Segmented, Select, SimBadge, Toggle, Tooltip } from '../components/ui';
import { href } from '../lib/router';

export default function Models() {
  const { models, reloadModels, toast, health } = useApp();
  const [q, setQ] = useState('');
  const [prov, setProv] = useState<'all' | 'enabled' | Provider>('enabled');
  const [importOpen, setImportOpen] = useState(false);
  const [edit, setEdit] = useState<ModelConfig | 'new' | null>(null);
  const providerLabel = useProviderLabel();
  const configured = (p: string) => p === 'simulated' || !!health?.providers.find((x) => x.provider === p)?.configured;

  const list = useMemo(
    () =>
      models.filter((m) => (prov === 'all' ? true : prov === 'enabled' ? m.enabled : m.provider === prov) && (!q || `${m.label} ${m.modelId} ${m.provider}`.toLowerCase().includes(q.toLowerCase()))),
    [models, prov, q],
  );
  const providers = [...new Set(models.map((m) => m.provider))];

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Workspace / Models"
        title="Models"
        subtitle="Catalog with pricing (USD per 1M tokens). The family decides which rewrite profile a model gets."
        actions={
          <>
            <Tooltip content="Pull the model list from your router or any OpenAI-compatible provider. New models are added disabled.">
              <Button icon={<CloudDownload className="size-4" />} onClick={() => setImportOpen(true)}>
                Import models
              </Button>
            </Tooltip>
            <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setEdit('new')}>
              Add model
            </Button>
          </>
        }
      />
      <div className="flex flex-wrap items-center gap-2">
        <Segmented options={[{ id: 'enabled', label: 'Enabled' }, { id: 'all', label: `All (${models.length})` }, ...providers.map((p) => ({ id: p, label: providerLabel(p) }))]} value={prov} onChange={(v) => setProv(v as typeof prov)} />
        <Input placeholder="Search models…" value={q} onChange={(e) => setQ(e.target.value)} className="ml-auto w-64" />
      </div>
      <div className="overflow-hidden border border-line bg-surface">
        <table className="w-full text-sm">
          <thead className="border-b border-line bg-surface-2 text-left eyebrow">
            <tr>
              <th className="px-4 py-2 font-medium">Model</th>
              <th className="px-3 py-2 font-medium">Provider</th>
              <th className="px-3 py-2 font-medium">Family</th>
              <th className="px-3 py-2 text-right font-medium">Input $/M</th>
              <th className="px-3 py-2 text-right font-medium">Output $/M</th>
              <th className="px-3 py-2 font-medium">Params</th>
              <th className="px-3 py-2 font-medium">Enabled</th>
              <th className="w-10" />
            </tr>
          </thead>
          <tbody>
            {list.slice(0, 300).map((m) => (
              <tr key={m.id} className="border-b border-line last:border-b-0 hover:bg-surface-2/40">
                <td className="px-4 py-2.5">
                  <button onClick={() => setEdit(m)} className="text-left">
                    <div className="flex items-center gap-2 font-medium">
                      {m.label} {m.provider === 'simulated' && <SimBadge />}
                    </div>
                    <code className="text-[11px] text-faint">{m.modelId}</code>
                  </button>
                </td>
                <td className="px-3 py-2.5">
                  <span className="flex items-center gap-1.5 text-xs">
                    <span className={cx('size-1.5 rounded-full', configured(m.provider) ? 'bg-good' : 'bg-line-strong')} title={configured(m.provider) ? 'configured' : 'no API key'} />
                    {providerLabel(m.provider)}
                  </span>
                </td>
                <td className="px-3 py-2.5 text-xs text-muted">{FAMILY_LABEL[m.family]}</td>
                <td className="px-3 py-2.5 text-right num">{usd(m.inputPrice)}</td>
                <td className="px-3 py-2.5 text-right num">{usd(m.outputPrice)}</td>
                <td className="px-3 py-2.5">
                  <div className="flex flex-wrap gap-1">
                    {m.params.effort && <Badge>effort {m.params.effort}</Badge>}
                    {m.params.temperature !== undefined && <Badge>temp {m.params.temperature}</Badge>}
                    {m.sim && (
                      <Tooltip
                        content={
                          <div className="space-y-0.5">
                            <div className="font-medium">Simulator profile</div>
                            <div>skill {m.sim.skill} · chattiness {m.sim.chattiness}</div>
                            {Object.entries(m.sim.prefs)
                              .sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0))
                              .map(([k, v]) => (
                                <div key={k} className="flex justify-between gap-4">
                                  <span className="text-muted">{FEATURE_LABELS[k]}</span>
                                  <span className="num">{(v ?? 0) > 0 ? '+' : ''}{v}</span>
                                </div>
                              ))}
                          </div>
                        }
                      >
                        <Badge className="cursor-help">sim profile</Badge>
                      </Tooltip>
                    )}
                  </div>
                </td>
                <td className="px-3 py-2.5">
                  <Toggle
                    checked={m.enabled}
                    onChange={async (v) => {
                      await api.updateModel(m.id, { enabled: v });
                      await reloadModels();
                    }}
                  />
                </td>
                <td className="px-2">
                  <button
                    onClick={async () => {
                      if (!confirm(`Remove ${m.label} from the catalog?`)) return;
                      await api.deleteModel(m.id);
                      await reloadModels();
                    }}
                    className="rounded p-1 text-faint hover:bg-bad/10 hover:text-bad"
                    aria-label="Remove model"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {list.length > 300 && <div className="p-3 text-center text-xs text-faint">Showing 300 of {list.length} — search to narrow.</div>}
      </div>
      <ModelModal model={edit} onClose={() => setEdit(null)} />
      <ImportModal open={importOpen} onClose={() => setImportOpen(false)} />
    </div>
  );
}

const PROVIDERS: Provider[] = ['gateway', 'anthropic', 'openai', 'google', 'groq', 'together', 'ollama'];
const FAMILIES: Family[] = ['anthropic', 'openai', 'google', 'meta', 'mistral', 'deepseek', 'qwen', 'xai', 'generic'];

function ImportModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { health, reloadModels, toast } = useApp();
  const [busy, setBusy] = useState<string | null>(null);
  const importable = health?.providers.filter((p) => p.importable) ?? [];
  const run = async (provider: string, label: string) => {
    setBusy(provider);
    try {
      const r = await api.importModels(provider);
      const priced = r.unpriced ? ` · ${r.unpriced} without a known price` : '';
      toast(`${label}: ${r.added} added, ${r.updated} updated of ${r.total}${priced}`);
      await reloadModels();
      onClose();
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), 'err');
    } finally {
      setBusy(null);
    }
  };
  return (
    <Modal open={open} onClose={onClose} title="Import models">
      <p className="mb-3 text-sm text-muted">
        Reads the provider's <code>GET /models</code> listing. Prices come from the listing when the router publishes them, otherwise from the built-in reference table, otherwise they are left at $0 for you to fill in. Imported models start disabled.
      </p>
      <div className="space-y-1.5">
        {importable.map((p) => (
          <div key={p.provider} className="flex items-center justify-between gap-3 border border-line px-3 py-2">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-sm font-medium">
                {p.label}
                {p.provider === 'gateway' && <Badge tone="solar">your router</Badge>}
              </div>
              <div className="truncate text-xs text-muted">{p.configured ? p.note : `Not configured${p.envVar ? `: set ${p.envVar}` : ''}`}</div>
            </div>
            <Button size="sm" disabled={!p.configured} loading={busy === p.provider} onClick={() => run(p.provider, p.label)}>
              Import
            </Button>
          </div>
        ))}
      </div>
      <p className="mt-3 text-xs text-faint">
        Need another router? Set <code>GATEWAY_BASE_URL</code> (and <code>GATEWAY_API_KEY</code>) — see <a className="link" href={href({ name: 'providers' })} onClick={onClose}>Providers</a>.
      </p>
    </Modal>
  );
}

function ModelModal({ model, onClose }: { model: ModelConfig | 'new' | null; onClose: () => void }) {
  const { reloadModels, toast } = useApp();
  const providerLabel = useProviderLabel();
  const isNew = model === 'new';
  const init: ModelConfig =
    model && model !== 'new'
      ? model
      : { id: '', label: '', provider: 'gateway', modelId: '', family: 'generic', inputPrice: 0, outputPrice: 0, enabled: true, params: {} };
  const [m, setM] = useState<ModelConfig>(init);
  const [key, setKey] = useState('');
  if (model && key !== (isNew ? 'new' : (model as ModelConfig).id)) {
    setKey(isNew ? 'new' : (model as ModelConfig).id);
    setM(init);
  }
  if (!model) return null;
  const save = async () => {
    try {
      if (isNew) await api.createModel({ ...m, id: undefined });
      else await api.updateModel(m.id, m);
      await reloadModels();
      toast('Model saved');
      onClose();
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), 'err');
    }
  };
  return (
    <Modal
      open={!!model}
      onClose={onClose}
      title={isNew ? 'Add model' : `Edit ${m.label}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={save} disabled={!m.label || !m.modelId}>
            Save
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-4">
        <Field label="Display name">
          <Input value={m.label} onChange={(e) => setM({ ...m, label: e.target.value })} />
        </Field>
        <Field label="Provider model id" hint="exact id the API expects">
          <Input value={m.modelId} onChange={(e) => setM({ ...m, modelId: e.target.value })} placeholder="as your router names it" />
        </Field>
        <Field label="Provider">
          <Select value={m.provider} disabled={m.provider === 'simulated'} onChange={(e) => setM({ ...m, provider: e.target.value as Provider })}>
            {m.provider === 'simulated' && <option value="simulated">Simulated</option>}
            {PROVIDERS.map((p) => (
              <option key={p} value={p}>
                {providerLabel(p)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Family" hint="picks the rewrite profile">
          <Select value={m.family} onChange={(e) => setM({ ...m, family: e.target.value as Family })}>
            {FAMILIES.map((f) => (
              <option key={f} value={f}>
                {FAMILY_LABEL[f]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Input price" hint="USD / 1M tokens">
          <Input type="number" step="0.01" min={0} value={m.inputPrice} onChange={(e) => setM({ ...m, inputPrice: +e.target.value })} />
        </Field>
        <Field label="Output price" hint="USD / 1M tokens">
          <Input type="number" step="0.01" min={0} value={m.outputPrice} onChange={(e) => setM({ ...m, outputPrice: +e.target.value })} />
        </Field>
        <Field label="Max output tokens">
          <Input type="number" min={1} value={m.params.maxTokens ?? ''} placeholder="default" onChange={(e) => setM({ ...m, params: { ...m.params, maxTokens: e.target.value ? +e.target.value : undefined } })} />
        </Field>
        <Field label="Effort / reasoning" hint="Claude effort · OpenAI reasoning_effort">
          <Select value={m.params.effort ?? ''} onChange={(e) => setM({ ...m, params: { ...m.params, effort: (e.target.value || undefined) as ModelConfig['params']['effort'] } })}>
            <option value="">model default</option>
            {['low', 'medium', 'high', 'xhigh', 'max'].map((x) => (
              <option key={x} value={x}>
                {x}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Temperature" hint={m.provider === 'anthropic' ? 'not sent to current Claude models' : 'blank = provider default'}>
          <Input type="number" step="0.1" min={0} max={2} value={m.params.temperature ?? ''} disabled={m.provider === 'anthropic'} onChange={(e) => setM({ ...m, params: { ...m.params, temperature: e.target.value === '' ? undefined : +e.target.value } })} />
        </Field>
        <Field label="Base URL override" hint="defaults to the provider's (gateway: GATEWAY_BASE_URL)">
          <Input value={m.params.baseUrl ?? ''} onChange={(e) => setM({ ...m, params: { ...m.params, baseUrl: e.target.value || undefined } })} placeholder="https://…/v1" />
        </Field>
      </div>
      {m.notes && <p className="mt-4 text-xs text-muted">{m.notes}</p>}
    </Modal>
  );
}
