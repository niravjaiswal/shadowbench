import './env.ts'; // must stay first: loads .env before any provider config is read
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { Hono } from 'hono';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { streamSSE } from 'hono/streaming';
import { z } from 'zod';
import type { HealthInfo, ModelConfig, RunConfig, RunEvent, Suite } from '../shared/types.ts';
import { Cache, Cases, Models, Results, Runs, Shadows, Suites, uid } from './db.ts';
import { seedAll } from './seed.ts';
import { importModels, modelKey } from './catalog.ts';
import { callModel, IMPORTABLE, providerStatuses } from './providers/index.ts';
import { bus, cancelRun, estimate, recoverRuns, scoreAgreement, startRun } from './runner.ts';
import { caseRows, summarizeRun } from './scoring/aggregate.ts';
import { compare, normalize, normalizeExpected } from './scoring/normalize.ts';
import { generateShadow, heuristicShadow, searchShadow } from './rewrite/service.ts';
import { validateTemplate } from './rewrite/heuristic.ts';
import { detectFeatures } from './rewrite/analyze.ts';
import { PROFILES } from './rewrite/profiles.ts';
import { parseCases, toCSV } from './importer.ts';
import { render, templateVars } from './util.ts';

const VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version as string;
const app = new Hono();

app.onError((err, c) => {
  console.error('[api]', err);
  const status = err instanceof z.ZodError ? 400 : (err as { status?: number }).status ?? 500;
  const message = err instanceof z.ZodError ? err.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') : err.message;
  return c.json({ error: message }, status as 400 | 404 | 500);
});

const notFound = (what: string) => Object.assign(new Error(`${what} not found`), { status: 404 });
const must = <T>(v: T | null | undefined, what: string): T => {
  if (v === null || v === undefined) throw notFound(what);
  return v;
};

// ---------------------------------------------------------------- health
app.get('/api/health', async (c) => {
  const providers = await providerStatuses();
  const info: HealthInfo = { ok: true, version: VERSION, providers, simulatedOnly: providers.filter((p) => p.provider !== 'simulated').every((p) => !p.configured) };
  return c.json(info);
});

app.get('/api/profiles', (c) => c.json(PROFILES));

// ---------------------------------------------------------------- models
const modelSchema = z.object({
  id: z.string().min(1).optional(),
  label: z.string().min(1),
  provider: z.enum(['simulated', 'anthropic', 'openai', 'google', 'groq', 'together', 'ollama', 'gateway']),
  modelId: z.string().min(1),
  family: z.enum(['anthropic', 'openai', 'google', 'meta', 'mistral', 'deepseek', 'qwen', 'xai', 'generic']),
  inputPrice: z.number().min(0),
  outputPrice: z.number().min(0),
  contextWindow: z.number().optional(),
  enabled: z.boolean().default(true),
  params: z
    .object({
      maxTokens: z.number().int().positive().optional(),
      temperature: z.number().min(0).max(2).optional(),
      effort: z.enum(['low', 'medium', 'high', 'xhigh', 'max']).optional(),
      baseUrl: z.string().optional(),
    })
    .default({}),
  sim: z.any().optional(),
  notes: z.string().optional(),
});

app.get('/api/models', (c) => c.json(Models.list()));
app.post('/api/models', async (c) => {
  const body = modelSchema.parse(await c.req.json());
  const id = body.id ?? `${body.provider}:${body.modelId}`;
  if (Models.get(id)) throw Object.assign(new Error(`Model ${id} already exists`), { status: 400 });
  Models.upsert({ ...body, id } as ModelConfig, 500);
  return c.json(Models.get(id));
});
app.put('/api/models/:id', async (c) => {
  const id = c.req.param('id');
  const cur = must(Models.get(id), 'Model');
  const patch = modelSchema.partial().parse(await c.req.json());
  Models.upsert({ ...cur, ...patch, id } as ModelConfig);
  return c.json(Models.get(id));
});
app.delete('/api/models/:id', (c) => {
  Models.remove(c.req.param('id'));
  return c.json({ ok: true });
});
app.post('/api/models/import', async (c) => {
  const { provider } = z.object({ provider: z.enum(IMPORTABLE as [string, ...string[]]) }).parse(await c.req.json());
  try {
    return c.json(await importModels(provider as ModelConfig['provider']));
  } catch (e) {
    throw Object.assign(new Error(e instanceof Error ? e.message : String(e)), { status: 400 });
  }
});

