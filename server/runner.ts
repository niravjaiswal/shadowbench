import { EventEmitter } from 'node:events';
import type { Case, EstimateResult, ModelConfig, Result, Run, RunConfig, RunEvent, Suite, Variant } from '../shared/types.ts';
import { Cache, Cases, Models, Results, Runs, Shadows, Suites } from './db.ts';
import { callModel, isConfigured, ProviderError } from './providers/index.ts';
import { compare, normalize, normalizeExpected } from './scoring/normalize.ts';
import { summarizeRun } from './scoring/aggregate.ts';
import { estTokens, pLimit, render, rng, seedFrom, sha, sleep } from './util.ts';

export const bus = new EventEmitter();
bus.setMaxListeners(200);
const emit = (e: RunEvent) => bus.emit(`run:${e.runId}`, e);

const controllers = new Map<string, AbortController>();

interface PromptPair {
  systemPrompt: string;
  userTemplate: string;
}

export function promptsFor(suite: Suite, modelId: string, variant: Variant): Run['prompts'][string] {
  if (variant === 'baseline' || modelId === '__none__')
    return { systemPrompt: suite.systemPrompt, userTemplate: suite.userTemplate, shadowId: null, version: null, strategy: null, changes: [] };
  const sh = Shadows.active(suite.id, modelId);
  if (!sh)
    return { systemPrompt: suite.systemPrompt, userTemplate: suite.userTemplate, shadowId: null, version: null, strategy: 'identity', changes: [] };
  return { systemPrompt: sh.systemPrompt, userTemplate: sh.userTemplate, shadowId: sh.id, version: sh.version, strategy: sh.strategy, changes: sh.changes };
}

export function selectCases(suite: Suite, cfg: Pick<RunConfig, 'sampleSize' | 'seed'>): Case[] {
  const all = Cases.list(suite.id).filter((c) => !c.isExample);
  if (!cfg.sampleSize || cfg.sampleSize >= all.length) return all;
  const r = rng(cfg.seed || 1);
  const shuffled = [...all].map((c) => ({ c, k: r() })).sort((a, b) => a.k - b.k).map((x) => x.c);
  return shuffled.slice(0, cfg.sampleSize).sort((a, b) => a.idx - b.idx);
}

const cacheKey = (m: ModelConfig, system: string, user: string, sample: number, seed: number) =>
  sha(JSON.stringify([m.provider, m.modelId, m.params, m.provider === 'simulated' ? m.sim : null, system, user, sample, m.provider === 'simulated' ? seed : 0]));

interface Job {
  c: Case;
  model: ModelConfig;
  variant: Variant;
  sample: number;
  prompt: PromptPair;
}

function buildJobs(suite: Suite, cfg: RunConfig, models: ModelConfig[], prompts: Run['prompts']): Job[] {
  const cases = selectCases(suite, cfg);
  const jobs: Job[] = [];
  // reference baseline first so agreement can be scored early
  const ordered = [...models].sort((a, b) => (a.id === suite.referenceModelId ? -1 : b.id === suite.referenceModelId ? 1 : 0));
  for (const variant of cfg.variants)
    for (const model of ordered)
      for (const c of cases)
        for (let s = 0; s < cfg.repeats; s++) {
          const p = prompts[`${model.id}:${variant}`];
          jobs.push({ c, model, variant, sample: s, prompt: { systemPrompt: p.systemPrompt, userTemplate: p.userTemplate } });
        }
  // always ensure the reference model's baseline exists for agreement scoring
  return jobs;
}

