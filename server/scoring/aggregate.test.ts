import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ModelSummary, Run, VariantMetrics } from '../../shared/types.ts';
import { caseRows, recommend, summarizeRun, variantMetrics } from './aggregate.ts';
import { kase, model, result, suite } from '../test-helpers.ts';

type Partial_ = Omit<ModelSummary, 'recommendation' | 'reason'>;
const vm = {} as VariantMetrics;

function summary(delta: Partial<NonNullable<ModelSummary['delta']>>, flips: Partial<NonNullable<ModelSummary['flips']>>, over: Partial<Partial_> = {}): Partial_ {
  return {
    modelId: 'm',
    label: 'M',
    family: 'generic',
    provider: 'simulated',
    isReference: false,
    baseline: vm,
    shadow: vm,
    delta: { accuracy: 0, agreement: 0, formatRate: 0, costPer1k: 0, costPct: 0, latencyP50: 0, avgInputTokens: 0, ...delta },
    flips: { fixed: 0, broken: 0, pairs: 40, mcnemarP: null, ...flips },
    ...over,
  };
}

test('recommend: the reference model is never re-judged', () => {
  assert.equal(recommend(summary({ accuracy: -0.5 }, {}, { isReference: true })).recommendation, 'reference');
});

test('recommend: missing an arm is inconclusive', () => {
  assert.equal(recommend(summary({}, {}, { shadow: null })).recommendation, 'inconclusive');
});

test('recommend: significant accuracy gain at modest cost → adopt', () => {
  const r = recommend(summary({ accuracy: 0.2, agreement: 0.1, costPct: 0.1, costPer1k: 0.01 }, { fixed: 9, broken: 1, mcnemarP: 0.02 }));
  assert.equal(r.recommendation, 'adopt');
  assert.match(r.reason, /\+20\.0pt accuracy/);
});

test('recommend: big relative cost jump makes a real gain a business call', () => {
  const r = recommend(summary({ accuracy: 0.2, costPct: 0.6, costPer1k: 0.4 }, { fixed: 9, broken: 1, mcnemarP: 0.02 }));
  assert.equal(r.recommendation, 'inconclusive');
  assert.match(r.reason, /business call/);
});

test('recommend: large relative but trivial absolute cost does not block adoption', () => {
  const r = recommend(summary({ accuracy: 0.2, costPct: 0.8, costPer1k: 0.01 }, { fixed: 9, broken: 1, mcnemarP: 0.02 }));
  assert.equal(r.recommendation, 'adopt');
});

test('recommend: accuracy drop with more breaks than fixes → reject', () => {
  assert.equal(recommend(summary({ accuracy: -0.1 }, { fixed: 1, broken: 5, mcnemarP: 0.2 })).recommendation, 'reject');
});

test('recommend: small noisy difference → inconclusive', () => {
  const r = recommend(summary({ accuracy: 0.02, agreement: 0.01 }, { fixed: 3, broken: 2, mcnemarP: 1 }));
  assert.equal(r.recommendation, 'inconclusive');
  assert.match(r.reason, /not significant/);
});

test('recommend: strong agreement gain with lopsided flips adopts without p < 0.1', () => {
  assert.equal(recommend(summary({ accuracy: 0.01, agreement: 0.06 }, { fixed: 4, broken: 1, mcnemarP: 0.38 })).recommendation, 'adopt');
});

test('recommend: unlabeled suites can adopt on agreement alone', () => {
  assert.equal(recommend(summary({ accuracy: null, agreement: 0.1 }, { mcnemarP: 0.05 })).recommendation, 'adopt');
});

