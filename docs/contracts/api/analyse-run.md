# API Contract — /api/analyse-run

**Method:** POST  
**Auth:** Bearer token (paid/trial). Internal webhook path: `x-service-key` + `x-user-id` headers bypass auth check.  
**Gate:** `activity_intelligence` — returns 403 for free tier.

**Prompt source:** `lib/ai/prompts/sessionFeedback.ts`, `lib/ai/prompts/athleteContext.ts` — the AI layer, which lives in `lib/ai/` and not in the engine (`docs/contracts/engine.md` § *What this contract does NOT cover*; moved by `ADR027-B7-PROMPTS-OUT`, 2026-12-01).

**History reader:** `lib/supabase/fetchRunHistory.ts → fetchRunHistory()`; the cohort arithmetic it feeds
(`findSimilarRuns`, `summariseCohort`, `pickWindowDays`) stays in `lib/analysis/runHistory.ts`. Split by
`ADR027-B7-PURITY-PAID` (2026-12-01) on the same ground: the engine takes inputs and returns a plan, so the Supabase
read is the caller's.

## Request body

```json
{
  "strava_activity_id": 12345678,
  "week_n": 3,
  "session_day": "week_3_tue"
}
```

All three fields required. Returns 422 if any are missing.

## Response — 200

```json
{
  "analysis": {
    "user_id": "uuid",
    "week_n": 3,
    "session_day": "week_3_tue",
    "strava_activity_id": 12345678,
    "hr_discipline_score": 82,
    "distance_score": 90,
    "pace_score": 75,
    "ef_score": 60,
    "total_score": 81,
    "verdict": "nailed",
    "feedback_text": "Kept it under control.",
    "hr_in_zone_pct": 88,
    "hr_above_ceiling_pct": 4,
    "hr_below_floor_pct": 8,
    "ef_value": 0.0182,
    "ef_baseline": 0.0178,
    "ef_trend_pct": 2.2,
    "planned_load_km": 10,
    "actual_load_km": 9.8,
    "rule_engine_version": "1.0.0"
  },
  "score": { "hrDisciplineScore": 82, "distanceScore": 90, "paceScore": 75, "efScore": 60, "totalScore": 81, "verdict": "nailed" }
}
```

## Error responses

| Status | Condition |
|--------|-----------|
| 401 | No valid session |
| 403 | Free tier |
| 404 | Activity or plan not found |
| 422 | Missing required fields |
| **429** | **Per-user AI rate limit exceeded (SEC-15, 2026-09-20).** Interactive callers only — the internal post-run ingest path is NOT limited, because a finished run must still analyse. ⚠️ Rate limit only, no body-size cap: this route reads a body, so `guardAiRequest`'s byte arm would also apply, but it is deliberately out of scope until real payload sizes are measured. ⚠️ Fails open by design. |

## `feedback_text` is SANITISED at this boundary (READ-EM-DASH-01, 2026-10-08)

The model's read is not persisted as returned. It passes through
`withoutEmDashes` (`lib/analysis/runnerProse.ts`) before it is written to
`run_analysis.feedback_text`, so **no consumer of this field ever sees an em dash**.

**Consumers may rely on that.** It is a boundary guarantee, not a best effort:
`runnerProse.test.ts` asserts the wiring, and the repair is behavioural rather than
prompt-dependent.

| Behaviour | Why it is this way |
|---|---|
| Em dash → **repaired** (replaced with a comma) | Swapping one mark costs the sentence nothing. ⚠️ A comma, never a full stop: an em dash is nearly always appositive and a stop would manufacture sentence fragments. |
| En dash (`–`) → **untouched** | `6:30–7:30 /km`, `Zone 4–5`, `RPE 1–10` are correct per `CLAUDE.md` and a transform reaching U+2013 would corrupt every pace band this product states. Falsified with a range string. |
| Over the **40-word** budget → **recorded, NOT repaired** | `POST_RUN_READ_MAX_WORDS`. A read sliced at word 40 is worse than a long one. The opposite choice from the em dash, for a stated reason. |

**Both emit an ops event, so neither is silent:** `read_em_dash_repaired` and
`read_over_budget`. 🔴 A silent repair is still a silent failure — without the event
nobody learns that the model ignores an instruction it has had since
`BRAND-EMDASH-APP-01`, or notices the rate worsening. Baseline: **18.1% of live reads**
carried an em dash when this shipped.

⚠️ **The prompt asks for both too, and the prompt is not the mechanism.** The model was
already told *"Never use an em dash"* across all 14 surfaces and did it anyway on 18.1%
of live reads; it was told *"two sentences"* and returned 76 words.

## Notes

