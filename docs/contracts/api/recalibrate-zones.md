# API Contract — /api/recalibrate-zones

**Method:** POST  
**Auth:** Bearer token (paid/trial).  
**Gate:** `dynamic_reshape_r20` — returns 403 for free tier.

## Request body

```json
{
  "benchmark": {
    "type": "race",
    "distance_km": 10,
    "time": "00:48:30",
    "benchmark_date": "2026-10-04"
  }
}
```

`benchmark` fields all required (`type`, `distance_km`, `time`). Returns 422 if any are missing.

`type` values: `"race"` | `"tt_30min"`. ⚠️ **This line said `"time_trial"` until 2026-10-16**, and the in-plan 5K time trial (`DashboardClient.handleRecalConfirm`) sent exactly that — a value `BenchmarkInput` and `PlanSchema` do not have, so every in-plan recalibration stored a benchmark the canonical schema rejects. It now sends `"race"`: a timed 5K is a race-shaped benchmark. Nothing reads `.type`.

`benchmark_date` (optional, ISO `YYYY-MM-DD`): when it was run. §42's staleness discount reads it; absent means fresh. Update Paces collects it since `BENCHMARK-INPUT-01` (2026-10-16). **The in-plan time trial posts none, and the route dates it** (`RECAL-TRIAL-UNDATED-01`, 2026-12-17): when `recalibration_week_n` is set and the benchmark carries neither `benchmark_date` nor `benchmark_date_unknown`, the route stamps the trial's scheduled day in that week, never later than the server's today (`trialRunDate`), so it cannot fail the plausibility check below. The phone's date is not used: it runs ahead of the server's UTC clock east of UTC, and a result confirmed weeks late would read as today's.

`benchmark_date_unknown` (optional, `"declared"` | `"estimate"`, `BENCHMARK-DATE-REQUIRED-01`, 2026-12-07): the runner said they do not remember the date. `BenchmarkFields` asks for a date OR this, so Update Paces sends one of the two. A record only: it prices exactly as an absent date.

**Plausibility (§55 Amendment 1, `BENCHMARK-IMPOSSIBLE-01`):** the benchmark passes `assertPlausibleBenchmark` **before the plan is read** — the same gate plan generation runs. A raw VDOT above `BENCHMARK_VDOT_MAX` (85; world records 85.3–85.6) or a future `benchmark_date` returns 422 `{ error, field, value, range }`, where `error` is the runner-facing sentence (e.g. *"Bit quick for a human. Enter your finish time."*) and `field` is `benchmark_time` / `benchmark_tt_distance` / `benchmark_date`.

## Response — 200

```json
{
  "plan": { /* full updated Plan object with recalibrated zones */ },
  "weeks_updated": 8
}
```

`weeks_updated` = number of weeks from the current week to end of plan.

## Error responses

| Status | Condition |
|--------|-----------|
| 401 | No valid session |
| 403 | Free tier |
| 404 | No plan found — the runner genuinely has no plan. ⚠️ **Until 2026-09-25 this also fired for runners who DID have one** (`RECALIBRATE-ZONES-COOKIE-CLIENT-01`): the route authenticates off the Bearer token but read the plan with the cookie client, and on native the cookie session is absent, so the read hit RLS with no session and returned nothing. It now uses the service client and passes the gist/legacy fallback, so an un-migrated `plans` row self-heals rather than 404ing. |
| 422 | Invalid or missing benchmark fields · or a benchmark that is not humanly possible / dated in the future (§55 Am. 1) · or `reason: 'benchmark_unusable'` (BENCHMARK-STAMP-NO-REPRICE-01, 2026-12-18): the benchmark implies no usable VDOT (an unparseable time, or a 30-minute trial whose distance gives VDOT ≤ 0), so nothing was re-priced; **nothing is saved**, so the trial is not stamped applied and its prompt stays due |
| 500 | Unexpected server error |

## Notes

- Recalculates VDOT from the new benchmark, then re-prices every session from the current week onwards.
- Uses `applyRecalibration()` from `lib/plan/ruleEngine.ts`.
- Saves updated plan via `savePlanForUser` (archives previous plan to `plan_archive`).
- Does not affect completed weeks.

## What a recalibration writes — §125, `RECAL-PACE-TWO-WRITER-01` (2026-10-09)

The authoritative list is `GENERATION_CONFIG.RECALIBRATION_SCOPE`, enforced at the write by
`lib/plan/recalibrationScope.ts → writeScoped`, which **throws outside production** on an
undeclared field. This section is the prose mirror; the constant is the contract.

| Target | Fields written |
|---|---|
| any re-priced session | `pace_target` |
| quality / tempo / intervals | `pace_target`, `distance_km` *(declared; clause 3 deferred, see below)* |
| each `derived_set` step | `pace` |
| `plan.meta` | `vdot`, `vdot_training_anchor`, `benchmark`, `vdot_discount_applied_pct`; and, only when §120 Am. 2's withholding still holds at the new fitness, `goal_pace_reach`, `goal_pace_withheld`, `difficulty_note` *(RECAL-MP-SEGMENT-01, 2026-12-17)*; and, whenever the trial moves the fitness, `prior_pricing` gains `{ until_week, vdot, vdot_training_anchor }`, the fitness the weeks before it keep, so the checker judges each week at its own *(RECAL-CHECKER-PAST-WEEKS-01, 2026-12-17)* |
| a long run carrying a finish (`lr_segment_pace`) | `lr_segment_pace`, and every pace band its `coach_notes` quote *(RECAL-MP-SEGMENT-01; never its `distance_km` or `duration_mins`)* |
| a race session past the §120 Am. 2 line (`race_opening_pace` set) | `race_opening_pace`, and the opening sentence in `coach_notes` *(RACE-DAY-PACE-WITHHELD-01, 2026-10-27; §80 Am. 2)* |

