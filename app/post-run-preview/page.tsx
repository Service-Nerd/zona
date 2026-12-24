// LOCAL DESIGN HARNESS — 404s in production (see the guard below), not linked
// from anywhere, not in the sitemap.
//
// Exists because the post-run card is tier-gated and behind auth: without this
// there is no way to LOOK at it, and "it compiles" is not the same claim as
// "it renders correctly in every state". This repo has already shipped a comment
// describing a change to a component nobody could see.
//
// Renders the REAL `RunFeedbackCard` with fixture rows. It is deliberately not a
// copy of the component — a second implementation in a preview page proves the
// preview renders, not the product.
//
// UX-POSTRUN-01 (SLT 2026-09-13) + §108 Amendment 1 (Coaching Board, same day).

'use client'

import { BRAND } from '@/lib/brand'
import { notFound } from 'next/navigation'
import { useEffect, useState } from 'react'
import AppFrame from '../strength-preview/AppFrame'
import { RunFeedbackCard, SessionScreen } from '../dashboard/DashboardClient'
import harnessPlanJson from '@/components/dashboard/__fixtures__/harnessPlan.json'
import SessionCompleteCard from '@/components/shared/SessionCompleteCard'
import { buildRunTrace } from '@/lib/ui/zoneTrace'
import FreeRunReadCard from '@/components/shared/FreeRunRead'
import { freeRunRead } from '@/lib/analysis/freeRunRead'
import { DEMO_FIRST_READ } from '@/lib/marketing/demoSurfaces'

// SESSION-SCREENS-WOW-01 — the completion card with a Zone Trace, on SYNTHETIC traces (no runner's data is committed).
// Shapes copied from what the prototype saw on real runs: held with one hill, a late drift, early-and-often.
const T0 = Date.UTC(2026, 9, 21, 7, 0, 0)
const synth = (min: number, bpm: (m: number) => number) =>
  Array.from({ length: (min * 60) / 5 }, (_, i) => {
    const m = (i * 5) / 60
    return { valueBpm: Math.round(bpm(m) + 3 * Math.sin(i / 3) + 2 * Math.sin(i / 17)), timestamp: new Date(T0 + i * 5000).toISOString() }
  })
