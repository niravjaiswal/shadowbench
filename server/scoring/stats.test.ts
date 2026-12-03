import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fleissKappa, mcnemarExact, wilson } from './stats.ts';

const close = (a: number, b: number, eps = 1e-4) => assert.ok(Math.abs(a - b) < eps, `${a} ≉ ${b}`);

test('wilson: empty sample has no interval', () => {
  assert.equal(wilson(0, 0), null);
});

test('wilson: 5/10 matches the textbook 95% interval', () => {
  const [lo, hi] = wilson(5, 10)!;
  close(lo, 0.2366);
  close(hi, 0.7634);
});

test('wilson: stays inside [0, 1] at the extremes', () => {
  const [lo0, hi0] = wilson(0, 10)!;
  assert.equal(lo0, 0);
  close(hi0, 0.2775);
  const [lo1, hi1] = wilson(10, 10)!;
  close(lo1, 0.7225);
  assert.equal(hi1, 1);
});

test('wilson: interval narrows as n grows', () => {
  const [a, b] = wilson(50, 100)!;
  const [c, d] = wilson(500, 1000)!;
  assert.ok(d - c < b - a);
});

test('mcnemarExact: no discordant pairs → undefined', () => {
  assert.equal(mcnemarExact(0, 0), null);
});

test('mcnemarExact: balanced flips are not significant', () => {
  assert.equal(mcnemarExact(5, 5), 1);
});

test('mcnemarExact: exact binomial tails', () => {
  close(mcnemarExact(10, 0)!, 2 * 0.5 ** 10, 1e-12); // 0.001953125
  close(mcnemarExact(6, 1)!, 0.125, 1e-12); // 2 * (1 + 7) / 128
  assert.equal(mcnemarExact(6, 1), mcnemarExact(1, 6), 'two-sided test is symmetric');
});

test('fleissKappa: perfect agreement across categories is 1', () => {
  assert.equal(fleissKappa([['a', 'a', 'a'], ['b', 'b', 'b'], ['a', 'a', 'a']]), 1);
});

test('fleissKappa: chance-level agreement is 0', () => {
  // two raters; agree on half the items, marginals 50/50 → P̄ = Pe = 0.5
  close(fleissKappa([['a', 'a'], ['a', 'b'], ['b', 'b'], ['b', 'a']])!, 0);
});

test('fleissKappa: needs at least two comparable items', () => {
  assert.equal(fleissKappa([['a', 'a']]), null);
  assert.equal(fleissKappa([['a'], ['b']]), null);
});

test('fleissKappa: everyone always says the same single label → 1, not NaN', () => {
  assert.equal(fleissKappa([['a', 'a'], ['a', 'a']]), 1);
});
