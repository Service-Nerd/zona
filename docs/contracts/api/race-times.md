# API Contract — /api/race-times

**Method:** GET
**Auth:** Supabase session required. Returns 401 if unauthenticated.
**Gate:** `race_time_estimates` (PAID_ONLY_ONGOING). Returns 403 for free users.
**Requires:** an active plan. Returns 404 with `{ "error": "No plan found" }` otherwise.

Estimated race times from the best available fitness signal, plus the runner's
**progress arc** for their own race. Consumed by `RaceTimesCard` on three
surfaces: Coach (`variant="status"` — the canonical home), Benchmark entry
(`anchor`), and Benchmark result (`result`).

## Signal states

| `state` | Source | `confidence` | Has `target`? |
|---|---|---|---|
| 1 | Benchmark in plan meta | `high` | Yes, when `race_distance_km > 0` |
| 2 | ≥4 qualifying aerobic runs | `moderate` | Yes, when `race_distance_km > 0` |
| 3 | 1–3 qualifying aerobic runs | `low` | Yes, when `race_distance_km > 0` |
| 4 | Derived from the runner's §13 fitness band (§109 Am.1) | `low` | **No** — nothing is measured, so an arc off it would show fabricated progress |
| 5 | No signal | `null` | No |

### What counts as a "qualifying aerobic run" (states 2 and 3)

A logged run whose average HR sits inside the runner's Z2 band, with the band
derived from `plan.meta` — `zone2_ceiling` when the plan carries it, else the
ceiling from `computeZones`, and always the floor from `computeZones`.

One run stored as two device copies counts once: the fetched rows pass through
`dedupeRuns(rows, { fitness: true })` before the band filter, which keeps the copy with heart
rate whole, so one device's speed is never paired with another's heart rate
(`DATA-DUPLICATE-RUN-01`, 2026-12-22).

🔴 **`computeZones` IS THE OWNER AND THIS ROUTE MUST NOT RE-DERIVE THE BAND**
(`PLAN-RESTING-HR-ZERO-01`, 2026-09-24). It used to compute
`resting_hr + 0.60 × (max_hr − resting_hr)` inline — the **third** hand-written
copy of Karvonen in the codebase — and did so **unguarded**. The engine wrote
`resting_hr: 0` for any runner who never gave one, so the floor came out at
`0 + 0.60 × max`: a 187 bpm runner got an "aerobic" floor of **112 bpm**, and
essentially every run they had ever logged qualified and fed the VDOT estimate.
`computeZones` handles the absent case with §14's %MaxHR fallback.

⚠️ **AND SINCE `MAXHR-AGE-ABSENT-01` (2026-11-17) THERE IS A STATE WITH NO BAND AT ALL.**
`plan.meta.max_hr` is now optional — a runner with no age and no stored max has no max, because
§50's every *"estimate from age"* arm needs an age and the engine no longer invents one. So:

| `meta.max_hr` | band | qualifying runs |
|---|---|---|
| present | `computeZones` as above | as above |
| **absent** | **none** | **EMPTY — state 1, never state 2 or 3** |

🔴 **AN ABSENT BAND MUST SELECT NOTHING, NOT EVERYTHING, and that is the same defect one shape
over.** A missing floor read as `0` and a missing ceiling as `Infinity` would make every logged run
"aerobic" and silently widen the sample this VDOT estimate rests on — which is precisely what
`resting_hr: 0` did above. The route therefore returns an empty aerobic set when the band is
unknown, rather than an unbounded one.

⚠️ **`meta.resting_hr` is OPTIONAL and may be absent.** Since the same ship the
engine omits the key rather than storing a zero, and `PlanSchema` rejects a
non-positive value. Any consumer reading it must treat absent as "use %MaxHR",
never as zero.

## Response — 200

```json
{
  "state": 2,
  "confidence": "moderate",
  "label": "From your aerobic runs",
  "source": "strava",
  "vdot": 46.2,
  "discountPct": 0,
  "distances": [
    { "distanceKm": 5, "label": "5K", "timeSeconds": 1422, "formattedTime": "23:42" }
  ],
  "target": {
    "distanceKm": 42.195,
    "raceName": "London Marathon",
    "ultraDistance": false,
    "currentSeconds": 13692,
    "baselineSeconds": 14016,
    "goalSeconds": 13500,
    "deltaSeconds": 324,
    "deltaFormatted": "5m 24s",
    "improved": true,
    "arc": {
      "distanceKm": 42.195,
      "atLabel": null,
      "baselineSeconds": 14016,
      "baselineLabel": "Apr",
      "currentSeconds": 13692,
      "goalSeconds": 13500
    }
  },
  "recalibrationSuggested": false,
  "upgradeCtaType": "benchmark"
}
```

