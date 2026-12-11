'use client'

// WIZARD-ANSWERS-READBACK-01 (Design Board 2026-12-07, ruling B + C) — on the plan preview,
// one closed row: "Built from your answers". Opened, every answer grouped (the race, you now,
// your week), value first, each row a button back to that one question. Closed by default:
// a runner who trusts the plan never pays for it (the board rejected a confirm STEP because
// every runner would have had to pass through it).
//
// ⚠️ NOT `ActionRow`. ActionRow is title + subtitle + a RIGHT chevron, which reads as "go
// somewhere". This row opens in place, so the shared `Chevron` turns down when open and the
// button carries `aria-expanded`. The rows inside are ActionRow-shaped but value-first, which
// ActionRow's title-first layout cannot express (ui-patterns.md § Answers readback).

import { useState } from 'react'
import { Chevron } from './Chevron'
import { TAP_TARGET_MIN_PX } from '@/components/ui/tapTarget'
import { MICRO_LABELS } from './microLabels'
import { READBACK_SKIPPED, type ReadbackGroup } from '@/lib/ui/wizardReadback'

export const READBACK_TITLE = 'Built from your answers'

export interface AnswersReadbackProps<S extends string> {
  groups: ReadbackGroup<S>[]
  /** The closed line, e.g. "Half · 20 km a week · 4 days". " · tap to check" is appended here. */
  summary: string
  /** Open that one question. The wizard returns to this preview after it. */
  onEdit: (step: S) => void
  /** Test seam: render opened. */
  initiallyOpen?: boolean
}

export default function AnswersReadback<S extends string>({ groups, summary, onEdit, initiallyOpen = false }: AnswersReadbackProps<S>) {
  const [open, setOpen] = useState(initiallyOpen)
  if (groups.length === 0) return null
  return (
    <div style={{ background: 'var(--card)', border: '1px solid var(--line)', borderRadius: 'var(--radius-md)' }}>
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        aria-expanded={open}
        style={{
          width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          padding: '14px 16px', background: 'none', border: 'none', cursor: 'pointer', textAlign: 'left',
          minHeight: TAP_TARGET_MIN_PX,
        }}
      >
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontFamily: 'var(--font-ui)', fontSize: '14px', fontWeight: 600, color: 'var(--ink)', lineHeight: 1.4 }}>
            {READBACK_TITLE}
          </div>
          {!open && (
            <div style={{ fontFamily: 'var(--font-ui)', fontSize: '12px', color: 'var(--mute)', lineHeight: 1.5 }}>
              {summary} · tap to check
            </div>
          )}
        </div>
        <div style={{
          color: 'var(--mute)', marginLeft: 'var(--space-3)', display: 'flex',
          transform: open ? 'rotate(90deg)' : 'none', transition: 'transform 0.18s ease',
        }}>
          <Chevron />
        </div>
      </button>

      {open && <ReadbackRows groups={groups} onEdit={onEdit} />}
    </div>
  )
}

/** The opened rows. Stateless and hook-free on purpose, so a test can call it and fire each
 *  row's onClick for real (the suite runs in node, with no DOM). */
export function ReadbackRows<S extends string>({ groups, onEdit }: { groups: ReadbackGroup<S>[]; onEdit: (step: S) => void }) {
  return <>{groups.map(g => (
        <div key={g.key} style={{ borderTop: '1px solid var(--line)', padding: '12px 0 4px' }}>
          <div style={{ fontFamily: 'var(--font-ui)', ...MICRO_LABELS.eyebrow, color: 'var(--mute)', padding: '0 16px', marginBottom: '4px' }}>
            {g.title}
          </div>
          {g.rows.map(r => (
            <button
              key={r.step}
              type="button"
              data-readback-step={r.step}
              onClick={() => onEdit(r.step)}
              aria-label={`${r.label}: ${r.value ?? READBACK_SKIPPED}.${r.adjustNote ? ` ${r.adjustNote}` : ''} Change`}
              style={{
                width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                padding: '8px 16px', background: 'none', border: 'none', cursor: 'pointer', textAlign: 'left',
                minHeight: TAP_TARGET_MIN_PX,
              }}
            >
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{
                  fontFamily: 'var(--font-ui)', fontSize: '14px', fontWeight: r.value === null ? 400 : 600,
                  color: r.value === null ? 'var(--mute)' : 'var(--ink)', lineHeight: 1.4,
                }}>
                  {r.value ?? (r.skipNote ? `${READBACK_SKIPPED}, ${r.skipNote}` : READBACK_SKIPPED)}
                </div>
                <div style={{ fontFamily: 'var(--font-ui)', fontSize: '12px', color: 'var(--mute)', lineHeight: 1.5 }}>
                  {r.label}
                </div>
                {/* §135 — what the plan changed because of this answer, from the planner's stamp.
                    --ink-2, not --mute: it is a fact about their plan, not a caption. */}
                {r.adjustNote && (
                  <div data-readback-adjust style={{ fontFamily: 'var(--font-ui)', fontSize: '12px', color: 'var(--ink-2)', lineHeight: 1.5, marginTop: '2px' }}>
                    {r.adjustNote}
                  </div>
                )}
              </div>
              <div style={{ color: 'var(--mute)', marginLeft: 'var(--space-3)' }}><Chevron /></div>
            </button>
          ))}
        </div>
      ))}</>
}
