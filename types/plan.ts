// ─── Benchmark input ──────────────────────────────────────────────────────────
// Used to derive VDOT and accurate training paces (Jack Daniels model).
// 'race': any recent race result. 'tt_30min': distance covered in a 30-minute time trial.

export interface BenchmarkInput {
  type: 'race' | 'tt_30min'
  distance_km: number    // race distance OR distance covered in 30 min
  time: string           // finish time e.g. "25:30", "1:52:00". For tt_30min always "30:00".
  benchmark_date?: string // ISO date — used to apply stale-benchmark VDOT discount (>6 mo)
  /** BENCHMARK-DATE-REQUIRED-01 (Design Board 2026-11-20). Why a benchmark carries no date: the runner said
   *  they do not remember (`declared`), or the app built it from the runner's own recent runs (`estimate`).
   *  A record only: the engine prices an undated benchmark the same either way (`INV-PLAN-VDOT-DISCOUNT-DATELESS`). */
  benchmark_date_unknown?: 'declared' | 'estimate'
}

/**
 * Why the enricher failed, as the enricher saw it — the input to `statusForReason`, which maps
 * it onto the coarser `EnrichmentStatus` persisted on the plan.
 *
 * 🔴 MOVED HERE FROM `lib/plan/enrich.ts` BY `ENGINE-AI-LAYER-01` (2026-11-30). When the
 * model-calling modules left the engine for `lib/ai/`, `enrichAttribution.ts`'s `import type`
 * of this was the ONE engine→app edge the move created — and the pair belongs together: this
 * is the AI layer's vocabulary, `EnrichmentStatus` is the stored one, and the mapping between
 * them is the only place either is interpreted.
 */
export type EnrichFailureReason =
  | 'no_api_key'     // ANTHROPIC_API_KEY absent from the environment
  | 'api_error'      // Anthropic returned a non-2xx
  | 'fetch_failed'   // network/transport threw
  // OPS-FN-DURATION-01 (2026-11-08) — the client gave up waiting (`AI_LIMITS.CALL_TIMEOUT_MS`).
  // ⚠️ IT IS DISTINCT HERE AND LUMPED IN `statusForReason`, which is the decision and not an
  // omission: the LEDGER (`ai_call_failed.reason`) is where the distinction has to be precise,
  // because that is what `aiSpend` groups by and what tells you whether to raise the timeout or
  // shrink the prompt. `meta.enrichment` is a three-bucket TRIAGE status persisted on every
  // plan row, and widening a persisted vocabulary reaches `enrichmentStateOf`,
  // `judgeEnrichHealth`, `/api/ops/enrich-health` and the digest SQL mirror — a far larger
  // change than this item, for a distinction the ledger already carries.
  | 'timeout'
  // AI-MODEL-RETIRED-01 — the model declined (`stop_reason: 'refusal'`). Same bucket as `timeout`, same reason.
  | 'refusal'
  | 'parse_error'    // response was not JSON after fence-stripping
  | 'schema_invalid' // JSON parsed but failed EnrichedPlanSchema

/**
 * The four phases the GENERATOR builds in. Deliberately narrower than
 * `Week.phase`, which also carries `foundation` and the `maintenance_*` values
 * — those are composed onto a plan after generation (ADR-020) and never reach
 * the phase-distribution or deload-cadence logic.
 *
 * Promoted here 2026-09-04 (DELOAD-OWNER-01) because `lib/plan/deloadCadence.ts`
 * needed it and `ruleEngine.ts` held it privately. Copying the union into a
 * second file would have duplicated a definition inside the change that exists
 * to remove a duplicated definition.
 */
export type GeneratorPhase = 'base' | 'build' | 'peak' | 'taper'

export type TrainingAge = '<6mo' | '6-18mo' | '2-5yr' | '5yr+'

// ─── Plan generator input ─────────────────────────────────────────────────────
// Shared between the API route and the client form — must not import server modules.

export interface GeneratorInput {
  // Required
  race_date: string
  race_distance_km: number
  goal: 'finish' | 'time_target'
  current_weekly_km: number
  longest_recent_run_km: number
  days_available: number
  /**
   * 🔴 OPTIONAL SINCE `MAXHR-AGE-ABSENT-01` (Coaching Board 2026-11-17), AND IT WAS REQUIRED
   * BY A LIE. `GeneratePlanScreen` satisfied the old `number` with a hardcoded `: 30` whenever
   * the runner had no birth year — so the field was never really required, it was always
   * supplied, sometimes by fabrication. 16 of 56 live `user_settings` rows carry neither
   * `birth_year` nor `date_of_birth`.
   *
   * ⚠️ EVERY ARM OF §50's FALLBACK TABLE SAYS "estimate max from age", so this absence
   * propagates into the HR prescription AND into §3's masters cadence (`age >= 45`). Measured:
   * a 60-year-old priced at 30 is told easy <= 150 bpm when 150 is above the top of their own
   * Zone 3 — §12 breached in fact — and is put on the 4-week deload instead of the 3-week one.
   */
  age?: number                  // used for Tanaka max HR derivation; ABSENT is a real state
  /** PROFILE-BIRTH-YEAR-REQUIRED-01 (Design Board 2026-11-20): the runner chose not to give a birth year.
   *  A record only, so an absent age can be told apart from a step never reached; prescription reads `age`. */
  age_declined?: boolean

  // Derived server-side (optional — computed from age + data if absent).
  // API-level STRUCTURAL declaration: when supplied it stands in for the
  // volume-derived assessment and drives peak km / volume caps. This is the
  // long-standing contract (docs/contracts/api/generate-plan.md) — do NOT
  // repurpose it for the wizard's user selection; that is `user_declared_level`.
  fitness_level?: 'beginner' | 'intermediate' | 'experienced'
  /**
   * CoachingPrinciples §79 — the level the RUNNER selected in the wizard
   * (accepted recommendation or override). Deliberately separate from
   * `fitness_level` because the two carry different authority:
   *
   *   - UPWARD of the assessment  → raises the INTENSITY allowance only.
   *     Peak km, week-1 volume, ramp and long-run caps stay on the assessment.
   *     A self-declaration is not evidence of tissue tolerance (§10, Willy).
   *   - DOWNWARD of the assessment → binds BOTH intensity and structure.
   *     A runner volunteering caution is credible about themselves.
   *
   * The asymmetry mirrors §50's max-HR guard: evidence in one direction is
   * informative, in the other it is not.
   */
  user_declared_level?: 'beginner' | 'intermediate' | 'experienced'
  /**
   * CoachingPrinciples §79 — the intensity allowance the plan was built with.
   * Not a wizard input: the engine derives it, and `validateReshapedPlan` feeds
   * it back in from plan meta so the quality-per-week ceiling is checked against
   * the level the plan was actually built at rather than the structural one.
   */
  fitness_intensity_level?: 'beginner' | 'intermediate' | 'experienced'
  resting_hr?: number           // optional — improves zone accuracy via Karvonen
  max_hr?: number               // optional — derived from age (Tanaka: 208 − 0.7 × age)
  /**
   * CoachingPrinciples §50 — where max_hr came from.
   * - 'observed'       — read from device history (the highest heart rate on
   *                      record), a floor rather than a maximum for anyone who
   *                      has never run flat out wearing a sensor.
   * - 'user_confirmed' — typed by the runner in Profile and saved; trusted even
   *                      below the age estimate (genuine low-max athletes exist).
   * An unmarked value (arrived via user_settings without recorded provenance) is
   * treated like 'observed' on the low side by the §50 asymmetry — the dominant
   * source of unattributed sub-estimate maxes is device-floor laundering.
   */
  max_hr_source?: 'observed' | 'user_confirmed'

  // R23 rebuild — drives returning-runner allowance + reshape decisions
  training_age?: TrainingAge

  // §89 (Coaching Board 2026-09-06) — EXPERIENCE-GATED QUALITY ONSET. Demonstrated
  // recent structured hard training (intervals/hills/tempo, last ~6 weeks). A
  // TISSUE-READINESS signal, not self-image: a runner currently doing intervals/
  // hills has conditioned the tissue §2196 protects. 'regular' (most weeks) is the
  // only value that unlocks earlier quality onset — and only alongside experienced
  // intensity + a real base + deep training age + NOT returning/fresh + NO injury
  // history. Beginners/returners/injured are unaffected. See §89.
  recent_quality_training?: 'none' | 'occasional' | 'regular'

  // M-02 — fresh-from-layoff detection. When < FRESH_RETURN_WEEKS_THRESHOLD,
  // engine treats current_weekly_km as aspirational and starts the plan at
  // FRESH_RETURN_START_FRACTION × current_weekly_km. (CoachingPrinciples §29)
  weeks_at_current_volume?: number
  // NO-RUNNER-TURNED-AWAY-01, C1 (Coaching Board 2026-10-24, third sitting) — `current_weekly_km` and
  // `longest_recent_run_km` were MEASURED at a base-build checkpoint, not declared. §29 discounts a DECLARATION
  // ("the volume they aspire to"); a measurement on a plan we prescribed is consolidated, so §29 does not apply.
  // Set ONLY by the server (`evaluateCheckpoint`); the route strips it from a client body, and an edit to either
  // volume field clears it (`declaredVolumeEdit`), because an edited volume is a declaration again.
  volume_observed?: boolean
  // NO-RUNNER-TURNED-AWAY-01, R5 (Coaching Board 2026-10-25, sixth sitting) — this race block is built from a plan that
  // began with a walk-run start, so it carries §117's run-walk PRESCRIPTION (never its peak reduction, §117 Am. 4) at any
  // distance, the half included: the continuous bout must not near-triple at the handover. Set ONLY by the server
  // (`evaluateCheckpoint`); the route strips it unless it faithfully replays the runner's own stored plan.
  after_walk_run_start?: boolean

