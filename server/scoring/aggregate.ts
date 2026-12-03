import type {
  AgreementMatrix,
  Case,
  CaseRow,
  ModelConfig,
  ModelSummary,
  Recommendation,
  Result,
  Run,
  RunHeadline,
  RunSummary,
  Suite,
  Variant,
  VariantMetrics,
} from '../../shared/types.ts';
import { mean, quantile } from '../util.ts';
import { compare } from './normalize.ts';
import { fleissKappa, mcnemarExact, wilson } from './stats.ts';

export function variantMetrics(rs: Result[]): VariantMetrics | null {
  if (!rs.length) return null;
  const ok = rs.filter((r) => !r.error);
  const scored = ok.filter((r) => r.correct !== null);
  const k = scored.filter((r) => r.correct).length;
  const agreeable = ok.filter((r) => r.agreeRef !== null);
  const ka = agreeable.filter((r) => r.agreeRef).length;
  const lat = ok.map((r) => r.latencyMs).sort((a, b) => a - b);
  const totalCost = rs.reduce((s, r) => s + r.cost, 0);
  return {
    n: rs.length,
    scored: scored.length,
    accuracy: scored.length ? k / scored.length : null,
    accuracyCI: wilson(k, scored.length),
    meanScore: scored.length ? mean(scored.map((r) => r.score ?? 0)) : null,
    agreement: agreeable.length ? ka / agreeable.length : null,
    agreementCI: wilson(ka, agreeable.length),
    formatRate: ok.length ? ok.filter((r) => r.formatOk).length / ok.length : 0,
    errorRate: rs.filter((r) => r.error).length / rs.length,
    refusals: rs.filter((r) => r.stopReason === 'refusal').length,
    avgInputTokens: ok.length ? mean(ok.map((r) => r.inputTokens)) : 0,
    avgOutputTokens: ok.length ? mean(ok.map((r) => r.outputTokens)) : 0,
    totalCost,
    costPer1k: ok.length ? (ok.reduce((s, r) => s + r.cost, 0) / ok.length) * 1000 : 0,
    latencyP50: quantile(lat, 0.5),
    latencyP95: quantile(lat, 0.95),
    latencyMean: mean(lat),
    latencies: lat.length > 400 ? lat.filter((_, i) => i % Math.ceil(lat.length / 400) === 0) : lat,
  };
}

export function recommend(m: Omit<ModelSummary, 'recommendation' | 'reason'>): { recommendation: Recommendation; reason: string } {
  if (m.isReference) return { recommendation: 'reference', reason: 'Canonical prompt was tuned on this model.' };
  if (!m.delta || !m.flips || !m.baseline || !m.shadow) return { recommendation: 'inconclusive', reason: 'Needs both baseline and shadow results.' };
  const dAcc = m.delta.accuracy ?? 0;
  const dAgr = m.delta.agreement ?? 0;
  const costPct = m.delta.costPct ?? 0;
  const p = m.flips.mcnemarP;
  const pts = (x: number) => `${x >= 0 ? '+' : ''}${(x * 100).toFixed(1)}pt`;
  const costly = costPct >= 0.25 && (m.delta.costPer1k ?? 0) > 0.05; // >25% AND >$0.05 per 1k requests
  const strongAgr = dAgr >= 0.05 && m.flips.fixed >= 2 * Math.max(1, m.flips.broken);
  if ((dAcc > 0 || (m.delta.accuracy === null && dAgr > 0)) && ((p !== null && p < 0.1) || strongAgr) && !costly) {
    return {
      recommendation: 'adopt',
      reason: `Shadow prompt ${m.delta.accuracy !== null ? pts(dAcc) + ' accuracy, ' : ''}${pts(dAgr)} agreement with reference${p !== null ? ` (McNemar p=${p < 0.001 ? '<0.001' : p.toFixed(3)})` : ''}; cost ${costPct >= 0 ? '+' : ''}${(costPct * 100).toFixed(0)}%.`,
    };
  }
  if (dAcc < 0 && m.flips.broken > m.flips.fixed) {
    return { recommendation: 'reject', reason: `Shadow prompt hurts: ${pts(dAcc)} accuracy, ${m.flips.broken} cases broken vs ${m.flips.fixed} fixed.` };
  }
  if (costly && dAcc > 0) return { recommendation: 'inconclusive', reason: `Gains ${pts(dAcc)} but costs ${(costPct * 100).toFixed(0)}% more per request — a business call.` };
  return { recommendation: 'inconclusive', reason: `Difference not significant (${pts(dAcc)} accuracy, ${pts(dAgr)} agreement${p !== null ? `, p=${p.toFixed(2)}` : ''}). Add cases or repeats.` };
}

