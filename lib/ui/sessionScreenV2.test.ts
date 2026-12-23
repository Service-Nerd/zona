// SESSION-SCREEN-V2-01 + SESSION-ACTIONBAR-PIN-01 (Design Board 2026-12-10, LINK-ENTRY-JOURNEY-01).
// Source checks, bounded to SessionScreen's own text: vitest runs in `node` here, with no DOM to measure.
// The browser measurement is in the build-log entry (action bar bottom 985 -> 737 in an 812 frame).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it, expect } from 'vitest'

const src = readFileSync(join(process.cwd(), 'app/dashboard/DashboardClient.tsx'), 'utf8')
const region = (start: string, end: string) => {
  const a = src.indexOf(start); const b = src.indexOf(end, a + 1)
  if (a < 0 || b < 0) throw new Error(`region not found: ${start}`)
  return src.slice(a, b)
}
const screen = region('export function SessionScreen({', '\nfunction PostRunScreen({')
const header = readFileSync(join(process.cwd(), 'components/shared/SessionHeader.tsx'), 'utf8')
const strength = readFileSync(join(process.cwd(), 'components/dashboard/StrengthSessionScreen.tsx'), 'utf8')
const wash = header.slice(header.indexOf('export function SessionHeaderWash('), header.indexOf('export interface SessionHeaderProps'))
const popup = readFileSync(join(process.cwd(), 'components/dashboard/SessionPopupInner.tsx'), 'utf8')
const css = readFileSync(join(process.cwd(), 'app/globals.css'), 'utf8')

describe('SESSION-ACTIONBAR-PIN-01: the session action bar can pin', () => {
  it('the card that holds SessionPopupInner clips without becoming a scroll container', () => {
    // A sticky bar pins to its nearest overflow ancestor; `hidden` on this card made that a box that never
    // scrolls. Bounded to the card's own style object: the compact title's text truncation elsewhere in
    // SessionScreen legitimately uses `hidden` and is not an ancestor of the bar.
    const a = screen.indexOf("boxShadow: 'var(--shadow-card)'")
    expect(a).toBeGreaterThan(-1)
    const card = screen.slice(a, screen.indexOf('}}>', a))
    expect(card).toMatch(/borderLeft: `3px solid \$\{color\}`/)
    expect(card).not.toMatch(/overflow:\s*'hidden'/)
    expect(card).toMatch(/overflow:\s*'clip'/)
    // and the card really does hold the body with the sticky bar
    expect(screen.indexOf('<SessionPopupInner', a)).toBeGreaterThan(a)
  })
})

describe('SESSION-SCREEN-V2-01: the large header over the session colour', () => {
  it('renders the wash and the large title in the documented title role', () => {
    expect(header).toContain('<SessionHeaderWash color={color} mark={mark} />')
    expect(header).toMatch(/className="screen-header__title"/)
    expect(header).toContain('pinned-chrome--over-wash')
  })
  it('🔴 a run and a strength session share the one header, on a root that isolates the wash', () => {
    for (const s of [screen, strength]) {
      expect(s).toContain('<SessionHeader\n')
      expect(s).toMatch(/isolation: 'isolate'/)
      expect(s).not.toContain('pinned-chrome')
    }
    expect(strength).toContain('mark="dumbbell"')
    expect(screen).not.toContain('mark=')
  })
  it('the wash and mark read their strength from tokens, never a literal', () => {
    expect(wash.length).toBeGreaterThan(400)
    expect(wash).toContain('var(--session-wash-pct)')
    expect(wash).toContain('var(--session-mark-opacity)')
    expect(wash).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
    expect(css).toMatch(/--session-wash-pct:\s*\d+%/)
    expect(css).toMatch(/--session-mark-opacity:\s*0?\.\d+/)
  })
  it('text on the wash is never --mute (fails 4.5:1 at any tint)', () => {
    const hero = header.slice(header.indexOf('<div data-session-hero'))
    expect(hero).toContain('var(--ink-2)')
    expect(hero).not.toContain('var(--mute)')
  })
})

describe('SESSION-SCREEN-V2-02: distance, pace and the toggle live in the zone card', () => {
  it('the zone card holds the meta row with the per-session toggle, outside the zone button', () => {
    const a = popup.indexOf('<div data-zone-card'); const b = popup.indexOf('{/* ── VOICE LINE', a)
    expect(a).toBeGreaterThan(-1)
    const card = popup.slice(a, b)
    expect(card).toContain('data-session-meta')
    expect(card).toContain('<SegmentedControl')
    // a button cannot contain a control: the meta row must come after the zone button closes
    expect(card.indexOf('data-session-meta')).toBeGreaterThan(card.indexOf('</button>'))
  })
  it('the two-tile grid renders only where no zone card carries the metrics', () => {
    expect(popup).toMatch(/\{!zoneCardCarriesMetrics && \(\s*<div style=\{\{ display: 'grid'/)
  })
})