### State 4 — the no-measurement estimate (§109 Amendment 1, Coaching Board 2026-09-17)

State 4 has **no benchmark and no qualifying runs**, so it differs from 1–3 in
three ways a consumer must not assume away.

**1. `formattedTime` is COARSE on this state — minute precision, never seconds.**
`"3:54"`, and under an hour `"24 min"` rather than `"24:00"`, which would
re-imply the precision being removed. States 1–3 keep their seconds: a
benchmark-derived projection earned them. ⚠️ **`confidence` drives the NUMBER'S
precision on this state, not just a chip colour** — that was the defect
(RACE-PROJ-PRECISION-01).

**2. `formattedTime` may be a RANGE when the runner declined the training-age
question**, e.g. `"3:30–4:14"` (en dash). `timeSeconds` is then the midpoint.
Consumers render `formattedTime` verbatim and must not parse it as a single
clock value. A declined input **widens** the estimate; it is never silently
replaced with the middle bracket.

**3. The VDOT is DERIVED, not asserted.** `lib/plan/estimateVdot.ts` computes it
from the runner's own §13 band (`FITNESS_VDOT_THRESHOLDS`), with
`GENERATION_CONFIG.ESTIMATE_VDOT_BAND_FRACTIONS` positioning them within it and
`ESTIMATE_VDOT_DISCOUNT_PCT` applied after. It was a hand-authored 3×4 table in
this route until 2026-09-17, and **six of its twelve cells contradicted §13**.
Guarded by `INV-EST-VDOT-AGREES-WITH-CLASSIFIER`.

`label` on this state names the source honestly and differs by whether the
training age was answered.

## `target` — the progress arc

The three points of "where I was, where I am, what I'm aiming at" (UX-COACH-01).

| Field | Meaning | Null when |
|---|---|---|
| `baselineSeconds` | Plan-start estimate, projected from `meta.vdot` at generation | Legacy plan with no `meta.vdot` |
| `currentSeconds` | Measured fitness today, at the runner's race distance | Ultra distance (see below) |
| `goalSeconds` | The runner's OWN `meta.target_time`, in seconds | `meta.goal !== 'time_target'`, or no `target_time` |
| `deltaSeconds` / `deltaFormatted` / `improved` | Baseline → current change, **significance-gated** at `RACE_ARC.SIGNIFICANT_DELTA_SEC` (30s) | No baseline, or the change is inside the floor |

**A goal is a decision the runner made, not a prediction** — which is why §109
permits it. There is deliberately **no** projected race-day finish and no rising
line toward the race date (§44.1, fabricated precision). Enforced mechanically
by `lib/coaching/raceProjectionHonesty.test.ts`, which greps this route's source
for future-dated field names and the copy tree for forward-looking claims.

**Ultra distances** (> 42.195 km) return `ultraDistance: true` with every time
field null. Daniels VDOT does not extrapolate past the marathon, so the card
renders an honest note instead of a wrong number.

## `target.arc` — what the card actually draws

Consumers read **`target.arc`**, not the flat `baselineSeconds` / `currentSeconds`
fields, because the arc can sit at a different distance from the race.

| Field | Meaning |
|---|---|
| `distanceKm` | Distance the arc is projected at |
| `atLabel` | `null` when that IS the race distance. Otherwise the standard race it fell back to, e.g. `"Marathon"` |
| `baselineLabel` | What the first column is called: `"Plan start"`, or a **month** when the baseline was derived from runs |
| `baselineSeconds` | `null` when there is no independent past measurement |
| `goalSeconds` | `null` unless the arc is at the race distance — a marathon goal is not a target for a 100 km race |

**Ultras get an arc.** VDOT does not extrapolate past the marathon, so
`currentSeconds` at the race distance stays `null` and `ultraDistance` stays
`true` — but the runner's aerobic fitness is perfectly measurable and the card
already prints their marathon row. The arc drops to the nearest projectable
standard distance and `atLabel` says so. Refusing the race-distance time and
refusing the whole trajectory are two different refusals; only the first is
honest.

**The baseline must be an INDEPENDENT measurement.** Two sources:

1. `meta.vdot` — stamped at generation, **only when a benchmark was entered**.
   Measured 2026-09-12: **10 of 17 live plans have none.**
