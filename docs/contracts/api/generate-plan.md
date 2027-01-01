# Contract — POST /api/generate-plan

**Authority**: This document defines the request/response contract for the plan generator API route. The route lives at `app/api/generate-plan/route.ts`.

**Architecture**: Hybrid generation (ADR-006). Rule engine always runs; AI enricher runs for trial/paid and falls back silently on failure. Free users always receive a plan.

---

## Request

```
POST /api/generate-plan
Content-Type: application/json
Body: GeneratorInput
```

### GeneratorInput (required fields)

```typescript
{
  race_date: string               // ISO date "YYYY-MM-DD"
  race_distance_km: number        // 5K/10K/HM free; Marathon/50K/100K PAID
  goal: 'finish' | 'time_target'
  current_weekly_km: number       // 4-week average
  longest_recent_run_km: number   // within last 6 weeks
  days_available: number          // 2–6
  age?: number                    // derived client-side from DOB at generation time; used for Tanaka MaxHR
  age_declined?: true             // the runner chose "I'd rather not say" (PROFILE-BIRTH-YEAR-REQUIRED-01). A record only:
                                  // stamped on meta.age_declined, changes no prescription. The wizard sends an age XOR this
}
```

### GeneratorInput (optional fields)

> **Removed 2026-08-06 (F10):** `longest_run_ever_km` was documented here as
> "informs week-1–2 long-run cap" but existed nowhere in `GeneratorInput` or the
> engine — a contract asserting a field the code had never had. The week-1–2 cap
> is driven by `longest_recent_run_km`, which *is* consumed. Implementing the
> field is tracked as R23-D1 in `backlog.md`; until then the contract must not
> claim it.

```typescript
{
  // Fitness — all derived server-side; supply to override derivation
  //
  // TWO fields, TWO authorities (CoachingPrinciples §79, 2026-09-02). Do not
  // conflate them — collapsing them into one enum is what produced the defect
  // where a wizard dropdown raised prescribed tonnage.
  //
  //   fitness_level        — the STRUCTURAL declaration. A caller asserting what
  //                          the runner is. Drives peak km + volume caps, exactly
  //                          as it always has. The archetype matrix and property
  //                          sweep depend on this behaviour.
  //   user_declared_level  — what the RUNNER picked in the wizard. Binds
  //                          ASYMMETRICALLY: upward of the engine's assessment it
  //                          raises the INTENSITY allowance only (structure stays
  //                          on the assessment); downward it binds both. A
  //                          self-declaration is not evidence of tissue tolerance.
  fitness_level?: 'beginner' | 'intermediate' | 'experienced'  // derived from data if absent
  user_declared_level?: 'beginner' | 'intermediate' | 'experienced'  // wizard selection; intensity-only upward
  resting_hr?: number             // improves Karvonen zone accuracy; falls back to HRmax%
  max_hr?: number                 // derived from age via Tanaka if absent
  training_age?: '<6mo' | '6-18mo' | '2-5yr' | '5yr+'  // R23 rebuild — drives returning-runner allowance

  // §89 (2026-09-06) — recent structured hard training (intervals/hills/tempo,
  // last ~6 weeks). Tissue-readiness signal. 'regular' can start quality ~2 weeks
  // sooner (shorter all-easy base) for an experienced/based/uninjured runner;
  // every other value keeps the full base. FREE. Absent = full base (safe default).
  recent_quality_training?: 'none' | 'occasional' | 'regular'

  // Benchmark — enables VDOT-based pace targets (Jack Daniels model)
  benchmark?: {
    type: 'race' | 'tt_30min'
    distance_km: number           // race distance OR km covered in 30 min
    time: string                  // finish time e.g. "25:30", "1:52:00". "30:00" for TT.
    benchmark_date?: string       // ISO date — used to apply stale-benchmark VDOT discount (>6 mo)
    benchmark_date_unknown?: 'declared' | 'estimate'  // BENCHMARK-DATE-REQUIRED-01: no date, and why. 'declared' = the runner
                                  // chose "I don't remember"; 'estimate' = the native estimate confirm. A record only, stored on
                                  // meta.benchmark; prices exactly as an absent date. The wizard sends a date XOR this
  }

  // Race
  race_name?: string
  target_time?: string            // only if goal = 'time_target'. Derives goal_pace_per_km AND drives peak-phase race-pace specificity.

  // Schedule
  days_cannot_train?: string[]    // full day names e.g. ['monday', 'friday']
  max_weekday_mins?: number
  day_budgets?: Partial<Record<'mon'|'tue'|'wed'|'thu'|'fri', number>>
                                  // UX-WIZARD-01 — per-weekday minute budgets, weekday-scoped.
                                  // LIVE end-to-end from 2026-09-13 (Stages A–C): the engine
                                  // sizes, places and redistributes each weekday's session to its
                                  // own budget; max_weekday_mins remains the fallback for any day
                                  // without an entry (the wizard derives it as MIN over run-days).
                                  // Optional; OMIT it and the plan is byte-identical (verify:parity,
                                  // 2,916 cases). Weekend keys are rejected; out-of-range minutes
                                  // are rejected. No session exceeds its own day's budget except the
                                  // long run / structured sessions (§81, which then SPEAK the overrun).
  preferred_long_run_day?: 'sat' | 'sun'  // R23 rebuild — soft constraint; default 'sun'
  treadmill_primarily?: boolean   // R23 rebuild — affects strides and hill-work plausibility

  // Profile. All four are asked of and sent for EVERY tier (injuries since 2026-10-28, WIZARD-INJURY-FREE-01;
  // hard sessions and terrain since 2027-01-01, WIZARD-PAID-INPUTS-TIER-01). Do not add a server-side tier strip.
  hard_session_relationship?: 'avoid' | 'neutral' | 'love' | 'overdo'
  injury_history?: string[]       // FREE-FORM, matched by keyword — NOT a closed union.
                                  // The wizard sends its own labels: 'Achilles', 'Knee',
                                  // 'Back', 'Hip', 'Shin splints', 'Plantar fasciitis'.
                                  // `lib/plan/injuryScope.ts` matches separator- and
                                  // case-insensitively and bidirectionally, so 'Hip' reaches
                                  // the 'hip_flexor' rule and 'Shin splints' reaches
                                  // 'shin_splints'. Unrecognised entries are ignored, never
                                  // rejected — one typo must not cost the runner the other
                                  // injuries they correctly declared.
                                  // §12's VOLUME CAP is scoped to knee and shin-splint
                                  // histories only; other entries drive hill exclusion
                                  // (§ HILL_RESTRICTING_INJURIES) and the long-run time
                                  // cap (back 135 min, plantar fasciitis 120).
  injury_recency?: { back?: 'within_year' | 'over_a_year'; plantar_fasciitis?: 'within_year' | 'over_a_year' }
                                  // §9 Am. 3 (INJURY-RECENCY-01). When that injury last flared up. The wizard asks only where
                                  // the answer changes the long-run cap (back: marathon and up; plantar: half and up), and
                                  // sends nothing when unanswered. Absent = current. 'over_a_year' lifts that injury's
                                  // long-run cap only. Any other key or value is refused (InputEnumError).
  terrain?: 'road' | 'trail' | 'mixed'
  athlete_name?: string   // SERVER-OWNED — see "Athlete name" below. Anything sent here is overridden.

  // R23 rebuild removed these from the WIZARD; the SERVER still accepts them.
  // ⚠️ This line used to read "Server ignores these fields if sent" and that was
  // false (CONTRACT-INJURY-VALUES-01, 2026-09-25): both are validated
  // (`lib/plan/inputs.ts`), persisted into `meta.generator_input`, and
  // `training_style` is interpolated into the AI enrichment prompt
  // (`lib/ai/enrich.ts`). Nothing currently SENDS either — measured, no
  // producer in `app/`, `components/` or `lib/` — so nothing is broken; but a
  // client that sent one would reach the model.
  training_style?: 'predictable' | 'variety' | 'minimalist' | 'structured'
  motivation_type?: 'identity' | 'achievement' | 'health' | 'social'

  // FOUNDATION-AT-DATE-STEP-01 (2026-12-12) — the runner's answer to the
  // long-runway question, asked at the wizard's race-date step. Sent only
  // when the gap between today and plan_start is over 28 days ('choice');
  // the wizard offers 'add' or 'skip' (`FOUNDATION_DECISIONS`). Absent, a
  // choice gap gets no block. A gap inside the 'auto' band (7-28 days) never
  // needs it: the server adds the block without asking. Before this the
  // answer came after generation, via POST /api/generate-plan/foundation,
  // which the app no longer calls.
  foundation_decision?: 'add' | 'skip' | 'start_now'
}
```