- Upserts to `run_analysis` table (conflict key: `user_id, strava_activity_id`).
- AI feedback via claude-haiku (max 200 tokens). Silent fallback — row is written regardless of AI result.
- Internal webhook path (called by Strava webhook handler): sets `tier = 'trial'` for enrichment and fires a push notification.
- Scoring weights: HR 50%, distance 25%, pace 15%, EF 10%. See `lib/coaching/constants.ts`.

### `run_analysis.source` (RUN-ANALYSIS-SOURCE-LABEL-01, 2026-11-22)

A device-activity analysis stores the **activity row's own provenance**: `'apple_health'` for a HealthKit run, `'strava'` otherwise (`lib/analysis/analysisSource.ts`). Before this the column default (`'strava'`) was stored for every run, so HealthKit analyses were mislabelled. Derived from the activity, **not** from which id keys the upsert: a HealthKit row later patched with a Strava id is still an Apple Health run (ADR-011). The manual route writes `'manual'` itself. Rows written before 2026-11-22 keep `'strava'` until the next re-score; a backfill is a SQL step and was not run.

## Sibling route — POST `/api/analyse-run/manual`

Coaching row for a session completed without a linked device activity. Writes `run_analysis` with `source='manual'` (DELETE+INSERT idempotent per session — partial unique index **`run_analysis_manual_live_uniq`**).

🔴 **RENAMED AND RE-SCOPED 2026-11-02 (WEEK-KEY-PLAIN-UNIQUE-SURVIVORS-01).** It was `run_analysis_manual_uniq`, partial on `source = 'manual'` ALONE. `week_n` is a within-plan coordinate (ADR-013), so that key collided across plans: a new plan's week-1 manual entry hit the previous plan's row. The index is now partial on **`source = 'manual' AND superseded_at IS NULL`** (`20261104`), and the DELETE above carries `.is('superseded_at', null)`.

⚠️ **The two changes are one change.** The collision never surfaced precisely because the DELETE was unfiltered — it removed the superseded row, which is what freed the key for the INSERT. So the delete was destroying the archived plan's analysis AND hiding the constraint. Filtering it alone would have turned silent data loss into a 23505 on this route (which fails loudly: 500 "Failed to write manual analysis").

**Body:** `{ week_n, session_day, session_type, rpe?, fatigue_tag?, distance_km?, duration_s?, avg_hr? }`. Requires at least one of: `rpe`, `fatigue_tag`, or (`distance_km` + `duration_s`).

**Tier behaviour (DS-06):**
- **FREE** — verdict + one-line note from RPE/fatigue (`deriveManualVerdict` / `manualFeedbackText`); numeric scores null.
- **PAID/trial with metrics** — additionally runs `scoreSession` on the entered distance/pace + a coarse avg-HR-vs-band read (`hr_target` ceiling fallback), writing `distance_score` / `pace_score` / `hr_discipline_score` / `total_score` + a metric-anchored verdict. `hr_in_zone_pct` stays null (a single avg HR is not a stream). Gated on `activity_intelligence`.

**Which session it is (`REFRAME-DRIFT-FAST-FINISH-01`, 2026-12-31):** the route reads the planned session for both tiers and uses `coachingSessionType`, so a long run is never called an easy day. The body's `session_type` is the fallback when the slot is not in the plan. A long run planned with a faster finish is not judged on one average heart rate, and a run set by time has no distance to be short of.

The run itself is stored separately as a `source='manual'` row in `strava_activities` via the `/api/health/ingest` manual branch (see ADR-011 §4b) — that row is what counts in history / cohorts / load.

## The row carries its own session type — ANALYSIS-SUPERSEDE-PATTERN-01 (2026-10-07)

The upsert stamps **`session_type`**: the **raw `session.type`** this run was scored against.

🔴 **Why.** §71 Amendment 2 lets the zone-drift detector read **across a race boundary** for
discipline fields. That detector keeps only easy/recovery runs — above the Z2 ceiling is drift on an
easy run and **correct execution on a tempo (§12)** — and it used to resolve the type by joining the
row's `week_n` against the **current plan's weeks**. Measured on the founder: his hidden analyses
are weeks **15–35**, his current plan is weeks **1–12**, **zero overlap**. So recovering those rows
without a stamped type would drop every one at the join: an inert build.

ADR-018's shape — a session stamps `catalogue_id` at construction because the label re-join broke
when the enricher renamed things. A row must carry its own meaning rather than depend on a plan that
may be archived.

⚠️ **RAW `session.type`, NOT `coachingSessionType()`.** The stamp has to answer the same question as
the legacy plan-join it replaces, or the two become a parallel classifier and drift — the class that
left `type === 'long'` dead everywhere.

