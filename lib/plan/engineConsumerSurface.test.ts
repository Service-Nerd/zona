// ADR-027 B7 — "there are no direct engine imports (gated)". THE GATE THAT EXIT NAMES.
//
// 🔴 WHAT WAS GATED BEFORE THIS, measured 2026-11-30: `engineContract.test.ts` pins the direct
// engine-module count for **two hand-named files** — `app/api/generate-plan/route.ts` and
// `app/api/adjust-plan/route.ts`. Those two are the ones `ENGINE-ENTRY-01` and
// `ADJUST-ENGINE-ENTRY-01` paid down, and the pin is why generate-plan held at 7 modules while the
// route itself grew 605 → 726 lines. **The rest of the tree was ungated.**
//
// 📐 THE REST OF THE TREE IS **262 FILES AND 945 DEEP IMPORTS OF 198 DISTINCT ENGINE MODULES**
// (plus barrel imports, counted separately below for the reason `engineContract` gives: the barrel
// is not pure). A gate whose population is two files, against a surface of 262, is the failure
// class this repo has recorded repeatedly — `verify-cap-config`'s two plugin names, `noteSources`'
// three checker files, the concurrency sweep's one symbol. **"The checker's population excludes the
// cases at risk."**
//
// 🔴 AND THIS FILE SHIPPED WITH THAT SAME DEFECT AND HELD IT FOR ONE DAY
// (`ENGINE-SURFACE-RELATIVE-BLIND-01`, 2026-11-30). The figures above read **152 / 521 / 168**
// until the relative half was added, because `DEEP` matches the `@/` alias ONLY and **`scripts/`
// does not use the alias** — all 108 of its engine consumers write `../lib/plan/x`.
//
// ⚠️ **AND THE "152 / 521 / 168" ABOVE IS AN ATTRIBUTION I GOT WRONG FIRST TIME.** The committed
// file said **152 / 525 / 172**; an alias-only re-measure on 2026-11-30 gives **521 / 168**,
// because the intervening `ENGINE-ENRICH-ENTRY` brick took four imports and four modules off the
// route. **Two causes, one number** — the relative half accounts for the rest and not for those
// four. Caught by code review; the shape is the one this session keeps paying for, and quoting a
// delta without separating its causes is how a correction becomes a second error.
//
// 📐 The miss attributable to the alias-only regex: **+110 files, +421 relative and +3 dynamic
// imports, +30 modules** — and two of the modules reachable only by a relative import are
// coaching DOCTRINE (`sessionCatalogueData`, `sessionFormat`), reported as not-surface.
//
// 🔑 It is not a tidiness point: `ENGINE-PACKAGE-01` is gated on this number, and the figure the
// decision rested on was 55% of the truth — quoted by then in the ADR's build-status table, the
// engine contract, a registry row, both state blocks and a memory. **A number a script checks does
// not drift; a number the script measures WRONG drifts everywhere at once.**
//
// ⚠️ THE MINIMUMS ARE PER HALF, and that is the fix for the shape rather than the instance: one
// combined minimum is satisfied by either half alone, which is exactly how a healthy alias count
// hid a relative count of zero.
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
// 🔻 WHAT IT DOES NOT DO. It does not forbid anything today — 262 files legitimately import the
// engine, because the engine is still a folder in the same repo. It is a RATCHET: the surface may
// shrink and not grow. Nothing here says a deep import is wrong; it says the number is now visible
// and one-directional.
//
// 📐 FALSIFIED, TWELVE MUTATIONS, EACH ON ITS OWN ARM. The original five: a NEW consumer file reaching
// into the engine (fires the per-file arm AND the totals arm) · an existing file's baseline lowered
// so its real count reads as a rise · the baseline total lowered · the DEEP regex pointed at a
// directory that does not exist (fires the population arm BEFORE the coverage arms can go vacuous,
// which is the point of putting it first) · a pinned route removed from the baseline. Five more for
// the relative half: dropping it entirely, i.e. restoring the original defect (fires the population
// arm and the named-consumer arm) · the resolver losing its `..` handling, so every relative
// specifier silently lands outside the engine (same two arms — a resolver that fails quietly looks
// identical to no relative imports, which is the whole hazard) · the `distinct_modules` baseline
// lowered · the alias and relative baselines shifted by 50 with the TOTAL unchanged, proving a drop
// in one half cannot pay for a rise in the other · the pinned relative script deleted from the
// baseline. Two more from code review: the barrel check removed from `classify`, so a relative
// barrel folds back into the deep count (fires THREE arms, including the barrel arm itself —
// which is the proof the de-hollowing worked, because the vacuous version passed this exact
// mutation) · the dynamic half dropped (fires the population arm on its own floor).
//
// ⚠️ It runs under `npm run test`, so it is already inside `verify:ci` — no workflow change.
import { describe, it, expect } from 'vitest'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { execSync } from 'node:child_process'
import BASELINE from './__fixtures__/engineConsumerBaseline.json'

