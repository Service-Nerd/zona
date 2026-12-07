// ENRICH-NOTES-UNREAD-01 (2026-12-07): every plan-level field the enricher may return has a reader
// on a runner surface. `meta.notes` was asked for on every enrichment and read by nothing, so its
// errors were invisible: a live half-marathon plan said intensity "holds right into race week"
// over a taper that cut every quality session. A field with no reader can only be wrong unseen.
//
// Population: the RETURN SCHEMA's `meta` block in the prompt, which must also equal
// `EnrichedMetaSchema` (a key the prompt asks for and the schema strips is spend for nothing).
// Readers: `meta.<key>` / `planMeta.<key>` in app/ and components/, comments stripped, tests out.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { EnrichedMetaSchema } from '@/lib/plan/schema'

const ROOT = join(__dirname, '../..')
const ENRICH = readFileSync(join(ROOT, 'lib/ai/enrich.ts'), 'utf8')

export function promptMetaKeys(src: string): string[] {
  const from = src.indexOf('RETURN SCHEMA:')
  const block = src.slice(src.indexOf('"meta": {', from), src.indexOf('"weeks"', from))
  return Array.from(block.matchAll(/"(\w+)"\??:/g)).map(m => m[1]!).filter(k => k !== 'meta').sort()
}

function runnerSurfaceLines(): string[] {
  const files = execFileSync('git', ['ls-files', 'app', 'components'], { cwd: ROOT, encoding: 'utf8' })
    .split('\n').filter(f => /\.tsx?$/.test(f) && !/\.test\./.test(f)).map(f => join(ROOT, f))
  const out: string[] = []
  for (let i = 0; i < files.length; i += 200) {
    out.push(...execFileSync('python3', ['-I', join(ROOT, 'scripts/lib/strip-comments.py'), '--stream', ...files.slice(i, i + 200)],
      { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 }).split('\n'))
  }
  return out
}

export const hasReader = (lines: string[], key: string) =>
  lines.some(l => new RegExp(`\\b(?:meta|planMeta)\\??\\.${key}\\b`).test(l))

describe('ENRICH-NOTES-UNREAD-01: every meta field the enricher returns is read on a runner surface', () => {
  const asked = promptMetaKeys(ENRICH)
  const lines = runnerSurfaceLines()

  it('population: the prompt block was read, and the surfaces were reached', () => {
    expect(asked.length).toBeGreaterThanOrEqual(3)
    expect(lines.length).toBeGreaterThan(10_000)
  })

  it('the prompt asks for exactly what the schema accepts', () => {
    expect(asked).toEqual(Object.keys(EnrichedMetaSchema.shape).sort())
  })

  it('🔴 each field has a reader', () => {
    expect(asked.filter(k => !hasReader(lines, k))).toEqual([])
  })

  it('falsified: `notes` has no reader, and a planted line gives it one', () => {
    expect(hasReader(lines, 'notes')).toBe(false)
    expect(hasReader([...lines, '<p>{meta.notes}</p>'], 'notes')).toBe(true)
    expect(promptMetaKeys('RETURN SCHEMA:\n{\n  "meta": {\n    "notes": string,\n  },\n  "weeks": []')).toEqual(['notes'])
  })
})
