// FREE — infrastructure
// Canonical plan schema (Zod). Single source of runtime validation for plan JSON.
// Shared by the rule engine (R23), enricher (R23), reshaper (R20), and multi-race (R24).
//
// TypeScript types are inferred from these schemas — do not duplicate interfaces here.
// `types/plan.ts` is the TypeScript authority; this file adds runtime validation on top.

import { z } from 'zod'

// ─── Session ──────────────────────────────────────────────────────────────────

export const SessionTypeSchema = z.enum([
  'run', 'easy', 'long', 'quality', 'tempo', 'intervals',
  'hard', 'race', 'recovery', 'strength', 'cross-train', 'rest',
])

export const SessionSchema = z.object({
  // ENRICH-PARTIAL-02 — MUST be in this schema, not only in the TS type. The plan
  // is parsed through here on the way to and from `plans.plan_json`, so a field
  // absent from the schema is STRIPPED on save: the flag would read correctly in
  // memory and be gone by the time a screen asked, and `sessionNotesAreAiAuthored`
  // would then credit a model for engine copy with nothing to show it was wrong.
  // Asserted by a round-trip test, because "I added it to the type" is exactly the
  // shape of a field that looks wired and is not.
  enrichment_reverted: z.boolean().optional(),
  // READINESS-SURFACE-01 — same reason: absent here, the stamp is stripped on save and the
  // "Eased for recovery" mark never renders. Round-trip asserted in easedMark.test.ts.
  eased_for: z.literal('recovery').optional(),
  // §45 Am. 4 — stripped here, the week after a softened long run reads as a spike.
  softened_to: z.number().gt(0).lt(1).optional(),
  trimmed: z.literal(true).optional(),
  injury_flag: z.literal(true).optional(),
  // INV-PLAN-009: deterministic IDs on R23+ plans; absent on legacy
  id:             z.string().optional(),
  type:           SessionTypeSchema,
  // Generator-stamped structural classification (label-independent). See
  // types/plan.ts Session.role and lib/plan/sessionRole.ts.
  role:           z.enum(['long_run', 'shakeout']).optional(),
  // SC-08a — identity of the catalogue row that produced this session, so the
  // rep structure survives renaming and enrichment. See types/plan.ts.
  catalogue_id:   z.string().optional(),
  // SC-08b — the resolved set for THIS runner, from a v2 row. Structural, not
  // display: the enricher cannot reach it (`EnrichedWeekSchema` is
  // `WeekSchema.pick({ label, theme, n })` plus a partial-record of sessions
  // exposing `coach_notes`, so `derived_set` is not in it).
  // ⚠️ This comment used to say "exposes only label + coach_notes", which omitted
  // `theme` and `n` — the conclusion held, the enumeration did not, and the same
  // wrong list was in `docs/contracts/api/generate-plan.md`. Corrected
  // 2026-10-10: `theme` IS settable by the enricher, which is the whole of
  // `WEEK-THEME-TOKEN-ENRICH-01`. Loosely typed here on purpose — DerivedSet is owned
  // by lib/plan/resolveMainSet.ts and validated there; duplicating its shape in
  // Zod would create a second owner to drift (D-08).
  derived_set:    z.unknown().optional(),
  label:          z.string(),
  detail:         z.string().nullable(),
  distance_km:    z.number().nonnegative().optional(),
  duration_mins:  z.number().nonnegative().optional(),
  primary_metric: z.enum(['distance', 'duration']).optional(),
  // INV-PLAN-007: zone and hr_target are always strings, never numeric/object
  zone:           z.string().optional(),
  hr_target:      z.string().optional(),
  pace_target:    z.string().optional(),
  rpe_target:     z.number().int().min(1).max(10).optional(),
  coach_notes:    z.tuple([z.string(), z.string().optional(), z.string().optional()]).optional(),
  lr_segment_pace: z.string().optional(),
  // §80 Am. 2 — the current race-fitness pace a withheld plan's race opening quotes.
  race_opening_pace: z.string().optional(),
  // AI-DEPTH-07 — additive depth fields (schema-only; engine doesn't populate yet)
  key_session:        z.boolean().optional(),
  run_walk_strategy:  z.string().optional(),
  walk_run_level:     z.object({ run_mins: z.number().positive(), walk_mins: z.number().positive() }).optional(),
  weekday_overrun_note: z.string().optional(),
  fueling_protocol:   z.string().optional(),
})

