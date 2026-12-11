import { describe, it, expect } from 'vitest'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import AnswersReadback, { READBACK_TITLE, ReadbackRows } from '@/components/shared/AnswersReadback'
import { getStepSequence } from '@/app/dashboard/GeneratePlanScreen'
import {
  readbackGroups, readbackSummary, READBACK_NO_ROW, READBACK_STEP_GROUP, READBACK_SKIP_NOTE,
} from '@/lib/ui/wizardReadback'

// WIZARD-ANSWERS-READBACK-01 (Design Board 2026-12-07) — the check the ruling named: every step in
// the runner's sequence has a row that targets ITSELF, at free and at paid. A readback that quietly
// drops a question is the defect it exists to prevent.
;(globalThis as { React?: unknown }).React = React

const WIZ = readFileSync(join(__dirname, '..', '..', 'app', 'dashboard', 'GeneratePlanScreen.tsx'), 'utf8')

const SEQUENCES = ([false, true] as const).flatMap(paid =>
  (['finish', 'time_target'] as const).flatMap(goal =>
    ([false, true] as const).map(strength => ({
      name: `${paid ? 'paid' : 'free'} · ${goal} · strength ${strength ? 'offered' : 'not offered'}`,
      seq: getStepSequence(paid, goal, strength),
    }))))

const render = (seq: readonly string[]) => renderToStaticMarkup(React.createElement(AnswersReadback<string>, {
  groups: readbackGroups(seq, {}), summary: 'Half', onEdit: () => {}, initiallyOpen: true,
}))