🔴 **IT NO LONGER WRITES `hr_target`, AND THIS LINE USED TO SAY IT DID.** The old writer put
`zones.qualityHR` on every quality, tempo and intervals session, so a VO2max row kept
`zone: "Zone 4–5"` and was handed **threshold** HR — measured at **45 sessions across 36 plans, at
every recalibration magnitude including a no-op.** HR zones derive from max and resting HR (§14),
neither of which a *benchmark* moves, so the correct write is no write. `applyHrToPlan` remains the
owner of applying HR to a plan.

✅ **AMENDED 2026-12-16 (`RECAL-HR-BAND-01`): on anchor-banded (`hr_band_source: 'anchor'`) plans it writes `zone` +
`hr_target` again, as a pair from `applyHrToPlan`, re-banding every quality session at the VDOT its own pace was priced
at, so only the sessions it re-priced change. It may stamp `hr_band_vdot` on quality sessions in ANY week, past ones
included (`null` = priced with no VDOT, zone table).** ADR-026 made the
quality band a function of the VDOT, so "a benchmark moves no HR" stopped being true. Pairs are written per catalogue
row, so the flat-threshold defect above cannot return. When the VDOT moved (exact comparison), every quality session carrying an HR band that it did NOT re-price records
`hr_band_vdot`, the VDOT its pace and band still describe (omitted when exactly equal to the new anchor); the HR owner and
`INV-PLAN-HR-MATCHES-PACE` read it per session.
A plan with no VDOT is re-priced from the level table at `meta.fitness_level` (it was not re-priced at all before).

**Three guarantees callers may rely on:**

1. **The work-minute dose is never written.** A structured session's `duration_mins` comes from its
   rep structure (§8 Am., §40b Am. 2), and clause 1 of §125 protects it (Willy, binding).
2. **Re-derivation only, never re-selection.** No variant changes and no session is substituted, so
   `catalogue_id` and every step LENGTH are stable across a recalibration.
3. **A no-op is a no-op.** Re-pricing scales the stored band rather than recomputing it, so
   recalibrating to the benchmark the runner already holds returns a **byte-identical** `weeks`.

⚠️ **The race opening is rewritten from the NEW VDOT and never made faster than goal pace.** Only a race
session that already carries `race_opening_pace` is touched (a plan inside the line opens at goal pace and keeps it).
The goal-pace withholding decision itself is **not reversed** by a recalibration. A trial that leaves the runner past the
line (gap > 5%) re-states it: `goal_pace_reach` at the new VDOT with `from_week` (weeks before the trial become history,
`kept_weeks` kept), both gap figures, the gap sentence, and §25's MP/HM finish, all together or not at all. §24b's 5K/10K
finish follows the trial whatever the decision.

⚠️ **A trial that puts a goal-paced runner PAST the line declines in place** (`RECAL-GOAL-REACH-DECLINE-01`, §120 Am. 2's
trial clause, 2026-12-19). From the trial week: every step priced at the goal is priced at the runner's own race pace (same
form: the goal string becomes the own-pace string, a band around the goal keeps its width), the header follows, the zone
and HR follow by §83 Am. (`racePacedZone`), a note quoting the goal's figure quotes the new one and one still naming goal
pace is dropped, a "Goal-pace" label names the race distance instead; §25's finish moves to the MP/HM band with the
current-pace voice; race day gains `race_opening_pace` and the own-pace opening; `goal_pace_withheld` and
`goal_pace_reach` (with `from_week`) are written, `difficulty_band` becomes `demanding` unless already harder, and the gap
sentence is added, with `goal_pace_reach.declined_from_week` and `declined_vdots` (every fitness a decline priced at).
**No session is swapped and no `duration_mins` or `distance_km` changes.** All or nothing: if one forward goal-priced item
cannot be re-priced, nothing is and the record does not move. A later slower trial re-prices that race-pace work again,
from the fitness the record names; a runner who improves inside the line is not changed in place (ruling 4).

⚠️ **A step is re-priced only when it reads what its anchor meant at the OLD fitness.** Anything
else was set by a writer this route does not own — §22's goal substitution is the live case — and is
left alone, so a goal-paced rep is never silently re-aimed at the runner's new threshold.

🔻 **Clause 3 of §125 — re-deriving `distance_km` — is RULED AND NOT YET BUILT.** It introduces
10–13 `INV-PLAN-DELIVERED-RAMP` breaches per 36 plans in the ±4–8% band that is the common case.
The field stays in `RECALIBRATION_SCOPE` because that is the ruled destination; nothing writes it
today. Filed as `RECAL-DISTANCE-CLAUSE3-01`.

**Gated by** `INV-PLAN-STEP-PACE-FROM-GUIDE` (error severity, so `savePlanForUser` records it and
the daily `ops/plan-audit` cron surfaces it) and `lib/plan/recalibrationComposition.test.ts`, which
is the **first check ever to run a recalibrated plan** — before it, zero harnesses called
`applyRecalibration`.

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

The route computes its change with `adapt({ kind: 'benchmark_recorded', … })` from `@/lib/engine` (ARCH-ENG-012). Previously it called `applyRecalibration` plus the route's own `meta.recalibrations_applied` stamp; the route reads the wall clock and passes `now` directly.
**Behaviour unchanged**: `adapt` calls the same function with the same arguments, and `lib/engine/adapt.test.ts` holds
each event against a direct call. Request, response, status codes and the save path are as above.
