// CTA-STANDARD-01 (Design Board 2026-12-14) — a card you can PICK reads as a choice before it is picked.
//
// Founder, on a device: on the link picker the runs, "Enter it manually", Back and "Just mark it done" looked the
// same, because a card choice and a secondary button wore one surface. The ruling puts the cue on the choice: an
// empty ring until picked, filled moss with a tick after, on both card choices (`CardSelect`, `RunStatCard`). And a
// recorded run not linked yet wears Today's unlinked look (dashed edge + "Not linked yet"), so the same object looks
// the same on both screens (option C, founder 2026-12-14).
//
// Rendered, not read from source: a source assertion passes on a comment.
import { describe, it, expect } from 'vitest'
import React from 'react'
import { renderToStaticMarkup as html } from 'react-dom/server'
import { CardSelect } from './CardSelect'
import RunStatCard from './RunStatCard'
import { UNLINKED_RUN_KICKER } from '@/lib/ui/doneActuals'

const run = (p: Partial<React.ComponentProps<typeof RunStatCard>> = {}) =>
  html(React.createElement(RunStatCard, { title: null, when: 'Thu 11 Dec', km: 5.6, secs: 2489, units: 'km', ...p }))
const card = (p: Partial<React.ComponentProps<typeof CardSelect>> = {}) =>
  html(React.createElement(CardSelect, { label: 'Finish', active: false, onClick: () => {}, ...p }))

describe('CTA-STANDARD-01 — card choices carry the choice mark', () => {
  it('🔴 a pickable run shows an EMPTY ring before it is picked, a filled one after', () => {
    expect(run({ onSelect: () => {} })).toContain('data-choice-mark="off"')
    expect(run({ onSelect: () => {}, selected: true })).toContain('data-choice-mark="on"')
  })

  it('a run that is not a choice (the matched run on the session screen) carries no ring', () => {
    expect(run()).not.toContain('data-choice-mark')
  })

  it('🔴 CardSelect shows the ring in both layouts, empty then filled', () => {
    expect(card()).toContain('data-choice-mark="off"')
    expect(card({ active: true })).toContain('data-choice-mark="on"')
    expect(card({ layout: 'tile' })).toContain('data-choice-mark="off"')
  })

  it('a locked card shows its badge INSTEAD of the ring, so the two never collide', () => {
    expect(card({ layout: 'tile', locked: true, lockLabel: 'Paid' })).not.toContain('data-choice-mark')
    expect(card({ lockLabel: 'Paid' })).not.toContain('data-choice-mark')
  })

  it('the ring is decoration: the card carries the state (aria-pressed), the ring is aria-hidden', () => {
    const h = run({ onSelect: () => {}, selected: true })
    expect(h).toContain('aria-pressed="true"')
    expect(h).toMatch(/data-choice-mark="on" aria-hidden="true"/)
  })
})

describe('CTA-STANDARD-01 — an unlinked run looks the same on Today and in the picker', () => {
  it('🔴 dashed edge and the "Not linked yet" kicker, with the time of day', () => {
    const h = run({ unlinked: true, timeOfDay: '07:12', onSelect: () => {} })
    expect(h).toContain('1.5px dashed var(--line-strong)')
    expect(h).toContain(`${UNLINKED_RUN_KICKER} · 07:12`)
  })

  it('turns SOLID moss when picked: the link happening', () => {
    const h = run({ unlinked: true, timeOfDay: '07:12', onSelect: () => {}, selected: true })
    expect(h).not.toContain('dashed')
    expect(h).toContain('1px solid var(--moss-mid)')
  })

  it('a linked run (not unlinked) keeps the plain edge and no kicker', () => {
    const h = run({ onSelect: () => {} })
    expect(h).not.toContain('dashed')
    expect(h).not.toContain(UNLINKED_RUN_KICKER)
  })
})
