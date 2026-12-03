import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { Case, ModelConfig, Result, Run, ShadowPrompt, Suite } from '../shared/types.ts';

const DATA_DIR = process.env.SHADOWBENCH_DATA_DIR ?? path.resolve(process.cwd(), 'data');
mkdirSync(DATA_DIR, { recursive: true });
const DB_PATH = process.env.SHADOWBENCH_DB ?? path.join(DATA_DIR, 'shadowbench.db');

export const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA synchronous = NORMAL;');

db.exec(`
CREATE TABLE IF NOT EXISTS models (
  id TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  provider TEXT NOT NULL,
  model_id TEXT NOT NULL,
  family TEXT NOT NULL,
  input_price REAL NOT NULL DEFAULT 0,
  output_price REAL NOT NULL DEFAULT 0,
  context_window INTEGER,
  enabled INTEGER NOT NULL DEFAULT 1,
  params TEXT NOT NULL DEFAULT '{}',
  sim TEXT,
  notes TEXT,
  sort INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS suites (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  task_type TEXT NOT NULL,
  labels TEXT NOT NULL DEFAULT '[]',
  fields TEXT NOT NULL DEFAULT '[]',
  system_prompt TEXT NOT NULL DEFAULT '',
  user_template TEXT NOT NULL DEFAULT '',
  reference_model_id TEXT NOT NULL,
  pass_threshold REAL NOT NULL DEFAULT 0.45,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS cases (
  id TEXT PRIMARY KEY,
  suite_id TEXT NOT NULL REFERENCES suites(id) ON DELETE CASCADE,
  idx INTEGER NOT NULL,
  vars TEXT NOT NULL,
  expected TEXT,
  tags TEXT NOT NULL DEFAULT '[]',
  is_example INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS cases_suite ON cases(suite_id, idx);
CREATE TABLE IF NOT EXISTS shadows (
  id TEXT PRIMARY KEY,
  suite_id TEXT NOT NULL REFERENCES suites(id) ON DELETE CASCADE,
  model_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  system_prompt TEXT NOT NULL,
  user_template TEXT NOT NULL,
  strategy TEXT NOT NULL,
  rewriter_model_id TEXT,
  changes TEXT NOT NULL DEFAULT '[]',
  rationale TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 0,
  search_score REAL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS shadows_suite ON shadows(suite_id, model_id, version);
CREATE TABLE IF NOT EXISTS runs (
  id TEXT PRIMARY KEY,
  suite_id TEXT NOT NULL REFERENCES suites(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  status TEXT NOT NULL,
  config TEXT NOT NULL,
  simulated INTEGER NOT NULL DEFAULT 0,
  reference_model_id TEXT NOT NULL,
  total_jobs INTEGER NOT NULL DEFAULT 0,
  done_jobs INTEGER NOT NULL DEFAULT 0,
  error_jobs INTEGER NOT NULL DEFAULT 0,
  total_cost REAL NOT NULL DEFAULT 0,
  prompts TEXT NOT NULL DEFAULT '{}',
  headline TEXT,
  created_at TEXT NOT NULL,
  finished_at TEXT,
  error TEXT
);
CREATE TABLE IF NOT EXISTS results (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  case_id TEXT NOT NULL,
  model_id TEXT NOT NULL,
  variant TEXT NOT NULL,
  sample INTEGER NOT NULL DEFAULT 0,
  output TEXT NOT NULL DEFAULT '',
  parsed TEXT,
  format_ok INTEGER NOT NULL DEFAULT 0,
  correct INTEGER,
  score REAL,
  agree_ref INTEGER,
  agree_score REAL,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  cost REAL NOT NULL DEFAULT 0,
  latency_ms REAL NOT NULL DEFAULT 0,
  error TEXT,
  stop_reason TEXT,
  cached INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS results_run ON results(run_id, model_id, variant);
CREATE TABLE IF NOT EXISTS response_cache (
  key TEXT PRIMARY KEY,
  output TEXT NOT NULL,
  input_tokens INTEGER NOT NULL,
  output_tokens INTEGER NOT NULL,
  latency_ms REAL NOT NULL,
  stop_reason TEXT,
  created_at TEXT NOT NULL
);
`);

