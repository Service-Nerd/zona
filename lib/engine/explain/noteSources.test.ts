// ADR-027 B5 step 0 — the gate that makes `NOTE_SOURCES` a register rather than a list.
//
// 🔑 ITS POPULATION IS THE CORPUS, NOT THE REGISTER. Every arm below that judges a note derives the
// set of notes by generating plans and scanning `plan.meta` for `*_note` keys, so a SIXTEENTH note
// fails the build until it is declared. A register that supplies its own population is the
// `verify-cap-config` defect — *"the checker's population excludes the cases at risk"* — and this
// repo has paid for it in the native toolchain, the colour sweep and the hook suites.
//
// 📐 THE SAMPLE IS 20 CASES PER CORPUS (119 plans, ~740 ms), CHOSEN BY MEASUREMENT: at that size it
// reaches 15 of the 16 declared notes, and the sixteenth (`terrain_effort_note`) is unreachable by
// EVERY corpus because none sets `input.terrain`. 6/10/14/20 per corpus all reach the same 15, so
// 20 is the smallest size with headroom rather than the smallest that happened to work.
//
// 🔻 AND `check:slow` CANNOT SEE THAT COST. The generation runs at MODULE scope, so vitest
// attributes ~1.4 s to `import` and 68 ms to the tests — the duration gate reads per-TEST times, so
// this file is reported as not slow while being one of the more expensive in the suite. Stated, not
// worked around: it is the gate's population excluding the case at risk, and moving the work inside
// a test to make it visible would make every arm pay for it again.
//
// ⚠️ `NODE_ENV=production` AND `runEngine`, BOTH DELIBERATE. `validatePlan` throws outside
// production and the §118 base-build sequence needs the engine entry, not `generateRulePlan`. The
// first census of this register, run without either, reported 10,292 of 14,987 refused, three
// corpora at zero notes, and one note as never stamped. `vitest.config.ts` does not set NODE_ENV to
// production, so the arms below tolerate throws and judge only the plans that generated — stated
// here because "it threw" and "it has no note" are indistinguishable downstream otherwise.
//
// 📐 FALSIFIED, SEVEN MUTATIONS, EACH FIRING ON ITS OWN ARM: rename a declared note (population +
// undeclared + gaps) · overstate a `checked_by` (both-directions + gaps) · add a decision path L3
// emits and the register does not declare (paths) · claim a `decision_path` L3 does not emit
// (reason/path + B5 state) · empty a `reason` (reason/path) · shrink `PER_CORPUS` to 1 (population)
// · set a row's `decision_path` to a real path (B5 state).
//
// ⚠️ AND TWO OF THOSE SEVEN DID NOT RUN THE FIRST TIME I CLAIMED THEM. The empty-`reason` mutation's
// anchor did not match, so the suite ran the UNMUTATED file and printed `7 passed` — which I nearly
// recorded as "falsified". The second attempt broke the file's syntax and printed `no tests`, which
// is also not a pass. **A mutation you predict is not a mutation you ran**, and the tell is that the
// result is indistinguishable from a green run. Both are kept here because the near-miss is the
// finding, not the fix.
//
// 📐 RE-FALSIFIED AFTER THE CODE-REVIEW REWORK, with the direction that actually shipped tested
// FIRST: understate a `dedicated_suite` (fires both-directions + the ratchet) · OVERstate one on the
// genuinely uncovered note (same two) · empty the test-file population (fires the population arm
// before the coverage arm can go vacuous). 🔑 **R1 is the mutation that matters, because it IS the
// defect this file shipped with** — a note with a dedicated suite declared as having none.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { execSync } from 'node:child_process'
import { join } from 'node:path'
import { existingCorpora, spread } from '@/lib/scorecard/corpora'
import { runEngine } from '@/lib/plan/engine'
import {
  NOTE_SOURCES, L3_DECISION_PATHS, UNCHECKED_NOTES, SCORECARD_ONLY_NOTES, type NoteChecker,
} from './noteSources'

const PER_CORPUS = 20

/** Generate the sample and return every `plan.meta` key ending `_note` that carried a string. */
const SAMPLE = (() => {
  const notesSeen = new Map<string, number>()
  let plans = 0, threw = 0
  for (const c of existingCorpora('full')) {
    for (const cse of spread(c.cases, PER_CORPUS)) {
      const req = {
        input: cse.input, tier: 'paid' as const, displayUnits: 'km' as const,
        planStart: cse.planStart, today: cse.today,
      }
      let plan: { meta?: Record<string, unknown> } | undefined
      try {
        const o = runEngine(req as never) as { kind: string; plan?: unknown; body?: { get_running?: unknown } }
        if (o.kind === 'plan' || o.kind === 'base_build') plan = o.plan as never
        else if (o.body?.get_running) {
          const a = runEngine({ ...req, acceptBaseBuild: true } as never) as { kind: string; plan?: unknown }
          if (a.kind === 'base_build') plan = a.plan as never
        }
      } catch { threw++; continue }
      if (!plan?.meta) continue
      plans++
      for (const [k, v] of Object.entries(plan.meta)) {
        if (!k.endsWith('_note')) continue
        if (typeof v !== 'string' || !v.trim()) continue
        notesSeen.set(k, (notesSeen.get(k) ?? 0) + 1)
      }
    }
  }
  return { notesSeen, plans, threw }
})()

