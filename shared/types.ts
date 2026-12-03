// Types shared by server and web.

export type Provider =
  | 'simulated'
  | 'anthropic'
  | 'openai'
  | 'google'
  | 'groq'
  | 'together'
  | 'ollama'
  /** any OpenAI-compatible router or proxy (OpenRouter, LiteLLM, Portkey, Vercel, Cloudflare, …) */
  | 'gateway';

export type Family = 'anthropic' | 'openai' | 'google' | 'meta' | 'mistral' | 'deepseek' | 'qwen' | 'xai' | 'generic';

export type TaskType = 'classification' | 'extraction' | 'freeform';

export type Variant = 'baseline' | 'shadow';

export type ShadowStrategy = 'identity' | 'heuristic' | 'llm' | 'manual' | 'search';

export interface SimProfile {
  /** base probability of a correct answer under a perfectly fitted prompt */
  skill: number;
  /** weights in [-1,1] for prompt features; positive = the model likes it */
  prefs: Partial<Record<PromptFeature, number>>;
  /** tendency to wrap answers in prose when the output contract is weak (0..1) */
  chattiness: number;
  /** time-to-first-token ms and tokens/sec */
  ttftMs: number;
  tps: number;
  /** hidden reasoning tokens per request (billed as output) */
  reasoningTokens?: number;
}

export type PromptFeature =
  | 'xml_tags'
  | 'markdown_headers'
  | 'few_shot'
  | 'output_contract'
  | 'label_enum'
  | 'json_skeleton'
  | 'instruction_recency'
  | 'system_instructions'
  | 'brevity'
  | 'answer_line';

export interface ModelConfig {
  id: string; // internal id (slug)
  label: string;
  provider: Provider;
  modelId: string; // provider's model id
  family: Family;
  inputPrice: number; // USD per 1M input tokens
  outputPrice: number; // USD per 1M output tokens
  contextWindow?: number;
  enabled: boolean;
  params: {
    maxTokens?: number;
    temperature?: number;
    effort?: 'low' | 'medium' | 'high' | 'xhigh' | 'max';
    baseUrl?: string;
  };
  sim?: SimProfile | null;
  notes?: string;
}

export interface Suite {
  id: string;
  name: string;
  description: string;
  taskType: TaskType;
  labels: string[]; // classification
  fields: string[]; // extraction: expected JSON keys
  systemPrompt: string;
  userTemplate: string;
  referenceModelId: string;
  passThreshold: number; // freeform similarity threshold
  createdAt: string;
  updatedAt: string;
  caseCount?: number;
  runCount?: number;
}

export interface Case {
  id: string;
  suiteId: string;
  idx: number;
  vars: Record<string, string>;
  expected: string | null;
  tags: string[];
  isExample: boolean;
}

export interface PromptChange {
  transform: string;
  description: string;
}

export interface ShadowPrompt {
  id: string;
  suiteId: string;
  modelId: string;
  version: number;
  systemPrompt: string;
  userTemplate: string;
  strategy: ShadowStrategy;
  rewriterModelId: string | null;
  changes: PromptChange[];
  rationale: string;
  active: boolean;
  createdAt: string;
  searchScore?: number | null;
}

export interface RunConfig {
  modelIds: string[];
  variants: Variant[];
  sampleSize: number | null; // null = all cases
  repeats: number;
  concurrency: number;
  useCache: boolean;
  seed: number;
}

export type RunStatus = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';

export interface Run {
  id: string;
  suiteId: string;
  suiteName?: string;
  name: string;
  status: RunStatus;
  config: RunConfig;
  simulated: boolean;
  referenceModelId: string;
  totalJobs: number;
  doneJobs: number;
  errorJobs: number;
  totalCost: number;
  createdAt: string;
  finishedAt: string | null;
  error: string | null;
  /** snapshot of prompts used, keyed by `${modelId}:${variant}` */
  prompts: Record<string, { systemPrompt: string; userTemplate: string; shadowId: string | null; version: number | null; strategy: ShadowStrategy | null; changes: PromptChange[] }>;
  headline?: RunHeadline | null;
}