export const uid = (prefix = '') => prefix + randomUUID().replace(/-/g, '').slice(0, 12);
export const now = () => new Date().toISOString();

type Row = Record<string, any>;
const j = <T>(s: unknown, fallback: T): T => {
  if (typeof s !== 'string' || !s) return fallback;
  try {
    return JSON.parse(s) as T;
  } catch {
    return fallback;
  }
};

// ---------- models ----------
const toModel = (r: Row): ModelConfig => ({
  id: r.id,
  label: r.label,
  provider: r.provider,
  modelId: r.model_id,
  family: r.family,
  inputPrice: r.input_price,
  outputPrice: r.output_price,
  contextWindow: r.context_window ?? undefined,
  enabled: !!r.enabled,
  params: j(r.params, {}),
  sim: j(r.sim, null),
  notes: r.notes ?? undefined,
});

export const Models = {
  list(): ModelConfig[] {
    return (db.prepare('SELECT * FROM models ORDER BY sort, label').all() as Row[]).map(toModel);
  },
  get(id: string): ModelConfig | null {
    const r = db.prepare('SELECT * FROM models WHERE id = ?').get(id) as Row | undefined;
    return r ? toModel(r) : null;
  },
  upsert(m: ModelConfig, sort = 0) {
    db.prepare(
      `INSERT INTO models (id,label,provider,model_id,family,input_price,output_price,context_window,enabled,params,sim,notes,sort)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(id) DO UPDATE SET label=excluded.label, provider=excluded.provider, model_id=excluded.model_id,
       family=excluded.family, input_price=excluded.input_price, output_price=excluded.output_price,
       context_window=excluded.context_window, enabled=excluded.enabled, params=excluded.params, sim=excluded.sim, notes=excluded.notes`,
    ).run(
      m.id,
      m.label,
      m.provider,
      m.modelId,
      m.family,
      m.inputPrice,
      m.outputPrice,
      m.contextWindow ?? null,
      m.enabled ? 1 : 0,
      JSON.stringify(m.params ?? {}),
      m.sim ? JSON.stringify(m.sim) : null,
      m.notes ?? null,
      sort,
    );
  },
  remove(id: string) {
    db.prepare('DELETE FROM models WHERE id = ?').run(id);
  },
  count(): number {
    return (db.prepare('SELECT COUNT(*) c FROM models').get() as Row).c;
  },
};

// ---------- suites ----------
const toSuite = (r: Row): Suite => ({
  id: r.id,
  name: r.name,
  description: r.description,
  taskType: r.task_type,
  labels: j(r.labels, []),
  fields: j(r.fields, []),
  systemPrompt: r.system_prompt,
  userTemplate: r.user_template,
  referenceModelId: r.reference_model_id,
  passThreshold: r.pass_threshold,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  caseCount: r.case_count ?? undefined,
  runCount: r.run_count ?? undefined,
});

