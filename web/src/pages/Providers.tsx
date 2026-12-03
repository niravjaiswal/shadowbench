import { useState } from 'react';
import { CheckCircle2, CircleDashed, CloudDownload, Database, Trash } from 'lucide-react';
import { api } from '../api';
import { useApp } from '../lib/hooks';
import { cx } from '../lib/format';
import { Badge, Button, Card, PageHeader, Terminal } from '../components/ui';

// Examples only: each router documents its own URL and auth. Any OpenAI-compatible
// endpoint works the same way.
const GATEWAY_EXAMPLES: { name: string; url: string; note?: string }[] = [
  { name: 'OpenRouter', url: 'https://openrouter.ai/api/v1' },
  { name: 'LiteLLM proxy', url: 'http://localhost:4000', note: 'self-hosted; key optional' },
  { name: 'Vercel AI Gateway', url: 'https://ai-gateway.vercel.sh/v1' },
  { name: 'Portkey', url: 'https://api.portkey.ai/v1', note: 'Portkey keys go in GATEWAY_HEADERS' },
  { name: 'Cloudflare AI Gateway', url: 'https://gateway.ai.cloudflare.com/v1/<account>/<gateway>/compat' },
];

export default function Providers() {
  const { health, toast, reloadModels } = useApp();
  const [clearing, setClearing] = useState(false);
  const [importing, setImporting] = useState<string | null>(null);
  const providers = [...(health?.providers ?? [])].sort((a, b) => Number(b.provider === 'gateway') - Number(a.provider === 'gateway'));

  const importFrom = async (provider: string, label: string) => {
    setImporting(provider);
    try {
      const r = await api.importModels(provider);
      toast(`${label}: ${r.added} added, ${r.updated} updated of ${r.total}${r.unpriced ? ` · ${r.unpriced} without a known price` : ''}`);
      await reloadModels();
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), 'err');
    } finally {
      setImporting(null);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Workspace / Providers"
        title="Providers"
        subtitle={
          <>
            ShadowBench works with whatever router you use. Settings are read from environment variables (or a <code>.env</code> file next to <code>package.json</code>) when the server starts. Keys stay on the server and are never
            shown in the UI.
          </>
        }
      />
      <div className="grid border-t border-l border-line md:grid-cols-2 xl:grid-cols-3">
        {providers.map((p, i) => (
          <div key={p.provider} className={cx('flex flex-col border-r border-b border-line p-5', p.provider === 'gateway' ? 'bg-surface-2' : 'bg-surface')}>
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-2.5 text-[17px] tracking-[-0.01em]">
                <span className="font-mono text-[10.5px] text-faint num">{String(i + 1).padStart(2, '0')}</span>
                {p.label}
                {p.provider === 'gateway' && <Badge tone="solar">your router</Badge>}
              </span>
              {p.configured ? (
                <Badge tone="good">
                  <CheckCircle2 className="size-3" /> ready
                </Badge>
              ) : (
                <Badge>
                  <CircleDashed className="size-3" /> not configured
                </Badge>
              )}
            </div>
            <p className="mt-2 flex-1 text-[12.5px] leading-relaxed text-muted">{p.note}</p>
            <div className="mt-2.5 flex items-center justify-between gap-2 text-xs">
              {p.envVar ? <code className="border border-line bg-surface px-1.5 py-0.5 font-mono text-[11px]">{p.envVar}</code> : <span />}
              {p.importable && p.configured && (
                <Button size="sm" variant="ghost" icon={<CloudDownload className="size-3.5" />} loading={importing === p.provider} onClick={() => importFrom(p.provider, p.label)}>
                  Import models
                </Button>
              )}
            </div>
          </div>
        ))}
      </div>
      <Card framed eyebrow="Gateway" title="Connect your router" subtitle="One generic slot for any OpenAI-compatible router, gateway or proxy. Requests carry no fallback model lists, so every call hits exactly the model you selected.">
        <div className="grid gap-5 lg:grid-cols-2">
          <Terminal title=".env">
            <pre className="overflow-x-auto px-3.5 py-3 text-[12px] leading-relaxed">{`# .env
GATEWAY_BASE_URL=https://your-router.example/v1
# optional for self-hosted proxies
GATEWAY_API_KEY=...
# optional display name
GATEWAY_NAME=MyRouter
# optional extra headers, as JSON
GATEWAY_HEADERS={"x-team":"evals"}`}</pre>
          </Terminal>
          <div>
            <div className="mb-2 eyebrow">Examples · check your router's docs for the exact URL and auth</div>
            <table className="w-full text-xs">
              <tbody>
                {GATEWAY_EXAMPLES.map((g) => (
                  <tr key={g.name} className="border-t border-line first:border-t-0">
                    <td className="py-2 pr-3">{g.name}</td>
                    <td className="py-2">
                      <code className="font-mono break-all text-muted">{g.url}</code>
                      {g.note && <div className="text-faint">{g.note}</div>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </Card>
      <Card eyebrow="Setup" title="Four steps">
        <ol className="setup-steps space-y-0 text-[13px] text-muted">
          <li>
            Copy <code className="text-fg">.env.example</code> to <code className="text-fg">.env</code>. Set <b className="text-fg">GATEWAY_BASE_URL</b> to your router, and/or add direct provider keys.
          </li>
          <li>Restart the server (<code className="text-fg">npm run dev</code>).</li>
          <li>On the Models page, use “Import models” to pull your router's model list, then enable the models you want to compare.</li>
          <li>Set a suite's reference model to the model its prompt was tuned on, generate shadow prompts (heuristic, LLM rewrite or shadow search), and run.</li>
        </ol>
      </Card>
      <Card eyebrow="Cache" title="Response cache" subtitle="Identical calls (same model, params and fully rendered prompt) are served from a local cache so reruns cost nothing. Clear it to force fresh samples.">
        <div className="flex items-center gap-3">
          <Database className="size-4 text-muted" />
          <span className="text-sm text-muted">SQLite at data/shadowbench.db</span>
          <Button
            size="sm"
            variant="danger"
            icon={<Trash className="size-3.5" />}
            loading={clearing}
            onClick={async () => {
              if (!confirm('Clear all cached model responses? Future runs will call providers again (and cost money for live models).')) return;
              setClearing(true);
              await api.clearCache();
              setClearing(false);
              toast('Cache cleared');
            }}
          >
            Clear cache
          </Button>
        </div>
      </Card>
    </div>
  );
}
