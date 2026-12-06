import { describe, it, expect } from 'vitest'
import type { Plan } from '@/types/plan'
import { planToRunContext, runRoleOf, runContextSig } from './runContext'
import { runnerAge } from '@/lib/engine/profile/age'
import { GENERATION_CONFIG } from '@/lib/plan/generationConfig'
import { WIZARD_INJURIES } from '@/lib/plan/wizardOptions'
import { STRENGTH_CONFIG } from '@/packages/strength'

/** STRENGTH-ENGINE-01 — the bridge is the only code that knows both engines. */
const S = (type: string, extra: Record<string, unknown> = {}) => ({ type, label: type, ...extra })
function plan(): Plan {
  return {
    meta: { race_date: '2026-11-21', injury_history: ['Achilles', 'knee', 'made-up'], age: 50 },
    weeks: [
      { n: 1, date: '2026-11-09', phase: 'build', sessions: { mon: S('easy'), tue: S('intervals'), thu: S('tempo'), sat: S('easy', { role: 'long_run' }), sun: S('strength') } },
      { n: 2, date: '2026-11-16', phase: 'taper', badge: 'deload', sessions: { tue: S('recovery'), sat: S('race') } },
    ],
  } as unknown as Plan
}

describe('planToRunContext', () => {
  const ctx = planToRunContext(plan())
  it('one entry per calendar day, in order, with the right weekday', () => {
    expect(ctx.days).toHaveLength(14)
    expect(ctx.days[0]).toMatchObject({ date: '2026-11-09', day: 'mon', week_n: 1 })
    expect(ctx.days[13]).toMatchObject({ date: '2026-11-22', day: 'sun', week_n: 2 })
  })
  it('classifies roles from the run engine’s own predicates', () => {
    expect(ctx.days.slice(0, 7).map(d => d.role)).toEqual(['easy', 'quality', 'rest', 'quality', 'rest', 'long', 'cross'])
    expect(ctx.days[12].role).toBe('race')
    expect(runRoleOf(null)).toBe('rest')
  })
  it('a week holding the race is race_week, whatever its phase or badge', () => {
    expect(ctx.weeks.map(w => w.phase)).toEqual(['build', 'race_week'])
  })
  it('injury tags are whitelisted and normalised; nothing free-text crosses', () => {
    expect(ctx.injury_tags.sort()).toEqual(['achilles', 'knee'])
  })
  it('masters uses the run engine’s threshold, by value', () => {
    expect(ctx.masters).toBe(50 >= GENERATION_CONFIG.MASTERS_AGE_THRESHOLD)
    const young = planToRunContext({ ...plan(), meta: { ...plan().meta, age: GENERATION_CONFIG.MASTERS_AGE_THRESHOLD - 1 } } as Plan)
    expect(young.masters).toBe(false)
  })
  it('🔴 AGE-DERIVATION-SECOND-COPY-01: the runner’s age today wins over the age frozen into the plan', () => {
    const T = GENERATION_CONFIG.MASTERS_AGE_THRESHOLD
    const young = { ...plan(), meta: { ...plan().meta, age: T - 1 } } as Plan
    // Born T years before the as-of year: masters now, though the plan was built a year younger.
    const now = runnerAge({ birth_year: 2026 - T }, young.meta.age, '2026-12-06')
    expect(now).toBe(T)
    expect(planToRunContext(young, [], { age: now }).masters).toBe(true)
    expect(planToRunContext(young).masters, 'no age passed: the plan’s own stands').toBe(false)
  })
  it('STRENGTH-MASTERS-ABSENT-AGE-01 (S5 Am.): an unknown age takes the standard taper dose', () => {
    const ageless = { ...plan(), meta: { ...plan().meta, age: undefined } } as unknown as Plan
    expect(planToRunContext(ageless, [], { age: null }).masters).toBe(false)
    expect(planToRunContext(ageless).masters).toBe(false)
  })
  it('runnerAge: birth_year, then date_of_birth (by birthday), then the stated age; out-of-range is not an age', () => {
    expect(runnerAge({ birth_year: 1980, date_of_birth: '1990-01-01' }, 20, '2026-06-01')).toBe(46)
    expect(runnerAge({ date_of_birth: '1980-07-01' }, 20, '2026-06-30')).toBe(45)
    expect(runnerAge({ date_of_birth: '1980-07-01' }, 20, '2026-07-01')).toBe(46)
    expect(runnerAge(null, 33, '2026-06-01')).toBe(33)
    expect(runnerAge({ birth_year: 2025 }, 33, '2026-06-01'), 'a 1-year-old falls through to the stated age').toBe(33)
    expect(runnerAge(null, undefined, '2026-06-01')).toBeNull()
  })
  it('🔴 follows the runner’s moves: a swapped quality day moves strength’s hard day too', () => {
    const moved = planToRunContext(plan(), [{ week_n: 1, original_day: 'tue', new_day: 'wed' }])
    expect(moved.days[1].role).not.toBe('quality')
    expect(moved.days[2].role).toBe('quality')
    expect(runContextSig(moved)).not.toBe(runContextSig(ctx))
  })
  it('carries no paces, zones or distances', () => {
    expect(JSON.stringify(ctx)).not.toMatch(/pace|zone|_km|hr_|bpm/i)
  })
})

describe('the strength and run engines agree on §21’s impact list', () => {
  it('PLYO_RESTRICTING_INJURIES equals HILL_RESTRICTING_INJURIES', () => {
    expect([...STRENGTH_CONFIG.PLYO_RESTRICTING_INJURIES].sort()).toEqual([...GENERATION_CONFIG.HILL_RESTRICTING_INJURIES].sort())
  })
})

// WIZARD-INJURY-FREE-01 code review (2026-10-28): the bridge matched injury tags EXACTLY, so two of the
// wizard's own six answers ('Shin splints', 'Plantar fasciitis') never reached the strength engine.
// Every option the wizard offers must map to a strength tag. The options are read from the wizard.
describe('every wizard injury answer reaches the strength engine', () => {
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', '..', 'app', 'dashboard', 'GeneratePlanScreen.tsx'), 'utf8') as string
  // ADR027-B0-GOLDEN-CORPUS — the list moved to its owner, `lib/plan/wizardOptions.ts`, which the
  // wizard imports; read it there and assert the wizard still renders that list.
  const options: string[] = [...WIZARD_INJURIES]

  it('population: the wizard offers its injury answers', () => {
    expect(options.length).toBeGreaterThanOrEqual(6)
    expect(src).toMatch(/const INJURIES\s*=\s*WIZARD_INJURIES\b/)
  })

  it.each(options.map(o => [o]))('%s maps to a strength injury tag', (o) => {
    const p = plan()
    p.meta = { ...p.meta, injury_history: [o.toLowerCase()] }
    expect(planToRunContext(p).injury_tags.length, o).toBeGreaterThan(0)
  })
})
