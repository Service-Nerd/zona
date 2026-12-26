# Contract — POST /api/health/ingest

**Route:** `app/api/health/ingest/route.ts`. Bearer-authenticated (`getUserFromRequest`). One of the sanctioned writers of
`strava_activities` (INV-DATA-008). Three request shapes, chosen by `source`:

| `source` | Does | Notes |
|---|---|---|
| *(absent)* — a HealthKit workout | Consolidates or upserts the run, then auto-matches and analyses | See ADR-011, `consolidateIncomingHealthKitRow`, `hrArrivalStamp` (HR-LATE-STAMP-01) |
| `'manual'` | Upserts a hand-logged run (`manual_uuid`). A session id `manual-w{n}-{day}` is stored as `manual-w{n}-{day}-{week.date}` from the runner's current plan, after renaming an unscoped row dated in that week in the runner's zone (or deleting it when the scoped row exists); a failed plan read or rename returns 500 with a `health_ingest_failed` ops event (a failed zone read uses UTC); a week the plan lacks is stored as `manual-w{n}-{day}-on-{date}` with a `manual_log_week_not_in_plan` ops event (MANUAL-UUID-PLAN-SCOPE-01). Off-plan keys are stored as sent | `adaptManualRun`; `planWeekDate`, `planWeekSpan`, `unplacedManualSessionUuid` (`lib/health/manualSessionUuid.ts`) |
| `'report_distance'` | **UNMEASURED-DISTANCE-01.** Fills in a distance the device did not record | Below |

### Request headers

| Header | Required | Meaning |
|---|---|---|
| `Authorization: Bearer <jwt>` | yes | Any authenticated user. The ROW lands for everyone; the ANALYSIS is tier-gated below (`HK-FREE-INGEST-LINE-01`) |
| `X-Ingest-Path: native` | no | **HK-NATIVE-BG-INGEST-01.** Set only by `HealthObserverPlugin`'s native ingest. Changes **no behaviour** — it is read solely to record a `health_native_ingest` ops event, so the native path is distinguishable from the web sweep (which `health_sync_swept` already measures end to end). ⚠️ Absent or any other value means the web path and records nothing extra, so the two measurements cannot double-count. |

> ⚠️ **THERE ARE TWO PRODUCERS OF THE HealthKit REQUEST BODY** since 2026-11-05: `lib/health/clientSync.ts` (full payload, with HR) and `HealthObserverPlugin.shellPayload` in **Swift** (shell only, no HR — HR is deferred to `retryPendingHrRows`, per `HK-HR-LOCKED-DROPS-RUN-01`). The compiler sees neither side of that seam; `lib/health/nativeIngestContract.test.ts` compares the Swift source against the `HealthKitWorkoutPayload` interface in both directions. **Changing that interface means changing the Swift.**
>
> 🔑 **Late HR also fills the completion (SESSION-COMPLETION-AVG-HR-STALE-01, 2026-11-22).** When HR arrives for an already-stored run, on the same-uuid resync path and on the consolidation path, `mirrorAvgHrToCompletion` (`lib/supabase/completionHrMirror.ts`) writes `avg_hr` onto the run's LIVE `session_completions` row **only where it is NULL**. The completion copied it once at link time and never again. A manual log's value is never overwritten. ADR-027 B4b's single writer replaces this.

> 🔑 Two producers are safe only because this route **upserts on `(user_id, apple_health_uuid)`**: the native shell row and the web path's later full-HR row converge on one row. Do not change that `onConflict`.

## `source: 'report_distance'`

```typescript
// request
{ source: 'report_distance'; appleHealthUuid: string; distanceMeters: number }
// 200
{ status: 'ok'; reported_distance_m: number }
```