/** `//` comments removed line by line, so a note NAMED IN PROSE does not count as a check.
 *  ⚠️ Line-based and therefore blind to a block comment, the limit `strip-comments.py` records.
 *  It is the safe direction here: a missed strip can only ADD a claimed checker, which arm 3
 *  tests in both directions, so an over-count fails rather than passes. */
const codeOf = (p: string) =>
  readFileSync(join(process.cwd(), p), 'utf8').split('\n')
    .map(l => { const i = l.indexOf('//'); return i >= 0 ? l.slice(0, i) : l })
    .join('\n')

/** The three checkers that live in ONE known file each. `dedicated_suite` is derived below. */
const CHECKER_FILES: Record<Exclude<NoteChecker, 'dedicated_suite'>, string> = {
  invariant: 'lib/plan/invariants.ts',
  verifier: 'lib/engine/verifier/verifyPlan.ts',
  scorecard: 'lib/scorecard/predicates/noteTruth.ts',
}

/**
 * Every tracked `*.test.ts`, from git. 🔴 THE FIRST CUT OF THIS GATE DID NOT HAVE THIS, and that is
 * why the register shipped three wrong findings: `checked_by` was judged against the three files
 * above alone, so a suite written FOR a note — `loadResidualNote.test.ts`, `hardPrefNote.test.ts`,
 * `frequencyConstraintNote.test.ts` — was invisible, and the register reported those notes as
 * unchecked or scorecard-only. **A coverage claim judged against a hand-typed population is a claim
 * about the list, not about the tree.**
 */
const TEST_FILES = execSync("git ls-files 'lib/**/*.test.ts' 'lib/*.test.ts'", { cwd: process.cwd(), encoding: 'utf8' })
  .trim().split('\n').filter(f => f && !f.endsWith('noteSources.test.ts'))

const norm = (x: string) => x.toLowerCase().replace(/[^a-z0-9]/g, '')

/** Suites whose FILENAME carries the note's stem — see `NoteChecker`'s own caveats on this signal. */
function dedicatedSuitesFor(note: string): string[] {
  const stem = norm(note.replace(/_note$/, ''))
  if (!stem) return []
  return TEST_FILES.filter(f => norm(f.split('/').pop() as string).includes(stem))
}

