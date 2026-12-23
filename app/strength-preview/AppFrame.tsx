'use client'
// Dev-only, shared by the preview pages.
import { useRef } from 'react'
import PullToRefresh from '@/components/shared/PullToRefresh'
import { NavHeightProvider } from '@/components/shared/Sheet'
import { navReservePx } from '@/lib/ui/navReserve'
import { Z_LAYERS } from '@/lib/ui/zLayers'

/** The app's REAL scroller and a stand-in nav, as DashboardClient builds them: a pinned bar cannot be judged on a bare page
 *  (STRENGTH-SESSION-V2-01: the bar floated 111pt in the app and looked right here). */
const NAV_PX = 82
export default function AppFrame({ children, nav = true }: { children: React.ReactNode; nav?: boolean }) {
  const scrollRef = useRef<HTMLDivElement>(null!)
  return (
    <NavHeightProvider value={nav ? NAV_PX : null}>
      <div style={{ position: 'fixed', inset: 0, display: 'flex', flexDirection: 'column', background: 'var(--bg)', zIndex: 10 }}>
        <PullToRefresh scrollRef={scrollRef} onRefresh={async () => {}} paddingBottom={nav ? navReservePx(NAV_PX) : 0} disabled>{children}</PullToRefresh>
        {nav && <div data-app-nav style={{ position: 'absolute', zIndex: Z_LAYERS.nav, left: 17, right: 17, bottom: 22, height: 60, borderRadius: '30px', background: 'var(--card)', border: '1px solid var(--line-strong)' }} />}
      </div>
    </NavHeightProvider>
  )
}