// ---------------------------------------------------------------- suites
const suiteSchema = z.object({
  name: z.string().min(1),
  description: z.string().default(''),
  taskType: z.enum(['classification', 'extraction', 'freeform']),
  labels: z.array(z.string()).default([]),
  fields: z.array(z.string()).default([]),
  systemPrompt: z.string().default(''),
  userTemplate: z.string().min(1),
  referenceModelId: z.string().min(1),
  passThreshold: z.number().min(0).max(1).default(0.45),
});

app.get('/api/suites', (c) => c.json(Suites.list()));
app.post('/api/suites', async (c) => {
  const body = suiteSchema.parse(await c.req.json());
  must(Models.get(body.referenceModelId), 'Reference model');
  return c.json(Suites.create(body));
});
app.get('/api/suites/:id', (c) => {
  const suite = must(Suites.get(c.req.param('id')), 'Suite');
  return c.json({ suite, cases: Cases.list(suite.id), shadows: Shadows.list(suite.id), runs: Runs.list(suite.id) });
});
app.put('/api/suites/:id', async (c) => {
  const id = c.req.param('id');
  must(Suites.get(id), 'Suite');
  const patch = suiteSchema.partial().parse(await c.req.json());
  return c.json(Suites.update(id, patch));
});
app.delete('/api/suites/:id', (c) => {
  Suites.remove(c.req.param('id'));
  return c.json({ ok: true });
});
app.post('/api/suites/:id/duplicate', (c) => {
  const s = must(Suites.get(c.req.param('id')), 'Suite');
  const copy = Suites.create({ ...s, id: undefined, name: `${s.name} (copy)` } as Omit<Suite, 'id' | 'createdAt' | 'updatedAt'>);
  Cases.replaceAll(copy.id, Cases.list(s.id));
  for (const sh of Shadows.list(s.id).filter((x) => x.active)) Shadows.create({ ...sh, suiteId: copy.id });
  return c.json(copy);
});

const caseSchema = z.object({
  vars: z.record(z.string(), z.string()),
  expected: z.string().nullable().default(null),
  tags: z.array(z.string()).default([]),
  isExample: z.boolean().default(false),
});
app.put('/api/suites/:id/cases', async (c) => {
  const id = c.req.param('id');
  must(Suites.get(id), 'Suite');
  const { cases } = z.object({ cases: z.array(caseSchema) }).parse(await c.req.json());
  Cases.replaceAll(id, cases);
  return c.json(Cases.list(id));
});
app.post('/api/suites/:id/import', async (c) => {
  const id = c.req.param('id');
  must(Suites.get(id), 'Suite');
  const { format, text, mode } = z.object({ format: z.enum(['csv', 'jsonl', 'json']), text: z.string().min(1), mode: z.enum(['replace', 'append']).default('append') }).parse(await c.req.json());
  const parsed = parseCases(format, text);
  const next = mode === 'append' ? [...Cases.list(id), ...parsed] : parsed;
  Cases.replaceAll(id, next);
  return c.json({ imported: parsed.length, total: next.length });
});

// ---------------------------------------------------------------- shadow prompts
app.get('/api/suites/:id/shadows', (c) => c.json(Shadows.list(c.req.param('id'))));

app.post('/api/suites/:id/shadows/generate', async (c) => {
  const suite = must(Suites.get(c.req.param('id')), 'Suite');
  const body = z.object({ modelIds: z.array(z.string()).min(1), strategy: z.enum(['heuristic', 'llm', 'identity']), rewriterModelId: z.string().optional() }).parse(await c.req.json());
  const rewriter = body.rewriterModelId ? must(Models.get(body.rewriterModelId), 'Rewriter model') : null;
  const out = [];
  const errors: { modelId: string; error: string }[] = [];
  for (const mid of body.modelIds) {
    const m = Models.get(mid);
    if (!m) continue;
    try {
      out.push(await generateShadow(suite, m, body.strategy, rewriter));
    } catch (e) {
      errors.push({ modelId: mid, error: e instanceof Error ? e.message : String(e) });
    }
  }
  if (!out.length && errors.length) throw Object.assign(new Error(errors[0].error), { status: 400 });
  return c.json({ shadows: out, errors });
});

app.post('/api/suites/:id/shadows/search', async (c) => {
  const suite = must(Suites.get(c.req.param('id')), 'Suite');
  const { modelId, devSize } = z.object({ modelId: z.string(), devSize: z.number().int().min(4).max(100).default(16) }).parse(await c.req.json());
  const m = must(Models.get(modelId), 'Model');
  return c.json(await searchShadow(suite, m, devSize));
});