// ─── Week ─────────────────────────────────────────────────────────────────────

export const WeekTypeSchema = z.enum([
  'completed', 'deload_done', 'current', 'normal', 'deload', 'race_event', 'race',
])

export const DayKeySchema = z.enum(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'])

// AI-DEPTH-07 — race-day result envelope, attached to the race Week.
// All fields optional — partial captures are valid (e.g. user logs finish time
// + a sentence on what went wrong; splits arrive later from Strava webhook).
export const RaceResultSchema = z.object({
  finish_time:      z.string().optional(),
  distance_km:      z.number().nonnegative().optional(),
  date:             z.string().optional(),
  splits:           z.array(z.object({
                      km:   z.number().nonnegative(),
                      pace: z.string(),
                      hr:   z.number().positive().optional(),
                    })).optional(),
  avg_hr:           z.number().positive().optional(),
  max_hr:           z.number().positive().optional(),
  hr_drift_pct:     z.number().optional(),
  rpe:              z.number().int().min(1).max(10).optional(),
  outcome:          z.enum(['on_target', 'off_target', 'dnf', 'pb']).optional(),
  notes:            z.string().optional(),
  fueling_outcome:  z.string().optional(),
  strategy_outcome: z.string().optional(),
  what_worked:      z.string().optional(),
  what_broke:       z.string().optional(),
})

export const WeekSchema = z.object({
  // ADR-020 Option A / CB-2 item 4 — foundation weeks (phase: 'foundation')
  // carry n <= 0 (n=0, -1, -2, ...); `.positive()` declared every foundation
  // week impossible, unenforced only because PlanSchema is parsed nowhere.
  n:                    z.number().int(),
  date:                 z.string(),
  label:                z.string(),
  theme:                z.string(),
  type:                 WeekTypeSchema,
  // 🔴 `'base_build'` WAS MISSING HERE TOO, AND THIS IS THE SECOND HALF OF THE
  // SAME PAIR. `BASEBUILD-SCHEMA-KIND-01` added it to `plan_kind` below on
  // 2026-10-09 — the TS union in `types/plan.ts:367` has carried it since §116
  // shipped in August, and the Zod twin had it for NEITHER field. Fixing one
  // field and not its sibling thirty lines away is "the remedy applied to one
  // twin", the most-recorded survival class in `/zona-debug`'s catalogue, and it
  // cost a second day: every base-build plan went on failing its own schema on
  // all fifteen weeks.
  //
  // ⚠️ IT WAS HIDDEN BY A TRUNCATION. The audit reports at most six codes plus
  // `SCHEMA:+2-more`, and the meta fields filled the list — so neither the daily
  // digest nor the first pass of this RCA ever saw `weeks.N.phase`. It surfaced
  // only when a test parsed a generated plan and printed every failing path.
  phase:                z.enum(['base', 'build', 'peak', 'taper', 'foundation', 'base_build', 'walk_run_start', 'maintenance_restoration', 'maintenance_base']).optional(),
  badge:                z.enum(['deload', 'holiday', 'race']).optional(),
  // partialRecord (Zod v4): the plan populates only the days that have sessions.
  // Plain z.record(enum, …) requires ALL seven day keys — see enrichMaintenance.ts.
  sessions:             z.partialRecord(DayKeySchema, SessionSchema).optional(),
  // 🔴 OPTIONAL SINCE 2026-11-12, AND ONLY FOR A WALK-RUN WEEK — THE THIRD INSTANCE OF THE PAIR
  // CLASS THIS FILE ALREADY RECORDS TWICE. §116's walk-run start carries NO DISTANCE by ratified
  // doctrine (`walkRunStart.ts`: *"it progresses the run share, not the distance. The sessions are
  // time on feet and carry no distance: there is no pace for these runners, and a distance computed
  // from an assumed one would be a number we invented"*), so these two keys are absent, not zero —
  // and the schema required both. **Every walk-run plan has failed its own schema since the staged
  // walk-run start shipped on 2026-10-25**, on all seven of its walk-run weeks, which is a
  // `plan_schema_drift` on save and was invisible for the same reason `weeks.N.phase` was: the audit
  // truncates its code list.
  //
  // ⚠️ Found by `/code-review` of `GETRUNNING-WALKRUN-FLOOR-01`, which did not cause it but widened
  // its reach to §118's plans. Measured: `PlanSchema.safeParse` is `false` for every sub-floor plan
  // on both the staged and the §118 path, `true` for every plan at or above the floor.
  //
  // ⚠️ THE FIX IS NOT `.optional()` ON ITS OWN. Loosening these for every week shape would let a
  // RACE week ship with no volume, which is the field every load invariant reads. The refinement
  // below requires both unless the week is a walk-run week, so the strictness is kept exactly where
  // the doctrine does not forbid it. **Absence is the prescription; writing 0 would assert the
  // runner covered no ground.**
  long_run_hrs:         z.number().nullable().optional(),
  weekly_km:            z.number().nonnegative().optional(),
  weekly_duration_mins: z.number().nonnegative().optional(),
  // RACE-NOTES-INERT-01 (2026-11-16) — `race_notes` retired. No `.strict()` here, so the 39 stored
  // plans that still carry the key keep parsing; the key is simply dropped from the parsed result,
  // and `savePlanForUser` only uses `safeParse` as a drift PROBE, so nothing rewrites storage.
  tune_up_callout:      z.string().optional(),
  // GEN-FIX-10 — set by the reshaper when a fatigue/EF signal removed this
  // week's quality session. Distinguishes an intentional downgrade from a
  // generator defect for INV-PLAN-QUALITY-EXPECTED.
  quality_downgraded: z.object({ trigger: z.string(), at: z.string() }).optional(),
  eased_from: z.object({ km: z.number().positive(), run_km: z.number().nonnegative(), longest_km: z.number().nonnegative(), why: z.array(z.string()) }).optional(),
  // AI-DEPTH-07 — populated post-event on the race week. `.nullable()` so an
  // explicit "race not yet run" sentinel is representable; `.optional()` so
  // legacy plans without the field still parse.
  result_embedded:      RaceResultSchema.nullable().optional(),
  // MAINT-07 — §75 Phase 3 (re-engagement) marker. Optional: absent on both
  // non-maintenance weeks and pre-MAINT-07 maintenance plans.
  peak_stepback:        z.boolean().optional(),   // §47 Am.3 — structural step-back signal
  reengagement:         z.boolean().optional(),
  // MAINT-02 — AI weekly debrief on maintenance weeks (PAID, `maintenance_coaching`).
  // Optional so legacy + non-enriched plans parse; distinct from `theme` (rule-engine).
  coach_debrief:        z.string().optional(),
  // AI-PROVENANCE-01 — ENRICH-PARTIAL-01 reverted this week's copy to the rule
  // engine's. Set ONLY by `revertWeekCopy`, so `meta.enrichment: 'applied_partial'`
  // stops being a plan-wide claim that a model wrote every word: without it, a
  // reverted week's engine copy still rendered Kit's byline. Absent on every
  // other week and on every legacy plan, which reads as "not reverted".
  enrichment_reverted:  z.boolean().optional(),
})

/**
 * 🔑 THE OTHER HALF OF `WeekSchema`'s RELAXATION. `long_run_hrs` and `weekly_km` are optional on the
 * object so a §116 walk-run week can omit them, and REQUIRED here for every other phase — so a race,
 * base, build, peak, taper or ramp week still cannot ship without the volume field every load
 * invariant reads. **Without this the relaxation would be a hole the width of the schema.**
 *
 * ⚠️ IT IS A SIBLING RATHER THAN A `.superRefine` ON `WeekSchema` ITSELF, and the reason is mechanical:
 * `EnrichedWeekSchema` is `WeekSchema.pick({ label, theme, n })`, and Zod v4 refuses — *".pick() cannot
 * be used on object schemas containing refinements"* — at module load, which took the whole app down
 * on the first cut. The enricher's subset does not carry these fields anyway, so it has nothing to check.
 */
export const WeekSchemaChecked = WeekSchema.superRefine((w, ctx) => {
  if (w.phase === 'walk_run_start') return
  for (const k of ['long_run_hrs', 'weekly_km'] as const) {
    if (w[k] === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: [k],
        message: `${k} is required on a ${String(w.phase ?? 'plan')} week; only a walk_run_start week may omit it (§116 — those weeks carry no distance).`,
      })
    }
  }
})

