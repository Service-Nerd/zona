// VOLUME-SHORTFALL-NOTE-SILENT-01 (Design Board 2026-12-11, amended the same day): the difficulty
// card says "the shortfall note says which part", and the card lives on the plan PREVIEW, where no
// rationale note renders. So the card shows the cited note itself, whatever the 3-note cap would do.
// Measured with the cohort grid every 7th input: 1,616 of 5,678 plans carry the sentence; 0 cite a
// note the plan does not have.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { planRationaleNotes, citedShortfallNote } from '@/lib/plan/planRationale'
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

describe('citedShortfallNote — the note the card points at, before any cap', () => {
  it('returns the cited note even where the Plan screen cap cuts it', () => {
    expect(planRationaleNotes(cite(base)).map(n => n.label)).not.toContain('Your peak')
    expect(citedShortfallNote(cite(base))).toBe(PEAK)
  })
  it('follows the Plan screen rank: Maintenance wins over Volume (one cause, one tile)', () => {
    const m = cite({ volume_constraint_note: 'Maintenance note.', volume_shortfall_note: 'Volume note.' })
    expect(citedShortfallNote(m)).toBe('Maintenance note.')
  })
  it('every shortfall label resolves, so a renamed tile cannot make the lookup silently inert', () => {
    expect(citedShortfallNote(cite({ long_run_shortfall_note: 'Long run note.' }))).toBe('Long run note.')
    expect(citedShortfallNote(cite({ volume_shortfall_note: 'Volume note.' }))).toBe('Volume note.')
    expect(citedShortfallNote(cite({ volume_constraint_note: 'Maintenance note.' }))).toBe('Maintenance note.')
  })
  it('null when the card does not cite one, or the plan carries none', () => {
    expect(citedShortfallNote(base)).toBeNull()
    expect(citedShortfallNote(cite({ fitness_signal_note: 'x.' }))).toBeNull()
    expect(citedShortfallNote(null)).toBeNull()
  })
  it('converts units like the Plan screen does', () => {
    expect(citedShortfallNote(cite(base), 'mi')).not.toContain('40km')
  })
  it('the lead is the sentence minus its pointer, by construction', () => {
    expect(DIFFICULTY_SHORTFALL_NOTE.startsWith(DIFFICULTY_SHORTFALL_LEAD + ' ')).toBe(true)
    expect(DIFFICULTY_SHORTFALL_LEAD).not.toMatch(/shortfall note/i)
  })
})

describe('render sites', () => {
  const strip = (s: string) => s.replace(/\{?\/\*[\s\S]*?\*\/\}?/g, '').replace(/^\s*\/\/.*$/gm, '')
  const wiz = strip(readFileSync(join(process.cwd(), 'app/dashboard/GeneratePlanScreen.tsx'), 'utf8'))
  const card = wiz.slice(wiz.indexOf('function DifficultyCard('), wiz.indexOf('function TeaserCard('))
  it('the card shows the lead instead of the pointer, then the cited note', () => {
    expect(card).toMatch(/\{cited \? DIFFICULTY_SHORTFALL_LEAD : note\}/)
    expect(card.indexOf('data-difficulty-cited')).toBeGreaterThan(card.indexOf('DIFFICULTY_SHORTFALL_LEAD'))
  })
  it('the preview passes the cited note in the runner\'s units', () => {
    expect(wiz).toMatch(/<DifficultyCard [^>]*cited=\{citedShortfallNote\(meta, preferredUnits\)\}/)
  })
  it('the planner writes the shared constant, not its own copy of the sentence', () => {
    const src = readFileSync(join(process.cwd(), 'lib/engine/planner/buildPlan.ts'), 'utf8')
    expect(src).toMatch(/\? DIFFICULTY_SHORTFALL_NOTE\b/)
    expect(src).not.toContain('The shortfall note says which part')
  })
})
