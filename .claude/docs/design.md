# ShadowBench — design doc (MVP)

_Date: 2026-12-03_

## Problem

Prompts get tuned against one model (the **reference model**). Routers (OpenRouter,
NotDiamond, Martian, in-house gateways) then send that same prompt to whatever model
wins on price/latency. Research and practice both show large output deltas when a
prompt tuned for model A runs on model B: format drift (prose around JSON, label
casing), instruction-following loss, verbosity, and different failure modes.

**Shadow prompts** fix this: each target model gets its own rewritten prompt that
preserves the task contract (same variables, same output schema) but speaks that
model's dialect. Router customers need evidence before adopting them:

- Does the shadow prompt beat the canonical prompt _on this model_? (accuracy)
- Does it make the model **behave like the reference model**? (agreement — the router
  property: swapping models shouldn't change answers)
- What does it cost? (tokens in/out, $ per 1k requests)
- What does it do to latency? (p50/p95)

## Concepts

| Term | Meaning |
|---|---|
| Suite | Task definition: canonical system prompt + user template with `{{vars}}`, task type, cases, reference model |
| Case | One input row (vars) + optional expected output |
| Reference model | Model the canonical prompt was tuned for. Its canonical output is the agreement anchor |
| Variant `baseline` | Canonical prompt, sent unchanged to every model |
| Variant `shadow` | Per-model rewritten prompt (active shadow version for that model) |
| Shadow prompt | Versioned rewrite per (suite, model). Strategy: `heuristic`, `llm`, `manual`, `search` |
| Run | Matrix of models × variants × cases (× repeats), results persisted |

## Architecture

```
web/ (Vite + React + Tailwind v4, hand-rolled SVG charts)
  │  fetch /api/*, EventSource /api/runs/:id/events
server/ (Node 24 + Hono, node:sqlite, tsx)
  ├─ providers/   anthropic (official SDK) · generic gateway (any OpenAI-compatible
  │               router) · direct OpenAI-compatible (OpenAI, Gemini, Groq, Together,
  │               Ollama) · simulated
  ├─ rewrite/     model-family profiles · composable heuristic transforms ·
  │               LLM meta-prompt rewriter · validation (vars preserved) · shadow search
  ├─ scoring/     normalize (label / JSON / text) · correctness · agreement ·
  │               ROUGE-L · Wilson CI · McNemar · Cohen/Fleiss kappa · aggregation
  ├─ runner.ts    job matrix, per-provider concurrency, retries, response cache, SSE
  └─ db.ts        SQLite at data/shadowbench.db
shared/types.ts   types shared by server + web
```

Single `npm run dev` runs both (Vite proxies `/api` to Hono on :8787).
`npm run build && npm start` serves the built UI from Hono.

## Scoring

Per output: `parsed` (normalized answer), `format_ok` (output obeyed the contract
exactly), `correct` vs expected (null when no expected), `score` in [0,1].

- classification: label match (case-insensitive, extracted from prose if needed)
- extraction (JSON): field-level match fraction; correct = all fields match
- freeform: ROUGE-L F1 vs expected; correct = score ≥ threshold (default 0.45)

Agreement: same comparator, run between a model's output and the reference model's
**baseline** output for the same case (and sample).

Per (model, variant): accuracy + 95% Wilson CI, agreement-with-reference, format
compliance, error/refusal rate, avg tokens in/out, total cost, cost / 1k requests,
latency p50/p95/mean.

Per model (baseline vs shadow): deltas, **flips** (fixed = wrong→right,
broken = right→wrong), exact McNemar p-value on paired correctness.

Fleet: pairwise agreement matrix per variant, Fleiss' kappa (classification),
**portability gap** = reference baseline accuracy − mean(other models' baseline accuracy),
**gap closed** = share of that gap recovered by shadow prompts.

Recommendation per model: `adopt` when Δaccuracy > 0 and (McNemar p < 0.1 or
Δagreement ≥ 5pt) and cost increase < 25%; `reject` when Δaccuracy < 0 with more
broken than fixed; else `inconclusive`. Exported as a router config JSON
(model → system/user template).

## Simulator (demo mode)

No keys needed. Clearly labeled `SIMULATED` everywhere. Each sim model has a skill
level and **prompt-feature preferences** (XML tags, markdown headers, few-shot,
explicit output contract, label enumeration, instruction position, verbosity).
`fit(prompt)` is computed from the real prompt text, so editing a shadow prompt
changes simulated results. Seeded RNG = hash(model, prompt, case, sample) →
deterministic, cacheable. Wrong answers pick confusable labels; format failures wrap
answers in prose / code fences. Tokens ≈ chars/4; latency = TTFT + tokens/TPS +
log-normal jitter; cost uses the mirrored real model's pricing.

## Rewriting

Heuristic transforms (composable, pure): `system_hoist`, `xml_sections`,
`markdown_sections`, `label_enum`, `json_skeleton`, `format_lock`, `few_shot`,
`instruction_recency`, `trim_fluff`, `answer_line`. Family profiles pick a default
subset + a guidance paragraph. LLM rewriter: meta-prompt containing canonical prompt,
task contract, target family guidance; returns JSON `{system, user, changes[],
rationale}`; validated (all `{{vars}}` kept, none added) with one repair retry.
Shadow search: evaluate N candidate transform subsets on a dev sample, keep the best
by (agreement, accuracy, cost).

Few-shot examples come from cases flagged `is_example`; those cases are excluded from
scoring to avoid leakage.

## Non-goals (MVP)

Auth / multi-user, multi-turn conversations, tool-use prompts, streaming TTFT
measurement on real providers (latency = full response wall time), batch APIs.

## Future direction

- Live shadow traffic: proxy mode that mirrors a % of production router traffic to
  shadow prompts and scores agreement online.
- Judge-model rubric scoring for freeform with judge calibration.
- Prompt-drift alerts when a provider silently updates a model.
- Per-route effort/temperature search alongside prompt rewriting.

## Decision: router-agnostic by construction (2026-12-03)

No router is privileged. Instead of a dedicated provider per router there is one
`gateway` provider configured by `GATEWAY_BASE_URL` / `GATEWAY_API_KEY` /
`GATEWAY_NAME` / `GATEWAY_HEADERS`. It covers OpenRouter, LiteLLM, Portkey, Vercel AI
Gateway, Cloudflare AI Gateway and self-hosted proxies the same way.

- **Catalog.** The seeded real models are direct-provider only. Router models come from
  `POST /api/models/import`, which reads any provider's OpenAI-style `GET /models`
  listing (`server/providers/gateway.ts#parseModelList`). Prices are resolved in order:
  the listing's own per-token pricing, then `REFERENCE_PRICES` matched by `modelKey`,
  then $0 with a "price unknown" note. Hand-entered prices survive re-import unless the
  listing publishes a price.
- **Model identity across routers.** Routers spell the same model differently, so
  `modelKey()` reduces ids to a vendor-neutral key: it strips the vendor prefix, the
  `:variant` suffix and any date/channel suffix, and maps dots between digits to dashes.
  The router-config export carries `model_key` per route. The TypeScript snippet matches
  on the exact id first, then on the key.
- **Why one slot rather than many.** An eval targets the router the customer actually
  runs. Comparing several routers side by side is possible later by allowing multiple
  named gateways, but that is not needed for the MVP.
- **Env loading.** `server/env.ts` must be the first import of every entry point. ES
  module imports evaluate before the importing module's body, so loading `.env` inline
  in `index.ts` ran after provider config had already been read.

