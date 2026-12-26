// MANUAL-HR-CLAMP-01 — a typed 135 is saved as 135.
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { readTypedAvgHr } from './typedAvgHr'

const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

describe('the typed average heart rate', () => {
  it('🔴 every reading a runner could type comes back as typed', () => {
    for (let n = 60; n <= 240; n++) expect(readTypedAvgHr(String(n))).toBe(n)
  })
  it('blank is no answer, and out of range is asked about, never adjusted', () => {
    for (const t of ['', '  ']) expect(readTypedAvgHr(t)).toBeNull()
    for (const t of ['0', '13', '59', '241', '1350', '-135', 'abc']) expect(readTypedAvgHr(t), t).toBe('invalid')
  })
  it('🔴 the field holds the text as typed, and a wrong one stops the save', () => {
    const src = strip(readFileSync('components/dashboard/ManualRunModal.tsx', 'utf8'))
    expect(src).toContain('value={avgHrText}')
    expect(src).toContain('onChange={v => { setAvgHrText(v); setAvgHrInvalid(false) }}')
    expect(src).toMatch(/if \(avgHr === 'invalid'\) \{ setAvgHrInvalid\(true\); return \}\s+setSaving\(true\)/)
    expect(src).toContain('{avgHrInvalid && <InlineError>')
  })
  it('🔴 no field anywhere is forced into a range while it is being typed', () => {
    const files = ['components', 'app'].flatMap(d => (readdirSync(d, { recursive: true }) as string[]).filter(f => f.endsWith('.tsx')).map(f => `${d}/${f}`))
    expect(files.length).toBeGreaterThan(100)
    const fields = files.flatMap(f => (strip(readFileSync(f, 'utf8')).match(/<(?:TextField|input)\b[\s\S]*?\/>/g) ?? []).map(tag => ({ f, tag })))
    expect(fields.length).toBeGreaterThan(20)
    expect(fields.filter(x => !/type="range"/.test(x.tag) && /onChange=[\s\S]*Math\.(min|max)\(/.test(x.tag)).map(x => x.f)).toEqual([])
  })
})
