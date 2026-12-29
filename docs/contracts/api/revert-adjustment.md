# API Contract — /api/revert-adjustment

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

The returned plan has the adjustment's `sessions_before` snapshot restored to the relevant week, on the days it changed. `injury_flag` (§112 Am. 5) goes on and comes off by itself: a day where only the flag changed keeps its run as it is now, and a flag another change put there stays.

## Error responses

| Status | Condition |
|--------|-----------|
| 401 | No valid session |
| 403 | Free tier |
| 404 | Adjustment not found (or belongs to another user). `reason: 'closed'` when the read worked and the offer is gone: the client clears its card |
| 409 | Adjustment already has status `reverted` |
| 422 | `adjustment_id` missing |
| 500 | `{ error: 'Could not resolve this change' }`. Week-not-found branch only: the `plan_adjustments` write failed, so the row is still `pending`, the Me flag untouched, and a retry can succeed. The flag is written only after the row; its failure alone is recorded and does not fail the request |
| 500 | `{ error: 'Could not save the plan' }`. The plan save threw. **The adjustment stays `pending` and the Me flag is untouched**, and `plan_save_failed` is recorded with `route: 'revert-adjustment'` (ADJUST-STATUS-WITHOUT-SAVE-01) |

## Notes

- 🔴 **A 200 DOES NOT PROVE THE ROW FOLLOWED THE PLAN (`CONFIRM-REVERT-WRITE-ERRORS-01`, 2026-11-25).** The plan is saved first, so by the time the status transition runs the runner's plan has already changed. Answering non-200 would make every client show `PLAN_CHANGE_SAVE_FAILED` for a change that landed, which is a worse lie than the card reappearing. So the request still succeeds and the divergence is recorded as **`proposal_transition_incomplete`**, with `outcome`:
  - `row_write_failed` / `flag_write_failed` — the write errored, after one retry. The row write is retried; the flag write is not, because the ROW decides whether a retry can succeed.
  - `conflict` — the conditional predicate matched 0 rows, so the row no longer held the status this route read and another answer got there first. **Not an error.** `observed_status` names what it holds.
- **The status update is CONDITIONAL on the status that was read** (`.eq('status', <read status>)`). It used to be keyed on `id` alone, so two concurrent answers overwrote each other in silence. ⚠️ The **plan** write is still last-writer-wins across two devices; closing that needs the optimistic-concurrency check ADR-027 ARCH-ENG-016 specifies.
- **Owner: `lib/supabase/applyAnsweredProposal.ts`** — the save and the transition for all four routes that answer a proposal (`confirm-adjustment`, `revert-adjustment`, `post-race-reshape/confirm`, `post-race-reshape/revert`). Gated by `lib/api/adjustmentStatusAfterSave.test.ts`; `lib/plan/planRouteClient.test.ts` widened its population to follow the save behind the owner.

- **Order (ADJUST-STATUS-WITHOUT-SAVE-01, 2026-10-16): the plan is saved FIRST.** Only after it succeeds are the `plan_adjustments` status and the `user_settings` flag written (those two in parallel). They used to run in one `Promise.all` with the save, so a failed save still flipped the row and the flag, and the change card vanished with nothing to retry.

- Sets `plan_adjustments.status = 'reverted'` and `reverted_at = now()`.
- Saves updated plan via `savePlanForUser` (archives current plan to `plan_archive` before overwrite).
- Works for any adjustment status except `reverted`.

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

A row whose `week_n` no week of the live plan carries is **resolved without a save**: `200 { plan, reason: 'week_not_found' }`, the row marked `reverted` and then the Me flag cleared, the plan NOT written, and `adjustment_week_not_found` recorded (with any write error). It used to save the unchanged plan as well. "Reverted" claims the change is not in the plan, which is true when no week carries it; confirm REFUSES the same row because "confirmed" would claim the opposite. Refusing both would strand a pending row: `adjust-plan` re-serves a pending row before it runs the engine. The week is resolved by `findWeekByN`. ⚠️ The four rows misplaced before the fix still name a real (wrong) week, so a revert of one of them applies `sessions_before` to that wrong week: `docs/runbooks/adjust-week-coord-repair.md`. The owner is `lib/plan/weekResolution.ts` (`getCurrentWeekN`, `weekNAt`, `findWeekByN`, `weekIndexOfN`, `lastWeekN`; `getCurrentWeekOrdinal` for display only), and `lib/plan/weekCoordinate.test.ts` fails the build on a position written as a key (ARCH-ENG-015).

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

The route computes its change with `adapt({ kind: 'proposal_answered', … })` from `@/lib/engine` (ARCH-ENG-012). Previously it called the route's own clone + `findWeekByN` + `applyAdjustmentDays` (applying `sessions_before` over `sessions_after`) directly.
**Behaviour unchanged**: `adapt` calls the same function with the same arguments, and `lib/engine/adapt.test.ts` holds
each event against a direct call. Request, response, status codes and the save path are as above.

## The week is settled with the sessions — SWAP-TO-EASY-KEEPS-SESSION-01 (2026-12-25)

The event also carries `triggerType`, `now` and `answer`: `'declined'` for a pending row (only the days are written), `'undone'` for an applied one.
An undo also runs `unsettleReshapedWeek`, which, once the hard session
is back, removes the downgrade stamp and rewrites the week's label and theme if they were the engine's words for the eased week. A re-entry note cut on confirm stays cut.

**2026-12-25 (EASE-TRIMS-NEXT-WEEK-01):** on a build-up week an undo gives `weekly_km` its own figure back and removes that cut's trigger from `eased_from.why`; the planned figures stay on record, so the total is right in any order. A change applied before this shipped never moved the total, so its undo leaves it. Before this, `adapt` threw on any undo of an applied change in a build-up or walk-run week (`weekLabel` has no words for those phases).

**2026-12-25 (EASE-TRIMS-NEXT-WEEK-01):** declining a pending change whose confirm had already saved the plan is settled as an undo.

**2026-12-26 (EASE-TRIMS-HOLD-BACK-01):** an undo also puts back every long run in `trigger_detail.later_long_runs`, field by field, so new paces set in between are kept and the minutes follow the distance. One whose day has passed, or whose size has since changed, is left alone. Declining a change that was never saved leaves later weeks alone.
