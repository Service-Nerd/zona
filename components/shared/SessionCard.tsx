// SessionCard — Zonna Phase 2 shared component
// Runna-style: left accent bar + content block + right metadata.
// Handles four states: future (default), current, done, skipped.
// Session colour always from lib/session-types — never duplicated here.
// See docs/canonical/ui-patterns.md § SessionCard and docs/alignment/phase-2-decisions.md D-003, D-010.

import { Glyph } from './RowIcon'
import { DoneTick } from './DoneTick'
import EasedMark from '@/components/shared/EasedMark'
import { getSessionColor } from '@/lib/session-types'
import type { Session } from '@/types/plan'
import { formatDistance, formatDuration, type DistanceUnits, type SessionMetric } from '@/lib/format'

type SessionState = 'future' | 'current' | 'done' | 'skipped'

type Props = {
  type: string
  /** PLAN-LONGRUN-COLOUR-01 — the engine models a long run as `type: 'easy'`,
   *  so the type alone cannot pick the accent. `role` is the stamped signal
   *  `isLongRun` reads; absent it, the owner falls back to the label, which is
   *  correct for legacy plans and for the marketing demo data. */
  role?: Session['role']
  /** SESSION-INTERVALS-HUE-01: the catalogue row id, so a VO2 session (typed `quality`) takes the intervals hue. */
  catalogueId?: string
  name: string
  /** Supporting detail — e.g. "Zone 2 · ≤145bpm" */
  detail?: string
  /** MP-LONGRUN-HEADER-01 — a long run's race-pace finish, own line so the detail's ellipsis cannot cut it. */
  segment?: string
  distanceKm?: number
  durationMin?: number
  state?: SessionState
  onClick?: () => void
  showDragHandle?: boolean
  /** User's preferred display units. Plan distances are stored in km. */
  units?: DistanceUnits
  /** Which metric to render. Resolve via `resolveSessionMetric` upstream so
   *  per-session overrides → plan primary_metric → global preference cascade
   *  is consistent with the session detail screen. Defaults to 'distance'. */
  metric?: SessionMetric
  /** READINESS-SURFACE-01 — the session was eased for recovery: shows the text mark (§ 10e). */
  eased?: boolean
}

/** SESSION-TODAY-CARD-01 (Design Board 2026-10-22, Silvanto's amended W4) — the type rail, widened from 3 px. Colour
 *  is the session's identity at a glance; this is the one place it is allowed to be a stripe. App and website alike. */
export const SESSION_CARD_RAIL_PX = 6

export default function SessionCard({
  type,
  role,
  catalogueId,
  name,
  detail,
  segment,
  distanceKm,
  durationMin,
  state = 'future',
  onClick,
  showDragHandle = false,
  units = 'km',
  metric = 'distance',
  eased = false,
}: Props) {
  const accentColor = getSessionColor({ type, role, label: name, catalogue_id: catalogueId })
  const isDone = state === 'done'
  const isSkipped = state === 'skipped'
  const isCurrent = state === 'current'

  // Right-side metric: render the metric the caller chose. Falls back to the
  // other one if the chosen value isn't available (e.g. session has distance
  // but no duration), so the card never goes blank.
  // Race day keeps the iconic decimal (21.1 / 13.1) via opts.exact.
  const isRace = type === 'race'
  const distText = distanceKm != null
    ? formatDistance(distanceKm, units, { exact: isRace })
    : null
  const durText = formatDuration(durationMin)

  const rightValue = metric === 'duration'
    ? (durText ?? distText)
    : (distText ?? durText)

  return (
    <div
      onClick={onClick}
      style={{
        display: 'flex',
        alignItems: 'stretch',
        borderRadius: 'var(--radius-md)',
        border: isSkipped
          ? '1px dashed var(--line-strong)'
          : isCurrent
          ? `1px solid var(--line-strong)`
          : `1px solid var(--line)`,
        background: isSkipped ? 'transparent' : 'var(--card)',
        // Two-layer elevation on a white card; skipped is transparent, so there is no surface to lift.
        // TODAY-DONE-STATE-01: done keeps its card. Fading it made finishing a session look like losing it.
        boxShadow: isSkipped ? 'none' : 'var(--shadow-card)',
        cursor: onClick ? 'pointer' : 'default',
        minHeight: '64px',
        overflow: 'hidden',
        transition: 'border-color 0.12s',
      }}
    >
      {/* Left accent bar */}
      <div
        style={{
          width: `${SESSION_CARD_RAIL_PX}px`,
          flexShrink: 0,
          background: accentColor,
          opacity: isSkipped ? 0.2 : 1,
          borderRadius: '2px 0 0 2px',
        }}
      />

      {/* Content */}
      <div
        style={{
          flex: 1,
          padding: '14px 12px 14px 14px',
          display: 'flex',
          alignItems: 'center',
          gap: 'var(--space-3)',
          minWidth: 0,
        }}
      >
        {isDone && <DoneTick size={16} />}

        {/* Name + detail */}
        <div style={{ flex: 1, minWidth: 0 }}>
          {/* STRENGTH-ENTRY-01 — the dumbbell earns its place by MEANING (ICON-RULE-01): it
              tells a lift from a run without the rail hue, which not every runner can read. */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', minWidth: 0 }}>
          {type === 'strength' && <span style={{ color: 'var(--mute)', display: 'flex' }}><Glyph name="dumbbell" /></span>}
          <div
            style={{
              minWidth: 0,
              fontFamily: 'var(--font-ui)',
              fontSize: '15px',
              fontWeight: 600,
              // TODAY-SKIPPED-TENSE-01: was red and struck through. Red is for errors, and a missed session is not one.
              color: isSkipped ? 'var(--mute)' : 'var(--ink)',
              lineHeight: 1.2,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {name}
          </div>
          </div>
          {detail && !isSkipped && (
            <div
              style={{
                fontFamily: 'var(--font-ui)',
                fontSize: '12px',
                fontWeight: 400,
                color: 'var(--mute)',
                marginTop: '2px',
                lineHeight: 1.3,
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {detail}
            </div>
          )}
          {segment && !isSkipped && (
            <div style={{ fontFamily: 'var(--font-ui)', fontSize: '12px', fontWeight: 400, color: 'var(--mute)', marginTop: '2px', lineHeight: 1.3, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {segment}
            </div>
          )}
          {eased && !isSkipped && <div style={{ marginTop: '2px', lineHeight: 1.3 }}><EasedMark /></div>}
        </div>

        {/* Right side */}
        {isSkipped ? (
          <span
            style={{
              fontFamily: 'var(--font-ui)',
              fontSize: '11px',
              fontWeight: 500,
              color: 'var(--mute)',
              flexShrink: 0,
            }}
          >
            Skipped
          </span>
        ) : (
          <div
            style={{
              flexShrink: 0,
              textAlign: 'right',
            }}
          >
            {rightValue && (
              <div
                style={{
                  fontFamily: 'var(--font-ui)',
                  fontSize: '17px',
                  fontWeight: 700,
                  color: 'var(--ink)',
                  fontVariantNumeric: 'tabular-nums',
                  letterSpacing: '-0.3px',
                  lineHeight: 1,
                }}
              >
                {rightValue}
              </div>
            )}
          </div>
        )}

        {/* Drag handle */}
        {showDragHandle && (
          <div
            style={{
              flexShrink: 0,
              color: 'var(--mute)',
              fontSize: '14px',
              paddingLeft: '4px',
              cursor: 'grab',
            }}
          >
            ⋮⋮
          </div>
        )}
      </div>
    </div>
  )
}
