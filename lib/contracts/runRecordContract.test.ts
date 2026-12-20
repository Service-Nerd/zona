// DATA-CONTRACT-RUNS-01 — the run-record contract cannot drift from the schema, the producers, the writers or its own doc.
import { describe, it, expect } from 'vitest'
import { readFileSync, existsSync } from 'node:fs'
import { TABLE_COLUMNS } from './tableColumns'
import { RUN_RECORD_CONTRACT, RUN_RECORD_TABLES, RUN_SOURCES, DB_DEFAULT } from './runRecordContract'
import { derive, renderMarkdown, writersOf, readersOf, isDistinctive } from './runRecordDerive'
import { loadSources } from './runRecordSources'

const files = loadSources()
const derived = derive(files)

describe('the contract covers exactly the columns that exist', () => {
  for (const t of RUN_RECORD_TABLES) {
    it(`${t}: every column has a row, and every row is a column`, () => {
      const declared = Object.keys(RUN_RECORD_CONTRACT[t].fields).sort()
      const live = [...TABLE_COLUMNS[t]].sort()
      expect({ missing: live.filter(c => !declared.includes(c)), phantom: declared.filter(c => !live.includes(c)) }).toEqual({ missing: [], phantom: [] })
    })
  }
})

describe('every row is complete', () => {
  for (const t of RUN_RECORD_TABLES) for (const [f, s] of Object.entries(RUN_RECORD_CONTRACT[t].fields)) {
    it(`${t}.${f}`, () => {
      for (const k of ['format', 'meaning', 'sor', 'transform'] as const) expect(s[k].trim(), k).not.toBe('')
      expect(s.producers.length).toBeGreaterThan(0)
      if (t === 'strava_activities') expect(typeof s.fill === 'object' && Object.keys(s.fill).sort()).toEqual([...RUN_SOURCES].sort())
      else expect(typeof s.fill).toBe('string')
    })
  }
})

describe('every declared producer exists and names its field', () => {
  const bad: string[] = []
  const camel = (f: string) => f.replace(/_([a-z0-9])/g, (_, c) => c.toUpperCase())
  for (const t of RUN_RECORD_TABLES) for (const [f, s] of Object.entries(RUN_RECORD_CONTRACT[t].fields)) for (const p of s.producers) {
    if (p === DB_DEFAULT) continue
    if (!existsSync(p)) bad.push(`${t}.${f}: ${p} does not exist`)
    else if (!new RegExp(`\\b(${f}|${camel(f)})\\b`).test(readFileSync(p, 'utf8'))) bad.push(`${t}.${f}: ${p} never names it`)
  }
  it('no stale producer', () => expect(bad).toEqual([]))
})

describe('every file that writes a table is a declared producer of something on it', () => {
  for (const t of RUN_RECORD_TABLES) {
    it(`${t}`, () => {
      const declared = new Set([...Object.values(RUN_RECORD_CONTRACT[t].fields).flatMap(s => s.producers), ...(RUN_RECORD_CONTRACT[t].deleters ?? [])])
      expect(derived[t].writers.filter(w => !declared.has(w))).toEqual([])
    })
  }
  it('finds the writers it should (the population is not empty)', () => {
    expect(derived.strava_activities.writers).toContain('app/api/health/ingest/route.ts')
    expect(derived.health_daily_samples.writers).toContain('app/api/health/samples/route.ts')
    expect(derived.session_completions.writers).toContain('lib/analysis/autoAnalyse.ts')
  })
})

describe('the derivations discriminate', () => {
  it('a query chain counts as a write only when it writes', () => {
    const src = { 'a.ts': "x.from('strava_activities')\n  .select('id')\n  .eq('a', 1)\nawait y.from('notifications').delete()", 'b.ts': "await sb.from('strava_activities')\n    .update({ avg_hr: 1 })" }
    expect(writersOf(src, 'strava_activities')).toEqual(['b.ts'])
    expect(readersOf(src, 'strava_activities')).toEqual(['a.ts', 'b.ts'])
  })
  it('a shared field name is not distinctive; a single-table one is', () => {
    expect(isDistinctive('avg_hr')).toBe(false)
    expect(isDistinctive('hr_bpm_histogram')).toBe(true)
  })
})

describe('the generated doc is current', () => {
  it('docs/contracts/data/run-record.md equals what the code renders (run `npm run contract:run-record`)', () => {
    expect(readFileSync('docs/contracts/data/run-record.md', 'utf8')).toBe(renderMarkdown(derived))
  })
})