const ROOT = join(__dirname, '..', '..')

/** ⚠️ REUSED, NOT RE-DECLARED. `enginePurity.test.ts` owns this list; a second copy would be the
 *  `DELOAD-OWNER-01` shape in the pair of gates that guard opposite directions of one boundary. */
const ENGINE_DIRS = BASELINE.engine_dirs as readonly string[]

/** `@/lib/plan/x`, `@/lib/coaching/x`, `@/lib/engine/x` — a module INSIDE the engine. */
const DEEP = /from '@\/(lib\/(?:plan|coaching|engine)\/[A-Za-z0-9_/.-]+)'/g
/**
 * 🔴 RELATIVE IMPORTS COUNT TOO, AND LEAVING THEM OUT HID 45% OF THE SURFACE
 * (`ENGINE-SURFACE-RELATIVE-BLIND-01`, 2026-11-30 — a defect in this gate, one day old).
 *
 * `DEEP` matches the `@/` alias only. **`scripts/` does not use the alias** — every one of its
 * engine consumers writes `../lib/plan/x` — so the first cut of this gate reported
 * **152 files / 521 imports / 168 modules** when the tree held **262 / 945 / 198**. The miss
 * was **+108 files, +423 imports, +31 modules**, and two of the 31 modules reachable ONLY by a
 * relative import are coaching DOCTRINE (`sessionCatalogueData`, `sessionFormat`).
 *
 * 🔑 It is not untidiness: `ENGINE-PACKAGE-01` is gated on this number — *"the surface comes
 * down before the folder moves, or N modules freeze as the package's public API"* — and the
 * figure the decision rested on was 55% of the truth, quoted in the ADR, the contract, the
 * registry, two state blocks and a memory. **Fifth instance in one session of "a check's
 * population excludes the cases at risk", and the first inside my own new gate.**
 */
const REL = /from '(\.\.?\/[A-Za-z0-9_./-]+)'/g

/** Resolve a relative specifier against its importer, repo-root-relative, extension stripped.
 *  ⚠️ No filesystem probe: a specifier that does not land in an engine dir is simply not ours,
 *  and `inEngine` is the only test applied. */
function resolveRelative(from: string, spec: string): string {
  const out: string[] = []
  for (const part of `${from.split('/').slice(0, -1).join('/')}/${spec}`.split('/')) {
    if (part === '.' || part === '') continue
    else if (part === '..') out.pop()
    else out.push(part)
  }
  return out.join('/').replace(/\.tsx?$/, '')
}
/** `@/lib/plan` itself — the barrel. Counted apart: `engineContract` records that it is not pure. */
const BARREL = /from '@\/(lib\/plan|lib\/coaching|lib\/engine)'/g
/**
 * 🔴 A DYNAMIC IMPORT IS AN IMPORT, AND EVERY PATTERN ABOVE REQUIRES THE WORD `from`
 * (code review, 2026-11-30). `await import('@/lib/plan/ruleEngine')` and
 * `await import('../lib/plan/engine')` reach as deep as any static import, and neither regex
 * could see them: **3 live instances**, with `scripts/verify-parity.ts` absent from the
 * population ENTIRELY — so a brand-new dynamic-import consumer sailed past the "no new file
 * appears" arm. **Third spelling of one import in one gate**, which is why each spelling now
 * carries its own non-empty assertion instead of sharing a combined floor.
 */
const DYN = /\bimport\(\s*['"]([^'"]+)['"]\s*\)/g

const inEngine = (f: string) => ENGINE_DIRS.some(d => f.startsWith(`${d}/`) || f === `${d}.ts`)

