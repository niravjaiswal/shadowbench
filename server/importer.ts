import type { Case } from '../shared/types.ts';

type CaseSeed = Omit<Case, 'id' | 'suiteId' | 'idx'>;
const EXPECTED_KEYS = ['expected', 'label', 'answer', 'output', 'target', 'gold'];

export function parseCSV(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      cell = '';
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c !== '')) rows.push(row);
  return rows;
}

function fromObject(o: Record<string, unknown>): CaseSeed {
  if (o.vars && typeof o.vars === 'object') {
    return {
      vars: Object.fromEntries(Object.entries(o.vars as Record<string, unknown>).map(([k, v]) => [k, String(v)])),
      expected: o.expected === undefined || o.expected === null ? null : typeof o.expected === 'string' ? o.expected : JSON.stringify(o.expected),
      tags: Array.isArray(o.tags) ? o.tags.map(String) : [],
      isExample: !!(o.isExample ?? o.is_example),
    };
  }
  const vars: Record<string, string> = {};
  let expected: string | null = null;
  let tags: string[] = [];
  let isExample = false;
  for (const [k, v] of Object.entries(o)) {
    const lk = k.toLowerCase();
    if (EXPECTED_KEYS.includes(lk)) expected = v === null || v === undefined || v === '' ? null : typeof v === 'string' ? v : JSON.stringify(v);
    else if (lk === 'tags') tags = Array.isArray(v) ? v.map(String) : String(v).split(/[;|]/).map((s) => s.trim()).filter(Boolean);
    else if (lk === 'is_example' || lk === 'isexample') isExample = ['1', 'true', 'yes'].includes(String(v).toLowerCase());
    else vars[k] = typeof v === 'string' ? v : JSON.stringify(v);
  }
  return { vars, expected, tags, isExample };
}

export function parseCases(format: 'csv' | 'jsonl' | 'json', text: string): CaseSeed[] {
  if (format === 'csv') {
    const rows = parseCSV(text.trim());
    if (rows.length < 2) throw new Error('CSV needs a header row and at least one data row.');
    const [head, ...body] = rows;
    return body.map((r) => fromObject(Object.fromEntries(head.map((h, i) => [h.trim(), r[i] ?? '']))));
  }
  if (format === 'json') {
    const arr = JSON.parse(text);
    if (!Array.isArray(arr)) throw new Error('JSON import expects an array of objects.');
    return arr.map((o) => fromObject(o));
  }
  return text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l, i) => {
      try {
        return fromObject(JSON.parse(l));
      } catch {
        throw new Error(`Line ${i + 1} is not valid JSON.`);
      }
    });
}

export function toCSV(rows: (string | number | boolean | null)[][]): string {
  return rows
    .map((r) =>
      r
        .map((v) => {
          const s = v === null || v === undefined ? '' : String(v);
          return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
        })
        .join(','),
    )
    .join('\n');
}