### Body fields that are NOT on `GeneratorInput`

⚠️ **Three UI intents ride the raw body and are read off it directly.** They are
deliberately NOT on `GeneratorInput`: that type is a runner plus a tier (ADR-003), and a
client intent about *which plan to build* is neither. Putting them on it would leak a UI
decision into the engine's input type and into every grid that sweeps those fields.

🔴 **ALL THREE WERE UNDOCUMENTED UNTIL 2026-10-10**, including one that had existed since
P-15 and two the UI could not send at all. Added when `PREP-ACK-NO-WRITER-01` and
`BASEBUILD-ADJUST-REBUILD-01` changed what they do.

| Field | Meaning |
|---|---|
| `accept_base_build?: true` | Build the §118 **base-build** plan rather than a race plan. 🔴 **Behaviour CHANGED 2026-10-10 (`BASEBUILD-ADJUST-REBUILD-01`): it is now honoured BEFORE generation is attempted, guarded only by `getRunningApplies(input)`.** It used to live inside the `BaseVolumeError` catch, so it worked only while §111 happened to refuse the input — fine for P-15's flow (the runner is accepting an offer just made) and **unsound for a runner editing a base-build plan they already have**, because §111's refusal is not stable under the edits the Adjust sheet offers. Measured: of 8 edits across the two live base-build plans, **one flips §111 from refusing to admitting**, and under the old placement that edit silently returned a **race plan**. Returns `{ plan }` with `plan_kind: 'base_build'`. |
| `acknowledged_prep_warning?: true` | §44 step two. The runner has seen a prep-time **warn** and consents to a compressed block. Without it a `warn` is refused (422, `reason: 'warn_unacknowledged'`). |
| `acknowledged_days_warning?: true` | §52's twin of the same two-step pattern, for days-available. |
| `after_walk_run_start` | **Server-set (R5, 2026-10-25).** `evaluateCheckpoint` sets it on a race block built from a plan that began with a walk-run start, so the block carries §117's run-walk prescription at any distance. Stripped from a client body unless it faithfully replays the runner's own stored plan (same rule as `volume_observed`). |
| `volume_observed` | **Kept only for a faithful replay** of the runner's own stored plan (code review 2026-10-25); otherwise **never accepted from a client.** The route removes it from every body (route test I6): set, it would switch §29's fresh-return discount off for a DECLARED volume. Only `evaluateCheckpoint` sets it, on measured volume (C1). |
| `checkpoint_choice?: 'extend' \| 'run_walk' \| 'half'` | **Phase C-2 (2026-10-25); `half` added by E1 (same day)** — the consent screen's re-send, with `checkpoint: true`. Honoured only if the engine still offers it; any other value is ignored (the screen comes back, never a plan). `extend` returns `{ plan }` (a new staged base build from what they ran, toward the plan's own target), answered after the paywall; `run_walk` builds the race block through the normal path from the observed input with `goal: 'finish'`, skipping the C3 target. |
| `checkpoint?: true` | **NO-RUNNER-TURNED-AWAY-01 (2026-10-24) — the base-build checkpoint.** Sent by the handover (`runModifyPreview(…, checkpoint = true)`, carried through the §44/§52 re-send). The route reads the runner's **stored** plan and activity log and `evaluateCheckpoint` (engine) **replaces `current_weekly_km` with the observed figure**: the mean `totalKm` of the final two non-deload base-build weeks. **Any volume the body carries is ignored** (route test I2). Then generation runs as normal, so §111 decides. **409** `reason: 'checkpoint_no_base_build'` when the stored plan is not a base build; **422** `reason: 'checkpoint_no_runs'` (`error: "We haven't seen any runs yet."`, `options: [{kind:'connect_health'},{kind:'later_race'}]`) when no run is recorded in the window; for a STAGED plan, **422** `reason: 'checkpoint_not_reached'` (`observed_km`, `target_km`, `race_distance_km`, `options`; the founder's words, unit-formatted) below its target, and **422** `reason: 'checkpoint_choose'` (`observed_km`, `race_distance_km`, `options`) when no clean target existed (C4). **`options` (2026-10-25, Phase C-2)** is `CheckpointOption[]`, recommended first, at most three: `{kind:'extend', weeks}` only where `extendedStagedPlan` builds more base building that reaches the target, `{kind:'half'}` (E1) only for a marathon where `halfSameDayInput` builds a clean half on the same date, `{kind:'run_walk'}` only where `runWalkFinishInput` builds a clean plan that IS run-walk (§117), `{kind:'later_race'}` always and last. After a walk-run start, `extend` below the running floor RESUMES at 6/1 (E3). `"Log a run"` is withheld: a manual log is dated today and cannot change this answer (`NO-RUNNER-CHECKPOINT-LOG-DATE-01`). The client renders it with `checkpointConsent()`. On a pass the engine builds from the observed volume AND the longest run recorded, with `volume_observed: true` so §29 does not discount it (C1, C2). Records `plan_checkpoint_evaluated` (`observed_km`, `observed_longest_km`, `planned_km`, `door_km`, `staged`, `race_distance_km`). A failed activity read is a **500**, never "ran nothing". |

🔴 **`PREP-ACK-NO-WRITER-01` (2026-10-10): the two acknowledgment flags had NO UI WRITER,
ever.** The route returned `requires_acknowledgment: true` and `GeneratePlanScreen` read it
**zero times**, so §44's documented *"two-step pattern: first call surfaces the warning,
second call (with explicit acknowledgment) generates"* only ever had one step, and a
time-goal runner in the warn band was refused with no way to proceed. **Clients must send
the flag named by `lib/plan/warnAcknowledgement.ts → ACK_FIELD`, never a hardcoded
string**: a typo reads as a runner who never acknowledged anything, which is silent by
construction. ⚠️ **Corrected 2026-10-25:** this line said both flags are *"stripped before the input is
stored"*. They are not: `ruleEngine` stores `meta.generator_input` whole, on purpose, so a plan replays
byte-for-byte, and no writer strips them. (`volume_observed` is stored the same way for the same reason.)

---

## Responses

### 200 — Plan generated

⚠️ **`plan.meta.plan_kind` says WHICH plan came back.** A request carrying
`accept_base_build` returns `plan_kind: 'base_build'` — a different plan object with no
race week, no taper and no peak, judged by its own constitution
(`validateBaseBuildBlock`, §116) rather than by `validatePlan`. A consumer that assumes a
race plan will mis-read it; `validateStoredPlan` owns the dispatch.

```json
{ "plan": Plan }
```

The plan always contains at minimum rule-engine output. For trial/paid users, AI-enriched labels,
week themes, and session coach notes are included. For trial and paid users (never free, INV-PLAN-008):
`confidence_score`, `confidence_risks`, and `coach_intro` are added. Until 2026-12-15 the merge kept them for paid
only, though trial was asked for them (`ENRICH-TRIAL-CONFIDENCE-DROPPED-01`). Since 2026-12-15 `coach_intro` is 1–2 sentences on the one thing to focus on, not an assessment of the plan, and the
prompt lists the reveal's figures as ON SCREEN not to be restated (`PLAN-REVEAL-COACH-INTRO-RESTATE-01`); repeats are
counted as `plan_enrich_intro_restated`. A session key that is not a day key is repaired before validation (a day written another way,
`Wed` or `wednesday`, is renamed; a key naming no day is dropped) and recorded as `enrich_session_key_repaired`;
a reply with no valid day key still fails. `difficulty_note` is compose-owned in the final meta merge: composition names any foundation weeks in it (`DIFFICULTY-NOTE-WEEKS-01`) (`ENRICH-SESSION-KEY-INVALID-01`). The `meta.tier` field indicates which tier
produced the plan.

