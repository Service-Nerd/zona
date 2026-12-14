// CTA-STANDARD-01 (Design Board 2026-12-14) — the mark that says "this card is a CHOICE".
//
// Before: a card you could pick and a secondary button wore the same surface (`--card` + a 1px edge), so on the
// link picker a runner could not tell a run from "Back". The cue goes on the CHOICE, never by stripping the
// action's surface (GHOST-AFFORDANCE-01). An empty ring until picked; filled `--moss-strong` with a tick after.
// Existing tokens only (Silvanto). Decorative: the card itself carries `aria-pressed`, so this is aria-hidden.
//
// One owner for both card choices (`CardSelect`, `RunStatCard`), so the two cannot drift. Chips and segmented
// controls do not take it: their shape already says "pick one" (Collins, cards only).

export const CHOICE_MARK_PX = 22

export function ChoiceMark({ selected }: { selected: boolean }) {
  return (
    <span
      data-choice-mark={selected ? 'on' : 'off'}
      aria-hidden="true"
      style={{
        width: CHOICE_MARK_PX, height: CHOICE_MARK_PX, flexShrink: 0, borderRadius: '50%', boxSizing: 'border-box',
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        border: selected ? 'none' : '2px solid var(--chrome-edge)',
        background: selected ? 'var(--moss-strong)' : 'transparent',
      }}
    >
      {selected && (
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
          <path d="M2.5 6.2 5 8.6 9.5 3.6" stroke="var(--card)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      )}
    </span>
  )
}
