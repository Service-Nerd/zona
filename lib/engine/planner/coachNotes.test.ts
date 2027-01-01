// ADR-027 B4h (ADR027-B4H-COACH-NOTES).
//
// ⚠️ `verify:parity` IS GENUINE EVIDENCE FOR V7 AND NOT FOR V3, and the difference is the point.
// V7 runs on every plan with a taper, and 📐 every plan has one: taper-week counts measured across
// 15,303 plans are 2 / 3 / 4, never fewer. ⚠️ V3 needs `hr_zone_method === 'percent_of_estimated_max'`,
// which `hrZones.ts` returns only when BOTH `max_hr` and `resting_hr` are absent — and all 6,210
// parity rows set both, so **V3 is 0 of 6,210, structurally**. Its evidence is the four arms below
// plus a direct measurement: with both HR inputs removed, 413 of 413 plans carry the note across
// 2,839 sessions. A real cohort (ADR-011's watchless runner), invisible to the grid.
// Filed `PARITY-GRID-FIXED-HR-01` — same family as `PARITY-GRID-UNSET-LEVEL-01`.
//
// What parity cannot see at all, and these arms do: that the engine still has ONE writer of this shape.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { execSync } from 'node:child_process'
import { engineCode, engineSources, stripComments } from './__enginePopulation'
import {
  appendCoachNote, firstActiveSession, HR_ESTIMATED_NOTE, HR_ESTIMATED_PHASE_NOTE,
  applyV3HrEstimationNotePropagation, applyV7TaperRationale,
} from './coachNotes'
import type { Session, Week } from '@/types/plan'
import type { Day } from '@/lib/plan/days'

const s = (over: Partial<Session> = {}) => ({ type: 'easy', distance_km: 8, ...over }) as Session
const week = (over: Partial<Week>, sessions: Partial<Record<Day, Session>>): Week =>
  ({ n: 1, date: '2027-01-04', label: 'W1', theme: '', type: 'normal', phase: 'build',
     weekly_km: 40, long_run_hrs: null, sessions, ...over }) as unknown as Week
const notes = (x: Session) => (x.coach_notes ?? []).filter(Boolean)

describe('ADR-027 B4h — appendCoachNote', () => {
  it('appends positionally into the 3-tuple', () => {
    const a = s();                               appendCoachNote(a, 'one')
    const b = s({ coach_notes: ['one'] });       appendCoachNote(b, 'two')
    const c = s({ coach_notes: ['one', 'two'] }); appendCoachNote(c, 'three')
    expect(notes(a)).toEqual(['one'])
    expect(notes(b)).toEqual(['one', 'two'])
    expect(notes(c)).toEqual(['one', 'two', 'three'])
  })

  it('🔴 at the cap it drops the NEW note — the opposite of §28\'s ternary, which evicts the third', () => {
    // The divergence this module's header measures. 0 of 63,188 calls reached it; 5,183 arrived
    // with two notes. Pinned so that if anyone reconciles the four writers, the choice is explicit.
    const full = s({ coach_notes: ['one', 'two', 'three'] })
    appendCoachNote(full, 'four')
    expect(notes(full)).toEqual(['one', 'two', 'three'])
  })

  it('skips an exact duplicate, in any slot', () => {
    const x = s({ coach_notes: ['one', 'two'] })
    appendCoachNote(x, 'one')
    appendCoachNote(x, 'two')
    expect(notes(x)).toEqual(['one', 'two'])
  })
})

describe('ADR-027 B4h — firstActiveSession', () => {
  it('mon→sun, skipping rest and strength', () => {
    const w = week({}, { mon: s({ type: 'rest' }), tue: s({ type: 'strength' }), wed: s({ type: 'easy' }), thu: s() })
    expect(firstActiveSession(w)?.type).toBe('easy')
    expect(firstActiveSession(w)).toBe(w.sessions.wed)
  })

  it('a week with nothing active is null, not an invented session', () => {
    expect(firstActiveSession(week({}, {}))).toBeNull()
    expect(firstActiveSession(week({}, { mon: s({ type: 'rest' }), sun: s({ type: 'strength' }) }))).toBeNull()
  })

  it('DAY ORDER, not insertion order — unlike longRunOf, which is deliberately the latter', () => {
    const w = week({}, { sun: s({ distance_km: 20 }), tue: s({ distance_km: 5 }) })
    expect(firstActiveSession(w)?.distance_km, 'tue precedes sun whatever order the keys were written in').toBe(5)
  })
})

