# API Contract — /api/maintenance-block

**Method:** POST  
**Auth:** Bearer token required (uses service-role client — safe for native iOS where cookie session is absent). Returns 401 if unauthenticated.  
**Gate:** None for structure — plan structure generation is FREE and always runs. AI coaching voice enrichment is PAID, gated by `maintenance_coaching` (MAINT-02, wired 2026-07-30). Trial/paid users get enriched maintenance weeks; free/expired users get the rule-engine block unchanged. Enricher failure is silent (ADR-006) — the block is always returned regardless.

## Request body

Empty — no parameters required. All inputs are derived from the authenticated user's plan and `plan.meta`.

```json
{}
```

## Trigger conditions (checked server-side)

The maintenance block generates when all three are true:

1. The plan's last race week is date-complete (`isDatePastWeek(lastRaceWeek, now)` — §73 date-window doctrine, never index compare).
2. `result_embedded` is non-null on that race week (§74 — race result has been logged).
3. No week with `phase === 'maintenance_restoration' | 'maintenance_base'` already exists in the plan.

If condition 3 fails, the route is **idempotent** — returns `{ plan, skipped: true }` with the existing plan unchanged.

## Response — 200 (generated)

```json
{
  "plan": { /* full updated Plan object with maintenance weeks appended */ },
  "weeks_added": 7
}
```

For trial/paid users the appended maintenance weeks additionally carry AI voice: each session gets `coach_notes`, and each week gets a `coach_debrief` string (one flat, factual sentence per §75). `coach_debrief` is absent when the user is free/expired or the enricher failed.

## Response — 200 (skipped — already generated)

```json
{
  "plan": { /* existing Plan object, unchanged */ },
  "skipped": true
}
```

## Error responses

| Status | Condition |
|--------|-----------|
| 400 | No race week found in plan, or race result not yet logged |
| 401 | Missing or invalid Bearer token |
| 404 | No plan found for user |
| 500 | Maintenance block generation or plan save failed (invariant violation or DB error) |

## Side effects

- Calls `savePlanForUser()` which writes to `plans.plan_json` via service-role client.
- `savePlanForUser` archives the pre-maintenance plan in `plan_archive` before writing (standard behaviour).
- Invalidates `plan_weekly_notes` cache (standard `savePlanForUser` side-effect).

## Architecture notes

- Generator lives in `lib/plan/maintenance.ts → generateMaintenanceBlock()`. Pure function, no AI calls.
- AI enricher lives in `lib/ai/enrichMaintenance.ts → enrichMaintenanceBlock()` (MAINT-02). Called by the route after generation, only when `isFeatureAllowed('maintenance_coaching', tier)`. Same hybrid pattern as `lib/ai/enrich.ts` — Haiku (`ANTHROPIC_MODEL`), Zod-validated output, silent failure returns the rule-engine weeks unchanged. Adds `coach_notes` per session + `coach_debrief` per week. Voice register locked in §75. Rendered on the Today maintenance card with a `CoachByline` + moss rail (Pattern 16b); the rule-engine fallback line carries no provenance mark.
- The saved maintenance plan's `meta` carries the finished race forward via `source_race_name`, `source_race_distance_km`, `source_race_date`, `source_race_outcome`, `source_finish_time` (while `race_date` is cleared to `''`, since there is no upcoming race). **`source_race_date` is required for correct post-race coaching recency** — `sessionFeedback` computes "N weeks since the race" from it; without it the model fabricates the elapsed time. Registered in `PlanMetaSchema` so a re-parse doesn't strip them.
- 🔴 **It also carries the three arguments `validateMaintenanceBlock` needs
  (AUDIT-MAINTENANCE-KIND-01, 2026-10-09): `source_base_weekly_km`,
  `source_run_days_per_week`, `source_injured`.** This route is the only place all three
  exist — `baseWeeklyKm` is the RACE plan's base volume and drives §75's
  `VOLUME_CEILING_PCT_OF_BASE` hard cap, so it is **not** recoverable from the stored
  maintenance weeks: deriving it from them would measure them against themselves.
  Without the stamp the daily audit judged a maintenance plan by the RACE-plan
  validator, asking a plan with no taper, peak or race week about all three.
  `validateStoredPlan` dispatches on `plan_kind` and falls back — never to "clean" —
  when the stamp is absent. **Registered in BOTH `types/plan.ts` and `PlanMetaSchema`**;
  omitting the schema half would let a re-parse strip them, which is a defect this repo
  shipped on `plan_kind` the same day.
- Maintenance weeks carry `phase: 'maintenance_restoration'` (Phase 1) or `phase: 'maintenance_base'` (Phase 2).
- Durations are distance-keyed; modifiers for RPE ≥ 8 (+1 week) and DNF (+1 week) stack.
- All coaching numerics live in `GENERATION_CONFIG.POST_RACE_MAINTENANCE_BLOCK`.
- Constitutional invariants enforced by `validateMaintenanceBlock()` in `lib/plan/invariants.ts`.
- See `docs/canonical/CoachingPrinciples.md §75` for the principle behind all maintenance block decisions.

## Engine entry: `createMaintenancePlan` (ADR-027 B4b, `ADR027-B4B-MAINTENANCE`, 2026-12-05)

