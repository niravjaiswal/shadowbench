import { test } from 'node:test';
import assert from 'node:assert/strict';
import { estTokens, pLimit, quantile, render, rng, seedFrom, sleep, templateVars } from './util.ts';

test('templateVars: unique names, tolerant of spacing, dots and dashes', () => {
  assert.deepEqual(templateVars('{{a}} {{ b }} {{a}} {{c.d}} {{e-f}} {{ 9bad }} {not}'), ['a', 'b', 'c.d', 'e-f']);
});

test('render: fills known variables and leaves unknown ones intact', () => {
  assert.equal(render('Hi {{ name }}, re: {{topic}}', { name: 'Ada' }), 'Hi Ada, re: {{topic}}');
  assert.equal(render('{{x}}{{x}}', { x: '$1' }), '$1$1', 'replacement text is literal, not a regex pattern');
});

test('quantile: linear interpolation over a sorted array', () => {
  assert.equal(quantile([], 0.5), 0);
  assert.equal(quantile([10], 0.95), 10);
  assert.equal(quantile([1, 2, 3, 4], 0.5), 2.5);
  assert.equal(quantile([0, 10], 0.95), 9.5);
});

test('rng: deterministic per seed, in [0, 1)', () => {
  const a = rng(42);
  const b = rng(42);
  const xs = Array.from({ length: 1000 }, () => a());
  assert.deepEqual(xs.slice(0, 5), Array.from({ length: 5 }, () => b()));
  assert.ok(xs.every((x) => x >= 0 && x < 1));
  const m = xs.reduce((s, x) => s + x, 0) / xs.length;
  assert.ok(Math.abs(m - 0.5) < 0.05, `mean ${m} should be near 0.5`);
  assert.notEqual(rng(1)(), rng(2)());
});

test('seedFrom: stable 32-bit seed', () => {
  assert.equal(seedFrom('abc'), seedFrom('abc'));
  assert.notEqual(seedFrom('abc'), seedFrom('abd'));
  assert.ok(Number.isInteger(seedFrom('x')) && seedFrom('x') >= 0 && seedFrom('x') < 2 ** 32);
});

test('estTokens: ~4 chars per token, never zero', () => {
  assert.equal(estTokens(''), 1);
  assert.equal(estTokens('abcdefgh'), 2);
});

test('pLimit: never runs more than n tasks at once and keeps every result', async () => {
  const limit = pLimit(3);
  let active = 0;
  let peak = 0;
  const out = await Promise.all(
    Array.from({ length: 12 }, (_, i) =>
      limit(async () => {
        active++;
        peak = Math.max(peak, active);
        await sleep(2);
        active--;
        return i;
      }),
    ),
  );
  assert.equal(peak, 3);
  assert.deepEqual(out, Array.from({ length: 12 }, (_, i) => i));
});

test('pLimit: a rejected task does not stall the queue', async () => {
  const limit = pLimit(1);
  const results = await Promise.allSettled([limit(async () => Promise.reject(new Error('boom'))), limit(async () => 'ok')]);
  assert.equal(results[0].status, 'rejected');
  assert.deepEqual(results[1], { status: 'fulfilled', value: 'ok' });
});
