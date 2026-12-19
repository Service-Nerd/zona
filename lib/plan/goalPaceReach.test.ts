// GOAL-PACE-REACHABLE-01 (§120 Amendment 2, Coaching Board 2026-10-27). On a benchmarked time-target plan, goal-paced
// work is prescribed only while the goal is within GOAL_PACE_MAX_STRETCH_PCT (5) of current race fitness; past it the
// plan trains the fitness the runner has and says so. Measured before: at 15% past fitness, 100% of goal-paced sessions
// at every distance were faster than the runner's own threshold.
import { describe, it, expect } from 'vitest'
import { goalPaceReach, goalGapSentence, goalGapClause, benchmarkFreshness, hasGoalGapSentence, replaceGoalGapSentence } from './goalPaceReach'
import { runEngine } from './engine'
import { applyRecalibration } from './ruleEngine'

import { mergePlan, quotesGoalPace, type WeekCopyRejection } from '@/lib/ai/enrich'
import { GENERATION_CONFIG } from './generationConfig'
import { V1_SESSION_CATALOGUE, requiredPaceAnchors } from './sessionCatalogueData'
import { slowGoalDates, slowGoalGrid } from './slowGoalGrid'
import { parsePaceMidpoint } from './paceParse'
import type { GeneratorInput, Plan } from '@/types/plan'
import { gateViolations } from '@/lib/engine/gate'

const { planStart, benchmarkDate } = slowGoalDates()
// The runway is 1–7 days by weekday; pin it (see weekdayOverrunNote.test.ts).
const today = new Date(Date.parse(`${planStart}T00:00:00Z`) - 7 * 864e5).toISOString().slice(0, 10)
const build = (input: GeneratorInput): Plan | null => {
  const o = runEngine({ input, tier: 'paid', displayUnits: 'km', planStart, today })
  return o.kind === 'refusal' ? null : o.plan
}
const GOAL_ROWS = new Set(V1_SESSION_CATALOGUE.filter(r => requiredPaceAnchors(r).some(a => a === 'goal' || a === 'HM')).map(r => r.id))
const sessions = (p: Plan) => p.weeks.flatMap(w => Object.values(w.sessions)).filter(Boolean) as NonNullable<Plan['weeks'][0]['sessions']['mon']>[]

// Every 4th slow-goal case (240): all benchmarks, distances and the four gaps. Built ONCE.
const sample = slowGoalGrid(planStart, benchmarkDate).filter((_, i) => i % 4 === 0)
  .map(c => { const { gap, ...input } = c; return { gap, input: input as unknown as GeneratorInput, plan: build(input as unknown as GeneratorInput) } })
  .filter((x): x is { gap: number; input: GeneratorInput; plan: Plan } => x.plan != null)