  // 2026-04-28 / H-01 — two-step prep-time UX (CoachingPrinciples §44). When
  // validatePrepTime returns 'warn' and this flag is absent or false, the
  // engine refuses generation and surfaces alternatives. Setting it true on a
  // second call signals the runner has seen the warning and accepts the
  // constraint; the plan is then generated with maintenance-grade expectations.
  acknowledged_prep_warning?: boolean

  // R23 rebuild — preferred long-run weekend day (default Sun if absent)
  preferred_long_run_day?: 'sat' | 'sun'

  // Benchmark — optional, enables VDOT-based pace derivation
  benchmark?: BenchmarkInput

  // Optional
  race_name?: string
  target_time?: string
  // INERT-INPUTS-01 (2026-09-09) — `zone2_ceiling?: number` REMOVED. Same shape as
  // MAX-WEEKEND-MINS-01 below: a declared INPUT no caller sends and no engine code
  // reads. `ruleEngine.ts` computes `meta.zone2_ceiling` from `zones.zone2Ceiling`
  // unconditionally, so a caller supplying an input `zone2_ceiling` was silently
  // discarded — worse than absent, because a caller can reasonably believe it works.
  // The META output `meta.zone2_ceiling` (PlanMetaSchema, the HR-target fallback) is
  // untouched — it is engine-computed and legitimately consumed. Found by INPUT-EFFECT-01.
  days_cannot_train?: string[]
  max_weekday_mins?: number
  /**
   * UX-WIZARD-01 — per-weekday time budgets (minutes), one optional entry per
   * weekday the runner actually runs. Weekday-scoped by design: weekends carry
   * the long run and have no cap concept (§81). `max_weekday_mins` remains the
   * single authority the engine acts on today (derived by the wizard as the
   * MINIMUM across these via `weekPlanToInputs`); this richer map is CAPTURED
   * first and consumed by the engine in a later stage (sizing/placement). Every
   * stored plan and every API caller that sends only `max_weekday_mins` keeps
   * working unchanged — this field is optional and, until the engine reads it,
   * byte-identical to its absence (`verify:parity`).
   */
  day_budgets?: Partial<Record<'mon' | 'tue' | 'wed' | 'thu' | 'fri', number>>
  // MAX-WEEKEND-MINS-01 (2026-09-04) — `max_weekend_mins` REMOVED. It sat here
  // with zero readers in lib/ or app/, no sender (the wizard captures only the
  // weekday cap), no entry in docs/contracts/api/generate-plan.md, and no real
  // user had ever supplied it — while coaching-rules.md claimed the engine
  // "respects" it. A field that silently does nothing is worse than an absent
  // one, because a caller can reasonably believe it works.
  //
  // If a weekend cap is wanted, §81 already fixes how it must behave: the long
  // run is NOT deformed to fit a stated limit (capping it produces a "long run"
  // shorter than the week's easy runs — measured, and the board vetoed it), so a
  // weekend cap resolves to stating the conflict and classifying `maintenance`.
  // That is a specifiable feature and a Coaching Board question, not a field.
  training_style?: 'predictable' | 'variety' | 'minimalist' | 'structured'
  hard_session_relationship?: 'avoid' | 'neutral' | 'love' | 'overdo'
  motivation_type?: 'identity' | 'achievement' | 'health' | 'social'
  injury_history?: string[]
  /** §9 Am. 3 (INJURY-RECENCY-01): when a back or plantar fasciitis history last flared up. An absent key means the runner
   *  was not asked or did not answer, and is treated as current. Never written as a default. */
  injury_recency?: Partial<Record<'back' | 'plantar_fasciitis', 'within_year' | 'over_a_year'>>
  terrain?: 'road' | 'trail' | 'mixed'
  athlete_name?: string
  /**
   * ADR-020 Option A — the runner's choice on the "Foundation Block" modal,
   * shown only when the gap between today and `plan_start` exceeds
   * `FOUNDATION_GAP_AUTO_DAYS` (classifyGap returns 'choice'). Absent on the
   * initial /api/generate-plan call (the decision doesn't exist yet); sent on
   * the follow-up POST /api/generate-plan/foundation call once the runner has
   * chosen. A gap inside the 'auto' band never needs this — the server adds
   * the block without asking. See lib/plan/foundationCompose.ts.
   */
  foundation_decision?: 'add' | 'skip' | 'start_now'
}

export type WeekType =
  | 'completed'
  | 'deload_done'
  | 'current'
  | 'normal'
  | 'deload'
  | 'race_event'
  | 'race'

export type SessionType =
  | 'run' | 'easy' | 'long'
  | 'quality' | 'tempo' | 'intervals' | 'hard'
  | 'race' | 'recovery'
  | 'strength' | 'cross-train'
  | 'rest'

// INV-PLAN-009: { name, start_week, end_week } — added R23; absent on legacy plans
export interface Phase {
  name: 'base' | 'build' | 'peak' | 'taper'
  start_week: number
  end_week: number
}

export type PrimaryMetric = 'distance' | 'duration'

export interface Session {
  /** INV-PLAN-009: deterministic ID "w{N}-{day}" e.g. "w5-wed". Present on R23+ plans; absent on legacy. */
  id?: string
  /**
   * ENRICH-PARTIAL-02 — THIS SESSION's copy was reverted to the rule engine's
   * while the rest of its week stayed enriched.
   *
   * 🔴 IT EXISTS FOR PROVENANCE, NOT BOOKKEEPING. `sessionNotesAreAiAuthored` is
   * the single owner of "did a model write this?", and crediting a model for
   * engine copy is a FALSE CLAIM while failing to credit it is only modesty
   * (AI-PROVENANCE-01, which was measured at 12,972 of 31,517 sessions wrongly
   * carrying Kit's byline). A week-level flag cannot express "four of these five
   * sessions are Kit's", so without this field a session-level revert would put
   * the AIMark over the engine's words — re-creating the exact defect that rule
   * closed, on a narrower population where it is harder to notice.
   *
   * ⚠️ The enricher CANNOT set it: `EnrichedWeekSchema` exposes only `label` and
   * `coach_notes`. Written by `revertSessionsToRuleCopy`, and by `swapToEasy`, whose copy is also the engine's.
   */
  enrichment_reverted?: boolean
  /** READINESS-SURFACE-01 — this session was eased because recovery signals were off. Stamped by
   *  the readiness producer (`buildReadinessAdjustment`) on the one session it changes, so it lands
   *  in the plan only when the runner confirms, and a revert (which restores `sessions_before`)
   *  removes it. Read through `isEasedForRecovery` (lib/ui/easedMark.ts), never directly. */
  eased_for?: 'recovery'
  /** §45 Am. 4 — the share of its planned size this long run was cut to because the runner was worn out or ran too much (0.8 = cut 20%).
   *  Next week's step is read from the planned size, so the plan can resume. Stamped by `easeRuns`, removed by an undo. */
  softened_to?: number
  /** This run was cut this week, by any trigger. No weekly trigger cuts it again (§112 Am. 2 long, Am. 5 easy). Read by `easeRuns`, removed by an undo. */
  trimmed?: true
  /** §112 Am. 5: the runner skipped a run this week for injury or illness, and this one was left at its length. Shown on the
   *  session screen. A run the skip shortened says so in its note instead. Removed by an undo. */
  injury_flag?: true
  type: SessionType
  /** Structural classification, generator-stamped. A long run and a race-week
   *  shakeout are both `type: 'easy'`; before `role`, they were told apart by
   *  matching words in `label` — which the AI enricher rewrites, silently
   *  breaking classification (D-17). `role` is the label-independent signal:
   *  the enricher cannot set it (EnrichedWeekSchema exposes only label +
   *  coach_notes). Absent on legacy plans → consumers fall back to the label
   *  heuristic (see lib/plan/sessionRole.ts). */
  role?: 'long_run' | 'shakeout'
  /** SC-08a — the catalogue row this session was produced from.
   *
   *  The rep structure a runner sees ("4 × 1000 m at 5K pace, 2 min jog") lives
   *  on the catalogue row, not on the session. Before this field the app
   *  re-joined them AT DISPLAY TIME by matching `label` against row `name` —
   *  and that join failed on 31% of quality sessions, systematically the ones
   *  §22 renames for a time goal ("MARATHON-pace progression"). A marathon
   *  time-goal plan lost 5 of its 9 quality sessions to it: the runner saw a
   *  distance, a duration and a pace band, and no indication of what to DO.
   *
   *  Same remedy as `role`, for the same reason (D-17: never couple logic to a
   *  display string). The enricher cannot set it — EnrichedWeekSchema exposes
   *  only `label` and `coach_notes` — so an enriched plan keeps its structure.
   *  Absent on legacy plans and on inline-generated sessions with no row behind
   *  them; consumers fall back to the name match via
   *  lib/plan/catalogueLink.ts. */
  catalogue_id?: string
  /** SC-08b — the concrete set this runner does, resolved from a v2 catalogue
   *  row at generation time.
   *
   *  `catalogue_id` says WHICH row; this says WHAT this runner actually does.
   *  Both are needed: a row is shared across runners, so it cannot hold both
   *  "4 × 1000 m" and one runner's numbers, and re-deriving in the client would
   *  put generation logic on the display side.
   *
   *  Present only for sessions produced from a `version: 2` row. Absent for
   *  every v1 row, which keeps v1 semantics forever (D-03). Shape:
   *  lib/plan/resolveMainSet.ts → DerivedSet. */
  derived_set?: DerivedSet
  /** CLASSIFY-STIMULUS-01 — the STIMULUS this quality session delivers, the axis
   *  `STIMULUS_RANK` orders. ⚠️ It is an ORDERING AXIS, not a ladder (§5 Am. 3): read by
   *  `classifyStimulus` and §5's VO2max onset. V5's "regression escalation" was deleted 2026-11-29.
   *
   *  `classifyStimulus` (lib/plan/sessionRole.ts) is the single owner of this
   *  signal, and it read the display `label` — the D-17 anti-pattern. A §22
   *  goal-pace rename or an AI-enricher edit could silently reclassify a session
   *  and, via post-enrich re-validation, misfire the coaching logic. Stamped from
   *  the TRUSTED generator label at construction and frozen here — NOT derived
   *  from `catalogue_id` → row.category, which would mis-map a threshold row
   *  re-prescribed at goal pace as `tempo` instead of `race_pace`. Same remedy as
   *  `role`/`catalogue_id`; the enricher cannot set it (EnrichedWeekSchema exposes
   *  only label + coach_notes). Absent on legacy plans → consumers fall back to
   *  the label heuristic. */
  stimulus?: 'strides' | 'easy' | 'steady_aerobic' | 'hills' | 'tempo' | 'race_pace' | 'vo2max'
  /** RECAL-HR-BAND-01 — on an anchor-banded plan, the VDOT this quality session's pace and HR band were priced at, when
   *  a recalibration did NOT re-price it (an earlier week, an overridden step) and that differs from the plan's anchor.
   *  `null`: priced with no VDOT, so it keeps the zone table. Absent: the plan's current anchor. Read by `bandVdotFor`. */
  hr_band_vdot?: number | null
  /**
   * §22 Amendment (Coaching Board 2026-09-15) — this session was RELOCATED into
   * this week by §5's VO2max adaptation-window swap, displacing the VO2max
   * session that satisfied §22's per-week check by exemption.
   *
   * STRUCTURAL, stamped by the generator, never settable by the enricher
   * (`EnrichedWeekSchema` exposes only `label`/`coach_notes`) — a label test
   * would be rewritten the moment the AI voice pass ran (D-17, INV-CLASS-002).
   */
  displaced_by_adaptation_window?: true
  label: string
  /** Legacy free-text display field. Kept for backward compat with hand-authored gists.
   *  Generator writes structured fields below instead. App prefers structured when present. */
  detail: string | null