app.post('/api/suites/:id/shadows', async (c) => {
  const suite = must(Suites.get(c.req.param('id')), 'Suite');
  const body = z.object({ modelId: z.string(), systemPrompt: z.string(), userTemplate: z.string().min(1), rationale: z.string().default('Edited by hand.'), basedOn: z.string().optional() }).parse(await c.req.json());
  must(Models.get(body.modelId), 'Model');
  const v = validateTemplate(suite.systemPrompt, suite.userTemplate, body.systemPrompt, body.userTemplate);
  if (v.missing.length) throw Object.assign(new Error(`Shadow prompt is missing variables: ${v.missing.map((x) => `{{${x}}}`).join(', ')}`), { status: 400 });
  const prev = body.basedOn ? Shadows.get(body.basedOn) : null;
  return c.json(
    Shadows.create({
      suiteId: suite.id,
      modelId: body.modelId,
      systemPrompt: body.systemPrompt,
      userTemplate: body.userTemplate,
      strategy: 'manual',
      rewriterModelId: null,
      changes: [...(prev?.changes ?? []), { transform: 'manual_edit', description: 'Edited by hand' }],
      rationale: body.rationale,
    }),
  );
});
app.post('/api/shadows/:id/activate', (c) => {
  must(Shadows.get(c.req.param('id')), 'Shadow');
  Shadows.activate(c.req.param('id'));
  return c.json({ ok: true });
});
app.delete('/api/shadows/:id', (c) => {
  Shadows.remove(c.req.param('id'));
  return c.json({ ok: true });
});

/** Prompt features for the canonical prompt and an arbitrary prompt (for UI chips). */
app.post('/api/suites/:id/features', async (c) => {
  const suite = must(Suites.get(c.req.param('id')), 'Suite');
  const body = z.object({ systemPrompt: z.string(), userTemplate: z.string(), modelId: z.string().optional() }).parse(await c.req.json());
  const m = body.modelId ? Models.get(body.modelId) : null;
  return c.json({
    canonical: detectFeatures(suite.systemPrompt, suite.userTemplate, suite),
    candidate: detectFeatures(body.systemPrompt, body.userTemplate, suite),
    prefs: m?.sim?.prefs ?? null,
    validation: validateTemplate(suite.systemPrompt, suite.userTemplate, body.systemPrompt, body.userTemplate),
    vars: templateVars(body.systemPrompt + '\n' + body.userTemplate),
  });
});

/** Preview what a heuristic rewrite would produce without saving. */
app.post('/api/suites/:id/shadows/preview', async (c) => {
  const suite = must(Suites.get(c.req.param('id')), 'Suite');
  const { modelId, options } = z.object({ modelId: z.string(), options: z.record(z.string(), z.any()).optional() }).parse(await c.req.json());
  const m = must(Models.get(modelId), 'Model');
  return c.json(heuristicShadow(suite, m, options));
});

/** Playground: run one prompt on one case for one model. */
app.post('/api/suites/:id/try', async (c) => {
  const suite = must(Suites.get(c.req.param('id')), 'Suite');
  const body = z.object({ modelId: z.string(), caseId: z.string(), systemPrompt: z.string(), userTemplate: z.string() }).parse(await c.req.json());
  const m = must(Models.get(body.modelId), 'Model');
  const kase = must(Cases.list(suite.id).find((x) => x.id === body.caseId), 'Case');
  const sys = render(body.systemPrompt, kase.vars);
  const usr = render(body.userTemplate, kase.vars);
  const out = await callModel({ model: m, system: sys, user: usr, ctx: { suite, case: kase, sample: Math.floor(Math.random() * 1e6), seed: 1, systemTemplate: body.systemPrompt, userTemplate: body.userTemplate } });
  const n = normalize(suite, out.output);
  const exp = normalizeExpected(suite, kase.expected);
  const cmp = exp !== null ? compare(suite, n.parsed, exp) : null;
  return c.json({
    ...out,
    renderedSystem: sys,
    renderedUser: usr,
    parsed: n.parsed,
    formatOk: n.formatOk,
    correct: cmp?.match ?? null,
    score: cmp?.score ?? null,
    cost: (out.inputTokens * m.inputPrice + out.outputTokens * m.outputPrice) / 1e6,
    simulated: m.provider === 'simulated',
  });
});

// ---------------------------------------------------------------- runs
const runConfigSchema = z.object({
  modelIds: z.array(z.string()).min(1),
  variants: z.array(z.enum(['baseline', 'shadow'])).default(['baseline', 'shadow']),
  sampleSize: z.number().int().positive().nullable().default(null),
  repeats: z.number().int().min(1).max(10).default(1),
  concurrency: z.number().int().min(1).max(64).default(8),
  useCache: z.boolean().default(true),
  seed: z.number().int().default(1),
});

