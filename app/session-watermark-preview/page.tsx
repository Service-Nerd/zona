'use client'

// Dev-only mockup for SESSION-WATERMARK-01: the REAL open session screen (SessionScreen, unchanged) with the
// brand mark drawn behind its top, in the session's colour. Nothing in the product is modified: the mark and
// the wash are layered here, and the pinned header's own background is made transparent inside this page only.
// Sessions are real engine output from the shared harness plan, one per session colour.
// ?mode=hero shows the alternative: the header grown into a hero (date, large title, type · distance · time)
// on the session colour, the real compact header hidden. ?mode=flat|fade|hero  ?op=<ring opacity %>  ?wash=<wash opacity % at the top, fade mode only>

import { notFound, useSearchParams } from 'next/navigation'
import { Suspense } from 'react'
import { SessionScreen } from '@/app/dashboard/DashboardClient'
import harnessPlanJson from '@/components/dashboard/__fixtures__/harnessPlan.json'
import { getSessionColor, getSessionLabel } from '@/lib/session-types'
import { sessionDisplayLabel } from '@/lib/plan/catalogueLink'
import { formatDistance, formatDuration, formatDate } from '@/lib/format'
import BackButton from '@/components/shared/BackButton'
import { MICRO_LABELS } from '@/components/shared/microLabels'

const noop = () => {}
const DAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']

function onePerColour() {
  const seen = new Map<string, any>()
  for (const w of (harnessPlanJson as any).weeks) {
    for (const k of DAY_KEYS) {
      const s = w.sessions?.[k]
      if (!s || s.type === 'rest') continue
      const c = getSessionColor(s)
      // The shape TodayScreen hands onOpenSession: `title` comes from sessionDisplayLabel, as there.
      if (!seen.has(c)) seen.set(c, { ...s, key: k, day: k, weekN: w.n, rawDate: w.date, title: sessionDisplayLabel(s), label: sessionDisplayLabel(s) || undefined, distance: s.distance_km })
    }
  }
  return Array.from(seen.values())
}

function Mark({ color, op, big }: { color: string; op: number; big?: boolean }) {
  return (
    <svg aria-hidden viewBox="-230 -230 460 460" style={{ position: 'absolute', zIndex: -1, width: big ? 560 : 460, height: big ? 560 : 460,
      right: big ? -210 : -190, top: big ? -170 : -200, opacity: op / 100, pointerEvents: 'none' }}>
      {[205, 160, 115, 70].map(r => <circle key={r} r={r} fill="none" stroke={color} strokeWidth={20} />)}
      <circle r={24} fill={color} />
    </svg>
  )
}

function Hero({ s }: { s: any }) {
  const meta = [formatDistance(s.distance_km, 'km'), formatDuration(s.duration_mins)].filter(Boolean).join(' · ')
  return (
    <div style={{ padding: '14px 16px 20px' }}>
      <BackButton onClick={noop} />
      <div style={{ ...MICRO_LABELS.eyebrow, color: 'var(--ink-2)', marginTop: 40 }}>
        {[formatDate(s.rawDate, 'short'), `Week ${s.weekN}`].filter(Boolean).join(' · ')}
      </div>
      <div style={{ font: '800 30px/1.1 var(--font-ui)', letterSpacing: '-0.02em', color: 'var(--ink)', margin: '6px 0 6px' }}>{s.title}</div>
      <div style={{ font: '500 14px var(--font-ui)', color: 'var(--ink-2)' }}>{meta}</div>
    </div>
  )
}

function Phone({ s, mode, op, wash }: { s: any; mode: string; op: number; wash: number }) {
  const color = getSessionColor(s)
  const hero = mode === 'hero'
  const fade = mode === 'fade' || hero
  return (
    <figure style={{ margin: 0 }}>
      <div className={hero ? 'wm-phone wm-phone--hero' : 'wm-phone'} style={{ width: 375, height: 700, overflow: 'hidden', position: 'relative', isolation: 'isolate',
        background: 'var(--bg)', borderRadius: 28, boxShadow: '0 0 0 1px var(--line)' }}>
        {fade && <div aria-hidden style={{ position: 'absolute', zIndex: -1, inset: '0 0 auto 0', height: hero ? 380 : 300,
          background: `linear-gradient(180deg, color-mix(in srgb, ${color} ${wash}%, transparent) 0%, transparent 100%)` }} />}
        <div aria-hidden className={hero ? 'wm-hero' : undefined} style={{ position: 'absolute', zIndex: -1, inset: 0,
          WebkitMaskImage: fade ? (hero ? 'linear-gradient(180deg,rgba(0,0,0,1) 25%,transparent 60%)' : 'linear-gradient(180deg,rgba(0,0,0,1) 15%,transparent 45%)') : undefined,
          maskImage: fade ? (hero ? 'linear-gradient(180deg,rgba(0,0,0,1) 25%,transparent 60%)' : 'linear-gradient(180deg,rgba(0,0,0,1) 15%,transparent 45%)') : undefined }}>
          <Mark color={color} op={op} big={hero} />
        </div>
        {hero && <Hero s={s} />}
        <SessionScreen session={s} aiNotes preloadedRuns={[]} onBack={noop} preferredUnits="km" zone2Ceiling={148}
          preferredMetric="distance" hasPaidAccess={false} />
      </div>
      <figcaption style={{ font: '12px var(--font-ui)', color: 'var(--ink-2)', marginTop: 6 }}>
        {getSessionLabel(s)} · {hero ? 'hero header · ' : ''}{op ? `${mode === 'fade' ? `wash ${wash}%, ` : ''}mark ${op}%` : 'no mark (today)'}
      </figcaption>
    </figure>
  )
}

function Inner() {
  const q = useSearchParams()
  const mode = q.get('mode') ?? 'fade'
  const op = Number(q.get('op') ?? 14)
  const wash = Number(q.get('wash') ?? 18)
  const sessions = onePerColour()
  return (
    <div style={{ padding: 24, display: 'flex', flexWrap: 'wrap', gap: 24, background: 'var(--bg-soft)', minHeight: '100vh' }}>
      <style>{'.wm-phone .pinned-chrome{background:transparent!important} .wm-phone--hero .pinned-chrome{display:none!important} .wm-phone > div:last-child{background:transparent!important}'}</style>
      <Phone s={sessions[0]} mode={mode} op={0} wash={0} />
      {sessions.map(s => <Phone key={s.weekN + s.key} s={s} mode={mode} op={op} wash={wash} />)}
    </div>
  )
}

export default function SessionWatermarkPreview() {
  if (process.env.NODE_ENV === 'production') notFound()
  return <Suspense><Inner /></Suspense>
}
