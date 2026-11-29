// ADR-027 B4l (ADR027-B4L-RACE-EVE).
//
// 🔴 PARITY IS WORTHLESS FOR THIS BRICK AND THE REASON IS STRUCTURAL. 📐 `protectCrossWeekRaceEve`
// reaches **0 of 39,744 `cohortGrid` plans**: `RACE_EVE_PROTECTED_DAYS` is 1, so `idx >= 0`
// short-circuits every weekday but **Monday**, and the grid's six race dates are all Saturdays or
// Sundays (19,872 each, **0 Mondays**). ✅ It is NOT uncovered — `lib/plan/mondayRaceEve.test.ts`
// drives four Monday-race runners through `generateRulePlan`, which is where the behaviour is
// proven. This file proves what that suite cannot see: that the engine still has ONE of each
// function, that nothing imports back from the pass, and that the one FORCED rewrite is equivalent.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { engineSources, engineCode, stripComments } from './__enginePopulation'
import * as passMod from './raceEveProtection'
import * as buildMod from './easySessionBuild'

const HOMES = {
  protectCrossWeekRaceEve: 'lib/engine/planner/raceEveProtection.ts',
  shakeoutSession:         'lib/engine/planner/easySessionBuild.ts',
  easySession:             'lib/engine/planner/easySessionBuild.ts',
  easyZonePair:            'lib/engine/planner/easySessionBuild.ts',
} as const

