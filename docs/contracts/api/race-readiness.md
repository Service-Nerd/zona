# API Contract — /api/race-readiness

**Method:** POST  
**Auth:** Supabase session required. Returns 401 if unauthenticated.  
**Gate:** `activity_intelligence` (PAID/TRIAL). Returns 403 for free users.

## Request body

Empty (`{}`) — all data derived from the user's plan and Supabase coaching records.

## Response — 200

```json
{
  "content": "Zone discipline held at 79% across the plan — that's the foundation the taper is built on...",
  "cached": false
}
```

| Field | Type | Description |
|-------|------|-------------|
| `content` | `string` | 2–3 sentence AI pre-race readiness assessment in Zonna voice |
| `cached` | `boolean` | `true` if returned from the `race_readiness_notes` cache, `false` if freshly generated |

## Error responses

| Status | Condition |
|--------|-----------|
| 401 | Missing or invalid session |
| 403 | Free tier user |
| 404 | No plan found, or plan has no `race_date` |
| 422 | `daysToRace < 0` (race already passed) or `daysToRace > 14` (outside generation window) |
| 503 | AI generation failed (ephemeral — no row written) |

## Idempotency

Keyed on `(user_id, race_date)` via the `race_readiness_notes` primary key. Subsequent calls for the same race return the cached row without re-generating. A new plan with a different race date generates a fresh row.

## Generation window

Only generated when `daysToRace ∈ [0, 14]`. The route enforces this — calls outside the window return 422. CoachScreen enforces the same condition client-side before calling.

⚠️ **"The same condition" was literally two different computations until 2026-11-15** (`PLAN-COUNTDOWN-SOURCE-01`): the client used `daysUntilRace` (ceil from `now`) and this route hand-rolled `Math.round` from UTC midnight. Both now call `daysUntilRace` in `lib/format.ts`, so the sentence above is true of one function rather than of two that happened to agree on a UTC server.

## Caching / display window

- Stored in `race_readiness_notes` table. One row per `(user_id, race_date)`.
- Card shown from generation until race day (inclusive, `daysToRace = 0`).
- Race readiness (R29) suppresses phase-end summary (R28) when both conditions apply.

## Data used by the route

- `plans` — race name, race date, race distance, week phases (for current phase), total planned sessions
- `user_settings` — `first_name` for personalised greeting
- `run_analysis` — `hr_in_zone_pct`, `ef_trend_pct`, `actual_load_km` across entire plan (manual excluded)
- `session_completions` — completion counts (whole plan) + `rpe` on easy/recovery sessions in last 3 weeks.
  Selected as `week_n, session_day, status, rpe, fatigue_tag, avg_hr, strava_activity_id, apple_health_uuid`.
  ⚠️ **NOT `session_type` — that column has never existed** (AI-COMPLETION-COLUMN-01,
  2026-09-22). The easy/recovery filter therefore ran against an empty array and **had never
  once matched**, so `recentEasyRpe` was always null. The type is resolved from the **plan**
  via `withSessionType()` → `coachingSessionType` (INV-CLASS), and the filter runs on the
  TYPED rows — filtering the raw ones compiles, passes tsc, and matches nothing.

## Prompt source

`lib/ai/prompts/raceReadiness.ts → buildRaceReadinessPrompt()`

## Data scoping — PLAN-WEEK-COLLISION-01 (2026-09-18)

Every read this route makes against a **week-keyed** table
(`session_completions`, `run_analysis`, `session_overrides`,
`session_metric_overrides`, `session_reflections`) filters
`superseded_at IS NULL`, so it sees the LIVE plan only.

`week_n` is a within-plan coordinate: a new race plan restarts `week.n` at 1 and
would otherwise resolve against the previous plan's rows. No request or response
shape changes — this is a scoping guarantee, and the route's output for a runner
on their first plan is byte-identical to before.

⚠️ Reads that resolve a **RUN** rather than a week (`apple_health_uuid`,
`strava_activity_id`) are deliberately NOT filtered: `run_analysis` is
`UNIQUE (user_id, apple_health_uuid)`, so hiding a superseded row would make the
caller believe none exists and the follow-up insert would violate the constraint.

Enforced by `lib/plan/supersedeCoverage.test.ts`.

## The Anthropic call — OPS-AI-OWNER-01 (2026-09-20)

This route no longer calls Anthropic directly. It goes through
**`lib/ai/callAnthropic.ts`**, the single owner, as surface **`race-readiness`**.

- **Behaviour is unchanged.** Same URL, same headers, same body, same silent
  fallback (ADR-006 — the deterministic path always succeeds, AI is enrichment).
