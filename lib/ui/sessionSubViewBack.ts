// CTA-STANDARD-01 (Design Board 2026-12-14) — where the session screen's header back goes.
//
// The link picker used to carry its own bottom "Back" because the header back LEFT the session, so from the picker
// it skipped the session the runner had come from. The header now asks this first: from a sub-view the runner opened
// FROM the session (the link picker, the skip confirmation) it steps back to the session. Everywhere else it leaves.
// ⚠️ That includes `reflect`, which is reached both after a save and, with nothing saved, from "Mark done without a
// run" / "Mark as done": the header leaves from there too, as it did before this change.

export type SessionView = 'detail' | 'complete' | 'skip' | 'success' | 'reflect' | 'skip-reflect'

/** Every view, decided. A Record, so adding a view to `SessionView` fails to compile until its back is decided. */
export const SUB_VIEW_BACK: Record<SessionView, 'detail' | null> = {
  detail: null,
  complete: 'detail',
  skip: 'detail',
  success: null,
  reflect: null,
  'skip-reflect': null,
}

/** The view the header back returns to, or null when the header should leave the session. */
export function subViewBackTarget(view: SessionView): 'detail' | null {
  return SUB_VIEW_BACK[view]
}