describe('ADR-027 B4l — one owner each, and no import-back from a pass', () => {
  const root = process.cwd()
  const ruleEngine = () => stripComments(readFileSync(join(root, 'lib/plan/ruleEngine.ts'), 'utf8'))

  it('🔴 each function is declared in exactly one engine file, counted BY FILE', () => {
    // `engineCode` CONTAINS the owners, so a negative match over it would pass with a rival
    // declaration present — the hollow arm B4h shipped and B4i rewrote.
    for (const [fn, home] of Object.entries(HOMES)) {
      const re = new RegExp(`function\\s+${fn}\\s*\\(`)
      expect(engineSources(root).filter(f => re.test(f.code)).map(f => f.path),
        `${fn} is declared in more than one engine file`).toEqual([home])
    }
  })

  it('🔴 the pass is still CALLED, read from ruleEngine.ts alone', () => {
    expect((ruleEngine().match(/protectCrossWeekRaceEve\(/g) ?? []).length,
      'the pass must be CALLED from the planner, not merely imported').toBe(1)
  })

  it('🔴 THE CONSTRUCTORS LIVE IN THEIR OWN OWNER, NOT EXPORTED FROM THE PASS', () => {
    // The whole reason easySessionBuild.ts exists. All three keep callers in ruleEngine.ts, so had
    // they been exported from raceEveProtection.ts, ruleEngine.ts would import from the module that
    // replaced part of it. `planner/longRunAccess.ts` has been the shared-owner shape since B4e.
    expect(Object.keys(passMod).sort(), 'the pass module must export the pass and nothing else')
      .toEqual(['protectCrossWeekRaceEve'])
    expect(Object.keys(buildMod).sort()).toEqual(['easySession', 'easyZonePair', 'shakeoutSession'])

    const src = readFileSync(join(root, 'lib/plan/ruleEngine.ts'), 'utf8')
    expect(/from\s+'@\/lib\/engine\/planner\/raceEveProtection'/.test(src),
      'ruleEngine.ts must import the pass').toBe(true)
    for (const fn of ['easySession', 'shakeoutSession', 'easyZonePair']) {
      expect(new RegExp(`import\\s*\\{[^}]*\\b${fn}\\b[^}]*\\}\\s*from\\s*'@/lib/engine/planner/raceEveProtection'`).test(src),
        `${fn} must NOT be imported from the pass — that is the import-back this module exists to avoid`).toBe(false)
    }
  })

  it('🔴 the FORCED DAY_INDEX rewrite is equivalent, asserted rather than claimed', () => {
    // ARCH-ENG-001 forbids an L3 module importing from ruleEngine.ts, and `DAY_INDEX` keeps three
    // callers there, so the move had to either substitute `DAY_ORDER.indexOf` or COPY the table —
    // and a copy makes DAY-ORDER-COPIES-01 worse. This arm is why the substitution is not a leap:
    // it reads BOTH encodings off disk and compares them, so a future edit to either goes red.
    const re = readFileSync(join(root, 'lib/plan/ruleEngine.ts'), 'utf8')
    const m = re.match(/^const DAY_INDEX: Record<Day, number> = \{([^}]*)\}/m)
    expect(m, 'ruleEngine.ts no longer declares DAY_INDEX: close DAY-ORDER-COPIES-01 and drop this arm').toBeTruthy()
    const byIndex: Record<string, number> = {}
    for (const pair of m![1].split(',')) {
      const [k, v] = pair.split(':').map(x => x.trim())
      if (k) byIndex[k] = Number(v)
    }
    const days = readFileSync(join(root, 'lib/plan/days.ts'), 'utf8')
    const om = days.match(/^export const DAY_ORDER: Day\[\] = \[([^\]]*)\]/m)
    expect(om, 'days.ts no longer declares DAY_ORDER in the expected form').toBeTruthy()
    const order = om![1].split(',').map(x => x.trim().replace(/'/g, '')).filter(Boolean)
    expect(Object.keys(byIndex).length, 'DAY_INDEX must cover all seven days').toBe(7)
    for (const [day, idx] of Object.entries(byIndex)) {
      expect(order.indexOf(day), `DAY_ORDER.indexOf('${day}') must equal DAY_INDEX['${day}']`).toBe(idx)
    }
    // And the substitution only bites where it was made: the pass must not have kept a copy.
    // ⚠️ STRIPPED FIRST, and the first cut was not: this module's own HEADER explains the
    // substitution and so contains the word, which failed the arm. Searching for the hardcode finds
    // the COMMENT about the hardcode — `HOOK-RGBA-COMMENTS-01`, from the author's side this time.
    expect(stripComments(readFileSync(join(root, 'lib/engine/planner/raceEveProtection.ts'), 'utf8')).includes('DAY_INDEX'),
      'the pass must read the index off DAY_ORDER, never carry a sixth encoding').toBe(false)
  })

  it('\U0001f534 and the substitution REFUSES off the union, where the two encodings disagree', () => {
    // Code review found the one input on which `DAY_ORDER.indexOf` and `DAY_INDEX` are NOT the same:
    // a key outside the union gives -1 where the table gives `undefined`, so `idx` becomes -2 and the
    // previous week's SATURDAY would be rewritten as a shakeout instead of nothing happening.
    // `raceDay` reaches the pass through an `as Day[]` cast, so TypeScript is not the guard. The pass
    // returns early on `indexOf < 0`; this asserts the refusal EXISTS, because the equivalence arm
    // above only walks the seven valid days and can never see this.
    const src = stripComments(readFileSync(join(root, 'lib/engine/planner/raceEveProtection.ts'), 'utf8'))
    expect(/const raceDayIdx = DAY_ORDER\.indexOf\(raceDay\)/.test(src),
      'the index must be taken once, before the loop').toBe(true)
    expect(/if \(raceDayIdx < 0\) return/.test(src),
      'an unknown race day must no-op, as DAY_INDEX did \u2014 without this, idx is -2 and the wrong day is rewritten').toBe(true)
  })

  it('guards the guard: the population is non-empty and holds both new modules', () => {
    const paths = engineSources(root).map(f => f.path)
    expect(paths.length).toBeGreaterThanOrEqual(10)
    expect(paths).toContain('lib/engine/planner/raceEveProtection.ts')
    expect(paths).toContain('lib/engine/planner/easySessionBuild.ts')
    expect(engineCode(root).length).toBeGreaterThan(100_000)
  })
})