// ─── Phase ────────────────────────────────────────────────────────────────────

export const PhaseSchema = z.object({
  name:       z.enum(['base', 'build', 'peak', 'taper']),
  start_week: z.number().int().positive(),
  end_week:   z.number().int().positive(),
})

// ─── Plan meta ────────────────────────────────────────────────────────────────

/**
 * 🔴 BASEBUILD-SCHEMA-CEREMONY-01 (2026-10-10) — FIVE OF THESE FIELDS HAD NO
 * READER AND WERE REQUIRED ANYWAY, SO A WHOLE PLAN KIND AUDITED AS INVALID.
 *
 * `generateBaseBuildPlan` builds `meta` from scratch; `ruleEngine` satisfied the
 * required-but-dead fields with EMPTY STRINGS (`handle: ''`, `charity: ''`,
 * `quit_date: ''`). So race plans parsed by paying ceremony and base-build plans —
 * two live runners, one PAID — failed on fields nothing reads.
 *
 * Measured live readers, non-test, excluding this file:
 *   handle 0 · charity 0 · version 0 · quit_date 0 (the SMOKE TRACKER field, the
 *   feature retired end-to-end by SMOKE-PLUMBING-01) · notes writer-only
 *   (`enrich.ts` writes it; `renderGuidance.ts` measured "no consumer at all").
 *
 * ⚠️ `athlete` IS NOT IN THAT LIST — it has 7 readers and was a genuine producer
 * gap, fixed in `baseBuildOnRamp.ts` in the same commit. The schema was wrong
 * about five fields and right about that one; "the checker is broken" was half
 * the answer.
 *
 * ⚠️ OPTIONAL, NOT DELETED. 19 stored plans carry these keys and
 * `plan-schema.md` documented them, so dropping them is a bigger decision with a
 * stored-data pass behind it. Optional makes the audit honest today without
 * touching one runner's plan.
 */
