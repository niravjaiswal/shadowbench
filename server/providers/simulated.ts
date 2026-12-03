/**
 * Deterministic model simulator — a toy model of *prompt sensitivity*, for demos and
 * pipeline testing. It is NOT real model behavior and every run that uses it is
 * labeled SIMULATED in the API and UI.
 *
 * How it works: each simulated model has a skill level and preferences over prompt
 * features (XML tags, few-shot, explicit output contract, ...). Features are detected
 * from the actual prompt text, so editing a prompt changes results. Case difficulty is
 * shared across models (correlated errors); wrong answers prefer a shared "confuser"
 * label (models make the same mistakes). Seeds = hash(model, prompt, case, sample).
 */
import type { Case, ModelConfig, PromptFeature, SimProfile, Suite } from '../../shared/types.ts';
import { detectFeatures } from '../rewrite/analyze.ts';
import { estTokens, rng, seedFrom, sleep } from '../util.ts';
import type { CallOutput } from './index.ts';

const SPEED = Number(process.env.SIM_SPEED ?? 0.05); // fraction of simulated latency actually waited

const DEFAULT_SIM: SimProfile = { skill: 0.85, prefs: {}, chattiness: 0.3, ttftMs: 400, tps: 90 };

const INAPPLICABLE: Record<string, PromptFeature[]> = {
  classification: ['json_skeleton'],
  extraction: ['label_enum', 'answer_line'],
  freeform: ['label_enum', 'json_skeleton', 'answer_line'],
};

export function simFit(sim: SimProfile, feats: Record<PromptFeature, number>, taskType = 'classification'): number {
  let raw = 0;
  let maxPos = 0;
  const skip = INAPPLICABLE[taskType] ?? [];
  for (const [k, w] of Object.entries(sim.prefs) as [PromptFeature, number][]) {
    if (skip.includes(k)) continue;
    raw += w * (feats[k] ?? 0);
    if (w > 0) maxPos += w;
  }
  return Math.max(-0.6, Math.min(1, raw / (maxPos || 1)));
}

function gauss(r: () => number) {
  const u = Math.max(1e-9, r());
  const v = r();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

const pick = <T>(r: () => number, xs: T[]): T => xs[Math.floor(r() * xs.length) % xs.length];

function confuser(c: Case, labels: string[], correct: string, r: () => number): string {
  const others = labels.filter((l) => l.toLowerCase() !== correct.toLowerCase());
  if (!others.length) return correct;
  // 70%: shared confuser for this case (models make the same mistake); 30%: model-specific
  const shared = rng(seedFrom(`confuser:${c.id}`));
  return r() < 0.7 ? others[Math.floor(shared() * others.length)] : pick(r, others);
}

function perturbJson(obj: Record<string, unknown>, r: () => number): Record<string, unknown> {
  const out = { ...obj };
  const keys = Object.keys(out);
  const n = 1 + (r() < 0.35 ? 1 : 0);
  for (let i = 0; i < n; i++) {
    const k = pick(r, keys);
    const v = out[k];
    if (typeof v === 'number') out[k] = r() < 0.5 ? `$${v.toLocaleString('en-US', { minimumFractionDigits: 2 })}` : Math.round(v);
    else if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) {
      const [y, m, d] = v.split('-');
      out[k] = r() < 0.5 ? `${m}/${d}/${y}` : `${d}.${m}.${y}`;
    } else if (typeof v === 'string' && v.length > 6) out[k] = r() < 0.5 ? v.split(/\s+/).slice(0, -1).join(' ') || null : v.toUpperCase();
    else out[k] = null;
  }
  return out;
}

const SYNONYMS: [RegExp, string][] = [
  [/\bcaused\b/, 'triggered'],
  [/\bfailed\b/, 'broke'],
  [/\bcustomers\b/, 'users'],
  [/\brestored\b/, 'recovered'],
  [/\bafter\b/, 'following'],
  [/\bincreased\b/, 'rose'],
  [/\bdeployment\b/, 'release'],
];

function paraphrase(s: string, r: () => number, strength: number): string {
  let out = s;
  for (const [re, rep] of SYNONYMS) if (r() < strength) out = out.replace(re, rep);
  if (r() < strength * 0.6) {
    const w = out.split(' ');
    if (w.length > 12) w.splice(Math.floor(w.length * (0.4 + r() * 0.4)), 2);
    out = w.join(' ');
  }
  return out;
}

