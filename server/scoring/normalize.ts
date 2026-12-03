import type { Suite } from '../../shared/types.ts';
import { escapeRe } from '../rewrite/analyze.ts';

export interface Normalized {
  parsed: string | null;
  formatOk: boolean;
}

const labelRe = (l: string) => new RegExp(`(^|[^a-z0-9_])${escapeRe(l.toLowerCase()).replace(/_/g, '[_ -]')}(?=$|[^a-z0-9_])`, 'i');

export function normalizeClassification(output: string, labels: string[]): Normalized {
  const t = output.trim();
  const lower = t.toLowerCase().replace(/[.!]+$/, '');
  const exact = labels.find((l) => l.toLowerCase() === t.toLowerCase());
  if (exact) return { parsed: exact.toLowerCase(), formatOk: true };
  // "Answer: <label>" on the last non-empty line
  const lines = t.split('\n').map((l) => l.trim()).filter(Boolean);
  const last = lines[lines.length - 1] ?? '';
  const ans = last.match(/^\**\s*(answer|final answer|label|category)\s*[:\-]\s*\**`?([\w -]+?)`?\**\s*\.?$/i);
  if (ans) {
    const hit = labels.find((l) => l.toLowerCase() === ans[2].trim().toLowerCase().replace(/ /g, '_') || l.toLowerCase() === ans[2].trim().toLowerCase());
    if (hit) return { parsed: hit.toLowerCase(), formatOk: /^answer/i.test(ans[1]) };
  }
  const nearExact = labels.find((l) => l.toLowerCase() === lower);
  if (nearExact) return { parsed: nearExact.toLowerCase(), formatOk: false };
  const mentioned = labels.filter((l) => labelRe(l).test(t));
  if (mentioned.length === 1) return { parsed: mentioned[0].toLowerCase(), formatOk: false };
  if (mentioned.length > 1) {
    const tagged = t.match(/(category|label|answer|classification|class)\s*[:\-]\s*\**`?([\w -]+)/i);
    if (tagged) {
      const hit = mentioned.find((l) => labelRe(l).test(tagged[2]));
      if (hit) return { parsed: hit.toLowerCase(), formatOk: false };
    }
    const bold = [...t.matchAll(/\*\*([\w -]+)\*\*/g)].map((m) => m[1]);
    const boldHits = mentioned.filter((l) => bold.some((b) => labelRe(l).test(b)));
    if (boldHits.length === 1) return { parsed: boldHits[0].toLowerCase(), formatOk: false };
  }
  return { parsed: null, formatOk: false };
}

const canon = (v: unknown): unknown => {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return Math.round(v * 100) / 100;
  if (typeof v === 'string') return v.trim().toLowerCase();
  if (Array.isArray(v)) return v.map(canon);
  if (typeof v === 'object') {
    const o: Record<string, unknown> = {};
    for (const k of Object.keys(v as object).sort()) o[k] = canon((v as Record<string, unknown>)[k]);
    return o;
  }
  return v;
};

export function normalizeExtraction(output: string): Normalized {
  const t = output.trim();
  const strict = t.startsWith('{') && t.endsWith('}');
  let body = t.replace(/^```(?:json)?\s*/i, '').replace(/\s*```\s*$/, '');
  const s = body.indexOf('{');
  const e = body.lastIndexOf('}');
  if (s < 0 || e <= s) return { parsed: null, formatOk: false };
  body = body.slice(s, e + 1);
  try {
    const obj = JSON.parse(body);
    if (typeof obj !== 'object' || obj === null || Array.isArray(obj)) return { parsed: null, formatOk: false };
    return { parsed: JSON.stringify(canon(obj)), formatOk: strict };
  } catch {
    return { parsed: null, formatOk: false };
  }
}

const PREAMBLE = /^(\s*(here('|’)s|here is|sure[,!]?|certainly[,!]?|okay[,!]?)[^:\n]*:\s*|\s*\**summary\**\s*:?\**\s*\n*)/i;
const OUTRO = /\n+\s*(let me know|i hope|feel free)[^\n]*$/i;

export function normalizeFreeform(output: string): Normalized {
  const t = output.trim();
  if (!t) return { parsed: null, formatOk: false };
  let body = t;
  let ok = true;
  if (PREAMBLE.test(body)) {
    body = body.replace(PREAMBLE, '');
    ok = false;
  }
  if (OUTRO.test(body)) {
    body = body.replace(OUTRO, '');
    ok = false;
  }
  return { parsed: body.trim(), formatOk: ok };
}

export function normalize(suite: Suite, output: string): Normalized {
  if (suite.taskType === 'classification') return normalizeClassification(output, suite.labels);
  if (suite.taskType === 'extraction') return normalizeExtraction(output);
  return normalizeFreeform(output);
}

/** Normalize an expected value into the same space as `parsed`. */
export function normalizeExpected(suite: Suite, expected: string | null): string | null {
  if (expected === null || expected === undefined || expected === '') return null;
  if (suite.taskType === 'classification') return expected.trim().toLowerCase();
  if (suite.taskType === 'extraction') return normalizeExtraction(expected).parsed;
  return expected.trim();
}

// ---------------- comparators ----------------
const tokens = (s: string) => s.toLowerCase().match(/[a-z0-9]+/g) ?? [];

export function rougeL(a: string, b: string): number {
  const x = tokens(a);
  const y = tokens(b);
  if (!x.length || !y.length) return 0;
  const dp = new Array(y.length + 1).fill(0);
  for (let i = 1; i <= x.length; i++) {
    let prev = 0;
    for (let j = 1; j <= y.length; j++) {
      const tmp = dp[j];
      dp[j] = x[i - 1] === y[j - 1] ? prev + 1 : Math.max(dp[j], dp[j - 1]);
      prev = tmp;
    }
  }
  const lcs = dp[y.length];
  const p = lcs / x.length;
  const r = lcs / y.length;
  return p + r === 0 ? 0 : (2 * p * r) / (p + r);
}

export function fieldMatch(a: string, b: string, fields: string[]): number {
  let A: Record<string, unknown>;
  let B: Record<string, unknown>;
  try {
    A = JSON.parse(a);
    B = JSON.parse(b);
  } catch {
    return 0;
  }
  const keys = fields.length ? fields : [...new Set([...Object.keys(A), ...Object.keys(B)])];
  if (!keys.length) return 0;
  let hit = 0;
  for (const k of keys) if (JSON.stringify(A[k] ?? null) === JSON.stringify(B[k] ?? null)) hit++;
  return hit / keys.length;
}

/** Compare two parsed answers → similarity in [0,1] and a boolean match. */
export function compare(suite: Suite, a: string | null, b: string | null): { score: number; match: boolean } | null {
  if (a === null || b === null) return a === null && b === null ? null : { score: 0, match: false };
  if (suite.taskType === 'classification') {
    const m = a === b;
    return { score: m ? 1 : 0, match: m };
  }
  if (suite.taskType === 'extraction') {
    const s = fieldMatch(a, b, suite.fields.map((f) => f));
    return { score: s, match: s >= 0.999 };
  }
  const s = rougeL(a, b);
  return { score: s, match: s >= suite.passThreshold };
}
