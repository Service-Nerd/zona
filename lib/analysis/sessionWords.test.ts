import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { hasFastFinish, saysFastFinish, sessionWords } from './sessionWords'
import { pickSpotlightSession, type RunAnalysisRow, type WeeklyReportData } from './weeklyReport'
import { buildWeeklyReportPrompt } from '@/lib/ai/prompts/weeklyReport'
import type { Plan } from '@/types/plan'
import { buildPlanWeeklyNotePrompt, type PlanWeeklyNotePromptInput } from '@/lib/ai/prompts/planWeeklyNote'
import { FAST_FINISH_NOTE, FAST_FINISH_RULE } from '@/lib/ai/prompts/promptFormat'

/** WEEKLY-NOTES-LONG-RUN-TYPE-01: a long run is stored as `type: 'easy'`, and both weekly prompts passed that through. */
const LONG = { type: 'easy', role: 'long_run', label: 'Aerobic long run', distance_km: 16 }
const FAST = { ...LONG, lr_segment_pace: '5:10 /km' }
const EASY = { type: 'easy', role: 'easy', label: 'Easy run', distance_km: 6 }

describe('how a planned session is said', () => {
  it('names the long run, stored as easy, and leaves the others alone', () => {
    expect(sessionWords(LONG)).toBe('long run')
    expect(sessionWords(EASY)).toBe('easy')
    expect(sessionWords({ type: 'quality', label: 'Threshold' })).toBe('quality')
  })
  it('a faster finish needs both the long run and the stamp', () => {
    expect(hasFastFinish(FAST)).toBe(true)
    expect(hasFastFinish(LONG)).toBe(false)
    expect(hasFastFinish({ ...FAST, type: 'recovery', role: 'recovery' })).toBe(false)
    expect(hasFastFinish(null)).toBe(false)
  })
  it('a run the app has cut back is not said to get faster', () => {
    expect(saysFastFinish(FAST)).toBe(true)
    expect(saysFastFinish(LONG)).toBe(false)
    expect(saysFastFinish({ ...FAST, eased_for: 'recovery' })).toBe(false)
    expect(saysFastFinish({ ...FAST, trimmed: true })).toBe(false)
    expect(saysFastFinish({ ...FAST, softened_to: 0.8 })).toBe(false)
  })
})

describe('the weekly note prompt', () => {
  const base: PlanWeeklyNotePromptInput = { weekN: 3, phase: 'build', weeksToRace: 10, raceName: null, raceDistance: 'HM', sessions: [], isRestHeavyWeek: false }
  const prompt = (sessions: PlanWeeklyNotePromptInput['sessions']) => buildPlanWeeklyNotePrompt({ ...base, sessions })

  it('says a long run is not one of the easy runs, only when there is one', () => {
    expect(prompt([{ day: 'Sun', type: 'long run', distanceKm: 16 }])).toMatch(/Sun: long run · 16km\n[^]*never one of the easy runs[^]*never tell them to run any part of it faster/)
    expect(prompt([{ day: 'Sun', type: 'easy', distanceKm: 6 }])).not.toContain('never one of the easy runs')
  })
  it('counts each kind of session, only when there is a long run to keep apart', () => {
    const easy = (day: string) => ({ day, type: 'easy', distanceKm: 6 })
    expect(prompt([easy('Tue'), easy('Thu'), easy('Sat'), { day: 'Sun', type: 'long run', distanceKm: 16 }])).toContain('Count: 3 easy, 1 long run (4 in all)')
    expect(prompt([easy('Tue'), easy('Thu')])).not.toContain('Count')
    // A skipped long run sits beside its make-up: counting both would tell the runner to do both.
    expect(prompt([easy('Tue'), { day: 'Sat', type: 'long run', distanceKm: 16 }, { day: 'Sun', type: 'long run', distanceKm: 16 }])).not.toContain('Count')
  })
  it('carries the faster-finish rule only for a run that has one', () => {
    const fast = prompt([{ day: 'Sun', type: 'long run', distanceKm: 16, fastFinish: true }])
    expect(fast).toContain(`Sun: long run · 16km (${FAST_FINISH_NOTE})`)
    expect(fast).toContain(FAST_FINISH_RULE)
    expect(prompt([{ day: 'Sun', type: 'long run', distanceKm: 16 }])).not.toContain(FAST_FINISH_RULE)
  })
})