  // Structured fields — generator-populated, optional for legacy gists
  distance_km?: number                    // e.g. 8.5
  duration_mins?: number                  // e.g. 45
  primary_metric?: PrimaryMetric          // session-level override of plan default
  // §80 (HR-MAX-01 part 3) — a session whose prescription IS time on feet, not
  // distance (the finish-goal peak long run). Displayed as duration regardless of
  // the runner's metric preference; distance is only ever a secondary/estimated
  // value on these. Asserted by INV-PLAN-DURATION-ANCHORED-KEEPS-MINUTES.
  duration_anchored?: boolean
  /** §82 (Coaching Board, 2026-09-03) — the weekday cap (§18) would have scaled
   *  this easy run below MIN_SESSION_DISTANCE_KM.easy, so the engine held it at
   *  the floor instead; duration follows the floor distance and exceeds the
   *  runner's stated max_weekday_mins by a few minutes. Set by
   *  applyWeekdayMinsCap; read by the plan-level maintenance trigger and
   *  INV-PLAN-EASY-FLOOR-PROTECTION-DECLARED. Generator-internal — not shown in UI. */
  floor_protected?: boolean
  /** §9 Am. 4 (LONGRUN-SEED-01) — this base-week long run was held at the runner's demonstrated
   *  long run (`longest_recent_run_km`) rather than §9's share of the week; that week's easy runs paid
   *  for it, so the week's total is unchanged. Set by `applyDemonstratedLongRunHold`, a final pass in
   *  buildPlan; read by INV-PLAN-HELD-LONG-RUN-BOUNDED. Generator-internal. */
  long_run_held?: boolean
  zone?: string                           // e.g. "Zone 2" | "Zone 3–4"
  hr_target?: string                      // e.g. "< 145 bpm" | "155–165 bpm"
  pace_target?: string                    // e.g. "6:30–7:00 /km"
  rpe_target?: number                     // 1–10
  /** Why this session + what to watch for. Max 3 items. */
  coach_notes?: [string, string?, string?]
  /** Pace string for an embedded long-run pace segment (e.g. "5:45–6:05 /km"). Present only
   *  on long runs that carry a structural pace segment per §24b/§24d. Used by invariant checks. */
  lr_segment_pace?: string
  /** §80 Amendment 2 (RACE-DAY-PACE-WITHHELD-01) — on a race session whose plan withheld goal pace, the CURRENT
   *  race-fitness pace the opening line quotes. Recorded so a recalibration can rewrite the sentence and the check can
   *  read the prescription rather than parse prose. */
  race_opening_pace?: string

  // ─── AI-DEPTH-07 additive fields (2026-05-12) ──────────────────────────────
  // Schema-only — engine does not populate these yet. Reserved for AI-DEPTH-08
  // (post-race reshape) and future depth work. All optional; absence = legacy
  // behaviour. Consumers must tolerate undefined.

  /** Pivotal session flag — set true on long runs, race-pace tempos, planned
   *  tune-ups. AI-DEPTH-08 uses this to know which sessions to defend during
   *  a post-race reshape. */
  key_session?: boolean
  /** Embedded run-walk strategy for the session, e.g. "9:1 from km 10" or
   *  "5:1 throughout". Free-form; displayed verbatim. Marathon / ultra primarily. */
  run_walk_strategy?: string
  /** §116 floor note (walk-run start, Coaching Board 2026-10-25): this session's run/walk level on the ladder from 1/2
   *  to §117's 6/1. Set only on walk-run start sessions; the step drawing and the composer read it. */
  walk_run_level?: { run_mins: number; walk_mins: number }
  /**
   * §81's own obligation, finally built (SESSION-ACHIEVABLE-01, Coaching Board
   * 2026-10-06). A structured weekday session is EXEMPT from the runner's stated
   * `max_weekday_mins` — ratified, re-affirmed unanimously, McMillan: *"don't
   * shrink to fit"* — **on the condition that the plan says it does not fit.**
   *
   * 🔴 THE CONDITION WAS NEVER BUILT. §81's title carries both halves
   * ("Structured sessions are exempt from the weekday cap — AND the plan says
   * when they don't fit"), and the 2026-10-03 sitting named the defect exactly:
   * *"the plan says so about the SESSION, not via a shared note."*
   *
   * 📐 MEASURED, 499 capped plans: **246 (49.3%)** carry a structured weekday
   * session over the cap, **182 (36.5%)** past the ratified 50% tolerance, **675
   * sessions in total — and EVERY ONE belongs to a runner who stated a 30-minute
   * cap.** Worst: **86 min against that 30 (+187%)**, an `HM-pace intervals` for
   * an experienced HM runner on 20 km/week. The invariant meant to catch it fired
   * **zero** times, because it tested `volume_constraint_note`'s PRESENCE — a
   * sentence about volume discharging an obligation about a session.
   *
   * 🎯 McMillan: *"They do not conclude the session is ambitious; they conclude
   * the app does not listen."* ⚕️ Sims: a 30-minute weekday cap is the runner with
   * caring responsibilities or a shift pattern, *"and we built an input that says
   * tell us about your life, then ignore the answer and say nothing."*
   */
  weekday_overrun_note?: string
  /** In-session fueling protocol, e.g. "gel every 25 min from km 10" or
   *  "60g carb/hr, sip water at every aid station". Free-form; displayed verbatim. */
  fueling_protocol?: string
}

