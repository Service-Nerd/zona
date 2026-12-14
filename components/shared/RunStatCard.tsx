'use client'
// LINK-PICKER-STAT-CARDS-01 + ICON-ACTION-ROUTE-01 (Design Board 2026-12-10) — a run shown by the three numbers a
// runner recognises it by: distance, time, pace. One card for the session screen's matched run and every row of
// the link picker, so the two cannot drift. Interactive only when `onSelect` is given: then it is a real button
// with aria-pressed (LINK-PICKER-LIST-SHAPE-01 made the picker row a button for exactly that reason).
import type { ReactNode } from 'react'
import { TAP_TARGET_MIN_PX } from '@/components/ui/tapTarget'
import { runStatParts, unlinkedRunKicker, UNLINKED_RUN_EDGE } from '@/lib/ui/doneActuals'
import { ChoiceMark } from './ChoiceMark'
import { MICRO_LABELS } from './microLabels'
import { asStandaloneLabel, type DistanceUnits } from '@/lib/format'

export default function RunStatCard({ title, when, km, secs, units, selected, onSelect, footer, unlinked = false, timeOfDay }: {
  /** The runner's own title, or null. Never a generic "Run": ACTIVITY-NAME-WRITER-01, the row leads with what the
   *  runner DID, so with no title the date takes the title's slot. */
  title: string | null | undefined
  when?: string | null
  km: number | null | undefined
  secs: number | null | undefined
  units: DistanceUnits
  selected?: boolean
  onSelect?: () => void
  footer?: ReactNode
  /** CTA-STANDARD-01 — a recorded run not linked to this session yet: Today's unlinked look (dashed edge + the
   *  "Not linked yet" kicker, TODAY-UNLINKED-RUN-CARD-01), so the same object looks the same on both screens. */
  unlinked?: boolean
  /** The run's time of day for the kicker ("07:12"); how a runner recognises their own run. */
  timeOfDay?: string | null
}) {
  const p = runStatParts(km, secs, units)
  const stats: Array<[string, string | null]> = [['Distance', p.distance], ['Time', p.time], ['Pace', p.pace]]
  const shown = stats.filter(([, v]) => v != null)
  const body = (
    <>
      {unlinked && <div data-unlinked-kicker style={{ ...MICRO_LABELS.eyebrow, color: 'var(--mute)', marginBottom: 'var(--space-1)' }}>{unlinkedRunKicker(timeOfDay)}</div>}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 'var(--space-2)', marginBottom: shown.length ? '8px' : 0 }}>
        <span style={{ fontSize: '14px', fontWeight: 600, color: 'var(--ink)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{title || asStandaloneLabel(when)}</span>
        {title && when && <span style={{ fontSize: '12px', color: 'var(--mute)', flexShrink: 0 }}>{when}</span>}
      </div>
      {shown.length > 0 && (
        <div style={{ display: 'flex' }}>
          {shown.map(([label, v], i) => (
            <div key={label} style={{ flex: 1, minWidth: 0, ...(i > 0 ? { borderLeft: '1px solid var(--line)', paddingLeft: '12px' } : {}) }}>
              <div style={{ fontSize: '20px', fontWeight: 700, letterSpacing: '-0.02em', color: 'var(--ink)', fontVariantNumeric: 'tabular-nums', lineHeight: 1.1 }}>{v}</div>
              <div style={{ ...MICRO_LABELS.dataLabel, color: 'var(--mute)', marginTop: '2px' }}>{label}</div>
            </div>
          ))}
        </div>
      )}
      {footer}
    </>
  )
  const surface = {
    width: '100%', textAlign: 'left' as const, font: 'inherit', fontFamily: 'var(--font-ui)',
    background: selected ? 'var(--moss-soft)' : 'var(--card)',
    // Dashed = recorded, not attached yet; it turns solid moss when picked, which is the link happening.
    border: selected ? '1px solid var(--moss-mid)'
      : unlinked ? UNLINKED_RUN_EDGE
      : `1px solid ${onSelect ? 'var(--chrome-edge)' : 'var(--line)'}`,
    borderRadius: '12px', padding: '12px 14px', minHeight: TAP_TARGET_MIN_PX,
  }
  return onSelect
    // A pickable card carries the choice mark (CTA-STANDARD-01): it reads as a choice before it is chosen.
    ? <button type="button" data-run-card onClick={onSelect} aria-pressed={!!selected} style={{ ...surface, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 'var(--space-3)' }}>
        <div style={{ flex: 1, minWidth: 0 }}>{body}</div>
        <ChoiceMark selected={!!selected} />
      </button>
    : <div data-run-card style={surface}>{body}</div>
}
