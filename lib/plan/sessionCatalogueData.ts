// FREE — infrastructure
//
// ⚖️  COACHING DOCTRINE FILE. This is the canonical catalogue of concrete
// sessions the engine is allowed to prescribe. Changes to what a runner can
// be given require a Coaching Board review (ADR-017, INV-COACH-001).
// Enforced by .claude/hooks/coaching-guard.py.
//
// SOURCE OF TRUTH (SC-00, 2026-08-20 — was previously mis-stated).
// This constant IS the runtime source of truth. It is not a mirror.
//
// The Supabase `session_catalogue` table is RETIRED and read by nothing.
// It was seeded once (supabase/migrations/20260425_session_catalogue.sql,
// 14 rows) and then diverged: this file gained `goal_pace_sharpener`,
// `hm_pace_long_run`, and taper eligibility on `tempo_continuous`, none of
// which were ever migrated. Every plan ever generated came from this file.
// Do not re-point the engine at the table — as it stands that would empty
// the 5K and 10K taper (zero eligible rows → the engine falls through to an
// unnamed inline label with no purpose, structure or coach's voice).
//
// Why the file and not the table (ADR-010 amended 2026-08-20):
// - A table is invisible to the coaching-guard hook. Prescription could be
//   changed by a SQL update with no board review — an INV-COACH-001 hole.
// - Keeps `lib/plan/ruleEngine.ts` a pure function of its inputs, with no
//   network dependency on a path that must never fail (ADR-006, ADR-009).
// The cost, accepted: catalogue changes require a deploy.

import { GENERATION_CONFIG } from './generationConfig'
import { workAnchorsOf } from './sessionStructureV2'

export type CatalogueCategory =
  | 'aerobic' | 'threshold' | 'vo2max' | 'race_specific' | 'ultra_specific'

export type CatalogueFitness = 'beginner' | 'intermediate' | 'experienced'

export interface SessionCatalogueRow {
  id:                   string
  name:                 string
  category:             CatalogueCategory
  purpose:              string
  phase_eligibility:    Array<'base' | 'build' | 'peak' | 'taper'>
  distance_eligibility: Array<'5K' | '10K' | 'HM' | 'MARATHON' | '50K' | '100K'>
  fitness_level_min:    CatalogueFitness
  /**
   * CB-BEGINNER-CATALOGUE-01 (2026-09-19) — the UPPER bound on who may be
   * prescribed this row. Optional; absent means "no upper bound", which is
   * every row that existed before this field, so adding it is inert.
   *
   * ⚠️ WHY IT EXISTS, MEASURED. `fitness_level_min` means "and everyone above":
   * the filter is `FITNESS_RANK[row.fitness_level_min] <= userRank`, and the
   * §53 rotation is least-used-first, so a NEW row starts at usage 0 and is
   * picked FIRST by the cohorts it was not written for. Probe, 2026-09-19:
   * adding one beginner-eligible row changed **2,324 of 5,940 parity cases
   * (39.1%) — 0 of 1,980 beginner plans and ~59% of intermediate AND
   * experienced plans.** The exact inverse of the intent.
   *
   * So a row written FOR a cohort must be scopeable TO that cohort. Sims at the
   * sitting: this is the honest mechanism, because it says "this row is for
   * this runner" rather than dropping a soft row into everyone's rotation.
   *
   * ⚠️ NOT a general tiering system, and deliberately not. LOWERING an existing
   * row's `fitness_level_min` is measured byte-for-byte free (it cannot enter a
   * pool it was already in), so that remains the preferred route and this field
   * is only for a row that would otherwise leak upward.
   */
  fitness_level_max?:   CatalogueFitness
  /** GOALPACE-5K-01 (§22 Am.3) — offered ONLY on a §22 goal-paced week or in the taper. A row that exists to
   *  carry goal pace must not be picked as the plan's first structured session, which stays at threshold
   *  before the half-way line (CB-BEGINNER-CATALOGUE-01). Read by `buildWeekSessions`. */
  goal_week_only?:      true
  // §53 (CAT-ULTRA-THIN-01) — optional per-row weekly-volume floor. A row is
  // ineligible in a week carrying less than this many km. Used by threshold_ladder
  // to gate its ~24 min of threshold work on volume rather than a fitness label.
  min_weekly_km?:       number
  /** §19 Amendment 2 (S9-ONE-REP-01) — the same-stimulus row delivered instead when this rep-scaled row would be sized
   *  below `REP_ROW_MIN_REPS` reps. Read by `makeQualitySession`. Only a row the board has ruled the same adaptation
   *  (§19 Am., CD-1-MILE-CRUISE-01) may be named here, and it must not name a sibling of its own. */
  one_rep_sibling?:     string
  /**
   * ADR-027 B3 D3 (Coaching Board 2026-11-22) — "row lists become a row attribute, not a list in
   * the checker". Each of the three below replaces a `new Set([...])` that was written out in two
   * or three modules at once, where nothing held the copies equal.
   *
   * 🔴 THE FIXED-SHAPE LIST HAD TWO MEMBERSHIPS WHEN THIS WAS WRITTEN: the producer
   * (`ruleEngine.ts`) listed four rows, both checkers listed two. The attribute carries the
   * PRODUCER's four, because the producer's is the true statement — two board rulings put
   * `hm_pace_intervals` (CB-HMPACE-SIZING-01) and `mp_blocks` (MP-BLOCKS-ONE-BLOCK-01) there
   * deliberately — and the move is measured inert for the checkers, which fall out at the
   * distance step before the membership is consulted. See `CHECK-FIXED-SHAPE-DISTANCE-STEP-01`
   * for the blind spot that makes it inert, which this attribute makes attributable rather than
   * fixing.
   */
  /** This row's main set is summed from its OWN steps rather than taking the flat quality share. */
  sized_from_steps?:    true
  /** §88 — a continuous fast-float VO2max shape: the recovery step is prescribed as a ceiling. */
  continuous_vo2?:      true
  /** §88 — and this row's float is RUN, not jogged. `intervals_rolling`'s alone; a 30-30 jogs. */
  float_is_run?:        true
  difficulty_tier:      number
  main_set_structure:   Record<string, unknown>
  /**
   * SC-09 / CD-17a — one parameterised row rather than three near-identical
   * ones. The label template renders the parameter ("Hill reps — 45s" /
   * "Hill reps — 90s") so §53's variety rule, which counts LABELS, still works
   * from a single entry with one set of voice copy.
   *
   * A parameter is a DIAL SETTING, not a different session: every variant must
   * share this row's `category`. A 3-minute hill rep is a threshold stimulus on
   * a gradient — a different session, which gets its own row and its own board
   * ruling (CD-17a addendum, 2026-08-20).
   */
  parameterisation?: {
    name_template: string
    /**
     * How the engine picks between variants (CB-CAT-02, 2026-09-04).
     *
     * `'rotation'` (default) — `weekN % variants.length`. Variants are a
     * VARIETY dial: 45s and 90s hill reps are different sessions to run and
     * alternating them is deliberate (McMillan), so rotation is preserved for
     * every row that does not opt out.
     *
     * `'dose'` — pick the variant whose own work minutes land closest to this
     * runner's fitness x phase target. For a fixed-shape row (a pyramid) the
     * variant IS the dose, and rotation makes it the one thing in the plan that
     * ignores the band. Opt-IN precisely so it cannot silently convert a
     * variety dial into a load increase (Seiler: "if everyone converges on the
     * longest variant you have raised the load and called it selection").
     */
    select_by?: 'rotation' | 'dose'
    variants: Array<{ label_suffix: string; values: Record<string, number> }>
  }
  intensity_zones:      string[]
  typical_duration_min: number
  typical_duration_max: number
  is_free_tier:         boolean
  coach_voice_notes:    string | null
}

