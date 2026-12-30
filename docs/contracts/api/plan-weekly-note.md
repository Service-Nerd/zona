# API Contract — /api/plan-weekly-note

**Method:** POST  
**Auth:** Supabase session required. Returns 401 if unauthenticated.  
**Gate:** `activity_intelligence` (PAID/TRIAL). Returns 403 for free users.

## Request body

```json
{
  "week_n": 7
}
```

| Field | Required | Description |
|-------|----------|-------------|
| `week_n` | Yes | Canonical `week.n` key (ADR-013), not array position. Equals the 1-indexed position on race plans, but continues at 26+ on a standalone maintenance plan whose array restarts at 0. Must be a positive integer. |

## Response — 200

```json
{
  "headline": "Quality and long run this week. Hard stuff first.",
  "items": [
    "Run the quality session when fresh — not back-to-back with another hard day.",
    "The long run should be Zone 2 only."
  ],
  "cached": false
}
```

| Field | Type | Description |
|-------|------|-------------|
| `headline` | `string` | One sentence naming the week's job |
| `items` | `string[]` | 0–2 short coaching cues — priority session and/or pacing/recovery |
| `cached` | `boolean` | `true` if returned from the `plan_weekly_notes` cache, `false` if freshly generated |

## Error responses

| Status | Condition |
|--------|-----------|
| 401 | Missing or invalid session |
| 403 | Free tier user |
| 404 | Plan not found OR no week in the plan carries `week.n === week_n` |
| 422 | Missing or non-positive `week_n` |
| 503 | AI generation failed OR response unparseable (ephemeral — no row written; client falls back to rule-engine voice silently per ADR-006) |

## Idempotency

Keyed on `(user_id, week_n)` via the `plan_weekly_notes` primary key. Subsequent calls for the same week return the cached row without re-generating. **Except a note older than the plan** (SAVEPLAN-PARTIAL-THROW-01, 2026-12-18): the plan's version (`plans.updated_at`) is read beside the cache, and a row whose `generated_at` is before it is regenerated (`producedBeforeVersion`, compared as instants). This covers a save whose notes clear failed after the plan landed, which `savePlanForUser` now records rather than throws. A failed plan read serves the cache as before.

## Cache invalidation

Cached rows are deleted en bloc on **every plan save** via `lib/plan.ts → savePlanForUser`. This covers all writes through one path:

- Plan regeneration
- R20 reshape (auto and user-initiated)
- Confirmed plan adjustments
- Reverted adjustments
- Zone recalibration

The next Plan-screen view regenerates lazily against the new session shape. Prevents the failure mode where a cached note narrates sessions that no longer exist after a regen.

## Continuity (AI-DEPTH-04/10)

The route fetches the most recent prior week's note (`WHERE week_n < req.week_n ORDER BY week_n DESC LIMIT 1`) and passes it to the prompt as a `previousWeeklyNote` block. The prompt instructs the model to reference last week's framing at most once, only when this week tracks against it (improvement, repeat-issue, deload-then-reintroduce-volume).

Null on week 1, or after cache invalidation cleared the row.

## Data used by the route

- `plans` — current plan; resolves the week via `findWeekByN(plan.weeks, week_n)` (by `week.n`, never `plan.weeks[week_n - 1]` — out of bounds on a maintenance plan) for session shape, `meta.race_date` / `meta.race_name` / `meta.race_distance` for race countdown

⚠️ **The time-to-race figure handed to the model comes from `weeksUntilRace` in `lib/format.ts`** (ADR-015's owner; ADR-015 Am. 1 makes a number handed to the model a display surface). Until 2026-11-15 this route hand-rolled it from `Date.now()`, so the figure — and in `plan-weekly-note` the *"Race week."* branch that keys on `=== 0` — **moved with the hour the note was generated**: a race 4 days out read *"1 week to race."* at 08:00 and *"Race week."* at 19:00 (`PLAN-COUNTDOWN-SOURCE-01`).
- `user_settings` — `first_name` for the single-mention voice rule
- `plan_weekly_notes` — most recent prior week's note for continuity

## AI model

`ANTHROPIC_MODEL` (Haiku) — short input, short output, single-shot composition. Cost-bounded per (user × week). Swap to `ANTHROPIC_MODEL_DEEP` (Sonnet) in `app/api/plan-weekly-note/route.ts` if quality is weak — one-line change.

## Prompt source

`lib/ai/prompts/planWeeklyNote.ts → buildPlanWeeklyNotePrompt()`. Parsed by `parsePlanWeeklyNoteResponse()` in the same file (structured `HEADLINE: …` / `ITEM: …` text → object).

## The Anthropic call — OPS-AI-OWNER-01 (2026-09-20)

This route no longer calls Anthropic directly. It goes through
**`lib/ai/callAnthropic.ts`**, the single owner, as surface **`plan-weekly-note`**.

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

## Week coordinate — ADJUST-WEEK-COORD-01 (2026-11-21)

`findWeekByN` (`lib/plan/weekResolution.ts`) falls back to the array position only for a legacy week with no `n`. It used to fall back for ANY miss, so a `week_n` no week carries resolved to whichever week sat at that position. That request now gets the 404 above. Measured 2026-11-21: 0 live rows in `session_completions`, `run_analysis`, `session_overrides` or `plan_adjustments` carry a `week_n` their runner's live plan lacks, so no stored key changes resolution.

## 2026-12-03 — tier gate repointed (`ENGINE-TIER-GATE-PLACEMENT-01`)

This route's paid/free check now imports `isFeatureAllowed` from **`@/lib/featureAccess`** instead
of `@/lib/plan/canUseFeature`. 🔑 **No interface change**: same function, same arguments, same
result, same 403 behaviour. The module moved because it was tier POLICY living inside the engine,
and ADR-003 puts the paid/free decision at the route boundary — so it was counted as engine
consumer surface and would have become public API when the engine extracts.

⚠️ Recorded here because `audit-docs.sh` holds the rule *touch a route, touch its contract*, and
that rule has no exemption for a mechanical repoint — deliberately, since a gate with an
"it's only an import" escape hatch is a gate that stops noticing.

**2026-12-05 (`ADR027-B7-DOORS`):** engine imports now come through `@/lib/engine`. Request, response and behaviour unchanged.

## 2026-12-30 — WEEKLY-NOTES-LONG-RUN-TYPE-01: a long run is named as one

Request and response unchanged. Each session's `type` in the prompt comes from `sessionWords` ("long run", not `easy`), with a count per kind when the week has one and no make-up run (`hasMakeUp`): a make-up sits beside the skipped session it copies. `fastFinish` (a long run carrying
`lr_segment_pace`) adds that it starts easy and gets faster, and the rule on what may not be said; not once the app has cut it back (`eased_for`, `trimmed`, `softened_to`). A session set in minutes is listed without them. `CACHE_MIN_GENERATED_AT` moved, so earlier notes regenerate on next view.