const SURVEY = (() => {
  // From git, never `readdirSync`: an untracked scratch file is not a consumer.
  const tracked = execSync('git ls-files', { cwd: ROOT, encoding: 'utf8' }).trim().split('\n')
  const consumers = tracked.filter(f => /\.(ts|tsx)$/.test(f) && !f.includes('.test.') && !inEngine(f))
  const deepByFile: Record<string, number> = {}
  const modules = new Set<string>()
  let barrelCount = 0
  let aliasImports = 0
  let relativeImports = 0
  let dynamicImports = 0
  for (const f of consumers) {
    let t: string
    try { t = readFileSync(join(ROOT, f), 'utf8') } catch { continue }
    let n = 0
    // ⚠️ `Array.from`, never a for-of over `matchAll` — `tsc` rejects the iterator without
    // `downlevelIteration` while `vitest` runs it happily, which is CLAUDE.md § TypeScript's
    // recorded gotcha and the fourth green-vitest-on-a-tsc-rejected-file of this session.
    for (const h of Array.from(t.matchAll(DEEP))) { modules.add(h[1] as string); n++; aliasImports++ }
    barrelCount += Array.from(t.matchAll(BARREL)).length
    /**
     * One classifier for every non-alias specifier, so the three spellings cannot disagree about
     * what counts as the engine.
     *
     * 🔴 THE BARREL CHECK IS FIRST, AND IT IS WHY THIS IS A FUNCTION (code review, 2026-11-30).
     * `inEngine('lib/plan/')` is TRUE — `'lib/plan/'.startsWith('lib/plan/')` — so a relative
     * barrel import (`from '../lib/plan'`) resolved to `lib/plan` and was counted as a DEEP
     * import, adding the barrel itself to `modules`. **2 live instances**, inflating the headline
     * to 944/199 where the truth is 942/198, while `barrelCount` under-reported 32 against 34.
     * **This file says in as many words that the barrel is counted apart, and the derivation
     * folded it in** — the arm that should have caught it was vacuous (see below).
     */
    const classify = (spec: string): 'deep' | 'barrel' | 'none' => {
      const r = spec.startsWith('.') ? resolveRelative(f, spec)
        : spec.startsWith('@/') ? spec.slice(2).replace(/\.tsx?$/, '')
        : null
      if (r === null) return 'none'
      if (ENGINE_DIRS.includes(r)) return 'barrel'
      if (!inEngine(`${r}.ts`) && !inEngine(`${r}/`)) return 'none'
      modules.add(r)
      return 'deep'
    }
    // The relative half: a `./sibling` inside `app/` costs nothing, an `../lib/plan/x` counts.
    for (const h of Array.from(t.matchAll(REL))) {
      const k = classify(h[1] as string)
      if (k === 'deep') { n++; relativeImports++ } else if (k === 'barrel') barrelCount++
    }
    // The dynamic half, in BOTH spellings — `import('@/lib/...')` and `import('../lib/...')`.
    for (const h of Array.from(t.matchAll(DYN))) {
      const k = classify(h[1] as string)
      if (k === 'deep') { n++; dynamicImports++ } else if (k === 'barrel') barrelCount++
    }
    if (n) deepByFile[f] = n
  }
  return { consumers, deepByFile, modules, barrelCount, aliasImports, relativeImports, dynamicImports }
})()

// Re-baselining: `ZONNA_WRITE_CONSUMER_BASELINE=1 npx vitest run lib/plan/engineConsumerSurface.test.ts`,
// with the reason in the commit and never to turn this green. Env-gated inside the test rather
// than a sibling script for the reason this file already gives about `ENGINE_DIRS`: a second
// derivation of the survey is the `DELOAD-OWNER-01` shape, and the two copies would drift.
//
// ⚠️ THE RATCHET ARMS SKIP WHILE WRITING, AND THEY HAVE TO (code review, 2026-11-30). They compare
// against the baseline that was IMPORTED at module load — the stale one — so the first cut wrote
// the correct file and then exited NON-ZERO, which reads as "the re-baseline failed". It had not.
// A documented command that reports failure on success is how someone learns to ignore its exit
// code, and this session has already paid twice for a discarded exit code.
const WRITING = process.env.ZONNA_WRITE_CONSUMER_BASELINE === '1'
/** A ratchet arm: meaningless during a write, since the comparison baseline is the old one. */
const ratchet = WRITING
  ? (name: string, _fn: () => void) => it.skip(`${name} (skipped: re-baselining)`, () => {})
  : it
if (WRITING) {
  const imports = Object.values(SURVEY.deepByFile).reduce((a, b) => a + b, 0)
  writeFileSync(join(__dirname, '__fixtures__', 'engineConsumerBaseline.json'), `${JSON.stringify({
    _why: (BASELINE as { _why: string })._why,
    engine_dirs: ENGINE_DIRS,
    measured: new Date().toISOString().slice(0, 10),
    totals: {
      files: Object.keys(SURVEY.deepByFile).length,
      deep_imports: imports,
      alias_imports: SURVEY.aliasImports,
      relative_imports: SURVEY.relativeImports,
      dynamic_imports: SURVEY.dynamicImports,
      distinct_modules: SURVEY.modules.size,
    },
    files: Object.fromEntries(Object.entries(SURVEY.deepByFile).sort(([a], [b]) => a < b ? -1 : 1)),
  }, null, 2)}\n`)
}