const pairKey = (r: Result) => `${r.caseId}#${r.sample}`;

function agreementMatrix(suite: Suite, modelIds: string[], rs: Result[], variant: Variant): AgreementMatrix | null {
  const byModel = new Map<string, Map<string, Result>>();
  for (const r of rs) {
    if (r.variant !== variant || r.error) continue;
    if (!byModel.has(r.modelId)) byModel.set(r.modelId, new Map());
    byModel.get(r.modelId)!.set(pairKey(r), r);
  }
  const models = modelIds.filter((m) => byModel.has(m));
  if (models.length < 2) return null;
  const values: (number | null)[][] = models.map(() => models.map(() => null));
  const offDiag: number[] = [];
  for (let i = 0; i < models.length; i++) {
    for (let j = 0; j < models.length; j++) {
      if (i === j) {
        values[i][j] = 1;
        continue;
      }
      if (j < i) {
        values[i][j] = values[j][i];
        continue;
      }
      const A = byModel.get(models[i])!;
      const B = byModel.get(models[j])!;
      let n = 0;
      let k = 0;
      for (const [key, ra] of A) {
        const rb = B.get(key);
        if (!rb) continue;
        const c = compare(suite, ra.parsed, rb.parsed);
        if (!c) continue;
        n++;
        if (c.match) k++;
      }
      values[i][j] = n ? k / n : null;
      if (n) offDiag.push(k / n);
    }
  }
  let kappa: number | null = null;
  if (suite.taskType === 'classification') {
    const keys = [...byModel.get(models[0])!.keys()];
    const ratings: string[][] = [];
    for (const key of keys) {
      const row = models.map((m) => byModel.get(m)!.get(key)?.parsed ?? '∅');
      if (row.length === models.length) ratings.push(row);
    }
    kappa = fleissKappa(ratings);
  }
  return { models, values, fleissKappa: kappa, meanPairwise: offDiag.length ? mean(offDiag) : null };
}