const warm = (m: number, to: number) => Math.min(to, 110 + m * 6)
const EASY = { type: 'easy', zone: 'Zone 2', label: 'Easy run' }
const TEMPO = { type: 'quality', zone: 'Zone 3', label: 'Continuous tempo' }
const HP = harnessPlanJson as unknown as { weeks: { n: number; sessions: Record<string, Record<string, unknown> | null> }[] }
const easyEntry = HP.weeks.flatMap(w => Object.entries(w.sessions ?? {}).map(([k, v]) => ({ k, v, n: w.n }))).find(e => e.v?.type === 'easy')!
const reopened = (completion: Record<string, unknown>) => ({
  ...(easyEntry.v as Record<string, unknown>), key: easyEntry.k, day: 'Mon', date: '20 Oct', rawDate: '2026-10-20', weekN: easyEntry.n, isPast: true, isFuture: false,
  completion: { status: 'complete', strava_activity_id: null, apple_health_uuid: null, ...completion },
})
const REOPEN_BASE = { aiNotes: false, preloadedRuns: [], onBack: () => {}, onSaved: () => {}, preferredUnits: 'km', preferredMetric: 'distance', onSessionMetricChange: () => {}, restingHR: 51, maxHR: 185, stravaLoading: false, onUpgrade: () => {}, onOpenCoach: () => {}, nextSession: null, onLinkedComplete: () => {}, autoMatch: null }
const ANALYSED = { source: 'apple_health', verdict: 'close', total_score: 78, hr_discipline_score: 86, hr_in_zone_pct: 86, hr_above_ceiling_pct: 14, hr_below_floor_pct: 0, feedback_text: 'Steady for most of it. The last climb pushed you over; walk the next one.' }
const REOPEN_CASES = [
  { title: 'Paid, said how it felt: the card first, Kit below without its own zone row', props: { ...REOPEN_BASE, hasPaidAccess: true, runAnalysis: ANALYSED, session: reopened({ rpe: 4, fatigue_tag: 'Fine', apple_health_uuid: 'preview-run' }) } },
  { title: 'Free, said how it felt: the card first, then the locked preview', props: { ...REOPEN_BASE, hasPaidAccess: false, runAnalysis: null, session: reopened({ rpe: 3, fatigue_tag: 'Fresh' }) } },
  { title: 'Not rated yet: one line asks, the read does not lead', props: { ...REOPEN_BASE, hasPaidAccess: false, runAnalysis: null, session: reopened({ rpe: null }) } },
]
// RUN-ACTIONBAR-GROUND-01 — one run session in the app's own scroller: `?frame=todo|logged|skipped|future|longrun`. The stacked cases
// below have no nav and no scroller, so a pinned bar cannot be judged on them.
const FRAMED: Record<string, { completion: Record<string, unknown> | null; isFuture?: boolean }> = {
  todo: { completion: null },
  logged: { completion: { status: 'complete', rpe: 4, fatigue_tag: 'Fine', strava_activity_id: null, apple_health_uuid: null } },
  skipped: { completion: { status: 'skipped' } },
  future: { completion: null, isFuture: true },
}
const framedEntry = HP.weeks.flatMap(w => Object.entries(w.sessions ?? {}).map(([k, v]) => ({ k, v, n: w.n }))).find(e => e.v?.type === 'quality')!
// LR-SEGMENT-UNDRAWN-01 — a 10K plan's peak long run, copied from the engine (`cohortGrid`, week 10); the harness plan has none.
const LONG_10K = { type: 'easy', role: 'long_run', label: 'Long run — marathon pace + HM-pace finish', detail: null, distance_km: 15, duration_mins: 98, primary_metric: 'distance',
  zone: 'Zone 2–3', hr_target: '< 145 bpm', pace_target: '6:30–7:30 /km', rpe_target: 6, lr_segment_pace: '5:49–6:11 /km', coach_notes: ['Easy for the first 50%. Let the aerobic base work.',
    'Middle 20% (≈3 km) at marathon pace: 6:04–6:26 /km. Controlled, not a tempo session.', 'Final 30% (≈4.5 km) at HM pace: 5:49–6:11 /km. This is the work. Exit feeling like you had more.'] }
function FramedRun({ state }: { state: string }) {
  const f = FRAMED[state] ?? FRAMED.todo
  const entry: Record<string, unknown> | null = state === 'longrun' ? LONG_10K : framedEntry.v
  const props = { ...REOPEN_BASE, hasPaidAccess: false, runAnalysis: null, session: { ...entry, title: entry?.label as string, key: framedEntry.k, weekN: framedEntry.n, day: 'Wed', date: '20 Oct', rawDate: '2026-10-20', isPast: !f.isFuture, isFuture: !!f.isFuture, completion: f.completion } }
  return <AppFrame><SessionScreen {...(props as unknown as React.ComponentProps<typeof SessionScreen>)} /></AppFrame>
}
const TRACE_CASES = [
  { title: 'Held, with one hill', s: EASY, a: 4, tr: synth(55, m => (m > 14 && m < 16.5 ? 151 : warm(m, 134 + 4 * Math.sin(m / 6)))) },
  { title: 'Late drift: held 40 minutes, then got away', s: EASY, a: 30, tr: synth(62, m => (m < 40 ? warm(m, 136) : 136 + Math.min(18, (m - 40) * 2))) },
  { title: 'Over most of it', s: EASY, a: 48, tr: synth(48, m => warm(m, 150 + 3 * Math.sin(m / 4))) },
  { title: 'In between (14% over)', s: EASY, a: 14, tr: synth(50, m => (m > 30 && m < 37 ? 149 : warm(m, 137))) },
  { title: 'Quality: tempo, a band with a floor', s: TEMPO, a: 12, tr: synth(45, m => (m < 12 ? warm(m, 135) : m > 33 ? 128 : 152 + 2 * Math.sin(m))) },
]

