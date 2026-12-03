// Fixture factories shared by the unit tests (not a test file itself).
import type { Case, ModelConfig, Result, Suite } from '../shared/types.ts';

export const LABELS = ['billing', 'bug', 'feature_request', 'account_access', 'other'];

export function suite(over: Partial<Suite> = {}): Suite {
  return {
    id: 'su_test',
    name: 'Test suite',
    description: '',
    taskType: 'classification',
    labels: LABELS,
    fields: [],
    systemPrompt: 'You are a helpful support assistant.\n\nPlease read the ticket and pick the best category: billing, bug, feature_request, account_access or other.\n\nReply with the category name.',
    userTemplate: 'Ticket:\n{{ticket}}',
    referenceModelId: 'ref',
    passThreshold: 0.6,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    ...over,
  };
}

export function kase(i: number, over: Partial<Case> = {}): Case {
  return { id: `c${i}`, suiteId: 'su_test', idx: i, vars: { ticket: `ticket number ${i}` }, expected: 'billing', tags: [], isExample: false, ...over };
}

export function model(over: Partial<ModelConfig> = {}): ModelConfig {
  return { id: 'm', label: 'M', provider: 'simulated', modelId: 'm', family: 'generic', inputPrice: 1, outputPrice: 2, enabled: true, params: {}, ...over };
}

let n = 0;
export function result(over: Partial<Result> = {}): Result {
  return {
    id: `r${n++}`,
    runId: 'run',
    caseId: 'c0',
    modelId: 'm',
    variant: 'baseline',
    sample: 0,
    output: 'billing',
    parsed: 'billing',
    formatOk: true,
    correct: true,
    score: 1,
    agreeRef: true,
    agreeScore: 1,
    inputTokens: 100,
    outputTokens: 10,
    cost: 0.001,
    latencyMs: 500,
    error: null,
    stopReason: 'end_turn',
    cached: false,
    ...over,
  };
}

/** Isolated SQLite file for tests that touch the database. Call before importing db-backed modules. */
export function useTempDb(tag: string) {
  const dir = process.env.TMPDIR ?? '/tmp';
  process.env.SHADOWBENCH_DB = `${dir.replace(/\/$/, '')}/shadowbench-test-${tag}-${process.pid}.db`;
  return process.env.SHADOWBENCH_DB;
}