export function summarizeRun(run: Run, suite: Suite, results: Result[], models: ModelConfig[]): RunSummary {
  const modelIds = run.config.modelIds;
  const mById = new Map(models.map((m) => [m.id, m]));
  const summaries: ModelSummary[] = modelIds.map((id) => {
    const m = mById.get(id);
    const base = results.filter((r) => r.modelId === id && r.variant === 'baseline');
    const shad = results.filter((r) => r.modelId === id && r.variant === 'shadow');
    const baseline = variantMetrics(base);
    const shadow = variantMetrics(shad);
    let delta: ModelSummary['delta'] = null;
    let flips: ModelSummary['flips'] = null;
    if (baseline && shadow) {
      const d = (a: number | null, b: number | null) => (a === null || b === null ? null : b - a);
      delta = {
        accuracy: d(baseline.accuracy, shadow.accuracy),
        agreement: d(baseline.agreement, shadow.agreement),
        formatRate: d(baseline.formatRate, shadow.formatRate),
        costPer1k: shadow.costPer1k - baseline.costPer1k,
        costPct: baseline.costPer1k > 0 ? shadow.costPer1k / baseline.costPer1k - 1 : null,
        latencyP50: shadow.latencyP50 - baseline.latencyP50,
        avgInputTokens: shadow.avgInputTokens - baseline.avgInputTokens,
      };
      const bmap = new Map(base.map((r) => [pairKey(r), r]));
      let fixed = 0;
      let broken = 0;
      let pairs = 0;
      for (const s of shad) {
        const b = bmap.get(pairKey(s));
        if (!b || b.correct === null || s.correct === null) continue;
        pairs++;
        if (!b.correct && s.correct) fixed++;
        if (b.correct && !s.correct) broken++;
      }
      flips = { fixed, broken, pairs, mcnemarP: mcnemarExact(fixed, broken) };
    }
    const partial = {
      modelId: id,
      label: m?.label ?? id,
      family: m?.family ?? 'generic',
      provider: m?.provider ?? 'simulated',
      isReference: id === run.referenceModelId,
      baseline,
      shadow,
      delta,
      flips,
    } as Omit<ModelSummary, 'recommendation' | 'reason'>;
    return { ...partial, ...recommend(partial) };
  });

  const agreement = {
    baseline: agreementMatrix(suite, modelIds, results, 'baseline'),
    shadow: agreementMatrix(suite, modelIds, results, 'shadow'),
  };

  const ref = summaries.find((s) => s.isReference);
  const others = summaries.filter((s) => !s.isReference);
  const accs = (v: 'baseline' | 'shadow', xs: ModelSummary[]) => xs.map((s) => s[v]?.accuracy).filter((x): x is number => x !== null && x !== undefined);
  const refAcc = ref?.baseline?.accuracy ?? null;
  const othersBase = accs('baseline', others);
  const othersShadow = accs('shadow', others);
  const gap = refAcc !== null && othersBase.length ? refAcc - mean(othersBase) : null;
  const gapClosed =
    gap !== null && gap > 0.005 && othersShadow.length ? Math.max(-1, Math.min(1.5, (mean(othersShadow) - mean(othersBase)) / gap)) : null;
  const agrs = (v: 'baseline' | 'shadow') => others.map((s) => s[v]?.agreement).filter((x): x is number => x !== null && x !== undefined);
  const p50 = (v: 'baseline' | 'shadow') => {
    const xs = summaries.map((s) => s[v]?.latencyP50).filter((x): x is number => !!x);
    return xs.length ? mean(xs) : null;
  };
  const headline: RunHeadline = {
    portabilityGap: gap,
    gapClosed,
    fleetAgreementBaseline: agrs('baseline').length ? mean(agrs('baseline')) : null,
    fleetAgreementShadow: agrs('shadow').length ? mean(agrs('shadow')) : null,
    meanAccBaseline: accs('baseline', summaries).length ? mean(accs('baseline', summaries)) : null,
    meanAccShadow: accs('shadow', summaries).length ? mean(accs('shadow', summaries)) : null,
    costBaseline: summaries.reduce((s, m) => s + (m.baseline?.totalCost ?? 0), 0),
    costShadow: summaries.reduce((s, m) => s + (m.shadow?.totalCost ?? 0), 0),
    latencyP50Baseline: p50('baseline'),
    latencyP50Shadow: p50('shadow'),
    adopt: summaries.filter((s) => s.recommendation === 'adopt').length,
    reject: summaries.filter((s) => s.recommendation === 'reject').length,
    inconclusive: summaries.filter((s) => s.recommendation === 'inconclusive').length,
  };

  return { run, suite, models: summaries, agreement, headline };
}

/** Per-case rows for the explorer. */
export function caseRows(cases: Case[], results: Result[]): CaseRow[] {
  const byCase = new Map<string, Result[]>();
  for (const r of results) {
    if (!byCase.has(r.caseId)) byCase.set(r.caseId, []);
    byCase.get(r.caseId)!.push(r);
  }
  const rows: CaseRow[] = [];
  for (const c of cases) {
    const rs = byCase.get(c.id);
    if (!rs) continue;
    const answers = new Set(rs.filter((r) => !r.error).map((r) => r.parsed ?? '∅'));
    const fixed: string[] = [];
    const broken: string[] = [];
    const models = [...new Set(rs.map((r) => r.modelId))];
    for (const m of models) {
      const b = rs.find((r) => r.modelId === m && r.variant === 'baseline' && r.sample === 0);
      const s = rs.find((r) => r.modelId === m && r.variant === 'shadow' && r.sample === 0);
      if (!b || !s || b.correct === null || s.correct === null) continue;
      if (!b.correct && s.correct) fixed.push(m);
      if (b.correct && !s.correct) broken.push(m);
    }
    rows.push({ case: c, results: rs, disagreement: answers.size, fixed, broken });
  }
  return rows;
}
