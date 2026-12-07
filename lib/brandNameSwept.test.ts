// BRAND-HARDCODE-01: the product name is written once, in `lib/brand.ts`, and read everywhere else
// as `BRAND.name`. CLAUDE.md's first rule, which had no check: the product has been renamed twice
// (Zona, Vetra, Zonna), and a literal left behind says the old name to a runner while every other
// surface says the new one.
//
// Population: `app/` and `components/`, where the runner-facing copy lives. `lib/` is outside it on
// purpose: AI prompt text, marketing article bodies and email copy there name the product as
// content, and a guard that fires on ordinary work gets switched off. Identifiers (`zonna.run`,
// `app.zonna.ios`) are lowercase and do not match the capitalised word.
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync, writeFileSync, rmSync, mkdtempSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { BRAND } from '@/lib/brand'

const ROOT = join(__dirname, '..')
const ROOTS = ['app', 'components']
// The current name and the two it replaced: a string copied from an old ADR says a name the runner has never seen.
const NAMES = [BRAND.name, 'Zona', 'Vetra']
const WORD = new RegExp(`\\b(?:${NAMES.join('|')})\\b`)

function walk(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) { out.push(...walk(p)); continue }
    if (/\.tsx?$/.test(name) && !/\.test\./.test(name)) out.push(p)
  }
  return out
}

/** The shared comment stripper, in stream mode (`path:lineno:text`), as `coachNameSwept.test.ts` uses it. */
function strippedLines(files: string[]): string[] {
  const out: string[] = []
  for (let i = 0; i < files.length; i += 200) {
    out.push(...execFileSync('python3', ['-I', join(ROOT, 'scripts/lib/strip-comments.py'), '--stream', ...files.slice(i, i + 200)],
      { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 }).split('\n'))
  }
  return out
}

/** Every line, comments stripped, that names the product in a file of `files`. */
export function brandLiterals(files: string[]): string[] {
  const hits: string[] = []
  for (const row of strippedLines(files.filter(f => WORD.test(readFileSync(f, 'utf8'))))) {
    const m = /^(.*?):(\d+):(.*)$/.exec(row)
    if (m && WORD.test(m[3]!)) hits.push(`${m[1]!.slice(ROOT.length + 1)}:${m[2]}`)
  }
  return hits
}

describe('BRAND-HARDCODE-01: the product name is not hardcoded in app/ or components/', () => {
  const files = ROOTS.flatMap(r => walk(join(ROOT, r)))

  it('the sweep reaches the tree it claims to', () => {
    expect(files.length).toBeGreaterThan(200)
    expect(files.some(f => f.includes('/components/dashboard/'))).toBe(true)
  })

  it('it finds a literal in code and ignores one in a comment', () => {
    const dir = mkdtempSync(join(ROOT, 'scripts/.tmp-brand-'))
    try {
      const code = join(dir, 'a.tsx'); const note = join(dir, 'b.tsx')
      writeFileSync(code, `export const x = 'Run matched by ${BRAND.name}'\n`)
      writeFileSync(note, `// ${BRAND.name} is named in a comment\nexport const y = 1\n`)
      const old = join(dir, 'c.tsx'); writeFileSync(old, `export const z = 'Vetra will adjust your plan'\n`)
      expect(brandLiterals([code, note, old])).toEqual([`${code.slice(ROOT.length + 1)}:1`, `${old.slice(ROOT.length + 1)}:1`])
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })

  it('🔴 no runner-facing string names the product directly: use BRAND.name', () => {
    expect(brandLiterals(files)).toEqual([])
  })
})
