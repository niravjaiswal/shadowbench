import type { Case, ModelConfig, PromptChange, SearchCandidate, ShadowPrompt, ShadowStrategy, Suite } from '../../shared/types.ts';
import { Cases, Models, Shadows } from '../db.ts';
import { complete, isConfigured } from '../providers/index.ts';
import { normalize } from '../scoring/normalize.ts';
import { quickEval, selectCases } from '../runner.ts';
import { heuristicRewrite, validateTemplate } from './heuristic.ts';
import { describeOptions, PROFILES, searchCandidates, type RewriteOptions } from './profiles.ts';
import { render } from '../util.ts';

const examplesFor = (suiteId: string): Case[] => Cases.list(suiteId).filter((c) => c.isExample);

export function heuristicShadow(suite: Suite, model: ModelConfig, opts?: Partial<RewriteOptions>) {
  const profile = PROFILES[model.family] ?? PROFILES.generic;
  const o: RewriteOptions = { ...profile.defaults, ...opts };
  const ex = examplesFor(suite.id);
  if (!ex.length) o.fewShot = 0;
  const out = heuristicRewrite(suite, ex, o);
  return { ...out, options: o, rationale: `${profile.name} profile: ${describeOptions(o).join(', ')}.` };
}

const META_SYSTEM = `You are an expert prompt engineer who ports production prompts between LLM families.
You rewrite a canonical prompt (tuned for one model) into a "shadow prompt" for a different target model so the target behaves as close as possible to the reference model on the same task.

Hard rules:
- Preserve the task contract exactly: same task, same allowed labels or JSON keys, same output format the downstream parser expects.
- Keep every {{variable}} placeholder exactly as written, and add no new placeholders.
- Do not add facts, examples or policies that are not implied by the canonical prompt (except examples supplied to you).
- Adapt structure, ordering, emphasis and phrasing to the target model family's known preferences.

Return only a JSON object with keys: "system" (string), "user" (string, the user-turn template), "changes" (array of {"transform": short_snake_case, "description": string}), "rationale" (one or two sentences).`;

function metaUser(suite: Suite, model: ModelConfig, ref: ModelConfig | null, examples: Case[], previousError?: string) {
  const profile = PROFILES[model.family] ?? PROFILES.generic;
  const contract =
    suite.taskType === 'classification'
      ? `Classification. Allowed labels: ${suite.labels.join(', ')}. The parser expects exactly one label.`
      : suite.taskType === 'extraction'
        ? `JSON extraction. Required keys: ${suite.fields.join(', ')}. The parser expects one JSON object.`
        : 'Free-form text. The output is compared with a reference answer.';
  return `<reference_model>${ref ? `${ref.label} (${ref.family})` : 'unknown'}</reference_model>
<target_model>${model.label} (${model.family} family)</target_model>
<target_family_guidance>
${profile.guidance.map((g) => `- ${g}`).join('\n')}
</target_family_guidance>
<task_contract>${contract}</task_contract>
<canonical_system_prompt>
${suite.systemPrompt}
</canonical_system_prompt>
<canonical_user_template>
${suite.userTemplate}
</canonical_user_template>
${examples.length ? `<available_examples>\n${examples.slice(0, 3).map((e) => `<example><input>${Object.values(e.vars).join('\n')}</input><output>${e.expected}</output></example>`).join('\n')}\n</available_examples>` : ''}
${previousError ? `<previous_attempt_error>${previousError}</previous_attempt_error>` : ''}
Write the shadow prompt for the target model now.`;
}

export async function llmShadow(suite: Suite, model: ModelConfig, rewriter: ModelConfig) {
  if (rewriter.provider === 'simulated') throw new Error('LLM rewriting needs a real model. Pick a rewriter backed by a configured provider, or use the heuristic strategy.');
  if (!isConfigured(rewriter.provider)) throw new Error(`Rewriter provider "${rewriter.provider}" is not configured.`);
  const ref = Models.get(suite.referenceModelId);
  const ex = examplesFor(suite.id);
  let lastErr: string | undefined;
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await complete(rewriter, META_SYSTEM, metaUser(suite, model, ref, ex, lastErr), 8000);
    const n = normalize({ ...suite, taskType: 'extraction', fields: [] }, res.output);
    let obj: { system?: string; user?: string; changes?: PromptChange[]; rationale?: string } | null = null;
    try {
      const raw = res.output.slice(res.output.indexOf('{'), res.output.lastIndexOf('}') + 1);
      obj = JSON.parse(raw);
    } catch {
      obj = null;
    }
    if (!obj || !n.parsed || typeof obj.system !== 'string' || typeof obj.user !== 'string') {
      lastErr = 'Your previous reply was not a valid JSON object with string "system" and "user" keys.';
      continue;
    }
    const v = validateTemplate(suite.systemPrompt, suite.userTemplate, obj.system, obj.user);
    if (!v.ok) {
      lastErr = `Placeholder mismatch. Missing: ${v.missing.join(', ') || 'none'}. Unexpected: ${v.extra.join(', ') || 'none'}.`;
      continue;
    }
    return {
      systemPrompt: obj.system.trim(),
      userTemplate: obj.user.trim(),
      changes: Array.isArray(obj.changes) ? obj.changes.filter((c) => c && typeof c.transform === 'string').slice(0, 12) : [],
      rationale: typeof obj.rationale === 'string' ? obj.rationale : `Rewritten by ${rewriter.label}.`,
    };
  }
  throw new Error(`Rewriter failed to produce a valid shadow prompt: ${lastErr}`);
}

