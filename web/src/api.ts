import type {
  Case,
  CaseRow,
  EstimateResult,
  HealthInfo,
  ModelConfig,
  Run,
  RunConfig,
  RunSummary,
  SearchCandidate,
  ShadowPrompt,
  Suite,
  PromptFeature,
} from '../../shared/types';

async function req<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) throw new Error(data?.error ?? `${res.status} ${res.statusText}`);
  return data as T;
}

const enc = encodeURIComponent;

export interface SuiteBundle {
  suite: Suite;
  cases: Case[];
  shadows: ShadowPrompt[];
  runs: Run[];
}

export interface TryResult {
  output: string;
  parsed: string | null;
  formatOk: boolean;
  correct: boolean | null;
  score: number | null;
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
  cost: number;
  renderedSystem: string;
  renderedUser: string;
  simulated: boolean;
  stopReason: string | null;
}

export interface FeatureReport {
  canonical: Record<PromptFeature, number>;
  candidate: Record<PromptFeature, number>;
  prefs: Partial<Record<PromptFeature, number>> | null;
  validation: { ok: boolean; missing: string[]; extra: string[] };
  vars: string[];
}

export interface RouterConfig {
  schema: string;
  suite: string;
  run_id: string;
  simulated: boolean;
  reference_model: string;
  reference_model_key: string;
  routes: { model: string; model_key: string; provider: string; prompt: 'shadow' | 'canonical'; recommendation: string; system: string; user_template: string; shadow_version: number | null; evidence: Record<string, number | null> }[];
}

export const api = {
  health: () => req<HealthInfo>('GET', '/api/health'),
  models: () => req<ModelConfig[]>('GET', '/api/models'),
  createModel: (m: Partial<ModelConfig>) => req<ModelConfig>('POST', '/api/models', m),
  updateModel: (id: string, m: Partial<ModelConfig>) => req<ModelConfig>('PUT', `/api/models/${enc(id)}`, m),
  deleteModel: (id: string) => req('DELETE', `/api/models/${enc(id)}`),
  importModels: (provider: string) =>
    req<{ provider: string; total: number; added: number; updated: number; pricedByEndpoint: number; pricedByReference: number; unpriced: number }>('POST', '/api/models/import', { provider }),

  suites: () => req<Suite[]>('GET', '/api/suites'),
  suite: (id: string) => req<SuiteBundle>('GET', `/api/suites/${enc(id)}`),
  createSuite: (s: Partial<Suite>) => req<Suite>('POST', '/api/suites', s),
  updateSuite: (id: string, s: Partial<Suite>) => req<Suite>('PUT', `/api/suites/${enc(id)}`, s),
  deleteSuite: (id: string) => req('DELETE', `/api/suites/${enc(id)}`),
  duplicateSuite: (id: string) => req<Suite>('POST', `/api/suites/${enc(id)}/duplicate`),
  saveCases: (id: string, cases: Omit<Case, 'id' | 'suiteId' | 'idx'>[]) => req<Case[]>('PUT', `/api/suites/${enc(id)}/cases`, { cases }),
  importCases: (id: string, format: 'csv' | 'jsonl' | 'json', text: string, mode: 'replace' | 'append') =>
    req<{ imported: number; total: number }>('POST', `/api/suites/${enc(id)}/import`, { format, text, mode }),

  generateShadows: (id: string, modelIds: string[], strategy: 'heuristic' | 'llm' | 'identity', rewriterModelId?: string) =>
    req<{ shadows: ShadowPrompt[]; errors: { modelId: string; error: string }[] }>('POST', `/api/suites/${enc(id)}/shadows/generate`, { modelIds, strategy, rewriterModelId }),
  searchShadow: (id: string, modelId: string, devSize = 16) =>
    req<{ best: ShadowPrompt; candidates: SearchCandidate[]; reused: boolean }>('POST', `/api/suites/${enc(id)}/shadows/search`, { modelId, devSize }),
  saveShadow: (id: string, body: { modelId: string; systemPrompt: string; userTemplate: string; rationale?: string; basedOn?: string }) =>
    req<ShadowPrompt>('POST', `/api/suites/${enc(id)}/shadows`, body),
  activateShadow: (sid: string) => req('POST', `/api/shadows/${enc(sid)}/activate`),
  deleteShadow: (sid: string) => req('DELETE', `/api/shadows/${enc(sid)}`),
  features: (id: string, systemPrompt: string, userTemplate: string, modelId?: string) =>
    req<FeatureReport>('POST', `/api/suites/${enc(id)}/features`, { systemPrompt, userTemplate, modelId }),
  tryPrompt: (id: string, body: { modelId: string; caseId: string; systemPrompt: string; userTemplate: string }) => req<TryResult>('POST', `/api/suites/${enc(id)}/try`, body),

  estimate: (id: string, cfg: RunConfig) => req<EstimateResult>('POST', `/api/suites/${enc(id)}/estimate`, cfg),
  startRun: (suiteId: string, config: RunConfig, name?: string) => req<Run>('POST', '/api/runs', { suiteId, config, name }),
  runs: (suiteId?: string) => req<Run[]>('GET', `/api/runs${suiteId ? `?suiteId=${enc(suiteId)}` : ''}`),
  run: (id: string) => req<RunSummary>('GET', `/api/runs/${enc(id)}`),
  runCases: (id: string) => req<CaseRow[]>('GET', `/api/runs/${enc(id)}/cases`),
  renameRun: (id: string, name: string) => req<Run>('PATCH', `/api/runs/${enc(id)}`, { name }),
  cancelRun: (id: string) => req('POST', `/api/runs/${enc(id)}/cancel`),
  deleteRun: (id: string) => req('DELETE', `/api/runs/${enc(id)}`),
  rerun: (id: string) => req<Run>('POST', `/api/runs/${enc(id)}/rerun`),
  routerConfig: (id: string) => req<RouterConfig>('GET', `/api/runs/${enc(id)}/router-config`),

  resetDemo: () => req<{ ok: boolean; created: string[] }>('POST', '/api/admin/reset-demo'),
  clearCache: () => req('POST', '/api/admin/clear-cache'),
};
