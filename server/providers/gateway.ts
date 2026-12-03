// Router-agnostic plumbing: one "gateway" provider for any OpenAI-compatible router
// (OpenRouter, LiteLLM, Portkey, Vercel AI Gateway, Cloudflare AI Gateway, Requesty, a
// self-hosted proxy, …) plus a parser for the `GET /models` listing those endpoints share.
// Pure functions, so they are unit-testable without network access.

export interface GatewayConfig {
  /** Display name, e.g. "LiteLLM". Defaults to "Gateway". */
  name: string;
  baseURL: string;
  apiKey: string | undefined;
  headers: Record<string, string>;
  /** Set when GATEWAY_HEADERS is present but unusable. */
  headerError: string | null;
}

type Env = Record<string, string | undefined>;

/** Parse GATEWAY_HEADERS: a JSON object of string values, e.g. {"x-portkey-provider":"openai"}. */
export function parseHeaders(raw: string | undefined): { headers: Record<string, string>; error: string | null } {
  if (!raw || !raw.trim()) return { headers: {}, error: null };
  try {
    const v: unknown = JSON.parse(raw);
    if (!v || typeof v !== 'object' || Array.isArray(v)) return { headers: {}, error: 'GATEWAY_HEADERS must be a JSON object' };
    const headers: Record<string, string> = {};
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
      if (typeof val !== 'string' && typeof val !== 'number') return { headers: {}, error: `GATEWAY_HEADERS["${k}"] must be a string` };
      headers[k] = String(val);
    }
    return { headers, error: null };
  } catch {
    return { headers: {}, error: 'GATEWAY_HEADERS is not valid JSON' };
  }
}

/** Read gateway settings from the environment (CUSTOM_OPENAI_* accepted as legacy names). */
export function gatewayConfig(env: Env = process.env): GatewayConfig {
  const { headers, error } = parseHeaders(env.GATEWAY_HEADERS);
  return {
    name: env.GATEWAY_NAME?.trim() || 'Gateway',
    baseURL: (env.GATEWAY_BASE_URL || env.CUSTOM_OPENAI_BASE_URL || '').trim(),
    apiKey: env.GATEWAY_API_KEY || env.CUSTOM_OPENAI_API_KEY || undefined,
    headers,
    headerError: error,
  };
}

/** Join a base URL and a path without doubling or dropping slashes. */
export function joinUrl(base: string, p: string): string {
  return `${base.replace(/\/+$/, '')}/${p.replace(/^\/+/, '')}`;
}

export interface ListedModel {
  id: string;
  name?: string;
  contextWindow?: number;
  /** USD per 1M tokens, when the endpoint publishes pricing */
  inputPrice?: number;
  outputPrice?: number;
}

const NON_CHAT = /(embed|whisper|tts|transcri|dall-e|image-gen|moderation|rerank|audio)/i;

/** Per-token price (string or number) → USD per 1M tokens, or undefined if absent/invalid. */
function perMillion(v: unknown): number | undefined {
  if (v === undefined || v === null || v === '') return undefined;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) return undefined;
  return +(n * 1e6).toFixed(4);
}

/**
 * Parse an OpenAI-style model listing: `{ data: [{ id, ... }] }` (or a bare array).
 * Pricing is read when the router publishes it per token as `pricing.prompt/completion`
 * or `pricing.input/output`; otherwise it is left undefined for the caller to fill in.
 * Non-chat models (embeddings, audio, images) and variant ids like `x:free` are skipped.
 */
export function parseModelList(body: unknown): ListedModel[] {
  const rows: unknown[] = Array.isArray(body) ? body : Array.isArray((body as { data?: unknown })?.data) ? (body as { data: unknown[] }).data : [];
  const out: ListedModel[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    if (!r || typeof r !== 'object') continue;
    const m = r as Record<string, unknown>;
    const id = typeof m.id === 'string' ? m.id.trim() : '';
    if (!id || seen.has(id)) continue;
    if (/:(free|beta|extended|thinking|nitro|floor|online)$/i.test(id)) continue;
    if (NON_CHAT.test(id)) continue;
    const arch = m.architecture as { output_modalities?: unknown } | undefined;
    if (Array.isArray(arch?.output_modalities) && !arch.output_modalities.includes('text')) continue;
    if (typeof m.type === 'string' && m.type !== 'language' && m.type !== 'chat' && m.type !== 'model') continue;
    const pricing = (m.pricing ?? {}) as Record<string, unknown>;
    const ctx = Number(m.context_length ?? m.context_window ?? m.max_context_length);
    seen.add(id);
    out.push({
      id,
      name: typeof m.name === 'string' && m.name.trim() ? m.name.replace(/^[^:]{1,40}:\s*/, '').trim() : undefined,
      contextWindow: Number.isFinite(ctx) && ctx > 0 ? ctx : undefined,
      inputPrice: perMillion(pricing.prompt ?? pricing.input),
      outputPrice: perMillion(pricing.completion ?? pricing.output),
    });
  }
  return out;
}
