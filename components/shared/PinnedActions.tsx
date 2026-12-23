'use client'
// RUN-ACTIONBAR-GROUND-01 — the single owner of a screen's pinned action bar: the run session, the strength session and
// Adjust your plan. It sits on the nav at `bottom: 0` (the scroller already reserves the nav; adding it again floated two
// of the three), and its ground covers that reserve so no content shows beneath it.
//
// The parent must be the screen's root, with `minHeight: usePinnedPageMinHeight()` in a flex column: a sticky bar cannot
// leave its parent, a card's `overflow: clip` cuts the ground off, and `marginTop: auto` rests it at the foot of a page
// shorter than the screen.
import React from 'react'
import { useNavHeight } from './Sheet'
import { navReservePx } from '@/lib/ui/navReserve'
import { Z_LAYERS } from '@/lib/ui/zLayers'

/** In dvh: the wrapper PullToRefresh puts around every screen has no height for a percentage to resolve against. */
export function usePinnedPageMinHeight(): string {
  return `calc(100dvh - ${navReservePx(useNavHeight())}px)`
}

export interface PinnedActionsProps {
  children: React.ReactNode
  /** The page's own side padding, so the buttons line up with what is above them. */
  gutter?: string
}

export default function PinnedActions({ children, gutter = '16px' }: PinnedActionsProps) {
  const reserve = navReservePx(useNavHeight())
  return (
    <div data-pinned-actions style={{
      position: 'sticky', bottom: 0, marginTop: 'auto', zIndex: Z_LAYERS.screenHeader,
      padding: `12px ${gutter} 0`, background: 'var(--bg)', borderTop: '1px solid var(--line)',
    }}>
      <span aria-hidden data-under-bar style={{ position: 'absolute', top: '100%', left: 0, right: 0, height: `${reserve}px`, background: 'var(--bg)' }} />
      {children}
    </div>
  )
}