export const V1_SESSION_CATALOGUE: SessionCatalogueRow[] = [
  {
    id: 'aerobic_steady', name: 'Steady aerobic', category: 'aerobic',
    purpose: 'Build the aerobic engine. Most of the work happens here.',
    phase_eligibility: ['base', 'build'],
    distance_eligibility: ['5K', '10K', 'HM', 'MARATHON', '50K', '100K'],
    fitness_level_min: 'beginner', difficulty_tier: 1,
    main_set_structure: { type: 'continuous', zone: 'Z2' },
    intensity_zones: ['Z2'],
    typical_duration_min: 30, typical_duration_max: 50, is_free_tier: true,
    coach_voice_notes: 'Boring is the point. If it feels productive, slow down.',
  },
  {
    id: 'aerobic_hills', name: 'Aerobic with hills', category: 'aerobic',
    purpose: 'Aerobic work with elevation. Effort, not pace, is the metric.',
    phase_eligibility: ['base', 'build'],
    distance_eligibility: ['5K', '10K', 'HM', 'MARATHON', '50K', '100K'],
    fitness_level_min: 'intermediate', difficulty_tier: 2,
    main_set_structure: { type: 'continuous', zone: 'Z2', terrain: 'hills' },
    intensity_zones: ['Z2'],
    typical_duration_min: 40, typical_duration_max: 60, is_free_tier: true,
    coach_voice_notes: 'Hills lie. Watch the effort, not the pace.',
  },
  {
    id: 'fartlek_unstructured', name: 'Unstructured fartlek', category: 'aerobic',
    purpose: 'Free-play surges within an aerobic run. Wakes the legs without a structured stress.',
    phase_eligibility: ['base'],
    distance_eligibility: ['5K', '10K', 'HM', 'MARATHON', '50K', '100K'],
    fitness_level_min: 'intermediate', difficulty_tier: 2,
    main_set_structure: { type: 'fartlek', zone_base: 'Z2', zone_surge: 'Z3' },
    intensity_zones: ['Z2', 'Z3'],
    typical_duration_min: 40, typical_duration_max: 40, is_free_tier: true,
    coach_voice_notes: 'Pick a tree. Run to it. Recover. No watch.',
  },
  {
    // CB-BEGINNER-CATALOGUE-01 — lowered to `beginner` alongside
    // `progressive_tempo`. WHY A SECOND ROW AND NOT JUST THE FIRST: measured
    // with only `progressive_tempo` lowered, a beginner marathon time-target
    // plan received it TEN TIMES (weeks 8-17, 19). `MIDWEEK_QUALITY_LADDER`
    // excludes `race_specific`, so marathon's midweek rotation can only ask for
    // threshold, and a pool of one row means the same session every week —
    // which is CAT-DEPTH-01's symptom reappearing for the cohort the founder
    // ranks first. §53 would NOT have caught it: its cap is
    // max(fraction, pigeonhole), and one row picked ten times satisfies the
    // pigeonhole arm. Sizes off THRESHOLD_WORK_TARGET_MINS, so the beginner
    // dose added for `progressive_tempo` already covers it — no new config.
    id: 'tempo_continuous', name: 'Continuous tempo', category: 'threshold',
    purpose: 'Sustained sub-threshold work. Builds the ceiling.',
    // CD-2/§36 — taper-eligible so a finish-goal taper has a second honest
    // threshold flavour to alternate with progressive_tempo (§6 keep intensity,
    // cut volume). Previously the only taper variety came from goal_pace_sharpener,
    // which is a time-target-only tool now correctly gated out of finish tapers.
    phase_eligibility: ['build', 'peak', 'taper'],
    distance_eligibility: ['5K', '10K', 'HM', 'MARATHON', '50K', '100K'],
    fitness_level_min: 'beginner', difficulty_tier: 3,
    // Coaching Board 2026-09-03 — v2, scaling: 'fixed'. Genuinely new shape (one
    // continuous block, single sustained pace — not reps, not a progression),
    // but the DOSE is the same threshold work band already ruled correct for
    // the reps-scaled rows: 20-30 continuous minutes at T-pace is a completely
    // standard threshold prescription, so this reuses
    // GENERATION_CONFIG.THRESHOLD_WORK_TARGET_MINS rather than a new constant.
    // Content unchanged (still "same pace at the end as at the start"); only
    // the sizing mechanism moves off the flat volume-share formula.
    main_set_structure: {
      version: 2,
      sizing: { scaling: 'fixed' },
      blocks: [{
        repeat: 1,
        // Block label doubles as the §22 goal-pace shape word
        // (goalPaceShapeWord reads blocks[0].label) — 'sustained' matches the
        // v1 word this row carried before migrating, so "MARATHON-pace
        // sustained" stays "MARATHON-pace sustained" rather than falling back
        // to the generic 'intervals', which is wrong for a continuous,
        // non-reps effort (found via golden-snapshot review before shipping).
        label: 'sustained',
        steps: [
          { role: 'work', modality: 'run', length: { kind: 'parameter', param: 'work_secs' },
            target: { kind: 'pace', anchor: 'T', mode: 'target' }, advance: 'auto',
            note: 'Sustainable. Same pace at the end as at the start.' },
        ],
      }],
    },
    intensity_zones: ['Z3'],
    typical_duration_min: 20, typical_duration_max: 40, is_free_tier: true,
    coach_voice_notes: 'Sustainable. Same pace at the end as at the start.',
  },
  {
    id: 'tempo_cruise', name: 'Cruise intervals', category: 'threshold',
    purpose: 'Threshold work in repeats. Same effort on rep 3 as rep 1: that is the test.',
    phase_eligibility: ['build'],
    distance_eligibility: ['5K', '10K', 'HM', 'MARATHON', '50K', '100K'],
    fitness_level_min: 'intermediate', difficulty_tier: 3,
    // Coaching Board 2026-09-03 — v2, scaling: 'reps'. Same mechanism already
    // shipped for tempo_cruise_short (identical shape, longer rep — 10 min vs
    // 5 min, the stimulus identity per the row's own purpose text). Sized via
    // the existing THRESHOLD_WORK_MIN/MAX/TARGET_MINS band (pacedRepPlan) —
    // no new config.
    main_set_structure: {
      version: 2,
      sizing: { scaling: 'reps' },
      blocks: [{
        repeat: { kind: 'parameter', param: 'reps' },
        label: 'reps',
        steps: [
          { role: 'work', modality: 'run', length: { kind: 'duration', secs: 600 },
            target: { kind: 'pace', anchor: 'T', mode: 'target' }, advance: 'auto',
            note: 'Threshold effort: comfortably hard, not a race pace.',
            goal_pace_note: 'Goal pace. Even splits, and the last rep no faster than the first.' },
          { role: 'recovery', modality: 'jog', length: { kind: 'duration', secs: 120 },
            target: { kind: 'pace', anchor: 'E', mode: 'ceiling' }, advance: 'auto',
            note: 'Two minutes jog. Full recovery before the next rep.' },
        ],
      }],
    },
    intensity_zones: ['Z3'],
    typical_duration_min: 30, typical_duration_max: 45, is_free_tier: true,
    coach_voice_notes: 'Rep three is the test. Not rep one.',
  },
  {
    // SC-04 / CD-15 (2026-08-20) — threshold work sized for a runner racing 5K
    // or 10K. `tempo_cruise` above is 10-minute reps, written marathon-first;
    // five-minute reps suit the shorter-race runner and the four-day week.
    //
    // McMillan's binding amendment: band the rep at 4–12 minutes rather than
    // fixing it at five, because variety across a block matters more than any
    // single rep length. The v1 schema cannot express a band (that is SC-08),
    // so the band is delivered ACROSS ROWS for now: this row's 5-minute reps
    // and `tempo_cruise`'s 10-minute reps both sit inside 4–12, and the §53
    // variety rule alternates them. Collapse to one parameterised row when the
    // v2 structure lands.
    //
    // NAME MUST STAY DISTINCT from `tempo_cruise` ("Cruise intervals"). Two
    // rows sharing a name would break the §53 variety count (it counts labels)
    // and the display-time structure join (it matches on name — SC-08).
    id: 'tempo_cruise_short', name: 'Cruise intervals — short', category: 'threshold',
    purpose: 'Threshold work in repeats, sized for a 5K or 10K. The test is rep four, not rep one.',
    phase_eligibility: ['build', 'peak'],
    distance_eligibility: ['5K', '10K'],
    fitness_level_min: 'intermediate', difficulty_tier: 3,
    // Coaching Board 2026-09-03 — v2, scaling: 'reps', generalising SC-08's
    // VO2max pattern to threshold. Rep length (5 min at T-pace) is the
    // stimulus identity, already fully specified in this row's v1
    // description; rep COUNT is now the dose, supplied by the engine from
    // THRESHOLD_WORK_TARGET_MINS — not the flat 18%-of-weekly path, which
    // could size this session incoherently with its own structure (see
    // tenk_pace_intervals below for the measured case).
    main_set_structure: {
      version: 2,
      sizing: { scaling: 'reps' },
      blocks: [{
        repeat: { kind: 'parameter', param: 'reps' },
        label: 'reps',
        steps: [
          { role: 'work', modality: 'run', length: { kind: 'duration', secs: 300 },
            target: { kind: 'pace', anchor: 'T', mode: 'target' }, advance: 'auto',
            note: 'Threshold effort: comfortably hard, not a race pace.',
            goal_pace_note: 'Goal pace. Even splits, and the last rep no faster than the first.' },
          { role: 'recovery', modality: 'jog', length: { kind: 'duration', secs: 90 },
            target: { kind: 'pace', anchor: 'E', mode: 'ceiling' }, advance: 'auto',
            note: 'Ninety seconds jog. Shake it out.' },
        ],
      }],
    },
    intensity_zones: ['Z3'],
    typical_duration_min: 25, typical_duration_max: 40, is_free_tier: true,
    coach_voice_notes: 'Rep four is the test. Not rep one.',
  },
  {
    id: 'progressive_tempo', name: 'Progressive tempo', category: 'threshold',
    purpose: 'Gradual ramp from aerobic to threshold. Trains discipline at the start, honesty at the end.',
    phase_eligibility: ['build', 'peak', 'taper'],
    distance_eligibility: ['5K', '10K', 'HM', 'MARATHON', '50K', '100K'],
    fitness_level_min: 'beginner', difficulty_tier: 3,  // CB-BEGINNER-CATALOGUE-01: lowered, measured parity-IDENTICAL
    // Coaching Board 2026-09-03 — v2, scaling: 'fixed'. Not a reps shape (there
    // is nothing to repeat — one continuous effort that changes character as it
    // goes), so it does not use pacedRepPlan's WORK_MIN/MAX/TARGET band pattern.
    // Sized directly by GENERATION_CONFIG.PROGRESSIVE_TEMPO_MAIN_MINS (fitness ×
    // phase), split into three equal-length sequential steps — first third
    // easy (Z2, hold back), middle third the honest transition (no single pace
    // anchor describes a moving target, so its target is the zone band 'Z2-Z3'
    // rather than a false-precision pace), final third at threshold (T-anchor).
    // Distinguishes itself from threshold_ladder — structurally identical shape
    // (one block, repeat 1, several sequential work steps, scaling: 'fixed') but
    // NOT part of this ruling's sizing — only by row id at the call site
    // (pacedRepPlan's category+scaling dispatch can't tell them apart; nothing
    // in the v2 schema marks "this is a progression, not a ladder").
    main_set_structure: {
      version: 2,
      sizing: { scaling: 'fixed' },
      blocks: [{
        repeat: 1,
        label: 'progression',
        steps: [
          { role: 'work', modality: 'run', length: { kind: 'parameter', param: 'third_secs' },
            target: { kind: 'pace', anchor: 'E', mode: 'ceiling' }, advance: 'auto',
            note: 'Hold back. This is the part that makes the last third honest.' },
          { role: 'work', modality: 'run', length: { kind: 'parameter', param: 'third_secs' },
            target: { kind: 'zone', zone: 'Z2-Z3' }, advance: 'auto',
            note: 'Let it rise. Don’t chase it.' },
          { role: 'work', modality: 'run', length: { kind: 'parameter', param: 'third_secs' },
            target: { kind: 'pace', anchor: 'T', mode: 'target' }, advance: 'auto',
            note: 'Threshold now. It should feel harder than the same pace would feel fresh.',
            goal_pace_note: 'Goal pace now. It will feel harder than it would fresh; hold it, don\'t chase it.' },
        ],
      }],
    },
    intensity_zones: ['Z2', 'Z3'],
    typical_duration_min: 25, typical_duration_max: 40, is_free_tier: true,
    coach_voice_notes: 'Hold back early. Finish honest.',
  },
  // ── Threshold ladder — audit §E.5, unblocked by the v2 schema ──────────────
  //
  // The audit specced this and marked it BLOCKED ON v2 CASE 1 (rep length
  // varying within a single set). v2 shipped today, so it can be expressed:
  // 3-5-8-5-3 minutes at threshold, jogged recovery between. One block, one
  // repeat, five different work steps — unsayable in v1, where a repeat set had
  // exactly one work step and a count.
  //
  // Adopted for ultras as well as the audit's list, on CAT-ULTRA-THIN-01: a
  // 100K build phase had three threshold rows to draw on across 24 weeks and
  // reached `progressive_tempo` seven times in seventeen quality sessions.
  //
  // `scaling: 'fixed'` — the ladder's SHAPE is the session. It does not stretch
  // with the runner's volume; a ladder with more rungs is a different workout.
  //
  // The audit asked for a volume guard (only eligible when the week supports
  // ~24 min of threshold work, roughly 45 km/week). That guard now EXISTS —
  // `min_weekly_km` below — so `fitness_level_min` is back to the true minimum
  // ('intermediate') and the proxy is retired (CAT-ULTRA-THIN-01, 2026-08-21).
  {
    id: 'threshold_ladder',
    sized_from_steps: true,
    name: 'Threshold ladder',
    category: 'threshold',
    purpose: 'Threshold work that changes shape as it goes. Rewards discipline early and honesty late.',
    phase_eligibility: ['build', 'peak'],
    distance_eligibility: ['10K', 'HM', 'MARATHON', '50K', '100K'],
    // §53 (CAT-ULTRA-THIN-01, Coaching Board 2026-08-21) — was `experienced`,
    // which the row's own comment admitted was a stand-in for a volume floor. The
    // gate is now the floor itself (`min_weekly_km`), so an intermediate marathon/
    // ultra runner at real volume reaches the ladder — widening a threshold pool
    // that was only two rows in peak/taper and forced one row past §53's cap.
    fitness_level_min: 'intermediate',
    min_weekly_km: GENERATION_CONFIG.THRESHOLD_LADDER_MIN_WEEKLY_KM,
    difficulty_tier: 3,
    main_set_structure: {
      version: 2,
      sizing: { scaling: 'fixed' },
      blocks: [
        {
          repeat: 1,
          label: 'ladder',
          steps: [
            { role: 'work', modality: 'run', length: { kind: 'duration', secs: 180 },
              target: { kind: 'pace', anchor: 'T', mode: 'target' }, advance: 'auto' },
            { role: 'recovery', modality: 'jog', length: { kind: 'duration', secs: 90 },
              target: { kind: 'pace', anchor: 'E', mode: 'ceiling' }, advance: 'auto' },
            { role: 'work', modality: 'run', length: { kind: 'duration', secs: 300 },
              target: { kind: 'pace', anchor: 'T', mode: 'target' }, advance: 'auto' },
            { role: 'recovery', modality: 'jog', length: { kind: 'duration', secs: 90 },
              target: { kind: 'pace', anchor: 'E', mode: 'ceiling' }, advance: 'auto' },
            { role: 'work', modality: 'run', length: { kind: 'duration', secs: 480 },
              target: { kind: 'pace', anchor: 'T', mode: 'target' }, advance: 'auto',
              note: 'The long rung. If the pace is going, it goes here: hold the effort, let the pace be what it is.' },
            { role: 'recovery', modality: 'jog', length: { kind: 'duration', secs: 90 },
              target: { kind: 'pace', anchor: 'E', mode: 'ceiling' }, advance: 'auto' },
            { role: 'work', modality: 'run', length: { kind: 'duration', secs: 300 },
              target: { kind: 'pace', anchor: 'T', mode: 'target' }, advance: 'auto' },
            { role: 'recovery', modality: 'jog', length: { kind: 'duration', secs: 90 },
              target: { kind: 'pace', anchor: 'E', mode: 'ceiling' }, advance: 'auto' },
            { role: 'work', modality: 'run', length: { kind: 'duration', secs: 180 },
              target: { kind: 'pace', anchor: 'T', mode: 'target' }, advance: 'auto' },
          ],
        },
      ],
    },
    intensity_zones: ['Z3'],
    typical_duration_min: 45,
    typical_duration_max: 60,
    is_free_tier: true,
    coach_voice_notes: 'Up and back down. The 8-minute rung is the honest one; everything before it should feel like restraint.',
  },
  // ── CB-CAT-01 (2026-09-04) — the intensive threshold end ─────────────────
  //
  // Every threshold row above this comment is T-pace with easy recovery,
  // differing only in rep shape. They are honestly all tier 3, because they are
  // one session written five ways — which is why a declared-experienced runner's
  // plan differed from an intermediate's by ONE rep in ONE week (CAT-DEPTH-01).
  // The dose bands scale ~20% with the declaration; rep lengths of 5-10 minutes
  // swallowed it. These rows are the tier-4 inventory that was missing.
  {
    id: 'tempo_over_under', name: 'Over-unders', category: 'threshold',
    purpose: 'Alternate just over and just under threshold. Trains lactate clearance while still running, not while resting.',
    phase_eligibility: ['build', 'peak'],
    distance_eligibility: ['5K', '10K', 'HM', 'MARATHON', '50K', '100K'],
    fitness_level_min: 'intermediate', difficulty_tier: 4,
    // Willy's condition (CB-CAT-01): tier 4 is not reachable on a dropdown
    // alone. §79 lets a declaration lift intensity, and this is the mechanical
    // floor that stops a 25 km/week runner ticking "experienced" into it.
    min_weekly_km: 35,
    main_set_structure: {
      version: 2,
      sizing: { scaling: 'reps' },
      blocks: [{
        repeat: { kind: 'parameter', param: 'reps' },
        label: 'reps',
        steps: [
          { role: 'work', modality: 'run', length: { kind: 'duration', secs: 180 },
            target: { kind: 'pace', anchor: 'CV', mode: 'target' }, advance: 'auto',
            note: 'The over, a notch past comfortably hard. A gear change, not a surge.' },
          { role: 'work', modality: 'run', length: { kind: 'duration', secs: 180 },
            target: { kind: 'pace', anchor: 'T', mode: 'target' }, advance: 'auto',
            note: 'The under, back to comfortably hard, without stopping. This half is the session.' },
          { role: 'recovery', modality: 'jog', length: { kind: 'duration', secs: 120 },
            target: { kind: 'pace', anchor: 'E', mode: 'ceiling' }, advance: 'auto',
            note: 'Two minutes easy before the next block.' },
        ],
      }],
    },
    intensity_zones: ['Z3', 'Z4'],
    typical_duration_min: 35, typical_duration_max: 55, is_free_tier: true,
    coach_voice_notes: 'The under is not the rest. That is the whole point of it.',
  },
  {
    // REP-UNITS-KM-01 (§19 Am., Coaching Board 2026-10-22): named for the prescription, "1600m", not "Mile". The engine
    // is unit-blind and 46 of 49 live runners are on km; the step row reads "1600m" for everyone (REP-UNITS-01). The id
    // keeps its old spelling: it is stamped on every existing plan and is never shown.
    // CD-1-MILE-CRUISE-01: the same stimulus as `tempo_cruise` by design; what separates them is the anchor.
    id: 'threshold_mile_repeats', name: '1600m repeats', category: 'threshold',
    purpose: 'Threshold reps over 1600m. The split tells you honestly whether the block has worked.',
    phase_eligibility: ['build', 'peak'],
    // Not 5K: a 1600 m rep is most of a 5K runner's race. They have
    // tempo_cruise_short for the same stimulus at a length that fits.
    distance_eligibility: ['10K', 'HM', 'MARATHON', '50K', '100K'],
    fitness_level_min: 'intermediate', difficulty_tier: 4,
    min_weekly_km: 40,
    // §19 Am.2 (S9-ONE-REP-01): a runner whose one 1600 m rep fills the dose band gets Cruise intervals instead.
    one_rep_sibling: 'tempo_cruise',
    main_set_structure: {
      version: 2,
      sizing: { scaling: 'reps' },
      blocks: [{
        repeat: { kind: 'parameter', param: 'reps' },
        label: 'reps',
        steps: [
          // 1600 m, not 1609. The rounding is 9 m — under three seconds at
          // threshold — and every runner and track in the product's markets
          // calls this distance a mile. ADR-015 owns how it DISPLAYS.
          { role: 'work', modality: 'run', length: { kind: 'distance', m: 1600 },
            target: { kind: 'pace', anchor: 'T', mode: 'target' }, advance: 'auto',
            note: 'Threshold, held. Rep three should look like rep one.',
            goal_pace_note: 'Goal pace, held. Rep three should look like rep one.' },
          { role: 'recovery', modality: 'jog', length: { kind: 'duration', secs: 90 },
            target: { kind: 'pace', anchor: 'E', mode: 'ceiling' }, advance: 'auto',
            note: '90 seconds. Deliberately short: clearance, not recovery.' },
        ],
      }],
    },
    intensity_zones: ['Z3'],
    typical_duration_min: 40, typical_duration_max: 60, is_free_tier: true,
    coach_voice_notes: 'No hiding in this one. Same pace on the last rep or the block has not worked.',
  },
  {
    id: 'threshold_pyramid', name: 'Pyramid', category: 'threshold',
    sized_from_steps: true,
    purpose: 'Rungs up and back down. Every rep feels different and all of them are threshold.',
    phase_eligibility: ['build', 'peak'],
    distance_eligibility: ['10K', 'HM', 'MARATHON', '50K', '100K'],
    fitness_level_min: 'intermediate',
    // TIER 3, NOT 4 — deliberately. A pyramid is variety, not difficulty: its
    // work minutes and its pace are the ladder's. Tiering it 4 to pad the
    // tier-4 pool is exactly the dishonesty CB-CAT-01 found in the tier field
    // to begin with. Over-unders and mile repeats are the tier-4 additions.
    difficulty_tier: 3,
    min_weekly_km: 30,
    // McMillan's condition (CB-CAT-01): whole minutes only. Two REAL variants
    // rather than continuous scaling — `scaling: 'rep_length'` is declared in
    // the v2 schema and read by NOTHING (dead, as four of the eight pace
    // anchors were), and scaling this shape continuously produces 1:07 / 2:14
    // / 3:21 rungs no runner can hold in their head.
    //
    // The rungs are PARAMETERS, not literals: a first pass authored both
    // variants over one hardcoded 1-2-3-4-3-2-1 structure, so the second
    // variant's label promised 2-3-4-5-4-3-2 and delivered the first. A
    // variant that does not change the session is a lie in the data, and §53
    // would have counted two labels for one session while doing it.
    parameterisation: {
      name_template: 'Pyramid — {param}',
      // CB-CAT-02 — the rungs ARE the dose here, so rotation would make this the
      // one session in the plan that ignores the runner's band.
      select_by: 'dose',
      variants: [
        // 1+2+3+4+3+2+1 = 16 min at threshold.
        { label_suffix: '1-2-3-4-3-2-1',
          values: { r1: 60,  r2: 120, r3: 180, r4: 240, h1: 30, h2: 60, h3: 90,  h4: 120 } },
        // 2+3+4+5+4+3+2 = 23 min. Recoveries stay half the rung they follow.
        { label_suffix: '2-3-4-5-4-3-2',
          values: { r1: 120, r2: 180, r3: 240, r4: 300, h1: 60, h2: 90, h3: 120, h4: 150 } },
      ],
    },
    main_set_structure: {
      version: 2,
      sizing: { scaling: 'fixed' },
      blocks: [{
        repeat: 1,
        label: 'pyramid',
        steps: [
          { role: 'work', modality: 'run', length: { kind: 'parameter', param: 'r1' },
            target: { kind: 'pace', anchor: 'T', mode: 'target' }, advance: 'auto', note: 'Rung one. Settle in: this is the pace you finish on.' },
          { role: 'recovery', modality: 'jog', length: { kind: 'parameter', param: 'h1' },
            target: { kind: 'pace', anchor: 'E', mode: 'ceiling' }, advance: 'auto', note: 'Half the rung. Every time.' },
          { role: 'work', modality: 'run', length: { kind: 'parameter', param: 'r2' },
            target: { kind: 'pace', anchor: 'T', mode: 'target' }, advance: 'auto', note: 'Up one.' },
          { role: 'recovery', modality: 'jog', length: { kind: 'parameter', param: 'h2' },
            target: { kind: 'pace', anchor: 'E', mode: 'ceiling' }, advance: 'auto', note: 'Jog.' },
          { role: 'work', modality: 'run', length: { kind: 'parameter', param: 'r3' },
            target: { kind: 'pace', anchor: 'T', mode: 'target' }, advance: 'auto', note: 'Up again.' },
          { role: 'recovery', modality: 'jog', length: { kind: 'parameter', param: 'h3' },
            target: { kind: 'pace', anchor: 'E', mode: 'ceiling' }, advance: 'auto', note: 'Jog.' },
          { role: 'work', modality: 'run', length: { kind: 'parameter', param: 'r4' },
            target: { kind: 'pace', anchor: 'T', mode: 'target' }, advance: 'auto', note: 'The top. Same pace as the first rung, not faster.' },
          { role: 'recovery', modality: 'jog', length: { kind: 'parameter', param: 'h4' },
            target: { kind: 'pace', anchor: 'E', mode: 'ceiling' }, advance: 'auto', note: 'Longest recovery of the session. Take all of it.' },
          { role: 'work', modality: 'run', length: { kind: 'parameter', param: 'r3' },
            target: { kind: 'pace', anchor: 'T', mode: 'target' }, advance: 'auto', note: 'Coming down. This is the honest one.' },
          { role: 'recovery', modality: 'jog', length: { kind: 'parameter', param: 'h3' },
            target: { kind: 'pace', anchor: 'E', mode: 'ceiling' }, advance: 'auto', note: 'Jog.' },
          { role: 'work', modality: 'run', length: { kind: 'parameter', param: 'r2' },
            target: { kind: 'pace', anchor: 'T', mode: 'target' }, advance: 'auto', note: 'Down again.' },
          { role: 'recovery', modality: 'jog', length: { kind: 'parameter', param: 'h2' },
            target: { kind: 'pace', anchor: 'E', mode: 'ceiling' }, advance: 'auto', note: 'Last jog.' },
          { role: 'work', modality: 'run', length: { kind: 'parameter', param: 'r1' },
            target: { kind: 'pace', anchor: 'T', mode: 'target' }, advance: 'auto', note: 'One to finish. Do not race it.' },
        ],
      }],
    },
    intensity_zones: ['Z3'],
    typical_duration_min: 40, typical_duration_max: 55, is_free_tier: true,
    coach_voice_notes: 'The top rung is not the hard one. The one on the way back down is.',
  },
  {
    id: 'intervals_classic', name: 'Classic VO2max', category: 'vo2max',
    purpose: 'Hard interval work targeting Z4–Z5. Builds peak capacity.',
    phase_eligibility: ['build', 'peak'],
    distance_eligibility: ['5K', '10K'],
    fitness_level_min: 'intermediate', difficulty_tier: 4,
    // SC-08 vo2max (Coaching Board 2026-08-21) — v2 with scaling: 'reps'. Rep
    // LENGTH is the stimulus identity (3 min = classic VO2max); rep COUNT is the
    // dose, supplied by the engine from the fitness×phase work band (never a
    // variant, never weekly volume). Work at the I anchor resolves to this
    // runner's pace, replacing the "Z4_Z5" label the runner used to see.
    main_set_structure: {
      version: 2,
      sizing: { scaling: 'reps' },
      blocks: [{
        repeat: { kind: 'parameter', param: 'reps' },
        label: 'reps',
        steps: [
          { role: 'work', modality: 'run', length: { kind: 'duration', secs: 180 },
            target: { kind: 'pace', anchor: 'I', mode: 'target' }, advance: 'auto',
            note: 'Three minutes at VO2max effort: about as hard as you could hold for ten minutes. Even splits; don\'t blow rep one.' },
          { role: 'recovery', modality: 'jog', length: { kind: 'duration', secs: 120 },
            target: { kind: 'pace', anchor: 'E', mode: 'ceiling' }, advance: 'auto',
            note: 'Full jog recovery. Let it come back before the next one.' },
        ],
      }],
    },
    intensity_zones: ['Z4', 'Z5'],
    typical_duration_min: 35, typical_duration_max: 50, is_free_tier: true,
    coach_voice_notes: 'Three minutes is long. Don\'t blow rep one.',
  },
  {
    id: 'intervals_short', name: 'Short VO2max', category: 'vo2max',
    purpose: 'Sharp speed work. Quick feet, controlled effort, even splits.',
    phase_eligibility: ['build', 'peak'],
    distance_eligibility: ['5K'],
    fitness_level_min: 'intermediate', difficulty_tier: 4,
    // SC-08 vo2max — v2, scaling: 'reps'. 400 m reps at the I anchor (was the
    // generic "3K pace" label). Count from the engine's work band.
    main_set_structure: {
      version: 2,
      sizing: { scaling: 'reps' },
      blocks: [{
        repeat: { kind: 'parameter', param: 'reps' },
        label: 'reps',
        steps: [
          { role: 'work', modality: 'run', length: { kind: 'distance', m: 400 },
            target: { kind: 'pace', anchor: 'I', mode: 'target' }, advance: 'auto',
            note: 'Quick feet, controlled. Even, not desperate.' },
          { role: 'recovery', modality: 'jog', length: { kind: 'duration', secs: 90 },
            target: { kind: 'pace', anchor: 'E', mode: 'ceiling' }, advance: 'auto',
            note: 'Ninety seconds jog. Shake it out.' },
        ],
      }],
    },
    intensity_zones: ['Z4', 'Z5'],
    typical_duration_min: 35, typical_duration_max: 50, is_free_tier: true,
    coach_voice_notes: 'Don\'t race your splits. Even, not desperate.',
  },
  {
    id: 'intervals_long', name: 'Long VO2max', category: 'vo2max',
    purpose: 'Race-pace 1Ks. The point is even splits, not heroic openers.',
    phase_eligibility: ['build', 'peak'],
    distance_eligibility: ['5K', '10K'],
    fitness_level_min: 'intermediate', difficulty_tier: 4,
    // SC-08 vo2max — v2, scaling: 'reps'. 1000 m reps at the I anchor (was the
    // generic "5K pace" label). Count from the engine's work band.
    main_set_structure: {
      version: 2,
      sizing: { scaling: 'reps' },
      blocks: [{
        repeat: { kind: 'parameter', param: 'reps' },
        label: 'reps',
        steps: [
          { role: 'work', modality: 'run', length: { kind: 'distance', m: 1000 },
            target: { kind: 'pace', anchor: 'I', mode: 'target' }, advance: 'auto',
            note: 'Even splits. Heroic openers ruin it.' },
          { role: 'recovery', modality: 'jog', length: { kind: 'duration', secs: 120 },
            target: { kind: 'pace', anchor: 'E', mode: 'ceiling' }, advance: 'auto',
            note: 'Full jog recovery between the kilometres.' },
        ],
      }],
    },
    intensity_zones: ['Z4', 'Z5'],
    typical_duration_min: 40, typical_duration_max: 55, is_free_tier: true,
    coach_voice_notes: 'Heroic openers ruin it. Even splits.',
  },
  // ── §88 (Coaching Board 2026-09-06) — VO2max dose granularity + a continuous
  // shape. Both category vo2max → §22-exempt via isVo2max, sized on the existing
  // VO2MAX_WORK band (SC-08), covered by INV-PLAN-VO2MAX-MAIN-SET-CAP and
  // INV-PLAN-STRUCTURED-SESSION-DURATION-COHERENT. Gated experienced + volume
  // (Willy) — the highest-turnover work in the catalogue.
  {
    id: 'intervals_30_30', name: 'Thirty-thirty', category: 'vo2max',
    continuous_vo2: true,
    purpose: 'Short on, short off, no stopping. The dose you can hold when three-minute reps are too blunt.',
    phase_eligibility: ['build', 'peak'],
    // 10K ONLY, not 5K — narrowed on the property sweep (§88). At 5K, I-pace ≈
    // race pace, so an I-anchored VO2 row is near-race-pace work the existing 5K
    // rows already cover, and adding it DISPLACES the "5K-pace" sessions that
    // carry §22's race-specific ratio → INV-PLAN-RACE-SPECIFIC-EXPOSURE-RATIO
    // fails (12 sweep plans). At 10K, I-pace is distinctly faster than 10K race
    // pace (≈ CV), so this is genuinely additive top-end work — 0 violations.
    // Same "what fits the race" scoping as intervals_short (5K-only) and
    // threshold_mile_repeats (excludes 5K). 5K eligibility would need §22's ratio
    // to credit 5K VO2max as race-specific — a separate board amendment.
    distance_eligibility: ['10K'],
    // Willy's gate (§88): fitness_level_min experienced + a volume floor, the
    // tier-4 "not reachable on a dropdown" mechanism. Floor is 35 (= over-unders),
    // NOT higher for the high rep count — rep COUNT is not the load. Its work-time
    // is the same 12–18 min VO2 band as every VO2max row, and a 30s rep is LOWER
    // peak stress than a 300/400/1000 m surge. A 40 floor conflated count with
    // load and (because selection-time weekly km runs below the displayed week)
    // starved the row to ~0% of plans — dead weight, which SC-05 forbids.
    fitness_level_min: 'experienced', difficulty_tier: 4,
    min_weekly_km: 35,
    // 30s rep DIVIDES the VO2 band finely (§338) — 24–36 reps span 12–18 min of
    // work in half-minute steps, so the fitness×phase target is reachable, not
    // approached. Count from the engine's work band; jog recovery, E ceiling.
    main_set_structure: {
      version: 2,
      sizing: { scaling: 'reps' },
      blocks: [{
        repeat: { kind: 'parameter', param: 'reps' },
        label: 'reps',
        steps: [
          { role: 'work', modality: 'run', length: { kind: 'duration', secs: 30 },
            target: { kind: 'pace', anchor: 'I', mode: 'target' }, advance: 'auto',
            note: 'Thirty seconds at VO2max effort: hard, but repeatable. Quick, not a sprint: you do this many times.' },
          { role: 'recovery', modality: 'jog', length: { kind: 'duration', secs: 30 },
            target: { kind: 'pace', anchor: 'E', mode: 'ceiling' }, advance: 'auto',
            note: 'Thirty seconds easy. Keep moving: the short float is the session.' },
        ],
      }],
    },
    intensity_zones: ['Z4', 'Z5'],
    typical_duration_min: 40, typical_duration_max: 55, is_free_tier: true,
    coach_voice_notes: 'It feels easy for the first ten. Then it does not. Hold the pace, not the pride.',
  },
  {
    id: 'intervals_rolling', name: 'Rolling reps', category: 'vo2max',
    continuous_vo2: true, float_is_run: true,
    purpose: 'Fast, then float, never stopping. Time at the top of the effort adds up across the whole set.',
    phase_eligibility: ['build', 'peak'],
    // 10K ONLY — same §22 race-specific-ratio reason as intervals_30_30 above.
    distance_eligibility: ['10K'],
    fitness_level_min: 'experienced', difficulty_tier: 4,
    min_weekly_km: 35,
    // The float is RUN, not jogged (E ceiling) — HR never fully drops, so
    // time-at-vVO2max accumulates continuously. Seiler's condition (§88): the
    // float is easy and it is meant, or the whole set is threshold in disguise.
    main_set_structure: {
      version: 2,
      sizing: { scaling: 'reps' },
      blocks: [{
        repeat: { kind: 'parameter', param: 'reps' },
        label: 'reps',
        steps: [
          { role: 'work', modality: 'run', length: { kind: 'distance', m: 300 },
            target: { kind: 'pace', anchor: 'I', mode: 'target' }, advance: 'auto',
            note: 'Three hundred metres hard. Smooth and fast, not a lunge.' },
          { role: 'recovery', modality: 'run', length: { kind: 'distance', m: 300 },
            target: { kind: 'pace', anchor: 'E', mode: 'ceiling' }, advance: 'auto',
            note: 'Three hundred metres easy, but keep running. The float is not a rest.' },
        ],
      }],
    },
    intensity_zones: ['Z4', 'Z5'],
    typical_duration_min: 40, typical_duration_max: 55, is_free_tier: true,
    coach_voice_notes: 'The float is not the rest. If you stop, it is a different session.',
  },
  // ── §88 Tier A (2026-09-06, CB Tier A ruling) — three more VO2/CV shapes ────
  // These are rows A4, A1, A5 of the same six-row Tier A ruling that shipped
  // intervals_30_30 + intervals_rolling. Same doctrine: enrich WHAT the single
  // build/peak quality slot can contain (§79, §53), add no session to any week.
  // Shipped 2026-09-06 alongside the first two (feature-registry / backlog
  // CAT-VO2-TIERA).
  {
    // A5 — CV intervals. Cruise-interval work at CRITICAL VELOCITY (~90% vVO2max),
    // a shade above threshold. Classified `threshold` on purpose (CB Tier A):
    // it is threshold-FAMILY for slot accounting, so it does NOT consume the ≤1
    // build VO2max slot (SC-07). Named "CV intervals", never "cruise/threshold" —
    // the pace sits ~5% above bare T, so a threshold LABEL would (correctly) trip
    // INV-PLAN-LABEL-MATCHES-PACE; the honest name is CV, and §85 shields the CV
    // anchor from §22's goal-pace override so "CV" never silently becomes goal pace.
    id: 'cv_intervals', name: 'CV intervals', category: 'threshold',
    purpose: 'Repeats at critical velocity: the pace just above your threshold. Raises the ceiling your threshold sits under.',
    phase_eligibility: ['build', 'peak'],
    distance_eligibility: ['5K', '10K', 'HM', 'MARATHON'],
    // Intermediate, like over-unders — a threshold-family session, not a VO2 one.
    fitness_level_min: 'intermediate', difficulty_tier: 4,
    min_weekly_km: 30,
    main_set_structure: {
      version: 2,
      sizing: { scaling: 'reps' },
      blocks: [{
        repeat: { kind: 'parameter', param: 'reps' },
        label: 'reps',
        steps: [
          // 4-min reps: at the floor of SC-04's 4–12 min threshold-rep band
          // (McMillan) and squarely in the standard CV/cruise-interval range.
          { role: 'work', modality: 'run', length: { kind: 'duration', secs: 240 },
            target: { kind: 'pace', anchor: 'CV', mode: 'target' }, advance: 'auto',
            note: 'Four minutes at critical velocity: a notch past comfortably hard, and controlled. Not flat out.' },
          { role: 'recovery', modality: 'jog', length: { kind: 'duration', secs: 90 },
            target: { kind: 'pace', anchor: 'E', mode: 'ceiling' }, advance: 'auto',
            note: 'Ninety seconds easy. Short: the point is to keep the ceiling pressure on.' },
        ],
      }],
    },
    intensity_zones: ['Z3', 'Z4'],
    typical_duration_min: 35, typical_duration_max: 55, is_free_tier: true,
    coach_voice_notes: 'Just above threshold, not a mile off it. If it turns into VO2max reps, you have changed the session.',
  },
  // ── SC-09 / CD-17a — hill repeats. THE FIRST v2 ROW. ──────────────────────
  //
  // Ruled CORRECT, unanimous. The engine's own stimulus ladder already had a
  // rung called "hills" (STIMULUS_RANK.hills = 3, between steady_aerobic and
  // tempo) that NOTHING in the catalogue could occupy. Adding this makes an
  // existing rule true rather than inventing one.
  //
  // Why the board wanted it: one of the highest-value sessions available to a
  // time-limited amateur — strength, economy and a VO2max-adjacent stimulus at
  // lower impact loading than flat intervals, and no track required. McMillan:
  // "self-limiting by gradient, effort-governed so it works on a day when the
  // legs are flat." Sims: bone stimulus at sub-maximal speed, specifically hard
  // to get elsewhere in a training week and specifically valuable perimenopause.
  //
  // ONE PARAMETERISED ROW, not three (see `parameterisation`).
  //
  // NO MANUAL REP ADVANCE — CD-17a struck the audit's `advance: "manual"`.
  // McMillan: "you are asking a runner to interact with their watch at the top
  // of every rep while breathing hard." Build from the ruling, not audit §E.3.
  //
  // EFFORT GOVERNS THE CLIMB, and that is deliberate: the work step carries
  // `target: { kind: 'effort' }` with NO pace. A pace up a hill is meaningless —
  // gradient decides it. This is the first session where effort is the primary
  // prescription rather than a supporting note (§41), which is why §19's
  // label-vs-pace check needs its effort-governed counterpart.
  //
  // The descent is PRESCRIBED, not left to the runner, and capped at easy pace.
  // Willy: the descent loads the knee hardest, and it is the reason the injury
  // exclusion matters MORE here, not less.
  {
    id: 'hill_reps',
    name: 'Hill reps',
    category: 'vo2max',
    purpose: 'Strength and running economy under load. Effort governs the climb; the watch does not.',
    phase_eligibility: ['build', 'peak'],
    // ⚠️ NARROWED FROM CD-17a's "5K through marathon" — 5K and 10K ONLY, because
    // those are the only distances that can REACH a vo2max-category row.
    //
    // Verified before shipping, not assumed: `preferredQualityCategory` gives
    // HM and MARATHON `threshold` in build (their signature focus is
    // ['threshold', 'race_specific'], and race_specific filters out of the
    // midweek ladder) and `race_specific`/`threshold` in peak. A vo2max row is
    // never selectable for them, so declaring the eligibility would ship DEAD
    // WEIGHT — precisely the defect SC-05 was created to fix ("the row would
    // have been dead weight as specced").
    //
    // Extending hills to HM/MARATHON is a real coaching ask — McMillan rates it
    // highly for exactly those runners — but it needs their signature focus
    // changed, which alters marathon prescription well beyond CD-17a. Filed as
    // a separate ruling rather than smuggled in via an eligibility array.
    // STILL 5K/10K ONLY, and the attempt to widen it is worth recording.
    //
    // CAT-ULTRA-THIN-01 (2026-08-20) ruled hill work should reach ultras, and
    // extending this row was the obvious move. The reachability check rejected
    // it: 50K and 100K focus on ['threshold', 'ultra_specific'], neither of
    // which is `vo2max`, so the row would have been DEAD WEIGHT — declared
    // eligible and never selectable. The same trap SC-05 named.
    //
    // The board's intent is served by `vert_hike_repeats` instead, which is
    // `ultra_specific` (so reachable) and is the better ultra session anyway:
    // power hiking, not VO2max reps, is what decides how a 100K finishes.
    distance_eligibility: ['5K', '10K'],
    fitness_level_min: 'intermediate',
    difficulty_tier: 3,
    parameterisation: {
      name_template: 'Hill reps — {param}',
      // Both variants are `vo2max` — that is the test for whether something is
      // a variant at all. The 3-minute rep from the audit's set is threshold
      // work on a gradient and is DEFERRED to its own row and ruling.
      variants: [
        { label_suffix: '45s', values: { rep_secs: 45, reps: 10 } },
        { label_suffix: '90s', values: { rep_secs: 90, reps: 8 } },
      ],
    },
    main_set_structure: {
      version: 2,
      sizing: { scaling: 'reps' },
      blocks: [
        {
          repeat: 1,
          label: 'to the hill',
          steps: [
            {
              role: 'transition', modality: 'run',
              length: { kind: 'to_landmark', landmark: 'hill_base' },
              // Ceiling, not a target: getting to the hill is not the session.
              target: { kind: 'pace', anchor: 'E', mode: 'ceiling' },
              advance: 'auto',
            },
          ],
        },
        {
          repeat: { kind: 'parameter', param: 'reps' },
          label: 'reps',
          steps: [
            {
              role: 'work', modality: 'run', terrain: 'uphill', grade_pct: [5, 8],
              length: { kind: 'parameter', param: 'rep_secs' },
              target: { kind: 'effort', rpe: 8 },
              advance: 'auto',
              note: 'Strong and controlled, not a sprint. The hill sets the pace.',
            },
            {
              role: 'recovery', modality: 'stand',
              length: { kind: 'open' },
              target: { kind: 'none' },
              advance: 'auto',
              note: 'Turn around, get your breath back. No rush.',
            },
            {
              role: 'recovery', modality: 'jog', terrain: 'downhill',
              length: { kind: 'mirror', of: 'previous_work' },
              target: { kind: 'pace', anchor: 'E', mode: 'ceiling' },
              advance: 'auto',
              note: 'Easy on the way down. The descent is where the damage happens.',
            },
          ],
        },
      ],
    },
    intensity_zones: ['Z4', 'Z5'],
    typical_duration_min: 35,
    typical_duration_max: 50,
    is_free_tier: true,
    coach_voice_notes: 'No track, no measured loop, no pace to chase. The gradient does the work; you just have to keep the effort honest and come back down slowly.',
  },
  {
    id: 'beginner_goal_pace_blocks', name: 'Goal-pace blocks', category: 'race_specific',
    purpose: 'Short blocks at goal pace inside an easy run. Teaches the pace without turning it into a race.',
    // CB-BEGINNER-CATALOGUE-01 (Coaching Board 2026-09-19). The ONE new row of
    // that ruling, and the only rung of the beginner ladder Zonna did not own.
    //
    // WHY IT HAD TO BE A NEW ROW RATHER THAN A LOWERED ONE. §22
    // (INV-PLAN-RACE-SPECIFIC-EXPOSURE-RATIO) raises a PER-SESSION error for
    // any second-half build/peak quality on a time-target plan that is not
    // `race_pace`. Lowering `progressive_tempo` alone would therefore have
    // taken the beginner time-target cohort from VACUOUSLY PASSING (no quality
    // at all) to FAILING. Its mixed-anchor exemption does not apply: that test
    // counts PACE-anchored work steps excluding E, and the progression's middle
    // third is a ZONE target, so its anchor set is {T} — size 1. §22 was not an
    // obstacle to route around; it was naming the right prescription.
    //
    // WILLY'S CONDITION OF APPROVAL — BLOCKS, NOT REPEATS. The recovery is an
    // easy RUN, not a standing jog, and the work steps are minutes rather than
    // a rep distance: "reps invite a beginner to race the recovery." This is
    // also what the coaching literature prescribes for a first-time marathoner
    // with a time goal — short goal-pace blocks embedded in a midweek run, not
    // intervals.
    //
    // SCOPED BEGINNER-ONLY via `fitness_level_max`, and that is load-bearing:
    // a new row with no upper bound was measured changing 2,324 of 5,940 parity
    // cases, 59% of intermediate and experienced plans and 0% of beginner ones.
    // Non-beginners already have `goal_pace_sharpener` and the pace rows.
    //
    // Named with "-pace" deliberately: `classifyStimulus` resolves race_pace
    // from the label, so the name is load-bearing for §22 (D-17's exception —
    // the stamp is preferred, and this row is stamped via catalogue_id, but the
    // label test is the live path for the stimulus classification).
    // HM AND MARATHON ONLY, and the restriction is measured rather than
    // stylistic. (1) The coaching basis is specifically the long-race one:
    // short goal-pace blocks inside a midweek run, for a first-timer who needs
    // to have FELT the pace. At 5K/10K a beginner's goal pace sits at or above
    // threshold, so blocks at it are not a first structured session. (2) At
    // 5K/10K the engine already relabels the tempo rows "5K-pace sustained" /
    // "10K-pace progression", which `classifyStimulus` reads as `race_pace`,
    // so §22's goal-pace requirement is satisfied there WITHOUT this row.
    // (3) Measured with 5K/10K included: 69 NEW §53 variety violations, because
    // a beginner has no threshold PACE ANCHOR, so the T-anchored tempo rows are
    // filtered out by CAT-ROW-ELIGIBILITY-01 and the eligible pool collapses to
    // this row alone, which then repeats.
    phase_eligibility: ['build', 'peak'],
    distance_eligibility: ['HM', 'MARATHON'],
    fitness_level_min: 'beginner', fitness_level_max: 'beginner', difficulty_tier: 2,
    main_set_structure: {
      version: 2,
      sizing: { scaling: 'reps' },
      blocks: [{
        repeat: { kind: 'parameter', param: 'reps' },
        label: 'blocks',
        steps: [
          { role: 'work', modality: 'run', length: { kind: 'duration', secs: 420 },
            target: { kind: 'pace', anchor: 'goal', mode: 'target' }, advance: 'auto',
            note: 'Settle into goal pace. It should feel controlled, not fast.' },
          { role: 'recovery', modality: 'run', length: { kind: 'duration', secs: 180 },
            target: { kind: 'pace', anchor: 'E', mode: 'ceiling' }, advance: 'auto',
            note: 'Keep running, easy. This is part of the session, not a break from it.' },
        ],
      }],
    },
    intensity_zones: ['Z3'],
    typical_duration_min: 30, typical_duration_max: 45, is_free_tier: true,
    coach_voice_notes: 'This is the pace you are aiming for. Learn what it feels like when it is easy.',
  },
  {
    id: 'beginner_goal_pace_reps', name: 'Goal-pace reps', category: 'race_specific',
    purpose: 'Short reps at goal pace with an easy jog between. Feel the pace in doses you can hold.',
    // GOALPACE-5K-01 (Coaching Board 2026-10-23, S1 amendment; founder signed off). A 5K or 10K
    // BEGINNER had no rep-structured row in any phase: their only quality rows were the two
    // continuous ones, so §22's goal-pace override turned them into 20-21 MINUTES CONTINUOUS at goal
    // pace, weekly (5K beginner: 12 of 12 grid plans; a real runner's W6 was 21 min at 5:36/km against
    // a measured 6:32). §22's own 5K premise (SC-05) is that 5K race pace is VO2 physiology, i.e. reps.
    // Willy's binding conditions: the recovery is an easy JOG of the rep's length, never a standing
    // rest, and goal-pace work in one session stays at or under 12 minutes (sized by
    // `SESSION_WORK_OVERRIDE_MINS.beginner_goal_pace_reps`: 4 reps build, 6 peak, 4 taper).
    // BEGINNER ONLY (min = max), the CB-BEGINNER-CATALOGUE-01 scoping, so no intermediate plan
    // changes. It also serves the taper, so beginners stop reaching the intermediate-only sharpener.
    phase_eligibility: ['build', 'peak', 'taper'],
    distance_eligibility: ['5K', '10K'],
    fitness_level_min: 'beginner', fitness_level_max: 'beginner', difficulty_tier: 2,
    goal_week_only: true,
    main_set_structure: {
      version: 2,
      sizing: { scaling: 'reps' },
      blocks: [{
        repeat: { kind: 'parameter', param: 'reps' },
        label: 'reps',
        steps: [
          { role: 'work', modality: 'run', length: { kind: 'duration', secs: 120 },
            target: { kind: 'pace', anchor: 'goal', mode: 'target' }, advance: 'auto',
            note: 'Two minutes at goal pace. Controlled, not flat out.' },
          { role: 'recovery', modality: 'jog', length: { kind: 'duration', secs: 120 },
            target: { kind: 'pace', anchor: 'E', mode: 'ceiling' }, advance: 'auto',
            note: 'Easy jog. Keep moving.' },
        ],
      }],
    },
    intensity_zones: ['Z4'],
    typical_duration_min: 30, typical_duration_max: 45, is_free_tier: true,
    coach_voice_notes: 'This is the pace you are aiming for, in pieces you can hold. Even reps.',
  },
  {
    id: 'goal_pace_sharpener', name: 'Goal-pace sharpener', category: 'race_specific',
    purpose: 'Short reps at race pace with full recovery. Sharpens neuromuscular pace memory for race day.',
    phase_eligibility: ['taper'],
    distance_eligibility: ['5K', '10K', 'HM', 'MARATHON', '50K', '100K'],
    fitness_level_min: 'intermediate', difficulty_tier: 3,
    // Coaching Board 2026-09-03 — v2, scaling: 'reps'. Same mechanism already
    // shipped for tenk_pace_intervals (identical shape: goal-anchored distance
    // work, jog recovery). Sized via THRESHOLD_WORK_MIN/MAX/TARGET_MINS
    // (pacedRepPlan already dispatches race_specific to this band) — no new
    // config.
    main_set_structure: {
      version: 2,
      sizing: { scaling: 'reps' },
      blocks: [{
        repeat: { kind: 'parameter', param: 'reps' },
        label: 'reps',
        steps: [
          { role: 'work', modality: 'run', length: { kind: 'distance', m: 1000 },
            target: { kind: 'pace', anchor: 'goal', mode: 'target' }, advance: 'auto',
            note: 'Crisp at goal pace. Even splits.' },
          { role: 'recovery', modality: 'jog', length: { kind: 'duration', secs: 90 },
            target: { kind: 'pace', anchor: 'E', mode: 'ceiling' }, advance: 'auto',
            note: 'Ninety seconds jog. Full recovery.' },
        ],
      }],
    },
    intensity_zones: ['Z3', 'Z4'],
    typical_duration_min: 25, typical_duration_max: 40, is_free_tier: true,
    coach_voice_notes: 'Crisp at goal pace. Even splits. Exit each rep wanting more.',
  },
  {
    id: 'hm_pace_long_run', name: 'Long run with HM-pace finish', category: 'race_specific',
    purpose: 'HM-specific long run. Easy first, then race pace on legs that are already tired.',
    phase_eligibility: ['peak'],
    distance_eligibility: ['HM'],
    fitness_level_min: 'intermediate', difficulty_tier: 4,
    // §25 AMENDMENT 1 (Coaching Board 2026-09-14, verification sitting).
    // `race_pace_pct` is the SINGLE OWNER of this session's race-pace dose and
    // is AUTHORITY — read by the coach note and the session card alike. 35 sits
    // inside §25's ratified 25–40%. `easy_pct` is gone: it was a second way of
    // saying the same thing and could drift from its own complement.
    //
    // ⚠️ It was briefly DELETED earlier the same day on the finding that it was
    // read by nothing, against §16's flat 20%. That was wrong: §25 is the
    // specific principle for this exact session and ratifies 25–40%, so 35 was
    // the faithful encoding and §16's 20 is the general default §25 overrides.
    // An unread number is not automatically a wrong one.
    main_set_structure: { type: 'long_run_with_segment', race_pace_pct: 35, race_pace_zone: 'HM' },
    intensity_zones: ['Z2', 'Z3'],
    typical_duration_min: 75, typical_duration_max: 130, is_free_tier: true,
    coach_voice_notes: 'Easy first. Final third at HM goal pace.',
  },
  {
    id: 'mp_long_run', name: 'Marathon-pace long run', category: 'race_specific',
    purpose: 'Race-specific long run. Goal pace gets practised on legs that are already tired.',
    phase_eligibility: ['peak'],
    distance_eligibility: ['MARATHON'],
    fitness_level_min: 'intermediate', difficulty_tier: 4,
    // Same ruling as hm_pace_long_run above. 40 is §25's ceiling and the
    // marathon deliberately sits at it — marathon pace on tired legs IS the
    // race-specific stimulus for this distance (§5). Willy's guard is recorded
    // in §25 Amendment 1: the dose is a PERCENTAGE, so it scales with the
    // longest sessions (66 min at MP on a 165-min long run), and any absolute
    // ceiling would be new doctrine rather than a reading of §25.
    main_set_structure: { type: 'long_run_with_segment', race_pace_pct: 40, race_pace_zone: 'MP' },
    intensity_zones: ['Z2', 'Z3'],
    typical_duration_min: 90, typical_duration_max: 180, is_free_tier: true,
    coach_voice_notes: 'Easy first. Hit goal pace on tired legs.',
  },
  {
    // CAT-MARATHON-RACE-SPECIFIC-01 (Coaching Board, 2026-09-11, §105) —
    // MARATHON's SECOND race-specific row, and the first that is not a long run.
    //
    // Measured before the sitting, 96 marathon time-target plans: 100% reused
    // `mp_long_run`, up to THREE times in a single plan (216 placements). So
    // EVERY scrap of marathon-specific work lived inside the long run. A runner
    // met goal pace on long-run day or not at all, and a runner whose long run
    // was already the week's binding constraint met it nowhere.
    //
    // Separating goal-pace exposure from long-run day is the point: MP work now
    // survives a week where the long run is trimmed, capped or stepped back.
    // Well-established shape (Daniels' M-pace repeats, Pfitzinger's MP work).
    //
    // NOT a duplicate of the threshold rows beside it: those are anchored at T,
    // this at MP. §22 is explicit that goal-pace exposure is the thing being
    // bought, and MP sits meaningfully below T for a four-hour-a-week marathoner.
    //
    // NAMED IN THE "…-pace…" FAMILY, on §104's rule. `Session.stimulus` is
    // stamped from the generator label, so a race_specific row named outside
    // that family stamps nothing and is invisible to §22's own check. "Broken
    // 10K" cost a red suite learning this on 2026-09-11; not repeating it.
    //
    // WILLY'S GUARD IS §105's INVARIANT, not this row's eligibility: 12km at MP
    // in a week that already carries a long run 40% at MP is too much race-pace
    // load, so the two may not share a week. Enforced by
    // INV-PLAN-RACE-PACE-WEEK-CONCENTRATION, because eligibility cannot see what
    // else got placed.
    // MP-BLOCKS-ONE-BLOCK-01 (§19 Am.2, Coaching Board 2026-10-28): named for what it always was. As "reps x 4 km /
    // 3 min jog" it sized to ONE block for every runner measured (332 of 332), so the runner read "blocks" over one
    // continuous run and a jog that led to the cool-down. Now one continuous 4 km at marathon pace; the marathon-pace
    // work is unchanged. The id keeps its old spelling: it is stamped on live plans and never shown.
    id: 'mp_blocks', name: 'Marathon-pace run', category: 'race_specific',
    sized_from_steps: true,
    purpose: 'Marathon pace away from the long run. Goal pace on fresh legs, so it survives a week the long run does not.',
    phase_eligibility: ['peak'],
    distance_eligibility: ['MARATHON'],
    fitness_level_min: 'intermediate', difficulty_tier: 4,
    main_set_structure: {
      version: 2,
      // Fixed: one continuous effort, priced from its own literal length by `fixedShapePlan` (its allowlist).
      sizing: { scaling: 'fixed' },
      blocks: [{
        repeat: 1,
        label: 'sustained',
        steps: [
          { role: 'work', modality: 'run', length: { kind: 'distance', m: 4000 },
            target: { kind: 'pace', anchor: 'goal', mode: 'target' }, advance: 'auto',
            note: 'Marathon pace, and it should feel comfortable. If it does not, it is not marathon pace.' },
        ],
      }],
    },
    intensity_zones: ['Z2', 'Z3'],
    typical_duration_min: 50, typical_duration_max: 80, is_free_tier: true,
    coach_voice_notes: 'Marathon pace should feel controlled. The discipline is holding back, not pushing on.',
  },
  {
    id: 'hm_pace_intervals', name: 'HM-pace intervals', category: 'race_specific',
    sized_from_steps: true,
    purpose: 'Race-specific intervals at HM pace. Bridges the gap between threshold and race day.',
    phase_eligibility: ['peak'],
    distance_eligibility: ['HM'],
    fitness_level_min: 'intermediate', difficulty_tier: 4,
    // Migrated to v2 (CAT-ROW-ELIGIBILITY-01, 2026-09-10) — completing the
    // migration Coaching Board CB-CAT-02 ruled correct in principle on
    // 2026-09-03 and then REVERTED in the same sitting, because a reps-scaled
    // row needs its work anchor to resolve and neither available anchor did for
    // every runner who could draw the row: 'goal' throws on every finish-goal
    // plan, 'HM' throws for a structurally-beginner runner (§24b gives them no
    // HM pace) who reaches this `intermediate` row through §79's upward
    // intensity declaration. 71 hard sweep failures, all 21.1km/beginner.
    // The blocker was never the anchor — it was that eligibility could not say
    // "this row needs a pace this runner has". It can now (requiredPaceAnchors
    // + the selector's resolvableAnchors gate), so the row is anchored at its
    // real prescription, HM pace, and is simply not offered to a runner who has
    // none. `reps: 4` was hardcoded for every runner at every fitness and phase.
    main_set_structure: {
      version: 2,
      sizing: { scaling: 'fixed' },
      blocks: [{
        // LITERAL 4, not a sized parameter — this migration is deliberately
        // PRESCRIPTION-NEUTRAL. Measured: under the generic minutes-stated
        // threshold band a reps-scaled version sized to 3 x 2 km for every runner
        // at every fitness, down from the 4 this row has always prescribed, for a
        // PEAK half-marathon session. HM pace is a slower anchor than the 10K goal
        // pace the sibling race_specific row uses, so an equal-minutes band doses
        // it differently. Whether 3 or 4 is right is a real coaching question and
        // is NOT settled by a migration commit — it went to the Coaching Board
        // separately (see CoachingPrinciples §99). Until then the runner gets
        // exactly what they got before, now with a resolvable anchor and a
        // stamped derived set.
        repeat: 4,
        label: 'reps',
        steps: [
          { role: 'work', modality: 'run', length: { kind: 'distance', m: 2000 },
            target: { kind: 'pace', anchor: 'HM', mode: 'target' }, advance: 'auto',
            note: 'HM pace, not faster. Exit each rep wanting more.' },
          { role: 'recovery', modality: 'jog', length: { kind: 'duration', secs: 180 },
            target: { kind: 'pace', anchor: 'E', mode: 'ceiling' }, advance: 'auto',
            note: 'Three minutes, easy jog.' },
        ],
      }],
    },
    intensity_zones: ['Z3', 'Z4'],
    typical_duration_min: 50, typical_duration_max: 70, is_free_tier: true,
    coach_voice_notes: 'HM pace, not faster. Exit each rep wanting more.',
  },
  {
    // SC-05 / CD-18 (2026-08-20) — 10K is one of two free-tier flagship
    // distances and had NO race-specific session, while HM had two. That was
    // not a decision anyone made; it is where the catalogue stopped.
    //
    // The gap was invisible in the product because the engine papered over it:
    // §33 sanctions renaming a borrowed row to "10K-pace progression" and
    // correctly replaces the voice, so the plan LOOKED like it contained
    // 10K-pace work. The board's finding: §33 closed the review by fixing the
    // symptom (borrowed voice) and left the cause (no 10K entry) in place.
    //
    // Mirrors hm_pace_intervals. Migrated to v2 (Coaching Board 2026-09-03) —
    // a real generated plan measured this row's v1 sizing (flat 18%-of-weekly)
    // giving it duration_mins:25 while its own 4×1200m @ goal pace / 2min jog
    // structure needs ~27.6 min, MORE than the session's own stated length.
    // Same sizing-incoherence class CD-14 already fixed for VO2max (SC-08),
    // generalised here rather than left row-specific.
    id: 'tenk_pace_intervals', name: '10K-pace intervals', category: 'race_specific',
    purpose: 'Race-specific intervals at 10K pace. The bridge between threshold and race day.',
    phase_eligibility: ['peak', 'taper'],
    distance_eligibility: ['10K'],
    fitness_level_min: 'intermediate', difficulty_tier: 4,
    main_set_structure: {
      version: 2,
      sizing: { scaling: 'reps' },
      blocks: [{
        repeat: { kind: 'parameter', param: 'reps' },
        label: 'reps',
        steps: [
          { role: 'work', modality: 'run', length: { kind: 'distance', m: 1200 },
            target: { kind: 'pace', anchor: 'goal', mode: 'target' }, advance: 'auto',
            note: 'Goal pace, not faster. If rep one feels easy, that is correct.' },
          { role: 'recovery', modality: 'jog', length: { kind: 'duration', secs: 120 },
            target: { kind: 'pace', anchor: 'E', mode: 'ceiling' }, advance: 'auto',
            note: 'Full jog recovery. Two minutes.' },
        ],
      }],
    },
    intensity_zones: ['Z3', 'Z4'],
    typical_duration_min: 40, typical_duration_max: 55, is_free_tier: true,
    coach_voice_notes: 'Goal pace, not faster. If rep one feels easy, that is correct.',
  },
  {
    // CAT-10K-RACE-SPECIFIC-01 (Coaching Board, 2026-09-11) — 10K's SECOND
    // race-specific row.
    //
    // Measured before the sitting: across 96 generated 10K time-target plans,
    // 100% placed `tenk_pace_intervals` TWICE and no plan saw two different
    // race-specific sessions. §93 provisions a time-targeted 10K peak with up to
    // three race-specific slots; the catalogue supplied one row to fill them.
    // §22's CD-18 amendment ("specific must resolve to a real catalogue entry,
    // not a rename") was satisfied — 10K owns an entry — and satisfied by a
    // single entry repeated, which is the thinness CAT-DEPTH-01 tracks.
    //
    // WHY THIS IS A DIFFERENT SESSION AND NOT A VARIANT. It differs on the axis
    // that carries 10K specificity: time at goal pace per repetition, against a
    // recovery ratio closer to the race's continuous demand. 3 x 2km is ~6km at
    // pace in three efforts; `tenk_pace_intervals` is ~4.8km in four. The runner
    // learns to hold the pace when it stops being comfortable, which is the part
    // of a 10K that actually decides the result (McMillan).
    //
    // NOT a duplicate of the threshold rows it sits beside. `threshold_mile_repeats`
    // and `tempo_cruise_short` are anchored at THRESHOLD pace; this is anchored at
    // `goal`. Different anchor, different physiology, and §22 is explicit that the
    // goal-pace exposure is the point.
    //
    // Willy's guard, accepted: 90-second recovery on 2km reps is a real step up
    // in continuous load, so it stays `peak` only and `intermediate` minimum —
    // it never reaches a beginner or a build phase. `reps` scaling keeps the dose
    // proportional rather than fixed (CD-14 / SC-08's sizing-coherence rule).
    // ⚠️ THE NAME IS LOAD-BEARING, not cosmetic. This row was first written as
    // "Broken 10K" — a coach's term, and every 10K plan then failed
    // INV-PLAN-RACE-SPECIFIC-EXPOSURE. `Session.stimulus` is stamped at
    // construction from the generator LABEL (CLASSIFY-STIMULUS-01), and the
    // heuristic keys on "-pace" / "goal pace" / "sharpener". A race-specific row
    // named outside that family stamps no stimulus, so §22's own check reads the
    // session as not-goal-pace work and rejects the plan.
    //
    // The stamp deliberately does NOT derive from `row.category` — that would
    // mis-map a threshold row re-prescribed at goal pace as `tempo` rather than
    // `race_pace`, and §22 makes those two things different on purpose. So the
    // naming convention IS the contract: §22 requires "a race-distance-specific
    // label (e.g. '10K-pace intervals')", and a new race_specific row must join
    // that family or it is invisible to the principle that justifies it.
    id: 'tenk_race_simulation', name: '10K-pace race simulation', category: 'race_specific',
    purpose: 'Longer reps at 10K pace off short recovery. Rehearses the second half of the race.',
    phase_eligibility: ['peak'],
    distance_eligibility: ['10K'],
    fitness_level_min: 'intermediate', difficulty_tier: 4,
    main_set_structure: {
      version: 2,
      sizing: { scaling: 'reps' },
      blocks: [{
        repeat: { kind: 'parameter', param: 'reps' },
        label: 'reps',
        steps: [
          { role: 'work', modality: 'run', length: { kind: 'distance', m: 2000 },
            target: { kind: 'pace', anchor: 'goal', mode: 'target' }, advance: 'auto',
            note: 'Goal pace. The second kilometre of each rep is the one that counts.' },
          { role: 'recovery', modality: 'jog', length: { kind: 'duration', secs: 90 },
            target: { kind: 'pace', anchor: 'E', mode: 'ceiling' }, advance: 'auto',
            note: 'Ninety seconds. Deliberately short: you start the next rep unrecovered.' },
        ],
      }],
    },
    intensity_zones: ['Z3', 'Z4'],
    typical_duration_min: 40, typical_duration_max: 60, is_free_tier: true,
    coach_voice_notes: 'Goal pace off short recovery. You should finish knowing you could not have done a fourth.',
  },
  // ── CAT-ULTRA-THIN-01 — power hiking. THE ULTRA-SPECIFIC SKILL NOTHING TAUGHT.
  //
  // Board-ruled 2026-08-20. Before this, a 100K build phase had exactly ONE
  // selectable row matching its declared focus (`back_to_back_long`), so the
  // engine fell back to threshold and reached `progressive_tempo` 7 times in 17
  // quality sessions.
  //
  // McMillan: "Nobody finishes a 100K without walking the climbs." Power hiking
  // is a trained skill — cadence, posture, when to switch — and the catalogue
  // taught none of it. A runner who has never practised it will hike badly for
  // fourteen hours.
  //
  // Sims: it is also the single best lever for managing effort over very long
  // durations, because it is where fuelling becomes possible at all — you
  // cannot eat properly at running effort for fourteen hours. Ultra fields skew
  // older and carry a higher female share than road distances.
  //
  // Willy: hiking is LOWER impact than running at the same vertical gain, so
  // this adds specificity while reducing load — an unusually good trade. The
  // hill-restricting injury exclusions still apply: a sustained steep climb
  // loads Achilles and calf hard even at hiking pace (isHillSession picks it up
  // structurally via the uphill step terrain).
  //
  // Seiler: at hiking effort this sits in Z2 for most people, so it adds
  // specificity without touching the intensity distribution.
  //
  // Effort-governed with NO pace (§40b) — a pace on a climb is meaningless, and
  // doubly so when the prescription is to walk it.
  {
    id: 'vert_hike_repeats',
    name: 'Climb repeats — hike',
    category: 'ultra_specific',
    purpose: 'Practise the climb. Power hiking is a skill, and it is the one that decides how an ultra finishes.',
    phase_eligibility: ['build', 'peak'],
    distance_eligibility: ['50K', '100K'],
    fitness_level_min: 'intermediate',
    difficulty_tier: 3,
    parameterisation: {
      name_template: 'Climb repeats — {param}',
      variants: [
        { label_suffix: '5 min', values: { climb_secs: 300, reps: 6 } },
        { label_suffix: '10 min', values: { climb_secs: 600, reps: 4 } },
      ],
    },
    main_set_structure: {
      version: 2,
      sizing: { scaling: 'reps' },
      blocks: [
        {
          repeat: 1,
          label: 'to the climb',
          steps: [
            {
              role: 'transition', modality: 'run',
              length: { kind: 'to_landmark', landmark: 'hill_base' },
              target: { kind: 'pace', anchor: 'E', mode: 'ceiling' },
              advance: 'auto',
            },
          ],
        },
        {
          repeat: { kind: 'parameter', param: 'reps' },
          label: 'climbs',
          steps: [
            {
              role: 'work', modality: 'hike', terrain: 'uphill', grade_pct: [8, 20],
              length: { kind: 'parameter', param: 'climb_secs' },
              target: { kind: 'effort', rpe: 6 },
              advance: 'auto',
              note: 'Hands on quads, short steps, tall chest. Hiking, not trudging: you should be able to eat while you do it.',
            },
            {
              role: 'recovery', modality: 'walk', terrain: 'downhill',
              length: { kind: 'mirror', of: 'previous_work' },
              target: { kind: 'none' },
              advance: 'auto',
              note: 'Walk back down. The descent is not the session.',
            },
          ],
        },
      ],
    },
    intensity_zones: ['Z2'],
    typical_duration_min: 50,
    typical_duration_max: 90,
    is_free_tier: false,
    coach_voice_notes: 'Everyone runs the flats. The race is decided by who is still moving well on the climbs at hour ten, and that is a skill you practise, not one you discover on the day.',
  },
  {
    id: 'ultra_race_sim', name: 'Ultra race simulation', category: 'ultra_specific',
    purpose: 'Practice the race. Fuelling, pacing, kit: all rehearsed in the conditions you will run.',
    phase_eligibility: ['peak'],
    distance_eligibility: ['50K', '100K'],
    fitness_level_min: 'intermediate', difficulty_tier: 4,
    main_set_structure: { type: 'long_run_with_fuelling', duration_mins_min: 120, duration_mins_max: 180, zone: 'Z2_plus', fuel_every_mins: 25 },
    intensity_zones: ['Z2', 'Z3'],
    typical_duration_min: 120, typical_duration_max: 180, is_free_tier: false,
    coach_voice_notes: 'Eat on the clock. Hunger is too late.',
  },
  {
    id: 'back_to_back_long', name: 'Back-to-back long', category: 'ultra_specific',
    purpose: 'Train cumulative fatigue. Sunday is meant to feel heavy: that is the adaptation.',
    phase_eligibility: ['build', 'peak'],
    distance_eligibility: ['50K', '100K'],
    fitness_level_min: 'intermediate', difficulty_tier: 4,
    main_set_structure: { type: 'back_to_back', day_1: { duration_mins: 90, zone: 'Z2' }, day_2: { duration_mins_min: 120, duration_mins_max: 180, zone: 'Z2' } },
    intensity_zones: ['Z2'],
    typical_duration_min: 210, typical_duration_max: 270, is_free_tier: false,
    coach_voice_notes: 'Sunday is meant to feel heavy. That\'s the adaptation.',
  },
  {
    id: 'time_on_feet', name: 'Time on feet', category: 'ultra_specific',
    purpose: 'Pure endurance. Walk the climbs, eat on schedule, accumulate hours. Pace is irrelevant.',
    phase_eligibility: ['peak'],
    distance_eligibility: ['100K'],
    fitness_level_min: 'intermediate', difficulty_tier: 5,
    main_set_structure: { type: 'time_on_feet', duration_mins_min: 240, duration_mins_max: 360, zone: 'Z2', fuel_every_mins: 30, include_walk_breaks: true },
    intensity_zones: ['Z1', 'Z2'],
    typical_duration_min: 240, typical_duration_max: 360, is_free_tier: false,
    coach_voice_notes: 'Walk the climbs. Eat. Hours, not pace.',
  },
]

