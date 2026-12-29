'use client'

// Dev-only harness for the 2026-12-10 Runna-review build: the session screen's action strip and stat
// cards, Today's unlinked-run card and one-tap effort. Every one of those states needs a session that
// falls on TODAY, and the shared harness plan's dates are fixed (its race was 18 Nov 2026), so this page
// moves that real engine output onto the current week and puts week 5's Wednesday run on today's weekday.
// Nothing here is a hand-written plan: only the dates and one day key move.
//
// ⚠️ The session screen's LOGGED state is not here. It reads the completion from Supabase on mount,
// so it cannot render signed out.

import { useState } from 'react'
import { notFound } from 'next/navigation'
import TodayScreen from '@/components/dashboard/TodayScreen'
import MissedSessionSheet from '@/components/dashboard/MissedSessionSheet'
import SessionPopupInner from '@/components/dashboard/SessionPopupInner'
import harnessPlanJson from '@/components/dashboard/__fixtures__/harnessPlan.json'
import Button from '@/components/ui/Button'
import type { Plan } from '@/types/plan'
import { MICRO_LABELS } from '@/components/shared/microLabels'

const noop = () => {}
const DAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const
const WEEK = 4 // week 5: easy runs Mon/Wed/Sat

function shiftedPlan() {
  const plan = JSON.parse(JSON.stringify(harnessPlanJson)) as Plan & { weeks: Array<Record<string, any>> }
  const now = new Date()
  const todayKey = DAY_KEYS[(now.getDay() + 6) % 7]
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7))
  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  plan.weeks.forEach((w, i) => { w.date = iso(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 7 * (i - WEEK))) })
  const w = plan.weeks[WEEK]
  if (todayKey !== 'wed' && !w.sessions[todayKey]) { w.sessions[todayKey] = w.sessions.wed; delete w.sessions.wed }
  return { plan: plan as unknown as Plan, todayKey, weekN: w.n as number, session: w.sessions[todayKey] }
}

const { plan, todayKey, weekN, session } = shiftedPlan()
const ranAt = (() => { const d = new Date(); d.setHours(7, 12, 0, 0); return d.toISOString() })()
// The loader's real shapes (DashboardClient): a Strava-API run's Strava id is `id`; a HealthKit run's `id` is its uuid
// and its name falls back to 'Apple Health run', which runnerAuthoredTitle reads as no title.
const titled = { id: 13377331, name: 'Canal loop', distance: 11420, moving_time: 5530, start_date: ranAt, average_heartrate: 141, type: 'Run', sport_type: 'Run' }
const untitled = { ...titled, id: 'hk-9002', name: 'Apple Health run', source: 'apple_health', apple_health_uuid: 'hk-9002' }
const watchRun = { ...titled, id: 'hk-9003', name: 'Run', source: 'apple_health', apple_health_uuid: 'hk-9003', distance: 6021, moving_time: 2720, average_heartrate: 112, start_date: `${String((plan.weeks[WEEK] as any).date)}T08:51:00Z` }
const timeTrial = plan.weeks[3].sessions.wed
const other = { ...titled, id: 13377000, name: 'Lunch shuffle', distance: 4200, moving_time: 1710, start_date: new Date(Date.now() - 86400000).toISOString() }

const todayBase = {
  plan, weekIndex: WEEK, daysToRace: 77, raceName: 'Brighton Half', preferredMetric: 'distance' as const,
  sessionMetricOverrides: {}, allOverrides: [], overridesReady: true, preferredUnits: 'km' as const, zone2Ceiling: 148,
}
const done = (rpe: number | null) => ({ [weekN]: { [todayKey]: {
  status: 'complete', strava_activity_id: titled.id, strava_activity_name: 'Canal loop', strava_activity_km: 11.4, rpe,
} } })
const sessionBase = {
  session: { ...session, key: todayKey }, weekN, aiNotes: true, onClose: noop, preferredUnits: 'km' as const,
  zone2Ceiling: 148, preferredMetric: 'distance' as const,
}

