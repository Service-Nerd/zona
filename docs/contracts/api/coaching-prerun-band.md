# Contract — `GET /api/coaching/prerun-band`

**Authority**: this document defines the request and response contract. Any change to either
updates it in the same commit.

Written 2026-12-01 under `ADR027-B7-PURITY-PAID`, which changed this route's history-reader import
and found it had **no contract at all** — one of `CONTRACT-COVERAGE-01`'s 8 of 71.
🥇 *Writing a contract is a code review*, and this one found a live defect: see
🔴 **§ `PRERUN-BAND-TYPE-UNUSED-01`** below.

Tier: **PAID / trial**, via the `activity_intelligence` gate. `CoachingPrinciples §58`
(past-self comparison via cohort similarity) governs the cohort.

**History reader:** `lib/supabase/fetchRunHistory.ts → fetchRunHistory()`; the cohort arithmetic is
`lib/analysis/runHistory.ts → summariseCohort()`. Split by `ADR027-B7-PURITY-PAID` (2026-12-01) —
the engine takes inputs and returns a plan, so the Supabase read is the caller's.

## Request

```ts
GET /api/coaching/prerun-band?session_type=easy&distance_km=6
Authorization: Bearer <supabase access token>
```

| Param | Required | Meaning |
|---|---|---|
| `session_type` | yes | picks which past runs `avgInZonePct` is read from. 🔴 **It does not filter the cohort.** See below |
| `distance_km` | yes | today's planned distance. The cohort matches this ±`DISTANCE_TOLERANCE_PCT` (15%) |

## Responses

| Status | Body | When |
|---|---|---|
| 401 | `{ error: 'Unauthorized' }` | no user on the request |
| 403 | `{ error: 'Subscription required' }` | `activity_intelligence` not allowed for the tier |
| 422 | `{ error: 'session_type and distance_km required' }` | either param absent |
| 422 | `{ error: 'distance_km must be a positive number' }` | not finite, or ≤ 0 |
| 200 | `{ cohort: null }` | fewer than `MIN_COHORT_SIZE` similar runs. **Not an error** |
| 200 | `{ cohort: CohortSummary }` | enough similar runs |

The cohort carries **six** fields: the four of `CohortSummary` (`cohortSize`, `avgHr`, `avgPaceSecPerKm`,
`medianDistanceKm`) and two this route adds, `avgInZonePct` and `inZoneRuns` (how many runs the figure covers).
⚠️ **The consumer (`PreRunCohort`) declares five** and drops
`avgPaceSecPerKm` (`TodayScreen.tsx:955`). Narrowing, not a defect — but a pace figure is already
on the wire if a card ever wants it.

## Contract

- **`avgInZonePct` is each run's share of the zone it was MEANT to be in** (`COHORT-IN-ZONE-WRONG-BAND-01`, 2026-12-27),
  from `run_analysis` via `prescribedInZone`, over the cohort's runs stamped with today's `session_type`. It is `null`,
  and the card leaves the figure off, when fewer than `MIN_COHORT_SIZE` of them can say: never analysed, type not
  recorded (rows before 2026-10-07), no zone split, or a zone split that no longer matches the run's (over a point apart: zones since corrected, Strava
  replaced it, or the other device's copy was the one scored). An
  easy run scored before 2026-10-30 is lifted to the current rule. The reader crosses plans on purpose.
- **`cohortSize` and `avgHr` cover every run of that distance, whatever its type**, so the card adds *"(3 runs)"* to the
  figure when it covers fewer.
- **Dropping the HR axis is correct and is the ONLY axis it may drop.** The run has not happened,
  so there is no HR band to match on; the route's own header says so and is right. ⚠️ **That
  argument does not extend to the ROLE axis**, which §58 added as a third requirement in 2026-08-15
  for a coaching reason (long-run RPE drift averages away when pooled with short easy runs), and
  which this route does not apply — see 🔴 § `PRERUN-BAND-TYPE-UNUSED-01` below.
- 🔴 **IT OWNS A PARALLEL COHORT MODEL, WHICH §58 FORBIDS BY NAME.** The route inlines
  `DISTANCE_TOLERANCE_PCT` into its own `.filter()` rather than calling `findSimilarRuns`. §58:
  *"a consumer of this principle, not the owner of a parallel cohort model."* It cannot call
  `findSimilarRuns` as it stands — that is the two-axis matcher including HR — so the repair is a
  role-and-distance matcher owned beside it, not a fourth inline copy.
- 🔴 **THE DENSE-RUNNER WINDOW IS NEVER APPLIED.** `analyse-run:292` and `post-run-reframe:272` both
  read `WINDOW_DAYS_DEFAULT` and then narrow with `pickWindowDays(recentCount)`; this route does
  only the first, so §58's `WINDOW_DAYS_DENSE` (180) and `DENSE_THRESHOLD` (30) are unreachable
  from here. A dense runner gets a 365-day cohort where the other two surfaces give them 180.