**Free first-plan (CA-01):** for a **free** user generating their **first** plan (no row yet in
the `plans` table), `meta.plan_intro` is set — a single Haiku-generated "why this plan" line in
Kit's voice (the one AI surface free users get). Generated by `lib/ai/freeIntro.ts`, **not** the
enricher. Silent fallback (ADR-006): on any AI failure the field is simply absent. Never co-exists
with the paid `coach_intro`; subsequent free plans (a `plans` row exists) omit it.

🔴 **AND FOR 30 DAYS IT WAS ABSENT ON EVERY DELAYED-START PLAN REGARDLESS, which this
contract did not say because it was not true when this was written**
(`FOUNDATION-META-ALIAS-01`, 2026-09-15 → 2026-10-15). The route stamped the field on the
foundation-free plan and returned the COMPOSED one, relying on a shared `meta` reference that
`FOUNDATION-LONG-RUNWAY-01` had quietly stopped providing. So *"on any AI failure the field is
simply absent"* was **not** the only way to get an absent field — and because absence is the
documented silent-fallback state, nothing could tell the two causes apart. `PlanIntroCard`
simply never rendered. Fixed at the owner: `composePlanWithFoundation` now always returns a
fresh `meta`, so there is no aliased object left to stamp by mistake.

**R23 rebuild additions to `meta`:**
- `vdot_discount_applied_pct: number` — total VDOT discount applied (3% default + 5% if benchmark stale > 6 months). Surfaced for transparency.
- `catalogue_session_ids: string[]` — IDs of `session_catalogue` rows referenced by this plan's quality sessions. Useful for recalibration and audit.

**§89 (2026-09-06) addition to `meta`:**
- `early_quality_onset?: true` — present (and `true`) only when experience-gated quality onset fired: a demonstrably-ready runner (experienced intensity + intermediate+ structure + deep training age + `recent_quality_training: 'regular'` + not returning/fresh + no injury history) received a shorter still-all-easy base, so quality starts ~2 weeks sooner. Absent for every other runner. Diagnostic/honesty flag; enforced by `INV-PLAN-EARLY-ONSET-GATED`.

**ADR-020 Option A addition to `meta`:**
- 🔴 **Foundation weekday sessions carry `duration_mins` (§122, Coaching Board 2026-10-03).** Before this they carried
  `distance_km` only, so `applyWeekdayMinsCap` and `INV-PLAN-MAX-WEEKDAY-MINS` both skipped them on `!s.duration_mins`
  — neither trimmed nor checked, and **47.6%** exceeded the runner's stated day budget (worst **90 min against a stated
  30**). They are now sized against `day_budgets[day] ?? max_weekday_mins` at construction and carry a duration derived
  from the runner's easy pace. ⚠️ **The duration is ABSENT where no easy pace can be derived** from the plan (a plan with
  no session carrying both a distance and a duration — see SESSION-KM-01 on duration-anchored beginners), and absent on
  the base-build ramp path for the same reason. Consumers must keep treating it as optional.
  ⚠️ **The foundation LONG RUN still carries no duration.** Giving it one exposes a §9-vs-§81 conflict that is with the
  Coaching Board (`FOUNDATION-LR-S9-01`); until that is ruled it keeps its current shape.
- `foundation_gap_class: 'none' | 'auto' | 'choice'` — always present. `'none'` (<7-day gap): no foundation weeks, none needed. `'auto'` (7-28 days): the block is already in `plan.weeks` (`phase: 'foundation'`, `n ≤ 0`) — nothing further to do. `'choice'` (>28 days): the block is **not** in `plan.weeks` yet — show the Foundation Block modal and, if the runner picks "Add", call `POST /api/generate-plan/foundation` (see `docs/contracts/api/generate-plan-foundation.md`).

### 401 — Unauthenticated

```json
{ "error": "Unauthorized" }
```

### 422 — Guard rail / coaching refusal

> **Every 422 designed refusal is recorded (REFUSAL-TELEMETRY-01, 2026-09-19).**
> One `recordOpsEvent('plan_refused_by_design', …)` call sits above the
> branch-specific responses, gated on `isDesignedRefusal(err)`, so a new refusal
> type cannot be added without telemetry. The detail carries the inputs that
> caused it — `rule`, `race_distance_km`, `current_weekly_km`,
> `effective_start_km`, `longest_recent_run_km`, `days_available`,
> `training_age`, `goal`, `weeks_to_race`, plus **five level fields**
> (REFUSAL-TELEMETRY-LEVEL-01, 2026-10-09): `fitness_level_declared` (what the
> runner picked in the wizard, or `null`), `fitness_level_assessed` (what the
> engine read from volume + VDOT + training age), `fitness_level_structural` and
> `fitness_level_intensity` (what a plan would have been BUILT at — §79's two
> axes), and `fitness_level_api_override` (`input.fitness_level`, or `null`).
> **Behavioural only: no name, no free text.**
>
> 🔴 **It used to record a single `fitness_level: input.fitness_level`, and that
> key was ABSENT from all 20 events in production.** `input.fitness_level` is the
> API-level STRUCTURAL override; the wizard sends `user_declared_level`, and
> `types/plan.ts` says in as many words "do NOT repurpose it for the wizard's
> user selection". So the field was inert from the day it shipped, and a refusal
> we cannot attribute to a level says nothing about WHICH runners the engine
> turns away — which is the whole purpose below. The five fields are computed by
> `derivedLevelsFor` (`lib/plan/ruleEngine.ts`), which composes the same two
> owners generation uses (`vdotFor` + `resolveLevels`), so the recorded level
> cannot drift from the level a plan would have been built at. Gated by
> `lib/plan/levelResolution.test.ts`.
>
> ⚠️ Both halves are kept because they answer different questions: what the
> runner SAID about themselves, and what the engine ASSESSED. A refusal where
> those disagree is the interesting one.
>
> Why it exists: §111's door sits at 12 km/week and no public data says what
> share of real charity signups fall under it — the literature says what a
> runner *should* have before a marathon block, not what they *do* have, and
> the charity cannot tell us. The refusals themselves are the measurement.
> It is also the honest test of `S111-DENOMINATOR-01`, which added 456
> refusals **on a grid**; this counts how many land on real people.

```json
{ "error": "string" }                                    // bare guard-rail string
{ "error": "string", "reason": "block|warn_unacknowledged", "prep": {…}, "requires_acknowledgment": bool }   // §44 prep-time
{ "error": "string", "reason": "block|warn_unacknowledged", "days": {…}, "requires_acknowledgment": bool }    // §52 days
{ "error": "string", "reason": "base_volume", "base": { "message", "alternatives": string[], "min_base_km", "peak_km", "ratio", "cap" }, "get_running"?: {…}, "budget"?: {…} }   // §111 base-build; `budget` (§116 Am. 14) in place of `get_running` when the runner's weekday limit holds that block flat
{ "error": "string", "reason": "budget_cannot_climb", "budget": { "alternatives": string[], "days_available": number, "max_weekday_mins": number | null } }   // §116 Am. 14: the base build cannot climb inside the stated weekday limit (BASEBUILD-DURATION-01), on `accept_base_build` only; no offer rides it
{ "error": "string", "field": "…", "value": …, "range": {…} }   // §55 input range
```

