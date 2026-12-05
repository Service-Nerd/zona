import { describe, it, expect } from 'vitest'
import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { execSync } from 'node:child_process'
import { stripComments } from './planner/__enginePopulation'

/**
 * ADR027-B7-DOORS — ADR-027 B7 step 4: the app reaches the engine through two doors and nowhere else.
 *
 * The HLD's exit for B7: *"app, website and scripts all call the API; there are no direct engine
 * imports (gated)."* This is that gate. `lib/engine/index.ts` is the server door and
 * `lib/engine/client.ts` the browser door; both re-export by name from the module that declares each
 * name, and both lists are DERIVED from what the app imports, so a door name with no importer fails
 * here as surely as a deep import does.
 *
 * Who is NOT a product file, and why each is named rather than assumed:
 *   - the engine itself (`lib/plan`, `lib/coaching`, `lib/engine`);
 *   - its measurement apparatus (`scripts/`, `lib/scorecard/`, `lib/corpus/`), which ADR-027 § B7
 *     decision 2 places INSIDE the boundary because its job is to probe internals;
 *   - tests, which test internals;
 *   - the engine's own DEPENDENCIES: an app module the engine imports (`types/plan.ts`) cannot go
 *     through a door without importing the whole engine into the engine. Computed, not listed, and
 *     the ones that deep-import are pinned by name below.
 */

const ROOT = join(__dirname, '..', '..')
const ENGINE = ['lib/plan/', 'lib/coaching/', 'lib/engine/']
const inEngine = (f: string) => ENGINE.some(d => f.startsWith(d))
const APPARATUS = ['scripts/', 'lib/scorecard/', 'lib/corpus/']
const SERVER_DOOR = 'lib/engine/index.ts'
const CLIENT_DOOR = 'lib/engine/client.ts'
const DOORS = [SERVER_DOOR, CLIENT_DOOR]

const tracked = execSync('git ls-files', { cwd: ROOT, encoding: 'utf8' }).trim().split('\n')
const trackedSet = new Set(tracked)
const src = (f: string) => readFileSync(join(ROOT, f), 'utf8')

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
  return null
}

/**
 * Every spelling of an edge: `import … from`, `export … from`, a bare `import 'x'`, `import('x')` and
 * `require('x')`. Type-only edges count: B7's exit is "no direct engine imports", and a type import
 * names an internal path the package move would have to keep.
 */
const EDGE = /(?:\bfrom|^\s*import|\bimport\(|\brequire\()\s*['"]([^'"]+)['"]/gm
const edges = (f: string): string[] => {
  const out: string[] = []
  for (const m of Array.from(stripComments(src(f)).matchAll(EDGE))) { const r = resolve(m[1], f); if (r) out.push(r) }
  return out
}

/** App modules the engine imports, transitively through other app modules. */
const engineDeps: Set<string> = (() => {
  const deps = new Set<string>()
  const stack: string[] = []
  for (const f of tracked) if (inEngine(f) && /\.tsx?$/.test(f) && !f.includes('.test.') && !f.includes('__'))
    for (const e of edges(f)) if (!inEngine(e)) stack.push(e)
  while (stack.length) {
    const f = stack.pop()!
    if (deps.has(f)) continue
    deps.add(f)
    for (const e of edges(f)) if (!inEngine(e)) stack.push(e)
  }
  return deps
})()

const product = tracked.filter(f => /\.tsx?$/.test(f) && !f.includes('.test.') && !inEngine(f)
  && !APPARATUS.some(d => f.startsWith(d)) && !engineDeps.has(f) && !f.endsWith('.d.ts'))

/** Engine dependencies that import an engine module directly, each because a door would be a cycle. */
// Empty since ADR027-B7-PACKAGE-BOUNDARY: `types/plan.ts` borrowed `DerivedSet` back from the engine, and the
// derived-set types now live in the plan contract itself. `packageBoundary.test.ts` holds the kernel closed.
const ENGINE_DEPS_DEEP: Record<string, string> = {}

/** Names a door exports, by exported spelling. For the server door, only the demand-derived section. */
function doorNames(door: string): string[] {
  let s = src(door)
  if (door === SERVER_DOOR) {
    const at = s.indexOf('B7 step 4 (ADR027-B7-DOORS')
    expect(at, 'the server door lost its demand-derived section marker').toBeGreaterThan(0)
    s = s.slice(at)
  }
  const names: string[] = []
  for (const m of Array.from(stripComments(s).matchAll(/^export\s+(?:type\s+)?\{([^}]*)\}\s*from\s+['"][^'"]+['"]/gm)))
    for (const raw of m[1].split(',')) {
      const x = raw.trim().replace(/^type\s+/, ''); if (!x) continue
      const parts = x.split(/\s+as\s+/); names.push((parts[1] ?? parts[0]).trim())
    }
  return names
}

/** Names product files take from a door, by the door's exported spelling, including re-exports. */
function importedFrom(door: string): Set<string> {
  const got = new Set<string>()
  for (const f of product.concat(Array.from(engineDeps))) {
    const s = stripComments(src(f))
    for (const m of Array.from(s.matchAll(/^\s*(?:import|export)\s+(?:type\s+)?\{([^}]*)\}\s*from\s+['"]([^'"]+)['"]/gm))) {
      if (resolve(m[2], f) !== door) continue
      for (const raw of m[1].split(',')) {
        const x = raw.trim().replace(/^type\s+/, ''); if (x) got.add(x.split(/\s+as\s+/)[0].trim())
      }
    }
  }
  return got
}