export interface Result {
  id: string;
  runId: string;
  caseId: string;
  modelId: string;
  variant: Variant;
  sample: number;
  output: string;
  parsed: string | null;
  formatOk: boolean;
  correct: boolean | null;
  score: number | null;
  agreeRef: boolean | null;
  agreeScore: number | null;
  inputTokens: number;
  outputTokens: number;
  cost: number;
  latencyMs: number;
  error: string | null;
  stopReason: string | null;
  cached: boolean;
}

export interface VariantMetrics {
  n: number;
  scored: number;
  accuracy: number | null;
  accuracyCI: [number, number] | null;
  meanScore: number | null;
  agreement: number | null;
  agreementCI: [number, number] | null;
  formatRate: number;
  errorRate: number;
  refusals: number;
  avgInputTokens: number;
  avgOutputTokens: number;
  totalCost: number;
  costPer1k: number;
  latencyP50: number;
  latencyP95: number;
  latencyMean: number;
  latencies: number[];
}

export type Recommendation = 'adopt' | 'reject' | 'inconclusive' | 'reference';

export interface ModelSummary {
  modelId: string;
  label: string;
  family: Family;
  provider: Provider;
  isReference: boolean;
  baseline: VariantMetrics | null;
  shadow: VariantMetrics | null;
  delta: {
    accuracy: number | null;
    agreement: number | null;
    formatRate: number | null;
    costPer1k: number | null;
    costPct: number | null;
    latencyP50: number | null;
    avgInputTokens: number | null;
  } | null;
  flips: { fixed: number; broken: number; pairs: number; mcnemarP: number | null } | null;
  recommendation: Recommendation;
  reason: string;
}

export interface AgreementMatrix {
  models: string[];
  values: (number | null)[][]; // pairwise agreement rate
  fleissKappa: number | null;
  meanPairwise: number | null;
}

export interface RunHeadline {
  portabilityGap: number | null; // ref baseline acc - mean other baseline acc
  gapClosed: number | null; // fraction of the gap recovered by shadow
  fleetAgreementBaseline: number | null;
  fleetAgreementShadow: number | null;
  meanAccBaseline: number | null;
  meanAccShadow: number | null;
  costBaseline: number;
  costShadow: number;
  latencyP50Baseline: number | null;
  latencyP50Shadow: number | null;
  adopt: number;
  reject: number;
  inconclusive: number;
}

export interface RunSummary {
  run: Run;
  suite: Suite;
  models: ModelSummary[];
  agreement: { baseline: AgreementMatrix | null; shadow: AgreementMatrix | null };
  headline: RunHeadline;
}

export interface CaseRow {
  case: Case;
  results: Result[];
  /** derived */
  disagreement: number; // number of distinct parsed answers across models (shadow + baseline)
  fixed: string[]; // model ids where shadow fixed this case
  broken: string[];
}

export interface ProviderStatus {
  provider: Provider;
  /** display name; for the gateway this is GATEWAY_NAME */
  label: string;
  configured: boolean;
  /** supports importing its `GET /models` listing into the catalog */
  importable: boolean;
  envVar: string | null;
  note: string;
}

export interface HealthInfo {
  ok: boolean;
  version: string;
  providers: ProviderStatus[];
  simulatedOnly: boolean;
}

export interface EstimateResult {
  jobs: number;
  cachedJobs: number;
  estInputTokens: number;
  estOutputTokens: number;
  estCost: number;
  simulated: boolean;
  perModel: { modelId: string; jobs: number; estCost: number; simulated: boolean }[];
  missingProviders: string[];
}

export interface RunEvent {
  type: 'progress' | 'result' | 'status' | 'log';
  runId: string;
  doneJobs?: number;
  totalJobs?: number;
  errorJobs?: number;
  totalCost?: number;
  status?: RunStatus;
  message?: string;
  result?: Pick<Result, 'modelId' | 'variant' | 'correct' | 'latencyMs' | 'cost' | 'error'>;
}

export interface SearchCandidate {
  transforms: string[];
  systemPrompt: string;
  userTemplate: string;
  accuracy: number | null;
  agreement: number | null;
  formatRate: number;
  costPer1k: number;
  objective: number;
}