⚠️ **Nullable, never backfilled by this route.** Rows written before 2026-10-07 keep `null` and fall
back to the plan-join; a type that cannot be resolved is **EXCLUDED, never assumed easy**. Willy's
binding condition on the amendment is that the feature **reads forward**.

## Data scoping — PLAN-WEEK-COLLISION-01 (2026-09-18)

Every read this route makes against a **week-keyed** table
(`session_completions`, `run_analysis`, `session_overrides`,
`session_metric_overrides`, `session_reflections`) filters
`superseded_at IS NULL`, so it sees the LIVE plan only.

`week_n` is a within-plan coordinate: a new race plan restarts `week.n` at 1 and
would otherwise resolve against the previous plan's rows. No request or response
shape changes — this is a scoping guarantee, and the route's output for a runner
on their first plan is byte-identical to before.

⚠️ Reads that resolve a **RUN** rather than a week (`apple_health_uuid`,
`strava_activity_id`) are deliberately NOT filtered: `run_analysis` is
`UNIQUE (user_id, apple_health_uuid)`, so hiding a superseded row would make the
caller believe none exists and the follow-up insert would violate the constraint.

Enforced by `lib/plan/supersedeCoverage.test.ts`.

## The Anthropic call — OPS-AI-OWNER-01 (2026-09-20)

This route no longer calls Anthropic directly. It goes through
**`lib/ai/callAnthropic.ts`**, the single owner, as surface **`analyse-run`**.

- **Behaviour is unchanged.** Same URL, same headers, same body, same silent
  fallback (ADR-006 — the deterministic path always succeeds, AI is enrichment).
- **Every call is now recorded**: `ai_call` with real token counts and an
  estimated cost, or `ai_call_failed` with the reason, status and a truncated
  body. Read them at `GET /api/ops/ai-spend`.
- **A 2xx whose body is not JSON is now a failure**, not an empty answer. This
  route previously could not tell those apart.
- `noRawAnthropicCalls.test.ts` fails the build if this file names
  `api.anthropic.com` again. Full contract: `docs/contracts/api/ops-ai-spend.md`.

## Display units reach the limiter (UNITS-DURATION-01, 2026-09-23)

`inferLimiter` takes a **required** `units`, because its `reasoning` string is interpolated
verbatim into the `sessionFeedback` prompt — which makes it a display surface under ADR-015's
amendment: a number handed to the model becomes user-facing the moment the model repeats it.
No request or response shape changed.

- The `getUserDisplayPrefs` read was **already in this route**, just *after* the `inferLimiter`
  call. It is now hoisted above it.
- ⚠️ **Three figures, two KINDS, three owners.** `paceFade` is a RATE (`formatPaceDelta`), the two
  halves are PACES (`formatPace`), the shortfall is a DISTANCE (`formatDistance`). A blanket
  `/km`→`/mi` rename would have relabelled the rate without converting it — `15s/km` becoming
  `15s/mi`, which is not any rate at all.
- ⚠️ `units` is **required, not defaulted**: a rate restated in the wrong unit is silently wrong
  rather than obviously wrong.

## EMAIL-WAVE-3 — the First-read email fires from here

**After the upsert, and only then.** When `isFirstAnalysis` is true, the upsert
succeeded, and this is not a `scores_only` re-score, the route calls
`sendFirstReadEmail` (`lib/email/firstRead.ts`).

| Guard | Why |
|---|---|
| **After the upsert** | Built from `analysisRow`, never a re-query: a read-back would race the write, and the numbers in the email must be the numbers stored |
| **`!upsertRes.error`** | An email saying *"here is your first run, read"* about a row that did not persist taps through to nothing |
| **`!scores_only`** | A re-score has no coach note to read |
| **The stamp, not the count** | `isFirstAnalysis` is computed from `count === 0` **before** the upsert, so a retried or re-scored analysis can present as "first" more than once. `user_settings.first_read_email_sent_at` is what makes it once |
| **Stamped only on `sent`** | A suppressed runner who later resubscribes must still receive their first read |

⚠️ **The email never fails the analysis.** The whole call is wrapped and logged; a
runner waiting on their run does not wait on an inbox.

🔴 **`isFirstAnalysis` now has TWO consumers** — the AI prompt (its original job)
and this trigger. Changing its definition changes who gets an email, which is not
obvious from where it is computed.

Full email contract: `docs/contracts/api/email.md`.

## Supabase client (2026-10-13)