export const PlanMetaSchema = z.object({
  athlete:        z.string(),
  // Dead but still written by `ruleEngine` — see the block above. Optional so a
  // producer that does not write ceremony is not thereby invalid.
  handle:         z.string().optional(),
  race_name:      z.string(),
  race_date:      z.string(),
  race_distance_km: z.number().positive(),
  charity:        z.string().optional(),
  plan_start:     z.string(),
  quit_date:      z.string().optional(),

  // PLAN-RESTING-HR-ZERO-01 — positive or ABSENT, never 0. This line already
  // said `.positive()`, so the schema has always rejected the `rhr ?? 0` the
  // engine wrote; three live plans failed on exactly this field. `.optional()`
  // is what lets a runner with no resting HR have a SCHEMA-VALID plan instead of
  // a lie that parses.
  resting_hr:     z.number().positive().optional(),
  // ⚠️ OPTIONAL BY THE SAME ARGUMENT AS `resting_hr` DIRECTLY ABOVE, and measured
  // on the same two plans: one base-build runner has NO HR data at all, so a
  // required `max_hr` forces the producer to invent one. Every reader already
  // handles absence (`strava.ts` → `?? null`, `planProseContext` → `?? undefined`).
  // 🔻 The OTHER half is a producer gap and is NOT fixed here — plan `3df045d5`
  // carries max_hr 182 and resting_hr 56 and STILL no `zone2_ceiling`, because
  // `generateBaseBuildPlan` never computes zones. Filed as
  // `BASEBUILD-ZONE-CEILING-01`: giving a base-build runner an HR ceiling where
  // they had none is a coaching change and needs the founder, not a schema edit.
  max_hr:         z.number().positive().optional(),
  zone2_ceiling:  z.number().positive().optional(),

  version:        z.string().optional(),
  last_updated:   z.string(),
  notes:          z.string().optional(),
  primary_metric: z.enum(['distance', 'duration']).optional(),

  fitness_level:             z.enum(['beginner', 'intermediate', 'experienced']).optional(),
  // §79 — the level the runner selected in the wizard, distinct from the
  // structural `fitness_level` the engine built volume from.
  fitness_level_declared:    z.enum(['beginner', 'intermediate', 'experienced']).optional(),
  goal:                      z.enum(['finish', 'time_target']).optional(),
  target_time:               z.string().optional(),
  days_available:            z.number().int().optional(),
  training_style:            z.enum(['predictable', 'variety', 'minimalist', 'structured']).optional(),
  hard_session_relationship: z.enum(['avoid', 'neutral', 'love', 'overdo']).optional(),
  motivation_type:           z.enum(['identity', 'achievement', 'health', 'social']).optional(),
  injury_history:            z.array(z.string()).optional(),
  injury_recency:            z.partialRecord(z.enum(['back', 'plantar_fasciitis']), z.enum(['within_year', 'over_a_year'])).optional(),
  terrain:                   z.enum(['road', 'trail', 'mixed']).optional(),

  generated_at:      z.string().optional(),
  generator_version: z.string().optional(),

  // INV-PLAN-008: confidence fields are never on a FREE plan (trial and paid carry them, ENRICH-TRIAL-CONFIDENCE-DROPPED-01)
  confidence_score:  z.number().int().min(1).max(10).optional(),
  confidence_risks:  z.array(z.string()).optional(),

  // R23 hybrid generation fields
  tier:         z.enum(['free', 'trial', 'paid']).optional(),
  compressed:   z.boolean().optional(),
  coach_intro:  z.string().optional(),
  // CA-01: FREE first-plan-only "why this plan" intro. Set in the route (not the
  // enricher) so a re-parse through PlanSchema doesn't strip it on plan load.
  plan_intro:   z.string().optional(),

  // GEN-FIX-02: did the AI enrichment layer actually land on this plan?
  //   'applied'  — enricher ran and its output was merged
  //   'skipped'  — free tier, never enriched by design
  //   'pending'  — stamped on the streamed rule_plan before enrichment resolves.
  //                ENRICH-SAVE-01 (2026-09-03) CHANGED WHAT THIS MEANS. It used
  //                to indicate the N8 save race — the client persisting before
  //                final_plan arrived — i.e. always a defect. The runner now
  //                saves DELIBERATELY before enrichment finishes (it takes
  //                28–35s and they should not wait), so 'pending' is the
  //                expected state for the ~30s between saving and the enriched
  //                copy being written over it.
  //                It is a defect signal only if it PERSISTS: a plan still
  //                reading 'pending' minutes later means the follow-up write
  //                never landed — usually the app was closed mid-enrichment,
  //                which costs the voice layer but never the plan (ADR-006).
  //
  // Failure is silent to the user (ADR-006) but never silent to us. A bare
  // 'failed' proved useless in the 2026-09-02 incident: two trial plans read
  // 'failed' and the string could not distinguish "the API was unreachable"
  // from "the model wrote something we could not parse" from "we threw the
  // enrichment away ourselves". The four terminal failure states below are
  // mutually exclusive and each names a different owner:
  //   'failed_no_api_key'   — ANTHROPIC_API_KEY absent from the environment (ops)
  //   'failed_api_error'    — Anthropic returned non-2xx, or transport threw (upstream)
  //   'failed_unparseable'  — response was not JSON, or failed EnrichedPlanSchema (model)
  //   'applied_partial'    — enrichment applied, then specific WEEKS were reverted
  //                          to rule copy because their copy introduced a
  //                          violation (ENRICH-PARTIAL-01). Voice everywhere else.
  //   'failed_invalid_copy' — enrichment introduced NEW invariant violations and
  //                           was reverted to rule copy (our prompt/our engine)
  //   'failed'              — LEGACY. Written before 2026-09-03; never written
  //                           by current code. Retained so historical rows parse.
  // Absent = generated before this shipped. Set in the route, like plan_intro.
  enrichment:   z.enum([
                  'applied', 'skipped', 'pending',
                  'failed_no_api_key', 'failed_api_error',
                  'failed_unparseable', 'failed_invalid_copy', 'applied_partial',
                  'failed',
                  // 🔴 'skipped_plan_kind' — NOT ELIGIBLE BECAUSE OF WHAT THIS PLAN IS,
                  // not because of the runner's tier, and the distinction is the whole
                  // point of the value (BASEBUILD-ENRICH-VISIBILITY-01, 2026-10-10).
                  //
                  // A base build returns from the route BEFORE `enrich()`, for every
                  // tier. `meta.enrichment` was left ABSENT, so the fleet metric —
                  // `enrichment is not null and enrichment <> 'skipped'` — could not see
                  // the cohort at all: the digest reported "every eligible plan has its
                  // AI coaching copy, 0 of 23 missing" on a morning when a PAID runner
                  // held the only plan they have with no voice on it. A true sentence
                  // that excluded the one runner it was about.
                  //
                  // ⚠️ STAMPING 'skipped' WOULD NOT HAVE FIXED IT — that value is read
                  // as "free tier, by design" and is filtered OUT of the eligible
                  // denominator, so the runner stays invisible with a tidier field. This
                  // value is deliberately NOT 'skipped' so it lands in the metric's
                  // eligible set and surfaces as without-voice, carrying its reason.
                  'skipped_plan_kind',

                  // 🔴 'skipped_rebuild' — A REPAIR SCRIPT REGENERATED THIS PLAN AND ITS
                  // MODEL COPY WAS DROPPED, DELIBERATELY (REBUILD-STAMP-ENRICHMENT-01,
                  // 2026-11-08).
                  //
                  // Every rebuild script refuses to run on a plan that still carries AI copy
                  // (`hasAiCopy`, enforced by `enrichHealth.test.ts` test 11), so this value is
                  // never written over a voice that was working. What it records is the state
                  // the rebuild LEAVES: rule copy, not re-enriched.
                  //
                  // Before this value, a rebuild wrote `candidate = fresh` — the rule engine's
                  // plan, whose meta carries no `enrichment` at all — so the field went ABSENT
                  // and `enrichmentStateOf` had to INFER `not_recorded` from
                  // `generator_input` + tier + plan_kind, in TypeScript and again in a
                  // hand-mirrored SQL copy in the digest runbook. Two inferences with a human
                  // in between is the `deloadCadence` / `tierResolution` class; a writer that
                  // states its own result needs neither.
                  //
                  // ⚠️ ELIGIBLE, like 'skipped_plan_kind' and for the same reason. A paid
                  // runner holding a rebuilt plan HAS NO VOICE, so the value is deliberately
                  // NOT in NOT_ELIGIBLE: it lands in the health check's eligible denominator
                  // and surfaces as without-voice, carrying its reason.
                  // `scripts/reenrich-plans.ts` is the remediation that clears it.
                  'skipped_rebuild',
                ]).optional(),

  // ADR-020 Option A — gap classification from composePlanWithFoundation.
  // 'choice' with no follow-up decision means the plan was returned WITHOUT a
  // foundation block; the client shows the modal. See types/plan.ts PlanMeta.
  foundation_gap_class: z.enum(['none', 'auto', 'choice']).optional(),


  // R24 — VDOT / zone model fields (these were missing from the schema; added here for completeness)
  age:                z.number().int().positive().optional(),
  age_declined:       z.boolean().optional(),   // PROFILE-BIRTH-YEAR-REQUIRED-01: a record, never read by prescription
  vdot:               z.number().positive().optional(),
  goal_pace_per_km:   z.string().optional(),
  // §120 Am. 1/2 — the goal-pace withholding and the decision behind it (declared so the schema matches the plans).
  hm_goal_anchor_withheld: z.boolean().optional(),
  goal_pace_withheld: z.object({ gap_pct: z.number().optional(), basis: z.enum(['measured', 'estimated']).optional() }).optional(),
  goal_pace_estimate: z.object({ cv_min_per_km: z.number() }).optional(),
  goal_pace_reach: z.object({ gap_pct: z.number(), vdot: z.number(), from_week: z.number().optional(), declined_from_week: z.number().optional(), declined_vdots: z.array(z.number()).optional(), kept_weeks: z.array(z.number()).optional(), race_day: z.boolean().optional() }).optional(),
  prior_pricing: z.array(z.object({ until_week: z.number(), vdot: z.number().nullable(), vdot_training_anchor: z.number().nullable() })).optional(),
  recalibration_weeks: z.array(z.number().int().positive()).optional(),
  benchmark:          z.object({
                        type: z.enum(['race', 'tt_30min']),
                        distance_km: z.number().positive(),
                        time: z.string(),
                        benchmark_date: z.string().optional(),
                        benchmark_date_unknown: z.enum(['declared', 'estimate']).optional(),
                      }).optional(),

  // R23 rebuild — VDOT conservatism + returning runner
  vdot_discount_applied_pct:         z.number().min(0).max(20).optional(),
  training_age:                      z.enum(['<6mo', '6-18mo', '2-5yr', '5yr+']).optional(),
  returning_runner_allowance_active: z.boolean().optional(),

  // §135 (WIZARD-ADJUSTED-FOR-YOU-01) — registered so a re-parse does not strip it.
  adjustments: z.array(z.union([
    z.object({ kind: z.literal('masters_recovery'), recovery_weeks: z.number().int().nonnegative(), standard_recovery_weeks: z.number().int().nonnegative() }),
    z.object({ kind: z.literal('no_hills'), injuries: z.array(z.string()) }),
    z.object({ kind: z.literal('weekly_cap'), injuries: z.array(z.string()) }),
  ])).optional(),

  // Audit trail of post-pass rule firings (V1, V2, V4, V7 etc. — V5 deleted, §5 Am. 3)
  rule_adjustments: z.array(z.object({
    rule:           z.string(),
    violation:      z.string(),
    resolution:     z.string(),
    weeks_affected: z.array(z.number().int().positive()),
  })).optional(),

  // ADR-013 — post-race maintenance plan lifecycle. `plan_kind` marks a plan as
  // a standalone maintenance block; the `source_*` fields carry the finished
  // race forward. These MUST be registered here so a re-parse through the schema
  // doesn't strip them (same reason as `plan_intro` above). `source_race_date`
  // drives "N weeks post-race" coaching recency in sessionFeedback.
  // 🔴 `'base_build'` WAS MISSING UNTIL 2026-10-09, AND §116 SHIPPED IT IN AUGUST.
  // This file declares itself "the single source of runtime validation for plan
  // JSON", and it rejected a plan kind the engine emits. Measured against
  // production: `SCHEMA:meta.plan_kind` appeared on **2 of 34 plans, and they were
  // exactly the two base-build ones** — so every base-build save had been failing
  // the canonical schema since the feature shipped, silently (SCHEMA-LIVE-01 never
  // throws, by design) and visibly in the daily audit's code set, where it read as
  // one more line of fleet schema debt.
  //
  // ⚠️ IT IS THE RUNTIME TWIN OF `PlanMeta['plan_kind']` IN `types/plan.ts`, AND I
  // WIDENED THAT ONE FIRST AND LEFT THIS BEHIND. `planKindsAgree.test.ts` compares
  // the two, so the next value cannot be added to one alone.
  plan_kind:                   z.enum(['race', 'maintenance', 'base_build']).optional(),
  source_race_name:            z.string().optional(),
  // AUDIT-MAINTENANCE-KIND-01 — the three `validateMaintenanceBlock` arguments.
  // ⚠️ REGISTERED HERE IN THE SAME COMMIT AS `types/plan.ts`, deliberately. Earlier
  // today I widened `plan_kind`'s TS union and left this file rejecting
  // `'base_build'` on exactly the 2 affected plans (BASEBUILD-SCHEMA-KIND-01), and
  // `planKindsAgree.test.ts` only guards `plan_kind` — it would not have caught
  // these. A field must be registered here or a re-parse through the schema strips
  // it, which is the same reason `plan_intro` and the `source_*` family are listed.
  source_base_weekly_km:       z.number().positive().optional(),
  source_run_days_per_week:    z.number().int().positive().optional(),
  source_injured:              z.boolean().optional(),
  source_race_distance_km:     z.number().positive().optional(),
  source_race_date:            z.string().optional(),
  source_race_outcome:         z.string().optional(),
  source_finish_time:          z.string().optional(),
  maintenance_transition_seen: z.boolean().optional(),
  // VOL-SHORTFALL-01 / §40c — states the cost when a life-first constraint
  // suppresses the peak week. Same family as volume_constraint_note (§52) and
  // long_run_shortfall_note (§80).
  volume_shortfall_note:       z.string().optional(),
  volume_shortfall_pct:        z.number().optional(),
  // §40b Amendment 2 / CB-TERRAIN-01 — trail/mixed effort-lead note. Same family
  // as the notes above; asserted present by INV-PLAN-TERRAIN-EFFORT-NOTE-DECLARED.
  terrain_effort_note:         z.string().optional(),
  // §96 / HSR-INERT-01 — brand-routed honesty line for a `love` runner not yet at
  // the 5yr+ structural tier. Copy, not coaching (no invariant).
  hard_pref_note:              z.string().optional(),
})

