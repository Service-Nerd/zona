// ADR-027 B5 — THE NOTE-TRUTH GATE (ADR027-B5-NOTE-TRUTH-GATE), 2026-12-05.
//
// The founder's scope for B5: *"a mechanical gate that every note is true."* ADR-027's exit for the
// layer: *"note truth 100% on the golden corpus."* This file is both halves:
//
//   · every plan-level note the engine stamps names the NOTE_TRUTH predicates that judge its claim
//     (`NoteSource.truth`), or sits in `NOTE_TRUTH_UNJUDGED` with a reason;
//   · every NOTE_TRUTH predicate is run on the golden corpus, and the number of plans it fires on must
//     EQUAL `NOTE_TRUTH_DEBT`. A rise is a new false note; a fall is progress that must be recorded.
//
// B5 is done when the unjudged map is empty and every debt entry is gone.
//
// ⚠️ RUN THE WAY PRODUCTION RUNS. `NODE_ENV=production`, because `validatePlan` throws under test and
// a gate that judges only the plans validation let through would never see the ones it rejects; and
// the clock pinned to `GOLDEN_AS_OF`, because the engine reads today's date for benchmark staleness
// (`docs/contracts/engine.md` § The clock) and an unpinned count drifts with the calendar.
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest'
import { goldenCorpus, GOLDEN_AS_OF } from '@/lib/corpus/goldenCorpus'
import { generate, predicateApplies, runPlanPredicate, type Generated } from '@/lib/scorecard/planRead'
import { NOTE_TRUTH } from '@/lib/scorecard/predicates/noteTruth'
import { NOTE_SOURCES, NOTE_TRUTH_UNJUDGED } from './noteSources'
import { NOTE_TRUTH_DEBT } from './noteTruthDebt'

// Every predicate in the NOTE_TRUTH file, whatever its class: `NT-LOPSIDED-UNDECLARED` is a FIX-class
// omission of the same kind as `NT-TAPER-UNDECLARED`, and filtering it out left it ungated (code review).
const PREDICATES = NOTE_TRUTH
const BY_ID = new Map(PREDICATES.map(p => [p.id, p]))

let plans: Generated[] = []
let rows = 0, refused = 0, thrown = 0

beforeAll(() => {
  vi.stubEnv('NODE_ENV', 'production')
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(`${GOLDEN_AS_OF}T12:00:00`))
  const quiet = console.error
  console.error = () => {}
  try {
    for (const row of goldenCorpus()) {
      rows++
      const r = generate({ input: row.input, planStart: row.planStart, today: row.asOf, tier: row.tier })
      if (r.g) plans.push(r.g)
      else if (r.outcome === 'thrown') thrown++
      else refused++
    }
  } finally {
    console.error = quiet
    vi.useRealTimers()
    vi.unstubAllEnvs()
  }
}, 120_000)

afterAll(() => { plans = [] })

const hits = (pred: (typeof PREDICATES)[number], g: Generated) =>
  predicateApplies(pred, g.kind) && runPlanPredicate(pred, g.plan, g.input) !== null
const fires = (pred: (typeof PREDICATES)[number], ps: Generated[]) => ps.filter(g => hits(pred, g)).length