describe('the owner', () => {
  it('no benchmark, no claim', () => expect(goalPaceReach({ vdot: undefined, raceDistanceKm: 10, goalPaceMinPerKm: 5 })).toBeNull())
  it('no goal, no claim', () => expect(goalPaceReach({ vdot: 40, raceDistanceKm: 10, goalPaceMinPerKm: null })).toBeNull())
  it('🔴 withheld exactly past the line', () => {
    // VDOT 40 → ~49:18 10K, 4:56/km. 4% faster: inside. 6% faster: past.
    const fit = goalPaceReach({ vdot: 40, raceDistanceKm: 10, goalPaceMinPerKm: 4.93 })!
    const at = (pct: number) => goalPaceReach({ vdot: 40, raceDistanceKm: 10, goalPaceMinPerKm: 4.93 * (1 - fit.gapPct / 100) * (1 - pct / 100) })!
    expect(at(4).withheld).toBe(false)
    expect(at(6).withheld).toBe(true)
  })
  it('the GAP CLAUSE is still the founder\'s, verbatim, with the gap rounded', () => {
    // 🧭 GOALPACE-GAP-LEVER-COPY-01 required a LEVER, not a rewrite. His sentence survives word
    // for word and the lever is appended, so this arm pins the clause rather than the whole string.
    expect(goalGapClause(12.4)).toBe('Your target is about 12% quicker than your recent run suggests, so sessions are set to what you can run now.')
    for (const f of ['fresh', 'stale_or_unknown'] as const) {
      expect(goalGapSentence(12.4, f)).toContain(goalGapClause(12.4))
      expect(goalGapSentence(12.4, f), 'no em dash in a sentence the runner reads').not.toMatch(/—/)
    }
  })

  it('🔴 names a lever, and a DIFFERENT one depending on the benchmark\'s age', () => {
    // A trial inside VDOT_STALENESS_FRESH_WEEKS moves the ramp by nothing, so "test again" there
    // would be advice that cannot work. The lever is the race instead.
    expect(goalGapSentence(7, 'stale_or_unknown')).toContain('A fresh 5K time trial updates them; close the gap and a new plan trains you at your target.')
    expect(goalGapSentence(7, 'fresh')).toContain('run the race you trained for')
    expect(goalGapSentence(7, 'fresh'), 'a fresh benchmark must not be told to retest')
      .not.toMatch(/time trial/)
    // Both are one added sentence, not a paragraph: brand voice is one sentence where it can be.
    for (const f of ['fresh', 'stale_or_unknown'] as const) {
      const lever = goalGapSentence(7, f).replace(goalGapClause(7), '').trim()
      expect(lever.split('. ').length, `the lever is more than one sentence: ${lever}`).toBe(1)
    }
  })

  it('an UNDATED benchmark takes the lever, because unknown is not fresh', () => {
    const base = GENERATION_CONFIG.VDOT_CONSERVATIVE_DISCOUNT_PCT
    // 🔴 The ramp leaves the discount at base when there is no date, so a discount test ALONE
    // reads "fresh" for a benchmark whose age we do not know — and "nothing to retest" is then a
    // claim we cannot make.
    expect(benchmarkFreshness({ hasDate: false, discountPct: base })).toBe('stale_or_unknown')
    expect(benchmarkFreshness({ hasDate: true,  discountPct: base })).toBe('fresh')
    expect(benchmarkFreshness({ hasDate: true,  discountPct: base + 1 })).toBe('stale_or_unknown')
  })

  it('the matcher accepts BOTH branches, or the invariant fails for fresh benchmarks', () => {
    // `invariants.ts` requires the sentence on every withheld plan. A matcher keyed on the whole
    // string would answer false for one branch, i.e. for exactly the runners with a fresh benchmark.
    expect(hasGoalGapSentence(goalGapSentence(9, 'fresh'))).toBe(true)
    expect(hasGoalGapSentence(goalGapSentence(9, 'stale_or_unknown'))).toBe(true)
    expect(hasGoalGapSentence('Demanding: something else entirely.')).toBe(false)
  })
})

