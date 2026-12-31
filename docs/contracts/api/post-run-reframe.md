# API Contract — /api/post-run-reframe

**Method:** POST
**Auth:** Supabase session required. Returns 401 if unauthenticated.
**Gate:** `post_run_reframe` (PAID_ONLY_ONGOING). Returns 403 for free users. Client gates the textarea on `hasPaidAccess` so free users never hit the route.

## Request body

| Field | Required | Type | Description |
|---|---|---|---|
| `week_n` | Yes | number | Plan week index (1-based, matches `session_completions.week_n`). |
| `session_day` | Yes | string | Session day key, e.g. `'tuesday'`. Matches `session_completions.session_day`. |
| `user_note` | Yes | string | The runner's reflection text. Trimmed and capped at `REFRAME_TIER.USER_NOTE_MAX_CHARS` (2000). |

## Response — 200 (reframe generated)

```json
{
  "reframe": "You're not failing, even though it feels like it. ...",
  "tier": "A",
  "fallback": false
}
```

## Response — 200 (risk-gate silenced)

The reframe was suppressed because a risk signal fired (overload, fatigue accumulation, severe HR drift). The UI surfaces the warning instead of a reframe card.

```json
{
  "reframe": null,
  "tier": "A",
  "silenced": true,
  "silencedReason": "session_flagged",
  "silencedMessage": "This run flagged overload. Listen to the body before anything else.",
  "fallback": false
}
```

**`silencedReason` values:** `'session_flagged' | 'repeated_overload' | 'fatigue_accumulation' | 'severe_hr_drift'`. Logic in `lib/analysis/reframeRiskGate.ts`.

## Response — 200 (silent AI fallback)

```json
{ "reframe": null, "tier": "B", "fallback": true }
```

The AI call failed or the output was rejected (cheerleader word, empty). Client returns the user to the input state with no banner.

## Error responses

| Status | Condition |
|---|---|
| 401 | Missing or invalid session |
| 403 | Free tier user — feature gated by `post_run_reframe` |
| 404 | Plan or session not found |
| 422 | `week_n`, `session_day`, or `user_note` missing or empty after trim |

## Data tier ladder

The route detects which tier of evidence is available via `detectReframeTier()` and assembles the matching context block before calling Sonnet:

**Where that detection lives (`ADR027-B7-PURITY-PAID`, 2026-12-01):** `lib/supabase/detectReframeTier.ts` counts
the rows; `lib/analysis/reframeTier.ts → classifyReframeTier` owns the A/B/C ladder itself. They were one file until
this brick, and the split is not cosmetic: 🔑 **the fetcher carried its own inline copy of the thresholds while the
exported classifier eight lines below held the same rule**, so a test asserting the classifier could not catch the
fetcher drifting. The fetcher now counts and calls the owner, and the engine no longer reaches a Supabase client
(`enginePurityBaseline.json`, which named the file on 2026-10-14).

| Tier | Trigger | Evidence injected |
|---|---|---|
| A | ≥`TIER_A_MIN_ACTIVITIES` runs in last `TIER_A_WINDOW_DAYS` | Cohort summary (R25), HR stream drift, multi-month trend, previous similar session |
| B | ≥`TIER_B_MIN_COMPLETIONS` completions in last `TIER_B_WINDOW_DAYS` (no activity feed) | Plan completion, recent RPE pattern, previous similar session |
| C | Below Tier B thresholds | Phase position, total sessions logged |

Thresholds in `lib/coaching/constants.ts → REFRAME_TIER`.

## Persistence

One row per `(user_id, week_n, session_day)` in the `session_reflections` table.

- Successful reframe: `reframe_text` set, `reframe_silenced=false`, `reframe_data_tier` recorded, `reframe_model` + `reframe_prompt_version` for regression tracking.
- Silenced: `reframe_text=null`, `reframe_silenced=true`, `reframe_silenced_reason` recorded. `note_text` persists either way — the runner's words are sacred.
- AI fallback: nothing persisted. Client retries by submitting again.