// The sizes are a real case from the 2026-12-26 measurement: a second worn-out week on an 18-week marathon plan.
const longRun = (km: number) => ({ type: 'easy', role: 'long_run', distance_km: km })
const weekOf = (wed: any, sun: number) => [null, null, wed, null, null, null, longRun(sun)]
const laterChange = {
  id: 'mock', trigger_type: 'fatigue_accumulation', status: 'pending',
  summary: 'A second heavy week running. This week eases, and the long runs after it build back up more slowly.',
  sessions_before: weekOf({ type: 'quality', distance_km: 6 }, 17), sessions_after: weekOf({ type: 'easy', distance_km: 4 }, 13.5),
  trigger_detail: { later_long_runs: [['2027-01-03', 22, 19], ['2027-01-17', 22, 21.5], ['2027-01-24', 27, 25]].map(([date, a, b], i) => ({ weekN: i + 9, day: 'sun', date, before: longRun(a as number), after: longRun(b as number) })) },
}

// A knee-history beginner's build-up week of three equal runs (§112 Am. 6). The words are the engine's own.
const equalRun = { type: 'easy', distance_km: 3.2, duration_mins: 26 }
const dayOff = {
  id: 'mock-off', trigger_type: 'fatigue_accumulation', status: 'pending',
  summary: "Three heavy sessions in a row. Wednesday's run becomes a rest day. The plan carries on next week.",
  sessions_before: [equalRun, null, equalRun, null, equalRun, null, null], sessions_after: [equalRun, null, { type: 'rest', label: 'Rest' }, null, equalRun, null, null],
}

// The founder's rest-day run of 26 Dec 2026 and the hand log beside it (REST-DAY-RUN-UNSEEN-01).
const restPlan = { ...plan, weeks: plan.weeks.map((w: any, i: number) => { if (i !== WEEK) return w; const { [todayKey]: _today, ...sessions } = w.sessions; return { ...w, sessions } }) }
const ran = (h: number, m: number) => { const d = new Date(); d.setHours(h, m, 0, 0); return d.toISOString() }
const restRun = { start_date: ran(9, 20), distance_m: 10764.4, moving_time_s: 4768, elapsed_time_s: 4768, activity_type: 'Run', sport_type: 'Run', strava_activity_id: null, apple_health_uuid: 'hk-rest', manual_uuid: null, avg_hr: 135 }
const typedRun = { ...restRun, start_date: ran(11, 41), distance_m: 10700, apple_health_uuid: null, manual_uuid: 'manual-offplan-1-a', avg_hr: null }

function Case({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div style={{ marginBottom: '40px' }}>
      <div style={{ ...MICRO_LABELS.eyebrow, color: 'var(--mute)', margin: '0 16px 8px' }}>{title}</div>
      {children}
    </div>
  )
}

