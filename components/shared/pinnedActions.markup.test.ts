// RUN-ACTIONBAR-GROUND-01 — a pinned action bar rests on the nav, and nothing shows beneath it. Three screens had it wrong
// in three ways: no ground (run), the nav counted twice (Adjust your plan), room kept for a nav that is not there (guided).
import { describe, it, expect } from 'vitest'
import React from 'react'
import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import PinnedActions from './PinnedActions'
import { NavHeightProvider } from './Sheet'
import { navReservePx } from '@/lib/ui/navReserve'
import { stripComments } from '@/lib/engine/planner/__enginePopulation'
process.env.NEXT_PUBLIC_SUPABASE_URL ??= 'http://localhost'
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= 'test'
;(globalThis as { React?: unknown }).React = React

const code = (p: string) => stripComments(readFileSync(p, 'utf8'))
const dash = code('app/dashboard/DashboardClient.tsx')
const sessionScreen = dash.slice(dash.indexOf('export function SessionScreen({'), dash.indexOf('\nfunction PostRunScreen({'))

describe('PinnedActions', () => {
  it('🔴 pins at the reserved foot, and its ground is exactly the reserve', () => {
    const html = renderToStaticMarkup(React.createElement(NavHeightProvider, { value: 82, children: React.createElement(PinnedActions, null, 'x') }))
    expect(html).toMatch(/position:sticky;bottom:0;margin-top:auto/)
    expect(html).toMatch(new RegExp(`data-under-bar="true" style="position:absolute;top:100%;left:0;right:0;height:${navReservePx(82)}px;background:var\\(--bg\\)`))
  })

  it('🔴 no other screen hand-rolls a bar pinned to the bottom', () => {
    // The two exceptions have no nav under them: a sheet, and the guided session.
    const ALLOWED = ['components/dashboard/StrengthGuidedSession.tsx', 'components/shared/PinnedActions.tsx', 'components/training/RaceResultSheet.tsx']
    const files = execSync('git ls-files -co --exclude-standard "app/*.tsx" "components/*.tsx"', { encoding: 'utf8' }).split('\n').filter(f => f && !f.includes('.test.'))
    expect(files.length).toBeGreaterThan(100)
    const found = files.filter(f => (code(f).replace(/\$\{[^}]*\}/g, '').match(/\{[^{}]*position:\s*'sticky'[^{}]*\}/g) ?? []).some(o => /\bbottom:/.test(o)))
    expect(found.sort()).toEqual(ALLOWED)
  })

  it('🔴 every screen that uses it is as tall as the screen above the reserve', () => {
    expect(sessionScreen).toMatch(/minHeight: pageMinHeight[^}]*flexDirection: 'column'/)
    for (const f of ['components/dashboard/StrengthSessionScreen.tsx', 'components/shared/ModifyPlanSheet.tsx']) {
      expect(code(f), f).toMatch(/const pageMinHeight = usePinnedPageMinHeight\(\)/)
      expect(code(f), f).toMatch(/minHeight: pageMinHeight[^}]*flexDirection: 'column'/)
    }
  })

  it('🔴 the guided session, which hides the nav, reserves nothing for it', () => {
    expect(dash).toContain("if (screen === 'strength-guided') return null")
    expect(dash).toContain("paddingBottom={screen === 'strength-guided' ? 0 : navReservePx(bottomNavH)}")
    expect(code('components/dashboard/StrengthGuidedSession.tsx')).toMatch(/data-guided style=\{\{ minHeight: '100dvh'/)
  })
})

describe('the run session', () => {
  it('🔴 its actions land in the screen root, after the card that clips', () => {
    const slot = sessionScreen.indexOf('data-session-actions')
    expect(slot).toBeGreaterThan(sessionScreen.indexOf('<SessionPopupInner'))
    expect(sessionScreen.slice(slot - 60)).toMatch(/^[\s\S]*<div ref=\{setActionsSlot\} data-session-actions style=\{\{ display: 'contents' \}\} \/>\s*<\/div>\s*\)\s*\}\s*$/)
    expect(sessionScreen).toContain('actionsSlot={actionsSlot}')
    expect(code('components/dashboard/SessionPopupInner.tsx')).toContain('actionsSlot ? createPortal(node, actionsSlot) : node')
  })

  const render = async (over: Record<string, unknown>) => {
    const { default: S } = await import('@/components/dashboard/SessionPopupInner')
    return renderToStaticMarkup(React.createElement(S as never, {
      session: { key: 'mon', day: 'Mon', date: '24 Aug', type: 'easy', title: 'Easy run', label: 'Easy run', detail: '', rawDate: '2026-08-24', distance_km: 8, ...over },
      weekN: 2, aiNotes: false, preloadedRuns: [], onClose: () => {}, preferredUnits: 'km' } as never))
  }
  const bar = (html: string) => { const i = html.indexOf('data-pinned-actions'); return i < 0 ? null : html.slice(i) }

  it('🔴 to do: one button in the bar, Skip once and above it', async () => {
    for (const [type, label] of [['easy', 'Log this run'], ['cross-train', 'Mark as done']]) {
      const html = await render({ type })
      expect(bar(html), type).toContain(label)
      expect(bar(html), type).not.toContain('Skip')
      expect(html.split('Skip this session').length - 1, type).toBe(1)
    }
  })
  it('🔴 logged: the strip, with no second line over it; skipped: Update log; neither offers Skip', async () => {
    const logged = await render({ completion: { status: 'complete', rpe: 4 } })
    expect(bar(logged)).toMatch(/data-action-strip[\s\S]*Update log/)
    expect(bar(logged)).toMatch(/role="group" style="display:flex;border-top:none/)
    const skipped = await render({ completion: { status: 'skipped' } })
    expect(bar(skipped)).toContain('Update log')
    for (const h of [logged, skipped]) expect(h).not.toContain('Skip this session')
  })
  it('🔴 not yet loggable: a line, and no bar to hold it', async () => {
    const html = await render({ isFuture: true })
    expect(html).toContain('Available to log on 24 Aug')
    expect(bar(html)).toBeNull()
  })
})
