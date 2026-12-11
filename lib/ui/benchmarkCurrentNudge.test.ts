import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { BENCHMARK_CURRENT_NUDGE } from '@/components/shared/BenchmarkFields'

// BENCHMARK-CURRENT-NUDGE-01 (Runna review, 2026-12-07): every screen where a runner types a benchmark
// asks for CURRENT fitness, as the FieldNote reason line directly under the fields. Read as source
// because vitest runs in node with no DOM; block and line comments are removed first so a
// commented-out copy cannot pass.
const ROOT = join(__dirname, '..', '..')
const strip = (src: string) => src.replace(/\{?\/\*[\s\S]*?\*\/\}?/g, '').replace(/^\s*\/\/.*$/gm, '')
const tsx = (dir: string): string[] => readdirSync(dir).flatMap(f => {
  const p = join(dir, f)
  return statSync(p).isDirectory() ? tsx(p) : p.endsWith('.tsx') ? [p] : []
})
// Population: every component that renders the shared fields, found by search, never listed.
const RENDERERS = [...tsx(join(ROOT, 'app')), ...tsx(join(ROOT, 'components'))]
  .filter(p => !p.endsWith('BenchmarkFields.tsx'))
  .filter(p => /<BenchmarkFields\b/.test(strip(readFileSync(p, 'utf8'))))

describe('BENCHMARK-CURRENT-NUDGE-01', () => {
  it('one sentence, no em dash, names both traps', () => {
    expect(BENCHMARK_CURRENT_NUDGE).not.toContain('—')
    expect(BENCHMARK_CURRENT_NUDGE.match(/[.!?]/g)?.length).toBe(1)
    expect(BENCHMARK_CURRENT_NUDGE).toMatch(/old PB/)
    expect(BENCHMARK_CURRENT_NUDGE).toMatch(/time you want/)
  })

  it('the population is the wizard and the update screen', () => {
    expect(RENDERERS.map(p => p.split('/').pop()).sort()).toEqual(['BenchmarkUpdateScreen.tsx', 'GeneratePlanScreen.tsx'])
  })

  it.each(RENDERERS.map(p => [p.split('/').pop()!, p]))('%s renders the line directly under the fields', (_n, p) => {
    const src = strip(readFileSync(p, 'utf8'))
    const fields = src.indexOf('<BenchmarkFields')
    const note = src.indexOf('<FieldNote>{BENCHMARK_CURRENT_NUDGE}</FieldNote>')
    expect(fields, 'fields rendered').toBeGreaterThan(-1)
    expect(note, 'nudge rendered').toBeGreaterThan(fields)
    expect(note - fields, 'directly under the fields').toBeLessThan(200)
  })
})
