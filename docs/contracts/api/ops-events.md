# Data + API Contract — `ops_events` + reshape-integrity probe (OPS-01)

**Tier:** Ops/internal — not a user-facing feature; no FREE/PAID gate.
**Owner:** `lib/ops/recordOpsEvent.ts` (write) · `app/api/ops/reshape-integrity/route.ts` (probe) · `supabase/migrations/20260722_ops_events.sql` (schema).
**Motivation:** postmortem of the 2026-06-26 reshape incident (a live paid feature broken nine days, founder-dogfooding the only detection). Owned-in-Supabase telemetry — no third-party monitoring vendor (same doctrine as INSTRUMENT-01).

## Table `ops_events`

| Column | Type | Notes |
|---|---|---|
| `id` | `uuid` PK | `gen_random_uuid()` |
| `kind` | `text` NOT NULL | Event kind. **No CHECK** — union enforced in TS (`OpsEventKind`); new kinds ship without a migration. |
| `user_id` | `uuid` NULL | FK `auth.users` ON DELETE CASCADE. Nullable — some events are system-wide. |
| `detail` | `jsonb` NOT NULL `'{}'` | Structured context. No PII beyond the user id. |
| `created_at` | `timestamptz` NOT NULL | `now()` |

**RLS:** enabled with **no policies** → anon + authenticated fully denied; only the service-role key (server) reads/writes. Same lockdown as `waitlist`. Never reachable from the client.

## Write — `lib/ops/recordOpsEvent.ts`

```ts
recordOpsEvent(kind: OpsEventKind, detail?: Record<string, unknown>, userId?: string | null): Promise<void>
```

- **Server-only** (own service-role client). Do **not** import into client/isomorphic modules (e.g. `lib/plan.ts`).
- **Never throws** — telemetry must not break the path it monitors; degrades to `console.error`.
- Awaitable, so a caller can guarantee the row lands before rethrowing the original error.

### `OpsEventKind`

