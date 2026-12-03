import type { Family, ModelConfig, Provider, SimProfile } from '../shared/types.ts';
import { Models } from './db.ts';
import { listProviderModels } from './providers/index.ts';

// Reference list prices, USD per 1M tokens, keyed by vendor-neutral model name (see
// modelKey). Used to price simulated stand-ins and to fill in prices when a router's
// model listing does not publish them. Edit any model on the Models page to override.
export const REFERENCE_PRICES: Record<string, { input: number; output: number; family: Family; label: string }> = {
  'claude-opus-5-5': { input: 4, output: 20, family: 'anthropic', label: 'Claude Opus 5.5' },
  'claude-sonnet-5-5': { input: 2, output: 10, family: 'anthropic', label: 'Claude Sonnet 5.5' },
  'claude-haiku-5-5': { input: 0.1, output: 0.5, family: 'anthropic', label: 'Claude Haiku 5.5' },
  'gpt-6.2-sol': { input: 2, output: 10, family: 'openai', label: 'GPT-6.2 Sol' },
  'gpt-6-luna': { input: 0.1, output: 0.5, family: 'openai', label: 'GPT-6 Luna' },
  'gemini-4-hydrogen': { input: 1.5, output: 7.5, family: 'google', label: 'Gemini 4 Hydrogen' },
  'deepseek-v4.1-flash': { input: 0.051, output: 0.48, family: 'deepseek', label: 'DeepSeek V4.1 Flash' },
  'mistral-large-4': { input: 0.7, output: 2.1, family: 'mistral', label: 'Mistral Large 4' },
  'llama-4-scout': { input: 0.1, output: 0.3, family: 'meta', label: 'Llama 4 Scout' },
};

/**
 * Vendor-neutral key for a model id, so the same model matches across routers that name it
 * differently: "openai/gpt-6.2-sol", "gpt-6.2-sol-2026-11-01", "anthropic/claude-sonnet-5.5"
 * and "claude-sonnet-5-5" reduce to "gpt-6-2-sol" / "claude-sonnet-5-5".
 */
export function modelKey(id: string): string {
  let k = id.trim().toLowerCase();
  k = k.slice(k.lastIndexOf('/') + 1); // vendor/model → model
  k = k.replace(/^(anthropic|openai|google|meta|mistral|mistralai|deepseek|cohere|amazon|qwen|x-ai)\./, ''); // vendor.model (Bedrock style)
  k = k.replace(/:.*$/, ''); // :free, :latest, :0 variants and tags
  k = k.replace(/(-v\d+)?-(\d{8}|\d{4}-\d{2}-\d{2}|latest|preview)$/, ''); // date / channel suffixes
  k = k.replace(/(\d)\.(?=\d)/g, '$1-'); // 5.5 → 5-5
  return k;
}

const REF_BY_KEY = new Map(Object.entries(REFERENCE_PRICES).map(([k, v]) => [modelKey(k), v]));

/** Reference price for a model id: exact key match, else the longest key it extends ("mistral-large-4-0" → "mistral-large-4"). */
export function lookupReference(id: string) {
  const k = modelKey(id);
  const exact = REF_BY_KEY.get(k);
  if (exact) return exact;
  let best: { len: number; v: (typeof REFERENCE_PRICES)[string] } | null = null;
  for (const [rk, v] of REF_BY_KEY) if (k.startsWith(`${rk}-`) && (!best || rk.length > best.len)) best = { len: rk.length, v };
  return best?.v ?? null;
}

const ref = (k: string) => REFERENCE_PRICES[k];

