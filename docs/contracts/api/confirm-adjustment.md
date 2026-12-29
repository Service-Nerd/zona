# API Contract — /api/confirm-adjustment

**Method:** POST  
**Auth:** Bearer token (paid/trial).  
**Gate:** `dynamic_reshape_r20` — returns 403 for free tier.

## Request body

```json
{ "adjustment_id": "uuid" }
```

Required. Returns 422 if missing.

## Response — 200

```json
{ "plan": { /* full updated Plan object */ } }
```

The returned plan has the adjustment's `sessions_after` applied to the relevant week.

## Error responses

| Status | Condition |
|--------|-----------|
| 401 | No valid session |
| 403 | Free tier |
| 404 | Adjustment not found (or belongs to another user). `reason: 'closed'` when the read worked and the offer is gone: the client clears its card |
| 409 | Adjustment status is not `pending` |
| 422 | `adjustment_id` missing |
| 500 | `{ error: 'Could not save the plan' }`. The plan save threw. **The adjustment stays `pending` and the Me flag is untouched**, and `plan_save_failed` is recorded with `route: 'confirm-adjustment'` (ADJUST-STATUS-WITHOUT-SAVE-01) |

## Notes

- **Order (ADJUST-STATUS-WITHOUT-SAVE-01, 2026-10-16): the plan is saved FIRST.** Only after it succeeds are the `plan_adjustments` status and the `user_settings` flag written (those two in parallel). They used to run in one `Promise.all` with the save, so a failed save still flipped the row and the flag, and the change card vanished with nothing to retry.

- 🔴 **A 200 DOES NOT PROVE THE ROW FOLLOWED THE PLAN (`CONFIRM-REVERT-WRITE-ERRORS-01`, 2026-11-25).** The plan is saved first, so by the time the status transition runs the runner's plan has already changed. Answering non-200 would make every client show `PLAN_CHANGE_SAVE_FAILED` for a change that landed, which is a worse lie than the card reappearing. So the request still succeeds and the divergence is recorded as **`proposal_transition_incomplete`**, with `outcome`:
  - `row_write_failed` / `flag_write_failed` — the write errored, after one retry. The row write is retried; the flag write is not, because the ROW decides whether a retry can succeed.
  - `conflict` — the conditional predicate matched 0 rows, so the row no longer held the status this route read and another answer got there first. **Not an error.** `observed_status` names what it holds.
- **The status update is CONDITIONAL on the status that was read** (`.eq('status', <read status>)`). It used to be keyed on `id` alone, so two concurrent answers overwrote each other in silence. ⚠️ The **plan** write is still last-writer-wins across two devices; closing that needs the optimistic-concurrency check ADR-027 ARCH-ENG-016 specifies.
- **Owner: `lib/supabase/applyAnsweredProposal.ts`** — the save and the transition for all four routes that answer a proposal (`confirm-adjustment`, `revert-adjustment`, `post-race-reshape/confirm`, `post-race-reshape/revert`). Gated by `lib/api/adjustmentStatusAfterSave.test.ts`; `lib/plan/planRouteClient.test.ts` widened its population to follow the save behind the owner.
- Sets `plan_adjustments.status = 'confirmed'` and `confirmed_at = now()`.
- Saves updated plan via `savePlanForUser` (archives previous plan to `plan_archive`).

## Data scoping — PLAN-WEEK-COLLISION-01 (2026-09-18)

Reads against `plan_adjustments` filter `superseded_at IS NULL`, so this route
acts on the LIVE plan only. `week_n` is a within-plan coordinate and a new race
plan restarts `week.n` at 1, so an unfiltered lookup would resolve an adjustment
belonging to a plan that no longer exists.

Consequence worth stating: an adjustment created under a PREVIOUS race plan can
no longer be confirmed or reverted. That is intended — the plan it was computed
against has been archived, and applying it would reshape weeks it was never
calculated for.

No request or response shape changes. Enforced by
`lib/plan/supersedeCoverage.test.ts`; the table list is reconciled against the
live schema by `scripts/check-db-drift.ts`.

## Supabase client — ADJUST-PLAN-SAVE-CLIENT-01 (2026-10-13)

**This route authenticates off the Bearer token, so the save must not use the cookie client**:
on native there is no cookie session, `auth.uid()` is NULL, `plans` RLS refuses the upsert and
`savePlanForUser` throws. Measured 3× on production, all one account, all
`new row violates row-level security policy for table "plans"`.

**It passes the SERVICE client.** ⚠️ This section said `createUserScopedClient(req)` until
2026-10-16; that was the fix's abandoned first cut. `savePlanForUser` calls
`reanchorCharityGrant`, which UPDATEs `charity_codes`, and a user-scoped client may only SELECT
that table, so charity grants would have stopped re-anchoring silently. `adjust-plan` carries
the reasoning; `lib/plan/planRouteClient.test.ts` enforces the choice across every
`savePlanForUser` call in `app/api`.

## Write-back — READINESS-WRONG-DAY-01 (2026-10-17)

