import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCases, parseCSV, toCSV } from './importer.ts';

test('parseCSV: quotes, escaped quotes, embedded commas and newlines, CRLF', () => {
  const rows = parseCSV('a,b\r\n"x, y","he said ""hi"""\n"multi\nline",2\n\n');
  assert.deepEqual(rows, [
    ['a', 'b'],
    ['x, y', 'he said "hi"'],
    ['multi\nline', '2'],
  ]);
});

test('toCSV round-trips through parseCSV', () => {
  const rows = [
    ['ticket', 'expected'],
    ['comma, inside', 'billing'],
    ['quote " inside', 'bug'],
    ['new\nline', 'other'],
  ];
  assert.deepEqual(parseCSV(toCSV(rows)), rows);
});

test('parseCases csv: expected-column aliases, tags and example flag', () => {
  const cases = parseCases('csv', 'ticket,Label,tags,is_example\nRefund please,billing,money;urgent,yes\nApp crashes,bug,,0');
  assert.deepEqual(cases, [
    { vars: { ticket: 'Refund please' }, expected: 'billing', tags: ['money', 'urgent'], isExample: true },
    { vars: { ticket: 'App crashes' }, expected: 'bug', tags: [], isExample: false },
  ]);
});

test('parseCases jsonl: structured expected values are stored as JSON', () => {
  const [c] = parseCases('jsonl', '{"invoice":"INV-1 total 10","gold":{"total":10}}\n');
  assert.deepEqual(c.vars, { invoice: 'INV-1 total 10' });
  assert.equal(c.expected, '{"total":10}');
});

test('parseCases json: explicit {vars, expected} shape is honoured', () => {
  const [c] = parseCases('json', JSON.stringify([{ vars: { a: 1 }, expected: 'x', tags: ['t'], isExample: true }]));
  assert.deepEqual(c, { vars: { a: '1' }, expected: 'x', tags: ['t'], isExample: true });
});

test('parseCases: helpful errors for bad input', () => {
  assert.throws(() => parseCases('csv', 'only_header'), /header row/);
  assert.throws(() => parseCases('json', '{"a":1}'), /array/);
  assert.throws(() => parseCases('jsonl', '{"a":1}\nnot json'), /Line 2/);
});