// §120 Amendment 3 (Coaching Board 2026-11-07, GOALPACE-REACH-COMPARATOR-01) — the comparator is named, and pinned.
//
// Am. 2 said "the runner's current RACE-FITNESS pace" and named no VDOT, while the plan carries two: `meta.vdot` is
// RAW and `meta.vdot_training_anchor` is the §10-DISCOUNTED anchor. Two of the fourteen benchmarked time-target
// runners in production turn on which is read, so a sentence nobody wrote was deciding real prescriptions. The board
// ratified the discounted anchor: the line bounds what a plan may ASK, and a plan asks in the currency its own
// sessions are priced in.
//
// 🔴 WHY THIS IS NOT AN INVARIANT, AND THE REASON IS ALREADY WRITTEN INSIDE THE INVARIANT.
// `INV-PLAN-GOAL-PACE-REACHABLE`'s own comment records a code-review decision: the withholding is verified against
// `meta.goal_pace_reach.vdot`, "NOT `vdot_training_anchor`… a recalibration rewrites the anchor and leaves the
// sessions, so checking against it would call a correct decision wrong the day after a time trial". The two fields
// are therefore LEGITIMATELY unequal after a recalibration, and a validatePlan arm asserting equality would fire on
// correct plans. The equality is a property of the STAMP, so it is checked where the stamp is made.
//
// ⚠️ SPIKED BEFORE THE RULING, THEN REVERTED, AND THIS IS THE GAP IT FOUND. Swapping the comparator to `vdotRaw` made
// the invariant error for two DOWNSTREAM reasons in turn — first the record (`8.9% past… goal_pace_withheld absent`),
// then §25's current-pace long-run finish — while NOTHING said the comparator had moved. Three coupled sites, and the
// one check that names the cause is this one.
describe('§120 Am. 3 — the reachability line is decided at the DISCOUNTED anchor', () => {
  // ⚠️ THE SEPARATION RESTS ON §10's BASE CONSERVATISM, NOT ON STALENESS, and the first version of this comment said
  // the opposite ("a stale-enough benchmark"). `slowGoalDates()` puts the benchmark 14 days back, INSIDE
  // `VDOT_STALENESS_FRESH_WEEKS` (4), so the staleness ramp contributes exactly nothing here: the anchor and the raw
  // VDOT differ by `VDOT_CONSERVATIVE_DISCOUNT_PCT` (3) alone. That is deliberate — a stale fixture would be a
  // wall-clock dependency, which is the defect `GOALPACE-5K-CLOCK-01` just removed from the sibling file — but it
  // means both arms below go red on a CORRECT engine if that base discount ever reaches 0. Asserted, so the failure
  // says which. (Found by /code-review, 2026-11-07.)
  const input: any = {
    age: 38, goal: 'time_target', race_distance_km: 10, target_time: '0:46:00', days_available: 4,
    current_weekly_km: 35, longest_recent_run_km: 12, user_declared_level: 'intermediate', training_age: '2-5yr',
    recent_quality_training: 'occasional', race_date: new Date(Date.parse(`${planStart}T00:00:00Z`) + 84 * 864e5).toISOString().slice(0, 10), max_hr: 185, resting_hr: 50,
    benchmark: { type: 'race', distance_km: 10, time: '0:49:00', benchmark_date: benchmarkDate },
  }
  const plan: any = runEngine({ input, tier: 'paid', displayUnits: 'km', planStart, today })
  const meta = (plan.kind === 'refusal' ? null : plan.plan.meta) as any

  it('🔴 the decision is stamped at `vdot_training_anchor`, never at the raw `meta.vdot`', () => {
    expect(meta, 'this fixture must generate, or the arm has no subject').toBeTruthy()
    expect(GENERATION_CONFIG.VDOT_CONSERVATIVE_DISCOUNT_PCT,
      'the anchor/raw separation these two arms rest on IS this constant; at 0 they compare equal figures').toBeGreaterThan(0)
    expect(meta.goal_pace_reach, '§120 Am. 2 records a decision on every benchmarked time-target plan').toBeTruthy()
    expect(meta.vdot_training_anchor).toBeLessThan(meta.vdot)  // the discount is live, so the two differ
    // `vdot_training_anchor` is rounded to 1dp and `goal_pace_reach.vdot` to 2dp, so compare within half a tenth.
    expect(Math.abs(meta.goal_pace_reach.vdot - meta.vdot_training_anchor),
      `decided at ${meta.goal_pace_reach.vdot}, anchor ${meta.vdot_training_anchor}, raw ${meta.vdot} — §120 Am. 3 pins this to the ANCHOR`)
      .toBeLessThanOrEqual(0.05)
    expect(Math.abs(meta.goal_pace_reach.vdot - meta.vdot),
      'if this is the equal pair, the comparator has been swapped to the raw VDOT and Am. 2\'s measured harm is back')
      .toBeGreaterThan(0.05)
  })

  it('the 5 is a COHERENCE bound: the goal is judged against the paces this plan prescribes', () => {
    // Seiler, at the sitting: applied to a discounted figure, 5% is not the published improvement mean.
    expect(meta, 'guarded, like its sibling — a refused fixture must say so, not throw a TypeError').toBeTruthy()
    expect(GENERATION_CONFIG.GOAL_PACE_MAX_STRETCH_PCT).toBe(5)
    expect(meta.vdot_discount_applied_pct, 'the discount is what makes the two comparators differ').toBeGreaterThan(0)
  })
})