describe('ADR-027 B4h — V3 estimated-HR propagation', () => {
  const plan = (): Week[] => [
    week({ n: 1, phase: 'base' }, { mon: s({ type: 'rest' }), tue: s(), sat: s({ type: 'long' }) }),
    week({ n: 2, phase: 'base' }, { tue: s() }),
    week({ n: 3, phase: 'build' }, { mon: s({ type: 'strength' }), tue: s(), thu: s({ type: 'quality' }) }),
  ]

  it('silent unless the zones were estimated from age', () => {
    for (const method of [undefined, 'karvonen', 'measured_max']) {
      const weeks = plan()
      applyV3HrEstimationNotePropagation(weeks, method, undefined)
      expect(weeks.flatMap(w => Object.values(w.sessions)).flatMap(x => notes(x!)), `${method} must stay silent`).toEqual([])
    }
  })

  it('every active session of week 1, then the first active session of each new phase', () => {
    const weeks = plan()
    applyV3HrEstimationNotePropagation(weeks, 'percent_of_estimated_max', undefined)
    expect(notes(weeks[0].sessions.tue!)).toEqual([HR_ESTIMATED_NOTE])
    expect(notes(weeks[0].sessions.sat!)).toEqual([HR_ESTIMATED_NOTE])
    expect(notes(weeks[0].sessions.mon!), 'rest carries nothing').toEqual([])
    expect(notes(weeks[1].sessions.tue!), 'same phase, no transition').toEqual([])
    expect(notes(weeks[2].sessions.tue!), 'the transition note skips the strength session, and uses the phase-start copy').toEqual([HR_ESTIMATED_PHASE_NOTE])
    expect(notes(weeks[2].sessions.thu!)).toEqual([])
  })

  it('a recalibration week is skipped — the deload already carries that prompt', () => {
    const weeks = plan()
    applyV3HrEstimationNotePropagation(weeks, 'percent_of_estimated_max', [1, 3])
    expect(weeks.flatMap(w => Object.values(w.sessions)).flatMap(x => notes(x!))).toEqual([])
  })
})

