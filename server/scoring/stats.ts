/** Wilson score interval for a binomial proportion. */
export function wilson(k: number, n: number, z = 1.96): [number, number] | null {
  if (n <= 0) return null;
  const p = k / n;
  const denom = 1 + (z * z) / n;
  const center = (p + (z * z) / (2 * n)) / denom;
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / denom;
  return [Math.max(0, center - half), Math.min(1, center + half)];
}

function logChoose(n: number, k: number): number {
  let s = 0;
  for (let i = 1; i <= k; i++) s += Math.log(n - k + i) - Math.log(i);
  return s;
}

/** Exact two-sided McNemar test on discordant pairs b (fixed) and c (broken). */
export function mcnemarExact(b: number, c: number): number | null {
  const n = b + c;
  if (n === 0) return null;
  const k = Math.min(b, c);
  let cdf = 0;
  for (let i = 0; i <= k; i++) cdf += Math.exp(logChoose(n, i) - n * Math.LN2);
  return Math.min(1, 2 * cdf);
}

/** Fleiss' kappa. ratings[item] = list of category labels (one per rater; all items same #raters). */
export function fleissKappa(ratings: string[][]): number | null {
  const items = ratings.filter((r) => r.length >= 2);
  if (items.length < 2) return null;
  const n = items[0].length;
  const usable = items.filter((r) => r.length === n);
  if (usable.length < 2) return null;
  const cats = [...new Set(usable.flat())];
  const N = usable.length;
  const pj = new Map<string, number>(cats.map((c) => [c, 0]));
  let Pbar = 0;
  for (const r of usable) {
    const counts = new Map<string, number>();
    for (const c of r) counts.set(c, (counts.get(c) ?? 0) + 1);
    let s = 0;
    for (const [c, v] of counts) {
      s += v * v;
      pj.set(c, (pj.get(c) ?? 0) + v);
    }
    Pbar += (s - n) / (n * (n - 1));
  }
  Pbar /= N;
  let Pe = 0;
  for (const v of pj.values()) {
    const p = v / (N * n);
    Pe += p * p;
  }
  if (Pe >= 1) return 1;
  return (Pbar - Pe) / (1 - Pe);
}
