import { describe, it, expect } from 'vitest'
import { Z_LAYERS } from './zLayers'

// SHEET-PRESENT-01 — the whole point of the module is one property: a secondary
// sheet is above the bottom nav, by construction. If someone re-lowers the sheet
// layer (the exact defect this replaced), this fails before it ships.
describe('Z_LAYERS stacking order', () => {
  it('puts every secondary sheet above the bottom nav', () => {
    expect(Z_LAYERS.sheet).toBeGreaterThan(Z_LAYERS.nav)
  })

  it('puts the onboarding coach-mark above sheets and the nav', () => {
    expect(Z_LAYERS.guide).toBeGreaterThan(Z_LAYERS.sheet)
    expect(Z_LAYERS.guide).toBeGreaterThan(Z_LAYERS.nav)
  })

  it('keeps the nav above in-flow content', () => {
    expect(Z_LAYERS.nav).toBeGreaterThan(Z_LAYERS.content)
  })

  it('is a strictly increasing ladder (no two layers collide)', () => {
    const order: (keyof typeof Z_LAYERS)[] = ['content', 'screenHeader', 'nav', 'sheet', 'guide']
    for (let i = 1; i < order.length; i++) {
      expect(Z_LAYERS[order[i]]).toBeGreaterThan(Z_LAYERS[order[i - 1]])
    }

    // 🔴 THE LIST ABOVE WAS HAND-WRITTEN, AND A HAND-WRITTEN POPULATION IS THE
    // failure class this repo recorded five times in one day: the check is
    // correct, bounded, falsifiable — and pointed at a set that cannot contain
    // the defect. `screenHeader` was added to `Z_LAYERS` on 2026-09-26 and the
    // ladder would have stayed green while never looking at it.
    //
    // So the list must be the WHOLE enum, and a new layer fails the build until
    // someone says where in the order it belongs.
    expect(new Set(order), 'a new Z_LAYER must be placed in the ladder above')
      .toEqual(new Set(Object.keys(Z_LAYERS) as (keyof typeof Z_LAYERS)[]))
  })
})

// STICKY-BAR-ZINDEX-01 (2026-12-10) — a sticky bar with no z-index paints UNDER any later-positioned content that
// scrolls beneath it. `SessionSteps` rows are `position: relative; zIndex: 1`, so on the session screen the step
// rows slid OVER the action bar (found rendering the bar in a browser; live since 2026-09-04). Every sticky element
// a runner reaches declares its layer. Preview and probe pages under app/ are not runner surfaces.
import { readFileSync } from 'node:fs'
import { execSync } from 'node:child_process'
describe('every sticky element declares a z-layer', () => {
  it('🔴 no position: sticky without a zIndex in the same style object', () => {
    const files = execSync("git ls-files 'components/**/*.tsx' 'app/**/*.tsx'", { encoding: 'utf8' }).split('\n')
      .filter(f => f && !f.includes('.test.') && !/^app\/[^/]*-(preview|probe)\//.test(f))
    expect(files.length).toBeGreaterThan(100)
    // Exempt BY NAME, with the reason. ModifyPlanSheet: Design Board SAVE-PATTERN-01 rules it takes no z-index of its
    // own, and nothing it renders sets one (DayGridSelector, SegmentedControl, TextField, StrengthDoor, ActionRow,
    // Button: 0 zIndex, 2026-12-10), so nothing can paint over its bar. A child that gains one reopens this.
    const EXEMPT = new Set(['components/shared/ModifyPlanSheet.tsx'])
    const offenders: string[] = []
    for (const f of files.filter(x => !EXEMPT.has(x))) {
      const src = readFileSync(f, 'utf8')
      for (const m of Array.from(src.matchAll(/position: 'sticky'/g))) {
        const open = src.lastIndexOf('{', m.index!)
        const close = src.indexOf('}', m.index!)
        if (!/zIndex/.test(src.slice(open, close))) offenders.push(`${f}:${src.slice(0, m.index!).split('\n').length}`)
      }
    }
    expect(offenders).toEqual([])
  })
})