test('variantMetrics: errors excluded from accuracy and latency but counted', () => {
  const m = variantMetrics([
    result({ correct: true, latencyMs: 100, cost: 0.002 }),
    result({ correct: false, latencyMs: 300, cost: 0.002, formatOk: false }),
    result({ correct: null, error: 'timeout', latencyMs: 9999, cost: 0 }),
  ])!;
  assert.equal(m.n, 3);
  assert.equal(m.accuracy, 0.5);
  assert.equal(m.errorRate, 1 / 3);
  assert.equal(m.formatRate, 0.5);
  assert.equal(m.latencyP50, 200);
  assert.ok(Math.abs(m.costPer1k - 2) < 1e-9, 'avg cost per successful call × 1000');
  assert.equal(variantMetrics([]), null);
});

function run(modelIds: string[]): Run {
  return {
    id: 'run',
    suiteId: 'su_test',
    name: 'r',
    status: 'completed',
    config: { modelIds, variants: ['baseline', 'shadow'], sampleSize: null, repeats: 1, concurrency: 4, useCache: true, seed: 1 },
    simulated: true,
    referenceModelId: 'ref',
    totalJobs: 0,
    doneJobs: 0,
    errorJobs: 0,
    totalCost: 0,
    createdAt: '',
    finishedAt: null,
    error: null,
    prompts: {},
  };
}

test('summarizeRun: flips, McNemar and the portability headline from paired results', () => {
  const rs = [];
  for (let i = 0; i < 10; i++) {
    // reference: always right on the canonical prompt
    rs.push(result({ modelId: 'ref', variant: 'baseline', caseId: `c${i}`, correct: true }));
    rs.push(result({ modelId: 'ref', variant: 'shadow', caseId: `c${i}`, correct: true }));
    // other model: right on 4/10 with the same prompt, 9/10 with its shadow (5 fixed, 0 broken)
    rs.push(result({ modelId: 'b', variant: 'baseline', caseId: `c${i}`, correct: i < 4, parsed: i < 4 ? 'billing' : 'bug', agreeRef: i < 4 }));
    rs.push(result({ modelId: 'b', variant: 'shadow', caseId: `c${i}`, correct: i < 9, parsed: i < 9 ? 'billing' : 'bug', agreeRef: i < 9 }));
  }
  const s = summarizeRun(run(['ref', 'b']), suite(), rs, [model({ id: 'ref' }), model({ id: 'b' })]);
  const b = s.models.find((m) => m.modelId === 'b')!;
  assert.deepEqual({ fixed: b.flips!.fixed, broken: b.flips!.broken, pairs: b.flips!.pairs }, { fixed: 5, broken: 0, pairs: 10 });
  assert.ok(Math.abs(b.flips!.mcnemarP! - 0.0625) < 1e-12);
  assert.ok(Math.abs(b.delta!.accuracy! - 0.5) < 1e-9);
  assert.equal(b.recommendation, 'adopt');
  assert.equal(s.models.find((m) => m.modelId === 'ref')!.recommendation, 'reference');
  assert.ok(Math.abs(s.headline.portabilityGap! - 0.6) < 1e-9, 'ref 100% vs other 40% on the same prompt');
  assert.ok(Math.abs(s.headline.gapClosed! - 5 / 6) < 1e-9, 'shadow recovers 50 of the 60 points');
  assert.equal(s.agreement.baseline!.models.length, 2);
});

test('caseRows: per-case fixed/broken lists and answer spread', () => {
  const rs = [
    result({ modelId: 'b', variant: 'baseline', caseId: 'c0', correct: false, parsed: 'bug' }),
    result({ modelId: 'b', variant: 'shadow', caseId: 'c0', correct: true, parsed: 'billing' }),
    result({ modelId: 'c', variant: 'baseline', caseId: 'c0', correct: true, parsed: 'billing' }),
    result({ modelId: 'c', variant: 'shadow', caseId: 'c0', correct: false, parsed: 'other' }),
  ];
  const [row] = caseRows([kase(0), kase(1)], rs);
  assert.deepEqual(row.fixed, ['b']);
  assert.deepEqual(row.broken, ['c']);
  assert.equal(row.disagreement, 3);
});
