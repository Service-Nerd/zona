'use client'
// ICON-ACTION-ROUTE-01 (Design Board 2026-12-10) — route 3 of ICON-RULE-01: a strip of two to four labelled
// actions on a detail surface, glyph ABOVE label. RowIcon family, 16px, --ink-2, untinted; the label is always
// present, so the glyph is never the only name. ui-patterns.md § Icons, route 3.
//
// It renders what it is given and nothing else: which actions exist and what each one DOES is decided by the
// caller's action list (`lib/ui/sessionActions.ts` for the session screen), which is where the wiring is tested.
import { Glyph, ACTION_STRIP_MAX, ACTION_STRIP_MIN, type GlyphName } from './RowIcon'
import { TAP_TARGET_MIN_PX } from '@/components/ui/tapTarget'

export interface StripAction {
  key: string
  label: string
  glyph: GlyphName
  onClick: () => void
  disabled?: boolean
}

/** `divider`: the line above the strip. Off in a pinned bar, whose own edge is that line. */
export default function ActionStrip({ actions, status, divider = true }: { actions: StripAction[]; status?: string | null; divider?: boolean }) {
  if (actions.length < ACTION_STRIP_MIN || actions.length > ACTION_STRIP_MAX) {
    throw new Error(`ActionStrip holds ${ACTION_STRIP_MIN}–${ACTION_STRIP_MAX} actions, got ${actions.length} (ICON-ACTION-ROUTE-01)`)
  }
  return (
    <div data-action-strip>
      <div role="group" style={{ display: 'flex', borderTop: divider ? '1px solid var(--line)' : 'none', paddingTop: divider ? 'var(--space-1)' : 0 }}>
        {actions.map((a, i) => (
          <button
            key={a.key}
            type="button"
            data-action={a.key}
            onClick={a.onClick}
            disabled={a.disabled}
            style={{
              flex: 1, minHeight: TAP_TARGET_MIN_PX + 8,
              display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '5px',
              background: 'transparent', border: 'none',
              borderLeft: i === 0 ? 'none' : '1px solid var(--line)',
              color: 'var(--ink-2)', cursor: a.disabled ? 'default' : 'pointer', opacity: a.disabled ? 0.5 : 1,
              fontFamily: 'var(--font-ui)', fontSize: '11px', fontWeight: 600, padding: '8px 4px 4px',
            }}
          >
            <Glyph name={a.glyph} />
            <span>{a.label}</span>
          </button>
        ))}
      </div>
      <div aria-live="polite" style={{ minHeight: status ? undefined : 0, textAlign: 'center', fontFamily: 'var(--font-ui)', fontSize: '11px', color: 'var(--mute)', marginTop: status ? 'var(--space-1)' : 0 }}>
        {status ?? ''}
      </div>
    </div>
  )
}