- **Every call is now recorded**: `ai_call` with real token counts and an
  estimated cost, or `ai_call_failed` with the reason, status and a truncated
  body. Read them at `GET /api/ops/ai-spend`.
- **A 2xx whose body is not JSON is now a failure**, not an empty answer. This
  route previously could not tell those apart.
- `noRawAnthropicCalls.test.ts` fails the build if this file names
  `api.anthropic.com` again. Full contract: `docs/contracts/api/ops-ai-spend.md`.


## Plan read — PLANS-SINGLE-NOT-MAYBE-01 (2026-10-16)

The `plans` row is read through `readPlanJson` (`lib/planRead.ts`), the one owner of that query. It uses
`.maybeSingle()`, so a runner with **no plan is `null` with no error**, not the PostgREST 406 that made up 89
of 94 Supabase warnings in a day. **A database error now answers `500 { error: 'Could not load your plan' }`.** It used to be indistinguishable from "no plan" and answered as if the runner had none.

## Execution ceiling

`export const maxDuration = 300` — this route can reach the model, so it states its own ceiling
rather than inheriting a platform default that has changed twice. The reasoning, the measured
durations and the client-side `AbortSignal` timeout are owned by
**`docs/contracts/api/ai-route-duration.md`** and are referenced, never restated here: fourteen
copies of one number is how the number drifts (`OPS-FN-DURATION-01`, 2026-11-08).

## 2026-12-03 — tier gate repointed (`ENGINE-TIER-GATE-PLACEMENT-01`)

This route's paid/free check now imports `isFeatureAllowed` from **`@/lib/featureAccess`** instead
of `@/lib/plan/canUseFeature`. 🔑 **No interface change**: same function, same arguments, same
result, same 403 behaviour. The module moved because it was tier POLICY living inside the engine,
and ADR-003 puts the paid/free decision at the route boundary — so it was counted as engine
consumer surface and would have become public API when the engine extracts.

⚠️ Recorded here because `audit-docs.sh` holds the rule *touch a route, touch its contract*, and
that rule has no exemption for a mechanical repoint — deliberately, since a gate with an
"it's only an import" escape hatch is a gate that stops noticing.

---

### ADR027-B7-COMPLETION-VERIFY-OUT (2026-12-04) — one import path changed, nothing else

`isVerifiedCompletion` now comes from **`@/lib/supabase/completionVerification`**: the predicate
left the engine because its doctrine is ADR-011 § 3's read boundary and its subject is one table's
column shape, not anything the engine prescribes. **This route is NOT flipped** — it still holds
deep engine imports; see `docs/contracts/api/phase-summary.md` for the one that reached zero. The
ADR-011 § 3 obligation to filter bare stubs out of analytics counts is unchanged.

---

### ADR027-B7-COMPLETION-TYPE-API (2026-12-04) — this route reaches the engine only through the index

ADR-027 B7 step 4's **eighth flip**, and the brick the seventh promoted: `completionVerification`
leaving the engine took this route from two deep engine modules to one, which is how it entered the
one-away cohort. This clears the one that was left.

`withSessionType` now comes from **`@/lib/engine`**, the declared API.
`lib/coaching/completionSessionType.ts` was **published, not moved** — 50 lines, one export, and
this route is the only non-test importer it has ever had. The argument is the module's own header:
`AI-COMPLETION-COLUMN-01` ruled that a completion's session type *"is not a column and should not
become one: it lives in the plan JSON, where the engine put it"*, and `coachingSessionType` stays
the single owner of what the type IS (INV-CLASS — never a label substring, which the enricher
rewrites, D-17). The join therefore walks `plan.weeks[n].sessions[day]`, which is plan-schema
traversal; **moving it into the app would push plan-JSON addressing out of the engine, the opposite
of what B7 is for.**

⚠️ `CompletionLike` is deliberately **not** exported from the index — a generic constraint is not an
argument or return type, so a caller passing its own row type never names it. That is the opposite
call from `ApplyResult` the day before, and the reason is stated at the export.

**What this route keeps, and must:** `readPlanJson` from the `@/lib/plan` persistence barrel
(§ B7 decision 4). So the claim is **zero DEEP engine imports**, with one index import whose symbol
set is pinned to exactly `['withSessionType']`.

Gated by `lib/plan/engineContract.test.ts` → *"race-readiness reaches the engine ONLY through the
index"*. **Four mutations, each red on its own assertion:** the deep path restored · a SECOND
`@/lib/engine` statement adding `runEngine` (the `.exec()` hole that was live in two arms of that
file earlier the same day — the shared `matchAll` reader catches it) · the ADR-011 § 3 bare-stub
filter deleted · the persistence barrel dropped.