// Fitness ordering for catalogue eligibility filtering.
const FITNESS_RANK: Record<CatalogueFitness, number> = {
  beginner: 0, intermediate: 1, experienced: 2,
}

export interface CatalogueSelectorArgs {
  /**
   * CAT-ROW-ELIGIBILITY-01 — the pace anchors THIS runner has a resolvable pace
   * for. Supplied by the caller (which owns the PaceGuide and the goal pace);
   * rows whose work steps need anything outside it are filtered out before
   * selection. Omit to disable the gate — v1-only call sites and unit tests
   * that construct rows directly are unaffected.
   */
  resolvableAnchors?: ReadonlySet<string>
  catalogue:         SessionCatalogueRow[]
  phase:             'base' | 'build' | 'peak' | 'taper'
  distanceKey:       '5K' | '10K' | 'HM' | 'MARATHON' | '50K' | '100K'
  fitness:           CatalogueFitness
  tier:              'free' | 'trial' | 'paid'
  weekN:             number
  slotIndex?:        number  // 0 or 1 for second quality session in a peak week
  // §53 (CAT-ULTRA-THIN-01) — this week's volume, so rows carrying a
  // `min_weekly_km` floor (threshold_ladder) are only eligible when the week
  // actually supports the session's load.
  weeklyKm?:         number
  preferredCategory?: CatalogueCategory
  // CoachingPrinciples §21 — exclude hill sessions during base/build when set.
  excludeHillSessions?: boolean
  // §135 — set to true when §21 removed a hill row this pick could otherwise have taken.
  // Observation only: it never changes what is selected.
  hillWithheldSink?: { hillsWithheld: boolean }
  // CoachingPrinciples §79 (2026-08-31) — returning-runner intensity re-entry.
  // Excludes the highest tissue-stress quality (category 'vo2max' — VO2max
  // intervals AND hill reps) so a returning/elevated runner's opening weeks lead
  // with tempo/threshold while tissue tolerance rebuilds. Aerobic engine returns
  // faster than musculoskeletal readiness; this closes the gap.
  excludeHighTissueStress?: boolean
  // CoachingPrinciples §53 (CAT-ULTRA-THIN-01) — plan-level tally of how many
  // times each catalogue row has been selected so far, threaded by the caller so
  // selection can exhaust the eligible pool before repeating a row (least-used
  // first). Absent → falls back to the stateless deterministic index. Mutated in
  // place on each pick; the call sequence is deterministic, so regeneration is
  // stable.
  rowUsage?: Map<string, number>
  // CoachingPrinciples §53 (2026-09-02) — the caller pushes ONE ENTRY PER PICK:
  // how many rows were eligible for that pick, after all gates and before the
  // rotation chose. `INV-PLAN-QUALITY-VARIETY-FULL-PLAN` needs this to know
  // whether its cap is satisfiable at all (D-21).
  //
  // Per-pick, not a plan-level union, because the pool VARIES BY PHASE and the
  // union hides the binding constraint: a finish-goal marathon has 3 threshold
  // rows in build but 2 in peak/taper (`tempo_cruise` is build-only), so 10
  // sessions land in a 2-row pool. The union says 3 (floor 4); the truth is 5.
  //
  // Measured from the ENGINE's eligibility, never inferred from the rows the plan
  // used — that would let a lazy rotation excuse its own repetition.
  poolSizes?:        number[]
  // §36/§53 anti-repeat tie-break — the last row picked for each category, so a
  // usage tie breaks against repeating the previous week's session. Mutated in
  // place on each pick.
  rowLast?: Map<string, string>
  // §53 (Coaching Board 2026-09-03) — second eligibility path for a
  // `min_weekly_km`-gated row: true when the runner has sustained
  // threshold-category work across recent weeks (computed by the caller from
  // ALREADY-BUILT prior weeks — never same-week circular) AND this week's
  // volume hasn't collapsed relative to that window. A row still needs
  // EITHER this OR its own `min_weekly_km` floor — this never lowers the
  // floor, it adds a second way to clear it.
  recentThresholdEligible?: boolean
}