describe('ADR027-B7-DOORS — the app reaches the engine only through its two doors', () => {
  it('the population is the app, and it is not empty', () => {
    expect(product.length, 'no product files — the population glob is broken').toBeGreaterThan(400)
    expect(product).toContain('app/dashboard/DashboardClient.tsx')
    expect(product).toContain('app/api/generate-plan/route.ts')
    expect(engineDeps.has('types/plan.ts'), 'the engine-dependency walk found nothing').toBe(true)
  })

  it('🔴 no product file imports an engine module other than a door, in any spelling', () => {
    const deep: string[] = []
    for (const f of product) for (const e of edges(f)) if (inEngine(e) && !DOORS.includes(e)) deep.push(`${f} → ${e}`)
    expect(deep, deep.length
      ? `A PRODUCT FILE REACHES INSIDE THE ENGINE.\n${deep.join('\n')}\n\n`
        + 'Import it from `@/lib/engine` (server) or `@/lib/engine/client` (a client-reachable file), and add the\n'
        + 'name to that door, re-exported from the module that declares it.'
      : 'ok').toEqual([])
  })

  it('🔴 an engine dependency never imports a door, and only the named ones reach in at all', () => {
    const cycles: string[] = [], unnamed: string[] = []
    for (const f of Array.from(engineDeps)) for (const e of edges(f)) {
      if (DOORS.includes(e)) cycles.push(`${f} → ${e}`)
      else if (inEngine(e) && !(f in ENGINE_DEPS_DEEP)) unnamed.push(`${f} → ${e}`)
    }
    expect(cycles, 'a module the engine imports went through a door: that imports the engine into itself').toEqual([])
    expect(unnamed, 'an engine dependency reaches into the engine without a reason in ENGINE_DEPS_DEEP').toEqual([])
    for (const f of Object.keys(ENGINE_DEPS_DEEP)) {
      expect(engineDeps.has(f), `${f} is no longer an engine dependency`).toBe(true)
      expect(edges(f).some(inEngine), `${f} no longer reaches into the engine: drop it from ENGINE_DEPS_DEEP`).toBe(true)
    }
  })

  it('🔴 every door name has an importer: a door is what the app uses, not what it might', () => {
    for (const door of DOORS) {
      const used = importedFrom(door)
      const dead = doorNames(door).filter(n => !used.has(n))
      expect(dead, `${door} exports names nothing imports from it: ${dead.join(', ')}`).toEqual([])
    }
  })

  it('a door runs no code: re-exports only, by name, so marking it side-effect free is true', () => {
    for (const door of DOORS) {
      const code = stripComments(src(door)).split('\n').map(l => l.trim()).filter(Boolean).join('\n')
      const rest = code.replace(/^export\s+(?:type\s+)?\{[^}]*\}\s*from\s+['"][^'"]+['"];?$/gm, '').trim()
      expect(rest, `${door} carries something other than named re-exports`).toBe('')
      expect(/export\s*\*/.test(code), `${door} has an export *`).toBe(false)
    }
  })

  it('🔴 next.config.js marks both doors side-effect free, which the bundle-boundary walker relies on', () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const cfg = require(join(ROOT, 'next.config.js'))
    expect(typeof cfg.webpack, 'next.config.js has no webpack hook').toBe('function')
    const out = cfg.webpack({ module: { rules: [] as Array<{ test?: RegExp; sideEffects?: boolean }> } })
    const rule = out.module.rules.find((r: { test?: RegExp; sideEffects?: boolean }) => r.sideEffects === false)
    expect(rule, 'no sideEffects:false rule').toBeTruthy()
    for (const door of DOORS) expect(rule.test.test(join(ROOT, door)), `${door} is not covered`).toBe(true)
    expect(rule.test.test(join(ROOT, 'lib/engine/gate.ts')), 'the rule is wider than the doors').toBe(false)
    expect(existsSync(join(ROOT, CLIENT_DOOR))).toBe(true)
  })
})
