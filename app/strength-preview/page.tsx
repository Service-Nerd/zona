'use client'
// STRENGTH-APP-01 — dev-only harness for the strength surfaces, rendered from REAL engine
// output (the run harness plan + a generated strength plan placed around it). Strength is
// admin-only and behind auth, so without this page none of it can be looked at in a browser.

import { useMemo, useRef, useState } from 'react'
import { notFound } from 'next/navigation'
import TodayScreen from '@/components/dashboard/TodayScreen'
import StrengthSessionScreen from '@/components/dashboard/StrengthSessionScreen'
import StrengthGuidedSession from '@/components/dashboard/StrengthGuidedSession'
import { strengthSessionTitle } from '@/lib/strength-bridge/display'
import StrengthSetupScreen from '@/components/dashboard/StrengthSetupScreen'
import StrengthChangeConfirm from '@/components/dashboard/StrengthChangeConfirm'
import PlanCalendar from '@/components/training/PlanCalendar'
import ScreenHeader from '@/components/ui/ScreenHeader'
import { Chip } from '@/components/shared/Chip'
import PullToRefresh from '@/components/shared/PullToRefresh'
import { NavHeightProvider } from '@/components/shared/Sheet'
import { navReservePx } from '@/lib/ui/navReserve'
import { STRENGTH_SCREEN_SUB, STRENGTH_TITLE } from '@/components/shared/meDoors'
import harnessPlanJson from '@/components/dashboard/__fixtures__/harnessPlan.json'
import { generateStrengthPlan, withChosenDays, type LiftLog, type StrengthSession } from '@/packages/strength'
import { liftSuggestionsFor, logsOn } from '@/lib/strength-bridge/progressionView'
import type { Plan } from '@/types/plan'
import { isoLocalDate } from '@/lib/strength-bridge/display'
import ModifyPlanSheet from '@/components/shared/ModifyPlanSheet'
import { type PlanEdits, planMove } from '@/lib/engine/client'
import { strengthSubtitle } from '@/components/shared/meDoors'

const plan = harnessPlanJson as unknown as Plan
// TodayScreen's optional handlers are not needed for a look; fixture props only.
const Today = TodayScreen as unknown as (p: Record<string, unknown>) => JSX.Element
const CASES = ['today', 'session', 'session-later', 'session-mobility', 'guided', 'plan', 'setup', 'rest', 'sheet', 'double-today', 'double-plan', 'recovery', 'strength-change'] as const

/** The app's REAL scroller and a stand-in nav, as DashboardClient builds them: a pinned bar cannot be judged on a bare page
 *  (STRENGTH-SESSION-V2-01: the bar floated 111pt in the app and looked right here). */
const NAV_PX = 82
function AppFrame({ children }: { children: React.ReactNode }) {
  const scrollRef = useRef<HTMLDivElement>(null!)
  return (
    <NavHeightProvider value={NAV_PX}>
      <div style={{ position: 'fixed', inset: 0, display: 'flex', flexDirection: 'column', background: 'var(--bg)', zIndex: 10 }}>
        <PullToRefresh scrollRef={scrollRef} onRefresh={async () => {}} paddingBottom={navReservePx(NAV_PX)} disabled>{children}</PullToRefresh>
        <div data-app-nav style={{ position: 'absolute', left: 17, right: 17, bottom: 22, height: 60, borderRadius: '30px', background: 'var(--card)', border: '1px solid var(--line-strong)' }} />
      </div>
    </NavHeightProvider>
  )
}

/** Shift the harness plan so its current week contains today, as a live runner's would. */
function livePlan(): Plan {
  const first = new Date(plan.weeks[0].date + 'T00:00:00')
  const now = new Date(); now.setHours(0, 0, 0, 0)
  const monday = new Date(now); monday.setDate(now.getDate() - ((now.getDay() + 6) % 7) - 7)
  const shift = Math.round((monday.getTime() - first.getTime()) / 86_400_000)
  return { ...plan, weeks: plan.weeks.map(w => { const d = new Date(w.date + 'T00:00:00'); d.setDate(d.getDate() + shift); return { ...w, date: isoLocalDate(d) } }) }
}

/** A short session, from real items: the pinned bar must still rest at the foot when nothing scrolls. */
const mobilityOf = (s: StrengthSession): StrengthSession => ({ ...s, kind: 'mobility', estimated_minutes: 12,
  blocks: [{ role: 'mobility', items: s.blocks.find(b => b.role === 'warmup')!.items.slice(0, 3).map(i => ({ ...i, sets: 1 })) }] })