export async function generateShadow(
  suite: Suite,
  model: ModelConfig,
  strategy: Exclude<ShadowStrategy, 'manual' | 'search'>,
  rewriter?: ModelConfig | null,
): Promise<ShadowPrompt> {
  if (strategy === 'identity') {
    return Shadows.create({ suiteId: suite.id, modelId: model.id, systemPrompt: suite.systemPrompt, userTemplate: suite.userTemplate, strategy: 'identity', rewriterModelId: null, changes: [], rationale: 'Identical to the canonical prompt.' });
  }
  if (strategy === 'llm') {
    if (!rewriter) throw new Error('Choose a rewriter model for the LLM strategy.');
    const out = await llmShadow(suite, model, rewriter);
    return Shadows.create({ suiteId: suite.id, modelId: model.id, ...out, strategy: 'llm', rewriterModelId: rewriter.id });
  }
  const out = heuristicShadow(suite, model);
  return Shadows.create({ suiteId: suite.id, modelId: model.id, systemPrompt: out.systemPrompt, userTemplate: out.userTemplate, changes: out.changes, rationale: out.rationale, strategy: 'heuristic', rewriterModelId: null });
}

/** Evaluate candidate rewrites on a dev sample and activate the best. */
export async function searchShadow(suite: Suite, model: ModelConfig, devSize = 16): Promise<{ best: ShadowPrompt; candidates: SearchCandidate[]; reused: boolean }> {
  const ref = Models.get(suite.referenceModelId);
  if (!ref) throw new Error('Reference model missing');
  if (model.provider !== 'simulated' && !isConfigured(model.provider)) throw new Error(`Provider "${model.provider}" is not configured.`);
  const dev = selectCases(suite, { sampleSize: devSize, seed: 777 });
  const seed = 777;
  // reference answers (reference model × canonical prompt) for agreement
  const refAnswers = new Map<string, string | null>();
  {
    const { callModel } = await import('../providers/index.ts');
    await Promise.all(
      dev.map(async (c) => {
        try {
          const o = await callModel({
            model: ref,
            system: render(suite.systemPrompt, c.vars),
            user: render(suite.userTemplate, c.vars),
            ctx: { suite, case: c, sample: 0, seed, systemTemplate: suite.systemPrompt, userTemplate: suite.userTemplate },
          });
          refAnswers.set(c.id, normalize(suite, o.output).parsed);
        } catch {
          /* skip */
        }
      }),
    );
  }
  const hasExamples = examplesFor(suite.id).length > 0;
  const options = searchCandidates(model.family, hasExamples);
  const candidates: SearchCandidate[] = [];
  const applied = new Map<SearchCandidate, PromptChange[]>();
  const baseline = await quickEval(suite, model, { systemPrompt: suite.systemPrompt, userTemplate: suite.userTemplate }, dev, seed, refAnswers);
  const objective = (m: { accuracy: number | null; agreement: number | null; formatRate: number; costPer1k: number }) =>
    0.45 * (m.agreement ?? 0) + 0.4 * (m.accuracy ?? m.agreement ?? 0) + 0.15 * m.formatRate - 0.05 * Math.max(0, baseline.costPer1k > 0 ? m.costPer1k / baseline.costPer1k - 1 : 0);
  candidates.push({ transforms: ['canonical'], systemPrompt: suite.systemPrompt, userTemplate: suite.userTemplate, ...baseline, objective: objective(baseline) });
  for (const o of options) {
    const out = heuristicShadow(suite, model, o);
    const m = await quickEval(suite, model, out, dev, seed, refAnswers);
    // Label candidates by what the rewriter actually changed, not by requested options
    // (e.g. json_skeleton is a no-op on classification suites).
    const transforms = out.changes.map((c) => (c.transform === 'few_shot' ? `few_shot×${out.options.fewShot}` : c.transform));
    if (!transforms.length) continue;
    const cand: SearchCandidate = { transforms, systemPrompt: out.systemPrompt, userTemplate: out.userTemplate, ...m, objective: objective(m) };
    if (candidates.some((c) => c.systemPrompt === cand.systemPrompt && c.userTemplate === cand.userTemplate)) continue;
    candidates.push(cand);
    applied.set(cand, out.changes);
  }
  candidates.sort((a, b) => b.objective - a.objective);
  const winner = candidates[0];
  const isCanon = winner.transforms[0] === 'canonical';
  // If the winning prompt already exists as a version for this model, activate it instead of
  // stacking a duplicate version (common when the family profile default is already optimal).
  const existing = Shadows.list(suite.id).find((s) => s.modelId === model.id && s.systemPrompt === winner.systemPrompt && s.userTemplate === winner.userTemplate);
  if (existing) {
    Shadows.activate(existing.id);
    return { best: { ...existing, active: true }, candidates, reused: true };
  }
  const best = Shadows.create({
    suiteId: suite.id,
    modelId: model.id,
    systemPrompt: winner.systemPrompt,
    userTemplate: winner.userTemplate,
    strategy: 'search',
    rewriterModelId: null,
    changes: isCanon ? [] : (applied.get(winner) ?? []),
    rationale: isCanon
      ? `Search kept the canonical prompt: no candidate beat it on a ${dev.length}-case dev sample.`
      : `Best of ${candidates.length} candidates on a ${dev.length}-case dev sample (objective ${winner.objective.toFixed(3)} vs canonical ${candidates.find((c) => c.transforms[0] === 'canonical')!.objective.toFixed(3)}).`,
    searchScore: winner.objective,
  });
  return { best, candidates, reused: false };
}
