import Anthropic from '@anthropic-ai/sdk';
import OpenAI from 'openai';
import type { Case, ModelConfig, Provider, ProviderStatus, Suite } from '../../shared/types.ts';
import { simulate } from './simulated.ts';
import { gatewayConfig, joinUrl, parseModelList, type ListedModel } from './gateway.ts';

export interface CallInput {
  model: ModelConfig;
  system: string;
  user: string;
  /** context for the simulator (ignored by real providers) */
  ctx?: { suite: Suite; case: Case; sample: number; seed: number; systemTemplate?: string; userTemplate?: string };
  signal?: AbortSignal;
}

export interface CallOutput {
  output: string;
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
  stopReason: string | null;
}

interface OpenAICompat {
  envVar: string | null;
  altEnv?: string[];
  /** read lazily so .env and runtime changes are honored */
  baseURL: () => string;
  note: string;
}

// Every OpenAI-compatible provider. "gateway" is the router-agnostic slot: point it at
// whatever router or proxy you use. Direct providers are listed for convenience.
const COMPAT: Partial<Record<Provider, OpenAICompat>> = {
  gateway: {
    envVar: 'GATEWAY_API_KEY',
    baseURL: () => gatewayConfig().baseURL,
    note: 'Your router or gateway: any OpenAI-compatible endpoint (OpenRouter, LiteLLM, Portkey, Vercel AI Gateway, Cloudflare AI Gateway, a self-hosted proxy, …). Set GATEWAY_BASE_URL.',
  },
  openai: { envVar: 'OPENAI_API_KEY', baseURL: () => 'https://api.openai.com/v1', note: 'OpenAI Chat Completions' },
  google: { envVar: 'GEMINI_API_KEY', altEnv: ['GOOGLE_API_KEY'], baseURL: () => 'https://generativelanguage.googleapis.com/v1beta/openai/', note: "Gemini via Google's OpenAI-compatible endpoint" },
  groq: { envVar: 'GROQ_API_KEY', baseURL: () => 'https://api.groq.com/openai/v1', note: 'Groq (OpenAI-compatible)' },
  together: { envVar: 'TOGETHER_API_KEY', baseURL: () => 'https://api.together.xyz/v1', note: 'Together AI (OpenAI-compatible)' },
  ollama: { envVar: null, baseURL: () => process.env.OLLAMA_BASE_URL || 'http://localhost:11434/v1', note: 'Local models via Ollama, no key needed' },
};

/** Providers whose `GET /models` listing can be imported into the catalog. */
export const IMPORTABLE: Provider[] = Object.keys(COMPAT) as Provider[];

const keyFor = (p: Provider): string | undefined => {
  if (p === 'anthropic') return process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN || undefined;
  if (p === 'gateway') {
    const g = gatewayConfig();
    // Many self-hosted gateways run without auth; a base URL alone is enough.
    return g.baseURL ? (g.apiKey ?? 'none') : undefined;
  }
  const c = COMPAT[p];
  if (!c) return undefined;
  if (!c.envVar) return 'ollama';
  return process.env[c.envVar] || c.altEnv?.map((e) => process.env[e]).find(Boolean) || undefined;
};

let ollamaUp: boolean | null = null;
async function probeOllama(): Promise<boolean> {
  try {
    const base = COMPAT.ollama!.baseURL().replace(/\/v1\/?$/, '');
    const r = await fetch(`${base}/api/tags`, { signal: AbortSignal.timeout(600) });
    ollamaUp = r.ok;
  } catch {
    ollamaUp = false;
  }
  return ollamaUp;
}