// Hill rows are tagged via main_set_structure.terrain === 'hills' OR id includes 'hill'.
// Defensive across both since not every future hill row will have terrain set.
export function isHillSession(row: SessionCatalogueRow): boolean {
  const m = row.main_set_structure as {
    terrain?: string
    blocks?: Array<{ steps?: Array<{ terrain?: string }> }>
  }
  // v1: terrain is a tag on the whole session.
  if (m.terrain === 'hills') return true
  // v2 (SC-09): terrain is a property of a STEP, which is the point — a hill
  // session is one that sends the runner up (or down) a hill, and that is now
  // stated structurally rather than inferred. Checked before the id fallback so
  // a future gradient session is caught without being named "hill".
  if (Array.isArray(m.blocks)) {
    for (const b of m.blocks) {
      for (const st of b.steps ?? []) {
        if (st.terrain === 'uphill' || st.terrain === 'downhill') return true
      }
    }
  }
  // Legacy fallback for v1 rows whose terrain lives only in the id.
  return row.id.includes('hill')
}

// Long-run-with-segment rows are race-specific long runs (e.g. mp_long_run,
// hm_pace_long_run). They live in the catalogue but are selected directly by
// the long-run path in ruleEngine — never as a quality session.
function isLongRunSession(row: SessionCatalogueRow): boolean {
  const t = (row.main_set_structure as { type?: string }).type
  return t === 'long_run_with_segment'
}