| Kind | Written by | Meaning |
|---|---|---|
| `plan_save_failed` | `/api/adjust-plan` catch around `savePlanForUser` | A server reshape write threw. `detail`: `{ route, week_n, message, refused }`: `refused` is `true` when the database turned the save down, `false` when it may have landed (`adjust-plan.md`; adjust-plan only). |
| `unsaved_change_not_retired` | `/api/adjust-plan`, after a refused save | The row written before the save could not be taken back (two tries), so the app lists a change the plan does not hold. `detail`: `{ route, week_n, adjustment_id, message }`. |
| `plan_save_conflict` | `savePlanForUser` (`lib/plan.ts`), the one plan writer | **ARCH-ENG-016, B4b step 1 (2026-11-30).** A plan save found the stored version was not the one its caller read: another write landed in between — the classic lost update. `detail`: `{ outcome: 'conflict', expected, found, weeks }`, or `{ outcome: 'probe_failed', detail }` when the compare-and-set itself errored. 🔑 **OBSERVE-ONLY — THE WRITE STILL GOES THROUGH.** Refusing a save is a runner-facing error state ARCH-ENG-016 does not specify and the Design Board owns, so this records and proceeds, exactly as `plan_save_invalid` logs rather than blocks and for the same stated reason: a runner whose change fails to persist is worse off than one whose change raced. **This event IS the measurement a refusal decision needs**, and nothing has fired yet. ⚠️ **`expected` and `found` are both recorded deliberately** — *“a conflict happened”* cannot tell a clock skew from a genuine race, and the gap between the two versions is what distinguishes them. The version is the stored `updated_at`, written from the CALLER's clock, so it is not monotonic across devices. 🔻 **Reach is 10 of 23 call sites** (`lib/planSaveConcurrencyReach.test.ts` ratchets it): the eight browser writes cannot carry a version yet (`BROWSER-PLAN-WRITES-01`) and the two post-race proposal routes never read the row they replace (`POSTRACE-PROPOSAL-VERSION-01`), **so an absence of events is not yet evidence of an absence of conflicts.** |
| `plan_integrity_mismatch` | the probe | An `auto_applied` adjustment never landed in `plan_json`. `detail`: `{ adjustment_id, week_n, adjustment_at, plan_updated_at }`. |
| `reshape_invalid` | `/api/adjust-plan` | A reshaped plan failed a constitutional invariant (production soft-degrade). |
| `boot_stalled` | `/api/ops/boot-report`, posted by the dashboard boot watchdog | **BOOT-HANG-01 (2026-10-25); detail extended by BOOT-STALL-DIAGNOSE-01 (2026-11-04).** The loading screen held for `BOOT_STALL_MS` (12s), or the boot threw before the app opened. `detail`: `{ gate, elapsed_ms, native, hidden }` plus `err_kind` and `stage` where they apply. `gate` ∈ `auth` \| `settings` \| `run_analysis` \| `strava` \| `error`; the first 125 rows were 105/16/4/0/0 (`BOOT_GATE_DISTRIBUTION_2026_11_04`). ⚠️ **A zero there is an observation, not a proof** — an earlier draft called the two zeroes "unreachable" and `run_analysis` turned out reachable via a `PlanReadError` defect. ⚠️ **Rows before 2026-11-04 carry `elapsed_ms: 12000` as a CONSTANT, not a measurement, and no `hidden`** — 109 of the first 125 read exactly 12000, so no average or distribution over that period means anything, and a backgrounded iOS launch cannot be told from a hang. 🔴 **AND A `hidden: false` WRITTEN BETWEEN `04bbb30f` AND `BOOT-STALL-HIDDEN-ABSENT-01` DOES NOT MEAN FALSE** (both 2026-11-04): the route wrote `body.hidden === true`, so a client still serving the pre-fix bundle had `false` written on its behalf. **Exactly one such row exists** (measured over all 130: 126 key-absent, 3 `true`, 1 `false`) and it carries no `stage` either, which is the stale-bundle shape. `native` had the identical expression but has been **`true` on 130 of 130**, so its fabricated `false` was never written. Both are **three-state** now — **no key** = the old route (`hidden` only; `native` has been present since 2026-10-25) · **`null`** = the client sent nothing or a non-boolean · **`true`/`false`** = measured. ⚠️ **So `detail->>'hidden' = 'false'` miscounts, and the discriminator is the value, not a clock time** — the fix deliberately writes `null` rather than dropping the key so no SQL has to know when anything deployed. ⚠️ **And 10 of those 16 `error` rows are the SAME failure as a `settings` row seconds apart** — both reporters fired per failure until they were latched on 2026-11-04, so `settings` counts before that date are inflated. `stage` names which of the six boot awaits was in flight, because `gate` names the state held, not the work. Attributed only when a valid bearer came with it. |
| `account_deleted` | `/api/delete-account`, after `deleteUser` succeeds | **ACCOUNT-DELETED-TRACE-01 (2026-10-25).** One anonymous row per deletion, `user_id` **NULL** by design so the cascade cannot erase it and it holds nothing personal. `detail`: `{ account_age_days }`. Exists because `ops_events` is `SET NULL` on delete, so a deleted runner's earlier events (a redeemed code, plans built) read exactly like events from someone who never signed up. |
| `plan_enrich_failed` | `/api/generate-plan` stream | **GEN-FIX-02.** AI enrichment fell back silently and the user holds rule-engine output. `detail`: `{ reason, detail, tier, race_distance_km }` where `reason` ∈ `no_api_key` \| `api_error` \| `fetch_failed` \| `parse_error` \| `schema_invalid` \| `post_enrich_invalid`. The `post_enrich_invalid` row also carries `codes` (the violations charged to the enricher) and `pre_existing` (the rule plan's own, which are **not**). Written for trial **and** paid — a paid user receiving an unenriched plan is a paid feature not delivered. |
| `plan_rule_invalid` | `/api/generate-plan` stream **and** `/api/ops/plan-audit` (daily) | **ENRICH-ATTRIB-01 (2026-09-03).** A *generated rule plan* violated its own constitution. `generateRulePlan` throws on this in dev/test but only `console.error`s in production, and a console line on a Vercel function is not a record — so a live constitutional violation had no durable signal at all until it took enrichment down with it. `detail`: `{ codes, tier, race_distance_km }`. Recorded by the route rather than the engine because `lib/plan/*` must stay free of the service-role client (it is imported by `DashboardClient`). **More serious than `plan_enrich_failed`:** the runner holds a plan that breaches a coaching principle, not merely an unenriched one. |
| `plan_findings` | `/api/generate-plan`, every 200 that returns a plan (free JSON, paid stream, base-build, checkpoint) | **ADR027-B0-PROD-FINDINGS (2026-11-21), ADR-027 B0 / ARCH-ENG-011.** The verifier, observe-only: `validateSavedPlan` (the kind-dispatching owner) over the plan the route RETURNED, the final enriched-and-repaired plan on the paid stream. **One row per generation, clean or not**, so a zero is a measurement, unlike `plan_rule_invalid`, which is written only on an error and only on the stream. `detail`: `{ codes, errors, warns, kind, engine_version?, race_distance_km }`; `codes` is error + warn, deduped, capped at 40 (`PLAN_FINDINGS_CODE_CAP`); `errors`/`warns` are violation counts, never capped; `kind` is `meta.plan_kind` or `race`; `engine_version` is `meta.generator_version`, omitted when absent. A validator that throws is recorded as `codes: ['VERIFIER_THREW']` with `message`. Written via `waitUntil` after the response (`lib/ops/planFindings.ts` yields a macrotask before validating); never throws, never changes the plan. Gates: `lib/ops/planFindings.test.ts`, `lib/api/generatePlanRoute.test.ts` § J. |

| `health_sync_swept` | `POST /api/ops/health-sync-report`, posted by `syncRecentWorkouts` in the **browser** | **HEALTH-SYNC-OBS-01 (2026-10-07).** One row per HealthKit workout sweep, **including the sweeps that found nothing — which is the entire reason it exists.** `detail`: `{ workouts_found, posted, failed, lookback_from, error }`. ⚠️ **A server-side event on `/api/health/ingest` is structurally blind to the only failure that actually happened**: with the Apple Health *Workouts* permission off, `queryWorkouts` resolves EMPTY (a denied read is not an error in `@capgo/capacitor-health`), `syncRecentWorkouts` breaks on `if (!res.workouts.length)`, and **no request is made**. The founder ran 17 days that way. Three states separate: no events at all = the sync is not running; `workouts_found: 0` = permission off or genuinely no runs; `found > 0, posted: 0` = the ingest is rejecting them. ⚠️ **It cannot tell "permission off" from "did not run" and must never claim to.** Success of an individual ingest is deliberately **not** recorded: a successful ingest already leaves a `strava_activities` row, which is a better record than an event about one. **HK-SYNC-TRIGGER-01 (2026-10-25):** `detail` also carries `trigger` (what started the sweep: `open` \| `resume` \| `observer_workout` \| `observer_hr` \| `observer_recovery` \| `refresh` \| `connect` \| `hr_retry`, from `lib/health/syncTrigger.ts`, unknown → null) and `app_state` (`visible` \| `hidden` when the sweep STARTED, else null). `observer_*` with `hidden` is a background wake; that pair is how often the no-open link actually happens. **RUN-UNMATCHED-RESEND-STORM-01 (2026-12-07):** `detail.unchanged` counts runs the sweep did not repost because they were posted unchanged within the last 4 hours (`lib/health/workoutPostMemory.ts`); null on rows from older clients. So `found > 0, posted: 0` now reads as a rejection only when `unchanged` does not account for it. **HK-BG-AUTH-401-01 (2026-12-21):** a sync with no stored session no longer runs (it used to upload up to 30 days of runs to a certain 401 on every wake, because boot mounts on the sign-in screen), and a sweep stops posting at its first 401. A skipped sync cannot report, so the device counts them for the last runner it saw signed in (`lib/health/syncSkipLedger.ts`; a fresh install or an explicit sign-out counts nothing) and the next signed-in sweep carries them: `detail.skipped_no_session` (no stored session), `detail.skipped_refresh_failed` (a stored session whose refresh failed) and `detail.skipped_refused` (a sweep that had a session and was stopped by a 401), since the last accepted report; null on rows from older clients. A non-zero count means that runner's session disappeared without a sign-out. |
| `health_hr_retry` | `POST /api/ops/health-sync-report` with a `hrRetry` body, posted by `retryPendingHrRows` in the **browser** | **HR-RETRY-SILENT-01 (2026-11-22).** A heart-rate retry for a HealthKit run stored WITHOUT HR found nothing, and WHY: `result` `empty` (Apple Health returned no samples for the run's window) or `error` (the read threw, e.g. a locked phone). Before this the retry swallowed both identically, so two HR-less runs could only be inferred to have no data. `detail`: `{ result, age_hours, message }`; `message` is truncated error text, `null` for `empty`. **Reported once per (run, outcome) by the client** (`lib/health/hrRetryReport.ts`), so a handful of rows per HR-less run, never one per observer wake. A `found` retry is never reported (the activity row already carries `hr_arrived_late_at`). No run id, no PII. |
| `health_ingest_failed` | `/api/health/ingest` upsert-error path | **HEALTH-SYNC-OBS-01.** The persist failed. Until now this was a `console.error` and nothing else, and the client's `postWorkout` reads only `res.ok` — so a 500 left the runner's run silently unsynced with no record anywhere a human would look. `detail`: `{ stage, message, uuid }`. |

## Route — `POST /api/ops/health-sync-report`

Bearer-authed. `syncRecentWorkouts` runs in the Capacitor webview and cannot call
`recordOpsEvent` (service-role, server-only), so it posts its sweep result here. Same
shape and the same reason as `/api/ops/onboarding-event`.

| | |
|---|---|
| Body | a sweep: `{ workoutsFound?, posted?, failed?, unchanged?, lookbackFrom?, error?, failures?, skippedNoSession?, skippedRefreshFailed?, skippedRefused? }`; **or** a retry report: `{ hrRetry: { result: 'empty' \| 'error', age_hours, message? } }`, recorded alone as `health_hr_retry` and never as a sweep |
| Response | `{ ok: true }`, always — telemetry must never fail the path it monitors |
| Auth | `getUserFromRequest`. **The user id comes from the verified token, never the body.** |

⚠️ **The event KIND is hardcoded in the route, not taken from the body**, for the same
reason the user id is not: a client that could name its own kind could write anything
into the ledger `/api/ops/ai-spend` reads. Counts are clamped to non-negative integers
≤ 10,000 and strings are truncated.

⚠️ **The report is AWAITED, not fired and forgotten.** This event is a heartbeat, so
"no events at all" has to mean "the sync did not run" — a dropped POST from a
backgrounding webview would look exactly like that.

Gate: `lib/health/healthSyncReport.test.ts` — behavioural, with an injected fake
`@capgo/capacitor-health`. A source assertion would pass on a comment, and the path
being guarded is an **early return**.

## Probe — `GET|POST /api/ops/plan-audit`

> 📄 **The ROUTE's own contract is `ops-plan-audit.md`** (added 2026-10-04): auth, the full
> response shape including the `cause` block, and why a transition alert needed a cause
> classifier. **This section owns the EVENT it writes; that file owns the route.** Kept as two
> files rather than one because `plan_rule_invalid` has a second producer — the
> `/api/generate-plan` stream — and folding the route into the event table would give that
> producer's row an owner it does not have.


**PLAN-AUDIT-01 (2026-09-03).** Runs `validateStoredPlan` over every stored plan and records
the ones breaching their own constitution. *(Was `validateReshapedPlan` until 2026-10-09 — see
below.)*

**PLAN-STORED-SCHEMA-DRIFT-01 (2026-09-24) — it now asks three questions, not one.**
`lib/ops/storedPlanProbes.ts → storedPlanCodes()` is the single owner of a stored plan's code set:

| Source | Code shape | The defect it exists for |
|---|---|---|
| `validateStoredPlan` | `INV-PLAN-…` / `INV-MAINT-…` | the original probe; dispatches by `plan_kind` since 2026-10-09 |
| `schemaCodesFor` — `PlanSchema` over the stored row | `SCHEMA:<path>` | `meta.resting_hr = 0` made **10 of 22 plans** schema-invalid on a `.positive()` rule that had been right since the day it was written, and **nothing ever parsed a stored plan**, so it was invisible for months |
| `hrBandCodesFor` | `HR-ZONE-STRING-MISMATCH`, `HR-BAND-MISMATCH` | a VO2max session rewritten into the threshold band is **self-consistent**, so `INV-PLAN-DISPLAY-ZONE-MATCHES-WORK` passes it. Only comparing against the catalogue category finds it |

⚠️ **`SCHEMA:` paths collapse every COORDINATE** — array indices *and* day keys — to `#`, so one
broken field is one code. Uncollapsed, a plan with a bad `type` on eleven sessions produced four
codes and the next plan produced a different four, which would defeat the transition rule below.
Capped at 6 distinct paths plus a `SCHEMA:+N-more` counter; the count is never hidden.

⚠️ **`sample` carries INVARIANT detail only.** The two probes return codes with no week or day, so
an empty `sample` beside a non-empty `codes` means "this came from a probe", not a truncation bug.

🔴 **The route's clean test reads `storedPlanCodes`, never `errors`.** It read `!errors.length`
until this shipped, which meant a plan with a schema break and no invariant error would have taken
the CLEAN path and never been reported — the same "the check reads a different source from the
thing it reports" class the schema probe was added to catch. The merge is owned and tested so the
emptiness test has nothing else to read.

**First run against production (2026-09-24):** 2 of 22 plans flagged, both pre-R23/May legacy rows,
one code each. Zero HR-band findings, because those were repaired the same day.

**Auth:** `CRON_SECRET` via `Authorization: Bearer` or `x-cron-secret` (403 otherwise).
**Schedule:** daily 07:45 UTC via GitHub Actions (`.github/workflows/ops-cron-plan-audit.yml`) —
15 min after the reshape probe.

**Why:** `generateRulePlan` validates at generation but only `console.error`s in production, and a
plan can become invalid *after* generation (reshape, maintenance append). On 2026-09-03 three
`INV-PLAN-MAX-WEEKDAY-MINS` defects surfaced in one day, each having shipped behind a green suite,
because the sweep's hand-authored grid could not reach the inputs real users chose. **This probe does
not depend on anyone imagining the right input** — it reads what runners hold, and would have caught
all three within 24 hours.

**Foundation weeks:** since ADR-020 Option A (2026-09-03) construction is server-side
(`composePlanWithFoundation`, `lib/plan/foundationCompose.ts`) and `validatePlan()` sees them at
generation time, in the live path — this probe is no longer their only server-side check. It still
catches a plan that became invalid *after* generation (a stored plan predating this change, or a
future reshape/maintenance-block path touching a foundation week).

**Alerts on a TRANSITION, not on state.** A first run found **15 of 15** stored plans invalid —
mostly legitimate historical debt (plans predating a principle, plus the 2026-09-03 defects which
per the live-plan policy are deliberately not backfilled). A probe alerting on "is this invalid?"
would fire on every row every day and train us to ignore it — the same trap OPS-01 avoided by
choosing a timestamp relationship over a content deep-equal. So it compares each user's violation-code
set against the last set it recorded: a first sighting alerts once then goes quiet, a **new** code
alerts immediately (the regression case), and a **resolved** plan alerts once so improvement is
visible too. Self-baselining — no snapshot to maintain, no cutoff to go stale.

Uses `validateStoredPlan` rather than a second implementation (D-08).

🔴 **THIS PARAGRAPH NAMED THE WRONG OWNER UNTIL 2026-10-09.** It said
*"`validateReshapedPlan` … is the single owner of 'validate a stored plan'"*. It is not, and a
reader following D-08 would have reached for the wrong function. **`validateStoredPlan`
(`lib/plan/validateStoredPlan.ts`) is the owner**; it dispatches on `plan_kind` to §116's
`validateBaseBuildBlock`, §75's `validateMaintenanceBlock`, or `validateReshapedPlan` for a
race plan — which still prefers `meta.generator_input` and falls back for pre-PV2-A plans.

⚠️ **`validateReshapedPlan` IS STILL CORRECT IN ITS OWN RIGHT** and is not deprecated:
`app/api/adjust-plan/route.ts` calls it to validate a **reshape**, which is what its name says
and what it is for. The stale claim was about ownership of the STORED-PLAN audit, not about the
function. Deduped per user within 20h. `detail` carries `codes`, `foundation_week_violations`, a
5-violation `sample`, and `plan_updated_at`.

**Response 200:** `{ checked, invalid, unchanged, changed, skipped, flagged }` — watch `changed`, not `invalid`.

## Probe — `GET|POST /api/ops/reshape-integrity`

**Auth:** `CRON_SECRET` via `Authorization: Bearer` or `x-cron-secret` (403 otherwise).
**Schedule:** daily 07:30 UTC via GitHub Actions (`.github/workflows/ops-cron-integrity.yml`) — Vercel Hobby's 2 cron slots are used, hence GH Actions (same pattern as the email/push crons).

**Logic (timestamp relationship, NOT content diff):** `savePlanForUser` bumps `plans.updated_at`; the route inserts the `plan_adjustments` row before saving. So a healthy auto-apply has `plans.updated_at >= adjustment.created_at`. For each user's **latest** `auto_applied` adjustment older than `RECONCILE_GRACE_MIN` (5 min): if `plans.updated_at` is missing or `< adjustment.created_at`, the follow-up save never landed → record `plan_integrity_mismatch` (deduped within `DEDUP_WINDOW_HOURS` = 20h so a stuck user isn't re-flagged every run).

- **Why not deep-equal `sessions_after` vs `plan_json`:** AI enrichment mutates sessions after apply → constant false positives. A timestamp/state relationship is noise-free. (Codified as architectural-principles **N-015**.)
- **`pending` adjustments excluded** by construction (they legitimately leave the plan unchanged until confirmed).

**Response 200:** `{ checked: number, mismatches: number, flagged: string[] }`

## Reviewing findings

```sql
select kind, count(*) from ops_events group by kind;                          -- overview
select * from ops_events where kind = 'plan_integrity_mismatch' order by created_at desc; -- stuck plans
select * from ops_events where kind = 'plan_save_failed' order by created_at desc;         -- caught throws
select detail->>'outcome', count(*) from ops_events where kind = 'plan_save_conflict' group by 1;  -- lost updates: 'conflict' vs 'probe_failed'

-- GEN-FIX-02: enrichment failures, newest first + reason breakdown
select * from ops_events where kind = 'plan_enrich_failed' order by created_at desc;
select detail->>'reason' as reason, count(*)
  from ops_events where kind = 'plan_enrich_failed' group by 1 order by 2 desc;

-- ENRICH-ATTRIB-01: rule plans that broke their own constitution (worse than
-- an enrichment failure — the runner holds a plan that breaches a principle)
select detail->>'codes' as codes, count(*), min(created_at), max(created_at)
  from ops_events where kind = 'plan_rule_invalid' group by 1 order by 2 desc;

-- The paired question, answered from the plan itself (no ops row needed):
--   'failed_*' → user holds rule-engine output; the suffix names who must fix it
--   'pending'  → client saved before final_plan arrived (the N8 save race)
select plan_json->'meta'->>'enrichment' as enrichment, count(*)
  from plans group by 1;
```

## Apply + verify

- Migration `supabase/migrations/20260722_ops_events.sql` — apply to live Supabase (operator, dashboard SQL editor).
- GitHub repo secrets `CRON_SECRET` + `VERCEL_URL` (points at prod, e.g. `https://www.zonna.run`) must be set for the workflow.
- Verify: `workflow_dispatch` the `ops-cron-integrity` action once, confirm a 200 `{ checked, mismatches }` and no error rows.