describe('ADR-027 B5 — L4 note register', () => {
  it('the population is real, and reaches every note declared reachable', () => {
    // 🔻 WHAT THIS SAMPLE WILL NOT CATCH, measured on this tree and stated rather than implied:
    // 119 plans, and the RAREST declared note appears **3 times, all from one corpus**. The stride
    // is a fixed coprime, so a note rarer than roughly 2.5% incidence is deterministically invisible
    // here, not merely unlikely — and **maintenance plans are never generated at all**, so a
    // maintenance-only note would escape the undeclared-note arm entirely. Raising `PER_CORPUS`
    // trades suite time for reach; the choice is recorded, not assumed.
    expect(SAMPLE.plans, 'too few plans generated — every arm below would be near-vacuous')
      .toBeGreaterThanOrEqual(100)
    const reachable = NOTE_SOURCES.filter(n => n.incidence_pct > 0).map(n => n.note)
    const unreached = reachable.filter(n => !SAMPLE.notesSeen.has(n))
    expect(unreached, 'a note declared with a non-zero incidence never appeared — the corpus moved, '
      + 'or the engine stopped stamping it; re-measure before changing the register').toEqual([])
  })

  it('🔴 every note the engine stamps is declared — a sixteenth cannot ship undeclared', () => {
    const declared = new Set(NOTE_SOURCES.map(n => n.note))
    const undeclared = Array.from(SAMPLE.notesSeen.keys()).filter(n => !declared.has(n))
    expect(undeclared, 'a plan-level note with no row in NOTE_SOURCES. Add one: what checks it, '
      + 'which decision path L4 must read, and which L3 owner emits it').toEqual([])
  })

  it('the test-file population is real', () => {
    // Without this the `dedicated_suite` arm below is vacuously satisfied for every row.
    expect(TEST_FILES.length, 'no tracked test files — the dedicated-suite arm would be vacuous')
      .toBeGreaterThanOrEqual(500)
  })

  it('🔴 every `checked_by` claim is true, in BOTH directions', () => {
    // A claimed checker that does not name the note overstates coverage; an UNCLAIMED one that does
    // understates it — and **the understatement is the one that shipped**: three rows read as
    // unchecked or scorecard-only because `dedicated_suite` was not a signal this gate had.
    const wrong: string[] = []
    for (const row of NOTE_SOURCES) {
      for (const [checker, file] of Object.entries(CHECKER_FILES) as [Exclude<NoteChecker, 'dedicated_suite'>, string][]) {
        const present = codeOf(file).includes(row.note)
        const claimed = row.checked_by.includes(checker)
        if (present !== claimed) {
          wrong.push(`${row.note}: ${checker} ${present ? 'DOES' : 'does NOT'} name it in code, register says ${claimed}`)
        }
      }
      const suites = dedicatedSuitesFor(row.note)
      const claimed = row.checked_by.includes('dedicated_suite')
      if ((suites.length > 0) !== claimed) {
        wrong.push(`${row.note}: dedicated suites ${suites.join(', ') || '(none)'}, register says ${claimed}`)
      }
    }
    expect(wrong).toEqual([])
  })

  it('🔴 `L3_DECISION_PATHS` is what the planner actually emits, in BOTH directions', () => {
    // 🔴 THE FIRST CUT OF THIS ARM WAS HOLLOW — `readFileSync` on the planner DIRECTORY, whose only
    // possible outcome is a throw, under an `expect(...).toBeGreaterThan(0)` that could never be
    // reached. It would have reported a passing arm that read nothing. Caught before the commit,
    // and it is the `--section-gap` / `flexShrink` shape: a green tick with nothing behind it.
    //
    // Read from the code so the declaration cannot rot into a stale second copy (`DELOAD-OWNER-01`).
    // Population from git, never `readdirSync`: an untracked scratch file is not a module, which is
    // the lesson `boundary.test.ts` records in its own population arm.
    const files = execSync("git ls-files 'lib/engine/planner/*.ts'", { cwd: process.cwd(), encoding: 'utf8' })
      .trim().split('\n').filter(f => f && !f.endsWith('.test.ts'))
    expect(files.length, 'no tracked planner modules — this arm would be vacuous').toBeGreaterThanOrEqual(4)

    const emitted = new Set<string>()
    for (const f of files) {
      // `what:` in a Decision literal, and `block('path'` — composeBlocks' own helper, which names
      // the path as its FIRST argument rather than in a `what:` field. Missing the second spelling
      // is how a census of this returns 3 where the answer is 9.
      const src = codeOf(f)
      for (const m of Array.from(src.matchAll(/\bwhat:\s*'([^']+)'/g))) emitted.add(m[1] as string)
      for (const m of Array.from(src.matchAll(/\bblock\(\s*'([^']+)'/g))) emitted.add(m[1] as string)
    }
    expect(Array.from(emitted).sort(), 'L3 emits a decision path the register does not declare, or the '
      + 'register declares one L3 no longer emits').toEqual(Array.from(L3_DECISION_PATHS).sort())
  })

  it('every row carries a reason, and no row claims a decision path that does not exist', () => {
    const bad: string[] = []
    for (const row of NOTE_SOURCES) {
      if (!row.reason.trim()) bad.push(`${row.note}: empty reason`)
      if (!row.l3_owner_needed.trim()) bad.push(`${row.note}: no L3 owner named`)
      if (row.decision_path !== null && !L3_DECISION_PATHS.includes(row.decision_path)) {
        bad.push(`${row.note}: claims decision path '${row.decision_path}', which L3 does not emit`)
      }
    }
    expect(bad).toEqual([])
  })

  it('📐 the coverage gaps are the measured ones, and may shrink but not grow', () => {
    // A ratchet, not a snapshot: closing one of these is progress and should edit this arm with the
    // reason in the commit. A NEW unchecked note is a regression and fails here.
    //
    // 🔴 THESE TWO LINES READ `['fitness_signal_note', 'load_residual_note']` AND
    // `['frequency_constraint_note', 'hard_pref_note']` BEFORE THE RE-MEASUREMENT, and all three of
    // those extra names were artefacts of judging coverage against three hand-picked files. The real
    // figure is ONE unchecked note and ZERO scorecard-only ones. ⚠️ **The ratchet would have locked
    // the wrong number in**: a later brick closing `load_residual_note` would have "closed" a gap
    // that never existed and the arm would have gone green on it.
    // 2026-12-05 (ADR027-B5-NOTE-TRUTH-GATE): `fitness_signal_note` left this list when four NOTE_TRUTH
    // predicates were written for its claims. No note is unchecked now.
    expect(Array.from(UNCHECKED_NOTES).sort()).toEqual([])
    // `fitness_signal_note` moves from unchecked to scorecard-only, and the scorecard is its own CI job.
    // ⚠️ `noteTruth.test.ts` also runs these predicates on the golden corpus in the suite, but this
    // signal reads files and cannot see a test that imports the predicates rather than naming the note.
    expect(Array.from(SCORECARD_ONLY_NOTES).sort()).toEqual(['fitness_signal_note'])
  })

  it('🔻 no note is generated from a decision record yet, and that is the state B5 inherits', () => {
    // The day this stops being true is the day B5 proper starts. Asserted so that "L4 is done"
    // cannot be claimed while every row still reads null.
    // ⚠️ `expect(L3_DECISION_PATHS.length).toBe(9)` USED TO SIT HERE and was moved out: the arm
    // above already pins that set in both directions against the code, so a legitimate TENTH
    // decision path would have failed a test whose message is about something else entirely.
    expect(NOTE_SOURCES.every(n => n.decision_path === null)).toBe(true)
  })
})
