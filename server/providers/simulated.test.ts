import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectFeatures } from '../rewrite/analyze.ts';
import { heuristicRewrite } from '../rewrite/heuristic.ts';
import { PROFILES } from '../rewrite/profiles.ts';
import { kase, model, suite } from '../test-helpers.ts';

process.env.SIM_SPEED = '0'; // read at module load, so import after setting it
const { simFit, simulate } = await import('./simulated.ts');

const claudeLike = model({
  id: 'sim:claude',
  family: 'anthropic',
  sim: { skill: 0.95, prefs: { xml_tags: 0.9, output_contract: 0.5, label_enum: 0.4, markdown_headers: -0.15 }, chattiness: 0.4, ttftMs: 500, tps: 100 },
});

const s = suite();
const ctx = (i: number, sample = 0) => ({ suite: s, case: kase(i), sample, seed: 1, systemTemplate: s.systemPrompt, userTemplate: s.userTemplate });

test('simulate is deterministic for the same model, prompt, case, sample and seed', async () => {
  const a = await simulate(claudeLike, s.systemPrompt, 'Ticket:\nhello', ctx(3));
  const b = await simulate(claudeLike, s.systemPrompt, 'Ticket:\nhello', ctx(3));
  assert.deepEqual(a, b);
});

test('simulate reports plausible usage and latency', async () => {
  const o = await simulate(claudeLike, s.systemPrompt, 'Ticket:\nhello', ctx(1));
  assert.ok(o.inputTokens > 10 && o.outputTokens >= 1);
  assert.ok(o.latencyMs > 0);
  assert.equal(typeof o.output, 'string');
});

test('a prompt rewritten for the family fits the simulated model better', () => {
  const shadow = heuristicRewrite(s, [], PROFILES.anthropic.defaults);
  const before = simFit(claudeLike.sim!, detectFeatures(s.systemPrompt, s.userTemplate, s), 'classification');
  const after = simFit(claudeLike.sim!, detectFeatures(shadow.systemPrompt, shadow.userTemplate, s), 'classification');
  assert.ok(after > before, `fit ${before} → ${after}`);
});

test('better fit means more correct answers over many cases', async () => {
  const shadow = heuristicRewrite(s, [], PROFILES.anthropic.defaults);
  let base = 0;
  let shad = 0;
  for (let i = 0; i < 200; i++) {
    const c = kase(i);
    const b = await simulate(claudeLike, s.systemPrompt, s.userTemplate, { suite: s, case: c, sample: 0, seed: 1, systemTemplate: s.systemPrompt, userTemplate: s.userTemplate });
    const sh = await simulate(claudeLike, shadow.systemPrompt, shadow.userTemplate, { suite: s, case: c, sample: 0, seed: 1, systemTemplate: shadow.systemPrompt, userTemplate: shadow.userTemplate });
    if (b.output.toLowerCase().includes('billing')) base++;
    if (sh.output.toLowerCase().includes('billing')) shad++;
  }
  assert.ok(shad > base, `shadow ${shad} vs baseline ${base} of 200`);
});
