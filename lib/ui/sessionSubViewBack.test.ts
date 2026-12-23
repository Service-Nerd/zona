// CTA-STANDARD-01 — the header back steps back from a sub-view before it leaves the session, and the picker's
// second, bottom Back is gone because of it. Both halves are pinned: the decision, and that the screen asks it.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { subViewBackTarget, SUB_VIEW_BACK, type SessionView } from './sessionSubViewBack'

// From the exhaustive Record, so the population is the type's, not a hand-typed copy of it.
const ALL = Object.keys(SUB_VIEW_BACK) as SessionView[]
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

describe('CTA-STANDARD-01 — the session header back', () => {
  it('🔴 steps back to the session from the link picker and the skip confirmation', () => {
    expect(subViewBackTarget('complete')).toBe('detail')
    expect(subViewBackTarget('skip')).toBe('detail')
  })

  it('leaves the session from everywhere else (SUB_VIEW_BACK is a Record, so a new view must be decided to compile)', () => {
    expect(ALL.length).toBe(6)
    for (const v of ALL.filter(v => v !== 'complete' && v !== 'skip')) expect(subViewBackTarget(v), v).toBeNull()
  })

  it('🔴 the screen ASKS it: the header BackButton tries the sub-view first, the body registers the handler', () => {
    const dc = strip(readFileSync('app/dashboard/DashboardClient.tsx', 'utf8'))
    expect(dc).toMatch(/<SessionHeader[\s\S]{0,240}onBack=\{\(\) => \{ if \(subViewBackRef\.current\?\.\(\)\) return; onBack\(\) \}\}/)
    // and the shared header hands that straight to its back button (STRENGTH-SESSION-V2-01)
    expect(strip(readFileSync('components/shared/SessionHeader.tsx', 'utf8'))).toContain('<BackButton onClick={onBack} />')
    expect(dc).toMatch(/onRegisterBack=\{registerSubViewBack\}/)
    const spi = strip(readFileSync('components/dashboard/SessionPopupInner.tsx', 'utf8'))
    expect(spi).toMatch(/onRegisterBack\(\(\) => \{\s*const to = subViewBackTarget\(view\)/)
  })
})
