// FEEDBACK-SPLIT-MISREAD-01 — the feedback note said "more time above the band than in it" of a run 51% in and 38% above.
// The code makes the comparison; no raw share of heart-rate time reaches the prompt's session data.

import { describe, it, expect } from 'vitest'
import { partOfRun, zoneSplitLine } from './promptFormat'
import { buildSessionReframePrompt } from './sessionReframe'
import { buildSessionFeedbackPrompt, type SessionFeedbackPromptInput } from './sessionFeedback'

const input = (over: Partial<SessionFeedbackPromptInput> = {}): SessionFeedbackPromptInput => ({
  session: { type: 'quality', label: 'Tempo', distance_km: 8 } as any,
  weekN: 1,
  plan: { meta: { race_name: 'Half', race_distance_km: 21.1, race_date: '2027-03-01' }, weeks: [{}, {}] } as any,
  verdict: 'off_target' as any, actualDistKm: 8, actualAvgHr: 169,
  hrInZonePct: 51, hrAboveCeilingPct: 38, hrBelowFloorPct: 11,
  efTrendPct: null, rpe: 6, fatigueTag: null, ...over,
})
/** The part about THIS run: the examples above it carry figures of their own. */
const data = (over: Partial<SessionFeedbackPromptInput> = {}) => {
  const p = buildSessionFeedbackPrompt(input(over))
  const at = p.indexOf('Now write feedback for this session:')
  expect(at).toBeGreaterThan(0)
  return p.slice(at)
}
describe('zoneSplitLine', () => {
  it.each([
    [51, 38, 11, 'in the prescribed band for about half the run, more than everywhere else put together; above it for over a third of the run; below it for a small part of the run'],
    [4, 41, 55, 'below it for just over half the run, more than everywhere else put together; above it for over a third of the run; in the prescribed band for almost none of the run'],
    [32, 39, 29, 'above it for over a third of the run, the largest part but not most of the run; in the prescribed band for about a third of the run; below it for about a third of the run'],
    [50, 25, 25, 'in the prescribed band for about half the run, the largest part but not most of the run; above it for about a quarter of the run; below it for about a quarter of the run'],
    [47, 46, 7, 'in the prescribed band for about half the run, about the same as the next part; above it for nearly half the run; below it for almost none of the run'],
    [51, 48, 1, 'in the prescribed band for about half the run, about the same as the next part; above it for about half the run; below it for almost none of the run'],
    [45, 41, 14, 'in the prescribed band for nearly half the run, the largest part but not most of the run; above it for over a third of the run; below it for a small part of the run'],
    [40, 40, 20, 'in the prescribed band for over a third of the run, about the same as the next part; above it for over a third of the run; below it for about a quarter of the run'],
    [1, 99, 0, 'above it for nearly all of the run, more than everywhere else put together; in the prescribed band for almost none of the run; never below it'],
  ])('%s in, %s above, %s below', (z, a, b, line) => {
    expect(zoneSplitLine(z, a, b)).toBe(line)
  })

  it('says "never" and "the whole run" only when that is exact', () => {
    expect(zoneSplitLine(99.7, 0.3, 0)).toBe('in the prescribed band for nearly all of the run, more than everywhere else put together; above it for almost none of the run; never below it')
    expect(zoneSplitLine(100, 0, 0)).toBe('in the prescribed band for the whole run, more than everywhere else put together; never above it; never below it')
  })

  it('makes no comparison when a part was not measured', () => {
    expect(zoneSplitLine(60, 40, null)).toBe('in the prescribed band for just over half the run; above it for over a third of the run')
    expect(zoneSplitLine(null, null, null)).toBe('')
  })
})

describe('partOfRun', () => {
  it.each([
    [100, 'the whole run'], [99, 'nearly all of the run'], [85, 'nearly all of the run'], [84, 'about three quarters of the run'],
    [71, 'about three quarters of the run'], [70, 'about two thirds of the run'], [61, 'about two thirds of the run'],
    [60, 'just over half the run'], [53, 'just over half the run'], [52, 'about half the run'], [47, 'about half the run'],
    [46, 'nearly half the run'], [42, 'nearly half the run'], [41, 'over a third of the run'], [36, 'over a third of the run'], [35, 'about a third of the run'], [29, 'about a third of the run'],
    [28, 'about a quarter of the run'], [20, 'about a quarter of the run'], [19, 'a small part of the run'],
    [10, 'a small part of the run'], [9, 'almost none of the run'],
  ])('%s%%', (pct, words) => {
    expect(partOfRun(pct)).toBe(words)
  })
})

describe('the feedback prompt', () => {
  it('gives the split as a finished comparison', () => {
    const p = data()
    expect(p).toContain('Where it was, largest first: in the prescribed band for about half the run, more than everywhere else put together;')
    expect(p).not.toMatch(/\d+%/)
  })

  it('says the timing is unknown, unless the drift across the run was measured', () => {
    const unknown = /When in the run the heart rate did this is not recorded/
    expect(data()).toMatch(unknown)
    expect(data({ session: { type: 'easy', label: 'Easy run', distance_km: 8 } as any, streamSummary: { firstThirdAvgHr: 160, lastThirdAvgHr: 172, hrDriftBpm: 12, hrDriftPct: 0.075, sparse: false } as any })).not.toMatch(unknown)
  })

  it('says it on a race and an ultra-distance run too, where the drift is not shown', () => {
    const streamSummary = { firstThirdAvgHr: 160, lastThirdAvgHr: 172, hrDriftBpm: 12, hrDriftPct: 0.075, sparse: false } as any
    expect(data({ streamSummary, actualDistKm: 55 })).toMatch(/is not recorded: for heart rate/)
    expect(data({ streamSummary, session: { type: 'race', label: 'Race', distance_km: 8 } as any })).toMatch(/is not recorded: for heart rate/)
  })

  it('never compares time in zone with the similar runs, whose average is the easy-zone share', () => {
    const cohortContext = { cohortSize: 5, avgHr: 165, avgPaceSecPerKm: 330, avgInZonePct: 73, medianDistanceKm: 8 } as any
    expect(data({ cohortContext })).toContain('Avg HR: 165 bpm')
    expect(data({ cohortContext })).not.toMatch(/73|in-zone|Time in zone/)
    const reframe = buildSessionReframePrompt({ ...input(), userNote: 'Awful.', tier: 'A', cohortContext } as any)
    expect(reframe).toContain('Avg HR: 165 bpm')
    expect(reframe).not.toContain('73%')
  })

  it('gives the last run of the same type in words too', () => {
    const p = data({ previousSimilarSession: { dayLabel: 'Tuesday', daysAgo: 7, verdict: 'close', hrInZonePct: 74 } })
    expect(p).toContain('Verdict: close, in zone for about three quarters of the run')
    expect(p).not.toContain('74%')
  })
})