On re-mount, `ReflectionInput` hydrates from this row — re-entering the session surface shows the prior reframe (or silenced warning), not a blank input.

## Notes

- Model: `ANTHROPIC_MODEL_DEEP` (Sonnet). Reframe-with-cohort reasoning is closer to plan-shaped reasoning than to single-shot feedback.
- Cheerleader-word rejection: response is nullified if it matches `/\b(amazing|crushing|smash|beast mode|you've got this|crushed|don't give up)\b/i`.
- Risk gate decides BEFORE the LLM call — silenced responses cost no Sonnet tokens.
- Prompt source: `lib/ai/prompts/sessionReframe.ts`.
- Voice spec: `docs/canonical/brand.md` § Reframe Voice. Regression suite: `docs/canonical/reframe-golden-cases.md`.
- Doctrine: `docs/canonical/CoachingPrinciples.md` §60.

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

---

## 2026-09-20 — ENRICH-PII-MINIMISE-01: the runner's name is not in the prompt

**Request and response shapes are unchanged.** What changed is what leaves our servers.

The prompt no longer interpolates the runner's first name. `buildVoiceHeader` emits the literal
token `{{RUNNER}}` (`lib/analysis/nameToken.ts`, the single owner) and the route substitutes the
real name with `resolveRunnerName` **immediately after the model replies and before anything is
persisted or returned**.

⚠️ **Callers must not resolve the token themselves.** Resolution happens at this boundary
precisely so no downstream surface can miss it and render a literal `{{RUNNER}}`.

⚠️ **No name means the token is removed with its surrounding punctuation**, never replaced with
`"Athlete"` — that is the `PROFILE-NAME-01` defect.

Guarded by `lib/analysis/nameToken.test.ts`, which reads every prompt builder and fails if any
interpolates `${firstName}` or `${athlete_name}` into a template.

## 2026-09-20 — REFRAME-NOTE-LOSS-01: the reflection is persisted on EVERY path

`persistReflection` is now the single owner of the `session_reflections` upsert and runs on all
three outcomes. **The response shape is unchanged**, but the stored state gained a third case:

| `reframe_text` | `reframe_silenced` | means |
|---|---|---|
| set | `false` | success |
| `null` | `true` | risk gate silenced it (reason in `reframe_silenced_reason`) |
| **`null`** | **`false`** | **the AI call failed; the runner's note is kept** |

The third row previously could not exist: the route returned `{reframe: null, fallback: true}`
**above** the only upsert, so the runner's writing was discarded. Clients hydrating a row with a
note and no reframe should render a "saved" state, not an empty input.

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

---

## 2026-10-01 — KIT-EXEMPLAR-LEAK-01: `buildVoiceHeader` takes a REQUIRED `units`

**Request and response shapes are unchanged.** What changed is what the model is shown.

A live paid runner on miles was told *"hold the zone today from the first km"*, in a sentence
carrying an em dash. Both are banned for runner-facing copy. The numbers were already correct
(`promptDistanceFormatters`); what leaked was the PROSE around them, because the prompt's
few-shot **examples** hardcoded `km` and an em dash, and a model imitates a demonstration far
more strongly than it follows a stated rule. Measured: **36 of 42 exemplars demonstrated an em
dash; 1 of 4 prompts banned it, and that one contradicted itself 283 lines apart.**

`buildVoiceHeader` now emits both rules for all **10** call sites, and takes:

```ts
units: DistanceUnits   // REQUIRED, not defaulted
```

⚠️ **Required, and the first cut of this got it wrong.** It shipped optional-with-`'km'`, which
means a new surface silently tells a miles runner KILOMETRES: the exact defect the field exists
to close, reintroduced through its own default. `post-run-reframe.md` already carried the rule
from **UNITS-DURATION-01** — *"`units` is required, not defaulted: a rate restated in the wrong
unit is silently wrong"* — and making it required immediately surfaced a tenth call site a
directory-scoped grep had missed (`lib/ai/freeIntro.ts`, which already HELD units and simply
never passed them).