export function estimate(suiteId: string, cfg: RunConfig): EstimateResult {
  const suite = Suites.get(suiteId);
  if (!suite) throw new Error('Suite not found');
  const { models, prompts, cfg: fixed } = prepare(suite, cfg);
  const jobs = buildJobs(suite, fixed, models, prompts);
  let inTok = 0;
  let outTok = 0;
  let cost = 0;
  let cached = 0;
  const perModel = new Map<string, { jobs: number; estCost: number; simulated: boolean }>();
  const avgOut = suite.taskType === 'classification' ? 8 : suite.taskType === 'extraction' ? 70 : 60;
  for (const j of jobs) {
    const sys = render(j.prompt.systemPrompt, j.c.vars);
    const usr = render(j.prompt.userTemplate, j.c.vars);
    const it = estTokens(sys) + estTokens(usr) + 8;
    const ot = avgOut + (j.model.sim?.reasoningTokens ?? (j.model.params.effort ? 120 : 0));
    const isCached = fixed.useCache && Cache.has(cacheKey(j.model, sys, usr, j.sample, fixed.seed));
    if (isCached) cached++;
    const c = isCached ? 0 : (it * j.model.inputPrice + ot * j.model.outputPrice) / 1e6;
    inTok += it;
    outTok += ot;
    cost += j.model.provider === 'simulated' ? 0 : c;
    const pm = perModel.get(j.model.id) ?? { jobs: 0, estCost: 0, simulated: j.model.provider === 'simulated' };
    pm.jobs++;
    pm.estCost += c;
    perModel.set(j.model.id, pm);
  }
  return {
    jobs: jobs.length,
    cachedJobs: cached,
    estInputTokens: inTok,
    estOutputTokens: outTok,
    estCost: cost,
    simulated: models.every((m) => m.provider === 'simulated'),
    perModel: [...perModel.entries()].map(([modelId, v]) => ({ modelId, ...v })),
    missingProviders: [...new Set(models.filter((m) => !isConfigured(m.provider)).map((m) => m.provider))],
  };
}

function prepare(suite: Suite, cfg: RunConfig) {
  const ids = [...new Set(cfg.modelIds.includes(suite.referenceModelId) ? cfg.modelIds : [suite.referenceModelId, ...cfg.modelIds])];
  const models = ids.map((id) => Models.get(id)).filter((m): m is ModelConfig => !!m);
  if (!models.length) throw new Error('No valid models selected');
  const variants: Variant[] = cfg.variants.length ? [...new Set(cfg.variants)] : ['baseline', 'shadow'];
  if (!variants.includes('baseline')) variants.unshift('baseline'); // agreement anchor
  const fixed: RunConfig = {
    modelIds: models.map((m) => m.id),
    variants,
    sampleSize: cfg.sampleSize || null,
    repeats: Math.max(1, Math.min(10, cfg.repeats || 1)),
    concurrency: Math.max(1, Math.min(64, cfg.concurrency || 8)),
    useCache: cfg.useCache !== false,
    seed: cfg.seed || 1,
  };
  const prompts: Run['prompts'] = {};
  for (const m of models) for (const v of variants) prompts[`${m.id}:${v}`] = promptsFor(suite, m.id, v);
  return { models, prompts, cfg: fixed };
}

export function startRun(suiteId: string, cfg: RunConfig, name?: string): Run {
  const suite = Suites.get(suiteId);
  if (!suite) throw new Error('Suite not found');
  const { models, prompts, cfg: fixed } = prepare(suite, cfg);
  const missing = models.filter((m) => !isConfigured(m.provider));
  if (missing.length) throw new Error(`Missing API keys for: ${[...new Set(missing.map((m) => m.provider))].join(', ')}`);
  const jobs = buildJobs(suite, fixed, models, prompts);
  if (!jobs.length) throw new Error('Nothing to run — the suite has no (non-example) cases.');
  const simulated = models.some((m) => m.provider === 'simulated');
  const run = Runs.create({
    suiteId,
    name: name || `${suite.name} · ${new Date().toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}`,
    config: fixed,
    simulated,
    referenceModelId: suite.referenceModelId,
    totalJobs: jobs.length,
    prompts,
  });
  void execute(run, suite, jobs, fixed);
  return run;
}

export function cancelRun(id: string): boolean {
  const c = controllers.get(id);
  if (!c) return false;
  c.abort();
  return true;
}

