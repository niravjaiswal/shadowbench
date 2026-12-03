export const pct = (x: number | null | undefined, digits = 0) => (x === null || x === undefined || Number.isNaN(x) ? '—' : `${(x * 100).toFixed(digits)}%`);

export const pts = (x: number | null | undefined, digits = 1) =>
  x === null || x === undefined || Number.isNaN(x) ? '—' : `${x > 0 ? '+' : x < 0 ? '−' : '±'}${Math.abs(x * 100).toFixed(digits)}pt`;

export function usd(x: number | null | undefined, opts: { compact?: boolean } = {}) {
  if (x === null || x === undefined || Number.isNaN(x)) return '—';
  const a = Math.abs(x);
  if (a === 0) return '$0';
  if (opts.compact && a >= 1000) return `$${(x / 1000).toFixed(1)}K`;
  if (a >= 100) return `$${x.toFixed(0)}`;
  if (a >= 1) return `$${x.toFixed(2)}`;
  if (a >= 0.01) return `$${x.toFixed(3)}`;
  return `$${x.toPrecision(2)}`;
}

export const signedUsd = (x: number | null | undefined) => (x === null || x === undefined ? '—' : `${x > 0 ? '+' : x < 0 ? '−' : ''}${usd(Math.abs(x))}`);

export function ms(x: number | null | undefined) {
  if (x === null || x === undefined || Number.isNaN(x)) return '—';
  if (x >= 10_000) return `${(x / 1000).toFixed(1)}s`;
  if (x >= 1000) return `${(x / 1000).toFixed(2)}s`;
  return `${Math.round(x)}ms`;
}

export const signedPct = (x: number | null | undefined, digits = 0) =>
  x === null || x === undefined || Number.isNaN(x) ? '—' : `${x > 0 ? '+' : x < 0 ? '−' : '±'}${Math.abs(x * 100).toFixed(digits)}%`;

export const num = (x: number | null | undefined, digits = 0) =>
  x === null || x === undefined ? '—' : x.toLocaleString('en-US', { maximumFractionDigits: digits, minimumFractionDigits: digits });

export function compact(x: number) {
  if (x >= 1e6) return `${(x / 1e6).toFixed(1)}M`;
  if (x >= 1e4) return `${(x / 1e3).toFixed(0)}K`;
  if (x >= 1e3) return `${(x / 1e3).toFixed(1)}K`;
  return `${Math.round(x)}`;
}

export function ago(iso: string | null | undefined) {
  if (!iso) return '';
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export const pval = (p: number | null | undefined) => (p === null || p === undefined ? '—' : p < 0.001 ? '<0.001' : p.toFixed(p < 0.1 ? 3 : 2));

export const cx = (...xs: (string | false | null | undefined)[]) => xs.filter(Boolean).join(' ');

export const PROVIDER_LABEL: Record<string, string> = {
  simulated: 'Simulated',
  anthropic: 'Anthropic',
  openai: 'OpenAI',
  google: 'Google',
  groq: 'Groq',
  together: 'Together',
  ollama: 'Ollama',
  gateway: 'Gateway',
};

export const FAMILY_LABEL: Record<string, string> = {
  anthropic: 'Claude',
  openai: 'GPT',
  google: 'Gemini',
  meta: 'Llama',
  mistral: 'Mistral',
  deepseek: 'DeepSeek',
  qwen: 'Qwen',
  xai: 'Grok',
  generic: 'Generic',
};

export const FEATURE_LABELS: Record<string, string> = {
  xml_tags: 'XML tags',
  markdown_headers: 'Markdown headers',
  few_shot: 'Few-shot',
  output_contract: 'Output contract',
  label_enum: 'Label list',
  json_skeleton: 'JSON skeleton',
  instruction_recency: 'Instruction after input',
  system_instructions: 'System instructions',
  brevity: 'Brevity',
  answer_line: 'Answer line',
};
