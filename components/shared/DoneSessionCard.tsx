// TODAY-DONE-STATE-01 (Design Board 2026-12-23): the finished session on Today, run or strength, any past day.
// One card: what it was, what it measured, how it felt. See ui-patterns.md § 17a.
// TODAY-SKIPPED-TENSE-01: a skipped session wears the same card without the ground, the tick or the lift.
import type { ReactNode } from 'react'
import { Chevron } from './Chevron'
import { DoneTick } from './DoneTick'
import { Glyph } from './RowIcon'
import { MICRO_LABELS } from './microLabels'
import { SESSION_CARD_RAIL_PX } from './SessionCard'

export interface DoneStat { label: string; value: string; unit?: string }

const rule = { marginTop: 'var(--space-3)', paddingTop: 'var(--space-3)', borderTop: '1px solid var(--line)' } as const

export default function DoneSessionCard({ kicker, title, colour, strength = false, value, note, sub, stats = [], effort, eased, skipped = false, extra = false, reason, onOpen, children }: {
  /** "Done today", "Done Tuesday". */
  kicker: string
  title: string
  /** The session's hue, from `getSessionColor`. */
  colour: string
  strength?: boolean
  /** The headline number, right of the title. */
  value?: string | null
  /** Said when the number was not measured: "planned", or `DISTANCE_REPORTED_LABEL` for one the runner typed. */
  note?: string | null
  sub?: ReactNode
  /** Measured facts only; an unknown one is left out, never dashed. */
  stats?: DoneStat[]
  effort?: string | null
  eased?: ReactNode
  skipped?: boolean
  /** A run the plan did not ask for (REST-DAY-RUN-UNSEEN-01). No tick: a tick means a planned session was done. */
  extra?: boolean
  /** Why it was skipped, in the runner's own pick. Left out when they gave none. */
  reason?: string | null
  onOpen?: () => void
  /** Controls that act on the session (effort scale, heart-rate retry). Outside the card's own button. */
  children?: ReactNode
}) {
  return (
    <div data-done-card={skipped ? 'skipped' : extra ? 'extra' : 'done'} style={{
      display: 'flex', overflow: 'hidden', borderRadius: 'var(--radius-md)', fontFamily: 'var(--font-ui)',
      background: skipped ? 'transparent' : 'var(--card)',
      border: skipped ? '1px dashed var(--line-strong)' : '1px solid var(--line)',
      boxShadow: skipped ? 'none' : 'var(--shadow-card)',
    }}>
      <div aria-hidden="true" style={{ width: `${SESSION_CARD_RAIL_PX}px`, flexShrink: 0, background: colour, opacity: skipped ? 0.2 : 1 }} />
      <div style={{ flex: 1, minWidth: 0, padding: '14px 16px' }}>
        <button type="button" onClick={onOpen} disabled={!onOpen} style={{
          display: 'block', width: '100%', padding: 0, border: 'none', background: 'none', font: 'inherit',
          color: skipped ? 'var(--ink-2)' : 'var(--ink)', textAlign: 'left', cursor: onOpen ? 'pointer' : 'default',
        }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
            {!skipped && !extra && <DoneTick size={20} />}
            <span style={{ flex: 1, ...MICRO_LABELS.eyebrow, color: skipped || extra ? 'var(--mute)' : 'var(--moss-strong)' }}>{kicker}</span>
            {onOpen && <span style={{ display: 'flex', color: 'var(--mute)' }}><Chevron /></span>}
          </span>
          <span style={{ display: 'flex', alignItems: 'baseline', gap: 'var(--space-2)', marginTop: 'var(--space-3)' }}>
            {strength && <span style={{ alignSelf: 'center', display: 'flex', color: 'var(--mute)' }}><Glyph name="dumbbell" /></span>}
            <span style={{ flex: 1, minWidth: 0, fontSize: '20px', fontWeight: 700, letterSpacing: '-0.4px', lineHeight: 1.2 }}>{title}</span>
            {value && <span style={{ flexShrink: 0, fontSize: '20px', fontWeight: 800, letterSpacing: '-0.4px', fontVariantNumeric: 'tabular-nums' }}>{value}</span>}
          </span>
          {(sub || (note && value)) && (
            <span style={{ display: 'flex', justifyContent: 'space-between', gap: 'var(--space-2)', marginTop: '2px', fontSize: '12px', color: 'var(--mute)' }}>
              <span>{sub}</span>
              {note && value && <span style={{ whiteSpace: 'nowrap' }}>{note}</span>}
            </span>
          )}
          {eased && <span style={{ display: 'block', marginTop: '2px' }}>{eased}</span>}
          {stats.length > 0 && (
            <span style={{ display: 'flex', gap: 'var(--space-2)', ...rule }}>
              {stats.map(s => (
                <span key={s.label} style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ display: 'block', fontSize: '17px', fontWeight: 700, letterSpacing: '-0.3px', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                    {s.value}{s.unit && <span style={{ fontSize: '12px', fontWeight: 600, letterSpacing: 0, color: 'var(--mute)' }}>{s.unit}</span>}
                  </span>
                  <span style={{ display: 'block', fontSize: '12px', color: 'var(--mute)' }}>{s.label}</span>
                </span>
              ))}
            </span>
          )}
          {effort && (
            <span data-done-effort style={{ display: 'flex', justifyContent: 'space-between', gap: 'var(--space-2)', fontSize: '14px', ...rule }}>
              <span style={{ color: 'var(--mute)' }}>Effort</span>
              <span style={{ fontWeight: 600 }}>{effort}</span>
            </span>
          )}
          {reason && (
            <span data-skip-reason style={{ display: 'flex', justifyContent: 'space-between', gap: 'var(--space-2)', fontSize: '14px', ...rule }}>
              <span style={{ color: 'var(--mute)' }}>Reason</span>
              <span style={{ fontWeight: 600 }}>{reason}</span>
            </span>
          )}
        </button>
        {children}
      </div>
    </div>
  )
}
