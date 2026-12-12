'use client'

import { useEffect, useRef, useState, type RefObject } from 'react'

/**
 * SESSION-LARGE-TITLE-COLLAPSE-01 (Design Board 2026-12-12) — the iOS large-title threshold.
 *
 * A screen with a large title under its pinned row (`ui-patterns.md` § SESSION-SCREEN-V2-01) must not
 * show the compact title, or turn the row solid, while the large one is still on screen. Both used to
 * flip at `scrollTop > 0`: measured at 375x812, the compact title was at full opacity while the large
 * title sat entirely below the row. They switch together once the large title's BOTTOM has passed
 * under the row's bottom. Pure, so the boundary is unit-tested.
 */
export function largeTitleCollapsed(titleBottom: number, rowBottom: number): boolean {
  return titleBottom <= rowBottom
}

/**
 * `useScrolledContainer` — has the scroller behind this element moved off its top?
 *
 * The single owner of "pinned chrome reveals its edge". Consumed by
 * `ScreenHeader` (tab roots) and by the two pushed-screen headers, which are a
 * different FAMILY (back arrow + title in a row, `BACK-HEADER-OWNER-01`) but the
 * same BEHAVIOUR. Writing the behaviour twice for two families is how this
 * codebase got two `ScreenHeader`s.
 *
 * 🔴 WHY THE WALK CHECKS `scrollHeight > clientHeight`, AND IT IS THE WHOLE
 * POINT OF THIS FILE.
 *
 * The first version took the nearest ancestor with `overflow-y: auto | scroll`.
 * That is what the CSS spec uses for `position: sticky`, so it looks correct —
 * and it is wrong here, because **this app has four elements that declare
 * `overflow-y: auto` and can never scroll**: `min-height: 100%` with no height,
 * inside the real scroller. They are scrollports that never move.
 *
 * That is the same defect this hook was written to fix. `SessionScreen`'s header
 * carried `position: sticky; top: 0` and **pinned to one of those boxes, so it
 * was never sticky at all** — measured in a browser, it sat at -800px after an
 * 800px scroll. The founder reported the header missing on the screen he had
 * asked for it on.
 *
 * ⚠️ AND MY OWN FIRST CUT HAD THE BUG. `ScreenHeader` shipped with the
 * spec-shaped walk and worked on Plan and Coach **by luck** — neither has the
 * inert wrapper. `MeScreen` does. A probe that cannot reach the failing state is
 * the recurring shape of my mistakes in this repo, and my browser check used a
 * container that really scrolled.
 *
 * So: a real scroller is one that **overflows**, not one that merely says it
 * might. Measured at subscribe time and re-measured on resize, because content
 * arriving async can turn a non-scroller into one.
 */
export function useScrolledContainer(enabled: boolean, opts?: { until?: RefObject<HTMLElement | null> }) {
  const until = opts?.until
  const ref = useRef<HTMLDivElement>(null)
  const [scrolled, setScrolled] = useState(false)
  // SESSION-LARGE-TITLE-COLLAPSE-01 — with `until`, a second answer: has the large title passed under the row?
  // The row's GROUND still follows `scrolled` (content entering it), because code review found that a see-through
  // row over a scrolling eyebrow and title draws them under the back arrow. Only the compact TITLE waits.
  const [collapsed, setCollapsed] = useState(false)

  useEffect(() => {
    if (!enabled) return
    const el = ref.current
    if (!el) return

    let scroller: HTMLElement | Window = window
    let detach: (() => void) | undefined

    const findScroller = (): HTMLElement | Window => {
      let node: HTMLElement | null = el.parentElement
      while (node) {
        const oy = getComputedStyle(node).overflowY
        // BOTH conditions. Declaring `auto` is not scrolling.
        if ((oy === 'auto' || oy === 'scroll') && node.scrollHeight > node.clientHeight) return node
        node = node.parentElement
      }
      return window
    }

    const read = () => {
      const title = until?.current
      if (title) setCollapsed(largeTitleCollapsed(title.getBoundingClientRect().bottom, el.getBoundingClientRect().bottom))
      setScrolled((scroller === window ? window.scrollY : (scroller as HTMLElement).scrollTop) > 0)
    }

    const attach = () => {
      detach?.()
      scroller = findScroller()
      read()
      scroller.addEventListener('scroll', read, { passive: true })
      detach = () => scroller.removeEventListener('scroll', read)
    }

    attach()
    // Content can arrive after mount (an AI analysis, a lazy card) and turn a
    // short screen into a scrolling one. Re-resolve rather than latch at mount.
    const ro = new ResizeObserver(attach)
    if (el.parentElement) ro.observe(el.parentElement)

    return () => { detach?.(); ro.disconnect() }
  }, [enabled, until])

  return { ref, scrolled, collapsed }
}
