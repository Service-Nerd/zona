'use client'
// STRENGTH-SESSION-V2-01 (Design Board 2026-12-23) — the open session's header, for a run and a lift alike: a pinned
// row (back, compact title, type chip), the large title, and the session colour behind them. Lifted out of
// SessionScreen, where SESSION-SCREEN-V2-01 built it for runs only and the strength session never received it.
//
// ⚠️ It returns SIBLINGS, not a wrapper: the pinned row is `position: sticky` and must be a child of the screen's full
// height root to stay pinned (STICKY-SCROLLER-01). The root must be `position: relative; isolation: isolate`, so the
// wash's zIndex -1 paints over the root's ground and under everything else.
import { useRef } from 'react'
import BackButton from '@/components/shared/BackButton'
import { MICRO_LABELS } from '@/components/shared/microLabels'
import { useScrolledContainer } from '@/lib/ui/useScrolledContainer'
import { Z_LAYERS } from '@/lib/ui/zLayers'

/** `rings`: the brand mark, every run. `dumbbell`: a lift, told from a run by shape and not by hue alone. */
export type SessionMark = 'rings' | 'dumbbell'

/** SESSION-SCREEN-V2-01 — the wash and the mark behind an open session's header. Decorative only. */
export function SessionHeaderWash({ color, mark = 'rings' }: { color: string; mark?: SessionMark }) {
  const fade = 'linear-gradient(180deg, rgba(0,0,0,1) 30%, rgba(0,0,0,0) 100%)'
  const opacity = 'var(--session-mark-opacity)' as unknown as number
  return (
    <div aria-hidden data-session-wash style={{ position: 'absolute', zIndex: -1, inset: '0 0 auto 0', height: 300,
      overflow: 'hidden', pointerEvents: 'none',
      background: `linear-gradient(180deg, color-mix(in srgb, ${color} var(--session-wash-pct), transparent) 0%, transparent 100%)` }}>
      {mark === 'rings' ? (
        <svg data-session-mark="rings" viewBox="0 0 1024 1024" width={460} height={460}
          style={{ position: 'absolute', right: -170, top: -150, opacity, WebkitMaskImage: fade, maskImage: fade }}>
          {[440, 355, 270, 185].map(r => <circle key={r} cx={512} cy={512} r={r} fill="none" stroke={color} strokeWidth={26} />)}
          <circle cx={512} cy={512} r={80} fill={color} />
        </svg>
      ) : (
        <svg data-session-mark="dumbbell" viewBox="0 0 480 240" width={400} height={200} fill="none" stroke={color} strokeWidth={13}
          strokeLinejoin="round" strokeLinecap="round"
          style={{ position: 'absolute', right: -118, top: 50, transform: 'rotate(-24deg)', opacity }}>
          <path d="M10 120h34M168 120h144M436 120h34" />
          <rect x="44" y="66" width="38" height="108" rx="10" /><rect x="96" y="22" width="58" height="196" rx="13" />
          <rect x="326" y="22" width="58" height="196" rx="13" /><rect x="398" y="66" width="38" height="108" rx="10" />
        </svg>
      )}
    </div>
  )
}

export interface SessionHeaderProps {
  title: string
  /** When: "Wed · Week 1". */
  eyebrow: string
  /** What kind, in a word: "Easy", "Strength". */
  chip: string
  /** The session hue, a `var(--s-…)` token. */
  color: string
  mark?: SessionMark
  onBack: () => void
}

export default function SessionHeader({ title, eyebrow, chip, color, mark, onBack }: SessionHeaderProps) {
  // SESSION-LARGE-TITLE-COLLAPSE-01 — the compact title waits for the large one to pass under the row; the row's
  // ground still turns solid as soon as content enters it (code review: see-through over the eyebrow overlapped).
  const heroTitleRef = useRef<HTMLHeadingElement>(null)
  const { ref: pinRef, scrolled: pinScrolled, collapsed: titleCollapsed } = useScrolledContainer(true, { until: heroTitleRef })
  return (
    <>
      <SessionHeaderWash color={color} mark={mark} />
      <div
        ref={pinRef}
        className={`pinned-chrome pinned-chrome--over-wash${pinScrolled ? ' pinned-chrome--scrolled' : ''}`}
        style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', padding: '14px 16px 12px', zIndex: Z_LAYERS.screenHeader }}
      >
        <BackButton onClick={onBack} />
        {/* The compact title shows only once the large one has scrolled under the pinned row (the iOS large-title
            pattern); until then it is hidden from AT too. Truncation belongs to the row, not to the type role. */}
        <div aria-hidden={!titleCollapsed} style={{ flex: 1, minWidth: 0,
          opacity: titleCollapsed ? 1 : 0, transition: 'opacity var(--motion-ui)' }}>
          <div className="screen-header__title--compact" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {title}
          </div>
        </div>
        <div style={{
          fontFamily: 'var(--font-ui)', ...MICRO_LABELS.eyebrow,
          background: `color-mix(in srgb, ${color} 9%, transparent)`, borderRadius: '100px', padding: '4px 10px', flexShrink: 0,
        }}>
          {chip}
        </div>
      </div>
      {/* When, then what. The eyebrow is --ink-2, never --mute, because it sits on the wash. */}
      <div data-session-hero style={{ padding: '4px 16px var(--space-4)' }}>
        <div style={{ ...MICRO_LABELS.eyebrow, fontFamily: 'var(--font-ui)', color: 'var(--ink-2)', marginBottom: 'var(--space-2)' }}>
          {eyebrow}
        </div>
        <h1 ref={heroTitleRef} className="screen-header__title" style={{ margin: 0, lineHeight: 1.1 }}>{title}</h1>
      </div>
    </>
  )
}