export const PrePlanGuidanceSchema = z.object({
  buffer_weeks:  z.number().int().nonnegative(),
  guidance:      z.string(),
  week_estimate: z.string(),
})

// ─── Plan ─────────────────────────────────────────────────────────────────────

export const PlanSchema = z.object({
  meta:     PlanMetaSchema,
  phases:   z.array(PhaseSchema).optional(),
  weeks:    z.array(WeekSchemaChecked),
  pre_plan: PrePlanGuidanceSchema.optional(),
})

// ─── Enricher output schema ───────────────────────────────────────────────────
// Validates the subset of fields Claude is allowed to modify.
// Used in lib/ai/enrich.ts to check the enriched plan before accepting it.
// Numeric fields (distance, duration, hr, zone) must not change — enforced by
// comparing the enriched plan against the original after validation passes.

export const EnrichedWeekSchema = WeekSchema.pick({
  label: true, theme: true, n: true,
}).extend({
  // partialRecord (Zod v4): the enricher returns only the days it wrote voice
  // for. Plain z.record(enum, …) requires ALL seven day keys present, which
  // silently failed EnrichedPlanSchema for ~every plan post the zod v4 upgrade
  // (2026-04-21) — enrichment fell back to rule copy invisibly. See
  // enrichMaintenance.ts, which already used partialRecord for the same reason.
  sessions: z.partialRecord(DayKeySchema, SessionSchema.pick({
    label: true, coach_notes: true,
  }).partial()).optional(),
})

export const EnrichedMetaSchema = PlanMetaSchema.pick({
  confidence_score: true,
  confidence_risks: true,
  coach_intro:      true,
}).partial()

export const EnrichedPlanSchema = z.object({
  meta:  EnrichedMetaSchema,
  weeks: z.array(EnrichedWeekSchema),
})

// ─── Inferred types (use these in lib/plan/* — do not import from types/plan.ts here) ──

export type PlanSchemaType       = z.infer<typeof PlanSchema>
export type PhaseSchemaType      = z.infer<typeof PhaseSchema>
export type WeekSchemaType       = z.infer<typeof WeekSchema>
export type SessionSchemaType    = z.infer<typeof SessionSchema>
export type RaceResultSchemaType = z.infer<typeof RaceResultSchema>
