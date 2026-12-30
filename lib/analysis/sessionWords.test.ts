import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { hasFastFinish, hasMakeUp, saysFastFinish, sessionWords } from './sessionWords'
import { computeWeeklyReportData, pickSpotlightSession, type RunAnalysisRow, type WeeklyReportData } from './weeklyReport'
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
    expect(buildPlanWeeklyNotePrompt({ ...base, hasMakeUp: true, sessions: [easy('Tue'), { day: 'Sun', type: 'long run', distanceKm: 16 }] })).not.toContain('Count')
  })
  it('knows a make-up by the label its producer writes', () => {
    expect(hasMakeUp({ sessions: { tue: EASY, fri: { ...EASY, label: 'Make-up easy run' }, sat: null } })).toBe(true)
    expect(hasMakeUp({ sessions: { tue: EASY } })).toBe(false)
    expect(readFileSync('lib/coaching/planAdjustment.ts', 'utf8')).toContain('label: `Make-up ${sessionType} run`')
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
  const report = (remaining: string[], polarity: 'concerning' | 'standout' = 'concerning', over: Partial<WeeklyReportData> = {}) => buildWeeklyReportPrompt({ ...data, ...over }, plan, 6, undefined, 'Saturday', 3, 24, remaining, [],
    { dayLabel: 'Sunday', type: 'long', distanceKm: 16, totalScore: 34, verdict: 'concerning', hrInZonePct: 21, efTrendPct: null, polarity })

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
  it('leaves the zone score out of the words when such a run is inside it', () => {
    expect(report([])).toContain('Zone discipline score: 60/100')
    expect(report([], 'concerning', { zoneScoreMixed: true })).toMatch(/Zone discipline score: no usable figure this week/)
    expect(report([], 'concerning', { zoneScoreMixed: true })).not.toContain('60/100')
  })
  it('nor lets any example praise the zone score it leaves out', () => {
    const mixed = { primaryInsight: 'solid_week' as const, zoneScoreMixed: true }
    const done = buildWeeklyReportPrompt({ ...data, ...mixed }, plan, 6)
    for (const p of [done, report(['Sunday: easy (6km)'], 'standout', mixed), report(['Saturday: easy (6km) (today, still to do)'], 'standout', mixed)]) {
      expect(p.match(/zone discipline/gi)).toHaveLength(2) // the data line: "no usable figure", "say nothing about"
    }
    expect(buildWeeklyReportPrompt({ ...data, primaryInsight: 'solid_week' }, plan, 6)).toContain('Zone discipline was above 80%')
  })
  it('and such a score never chooses the insight, while the stored figure stands', () => {
    const week = (zoneScoreMixed: boolean) => computeWeeklyReportData({ weekN: 3, sessionsCompleted: 3, sessionsPlanned: 3, sessionsPlannedToDate: 3, linkedKm: 30, offPlanKm: 0, plannedKm: 30, plannedKmToDate: 30,
      priorWeeksKm: [30, 30, 30, 30], sessionFlagCounts: { ok: 3, watch: 0, flag: 0 }, hrInZoneData: [{ hrInZonePct: 40, actualLoadKm: 18 }], efTrendPct: null, zoneScoreMixed })
    expect([week(false).primaryInsight, week(true).primaryInsight, week(true).zoneDisciplineScore, week(true).zoneScoreMixed]).toEqual(['zone_drift', 'solid_week', 40, true])
  })
  it("does not show the model an example about today's easy run when today is the long run", () => {
    const solid = { primaryInsight: 'solid_week' as const }
    expect(report(['Saturday: easy (6km) (today, still to do)'], 'standout', solid)).toContain("Today's easy run is still in front of you")
    expect(report(['Saturday: long run (18km) (today, still to do)'], 'standout', solid)).toMatch(/Today's long run is still in front of you[^]*Keep today's long run easy all the way/)
    expect(report([`Saturday: long run (18km), ${FAST_FINISH_NOTE} (today, still to do)`], 'standout', solid)).toMatch(/Start today's long run easy\./)
  })
})

describe('🔴 the routes never hand a raw type to the model', () => {
  const read = (p: string) => readFileSync(p, 'utf8')
  it('weekly note', () => {
    const src = read('app/api/plan-weekly-note/route.ts')
    const block = src.slice(src.indexOf('const sessionsBlock ='), src.indexOf('const weekType'))
    expect(block).toMatch(/type:\s+sessionWords\(sess\)/)
    expect(block).toMatch(/fastFinish: saysFastFinish\(sess\)/)
    expect(src).toContain('hasMakeUp: hasMakeUp(week)')
    expect(block).not.toContain('duration_mins') // minutes came back as km
  })
  it('weekly report: missed and remaining lists', () => {
    const src = read('app/api/weekly-report/route.ts')
    const missed = src.slice(src.indexOf('const missedSessionTypes ='), src.indexOf('const missedSessionTypes =') + 400)
    expect(missed).toMatch(/\.map\(d => sessionWords\(/)
    const remaining = src.slice(src.indexOf('const formatRemainingDay ='), src.indexOf('const todayRemaining ='))
    expect(remaining).toMatch(/: \$\{sessionWords\(/)
    expect(src).toMatch(/zoneScoreMixed: analyses\.some\([^\n]*hr_in_zone_pct != null && hasFastFinish\(/)
    expect(remaining).toMatch(/saysFastFinish\(s as any\) \? `, \$\{FAST_FINISH_NOTE\}`/)
  })
})