type Case = { title: string; note: string; analysis: Record<string, unknown>; paceTarget?: string | null; driftContext?: { show: boolean; drifted: number; total: number } | null; preferredMetric?: 'distance' | 'duration' }

const CASES: Case[] = [
  {
    title: 'THE FOUNDER\'S REAL RUN — 2026-10-07, week 3 Progressive tempo',
    note: "Copied VERBATIM from run_analysis in production (week 3 / wed, created 13:45Z). Nothing invented: this is the card he screenshotted at 15:03. Added so the post-run review is run on the real thing rather than on a plausible fixture.",
    paceTarget: '5:07–5:22 /km',
    analysis: {
      source: 'strava', verdict: 'off_target', total_score: 50,
      hr_discipline_score: 32, distance_score: 80, pace_score: 40, ef_score: 80,
      hr_in_zone_pct: 32.26, hr_above_ceiling_pct: 38.71, hr_below_floor_pct: 29.03,
      planned_load_km: 8.5, actual_load_km: 9.88,
      planned_load_mins: 48, actual_load_mins: 61.12,
      ef_value: 0.0175, ef_baseline: 0.0179, ef_trend_pct: -2.39,
      feedback_text:
        "You ran 1.4km longer than planned and spent most of it above the zone, which means the session drifted from tempo into steady-state effort. HR climbed 13 bpm in the back third\u2014the limiter looks like aerobic capacity, not leg speed\u2014so hold the zone next time: if you're creeping above 158, ease back rather than push through. This suggests you need more patience on the build phase; quality tempo only counts when it stays in the band.",
    },
  },
  {
    title: 'POSTRUN-METRIC-PREF-01 — THE SAME RUN, read by a runner who chose MINUTES',
    note: "Identical production row to the case above, with preferredMetric='duration'. The Distance line must read \"Planned 48 min, ran 1h 01\" rather than \"Planned 8.5km, ran 9.9km\". MEASURED: the duration branch had never run in production — 81 of 83 live rows are km-comparable, 9 are minutes-comparable, and all 9 of those are km-comparable too, so there was no live row that reached it. ⚠️ The verdict stays on distance (§66 Am. 1) and on this row the two axes AGREE he ran long, so no 'Short.' appears either way.",
    paceTarget: '5:07–5:22 /km',
    preferredMetric: 'duration',
    analysis: {
      source: 'strava', verdict: 'off_target', total_score: 50,
      hr_discipline_score: 32, distance_score: 80, pace_score: 40, ef_score: 80,
      hr_in_zone_pct: 32.26, hr_above_ceiling_pct: 38.71, hr_below_floor_pct: 29.03,
      planned_load_km: 8.5, actual_load_km: 9.88,
      planned_load_mins: 48, actual_load_mins: 61.12,
      ef_value: 0.0175, ef_baseline: 0.0179, ef_trend_pct: -2.39,
      feedback_text:
        "You ran 1.4km longer than planned and spent most of it above the zone, which means the session drifted from tempo into steady-state effort.",
    },
  },
  {
    title: 'POSTRUN-METRIC-PREF-01 — the axes DISAGREE, so the verdict is WITHHELD',
    note: "The case that decided the design. On the 9 live rows comparable on both axes, 2 (22%) disagree about whether the run was short — so this is not theoretical. Here the runner covered the full distance in LESS time than planned: distance says fine, duration says short. §66 Am. 1 is explicit that 'a fast runner covering 95% of the distance in 60% of the time is not short', so the numbers move to the axis he chose and the verdict word is omitted rather than asserted on a contested axis. WHICH AXIS OWNS 'Short.' is routed to the Coaching Board.",
    paceTarget: '5:07–5:22 /km',
    preferredMetric: 'duration',
    analysis: {
      source: 'strava', verdict: 'close', total_score: 72,
      hr_discipline_score: 70, distance_score: 95, pace_score: 85, ef_score: 70,
      hr_in_zone_pct: 70,
      planned_load_km: 8.5, actual_load_km: 8.4,
      planned_load_mins: 48, actual_load_mins: 41,
      feedback_text: "You covered the distance and did it quicker than the plan asked. Fine once, but easy days are meant to feel easy.",
    },
  },
  {
    title: 'No heart rate — §108 Amendment 1',
    note: "THE FOUNDER'S SCREENSHOT. Was a confident 69/100 with a four-column dashboard, 37.5 points of which were a default for the axis nothing measured. Now: no number, no verdict, one honest line.",
    paceTarget: '7:00–7:45 /km',
    analysis: {
      source: 'strava', verdict: null, total_score: null,
      hr_discipline_score: null, distance_score: 50, pace_score: 75, ef_score: 75,
      hr_in_zone_pct: null,
      feedback_text:
        "No heart rate, so this one goes unscored. The extra 3 km is fine if the effort was genuinely easy, but without the monitor we are both guessing at the zone.",
    },
  },
  {
    title: 'Zone held — the good case',
    note: 'The single behavioural signal Wood argued to keep. Moss above 80.',
    paceTarget: '7:00–7:45 /km',
    analysis: {
      source: 'strava', verdict: 'nailed', total_score: 88,
      hr_discipline_score: 92, distance_score: 95, pace_score: 80, ef_score: 75,
      hr_in_zone_pct: 92,
      feedback_text: "92% in zone on an easy run is the whole job done. Nothing to change here.",
    },
  },
  {
    title: 'Zone drifted — the case the product exists for',
    note: 'Amber. This is the grey-zone run ' + BRAND.name + ' is built to name, and it is now the loudest thing on the card rather than one of four columns.',
    paceTarget: '7:00–7:45 /km',
    analysis: {
      source: 'strava', verdict: 'off_target', total_score: 41,
      hr_discipline_score: 24, distance_score: 90, pace_score: 60, ef_score: 55,
      hr_in_zone_pct: 24,
      feedback_text: "24% in zone means this was not an easy run, whatever the plan called it. Tomorrow needs to be genuinely slow to pay for it.",
    },
  },
  {
    title: 'POST-RUN-CONTEXT-01 — the block-level line',
    note: 'The differentiator: none of the six competitors joins the run to the block. It COUNTS, it never concludes — no "which is why Saturday felt heavy". Silent by default and never twice running (Wood).',
    paceTarget: '7:00–7:45 /km',
    driftContext: { show: true, drifted: 3, total: 5 },
    analysis: {
      source: 'strava', verdict: 'off_target', total_score: 44,
      hr_discipline_score: 28, distance_score: 90, pace_score: 62, ef_score: 58,
      hr_in_zone_pct: 28,
      feedback_text: "28% in zone means this was not an easy run, whatever the plan called it. Tomorrow needs to be genuinely slow to pay for it.",
    },
  },
  {
    title: 'Same run, but the line is SILENT (never twice in a row)',
    note: "Wood's binding condition. A counter the runner sees every run stops being information and becomes wallpaper.",
    paceTarget: '7:00–7:45 /km',
    driftContext: { show: false, drifted: 4, total: 5 },
    analysis: {
      source: 'strava', verdict: 'off_target', total_score: 44,
      hr_discipline_score: 28, distance_score: 90, pace_score: 62, ef_score: 58,
      hr_in_zone_pct: 28,
      feedback_text: "Still hot. Nothing new to add that yesterday did not already say.",
    },
  },
  {
    title: 'Manual entry — no activity data to score',
    note: 'The isManual branch: no zone signal, no score toggle. Unchanged by this work, included so a regression here is visible.',
    analysis: {
      source: 'manual', verdict: 'close', total_score: null,
      hr_discipline_score: null, distance_score: null, pace_score: null, ef_score: null,
      feedback_text: null,
    },
  },
  {
    title: 'Scored, but no Kit read yet',
    note: 'Analysis landed before the AI call returned. The card must not leave a gap where Kit will be.',
    paceTarget: '7:00–7:45 /km',
    analysis: {
      source: 'strava', verdict: 'close', total_score: 72,
      hr_discipline_score: 70, distance_score: 80, pace_score: 70, ef_score: 65,
      hr_in_zone_pct: 70,
      feedback_text: null,
    },
  },
]

