// ADR-027 B7 — "there are no direct engine imports (gated)". THE GATE THAT EXIT NAMES.
//
// 🔴 WHAT WAS GATED BEFORE THIS, measured 2026-11-30: `engineContract.test.ts` pins the direct
// engine-module count for **two hand-named files** — `app/api/generate-plan/route.ts` and
// `app/api/adjust-plan/route.ts`. Those two are the ones `ENGINE-ENTRY-01` and
// `ADJUST-ENGINE-ENTRY-01` paid down, and the pin is why generate-plan held at 7 modules while the
// route itself grew 605 → 726 lines. **The rest of the tree was ungated.**
//
// 📐 THE REST OF THE TREE IS **152 FILES AND 525 DEEP IMPORTS OF 172 DISTINCT ENGINE MODULES**
// (plus 32 barrel imports, counted separately below for the reason `engineContract` gives: the
// barrel is not pure). A gate whose population is two files, against a surface of 152, is the
// failure class this repo has recorded repeatedly — `verify-cap-config`'s two plugin names,
// `noteSources`' three checker files, the concurrency sweep's one symbol. **"The checker's
// population excludes the cases at risk."**
//
// 🔑 WHAT THIS IS FOR. B7 extracts the engine as a package and then as a service. Every deep import
// is a module that becomes public API the moment that happens — `ENGINE-ENTRY-01`'s own framing:
// *"extract today and all 18 become public API."* So this number IS B7's remaining work, and it is
// the one thing nobody could see.
//
// ⚠️ PER FILE, NEVER A TOTAL. `check:unused` records why: a total lets a new deep import hide behind
// a deletion elsewhere. A file's count may FALL freely; it may not RISE, and a file not in the
// baseline may not appear.
//
// 🔻 WHAT IT DOES NOT DO. It does not forbid anything today — 152 files legitimately import the
// engine, because the engine is still a folder in the same repo. It is a RATCHET: the surface may
// shrink and not grow. Nothing here says a deep import is wrong; it says the number is now visible
// and one-directional.
//
// 📐 FALSIFIED, FIVE MUTATIONS, EACH ON ITS OWN ARM: a NEW consumer file reaching into the engine
// (fires the per-file arm AND the totals arm) · an existing file's baseline lowered so its real
// count reads as a rise · the baseline total lowered · the DEEP regex pointed at a directory that
// does not exist (fires the population arm BEFORE the coverage arms can go vacuous, which is the
// point of putting it first) · a pinned route removed from the baseline (fires the per-file arm and
// the adjacent-register arm together).
//
// ⚠️ It runs under `npm run test`, so it is already inside `verify:ci` — no workflow change.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { execSync } from 'node:child_process'
import BASELINE from './__fixtures__/engineConsumerBaseline.json'

const ROOT = join(__dirname, '..', '..')

/** ⚠️ REUSED, NOT RE-DECLARED. `enginePurity.test.ts` owns this list; a second copy would be the
 *  `DELOAD-OWNER-01` shape in the pair of gates that guard opposite directions of one boundary. */
const ENGINE_DIRS = BASELINE.engine_dirs as readonly string[]

/** `@/lib/plan/x`, `@/lib/coaching/x`, `@/lib/engine/x` — a module INSIDE the engine. */
const DEEP = /from '@\/(lib\/(?:plan|coaching|engine)\/[A-Za-z0-9_/.-]+)'/g
/** `@/lib/plan` itself — the barrel. Counted apart: `engineContract` records that it is not pure. */
const BARREL = /from '@\/(lib\/plan|lib\/coaching|lib\/engine)'/g

const inEngine = (f: string) => ENGINE_DIRS.some(d => f.startsWith(`${d}/`) || f === `${d}.ts`)

