'use client'

// CardSelect — the canonical single-choice radio card. A large tappable card
// with a label, optional sub-line, and a moss active state. Two layouts:
//   • 'row'  — full-width, sub stacked under the label (goal, terrain,
//              hard-session relationship). The old wizard-local OptionCard.
//   • 'tile' — grid cell, vertical, optional lock badge top-right (race
//              distance). The old bespoke distance tiles.
//
// Stateless: the caller owns selection and maps options into its own grid/stack
// container (same idiom as <Chip>). `locked` is VISUAL only — the caller decides
// what a tap does when locked (e.g. distance taps route to upgrade), so the
// primitive never swallows the handler.
//
// For a compact select from a set (injuries, benchmark type) use <Chip>. For a
// control that also carries validation state (blocked / warn), keep it bespoke —
// CardSelect deliberately stays a plain radio card.
//
// ui-patterns.md § Form Fields & Pickers → CardSelect.

import { StatusBadge } from './StatusBadge'
import { ChoiceMark } from './ChoiceMark'

export function CardSelect({
  label,
  sub,
  active,
  onClick,
  layout = 'row',
  locked,
  lockLabel,
  ariaLabel,
}: {
  label: string
  sub?: string
  active: boolean
  onClick: () => void
  /** 'row' (default) = full-width stacked; 'tile' = grid cell. */
  layout?: 'row' | 'tile'
  /** Visual-only: dims the card + shows lockLabel. Tap behaviour is the caller's. */
  locked?: boolean
  lockLabel?: string
  ariaLabel?: string
}) {
  const common = {
    borderRadius: 'var(--radius-lg)',
    border: `1.5px solid ${active ? 'var(--moss)' : 'var(--line)'}`,
    background: active ? 'var(--moss-soft)' : 'var(--card)',
    cursor: locked ? 'default' : 'pointer',
    transition: 'all 0.15s',
    opacity: locked ? (layout === 'tile' ? 0.55 : 0.5) : 1,
    textAlign: 'left' as const,
  }

  if (layout === 'tile') {
    return (
      <button
        onClick={onClick}
        aria-pressed={active}
        aria-label={ariaLabel}
        style={{
          ...common,
          width: '100%', padding: '18px 16px', minHeight: '72px',
          display: 'flex', flexDirection: 'column', gap: '4px', position: 'relative',
        }}
      >
        {/* CTA-STANDARD-01 — the title clears the ring (measured: "Marathon" ran into it on a 320 phone). The sub line
            sits below the ring and keeps the full width. */}
        <span style={{ fontFamily: 'var(--font-ui)', fontSize: '17px', fontWeight: active ? 700 : 500, color: active ? 'var(--moss-strong)' : 'var(--ink)', paddingRight: 'var(--space-5)' }}>{label}</span>
        {sub && <span style={{ fontFamily: 'var(--font-ui)', fontSize: '12px', color: 'var(--mute)' }}>{sub}</span>}
        {/* TIER-BADGE-01 — was a hand-rolled 9px/700/0.08em span. One of the two
            divergent copies `StatusBadge` was created to absorb. */}
        {locked && lockLabel ? (
          <StatusBadge label={lockLabel} tone="held" style={{ position: 'absolute', top: '8px', right: '10px' }} />
        ) : (
          // CTA-STANDARD-01 — a card choice reads as a choice before it is chosen. A locked tile shows its badge instead.
          <span style={{ position: 'absolute', top: '10px', right: '10px', lineHeight: 0 }}><ChoiceMark selected={active} /></span>
        )}
      </button>
    )
  }

  return (
    <button
      onClick={onClick}
      aria-pressed={active}
      aria-label={ariaLabel}
      style={{
        ...common,
        width: '100%', padding: '18px 20px',
        display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start',
      }}
    >
      <div>
        <div style={{ fontFamily: 'var(--font-ui)', fontSize: '16px', fontWeight: active ? 700 : 500, color: active ? 'var(--moss-strong)' : 'var(--ink)', marginBottom: sub ? '4px' : 0 }}>
          {label}
        </div>
        {sub && (
          <div style={{ fontFamily: 'var(--font-ui)', fontSize: '13px', color: 'var(--mute)', lineHeight: 1.45 }}>
            {sub}
          </div>
        )}
      </div>
      {/* 🔴 THE TWIN, ELEVEN LINES OF PROPS FROM THE ONE I FIXED FIRST. `CardSelect` has
          TWO layouts and each rolled its own lock label; I converted `tile` and the gate
          caught `row` on its first run. Recorded class: the remedy applied to one twin. */}
      {lockLabel
        ? <StatusBadge label={lockLabel} tone="held" style={{ marginTop: '2px', flexShrink: 0 }} />
        // CTA-STANDARD-01 — the choice mark (a locked row shows its badge instead, as the tile does).
        : <span style={{ marginLeft: 'var(--space-3)', lineHeight: 0, alignSelf: 'center' }}><ChoiceMark selected={active} /></span>}
    </button>
  )
}