describe('past the line the plan trains the fitness the runner has', () => {
  const past = sample.filter(x => x.gap >= 0.15)
  const inside = sample.filter(x => x.gap === 0)
  it('the sample reaches both sides of the line at every distance', () => {
    for (const d of [5, 10, 21.1, 42.2]) {
      expect(past.some(x => x.input.race_distance_km === d), `past @ ${d}`).toBe(true)
      expect(inside.some(x => x.input.race_distance_km === d), `inside @ ${d}`).toBe(true)
    }
  })
  it('🔴 every plan past the line is stamped, carries no goal-pace work and no goal or HM row', () => {
    for (const { plan } of past) {
      expect(plan.meta.goal_pace_withheld).toBeDefined()
      for (const s of sessions(plan)) {
        expect(s.stimulus, s.label).not.toBe('race_pace')
        expect(GOAL_ROWS.has(s.catalogue_id ?? ''), `${s.label} (${s.catalogue_id})`).toBe(false)
      }
    }
  })
  it('🔴 and names the gap, and records the decision with the VDOT it was made at', () => {
    for (const { plan } of past) {
      expect(hasGoalGapSentence(plan.meta.difficulty_note), plan.meta.difficulty_note).toBe(true)
      expect(plan.meta.goal_pace_reach?.vdot).toBeGreaterThan(0)
    }
  })
  it('🔴 a LOUDER note keeps its own sentence and lever, and the gap follows it', () => {
    const louder = past.filter(({ plan }) => !plan.meta.difficulty_note!.startsWith('Your target is about'))
    expect(louder.length, 'the sample must reach a withheld plan whose inputs or timeline speak first').toBeGreaterThan(0)
    for (const { plan } of louder) expect(plan.meta.difficulty_note).toMatch(/\. Your target is about \d+% quicker/)
  })
  it('🔴 inside the line nothing is withheld, and goal-pace work is still prescribed where §22 asks for it', () => {
    for (const { plan } of inside) {
      expect(plan.meta.goal_pace_withheld).toBeUndefined()
      expect(plan.meta.goal_pace_reach, 'the decision is recorded either way').toBeDefined()
    }
    const withGoalWork = inside.filter(({ plan }) => sessions(plan).some(s => s.stimulus === 'race_pace'))
    expect(withGoalWork.length).toBeGreaterThan(inside.length / 2)
  })
  it('the check is clean on every plan the engine built', () => {
    const v = sample.flatMap(({ input, plan }) => gateViolations(plan, input, 'saved').filter(x => x.code === 'INV-PLAN-GOAL-PACE-REACHABLE'))
    expect(v).toEqual([])
  })
})

describe('GOAL-PACE-LR-CURRENT-01 — past the line §25\'s finish is run at CURRENT race pace, in the founder\'s words', () => {
  const VOICE = { 42.2: 'Easy first. Finish at the marathon pace you could run today, on tired legs.', 21.1: 'Easy first. Final third at the half pace you could run today.' } as const
  const lrsOf = (p: Plan) => sessions(p).filter(s => s.catalogue_id === 'mp_long_run' || s.catalogue_id === 'hm_pace_long_run')
  const pastLong = sample.filter(x => x.gap >= 0.15 && (x.input.race_distance_km === 42.2 || x.input.race_distance_km === 21.1))
  it('🔴 a non-beginner past the line still gets the race-pace long run, priced at their current pace, never the goal', () => {
    const withLr = pastLong.filter(({ plan }) => lrsOf(plan).length > 0)
    expect(withLr.length, 'the sample must reach past-the-line HM/MAR plans with the finish').toBeGreaterThan(0)
    for (const { input, plan } of withLr) for (const s of lrsOf(plan)) {
      expect(s.lr_segment_pace, s.label).toBeTruthy()
      // Compared as PACES, not strings: the segment is a band and the goal a single pace. Past the line the finish
      // must sit well slower than the goal (more than the rehearsal tolerance).
      const seg = parsePaceMidpoint(s.lr_segment_pace!)!, goal = parsePaceMidpoint(plan.meta.goal_pace_per_km!)!
      expect(seg, `${s.lr_segment_pace} vs goal ${plan.meta.goal_pace_per_km}`).toBeGreaterThan(goal * (1 + GENERATION_CONFIG.GOAL_PACE_REHEARSAL_TOLERANCE_PCT / 100))
      expect(s.coach_notes?.[0]).toBe(VOICE[input.race_distance_km as 42.2 | 21.1])
      expect((s.coach_notes ?? []).join(' ')).not.toMatch(/goal/i)
    }
  })
  it('inside the line the finish is still at goal pace, in each row\'s own voice', () => {
    for (const [d, voice] of [[42.2, 'Easy first. Hit goal pace on tired legs.'], [21.1, 'Easy first. Final third at HM goal pace.']] as const) {
      const inLong = sample.filter(x => x.gap === 0 && x.input.race_distance_km === d).flatMap(({ plan }) => lrsOf(plan))
      expect(inLong.length, `${d} km`).toBeGreaterThan(0)
      for (const s of inLong) expect(s.coach_notes?.[0]).toBe(voice)
    }
  })
  it('🔴 the check: a withheld plan\'s finish priced at anything but current race pace is caught', () => {
    const c = pastLong.find(({ plan }) => lrsOf(plan).length > 0)!
    const p: Plan = JSON.parse(JSON.stringify(c.plan))
    const lr = lrsOf(p)[0]!; lr.lr_segment_pace = p.meta.goal_pace_per_km   // priced at the goal again
    const msgs = gateViolations(p, c.input, 'saved').filter(v => v.code === 'INV-PLAN-GOAL-PACE-REACHABLE').map(v => v.message)
    expect(msgs.some(m => m.startsWith('long-run finish off race pace')), msgs.join(' | ')).toBe(true)
  })
})

