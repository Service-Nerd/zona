import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { PlanMetaSchema } from '@/lib/plan/schema'
import { confidenceBand, CONFIDENCE_SCALE } from './confidenceBand'

// CONFIDENCE-SCALE-01 — the badge reads the score on the producer's scale, and never paints it red.
describe('confidence badge — read on the scale the model scores on', () => {
  it('SCALE is the schema’s own bound, so the two cannot drift apart again', () => {
    const shape = PlanMetaSchema.shape.confidence_score
    expect(shape.safeParse(CONFIDENCE_SCALE).success).toBe(true)
    expect(shape.safeParse(CONFIDENCE_SCALE + 1).success).toBe(false)
    expect(shape.safeParse(1).success).toBe(true)
    expect(shape.safeParse(0).success).toBe(false)
  })

  it('every score the schema allows gets a band, and the top of the scale is not "Lower"', () => {
    const labels = Array.from({ length: CONFIDENCE_SCALE }, (_, i) => confidenceBand(i + 1).label)
    expect(labels.slice(7)).toEqual(['High confidence', 'High confidence', 'High confidence'])
    expect(labels.slice(5, 7)).toEqual(['Moderate confidence', 'Moderate confidence'])
    expect(labels.slice(0, 5).every(l => l === 'Lower confidence')).toBe(true)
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