/** ACT-FREE-TEASE-01 / ACT-FIRSTRUN-01 — every state the free card has, in one place.
 *  Rows are shaped like the stored columns, because that is what the owner reads. */
const FREE_READ_CASES: {
  title: string; note: string
  read: ReturnType<typeof freeRunRead>
  loading?: boolean
  example?: { eyebrow: string; next: string }
}[] = [
  { title: 'Measured \u00b7 a grey run', note: 'The run the brand exists to name. One number, no verdict, one link.',
    read: freeRunRead({ hr_pct_z1: 3, hr_pct_z2: 10, hr_pct_z3: 64, hr_pct_z4_5: 23 }) },
  { title: 'Measured \u00b7 an easy run', note: 'Same card, the easy share. Still no evaluative word (Hutchinson, binding).',
    read: freeRunRead({ hr_pct_z1: 22, hr_pct_z2: 70, hr_pct_z3: 8, hr_pct_z4_5: 0 }) },
  { title: 'Measured \u00b7 a session meant to be hard', note: 'Completed an intervals session, so the HARD share is the fact; the easy share would be a true number about nothing.',
    read: freeRunRead({ hr_pct_z1: 5, hr_pct_z2: 10, hr_pct_z3: 20, hr_pct_z4_5: 65 }) },
  { title: 'No heart rate', note: 'An iPhone-only runner (ADR-011 \u00a75). A missing sensor, never a lock \u2014 and NO buy link, because upgrading cannot give them heart rate.',
    read: freeRunRead({ hr_pct_z1: null, hr_pct_z2: null, hr_pct_z3: null, hr_pct_z4_5: null }) },
  { title: 'Loading', note: 'The hydration read has not resolved. Loading outranks absent, so the card cannot pop in after a blank beat.',
    read: freeRunRead(null), loading: true },
  { title: 'Absent', note: 'No run linked. Renders nothing at all \u2014 there is no run to describe.',
    read: freeRunRead(null) },
  { title: 'The onboarding EXAMPLE (ACT-FIRSTRUN-01)', note: 'Somebody else\u2019s run, on the shared demo runner. The declaration replaces the eyebrow rather than sitting under the card as small print, and there is no paywall link.',
    read: freeRunRead({ hr_pct_z1: DEMO_FIRST_READ.z1, hr_pct_z2: DEMO_FIRST_READ.z2, hr_pct_z3: DEMO_FIRST_READ.z3, hr_pct_z4_5: DEMO_FIRST_READ.z45 }),
    example: { eyebrow: 'An example, not your runs', next: 'This is what Kit sends after a run. Yours starts with the first one you do.' } },
]