const CLAUDE_PREFS: SimProfile['prefs'] = {
  xml_tags: 0.9,
  system_instructions: 0.4,
  output_contract: 0.5,
  label_enum: 0.4,
  json_skeleton: 0.5,
  markdown_headers: -0.15,
  few_shot: 0.15,
  brevity: 0.1,
  answer_line: -0.2,
};
const GPT_PREFS: SimProfile['prefs'] = {
  markdown_headers: 0.7,
  system_instructions: 0.6,
  json_skeleton: 0.6,
  output_contract: 0.45,
  xml_tags: 0.1,
  few_shot: 0.2,
  label_enum: 0.3,
};
const GEMINI_PREFS: SimProfile['prefs'] = {
  instruction_recency: 0.85,
  markdown_headers: 0.4,
  output_contract: 0.65,
  few_shot: 0.3,
  system_instructions: 0.15,
  json_skeleton: 0.3,
  label_enum: 0.2,
};
const LLAMA_PREFS: SimProfile['prefs'] = {
  few_shot: 0.9,
  output_contract: 0.8,
  label_enum: 0.6,
  brevity: 0.5,
  system_instructions: 0.3,
  answer_line: 0.3,
  xml_tags: -0.35,
  instruction_recency: 0.45,
  json_skeleton: 0.5,
};
const DEEPSEEK_PREFS: SimProfile['prefs'] = {
  output_contract: 0.7,
  json_skeleton: 0.6,
  few_shot: 0.5,
  markdown_headers: 0.3,
  instruction_recency: 0.35,
  label_enum: 0.35,
};
const MISTRAL_PREFS: SimProfile['prefs'] = {
  system_instructions: 0.5,
  output_contract: 0.6,
  markdown_headers: 0.35,
  few_shot: 0.45,
  label_enum: 0.3,
  json_skeleton: 0.4,
};

type Seed = Omit<ModelConfig, 'enabled' | 'params'> & { enabled?: boolean; params?: ModelConfig['params'] };

/** Simulated stand-in, priced like the real model it imitates. */
const sim = (key: string, profile: SimProfile, notes?: string): Seed => {
  const r = ref(key);
  return {
    id: `sim:${key}`,
    label: r.label,
    provider: 'simulated',
    modelId: key,
    family: r.family,
    inputPrice: r.input,
    outputPrice: r.output,
    contextWindow: 1_000_000,
    sim: profile,
    notes: notes ?? `Simulated stand-in priced like ${r.label}. Not real model output.`,
  };
};

/** Real model on a direct provider, priced from the reference table. */
const real = (provider: Provider, modelId: string, extra: Partial<Seed> = {}): Seed => {
  const r = lookupReference(modelId)!;
  return { id: `${provider}:${modelId}`, label: r.label, provider, modelId, family: r.family, inputPrice: r.input, outputPrice: r.output, ...extra };
};

export const DEFAULT_MODELS: Seed[] = [
  // ---- simulated (demo mode; no keys needed) ----
  sim('gpt-6.2-sol', { skill: 0.97, prefs: GPT_PREFS, chattiness: 0.12, ttftMs: 620, tps: 85, reasoningTokens: 60 }),
  sim('claude-sonnet-5-5', { skill: 0.97, prefs: CLAUDE_PREFS, chattiness: 0.35, ttftMs: 560, tps: 95, reasoningTokens: 40 }),
  sim('gemini-4-hydrogen', { skill: 0.95, prefs: GEMINI_PREFS, chattiness: 0.55, ttftMs: 480, tps: 140, reasoningTokens: 80 }),
  sim('claude-haiku-5-5', { skill: 0.9, prefs: CLAUDE_PREFS, chattiness: 0.4, ttftMs: 300, tps: 180, reasoningTokens: 20 }),
  sim('gpt-6-luna', { skill: 0.88, prefs: GPT_PREFS, chattiness: 0.3, ttftMs: 280, tps: 200, reasoningTokens: 30 }),
  sim('deepseek-v4.1-flash', { skill: 0.89, prefs: DEEPSEEK_PREFS, chattiness: 0.45, ttftMs: 700, tps: 70, reasoningTokens: 220 }),
  sim('mistral-large-4', { skill: 0.9, prefs: MISTRAL_PREFS, chattiness: 0.4, ttftMs: 380, tps: 120 }),
  sim('llama-4-scout', { skill: 0.85, prefs: LLAMA_PREFS, chattiness: 0.7, ttftMs: 250, tps: 260 }),

  // ---- real, direct providers. Models behind your router come from "Import models". ----
  real('anthropic', 'claude-opus-5-5', { contextWindow: 1_000_000, params: { effort: 'low', maxTokens: 4096 }, notes: 'Thinking is always on; effort controls depth (default here: low).' }),
  real('anthropic', 'claude-sonnet-5-5', { contextWindow: 1_000_000, params: { effort: 'low', maxTokens: 4096 } }),
  real('anthropic', 'claude-haiku-5-5', { contextWindow: 1_000_000, params: { effort: 'low', maxTokens: 4096 } }),
  real('openai', 'gpt-6.2-sol'),
  real('openai', 'gpt-6-luna'),
  real('google', 'gemini-4-hydrogen'),

  // ---- local ----
  { id: 'ollama:llama3.2', label: 'Llama 3.2 (local)', provider: 'ollama', modelId: 'llama3.2', family: 'meta', inputPrice: 0, outputPrice: 0, enabled: false, notes: 'Requires `ollama pull llama3.2`.' },
];