const REASONS = [
  'The message mainly concerns this topic based on its key request.',
  'The primary intent is clear from the first sentence.',
  'Key phrases point to this category over the alternatives.',
];

export async function simulate(
  model: ModelConfig,
  system: string,
  user: string,
  ctx: { suite: Suite; case: Case; sample: number; seed: number; systemTemplate?: string; userTemplate?: string },
): Promise<CallOutput> {
  const sim = model.sim ?? DEFAULT_SIM;
  const { suite, case: c } = ctx;
  const sysT = ctx.systemTemplate ?? system;
  const userT = ctx.userTemplate ?? user;
  const feats = detectFeatures(sysT, userT, suite);
  const fit = simFit(sim, feats, suite.taskType);
  const p = sim.skill * (fit >= 0 ? 0.7 + 0.3 * Math.sqrt(fit) : 0.7 + 0.3 * fit);
  const d = rng(seedFrom(`difficulty:${c.id}`))();
  const pCase = Math.max(0.02, Math.min(0.995, 1 - (1 - p) * (0.35 + 1.95 * d * d)));
  const r = rng(seedFrom([model.id, sysT, userT, c.id, ctx.sample, ctx.seed].join('|')));
  const correct = r() < pCase;

  let pViol =
    sim.chattiness *
    (1 - 0.82 * feats.output_contract) *
    (1 - 0.4 * feats.few_shot) *
    (1 - 0.3 * Math.max(feats.label_enum, feats.json_skeleton)) *
    (fit < 0.25 ? 1.25 : 1);
  pViol = Math.max(0.005, Math.min(0.95, pViol));
  const violate = r() < pViol;

  let output = '';
  const expected = c.expected ?? '';
  if (suite.taskType === 'classification') {
    const label = correct ? expected : confuser(c, suite.labels, expected, r);
    if (feats.answer_line > 0) {
      output = `${pick(r, REASONS)}\nAnswer: ${label}`;
    } else if (violate) {
      const other = confuser(c, suite.labels, label, r);
      const forms = [
        `The best category for this is **${label}**.`,
        `Category: ${label[0].toUpperCase()}${label.slice(1)}\n\nReason: ${pick(r, REASONS)}`,
        `${label}.\n\nThis was chosen because ${pick(r, REASONS).toLowerCase()}`,
        `This could be ${other} or ${label} — it is ambiguous without more context.`,
      ];
      output = pick(r, forms);
    } else output = r() < 0.15 ? label.toUpperCase() : label;
  } else if (suite.taskType === 'extraction') {
    let obj: Record<string, unknown> = {};
    try {
      obj = JSON.parse(expected);
    } catch {
      obj = {};
    }
    const val = correct ? obj : perturbJson(obj, r);
    const json = JSON.stringify(val, null, r() < 0.5 ? 2 : undefined);
    if (violate) output = pick(r, [`\`\`\`json\n${json}\n\`\`\``, `Here is the extracted data:\n\n${json}`, `${json}\n\nLet me know if you need anything else!`]);
    else output = json;
  } else {
    const src = Object.values(c.vars).join(' ');
    const lead = src.split(/(?<=[.!?])\s+/).slice(0, 2).join(' ').split(' ').slice(0, 28).join(' ');
    const body = correct ? paraphrase(expected, r, 0.35) : r() < 0.5 ? lead : paraphrase(expected, r, 0.9).split(' ').slice(0, 12).join(' ') + ' ' + lead.split(' ').slice(0, 10).join(' ');
    output = violate ? pick(r, [`Here's a one-sentence summary: ${body}`, `**Summary:** ${body}`, `Summary\n\n${body}\n\nLet me know if you'd like more detail.`]) : body;
  }

  const inputTokens = estTokens(system) + estTokens(user) + 8;
  const reasoning = sim.reasoningTokens ? Math.round(sim.reasoningTokens * (0.6 + 0.8 * r())) : 0;
  const answerLineExtra = feats.answer_line > 0 ? 25 : 0;
  const outputTokens = estTokens(output) + reasoning + answerLineExtra;
  const latencyMs = Math.max(
    80,
    (sim.ttftMs * (1 + inputTokens / 6000) + (outputTokens / sim.tps) * 1000) * Math.exp(0.22 * gauss(r)),
  );
  if (SPEED > 0) await sleep(Math.min(450, latencyMs * SPEED));
  return { output, inputTokens, outputTokens, latencyMs, stopReason: 'end_turn' };
}
