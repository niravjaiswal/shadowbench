import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Family } from '../../shared/types.ts';
import { detectFeatures, parsePrompt } from './analyze.ts';
import { heuristicRewrite, validateTemplate } from './heuristic.ts';
import { PROFILES, searchCandidates } from './profiles.ts';
import { kase, suite } from '../test-helpers.ts';

const FAMILIES = Object.keys(PROFILES) as Family[];

const extraction = suite({
  taskType: 'extraction',
  labels: [],
  fields: ['vendor', 'total', 'due_date'],
  systemPrompt: 'You extract invoice data for the {{team}} team.\n\n<rules>Return JSON with vendor, total and due_date.</rules>',
  userTemplate: '<invoice>{{invoice}}</invoice>',
});

const freeform = suite({
  taskType: 'freeform',
  labels: [],
  systemPrompt: '',
  userTemplate: 'Incident report:\n{{report}}\n\nSummarize the incident above in two sentences for an executive audience.',
});

test('every family profile preserves template variables exactly', () => {
  for (const s of [suite(), extraction, freeform]) {
    for (const f of FAMILIES) {
      const out = heuristicRewrite(s, [], PROFILES[f].defaults);
      const v = validateTemplate(s.systemPrompt, s.userTemplate, out.systemPrompt, out.userTemplate);
      assert.ok(v.ok, `${s.taskType}/${f}: missing ${v.missing} extra ${v.extra}`);
    }
  }
});

test('every search candidate preserves variables too', () => {
  for (const f of FAMILIES) {
    for (const o of searchCandidates(f, true)) {
      const out = heuristicRewrite(suite(), [kase(99, { isExample: true })], o);
      assert.ok(validateTemplate(suite().systemPrompt, suite().userTemplate, out.systemPrompt, out.userTemplate).ok, `${f} ${JSON.stringify(o)}`);
    }
  }
});

test('Claude profile adds XML sections, a label list and an output contract', () => {
  const out = heuristicRewrite(suite(), [], PROFILES.anthropic.defaults);
  assert.match(out.systemPrompt, /<instructions>[\s\S]*<\/instructions>/);
  for (const l of suite().labels) assert.ok(out.systemPrompt.includes(l), `label ${l} listed`);
  const t = out.changes.map((c) => c.transform);
  assert.ok(t.includes('xml_sections') && t.includes('label_enum') && t.includes('format_lock'), t.join(','));
  assert.ok(!/helpful/i.test(out.systemPrompt), 'fluff trimmed from the role line');
});

test('few-shot pulls worked examples from cases flagged as examples', () => {
  const ex = [kase(1, { isExample: true, vars: { ticket: 'I was double charged' }, expected: 'billing' })];
  const out = heuristicRewrite(suite(), ex, { ...PROFILES.meta.defaults, fewShot: 1 });
  assert.ok((out.systemPrompt + out.userTemplate).includes('I was double charged'));
  assert.ok(out.changes.some((c) => c.transform === 'few_shot'));
});

test('instruction recency restates the task after the input', () => {
  const out = heuristicRewrite(suite(), [], { ...PROFILES.generic.defaults, recency: true });
  const user = out.userTemplate;
  assert.ok(user.indexOf('{{ticket}}') < user.length - 20, 'something follows the input');
});

test('validateTemplate reports missing and invented variables', () => {
  assert.deepEqual(validateTemplate('{{a}}', '{{b}}', '{{a}}', '{{c}}'), { ok: false, missing: ['b'], extra: ['c'] });
  assert.deepEqual(validateTemplate('{{a}}', '', '', '{{ a }}'), { ok: true, missing: [], extra: [] });
});

test('detectFeatures sees structure that the rewrite added', () => {
  const before = detectFeatures(suite().systemPrompt, suite().userTemplate, suite());
  const out = heuristicRewrite(suite(), [], PROFILES.anthropic.defaults);
  const after = detectFeatures(out.systemPrompt, out.userTemplate, suite());
  assert.ok(after.xml_tags > before.xml_tags);
  assert.ok(after.label_enum > before.label_enum);
  assert.ok(after.output_contract > before.output_contract);
});

test('parsePrompt separates role, instructions and format', () => {
  const doc = parsePrompt(suite().systemPrompt, suite().userTemplate);
  assert.ok(doc.role.some((r) => /support assistant/.test(r)));
  assert.ok(doc.instructions.some((r) => /pick the best category/i.test(r)));
  assert.ok(doc.format.some((r) => /category name/i.test(r)));
});