Triggered by:
- Race fewer than 3 weeks away · Marathon+ fewer than 8 · Half fewer than 4 (§44 prep-time — carries `prep` + alternatives)
- Fewer than 2 training days per week (bare guard-rail string)
- Marathon/ultra days below the per-distance minimum (§52 — carries `days` + alternatives)
- **MARATHON-VOLUME-GATE-01 / §111 (2026-09-18): a marathon/ultra plan whose delivered peak would exceed `MAX_BASE_BUILD_RATIO` (4.0) × the runner's `current_weekly_km`** — the governed replacement for the old hardcoded `current_weekly_km < 20` gate. Thrown as `BaseVolumeError` from `generateRulePlan`, carried as `reason: 'base_volume'` with the base to reach and §44-style alternatives. **The `current_weekly_km < 20` line is gone**; the floor is now on the ramp, not stated volume.
- HM+ distance with longest_recent_run_km < 5 (still a bare guard-rail string in the route's `validate()` — the same ungoverned-number smell as the old volume gate, flagged for a separate Coaching Board sitting, not yet governed)

- **API-WEEKLY-KM-UNBOUNDED-01 (2026-12-18): a declared volume off the wizard's ruler.** `current_weekly_km` must be a stop on `WIZARD_VOLUME_RULER` (0–160, step 5) and `longest_recent_run_km` on its own (0–60, step 1), checked by `volumeOffRuler` before the checkpoint. Answered with the `InputFieldError` body (`error`, `field`, `value`, `range`) and `plan_input_refused { field }`. **Two exemptions, both server-owned measurements:** a `checkpoint: true` request (the server replaces both volumes; route test I7), and a faithful replay whose `volume_observed` survived the server's comparison with the stored plan (route test L5). The wizard cannot produce this refusal; a stale client or a hand-built request can.

**Refused INPUTS are recorded too (GENERATE-500-NO-TRACE-01, 2026-10-16).** A §55 `InputFieldError`
and the route's own "fewer than 2 training days" check both write **`plan_input_refused`**
`{ field, race_distance_km }`: the field's NAME, never its value (an age or a heart rate is the
runner's data). Before this, both answered 422 and left nothing, so a runner refused on an input
looked exactly like one who never tried.

### 500 — Unexpected error

```json
{ "error": "Unexpected error" }
```

**Recorded (GENERATE-500-NO-TRACE-01, 2026-10-16).** The outer catch writes **`plan_generate_failed`**
`{ stage, error_name, message, tier, race_distance_km }` against the verified caller (or null before
auth). `stage` is the last step reached: `auth` · `tier` · `guard` · `input` · `engine` · `respond`.
`message` is the error's **first line**, capped at 200 characters. It used to `console.error` only, so a
crashed generation was indistinguishable from no attempt at all. The runner's response is unchanged.

---

## Behaviour

### Tier-based generation

| Tier | Rule engine | AI enricher | Confidence fields | coach_intro | plan_intro (CA-01) |
|------|-------------|-------------|-------------------|-------------|--------------------|
| free | ✅ always | ✗ | ✗ | ✗ | ✅ first plan only (silent fallback) |
| trial | ✅ always | ✅ (fallback) | ✗ | ✗ | ✗ |
| paid | ✅ always | ✅ (fallback) | ✅ | ✅ | ✗ |

Tier is determined server-side by `getUserTier(userId)`. The client never sends a tier claim.

### Max HR plausibility (GEN-FIX-05, 2026-08-06)

`GeneratorInput` gains an optional `max_hr_source?: 'observed'`, set by the wizard when it reads
max HR directly from HealthKit. Best-effort provenance: a value inherited from `user_settings` has
no recorded source and stays unmarked.

Per CoachingPrinciples §50 the engine no longer treats a supplied `max_hr` as ground truth:

| Condition | `meta.hr_zone_method` | Behaviour |
|---|---|---|
| Deviates from Tanaka by > `MAX_HR_PLAUSIBILITY_DEVIATION_PCT` (15%) | `age_estimate_implausible_input` | **Falls back to the Tanaka estimate.** Note names the supplied value, the estimate, and the Profile override. Source-independent |
| `max_hr_source: 'observed'`, within tolerance | `observed_max` | Value used; note always surfaced — a device's highest *recorded* rate is a floor, not a maximum |
| Otherwise | unchanged (`karvonen`, etc.) | unchanged |

`INV-PLAN-HR-ASSUMPTIONS-SURFACED` no longer exempts `karvonen` wholesale — only a `karvonen`
derived from an unmarked, plausible max is silent. §55's `[120, 220]` range check is unchanged;
this is a separate gate for values that are physiologically possible but wrong for this runner.

### Enricher fallback
If the AI enricher fails (timeout, invalid JSON, schema violation), the rule-engine plan is
returned unchanged. **No error surfaces to the user and generation always succeeds** — ADR-006's
silent fallback is unchanged.

**Changed by ENRICH-PARTIAL-02 (2026-10-02): the revert is a LADDER, narrowest first.**
A post-enrich violation no longer discards more copy than it has to:

| Rung | When | What survives |
|---|---|---|
| **session** | every violation names a `week` AND a `day` the plan contains | that session's copy reverts; **its siblings and the week's own label/theme stay enriched** |
| **week** | violations are week-attributable but not session-attributable | `ENRICH-PARTIAL-01`'s behaviour, unchanged |
| **full** | anything plan-level, or a narrower rung that did not clear the violations | `composedRule`, as before |

**Every rung is re-validated, never assumed** — the rule `ENRICH-PARTIAL-01` already set.

**Owner since ENRICH-RESTORE-REPAIR-01 (2026-10-28):** the ladder lives in `lib/plan/enrichRepair.ts →
`repairEnrichedCopy(enriched, composedRule, baseline, input)`, returning `outcome` (`clean` / `partial_revert_session` /
`partial_revert` / `full_revert`) with the introduced violations and the reverted sessions/weeks. The route maps it to
the same `meta.enrichment` states and `ops_events` fields as before; **no response or stored-shape change.**
`scripts/reenrich-plans.ts` calls the same owner, which it previously did not.

**Moved by `ENGINE-ENRICH-ENTRY-01` (2026-11-30): the whole chain is behind L6's door, and the
route's shape changed — no behaviour did.** `lib/ai/enrichEntry.ts` →
`enrichPlanForRunner({ rulePlan, composedRule, composeViolations, input, tier, userId, displayUnits, gapClass })`
owns baseline → `enrich()` → the §57 foundation re-attach → the `meta.enrichment`
stamp → the repair ladder above → `plan_rule_invalid` / `plan_enrich_failed`. It returns the final
plan. Every `ops_events` field, every `meta.enrichment` state and every response frame is unchanged.

✅ **THIS ROUTE NOW IMPORTS NO ENGINE MODULE DIRECTLY — it reaches the engine only through
`@/lib/engine`, the declared API** (`ENGINE-DB-REACH-WEEKLYLOAD-OUT`, 2026-12-04). That is
ADR-027 B7's stated exit condition, met for the engine's flagship caller, and
`engineContract.test.ts` holds it as a **boundary arm** rather than a count: a deep engine
import returning to this file fails the build.

📐 **The ladder was 18 → 8 → 4 → 3 → 2 → 1 → 0**, across `ENGINE-ENTRY-01`,
`ENGINE-ENRICH-ENTRY-01`, `ENGINE-AI-LAYER-01`, `ADR027-B7-ENGINE-INDEX`,
`ENGINE-TIER-GATE-PLACEMENT-01` and this one. 🔑 **The last three steps changed nothing in
this route.** Each time, a module that was never engine stopped living inside the engine: L6's
door to `lib/ai/`, tier policy to `lib/featureAccess.ts`, the activity-log read to
`lib/supabase/fetchWeeklyLoad.ts`. **The route did not get cleaner; the engine did** — it still
needs the paywall and it still needs the week's load, and both are asserted in the POSITIVE form
so a departure cannot quietly become an absence. ⚠️ **This paragraph has been stale three
times** (it read "four", then "two", then "one", each true when written and each outlived by the
next brick the same week), which is why the gate now reads a boundary rather than a number.
**Found each time by `audit-docs.sh`'s contracts arm, the category this repo records as the one
nobody checks by hand.**

🔑 **The seam: what to enrich is L6's; how to deliver it is HTTP's.** The route keeps the three
things that are properties of the **response**, not of the plan:

| Stays in the route | Why |
|---|---|
| `waitUntil(enrichWork)` and the outer `try`/`catch` | the platform hold, and the never-rejects guarantee it needs. The entry MAY reject — `validatePlan` and the revert helpers are synchronous — and the fallback (`composedRule` stamped `fetch_failed`) is a decision about what to SEND |
| the `rule_plan` / `final_plan` NDJSON frames | two-phase delivery is ADR-006's response shape |
| the `ENRICH-SERVER-SAVE-01` backstop write | persistence is ARCH-ENG-016's: since 2026-12-06 (`BROWSER-PLAN-WRITES-01`) it saves through `savePlanForUser`, and `planWriterReach.test.ts` declares no non-owner writer |

⚠️ **`generateFreeIntro`, `shouldServerPersist` and `statusForReason` are re-exported from the
entry, not consolidated into it** — they remain the caller's by § *What this contract does NOT
cover*. The route has one enrichment import; three of its four symbols are pass-throughs.

🔻 **`scripts/reenrich-plans.ts` is NOT a caller of the entry.** It writes the same
enrich → baseline → repair sequence out by hand against `validateSavedPlan` rather than
`composeViolations`, with no foundation re-attach and no ops events. **Two chains is the honest
count**, which is why `enrichRepair.test.ts` keeps both files in one population.

🔴 **THE FINAL PLAN'S `meta` IS A MERGE, NOT AN INHERITANCE (`ENRICH-META-RUNWAY-LOST-01`,
2026-11-30).** `enrich()` mutates `plan.meta` in place and returns the same object, so the enriched
plan **is** `rulePlan` and a spread copies `meta` by reference. Before the fix the final plan
carried `rulePlan.meta`, so **every field `composePlanWithFoundation` had put on its own fresh meta
was absent from the plan the runner receives** — measured over 3,406 rows, that is
`uncovered_runway_weeks` (2,268) and `uncovered_runway_note` (2,046), compose's only two additions
and the only keys it touches. The runway declaration rendered off the `rule_plan` frame and
**vanished** when `final_plan` landed, and the persisted plan lost it. The entry now returns
`meta: { ...composedRule.meta, ...result.plan.meta }` **in both branches** — the no-foundation-weeks
branch is the majority of affected runners. ⚠️ Order is immaterial today (the two deltas are
disjoint, measured); it is written this way for the unmeasured case where enrich writes a key
compose also sets.

🔴 **A LATENT MIS-ATTRIBUTION, FOUND BY THE ENTRY'S FIRST BEHAVIOURAL TEST AND NOT FIXED HERE.** The
§57 re-attach runs inside the `try` whose comment scopes it to `enrich()` alone, so a composition
failure is recorded as `plan_enrich_failed { reason: 'fetch_failed' }` — attributed to the model,
which is `ENRICH-ATTRIB-01`'s rule from the other side. No live firing (the field it reads is always
populated). Filed as `ENRICH-REATTACH-MISATTRIB-01`; narrowing that catch changes what a live ops
event means and is its own change.

**Added by `WEEK-THEME-TOKEN-ENRICH-01` (2026-10-10): a FIELD-level refusal at the MERGE, before the ladder exists.**

The ladder above reacts to a post-enrich **violation**. This is earlier and narrower: at merge time, a model-authored `week.label` or `week.theme` containing a `{{placeholder}}` is **refused outright** and that one field keeps rule-engine copy. The rest of the week — the other field, and every session — stays enriched.

| | |
|---|---|
| **Why at the merge** | the enricher's own prompt forbids placeholders in week copy *in as many words*, and a rule stated only in a prompt has no enforcement. Measured before the fix: **49 placeholders in `week.theme` across 11 of 34 live plans** |
| **Why both fields** | `week.theme` renders through `renderPlanProse`, which strips an orphan, so its failure is a gapped sentence. **`week.label` renders RAW at four `PlanCalendar` sites**, so a token there is a literal `{{session_zone}}` on the Plan screen. Production had **0** label tokens — luck, not a guarantee |
| **Attribution** | `plan_enrich_week_copy_rejected` in `ops_events`, read back by `/api/ops/enrich-health` as a **boundary** counter. ADR-006 keeps the fallback silent to the runner; `ENRICH-ATTRIB-01` requires it to be visible to us |
| **Not a violation** | it never reaches `validatePlan`, so it does not consume a rung and cannot escalate to a week- or full-plan revert |
| **Predicate** | `firstPlaceholder` (`lib/plan/renderGuidance.ts`) — the single owner, and deliberately **broader** than a well-formed `{{word}}`, because a malformed brace is the case that reaches a runner |

🔴 **A reverted session is stamped `Session.enrichment_reverted`, and that field is
load-bearing for PROVENANCE, not bookkeeping.** `sessionNotesAreAiAuthored` is the single owner
of *"did a model write this?"*, and `AI-PROVENANCE-01` holds the error asymmetric: crediting a
model for engine copy is a **false claim**, failing to credit it is modesty. A week-level flag
cannot express *"four of these five sessions are Kit's"*, so without the session flag this rung
would put the AIMark over the engine's words. ⚠️ **It is in `SessionSchema` too** — a field absent
from the Zod schema is stripped on save, so it would read correctly in memory and be gone by the
time a screen asked. The enricher cannot set it: `EnrichedWeekSchema` is
`WeekSchema.pick({ label, theme, n })` plus a partial-record of sessions exposing `coach_notes`,
so `enrichment_reverted` is not reachable from it. ⚠️ **This sentence used to read "exposes only
`label` and `coach_notes`", which omitted `theme` and `n`** — the conclusion was right and the
enumeration was not, and the same wrong enumeration sat in `schema.ts`'s own comment. Corrected
2026-10-10 while checking the contract against the schema for `WEEK-THEME-TOKEN-ENRICH-01`;
`theme` being settable is precisely what that item was about.

**`ops_events` detail gains `outcome: 'partial_revert_session'` and `reverted_sessions`**, because
a session revert and a week revert otherwise log identically and the narrowing would be invisible
in production.

**Changed by ENRICH-PARSE-RETRY-01 (2026-10-02): a parse failure gets ONE retry.**

If the model's reply does not parse, the same call is made once more. ⚠️ **Only `parse_error` is
retried** — never `api_error`, `fetch_failed` or a rate limit, because those belong to
`callAnthropic` and doubling spend on a 429 is how a retry becomes an incident. Exactly one extra
call; the happy path makes none.

- A recovered retry records **`plan_enrich_retry_recovered`** in `ops_events`, so *"needed a
  retry"* stays measurable instead of looking like a clean success.
- Both attempts record their own `ai_call` row, so the spend is visible in `/api/ops/ai-spend`.
- If both fail, `reason` is still `parse_error` and `detail` carries `retried: true`.
- ⚠️ **A failed second attempt does NOT become `fetch_failed`.** The first call succeeded, so the
  honest reason is the parse; reporting a transport failure would send the next reader to the
  network.

🔴 **Why a retry with the cause unknown:** four hypotheses are dead (markdown fence — stripped
before the parse; token truncation — measured at a worst case of 51% of budget across 22 real
stored plans; label classification; a deterministic schema problem), and **both failed bodies
parsed on a later attempt with no change to the parser.** A retry is correct either way: transient
means the runner is recovered, deterministic means it fails twice and the diagnostics capture it.

**Changed by GEN-FIX-02 (2026-08-06):** the failure is no longer silent to *us*.

- `enrich()` now returns `{ plan, outcome }`. `outcome` is `{ status: 'applied' }` or
  `{ status: 'failed', reason, detail? }` with `reason` ∈ `no_api_key` | `api_error` |
  `fetch_failed` | `parse_error` | `schema_invalid`. It still never throws; the route keeps a
  backstop `catch` regardless.
- On failure the route writes a `plan_enrich_failed` row to `ops_events` (see
  `docs/contracts/api/ops-events.md`), awaited so it is durable before the stream closes.
- Every response now carries **`meta.enrichment`**, so a saved plan self-describes.
  ⚠️ **THIS SENTENCE WAS FALSE FOR DELAYED-START PLANS FROM 2026-09-15 TO 2026-10-15**
  (`FOUNDATION-META-ALIAS-01`) — the stamp was written to an object the route did not return,
  so the field was absent on 76.6% of a uniform 6-52 week sweep. It is the declared denominator
  of the `enrich-health` metric, which is the same damage `BASEBUILD-ENRICH-VISIBILITY-01`
  recorded five days earlier by a different mechanism. The **final** saved plan was never
  affected (`finalPlan.meta.enrichment` is stamped directly); it was the streamed `rule_plan`
  frame and every free response that lost it:

  | Value | Meaning |
  |---|---|
  | `applied` | Enricher ran and its output was merged |
  | `skipped` | Free tier; never enriched by design |
  | `pending` | Stamped on the streamed `rule_plan` before enrichment resolves. **Expected transiently** since ENRICH-SAVE-01: the runner saves deliberately before the ~30 s enricher finishes and the enriched copy is written over it after. A defect only if it **persists** — see *Save-then-enrich* below |
  | `failed_no_api_key` | `ANTHROPIC_API_KEY` absent from the environment — deploy config |
  | `failed_api_error` | Anthropic returned a non-2xx, or transport threw — upstream |
  | `failed_unparseable` | Response was not JSON, or failed `EnrichedPlanSchema` — the model |
  | `applied_partial` | **ENRICH-PARTIAL-01 (2026-09-04).** Enrichment applied, then specific WEEKS were reverted to rule copy because their copy introduced a violation. The athlete has AI voice on every other week. `ops_events.detail.reverted_weeks` names which |
  | `failed_invalid_copy` | Enrichment introduced **new** invariant violations that could NOT be repaired by reverting individual weeks — a plan-level or meta violation, or one that survived the per-week revert. The whole plan falls back to rule copy — our prompt |
  | `failed` | **LEGACY.** Written before 2026-09-03; never written by current code. Retained so historical rows parse |
  | *absent* | Plan generated before GEN-FIX-02 shipped |

  Every `failed_*` value means the same thing to the **user** (they hold rule-engine output, silently
  — ADR-006 unchanged); they differ only in who has to fix it. The bare `failed` was widened on
  2026-09-03 after it proved undiagnosable: two trial plans read `failed` and the string could not
  distinguish an unreachable API from unparseable model output from a plan we discarded ourselves.
  It was the third of those. See **Enrichment attribution** below.

  This does not breach ADR-006: the field is metadata, is never rendered, and carries no error
  state to the user. It exists so "did the paid layer actually run?" is a query rather than
  forensics — the question that took five days to answer for the first organic user
  (`docs/incidents/2026-08-06-plan-defects/analysis.md`, N1).

### Save-then-enrich (ENRICH-SAVE-01, 2026-09-03)

The rule plan is ready in ~10 ms. The enricher takes **28–35 s** (measured, Haiku,
12-week plan). The client therefore does **not** wait for it:

1. `rule_plan` arrives → preview is reachable immediately.
2. Runner taps **Use this plan** → the plan is saved as-is and they move on. No wait.
3. `final_plan` arrives ~30 s later → written over the saved plan as a follow-up.

Ordering is owned by `lib/ui/enrichSaveCoordinator.ts`. The case that matters is
enrichment landing **during** the first save: it must be held until that save
completes, or the save lands second and overwrites it.

**Step 3 is no longer the client's alone — ENRICH-SERVER-SAVE-01 (2026-09-04).**
The follow-up write used to be owned entirely by the client, which meant the design
told the runner *not to wait* and then silently cost them the voice layer when they
didn't: tap **Use this plan**, lock the phone, and `meta.enrichment` stays `pending`
for ever. Observed on a real trial plan — saved 5 s after generation, never written
again. Nothing on the server persisted anything; the route only ever READ the table.

The enrich→persist chain runs **outside the stream body**, registered with
`waitUntil` (`@vercel/functions`) so it outlives the response. It was first built
*inside* `ReadableStream.start()`, after the 28–35 s await — the one place it must
not be, since a runner locking their phone is exactly the case the backstop exists
for, and a disconnected client can take the stream down before the write lands.
The same pattern is used in `app/api/health/ingest/route.ts`. One promise, two
consumers: the platform holds the function open for it, and the stream awaits the
same promise to serve a client still listening. The chain cannot reject (wrapped),
and the `waitUntil` call itself is guarded — outside a platform request context it
degrades to the old stream-lifetime behaviour rather than failing generation.

The write is guarded by
`shouldServerPersist` (`lib/plan/enrichServerSave.ts`) so it can only ever overwrite
the plan it just produced:

| Condition | Behaviour |
|---|---|
| No row for this user | **skip** — generation alone never creates one, so a runner who never tapped "Use this plan" is untouched |
| Row's `meta.generated_at` ≠ this generation's | **skip** — the runner kept an older plan, or generated twice and saved the first |
| Either timestamp missing or not a string | **skip** — an unstamped row is a legacy plan; guessing is the harm this guard exists to prevent |
| Row already has a resolved `enrichment` | **skip** — the client's follow-up write got there first |
| Otherwise | **write through `savePlanForUser`** (validate, compare-and-set against the row just read, observe-only; clear cached weekly notes; re-anchor a charity grant), and record `plan_enrich_server_saved` |

The client keeps its own follow-up write as the fast path, so nothing about the UX
changes. The race degrades correctly in both directions: tap *before* enrichment
resolves and the server write lands; tap *after* and there is no row at write time,
so the server skips and the client — still open — writes it.

A failure here never breaks generation (ADR-006): the runner already holds a
complete plan and the enriched copy is a nicety. Recorded as
`plan_enrich_server_save_failed`, never thrown. Since 2026-12-18 a failure in the
writer's follow-up (the weekly-notes clear) after the row has landed no longer throws
(SAVEPLAN-PARTIAL-THROW-01): it is retried once and recorded as
`plan_save_followup_failed`, so this event now means the plan row did not land. The SUCCESS event is recorded too,
deliberately — it is the only evidence the backstop caught someone who closed the
app, and a backstop nobody can see firing is one nobody trusts.

**What this replaced.** `handleUsePlan` used to block up to **15 s** waiting for the
stream so the enriched plan was the one saved. Against a 28–35 s job that deadline
expired routinely, and the code then saved the bare rule plan — so a trial runner
who tapped promptly silently received an unenriched plan. Harmless while enrichment
always failed (the fallback was the same object); ENRICH-ATTRIB-01 made enrichment
work and turned it into real data loss. Never re-introduce a blocking wait here:
ADR-006 already guarantees the rule plan is complete on its own.

**Consequence for `meta.enrichment`.** A saved plan reads `pending` for ~30 s by
design. Persistent `pending` means the follow-up write never landed:

```sql
select id, created_at, plan_json->'meta'->>'enrichment' as enrichment
from plans
where plan_json->'meta'->>'enrichment' = 'pending'
  and created_at < now() - interval '10 minutes';
```

### Enrichment attribution (ENRICH-ATTRIB-01, 2026-09-03)

The post-enrichment re-validation (PV2-A) reverts the enricher's output when it introduces an
error-severity invariant violation. **"Introduces" is measured against a baseline, not against zero.**

```
baseline  = error-severity violations of the RULE plan, before enrich() runs
introduced = error-severity violations of the ENRICHED plan  minus  baseline
```

A violation is keyed by **code + week + day**, not code alone — the same invariant firing on a
different week is genuinely new and must still revert. Logic lives in `lib/plan/enrichAttribution.ts`
so it is unit-testable without a stream handler (`enrichAttribution.test.ts`).

**Why the baseline is required.** `generateRulePlan` validates its own output, but in production it
only `console.error`s and returns the plan (never break the user); it throws only in dev/test. So the
rule plan reaching the enricher **may already be invalid**, and comparing against zero charges the
engine's violations to the AI. That is not a theoretical risk — it was a 100% failure rate:

> **2026-09-02.** Two trial plans, both stamped `enrichment: "failed"`. Enrichment had in fact
> succeeded — the call returned, parsed, and passed `EnrichedPlanSchema`. The engine's race-week
> branch skipped the `max_weekday_mins` life-first cap, producing a 35-minute weekday shakeout
> against a stated 30-minute limit. The zero-baseline check read that as the enricher's doing and
> discarded the enriched plan. Every trial user who set a weekday time limit was silently downgraded
> to a free-tier plan. Fixed in the same change (`lib/plan/ruleEngine.ts` → `applyWeekdayMinsCap`).

**The structural asymmetry that makes this a bug rather than a judgement call:** `EnrichedWeekSchema`
exposes `label`, `theme` and `coach_notes` and nothing else. No numeric on any session is reachable
from AI output, so a duration or volume violation on an enriched plan is *never* the enricher's doing.
If a future schema change gives the enricher reach over numerics, revisit this.

A rule plan that arrives already invalid now writes its own `plan_rule_invalid` ops row — a separate
and more serious signal than a failed enrichment.

**ADR027-B0-PROD-FINDINGS (2026-11-21): every returned plan also writes ONE `plan_findings` row**,
clean or not, after the response. It is the ADR-027 verifier wired as observe-only: `validateSavedPlan`
over the plan the runner received (free JSON, the paid stream's FINAL plan, a base-build plan, a
checkpoint plan), with `{ codes, errors, warns, kind, engine_version?, race_distance_km }`. Handed to
`waitUntil` and chained off `enrichWork` on the stream, so neither the response nor the `final_plan`
frame waits on it. **No request or response shape changed.** A refusal returns no plan and writes no
row. Event contract: `ops-events.md`.

### Runner facts (ADR027-B2B-PROFILE part 1, 2026-11-21)

Before the engine runs, the route reads the runner's stored facts with `fetchRunnerFacts`
(`lib/supabase/fetchRunnerFacts.ts`, service role): `user_settings` (birth year, date of birth, resting/max HR and
its source, timezone) and 28-day aggregates of the run log, health samples, completions and analyses. They are handed
to `runEngine` as `facts`, and `as_of` is resolved in the runner's timezone (ARCH-ENG-019).

- **Carried, not prescribed from.** No planner reads the profile's settings or observed blocks until B4
  (`STARTVOL-OBSERVED-01`), so the plan is identical with or without them. Route arm K3 proves it, and fails if the
  engine starts prescribing from stored heart rate.
- **A failed or stalled read never blocks a plan.** The read is raced against `RUNNER_FACTS_TIMEOUT_MS` (2,500 ms,
  `lib/supabase/fetchRunnerFacts.ts`). On an error or a timeout the route records `runner_facts_unavailable`
  (message only, truncated) and builds from the request alone, exactly as before. Route arms K2 and K4.
- One clock: the instant the facts are read at is passed to `runEngine` as `clock`, so the observed windows and the
  profile's `as_of` describe the same moment.
- Request and response shapes are unchanged.

### Plan start
The route computes the **next Monday** from the current date (local-time arithmetic, avoiding UTC
midnight drift) and passes it to the engine. The client does not send a plan start date.

**Changed by GEN-FIX-03 (2026-08-06) — `meta.plan_start` is now a derived output, not the route's
input.** Per CoachingPrinciples §76 the plan is laid out **backwards from race week**: the route's
next-Monday value is the *earliest* the plan could begin, and `calcPlanLength()` anchors the final
week on `race_date` and returns the actual start.

- When more weeks are available than the distance's ideal length, the surplus **delays the start**.
  It is never dropped off the end. Previously `min(available, ideal)` weeks were laid forward from
  the start, so **every plan finished before race day** — 3 to 24 days early across all tested
  personas (analysis F2).
- `meta.plan_start` may therefore be later than the next Monday. The gap between today and
  `plan_start` is already consumed by the foundation block (`classifyGap` /
  `generateFoundationBlock` in `GeneratePlanScreen`), which existed for exactly this case.
- When available weeks are fewer than ideal, the plan starts as early as it can; race week is
  still last.

The race session is placed on the **actual weekday of `race_date`** (§77), and deliberately ignores
`days_cannot_train` — the race is an external fixed event, not a training session. All other
race-week sessions respect blocked days and must fall *before* the race.

Enforced by `INV-PLAN-COVERS-RACE-DATE` and `INV-PLAN-RACE-ON-RACE-DAY` (both error severity).

### Guard rails
Guard rails are checked **before** generation. Invalid inputs never reach the rule engine.

### Primary metric
Determined by rule engine:
- `beginner` → `duration`
- `race_distance_km >= 50` → `duration`
- otherwise → `distance`

### Athlete name (PROFILE-NAME-01, 2026-09-17)
`athlete_name` is resolved **server-side** from the caller's own
`user_settings.first_name` and overwrites whatever the request body carried. It is
the one `GeneratorInput` field that is not a coaching input: nothing it touches
changes what the engine prescribes. Its only consumers are the enrichment prompt
(`lib/ai/enrich.ts`), the free-plan intro (`lib/ai/freeIntro.ts`) and the
`plan.meta.athlete` stamp.

The wizard never collected it, so every plan the engine has ever built addressed
the runner as "Athlete". Reading it at the auth boundary (ADR-003) rather than
adding a wizard step means the server decides who the runner is, the field cannot
be spoofed by a client, and an existing account gets its name on its next plan
with no extra input.

**Never blocks generation.** No bearer token, no settings row, an unset column or
a failed read all resolve to absent, which is exactly the behaviour every plan
had before this existed.

---

## Generation modules

🔴 **THE ROUTE IS NO LONGER THE ORCHESTRATOR (`ENGINE-ENTRY-01`, 2026-10-15).** It imported
**eighteen** engine modules and sequenced them itself; it now imports **eight** (the eighth is the checkpoint's activity-log read, `fetchWeeklyLoad`, 2026-10-24), and the whole
synchronous path — `planStart`, the §118 accept-base-build branch, `generateRulePlan`, the four
designed refusals with their telemetry payloads, the §116/§118 offers, and
`composePlanWithFoundation` — lives behind **`lib/plan/engine.ts → runEngine()`**.

⚠️ **NO REQUEST OR RESPONSE SHAPE CHANGED.** Every status code, JSON key and ops-event payload
documented on this page is unchanged, and `verify:parity` came back IDENTICAL over 6,102 cases.
What changed is where the sequencing lives. The route still owns, by doctrine: auth and tier
(ADR-003), the commercial distance gate (403, `canGenerateDistance`), the AI layer (ADR-006 —
`enrich` and `freeIntro`), persistence, and **every** `recordOpsEvent` call.

🔑 **A DESIGNED REFUSAL NOW CROSSES THAT SEAM AS A VALUE, NOT A THROW.** `runEngine` returns
`{ kind: 'refusal', status: 422, body, telemetry }`; the route records the telemetry and returns
the body. A GENUINE fault still throws and still reaches this route's own 500. The engine computes
the telemetry payload (it owns `derivedLevelsFor`, `effectiveStartKm`, `assessOnRamp`) and the
route writes it, which is what keeps `lib/plan/*` free of the service-role client.

⚠️ **AND IT MADE THE REFUSAL MAPPING TESTABLE FOR THE FIRST TIME.** Four test files used to
gate this route by GREPPING ITS SOURCE — two of them said in as many words that *"the refusal path
needs auth, a request and a Supabase write, so there is no unit-testable seam."* `runEngine` is a
function of its arguments, so those arms now assert the 422 body, the telemetry contents and the
accept-base-build outcome directly. `engineOutcomeHandled.test.ts` holds the composition: every
`EngineOutcome` kind must have a route branch, with the population parsed from the union itself.

✅ **AND SINCE `ROUTE-E2E-GENERATE-01` (2026-10-15) THIS PAGE IS EXERCISED, NOT ONLY ASSERTED.**
`lib/api/generatePlanRoute.test.ts` executes the handler — 17 arms covering **401** (and that auth
outranks a malformed body), **400** on invalid JSON before the engine is reached, the **403** paywall
*and* its ops row, a **422** designed refusal *with* the `plan_refused_by_design` write that only the
route performs, the **free 200** (CA-01's `plan_intro` and GEN-FIX-02's `enrichment: 'skipped'` on the
plan the route actually returns), the **base-build 200** as JSON rather than a stream, and the
**NDJSON stream** read through `readPlanStream`, including the mid-stream save that
`ENRICH-SERVER-SAVE-01`'s backstop must overwrite. One faked `createClient` stands in for the
database; `getUserTier` → `resolveTier`, `getUserDisplayPrefs`, `guardAiRequest`, `validate()`,
`canGenerateDistance`, `runEngine`, `recordOpsEvent`, the stream and the `waitUntil` chain all run.

🔴 **IT ALSO PINS AN ORDER THIS PAGE DOES NOT STATE AND SHOULD:** the route-local `validate()` runs
**before** `canGenerateDistance`, so a request with `days_available < 2` for a PAID distance on free
tier is answered **422 on days**, never **403 on price**. Both refuse, so the flip has no visible
symptom — but the 403 writes `plan_distance_gate_blocked`, the only measurement of who the paywall
turns away, so a reordering would quietly count input mistakes as commercial demand.

⚠️ **WHAT THAT SUITE STILL DOES NOT COVER**, so nobody reads it as more than it is: there is no
Postgres (the double speaks PostgREST's shapes, not RLS, constraints or triggers), no platform
`waitUntil` (the guarded degraded path is what runs under vitest), **the 500 branch only via an I/O fault**
(arm H1 makes a table read throw; no honest input makes the engine itself throw),
and no rate limiting (the fake's `rpc` returns `true` and `checkAiRateLimit` fails OPEN by design —
the 429 belongs to `lib/ai/guardAiRequest.test.ts`).

| Module | Responsibility |
|--------|---------------|
| **`@/lib/engine`** | **`ADR027-B7-ENGINE-INDEX` (2026-12-03) — the engine's declared API, and how this route now reaches it.** `runEngine`, `evaluateCheckpoint`, `isBaseBuildPlan` and `type RunnerFacts` arrive through the index rather than from files inside the engine, so ADR-027 step 3's move to `packages/engine` is a rename this route does not notice. ⚠️ **Server only**: the index is a barrel over the whole engine and is named in `BUNDLE-BOUNDARY-01`'s `BANNED` |
| **`lib/plan/engine.ts`** | **`ENGINE-ENTRY-01` — the engine's single entry point**, now reached THROUGH the index above rather than imported directly. `runEngine()` is the whole synchronous path and the only engine door this route opens for generation. Returns a discriminated union; re-exports `validatePlan` so the enrichment chain re-validates through the same door. Documents what it deliberately does NOT take, and why |
| `lib/plan/ruleEngine.ts` | Deterministic plan structure — distances, HR, zones, sessions. **Called by `engine.ts`, no longer by this route** |
| `lib/ai/enrich.ts` | AI coaching voice — labels, themes, coach notes, confidence (trial/paid) |
| `lib/ai/freeIntro.ts` | CA-01 — one-line free first-plan `meta.plan_intro` (Haiku, silent fallback) |
| `lib/plan/engine.ts` | Orchestrator — calls the rule engine then the enricher. ⚠️ **This row named a path reading lib/plan/generate.ts until 2026-11-08 and that file does not exist** (named without backticks: a backticked dead path in a correction note is itself a dead reference — the third time in one session, and `BACKLOG-PREMISE-VERIFY-01` had already recorded it) — found by `backlog:verify`'s new contract-reference arm on its first run. A contract naming a module that is gone reads as authoritative and is fiction. |
| `lib/trial.ts` | Auth boundary — `getUserTier()` |
| `lib/plan/foundationBlock.ts` | Foundation Block generator — pre-plan prep weeks. Pure; never called directly by this route. ⚠️ **TWO callers, not one** (corrected 2026-10-03): `foundationCompose.ts` **and** `baseBuildOnRamp.ts` (`generateBaseBuildPlan`, the §118 base-build path, `curve: 'ramp'`). This line said "called by `foundationCompose.ts`" and the second caller was missed when §122 widened the signature — found by the sweep, 26,158 violations. |
| `lib/plan/foundationCompose.ts` | ADR-020 Option A — the single owner of `plan.weeks` mutation post-generation. `composePlanWithFoundation()` classifies the gap, calls `foundationBlock.ts` when appropriate, and re-validates unfiltered. Called by this route AND `POST /api/generate-plan/foundation` |

---

## Plan schema — foundation weeks

**ADR-020 Option A (2026-09-03) — construction moved server-side.** The `Plan.weeks` array may include foundation-phase weeks with `phase: 'foundation'` and `n ≤ 0`. These are now **constructed and validated by this route** (via `composePlanWithFoundation`, `lib/plan/foundationCompose.ts`) before the plan ever reaches the client — not prepended client-side after the fact, as they were before this date. `validatePlan()` sees every week, including foundation ones, in the live path.

- **`'auto'` gap band (7-28 days):** the server adds the block itself; `plan.weeks` already contains it on the initial response.
- **`'choice'` gap band (>28 days):** the server does **not** add a block on the initial response — `meta.foundation_gap_class` is `'choice'` and `plan.weeks` has none. The decision belongs to the runner: the client shows the modal, and on "Add Foundation Block" calls `POST /api/generate-plan/foundation` (`docs/contracts/api/generate-plan-foundation.md`), which composes onto the *existing* plan without re-running the rule engine or AI enrichment.

When a plan with foundation weeks is saved via `savePlanForUser`, they persist in the DB as part of `plan_json`, exactly as before.

Foundation week invariants: `INV-PLAN-FOUNDATION-BLOCK` (see `docs/canonical/plan-invariants.md`). `INV-PLAN-SINGLE-CONSTRUCTION` (architectural, not a per-plan check) names `composePlanWithFoundation` as the sole permitted mutator of `plan.weeks` after generation.

`lib/plan/schema.ts`'s `WeekSchema.n` was relaxed from `.positive()` to a plain integer (CB-2 item 4) — the old constraint declared every foundation week schema-invalid, unenforced only because `PlanSchema` is parsed nowhere in the codebase (still true; only `EnrichedPlanSchema` is ever `.parse`d). `PlanMetaSchema` gained `foundation_gap_class` for the same reason: internal correctness, not new runtime enforcement.

## The Anthropic call — OPS-AI-OWNER-01 (2026-09-20)

This route no longer calls Anthropic directly. It goes through
**`lib/ai/callAnthropic.ts`**, the single owner, as surface **`enrich-plan / free-intro`**.

- **Behaviour is unchanged.** Same URL, same headers, same body, same silent
  fallback (ADR-006 — the deterministic path always succeeds, AI is enrichment).
- **Every call is now recorded**: `ai_call` with real token counts and an
  estimated cost, or `ai_call_failed` with the reason, status and a truncated
  body. Read them at `GET /api/ops/ai-spend`.
- **A 2xx whose body is not JSON is now a failure**, not an empty answer. This
  route previously could not tell those apart.
- `noRawAnthropicCalls.test.ts` fails the build if this file names
  `api.anthropic.com` again. Full contract: `docs/contracts/api/ops-ai-spend.md`.

## §116 — the `onramp` field: REMOVED 2026-10-24; the staged race plan replaces it

🔴 **The `onramp` object documented here from 2026-09-20 is gone.** Nothing ever rendered it, and its presence
suppressed `get_running`, so switching `ENABLE_BASE_BUILD_ONRAMP` on would have left a refused runner with the message
alone. Clients never read it; **a `base_volume` 422 now carries `base` and (where §118 applies) `get_running` only.**

**On by default since 2026-10-25** (`ENABLE_BASE_BUILD_ONRAMP=0` switches it off), a §111 refusal the engine can stage is **not a 422**: the route
returns **200 `{ plan }`** with `plan_kind: 'base_build'` and `meta.staged_race`
(`race_name`, `race_date`, `race_distance_km`, `door_km`, `checkpoint_week`, `race_weeks`, `reaches_door`), and records
`plan_staged_for_race`. The staged plan contains no race-block week (`INV-PLAN-STAGED-NO-RACE-BLOCK`); the race plan is
generated at the checkpoint (`checkpoint: true`, above) on observed volume. Since Phase D a §113 refusal below 6 km/week is staged too (`stagingDoorKm`, the one decision `runEngine` and the
envelope share): a walk-run start with the race on the plan.

## Display units — read once, used by all three AI calls (UNITS-PROSE-01, 2026-09-23)

The route reads the runner's `preferred_units` **once**, near the top, into `displayUnits`, and
hands it to every AI surface it invokes: the §118 get-running offer copy, `generateFreeIntro()`
and `enrich()`.

- ⚠️ **No request or response shape changed.** This is what the route TELLS the model, not what it
  returns. Clients need no change.
- 🔴 **Before this, the §118 block read prefs on its own and the two enrichers were never told at
  all** — so a miles runner's plan was enriched from a prompt written in kilometres. ADR-015's
  amendment makes the AI layer a display surface: a number handed to the model becomes user-facing
  the moment the model repeats it.
- ⚠️ **`enrich()` and `generateFreeIntro()` take `units` as a REQUIRED argument**, not one
  defaulting to `'km'`. The dangerous default is km, and the first cut of this shipped with
  `enrich()` accepting `units` and never passing it to `buildUserMessage` — inert, and invisible
  until the compiler was made to ask every call site.
- A failed prefs read falls back to `km` rather than blocking generation.

## Execution ceiling

`export const maxDuration = 300` — this route can reach the model, so it states its own ceiling
rather than inheriting a platform default that has changed twice. The reasoning, the measured
durations and the client-side `AbortSignal` timeout are owned by
**`docs/contracts/api/ai-route-duration.md`** and are referenced, never restated here: fourteen
copies of one number is how the number drifts (`OPS-FN-DURATION-01`, 2026-11-08).