async function execute(run: Run, suite: Suite, jobs: Job[], cfg: RunConfig) {
  const ac = new AbortController();
  controllers.set(run.id, ac);
  Runs.setStatus(run.id, 'running');
  emit({ type: 'status', runId: run.id, status: 'running', totalJobs: jobs.length });
  let done = 0;
  let errors = 0;
  let cost = 0;
  let lastFlush = 0;
  // per-provider concurrency so one slow provider doesn't starve the others
  const limits = new Map<string, ReturnType<typeof pLimit>>();
  const limitFor = (p: string) => {
    if (!limits.has(p)) limits.set(p, pLimit(cfg.concurrency));
    return limits.get(p)!;
  };

  const one = async (job: Job) => {
    if (ac.signal.aborted) return;
    const sys = render(job.prompt.systemPrompt, job.c.vars);
    const usr = render(job.prompt.userTemplate, job.c.vars);
    const key = cacheKey(job.model, sys, usr, job.sample, cfg.seed);
    let out: { output: string; inputTokens: number; outputTokens: number; latencyMs: number; stopReason: string | null } | null = null;
    let cached = false;
    let error: string | null = null;
    if (cfg.useCache) {
      const hit = Cache.get(key);
      if (hit) {
        out = { output: hit.output, inputTokens: hit.input_tokens, outputTokens: hit.output_tokens, latencyMs: hit.latency_ms, stopReason: hit.stop_reason };
        cached = true;
      }
    }
    for (let attempt = 0; !out && attempt < 3 && !ac.signal.aborted; attempt++) {
      try {
        out = await callModel({
          model: job.model,
          system: sys,
          user: usr,
          signal: ac.signal,
          ctx: { suite, case: job.c, sample: job.sample, seed: cfg.seed, systemTemplate: job.prompt.systemPrompt, userTemplate: job.prompt.userTemplate },
        });
        if (out.stopReason !== 'refusal') Cache.put(key, out);
      } catch (e) {
        if (ac.signal.aborted) return;
        const retryable = e instanceof ProviderError ? e.retryable : true;
        error = e instanceof Error ? e.message : String(e);
        if (!retryable) break;
        await sleep(800 * 2 ** attempt);
      }
    }
    if (ac.signal.aborted && !out) return;
    const norm = out ? normalize(suite, out.output) : { parsed: null, formatOk: false };
    const exp = normalizeExpected(suite, job.c.expected);
    const cmp = exp !== null && out ? compare(suite, norm.parsed, exp) : null;
    const resCost = out ? (out.inputTokens * job.model.inputPrice + out.outputTokens * job.model.outputPrice) / 1e6 : 0;
    const refusal = out?.stopReason === 'refusal';
    const r: Omit<Result, 'id'> = {
      runId: run.id,
      caseId: job.c.id,
      modelId: job.model.id,
      variant: job.variant,
      sample: job.sample,
      output: out?.output ?? '',
      parsed: norm.parsed,
      formatOk: norm.formatOk,
      correct: out && exp !== null ? (cmp?.match ?? false) : null,
      score: out && exp !== null ? (cmp?.score ?? 0) : null,
      agreeRef: null,
      agreeScore: null,
      inputTokens: out?.inputTokens ?? 0,
      outputTokens: out?.outputTokens ?? 0,
      cost: cached ? 0 : resCost,
      latencyMs: out?.latencyMs ?? 0,
      error: out ? (refusal ? 'Model refused (stop_reason=refusal)' : null) : error ?? 'Unknown error',
      stopReason: out?.stopReason ?? null,
      cached,
    };
    // Cached results still report what the call *would* cost so comparisons stay fair.
    if (cached) r.cost = resCost;
    Results.insert(r);
    done++;
    if (r.error) errors++;
    cost += r.cost;
    emit({ type: 'result', runId: run.id, doneJobs: done, totalJobs: jobs.length, errorJobs: errors, totalCost: cost, result: { modelId: r.modelId, variant: r.variant, correct: r.correct, latencyMs: r.latencyMs, cost: r.cost, error: r.error } });
    const t = Date.now();
    if (t - lastFlush > 250 || done === jobs.length) {
      lastFlush = t;
      Runs.progress(run.id, done, errors, cost);
      emit({ type: 'progress', runId: run.id, doneJobs: done, totalJobs: jobs.length, errorJobs: errors, totalCost: cost });
    }
  };

  try {
    await Promise.all(jobs.map((j) => limitFor(j.model.provider === 'simulated' ? `sim:${j.model.id}` : j.model.provider)(() => one(j))));
    Runs.progress(run.id, done, errors, cost);
    scoreAgreement(run.id, suite);
    if (ac.signal.aborted) {
      Runs.setStatus(run.id, 'cancelled');
      emit({ type: 'status', runId: run.id, status: 'cancelled' });
    } else {
      Runs.setStatus(run.id, errors === jobs.length ? 'failed' : 'completed', errors === jobs.length ? 'All jobs failed — see results for errors.' : null);
      emit({ type: 'status', runId: run.id, status: errors === jobs.length ? 'failed' : 'completed' });
    }
  } catch (e) {
    Runs.setStatus(run.id, 'failed', e instanceof Error ? e.message : String(e));
    emit({ type: 'status', runId: run.id, status: 'failed', message: String(e) });
  } finally {
    controllers.delete(run.id);
    try {
      const fresh = Runs.get(run.id)!;
      const summary = summarizeRun(fresh, suite, Results.list(run.id), Models.list());
      Runs.setHeadline(run.id, summary.headline);
    } catch {
      /* summary is best-effort */
    }
  }
}