export async function providerStatuses(): Promise<ProviderStatus[]> {
  const out: ProviderStatus[] = [
    { provider: 'simulated', label: 'Simulated', configured: true, envVar: null, importable: false, note: 'Built-in simulator. Deterministic, free, clearly labeled. For demos and pipeline testing, not real model behavior.' },
    { provider: 'anthropic', label: 'Anthropic', configured: !!keyFor('anthropic'), envVar: 'ANTHROPIC_API_KEY', importable: false, note: 'Claude via the official Anthropic SDK' },
  ];
  for (const [p, c] of Object.entries(COMPAT) as [Provider, OpenAICompat][]) {
    const configured = p === 'ollama' ? await probeOllama() : !!keyFor(p);
    let note = c.note;
    let label = PROVIDER_NAMES[p] ?? p;
    if (p === 'gateway') {
      const g = gatewayConfig();
      label = g.name;
      if (g.baseURL) note = `${g.name} at ${g.baseURL}${Object.keys(g.headers).length ? ` · ${Object.keys(g.headers).length} extra header(s)` : ''}`;
      if (g.headerError) note += ` · ${g.headerError}`;
    }
    out.push({ provider: p, label, configured, envVar: p === 'gateway' ? 'GATEWAY_BASE_URL' : c.envVar, importable: true, note });
  }
  return out;
}

const PROVIDER_NAMES: Partial<Record<Provider, string>> = { openai: 'OpenAI', google: 'Google', groq: 'Groq', together: 'Together', ollama: 'Ollama' };

export function isConfigured(p: Provider): boolean {
  if (p === 'simulated') return true;
  if (p === 'ollama') return ollamaUp ?? true;
  return !!keyFor(p);
}

// ---------------- clients ----------------
let anthropic: Anthropic | null = null;
const compatClients = new Map<string, OpenAI>();

function anthropicClient(): Anthropic {
  if (!anthropic) anthropic = new Anthropic({ maxRetries: 3, timeout: 120_000 });
  return anthropic;
}

function compatTarget(p: Provider, baseUrlOverride?: string) {
  const c = COMPAT[p];
  if (!c) throw new ProviderError(`Unsupported provider ${p}`);
  const baseURL = baseUrlOverride || c.baseURL();
  if (!baseURL) throw new ProviderError(p === 'gateway' ? 'No gateway configured: set GATEWAY_BASE_URL (and GATEWAY_API_KEY if your router needs one).' : `No base URL configured for provider ${p}`);
  const headers = p === 'gateway' ? gatewayConfig().headers : {};
  return { baseURL, apiKey: keyFor(p) ?? 'missing', headers };
}

function compatClient(p: Provider, baseUrlOverride?: string): OpenAI {
  const t = compatTarget(p, baseUrlOverride);
  const k = `${p}|${t.baseURL}|${t.apiKey.slice(-6)}|${JSON.stringify(t.headers)}`;
  let cl = compatClients.get(k);
  if (!cl) {
    cl = new OpenAI({ apiKey: t.apiKey, baseURL: t.baseURL, maxRetries: 3, timeout: 120_000, defaultHeaders: t.headers });
    compatClients.set(k, cl);
  }
  return cl;
}