export const Suites = {
  list(): Suite[] {
    return (
      db
        .prepare(
          `SELECT s.*, (SELECT COUNT(*) FROM cases c WHERE c.suite_id = s.id) case_count,
                  (SELECT COUNT(*) FROM runs r WHERE r.suite_id = s.id) run_count
           FROM suites s ORDER BY s.created_at`,
        )
        .all() as Row[]
    ).map(toSuite);
  },
  get(id: string): Suite | null {
    const r = db
      .prepare(
        `SELECT s.*, (SELECT COUNT(*) FROM cases c WHERE c.suite_id = s.id) case_count,
                (SELECT COUNT(*) FROM runs r WHERE r.suite_id = s.id) run_count FROM suites s WHERE id = ?`,
      )
      .get(id) as Row | undefined;
    return r ? toSuite(r) : null;
  },
  create(s: Omit<Suite, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }): Suite {
    const id = s.id ?? uid('su_');
    const t = now();
    db.prepare(
      `INSERT INTO suites (id,name,description,task_type,labels,fields,system_prompt,user_template,reference_model_id,pass_threshold,created_at,updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    ).run(
      id,
      s.name,
      s.description ?? '',
      s.taskType,
      JSON.stringify(s.labels ?? []),
      JSON.stringify(s.fields ?? []),
      s.systemPrompt ?? '',
      s.userTemplate ?? '',
      s.referenceModelId,
      s.passThreshold ?? 0.45,
      t,
      t,
    );
    return this.get(id)!;
  },
  update(id: string, patch: Partial<Suite>): Suite | null {
    const cur = this.get(id);
    if (!cur) return null;
    const s = { ...cur, ...patch };
    db.prepare(
      `UPDATE suites SET name=?, description=?, task_type=?, labels=?, fields=?, system_prompt=?, user_template=?,
       reference_model_id=?, pass_threshold=?, updated_at=? WHERE id=?`,
    ).run(
      s.name,
      s.description,
      s.taskType,
      JSON.stringify(s.labels),
      JSON.stringify(s.fields),
      s.systemPrompt,
      s.userTemplate,
      s.referenceModelId,
      s.passThreshold,
      now(),
      id,
    );
    return this.get(id);
  },
  remove(id: string) {
    db.prepare('DELETE FROM suites WHERE id = ?').run(id);
  },
};

// ---------- cases ----------
const toCase = (r: Row): Case => ({
  id: r.id,
  suiteId: r.suite_id,
  idx: r.idx,
  vars: j(r.vars, {}),
  expected: r.expected,
  tags: j(r.tags, []),
  isExample: !!r.is_example,
});

export const Cases = {
  list(suiteId: string): Case[] {
    return (db.prepare('SELECT * FROM cases WHERE suite_id = ? ORDER BY idx').all(suiteId) as Row[]).map(toCase);
  },
  replaceAll(suiteId: string, cases: Omit<Case, 'id' | 'suiteId' | 'idx'>[]) {
    db.exec('BEGIN');
    try {
      db.prepare('DELETE FROM cases WHERE suite_id = ?').run(suiteId);
      const ins = db.prepare('INSERT INTO cases (id,suite_id,idx,vars,expected,tags,is_example) VALUES (?,?,?,?,?,?,?)');
      cases.forEach((c, i) =>
        ins.run(uid('ca_'), suiteId, i, JSON.stringify(c.vars), c.expected ?? null, JSON.stringify(c.tags ?? []), c.isExample ? 1 : 0),
      );
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  },
};

// ---------- shadows ----------
const toShadow = (r: Row): ShadowPrompt => ({
  id: r.id,
  suiteId: r.suite_id,
  modelId: r.model_id,
  version: r.version,
  systemPrompt: r.system_prompt,
  userTemplate: r.user_template,
  strategy: r.strategy,
  rewriterModelId: r.rewriter_model_id,
  changes: j(r.changes, []),
  rationale: r.rationale,
  active: !!r.active,
  createdAt: r.created_at,
  searchScore: r.search_score,
});

export const Shadows = {
  list(suiteId: string): ShadowPrompt[] {
    return (db.prepare('SELECT * FROM shadows WHERE suite_id = ? ORDER BY model_id, version DESC').all(suiteId) as Row[]).map(toShadow);
  },
  get(id: string): ShadowPrompt | null {
    const r = db.prepare('SELECT * FROM shadows WHERE id = ?').get(id) as Row | undefined;
    return r ? toShadow(r) : null;
  },
  active(suiteId: string, modelId: string): ShadowPrompt | null {
    const r = db
      .prepare('SELECT * FROM shadows WHERE suite_id = ? AND model_id = ? AND active = 1 ORDER BY version DESC LIMIT 1')
      .get(suiteId, modelId) as Row | undefined;
    return r ? toShadow(r) : null;
  },
  create(s: Omit<ShadowPrompt, 'id' | 'version' | 'createdAt' | 'active'> & { activate?: boolean }): ShadowPrompt {
    const id = uid('sh_');
    const v = (db.prepare('SELECT COALESCE(MAX(version),0) v FROM shadows WHERE suite_id = ? AND model_id = ?').get(s.suiteId, s.modelId) as Row).v + 1;
    db.prepare(
      `INSERT INTO shadows (id,suite_id,model_id,version,system_prompt,user_template,strategy,rewriter_model_id,changes,rationale,active,search_score,created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,0,?,?)`,
    ).run(
      id,
      s.suiteId,
      s.modelId,
      v,
      s.systemPrompt,
      s.userTemplate,
      s.strategy,
      s.rewriterModelId ?? null,
      JSON.stringify(s.changes ?? []),
      s.rationale ?? '',
      s.searchScore ?? null,
      now(),
    );
    if (s.activate !== false) this.activate(id);
    return this.get(id)!;
  },
  activate(id: string) {
    const s = this.get(id);
    if (!s) return;
    db.prepare('UPDATE shadows SET active = 0 WHERE suite_id = ? AND model_id = ?').run(s.suiteId, s.modelId);
    db.prepare('UPDATE shadows SET active = 1 WHERE id = ?').run(id);
  },
  remove(id: string) {
    db.prepare('DELETE FROM shadows WHERE id = ?').run(id);
  },
};

// ---------- runs ----------
const toRun = (r: Row): Run => ({
  id: r.id,
  suiteId: r.suite_id,
  suiteName: r.suite_name ?? undefined,
  name: r.name,
  status: r.status,
  config: j(r.config, {} as any),
  simulated: !!r.simulated,
  referenceModelId: r.reference_model_id,
  totalJobs: r.total_jobs,
  doneJobs: r.done_jobs,
  errorJobs: r.error_jobs,
  totalCost: r.total_cost,
  createdAt: r.created_at,
  finishedAt: r.finished_at,
  error: r.error,
  prompts: j(r.prompts, {}),
  headline: j(r.headline, null),
});

export const Runs = {
  list(suiteId?: string): Run[] {
    const sql = `SELECT r.*, s.name suite_name FROM runs r JOIN suites s ON s.id = r.suite_id ${suiteId ? 'WHERE r.suite_id = ?' : ''} ORDER BY r.created_at DESC`;
    const rows = (suiteId ? db.prepare(sql).all(suiteId) : db.prepare(sql).all()) as Row[];
    return rows.map(toRun);
  },
  get(id: string): Run | null {
    const r = db.prepare('SELECT r.*, s.name suite_name FROM runs r JOIN suites s ON s.id = r.suite_id WHERE r.id = ?').get(id) as Row | undefined;
    return r ? toRun(r) : null;
  },
  create(r: Omit<Run, 'id' | 'createdAt' | 'finishedAt' | 'error' | 'doneJobs' | 'errorJobs' | 'totalCost' | 'status'>): Run {
    const id = uid('run_');
    db.prepare(
      `INSERT INTO runs (id,suite_id,name,status,config,simulated,reference_model_id,total_jobs,prompts,created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
    ).run(id, r.suiteId, r.name, 'queued', JSON.stringify(r.config), r.simulated ? 1 : 0, r.referenceModelId, r.totalJobs, JSON.stringify(r.prompts), now());
    return this.get(id)!;
  },
  setStatus(id: string, status: Run['status'], error: string | null = null) {
    const fin = status === 'completed' || status === 'failed' || status === 'cancelled' ? now() : null;
    db.prepare('UPDATE runs SET status = ?, error = COALESCE(?, error), finished_at = COALESCE(?, finished_at) WHERE id = ?').run(status, error, fin, id);
  },
  progress(id: string, done: number, errors: number, cost: number) {
    db.prepare('UPDATE runs SET done_jobs = ?, error_jobs = ?, total_cost = ? WHERE id = ?').run(done, errors, cost, id);
  },
  setHeadline(id: string, headline: unknown) {
    db.prepare('UPDATE runs SET headline = ? WHERE id = ?').run(JSON.stringify(headline), id);
  },
  rename(id: string, name: string) {
    db.prepare('UPDATE runs SET name = ? WHERE id = ?').run(name, id);
  },
  remove(id: string) {
    db.prepare('DELETE FROM runs WHERE id = ?').run(id);
  },
};

