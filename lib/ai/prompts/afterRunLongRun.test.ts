import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { buildSessionFeedbackPrompt, type SessionFeedbackPromptInput } from './sessionFeedback'
import { buildSessionReframePrompt, type SessionReframePromptInput } from './sessionReframe'
import { FAST_FINISH_CUT_RULE, FAST_FINISH_DONE_RULE, FAST_FINISH_HEAT_RULE, FAST_FINISH_HR_LINE, LONG_RUN_BY_TIME_RULE, LONG_RUN_DONE_RULE } from './promptFormat'

/** AFTER-RUN-LONG-RUN-TYPE-01: both prompts sent the stored `type: 'easy'` for a long run, and judged a planned faster finish by easy heart rate. */
const LONG = { type: 'easy', role: 'long_run', label: 'Long run — Zone 2', distance_km: 18 }
const FAST = { ...LONG, label: 'Long run — marathon pace finish', lr_segment_pace: '5:10 /km' }
const EASY = { type: 'easy', role: 'easy', label: 'Easy run', distance_km: 8 }

const shared = {
  weekN: 6, plan: { meta: { race_name: 'City Marathon', race_distance_km: 42.2, race_date: '2027-04-25' }, weeks: Array(16).fill({}) },
  tempC: 26, actualDistKm: 18, actualAvgHr: 151, hrInZonePct: 55, hrAboveCeilingPct: 41, hrBelowFloorPct: 4, rpe: 6, fatigueTag: 'Fine',
  cohortContext: { cohortSize: 5, avgHr: 143, avgPaceSecPerKm: 385, medianDistanceKm: 17 },
  streamSummary: { firstThirdAvgHr: 140, lastThirdAvgHr: 163, hrDriftBpm: 23, hrDriftPct: 0.16, sparse: false },
  paceFadeSummary: { firstHalfAvgPaceSecPerKm: 390, backHalfAvgPaceSecPerKm: 340, paceFadeSecPerKm: -50, paceFadePct: -0.13, splitsUsed: 18, sparse: false },
  previousSimilarSession: { dayLabel: 'Sunday', daysAgo: 7, verdict: 'nailed', hrInZonePct: 90 },
  limiter: { category: 'aerobic', confidence: 'high', reasoning: 'HR drifted +23bpm in the back third' },
}
const feedback = (session: object) => buildSessionFeedbackPrompt({ ...shared, session, verdict: 'off_target', efTrendPct: -4, prescribedZoneLabel: 'Zone 2', prescribedHrBand: { lo: 130, hi: 145 } } as unknown as SessionFeedbackPromptInput)
const reframe = (session: object) => buildSessionReframePrompt({
  ...shared, session, tier: 'A', userNote: 'That was hard.', recentRpePattern: { sessionType: 'long', recentAvg: 5, earlierAvg: 6, windowWeeks: 8 },
  trendSeries: { sessionType: 'long', distanceKm: 18, windowMonths: 6, buckets: [], hrIsTrending: true, hrDeltaBpm: 5, paceIsTrending: false, paceDeltaSec: null },
} as unknown as SessionReframePromptInput)
// The worked examples talk about drift and zones too, so only what is said about THIS run is read.
const said = (p: string) => p.slice(p.search(/Now write (feedback for this session|the reframe for this runner)/))
const JUDGED = ['HR drift across', 'Pace fade across', 'Past-self cohort', 'same-type session (', 'Likely limiter', 'in zone', 'ceiling']

describe.each([['after-run feedback', feedback], ["reply to the runner's comment", reframe]] as const)('%s', (_name, build) => {
  it('names a long run stored as easy, and leaves an easy run alone', () => {
    expect(said(build(LONG))).toContain('Session type: long run (Long run — Zone 2)')
    expect(said(build(LONG))).toContain(LONG_RUN_DONE_RULE)
    expect(said(build(EASY))).toContain('Session type: easy (Easy run)')
    expect(build(EASY)).not.toContain(LONG_RUN_DONE_RULE)
  })
  it('a long run set by time is never called short', () => {
    for (const s of [LONG, FAST]) {
      for (const byTime of [{ distance_km: undefined }, { distance_km: 23, primary_metric: 'duration' }]) {
        const p = said(build({ ...s, duration_mins: 150, ...byTime }))
        expect(p).toContain(LONG_RUN_BY_TIME_RULE)
        expect(p).toContain('Planned distance: none, set by time')
      }
      expect(build(s)).not.toContain(LONG_RUN_BY_TIME_RULE)
    }
  })
  it('a plain long run is still read against its zone', () => {
    const p = said(build(LONG))
    for (const w of JUDGED.slice(0, 5)) expect(p).toContain(w)
    expect(p).not.toContain(FAST_FINISH_DONE_RULE)
  })
  it('a planned faster finish is said, and nothing measured against the easy zone is sent', () => {
    const p = said(build(FAST))
    expect(p).toContain(FAST_FINISH_DONE_RULE)
    expect(p).toContain(FAST_FINISH_HR_LINE)
    expect(p).toContain('Actual distance: 18')
    for (const w of [...JUDGED, 'Multi-month trend', 'Aerobic efficiency', 'off_target', '145', '151']) expect(p).not.toContain(w)
  })
  it('still hears about the heat, but not as a reason for the heart rate', () => {
    expect(said(build(FAST))).toContain('26°C')
    expect(said(build(FAST))).toContain(FAST_FINISH_HEAT_RULE)
    expect(said(build(FAST))).not.toMatch(/zone ceiling|name the (heat|temperature)/)
    expect(said(build(LONG))).toMatch(/name the (heat|temperature)/)
  })
  it.each([{ eased_for: 'recovery' }, { trimmed: true }, { softened_to: 0.8 }])('once cut back (%o) the faster finish is not mentioned, nor is the run judged', cut => {
    const p = said(build({ ...FAST, ...cut }))
    expect(p).toContain(FAST_FINISH_CUT_RULE)
    expect(p).not.toContain(FAST_FINISH_DONE_RULE)
    expect(p).not.toMatch(/marathon pace finish/)
    for (const w of [...JUDGED, 'off_target', '151']) expect(p).not.toContain(w)
  })
})

