// FREE — infrastructure. ADR-027 B5 step 0 (ADR027-B5-NOTE-SOURCES): L4's note register.
//
// 🔑 WHAT THIS IS, AND WHAT IT IS NOT. ARCH-ENG-009 says notes are generated ONLY from Decision
// records. This file is that obligation's PRECONDITION, made mechanical: for every plan-level note
// the engine actually stamps, it declares what checks the note today, which decision path L4 will
// read, and which L3 owner has to emit it. **It generates no note and holds no copy.** The copy is
// the founder's delegation and any surface change is the Design Board's (HLD § B5); neither is here.
//
// 🔴 WHY THE REGISTER COMES BEFORE THE LAYER, measured 2026-11-30 before a line was written.
// The HLD's B5 is *"notes generated from decision records; the fallback chains are retired PER PLAN
// KIND AS IT CUTS OVER"* — and no plan kind has cut over. Measured against the scorecard's own
// corpora, `NODE_ENV=production`, via `runEngine` exactly as `lib/scorecard/planRead.ts` calls it:
//
//   · **13,709 plans generated of 14,987 cases; 13,432 carry at least one plan-level note (98.0%)**
//   · **FIFTEEN live plan-level notes**, not the 17 the type's field names suggest
//   · **NINE decision paths exist, from exactly TWO L3 modules** — `composeBlocks` (6) and
//     `composeWeekVolumes` (3) — and **not one of them carries any note's fact**
//   · every note is computed in `ruleEngine.ts`, which is **not L3**, so L4 has nothing to read
//
// 🔑 **So B5's note generation is blocked on B4, and the register is what makes the blockage a work
// list instead of a sentence.** Each later brick moves one row from `needs_l3_decision` to a real
// `decision_path`, and the gate below makes that progress legible.
//
// 🔴 AND THE FIRST CUT OF THIS REGISTER PUBLISHED FOUR FINDINGS, THREE OF THEM WRONG. Its gate
// judged `checked_by` against three files I had chosen — `invariants.ts`, `verifyPlan.ts`,
// `noteTruth.ts` — so it answered *"do these three mention it?"* under a heading that claimed *"does
// anything check it?"*. Re-measured across all **768 tracked `*.test.ts` files**:
//
//   · `load_residual_note` was the headline *"NO CHECK ANYWHERE"* and has **`loadResidualNote.test.ts`,
//     seven arms of note truth** — every warned plan carries it, no unwarned plan does, it names a
//     week the check flagged. Read, not matched.
//   · `hard_pref_note` and `frequency_constraint_note` were *"scorecard-only"* and both have
//     dedicated suites (`hardPrefNote.test.ts`, `frequencyConstraintNote.test.ts`,
//     `frequencyNoteCause.test.ts`).
//   · **ONE note survives as genuinely unchecked: `fitness_signal_note`** — its only two references
//     are a fixture value and a `metaNotes` filter, and **a note used as a fixture is not a note
//     whose truth is asserted.**
//
// 🔑 **A coverage claim judged against a hand-typed population is a claim about the list.** The
// `dedicated_suite` signal is derived from git for exactly that reason, and the gate's ratchet now
// holds 1 and 0 rather than 2 and 2 — which it would otherwise have locked in, letting a later brick
// "close" a gap that never existed.
//
// ⚠️ TWO FIELD NAMES THAT LOOK LIKE PLAN NOTES AND ARE NOT: `assumption_note` lives on the
// HR-ZONES object (`lib/plan/hrZones.ts`), never on `plan.meta`, and `notes` / `coach_notes` are
// session fields. Counting the type's `*note*` fields gives 19 and the answer is 15. The gate's
// population is the CORPUS, not this list, so that distinction is measured rather than asserted.
//
// 📐 AND THE FIRST CENSUS WAS WRONG, WHICH IS WHY THE INCIDENCES BELOW NAME THEIR RUN CONDITIONS.
// Run with `NODE_ENV` unset and via `generateRulePlan` rather than `runEngine`, it reported
// **10,292 of 14,987 refused**, three corpora at **zero** notes, and `uncovered_runway_note` as
// NEVER STAMPED. The real figures are 1,278 refused and 17.6%. `validatePlan` throws outside
// production, and the scorecard's own entry handles the §118 base-build sequence. **Run a check the
// way its owner runs it** — the same lesson a `NODE_ENV=test` run of the colour sweep already cost.