| Status | When |
|---|---|
| 401 | no signed-in user |
| 422 | missing `appleHealthUuid`, or `distanceMeters` outside `REPORTED_DISTANCE_M` (100 – 200,000 m) |
| 404 | no run with that uuid **for this user** (another runner's run is not reachable) |
| 409 | **the device measured a distance** (`distance_m > 0`): fill-only, never an override |
| 500 | read or write failed; recorded as `health_ingest_failed` with `stage: 'report_distance_read' / '_write'` |

**Writes only** `reported_distance_m` (rounded metres) and `reported_at` on the runner's own row. `distance_m` is never
touched (ADR-011: the device's value is the system of record). **Read only through** `lib/health/runDistance.ts`, which
returns measured, else reported (flagged), else null. Counts for volume, load and display; **never** for a fitness estimate
(Coaching Board 2026-10-22). Tests: `lib/health/reportDistance.test.ts`.

## Duration ceiling and the outbound hop (AI-ROUTE-HTTP-HOP-CEILING-01, 2026-11-10)

`export const maxDuration = 300`, and every outbound `fetch` to an AI route carries
`signal: AbortSignal.timeout(AI_LIMITS.HOP_TIMEOUT_MS)` (30 s).

🔴 **Why this route needed both.** `OPS-FN-DURATION-01` set `maxDuration` on every route in
`callAnthropic`'s **import** closure. That population is right for the routes that CALL the model
and wrong for the ones that **WAIT** on one over HTTP, and **the two sets do not overlap** — this
route reaches `/api/analyse-run` through a URL string, which no import graph can see. ⚠️ **The
fix made the exposure worse before it fixed it:** the downstream may now hold for up to
`CALL_TIMEOUT_MS` (240 s) where the platform used to cut it off, so the caller with no declared
ceiling is what dies instead.

⚠️ **The literal `300` is duplicated from `AI_LIMITS.ROUTE_MAX_DURATION_SECONDS` because Vercel
cannot read a constant from a route config.** `lib/ai/aiRouteHopCeiling.test.ts` is the link: it
derives the population from the import closure plus a brace-matched `fetch` reader, and fails if
any hop has no signal, any waiting route has no ceiling, or the literal and the constant disagree.

## Why a stored run produced no read (ACT-RUNREAD-REACH-01, 2026-11-11)

The row landing and the run being **read** are different outcomes, and this route owns the seam
between them. `autoMatchAndAnalyse` is called **only when `canAnalyse`** is true
(HK-FREE-INGEST-LINE-01: the row is free, the coaching is paid), so a free runner's run never
reaches the matcher at all.

Every failure on that path now records a `run_unmatched` ops event naming **which** wall it hit:

| reason | where | means |
|---|---|---|
| `tier_gated` | **this route**, in the `else` of `if (canAnalyse)` | free tier: the row lands, the read does not |
| `no_plan` | `autoMatchAndAnalyse` | the runner had no plan when the run arrived |
| `plan_read_failed` | `autoMatchAndAnalyse` | the plan READ failed, so whether they had one is unknown |
| `outside_plan_weeks` | `autoMatchAndAnalyse` | the run date is not inside the 7-day window of the week it resolved to |
| `week_has_no_sessions` | `autoMatchAndAnalyse` | that week offers nothing to match: after overrides, and on a multi-session day after dropping ones already complete |
| `below_threshold` | `autoMatchAndAnalyse` | a session was there and nothing reached the auto-link score |

⚠️ **`plan_read_failed` is separate from `no_plan` on purpose.** `readPlanJson` returns
`{ plan: null, error }` for a genuine database failure as well as for a runner who has not
generated a plan, and `no_plan` is the largest bucket by far: folding the two together would pad
it with our own outages, unrecoverably.

⚠️ **`week_has_no_sessions` and `below_threshold` both split on whether the run is actually inside
the resolved week.** `getWeekIndexForDate` pins a run from outside the plan to the nearest past
week, so without the split a post-plan run lands under a reason that blames the plan's shape for
a run that was never in the plan.

⚠️ **ONE ROW PER INGEST ATTEMPT, NOT PER RUN.** `clientSync` re-posts recent workouts on every
sweep, so `detail.activity_id` is what makes these dedupable and
`v_activation_funnel.unmatched_runs` counts **DISTINCT** ids. A plain `count(*)` would report
sweeps.

⚠️ **`tier_gated` is recorded HERE and nowhere else**, because the gate wraps the whole call. A
reason that lives outside the function it describes is the kind that goes uncounted, which is why
it is declared in `RUN_UNMATCHED_REASONS` alongside the other four rather than inline.

⚠️ **A non-run records nothing.** A walk or a ride is not a run that failed to be read, and
counting it would bury the four reasons that matter.

`detail`: `{ reason, source, activity_id, activity_date, week_n?, candidates?, within_week?, message?, tier? }` — the
**date**, never the time. Surfaced per runner by `v_activation_funnel.last_unmatched_reason`.
Tests: `lib/coaching/runUnmatchedReason.test.ts` (behavioural, through the real matcher).

## Module path (`ADR027-B7-PERSISTENCE-OUT`, 2026-12-01)

The consolidation helper this route calls is **`lib/supabase/healthkitConsolidate.ts`**; it sat
under `lib/coaching/` until this brick, which took the persistence layer out of the engine
directory ahead of the `packages/engine` extraction (ADR-027 B7). No behavioural change: the same
three functions, the same ±15 min / ±15% match criteria, the same `source='apple_health'`
provenance on patch.

⚠️ **The path appears in `.githooks/pre-commit`'s `ALLOWED_WRITER_REGEX`**, which names the two
places permitted to write `strava_activities` (INV-DATA-008). It was updated in the same commit.

🔻 **AND THAT ARM IS INERT FOR THIS FILE, WHICH I GOT WRONG FIRST TIME.** The rule fires only on
`.insert(` or `.upsert(`; `healthkitConsolidate.ts` holds **five `.update()` calls and zero of
either** (measured 2026-12-01). So the arm is a **standing permission for a shape the file does not
have** — it grants nothing today, and it would silently admit an `.insert(` if one were ever added,
which is the write its own comment says this file does not do. **`app/api/health/ingest/` is the
load-bearing arm.** 🔴 I had written that a stale path here *"refuses the one legal writer and
admits nothing in its place"* and falsified it by planting a synthetic `.insert(` at each path:
that proves the **regex matches paths**, not that this arm is load-bearing. A falsification aimed
at a population the subject is not in — caught by code review the same hour.

The same path is stated in `CLAUDE.md` § Data Sources, `ADR-011` (three places), the
`zona-architectural-principles` skill's INV-DATA-006 and INV-DATA-008, `lib/strava/stravaSor.ts`
and its test's `GATEWAY` list, two path-keyed test registers and two API contracts. 📐 **34
occurrences across 22 files**, derived from the diff — ⚠️ **I first published "22 references across
13 files", which was one repoint pass's output read as the whole job and omitted the code files
fixed in an earlier pass.** *Count what you built, not what one command printed.*

## 2026-12-03 — tier gate repointed (`ENGINE-TIER-GATE-PLACEMENT-01`)

This route's paid/free check now imports `isFeatureAllowed` from **`@/lib/featureAccess`** instead
of `@/lib/plan/canUseFeature`. 🔑 **No interface change**: same function, same arguments, same
result, same 403 behaviour. The module moved because it was tier POLICY living inside the engine,
and ADR-003 puts the paid/free decision at the route boundary — so it was counted as engine
consumer surface and would have become public API when the engine extracts.

⚠️ Recorded here because `audit-docs.sh` holds the rule *touch a route, touch its contract*, and
that rule has no exemption for a mechanical repoint — deliberately, since a gate with an
"it's only an import" escape hatch is a gate that stops noticing.

### ADR027-B7-BASEURL-OUT (2026-12-04) — the server→server base left the engine

`getInternalBaseUrl()` moved from `lib/analysis/autoAnalyse.ts` to **`lib/internalBaseUrl.ts`**.
No behavioural change to the value, and two repairs it inherits by composing
`lib/marketing/siteMeta.ts` instead of repeating its env read: an **empty**
`NEXT_PUBLIC_APP_URL` is now treated as absent (a bare `??` returned `''`, and the hop then fetched
a relative URL server-side) and a **trailing slash** is stripped. Both were latent — the variable
is deliberately unset (GTM-SITE-01) — and both are pinned in `lib/internalBaseUrl.test.ts`,
falsified against the previous body.

🔑 **Why it moved:** `ENGINE_DIRS` is `lib/plan`, `lib/coaching`, `lib/engine`, so a
fourteen-line read of `process.env` counted as engine consumer surface and would have become public
API when the engine extracts. An app's own hostname is not the engine's business — the same
judgement as `fetchWeeklyLoad` (the read is the caller's), the tier gates (ADR-003 puts the decision
at the route boundary) and the ledger adapter (a schema concern).

⚠️ **This route is NOT clear of the engine.** It still imports `autoMatchAndAnalyse` and
`noteRunUnmatched` from `lib/analysis/autoAnalyse.ts`, plus `lib/analysis/lateArrivalGate`, so it
keeps 2 deep engine modules. Only the base URL left. The three table reads inside `autoAnalyse`
remain and `ENGINE-DB-REACH-STRUCTURAL-01` still tracks them.

## An HR-backfill re-post only patches HR (HK-HR-RETRY-DATE-01, 2026-12-20)

Header **`X-Hr-Backfill: 1`** (optional; `HR_BACKFILL_HEADER`). The client's one-time 30-day HR backfill sets it on re-posts of runs older than its normal 48 h window. On an existing row the route patches the HR columns (and re-scores an existing analysis, as for any late HR) but does **not** call `autoMatchAndAnalyse`: no link, no push, no `run_linked` / `run_unmatched` event, no new analysis. A run weeks old is not a fresh-run event, and a link with no analysis would leave Session Detail pending forever. Without the header, or on a first insert, nothing changes. Field-level contract for every column this route writes: `docs/contracts/data/run-record.md`.

⚠️ **An off-plan hand log is never consolidated into an incoming HealthKit run** (`REST-DAY-RUN-UNSEEN-01`, 2026-12-26): its time is
when it was typed, so both rows are stored and Today asks *"Same run?"* (`health-same-run.md`).