app.post('/api/suites/:id/estimate', async (c) => {
  const cfg = runConfigSchema.parse(await c.req.json()) as RunConfig;
  return c.json(estimate(c.req.param('id'), cfg));
});

app.post('/api/runs', async (c) => {
  const body = z.object({ suiteId: z.string(), name: z.string().optional(), config: runConfigSchema }).parse(await c.req.json());
  return c.json(startRun(body.suiteId, body.config as RunConfig, body.name));
});
app.get('/api/runs', (c) => c.json(Runs.list(c.req.query('suiteId') || undefined)));
app.get('/api/runs/:id', (c) => {
  const run = must(Runs.get(c.req.param('id')), 'Run');
  const suite = must(Suites.get(run.suiteId), 'Suite');
  return c.json(summarizeRun(run, suite, Results.list(run.id), Models.list()));
});
app.get('/api/runs/:id/cases', (c) => {
  const run = must(Runs.get(c.req.param('id')), 'Run');
  return c.json(caseRows(Cases.list(run.suiteId), Results.list(run.id)));
});
app.patch('/api/runs/:id', async (c) => {
  const { name } = z.object({ name: z.string().min(1) }).parse(await c.req.json());
  Runs.rename(c.req.param('id'), name);
  return c.json(Runs.get(c.req.param('id')));
});
app.post('/api/runs/:id/cancel', (c) => c.json({ ok: cancelRun(c.req.param('id')) }));
app.delete('/api/runs/:id', (c) => {
  cancelRun(c.req.param('id'));
  Runs.remove(c.req.param('id'));
  return c.json({ ok: true });
});
app.post('/api/runs/:id/rerun', (c) => {
  const run = must(Runs.get(c.req.param('id')), 'Run');
  return c.json(startRun(run.suiteId, run.config, `${run.name.replace(/ \(rerun.*\)$/, '')} (rerun)`));
});
app.post('/api/runs/:id/rescore', (c) => {
  const run = must(Runs.get(c.req.param('id')), 'Run');
  scoreAgreement(run.id, must(Suites.get(run.suiteId), 'Suite'));
  return c.json({ ok: true });
});

app.get('/api/runs/:id/events', (c) => {
  const id = c.req.param('id');
  const run = must(Runs.get(id), 'Run');
  return streamSSE(c, async (stream) => {
    await stream.writeSSE({ event: 'progress', data: JSON.stringify({ type: 'progress', runId: id, doneJobs: run.doneJobs, totalJobs: run.totalJobs, errorJobs: run.errorJobs, totalCost: run.totalCost, status: run.status }) });
    if (run.status !== 'running' && run.status !== 'queued') return;
    let closed = false;
    const queue: RunEvent[] = [];
    let wake: (() => void) | null = null;
    const onEvent = (e: RunEvent) => {
      if (e.type === 'result') return; // progress events are enough for the UI
      queue.push(e);
      wake?.();
    };
    bus.on(`run:${id}`, onEvent);
    stream.onAbort(() => {
      closed = true;
      wake?.();
    });
    try {
      while (!closed) {
        if (!queue.length) await new Promise<void>((r) => ((wake = r), setTimeout(r, 15000)));
        wake = null;
        if (!queue.length) {
          await stream.writeSSE({ event: 'ping', data: '{}' });
          continue;
        }
        const e = queue.shift()!;
        await stream.writeSSE({ event: e.type, data: JSON.stringify(e) });
        if (e.type === 'status' && e.status && !['running', 'queued'].includes(e.status)) break;
      }
    } finally {
      bus.off(`run:${id}`, onEvent);
    }
  });
});

app.get('/api/runs/:id/export.csv', (c) => {
  const run = must(Runs.get(c.req.param('id')), 'Run');
  const cases = new Map(Cases.list(run.suiteId).map((x) => [x.id, x]));
  const models = new Map(Models.list().map((m) => [m.id, m]));
  const rows: (string | number | boolean | null)[][] = [
    ['case_idx', 'case_id', 'model', 'model_label', 'variant', 'sample', 'vars', 'expected', 'output', 'parsed', 'format_ok', 'correct', 'score', 'agree_ref', 'input_tokens', 'output_tokens', 'cost_usd', 'latency_ms', 'error'],
  ];
  for (const r of Results.list(run.id)) {
    const k = cases.get(r.caseId);
    rows.push([k?.idx ?? null, r.caseId, r.modelId, models.get(r.modelId)?.label ?? r.modelId, r.variant, r.sample, JSON.stringify(k?.vars ?? {}), k?.expected ?? null, r.output, r.parsed, r.formatOk, r.correct, r.score, r.agreeRef, r.inputTokens, r.outputTokens, +r.cost.toFixed(8), Math.round(r.latencyMs), r.error]);
  }
  c.header('Content-Type', 'text/csv; charset=utf-8');
  c.header('Content-Disposition', `attachment; filename="${run.id}.csv"`);
  return c.body(toCSV(rows));
});