This route built a cookie client (`createClient()` from `@/lib/supabase/server`) and never
called a method on it. Removed under `ADJUST-PLAN-SAVE-CLIENT-01`: unused, but the next
edit reaches for the nearest client in scope, and on a bearer-authenticated route that is
the one whose `auth.uid()` is NULL on native.


## Plan read — PLANS-SINGLE-NOT-MAYBE-01 (2026-10-16)

The `plans` row is read through `readPlanJson` (`lib/planRead.ts`), the one owner of that query. It uses
`.maybeSingle()`, so a runner with **no plan is `null` with no error**, not the PostgREST 406 that made up 89
of 94 Supabase warnings in a day. **A database error is now logged and the route carries on as it does with no plan**, because the plan is optional here. It used to be silent.

## Execution ceiling

`export const maxDuration = 300` — this route can reach the model, so it states its own ceiling
rather than inheriting a platform default that has changed twice. The reasoning, the measured
durations and the client-side `AbortSignal` timeout are owned by
**`docs/contracts/api/ai-route-duration.md`** and are referenced, never restated here: fourteen
copies of one number is how the number drifts (`OPS-FN-DURATION-01`, 2026-11-08).

## The prescribed HR band comes from the PRESCRIPTION (EFFORT-GOVERNED-HR-DISPLAY-01, 2026-11-14)

`/api/analyse-run` read its HR band from `sessionHRBand(session.type, …)`, and `zoneForSessionType`
collapses every quality session to a flat Z3. §84 has required since 2026-09-04 that the zone
and bpm a coach note states derive from the session's **prescribed work** (`session.zone`), and
ADR-015's amendment makes the AI layer a display surface: a number handed to the model is
user-facing the moment the model repeats it.

`lib/coaching/zoneRules.ts → prescribedHrBand(session, restingHR, maxHR)` is the single owner of
that precedence now — the prescribed band where a zone string exists, the type-derived band where
one does not (§84's own graceful degradation for legacy plans). `prescribedZoneLabel` in the prompt now carries `session.zone` verbatim rather than the type's label, so the prompt no longer tells the model a VO2max session was prescribed at Zone 3.

📐 **Latent on this route: 0 live instances.** Of 104 live non-superseded analyses, 2 are on a quality session and **0** have an activity carrying a temperature, which is the only input `prescribedHrCeiling` reaches.

Guarded by `components/dashboard/sessionHrDisplay.test.ts`, which also fails if any file here
feeds `sessionHRBand` a session's type again.

## 2026-12-03 — tier gate repointed (`ENGINE-TIER-GATE-PLACEMENT-01`)

This route's paid/free check now imports `isFeatureAllowed` from **`@/lib/featureAccess`** instead
of `@/lib/plan/canUseFeature`. 🔑 **No interface change**: same function, same arguments, same
result, same 403 behaviour. The module moved because it was tier POLICY living inside the engine,
and ADR-003 puts the paid/free decision at the route boundary — so it was counted as engine
consumer surface and would have become public API when the engine extracts.

⚠️ Recorded here because `audit-docs.sh` holds the rule *touch a route, touch its contract*, and
that rule has no exemption for a mechanical repoint — deliberately, since a gate with an
"it's only an import" escape hatch is a gate that stops noticing.

## Heart-rate split in the prompt

The model gets where the heart rate was as a finished comparison in words (`zoneSplitLine`, `lib/ai/prompts/promptFormat.ts`), not three percentages: it
compared those wrongly (`FEEDBACK-SPLIT-MISREAD-01`). Time in zone on the last run of the type is worded too. The similar-runs average of time in zone is
not sent: it is the easy-zone share whatever was prescribed. The line says the timing within the run is unknown unless the drift block is shown. Response fields are unchanged.

## A long run is named as one (`AFTER-RUN-LONG-RUN-TYPE-01`, 2026-12-30)

The prompt says "long run", not the stored `easy` (`ranSessionLines`). When the plan had it finish faster (`lr_segment_pace`), the prompt says so and leaves out every figure read against the easy zone or an even pace.
Once the app has cut that run back, the faster finish is not mentioned. A long run set by time is sent with no planned distance and must not be called short (`longRunByTime`). The previous session of the type is matched by role, so a long run is compared with a long run, and never with one that had a faster finish. Response fields are unchanged.

## Heart rate across the run (`HR-DRIFT-WARMUP-01`, `REFRAME-DRIFT-FAST-FINISH-01`, 2026-12-31)

`computeHrStreamSummary` leaves out the first `HR_DRIFT_SETTLING_MINS` (10), and says nothing when under 10 minutes remain. The comparison, and the limiter's reading of it, are not used on a session where `riseIsPlanned` (faster finish, quality, time trial, race). Only a rise is called a fade.