The trigger checks, §75's five layers and the new plan's meta are the engine's (`lib/engine/maintenanceHandoff.ts`,
imported from `@/lib/engine`). The route answers the three refusals from `maintenanceHandoffBlocked(plan)` before it
reads anything else (the order it always had), then reads completions and health samples, computes the Layer 4
recovery verdict and hands them in with the body's `intent` and `now`. The AI enrichment and the save stay here.
⚠️ `meta.last_updated` is now the handoff's instant, before enrichment rather than after; nothing reads it.

**What the maintenance meta drops (B5-NOTE-TRUTH-JUDGED-01, 2026-12-06).** The race plan's meta is spread in, so its
notes about the race plan came too. The handoff deletes every registered plan note (`NOTE_SOURCES`) except the two
about the runner (`MAINTENANCE_KEEPS_NOTES`: `hr_assumption_note`, `terrain_effort_note`), and exactly these keys
(`RACE_PLAN_ONLY_META`): `plan_intro`, `coach_intro`, `notes`, `confidence_risks`, `early_quality_onset`, `onset_yield`
(text the runner reads, or that the "Why this plan" tiles derive) and `load_residual_week`,
`short_opening_block_weeks`, `uncovered_runway_weeks`, `intensity_reentry_weeks` (weeks the block does not have).
Every other race-plan stamp is a record and is kept whole, including `goal_pace_per_km` (`MAINT-GOAL-PACE-CARRIED-01`,
open). "Behaviour unchanged" holds for the derivation; this is a deliberate change to what the saved plan carries.

## Client integration

`DashboardClient` calls this route from a `useEffect` that fires when `finishedRace` is non-null and no maintenance weeks exist in the loaded plan. On success, calls `setPlan(data.plan)` to update local state immediately. authedFetch never throws on 4xx/5xx — callers must check `res.ok`.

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
**`lib/ai/callAnthropic.ts`**, the single owner, as surface **`enrich-maintenance`**.

- **Behaviour is unchanged.** Same URL, same headers, same body, same silent
  fallback (ADR-006 — the deterministic path always succeeds, AI is enrichment).
- **Every call is now recorded**: `ai_call` with real token counts and an
  estimated cost, or `ai_call_failed` with the reason, status and a truncated
  body. Read them at `GET /api/ops/ai-spend`.
- **A 2xx whose body is not JSON is now a failure**, not an empty answer. This
  route previously could not tell those apart.
- `noRawAnthropicCalls.test.ts` fails the build if this file names
  `api.anthropic.com` again. Full contract: `docs/contracts/api/ops-ai-spend.md`.

## Display units in the enrichment prompt (UNITS-PROSE-01, 2026-09-23)

`enrichMaintenanceBlock`'s context carries a **required** `units` field, so the prompt quotes the
race distance in the units the runner reads (ADR-015's amendment — the AI layer is a display
surface). No request or response shape changed.

- ⚠️ **Read with the SERVICE client, deliberately.** The first cut created a
  `createUserScopedClient` here and `rlsCoverage.test.ts` went red — not on this read, but on
  another operation in the route, because introducing a JWT client into a service-role route makes
  every operation in it ambiguous, and **under a JWT client an unpermitted write no-ops silently**.
  This route already holds `serviceClient` and the user is already authenticated.
- ⚠️ `units` is **required, not optional**: an optional field lets a new caller omit it silently
  and get kilometres.

## Execution ceiling

`export const maxDuration = 300` — this route can reach the model, so it states its own ceiling
rather than inheriting a platform default that has changed twice. The reasoning, the measured
durations and the client-side `AbortSignal` timeout are owned by
**`docs/contracts/api/ai-route-duration.md`** and are referenced, never restated here: fourteen
copies of one number is how the number drifts (`OPS-FN-DURATION-01`, 2026-11-08).

## Concurrency (ARCH-ENG-016, 2026-11-30)

This route reads the plan's **version** (the stored `updated_at`) with the plan itself and passes it
to `savePlanForUser` as `{ expect_version }`, so the write is a **compare-and-set**: it lands only if
the row is still the one the route read.

⚠️ **OBSERVE-ONLY. A mismatch does not change the response.** The writer records a
`plan_save_conflict` ops event and then writes anyway — refusing a save is a runner-facing error
state the Design Board owns, and `ADR027-B4B-SAVE-CONCURRENCY` deliberately did not make that
decision. **So this route's contract is unchanged; what is new is that a lost update now leaves a
trace.** See `docs/contracts/api/ops-events.md` § `plan_save_conflict`.

## 2026-12-03 — tier gate repointed (`ENGINE-TIER-GATE-PLACEMENT-01`)

This route's paid/free check now imports `isFeatureAllowed` from **`@/lib/featureAccess`** instead
of `@/lib/plan/canUseFeature`. 🔑 **No interface change**: same function, same arguments, same
result, same 403 behaviour. The module moved because it was tier POLICY living inside the engine,
and ADR-003 puts the paid/free decision at the route boundary — so it was counted as engine
consumer surface and would have become public API when the engine extracts.

⚠️ Recorded here because `audit-docs.sh` holds the rule *touch a route, touch its contract*, and
that rule has no exemption for a mechanical repoint — deliberately, since a gate with an
"it's only an import" escape hatch is a gate that stops noticing.