describe('ADR-027 B4h — V7 taper rationale', () => {
  const taperPlan = (taperWeeks: number, quality: boolean): Week[] => {
    const weeks: Week[] = [week({ n: 1, phase: 'build' }, { tue: s() })]
    for (let i = 0; i < taperWeeks; i++) {
      weeks.push(week({ n: 2 + i, phase: 'taper' }, {
        mon: s({ type: 'rest' }),
        tue: s(),
        ...(quality && i === 0 ? { thu: s({ type: 'quality' }) } : {}),
      }))
    }
    weeks.push(week({ n: 2 + taperWeeks, phase: 'taper', type: 'race' }, { sun: s({ type: 'race' }) }))
    return weeks
  }

  it('no taper phase, no note', () => {
    const weeks = [week({ n: 1, phase: 'build' }, { tue: s() })]
    applyV7TaperRationale(weeks, 42.2)
    expect(notes(weeks[0].sessions.tue!)).toEqual([])
  })

  it('🔴 the word counts the taper weeks that EXIST, including race week (GEN-FIX-06)', () => {
    // The defect this replaced chose the word from race DISTANCE while the length came from
    // TAPER_QUALITY_PER_WEEK — two owners for one fact, so a half marathon read "two week taper"
    // over three. Race week carries `phase: 'taper'`, so a 2-week taper + race week reads "Three".
    const weeks = taperPlan(2, false)
    applyV7TaperRationale(weeks, 21.1)
    expect(notes(weeks[1].sessions.tue!)[0]).toMatch(/^Three week taper\./)
  })

  it('the closer is true to what the taper actually contains', () => {
    const withQ = taperPlan(2, true)
    applyV7TaperRationale(withQ, 10)
    expect(notes(withQ[1].sessions.tue!)[0]).toContain('Intensity stays, volume drops.')
    const withoutQ = taperPlan(2, false)
    applyV7TaperRationale(withoutQ, 10)
    expect(notes(withoutQ[1].sessions.tue!)[0]).toContain('Volume drops. Trust the work.')
  })

  it('an ultra gets its own rationale', () => {
    const ultra = taperPlan(2, false)
    applyV7TaperRationale(ultra, 100)
    expect(notes(ultra[1].sessions.tue!)[0]).toContain('aerobic base is what carries you')
  })

  it('🔴 the one-week rationale is DEAD COPY, and this arm records it rather than pretending', () => {
    // 📐 `taperWeeks <= 1` → "More would risk arriving flat." produced **0 of 15,303 generated
    // plans**, and it is unreachable by CONSTRUCTION, not merely unmeasured: V7 returns early
    // unless a NON-RACE taper week exists, and race week always carries `phase: 'taper'` (0 of
    // 3,613 otherwise), so `taperWeeks >= 2` whenever the function proceeds. Measured taper counts
    // are 2 (7,600), 3 (4,140) and 4 (3,563) — never 1.
    // Filed `V7-SHORT-TAPER-RATIONALE-DEAD-01`. Reached here only by a plan the engine cannot
    // produce, which is exactly why this is not evidence the branch works for a runner.
    const impossible = [week({ n: 1, phase: 'build' }, { tue: s() }), week({ n: 2, phase: 'taper' }, { tue: s() })]
    applyV7TaperRationale(impossible, 42.2)
    expect(notes(impossible[1].sessions.tue!)[0]).toContain('More would risk arriving flat.')
  })

  it('it targets the first ACTIVE session, never the rest day', () => {
    const weeks = taperPlan(2, false)
    applyV7TaperRationale(weeks, 42.2)
    expect(notes(weeks[1].sessions.mon!), 'mon is a rest day').toEqual([])
    expect(notes(weeks[1].sessions.tue!).length).toBe(1)
  })
})