describe("ADR-027 B7 — the engine's consumer surface (ratchet)", () => {
  it('the population is the tree, and it is not empty', () => {
    // Every arm below is satisfied by finding nothing at all. The regexes are the fragile part:
    // a change to the import style would quietly empty this and the ratchet would read as paid down.
    expect(SURVEY.consumers.length, 'no consumer files — the glob or the engine-dir filter is broken')
      .toBeGreaterThanOrEqual(400)
    expect(Object.keys(SURVEY.deepByFile).length, 'no deep imports found at all — the DEEP regex has stopped matching')
      .toBeGreaterThanOrEqual(100)
    expect(SURVEY.modules.size, 'no engine modules resolved').toBeGreaterThanOrEqual(50)
    // 🔴 BOTH HALVES, SEPARATELY. A combined minimum is satisfied by either one alone, which is
    // exactly how this gate shipped blind to 423 imports: the alias half was healthy and the
    // relative half was zero, and one total could not tell them apart.
    //
    // ⚠️ DERIVED FROM THE BASELINE, NOT HARDCODED (code review, 2026-11-30). The first cut used a
    // flat 300 per half, which fails with a FALSE CAUSE — "the regex has stopped matching" —
    // precisely when B7 SUCCEEDS in reducing the relative half below 300. Half the declared
    // baseline separates "the mechanism is broken" (a broken resolver returns ~0) from "the work
    // is being done", and it moves down with the baseline instead of against it.
    const t = BASELINE.totals as { alias_imports: number; relative_imports: number; dynamic_imports: number }
    expect(SURVEY.aliasImports, 'the `@/lib/...` half has collapsed — the DEEP regex has stopped matching')
      .toBeGreaterThanOrEqual(Math.floor(t.alias_imports / 2))
    expect(SURVEY.relativeImports, 'the relative half has collapsed — REL or resolveRelative has stopped '
      + 'working, which is ENGINE-SURFACE-RELATIVE-BLIND-01 reopening')
      .toBeGreaterThanOrEqual(Math.floor(t.relative_imports / 2))
    expect(SURVEY.dynamicImports, 'the dynamic half has collapsed — DYN has stopped matching')
      .toBeGreaterThanOrEqual(Math.floor(t.dynamic_imports / 2))
  })

  it('🔑 a known RELATIVE consumer is in the population, by name', () => {
    // A minimum can be met by the wrong files. `scripts/` is the whole relative half and does not
    // use the `@/` alias, so one script pinned by name is the cheapest proof the resolver works on
    // the shape that was missed — and it fails loudly if that file stops importing the engine
    // rather than passing on an empty slice.
    const f = 'scripts/audit-plan-quality.ts'
    expect(SURVEY.deepByFile[f], `${f} imports the engine by relative path and must be counted`)
      .toBeGreaterThan(0)
    expect((BASELINE.files as Record<string, number>)[f], `${f} is missing from the baseline`)
      .toBeGreaterThan(0)
    // And the resolver must not be matching every relative import: a sibling inside `app/` is not
    // an engine import, so a file with only those must be absent.
    expect(resolveRelative('scripts/x.ts', '../lib/plan/ruleEngine')).toBe('lib/plan/ruleEngine')
    expect(resolveRelative('app/api/y/route.ts', './helper')).toBe('app/api/y/helper')
  })

  ratchet('🔴 no file imports MORE of the engine than its baseline, and no new file appears', () => {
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

  ratchet('📐 the totals are the measured ones, and they may only fall', () => {
    const files = Object.keys(SURVEY.deepByFile).length
    const imports = Object.values(SURVEY.deepByFile).reduce((a, b) => a + b, 0)
    const t = BASELINE.totals as {
      files: number; deep_imports: number; alias_imports: number
      relative_imports: number; dynamic_imports: number; distinct_modules: number
    }
    expect(files, `consumer files with a deep engine import: ${files} against a baseline of ${t.files}`)
      .toBeLessThanOrEqual(t.files)
    expect(imports, `deep engine imports: ${imports} against a baseline of ${t.deep_imports}`)
      .toBeLessThanOrEqual(t.deep_imports)
    // 🔑 THE MODULE COUNT IS THE ONE `ENGINE-PACKAGE-01` IS ACTUALLY GATED ON, and it was not
    // asserted at all until 2026-11-30. A file importing one module ten times adds no public API;
    // ten files importing ten modules do. **The number that freezes is the DISTINCT count.**
    expect(SURVEY.modules.size, `distinct engine modules reachable from outside: ${SURVEY.modules.size} `
      + `against a baseline of ${t.distinct_modules}. This is the figure that becomes the package's `
      + 'public API surface.').toBeLessThanOrEqual(t.distinct_modules)
    // Each half may fall independently; neither may rise. Held apart so a drop in one cannot pay
    // for a rise in the other — the per-file ratchet's own argument, applied to the split.
    expect(SURVEY.aliasImports).toBeLessThanOrEqual(t.alias_imports)
    expect(SURVEY.relativeImports).toBeLessThanOrEqual(t.relative_imports)
    expect(SURVEY.dynamicImports).toBeLessThanOrEqual(t.dynamic_imports)
  })

  it('🔑 reconciles with the adjacent register — the two files `engineContract` pins are in here', () => {
    // CLAUDE.md § completion claims, rule 5: "if another file tracks the same objects by a different
    // measure, report both counts and explain any gap." `engineContract.test.ts` counts MODULES for
    // two routes; this counts IMPORTS for the tree. Different measures of one boundary, so the two
    // must at least agree that those routes are consumers — a gap would mean one of us is wrong
    // about what the engine is.
    /**
     * 🔴 AND THIS ARM BROKE ON 2026-12-04 WHEN THE THING IT RECONCILES SUCCEEDED. It asserted both
     * pinned routes have `> 0` deep imports — reasonable while B7 was in progress, and FALSE the
     * moment a route reaches B7's exit. `ENGINE-DB-REACH-STRUCTURAL-01` took `generate-plan` to
     * ZERO, so `deepByFile[f]` and `BASELINE.files[f]` were both `undefined` and the arm threw a
     * TypeError rather than failing a claim.
     *
     * 🔑 **A reconciliation must survive the success of what it reconciles.** The real claim is
     * that the two gates AGREE about each route, including agreeing it has none: so compare the
     * two readings to each other, and let zero be a legitimate value on both sides.
     */
    for (const f of ['app/api/generate-plan/route.ts', 'app/api/adjust-plan/route.ts']) {
      const live = SURVEY.deepByFile[f] ?? 0
      const based = (BASELINE.files as Record<string, number>)[f] ?? 0
      expect(live, `${f}: the live survey (${live}) and the baseline (${based}) disagree`).toBe(based)
      // A route at zero must be absent from the baseline, not present with a 0 — the baseline is a
      // register of consumers, and a 0 entry would be a consumer that is not one.
      if (live === 0) {
        expect(Object.prototype.hasOwnProperty.call(BASELINE.files, f),
          `${f} has no deep imports, so it must be ABSENT from the baseline, not listed at 0`).toBe(false)
      }
    }
  })

  it('🔻 the barrel is counted and NOT folded in, and the reason is recorded', () => {
    // `engineContract.test.ts`: the barrel is counted separately "because the barrel is NOT pure".
    // Folding it into the deep count would make `@/lib/plan` look like 32 more violations when it is
    // the nearest thing the engine currently has to a public entry — the opposite of the truth.
    expect(SURVEY.barrelCount, 'no barrel imports found — the BARREL regex has stopped matching')
      .toBeGreaterThan(0)
    // 🔴 THIS ARM WAS VACUOUS AND IT IS THE ONE THAT SHOULD HAVE CAUGHT THE FOLD-IN
    // (code review, 2026-11-30). It read
    // `Object.keys(deepByFile).every(f => !/from '@\/lib\/plan'/.test(f))` — testing an IMPORT
    // regex against FILE PATHS, which is unconditionally true. So it passed while the relative
    // barrel WAS being folded into the deep count, which is exactly what it exists to forbid.
    // **A hollow arm is worse than no arm: it reads as coverage.**
    expect(SURVEY.modules.has('lib/plan'), 'the barrel must not appear as a deep MODULE').toBe(false)
    expect(ENGINE_DIRS.some(d => SURVEY.modules.has(d)),
      'no engine DIRECTORY may appear in the module set — that is the barrel, counted apart')
      .toBe(false)
    // And the classifier must say so directly, in both spellings a barrel can be written.
    expect(SURVEY.barrelCount, 'the relative barrel imports must be counted here, not as deep')
      .toBeGreaterThanOrEqual(2)
  })
})