export default function TodayActionsPreview() {
  const [asked, setAsked] = useState<{ day: string; session: any } | null>(null)
  const [opening, setOpening] = useState<{ run: typeof watchRun | null } | null>(null)
  const [notSaved, setNotSaved] = useState<{ weekN: number; key: string; day: string } | null>(null)
  if (process.env.NODE_ENV === 'production') notFound()
  return (
    <div style={{ background: 'var(--bg)', minHeight: '100vh', padding: '24px 0 64px', maxWidth: 420, margin: '0 auto' }}>
      <Case title="Today · run matched, not linked yet">
        <TodayScreen {...(todayBase as any)} stravaRuns={[titled]} allCompletions={{}} />
      </Case>
      <Case title="Today · logged, effort not rated">
        <TodayScreen {...(todayBase as any)} stravaRuns={[titled]} allCompletions={done(null)} />
      </Case>
      <Case title="Today · logged, rated 6">
        <TodayScreen {...(todayBase as any)} stravaRuns={[titled]} allCompletions={done(6)} />
      </Case>
      <Case title="Today · a past day done (tap Monday)">
        <TodayScreen {...(todayBase as any)} hasPaidAccess coachNoteSettled dailyCoachNote="Keep today easy. Yesterday was the work." firstName="Sam" stravaRuns={[titled, watchRun]} allCompletions={{ [weekN]: { ...done(6)[weekN], mon: { status: 'complete', apple_health_uuid: 'hk-9003', avg_hr: 112, rpe: 3, fatigue_tag: 'Fine' } } }} />
      </Case>
      <Case title="Today · a rest day with a run">
        <TodayScreen {...(todayBase as any)} plan={restPlan} hasPaidAccess coachNoteSettled dailyCoachNote="Keep today easy." firstName="Sam" stravaRuns={[]} allCompletions={{}} activityRows={[restRun]} />
      </Case>
      <Case title="Today · a rest day, one run recorded and one typed">
        <TodayScreen {...(todayBase as any)} plan={restPlan} hasPaidAccess coachNoteSettled firstName="Sam" stravaRuns={[]} allCompletions={{}} activityRows={[restRun, typedRun]} />
      </Case>
      <Case title="Today · a past day with a run, not logged (tap Monday)">
        <TodayScreen {...(todayBase as any)} hasPaidAccess coachNoteSettled firstName="Sam" onOpenSession={noop} stravaRuns={[watchRun]} allCompletions={{}} />
      </Case>
      <Case title="Today · a past day, nothing recorded (tap Monday; the save always fails here)">
        <TodayScreen {...(todayBase as any)} hasPaidAccess coachNoteSettled firstName="Sam" onOpenSession={noop} stravaRuns={[]} allCompletions={{}} skipNotSaved={notSaved} onDidNotRun={(_n: number, day: string, s: any) => setAsked({ day, session: s })} />
        {asked && <MissedSessionSheet {...asked} asked onSkip={() => { setNotSaved({ weekN, key: asked.session.key, day: asked.day }); setAsked(null) }} onDidIt={noop} onDismiss={() => setAsked(null)} />}
      </Case>
      <Case title="The sheet on opening">
        <div style={{ display: 'flex', gap: 'var(--space-2)', padding: '0 16px' }}>
          <Button variant="secondary" size="compact" onClick={() => setOpening({ run: watchRun })}>Run held</Button>
          <Button variant="secondary" size="compact" onClick={() => setOpening({ run: null })}>No run</Button>
        </div>
        {opening && <MissedSessionSheet day="mon" session={plan.weeks[WEEK].sessions.mon} run={opening.run} onSkip={() => setOpening(null)} onDidIt={() => setOpening(null)} onDismiss={() => setOpening(null)} />}
      </Case>
      <Case title="Today · planned run logged, then an extra run">
        <TodayScreen {...(todayBase as any)} hasPaidAccess coachNoteSettled firstName="Sam" onOpenSession={noop} stravaRuns={[titled]} allCompletions={done(6)} activityRows={[{ ...restRun, start_date: titled.start_date, distance_m: titled.distance, strava_activity_id: titled.id, apple_health_uuid: null }, { ...restRun, start_date: ran(17, 5), distance_m: 4210, moving_time_s: 1890 }]} />
      </Case>
      <Case title="Today · a change that reaches later weeks">
        <TodayScreen {...(todayBase as any)} hasPaidAccess coachNoteSettled dailyCoachNote="Keep today easy." firstName="Sam" stravaRuns={[]} allCompletions={{}} pendingAdjustment={laterChange} />
      </Case>
      <Case title="Today · worn out, one run becomes a rest day">
        <TodayScreen {...(todayBase as any)} hasPaidAccess coachNoteSettled dailyCoachNote="Keep today easy." firstName="Sam" stravaRuns={[]} allCompletions={{}} pendingAdjustment={dayOff} />
      </Case>
      <Case title="Today · 5K time trial">
        <TodayScreen {...(todayBase as any)} hasPaidAccess coachNoteSettled plan={{ ...plan, weeks: plan.weeks.map((w: any, i: number) => i !== WEEK ? w : { ...w, sessions: { ...w.sessions, [todayKey]: timeTrial } }) }} stravaRuns={[]} allCompletions={{}} />
      </Case>
      <Case title="Today · marked done, no run">
        <TodayScreen {...(todayBase as any)} stravaRuns={[]} allCompletions={{ [weekN]: { [todayKey]: { status: 'complete' } } }} />
      </Case>
      <Case title="Today · skipped, with a reason">
        <TodayScreen {...(todayBase as any)} hasPaidAccess coachNoteSettled dailyCoachNote="Keep today easy." firstName="Sam" onOpenSession={noop} stravaRuns={[]} allCompletions={{ [weekN]: { [todayKey]: { status: 'skipped', skip_reason: 'Life got busy' } } }} />
      </Case>
      <Case title="Session · high-confidence match, runner's own title">
        <SessionPopupInner {...sessionBase} preloadedRuns={[titled, other]} autoMatch={{ activity: titled, confidence: 'high' }} />
      </Case>
      <Case title="Session · high-confidence match, no title (Apple Health)">
        <SessionPopupInner {...sessionBase} preloadedRuns={[untitled, other]} autoMatch={{ activity: untitled, confidence: 'high' }} />
      </Case>
      <Case title="Session · medium-confidence match">
        <SessionPopupInner {...sessionBase} preloadedRuns={[titled, other]} autoMatch={{ activity: titled, confidence: 'medium' }} />
      </Case>
    </div>
  )
}
