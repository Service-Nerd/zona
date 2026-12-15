// WIZARD-LEVEL-SUBTITLE-DOUBLED-01 + the "Rein" typo (Design Board 2026-11-20, never built). Founder, on a device,
// 2026-12-15: "Where are you right now?" printed two subtitles saying the same thing, and the overdo card read
// "Reign me in".
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { HARD_SESSION_COPY } from './levelCardCopy'
import { levelWhyLine, LEVEL_RETURNING_LINE } from './levelWhyLine'

const WIZARD = readFileSync('app/dashboard/GeneratePlanScreen.tsx', 'utf8')

describe('the level step says its reason once', () => {
  it('🔴 no extra line for a runner who is not returning: the step subtitle already says it', () => {
    expect(levelWhyLine(false)).toBeNull()
  })

  it('a returning runner gets the one line the subtitle cannot say', () => {
    expect(levelWhyLine(true)).toBe(LEVEL_RETURNING_LINE)
  })

  it('🔴 the wizard renders the line only when there is one, and the duplicate wording is gone', () => {
    expect(WIZARD).toMatch(/^\s*const whyLine = levelWhyLine\(rec\.isReturning\)/m)
    expect(WIZARD).toMatch(/^\s*\{whyLine && \(/m)
    expect(WIZARD).not.toMatch(/Based on your volume and history/)
  })
})

describe('the overdo card', () => {
  it('🔴 "Rein me in", not "Reign" (ruled 2026-11-20)', () => {
    // The copy moved to lib/ui/levelCardCopy.ts (WIZARD-HARD-SESSION-CARD-CLAIMS-01); read it there, and keep the
    // wizard from growing a second "Reign".
    expect(HARD_SESSION_COPY.overdo.sub).toMatch(/^Rein me in\./)
    expect(WIZARD).not.toMatch(/Reign me in/)
  })
})