2. Derived from the runner's earliest qualifying aerobic runs
   (`lib/analysis/fitnessBaseline.ts`), when (1) is absent. §109 permits it:
   working out what fitness WAS, from runs actually done then, is remembering,
   not predicting. Labelled with its **month**, never "Plan start" — run data
   can begin long after the plan did.

🔴 **State 1 passes NO baseline, deliberately.** It used to compare raw
`meta.vdot` against its own discounted self. `applyVdotDiscount` always
discounts (5% minimum, growing every 4 weeks of staleness), so the present was
arithmetically guaranteed to be slower than the past: every benchmark runner who
had not re-tested was told they had regressed, by a margin that grew the longer
they left it. **One measurement is one point.** Guarded by
`raceBaselineHonesty.test.ts`.

## Consumer rules

- The arc's SHAPE is decided by `lib/analysis/raceProgressArc.ts → buildRaceProgressArc()`, not by the consumer. It returns `null` without a `currentSeconds`, drops absent points, and clamps the goal gap at zero. Unit-tested there.
- All clock strings come from `lib/format.ts` (`formatClockTime`, **`formatClockTimeCoarse`**, `formatElapsedDelta`) per ADR-015. This route formats `formattedTime` and `deltaFormatted`; a consumer formatting `baselineSeconds` / `currentSeconds` / `goalSeconds` itself **must** use the same owners. Both copies of a local `formatTime` were retired on 2026-09-12.

## Errors

| Status | Body |
|---|---|
| 401 | `{ "error": "Unauthorized" }` |
| 403 | `{ "error": "Subscription required" }` |
| 404 | `{ "error": "No plan found" }` |

## Date arithmetic (DATE-DST-01, 2026-09-21)

`planAgeWeeks` — the R32 recalibration trigger's "minimum 4 weeks" gate — is computed with
`calendarWeeksBetween` from `lib/dates.ts`, the single owner of whole-day and whole-week
arithmetic. It was a millisecond quotient, which loses a day across a spring-forward and can read a
plan as a week younger than it is. **Request and response shapes are unchanged.**


## Plan read — PLANS-SINGLE-NOT-MAYBE-01 (2026-10-16)

The `plans` row is read through `readPlanJson` (`lib/planRead.ts`), the one owner of that query. It uses
`.maybeSingle()`, so a runner with **no plan is `null` with no error**, not the PostgREST 406 that made up 89
of 94 Supabase warnings in a day. **A database error now answers `500 { error: 'Could not load your plan' }`.** It used to be indistinguishable from "no plan" and answered as if the runner had none.

## 2026-12-03 — tier gate repointed (`ENGINE-TIER-GATE-PLACEMENT-01`)

This route's paid/free check now imports `isFeatureAllowed` from **`@/lib/featureAccess`** instead
of `@/lib/plan/canUseFeature`. 🔑 **No interface change**: same function, same arguments, same
result, same 403 behaviour. The module moved because it was tier POLICY living inside the engine,
and ADR-003 puts the paid/free decision at the route boundary — so it was counted as engine
consumer surface and would have become public API when the engine extracts.

⚠️ Recorded here because `audit-docs.sh` holds the rule *touch a route, touch its contract*, and
that rule has no exemption for a mechanical repoint — deliberately, since a gate with an
"it's only an import" escape hatch is a gate that stops noticing.

> 2026-12-07 `BRAND-EMDASH-LIB-01`: the low-confidence `label` is repunctuated, *"From N aerobic runs. Add more to improve accuracy"* (no em dash in a sentence the runner reads). Shape unchanged.

> 2026-12-11 `RACE-ESTIMATE-AGE-DRIFT-01` (Coaching Board + Design Board): **state 1 projects from the raw benchmark VDOT, not the §10-discounted one.** The discount is a training-pace margin and its staleness ramp is an uncited prior, so on a race estimate it read as fitness lost with no new run (a 49:00 10K shown 49:17, then 49:43, then 50:08). At the benchmark's own distance (within 0.15 km) `distances[].timeSeconds` and `target.currentSeconds` are **the benchmark time itself**, since the fixed fractions do not return it (`RACE-ESTIMATE-ROUNDTRIP-01`). `label` states the result's age: *"From your benchmark, N weeks old"*, *"…, this week"*, or plain *"From your benchmark"* when undated. `vdot` is now the raw VDOT; `discountPct` is unchanged and still the engine's training-pace discount. Owner: `lib/analysis/benchmarkRaceTimes.ts`. Shape unchanged.
