import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { hasFastFinish, riseIsPlanned } from './plannedRise'
import { getCoachingFlag } from './coachingFlag'
import { manualFeedbackText, manualMetricsFeedbackText } from './manualSessionFeedback'
import { scoreSession } from './sessionScore'
import { getReflectResponse } from '@/components/dashboard/dashboardHelpers'
import { saveSessionEffort } from '@/lib/supabase/sessionEffort'
import { stripTsComments } from '@/lib/ops/stripTsComments'

// REFRAME-DRIFT-FAST-FINISH-01 (Coaching Board 2026-12-31, §60 Am. 1).
const LONG = { type: 'easy', role: 'long_run' as const, label: 'Long run — Zone 2' }
const FAST = { ...LONG, label: 'Long run — marathon pace finish', lr_segment_pace: '5:10 /km' }
const EASY = { type: 'easy', label: 'Easy run' }
const EASY_DAY = /easy (day|should)|Easy (day|should)/

describe('which sessions rise by design', () => {
  it.each(['quality', 'intervals', 'tempo', 'hard', 'race'])('%s does', type => expect(riseIsPlanned({ type })).toBe(true))
  it('a long run does only with a faster finish, cut back or not', () => {
    expect([riseIsPlanned(FAST), riseIsPlanned({ ...FAST, trimmed: true }), riseIsPlanned(LONG), riseIsPlanned(EASY)]).toEqual([true, true, false, false])
    // A long run turned into a recovery run keeps the stamp and is no longer one.
    expect(hasFastFinish({ type: 'recovery', label: 'Recovery run', lr_segment_pace: FAST.lr_segment_pace })).toBe(false)
  })
})

describe('the overload flag', () => {
  const flag = (fastFinish: boolean, rpe: number | null, avgHr: number | null = null) => getCoachingFlag({ sessionType: 'long', rpe, avgHr, zone2Ceiling: 145, fastFinish })
  it('a planned faster finish is flagged from 8, any other long run from 7', () => {
    expect([6, 7, 8, 9].map(r => flag(true, r))).toEqual(['watch', 'watch', 'flag', 'flag'])
    expect([6, 7, 8, 9].map(r => flag(false, r))).toEqual(['watch', 'flag', 'flag', 'flag'])
  })
  it('its average heart rate over the easy ceiling flags nothing, and is not a pass either', () => {
    expect(flag(true, 6, 160)).toBe('watch')
    expect(flag(true, null, 160)).toBeNull()
    expect(flag(false, 4, 160)).toBe('flag')
  })
  it('the effort write passes the whole session, so the stored flag follows', async () => {
    const stored: unknown[] = []
    const db = { rpc: async (_: string, a: { p: { coaching_flag: unknown } }) => { stored.push(a.p.coaching_flag); return { error: null } } } as never
    for (const session of [FAST, LONG]) await saveSessionEffort(db, async () => {}, { weekN: 3, sessionKey: 'sun', session, rpe: 7, avgHr: null, zone2Ceiling: 145 })
    expect(stored).toEqual(['watch', 'flag'])
  })
})

describe('a long run logged by hand is never called an easy day', () => {
  const RPES = [null, 1, 3, 4, 5, 7, 8, 9, 10], TAGS = ['Fresh', 'Fine', 'Heavy', 'Wrecked']
  it('on the screen after rating it', () => {
    for (const rpe of RPES) for (const tag of TAGS) for (const s of [LONG, FAST]) expect(getReflectResponse(s, rpe, tag), `${rpe}/${tag}`).not.toMatch(EASY_DAY)
    expect(getReflectResponse(EASY, 7, null)).toBe('A touch warm for an easy day. Worth noting.')
    expect(getReflectResponse(EASY, null, 'Fresh')).toMatch(/easy days/)
  })
  it('in the stored note', () => {
    for (const rpe of RPES) for (const tag of TAGS) for (const f of [false, true]) expect(manualFeedbackText('long', rpe, tag, f), `${rpe}/${tag}`).not.toMatch(EASY_DAY)
    const hot = (t: string) => manualMetricsFeedbackText(t, { distanceKm: 18, plannedKm: 18, avgHr: 160, hrCeiling: 145 })
    expect(hot('long')).toContain('ran hot for a long run')
    expect(hot('easy')).toContain('ran hot for an easy day')
  })
  it('a planned faster finish rated up to 7 is not called hot; cut back, or at 8, it is read as any long run', () => {
    for (const rpe of [2, 5, 7]) {
      expect(getReflectResponse(FAST, rpe, null)).toBe('Solid work. Controlled effort where it matters.')
      expect(manualFeedbackText('long', rpe, null, true)).toBe('Solid work. Controlled effort where it matters.')
    }
    for (const s of [LONG, { ...FAST, trimmed: true as const }]) expect(getReflectResponse(s, 7, null)).toMatch(/a bit hot/)
    expect(getReflectResponse(FAST, 8, null)).toMatch(/a bit hot/)
  })
})

describe('what the manual score does without heart rate', () => {
  const FAST_KM = { ...FAST, distance_km: 18, hr_target: '< 145 bpm' } as never
  const score = (actualAvgHr: number | null) => scoreSession({ session: FAST_KM, actualDistKm: 18, actualAvgHr, actualAvgSpeedMs: 2.8, hrInZonePct: null, efValue: null, efBaseline: null })
  it('gives no verdict, so the one from how it felt stands; with it, a planned finish was marked down', () => {
    expect(score(null).verdict).toBeNull()
    expect(score(null).hrDisciplineScore).toBeNull()
    expect(score(166).verdict).not.toBeNull()
  })
})

// The functions above are only as good as what is handed to them.
describe('the call sites', () => {
  const code = (p: string) => stripTsComments(readFileSync(p, 'utf8'))
  it('the manual route reads the planned session, not the type the screen sent', () => {
    const src = code('app/api/analyse-run/manual/route.ts')
    expect(src).toContain('const sessionKind = session ? coachingSessionType(session) : session_type')
    expect(src).toContain('deriveManualVerdict(sessionKind, rpe)')
    expect(src).toContain('manualFeedbackText(sessionKind, rpe, fatigue_tag, saysFastFinish(session))')
    expect(src).toContain('manualMetricsFeedbackText(sessionKind, {')
    expect(src).toContain('session.hr_target && !hasFastFinish(session) ?')
    expect(src).toMatch(/actualAvgHr: +hasFastFinish\(session\) \? null : avg_hr \?\? null,/)
    expect(src).toContain('longRunByTime(session) ? null :')
  })
  it.each(['app/api/analyse-run/route.ts', 'app/api/post-run-reframe/route.ts'])('%s tells the limiter which rises were planned', p =>
    expect(code(p)).toMatch(/inferLimiter\(\{[\s\S]*?riseIsPlanned: +riseIsPlanned\(session/))
  it('the reply tells the warning which rises were planned', () =>
    expect(code('app/api/post-run-reframe/route.ts')).toMatch(/assessReframeRiskGate\(\{[^}]*riseIsPlanned: riseIsPlanned\(session\)/))
  it('both screens hand the log form the session whole', () => {
    expect(code('components/dashboard/SessionPopupInner.tsx')).toContain('plannedSession={session}')
    expect(code('components/dashboard/TodayScreen.tsx')).toContain('plannedSession={selectedSession ?? undefined}')
    expect(code('components/dashboard/ManualRunModal.tsx')).toMatch(/session: \{ \.\.\.plannedSession,/)
  })
})
