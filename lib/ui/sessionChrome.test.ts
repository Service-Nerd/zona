// SESSION-SCREEN-CHROME-01 (Design Board 2026-12-12): four rulings on the open session screen.
// Source arms are bounded to the region they rule on; the header threshold is tested as a pure predicate.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { PINNED_BAR_FORBIDDEN } from './sessionChrome'
import { largeTitleCollapsed } from './useScrolledContainer'
import { asStandaloneLabel } from '@/lib/format'
import { stripComments } from '@/lib/engine/planner/__enginePopulation'

const read = (rel: string) => stripComments(readFileSync(join(process.cwd(), rel), 'utf8'))
const popup = read('components/dashboard/SessionPopupInner.tsx')
const dash = read('app/dashboard/DashboardClient.tsx')
// The run's and the strength session's one header (STRENGTH-SESSION-V2-01).
const header = read('components/shared/SessionHeader.tsx')

function between(src: string, start: string, end: string): string {
  const a = src.indexOf(start)
  expect(a, `marker not found: ${start}`).toBeGreaterThan(-1)
  const b = src.indexOf(end, a)
  expect(b, `end marker not found: ${end}`).toBeGreaterThan(a)
  return src.slice(a, b)
}

describe('SESSION-MATCH-BLOCK-PLACEMENT-01: the pinned bar holds controls, never a card', () => {
  const bar = between(popup, 'function sessionActionsBar()', "padding: '14px 18px 16px 18px'")
  it.each(PINNED_BAR_FORBIDDEN.map(n => [n]))('%s is not rendered inside the pinned bar', name => {
    expect(bar).not.toMatch(new RegExp(`<${name}\\b`))
  })
  it('the bar is not rendered while the match block is', () => {
    expect(popup).toMatch(/\{!showMatchBlock && placeActions\(sessionActionsBar\(\)\)\}/)
  })
  it('the match block renders in the body, after the zone card and before the voice line', () => {
    const zone = popup.indexOf('data-zone-card')
    const slot = popup.indexOf('{matchBlock}')
    const voice = popup.indexOf('getSessionVoiceLine(session.type)')
    expect(zone).toBeGreaterThan(-1)
    expect(slot).toBeGreaterThan(zone)
    expect(voice).toBeGreaterThan(slot)
  })
  it('the match block carries the run card (the content that left the bar)', () => {
    expect(between(popup, 'const matchBlock =', '})() : null')).toMatch(/<RunStatCard\b/)
  })
})

describe('UP-NEXT-AFTER-LOG-01: Up next only on a logged session', () => {
  it('the render condition is the logged state, with no tier clause', () => {
    const cond = between(dash, '{nextSession &&', '(\n')
    expect(cond).toMatch(/\{nextSession && isComplete && $/)
    expect(cond).not.toMatch(/hasPaidAccess/)
  })
})

describe('SESSION-LARGE-TITLE-COLLAPSE-01: the compact title waits for the large one; the ground follows scroll', () => {
  it('collapses only once the large title bottom is at or above the row bottom', () => {
    expect(largeTitleCollapsed(72, 71)).toBe(false)
    expect(largeTitleCollapsed(71, 71)).toBe(true)
    expect(largeTitleCollapsed(40, 71)).toBe(true)
  })
  it('the session screen waits for its large title before showing the compact one', () => {
    expect(header).toMatch(/collapsed: titleCollapsed \} = useScrolledContainer\(true, \{ until: heroTitleRef \}\)/)
    expect(header).toMatch(/<h1 ref=\{heroTitleRef\} className="screen-header__title"/)
    expect(header).toMatch(/aria-hidden=\{!titleCollapsed\}[\s\S]{0,80}opacity: titleCollapsed \? 1 : 0/)
  })
  it('the row ground still follows scroll, so content never passes under a see-through row', () => {
    expect(header).toMatch(/pinned-chrome--over-wash\$\{pinScrolled \? ' pinned-chrome--scrolled' : ''\}/)
  })
})

describe('RUN-CARD-WHEN-CASE-01: a date in the title slot is sentence case', () => {
  it('capitalises the first character only', () => {
    expect(asStandaloneLabel('this evening')).toBe('This evening')
    expect(asStandaloneLabel('2 days ago')).toBe('2 days ago')
    expect(asStandaloneLabel(null)).toBeNull()
  })
  it('RunStatCard uses it where the date stands in for the title', () => {
    expect(read('components/shared/RunStatCard.tsx')).toMatch(/\{title \|\| asStandaloneLabel\(when\)\}/)
  })
})
