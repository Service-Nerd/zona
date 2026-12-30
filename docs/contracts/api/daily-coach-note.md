# API Contract — /api/daily-coach-note

**Method:** GET  
**Auth:** Supabase session required. Returns 401 if unauthenticated.  
**Gate:** `activity_intelligence` (PAID_ONLY_ONGOING). Returns 403 for free users. Client-side gate skips the fetch entirely for free users.

## Query parameters

| Param | Required | Description |
|-------|----------|-------------|
| `date` | No | User's local date `YYYY-MM-DD`. Defaults to UTC date if absent. |
| `force` | No | `true` to regenerate even if a cached note exists for this date. |

## Today's session

Resolved through `resolveEffectiveDay` with the runner's live `session_overrides` (selected with
`SESSION_OVERRIDE_COLUMNS`, which includes `new_slot`), so a session moved onto today is the one the note describes.
**On a double day (ADR-025 Phase 4)** the note describes the first session (AM) and the prompt is told
`todayDouble: true`, adding one fact: two easy runs, kept easy; the app already gives the spacing; never "extra
training" (§126). Gate: `lib/plan/doubleConsumers.test.ts`.

## Response — 200

```json
{ "note": "Hard day tomorrow. Keep today genuinely easy." }
```

## Error responses

| Status | Condition |
|--------|-----------|
| 401 | Missing or invalid session |
| 403 | Free tier user |
| 404 | No plan found for user |

## Caching behaviour

- One row per `(user_id, note_date)` in the `daily_coach_notes` table.
- On a cache hit (and `force` not set), returns the cached note immediately — no AI call.
- On a cache miss or `force=true`, generates via Claude (claude-haiku), upserts the row, returns the note.
- Silent fallback: if AI generation fails, returns `null` note rather than erroring. Client handles `null` gracefully (no note shown).

