import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { PlanMetaSchema } from '@/lib/plan/schema'
import { confidenceBand, CONFIDENCE_SCALE, CONFIDENCE_HIGH_FROM, CONFIDENCE_MODERATE_FROM } from './confidenceBand'

// CONFIDENCE-SCALE-01 — the badge reads the score on the producer's scale, and never paints it red.
describe('confidence badge — read on the scale the model scores on', () => {
  it('SCALE is the schema’s own bound, so the two cannot drift apart again', () => {
    const shape = PlanMetaSchema.shape.confidence_score
    expect(shape.safeParse(CONFIDENCE_SCALE).success).toBe(true)
    expect(shape.safeParse(CONFIDENCE_SCALE + 1).success).toBe(false)
    expect(shape.safeParse(1).success).toBe(true)
    expect(shape.safeParse(0).success).toBe(false)
  })

  it('the producer\'s prompt states the same range: the third copy of the scale', () => {
    const prompt = readFileSync('lib/ai/enrich.ts', 'utf8')
    expect(prompt).toContain(`CONFIDENCE SCORE (1–${CONFIDENCE_SCALE},`)
    expect(prompt).toContain(`Start at ${CONFIDENCE_SCALE}.`)
  })

  it('every score the schema allows gets a band, and the top of the scale is not "Lower"', () => {
    for (let s = 1; s <= CONFIDENCE_SCALE; s++) {
      const want = s >= CONFIDENCE_HIGH_FROM ? 'High confidence' : s >= CONFIDENCE_MODERATE_FROM ? 'Moderate confidence' : 'Lower confidence'
      expect(confidenceBand(s).label, `score ${s}`).toBe(want)
    }
    expect(confidenceBand(CONFIDENCE_SCALE).label).toBe('High confidence')
    expect(confidenceBand(1).label).toBe('Lower confidence')
    expect([CONFIDENCE_HIGH_FROM, CONFIDENCE_MODERATE_FROM]).toEqual([8, 6])
  })

  it('the founder’s 8 reads high, with its scale', () => {
    expect(confidenceBand(8)).toEqual({ label: 'High confidence', colour: 'var(--moss)', text: '8/10' })
  })

  it('no score is red: the training UI never uses --danger', () => {
    for (let s = 1; s <= CONFIDENCE_SCALE; s++) expect(confidenceBand(s).colour).not.toMatch(/danger/)
  })

  it('the badge reads its band from the owner, not from a second copy of the thresholds', () => {
    const src = readFileSync('app/dashboard/GeneratePlanScreen.tsx', 'utf8')
    const start = src.indexOf('function ConfidenceBadge(')
    const fn = src.slice(start, src.indexOf('\n}\n', start) + 2)   // the badge's own body, not the next component's comment
    expect(fn).toMatch(/\n\}$/)
    expect(fn).toMatch(/^\s*const \{ colour, label, text: scoreText \} = confidenceBand\(score\)/m)
    expect(fn).not.toMatch(/score >= \d/)
    expect(fn).not.toMatch(/--danger/)
  })
})
