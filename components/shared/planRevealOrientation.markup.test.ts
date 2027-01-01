import { describe, it, expect } from 'vitest'
import React from 'react'
import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import PlanScaleCard from './PlanScaleCard'
import StagedRaceBlockCard from './StagedRaceBlockCard'
import { CARD_STACK_GAP, SECTION_GAP } from '@/lib/ui/cardStack'

// PLAN-REVEAL-ORIENTATION-01 (Design Board 2026-12-15, SHIP WITH AMENDMENT). The two post-generation screens say each
// fact once, in one card anatomy, with one owner for the gap between cards. Measured before it, on the founder's
// device: the 35 → 64 km build stated three times, two different totals (765 and "about 760"), the confidence score,
// the difficulty note and Kit's intro as three separate cards, ~3px between the readback and First up, and on
// Orientation the voice anchor twice, the race twice and the first session in a third format.

const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\{\/\*[\s\S]*?\*\/\}/g, '').replace(/^\s*\/\/.*$/gm, '')
const WIZ = strip(readFileSync('app/dashboard/GeneratePlanScreen.tsx', 'utf8'))
const ORIENT = strip(readFileSync('components/dashboard/OrientationScreen.tsx', 'utf8'))

/** The reveal's body, bounded: from the stack's opener to the save footer, so nothing else in the file can satisfy it. */
const REVEAL = (() => {
  const a = WIZ.indexOf('<div data-reveal-stack')
  const b = WIZ.indexOf("borderTop: '1px solid var(--line)', padding: '12px 20px calc(12px + env(safe-area-inset-bottom))'", a)
  return a > 0 && b > a ? WIZ.slice(a, b) : ''
})()
const count = (s: string, needle: string) => s.split(needle).length - 1
const at = (needle: string) => REVEAL.indexOf(needle)

describe('the reveal: one stack, each fact once', () => {
  it('found the region it checks', () => {
    expect(REVEAL.length).toBeGreaterThan(500)
  })

  it('one owner spaces the cards: the stack gap and the section gap are the named constants', () => {
    expect(REVEAL).toContain('gap: CARD_STACK_GAP')
    expect(REVEAL).toContain('marginTop: SECTION_GAP')
    expect([CARD_STACK_GAP, SECTION_GAP]).toEqual(['var(--space-4)', 'var(--space-5)'])
  })

  it('the order the board ruled: The plan → First up → How hard this is → the answers → phases', () => {
    const order = ['eyebrow="The plan"', '<FirstRunCard', '<HowHardCard', '<AnswersReadback', 'Plan shape'].map(at)
    expect(order.every(i => i > 0), `missing: ${order}`).toBe(true)
    expect([...order].sort((x, y) => x - y)).toEqual(order)
  })

  it('the arc and the total sentence sit INSIDE the plan card, and the total is said once', () => {
    const card = REVEAL.slice(at('<PlanHeroMetrics'), at('</PlanHeroMetrics>'))
    expect(card).toContain('<PlanArc')
    expect(card).toContain('variant="line"')
    expect(count(REVEAL, '<PlanScaleCard')).toBe(1)
    expect(count(REVEAL, '<PlanArc')).toBe(1)
  })

  it('HERO-WALKRUN-TOTAL-01 holds inside the merged card: no total line unless every week states a distance', () => {
    expect(WIZ).toContain('const totalIsHonest = weeksWithoutStatedDistance(plan) === 0')
    expect(WIZ).toMatch(/const showTotalLine = !staged && !!scale\?\.hardestRun && totalIsHonest/)
    expect(REVEAL).toContain('{showTotalLine && scale && <PlanScaleCard {...scale} variant="line" />}')
  })

  it('the score, the difficulty note and Kit\'s intro render only inside How hard this is', () => {
    expect(count(REVEAL, '<ConfidenceBadge')).toBe(0)
    expect(count(REVEAL, '<DifficultyBody')).toBe(0)
    expect(count(REVEAL, 'meta.coach_intro')).toBe(2)   // the presence test and the one render, both in HowHardCard's props
    const how = WIZ.slice(WIZ.indexOf('function HowHardCard('), WIZ.indexOf('// ADR-020 Option A — foundation-block construction'))
    expect(how).toContain('<ConfidenceBadge')
    expect(how).toContain('<DifficultyBody')
    expect(how).toContain('risks={coachIntro ? undefined : risks}')   // the risks restated the intro line for line
    expect(how).toMatch(/<AIMark size=\{11\} \/>[\s\S]*\{coachIntro\}/)   // model output carries provenance
  })

  it('the race date leads the subtitle', () => {
    expect(WIZ).toMatch(/raceDateStr \? `\$\{raceDateStr\} · ` : ''\}starts/)   // a null date never renders as "null"
  })
})

