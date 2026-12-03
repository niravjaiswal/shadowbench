import { createHash } from 'node:crypto';

export const sha = (s: string) => createHash('sha256').update(s).digest('hex');

/** 32-bit seed from a string */
export function seedFrom(s: string): number {
  const h = createHash('sha1').update(s).digest();
  return h.readUInt32LE(0);
}

/** mulberry32 PRNG */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Rough token estimate (~4 chars/token for English). Used for estimates + simulator only. */
export const estTokens = (s: string) => Math.max(1, Math.ceil(s.length / 4));

export const VAR_RE = /\{\{\s*([a-zA-Z_][\w.-]*)\s*\}\}/g;

export function templateVars(t: string): string[] {
  const out = new Set<string>();
  for (const m of t.matchAll(VAR_RE)) out.add(m[1]);
  return [...out];
}

export function render(t: string, vars: Record<string, string>): string {
  return t.replace(VAR_RE, (_, k: string) => (k in vars ? String(vars[k]) : `{{${k}}}`));
}

export function pLimit(n: number) {
  let active = 0;
  const q: (() => void)[] = [];
  const next = () => {
    active--;
    q.shift()?.();
  };
  return <T>(fn: () => Promise<T>): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      const go = () => {
        active++;
        fn().then(resolve, reject).finally(next);
      };
      active < n ? go() : q.push(go);
    });
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function quantile(sorted: number[], q: number): number {
  if (!sorted.length) return 0;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

export const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
