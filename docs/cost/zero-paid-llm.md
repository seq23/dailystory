# Zero paid LLM — dailystory (Time2Read)

Owner policy, 11 Oct 2026: "nothing should be paid … cut the probes and make them free."

That rule governs **this repo's own automation**: anything a workflow, a script or
an agent here runs unattended. It is not a rule against the product charging for
its own inference, which subscribers pay for. Both lanes are named below, so a
new paid call site cannot appear without someone moving it into one of them.

## The automation lane — $0, and empty today

No script and no workflow in this repository calls a model. The Search Console
collectors, the prerender check and the IndexNow submitter are all deterministic.

The router exists anyway, so that the first job here that *does* need a model has
a $0 door to go through instead of naming its own:

- **Every model call in this repo's automation goes through
  `scripts/llm/free_router.mjs`.** Its models come from the one model plan
  (boss-os `src/shared/models/chains.json`, her yes 4 Dec 2026), read at run time
  by the shared free reader (`search-loop/free-reader`): kind 4, its $0 lanes only
  (Gemini free tier, then OpenRouter `:free` at `max_price` 0), first to last.
  `config/llm_routing.json` holds the policy only: `max_cost_usd: 0`, no paid
  fallback, and no model list (a `models` key is refused). A plan that cannot be
  read is the named stop `MODEL_PLAN_UNREADABLE`.
- **No free lane ever sees a child's text.** Free lanes may train on what they
  are sent; nothing in `supabase/functions` may import the router or the free
  reader (`src/test/guards/model-plan-child-lane.test.ts`).
- **If no free model answers, nothing is generated.** The router returns the
  named stop `NO_FREE_MODEL`. A missing key is `FREE_MODEL_KEY_MISSING`.
  Neither reaches for a model that costs money.
- **A reported cost fails the run.** A non-zero `usage.cost`, or an answer served
  by a model that is not on the free list, throws `PaidCostError`.
- **`npm run llm:check`** confirms the plan reads and kind 4's OpenRouter models
  are still $0; `npm run llm:check -- --ping` also sends one free call. Each
  run prints one `LLM_ROUTER_RECEIPT` line.

## The product lane — paid, funded by subscriptions

The Time2Read product itself calls models in `supabase/functions`: adaptive story
generation, narration, speech-to-text, spelling correction, translation,
dictionary lookups and illustration.

| Where | Endpoints | What it is |
|---|---|---|
| `supabase/functions/*` | `api.cloudflare.com/client/v4/accounts/*/ai` (Workers AI), `api.openai.com`, `api.runware.ai` | Story text, quizzes and word help on Workers AI, then OpenAI's paid API (GPT-6 Luna) only when Workers AI fails (5 Dec 2026); Whisper speech-to-text on Workers AI for every account; admin-only fallback images on OpenAI; TTS; image generation |

This is cost of goods, not an unattended probe: it runs when a paying reader
opens a story, never on a schedule. It is recorded in `config/product_inference.json`
under `paid_lanes[].id = "product-inference"` with its endpoints and model ids,
and the guard below keeps that record honest. The automation config points to
this manifest but never reads its models as fallbacks.

## The guard

`src/test/guards/zero-paid-llm.test.ts` runs in the fast merge gate
(`npx vitest run src/test/guards` in `.github/workflows/checks.yml`). It reads
this document and the routing config and fails when:

- `config/llm_routing.json` is missing, unparseable, or not a $0-only policy
  (it calls the router's own `policyErrors`, so the test and the router cannot
  disagree);
- the routing config lists models of its own (the plan is the only list);
- `CLAUDE.md` does not carry the "nothing paid" line;
- this document is missing, or stops naming both lanes;
- a provider endpoint appears in `scripts/` or `.github/workflows/` — the
  automation lane — without going through the router;
- a provider endpoint appears in `supabase/functions/` that the
  `product-inference` paid lane does not list.

## The model plan check

`npm run model-plan:check` runs search-loop's `bin/model-call-check.mjs` in
`.github/workflows/checks.yml`. It fails on any hard-coded model id or direct
provider call that `model-plan.allow.json` does not list with its group
(C probe target, D not a caller, R plan reader, B product runtime pending her
ruling) and a reason. The model list itself changes only in the plan.