⚠️ **One site passes `'km'` explicitly and says why** (`planAdjustment.ts`): nothing on the
plan-adjustment path has the runner's units. Filed as `PROMPT-UNITS-ADJUST-01`. **Do not close
it by re-defaulting the parameter.**

Guarded by `lib/ai/prompts/exemplarHygiene.test.ts`: no exemplar may contain an em dash or
a unit, every call site must supply `units`, and the call-site population is **derived by walking
`lib/`, `app/` and `components/`** rather than hand-listed — the grep that missed `freeIntro` was
scoped to one directory.


## Plan read — PLANS-SINGLE-NOT-MAYBE-01 (2026-10-16)

The `plans` row is read through `readPlanJson` (`lib/planRead.ts`), the one owner of that query. It uses
`.maybeSingle()`, so a runner with **no plan is `null` with no error**, not the PostgREST 406 that made up 89
of 94 Supabase warnings in a day. **A database error now answers `500 { error: 'Could not load your plan' }`.** It used to be indistinguishable from "no plan" and answered as if the runner had none.

## The WRITE side — WEEKLY-REPORT-SUPERSEDED-WRITE-01 (2026-11-02)

`persistReflection` upserted `session_reflections` with
`onConflict: 'user_id,week_n,session_day'` against a plain UNIQUE on the same columns —
COMPLETION-TOMBSTONE-01's twin, and the read-side scoping above could not see it. A new plan
restarts `week.n` at 1, so the upsert updated the previous plan's row in place and inherited
its `superseded_at`, which every read then filtered out.

**Measured in production before the fix: 8 superseded rows and ZERO live ones** — so the next
reflection written on a re-used `(week_n, session_day)` was the one that would have been lost.

It now writes through `lib/supabase/liveRowWrite.ts → writeLiveRow`, against the partial index
`session_reflections_live_key` (`20261102_live_week_keys.sql`). The function's signature changed
from a structural `{ from: … upsert … }` shape to `SupabaseClient`, which is why its three call
sites no longer pass `service as never`. Persist failure is still logged and never thrown — the
runner already has their words on screen.

## Execution ceiling

`export const maxDuration = 300` — this route can reach the model, so it states its own ceiling
rather than inheriting a platform default that has changed twice. The reasoning, the measured
durations and the client-side `AbortSignal` timeout are owned by
**`docs/contracts/api/ai-route-duration.md`** and are referenced, never restated here: fourteen
copies of one number is how the number drifts (`OPS-FN-DURATION-01`, 2026-11-08).

## The prescribed HR band comes from the PRESCRIPTION (EFFORT-GOVERNED-HR-DISPLAY-01, 2026-11-14)

`/api/post-run-reframe` read its HR band from `sessionHRBand(session.type, …)`, and `zoneForSessionType`
collapses every quality session to a flat Z3. §84 has required since 2026-09-04 that the zone
and bpm a coach note states derive from the session's **prescribed work** (`session.zone`), and
ADR-015's amendment makes the AI layer a display surface: a number handed to the model is
user-facing the moment the model repeats it.