it.each([['after-run feedback', feedback], ["reply to the runner's comment", reframe]] as const)('%s: heart rate across the run is compared only where the effort was meant to be steady', (_n, build) => {
  expect(said(build(LONG))).toContain('the first 10 minutes left out as warming up')
  expect(said(build(EASY))).toContain('Drift: +23 bpm')
  for (const type of ['quality', 'intervals', 'tempo', 'hard', 'race']) {
    const p = said(build({ type, label: 'Session', distance_km: 10 }))
    expect(p, type).not.toContain('HR drift across')
    expect(p, type).not.toContain('163')
  }
})

it('neither prompt asks for the comparison it was not given', () => {
  const REPS = { type: 'quality', label: 'Reps', distance_km: 10 }
  expect(said(feedback(EASY))).toContain('Cross-reference with HR drift')
  expect(said(feedback(REPS))).toContain('Pace fade across')
  expect(said(feedback(REPS))).not.toContain('Cross-reference')
  expect(reframe(EASY)).toContain('cohort comparison, drift, or recent pattern')
  expect(reframe(REPS)).toContain('cohort comparison, or recent pattern')
  expect(reframe(REPS)).toContain('When in the run the heart rate rose or fell is not recorded')
})

it('the comment prompt says so when heart rate fell, and only then', () => {
  const fell = buildSessionReframePrompt({ ...shared, session: EASY, tier: 'A', userNote: 'Hard.', streamSummary: { firstThirdAvgHr: 160, lastThirdAvgHr: 140, hrDriftBpm: -20, hrDriftPct: -0.125, sparse: false } } as unknown as SessionReframePromptInput)
  expect(fell).toContain('It FELL as the run went on. Never call that drift')
  expect(reframe(EASY)).not.toContain('It FELL')
})

it('the feedback prompt calls only a rise a fade', () => {
  expect(feedback(EASY)).toContain('when heart rate ROSE by')
  expect(feedback(EASY)).toContain('A heart rate that fell is never a fade')
  expect(said(feedback({ type: 'quality', label: 'Reps', distance_km: 10 }))).toContain('When in the run the heart rate did this is not recorded')
})

it('the comment prompt says "long run sessions", never a bare "long"', () => {
  expect(reframe(LONG)).toMatch(/Recent RPE pattern on long run sessions — last 8 weeks, leaving out those planned with a faster finish/)
})

it('the comment prompt is not asked for figures it was not sent', () => {
  expect(reframe(LONG)).toContain('EVIDENCE TIER: A')
  expect(reframe(FAST)).not.toContain('EVIDENCE TIER')
  expect(reframe(FAST)).toContain('never quote or imply a figure for either')
  expect(reframe(FAST)).toContain('the planned faster finish')
  expect(reframe({ ...FAST, trimmed: true })).not.toContain('the planned faster finish')
})

it('a planned faster finish is left out of the effort pattern', () => {
  expect(readFileSync('app/api/post-run-reframe/route.ts', 'utf8')).toContain('if (!s || coachingSessionType(s) !== sessionRole || hasFastFinish(s)) continue')
})

it.each(['app/api/analyse-run/route.ts', 'app/api/post-run-reframe/route.ts'])('%s compares a long run with long runs, never with one that had a faster finish', path => {
  const line = readFileSync(path, 'utf8').split('\n').filter(l => l.includes('if (!priorSession ||'))
  expect(line).toHaveLength(1)
  expect(line[0]).toContain('coachingSessionType(priorSession) !== coachingSessionType(session) || hasFastFinish(priorSession)) continue')
})