// ---------- results ----------
const toResult = (r: Row): Result => ({
  id: r.id,
  runId: r.run_id,
  caseId: r.case_id,
  modelId: r.model_id,
  variant: r.variant,
  sample: r.sample,
  output: r.output,
  parsed: r.parsed,
  formatOk: !!r.format_ok,
  correct: r.correct === null ? null : !!r.correct,
  score: r.score,
  agreeRef: r.agree_ref === null ? null : !!r.agree_ref,
  agreeScore: r.agree_score,
  inputTokens: r.input_tokens,
  outputTokens: r.output_tokens,
  cost: r.cost,
  latencyMs: r.latency_ms,
  error: r.error,
  stopReason: r.stop_reason,
  cached: !!r.cached,
});

const insertResult = () =>
  db.prepare(
    `INSERT INTO results (id,run_id,case_id,model_id,variant,sample,output,parsed,format_ok,correct,score,agree_ref,agree_score,
     input_tokens,output_tokens,cost,latency_ms,error,stop_reason,cached) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
  );

const b = (v: boolean | null) => (v === null ? null : v ? 1 : 0);

export const Results = {
  list(runId: string): Result[] {
    return (db.prepare('SELECT * FROM results WHERE run_id = ?').all(runId) as Row[]).map(toResult);
  },
  insert(r: Omit<Result, 'id'>): string {
    const id = uid('re_');
    insertResult().run(
      id,
      r.runId,
      r.caseId,
      r.modelId,
      r.variant,
      r.sample,
      r.output,
      r.parsed,
      r.formatOk ? 1 : 0,
      b(r.correct),
      r.score,
      b(r.agreeRef),
      r.agreeScore,
      r.inputTokens,
      r.outputTokens,
      r.cost,
      r.latencyMs,
      r.error,
      r.stopReason,
      r.cached ? 1 : 0,
    );
    return id;
  },
  setAgreement(updates: { id: string; agreeRef: boolean | null; agreeScore: number | null }[]) {
    const st = db.prepare('UPDATE results SET agree_ref = ?, agree_score = ? WHERE id = ?');
    db.exec('BEGIN');
    try {
      for (const u of updates) st.run(b(u.agreeRef), u.agreeScore, u.id);
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  },
};

// ---------- response cache ----------
export const Cache = {
  get(key: string) {
    return db.prepare('SELECT * FROM response_cache WHERE key = ?').get(key) as
      | { output: string; input_tokens: number; output_tokens: number; latency_ms: number; stop_reason: string | null }
      | undefined;
  },
  has(key: string): boolean {
    return !!db.prepare('SELECT 1 FROM response_cache WHERE key = ?').get(key);
  },
  put(key: string, v: { output: string; inputTokens: number; outputTokens: number; latencyMs: number; stopReason: string | null }) {
    db.prepare(
      `INSERT OR REPLACE INTO response_cache (key,output,input_tokens,output_tokens,latency_ms,stop_reason,created_at) VALUES (?,?,?,?,?,?,?)`,
    ).run(key, v.output, v.inputTokens, v.outputTokens, v.latencyMs, v.stopReason, now());
  },
  clear() {
    db.exec('DELETE FROM response_cache');
  },
};
