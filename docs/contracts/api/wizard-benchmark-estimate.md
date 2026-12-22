# Contract: `GET /api/wizard-benchmark-estimate`

**Route:** `/api/wizard-benchmark-estimate`
**File:** `app/api/wizard-benchmark-estimate/route.ts`
**Tier:** FREE (CI-4). Rule-derived arithmetic. No AIMark, and not the PAID `/api/race-times` ladder.
**Caller:** `app/dashboard/GeneratePlanScreen.tsx`, the wizard's benchmark step. It pre-fills the benchmark ("Looks like a 10K in about 55:52") and the runner confirms or adjusts it.

Written 2026-12-05 under `ADR027-B7-DOORS`. The route had shipped without a contract, and repointing its engine import made the docs audit ask for one.

## Request

`GET` with `Authorization: Bearer <access token>`.

| Query param | Required | Meaning |
|---|---|---|
| `raceDistanceKm` | yes | Distance to estimate, in km. Must be a finite number above 0 |
| `rhr` | no | Resting HR. The wizard reads it from HealthKit on the client, the only place that read works on device |
| `mhr` | no | Max HR, same source |

## Response

| Status | Body | When |
|---|---|---|
| 401 | `{ error: 'Unauthorized' }` | No user, or no user-scoped client |
| 400 | `{ error: 'raceDistanceKm required' }` | Distance missing, not a number, or 0 or below |
| 200 | `{ available: false, reason: 'no_hr' }` | Either HR param absent or not a number, or max HR not above resting HR |
| 200 | `{ available: false, reason: 'no_runs' }` | No run in the window qualifies as Z2 |
| 200 | `{ available: false, reason: 'implausible' }` | The derived VDOT is outside the engine's plausible range |
| 200 | `{ available: true, distanceKm, timeSeconds, formattedTime, vdot, runCount, confidence: 'moderate' \| 'low', label }` | An estimate. `label` is the runner-facing provenance line |

The body is `BenchmarkEstimate` from the engine (`estimateBenchmarkFromRuns`, reached through `@/lib/engine`). An unavailable result is never an error: the wizard falls back to the manual benchmark ask.

## Data

Reads `strava_activities` with the user-scoped client (SEC-08; RLS backstops the `user_id` filter): runs in the last 6 weeks with `avg_speed` and `avg_hr` set and `hr_above_ceiling_pct` null or under 25. Writes nothing. One run stored as two device copies counts once: the rows pass through `dedupeRuns(rows, { fitness: true })`, which keeps the copy with heart rate whole, so one device's speed is never paired with another's heart rate (`DATA-DUPLICATE-RUN-01`, 2026-12-22).

## Known limit

⚠️ The read's `error` is not inspected. A failed query yields `runs = null`, which becomes `[]`, and the runner gets `{ available: false, reason: 'no_runs' }`: a database failure reads exactly like a runner with no qualifying runs. The runner still reaches the manual ask, so nothing breaks, but the failure leaves no trace. Not fixed here; this wave changed only the import path.