export interface Week {
  n: number
  date: string                            // ISO date string e.g. "2026-04-06"
  label: string
  theme: string
  type: WeekType
  // §116 — `base_build` is the STANDALONE on-ramp, and it is deliberately NOT
  // `foundation`. A §57 foundation block is a gap-filler PREPENDED to a race
  // plan (n <= 0, validated by the main validator). A §116 ramp is **its own
  // plan** the runner follows to completion (n >= 1), after which §111 is asked
  // again on re-declared volume.
  //
  // ⚠️ REUSING `foundation` WAS THE OBVIOUS MOVE AND IT IS WRONG. It would
  // inherit §57's whole invariant surface — the flat +10% cap, the
  // baseline ceiling, "week 1 is the first non-foundation week" — none of which
  // describes a ramp. `invariants.ts:820-825` records that the foundation block
  // has broken server-side invariants THREE times; a fourth block class sharing
  // its phase would be the fourth. Maintenance already set the precedent: a
  // different plan kind gets its own phase and its own validator.
  phase?: 'base' | 'build' | 'peak' | 'taper' | 'foundation' | 'base_build' | 'walk_run_start' | 'maintenance_restoration' | 'maintenance_base'
  badge?: 'deload' | 'holiday' | 'race'
  sessions: Partial<Record<'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun', Session>>
  long_run_hrs: number | null
  weekly_km: number
  weekly_duration_mins?: number           // for time-based plans, alongside weekly_km
  tune_up_callout?: string                // L-01 — optional mid-build tune-up race suggestion

  /** GEN-FIX-10 (§8, 2026-08-06) — a reshape deliberately removed this week's
   *  quality session in response to a fatigue or efficiency signal. Records WHY
   *  the week no longer looks like a build week, so INV-PLAN-QUALITY-EXPECTED
   *  can tell an intentional downgrade from a generator defect.
   *
   *  AMENDED 2026-09-15 (Coaching Board S1-INJURY-DENOMINATOR-01, §90 Amendment
   *  1). This used to read "Set by the reshaper; never by generateRulePlan."
   *  That was a true statement of SCOPE when the generator had no deliberate
   *  downgrade path. It now has one: when §12's injury trim removes enough easy
   *  running to push a plan through §1's ceiling, the generator converts a
   *  quality session to easy and stamps this field with
   *  `trigger: 'injury_intensity_ceiling'`. §102's exemption keys on a RECORDED
   *  REASON, not on who recorded it, and a second absence-marker for the same
   *  meaning would be D-16. */
  quality_downgraded?: {
    trigger: string      // AdjustmentTrigger.type, e.g. 'ef_decline' | 'fatigue_accumulation'
    at:      string      // ISO timestamp
  }

  /** §116 Am. 17 — a build-up week a change has touched: its stated total, its runs' distance and its longest run as planned,
   *  and the trigger of each cut still standing. The ramp's growth rules read the planned size only when every cut is one the
   *  plan resumes from (`RESUMES_THE_RAMP`). Written once by `restateRampWeek`; `why` is empty when every cut is undone. */
  eased_from?: { km: number; run_km: number; longest_km: number; why: string[] }

  /** AI-DEPTH-07 — race-day result captured into the plan on the race week.
   *  Populated post-event (by an explicit log-result action; not by Strava
   *  webhooks). Consumed by AI-DEPTH-08 (post-race reshape) and any future
   *  retrospective surfaces. Null/undefined = race not yet run or not logged. */
  result_embedded?: RaceResult | null

  /** MAINT-02 — AI-generated weekly debrief for post-race maintenance weeks.
   *  PAID (gated by `maintenance_coaching`). One flat, factual sentence per §75
   *  voice register. Distinct from `theme` (rule-engine, no AIMark) so the render
   *  layer can mark only this AI copy. Absent when the enricher is skipped or fails
   *  (silent — ADR-006). Only ever populated on maintenance_restoration/base weeks. */
  coach_debrief?: string
  /** AI-PROVENANCE-01 — ENRICH-PARTIAL-01 reverted this week's copy to the rule
   *  engine's, so `meta.enrichment: 'applied_partial'` must not be read as
   *  "a model wrote this week". Set only by `revertWeekCopy`. */
  enrichment_reverted?: boolean

  /** MAINT-07 — §75 Phase 3 marker: the final `PHASE3_LAST_WEEKS` weeks of the
   *  maintenance block, where the app re-opens the forward conversation (the
   *  CA-03 goal ladder surfaces here and nowhere earlier — §67).
   *
   *  Deliberately NOT a third `phase` value: Phase 3 weeks ARE `maintenance_base`
   *  weeks in every training respect (same volume, same quality cap, same
   *  invariants) — only the surfacing differs. A separate phase string would have
   *  forced ~14 call sites that switch on `maintenance_restoration|maintenance_base`
   *  to learn a third case, for no training-load reason.
   *
   *  Absent on maintenance plans generated before MAINT-07 — read it through
   *  `isReengagementWeek()`, which falls back to deriving the window from the
   *  block's shape (no migration, no regeneration). */
  /** §47 Am.3 — §47 stepped this week's long run back. STRUCTURAL signal for
   *  `INV-PLAN-PEAK-STEPBACK-VOLUME`, which matched the coach-note string until
   *  2026-10-13 (D-17 label-based classification). Producer stamps, checker reads. */
  peak_stepback?: boolean
  reengagement?: boolean
}

/** AI-DEPTH-07 — race-day result envelope.
 *
 *  Captures both telemetry (splits, HR drift) and diagnostics (what worked,
 *  what broke, fueling outcome). Telemetry fields can be auto-populated from
 *  Strava / HealthKit on the race-week activity; diagnostic fields are
 *  runner-written reflection. All fields optional — partial captures are valid.
 *
 *  Lives on `Week.result_embedded` for the race week. Distinct from
 *  `meta.benchmark` (which is a forward-looking VDOT input, not a backward-
 *  looking outcome).
 */
export interface RaceResult {
  /** Finish time, formatted "h:mm:ss" or "mm:ss" (e.g. "4:32:17", "21:48"). */
  finish_time?: string
  /** Actual distance covered, km. May differ from the planned race_distance_km
   *  (course re-measure, partial-finish, DNF early). */
  distance_km?: number
  /** ISO date the race was run. May differ from plan.meta.race_date on rescheduled events. */
  date?: string
  /** Per-segment splits. Pace strings (e.g. "5:24 /km") + optional HR per split.
   *  Either per-km, per-mile, or per-named-segment depending on what the source provides. */
  splits?: Array<{ km: number; pace: string; hr?: number }>
  /** Average HR across the race, bpm. */
  avg_hr?: number
  /** Peak HR, bpm. */
  max_hr?: number
  /** Cardiac drift: % increase in HR between first and second half at comparable pace.
   *  Positive = drift up (typical); negative = strong even-effort. */
  hr_drift_pct?: number
  /** Runner-rated overall effort, 1–10. */
  rpe?: number
  /** High-level outcome bucket. Drives post-race reshape branching when AI-DEPTH-08 ships. */
  outcome?: 'on_target' | 'off_target' | 'dnf' | 'pb'
  /** §75 Layer 5 — what the athlete wants from the maintenance period that follows.
   *  Captured in the post-plan review; scales the base-anchored maintenance volume.
   *  Absent = 'tick_over' (the conservative default). Never inferred from a next race. */
  maintenance_intent?: 'rest' | 'tick_over' | 'stay_sharp'
  /** Free-form runner reflection — sole field for unstructured notes. */
  notes?: string
  /** Fueling outcome — what worked, what didn't, where it broke down.
   *  Used by AI-DEPTH-08 to propose `fueling_protocol` updates for future plans. */
  fueling_outcome?: string
  /** Pacing/strategy outcome — went out hard, even split, faded at km X, etc.
   *  Used by AI-DEPTH-08 to propose `run_walk_strategy` or pacing adjustments. */
  strategy_outcome?: string
  /** Free-form: what specifically went well. */
  what_worked?: string
  /** Free-form: what specifically broke. */
  what_broke?: string
}

/**
 * GEN-FIX-02 — enrichment provenance, widened 2026-09-03.
 *
 * Terminal success: 'applied'. Terminal by-design: 'skipped' (free tier).
 * In-flight: 'pending' (a SAVED plan reading this is the N8 save race).
 *
 * The four `failed_*` states are mutually exclusive and each names a different
 * owner, so a failure can be triaged from the row alone rather than by reading
 * logs. Bare 'failed' is legacy — written before 2026-09-03, never written by
 * current code, retained only so historical rows still parse.
 * See lib/plan/schema.ts for the per-state definitions.
 */
export type EnrichmentStatus =
  | 'applied'
  // ENRICH-PARTIAL-01 (2026-09-04) — enrichment applied, then one or more WEEKS
  // were reverted to rule copy because their copy introduced a violation. The
  // athlete has voice on every other week. Distinct from 'applied' so the
  // partial is visible, and from 'failed_invalid_copy' so a partial revert is
  // not read as a total loss of voice.
  | 'applied_partial'
  | 'skipped'
  | 'pending'
  | 'failed_no_api_key'
  | 'failed_api_error'
  | 'failed_unparseable'
  | 'failed_invalid_copy'
  | 'failed'
  // 🔴 THESE TWO WERE IN THE ZOD ENUM AND IN PRODUCTION ROWS AND NOT IN THIS UNION
  // (found by code review, 2026-11-08). `skipped_plan_kind` has been written by
  // `stagedRacePlan.ts`, `getRunningPlan.ts` and the staged producer since 2026-10-10;
  // `skipped_rebuild` arrived with REBUILD-STAMP-ENRICHMENT-01. The schema accepted both,
  // the database holds both, and the type said neither existed — so a consumer writing
  // `plan.meta.enrichment === 'skipped_plan_kind'` fails `tsc`, and an exhaustive switch
  // silently has no arm for a value that is live. It is also what forced the
  // `as never as { meta: Record<string, unknown> }` casts at the stamp call sites, which
  // are now gone.
  //
  // ⚠️ `lib/plan/enrichmentStateUnion.test.ts` holds the Zod enum and this union equal in
  // BOTH directions, because one of them drifting is invisible until a consumer needs it.
  | 'skipped_plan_kind'
  | 'skipped_rebuild'