describe('RACE-DAY-PACE-WITHHELD-01 — race day opens at the pace the training supports (§80 Am. 2)', () => {
  const raceOf = (p: Plan) => sessions(p).find(s => s.type === 'race')!
  const pastRace = sample.filter(x => x.gap >= 0.15)
  it('🔴 past the line: the founder\'s words, the current race pace, never goal pace', () => {
    expect(pastRace.length).toBeGreaterThan(0)
    for (const { plan } of pastRace) {
      const r = raceOf(plan)
      expect(r.race_opening_pace, r.label).toMatch(/^\d+:\d{2} \/km$/)
      expect(r.coach_notes?.[0]).toMatch(/^Start slower than feels right\. First [\d.]+ km at \d+:\d{2} \/km, the pace your training says you can hold today\. If halfway feels controlled, that's where you go after your goal\.$/)
      expect((r.coach_notes ?? []).join(' ')).not.toMatch(/goal pace/i)
      expect(r.coach_notes?.[0]).not.toMatch(/—/)
    }
  })
  it('inside the line race day still opens at goal pace (§80 Am. 1), with nothing recorded', () => {
    for (const { plan } of sample.filter(x => x.gap === 0)) {
      const r = raceOf(plan)
      expect(r.race_opening_pace).toBeUndefined()
      expect(r.coach_notes?.[0]).toMatch(/at goal pace: /)
    }
  })
  it('🔴 the check catches a withheld plan that opens at goal pace again', () => {
    const c = pastRace[0]!
    const p: Plan = JSON.parse(JSON.stringify(c.plan)); const r = raceOf(p)
    r.coach_notes = ['Start slower than feels right. First 1.2 km at goal pace: 4:30 /km.', r.coach_notes?.[1]]
    const msgs = gateViolations(p, c.input, 'saved').filter(v => v.code === 'INV-PLAN-GOAL-PACE-REACHABLE').map(v => v.message)
    expect(msgs.some(m => m.startsWith('race day opening:')), msgs.join(' | ')).toBe(true)
  })
  it('🔴 a confirmed time trial moves the opening pace and the sentence with it (McMillan, binding)', () => {
    const c = pastRace.find(x => x.input.race_distance_km === 10) ?? pastRace[0]!
    const before = raceOf(c.plan)
    // A faster benchmark at the same distance as the original, dated today.
    const b = (c.input as any).benchmark
    const [h, m, sec] = String(b.time).split(':').map(Number); const faster = Math.round((h * 3600 + m * 60 + sec) * 0.95)
    const t = `${Math.floor(faster / 3600)}:${String(Math.floor(faster % 3600 / 60)).padStart(2, '0')}:${String(faster % 60).padStart(2, '0')}`
    const after = raceOf(applyRecalibration(c.plan, { ...b, time: t, benchmark_date: today }, 1))
    expect(after.race_opening_pace).not.toBe(before.race_opening_pace)
    expect(parsePaceMidpoint(after.race_opening_pace!)!).toBeLessThan(parsePaceMidpoint(before.race_opening_pace!)!)
    expect(after.coach_notes?.[0]).toContain(after.race_opening_pace!)
    expect(after.coach_notes?.slice(1)).toEqual(before.coach_notes?.slice(1))
  })
  it('🔴 a plan built BEFORE §80 Am. 2 (no race_day mark) is not held to it', () => {
    const c = pastRace[0]!
    const p: Plan = JSON.parse(JSON.stringify(c.plan)); const r = raceOf(p)
    delete p.meta.goal_pace_reach!.race_day; delete r.race_opening_pace
    r.coach_notes = ['Start slower than feels right. First 1.2 km at goal pace: 4:30 /km.', r.coach_notes?.[1]]
    expect(gateViolations(p, c.input, 'saved').filter(v => v.code === 'INV-PLAN-GOAL-PACE-REACHABLE').map(v => v.expected)).not.toContain('race day opens at current race fitness')
  })
  it('🔴 a time trial that puts fitness past the goal never makes the opening faster than the goal', () => {
    const c = pastRace.find(x => x.gap >= 0.15)!
    const b = (c.input as any).benchmark
    const [h, m, sec] = String(b.time).split(':').map(Number); const much = Math.round((h * 3600 + m * 60 + sec) * 0.6)
    const t = `${Math.floor(much / 3600)}:${String(Math.floor(much % 3600 / 60)).padStart(2, '0')}:${String(much % 60).padStart(2, '0')}`
    const after = applyRecalibration(c.plan, { ...b, time: t, benchmark_date: today }, 1)
    expect(raceOf(after).race_opening_pace).toBe(raceOf(c.plan).race_opening_pace)
    expect(raceOf(after).coach_notes).toEqual(raceOf(c.plan).coach_notes)
    expect(gateViolations(after, c.input, 'saved').filter(v => v.code === 'INV-PLAN-GOAL-PACE-REACHABLE')).toEqual([])
  })
  it('🔴 AI copy on the race session sits beside the opening, never replaces it', () => {
    const c = pastRace[0]!
    const w = c.plan.weeks.find(x => Object.values(x.sessions).some(s => s?.type === 'race'))!
    const [day] = Object.entries(w.sessions).find(([, s]) => s?.type === 'race')!
    const out = mergePlan(c.plan, { meta: {}, weeks: [{ n: w.n, label: w.label, theme: w.theme, sessions: { [day]: { coach_notes: ['Big day. Trust the work.'] } } }] } as never, 'paid')
    const notes = (out.weeks.find(x => x.n === w.n)!.sessions as Record<string, { coach_notes?: string[] }>)[day]!.coach_notes!
    expect(notes).toContain(raceOf(c.plan).coach_notes![0])
    expect(notes).toContain('Big day. Trust the work.')
  })
  it('a recalibration never touches an inside-the-line race opening', () => {
    const c = sample.find(x => x.gap === 0)!
    const b = (c.input as any).benchmark
    const after = raceOf(applyRecalibration(c.plan, { ...b, benchmark_date: today }, 1))
    expect(after.coach_notes).toEqual(raceOf(c.plan).coach_notes)
  })
})

describe('a runner with NO benchmark is never given a MEASURED decision', () => {
  // §120 Am. 4 (2026-12-10) bounds this runner against the plan's own CV instead (`goalPaceUnbenchmarked.test.ts`), so
  // the old "never stamped" no longer holds. What Am. 2 still guarantees: no gap, no decision record, never `measured`.
  it('🔴 never a measured decision, whatever the goal', () => {
    const c = sample.find(x => x.gap >= 0.3 && x.input.race_distance_km === 21.1)!
    const { benchmark, ...noBench } = c.input as GeneratorInput & { benchmark?: unknown }
    const plan = build(noBench as GeneratorInput)!
    // This case's goal is past its estimated CV, so §120 Am. 4 withholds it: on the ESTIMATED basis, with no gap.
    expect(plan.meta.goal_pace_withheld).toEqual({ basis: 'estimated' })
    expect(plan.meta.goal_pace_reach).toBeUndefined()
  })
})

describe('INV-PLAN-GOAL-PACE-REACHABLE fires in every direction', () => {
  const pastCase = sample.find(x => x.gap >= 0.15 && x.input.race_distance_km === 10 && sessions(x.plan).some(s => s.type === 'quality'))!
  const insideCase = sample.find(x => x.gap === 0 && x.input.race_distance_km === 10 && sessions(x.plan).some(s => s.type === 'quality'))!
  // ADR-027 B8: the gate's finding states its cause in `message` (the verifier's detail); `expected` is empty.
  const hits = (p: Plan, input: GeneratorInput) => gateViolations(p, input, 'saved').filter(v => v.code === 'INV-PLAN-GOAL-PACE-REACHABLE').map(v => v.message)
  const has = (msgs: string[], cause: string) => msgs.some(m => m.startsWith(cause))
  const copy = (p: Plan): Plan => JSON.parse(JSON.stringify(p))
  it('🔴 past the line with no stamp', () => {
    const p = copy(pastCase.plan); delete p.meta.goal_pace_withheld
    expect(has(hits(p, pastCase.input), 'not withheld past the line')).toBe(true)
  })
  it('🔴 a stamp inside the line', () => {
    const p = copy(insideCase.plan); p.meta.goal_pace_withheld = { gap_pct: 0 }
    expect(has(hits(p, insideCase.input), 'withheld inside the line')).toBe(true)
  })
  it('🔴 goal-pace work on a withheld plan', () => {
    const p = copy(pastCase.plan)
    const q = sessions(p).find(s => s.type === 'quality')!; q.stimulus = 'race_pace'
    expect(has(hits(p, pastCase.input), 'still rehearses goal pace')).toBe(true)
  })
  it('🔴 a withheld plan that does not name the gap', () => {
    const p = copy(pastCase.plan); p.meta.difficulty_note = 'Demanding.'
    expect(has(hits(p, pastCase.input), 'the gap not named')).toBe(true)
  })
  it('🔴 a withholding with no decision record', () => {
    const p = copy(pastCase.plan); delete p.meta.goal_pace_reach
    expect(has(hits(p, pastCase.input), 'withheld with no decision record')).toBe(true)
  })
  it('🔴 a decision recorded for a runner with no benchmark', () => {
    const { benchmark, ...noBench } = pastCase.input as GeneratorInput & { benchmark?: unknown }
    expect(has(hits(copy(pastCase.plan), noBench as GeneratorInput), 'a decision with no benchmark')).toBe(true)
  })
  it('🔴 a patched plan keeps its history: goal-pace work before `from_week` is not a violation, at or after it is', () => {
    const p = copy(pastCase.plan)
    const qw = p.weeks.filter(w => Object.values(w.sessions).some(s => s?.type === 'quality'))
    const early = qw[0]!, late = qw[qw.length - 1]!
    Object.values(early.sessions).find(s => s?.type === 'quality')!.stimulus = 'race_pace'
    p.meta.goal_pace_reach = { ...p.meta.goal_pace_reach!, from_week: early.n + 1 }
    expect(has(hits(p, pastCase.input), 'still rehearses goal pace')).toBe(false)
    Object.values(late.sessions).find(s => s?.type === 'quality')!.stimulus = 'race_pace'
    expect(has(hits(p, pastCase.input), 'still rehearses goal pace')).toBe(true)
  })
  it('🔴 a week the runner KEPT (kept_weeks) keeps its goal-pace work; the same week not kept is caught', () => {
    const p = copy(pastCase.plan)
    const qw = p.weeks.filter(w => Object.values(w.sessions).some(s => s?.type === 'quality'))
    const mid = qw[Math.floor(qw.length / 2)]!
    Object.values(mid.sessions).find(s => s?.type === 'quality')!.stimulus = 'race_pace'
    expect(has(hits(p, pastCase.input), 'still rehearses goal pace')).toBe(true)
    p.meta.goal_pace_reach = { ...p.meta.goal_pace_reach!, kept_weeks: [mid.n] }
    expect(has(hits(p, pastCase.input), 'still rehearses goal pace')).toBe(false)
  })
  it('a plan built BEFORE the rule (no record, no stamp, past the line) is not called a defect', () => {
    const p = copy(pastCase.plan); delete p.meta.goal_pace_reach; delete p.meta.goal_pace_withheld
    expect(hits(p, pastCase.input)).toEqual([])
  })
  it('a REAL recalibration that moves the plan\'s VDOT does not make the recorded decision read as wrong', () => {
    // A real one, not a poked anchor: it rewrites the race opening too, which a fake would leave inconsistent.
    const b = (pastCase.input as any).benchmark
    const [h, m, sec] = String(b.time).split(':').map(Number); const faster = Math.round((h * 3600 + m * 60 + sec) * 0.9)
    const t = `${Math.floor(faster / 3600)}:${String(Math.floor(faster % 3600 / 60)).padStart(2, '0')}:${String(faster % 60).padStart(2, '0')}`
    const p = applyRecalibration(copy(pastCase.plan), { ...b, time: t, benchmark_date: today }, 1)
    expect(p.meta.vdot_training_anchor).not.toBe(pastCase.plan.meta.vdot_training_anchor)
    expect(hits(p, pastCase.input)).toEqual([])
  })
})

describe('the AI layer cannot put the withheld goal pace back', () => {
  // A plan that has quality to enrich (a staged beginner's base-building weeks carry none).
  const plan = sample.find(x => x.gap >= 0.15 && x.input.race_distance_km === 10 && sessions(x.plan).some(s => s.type === 'quality'))!.plan
  const w = plan.weeks.find(x => Object.values(x.sessions).some(s => s?.type === 'quality'))!
  const [day, s] = Object.entries(w.sessions).find(([, s]) => s?.type === 'quality')!
  const enriched = (notes: string[]) => ({ meta: {}, weeks: [{ n: w.n, label: w.label, theme: w.theme, sessions: { [day]: { coach_notes: notes } } }] }) as never
  const notesOf = (p: Plan) => (p.weeks.find(x => x.n === w.n)!.sessions as Record<string, { coach_notes?: string[] }>)[day]!.coach_notes
  it('🔴 a note quoting {{goal_pace}} is refused and recorded; the engine notes stay', () => {
    const rejected: WeekCopyRejection[] = []
    const out = mergePlan(plan, enriched(['Hold {{goal_pace}} for each rep.']), 'paid', r => rejected.push(r))
    expect(notesOf(out)).toEqual(s!.coach_notes)
    expect(rejected).toEqual([{ weekN: w.n, field: 'coach_notes', token: '{{goal_pace}}' }])
  })
  it('🔴 the token in other spacing, and the literal pace, are refused too', () => {
    const lit = plan.meta.goal_pace_per_km!.match(/\d+:\d{2}/)![0]
    for (const note of ['Hold {{ goal_pace }}.', `Hold ${lit} per km for each rep.`, 'Hit goal pace over the last stretch.']) {
      const out = mergePlan(plan, enriched([note]), 'paid')
      expect(notesOf(out), note).toEqual(s!.coach_notes)
    }
    expect(quotesGoalPace(`Hold 1${lit}`, plan.meta.goal_pace_per_km), 'a longer number that merely contains it').toBe(false)
  })
  it('a note that does not quote it is merged as usual', () => {
    const out = mergePlan(plan, enriched(['Settle in. Hold {{session_pace}}.']), 'paid')
    expect(notesOf(out)?.[0]).toBe('Settle in. Hold {{session_pace}}.')
  })
  it('on a plan that is NOT withheld, {{goal_pace}} is merged as before', () => {
    const p: Plan = JSON.parse(JSON.stringify(plan)); delete p.meta.goal_pace_withheld
    const out = mergePlan(p, enriched(['Hold {{goal_pace}} for each rep.']), 'paid')
    expect(notesOf(out)?.[0]).toBe('Hold {{goal_pace}} for each rep.')
  })
})

describe('RECAL-GOAL-REACH-02 — the lever no longer promises a reset a trial cannot give', () => {
  it('a plan carrying the old lever has it REPLACED when the sentence is re-stated, never left behind', () => {
    const legacy = `${goalGapClause(7)} A fresh 5K time trial resets them.`
    const out = replaceGoalGapSentence(legacy, 9, 'stale_or_unknown')
    expect(out).toBe(goalGapSentence(9, 'stale_or_unknown'))
    expect(out).not.toContain('resets them')
  })
  it('with no freshness known, the old lever becomes the new stale one (it was only ever the stale branch)', () => {
    const legacy = `${goalGapClause(7)} A fresh 5K time trial resets them.`
    expect(replaceGoalGapSentence(legacy, 9)).toBe(goalGapSentence(9, 'stale_or_unknown'))
  })
  it('a fresh lever with no freshness known is still kept as it was', () => {
    expect(replaceGoalGapSentence(goalGapSentence(7, 'fresh'), 9)).toBe(goalGapSentence(9, 'fresh'))
  })
})

describe('GOALPACE-LEVER-RESET-COPY-01 — the note the enricher is told to stay consistent with', () => {
  it('no lever trips the merge guard that drops AI notes quoting goal pace', () => {
    for (const f of ['fresh', 'stale_or_unknown'] as const) expect(quotesGoalPace(goalGapSentence(7, f), '5:41 /km'), f).toBe(false)
  })
})
