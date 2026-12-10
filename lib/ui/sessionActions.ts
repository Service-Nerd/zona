// ICON-ACTION-ROUTE-01 — which secondary actions the session screen offers in each state, and what each one DOES.
// Pure, so the test can prove every icon is wired to a real handler rather than only that it renders.
// The handlers are the session screen's own (picker, manual entry, skip, update, add effort, share): nothing new
// is invented here, the strip only replaces the underlined words that called them.
export type ActionGlyph = 'link' | 'edit' | 'blocked' | 'adjust' | 'plus' | 'share'

export interface SessionAction { key: string; label: string; glyph: ActionGlyph; onClick: () => void }

export interface SessionActionHandlers {
  /** Open the run picker to choose a different run. */
  pickRun: () => void
  /** Open manual entry. */
  enterManually: () => void
  /** Go to the skip step. */
  skip: () => void
  /** Re-open the log for a completed session. */
  updateLog: () => void
  /** Add a second effort to a logged run (DS-07). */
  addEffort: () => void
  /** Share the session-complete card image. */
  share: () => void
}

export type SessionActionState =
  | { kind: 'matched' }                                  // a run is matched, not yet logged
  | { kind: 'logged'; isRun: boolean; canShare: boolean } // complete

export function sessionActions(state: SessionActionState, h: SessionActionHandlers): SessionAction[] {
  if (state.kind === 'matched') {
    return [
      { key: 'different', label: 'Different run',  glyph: 'link',    onClick: h.pickRun },
      { key: 'manual',    label: 'Enter manually', glyph: 'edit',    onClick: h.enterManually },
      { key: 'skip',      label: 'Skip',           glyph: 'blocked', onClick: h.skip },
    ]
  }
  const out: SessionAction[] = [{ key: 'update', label: 'Update log', glyph: 'adjust', onClick: h.updateLog }]
  // ADD-EFFORT-LABEL-01 (2026-12-10): "Add effort" read as a rating beside "How did it feel?", but this adds a
  // second run to the session (manual entry, accumulating). The label says what it does; the founder delegated the
  // words, chosen on the brand's own rule that the runner ran ("run", not "session").
  if (state.isRun) out.push({ key: 'add', label: 'Add a run', glyph: 'plus', onClick: h.addEffort })
  if (state.canShare) out.push({ key: 'share', label: 'Share', glyph: 'share', onClick: h.share })
  return out
}