export interface PlanMeta {
  // Core identity
  athlete: string
  handle: string
  race_name: string
  race_date: string
  race_distance_km: number
  charity: string
  plan_start: string
  quit_date: string

  // HR profile
  /** Optional — ABSENT when the runner has no resting HR, never 0.
   *  §14 takes the %MaxHR branch when it is missing (PLAN-RESTING-HR-ZERO-01).
   *  It was `resting_hr: number` (required) while `schema.ts` required it
   *  POSITIVE — the type forced a value the schema forbade, and `rhr ?? 0` was
   *  the only thing that satisfied both. It satisfied neither honestly: three
   *  live plans failed PlanSchema on exactly this field. */
  resting_hr?: number
  /**
   * 🔴 OPTIONAL SINCE `MAXHR-AGE-ABSENT-01` (Coaching Board 2026-11-17). A runner with no age
   * AND no stored max has no max at all — §50's every "estimate from age" arm needs an age, and
   * the old engine supplied one by fabricating 30 in the wizard. 📐 10 of 16 ageless runners
   * carry no max, 1 of them with a plan built on that fabrication.
   *
   * ⚠️ ABSENT, NEVER ZERO. `hr_derived_max == null` is the escape hatch
   * `INV-PLAN-ZONE-LABEL-HAS-PRESCRIPTION` already tests for, and §14 Amendment 2 asks for the
   * field to stay absent so effort governs rather than a number nobody derived.
   */
  max_hr?: number
  /**
   * ⚠️ OPTIONAL SINCE `MAXHR-AGE-ABSENT-01` — it is derived from `max_hr`, so where there is no
   * max there is no ceiling. ABSENT, never 0: a zero easy cap reads as "run slower than
   * walking" to every consumer that compares against it, and `race-times` was already burned
   * by exactly that (`meta.resting_hr = 0` gave a 187 bpm runner an aerobic floor of 112).
   */
  zone2_ceiling?: number

  // Plan metadata
  version: string
  last_updated: string
  notes: string

  // Plan-level display default — 'distance' assumed if absent (legacy compat)
  primary_metric?: PrimaryMetric

  // Athlete profile — stored so R20 reshaper can operate without re-asking the user
  fitness_level?: 'beginner' | 'intermediate' | 'experienced'
  goal?: 'finish' | 'time_target'
  target_time?: string                    // e.g. "4:30:00" — only if goal = time_target
  days_available?: number
  training_style?: 'predictable' | 'variety' | 'minimalist' | 'structured'
  hard_session_relationship?: 'avoid' | 'neutral' | 'love' | 'overdo'
  motivation_type?: 'identity' | 'achievement' | 'health' | 'social'
  injury_history?: string[]               // e.g. ["achilles", "knee"]
  injury_recency?: GeneratorInput['injury_recency']
  terrain?: 'road' | 'trail' | 'mixed'

  // Generator metadata
  generated_at?: string                   // ISO timestamp of generation
  generator_version?: string              // e.g. "1.0"
  generator_input?: GeneratorInput        // PV2-A/§1 — full input, for byte-exact replay

  // R18 — confidence score produced at generation time (INV-PLAN-008: PAID only)
  confidence_score?: number               // 1–10
  confidence_risks?: string[]             // e.g. ["low base volume", "tight timeline"]

  // R23 — hybrid generation fields
  tier?: 'free' | 'trial' | 'paid'       // tier at which plan was generated
  compressed?: boolean                    // true if available weeks < ideal minimum for this distance
  coach_intro?: string                    // PAID only — enricher-generated intro paragraph (2–3 sentences + confidence)
  plan_intro?: string                     // FREE first-plan only — CA-01 one-line "why this plan" taste of Kit's voice (Haiku, ~1–2 sentences). Distinct from coach_intro; never co-exists with it.

  // GEN-FIX-02 — enrichment provenance. Any `failed_*` value means the user holds
  // rule-engine output (silent fallback, ADR-006); 'pending' on a SAVED plan means
  // the client persisted before final_plan arrived (N8 save race). Absent =
  // pre-GEN-FIX-02. Bare 'failed' is legacy (pre-2026-09-03) and never written by
  // current code — see lib/plan/schema.ts for what each failure state means.
  enrichment?: EnrichmentStatus

  /**
   * ADR-020 Option A — the gap classification `composePlanWithFoundation`
   * computed at generation time (`classifyGap` in lib/plan/foundationBlock.ts):
   * 'none' (<7 days, no block), 'auto' (7-28 days, block added automatically —
   * already reflected in `weeks`), 'choice' (>28 days: the block is added only
   * when `foundation_decision` is 'add', which the wizard asks at the race-date
   * step since FOUNDATION-AT-DATE-STEP-01). Inline union rather than an imported
   * GapClass to avoid a circular import (foundationBlock.ts imports
   * GeneratorInput/Week FROM this file).
   */
  foundation_gap_class?: 'none' | 'auto' | 'choice'


  // R24 — VDOT / zone model fields
  age?: number                            // athlete age at time of generation
  age_declined?: boolean                  // the runner chose "I'd rather not say" (PROFILE-BIRTH-YEAR-REQUIRED-01); a record only
  vdot?: number                           // Jack Daniels VDOT score (raw, benchmark-derived) — matches Daniels' published tables
  vdot_training_anchor?: number           // discounted VDOT used to derive training paces (CoachingPrinciples §10)
  goal_pace_per_km?: string               // e.g. "5:04 /km" — target race pace, not a training zone
  /** §120 Amendment 1 — the HM goal anchor was WITHHELD: the runner's goal pace
   *  sits past their own CV pace, so `hm_pace_intervals` was never offered and
   *  the peak quality slot fell through to other work. Ratified behaviour with a
   *  cost declared at the sitting (30.0% of grid sessions lose the row). Stamped
   *  because it previously left no trace, which is why
   *  `INV-PLAN-PEAK-RACE-SPECIFIC-REACHED` had to park 20.1% of HM plans as debt. */
  hm_goal_anchor_withheld?: boolean
  /** §120 Amendment 2 (GOAL-PACE-REACHABLE-01) — present when the stated goal is past `GOAL_PACE_MAX_STRETCH_PCT` beyond
   *  current race fitness, so no goal-pace work is prescribed. `gap_pct` is the gap, one decimal. */
  goal_pace_withheld?: { gap_pct?: number; /** §120 Am. 4: `measured` (Am. 2, a benchmark) or `estimated` (Am. 4, the fitness-level CV); absent on plans before 2026-12-10, which are measured */ basis?: 'measured' | 'estimated' }
  /** §120 Amendment 4 — on every unbenchmarked time-target plan: the CV pace (min/km) the withholding decision was made against. */
  goal_pace_estimate?: { cv_min_per_km: number }
  /** RECAL-CHECKER-PAST-WEEKS-01 — the fitness a plan's earlier weeks were priced at, one entry per time trial that moved
   *  it, oldest first: weeks up to `until_week` kept the paces of these VDOTs (null: priced from the level table), so the
   *  checker judges each week at its own. The first entry is the fitness the plan's distances were sized at. */
  prior_pricing?: { until_week: number; vdot: number | null; vdot_training_anchor: number | null }[]
  /** §120 Amendment 2 — the withholding DECISION, recorded on every benchmarked time-target plan built since 2026-10-27,
   *  with the VDOT it was made at. Absent on older plans, which is how the validator tells them apart. */
  goal_pace_reach?: { gap_pct: number; vdot: number; /** set only when a STARTED plan is patched: the decision applies from this week, and earlier weeks keep what the runner was given */ from_week?: number; /** RECAL-GOAL-REACH-DECLINE-01: the week a time trial first withheld goal pace from a goal-paced plan; never moved by a later trial, so the weeks between it and `from_week` are known to be priced at an earlier trial's race pace */ declined_from_week?: number; /** RECAL-GOAL-REACH-DECLINE-01: the anchor VDOT (to 0.01) of every trial that priced declined work, oldest first; a plan with no `prior_pricing` has no other record of which fitness the weeks between `declined_from_week` and `from_week` carry */ declined_vdots?: number[]; /** future weeks the runner kept as they were (moved sessions), treated like history */ kept_weeks?: number[]; /** built with §80 Am. 2's race-day opening; absent on older plans */ race_day?: boolean }
  recalibration_weeks?: number[]          // week numbers where a benchmark re-test is scheduled
  recalibrations_applied?: number[]       // PV2-H — recalibration weeks whose TT result has been applied (so the prompt fires once)
  benchmark?: BenchmarkInput              // stored so recalibration can reference original