/** Agreement = comparison with the reference model's BASELINE output on the same case+sample. */
export function scoreAgreement(runId: string, suite: Suite) {
  const run = Runs.get(runId);
  if (!run) return;
  const rs = Results.list(runId);
  const ref = new Map<string, Result>();
  for (const r of rs) if (r.modelId === run.referenceModelId && r.variant === 'baseline' && !r.error) ref.set(`${r.caseId}#${r.sample}`, r);
  const updates = rs.map((r) => {
    const anchor = ref.get(`${r.caseId}#${r.sample}`);
    if (!anchor || r.error) return { id: r.id, agreeRef: null, agreeScore: null };
    const c = compare(suite, r.parsed, anchor.parsed);
    return { id: r.id, agreeRef: c ? c.match : null, agreeScore: c ? c.score : null };
  });
  Results.setAgreement(updates);
}

/** Mark interrupted runs on boot. */
export function recoverRuns() {
  for (const r of Runs.list()) if (r.status === 'running' || r.status === 'queued') Runs.setStatus(r.id, 'failed', 'Server restarted while the run was in progress.');
}

/** Quick in-memory evaluation of a prompt pair on a sample (used by shadow search). No persistence. */
export async function quickEval(suite: Suite, model: ModelConfig, prompt: PromptPair, cases: Case[], seed: number, refAnswers: Map<string, string | null>) {
  const limit = pLimit(8);
  const rows = await Promise.all(
    cases.map((c) =>
      limit(async () => {
        const sys = render(prompt.systemPrompt, c.vars);
        const usr = render(prompt.userTemplate, c.vars);
        const key = cacheKey(model, sys, usr, 0, seed);
        let out = (() => {
          const h = Cache.get(key);
          return h ? { output: h.output, inputTokens: h.input_tokens, outputTokens: h.output_tokens, latencyMs: h.latency_ms, stopReason: h.stop_reason } : null;
        })();
        if (!out) {
          try {
            out = await callModel({ model, system: sys, user: usr, ctx: { suite, case: c, sample: 0, seed, systemTemplate: prompt.systemPrompt, userTemplate: prompt.userTemplate } });
            Cache.put(key, out);
          } catch {
            return null;
          }
        }
        const n = normalize(suite, out.output);
        const exp = normalizeExpected(suite, c.expected);
        const cmp = exp !== null ? compare(suite, n.parsed, exp) : null;
        const ref = refAnswers.get(c.id);
        const agr = ref !== undefined ? compare(suite, n.parsed, ref) : null;
        return { correct: cmp ? cmp.match : null, agree: agr ? agr.match : null, formatOk: n.formatOk, cost: (out.inputTokens * model.inputPrice + out.outputTokens * model.outputPrice) / 1e6 };
      }),
    ),
  );
  const ok = rows.filter((r): r is NonNullable<typeof r> => !!r);
  const sc = ok.filter((r) => r.correct !== null);
  const ag = ok.filter((r) => r.agree !== null);
  return {
    accuracy: sc.length ? sc.filter((r) => r.correct).length / sc.length : null,
    agreement: ag.length ? ag.filter((r) => r.agree).length / ag.length : null,
    formatRate: ok.length ? ok.filter((r) => r.formatOk).length / ok.length : 0,
    costPer1k: ok.length ? (ok.reduce((s, r) => s + r.cost, 0) / ok.length) * 1000 : 0,
  };
}

export { seedFrom };