import type { RuleId } from '@/lib/engine/contracts/rule'

/**
 * Where a note's fact is checked today. Several may be true at once; `[]` is the finding.
 *
 * 🔴 THIS TYPE HAD THREE MEMBERS AND THE FOURTH IS WHY THE FIRST CUT OF THIS REGISTER WAS WRONG.
 * Its gate read exactly three files — `invariants.ts`, `verifyPlan.ts`, `noteTruth.ts` — a list I
 * chose, so `checked_by` answered *"do these three mention it?"* while the register CLAIMED to answer
 * *"does anything check it?"*. Measured across all **768 tracked `*.test.ts` files**, THREE of the
 * four findings I published were wrong: `load_residual_note` has a dedicated seven-arm note-truth
 * suite, and `hard_pref_note` and `frequency_constraint_note` have dedicated suites too, so none of
 * the three was "unchecked" or "scorecard-only". **A check whose population is the files you
 * remember is not a check** — the lesson this repo records for `verify-cap-config`, the colour sweep
 * and the hook suites, arriving here in the file written to hold a coverage claim.
 */
export type NoteChecker =
  /** A registered invariant in `lib/plan/invariants.ts` names the note in code. */
  | 'invariant'
  /** L5's independent verifier names it. */
  | 'verifier'
  /** A `NOTE_TRUTH` predicate in `lib/scorecard/predicates/noteTruth.ts` names it. ⚠️ The scorecard
   *  runs as its own CI job (`verify.yml` § scorecard), and its NOTE_TRUTH predicates also run on the
   *  golden corpus in `noteTruth.test.ts` (ADR027-B5-NOTE-TRUTH-GATE). This line said "in NO CI job"
   *  until 2026-12-05, after the scorecard job had shipped. */
  | 'scorecard'
  /**
   * A tracked `*.test.ts` whose FILENAME carries the note's own stem — a suite written for this
   * note. Derived, never listed: `load_residual_note` → `loadResidualNote.test.ts`.
   *
   * ⚠️ IT IS A HEURISTIC AND IT CAN OVER-CREDIT. A filename match does not prove the suite asserts
   * the note's TRUTH: `returningRunnerIntensity.test.ts` matches `returning_runner` and is about
   * intensity. Only ONE row rests on this signal alone — `load_residual_note` — and that suite was
   * read rather than matched: seven arms, including *"every warned plan carries the note"*, *"no
   * unwarned plan carries it"* and *"the note names a week the check flagged"*.
   *
   * ⚠️ AND IT MISSES THE OPPOSITE CASE: a suite named for the RULE rather than the note, such as
   * `lrShortfallCause.test.ts` for `long_run_shortfall_note`. Both rows it would affect carry an
   * invariant anyway, so no row depends on the miss — stated because the next one might.
   */
  | 'dedicated_suite'

export interface NoteSource {
  /** The `plan.meta` field. */
  note: string
  /** Share of generated corpus plans carrying it, 2026-11-30. A SNAPSHOT: re-derive, never trust. */
  incidence_pct: number
  /** What checks it today. An empty array is a measured gap, and two rows have one. */
  checked_by: readonly NoteChecker[]
  /**
   * The decision path L4 must read to generate this note, as `Decision['what']`.
   * `null` means no decision carries this fact yet — true for all fifteen today.
   */
  decision_path: string | null
  /** The L3 module that will have to emit that decision, once B4 has moved the computation. */
  l3_owner_needed: string
  /** Why this row is not closed. Required: a register whose reasons are optional becomes a list. */
  reason: string
  /**
   * The `NOTE_TRUTH` predicates that judge whether this note's CLAIM is true of its plan (B5's gate,
   * `noteTruth.test.ts`). Not the same as `checked_by`: most invariants and verifier rules here ask
   * the opposite question, *"is the note PRESENT when its cause is?"*. `[]` puts the row in
   * `NOTE_TRUTH_UNJUDGED`, which needs a reason and may only shrink.
   */
  truth: readonly string[]
}