⚠️ **The time-to-race figure handed to the model comes from `weeksUntilRace` in `lib/format.ts`** (ADR-015's owner; ADR-015 Am. 1 makes a number handed to the model a display surface). Until 2026-11-15 this route hand-rolled it from `Date.now()`, so the figure — and in `plan-weekly-note` the *"Race week."* branch that keys on `=== 0` — **moved with the hour the note was generated**: a race 4 days out read *"1 week to race."* at 08:00 and *"Race week."* at 19:00 (`PLAN-COUNTDOWN-SOURCE-01`).

## Notes

- `date` should be the user's local calendar date, not UTC — pass `new Date().toLocaleDateString('en-CA')` from the client.
- Strength sessions are excluded from coaching context (feature not fully built).
- Prompt source: `lib/ai/prompts/dailyCoachNote.ts`.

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

## Supabase client (2026-10-13)

This route built a cookie client (`createClient()` from `@/lib/supabase/server`) and never
called a method on it. Removed under `ADJUST-PLAN-SAVE-CLIENT-01`: unused, but the next
edit reaches for the nearest client in scope, and on a bearer-authenticated route that is
the one whose `auth.uid()` is NULL on native.


## Plan read — PLANS-SINGLE-NOT-MAYBE-01 (2026-10-16)

The `plans` row is read through `readPlanJson` (`lib/planRead.ts`), the one owner of that query. It uses
`.maybeSingle()`, so a runner with **no plan is `null` with no error**, not the PostgREST 406 that made up 89
of 94 Supabase warnings in a day. **A database error now answers `500 { error: 'Could not load your plan' }`.** It used to be indistinguishable from "no plan" and answered as if the runner had none.

**Strength session title (STRENGTH-SESSION-TITLE-01, 2026-10-19).** Any strength session's name comes from `strengthSessionTitle(session)` (`lib/strength-bridge/display.ts`), read from what it holds (*Lower body*, *Upper body and light legs*, else the kind title), never `STRENGTH_KIND_TITLE[kind]`. Gate: `lib/strength-bridge/sessionTitle.test.ts`.

## 2026-10-26 — PHASE-ON-TODAY-01: the prompt is told about a deload week

Request and response unchanged. `promptInput.deloadWeek = week.badge === 'deload'`, and `buildDailyCoachNotePrompt`
adds one fact: a planned deload week, volume and any strength sets cut on purpose, say so, never suggest adding work.
Before this, a deload week reached the model as its phase only (e.g. "build").

## 2026-12-07 — PLAN-NOTE-HEAVIER-WEEK-PLACEMENT-01: the prompt is told about a heavier week

Request and response unchanged. `promptInput.heavierWeek = loadResidualWeekScope(plan.meta, week.n)` (`'week'`,
`'non_long'` or `null`; read through the server door, never off the note string), and `buildDailyCoachNotePrompt`
adds one fact while it is set: the week rises more than the plan, or the runner's injury history, would normally
allow; keep the easy days easy and move the long run rather than shorten it. The prompt is told never to state a
percentage. A plan stored with only `load_residual_week` sends `null`.

## 2026-12-25 — COACH-NOTE-LONG-RUN-TYPE-01: a long run is named as one

Request and response unchanged. `todaySessionType` and `lastSession.type` come from `coachingSessionType`, so a long run is `'long'`, not `'easy'`.
`todayFastFinish` / `lastSession.fastFinish` are set when the session is a long run and carries `lr_segment_pace`: the prompt then drops today's zone, distance and
name, and the last run's verdict and time above the ceiling. `nailedStreak` steps over such a run, and no streak is
stated when it is the last one. `todayEased` (`eased_for === 'recovery'`) or a heavy fatigue trend keeps the faster part out of the note.

## Time over the ceiling

`hrAboveCeilingPct` reaches the model as words (`overCeiling`: part, about half, most, nearly all of the run) and only past the app's drift line
(`zoneVerdict`, 20%). No percentage enters the prompt: given one, notes said *"ran 99% hot"* (`COACH-NOTE-ABOVE-CEILING-WORDS-01`).

## Execution ceiling

`export const maxDuration = 300` — this route can reach the model, so it states its own ceiling
rather than inheriting a platform default that has changed twice. The reasoning, the measured
durations and the client-side `AbortSignal` timeout are owned by
**`docs/contracts/api/ai-route-duration.md`** and are referenced, never restated here: fourteen
copies of one number is how the number drifts (`OPS-FN-DURATION-01`, 2026-11-08).

## Week coordinate — ADJUST-WEEK-COORD-01 (2026-11-21)

The overrides filter for today's slot is keyed by `week.n` (`weekNAt`), and completions resolve their week with `findWeekByN`, not `plan.weeks[week_n - 1]`. The prompt's *"week 4/11"* is unchanged: it is the ordinal (`getCurrentWeekOrdinal`), named apart. The owner is `lib/plan/weekResolution.ts` (`getCurrentWeekN`, `weekNAt`, `findWeekByN`, `weekIndexOfN`, `lastWeekN`; `getCurrentWeekOrdinal` for display only), and `lib/plan/weekCoordinate.test.ts` fails the build on a position written as a key (ARCH-ENG-015).

## 2026-12-03 — tier gate repointed (`ENGINE-TIER-GATE-PLACEMENT-01`)

This route's paid/free check now imports `isFeatureAllowed` from **`@/lib/featureAccess`** instead
of `@/lib/plan/canUseFeature`. 🔑 **No interface change**: same function, same arguments, same
result, same 403 behaviour. The module moved because it was tier POLICY living inside the engine,
and ADR-003 puts the paid/free decision at the route boundary — so it was counted as engine
consumer surface and would have become public API when the engine extracts.

⚠️ Recorded here because `audit-docs.sh` holds the rule *touch a route, touch its contract*, and
that rule has no exemption for a mechanical repoint — deliberately, since a gate with an
"it's only an import" escape hatch is a gate that stops noticing.

---

### ADR027-B7-COMPLETION-VERIFY-OUT (2026-12-04) — one import path changed, nothing else

`isVerifiedCompletion` now comes from **`@/lib/supabase/completionVerification`**: the predicate
left the engine because its doctrine is ADR-011 § 3's read boundary and its subject is one table's
column shape, not anything the engine prescribes. **This route is NOT flipped** — it still holds
deep engine imports; see `docs/contracts/api/phase-summary.md` for the one that reached zero. The
ADR-011 § 3 obligation to filter bare stubs out of analytics counts is unchanged.

**2026-12-30 (`WEEKLY-NOTES-LONG-RUN-TYPE-01`):** `hasFastFinish` moved to `lib/analysis/sessionWords.ts`, shared with the weekly prompts. Prompt, request and response unchanged.