/**
 * CAT-ROW-ELIGIBILITY-01 — the pace anchors a row's structure REQUIRES.
 *
 * Purely structural: reads the row, knows nothing about any runner's paces. The
 * caller resolves which anchors THIS runner has and passes the set to
 * `selectCatalogueSession`, which is the separation that keeps pace arithmetic
 * out of the catalogue module.
 *
 * WHY THIS EXISTS. Eligibility could express phase, distance, fitness rank, tier
 * and weekly volume — but not *"this row needs a pace this runner has"*. A
 * reps-scaled v2 row whose work anchor cannot resolve produces no `reps`
 * parameter, and `resolveMainSet` then THROWS at construction (`requireParam`).
 * It is not a soft failure: `INV-PLAN-DERIVED-SET` requires a v2 row to stamp a
 * derived set, so failing soft was measured at 1,439 violations and is not
 * available either. The row must simply never be drawn.
 *
 * The case that forced it is §79's two axes meeting where nothing guarded them:
 * a structurally-BEGINNER runner has no HM pace (§24b prescribes them no pace
 * segments), yet an upward `user_declared_level` lifts their INTENSITY rank to
 * `intermediate` — enough to reach an `intermediate` row. §79's asymmetry is
 * explicit that a declaration buys intensity, never structure; this is the
 * mechanical expression of that for pace-anchored rows.
 *
 * Only WORK steps count. A recovery step anchored 'E' always resolves, and a
 * row is not ineligible because its jog has an anchor.
 */
