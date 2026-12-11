import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { BENCHMARK_CURRENT_NUDGE } from '@/app/dashboard/GeneratePlanScreen'
import { stripComments } from '@/lib/engine/planner/__enginePopulation'

// BENCHMARK-CURRENT-NUDGE-01 (Runna review, 2026-12-07): the benchmark step asks for CURRENT fitness
// before the runner types a number. Read as source because vitest runs in node with no DOM.
const WIZ = stripComments(readFileSync(join(__dirname, '..', '..', 'app', 'dashboard', 'GeneratePlanScreen.tsx'), 'utf8'))

describe('BENCHMARK-CURRENT-NUDGE-01', () => {
  it('one sentence, no em dash, names both traps', () => {
    expect(BENCHMARK_CURRENT_NUDGE).not.toContain('—')
    expect(BENCHMARK_CURRENT_NUDGE.match(/[.!?]/g)?.length).toBe(1)
    expect(BENCHMARK_CURRENT_NUDGE).toMatch(/old PB/)
    expect(BENCHMARK_CURRENT_NUDGE).toMatch(/time you want/)
  })

  it('renders above the benchmark fields, in manual entry', () => {
    const note = WIZ.indexOf('<FieldNote>{BENCHMARK_CURRENT_NUDGE}</FieldNote>')
    const fields = WIZ.indexOf('<BenchmarkFields', note)
    expect(note, 'the nudge is rendered').toBeGreaterThan(0)
    expect(fields - note, 'directly above the fields').toBeLessThan(200)
  })
})