describe('ADR027-B5-NOTE-TRUTH-GATE — every note the engine writes is true of its plan', () => {
  it('the population is the golden corpus, generated, and nothing threw', () => {
    // 📐 2026-12-05: 1,156 rows → 663 plans, 493 refused (the golden corpus covers the wizard's whole
    // answer space, including inputs the engine declines), 0 thrown.
    expect(rows, 'the golden corpus is empty or shrank').toBeGreaterThan(1000)
    expect(plans.length, 'too few plans: every count below would be near-vacuous').toBeGreaterThan(500)
    expect(thrown, 'the product path threw: those plans are invisible to every arm below').toBe(0)
    expect(PREDICATES.length).toBeGreaterThan(15)
  })

  it('🔴 every note names the predicates that judge it, or says why none does', () => {
    const bad: string[] = []
    for (const row of NOTE_SOURCES) {
      const listed = row.note in NOTE_TRUTH_UNJUDGED
      if (row.truth.length === 0 && !listed) bad.push(`${row.note}: no truth predicate and no NOTE_TRUTH_UNJUDGED reason`)
      if (row.truth.length > 0 && listed) bad.push(`${row.note}: has a truth predicate, so remove it from NOTE_TRUTH_UNJUDGED`)
      for (const id of row.truth) if (!BY_ID.has(id)) bad.push(`${row.note}: '${id}' is not a NOTE_TRUTH predicate`)
    }
    for (const note of Object.keys(NOTE_TRUTH_UNJUDGED)) {
      if (!NOTE_SOURCES.some(r => r.note === note)) bad.push(`NOTE_TRUTH_UNJUDGED names '${note}', which is not in the register`)
      if (!NOTE_TRUTH_UNJUDGED[note]?.trim()) bad.push(`${note}: empty reason`)
    }
    expect(bad).toEqual([])
  })

  it('📐 the unjudged notes may shrink, not grow', () => {
    expect(Object.keys(NOTE_TRUTH_UNJUDGED).sort()).toEqual([
      'hr_assumption_note', 'intensity_reentry_omission_note', 'load_residual_note',
      'short_opening_block_note', 'terrain_effort_note', 'uncovered_runway_note',
    ])
  })

  it('🔴 a note\'s `truth` is exactly the predicates that READ it, in both directions', () => {
    // Read from each predicate's compiled source: every `metaNote(<plan>, '<field>')` call. The CALL, not
    // a bare string, so a mention or an unrelated literal cannot vouch for a binding (code review). A comment
    // that spells out the whole call would; `Function.toString` keeps comments.
    // Both directions: a declared predicate that does not read the note overstates what judges it, and
    // a predicate that reads it undeclared would leave the note listed as unjudged when it is judged.
    const reads = (src: string) => new Set(Array.from(src.matchAll(/metaNote\)?\(\s*\w+\s*,\s*['"`](\w+_note)['"`]/g), m => m[1] as string))
    const readers = new Map<string, string[]>()
    for (const p of PREDICATES) for (const note of Array.from(reads(p.test.toString()))) readers.set(note, [...(readers.get(note) ?? []), p.id])
    expect(readers.size, 'almost no predicate reads a note by name: the extraction is broken and this arm is near-vacuous').toBeGreaterThan(5)
    const bad: string[] = []
    for (const row of NOTE_SOURCES) {
      const actual = (readers.get(row.note) ?? []).sort(), declared = Array.from(row.truth).sort()
      if (actual.join() !== declared.join()) bad.push(`${row.note}: declared [${declared.join(', ')}], read by [${actual.join(', ')}]`)
    }
    for (const note of Array.from(readers.keys())) if (!NOTE_SOURCES.some(r => r.note === note)) bad.push(`a predicate reads '${note}', which is not in the register`)
    expect(bad).toEqual([])
  })

  it('🔴 the false notes on the golden corpus are exactly the declared debt: none new, none fixed unrecorded', () => {
    const actual: Record<string, number> = {}
    for (const p of PREDICATES) { const n = fires(p, plans); if (n > 0) actual[p.id] = n }
    const wrong: string[] = []
    for (const id of Array.from(new Set([...Object.keys(actual), ...Object.keys(NOTE_TRUTH_DEBT)]))) {
      const a = actual[id] ?? 0, d = NOTE_TRUTH_DEBT[id] ?? 0
      if (!BY_ID.has(id)) wrong.push(`${id}: in NOTE_TRUTH_DEBT and not a NOTE_TRUTH predicate`)
      else if (a > d) wrong.push(`${id}: fires on ${a} plans, debt says ${d}. A note became false`)
      else if (a < d) wrong.push(`${id}: fires on ${a} plans, debt says ${d}. Progress: lower the debt to ${a}, with the reason in the commit`)
    }
    expect(wrong, wrong.join('\n')).toEqual([])
  })

  it('📐 the headline: plans carrying at least one false note', () => {
    const falsePlans = plans.filter(g => PREDICATES.some(p => hits(p, g))).length
    const debtTotal = Object.values(NOTE_TRUTH_DEBT).reduce((a, b) => a + b, 0)
    // Not a gate of its own: the arm above holds every class. Printed so the number B5 is driving to
    // zero is visible in every run, and asserted consistent so it cannot read 0 while debt remains.
    console.log(`note truth on the golden corpus: ${plans.length - falsePlans} of ${plans.length} plans carry no false note`)
    expect(falsePlans === 0).toBe(debtTotal === 0)
  })
})