/**
 * §24e / CAT-ULTRA-FUELLING-01 — the fuelling cadence the catalogue already
 * declares for ultra long efforts, as a range.
 *
 * The board re-spec'd the struck `fuelling_practice_from_week: 8` as a
 * phase-anchored cue and ruled it carries **no new numeric** — "the cadence
 * already exists". It does: `fuel_every_mins` sits on `ultra_race_sim` (25) and
 * `time_on_feet` (30). What it did NOT sit on is the session the cue attaches
 * to: measured 2026-09-13, **100% of 50K/100K peak long runs carry no catalogue
 * row at all**, so there is no row to read the cadence off. Hence a range drawn
 * from every ultra row that declares one, rather than an arbitrary pick between
 * 25 and 30 — picking one would BE a new coaching numeric, which is the thing
 * the ruling excluded.
 *
 * Like `intensity_zones` before LR-SEGMENT-RECORDED-§25, `fuel_every_mins` was
 * declared and read by nothing. This is what makes it live.
 *
 * Returns null if no row declares a cadence — the caller then says nothing
 * rather than inventing an interval.
 */
export function ultraFuellingCadenceMins(
  catalogue: SessionCatalogueRow[] = V1_SESSION_CATALOGUE,
): { min: number; max: number } | null {
  const mins = catalogue
    .filter(r => r.distance_eligibility.some(d => d === '50K' || d === '100K'))
    .map(r => (r.main_set_structure as { fuel_every_mins?: unknown }).fuel_every_mins)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0)
  if (mins.length === 0) return null
  return { min: Math.min(...mins), max: Math.max(...mins) }
}

