'use client'
// LINK-PICKER-STAT-CARDS-01 + ICON-ACTION-ROUTE-01 (Design Board 2026-12-10) — a run shown by the three numbers a
// runner recognises it by: distance, time, pace. One card for the session screen's matched run and every row of
// the link picker, so the two cannot drift. Interactive only when `onSelect` is given: then it is a real button
// with aria-pressed (LINK-PICKER-LIST-SHAPE-01 made the picker row a button for exactly that reason).
import type { ReactNode } from 'react'
import { TAP_TARGET_MIN_PX } from '@/components/ui/tapTarget'
import { runStatParts } from '@/lib/ui/doneActuals'
import { MICRO_LABELS } from './microLabels'
import { asStandaloneLabel, type DistanceUnits } from '@/lib/format'

export default function RunStatCard({ title, when, km, secs, units, selected, onSelect, footer }: {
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
}) {
  const p = runStatParts(km, secs, units)
  const stats: Array<[string, string | null]> = [['Distance', p.distance], ['Time', p.time], ['Pace', p.pace]]
  const shown = stats.filter(([, v]) => v != null)
  const body = (
    <>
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
    border: `1px solid ${selected ? 'var(--moss-mid)' : onSelect ? 'var(--chrome-edge)' : 'var(--line)'}`,
    borderRadius: '12px', padding: '12px 14px', minHeight: TAP_TARGET_MIN_PX,
  }
  return onSelect
    ? <button type="button" data-run-card onClick={onSelect} aria-pressed={!!selected} style={{ ...surface, cursor: 'pointer' }}>{body}</button>
    : <div data-run-card style={surface}>{body}</div>
}