export default function StrengthPreviewPage() {
  if (process.env.NODE_ENV === 'production') notFound()
  const [c, setC] = useState<(typeof CASES)[number]>('today')
  const [edits, setEdits] = useState<PlanEdits>({})
  const run = useMemo(livePlan, [])
  const strength = useMemo(() => {
    return generateStrengthPlan(
      { focus: 'general', session_minutes: 45, sessions_per_week: 3, equipment: ['dumbbells', 'bench', 'bands', 'box'], experience: 'some' },
      null, { standaloneStart: run.weeks[0].date },
    )
  }, [run])
  const byDate = useMemo(() => {
    const m: Record<string, StrengthSession> = {}
    for (const w of strength.weeks) for (const s of w.sessions) if (s.date) m[s.date] = s
    // Make sure TODAY carries one, so the Today case always shows strength.
    const today = isoLocalDate(new Date())
    if (!m[today]) { const any = strength.weeks[5].sessions.find(s => s.kind !== 'mobility')!; m[today] = { ...any, date: today } }
    return m
  }, [strength])
  const [completions, setCompletions] = useState<Record<string, 'done' | 'skipped'>>({})
  const [recoveryEases, setRecoveryEases] = useState<Record<string, 'eased' | 'declined'>>({})
  // STRENGTH-PROGRESSION-01 — a week-old log for each of today's main lifts, so the row shows a real suggestion.
  const [liftLogs, setLiftLogs] = useState<LiftLog[]>(() => {
    const t = byDate[isoLocalDate(new Date())]; if (!t?.date) return []
    const wk = new Date(Date.parse(t.date + 'T00:00:00Z') - 7 * 86_400_000).toISOString().slice(0, 10)
    return t.blocks.filter(b => b.role === 'main').flatMap(b => b.items).map((it, i) => ({ date: wk, exercise_id: it.exercise_id, load_kg: [40, 16, 8][i % 3], feel: (['easy', 'right', 'right'] as const)[i % 3], counts: true }))
  })
  const setStatus = async (date: string, st: 'done' | 'skipped' | null) => {
    setCompletions(x => { const n = { ...x }; if (st) n[date] = st; else delete n[date]; return n }); return true
  }
  const todayS = byDate[isoLocalDate(new Date())]
  const strengthProp = { sessionsByDate: byDate, completions, onOpen: () => setC('session'), onSetStatus: setStatus }
  const weekIndex = run.weeks.findIndex(w => { const s = new Date(w.date + 'T00:00:00').getTime(); return Date.now() >= s && Date.now() < s + 7 * 86_400_000 })
  // SESSION-SLOTS-01 — a "Do both" double this week: Monday's easy run joins Wednesday's, PM (§126).
  const wi = Math.max(0, weekIndex)
  // Through planMove, the one decision a real "Do both" makes: no hand-written slot rows (doubles.test.ts gates writers).
  const doubleRows = planMove([], run.weeks[wi]?.n ?? 1, 'mon', 'wed', 'pm').next
  // Today's double needs one ON today: today's run made an easy run, and Monday's joins it, PM.
  const todayKey = (['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const)[new Date().getDay()]
  const doubleTodayPlan: Plan = { ...run, weeks: run.weeks.map((w, i) => i !== wi ? w : {
    ...w, sessions: { ...w.sessions, [todayKey]: { ...w.sessions.mon!, label: 'Easy run — Zone 2' } } }) }
  const doubleTodayRows = todayKey === 'mon' ? [] : planMove([], run.weeks[wi]?.n ?? 1, 'mon', todayKey, 'pm').next

  return (
    <main style={{ background: 'var(--bg)', minHeight: '100vh', maxWidth: '390px', margin: '0 auto' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', padding: '8px', borderBottom: '1px solid var(--line)' }}>
        {CASES.map(k => <Chip key={k} label={k} active={c === k} onClick={() => setC(k)} />)}
      </div>
      {c === 'today' && (
        <Today plan={run} weekIndex={Math.max(0, weekIndex)} daysToRace={60} raceName="Brighton Half" preferredMetric="distance"
          sessionMetricOverrides={{}} stravaRuns={[]} allOverrides={[]} overridesReady allCompletions={{}} preferredUnits="km"
          zone2Ceiling={148} firstName="Sam" strength={strengthProp} />
      )}
      {(c === 'session' || c === 'session-later' || c === 'session-mobility') && todayS && (
        <AppFrame>
          <StrengthSessionScreen session={c === 'session-mobility' ? mobilityOf(todayS) : todayS} dayLabel="Today" weekN={todayS.week_n}
            status={completions[todayS.date!] ?? null} canLog={c !== 'session-later'} onBack={() => setC('today')}
            onStart={c === 'session' ? () => setC('guided') : undefined} onSetStatus={st => setStatus(todayS.date!, st)}
            note="Two full-body days this week. Keep the last set tidy."
            lifts={{ suggestions: liftSuggestionsFor(strength, todayS, liftLogs, {}), today: logsOn(liftLogs, todayS.date), units: 'km',
              onLog: async (id, kg, feel) => { setLiftLogs(x => [...x.filter(l => !(l.date === todayS.date && l.exercise_id === id)), { date: todayS.date!, exercise_id: id, load_kg: kg, feel, counts: true }]); return true } }} />
        </AppFrame>
      )}
      {/* STRENGTH-GUIDED-SESSION-01 — the guided session over today's session; progress is kept in this browser. */}
      {c === 'guided' && todayS && (
        <StrengthGuidedSession session={todayS} title={strengthSessionTitle(todayS)} onExit={() => setC('session')}
          onFinish={async () => { await setStatus(todayS.date!, 'done'); setC('session'); return true }}
          lifts={{ suggestions: liftSuggestionsFor(strength, todayS, liftLogs, {}), today: logsOn(liftLogs, todayS.date), units: 'km',
            onLog: async (id, kg, feel) => { setLiftLogs(x => [...x.filter(l => !(l.date === todayS.date && l.exercise_id === id)), { date: todayS.date!, exercise_id: id, load_kg: kg, feel, counts: true }]); return true } }} />
      )}
      {c === 'plan' && (
        <PlanCalendar weeks={run.weeks} planMeta={null} allOverrides={[]} allCompletions={{}} onOverrideChange={() => {}} onSessionTap={() => {}}
          strength={{ sessionsByDate: byDate, completions, onOpen: () => setC('session') }} />
      )}
      {/* STRENGTH-ENTRY-01 — a runner WITHOUT strength: the rest card's line shows on the
          week's first rest day (tap that day in the strip if today is not it). */}
      {c === 'rest' && (
        <Today plan={run} weekIndex={Math.max(0, weekIndex)} daysToRace={60} raceName="Brighton Half" preferredMetric="distance"
          sessionMetricOverrides={{}} stravaRuns={[]} allOverrides={[]} overridesReady allCompletions={{}} preferredUnits="km"
          zone2Ceiling={148} firstName="Sam" onStrengthInvite={() => setC('setup')} />
      )}
      {c === 'sheet' && (
        <ModifyPlanSheet plan={run} onClose={() => setC('today')} onApply={() => {}} hasPaidAccess edits={edits} onEditsChange={setEdits}
          onStartNewPlan={() => {}} strengthDoor={{ title: STRENGTH_TITLE, subtitle: strengthSubtitle(null), onOpen: () => setC('setup') }} />
      )}
      {/* STRENGTH-RECOVERY-01 — recovery is off today and today holds a lift (fixture reading). */}
      {c === 'recovery' && (
        <Today plan={run} weekIndex={Math.max(0, weekIndex)} daysToRace={60} raceName="Brighton Half" preferredMetric="distance"
          sessionMetricOverrides={{}} stravaRuns={[]} allOverrides={[]} overridesReady allCompletions={{}} preferredUnits="km"
          zone2Ceiling={148} firstName="Sam" hasPaidAccess
          readinessData={{ warranted: true, reason: 'strength_only', detail: { hrvToday: 38, hrvBaseline: 52, samplesUsed: 14 }, signals: { isLowHRV: true } }}
          strength={{ ...strengthProp, recoveryEases, onRecoveryAnswer: async (d: string, a: 'eased' | 'declined') => { setRecoveryEases(x => ({ ...x, [d]: a })); return true } }} />
      )}
      {c === 'double-today' && (
        <Today plan={doubleTodayPlan} weekIndex={Math.max(0, weekIndex)} daysToRace={60} raceName="Brighton Half" preferredMetric="distance"
          sessionMetricOverrides={{}} stravaRuns={[]} allOverrides={doubleTodayRows} overridesReady allCompletions={{}} preferredUnits="km"
          zone2Ceiling={148} firstName="Sam" />
      )}
      {c === 'double-plan' && (
        <PlanCalendar weeks={run.weeks} planMeta={null} allOverrides={doubleRows} allCompletions={{}} onOverrideChange={() => {}} onSessionTap={() => {}} />
      )}
      {/* SAVE-PATTERN-01 — the strength consent step: the fixture plan moved to chosen days Tue / Fri. */}
      {c === 'strength-change' && (
        <div style={{ paddingTop: '16px' }}>
          <StrengthChangeConfirm before={strength}
            after={generateStrengthPlan(withChosenDays(strength.profile, ['tue', 'fri']), null, { standaloneStart: run.weeks[0].date })}
            weekN={3} applying={false} onAccept={() => {}} onBack={() => setC('setup')} onCancel={() => setC('today')} />
        </div>
      )}
      {c === 'setup' && (
        <>
          <ScreenHeader title={STRENGTH_TITLE} sub={STRENGTH_SCREEN_SUB} onBack={() => setC('today')} />
          <StrengthSetupScreen profile={null} planInjuries={['achilles']} planNotes={[]} onSave={async () => null} />
        </>
      )}
    </main>
  )
}