- **`{ cohort: null }` renders NOTHING** — the parent drops the card rather than showing an empty
  state (`PreRunBandCard`'s *"no empty-state clutter"*). An absent card is the pending state.
- **Service-role client**, because the route is Bearer-authed: the cookie client has no session on
  native (the recorded *wrong Supabase client* class).
- **No AI, no rate limit, no `maxDuration`** — no model call, so no `AI_ROUTE_LIMITS` key, and
  there should not be one. ⚠️ **This bullet first said "two Supabase reads", which was wrong and
  was the stated BASIS for having no `maxDuration`** (code review, 2026-12-01). It is **four**:
  `getUserFromRequest` (auth), then `getUserTier` → `subscriptions` + `user_settings` +
  `charity_codes` (`lib/trial.ts:411–421`), then `fetchRunHistory` → `strava_activities`. Still
  well inside the 300 s platform default, but the reason is "no model call", not "two reads".
- **Fire-on-view from `TodayScreen`**, re-fetched on `selectedSession.displayKey`, and skipped
  unless the session is today, has a distance, and its type is in `PRE_RUN_TYPES`. A failed fetch
  sets the band to `null`, so the card simply does not appear.

## 🔴 `PRERUN-BAND-TYPE-UNUSED-01` — three §58 non-compliances, and a card that names a type the filter never applied

**Found 2026-12-01 by writing this contract.** `session_type` never reaches the cohort filter (since 2026-12-27 it does pick the runs behind `avgInZonePct`): the cohort is
`history.filter(run => distanceRatio within ±15%)` over everything `fetchRunHistory` returns, which
is every activity typed `Run`.

🔴 **The copy asserts otherwise.** `PreRunBandCard.tsx:84` renders
**`Last {cohortSize} similar {noun}s`** where `noun` comes from `sessionNoun(sessionType)` — so a
runner about to do a 6 km easy run is told *"Last 5 similar easy runs: 147 bpm avg"* over a cohort
that may include a 6 km tempo and a 6 km parkrun.

🔴 **AND I FIRST WROTE THIS SECTION ROUTING THE FIX TO THE COACHING BOARD. §58 HAD ALREADY RULED, ON
2026-08-15.** Verbatim: *"**This section binds the reframe route.** … a consumer of this principle,
not the owner of a parallel cohort model. **Any new comparison surface matches here.**"* Plus the
third axis — *"the same **coaching role**, resolved through `coachingSessionType()` — **never a raw
`session.type`**"* — and Amendment 7, *"**a cohort's label must match its pool** … the reported
label is the same value the filter used."* **So this is a defect against settled doctrine, board
EXEMPT**, and the *"just change the copy"* branch is not available: §58 wants the role axis for a
coaching reason, not a labelling one. The label is downstream of the pool.

| Non-compliance | Evidence |
|---|---|
| **Role axis absent** | `session_type` validated and never read; `coachingSessionType()` is not called |
| **Parallel cohort model** | ±15% inlined into the route's own `.filter()` instead of `findSimilarRuns` |
| **Dense window never applied** | no `pickWindowDays`, so `WINDOW_DAYS_DENSE` (180) is unreachable here |

🔑 **It cannot simply call `findSimilarRuns`** — that is §58's two-axis matcher, distance **and** HR,
and pre-run has no HR. The repair is a role-and-distance matcher owned in
`lib/analysis/runHistory.ts` beside it, with two entry points rather than a fourth inline copy.

🔻 **A fourth defect rides along and the remedy above does not fix it.** `sessionNoun`'s `'long'`
branch is **unreachable for every engine-generated plan** — the generator models a long run as
`type: 'easy'` (INV-CLASS, which §58's own third-axis paragraph states), and `TodayScreen` passes
`selectedSession.type`. A long run reads *"easy run"* today and would keep reading it after a
role-axis fix unless the card is passed the role. **`PLAN-LONGRUN-COLOUR-01` exactly**: a declared
branch in a display map that nothing can reach.

Backlog: `PRERUN-BAND-TYPE-UNUSED-01`. ⚠️ **Until it lands the param stays required** — removing it
would be the cheap read of the defect and would silently ratify the distance-only cohort as
intended.

✅ **One half WAS fixed in the brick that found this** (`ADR027-B7-PURITY-PAID`): the consumer's
fetch had no cancellation guard, so two quick day taps could render the earlier day's cohort under
the later day's noun. `TodayScreen.tsx:968` now carries one. ⚠️ **`useDisciplineLedger`, which moved
in that same brick, has had this guard since LEDGER-01** — same shape, same hazard, and this fetch
never got it.

## Not verified

Nothing has run on a device. No production measurement of how often a distance-matched cohort spans
more than one session type: that number is the first thing the board should be given.

## 2026-12-03 — tier gate repointed (`ENGINE-TIER-GATE-PLACEMENT-01`)

This route's paid/free check now imports `isFeatureAllowed` from **`@/lib/featureAccess`** instead
of `@/lib/plan/canUseFeature`. 🔑 **No interface change**: same function, same arguments, same
result, same 403 behaviour. The module moved because it was tier POLICY living inside the engine,
and ADR-003 puts the paid/free decision at the route boundary — so it was counted as engine
consumer surface and would have become public API when the engine extracts.

⚠️ Recorded here because `audit-docs.sh` holds the rule *touch a route, touch its contract*, and
that rule has no exemption for a mechanical repoint — deliberately, since a gate with an
"it's only an import" escape hatch is a gate that stops noticing.