describe('the shared pieces the reveal composes', () => {
  it('PlanScaleCard line: the total once, no card chrome, no second longest-run line', () => {
    const html = renderToStaticMarkup(React.createElement(PlanScaleCard, {
      totalDistance: '760km', raceDistance: '42.2km', hardestRun: '28km', hardestMonth: 'March', variant: 'line',
    }))
    expect(html).toContain('760km')
    expect(html).not.toMatch(/longest|28km|border|box-shadow/i)
  })

  it('PlanScaleCard card (onboarding-preview) is unchanged: it still names the longest run', () => {
    const html = renderToStaticMarkup(React.createElement(PlanScaleCard, {
      totalDistance: '760km', raceDistance: '42.2km', hardestRun: '28km', hardestMonth: 'March',
    }))
    expect(html).toContain('The longest single run is 28km')
  })

  it('StagedRaceBlockCard carries no margin inside the stack, and keeps its own on the Plan screen', () => {
    const inStack = renderToStaticMarkup(React.createElement(StagedRaceBlockCard, { title: 't', line: 'l', inStack: true }))
    const plan = renderToStaticMarkup(React.createElement(StagedRaceBlockCard, { title: 't', line: 'l' }))
    expect(inStack).toContain('margin-bottom:0')
    expect(plan).toContain('margin-bottom:var(--space-3)')
  })
})

describe('Orientation: each fact once', () => {
  it('the voice anchor is said once, from BRAND, never typed', () => {
    expect(count(ORIENT, 'BRAND.voiceAnchor')).toBe(1)
    expect(ORIENT).not.toMatch(/>\s*Hold the zone\s*</)
  })

  it('no Goal race card and no First session card: the race is in the subtitle with its countdown', () => {
    expect(ORIENT).not.toMatch(/>\s*Goal race\s*</)
    expect(ORIENT).not.toMatch(/>\s*First session\s*</)
    const line = ORIENT.slice(ORIENT.indexOf('const raceLine'), ORIENT.indexOf('const greeting'))
    expect(line).toContain('raceName')
    expect(line).toContain("formatRaceCountdown(daysToRace, { suffix: 'to go' })")
    expect(ORIENT.slice(ORIENT.indexOf('data-orientation-sub'), ORIENT.indexOf('One session at a time.'))).toContain('raceLine')
    expect(ORIENT).not.toContain("|| 'your race'")   // no placeholder name in a sentence
  })

  it('"That\'s the whole job" is said once (the callout), not also in the zone subtitle', () => {
    expect(count(ORIENT, 'That&apos;s the whole job')).toBe(0)
    expect(count(ORIENT, 'The whole job')).toBe(1)
  })

  it('zone descriptions wrap rather than cut off', () => {
    const desc = ORIENT.slice(ORIENT.lastIndexOf('<div style', ORIENT.indexOf('data-zone-desc')), ORIENT.indexOf('data-zone-desc'))
    expect(desc).toContain('color: \'var(--mute)\'')
    expect(desc).not.toMatch(/nowrap|ellipsis/)
  })
})