/** ⚙️ EXEMPT REFACTOR, zero behavioural delta (ADR-026 R1, 2026-11-17): the body moved to
 *  `workAnchorsOf` in `sessionStructureV2.ts` so the HR band can ask the same question the
 *  selector asks. Three copies of this parse existed; this is now the one, read raw exactly
 *  as it always was. The public name stays because the selector gate and §5 of the selector
 *  doc-comment both reference it. */
export function requiredPaceAnchors(row: SessionCatalogueRow): string[] {
  return workAnchorsOf(row)
}

/**
 * Selects a catalogue row deterministically. Filter chain:
 *   1. phase_eligibility includes phase
 *   2. distance_eligibility includes distanceKey
 *   3. fitness_level_min ≤ user fitness
 *   4. tier-aware: free users see only is_free_tier=true rows
 *   5. anchor-resolvable: every pace anchor the row's WORK steps need is one
 *      this runner actually has (CAT-ROW-ELIGIBILITY-01) — see requiredPaceAnchors
 *   6. preferred category, with graceful fallback if none match
 *
 * Determinism: weekN + slotIndex → modulo eligible-row count. Same plan
 * regenerated produces same selection.
 */
/** The ONE owner of "is this row inside its fitness bounds for this runner". `fitness_level_max` is
 *  CB-BEGINNER-CATALOGUE-01's upper bound, vacuous for rows that predate it. The selector uses it, and
 *  so does the taper sharpener path, which picked rows directly and skipped the fitness test
 *  (GOALPACE-5K-01: a beginner reached the intermediate-only `goal_pace_sharpener` that way). */
