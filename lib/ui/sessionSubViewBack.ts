// CTA-STANDARD-01 (Design Board 2026-12-14) — where the session screen's header back goes.
//
// The link picker used to carry its own bottom "Back" because the header back LEFT the session, so from the picker
// it skipped the session the runner had come from. The header now asks this first: from a sub-view that the runner
// opened FROM the session (the link picker, the skip confirmation) it steps back to the session; everywhere else
// (the session itself, the reflect and success views that follow a save) the header leaves as before.

export type SessionView = 'detail' | 'complete' | 'skip' | 'success' | 'reflect' | 'skip-reflect'

/** The view the header back returns to, or null when the header should leave the session. */
export function subViewBackTarget(view: SessionView): 'detail' | null {
  return view === 'complete' || view === 'skip' ? 'detail' : null
}
