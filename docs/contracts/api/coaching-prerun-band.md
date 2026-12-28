# Contract — `GET /api/coaching/prerun-band`

**Authority**: this document defines the request and response contract. Any change to either
updates it in the same commit.

Written 2026-12-01 under `ADR027-B7-PURITY-PAID`, which changed this route's history-reader import
and found it had **no contract at all** — one of `CONTRACT-COVERAGE-01`'s 8 of 71. Writing it found
`PRERUN-BAND-TYPE-UNUSED-01`, fixed below.

Tier: **PAID / trial**, via the `activity_intelligence` gate. `CoachingPrinciples §58`
(past-self comparison via cohort similarity) governs the cohort.

**Readers:** `fetchRunHistory`, `fetchAnalysedRuns`, `fetchCompletedRuns`, `fetchArchivedPlans` (`lib/supabase/`), `readPlanJson`.
**Arithmetic:** `runsNearDistance`, `withinCohortWindow`, `summariseCohort` (`lib/analysis/runHistory.ts`),
`typedRuns` (`lib/analysis/typedRuns.ts`), `prescribedInZone`.

## Request

```ts
GET /api/coaching/prerun-band?session_type=easy&distance_km=6
Authorization: Bearer <supabase access token>
```

| Param | Required | Meaning |
|---|---|---|
| `session_type` | yes | today's ROLE from `coachingSessionType` (`long` for a long run, never the raw `easy`). Only past runs known to have the same role count |
| `distance_km` | yes | today's planned distance. The cohort matches this ±`DISTANCE_TOLERANCE_PCT` (15%) |

## Responses

| Status | Body | When |
|---|---|---|
| 401 | `{ error: 'Unauthorized' }` | no user on the request |
| 403 | `{ error: 'Subscription required' }` | `activity_intelligence` not allowed for the tier |
| 422 | `{ error: 'session_type and distance_km required' }` | either param absent |
| 422 | `{ error: 'distance_km must be a positive number' }` | not finite, or ≤ 0 |
| 200 | `{ cohort: null }` | fewer than `MIN_COHORT_SIZE` similar runs of that role. **Not an error** |
| 200 | `{ cohort: CohortSummary }` | enough similar runs |

The cohort carries **six** fields: the four of `CohortSummary` (`cohortSize`, `avgHr`, `avgPaceSecPerKm`,
`medianDistanceKm`) and two this route adds, `avgInZonePct` and `inZoneRuns` (how many runs the figure covers).
⚠️ **The consumer (`PreRunCohort`) declares five** and drops
`avgPaceSecPerKm` (`TodayScreen.tsx:955`). Narrowing, not a defect — but a pace figure is already
on the wire if a card ever wants it.

## Contract

- **`avgInZonePct` is each run's share of the zone it was MEANT to be in** (`COHORT-IN-ZONE-WRONG-BAND-01`, 2026-12-27),
  from `run_analysis` via `prescribedInZone`, over the cohort's runs. It is `null`,
  and the card leaves the figure off, when fewer than `MIN_COHORT_SIZE` of them can say: never analysed, type not
  recorded (rows before 2026-10-07), no zone split, or a zone split that no longer matches the run's (over a point apart: zones since corrected, Strava
  replaced it, or the other device's copy was the one scored). An
  easy run scored before 2026-10-30 is lifted to the current rule. The reader crosses plans on purpose.
- **Every figure covers the same runs: today's role, within ±15% of today's distance** (§58, `PRERUN-BAND-TYPE-UNUSED-01`).
  The in-zone figure may cover fewer, and then says how many.
- **A run's role comes from the plan it was done on**, because `run_analysis.session_type` stores a long run as `easy`.
  A live row reads the live plan, then the archive if the live plan no longer has that week; a superseded row reads the
  first plan archived after the row was written. The plan's week must contain the run's date (a day's slack each side).
- **The link comes from `run_analysis`, else `session_completions`** (a free-tier run is never
  analysed). A hand log is left out: 2 of 40 have a heart rate, which is what the card reports. If the analysis read fails there
  is no card. A run stamped `easy` that no plan can place, or a run never
  linked to a session, has no role and is left out: it is never guessed.
- **The HR axis is dropped because the run has not happened.** It is the only §58 axis this route drops.
- **§58's window applies**: 180 days for a runner with 30 device runs in them, otherwise 365.
- **`{ cohort: null }` renders NOTHING** — the parent drops the card rather than showing an empty
  state (`PreRunBandCard`'s *"no empty-state clutter"*). An absent card is the pending state.
- **Service-role client**, because the route is Bearer-authed: the cookie client has no session on
  native (the recorded *wrong Supabase client* class).
- **No AI, no rate limit, no `maxDuration`**: no model call. The analysis and plan reads are skipped when too few runs
  are near the distance.
- **Fire-on-view from `TodayScreen`**, re-fetched on `selectedSession.displayKey`, and skipped
  unless the session is today, has a distance, and its type is in `PRE_RUN_TYPES`. A failed fetch
  sets the band to `null`, so the card simply does not appear.

## What the role axis costs (measured 2026-12-27, production, read-only)

Of 528 current-plan sessions that showed the card on distance alone, **82** still do (20 runners → 3): 77 easy, 5 long,
0 tempo. Of the 316 in weeks still to come, 62. 119 of 646 stored runs have a known role. The average heart rate moved by
3 bpm or more on 35 of the 82, and by up to 15.

🔻 The engine types interval sessions `quality`, which the card words "tempo run", as the rest of the app does.

## Not verified

Nothing has run on a device.

## 2026-12-03 — tier gate repointed (`ENGINE-TIER-GATE-PLACEMENT-01`)

This route's paid/free check now imports `isFeatureAllowed` from **`@/lib/featureAccess`** instead
of `@/lib/plan/canUseFeature`. 🔑 **No interface change**: same function, same arguments, same
result, same 403 behaviour. The module moved because it was tier POLICY living inside the engine,
and ADR-003 puts the paid/free decision at the route boundary — so it was counted as engine
consumer surface and would have become public API when the engine extracts.

⚠️ Recorded here because `audit-docs.sh` holds the rule *touch a route, touch its contract*, and
that rule has no exemption for a mechanical repoint — deliberately, since a gate with an
"it's only an import" escape hatch is a gate that stops noticing.
