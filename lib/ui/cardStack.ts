// PLAN-REVEAL-ORIENTATION-01 (Design Board 2026-12-15) — the one spacing owner for the plan reveal and Orientation.
//
// Measured before it: card gaps of 3, 16, 20 and 24px on the reveal, because each card carried its own margin and
// two blocks met with no margin at all (the readback and First up, ~3px apart). One container owns the gap now.
export const CARD_STACK_GAP = 'var(--space-4)'   // 16px between cards
export const SECTION_GAP = 'var(--space-5)'      // 24px before a new section
export const CARD_RADIUS = 'var(--radius-lg)'