app.get('/api/runs/:id/export.json', (c) => {
  const run = must(Runs.get(c.req.param('id')), 'Run');
  const suite = must(Suites.get(run.suiteId), 'Suite');
  const summary = summarizeRun(run, suite, Results.list(run.id), Models.list());
  c.header('Content-Disposition', `attachment; filename="${run.id}-summary.json"`);
  return c.json({ ...summary, models: summary.models.map((m) => ({ ...m, baseline: m.baseline && { ...m.baseline, latencies: undefined }, shadow: m.shadow && { ...m.shadow, latencies: undefined } })) });
});

/** Router config: which prompt to send to each model, based on this run's recommendations. */
app.get('/api/runs/:id/router-config', (c) => {
  const run = must(Runs.get(c.req.param('id')), 'Run');
  const suite = must(Suites.get(run.suiteId), 'Suite');
  const summary = summarizeRun(run, suite, Results.list(run.id), Models.list());
  const models = new Map(Models.list().map((m) => [m.id, m]));
  const routes = summary.models.map((m) => {
    const useShadow = m.recommendation === 'adopt';
    const p = run.prompts[`${m.modelId}:${useShadow ? 'shadow' : 'baseline'}`] ?? run.prompts[`${m.modelId}:baseline`];
    const mc = models.get(m.modelId);
    const model = mc?.modelId ?? m.modelId;
    return {
      model,
      // vendor-neutral name, for routers that spell the model id differently
      model_key: modelKey(model),
      provider: mc?.provider,
      prompt: useShadow ? 'shadow' : 'canonical',
      shadow_version: useShadow ? p?.version ?? null : null,
      recommendation: m.recommendation,
      evidence: {
        accuracy_delta: m.delta?.accuracy ?? null,
        agreement_delta: m.delta?.agreement ?? null,
        cost_per_1k_delta_usd: m.delta?.costPer1k ?? null,
        mcnemar_p: m.flips?.mcnemarP ?? null,
      },
      system: p?.systemPrompt ?? suite.systemPrompt,
      user_template: p?.userTemplate ?? suite.userTemplate,
    };
  });
  return c.json({
    schema: 'shadowbench.router-config/v1',
    suite: suite.name,
    run_id: run.id,
    generated_at: new Date().toISOString(),
    simulated: run.simulated,
    reference_model: models.get(run.referenceModelId)?.modelId ?? run.referenceModelId,
    reference_model_key: modelKey(models.get(run.referenceModelId)?.modelId ?? run.referenceModelId),
    template_syntax: '{{variable}}',
    routes,
  });
});

// ---------------------------------------------------------------- admin
app.post('/api/admin/reset-demo', async (c) => {
  const created = await seedAll({ force: true });
  return c.json({ ok: true, created });
});
app.post('/api/admin/clear-cache', (c) => {
  Cache.clear();
  return c.json({ ok: true });
});

// ---------------------------------------------------------------- static (production)
const dist = path.resolve(process.cwd(), 'dist');
if (process.env.NODE_ENV === 'production' && existsSync(dist)) {
  app.use('/assets/*', serveStatic({ root: './dist' }));
  app.get('*', serveStatic({ path: './dist/index.html' }));
}

// ---------------------------------------------------------------- boot
// API_PORT in dev (PORT is often claimed by the web dev server); PORT in production.
const port = Number(process.env.API_PORT ?? (process.env.NODE_ENV === 'production' ? process.env.PORT : undefined) ?? 8787);
recoverRuns();
const firstBoot = Suites.list().length === 0;
await seedAll();
if (firstBoot) {
  // Kick off one demo run per suite so the dashboard isn't empty on first open.
  for (const s of Suites.list()) {
    const sims = Models.list().filter((m) => m.provider === 'simulated' && m.enabled).map((m) => m.id);
    try {
      startRun(s.id, { modelIds: sims, variants: ['baseline', 'shadow'], sampleSize: null, repeats: 1, concurrency: 8, useCache: true, seed: 1 }, `${s.name} · demo`);
    } catch (e) {
      console.warn('demo run failed', e);
    }
  }
}
serve({ fetch: app.fetch, port }, () => {
  console.log(`\n  ShadowBench API  →  http://localhost:${port}/api/health`);
  if (process.env.NODE_ENV === 'production') console.log(`  UI               →  http://localhost:${port}\n`);
});

export { uid };
