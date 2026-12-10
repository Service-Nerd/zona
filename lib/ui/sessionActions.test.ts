import { describe, it, expect, vi } from 'vitest'
import React from 'react'
import { renderToStaticMarkup as html } from 'react-dom/server'
import { sessionActions, type SessionActionHandlers } from './sessionActions'
import ActionStrip from '@/components/shared/ActionStrip'
import { ACTION_STRIP_MAX, GLYPH_NAMES } from '@/components/shared/RowIcon'

function spies(): SessionActionHandlers & Record<string, ReturnType<typeof vi.fn>> {
  return { pickRun: vi.fn(), enterManually: vi.fn(), skip: vi.fn(), updateLog: vi.fn(), addEffort: vi.fn(), share: vi.fn() } as never
}
const WIRING: Record<string, keyof SessionActionHandlers> = {
  different: 'pickRun', manual: 'enterManually', skip: 'skip', update: 'updateLog', add: 'addEffort', share: 'share',
}

describe('ICON-ACTION-ROUTE-01 — every icon does what its label says', () => {
  const states = [
    { kind: 'matched' as const },
    { kind: 'logged' as const, isRun: true, canShare: true },
    { kind: 'logged' as const, isRun: true, canShare: false },
    { kind: 'logged' as const, isRun: false, canShare: true },
  ]
  for (const st of states) {
    it(`${JSON.stringify(st)}: each action calls its own handler and no other`, () => {
      for (const a of sessionActions(st, spies())) {
        const h = spies()
        sessionActions(st, h).find(x => x.key === a.key)!.onClick()
        for (const [name, fn] of Object.entries(h)) {
          expect(fn, `${a.key} → ${name}`).toHaveBeenCalledTimes(name === WIRING[a.key] ? 1 : 0)
        }
      }
    })
  }
  it('the matched state offers a different run, manual entry and skip', () => {
    expect(sessionActions({ kind: 'matched' }, spies()).map(a => a.label)).toEqual(['Different run', 'Enter manually', 'Skip'])
  })
  it('ADD-EFFORT-LABEL-01: the logged row says it adds a run, never "effort" beside "How did it feel?"', () => {
    const labels = sessionActions({ kind: 'logged', isRun: true, canShare: true }, spies()).map(a => a.label)
    expect(labels).toEqual(['Update log', 'Add a run', 'Share'])
    expect(labels.join(' ')).not.toMatch(/effort/i)
  })
  it('a strength session cannot add a run effort', () => {
    expect(sessionActions({ kind: 'logged', isRun: false, canShare: true }, spies()).map(a => a.key)).toEqual(['update', 'share'])
  })
  it('every state fits the strip and uses a glyph from the one set', () => {
    for (const st of states) {
      const acts = sessionActions(st, spies())
      expect(acts.length).toBeGreaterThanOrEqual(2)
      expect(acts.length).toBeLessThanOrEqual(ACTION_STRIP_MAX)
      for (const a of acts) expect(GLYPH_NAMES).toContain(a.glyph)
    }
  })
})

describe('ActionStrip — route 3 rules', () => {
  const act = (k: string) => ({ key: k, label: `Do ${k}`, glyph: 'plus' as const, onClick: () => {} })
  it('renders a real button per action with its label beside the glyph', () => {
    const out = html(React.createElement(ActionStrip, { actions: [act('a'), act('b'), act('c')] }))
    expect((out.match(/<button/g) ?? []).length).toBe(3)
    for (const k of ['a', 'b', 'c']) expect(out).toContain(`Do ${k}`)
    expect((out.match(/<svg/g) ?? []).length).toBe(3)
  })
  it('🔴 refuses a fifth action and a lone one', () => {
    expect(() => html(React.createElement(ActionStrip, { actions: ['a', 'b', 'c', 'd', 'e'].map(act) }))).toThrow(/2–4/)
    expect(() => html(React.createElement(ActionStrip, { actions: [act('a')] }))).toThrow(/2–4/)
  })
  it('the glyph is untinted: no colour other than the strip\'s --ink-2', () => {
    const out = html(React.createElement(ActionStrip, { actions: [act('a'), act('b')] }))
    const colours = Array.from(out.matchAll(/color:([^;"]+)/g)).map(m => m[1].trim())
    expect(new Set(colours.filter(c => !c.includes('--mute')))).toEqual(new Set(['var(--ink-2)']))
  })
})