/** Fetch and parse a provider's OpenAI-style `GET /models` listing. */
export async function listProviderModels(p: Provider): Promise<ListedModel[]> {
  if (!IMPORTABLE.includes(p)) throw new ProviderError(`${p} has no importable model listing`);
  if (!isConfigured(p)) throw new ProviderError(`Provider "${p}" is not configured.`);
  const t = compatTarget(p);
  const res = await fetch(joinUrl(t.baseURL, 'models'), {
    headers: { Authorization: `Bearer ${t.apiKey}`, ...t.headers },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new ProviderError(`${p} model listing responded ${res.status}`);
  return parseModelList(await res.json());
}

export class ProviderError extends Error {
  constructor(
    message: string,
    public retryable = false,
  ) {
    super(message);
  }
}

// ---------------- dispatch ----------------
export async function callModel(input: CallInput): Promise<CallOutput> {
  const { model } = input;
  if (model.provider === 'simulated') {
    if (!input.ctx) throw new ProviderError('Simulator needs case context');
    return simulate(model, input.system, input.user, input.ctx);
  }
  if (!isConfigured(model.provider)) throw new ProviderError(`Provider "${model.provider}" is not configured (missing API key).`);
  if (model.provider === 'anthropic') return callAnthropic(input);
  return callCompat(input);
}

async function callAnthropic({ model, system, user, signal }: CallInput): Promise<CallOutput> {
  const client = anthropicClient();
  const t0 = performance.now();
  try {
    const res = await client.messages.create(
      {
        model: model.modelId,
        max_tokens: model.params.maxTokens ?? 4096,
        ...(system.trim() ? { system } : {}),
        messages: [{ role: 'user', content: user }],
        ...(model.params.effort ? { output_config: { effort: model.params.effort } } : {}),
      },
      { signal },
    );
    const latencyMs = performance.now() - t0;
    // Check stop_reason before reading content: a refusal carries no answer.
    const text = res.stop_reason === 'refusal' ? '' : res.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
    return {
      output: text,
      inputTokens: res.usage.input_tokens + (res.usage.cache_read_input_tokens ?? 0) + (res.usage.cache_creation_input_tokens ?? 0),
      outputTokens: res.usage.output_tokens,
      latencyMs,
      stopReason: res.stop_reason,
    };
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) throw new ProviderError(`Rate limited: ${e.message}`, true);
    if (e instanceof Anthropic.AuthenticationError) throw new ProviderError('Anthropic authentication failed — check ANTHROPIC_API_KEY.');
    if (e instanceof Anthropic.NotFoundError) throw new ProviderError(`Unknown Anthropic model "${model.modelId}".`);
    if (e instanceof Anthropic.BadRequestError) throw new ProviderError(`Bad request: ${e.message}`);
    if (e instanceof Anthropic.APIError) throw new ProviderError(`Anthropic API error ${e.status ?? ''}: ${e.message}`, (e.status ?? 500) >= 500);
    throw e;
  }
}

async function callCompat({ model, system, user, signal }: CallInput): Promise<CallOutput> {
  const client = compatClient(model.provider, model.params.baseUrl);
  const t0 = performance.now();
  const messages: OpenAI.Chat.ChatCompletionMessageParam[] = [];
  if (system.trim()) messages.push({ role: 'system', content: system });
  messages.push({ role: 'user', content: user });
  const maxTok = model.params.maxTokens ?? 2048;
  try {
    const res = await client.chat.completions.create(
      {
        model: model.modelId,
        messages,
        ...(model.provider === 'openai' ? { max_completion_tokens: maxTok } : { max_tokens: maxTok }),
        ...(model.params.temperature !== undefined ? { temperature: model.params.temperature } : {}),
        // Only sent when the user sets effort on the model; most gateways forward it.
        ...(model.params.effort
          ? { reasoning_effort: (model.params.effort === 'xhigh' || model.params.effort === 'max' ? 'high' : model.params.effort) as 'low' | 'medium' | 'high' }
          : {}),
      },
      { signal },
    );
    const latencyMs = performance.now() - t0;
    const choice = res.choices?.[0];
    return {
      output: choice?.message?.content ?? '',
      inputTokens: res.usage?.prompt_tokens ?? 0,
      outputTokens: res.usage?.completion_tokens ?? 0,
      latencyMs,
      stopReason: choice?.finish_reason ?? null,
    };
  } catch (e) {
    if (e instanceof OpenAI.RateLimitError) throw new ProviderError(`Rate limited: ${e.message}`, true);
    if (e instanceof OpenAI.AuthenticationError) throw new ProviderError(`${model.provider} authentication failed — check your API key.`);
    if (e instanceof OpenAI.NotFoundError) throw new ProviderError(`Unknown model "${model.modelId}" on ${model.provider}.`);
    if (e instanceof OpenAI.APIError) throw new ProviderError(`${model.provider} API error ${e.status ?? ''}: ${e.message}`, (e.status ?? 500) >= 500);
    throw e;
  }
}

/** Single free-form call used by the LLM rewriter / judge. */
export async function complete(model: ModelConfig, system: string, user: string, maxTokens = 4096): Promise<CallOutput> {
  return callModel({ model: { ...model, params: { ...model.params, maxTokens } }, system, user });
}
