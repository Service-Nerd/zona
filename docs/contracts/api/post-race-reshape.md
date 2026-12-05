# Contract — `POST /api/post-race-reshape`

**Authority**: this document defines the request and response contract. Any change to either
updates it in the same commit.

Written 2026-11-08 under `OPS-FN-DURATION-01`, which changed this route and found it had **no
contract at all** — one of `CONTRACT-BACKFILL-01`'s 13. 🥇 *Writing a contract is a code
review*, and this one is recorded below.

Tier: **PAID / trial**, via the `dynamic_reshape_r20` gate. ADR-012 (reshape authority) and
`CoachingPrinciples §74` govern the behaviour.

**Prompt source:** `lib/ai/prompts/postRaceReshape.ts` — the AI layer, which lives in `lib/ai/` and not in the engine (`docs/contracts/engine.md` § *What this contract does NOT cover*; moved by `ADR027-B7-PROMPTS-OUT`, 2026-12-01).

## Request

```ts
POST /api/post-race-reshape
Authorization: Bearer <supabase access token>     // native rides the Bearer token
{ race_result: RaceResult, race_week_n: number }
```

| Field | Required | Meaning |
|---|---|---|
| `race_result` | yes | What the runner logged: `finish_time`, `distance_km`, `rpe`, `outcome`, … |
| `race_week_n` | yes | `week.n` of the race week (ADR-013: keyed by `week.n`, never array position) |

## Responses

| Status | Body | When |
|---|---|---|
| 401 | `{ error: 'Unauthorized' }` | no user on the request |
| 403 | `{ error: 'Subscription required' }` | `dynamic_reshape_r20` not allowed for the tier |
| 400 | `{ error: 'race_week_n required' }` | the body omits it |
| 404 | `{ error: 'No plan found' }` | the runner has no plan |
| 500 | `{ error: 'Failed to save reshape proposal' }` | the `post_race_reshapes` insert failed |
| 200 | `{ reshape_available: false, reason: 'no_remaining_weeks', plan }` | the race was the last week — **the result is still saved** |
| 200 | the proposal (below) | a reshape was computed |

```ts
{
  reshape_id: string
  reshape_available: true
  summary: string | null            // null when the AI enricher failed (silent, ADR-006)
  weeks_affected: number
  sessions_modified: number
  recovery_window_weeks: number
  distance_bucket: string
  plan: Plan                        // the RESULT-embedded plan, already saved
  preview_weeks: Week[]             // only the affected weeks, each carrying `_week_n`
}
```

## Contract

- 🔴 **THE RESULT IS SAVED BEFORE THE RESHAPE IS PROPOSED, AND THAT ORDER IS THE CONTRACT**
  (§74). `savePlanForUser(planWithResult)` runs first, so logging a race is never lost because
  the reshape failed, was declined, or had nothing to reshape. **Both 200 shapes carry `plan`**
  for that reason: the client must reflect the logged result immediately either way.
- **The proposal is `pending`, never applied.** ADR-012: a structural change is confirmed, not
  silent. Applying it is `POST /api/post-race-reshape/confirm`.
- ⚠️ **AN EARLIER PENDING ROW IS SUPERSEDED, NOT LEFT**, and the reason is a live defect: without
  it, repeated submissions pile up `status: 'pending'` rows, the Today query takes the newest,
  and the card reappears on reload after the runner dismissed it.
- **AI enrichment degrades silently** (ADR-006). `summary` is `null` and `ai_prompt_version` is
  not stamped when it fails; the structural reshape is unaffected. ⚠️ `ai_model` and
  `ai_enriched_at` are the provenance — an `AIMark` belongs on the summary only when they are set.
- **`maxDuration = 300`** — see `docs/contracts/api/ai-route-duration.md`. Sonnet
  (`ANTHROPIC_MODEL_DEEP`); no duration has ever been measured for this surface (0 samples in
  `ops_events.ai_call`).
- **Rate limited** by `guardAiRequest` under the `post-race-reshape` key: `HEAVY_LIMIT` 10/hour
  (`AI_ROUTE_LIMITS`).

## /api/post-race-reshape/confirm and /api/post-race-reshape/revert — applying or undoing the proposal

- 🔴 **BOTH WERE THE TWIN THAT `ADJUST-STATUS-WITHOUT-SAVE-01` LEFT BEHIND (`CONFIRM-REVERT-WRITE-ERRORS-01`, 2026-11-25).** They do the same job as `confirm-adjustment` / `revert-adjustment` — save the plan, then mark the row — and had neither of that fix's two halves: **no `try/catch` around `savePlanForUser`**, so a failed save was a bare 500 with no `plan_save_failed` event, and an **unconditional, unread** status update after it.
- Both now go through **`lib/supabase/applyAnsweredProposal.ts`**, the single owner shared with the two adjustment routes. Consequences, which are the contract:
  - A failed plan save is `500 { error: 'Could not save the plan' }` with `plan_save_failed` recorded under `route: 'post-race-reshape/confirm'` or `.../revert`. The row stays at its prior status, so a retry works.
  - A failed or conflicting status transition is **still a 200** — the plan has already saved — and records `proposal_transition_incomplete` with `outcome: 'row_write_failed' | 'conflict'` (plus `observed_status` on a conflict).
  - The transition is **conditional on the status the route read** (`pending` for confirm, `confirmed` for revert), so two answers cannot overwrite each other.
  - Neither route touches `user_settings.last_adjustment_check_found_change`, and never did — a post-race reshape is not a `plan_adjustments` proposal.