/**
 * ⚠️ THE POPULATION IS THE CORPUS, NEVER THIS ARRAY. `noteSources.test.ts` generates plans and
 * fails when a note appears that has no row here, so a sixteenth note cannot ship undeclared. This
 * array is the DECLARATION; the corpus is the measurement. A register that is its own population
 * is the `verify-cap-config` defect (*"the checker's population excludes the cases at risk"*).
 */
export const NOTE_SOURCES: readonly NoteSource[] = [
  {
    note: 'difficulty_note', incidence_pct: 62.8,
    truth: ['NT-DIFFICULTY-WEEKS-WRONG', 'NT-PACE-NOTES-CONTRADICT', 'NT-BENCHMARK-NOTE-WITHOUT-BENCHMARK', 'NT-DEMANDING-WITHOUT-NOTE'],
    checked_by: ['invariant', 'verifier', 'scorecard'], decision_path: null,
    l3_owner_needed: 'lib/engine/planner/ (difficulty classification, not yet extracted)',
    reason: '§31/§34 difficulty is classified at the end of generateRulePlan, outside every L3 module.',
  },
  {
    note: 'hr_assumption_note', incidence_pct: 52.5,
    truth: [],
    checked_by: ['invariant', 'verifier'], decision_path: null,
    l3_owner_needed: 'lib/engine/profile/ (L1 — it is a fact about the RUNNER, not the plan)',
    reason: 'The only note whose cause is an L1 fact (max HR / year of birth absent), so its decision '
      + 'belongs to the profile layer, not the planner. B2 territory, flagged here so B5 does not look for it in L3.',
  },
  {
    note: 'volume_constraint_note', incidence_pct: 38.9,
    truth: ['NT-AT-CEILING-BUT-CUTS', 'NT-SAYS-NOT-BUILD-BUT-BUILDS', 'NT-GAINS-FROM-QUALITY-NONE', 'NT-HOLDS-BUT-CUTS', 'NT-NOT-CHASE-WITH-GOAL-PACE', 'NT-BUILD-CLAIM-WRONG', 'NT-PEAK-FIGURE-WRONG'],
    checked_by: ['invariant', 'verifier', 'scorecard'], decision_path: null,
    l3_owner_needed: 'lib/engine/planner/composeWeekVolumes.ts',
    reason: '🥇 THE CLOSEST ROW TO BUILDABLE: its fact is why the curve was capped, and '
      + '`composeWeekVolumes` already emits `week.volume_km` with the binding rule in `bound_by`. '
      + 'What is missing is a PLAN-level decision naming the binding cause, not the computation.',
  },
  {
    note: 'hard_pref_note', incidence_pct: 33.1,
    truth: ['NT-NO-HARD-SESSIONS-FALSE'],
    checked_by: ['scorecard', 'dedicated_suite'], decision_path: null,
    l3_owner_needed: 'lib/engine/planner/sessionTypes.ts',
    reason: '⚠️ THIS ROW SAID "CHECKED ONLY BY THE SCORECARD" AND THAT WAS WRONG — '
      + '`hardPrefNote.test.ts` is a suite written for it, invisible to a gate that read three files. '
      + '`decideWeekSessionTypes` already owns the quality count this note describes.',
  },
  {
    note: 'load_residual_note', incidence_pct: 32.8,
    truth: [],
    checked_by: ['dedicated_suite'], decision_path: null,
    l3_owner_needed: 'lib/engine/planner/deliveredVolume.ts',
    reason: '🔴 THIS ROW SAID "NO CHECK ANYWHERE" AND IT WAS THE REGISTER\'S HEADLINE FINDING. IT IS '
      + 'FALSE: `loadResidualNote.test.ts` asserts its truth in seven arms — every warned plan carries '
      + 'it, no unwarned plan does, and it names a week the check flagged. The claim came from a gate '
      + 'that read three files I had chosen. It carries no invariant and no L5 predicate, which is a '
      + 'real asymmetry worth closing, but it is CHECKED.',
  },
  {
    note: 'intensity_reentry_omission_note', incidence_pct: 28.5,
    truth: [],
    checked_by: ['invariant', 'verifier'], decision_path: null,
    l3_owner_needed: 'lib/engine/planner/vo2Onset.ts',
    reason: '§79 Am. 2 — the re-entry window withheld VO2max. `vo2Onset.ts` is L3 and owns the gate, '
      + 'but emits no decision yet.',
  },
  {
    note: 'long_run_shortfall_note', incidence_pct: 25.5,
    truth: ['NT-LR-SHORTFALL-FIGURE-WRONG'],
    checked_by: ['invariant', 'verifier', 'scorecard'], decision_path: null,
    l3_owner_needed: 'lib/engine/planner/longRunFit.ts',
    reason: '§114 bounded the long run. `fitLongRunToWeek` is the single owner of that bound and '
      + 'returns a number with no record of which rule bound it — the shape a Decision exists to carry.',
  },
  {
    note: 'returning_runner_note', incidence_pct: 20.5,
    truth: ['NT-RETURNING-WRONG-CAUSE', 'NT-RETURNING-LR-CAUSE-WRONG'],
    checked_by: ['invariant', 'verifier', 'scorecard', 'dedicated_suite'], decision_path: null,
    l3_owner_needed: 'lib/engine/planner/composeWeekVolumes.ts',
    reason: '§2\'s returning-runner allowance. `composeWeekVolumes` takes `returning_runner` as a '
      + 'request field and its effect is already in `bound_by` per week; the note is plan-level.',
  },
  {
    note: 'uncovered_runway_note', incidence_pct: 17.6,
    truth: [],
    checked_by: ['invariant', 'verifier', 'dedicated_suite'], decision_path: null,
    l3_owner_needed: 'lib/plan/foundationCompose.ts (ADR-020\'s construction boundary, not yet L3)',
    reason: 'Written by the foundation composer, which ADR-020 makes the single owner of post-generation '
      + '`plan.weeks` mutation and which no B4 brick has touched.',
  },
  {
    note: 'fitness_signal_note', incidence_pct: 17.4,
    truth: ['NT-FITNESS-SIGNAL-LEVELS-WRONG', 'NT-FITNESS-SIGNAL-VOLUME-NOT-CAUTIOUS', 'NT-FITNESS-SIGNAL-INTENSITY-BELOW-BOLD', 'NT-FITNESS-SIGNAL-INTENSITY-ABOVE-BOLD', 'NT-FITNESS-SIGNAL-RETURN-NO-QUALITY', 'NT-FITNESS-SIGNAL-USED-WRONG'],
    checked_by: ['scorecard'], decision_path: null,
    l3_owner_needed: 'lib/engine/profile/ (L1 — §79\'s two-signal disagreement)',
    reason: 'WAS THE ONE GENUINELY UNCHECKED NOTE (NOTE-UNCHECKED-01): no invariant, no L5 rule, no '
      + 'predicate, no suite. Five NOTE_TRUTH predicates now judge its claims (ADR027-B5-NOTE-TRUTH-GATE), '
      + 'and on the golden corpus they found it false on 250 of the 495 plans carrying it: mostly, the runner\'s '
      + 'declared level moves intensity off the "less cautious" level the sentence promises. Checked '
      + 'only by the scorecard and the B5 gate; no invariant asks for it.',
  },
  {
    note: 'frequency_constraint_note', incidence_pct: 16.7,
    truth: ['NT-FREQUENCY-UNDERSTATES-W1', 'NT-FREQUENCY-CLOSING-WRONG'],
    checked_by: ['scorecard', 'dedicated_suite'], decision_path: null,
    l3_owner_needed: 'lib/engine/planner/sessionTypes.ts',
    reason: '⚠️ ALSO FILED AS "SCORECARD-ONLY" AND ALSO WRONG: `frequencyConstraintNote.test.ts` AND '
      + '`frequencyNoteCause.test.ts` are both written for it. `decideWeekSessionTypes` returns '
      + '`daysAvailable`, which is exactly this note\'s subject — the first seam whose output is a '
      + 'DECISION (B4p).',
  },
  {
    note: 'volume_shortfall_note', incidence_pct: 12.2,
    truth: ['NT-TWO-SHORTFALL-CAUSES'],
    checked_by: ['invariant', 'verifier', 'scorecard', 'dedicated_suite'], decision_path: null,
    l3_owner_needed: 'lib/engine/planner/composeWeekVolumes.ts',
    reason: 'The peak the ramp could not reach. `plan.volume_compressed` is adjacent but is §31\'s '
      + 'CLASSIFICATION, not the shortfall size — a different fact, and conflating them would be a false note.',
  },
  {
    note: 'peak_shortfall_note', incidence_pct: 9.1,
    truth: ['NT-TWO-SHORTFALL-CAUSES'],
    checked_by: ['invariant', 'verifier', 'scorecard'], decision_path: null,
    l3_owner_needed: 'lib/engine/planner/composeWeekVolumes.ts',
    reason: 'Same owner as `volume_shortfall_note` and a distinct fact (§106\'s peak ceiling vs the ramp).',
  },
  {
    note: 'short_opening_block_note', incidence_pct: 7.3,
    truth: [],
    checked_by: ['invariant', 'verifier'], decision_path: null,
    l3_owner_needed: 'lib/plan/deloadCadence.ts via lib/engine/planner/composeBlocks.ts',
    reason: '§34/§40c — an early recovery week landing before a full block. ⚠️ NOT the same fact as '
      + '`plan.phases.short_on_ramp`, which composeBlocks already emits: that is §97\'s on-ramp floor. '
      + 'Two similar names, two rules; checked rather than assumed.',
  },
  {
    note: 'goal_below_easy_ceiling_note', incidence_pct: 3.3,
    truth: ['NT-PACE-NOTES-CONTRADICT'],
    checked_by: ['invariant', 'verifier', 'scorecard'], decision_path: null,
    l3_owner_needed: 'lib/engine/planner/ (pace derivation, not yet extracted)',
    reason: '§120 — the goal pace sits under the easy ceiling. Pace derivation is not in L3 at all.',
  },
  {
    note: 'terrain_effort_note', incidence_pct: 0,
    truth: [],
    checked_by: ['invariant', 'verifier', 'dedicated_suite'], decision_path: null,
    l3_owner_needed: 'lib/engine/planner/ (terrain emphasis, not yet extracted)',
    reason: '⚠️ ZERO INCIDENCE AND THAT IS A CORPUS GAP, NOT A DEAD NOTE: §40b Am. 2 stamps it when '
      + '`input.terrain` is trail or mixed, and the five corpora contain the string `terrain` ZERO '
      + 'times — so this note and `INV-PLAN-TERRAIN-EFFORT-NOTE-DECLARED` sit outside `verify:sweep`, '
      + '`cohort:shape`, `measure:fitness`, `audit:plans` and the scorecard alike. ⚠️ NOT "unreachable '
      + 'by every harness", which this row first said: `terrainEffortNote.test.ts` reaches it with a '
      + 'hand-built input. The gap is the CORPORA, which is narrower and still real — a plan nobody '
      + 'generates is a plan no sweep can judge. → `CORPUS-TERRAIN-UNSET-01`.',
  },
] as const