describe('ADR-027 B4h — one owner, counted by shape', () => {
  const root = process.cwd()

  it('🔴 no second coach-note appender and no second first-active walker', () => {
    // ⚠️ BY FILE, not by a negative match on the whole engine: the owner's own
    // `export function appendCoachNote` matches any pattern a rival would, so "not present
    // anywhere" is the wrong question. The right one is "declared in exactly one place".
    for (const fn of ['appendCoachNote', 'firstActiveSession'] as const) {
      const re = new RegExp(`function\\s+${fn}\\s*\\(`)
      const declarers = engineSources(root).filter(f => re.test(f.code)).map(f => f.path)
      expect(declarers, `${fn} is declared in more than one engine file`)
        .toEqual(['lib/engine/planner/coachNotes.ts'])
    }
    expect(engineCode(root), 'the engine must still USE the owner').toMatch(/appendCoachNote\(/)
    // 🔻 Its population is `ruleEngine.ts` + L3, so a rival in `invariants.ts` passes — falsified,
    // stays green. That is the right boundary, not a gap: L5 is REQUIRED to derive independently,
    // so an accessor of its own there is doctrine, not duplication.
  })

  it('🔴 EIGHT writers append to `coach_notes`, in FOUR different answers at the cap', () => {
    // 🔴 I PUBLISHED "FOUR" AND CODE REVIEW FOUND THREE MORE — the fourth undercount of the day, in
    // the same direction every time. The three I missed are not variants of the ternary; each has
    // its OWN cap behaviour, which is what makes the count matter:
    //   · the owner                     — keeps the three, DROPS the new note, skips a duplicate
    //   · the positional ternary (×3)    — EVICTS slot 3, keeps the new note, re-appends duplicates
    //   · §30/§77's shakeout rebuild     — keeps slot 0 (or a default) and DISCARDS slots 1–2
    //   · §28's shakeout stride note     — keeps slot 0 and DISCARDS slots 1–2
    //   · §96's Z2 ceiling cue           — INSERTS at slot 1 and drops slot 3, reordering the rest. Since §96 Am. 1 it
    //     has an owner, `withZ2CeilingCue` (coachCues.ts), called by both passes that write a long run's notes
    // Pinned by shape across the whole run-plan engine, `foundationBlock.ts` included, so no file
    // can hide behind another's population. ⚠️ Named by RULE, never by line: this brick's own
    // deletions moved two of the ternaries within the hour.
    const files = execSync("git ls-files 'lib/plan/*.ts' 'lib/engine/**/*.ts'",
      { cwd: root, encoding: 'utf8' }).trim().split('\n').filter(f => f && !f.includes('.test.'))
    expect(files.length, 'the population is empty').toBeGreaterThan(50)
    const code = files.map(f => stripComments(readFileSync(join(root, f), 'utf8'))).join('\n')
    const shapes = {
      'positional ternary':   /coach_notes = e0 && e1 \? \[e0, e1, note\]/g,
      'slot-0 keep':          /coach_notes = e0 \? \[e0, \w+\] : \[\w+\]/g,
      'slot-0 keep or default': /coach_notes = \[\w+\.coach_notes\?\.\[0\] \?\?/g,
      'insert at slot 1':     /coach_notes = withZ2CeilingCue\(/g,
    }
    const counts = Object.fromEntries(
      Object.entries(shapes).map(([k, re]) => [k, (code.match(re) ?? []).length]))
    expect(
      counts,
      'the coach-note writer census moved. Route a new append through `appendCoachNote`, or, if you ' +
      'need a different answer at the cap, say which one and add it to COACH-NOTE-APPEND-OWNER-01. ' +
      'Do not just update the numbers.',
    ).toEqual({
      'positional ternary': 3,
      'slot-0 keep': 1,
      'slot-0 keep or default': 1,
      'insert at slot 1': 2,
    })
  })

  it('🔴 DAY_ORDER is declared FIVE times, was, and this brick closed two of them', () => {
    // 🔴 THE FIRST VERSION OF THIS ARM CLAIMED "two declarations, now one" AND WAS WRONG BY TWO.
    // Measured across `lib/plan`, `lib/engine` and `lib/coaching`: **five** declarations of the same
    // seven strings. Closed here:
    //   · `ruleEngine.ts`  — a byte-identical private `Day[]`, needed by `firstActiveSession`
    //   · `invariants.ts`  — a third copy **in a file already importing the owner as
    //     `DAY_ORDER_OWNED`**: one file holding both, the shadowed-identifier class `zona-debug`
    //     catalogues. Three uses routed to the owner; no behaviour delta, so no board.
    // 🔻 Left standing, deliberately, and filed as `DAY-ORDER-COPIES-01`:
    //   · `firstRun.ts` and `coaching/diff/sessionDiff.ts` declare `as const` TUPLES, not `Day[]`,
    //     and `sessionDiff` derives its own `Day` type from its tuple and re-exports it as
    //     `DIFF_DAY_ORDER`. Routing those changes types across a public export — a refactor, not a
    //     move, and not this brick's job.
    // ⚠️ The population is WIDER than `engineSources` on purpose: two of the five sat in files it
    // excludes, so an L3-scoped arm would have called this closed while three copies stood.
    const files = execSync("git ls-files 'lib/plan/*.ts' 'lib/engine/**/*.ts' 'lib/coaching/**/*.ts' 'lib/analysis/**/*.ts'",
      { cwd: root, encoding: 'utf8' }).trim().split('\n').filter(f => f && !f.includes('.test.'))
    expect(files.length, 'the population is empty').toBeGreaterThan(50)
    const declarers = files.filter(f =>
      /const DAY_ORDER(\s*:\s*Day\[\])?\s*=/.test(stripComments(readFileSync(join(root, f), 'utf8'))))
    expect(
      declarers,
      'the DAY_ORDER census moved. A NEW declaration must import `@/lib/plan/days` instead; a ' +
      'REMOVED one closes part of DAY-ORDER-COPIES-01 and belongs in that item.',
    ).toEqual(['lib/coaching/diff/sessionDiff.ts', 'lib/plan/days.ts', 'lib/plan/firstRun.ts'])
    expect(engineCode(root), 'the engine must still read the owner').toMatch(/DAY_ORDER/)
  })
})
