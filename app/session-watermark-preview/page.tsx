'use client'

// Dev-only mockup for SESSION-WATERMARK-01: the REAL open session screen (SessionScreen, unchanged) with the
// brand mark drawn behind its top, in the session's colour. Nothing in the product is modified: the mark and
// the wash are layered here, and the pinned header's own background is made transparent inside this page only.
// Sessions are real engine output from the shared harness plan, one per session colour.
// ?mode=hero shows the alternative: the header grown into a hero (date, large title, type · distance · time)
// on the session colour, the real compact header hidden. ?mode=flat|fade|hero|v3. v3 is SESSION-SCREEN-V2-01's brief: header carries zone · distance · time, the
// action strip sits under it before a run, the zone card is one line, and the real body's zone card, distance/pace
// tiles, day line and bottom actions are hidden IN THIS PAGE ONLY (a DOM walk after mount; nothing in the product changes).  ?op=<ring opacity %>  ?wash=<wash opacity % at the top, fade mode only>

import { notFound, useSearchParams } from 'next/navigation'
import { Suspense, useEffect, useRef } from 'react'
import ActionStrip from '@/components/shared/ActionStrip'
import ZoneBar from '@/components/shared/ZoneBar'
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

function zoneOf(s: any): number | null {
  const m = String(s.zone ?? '').match(/(\d)/)
  return m ? Number(m[1]) : null
}

function V3Top({ s, color }: { s: any; color: string }) {
  const z = zoneOf(s)
  const meta = [z ? `Zone ${z}${String(s.zone).match(/[–-]\s*\d/) ? String(s.zone).replace(/^\D*\d/, '') : ''}` : null,
    formatDistance(s.distance_km, 'km'), formatDuration(s.duration_mins)].filter(Boolean).join(' · ')
  return (
    <div data-v3-top style={{ padding: '14px 16px 4px' }}>
      <BackButton onClick={noop} />
      <div style={{ ...MICRO_LABELS.eyebrow, color: 'var(--ink-2)', marginTop: 36 }}>
        {[formatDate(s.rawDate, 'short'), `Week ${s.weekN}`].filter(Boolean).join(' · ')}
      </div>
      <div style={{ font: '800 30px/1.1 var(--font-ui)', letterSpacing: '-0.02em', color: 'var(--ink)', margin: '6px 0 6px' }}>{s.title}</div>
      <div style={{ font: '600 15px var(--font-ui)', color: 'var(--ink-2)' }}>{meta}</div>
      <div style={{ marginTop: 18 }}>
        <ActionStrip actions={[
          { key: 'link', label: 'Link run', glyph: 'link', onClick: noop },
          { key: 'manual', label: 'Enter manually', glyph: 'edit', onClick: noop },
          { key: 'skip', label: 'Skip', glyph: 'blocked', onClick: noop },
        ] as any} />
      </div>
      <div style={{ marginTop: 14, background: 'var(--card)', border: '1px solid var(--line)', borderLeft: `3px solid ${color}`,
        borderRadius: 'var(--radius-lg)', padding: '10px 14px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
          <span style={{ font: '800 16px var(--font-ui)', color }}>Hold {s.zone ?? 'the zone'}</span>
          <span style={{ font: '500 12px var(--font-ui)', color: 'var(--ink-2)' }}>{s.hr_target}</span>
        </div>
        {z && <ZoneBar activeZone={z as any} style={{ marginTop: 8 }} />}
      </div>
    </div>
  )
}

function useHideBodyDuplicates(ref: React.RefObject<HTMLDivElement | null>, on: boolean) {
  useEffect(() => {
    if (!on || !ref.current) return
    const root = ref.current
    // Bounded to the phone: a climb that reaches it hides nothing (an unbounded one blanked the page).
    const hide = (el: Element | null) => { if (el && el !== root && root.contains(el) && !el.contains(root.querySelector('[data-v3-top]'))) (el as HTMLElement).style.display = 'none' }
    const top = root.querySelector('[data-v3-top]')
    const byText = (t: RegExp) => Array.from(root.querySelectorAll('div,span,button')).filter(e => !top?.contains(e) && t.test((e.textContent ?? '').trim()))
    const t = setTimeout(() => {
      // the zone card: the bordered block around the "Hold the zone" eyebrow
      for (const e of byText(/^Hold the zone$/i)) { let a: Element | null = e; while (a && a !== root && !(a as HTMLElement).style.borderLeft) a = a.parentElement; hide(a) }
      // the distance / pace tile row
      for (const e of byText(/^Distance$/i)) { let a: Element | null = e; while (a && a !== root && !/Est\. pace/i.test(a.textContent ?? '')) a = a.parentElement; hide(a) }
      // the day line at the top of the body
      for (const e of byText(/^[a-z]{3} ·$/i)) hide(e)
      // the bottom actions, now in the strip
      for (const e of byText(/^Log this run$/i)) { let a: Element | null = e; while (a && a !== root && !/Skip/.test(a.textContent ?? '')) a = a.parentElement; hide(a) }
    }, 300)
    return () => clearTimeout(t)
  }, [on, ref])
}

function Phone({ s, mode, op, wash }: { s: any; mode: string; op: number; wash: number }) {
  const color = getSessionColor(s)
  const v3 = mode === 'v3'
  const hero = mode === 'hero' || v3
  const ref = useRef<HTMLDivElement>(null)
  useHideBodyDuplicates(ref, v3)
  const fade = mode === 'fade' || hero
  return (
    <figure style={{ margin: 0 }}>
      <div ref={ref} className={hero ? 'wm-phone wm-phone--hero' : 'wm-phone'} style={{ width: 375, height: v3 ? 812 : 700, overflow: 'hidden', position: 'relative', isolation: 'isolate',
        background: 'var(--bg)', borderRadius: 28, boxShadow: '0 0 0 1px var(--line)' }}>
        {fade && <div aria-hidden style={{ position: 'absolute', zIndex: -1, inset: '0 0 auto 0', height: hero ? 380 : 300,
          background: `linear-gradient(180deg, color-mix(in srgb, ${color} ${wash}%, transparent) 0%, transparent 100%)` }} />}
        <div aria-hidden className={hero ? 'wm-hero' : undefined} style={{ position: 'absolute', zIndex: -1, inset: 0,
          WebkitMaskImage: fade ? (hero ? 'linear-gradient(180deg,rgba(0,0,0,1) 25%,transparent 60%)' : 'linear-gradient(180deg,rgba(0,0,0,1) 15%,transparent 45%)') : undefined,
          maskImage: fade ? (hero ? 'linear-gradient(180deg,rgba(0,0,0,1) 25%,transparent 60%)' : 'linear-gradient(180deg,rgba(0,0,0,1) 15%,transparent 45%)') : undefined }}>
          <Mark color={color} op={op} big={hero} />
        </div>
        {v3 ? <V3Top s={s} color={color} /> : hero && <Hero s={s} />}
        <SessionScreen session={s} aiNotes preloadedRuns={[]} onBack={noop} preferredUnits="km" zone2Ceiling={148}
          preferredMetric="distance" hasPaidAccess={false} />
      </div>
      <figcaption style={{ font: '12px var(--font-ui)', color: 'var(--ink-2)', marginTop: 6 }}>
        {getSessionLabel(s)} · {v3 ? 'v3 · ' : hero ? 'hero header · ' : ''}{op ? `${mode === 'fade' ? `wash ${wash}%, ` : ''}mark ${op}%` : 'no mark (today)'}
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