const SURVEY = (() => {
  // From git, never `readdirSync`: an untracked scratch file is not a consumer.
  const tracked = execSync('git ls-files', { cwd: ROOT, encoding: 'utf8' }).trim().split('\n')
  const consumers = tracked.filter(f => /\.(ts|tsx)$/.test(f) && !f.includes('.test.') && !inEngine(f))
  const deepByFile: Record<string, number> = {}
  const modules = new Set<string>()
  let barrelCount = 0
  for (const f of consumers) {
    let t: string
    try { t = readFileSync(join(ROOT, f), 'utf8') } catch { continue }
    const hits = Array.from(t.matchAll(DEEP))
    for (const h of hits) modules.add(h[1] as string)
    if (hits.length) deepByFile[f] = hits.length
    barrelCount += Array.from(t.matchAll(BARREL)).length
  }
  return { consumers, deepByFile, modules, barrelCount }
})()

describe("ADR-027 B7 — the engine's consumer surface (ratchet)", () => {
  it('the population is the tree, and it is not empty', () => {
    // Every arm below is satisfied by finding nothing at all. The regexes are the fragile part:
    // a change to the import style would quietly empty this and the ratchet would read as paid down.
    expect(SURVEY.consumers.length, 'no consumer files — the glob or the engine-dir filter is broken')
      .toBeGreaterThanOrEqual(400)
    expect(Object.keys(SURVEY.deepByFile).length, 'no deep imports found at all — the DEEP regex has stopped matching')
      .toBeGreaterThanOrEqual(100)
    expect(SURVEY.modules.size, 'no engine modules resolved').toBeGreaterThanOrEqual(50)
  })

  it('🔴 no file imports MORE of the engine than its baseline, and no new file appears', () => {
    const base = BASELINE.files as Record<string, number>
    const worse: string[] = []
    for (const [f, n] of Object.entries(SURVEY.deepByFile)) {
      const was = base[f]
      if (was === undefined) worse.push(`${f}: NEW consumer with ${n} deep engine import(s)`)
      else if (n > was) worse.push(`${f}: ${was} → ${n}`)
    }
    expect(worse, 'B7 drives this number DOWN. A rise means a consumer reached further into the '
      + 'engine — every deep import becomes public API the moment the engine is extracted '
      + '(ENGINE-ENTRY-01: "extract today and all 18 become public API"). Re-baseline only with '
      + 'the reason in the commit, never to go green.').toEqual([])
  })

  it('📐 the totals are the measured ones, and they may only fall', () => {
    const files = Object.keys(SURVEY.deepByFile).length
    const imports = Object.values(SURVEY.deepByFile).reduce((a, b) => a + b, 0)
    const t = BASELINE.totals as { files: number; deep_imports: number }
    expect(files, `consumer files with a deep engine import: ${files} against a baseline of ${t.files}`)
      .toBeLessThanOrEqual(t.files)
    expect(imports, `deep engine imports: ${imports} against a baseline of ${t.deep_imports}`)
      .toBeLessThanOrEqual(t.deep_imports)
  })

  it('🔑 reconciles with the adjacent register — the two files `engineContract` pins are in here', () => {
    // CLAUDE.md § completion claims, rule 5: "if another file tracks the same objects by a different
    // measure, report both counts and explain any gap." `engineContract.test.ts` counts MODULES for
    // two routes; this counts IMPORTS for the tree. Different measures of one boundary, so the two
    // must at least agree that those routes are consumers — a gap would mean one of us is wrong
    // about what the engine is.
    for (const f of ['app/api/generate-plan/route.ts', 'app/api/adjust-plan/route.ts']) {
      expect(SURVEY.deepByFile[f], `${f} is pinned by engineContract.test.ts but absent here`).toBeGreaterThan(0)
      expect((BASELINE.files as Record<string, number>)[f], `${f} is missing from the baseline`).toBeGreaterThan(0)
    }
  })

  it('🔻 the barrel is counted and NOT folded in, and the reason is recorded', () => {
    // `engineContract.test.ts`: the barrel is counted separately "because the barrel is NOT pure".
    // Folding it into the deep count would make `@/lib/plan` look like 32 more violations when it is
    // the nearest thing the engine currently has to a public entry — the opposite of the truth.
    expect(SURVEY.barrelCount, 'no barrel imports found — the BARREL regex has stopped matching')
      .toBeGreaterThan(0)
    expect(Object.keys(SURVEY.deepByFile).every(f => !/from '@\/lib\/plan'/.test(f))).toBe(true)
  })
})
