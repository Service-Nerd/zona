// SESSION-SCREEN-CHROME-01 (Design Board 2026-12-12) — what the open session's pinned action bar may hold.
//
// The bar is chrome: it never scrolls. Measured at 375x812, the matched state put a run card, a confirm and
// the action strip in it (241 pt), and with the header and tab bar 48% of the screen never scrolled. So the
// bar holds CONTROLS, never a card: anything that describes a run is content, and sits in the body under the
// zone card. ⚠️ A one-row limit was ruled first and withdrawn at build: the unrun bar the same ruling keeps is
// two rows (Log this run over Skip, 132 pt). Checked by `lib/ui/sessionChrome.test.ts`.
export const PINNED_BAR_FORBIDDEN = ['RunStatCard', 'SessionCompleteCard', 'RunFeedbackCard'] as const
