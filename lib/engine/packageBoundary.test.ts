import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { execSync } from 'node:child_process'
import { stripComments } from './planner/__enginePopulation'

/**
 * ADR027-B7-PACKAGE-BOUNDARY — ADR-027 B7 step 3, gated in place (founder, 2026-12-05).
 *
 * The founder's scope for B7: *"a clean package inside the app with one front door and no separate
 * deployment."* The front door is `doors.test.ts`. This is the other half, the property that makes a
 * directory a package: **the engine depends on nothing in the app except a declared kernel**, and
 * the kernel depends on nothing at all. `packages/strength/boundary.test.ts` holds the same property
 * for the strength engine. The folders stay where they are: a physical move to `packages/engine` was
 * measured at 660 files and ~270 files of path strings, for no change in what this gate proves, and
 * waits for a second consumer or a separate deployment (ADR-027's 2026-10-14 position).
 *
 * THE KERNEL is the small set of app modules the engine and the app BOTH stand on, each named with
 * whose it is. It is not a loophole: every entry must still be imported by the engine (or it goes),
 * and a kernel module may import only other kernel modules, so the engine's closure stays closed.
 */

const ROOT = join(__dirname, '..', '..')
const ENGINE = ['lib/plan/', 'lib/coaching/', 'lib/engine/']
const inEngine = (f: string) => ENGINE.some(d => f.startsWith(d))

const KERNEL: Record<string, string> = {
  'types/plan.ts': 'the plan contract (ADR-002, JSON-first): what the engine writes and the app reads',
  'lib/format.ts': "ADR-015's single owner of every display string; the Design Board's, so it is not moved in",
  'lib/dates.ts': 'calendar-date arithmetic shared with the app; lib/format stands on it',
  'lib/brand.ts': "the locked brand strings (the founder's); engine copy names the product through it",
  'lib/health/runDistance.ts': 'what counts as a run, shared with ingest so the two cannot disagree',
}

/** Another package the engine may import, only from the named directories, each with its authority. */
const PACKAGES: Record<string, { from: string[]; why: string }> = {
  'packages/strength/index.ts': {
    from: ['lib/engine/verifier/', 'lib/engine/contracts/'],
    why: "ADR-027 B3/B6 put the strength rules in L2's catalogue and L5's verifier. ADR-024 §1 still holds for the generator: lib/plan and lib/coaching never import it",
  },
}

const THIRD_PARTY: Record<string, string> = {
  zod: 'the plan schema and the rule contracts',
}

const tracked = execSync('git ls-files', { cwd: ROOT, encoding: 'utf8' }).trim().split('\n')
const trackedSet = new Set(tracked)
const src = (f: string) => readFileSync(join(ROOT, f), 'utf8')

/** Resolves a specifier to a tracked file, `null` for a bare (package) specifier, `'?'` for unresolvable. */
function resolve(spec: string, from: string): string | null {
  let p: string
  if (spec.startsWith('@/')) p = spec.slice(2)
  else if (spec.startsWith('.')) {
    const parts = from.split('/').slice(0, -1)
    for (const s of spec.split('/')) { if (s === '.' || !s) continue; if (s === '..') parts.pop(); else parts.push(s) }
    p = parts.join('/')
  } else return null
  p = p.replace(/\.(tsx?|mjs|js)$/, '')
  for (const c of [p + '.ts', p + '.tsx', p + '/index.ts', p + '/index.tsx']) if (trackedSet.has(c)) return c
  return '?'
}

/** Every spelling, type-only included: a type import is still a dependency the package must carry. */
const EDGE = /(?:\bfrom|^\s*import|\bimport\(|\brequire\()\s*['"]([^'"]+)['"]/gm
const specs = (f: string) => Array.from(stripComments(src(f)).matchAll(EDGE)).map(m => m[1])

const engineSrc = tracked.filter(f => inEngine(f) && /\.tsx?$/.test(f) && !f.includes('.test.') && !f.includes('/__'))

describe('ADR027-B7-PACKAGE-BOUNDARY — the engine is a package: it stands on itself and a declared kernel', () => {
  it('the population is the engine, and it is not empty', () => {
    expect(engineSrc.length, 'no engine source files: the population is broken').toBeGreaterThan(150)
    expect(engineSrc).toContain('lib/engine/index.ts')
    expect(engineSrc).toContain('lib/plan/generationConfig.ts')
  })

  it('🔴 an engine file imports only the engine, the kernel, a declared package or a declared library', () => {
    const bad: string[] = []
    for (const f of engineSrc) for (const spec of specs(f)) {
      const r = resolve(spec, f)
      if (r === null) { if (!(spec.split('/')[0] in THIRD_PARTY)) bad.push(`${f}: '${spec}' (an undeclared library)`); continue }
      if (r === '?') { bad.push(`${f}: '${spec}' resolves to no tracked file`); continue }
      if (inEngine(r) || r in KERNEL) continue
      const pkg = PACKAGES[r]
      if (pkg && pkg.from.some(d => f.startsWith(d))) continue
      bad.push(`${f} → ${r}${pkg ? ' (a package this directory may not import)' : ''}`)
    }
    expect(bad, bad.length
      ? `THE ENGINE REACHES INTO THE APP.\n${bad.join('\n')}\n\nMove the dependency into the engine, take it as an argument,\n`
        + 'or, if both sides genuinely stand on it, add it to KERNEL with whose it is.'
      : 'ok').toEqual([])
  })

  it('🔴 the kernel imports only the kernel: no engine, no app, no library', () => {
    const bad: string[] = []
    for (const f of Object.keys(KERNEL)) for (const spec of specs(f)) {
      const r = resolve(spec, f)
      if (r && r !== '?' && r in KERNEL) continue
      bad.push(`${f}: '${spec}'`)
    }
    expect(bad, 'a kernel module that imports anything else re-opens the closure this gate exists to close').toEqual([])
  })

  it('every declared dependency is still used: a stale entry is an exemption nobody can audit', () => {
    const reached = new Set<string>(), libs = new Set<string>()
    for (const f of engineSrc) for (const spec of specs(f)) {
      const r = resolve(spec, f)
      if (r === null) libs.add(spec.split('/')[0]); else reached.add(r)
    }
    for (const k of Object.keys(KERNEL)) {
      expect(trackedSet.has(k), `${k} is in KERNEL and does not exist`).toBe(true)
      // Reached directly or through another kernel module counts: dates is reached through format too.
      const viaKernel = Object.keys(KERNEL).some(o => o !== k && specs(o).some(s => resolve(s, o) === k))
      expect(reached.has(k) || viaKernel, `${k} is in KERNEL and nothing in the engine reaches it`).toBe(true)
    }
    for (const p of Object.keys(PACKAGES)) expect(reached.has(p), `${p} is declared and unused`).toBe(true)
    for (const l of Object.keys(THIRD_PARTY)) expect(libs.has(l), `${l} is declared and unused`).toBe(true)
  })
})
