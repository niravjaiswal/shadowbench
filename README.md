# ShadowBench

**Shadow-prompt evals for model routers.** A prompt tuned on one model usually loses
accuracy and changes behavior when a router sends the same prompt to a different model.
ShadowBench gives every model its own rewritten **shadow prompt** and measures, on your
own cases, whether that helps. For each model you get **same prompt vs shadow prompt**,
compared on accuracy, agreement with the reference model, format compliance, cost and
latency, with significance tests and a per-model verdict you can export as a router
config.

![ShadowBench overview: the latest run's same-prompt vs shadow-prompt accuracy per model](docs/screenshots/01-home.png)

```
canonical prompt (tuned on reference model)
        │
        ├── reference model ──────────────► reference answers
        │
        ├── model B ── same prompt ───────► B_same ─┐
        │          └── shadow prompt B' ──► B_shadow┤  accuracy · agreement · format
        ├── model C ── same prompt ───────► C_same  │  cost · latency · flips · McNemar
        │          └── shadow prompt C' ──► C_shadow┘
        └── …                                        ► verdict per model → router config
```

## Screenshots

All numbers shown come from the built-in simulator (labeled *Simulated* in the app), not real model calls.

**Run overview.** Headline metrics, a plain-English readout, same → shadow accuracy per model, cost vs quality, and per-model verdicts with McNemar tests.

![Run overview](docs/screenshots/02-run-overview.png)

**Shadow Studio.** Each model's rewritten prompt next to the canonical one, with the transforms applied and full version history.

![Shadow Studio](docs/screenshots/03-shadow-studio.png)

**Agreement.** How often each pair of models gives the same answer, before and after shadow prompts.

![Pairwise agreement heatmaps](docs/screenshots/04-agreement.png)

**Router config.** The per-model prompt map to ship, plus a drop-in TypeScript lookup.

![Router config export](docs/screenshots/05-router-config.png)

**Dark theme.**

![Overview in dark theme](docs/screenshots/06-home-dark.png)

## Quickstart

```bash
npm install
npm run dev          # API on :8787, UI on http://localhost:5173
```

On first boot the app seeds four demo suites, generates shadow prompts for every
simulated model, and runs one eval per suite. Open http://localhost:5173.

With **nothing configured**, every run uses the built-in **simulator**. Simulated runs
are labeled everywhere they appear, so you can try the whole workflow for free.

## Connect your router

ShadowBench is router-agnostic. It has one generic **gateway** slot for any
OpenAI-compatible router, gateway or proxy, plus optional direct provider keys.

```bash
cp .env.example .env
# GATEWAY_BASE_URL=https://your-router.example/v1
# GATEWAY_API_KEY=...                      (optional for self-hosted proxies)
# GATEWAY_NAME=MyRouter                    (optional display name)
# GATEWAY_HEADERS={"x-team":"evals"}       (optional extra headers, JSON)
```

| Router | `GATEWAY_BASE_URL` (check your router's docs) |
|---|---|
| OpenRouter | `https://openrouter.ai/api/v1` |
| LiteLLM proxy | `http://localhost:4000` |
| Vercel AI Gateway | `https://ai-gateway.vercel.sh/v1` |
| Portkey | `https://api.portkey.ai/v1` (Portkey keys go in `GATEWAY_HEADERS`) |
| Cloudflare AI Gateway | `https://gateway.ai.cloudflare.com/v1/<account>/<gateway>/compat` |

Restart, then on the **Models** page use **Import models**. It reads the router's
`GET /models` listing. Each model's price comes from the first of these that has one:

1. the listing itself, when the router publishes prices;
2. a built-in reference table, matched by vendor-neutral model name;
3. otherwise the price is left at $0 and flagged for you to fill in.

Imported models start disabled; enable the ones you want to compare. The same import
works for direct OpenAI, Google, Groq, Together and Ollama. Direct Anthropic models
(official SDK) are pre-seeded.

Production: `npm run build && npm start` serves UI + API on `PORT` (default 8787).

## Concepts

| Term | Meaning |
|---|---|
| **Suite** | A task: canonical system prompt + user template with `{{variables}}`, a task type (classification / extraction / freeform), cases with expected outputs, and a **reference model** (the model the prompt was tuned on). |
| **Canonical prompt** | The prompt as it exists today. Every model runs it as the "same prompt" baseline. |
| **Shadow prompt** | A per-model, versioned rewrite. Exactly one version per model is active. |
| **Run** | Models × {same, shadow} × cases × repeats. The exact prompts are snapshotted at the start of a run. |

### Ways to make a shadow prompt

- **Heuristic:** a deterministic rewrite using a per-family profile (Claude → XML
  sections; GPT → markdown; Gemini → markdown plus the instruction repeated after the
  input; Llama → plain text, 3 examples, instruction last; and so on). Transforms:
  system hoist, label enum, JSON skeleton, format lock, few-shot from example cases,
  instruction recency, fluff trim, answer line. Variables are always preserved and
  checked.
- **LLM rewrite:** a real model rewrites the prompt from a meta-prompt plus that
  family's guidance. Variables are validated, with one retry on failure. Needs a
  configured provider.
- **Shadow search:** evaluates about 9 transform combinations (plus the canonical
  prompt) on a 16-case dev sample and activates the winner. If the winner matches an
  existing version, that version is re-activated instead of stacking a duplicate.
- **Manual:** edit any version by hand. Full history, with activate and delete.

### Metrics

| Metric | Definition |
|---|---|
| Accuracy | Normalized output matches expected. Wilson 95% CI. Classification: label match. Extraction: per-field JSON match. Freeform: ROUGE-L ≥ threshold. |
| Agreement w/ ref | Matches the **reference model's canonical-prompt output** on the same case and sample. This is the "does the router change behavior?" metric. |
| Format compliance | Raw output already matches the contract (no prose wrapper, fences or casing drift) before normalization. |
| Cost / 1k requests | From real token usage × catalog price. Cached responses still count their original cost. |
| Latency p50 / p95 | Wall-clock time per call. |
| Flips | Cases the shadow **fixed** (wrong → right) and **broke** (right → wrong). |
| McNemar p | Exact two-sided test on paired correctness (same vs shadow). |
| Portability gap | Reference accuracy minus mean accuracy of the other models, all on the same prompt. |
| Gap closed | How much of that gap the shadow prompts recover. |
| Fleiss' κ | Fleet-wide agreement, same prompt vs shadow prompt. A pairwise agreement matrix and a delta heatmap are shown too. |

**Verdict per model:**

- **adopt:** accuracy improves (or agreement does, when there are no labels), with
  p < 0.1 or a strong flip ratio, and no material cost jump.
- **keep canonical:** accuracy drops and the shadow broke more cases than it fixed.
- **inconclusive:** anything else, including "better but noticeably pricier", which is
  left as a business call.

## Using the result in a router

Each run exports `GET /api/runs/:id/router-config`, using schema
`shadowbench.router-config/v1`. It lists one route per model with the system prompt and
user template to send. Every route carries `model` (the id as configured) and `model_key`,
a vendor-neutral name: `openai/gpt-6.2-sol`, `gpt-6.2-sol-2026-11-01` and `gpt-6.2-sol`
all reduce to `gpt-6-2-sol`. That way the config works whatever your router calls the
model. Models with an **adopt** verdict get their shadow prompt; every
other model keeps the canonical prompt. The **Router config** tab includes a dependency-free
TypeScript snippet:

```ts
import config from './shadowbench-router.json';

const key = (id: string) =>
  id.toLowerCase().split('/').pop()!.replace(/:.*$/, '')
    .replace(/(-v\d+)?-(\d{8}|\d{4}-\d{2}-\d{2}|latest|preview)$/, '').replace(/(\d)\.(?=\d)/g, '$1-');

export function promptFor(model: string, vars: Record<string, string>) {
  const route =
    config.routes.find((r) => r.model === model) ??
    config.routes.find((r) => r.model_key === key(model)) ??
    config.routes.find((r) => r.model_key === config.reference_model_key)!;
  const fill = (t: string) => t.replace(/\{\{\s*([\w.-]+)\s*\}\}/g, (_, k) => vars[k] ?? '');
  return { system: fill(route.system), user: fill(route.user_template) };
}
```

Configs from simulated runs carry `"simulated": true`. Re-run with live providers
before you ship one.

## The simulator (read this)

Simulated outputs are **not evidence about real models**. The simulator exists so the
workflow and analysis can be explored with no keys. How it works:

- It detects structural features in the rendered prompt.
- Each simulated model has hand-set preferences for those features, by family.
  Simulated Claude likes XML and output contracts. Simulated Llama likes few-shot
  examples and the instruction placed last.
- Prompt fit sets p(correct). Case difficulty is shared across models, and wrong answers
  cluster on a shared "confuser" label.
- Chattiness drives format drift: prose wrappers, code fences, casing.
- Tokens are estimated at chars/4, with hidden reasoning tokens for some models.
  Latency = TTFT + tokens/TPS + log-normal jitter. `SIM_SPEED` sets how much of that
  latency is actually waited.

Results are deterministic for a given seed. Live runs ignore all of this.

## Architecture

```
server/            Node 24 + Hono + node:sqlite (no native deps), run with tsx
  index.ts         REST API + SSE progress + static UI in production
  runner.ts        job builder, per-provider concurrency, retries, response cache, scoring
  providers/       Anthropic SDK, generic gateway + OpenAI-compatible direct providers, simulator
  rewrite/         prompt parser, feature detector, family profiles, heuristic rewriter, LLM rewriter, shadow search
  scoring/         normalizers (labels / JSON / freeform), stats (Wilson, exact McNemar, Fleiss' κ), aggregation + verdicts
  seed.ts          demo suites
web/src/           React 19 + Vite + Tailwind v4; charts are hand-rolled SVG
shared/types.ts    types shared by server and UI
data/              SQLite database (gitignored)
```

Some deliberate choices:

- **No silent model swaps.** Requests never carry fallback model lists, so every call
  hits the exact model you selected. An eval that quietly answers with a different model
  is worthless. (Some routers may still move a request between hosts of the *same*
  model; configure that in your router if it matters.)
- Claude calls send `output_config.effort`, not temperature.
- Reruns are free: identical calls (same model, params, rendered prompt and sample index)
  hit a local cache. Turn this off per run, or clear the cache on the **Providers** page.
- Bring your own cases: import CSV, JSONL or JSON. The expected-output column can be
  named `expected`, `label`, `answer`, `output`, `target` or `gold`; every other column
  becomes a variable. Cases flagged as examples feed few-shot and are excluded from
  scoring.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | API (watch) + Vite dev server |
| `npm run build` | Build the UI to `dist/` |
| `npm start` | Production: UI + API on one port |
| `npm run typecheck` | `tsc` over server, shared and web |
| `npm test` | Unit tests (`node:test` via tsx): stats, scoring, verdicts, rewriter, simulator, gateway, model import |
| `npm run seed -- --force` | Re-seed the demo suites (or use **Reset demo** on the Overview page) |

## API

```
GET    /api/health                        providers, simulated-only flag
GET    /api/profiles                      rewrite profiles per family
GET    /api/models · POST · PUT/:id · DELETE/:id
POST   /api/models/import                 { provider }: import a provider's GET /models listing
GET    /api/suites · POST · GET/PUT/DELETE /api/suites/:id · POST /:id/duplicate
PUT    /api/suites/:id/cases              replace cases
POST   /api/suites/:id/import             { format: csv|jsonl|json, text, mode?: append|replace }
GET    /api/suites/:id/shadows
POST   /api/suites/:id/shadows/generate   { modelIds, strategy: heuristic|llm|identity, rewriterModelId? }
POST   /api/suites/:id/shadows/search     { modelId, devSize? }
POST   /api/suites/:id/shadows            manual version
POST   /api/shadows/:id/activate · DELETE /api/shadows/:id
POST   /api/suites/:id/features           feature report for a prompt
POST   /api/suites/:id/try                playground: one case, same vs shadow
POST   /api/suites/:id/estimate           jobs, cached jobs, tokens, $ before running
POST   /api/runs                          start a run
GET    /api/runs · GET /api/runs/:id (summary) · GET /api/runs/:id/cases
GET    /api/runs/:id/events               SSE progress
PATCH  /api/runs/:id · POST /:id/cancel · /:id/rerun · /:id/rescore · DELETE /:id
GET    /api/runs/:id/export.csv · export.json · router-config
POST   /api/admin/reset-demo · /api/admin/clear-cache
```

Design notes: [.claude/docs/design.md](.claude/docs/design.md).