- 🔻 **`/revert` HAS NO CLIENT.** `PostRaceReshapeCard` calls `/confirm`; a sweep of `app/`, `components/` and `lib/` finds **zero** callers of `/revert`. It is live and API-reachable, so it carries the fix; filed as `POSTRACE-REVERT-UNREACHABLE-01` (the `WAITLIST-UNREACHABLE-01` class).

## Consumers

- `components/training/RaceResultSheet.tsx:141` — "Log result" calls this, then emits
  `onReshapeAvailable`
- `components/training/PostRaceReshapeCard.tsx` — renders the proposal; accept goes to `/confirm`
- `app/dashboard/DashboardClient.tsx:3188` — the dismiss path writes `post_race_reshapes` directly

## ⚠️ This path is ARRAY-POSITION numbered, end to end. Do not renumber it piecemeal.

`race_week_n` is **not** `week.n`. Traced through, every link agrees on position + 1:

| | |
|---|---|
| `DashboardClient.tsx:2501` | sends `raceWeekN: raceWeekIdx + 1` |
| `postRaceReshape.ts:145` | `const weekIndex = weekN - 1; reshapedWeeks[weekIndex]` |
| `postRaceReshape.ts:196` | `weeksAffected.push(weekN)`, the same loop variable |
| `injectAIEnrichment` | `const weekN = i + 1` |
| `preview_weeks` | `.map((w, i) => ({ ...w, _week_n: i + 1 }))` |

🔴 **I FILED THIS AS A DEFECT FIRST AND IT IS NOT ONE.** `preview_weeks` stamping `_week_n` from
the index looked like the ADR-013 class — *"`week_n` is keyed by `week.n`, not by array
position"* — so I wrote it up as latent. It survives only until you trace the PRODUCER: the
client sends a position, so the module consuming it as a position is **correct**, and the two
conventions never meet. ⚠️ **Checking the chain rather than stopping at the plausible smell is
what kept a false item out of the backlog.**

**What IS load-bearing:** the agreement is a convention held by five places and asserted by none.
It coincides with `week.n` for every plan whose weeks start at 1 and run contiguously, which is
every plan the engine generates. A future plan kind that numbers weeks otherwise — or any attempt
to "fix" one of these five to read `week.n` on its own — breaks the path silently, because a
wrong week still reshapes. `_week_n` itself has **no consumer outside this route**; it exists only
for the filter on the line below it.

## Not verified

Nothing has run on a device. The `reshape_available: false` branch has no production sample: it
needs a runner whose race is the final week of their plan.

## Concurrency (ARCH-ENG-016, 2026-11-30) — the generate path

This route reads the plan's **version** (the stored `updated_at`) with the plan itself and passes it
to `savePlanForUser` as `{ expect_version }`, so the write is a **compare-and-set**: it lands only if
the row is still the one the route read.

⚠️ **OBSERVE-ONLY. A mismatch does not change the response.** The writer records a
`plan_save_conflict` ops event and then writes anyway — refusing a save is a runner-facing error
state the Design Board owns, and `ADR027-B4B-SAVE-CONCURRENCY` deliberately did not make that
decision. **So this route's contract is unchanged; what is new is that a lost update now leaves a
trace.** See `docs/contracts/api/ops-events.md` § `plan_save_conflict`.

### …and the confirm / revert paths

🔻 **This route's confirm and revert paths pass `{ unchecked }` and the reason is an exposure, not an
oversight.** `confirm` writes `post_race_reshapes.reshaped_plan_json` and `revert` writes
`original_plan_json`, both snapshotted when the reshape was **proposed**; neither reads the `plans`
row it replaces. So a plan the runner changed between proposing and answering is silently
overwritten — **the lost update through the front door**, where one of the two writers is the
runner's own earlier self.

Recording it needs the proposal row to carry the version its plan was computed against, which is a
schema change: `POSTRACE-PROPOSAL-VERSION-01`. ⚠️ Latent — 7 lifetime proposal resolutions in 7
months. The route's own `POST /api/post-race-reshape` read DOES compare-and-set.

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

The route computes its change with `adapt({ kind: 'race_result', … })` from `@/lib/engine` (ARCH-ENG-012). Previously it called `computePostRaceReshape(plan, raceResult, raceWeekN)` directly.
**Behaviour unchanged**: `adapt` calls the same function with the same arguments, and `lib/engine/adapt.test.ts` holds
each event against a direct call. Request, response, status codes and the save path are as above.