  // R23 rebuild — VDOT conservatism + returning runner + compressed flag
  vdot_discount_applied_pct?: number     // total VDOT discount (3% default + 5% if benchmark stale)

  // H-06 — peak vs base overload classification (CoachingPrinciples §23)
  volume_profile?: 'build' | 'maintenance'  // 'build' when peak ≥ 110% of W1; else 'maintenance'
  volume_constraint_note?: string         // human-readable explanation when 'maintenance'

  // M-05 — replace single `compressed` boolean with persona-aware classification.
  // (CoachingPrinciples §31)
  compression_classification?: 'optimal' | 'appropriate_for_persona' | 'constrained_by_inputs'

  // Difficulty band (CoachingPrinciples §44 amendment + §31) — ordinal demand
  // label on every generated plan. FREE (SLT 2026-08-18). Distinct from the PAID
  // numeric confidence score: this is a *pre-generation feasibility* read of the
  // runner's chosen timeline/constraints, derived only from prep-time margin +
  // compression_classification. Never a percentage (Coaching Board veto). The
  // refusal tier is the §44 block, which throws before a plan exists.
  // `difficulty_note` is present only for 'demanding' / 'very_demanding' — a
  // one-line honest statement of what makes the plan a real ask (mirrors
  // volume_constraint_note). 'comfortable' needs no explanation.
  difficulty_band?: 'comfortable' | 'demanding' | 'very_demanding'
  difficulty_note?: string

  /** SC-06 / CD-16 — the runner's stated target pace is faster than the interval
   *  pace their benchmark supports, so the sessions labelled VO2max are prescribed
   *  SLOWER than the sessions labelled race pace. The plan cannot be executed as
   *  written by both pace and heart rate. Set pre-generation from inputs (target
   *  vs benchmark), so it stays inside the §44 band's SLT boundary — a feasibility
   *  read of the runner's chosen goal, not a quality judgement on the plan.
   *  `INV-PLAN-INTENSITY-ORDERING` requires that a plan containing the inversion
   *  surfaces it: the board's ruling is "reconcile it or be honest about it". */
  goal_beyond_measured_fitness?: boolean
  training_age?: TrainingAge             // stored for R20 reshaper
  returning_runner_allowance_active?: boolean  // true if 15%/3wk allowance applied
  fresh_return_active?: boolean                  // true if M-02 layoff start-fraction applied

  // 2026-04-28 / M-02 — communicate the returning-runner / fresh-return
  // allowance to the runner. CoachingPrinciples §51. Format mirrors
  // volume_constraint_note: a single human-readable diagnosis + what was
  // scaled and why. Present only when the corresponding allowance fired.
  returning_runner_note?: string

  /** VOL-SHORTFALL-01 / §40c — a life-first constraint (currently
   *  `max_weekday_mins`) suppressed the peak week by at least
   *  VOLUME_SHORTFALL_NOTE_THRESHOLD_PCT below the volume curve's intent.
   *
   *  The constraint WINS — this states the cost, it does not change the plan.
   *  Same pattern as volume_constraint_note (§52) and long_run_shortfall_note
   *  (§80): a diagnosis plus the lever that would change it. Present only when
   *  the shortfall clears the threshold. */
  volume_shortfall_note?: string

  /** Measured peak-week shortfall (%) attributable to the weekday cap, present
   *  whenever that cap is materially binding — including BELOW the note
   *  threshold. Diagnostic, not runner-facing: it is what makes §40c's honesty
   *  obligation mechanically checkable, since an invariant cannot recompute a
   *  counterfactual after generation. */
  volume_shortfall_pct?: number

  // 2026-04-28 / L-03 — HR data fallback surface (CoachingPrinciples §50).
  // hr_zone_method names which of the four fallback levels was used; non-Karvonen
  // methods carry hr_assumption_note. Estimated max is surfaced when computed
  // from age (Tanaka).
  // CoachingPrinciples §50. The last two added 2026-08-06 (GEN-FIX-05):
  //   observed_max                    — max came from device history, not a measured effort
  //   age_estimate_implausible_input  — supplied max rejected as implausible; Tanaka used
  // D2 (2026-08-06) — present only when the VDOT and volume signals disagreed.
  // `fitness_level` is then the conservative answer (drives volume and caps);
  // this is the higher one (drives the quality-session allowance only).
  // §80 (D3) — present when LONG_RUN_CAP_MINUTES stopped the peak long run
  // reaching the finish-goal duration floor. An honest statement of what the
  // plan cannot give, rather than a silent shortfall.
  // D4 (2026-08-06) — `compressed` conflated two unrelated facts and was true
  // for nearly every plan, including ones with weeks to spare. These are the
  // two things it meant; `compressed` is now a deprecated OR of them.
  time_compressed?: boolean      // fewer calendar weeks than the distance's minimum
  volume_constrained?: boolean   // the volume ramp never reached target peak

  long_run_shortfall_note?: string

  /**
   * CoachingPrinciples §57 Amendment (FOUNDATION-LONG-RUNWAY-01, Coaching Board
   * 2026-09-15) — whole weeks between today and the first week the plan covers,
   * AFTER the foundation block has taken what it can.
   *
   * STAMPED, not recomputable. `today` is generation-time state `validatePlan`
   * never receives, exactly as the volume curve is for `volume_shortfall_pct`.
   * Without the stamp the invariant could only check the note's presence against
   * nothing. Absent when the plan was generated without composition (scripts,
   * the generator's own validation tail) — the invariant is silent then.
   */
  uncovered_runway_weeks?: number
  /** The honest note for those weeks. Present iff `uncovered_runway_weeks` is at
   *  or above `FOUNDATION_UNCOVERED_WEEKS_NOTE_THRESHOLD`. */
  uncovered_runway_note?: string
  /**
   * CoachingPrinciples §119 Amendment 1 (DELOAD-PLAN-OPENING-01, Coaching Board
   * 2026-10-06) — the recovery weeks whose PRECEDING loading run is shorter than
   * `MIN_LOADING_BLOCK_WEEKS`, which the placement SEARCH could not relocate.
   *
   * STAMPED, not recomputable, for the same reason as `uncovered_runway_weeks`
   * above: the search's feasibility depends on the phase map held at generation
   * time, and `validatePlan` never receives it. Recomputing from `plan.weeks`
   * would answer a different question — whether the run is short (visible) —
   * never whether a compliant placement EXISTED (not visible).
   *
   * Empty/absent means the search succeeded or there was nothing to fix.
   */
  short_opening_block_weeks?: number[]
  /** The honest note for those weeks (§34, §40c). Present iff
   *  `short_opening_block_weeks` is non-empty. */
  short_opening_block_note?: string
  /** WIZARD-ADJUSTED-FOR-YOU-01 (§135) — what the plan changed because of the runner's own
   *  answers, stamped by the planner WHERE each rule fired and only when it changed this plan.
   *  Read by the plan preview's answers readback. Never inferred from the input afterwards. */
  adjustments?: PlanAdjustment[]
  /** §34/§106 — present when the delivered peak falls below the runner's stated
   *  weekly volume and no more specific note (volume_constraint / maintenance)
   *  already covers it. Names the binding constraint and the lever (§40c). */
  peak_shortfall_note?: string
  /** §34/ADR-022 — present when a training week's DELIVERED rise exceeds the
   *  applicable weekly cap because the race-anchored long run cannot be trimmed.
   *  Names the week and what to do with it. */
  load_residual_note?: string
  /** INJURY-PEAK-JUMP-01 — the week the ramp check flagged. Present only on notes written from the
   *  checks' verdict (from 2026-10-28); the plan screen shows the note only when it is set, so an older
   *  stored note, written by the predicate that over-declared, stays unshown as it always was. */
  load_residual_week?: number
  /** PLAN-NOTE-MULTIWEEK-RAMP-01 — EVERY week the ramp checks warn, each with the scope its declaration speaks to.
   *  Read only through `loadResidualWeekScope` (lib/plan/loadResidualNote.ts). Absent on plans stored before it. */
  load_residual_weeks?: { week: number; scope: 'week' | 'non_long' }[]