describe('the weekly report spotlight', () => {
  const row = (day: string, score: number, verdict: string): RunAnalysisRow => ({ session_day: day, total_score: score, verdict, hr_in_zone_pct: null, ef_trend_pct: null })

  it('names a long run stored as easy', () => {
    const got = pickSpotlightSession([row('sun', 30, 'concerning')], { sessions: { sun: LONG } }, 3)
    expect([got?.type, got?.dayLabel]).toEqual(['long', 'Sunday'])
  })
  it('never singles out a run with a faster finish, nor blames another run for its score', () => {
    const week = { sessions: { sun: FAST, tue: EASY } }
    expect(pickSpotlightSession([row('sun', 30, 'concerning')], week, 3)).toBeNull()
    expect(pickSpotlightSession([row('sun', 30, 'concerning'), row('tue', 40, 'off_target')], week, 3)).toBeNull()
    expect(pickSpotlightSession([row('sun', 50, 'close'), row('tue', 40, 'off_target')], week, 3)?.distanceKm).toBe(6)
    expect(pickSpotlightSession([row('sun', 95, 'nailed'), row('tue', 90, 'nailed')], week, 3)?.distanceKm).toBe(6)
  })
})

describe('the weekly report prompt', () => {
  const data = { sessionsCompleted: 3, sessionsPlanned: 4, totalKmActual: 30, totalKmPlanned: 40, acuteChronicRatio: 1, zoneDisciplineScore: 60, avgRpe: null, dominantFlag: 'watch', primaryInsight: 'zone_drift' } as WeeklyReportData
  const plan = { meta: { race_name: 'Half', race_date: '2027-04-04' }, weeks: [] } as unknown as Plan
  const report = (remaining: string[], polarity: 'concerning' | 'standout' = 'concerning', scored: 'planned' | 'cut_back' | null = null) => buildWeeklyReportPrompt(data, plan, 6, undefined, 'Saturday', 3, 24, remaining, [],
    { dayLabel: 'Sunday', type: 'long', distanceKm: 16, totalScore: 34, verdict: 'concerning', hrInZonePct: 21, efTrendPct: null, polarity }, '', null, null, 'km', 0, scored)

  it("says \"Sunday's long run\", never \"long run run\" or a bare \"long\"", () => {
    expect(report([])).toContain("Sunday's long run\"")
    expect(report([], 'standout')).toContain("Sunday's long run was the one that mattered")
    expect(report([])).toContain('- Session: long run (16km planned)')
    expect(report([]) + report([], 'standout')).not.toMatch(/long run run|long was/)
  })
  it('carries the faster-finish rule only when such a run is still to come', () => {
    expect(report([`Sunday: long run (18km), ${FAST_FINISH_NOTE}`])).toContain(FAST_FINISH_RULE)
    expect(report(['Sunday: long run (18km)'])).not.toContain(FAST_FINISH_RULE)
  })
  it('says the zone score holds such a run, only when it does', () => {
    expect(report([], 'standout', 'planned')).toContain('or on any one session')
    expect(report([])).not.toContain('planned to finish faster')
    expect(report([], 'standout', 'cut_back')).toMatch(/had cut back[^\n]*never blame it on the easy runs/)
    expect(report([], 'standout', 'cut_back')).not.toContain('going to plan')
    // Beside a session it is told to name, it may not also be told to name none.
    expect(report([], 'concerning', 'planned')).toContain('never blame that run, or the easy runs as a whole')
    expect(report([], 'concerning', 'planned')).not.toContain('any one session')
  })
})

describe('🔴 the routes never hand a raw type to the model', () => {
  const read = (p: string) => readFileSync(p, 'utf8')
  it('weekly note', () => {
    const src = read('app/api/plan-weekly-note/route.ts')
    const block = src.slice(src.indexOf('const sessionsBlock ='), src.indexOf('const weekType'))
    expect(block).toMatch(/type:\s+sessionWords\(sess\)/)
    expect(block).toMatch(/fastFinish: saysFastFinish\(sess\)/)
    expect(block).not.toContain('duration_mins') // minutes came back as km
  })
  it('weekly report: missed and remaining lists', () => {
    const src = read('app/api/weekly-report/route.ts')
    const missed = src.slice(src.indexOf('const missedSessionTypes ='), src.indexOf('const missedSessionTypes =') + 400)
    expect(missed).toMatch(/\.map\(d => sessionWords\(/)
    const remaining = src.slice(src.indexOf('const formatRemainingDay ='), src.indexOf('const todayRemaining ='))
    expect(remaining).toMatch(/: \$\{sessionWords\(/)
    expect(src).toMatch(/scoredFastFinish = analyses\.filter\([^\n]*hr_in_zone_pct != null\)\n[^\n]*\.find\(hasFastFinish\)/)
    expect(src).toContain("!scoredFastFinish ? null : saysFastFinish(scoredFastFinish) ? 'planned' : 'cut_back'")
    expect(src).toMatch(/plannedRaceKm,\n\s+fastFinishScored,\n/)
    expect(remaining).toMatch(/saysFastFinish\(s as any\) \? `, \$\{FAST_FINISH_NOTE\}`/)
  })
})