export function seedModels() {
  DEFAULT_MODELS.forEach((m, i) => {
    if (Models.get(m.id)) return;
    Models.upsert({ ...m, enabled: m.enabled ?? true, params: m.params ?? {} } as ModelConfig, i);
  });
}

export function inferFamily(id: string): Family {
  const lower = id.toLowerCase();
  const p = lower.split('/')[0];
  const k = modelKey(id);
  if (p.includes('anthropic') || k.includes('claude')) return 'anthropic';
  if (p.includes('openai') || /^(gpt|o\d|chatgpt)/.test(k)) return 'openai';
  if (p.includes('google') || k.includes('gemini') || k.includes('gemma')) return 'google';
  if (p.includes('meta') || k.includes('llama')) return 'meta';
  if (p.includes('mistral') || /^(mistral|mixtral|codestral|ministral|magistral)/.test(k)) return 'mistral';
  if (p.includes('deepseek') || k.includes('deepseek')) return 'deepseek';
  if (p.includes('qwen') || k.includes('qwen')) return 'qwen';
  if (p.includes('x-ai') || p === 'xai' || k.includes('grok')) return 'xai';
  return 'generic';
}

export interface ImportResult {
  provider: Provider;
  total: number;
  added: number;
  updated: number;
  /** priced from the endpoint's own listing */
  pricedByEndpoint: number;
  /** priced from the reference table */
  pricedByReference: number;
  /** no price known; set it before trusting cost numbers */
  unpriced: number;
}

/**
 * Import a provider's model listing (any OpenAI-compatible router or provider). New models
 * are added disabled; existing ones get refreshed prices only when the endpoint publishes
 * them, so prices you entered by hand are kept.
 */
export async function importModels(provider: Provider): Promise<ImportResult> {
  const listed = await listProviderModels(provider);
  const r: ImportResult = { provider, total: listed.length, added: 0, updated: 0, pricedByEndpoint: 0, pricedByReference: 0, unpriced: 0 };
  for (const m of listed) {
    const id = `${provider}:${m.id}`;
    const fromEndpoint = m.inputPrice !== undefined && m.outputPrice !== undefined;
    const refP = fromEndpoint ? null : lookupReference(m.id);
    if (fromEndpoint) r.pricedByEndpoint++;
    else if (refP) r.pricedByReference++;
    else r.unpriced++;
    const cur = Models.get(id);
    if (cur) {
      if (fromEndpoint) {
        Models.upsert({ ...cur, inputPrice: m.inputPrice!, outputPrice: m.outputPrice!, contextWindow: m.contextWindow ?? cur.contextWindow });
        r.updated++;
      }
      continue;
    }
    Models.upsert(
      {
        id,
        label: m.name || refP?.label || m.id,
        provider,
        modelId: m.id,
        family: refP?.family ?? inferFamily(m.id),
        inputPrice: fromEndpoint ? m.inputPrice! : (refP?.input ?? 0),
        outputPrice: fromEndpoint ? m.outputPrice! : (refP?.output ?? 0),
        contextWindow: m.contextWindow,
        enabled: false,
        params: {},
        notes: fromEndpoint ? undefined : refP ? 'Price from the reference table; your router may charge differently.' : 'Price unknown: set it before trusting cost numbers.',
      },
      1000,
    );
    r.added++;
  }
  return r;
}