/** Rows whose fact nothing checks. The register's headline, derived rather than restated. */
export const UNCHECKED_NOTES: readonly string[] =
  NOTE_SOURCES.filter(n => n.checked_by.length === 0).map(n => n.note)

/** Rows whose ONLY checker is the ungated scorecard. ⚠️ Empty since the re-measurement: both rows
 *  that were here had a dedicated suite the first gate could not see. Kept because the shape is
 *  worth watching, not because it currently has members. */
export const SCORECARD_ONLY_NOTES: readonly string[] =
  NOTE_SOURCES.filter(n => n.checked_by.length === 1 && n.checked_by[0] === 'scorecard').map(n => n.note)

/**
 * The decision paths L3 emits today, as `Decision['what']` values.
 *
 * ⚠️ HELD HERE AS A DECLARATION AND CHECKED AGAINST THE CODE by `noteSources.test.ts`, which greps
 * the planner for `what:` literals. A second copy that nothing compares is `DELOAD-OWNER-01`; a
 * second copy a test compares every build is a ratchet.
 */
export const L3_DECISION_PATHS: readonly string[] = [
  'plan.phases.base_weeks',
  'plan.phases.build_weeks',
  'plan.phases.peak_weeks',
  'plan.phases.taper_weeks',
  'plan.phases.short_on_ramp',
  'plan.phases.dropped',
  'plan.volume_start_km',
  'plan.volume_compressed',
  'week.volume_km',
] as const

