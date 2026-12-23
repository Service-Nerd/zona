// TODAY-SESSION-HOW-WHY-01 (Design Board 2026-12-23): the run still to do, on Today. It draws the session and is the one
// way into it. Presentational: the words and the shape come from `lib/ui/todayRunCard.ts`. See ui-patterns.md § 17e.
// No engine import here: the website's phone still renders this same component.
import type { CSSProperties, ReactNode } from 'react'
import { hueText } from '@/lib/ui/hueText'
import type { SilhouetteSegment } from '@/lib/ui/sessionSilhouette'
import { Chevron } from './Chevron'
import { SESSION_CARD_RAIL_PX } from './SessionCard'
import SessionSilhouette, { SILHOUETTE_HEIGHT_PX, SILHOUETTE_TOP_LEVEL } from './SessionSilhouette'

/** Any day but today: there is no Log button or coach note to make room for. On the day it is `SILHOUETTE_HEIGHT_PX`. */
export const TODAY_SHAPE_TALL_PX = 96

export interface TodayRunCardProps {
  title: string
  /** The session's hue, from `getSessionColor`. */
  colour: string
  /** The headline number, in the runner's chosen metric. */
  value?: string | null
  /** "~41–49 min". */
  time?: string | null
  /** `runCardShape(session)`. Without it the zone is said in words. */
  shape?: SilhouetteSegment[] | null
  zone?: string | null
  /** Heart rate and pace. Wraps; never cut. */
  target?: string | null
  /** A long run's race-pace finish. */
  finish?: string | null
  runWalk?: string | null
  eased?: ReactNode
  tall?: boolean
  onOpen?: () => void
}

const LABEL_PX = 12
const LABEL_GAP_PX = 2
const line: CSSProperties = { display: 'block', fontSize: '14px', lineHeight: 1.35, color: 'var(--ink-2)' }

export default function TodayRunCard({ title, colour, value, time, shape, zone, target, finish, runWalk, eased, tall = false, onOpen }: TodayRunCardProps) {
  const height = tall ? TODAY_SHAPE_TALL_PX : SILHOUETTE_HEIGHT_PX
  const peak = shape ? Math.max(...shape.map(s => s.level)) : 0
  // The label sits on the tallest bar. In the short drawing a hard session's rises past the top, into the time line's empty
  // right side; with no time line it needs the room itself.
  const labelTop = Math.round((peak / SILHOUETTE_TOP_LEVEL) * height) + LABEL_GAP_PX + LABEL_PX
  const roomy = tall || (!time && labelTop > height)
  const targetLine = [shape ? null : zone, target].filter(Boolean).join(' · ')
  const Tag = onOpen ? 'button' : 'div'
  return (
    <Tag data-today-run-card {...(onOpen ? { type: 'button' as const, onClick: onOpen } : {})} style={{
      display: 'flex', width: '100%', padding: 0, overflow: 'hidden', background: 'var(--card)', border: '1px solid var(--line-strong)',
      borderRadius: 'var(--radius-md)', boxShadow: 'var(--shadow-card)', fontFamily: 'var(--font-ui)', color: 'var(--ink)',
      textAlign: 'left', cursor: onOpen ? 'pointer' : 'default',
    }}>
      <span aria-hidden="true" style={{ width: `${SESSION_CARD_RAIL_PX}px`, flexShrink: 0, alignSelf: 'stretch', background: colour }} />
      <span style={{ display: 'block', flex: 1, minWidth: 0, padding: `${tall ? '14px' : 'var(--space-3)'} 16px` }}>
        <span style={{ display: 'flex', alignItems: 'baseline', gap: 'var(--space-2)' }}>
          <span style={{ flex: 1, minWidth: 0, fontSize: '17px', fontWeight: 700, letterSpacing: '-0.3px', lineHeight: 1.2 }}>{title}</span>
          {value && <span style={{ flexShrink: 0, fontSize: '17px', fontWeight: 700, letterSpacing: '-0.3px', fontVariantNumeric: 'tabular-nums' }}>{value}</span>}
        </span>
        {time && <span data-run-time style={{ display: 'block', fontSize: '12px', lineHeight: 1.35, color: 'var(--mute)' }}>{time}</span>}
        {eased}
        {shape && (
          <span style={{ display: 'block', position: 'relative', marginTop: roomy ? 'var(--space-3)' : 'var(--space-1)' }}>
            <SessionSilhouette segments={shape} colour={colour} height={height} zoneLines />
            {zone && (
              <span style={{
                position: 'absolute', right: 0, bottom: `${labelTop - LABEL_PX}px`,
                paddingLeft: 'var(--space-1)', background: 'var(--card)', fontSize: `${LABEL_PX}px`, fontWeight: 600, lineHeight: 1, color: hueText(colour),
              }}>{zone}</span>
            )}
          </span>
        )}
        <span style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', marginTop: tall ? 'var(--space-2)' : 'var(--space-1)' }}>
          <span style={{ flex: 1, minWidth: 0 }}>
            {runWalk && <span data-run-walk style={{ ...line, fontWeight: 600, color: 'var(--ink)' }}>{runWalk}</span>}
            {targetLine && <span data-run-target style={line}>{targetLine}</span>}
            {finish && <span style={line}>{finish}</span>}
          </span>
          {onOpen && <span style={{ display: 'flex', color: 'var(--mute)' }}><Chevron /></span>}
        </span>
      </span>
    </Tag>
  )
}