export default function PostRunPreviewPage() {
  // Committed so the next person can use it, unreachable on www.zonna.run:
  // it renders invented run data, and an unlinked route is still a public one.
  // `NODE_ENV` is inlined at build time, so this is dead-stripped.
  if (process.env.NODE_ENV === 'production') notFound()
  const [frame, setFrame] = useState<string | null>(null)
  useEffect(() => setFrame(new URLSearchParams(window.location.search).get('frame')), [])
  if (frame) return <FramedRun state={frame} />

  return (
    <main style={{ background: 'var(--bg)', minHeight: '100vh', padding: '24px 16px 64px', fontFamily: 'var(--font-ui)' }}>
      <h1 style={{ fontSize: '18px', fontWeight: 800, color: 'var(--ink)', margin: '0 0 4px' }}>
        Post-run card
      </h1>
      <p style={{ fontSize: '13px', color: 'var(--mute)', margin: '0 0 24px', lineHeight: 1.5 }}>
        UX-POSTRUN-01 states. Fixture data, real component. Kit leads; the
        four-column score dashboard is replaced by one zone signal.
      </p>

      <h1 style={{ fontSize: '18px', fontWeight: 800, color: 'var(--ink)', margin: '0 0 4px' }}>Reopened logged session</h1>
      <p style={{ fontSize: '13px', color: 'var(--mute)', margin: '0 0 16px', lineHeight: 1.5 }}>
        SESSION-LOGGED-HERO-01. The REAL SessionScreen, a harness-plan session marked logged. No trace here (the preview has no
        database), so the card shows its % + bar state; the trace states are shown further down.
      </p>
      {REOPEN_CASES.map(c => (
        <section key={c.title} data-reopen-case={c.title} style={{ marginBottom: '28px', border: '1px dashed var(--line)', borderRadius: '12px', overflow: 'hidden' }}>
          <h2 style={{ fontSize: '13px', fontWeight: 700, color: 'var(--ink)', margin: '8px 12px' }}>{c.title}</h2>
          <SessionScreen {...(c.props as unknown as React.ComponentProps<typeof SessionScreen>)} />
        </section>
      ))}

      <h1 style={{ fontSize: '18px', fontWeight: 800, color: 'var(--ink)', margin: '0 0 4px' }}>Completion card + Zone Trace</h1>
      <p style={{ fontSize: '13px', color: 'var(--mute)', margin: '0 0 24px', lineHeight: 1.5 }}>
        SESSION-SCREENS-WOW-01. Synthetic traces, real component, real owner (`buildRunTrace`). RHR 51, max 185.
      </p>
      {TRACE_CASES.map(c => {
        const trace = buildRunTrace(c.tr, c.s, 51, 185, c.a)
        return (
          <section key={c.title} data-trace-case={c.title} style={{ marginBottom: '28px' }}>
            <h2 style={{ fontSize: '14px', fontWeight: 700, color: 'var(--ink)', margin: '0 0 10px' }}>{c.title}</h2>
            <SessionCompleteCard sessionType={c.s.type} date="2026-10-21" completionCopy={{ headline: 'Logged.', body: 'That one counts.' }}
              zonePct={100 - c.a} rpe={4} fatigueTag="Fine" trace={trace} />
          </section>
        )
      })}

      {CASES.map(c => (
        <section key={c.title} style={{ marginBottom: '36px' }}>
          <h2 style={{ fontSize: '14px', fontWeight: 700, color: 'var(--ink)', margin: '0 0 4px' }}>
            {c.title}
          </h2>
          <p style={{ fontSize: '12px', color: 'var(--mute)', margin: '0 0 10px', lineHeight: 1.5 }}>
            {c.note}
          </p>
          <RunFeedbackCard analysis={c.analysis} paceTarget={c.paceTarget ?? null} driftContext={c.driftContext ?? null} preferredMetric={c.preferredMetric ?? 'distance'} />
        </section>
      ))}

      {/* ── ACT-FREE-TEASE-01 + ACT-FIRSTRUN-01 ─────────────────────────────────────────
          The FREE runner's half of this screen, in every state, plus the onboarding example.
          Here for the same reason the rest of this page exists: the card is tier-gated and
          behind auth, so without a harness nobody can LOOK at it, and this repo has already
          shipped a comment describing a component nobody could see. */}
      <h2 style={{ fontSize: '15px', fontWeight: 800, color: 'var(--ink)', margin: '44px 0 4px' }}>
        Free post-run read (ACT-FREE-TEASE-01)
      </h2>
      <p style={{ fontSize: '12px', color: 'var(--mute)', margin: '0 0 16px', lineHeight: 1.5 }}>
        Every branch above this is <code>hasPaidAccess &amp;&amp;</code>, so a free runner used to
        reach the bottom of the screen and it ended. Measured 2026-11-12: free/trial runners hold
        146 activities, 122 of them carrying the split.
      </p>
      {FREE_READ_CASES.map(c => (
        <section key={c.title} data-free-read-case={c.title} style={{ marginBottom: '28px' }}>
          <h3 style={{ fontSize: '13px', fontWeight: 700, color: 'var(--ink)', margin: '0 0 4px' }}>{c.title}</h3>
          <p style={{ fontSize: '12px', color: 'var(--mute)', margin: '0 0 10px', lineHeight: 1.5 }}>{c.note}</p>
          <FreeRunReadCard read={c.read} loading={c.loading ?? false} example={c.example ?? null} onUpgrade={() => {}} />
        </section>
      ))}
    </main>
  )
}