export function rowFitsLevel(row: SessionCatalogueRow, fitness: CatalogueFitness): boolean {
  const userRank = FITNESS_RANK[fitness]
  return FITNESS_RANK[row.fitness_level_min] <= userRank
    && (row.fitness_level_max == null || userRank <= FITNESS_RANK[row.fitness_level_max])
}

/** GOALPACE-5K-01 (§22 Am.3) — a row whose main set REPEATS (reps with recovery), as opposed to one
 *  continuous or progressing block. Read from the structure, never the name. */
export function isRepStructured(row: SessionCatalogueRow | null | undefined): boolean {
  const blocks = (row?.main_set_structure as { version?: number; blocks?: { repeat?: unknown }[] } | undefined)?.blocks ?? []
  return blocks.some(b => (typeof b.repeat === 'number' && b.repeat > 1)
    || (typeof b.repeat === 'object' && b.repeat !== null))
}

export function selectCatalogueSession(args: CatalogueSelectorArgs): SessionCatalogueRow | null {
  const { catalogue, phase, distanceKey, fitness, tier, weekN, slotIndex = 0, weeklyKm, preferredCategory, excludeHillSessions, excludeHighTissueStress, rowUsage, rowLast, poolSizes, recentThresholdEligible, resolvableAnchors, hillWithheldSink } = args

  const tierFilter = (row: SessionCatalogueRow) => tier === 'free' ? row.is_free_tier : true

  const eligibleIgnoringHills = (row: SessionCatalogueRow) =>
    row.phase_eligibility.includes(phase) &&
    row.distance_eligibility.includes(distanceKey) &&
    rowFitsLevel(row, fitness) &&
    // §53 (CAT-ULTRA-THIN-01) — a volume-gated row (threshold_ladder) is eligible
    // when the week's own volume supports its load, OR (Coaching Board
    // 2026-09-03) the runner has sustained threshold-category work across
    // recent weeks — demonstrated readiness through repetition, not just this
    // week's arithmetic. Unknown weekly volume excludes it via the first arm,
    // so the gate never fails open.
    (row.min_weekly_km == null || (weeklyKm != null && weeklyKm >= row.min_weekly_km) || recentThresholdEligible === true) &&
    tierFilter(row) &&
    !isLongRunSession(row) &&  // long-run-with-segment rows are picked by the long-run path, not as quality
    // §79 — returning-runner re-entry withholds VO2max-category work (intervals
    // AND hill reps, which are categorised vo2max) until tissue tolerance rebuilds.
    (!excludeHighTissueStress || row.category !== 'vo2max') &&
    // CAT-ROW-ELIGIBILITY-01 — a row whose work anchor this runner has no pace
    // for cannot be prescribed; it throws in resolveMainSet at construction.
    // Undefined = caller did not supply the set, so the gate is inert (v1-only
    // callers and tests are unaffected). It never fails open for a supplied set.
    (resolvableAnchors === undefined
      || requiredPaceAnchors(row).every(a => resolvableAnchors.has(a)))
  // §21 — the hill exclusion, kept apart so §135 can see what it removed.
  const baseEligible = catalogue.filter(row =>
    eligibleIgnoringHills(row) && (!excludeHillSessions || !isHillSession(row)))

  // Try preferred category first; fall back to all eligible if no match.
  const candidatesOf = (pool: SessionCatalogueRow[]) => preferredCategory
    ? (() => {
        const filtered = pool.filter(r => r.category === preferredCategory)
        if (filtered.length > 0) return filtered
        // ⚠️ A QUALITY SLOT MUST NOT FALL BACK TO AN AEROBIC ROW
        // (QUALITY-AERO-FALLBACK-01, 2026-09-19).
        //
        // The fallback was `baseEligible` — every eligible row regardless of
        // category — so when no row of the preferred category existed the slot
        // could be filled by `aerobic_steady`, a Z2 continuous run. The engine
        // then relabels a time-goal session by distance, and the runner was
        // shown **"5K-pace sustained"** over a Z2 easy run.
        //
        // MEASURED: 144 quality sessions across the corpus were `aerobic_steady`,
        // and **144 of 144 carried a tempo/threshold/pace label**. All of them
        // beginner time-target at 5K and 10K.
        //
        // ⚠️ I CAUSED THIS TODAY. Before §110 Am.2 a beginner had no quality
        // slot, so this fallback was unreachable for them. Opening the slot
        // exposed a latent hole in the fallback the same morning — the cost of
        // making a dormant path live, which this repo has recorded before.
        //
        // Aerobic is the only category that is NOT a quality stimulus, so it is
        // the only one excluded; a threshold slot may still fall back to
        // race_specific or vo2max, which are real quality. If nothing non-aerobic
        // is eligible the original fallback stands rather than returning empty —
        // a plan with a slightly wrong session beats a plan that fails to build.
        const nonAerobic = pool.filter(r => r.category !== 'aerobic')
        return nonAerobic.length > 0 ? nonAerobic : pool
      })()
    : pool

  // The pick, WITHOUT recording it: least-used first from the deterministic tie index (§53).
  const bestOf = (candidates: SessionCatalogueRow[]): SessionCatalogueRow => {
    const tieIdx = (weekN + slotIndex * 7) % candidates.length
    if (!rowUsage) return candidates[tieIdx]
    const lastId = rowLast?.get(preferredCategory ?? 'any')
    let best = candidates[tieIdx]
    let bestUse = rowUsage.get(best.id) ?? 0
    let bestIsLast = best.id === lastId
    for (let k = 1; k < candidates.length; k++) {
      const c = candidates[(tieIdx + k) % candidates.length]
      const u = rowUsage.get(c.id) ?? 0
      const isLast = c.id === lastId
      if (u < bestUse || (u === bestUse && bestIsLast && !isLast)) {
        best = c; bestUse = u; bestIsLast = isLast
      }
    }
    return best
  }

  // §135 (WIZARD-ADJUSTED-FOR-YOU-01) — would this pick have been a hill session without §21?
  // Asked with the same state before the pick is recorded, so it never changes the selection.
  if (excludeHillSessions && hillWithheldSink) {
    const unfiltered = catalogue.filter(eligibleIgnoringHills)
    if (unfiltered.length > 0 && isHillSession(bestOf(candidatesOf(unfiltered)))) hillWithheldSink.hillsWithheld = true
  }

  if (baseEligible.length === 0) return null
  const candidates = candidatesOf(baseEligible)
  // §53 — record how many rows this pick could choose between.
  poolSizes?.push(candidates.length)
  const best = bestOf(candidates)
  if (rowUsage) {
    rowUsage.set(best.id, (rowUsage.get(best.id) ?? 0) + 1)
    rowLast?.set(preferredCategory ?? 'any', best.id)
  }
  return best
}