  fitness_intensity_level?: 'beginner' | 'intermediate' | 'experienced'
  /** GATE-INTENSITY-OVERRIDE-01 (2026-12-06) — §79's ASSESSED intensity, stamped only when the runner's declaration
   *  moved the built level away from it. `storedPlanInput` feeds it back as the assessment, so a re-judged or rebuilt
   *  plan applies §89's veto to what was assessed, not to what was declared. */
  fitness_intensity_assessed?: 'beginner' | 'intermediate' | 'experienced'
  /**
   * CoachingPrinciples §79 — the level the runner selected in the wizard, as
   * distinct from `fitness_level` (the STRUCTURAL level the engine actually
   * built volume from) and `fitness_intensity_level` (the allowance used for
   * quality). Stamped so `INV-PLAN-USER-LEVEL-NO-UPWARD-TONNAGE` can compare
   * declaration against structure without re-running the assessment, and so a
   * plan records what the runner was told they were getting.
   */
  fitness_level_declared?: 'beginner' | 'intermediate' | 'experienced'
  /**
   * CoachingPrinciples §79 — the `peakKm` the engine actually built the volume
   * curve from (`peakKmByLevel[structural]`). Stamped so
   * `INV-PLAN-USER-LEVEL-NO-UPWARD-TONNAGE` can check the real guarantee exactly
   * instead of inferring it from delivered weekly volume.
   *
   * Delivered `weekly_km` is NOT a proxy for this: the curve cap applies to the
   * volume sequence, while actual session sums run above it (a 100 km plan on a
   * 72 km structural band delivers a 108 km peak — long-run-dominated ultra
   * weeks, nothing to do with any declaration). Measuring the proxy produced 115
   * false violations before this field existed.
   */
  peak_km_target?: number
  /**
   * CoachingPrinciples §53 — one entry per quality-session pick: how many
   * catalogue rows were ELIGIBLE for it (engine-measured, at selection time).
   *
   * `INV-PLAN-QUALITY-VARIETY-FULL-PLAN` uses it to keep its cap satisfiable:
   * with `k` picks drawn from a pool of `p` rows, some row must appear at least
   * `ceil(k/p)` times, and D-21 holds that an unsatisfiable principle is a defect
   * in the principle rather than in the plan.
   *
   * Per-pick rather than a plan-level pool size, because the pool varies by phase
   * and the union hides the binding constraint — a finish-goal marathon has 3
   * threshold rows in build but only 2 in peak/taper.
   *
   * Never inferred from the rows the plan actually used: that would let a lazy
   * rotation excuse its own repetition.
   */
  quality_pool_sizes?: number[]
  fitness_signal_note?: string
  /** §44 Am. 3 — the goal pace is SLOWER than the runner's own easy ceiling. */
  goal_below_easy_ceiling?: boolean
  goal_below_easy_ceiling_note?: string
  // §40b Amendment 2 (CB-TERRAIN-01) — set when meta.terrain ∈ TERRAIN_EFFORT_GOVERNS
  // (trail/mixed). Tells the runner to let effort/HR lead off-road and treat the
  // pace targets as a road reference. Same family as volume_constraint_note — a
  // stamped plan-level note, asserted present by INV-PLAN-TERRAIN-EFFORT-NOTE-DECLARED.
  terrain_effort_note?: string
  // §96 / HSR-INERT-01 (2026-09-09) — brand-routed honesty line. Set when the runner
  // declared `hard_session_relationship: 'love'` but has not yet earned love's full
  // structural effect (peak-LR stretch + §47 back-to-back exception are `5yr+`-gated
  // tissue-tolerance judgements — CB-HSR-01 ruled the gate CORRECT). Tells the runner
  // the preference is noted and the plan earns intensity with training history, rather
  // than silently discarding it. Copy, not coaching — no invariant (would re-derive the
  // trigger; see the anti-duplication note at the stamp site).
  hard_pref_note?: string
  // §79 (HR-MAX/returning-runner, 2026-08-31) — progressive intensity re-entry.
  // When active, VO2max intervals + hill reps are withheld for the opening
  // `intensity_reentry_weeks` while tissue tolerance rebuilds. Asserted by
  // INV-PLAN-RETURNING-INTENSITY-REENTRY.
  intensity_reentry_active?: boolean
  intensity_reentry_weeks?: number

  // §89 (2026-09-06) — experience-gated quality onset. True when the runner was
  // demonstrably ready (experienced intensity + real base + deep training age +
  // regular recent structured work + not returning/fresh/injured) and got a
  // SHORTER (still all-easy) base so quality starts ~2 weeks sooner. Asserted by
  // INV-PLAN-EARLY-ONSET-GATED.
  early_quality_onset?: boolean
  /**
   * §116 (P-16) — this plan IS a base-build on-ramp: a standalone plan whose
   * weeks carry `phase: 'base_build'`, which the runner follows to completion
   * before §111 is asked again on re-declared volume.
   *
   * ⚠️ Distinct from a §57 foundation block, which is a gap-filler prepended
   * to a race plan. Same week SHAPE, different object, different validator.
   */
  base_build_onramp?: boolean
  /**
   * §117 — this marathon plan prepares the runner to FINISH with prescribed
   * walk breaks, not to run it continuously. Set by the engine, never asked:
   * a runner who has told their friends they are running a marathon will not
   * tick a box saying otherwise, and asking would filter out the cohort it
   * exists for. Read by `INV-PLAN-RUNWALK-PRESCRIBED`.
   */
  finish_goal_run_walk?: boolean
  /**
   * §117 Amendment 4 (MARA-LR-SHAPE-SEAM-01, 2026-09-23) — the run-walk
   * PRESCRIPTION, unbundled from the PEAK REDUCTION.
   *
   * 🔴 §117 bundled two things: a lower peak (which lowers §111's door) and a
   * run-walk instruction (which makes the lower peak honest). A runner with a
   * §12 volume-capped injury history needs the SECOND and not the first —
   * their door is already open, because the cap lowered their peak for them.
   *
   * MEASURED: for a knee-history beginner the delivered peak long run tracks
   * §117's peak monotonically — 34→13km, 38→14, 42→15, 46→16, 50→17, 52→17,
   * 56→19. At §117's peak of 34 they land at 13km, below the 17km bound, and
   * are REFUSED. At the standard peak they get 17km, VALID, 0 errors — the
   * plan §80 Am.2 ruled correct. **They paid the peak reduction and received
   * nothing for it.**
   *
   * So: `finish_goal_run_walk` means THE PEAK WAS REDUCED.
   * `run_walk_prescribed` means THE SESSIONS CARRY THE INTERVAL. The first
   * implies the second; the second does not imply the first.
   */
  run_walk_prescribed?: boolean
  /** §79 Amendment 5 — WHY the intensity re-entry window opened. Stamped by the
   *  producer so `INV-PLAN-REENTRY-NOTE-MATCHES-CAUSE` can check the rendered
   *  copy against the cause without recomputing the predicate (a checker that
   *  shares the producer's logic cannot catch the producer being wrong). */
  intensity_reentry_cause?: 'returning' | 'user_raised' | 'early_onset'
  /** §18 Amendment (FREQ-SILENCE-01) — set when weekly volume, not the runner's
   *  stated availability, is what caps the number of running days. Declares an
   *  existing deliberate behaviour (`MIN_KM_PER_TRAINING_DAY`); changes none. */
  frequency_constraint_note?: string
  /**
   * §91 — how many all-easy §57 foundation weeks the generator KNEW would be
   * prepended, decided at generation time by `plannedFoundationWeeks`. Credited
   * against the base-phase on-ramp floor and read by `INV-PLAN-ONRAMP-FLOOR`,
   * which must give the same answer before and after composition.
   */
  foundation_weeks_planned?: number

  /**
   * §98 (CB-ONSET-YIELD-01) — the §1 yield ladder's decision, stamped ONLY when
   * the ladder actually acted (a §89-gated plan that breached §1 at full
   * benefit). Absent on the 84% of gated plans that comply untouched.
   *
   * `rungs` — weeks of base given back (0 = fell through to the ungated plan).
   * `bound` / `effective` — the ungated runner's effective on-ramp and this
   * plan's, both counted as §91 counts it (base + foundation weeks). Stamped so
   * INV-PLAN-ONSET-YIELD-BOUNDED can check the §91 non-monotonicity guarantee
   * from a single plan, without regenerating a hypothetical ungated one.
   */
  onset_yield?: { rungs: number; bound: number; effective: number }
  /** §79 Amendment 2 — the intensity re-entry window is active and this plan
   *  carries no VO2max/hill work at all. Omission is a legitimate prescription
   *  (§5, Seiler: "either commit to it properly in the build, or do not do it")
   *  but it must be DECLARED, never a silent by-product of §53's rotation. */
  intensity_reentry_omission_note?: string
  /** §95 Amendment 1 — the position-2 deload preference gave way to §1's
   *  ceiling, so placement reverted to §87's. Honesty flag: the plan may carry
   *  a position-2 deload and that was a decision, not an accident. */
  deload_position2_yielded?: boolean

