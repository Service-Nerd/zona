// POST-RUN-CEILING-WORDS-01 — heart-rate time outside the zone reaches the reframe in words, never as a percentage the
// model can repeat as an amount ("80% above your zone ceiling"). `sessionFeedback` keeps its figures: see the backlog item.

import { describe, it, expect } from 'vitest'
import { largerSide, shareOfRun } from './promptFormat'
import { buildSessionReframePrompt, type SessionReframePromptInput } from './sessionReframe'

const PCT_OUTSIDE = /\d+% (above|below|over|under)/

const run = {
  session: { type: 'easy', label: 'Easy run', distance_km: 8 } as any,
  weekN: 1,
  plan: { meta: { race_name: 'Half', race_distance_km: 21.1, race_date: '2027-03-01' }, weeks: [{}, {}] } as any,
  rpe: 6, fatigueTag: null, actualDistKm: 8, actualAvgHr: 160,
}
const reframe = (above: number, below: number) => buildSessionReframePrompt({
  ...run, userNote: 'Awful.', tier: 'A', hrInZonePct: 100 - above - below, hrAboveCeilingPct: above, hrBelowFloorPct: below,
} as SessionReframePromptInput)

describe('shareOfRun', () => {
  it.each([
    [0, 'none'], [0.4, 'none'], [0.5, 'a little'], [9.9, 'a little'], [10, 'part'], [39.9, 'part'],
    [40, 'about half'], [59.9, 'about half'], [60, 'most'], [89.9, 'most'], [90, 'nearly all'], [100, 'nearly all'],
  ])('%s%% is %s of the run', (pct, words) => {
    expect(shareOfRun(pct)).toBe(`${words} of the run`)
  })
})

describe('largerSide', () => {
  it.each([
    [39, 29, '; of the time outside it, more was above than below'], [41, 55, '; of the time outside it, more was below than above'], [30, 30, ''], [66, 0, ''], [9, 60, ''],
  ])('%s above, %s below', (above, below, words) => {
    expect(largerSide(above, below)).toBe(words)
  })
  it('is silent when either side is unmeasured', () => {
    expect(largerSide(null, 40)).toBe('')
    expect(largerSide(40, undefined)).toBe('')
  })
})

describe('the reframe prompt carries no percentage above or below the zone', () => {
  it('says both sides in words, and which was larger', () => {
    const p = reframe(66, 14)
    expect(p).toContain('20% in zone, over the zone ceiling for most of the run, below the zone for part of the run; of the time outside it, more was above than below')
    expect(p).not.toMatch(PCT_OUTSIDE)
  })

  it('the reframe example says it the way the voice guide does', () => {
    expect(reframe(0, 0)).toContain('Tuesday was over your zone ceiling for most of the run')
  })
})
