// STRENGTH-SESSION-V2-01 — how much of the page's foot the floating nav pill owns. The scroll container pads by this, and
// a pinned bar paints its ground down over it, so the two must be one number.
//
// ⚠️ A sticky offset resolves against the scroller's PADDING box, so a bar inside it pins at `bottom: 0`. Adding the nav
// height again counts it twice: measured on the founder's phone 2026-12-23, the bar floated 111pt above the nav.

/** Before the nav's first measure. */
const NAV_FALLBACK_PX = 88
const NAV_GAP_PX = 16

export function navReservePx(navHeight: number | null): number {
  return (navHeight ?? NAV_FALLBACK_PX) + NAV_GAP_PX
}
