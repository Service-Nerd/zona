import { describe, it, expect } from 'vitest'
import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

/**
 * STRENGTH-ENGINE-01 (ADR-024 §1) — the package is isolated, pure and AI-free.
 *
 * 🔴 The isolation IS the standalone-app path: a second app calls the engine with
 * `null`. One `import … from '@/lib/plan'` and that path is gone, silently.
 */
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').map(l => l.replace(/\/\/.*$/, '')).join('\n')
const files = (glob: string) => execSync(`git ls-files --cached --others --exclude-standard ${glob}`, { encoding: 'utf8' }).split('\n').filter(f => /\.tsx?$/.test(f))
const pkg = files('packages/strength').filter(f => !f.includes('.test.'))

describe('the strength package boundary', () => {
  it('the population is real', () => { expect(pkg.length).toBeGreaterThanOrEqual(9) })

  it('imports only its own files: no app code, no third-party modules', () => {
    const bad = pkg.flatMap(f => Array.from(strip(readFileSync(f, 'utf8')).matchAll(/from\s+['"]([^'"]+)['"]/g))
      .map(m => m[1]).filter(spec => !spec.startsWith('./')).map(spec => `${f}: ${spec}`))
    expect(bad).toEqual([])
  })

  it('is pure: no clock, randomness, environment, network or model calls', () => {
    const banned = [/process\.env/, /\bfetch\(/, /Date\.now\(/, /new Date\(\)/, /Math\.random/, /anthropic/i, /supabase/i, /require\(/]
    const bad = pkg.flatMap(f => { const s = strip(readFileSync(f, 'utf8')); return banned.filter(r => r.test(s)).map(r => `${f}: ${r}`) })
    expect(bad).toEqual([])
  })

  it('the run engine never imports strength (one direction of dependency)', () => {
    const bad = files('lib/plan types').filter(f => /packages\/strength|strength-bridge/.test(strip(readFileSync(f, 'utf8'))))
    expect(bad).toEqual([])
  })

  /**
   * 🔴 BOTH SPELLINGS, AND THE ALIAS-ONLY VERSION MISSED TWO LIVE IMPORTS FOR AS LONG AS IT EXISTED
   * (2026-11-30). This arm matched `@/packages/strength/x` only, and `scripts/` does not use the
   * alias: `board-evidence-injury-hip-inert-01.ts` deep-imports `../packages/strength/catalogue`
   * and `../packages/strength/config`. **Third instance of the same blind spot in one day** —
   * `ENGINE-SURFACE-RELATIVE-BLIND-01` found it in the engine's consumer gate (108 files, 423
   * imports) and in `enginePurity`'s app patterns. ⚠️ I quoted this arm in ADR-027 § B7 as holding
   * "72 of 72 at zero deep imports" **before checking its spelling coverage** — the number was
   * true of the alias form and false of the file.
   *
   * ⚠️ THE TWO ARE DECLARED APPARATUS, NOT DELETED, per ADR-027 § B7's decision that a measurement
   * harness is inside the boundary rather than a consumer of it: a board-evidence script's job is
   * to read the catalogue and the config at scale, and a public index cannot serve that. **They are
   * named here so the exemption is reviewable** — anything else fails.
   */
  const APPARATUS: readonly string[] = ['scripts/board-evidence-injury-hip-inert-01.ts']

  it('outside the package, code imports the index, never a file inside it — both spellings', () => {
    const outside = files('app lib components scripts').filter(f => !f.includes('.test.'))
    const DEEP = /from\s+['"](?:@\/packages\/strength\/|\.\.?(?:\/[A-Za-z0-9_.-]+)*\/packages\/strength\/)[^'"]+['"]/
    const bad = outside.filter(f => DEEP.test(strip(readFileSync(f, 'utf8'))) && !APPARATUS.includes(f))
    expect(bad).toEqual([])
    // The declared exemption must stay REAL: a stale name here is an exemption nobody can audit.
    for (const f of APPARATUS) {
      expect(DEEP.test(strip(readFileSync(f, 'utf8'))), `${f} no longer deep-imports — drop it from APPARATUS`)
        .toBe(true)
    }
  })
})