The stored lists are written back through `applyAdjustmentDays` (`lib/coaching/applyAdjustmentDays.ts`): they must
be **seven entries, Mon → Sun**, and only the days that **differ** are written. A malformed row (the pre-fix
one-session readiness shape) is refused with **`409 { error: 'This change can no longer be applied' }`** and nothing
is saved. Before this, the write was positional, so a one-session row would have landed on Monday, and every day
of the week was rewritten, undoing changes made since.

## Week coordinate — ADJUST-WEEK-COORD-01 (2026-11-21)

A row whose `week_n` no week of the live plan carries is **refused**: `409 { error: 'This change can no longer be applied', reason: 'week_not_found' }`, nothing saved, the row stays `pending`, the Me flag untouched, and `adjustment_week_not_found` recorded. It used to save the unchanged plan and mark the row `confirmed`. The week is resolved by `findWeekByN`. Every client keeps the card on a non-200 (`PLAN_CHANGE_SAVE_FAILED`), and the runner can still clear it: `revert-adjustment` resolves the same row without a save. The owner is `lib/plan/weekResolution.ts` (`getCurrentWeekN`, `weekNAt`, `findWeekByN`, `weekIndexOfN`, `lastWeekN`; `getCurrentWeekOrdinal` for display only), and `lib/plan/weekCoordinate.test.ts` fails the build on a position written as a key (ARCH-ENG-015).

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

### ADR027-B7-ADJUST-DAYS-API (2026-12-04) — this route is entirely behind the engine's door

It imports **no engine module directly.** `applyAdjustmentDays` and `findWeekByN` both arrive
through **`@/lib/engine`**, the declared API (ADR-027 B7 step 2), and `readPlanJson` still comes
from the `@/lib/plan` persistence barrel, which § B7 decision 4 rules correct. No behavioural
change: same functions, same call order, one import specifier.

🔑 **`applyAdjustmentDays` was PUBLISHED, not moved — the first ruling in four bricks where the
module was genuinely engine.** `fetchWeeklyLoad` left because a database read is the caller's, the
tier gates left because ADR-003 puts that decision at the route boundary, `getInternalBaseUrl` left
because the app's own hostname is not the engine's business. This one owns *"write an adjustment's
sessions back into the plan week"*, refuses a malformed seven-day row rather than guessing at it,
and exists because of `READINESS-WRONG-DAY-01` — a coaching-correctness defect where a positional
write put an accepted recovery ease on **Monday** and left today hard.

⚠️ **It is NOT ADR-020's mutator, and the distinction is load-bearing.**
`INV-PLAN-SINGLE-CONSTRUCTION` forbids any surface to *"append, prepend, or mutate `plan.weeks`"*
after generation and names `composePlanWithFoundation` as the sole exception. This writes
`week.sessions` of a week that already exists; its signature takes `Pick<Week, 'sessions'>` and
cannot reach a plan.

Gated by `lib/plan/engineContract.test.ts` · *“confirm- and revert-adjustment reach the engine ONLY
through the index”*, which pins the door's symbol set exhaustively (a boundary is only as tight as
what it meters), requires the persistence barrel to stay, and forbids both pre-ruling deep paths.

## Engine entry: `adapt` (ADR-027 B4b, `ADR027-B4B-ADAPT`, 2026-12-05)

The route computes its change with `adapt({ kind: 'proposal_answered', … })` from `@/lib/engine` (ARCH-ENG-012). Previously it called the route's own clone + `findWeekByN` + `applyAdjustmentDays` (applying `sessions_after` over `sessions_before`) directly.
**Behaviour unchanged**: `adapt` calls the same function with the same arguments, and `lib/engine/adapt.test.ts` holds
each event against a direct call. Request, response, status codes and the save path are as above.

## The week is settled with the sessions — SWAP-TO-EASY-KEEPS-SESSION-01 (2026-12-25)

The event also carries `triggerType`, `now` and `answer: 'confirmed'`. After writing the days `adapt` runs `settleReshapedWeek`, the follow-up the plan
check runs: `quality_downgraded`, the week's label and theme when they became false, the tune-up offer and the re-entry note, and on a build-up week `weekly_km` and `eased_from` (§116 Am. 17). The saved plan is now the
one that was checked, bar rest days, which stay unset.

**2026-12-26 (EASE-TRIMS-HOLD-BACK-01):** the event also carries `triggerDetail`, the row's `trigger_detail`. `adapt` writes each long run in its `later_long_runs` onto its own week, moving only the fields the hold changed. One whose day has passed, or whose size is no longer what the change was built on, is left alone. Confirmed after the change's own long run day (UTC date), it is refused with the existing 409 and nothing is written; the card stays and Revert clears it.

**2026-12-29 (EASE-TRIMS-BEGINNER-HOLD-01):** the route also reads the week's answered sessions, the runner's moves and their timezone. A worn-out offer that rests a run already logged, moved to another day, or missed, is refused: `409 { error: 'This change can no longer be applied', reason: 'rest_day_gone' }`, nothing saved, the row still `pending`. Every engine refusal now carries its `reason`. If the week's sessions or moves cannot be read: `503`, nothing saved.