  hr_zone_method?: 'karvonen' | 'karvonen_estimated_max' | 'percent_of_max' | 'percent_of_estimated_max'
                 | 'observed_max' | 'age_estimate_implausible_input' | 'age_estimate_max_floor'
                 // MAXHR-AGE-ABSENT-01 (Coaching Board 2026-11-17) — §50's table says "estimate
                 // max from age" in every arm that could help and never said what to do with NO
                 // age. These are that answer: one where the max is real but uncheckable, one
                 // where nothing is derivable at all (§14 Am. 2).
                 | 'max_unguarded_no_age' | 'no_hr_no_age'
  hr_assumption_note?: string
  hr_estimated_max?: number
  // §50 asymmetry (HR-MAX-01) — the max HR the zones were actually built on, and
  // the provenance of the supplied max ('observed' | 'user_confirmed'; absent when
  // no max was supplied or the value was unattributed). The invariant asserts a
  // plan never rests on a device/unattributed max below hr_estimated_max.
  hr_derived_max?: number
  hr_max_source?: 'observed' | 'user_confirmed'
  /**
   * ADR-026 §8 — which derivation produced this plan's quality HR bands. `'anchor'` means the
   * band is the pace prescription re-expressed in heart rate (§84 Amendment 2); ABSENT means the
   * plan predates the release and carries zone-table bands.
   *
   * ⚠️ READ BY `applyHrToPlan` TO KEEP THE MIGRATION FORWARD-ONLY. The band change is prompted,
   * never silent, and a band moves no day, swaps no session and changes no volume — so ADR-012's
   * magnitude test cannot see it. Without this stamp an unrelated HR correction would migrate a
   * live runner's plan by +16 bpm with no notice.
   */
  hr_band_source?: 'anchor'
  /** §84 Amendment 3 — on an unbenchmarked plan, the VDOT the level pace table implies, read for the HR band ONLY.
   *  Not a measurement: `vdot` stays absent at generation. Absent on a plan generated with a benchmark and on any plan
   *  built before 2026-12-16; kept after a later time trial, where it is stamped as `hr_band_vdot` on the sessions not re-priced. */
  vdot_band_estimate?: number
  /** §136 — paced from the no-race-time level table with its interval pace derived from the threshold pace. New plans only. */
  level_paced?: true

  // 2026-04-28 / H-01 — prep-time validation surface (CoachingPrinciples §44).
  // 'ok' on adequately-resourced plans, 'warned' on plans generated under an
  // acknowledged warn-status timeline. Block-status inputs never reach plan
  // construction (PrepTimeError surfaces at the entry point).
  prep_time_status?: 'ok' | 'warned'
  prep_time_warning?: string
  prep_time_alternatives?: string[]
  prep_time_weeks_available?: number
  prep_time_weeks_required_ok?: number

  // CoachingPrinciples §52 (low-day extension) — days-availability gate.
  // 'ok' on adequately-resourced plans, 'warned' on plans generated under
  // an acknowledged sub-recommended days/wk. Block-status inputs never
  // reach plan construction (DaysAvailableError surfaces at the entry point).
  // (`days_available` itself is already declared above as part of the
  // athlete profile; surfaced here only as warning/alternatives.)
  days_available_status?: 'ok' | 'warned'
  days_required_ok?: number
  days_available_warning?: string
  days_available_alternatives?: string[]

  // Audit trail of automatic post-pass corrections the engine made to honour
  // coaching rules (e.g. V1 simultaneous-stimulus split, V2 vo2max onset
  // shift; V5's stimulus escalation was deleted 2026-11-29, §5 Am. 3). One entry per rule fired —
  // human-readable, intended for debugging and post-hoc review.
  rule_adjustments?: RuleAdjustment[]

  // ENGINE-04 — taper recalibration (CoachingPrinciples §68).
  // Set when taper volumes are re-anchored to actual functional peak.
  taper_recalibrated_at?:     string   // ISO timestamp of recalibration
  functional_peak_km?:        number   // actual functional peak used as anchor
  planned_peak_km_at_recal?:  number   // original planned pre-taper volume (for coach card)

  // MAINT-06 — post-race maintenance is its OWN plan object, not weeks appended
  // to the race plan (§75). When the race completes, the race plan is archived as
  // completed and the active plan becomes a standalone maintenance plan carrying
  // this marker. `plan_kind` absent/'race' = a normal goal-race plan.
  // §116/§118 — `base_build` was written at runtime by `generateBaseBuildPlan`
  // and `generateGetRunningPlan` for its whole life while absent from this union,
  // so every writer went through an `as unknown as Plan['meta']` cast and no
  // reader could narrow on it. `validateStoredPlan` dispatches on this field, and
  // a dispatch keyed on a value the type does not admit is a dispatch nobody can
  // type-check.
  plan_kind?:        'race' | 'maintenance' | 'base_build'
  source_race_name?: string   // maintenance plan: the race it follows (for copy + next-goal)
  /**
   * AUDIT-MAINTENANCE-KIND-01 (2026-10-09) — the three arguments
   * `validateMaintenanceBlock(weeks, baseWeeklyKm, injured, sourceRunDays)` needs,
   * stamped so a STORED maintenance plan can be re-validated by its own
   * constitution rather than by the race-plan validator.
   *
   * 🔴 WHY THEY HAD TO BE STAMPED. `maintenance.ts:432` already validates
   * correctly at construction, where all three are in scope. The daily audit reads
   * rows out of the database, and `baseWeeklyKm` is NOT derivable from a stored
   * plan: it is the race plan's base volume and it drives §75's
   * `VOLUME_CEILING_PCT_OF_BASE` hard cap, so deriving it from the maintenance
   * weeks would measure the weeks against themselves.
   *
   * ⚠️ `injured` and the run-day count ARE recoverable from the inherited
   * `generator_input` (the route spreads `...plan.meta`), but they are stamped
   * beside the one that is not — a validator reconstructing two of three inputs
   * from one place and the third from another is how the `distance_km ?? 0` family
   * starts.
   *
   * ⚠️ Absent on any maintenance plan generated before this. `validateStoredPlan`
   * falls back rather than guessing a ceiling. Measured 2026-10-09: **0
   * maintenance plans in production**, so this reaches 100% of the future
   * population and strands nobody — the rare case where new-plans-only is complete.
   */
  source_base_weekly_km?: number
  source_run_days_per_week?: number
  source_injured?: boolean
  source_race_distance_km?: number  // maintenance plan: race distance (drives next-goal ladder)
  source_race_date?: string         // maintenance plan: ISO date the source race was run — drives "N weeks post-race" coaching recency (ADR-013). Carried from the race plan's race_date before it's cleared.
  source_race_outcome?: string      // maintenance plan: on_target | dnf | ...
  source_finish_time?: string       // maintenance plan: finish time (next-goal achievement line)
  maintenance_transition_seen?: boolean  // maintenance plan: one-time "after the race" announcement acknowledged
}

/** §135 — one adjustment the planner made because of the runner. `injuries` holds the runner's
 *  own labels for the history entries that triggered the rule. */
export type PlanAdjustment =
  | { kind: 'masters_recovery'; recovery_weeks: number; standard_recovery_weeks: number }
  | { kind: 'no_hills'; injuries: string[] }
  | { kind: 'weekly_cap'; injuries: string[] }

/** Audit entry for a post-pass rule that fired during plan generation. */
export interface RuleAdjustment {
  rule: string                   // e.g. 'V1-volume-quality-split'
  violation: string              // human-readable description of what was wrong
  resolution: string             // what was done about it
  weeks_affected: number[]       // 1-indexed week numbers
}

/** Pre-plan buffer guidance — present when prep_time_weeks_available significantly
 *  exceeds prep_time_weeks_required (CoachingPrinciples §44 extension).
 *  Informational only — not a session block. */
export interface PrePlanGuidance {
  buffer_weeks: number
  guidance: string
  /** Approximate ISO date range, e.g. "2026-01-05 → 2026-03-30". */
  week_estimate: string
}

export interface Plan {
  meta: PlanMeta
  /** Phase distribution — present on R23+ plans; absent on legacy gist plans. */
  phases?: Phase[]
  weeks: Week[]
  /** Optional pre-plan buffer guidance — emitted when buffer > threshold. */
  pre_plan?: PrePlanGuidance
}

export interface StravaActivity {
  id: number
  name: string
  type: string
  sport_type: string
  start_date: string
  distance: number        // metres
  moving_time: number     // seconds
  elapsed_time: number    // seconds
  total_elevation_gain: number
  average_heartrate?: number
  max_heartrate?: number
  average_speed: number
  suffer_score?: number
}

export interface UserProfile {
  id: string
  email: string
  full_name?: string
  strava_refresh_token?: string
  created_at: string
}

// ── ADR-019's derived main set: what `resolveMainSet` produces and `Session.derived_set` stores ──
// Moved here from lib/plan/resolveMainSet.ts (ADR027-B7-PACKAGE-BOUNDARY, 2026-12-05) so the plan
// contract imports nothing from the engine.
/** One step, with everything the runner needs to execute it. No anchors remain. */
export interface DerivedStep {
  role: 'work' | 'recovery' | 'transition'
  modality: 'run' | 'jog' | 'walk' | 'stand' | 'hike'
  terrain?: 'flat' | 'uphill' | 'downhill' | 'rolling'
  /** Human-readable length: "3 min", "1000 m", "to the bottom of the hill". */
  length: string
  /** Resolved pace band, or null when the step is deliberately effort-governed. */
  pace: string | null
  /** How to read `pace` — a band to hit, an upper limit, or a lower limit. */
  pace_mode?: 'target' | 'ceiling' | 'floor'
  zone?: string
  rpe?: number
  advance: 'auto' | 'manual'
  note?: string
  /** The step's target in words, for a step that has no pace, zone or RPE to state (RUNWALK-STEPS-01: "Brisk walk"). */
  cue?: string
}

export interface DerivedBlock {
  repeat: number
  label?: string
  steps: DerivedStep[]
}

export interface DerivedSet {
  version: 2
  blocks: DerivedBlock[]
  /** RUNWALK-STEPS-01: a §117 run-walk set, derived at read time. Its steps carry the run/walk glyph pair (§21b Am.4c). */
  kind?: 'run_walk'
}
