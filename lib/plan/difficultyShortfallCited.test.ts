// VOLUME-SHORTFALL-NOTE-SILENT-01 (Design Board 2026-12-11, amended the same day): the difficulty
// card says "the shortfall note says which part", and the card lives on the plan PREVIEW, where no
// rationale note renders. So the card shows the cited note itself, whatever the 3-note cap would do.
// Measured with the cohort grid every 7th input: 1,616 of 5,678 plans carry the sentence; 0 cite a
// note the plan does not have.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { planRationaleNotes, citedShortfallNotes } from '@/lib/plan/planRationale'
import { DIFFICULTY_SHORTFALL_NOTE, DIFFICULTY_SHORTFALL_LEAD } from '@/lib/plan/difficultyNotes'
import type { Plan } from '@/types/plan'

const PEAK = 'This plan peaks at 40km a week, below the 70km you run now. The lever is an extra running day.'
// Three tiles that outrank `Your peak`, then the peak note: the shape of the five plans where the cap cut it.
const base = {
  short_opening_block_note: 'An early recovery week.',
  fitness_signal_note: 'Built at your level.',
  hard_pref_note: 'Hard sessions as asked.',
  peak_shortfall_note: PEAK,
} as unknown as Plan['meta']
const cite = (m: object) => ({ ...m, difficulty_note: DIFFICULTY_SHORTFALL_NOTE }) as unknown as Plan['meta']

describe('citedShortfallNotes — the notes the card points at, before any cap', () => {
  it('returns the cited note even where the Plan screen cap cuts it', () => {
    expect(planRationaleNotes(cite(base)).map(n => n.label)).not.toContain('Your peak')
    expect(citedShortfallNotes(cite(base))).toEqual([PEAK])
  })
  it('Maintenance stands in for the volume note (one cause, one tile)', () => {
    expect(citedShortfallNotes(cite({ volume_constraint_note: 'Maintenance note.', volume_shortfall_note: 'Volume note.' }))).toEqual(['Maintenance note.'])
  })
  it('a long-run gap is never hidden behind a Maintenance note that did not raise the warning', () => {
    expect(citedShortfallNotes(cite({ volume_constraint_note: 'Maintenance note.', long_run_shortfall_note: 'Long run note.' }))).toEqual(['Long run note.'])
  })
  it('volume and long run both raise it, so both show', () => {
    expect(citedShortfallNotes(cite({ volume_shortfall_note: 'Volume note.', long_run_shortfall_note: 'Long run note.' }))).toEqual(['Volume note.', 'Long run note.'])
  })
  it('each triggering label resolves on its own', () => {
    expect(citedShortfallNotes(cite({ long_run_shortfall_note: 'L.' }))).toEqual(['L.'])
    expect(citedShortfallNotes(cite({ volume_shortfall_note: 'V.' }))).toEqual(['V.'])
    expect(citedShortfallNotes(cite({ peak_shortfall_note: 'P.' }))).toEqual(['P.'])
  })
  it('empty when the card does not cite one, or the plan carries none', () => {
    expect(citedShortfallNotes(base)).toEqual([])
    expect(citedShortfallNotes(cite({ fitness_signal_note: 'x.' }))).toEqual([])
    expect(citedShortfallNotes(null)).toEqual([])
  })
  it('converts units like the Plan screen does', () => {
    expect(citedShortfallNotes(cite(base), 'mi')[0]).not.toContain('40km')
  })
  it('the lead is the sentence minus its pointer, by construction', () => {
    expect(DIFFICULTY_SHORTFALL_NOTE.startsWith(DIFFICULTY_SHORTFALL_LEAD + ' ')).toBe(true)
    expect(DIFFICULTY_SHORTFALL_LEAD).not.toMatch(/shortfall note/i)
  })
})

describe('render sites', () => {
  const strip = (s: string) => s.replace(/\{?\/\*[\s\S]*?\*\/\}?/g, '').replace(/^\s*\/\/.*$/gm, '')
  const wiz = strip(readFileSync(join(process.cwd(), 'app/dashboard/GeneratePlanScreen.tsx'), 'utf8'))
  const card = wiz.slice(wiz.indexOf('function DifficultyBody('), wiz.indexOf('function HowHardCard('))
  it('the card shows the lead instead of the pointer, then the cited note', () => {
    // The pointer never renders on the preview, even if no cited note resolves.
    expect(card).toMatch(/\{note === DIFFICULTY_SHORTFALL_NOTE \? DIFFICULTY_SHORTFALL_LEAD : note\}/)
    expect(card.indexOf('data-difficulty-cited')).toBeGreaterThan(card.indexOf('DIFFICULTY_SHORTFALL_LEAD'))
  })
  it('the preview passes the cited note in the runner\'s units', () => {
    expect(wiz).toMatch(/<HowHardCard[\s\S]{0,200}cited=\{citedShortfallNotes\(meta, preferredUnits\)\}/)   // PLAN-REVEAL-ORIENTATION-01: the note renders inside How hard this is
  })
  it('the planner writes the shared constant, not its own copy of the sentence', () => {
    const src = readFileSync(join(process.cwd(), 'lib/engine/planner/buildPlan.ts'), 'utf8')
    expect(src).toMatch(/\? DIFFICULTY_SHORTFALL_NOTE\b/)
    expect(src).not.toContain('The shortfall note says which part')
  })
})
