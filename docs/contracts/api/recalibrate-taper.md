# API Contract — /api/recalibrate-taper

**Method:** POST
**Auth:** Bearer token.
**Gate:** `dynamic_reshape_r20` — PAID/trial. A free caller is **skipped, not refused**
(200 with `reason: 'subscription_required'`), because this route fires automatically at
taper entry rather than on a tap: a 403 would surface as an error the runner did not cause.

Written 2026-10-13 under `ADJUST-PLAN-SAVE-CLIENT-01`, which removed a dead cookie client
from this route and found it had no contract at all. Reduces `CONTRACT-COVERAGE-01` by one.

## Request body

None. Everything is derived from the user's live plan and `strava_activities`.

## Response — 200, recalibrated

```json
{ "recalibrated": true, "plan": { /* full Plan */ } }
```

## Response — 200, skipped

```json
{ "skipped": true, "reason": "no_plan" }
```

`reason` is one of `subscription_required` · `no_plan` · `no_taper_phase` ·
`actuals_query_failed` · any `result.skipReason` from `recalibrateTaper`.

⚠️ **Every skip is a 200.** The route is idempotent and fires once per plan (guarded by
`plan.meta.taper_recalibrated_at`), so "nothing to do" is the common case, not a failure.

## Response — 401

```json
{ "error": "Unauthorized" }
```

## Preconditions the route checks, in order

1. Paid or trial · 2. a live plan exists · 3. the current week is the **first** week of the
taper phase · 4. `meta.taper_recalibrated_at` is absent · 5. at least
`TAPER_RECAL_MIN_WEEKS_DATA` actual weeks on record for build/peak weeks · 6. the actual
functional peak is below `TAPER_RECAL_VOLUME_THRESHOLD_PCT` of the planned peak.

## Supabase client

Service client throughout, including the `savePlanForUser` write — it authenticates off
the Bearer token, so a cookie client's `auth.uid()` would be NULL on native and `plans`
RLS would refuse the upsert (`ADJUST-PLAN-SAVE-CLIENT-01`). Enforced by
`lib/plan/planRouteClient.test.ts`.

## What it changes

Every taper session is scaled except race week and shakeouts (since 2027-01-01, `RACE-WEEK-SEVEN-DAYS-01`): the easy-run
floor was raising a pre-race shakeout in the week before an early-week race.

## Doctrine

CoachingPrinciples §68. ADR-006 — this is the deterministic step only; no AI call.


## Plan read — PLANS-SINGLE-NOT-MAYBE-01 (2026-10-16)

The `plans` row is read through `readPlanJson` (`lib/planRead.ts`), the one owner of that query. It uses
`.maybeSingle()`, so a runner with **no plan is `null` with no error**, not the PostgREST 406 that made up 89
of 94 Supabase warnings in a day. **A database error now answers `500 { error: 'Could not load your plan' }`.** It used to be indistinguishable from "no plan" and answered as if the runner had none.

## Week coordinate — ADJUST-WEEK-COORD-01 (2026-11-21)

The current week is `getCurrentWeekN` (`week.n`), the coordinate the taper phase's `start_week` is in. `computeTaperRecalibration` reads the pre-taper anchor as the week keyed `start_week - 1` and reports `weeksModified` as `week.n` values; the race week is the plan's last array entry. Before this, a plan with foundation weeks passed the entry check a foundation block's length early and anchored on the wrong week. The client gate in `DashboardClient` uses the same owner. Shapes unchanged. The owner is `lib/plan/weekResolution.ts` (`getCurrentWeekN`, `weekNAt`, `findWeekByN`, `weekIndexOfN`, `lastWeekN`; `getCurrentWeekOrdinal` for display only), and `lib/plan/weekCoordinate.test.ts` fails the build on a position written as a key (ARCH-ENG-015).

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

## Engine entry: `adapt` (ADR-027 B4b, `ADR027-B4B-ADAPT`, 2026-12-05)

The route computes its change with `adapt({ kind: 'taper_due', … })` from `@/lib/engine` (ARCH-ENG-012). Previously it called `computeTaperRecalibration(...)` directly.
**Behaviour unchanged**: `adapt` calls the same function with the same arguments, and `lib/engine/adapt.test.ts` holds
each event against a direct call. Request, response, status codes and the save path are as above.
