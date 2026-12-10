// TODAY-ONE-TAP-EFFORT-01 — there is ONE effort record and ONE writer for it. The Today done card and the session
// screen's effort scale both go through `saveSessionEffort`, so a rating from either surface is the same row, the
// same coaching flag and the same plan-adjust trigger. The writer's behaviour is tested in sessionEffort.test.ts;
// this file holds the CALLERS to it.
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const read = (f: string) => readFileSync(join(process.cwd(), f), 'utf8')
const TODAY = read('components/dashboard/TodayScreen.tsx')
const POPUP = read('components/dashboard/SessionPopupInner.tsx')

function slice(src: string, start: string, len = 1400) {
  const i = src.indexOf(start)
  expect(i, `${start} not found`).toBeGreaterThan(-1)
  return src.slice(i, i + len)
}

describe('TODAY-ONE-TAP-EFFORT-01 — one effort writer', () => {
  it('Today rates through saveSessionEffort, refreshes on success, and shows a failure', () => {
    const fn = slice(TODAY, 'async function rateEffort(')
    expect(fn).toContain('saveSessionEffort(')
    expect(fn).toMatch(/if \(error\) \{[^}]*setEffortError\(true\)/)
    expect(fn).toContain('onManualSaved?.()')
  })
  it('🔴 Today never passes a fatigue tag, so a tap cannot erase how the runner said they felt', () => {
    expect(slice(TODAY, 'async function rateEffort(')).not.toMatch(/fatigueTag/)
  })
  it('the done card\'s scale is wired to rateEffort', () => {
    expect(slice(TODAY, 'data-today-effort', 600)).toMatch(/onChange=\{n => \{ void rateEffort\(n\) \}\}/)
  })
  it('🔴 Today asks once: today\'s session leaves the missing-RPE nudge while the card\'s scale is showing', () => {
    expect(TODAY).toMatch(/const nudgesShown = missingRpeNudges\.filter\(n => !\(effortAskedOnCard && n\.weekN === weekNum && n\.dayKey === selectedSession\?\.key\)\)/)
    expect(TODAY).toContain('{nudgesShown.map(nudge => {')
    expect(TODAY).not.toContain('{missingRpeNudges.map(')
  })
  it('the session screen\'s scale saves through the same writer', () => {
    const fn = slice(POPUP, 'async function saveRPEFatigue(')
    expect(fn).toContain('saveSessionEffort(')
    expect(fn).not.toContain('upsertCompletion(')
  })
  it('🔴 nothing else in the app writes an rpe straight to the table', () => {
    const offenders: string[] = []
    const walk = (dir: string) => {
      for (const e of readdirSync(join(process.cwd(), dir), { withFileTypes: true })) {
        const rel = `${dir}/${e.name}`
        if (e.isDirectory()) { if (e.name !== 'node_modules' && e.name !== '__fixtures__') walk(rel); continue }
        if (!/\.tsx?$/.test(e.name) || e.name.includes('.test.')) continue
        const src = readFileSync(join(process.cwd(), rel), 'utf8')
        for (const m of Array.from(src.matchAll(/upsertCompletion\(/g))) {
          if (/\brpe\s*:/.test(src.slice(m.index!, m.index! + 400)) && rel !== 'lib/supabase/sessionEffort.ts') offenders.push(rel)
        }
      }
    }
    walk('app'); walk('components'); walk('lib')
    expect(offenders).toEqual([])
  })
})
