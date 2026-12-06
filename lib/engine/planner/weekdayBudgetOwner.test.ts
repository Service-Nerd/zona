// WEEKDAY-BUDGET-BYPASSERS-01: the producer (L1 profile + L3 planner) reads a weekday's cap through
// `weekdayBudgetFor` only. The verifier (L5) keeps its own reading on purpose: a checker that shares
// the producer's owner is blind to the owner being wrong.
import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync } from 'fs'
import { join } from 'path'
import { weekdayBudgetFor } from '@/lib/plan/weekdayOverrunNote'

const DIRS = ['lib/engine/planner', 'lib/engine/profile']
// Indexed (`day_budgets?.[d]`), a named day (`day_budgets?.tue`), or destructured (`{ day_budgets }`,
// `day_budgets: b`): any of them is a second reading of the precedence.
const HAND_ROLLED = /day_budgets\??\.?\[|day_budgets\??\.(mon|tue|wed|thu|fri|sat|sun)\b|\{[^}]*\bday_budgets\b[^}]*\}\s*=|day_budgets\s*:\s*[A-Za-z_$]/

function code(src: string): string {
  return src.split('\n').map(l => l.replace(/\/\/.*$/, '')).join('\n')
}

describe('WEEKDAY-BUDGET-BYPASSERS-01: one owner of a weekday cap in the producer', () => {
  it('no planner or profile module indexes day_budgets by hand', () => {
    const files = DIRS.flatMap(d => readdirSync(d).filter(f => f.endsWith('.ts') && !f.endsWith('.test.ts')).map(f => join(d, f)))
    expect(files.length).toBeGreaterThan(20)
    const hits = files.filter(f => HAND_ROLLED.test(code(readFileSync(f, 'utf8'))))
    expect(hits).toEqual([])
  })

  it('the owner gives the answer the three replaced expressions gave, for every shape', () => {
    const shapes = [
      {}, { max_weekday_mins: 45 }, { max_weekday_mins: null },
      { day_budgets: { tue: 30 } }, { day_budgets: { tue: 30 }, max_weekday_mins: 60 },
      { day_budgets: {}, max_weekday_mins: 60 }, { day_budgets: null, max_weekday_mins: 60 },
      { day_budgets: { tue: 0 }, max_weekday_mins: 60 },
    ] as Array<{ day_budgets?: Record<string, number> | null; max_weekday_mins?: number | null }>
    for (const s of shapes) for (const d of ['mon', 'tue', 'wed', 'thu', 'fri']) {
      const old = (s.day_budgets as Record<string, number> | null | undefined)?.[d] ?? s.max_weekday_mins ?? null
      expect(weekdayBudgetFor(s as never, d)?.cap ?? null).toBe(old)
    }
  })
})