describe('WIZARD-ANSWERS-READBACK-01 — every question reads back, and each row opens its own question', () => {
  for (const { name, seq } of SEQUENCES) {
    it(`${name}: one row per answered step, nothing more`, () => {
      const answered = seq.filter(s => !(READBACK_NO_ROW as readonly string[]).includes(s))
      const rows = readbackGroups(seq, {}).flatMap(g => g.rows.map(r => r.step))
      expect([...rows].sort()).toEqual([...answered].sort())
      const html = render(seq)
      const targeted = Array.from(html.matchAll(/data-readback-step="([^"]+)"/g), m => m[1])
      expect([...targeted].sort()).toEqual([...answered].sort())
    })
  }

  it('the rows that DO NOT read back are exactly the teaching screens', () => {
    const interstitial = Array.from(WIZ.matchAll(/^\s*'([a-z-]+)':\s*\{[^\n]*interstitial: true/gm), m => m[1])
    expect(interstitial.length).toBeGreaterThan(0)
    expect([...READBACK_NO_ROW].sort()).toEqual(interstitial.sort())
  })

  it('a step with no group throws rather than vanishing', () => {
    expect(() => readbackGroups(['distance', 'brand-new-step'], {})).toThrow(/brand-new-step/)
  })

  it('the wizard supplies a value for every grouped step (a missing key would read as Skipped)', () => {
    const at = WIZ.indexOf('function answerValues(')
    const body = WIZ.slice(at, WIZ.indexOf('\n  }\n', at))
    expect(at).toBeGreaterThan(-1)
    for (const step of Object.keys(READBACK_STEP_GROUP)) expect(body, step).toContain(`'${step}':`)
  })

  it('a row opens its OWN step: every row clicked, the step it hands over checked', () => {
    // Behavioural, not a source match (a source assertion passes on a comment). ReadbackRows is
    // hook-free, so it is called directly and each row's onClick fired.
    const seq = getStepSequence(true, 'time_target', true)
    const got: string[] = []
    const tree = ReadbackRows<string>({ groups: readbackGroups(seq, {}), onEdit: s => got.push(s) })
    const clicked: string[] = []
    const walk = (n: unknown): void => {
      if (Array.isArray(n)) { n.forEach(walk); return }
      if (!n || typeof n !== 'object') return
      const props = (n as { props?: Record<string, unknown> }).props
      if (!props) return
      const step = props['data-readback-step']
      if (typeof step === 'string') {
        const before = got.length
        ;(props.onClick as () => void)()
        expect(got.length, step).toBe(before + 1)
        expect(got[got.length - 1], step).toBe(step)
        clicked.push(step)
      }
      walk(props.children)
    }
    walk(tree)
    const answered = seq.filter(s => !(READBACK_NO_ROW as readonly string[]).includes(s))
    expect(clicked.sort()).toEqual([...answered].sort())
  })

  it('the preview hands rows to beginEdit, which snapshots every answer the draft holds', () => {
    expect(WIZ).toMatch(/onEdit=\{beginEdit\}/)
    const at = WIZ.indexOf('function beginEdit(')
    const body = WIZ.slice(at, WIZ.indexOf('\n  }\n', at))
    const saveAt = WIZ.indexOf('sessionStorage.setItem(WIZARD_KEY, JSON.stringify({')
    const saved = WIZ.slice(saveAt, WIZ.indexOf('}))', saveAt))
      .replace(/^[^{]*\{/, '').split(/[,\s]+/).filter(w => /^[a-zA-Z]+$/.test(w))
    // appStep is navigation, restingHR is not asked by any wizard step.
    const answers = saved.filter(w => w !== 'appStep' && w !== 'restingHR')
    expect(answers.length).toBeGreaterThan(20)
    for (const name of answers) expect(body, name).toMatch(new RegExp(`\\bsnap\\.${name}\\b`))
  })

  it('closed by default: title and summary, no rows', () => {
    const html = renderToStaticMarkup(React.createElement(AnswersReadback<string>, {
      groups: readbackGroups(getStepSequence(false, 'finish'), {}), summary: 'Half · 20 km a week · 4 days', onEdit: () => {},
    }))
    expect(html).toContain(READBACK_TITLE)
    expect(html).toContain('Half · 20 km a week · 4 days · tap to check')
    expect(html).toContain('aria-expanded="false"')
    expect(html).not.toContain('data-readback-step')
  })

  it('a skipped benchmark says what it costs; a skipped step with no words says Skipped alone', () => {
    const html = render(getStepSequence(false, 'finish'))
    expect(html).toContain(`Skipped, ${READBACK_SKIP_NOTE['benchmark']}`)
    expect(html).toMatch(/>Skipped</)
  })
})

// §135 (WIZARD-ADJUSTED-FOR-YOU-01, Design Board 2026-12-11) — the "because of you" line sits on the
// answer row it comes from, and the closed line names it. Both come from the planner's STAMP, never
// from the answer: a runner who answered "Hip" gets no line, because no rule stamped one.
describe('WIZARD-ADJUSTED-FOR-YOU-01 — an adjustment reads back on its own answer', () => {
  const seq = getStepSequence(false, 'finish', false)
  const rows = (notes: Record<string, string>) => renderToStaticMarkup(React.createElement(ReadbackRows<string>, {
    groups: readbackGroups(seq, { injuries: 'Knee' }, notes), onEdit: () => {},
  }))

  it('a stamped line renders under its own row and nowhere else', () => {
    const html = rows({ injuries: 'No hill sessions, for your knee.' })
    expect(html.match(/data-readback-adjust/g)?.length).toBe(1)
    const row = html.slice(html.indexOf('data-readback-step="injuries"'))
    expect(row.slice(0, row.indexOf('</button>'))).toContain('No hill sessions, for your knee.')
  })

  it('no stamp, no line, whatever the answer says', () => {
    expect(rows({})).not.toContain('data-readback-adjust')
  })

  it('the closed line carries the clause only when there is one', () => {
    expect(readbackSummary('Half · 4 days', 'adjusted for your knee')).toBe('Half · 4 days · adjusted for your knee')
    expect(readbackSummary('Half · 4 days', null)).toBe('Half · 4 days')
  })

  it('the wizard reads both from the plan\'s stamp, not from its own answers', () => {
    expect(WIZ).toMatch(/answerValues\(\),\s*adjustmentLinesByStep\(plan\.meta\?\.adjustments\)\)\}/)
    expect(WIZ).toMatch(/readbackSummary\(answerSummary\(\), adjustmentSummaryClause\(plan\.meta\?\.adjustments\)\)/)
  })
})