/** Rule ids this register cites. Empty today: no row claims a binding rule, deliberately — see below. */
export const CITED_RULES: readonly RuleId[] = []

// 🔻 WHY NO ROW NAMES ITS BINDING RULE YET, THOUGH THAT IS THE OBVIOUS COLUMN TO WANT.
// I tried to derive it twice and both derivations were guesses. The first took the nearest preceding
// `code: 'INV-…'` in `invariants.ts`; the second widened to ±40 lines. Both returned plausible,
// WRONG answers — `volume_constraint_note` came back bound by `INV-PLAN-TERRAIN-EFFORT-NOTE-DECLARED`
// and `returning_runner_note` by `INV-PLAN-TAPER-DURATION-CAP`, because proximity in a 6,000-line
// file is not authorship. That is the `GTM-CHARITY-02` substring class, fifth instance in this repo.
// **The binding rule is a decision for the brick that wires each note, read from the check that
// actually asserts it — not inferred here.** An empty column is honest; a guessed one would be cited
// as fact by the next reader.

/**
 * Rows with NO `truth` predicate, each with why (ADR027-B5-NOTE-TRUTH-GATE). B5's exit is this map
 * empty and `NOTE_TRUTH_DEBT` at zero. `noteTruth.test.ts` fails if a row is here and has a
 * predicate, or has no predicate and is not here. It may shrink; it may not grow.
 */
export const NOTE_TRUTH_UNJUDGED: Readonly<Record<string, string>> = {
  hr_assumption_note: 'The invariant and the verifier ask only that it is PRESENT on a plan with no age or max HR. Nothing asks whether a plan carrying it really lacked them.',
  load_residual_note: 'Its truth is asserted by `loadResidualNote.test.ts` (seven arms) on hand-built plans, not on the golden corpus.',
  intensity_reentry_omission_note: "L5's `INV-PLAN-REENTRY-NOTE-MATCHES-CAUSE` judges its cause on every verified plan. This gate runs NOTE_TRUTH predicates only, not L5 rules.",
  uncovered_runway_note: 'The invariant and the verifier ask only that it is present above the uncovered-weeks threshold. The week count it states is not compared with the plan.',
  short_opening_block_note: 'The invariant and the verifier ask only that it is present when an early recovery week lands. Nothing compares what it says with where that week is.',
  terrain_effort_note: 'Reachable on the golden corpus (which sets terrain), unlike the scorecard corpora (CORPUS-TERRAIN-UNSET-01). No predicate has been written for what it claims.',
}
