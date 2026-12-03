import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compare, fieldMatch, normalize, normalizeClassification, normalizeExpected, normalizeExtraction, normalizeFreeform, rougeL } from './normalize.ts';
import { LABELS, suite } from '../test-helpers.ts';

test('classification: bare label is parsed and format-compliant', () => {
  assert.deepEqual(normalizeClassification('billing', LABELS), { parsed: 'billing', formatOk: true });
  assert.deepEqual(normalizeClassification('  BILLING  ', LABELS), { parsed: 'billing', formatOk: true });
});

test('classification: trailing punctuation parses but counts as format drift', () => {
  assert.deepEqual(normalizeClassification('Billing.', LABELS), { parsed: 'billing', formatOk: false });
});

test('classification: answer line with spaces maps to the underscored label', () => {
  assert.deepEqual(normalizeClassification('Reasoning here.\nAnswer: feature request', LABELS), { parsed: 'feature_request', formatOk: true });
  // a "Category:" line parses, but only "Answer:" honours the answer-line contract
  assert.deepEqual(normalizeClassification('Category: Billing', LABELS), { parsed: 'billing', formatOk: false });
});

test('classification: label wrapped in prose is recovered as drift', () => {
  assert.deepEqual(normalizeClassification('The best category for this is **billing**.', LABELS), { parsed: 'billing', formatOk: false });
});

test('classification: several labels mentioned → the tagged one wins', () => {
  assert.equal(normalizeClassification('Not really a bug.\nCategory: billing', LABELS).parsed, 'billing');
});

test('classification: several labels and no tag → unparseable', () => {
  assert.equal(normalizeClassification('Could be billing or a bug.', LABELS).parsed, null);
});

test('classification: label match respects word boundaries', () => {
  assert.equal(normalizeClassification('debugging tips please', LABELS).parsed, null);
});

test('extraction: strict JSON is canonicalized (key order, case, number rounding)', () => {
  assert.deepEqual(normalizeExtraction('{"b":" X ","a":1.234}'), { parsed: '{"a":1.23,"b":"x"}', formatOk: true });
});

test('extraction: fenced or prose-wrapped JSON parses but is format drift', () => {
  assert.deepEqual(normalizeExtraction('```json\n{"a": 1}\n```'), { parsed: '{"a":1}', formatOk: false });
  assert.deepEqual(normalizeExtraction('Here you go: {"a": 1} hope that helps'), { parsed: '{"a":1}', formatOk: false });
});

test('extraction: arrays, broken JSON and plain text are unparseable', () => {
  assert.equal(normalizeExtraction('[1,2]').parsed, null);
  assert.equal(normalizeExtraction('{"a": }').parsed, null);
  assert.equal(normalizeExtraction('no json here').parsed, null);
});

test('freeform: preamble and outro are stripped and flagged', () => {
  assert.deepEqual(normalizeFreeform("Here's a summary:\nThe database failed over."), { parsed: 'The database failed over.', formatOk: false });
  assert.deepEqual(normalizeFreeform('The database failed over.\n\nLet me know if you need more.'), { parsed: 'The database failed over.', formatOk: false });
  assert.deepEqual(normalizeFreeform('The database failed over.'), { parsed: 'The database failed over.', formatOk: true });
  assert.deepEqual(normalizeFreeform('   '), { parsed: null, formatOk: false });
});

test('normalize dispatches on task type', () => {
  assert.equal(normalize(suite(), 'bug').parsed, 'bug');
  assert.equal(normalize(suite({ taskType: 'extraction' }), '{"x":1}').parsed, '{"x":1}');
  assert.equal(normalize(suite({ taskType: 'freeform' }), 'Sure! Here it is: done').parsed, 'done');
});

test('normalizeExpected puts gold answers in the same space as parsed outputs', () => {
  assert.equal(normalizeExpected(suite(), ' Billing '), 'billing');
  assert.equal(normalizeExpected(suite({ taskType: 'extraction' }), '{"B":2,"a":"Y"}'), '{"B":2,"a":"y"}');
  assert.equal(normalizeExpected(suite(), ''), null);
  assert.equal(normalizeExpected(suite(), null), null);
});

test('rougeL: identical, disjoint and partial overlap', () => {
  assert.equal(rougeL('the cat sat', 'the cat sat'), 1);
  assert.equal(rougeL('alpha beta', 'gamma delta'), 0);
  assert.ok(Math.abs(rougeL('the cat sat', 'the cat ran') - 2 / 3) < 1e-9);
  assert.equal(rougeL('', 'x'), 0);
});

test('fieldMatch: fraction of named fields that agree', () => {
  const a = JSON.stringify({ vendor: 'acme', total: 10, date: '2026-01-01' });
  const b = JSON.stringify({ vendor: 'acme', total: 12, date: '2026-01-01' });
  assert.ok(Math.abs(fieldMatch(a, b, ['vendor', 'total', 'date']) - 2 / 3) < 1e-9);
  assert.equal(fieldMatch(a, b, ['vendor']), 1);
  assert.equal(fieldMatch('not json', b, ['vendor']), 0);
});

test('compare: null handling and per-task matching', () => {
  const cls = suite();
  assert.equal(compare(cls, null, null), null, 'two unparseable answers are not evidence either way');
  assert.deepEqual(compare(cls, 'billing', null), { score: 0, match: false });
  assert.deepEqual(compare(cls, 'billing', 'billing'), { score: 1, match: true });
  const ext = suite({ taskType: 'extraction', fields: ['a', 'b'] });
  assert.equal(compare(ext, '{"a":1,"b":2}', '{"a":1,"b":3}')!.match, false);
  assert.equal(compare(ext, '{"a":1,"b":2}', '{"b":2,"a":1}')!.match, true);
  const free = suite({ taskType: 'freeform', passThreshold: 0.5 });
  assert.equal(compare(free, 'db failed over at noon', 'the db failed over at noon')!.match, true);
});