`lib/coaching/zoneRules.ts → prescribedHrBand(session, restingHR, maxHR)` is the single owner of
that precedence now — the prescribed band where a zone string exists, the type-derived band where
one does not (§84's own graceful degradation for legacy plans). `prescribedHrCeiling` reaches exactly one branch of `inferLimiter` — heat — whose `reasoning` string is fed verbatim into the prompt.

📐 **Latent on this route: 0 live instances.** **0** of 104 live analyses have an activity carrying `avg_temp_c` (7 activities carry one; none is linked to a live analysis), so the heat branch has never fired on this population. The direction is strictly fewer false heat attributions: a runner holding their prescribed Z4–5 band in warm weather could be told their HR was "above the ceiling".

Guarded by `components/dashboard/sessionHrDisplay.test.ts`, which also fails if any file here
feeds `sessionHRBand` a session's type again.

## Week coordinate — ADJUST-WEEK-COORD-01 (2026-11-21)

The reflected week and the prior-week rows resolve by `findWeekByN`, and the four-week completion window starts from `weekIndexOfN(weeks, week_n)`, not `week_n - 1`. The owner is `lib/plan/weekResolution.ts` (`getCurrentWeekN`, `weekNAt`, `findWeekByN`, `weekIndexOfN`, `lastWeekN`; `getCurrentWeekOrdinal` for display only), and `lib/plan/weekCoordinate.test.ts` fails the build on a position written as a key (ARCH-ENG-015).

## Actual average HR (SESSION-COMPLETION-AVG-HR-STALE-01, 2026-11-22)

The average heart rate the reframe quotes is `resolveAvgHr(completion.avg_hr, activity.avg_hr)` (`lib/analysis/resolveAvgHr.ts`): the completion's value when it is a real heart rate, else the linked activity row's. `session_completions.avg_hr` is copied once at link time, so a run linked before its Apple Watch HR arrived held NULL there and the reframe read no HR. The activity row is the system of record for run metrics (ADR-011). The cohort match (`findSimilarRuns`) uses the same value, so it can now find similar runs for such a run.

## 2026-12-03 — tier gate repointed (`ENGINE-TIER-GATE-PLACEMENT-01`)

This route's paid/free check now imports `isFeatureAllowed` from **`@/lib/featureAccess`** instead
of `@/lib/plan/canUseFeature`. 🔑 **No interface change**: same function, same arguments, same
result, same 403 behaviour. The module moved because it was tier POLICY living inside the engine,
and ADR-003 puts the paid/free decision at the route boundary — so it was counted as engine
consumer surface and would have become public API when the engine extracts.

⚠️ Recorded here because `audit-docs.sh` holds the rule *touch a route, touch its contract*, and
that rule has no exemption for a mechanical repoint — deliberately, since a gate with an
"it's only an import" escape hatch is a gate that stops noticing.

## Time outside the zone

The share of the run above the ceiling or below the floor reaches the model in words (`shareOfRun`, `lib/ai/prompts/promptFormat.ts`), past 10% as before.
Time in zone stays a percentage. `POST-RUN-CEILING-WORDS-01` (prompt version `1.1.0`).
When a run spent 10% or more on both sides, the line also says which was larger (`largerSide`).
The similar-runs average of time in zone is not sent: it is the easy-zone share whatever was prescribed (`FEEDBACK-SPLIT-MISREAD-01`).

## A long run is named as one (`AFTER-RUN-LONG-RUN-TYPE-01`, 2026-12-30)

The prompt says "long run", not the stored `easy` (`ranSessionLines`). When the plan had it finish faster (`lr_segment_pace`), the prompt says so and leaves out every figure read against the easy zone or an even pace.
Once the app has cut that run back, the faster finish is not mentioned. A long run set by time is sent with no planned distance and must not be called short (`longRunByTime`). Prompt version `1.2.0`. Long runs planned with a faster finish, cut back or not, are left out of the effort pattern (`recentRpePattern`). The overload check still reads that heart-rate rise (`REFRAME-DRIFT-FAST-FINISH-01`). Response fields are unchanged.

## When a rise in heart rate silences the reply (2026-12-31, §60 Am. 1)

`severe_hr_drift` needs a **rise** of 15 bpm or 10%, measured after the first 10 minutes, on a session the plan did not make harder as it went (`riseIsPlanned`). A fall never silences. `coaching_flag` on a long run planned with a faster finish is `flag` from effort 8, not 7, and not on average heart rate. The other three reasons are unchanged. Prompt version `1.3.0`.
