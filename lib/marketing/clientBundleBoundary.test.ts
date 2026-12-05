import { describe, it, expect } from 'vitest'
import { readFileSync, existsSync } from 'node:fs'
import { execSync } from 'node:child_process'
import { join } from 'node:path'

/**
 * BUNDLE-BOUNDARY-01 — the rule engine may not cross into a client bundle.
 *
 * ⚠️ THIS REGRESSED TWICE IN ONE SITTING AND BOTH TIMES I FOUND IT BY
 * MEASURING, NOT BY LOOKING. Rendering the app's real screens in the
 * marketing device still (DESIGN-V3) means the marketing page touches
 * modules the app uses, and two of those edges dragged the whole plan
 * engine into the browser:
 *
 *   1. `PlanCalendar` imported `getCurrentWeekIndex` from the `@/lib/plan`
 *      BARREL, which also exports `savePlanForUser` and therefore imports
 *      the invariants engine, the zod schema, the ops recorder and the
 *      charity re-anchor. Homepage First Load JS: **110 kB -> 249 kB.**
 *   2. `PhoneFrame.tsx` imported `buildDemoPlanScreen` so it could read the
 *      week count. `TabbedPhone` is `'use client'` and imports `TodayStill`
 *      from that file — and a client import pulls the whole MODULE graph,
 *      not the symbol. **114 kB -> 251 kB**, and the component I suspected
 *      (the race arc) turned out to be innocent: stubbing it changed nothing
 *      because the edge was two files away.
 *
 * ⚠️ NEITHER SHOWED UP IN ANY TEST, ANY TYPE ERROR, OR ANY SCREENSHOT. The
 * page looked perfect at 251 kB. A silent 2.2x on the one page where crawl
 * budget and Lighthouse actually matter is exactly the class this repo keeps
 * writing down: correct output, wrong cost, nothing watching.
 *
 * So this walks the import graph from every `'use client'` file and fails if it can reach a banned
 * module.
 *
 * 🔴 AND IT COULD NOT FIRE AT ALL UNTIL 2026-12-02 (`BUNDLE-BOUNDARY-INERT-01`), FOUND WHILE
 * DESIGNING ADR-027 B7 STEP 2's INDEX. Two independent defects, either of which alone hid it:
 *
 *   1. **Four of the five `BANNED` paths could never match.** They were written with no
 *      extension — `lib/plan/ruleEngine` — while `resolve()` probes `['', '.ts', '.tsx', …]` and
 *      returns `lib/plan/ruleEngine.ts`, so `graph.has(b.path)` was permanently false. Only
 *      `lib/plan.ts`, the one entry written WITH its extension, could ever fire. 📐 As written the
 *      five rules found **0** reaches; against what the resolver actually returns, **19**.
 *   2. **The population was ONE file against 111.** `entries` was a literal
 *      `['components/marketing/TabbedPhone.tsx']` — and the sentence above claimed *"every
 *      `'use client'` file under `components/marketing/`"*, which was **also** untrue: there are
 *      three. That one file reaches none of the banned modules, so the single working rule caught
 *      nothing either.
 *
 * 🔑 THE FIX FOR DEFECT 1 IS ONE DERIVATION, NOT A CORRECTED SECOND COPY. A banned path is now
 * resolved through the SAME `resolve()` the walker uses, so the two cannot disagree about what
 * `lib/plan/ruleEngine` names — and `bannedResolved` FAILS if a banned path resolves to nothing,
 * because a rule aimed at a file that does not exist is the inert gate this item is.
 *
 * 📐 THE 19 ARE A DECLARED, MAY-ONLY-FALL REGISTER AND NOT A BUILD BREAK. The chain is
 * STRUCTURAL: reading a stored plan goes through `validateStoredPlan` -> `invariants` ->
 * `ruleEngine`, so these are not stray imports to delete. Failing the build 19 times would get
 * this gate reverted inside the hour, which this repo records four times as equal to having no
 * guard. A 20th entry fails; a file not in the register may not appear.
 *
 * 🔻 WHAT IT DOES NOT PROVE: no bundle bytes were measured on 2026-12-02. The claim is a VALUE
 * edge in the import graph (`import type` is dropped, deliberately) — exactly what this gate
 * exists to forbid — and the cost is the two measurements above. Whether the bundler happens to
 * shake any of it out today is unmeasured, and a boundary should not rest on the bundler's mood.
 */

const ROOT = process.cwd()

/** Modules no marketing client component may reach, and why. */
const BANNED: { path: string; why: string }[] = [
  { path: 'lib/plan/ruleEngine', why: 'the plan generator — generate on the server and pass data' },
  // ADR027-B4Y-BUILD-PLAN: the generator's body now lives here, reachable WITHOUT `ruleEngine`; banning only the old
  // path would let a client import the whole generator past this gate.
  { path: 'lib/engine/planner/buildPlan', why: 'the plan generator body (ADR-027 L3) — generate on the server and pass data' },
  { path: 'lib/plan/wallClock', why: 'the clock owner; it imports L3 recalibration, so a client import would ship the re-pricer (ADR-027 B4z)' },
  { path: 'lib/plan/ruleGeneration', why: 'the generation entry and its onset/deload search (ADR-027 B4z) — generate on the server and pass data' },
  { path: 'lib/plan.ts', why: 'the plan BARREL: it re-exports fetch/save, which pull invariants + zod. Import lib/plan/weekResolution instead' },
  { path: 'lib/plan/invariants', why: 'the validator runs on generated plans, never in a browser' },
  { path: 'lib/plan/schema', why: 'the zod plan schema' },
  { path: 'lib/marketing/demoPlanScreen', why: 'it calls generateRulePlan — take its OUTPUT as a prop' },
  // ADR-027 B7 step 2's index (`ADR027-B7-ENGINE-INDEX`, 2026-12-03). A barrel over the WHOLE
  // engine: `runEngine` reaches `ruleEngine`, `invariants` and the zod schema, so one `'use
  // client'` file importing `@/lib/engine` is the 110 kB -> 249 kB regression at the top of this
  // file, with a shorter path to it. 🔑 It is banned BEFORE anything client-side has ever imported
  // it — the cheapest moment, and the opposite of how the four rules above were added, which was
  // after the fact and then could not fire for the life of the file.
  { path: 'lib/engine/index.ts', why: 'the engine API barrel: it reaches the whole engine. Call it from a route or a server component and pass the result down' },
]

function resolve(spec: string, fromFile: string): string | null {
  let base: string
  if (spec.startsWith('@/')) base = join(ROOT, spec.slice(2))
  else if (spec.startsWith('.')) base = join(ROOT, fromFile, '..', spec)
  else return null // node_modules — not ours to police here
  for (const ext of ['', '.ts', '.tsx', '/index.ts', '/index.tsx']) {
    if (existsSync(base + ext) && !existsSync(base + ext + '/')) return (base + ext).slice(ROOT.length + 1)
  }
  return null
}

/**
 * Import specifiers, with `import type` and inline `type` specifiers dropped:
 * a type-only edge is erased at compile time and drags nothing. That
 * distinction is load-bearing — `DemoBlockView` crosses this boundary as a
 * type on purpose.
 */
/** One import edge: the specifier, and the value names it takes (null = the whole module). */
type Edge = { spec: string; names: string[] | null }

function imports(src: string): Edge[] {
  const out: Edge[] = []
  /**
   * 🔴 THREE SPELLINGS, AND THE FIRST TWO WERE ADDED BY CODE REVIEW ON 2026-12-02 — the first cut
   * of the `BUNDLE-BOUNDARY-INERT-01` repair matched `import … from` ONLY.
   *
   *   - `export { x } from './y'` is a re-export: the module is loaded exactly as an import loads
   *     it. **`lib/plan.ts:58` already has one**, and ADR-027 B7 step 2's deliverable is a
   *     BARREL — a file made of re-exports — so the gate guarding the barrel would have gone
   *     blind on the day the barrel shipped.
   *   - `await import('@/lib/strava')` reaches just as deep. **Live at
   *     `DashboardClient.tsx:2274`**, and that module reaches all four banned modules; worse, the
   *     PAID arm below would have read the resulting absence as debt DISCHARGED.
   *
   * ⚠️ `engineConsumerSurface.test.ts` records the identical lesson — *"third spelling of one
   * import in one gate"* — and this file was written without it. **Fix the pair, not the
   * instance**, and the pair is every gate that walks an import graph.
   */
  const STATIC = /^\s*(?:import|export)\s+(type\s+)?([\s\S]*?)from\s+['"]([^'"]+)['"]/gm
  const DYNAMIC = /\bimport\(\s*['"]([^'"]+)['"]\s*\)/g
  let m: RegExpExecArray | null
  while ((m = STATIC.exec(src))) {
    if (m[1]) continue                                   // `import type { X } from`
    const clause = m[2]
    // `import { type A, type B } from` is also fully erased.
    const named = clause.match(/\{([\s\S]*)\}/)
    // `import {} from 'x'` names nothing and is NOT erased: it still evaluates the module, so it is
    // a whole-module edge (code review of ADR027-B7-DOORS), never a type-only one to skip.
    if (named && !named[1].trim()) { out.push({ spec: m[3], names: null }); continue }
    if (named && !/(^|,)\s*(?!type\s)[A-Za-z_$]/.test(named[1]) && !/^\s*[A-Za-z_$][\w$]*\s*,/.test(clause)) continue
    // The VALUE names imported, by their exported spelling, or null when the edge takes the module
    // whole (a default, a namespace, `export * from`, or a side-effect import).
    const names = named && !/^\s*[A-Za-z_$][\w$]*\s*,/.test(clause) && !/\*/.test(clause)
      ? named[1].split(',').map(x => x.trim()).filter(x => x && !x.startsWith('type '))
          .map(x => x.split(/\s+as\s+/)[0].trim())
      : null
    out.push({ spec: m[3], names })
  }
  while ((m = DYNAMIC.exec(src))) out.push({ spec: m[1], names: null })
  return out
}

// ⚠️ `Array.from`, never `[...map.keys()]` — the repo tsconfig target makes
// a spread over a Map/Set iterator a hard type error. Documented in
// CLAUDE.md and it still caught me; `npx tsc --noEmit` passed and only
// `npm run verify` failed, which is the check that matters.
/**
 * 📐 ADR-027 B7 step 4 (`ADR027-B7-DOORS`, 2026-12-05): the engine's BROWSER door. Client files
 * import the engine only through it, so walking it whole would report every client file as reaching
 * everything the door re-exports, which is false of the bundle and would make this gate useless.
 */
const CLIENT_DOOR = 'lib/engine/client.ts'
let doorCache: Map<string, string> | null = null
/** Exported name → the module the door re-exports it from, read from the door's own source. */
function clientDoorMap(): Map<string, string> {
  if (doorCache) return doorCache
  const map = new Map<string, string>()
  const src = readFileSync(join(ROOT, CLIENT_DOOR), 'utf8')
  for (const m of Array.from(src.matchAll(/^export\s+(type\s+)?\{([^}]*)\}\s*from\s+['"]([^'"]+)['"]/gm))) {
    if (m[1]) continue
    const target = resolve(m[3], CLIENT_DOOR)
    if (!target) continue
    for (const raw of m[2].split(',')) {
      const x = raw.trim(); if (!x || x.startsWith('type ')) continue
      const parts = x.split(/\s+as\s+/)
      map.set((parts[1] ?? parts[0]).trim(), target)
    }
  }
  return (doorCache = map)
}

function reach(entry: string): Map<string, string[]> {
  const seen = new Map<string, string[]>()
  const walk = (file: string, path: string[]) => {
    if (seen.has(file)) return
    seen.set(file, path)
    const abs = join(ROOT, file)
    if (!existsSync(abs)) return
    for (const { spec, names } of imports(readFileSync(abs, 'utf8'))) {
      const next = resolve(spec, file)
      if (!next) continue
      // The browser door is walked BY NAME: a file importing two names from it reaches those names'
      // declaring modules and nothing else, which is what webpack ships because `next.config.js`
      // marks the door `sideEffects: false` (asserted below). An unknown name, or a whole-module
      // edge, walks the door entire, so a mistake here can only make the gate stricter.
      if (next === CLIENT_DOOR && names && names.length) {
        const door = clientDoorMap()
        for (const n of names) {
          const target = door.get(n)
          if (target) walk(target, [...path, `${CLIENT_DOOR} {${n}}`, target])
          else walk(next, [...path, next])
        }
        continue
      }
      walk(next, [...path, next])
    }
  }
  walk(entry, [entry])
  return seen
}

/**
 * Every banned path, resolved through the walker's OWN `resolve()`. One derivation: a list of
 * hand-spelled paths that must match the resolver's output is two derivations, and they drifted
 * for as long as this file existed.
 */
const bannedResolved: { path: string; why: string; raw: string }[] = BANNED.map(b => {
  // Resolved as if imported from the repo root, which is how `@/`-style paths land.
  const r = resolve(`@/${b.path.replace(/\.tsx?$/, '')}`, 'x.ts')
  return { path: r ?? '', why: b.why, raw: b.path }
})

/**
 * 📐 THE REGISTER, MEASURED 2026-12-02: every `'use client'` entry that reaches a banned module,
 * and how many it reaches. Each one is a file that should STOP reaching it, not one allowed to —
 * the same reading as `enginePurityBaseline.json`'s `_why`.
 *
 * ⚠️ The count may FALL and may not RISE, and a file absent from here may not appear. Nothing is
 * exempt: `components/marketing/TabbedPhone.tsx` is deliberately NOT listed, so the zero-tolerance
 * guarantee this gate shipped with is unchanged and now covers 110 more files.
 *
 * 🔑 Not a to-do list of 19 deletions: `validateStoredPlan` -> `invariants` -> `ruleEngine` is the
 * plan-READ path, so clearing these is ADR-027 § B7 decision 3's browser door, its own brick.
 */
const CLIENT_REACH_BASELINE: Record<string, readonly string[]> = {
  // Derived, never hand-typed: `ZONNA_PRINT_CLIENT_REACH=1 npx vitest run lib/marketing/clientBundleBoundary.test.ts`
  // prints this block. Paste it with the reason in the commit, and never to turn the gate green.
  //
  // 📐 20 entries of 118 client files, 2026-12-02. 🔑 THE 19 -> 20 DELTA IS ATTRIBUTED: it is
  // entirely the POPULATION widening (`lib/widget/useWidgetSync.ts`, which `app components` could
  // not see). Measured both ways, the two new edge spellings — `export … from` and dynamic
  // `import()` — add **zero** entries today. They are latent and they are the point: ADR-027 B7
  // step 2's index is a barrel made of `export … from`, so without them this gate would go blind
  // the day it is needed. *A declared limit with no live example is the dangerous kind.*
  //
  // 📐 20 -> 11 entries, 2026-12-05 (ADR027-B7-DOORS). Nine entries PAID, none re-baselined away: the
  // walker now follows `@/lib/engine/client` BY NAME to the module that declares each name, which is
  // what webpack does once `next.config.js` marks the door side-effect free. Measured, same tree, the
  // rule off: /preferences-preview 139 kB -> 301 kB. ⚠️ Each surviving entry now lists the planner
  // path too, because `lib/plan/ruleEngine` stopped holding code (B4z) and the walk reaches the
  // modules it moved to. The survivors import a NAME that genuinely lives in the planner.
  'app/dashboard/DashboardClient.tsx': ['lib/plan/ruleEngine', 'lib/engine/planner/buildPlan', 'lib/plan/wallClock', 'lib/plan/ruleGeneration', 'lib/plan.ts', 'lib/plan/invariants', 'lib/plan/schema'],
  'app/dashboard/GeneratePlanScreen.tsx': ['lib/plan/ruleEngine', 'lib/engine/planner/buildPlan', 'lib/plan/wallClock', 'lib/plan/ruleGeneration', 'lib/plan/invariants'],
  'components/dashboard/MeScreen.tsx': ['lib/plan/ruleEngine', 'lib/engine/planner/buildPlan', 'lib/plan/wallClock', 'lib/plan/ruleGeneration', 'lib/plan.ts', 'lib/plan/invariants', 'lib/plan/schema'],
  'components/shared/ModifyPlanSheet.tsx': ['lib/plan/ruleEngine', 'lib/engine/planner/buildPlan', 'lib/plan/wallClock', 'lib/plan/ruleGeneration', 'lib/plan/invariants'],
  'components/shared/PlanHeroMetrics.tsx': ['lib/plan/ruleEngine', 'lib/engine/planner/buildPlan', 'lib/plan/wallClock', 'lib/plan/ruleGeneration', 'lib/plan/invariants'],
  'components/strava/StravaPanel.tsx': ['lib/plan/ruleEngine', 'lib/engine/planner/buildPlan', 'lib/plan/wallClock', 'lib/plan/ruleGeneration', 'lib/plan.ts', 'lib/plan/invariants', 'lib/plan/schema'],
  // Preview pages; PREVIEW-PAGE-UNGUARDED-01 still applies to the unguarded ones.
  'app/copy-preview/page.tsx': ['lib/plan/ruleEngine', 'lib/engine/planner/buildPlan', 'lib/plan/wallClock', 'lib/plan/ruleGeneration', 'lib/plan.ts', 'lib/plan/invariants', 'lib/plan/schema'],
  'app/post-run-preview/page.tsx': ['lib/plan/ruleEngine', 'lib/engine/planner/buildPlan', 'lib/plan/wallClock', 'lib/plan/ruleGeneration', 'lib/plan.ts', 'lib/plan/invariants', 'lib/plan/schema'],
  'app/staged-preview/page.tsx': ['lib/plan/ruleEngine', 'lib/engine/planner/buildPlan', 'lib/plan/wallClock', 'lib/plan/ruleGeneration', 'lib/plan/invariants'],
  'app/strength-preview/page.tsx': ['lib/plan/ruleEngine', 'lib/engine/planner/buildPlan', 'lib/plan/wallClock', 'lib/plan/ruleGeneration', 'lib/plan/invariants'],
  'app/wizard-preview/page.tsx': ['lib/plan/ruleEngine', 'lib/engine/planner/buildPlan', 'lib/plan/wallClock', 'lib/plan/ruleGeneration', 'lib/plan/invariants'],
}

/**
 * Every `'use client'` file, from git — an untracked scratch component is not a surface.
 *
 * ⚠️ `lib` AND `packages` ARE IN THE POPULATION, ADDED BY CODE REVIEW 2026-12-02. The first cut
 * globbed `app components` while this file's own header claimed *"every `'use client'` file"* —
 * **the doc overstating the code, which is the exact defect this repair was written to fix, made
 * again in the repair.** 📐 Seven `'use client'` files live under `lib/`, and
 * `lib/widget/useWidgetSync.ts` reaches four banned modules.
 */
function clientEntries(): string[] {
  return execSync('git ls-files app components lib packages types', { cwd: ROOT, encoding: 'utf8' })
    .trim().split('\n')
    .filter(f => /\.tsx?$/.test(f) && !f.includes('.test.'))
    .filter(f => {
      try { return /^\s*['"]use client['"]/m.test(readFileSync(join(ROOT, f), 'utf8')) } catch { return false }
    })
}

/** The live population size, so the floor below can sit just under it rather than at a round number. */
const LIVE_ENTRIES = 118

describe('BUNDLE-BOUNDARY-01 — the engine stays on the server', () => {
  const entries = clientEntries()

  /**
   * ONE graph walk per entry, shared by both arms, computed LAZILY ON FIRST USE.
   *
   * ⚠️ TWO COST DEFECTS, AND THE SECOND ONE IS THE INTERESTING ONE.
   *  1. The first cut called `reach(entry)` inside a `.filter()` predicate, so the PAID arm walked
   *     the graph once per banned module — 5 walks per register entry (code review, 2026-12-02).
   *  2. The fix for (1) built the map in the `describe` BODY, which runs at COLLECTION time. 📐
   *     Measured: `check:slow` went from exit 0 on clean HEAD to **exit 1 naming two STEP CHANGES
   *     in files this brick does not touch** (`refusalCoherence` 5692 -> 6754 ms,
   *     `anchorBandFlip` 1831 -> 2891 ms). Those two files are byte-identical at HEAD, and
   *     isolated they run identically — so the cost was ~600 ms of synchronous collection-time
   *     work perturbing worker scheduling across a 6-worker pool, which is precisely the cause
   *     `ADR027-B7-PRESENTATION-OUT` measured the day before and which the load normalisation
   *     cannot see.
   *
   * 🔑 So the work lives inside the arms, where the reporter attributes it to this file instead of
   * to whoever shared a worker with it. **Re-baselining `check:slow` would have turned the gate
   * green while leaving the cause in place**, and this repo's rule is that a ratchet never moves
   * without a measurement.
   */
  let cached: Map<string, { raw: string; why: string; via: string[] }[]> | null = null
  const reached = () => {
    if (cached) return cached
    cached = new Map()
    for (const entry of entries) {
      const graph = reach(entry)
      const hits = bannedResolved
        .filter(b => b.path && graph.has(b.path))
        .map(b => ({ raw: b.raw, why: b.why, via: graph.get(b.path)! }))
      if (hits.length) cached.set(entry, hits)
    }
    if (process.env.ZONNA_PRINT_CLIENT_REACH) {
      const lines = Array.from(cached).sort(([a], [b]) => a.localeCompare(b))
        .map(([e, h]) => `  '${e}': [${h.map(x => `'${x.raw}'`).join(', ')}],`)
      // eslint-disable-next-line no-console
      console.log(`\nLIVE_ENTRIES = ${entries.length}\nCLIENT_REACH_BASELINE (${cached.size} entries):\n${lines.join('\n')}\n`)
    }
    return cached
  }

  it('🔴 every BANNED path resolves to a real file — a rule aimed at nothing is an inert rule', () => {
    // THE ARM THIS ITEM IS. Four of five were unresolvable for the life of the file.
    const dead = bannedResolved.filter(b => !b.path).map(b => b.raw)
    expect(dead, dead.length
      ? `BANNED names ${dead.length} path(s) that resolve to no file: ${dead.join(', ')}.\n`
        + 'A banned path the walker can never produce is a rule that cannot fire.'
      : 'ok').toEqual([])
  })

  it('the population is every client component, not a hand-typed list', () => {
    /**
     * 📐 THE FLOOR SITS JUST UNDER LIVE, which is CLAUDE.md's rule and the first cut broke it:
     * `> 100` against a live 111 let a **9% collapse** pass the arm whose only job is to catch a
     * collapse — `feedback_a_threshold_cannot_see_a_missing_member` in the gate I was repairing.
     */
    expect(entries.length, `only ${entries.length} 'use client' entries found — the population broke`)
      .toBeGreaterThan(LIVE_ENTRIES - 3)
    expect(entries).toContain('components/marketing/TabbedPhone.tsx')
    expect(entries).toContain('components/dashboard/TodayScreen.tsx')
    expect(entries).toContain('lib/widget/useWidgetSync.ts')   // the half `app components` could not see
  })

  it('🔴 no client component reaches the plan engine beyond its registered debt', () => {
    const risen: string[] = []
    for (const [entry, hits] of Array.from(reached())) {
      const allowed = CLIENT_REACH_BASELINE[entry] ?? []
      /**
       * 🔑 SETS, NOT COUNTS (code review, 2026-12-02). The first cut compared `hits.length >
       * allowed`, so **swapping one banned edge for another inside a registered file passed both
       * arms** — `2 > 2` is false and `2 < 2` is false, and the register would have certified a
       * module it had never seen. A register keyed on a number cannot name what it permits.
       */
      /**
       * B4y moved the generator's body from `ruleEngine.ts` to `buildPlan.ts`, so every file registered as reaching
       * `ruleEngine` now ALSO reaches `buildPlan` — through it. That is the same edge seen by a second ban, not new debt,
       * so it is covered when the path runs through `ruleEngine.ts` and the register already names `ruleEngine`. A file
       * importing `buildPlan` DIRECTLY takes the shorter path, which does not, and fires.
       */
      // B4z: the same holds for `ruleGeneration.ts`, which `ruleEngine.ts` now re-exports `generateRulePlan` from.
      const sameDebtAsRuleEngine = (h: { raw: string; via: string[] }) =>
        ['lib/engine/planner/buildPlan', 'lib/plan/ruleGeneration', 'lib/plan/wallClock'].includes(h.raw)
        && allowed.includes('lib/plan/ruleEngine')
        && h.via.includes('lib/plan/ruleEngine.ts')
      const extra = hits.filter(h => !allowed.includes(h.raw) && !sameDebtAsRuleEngine(h))
      if (extra.length) {
        risen.push(`${entry} → reaches ${extra.map(h => h.raw).join(', ')}, not in its register\n`
          + extra.map(h => `      ${h.raw} — ${h.why}\n      via ${h.via.join('\n       -> ')}`).join('\n'))
      }
    }
    expect(risen, risen.length
      ? `A CLIENT COMPONENT REACHES SERVER-ONLY MODULES.\n\n${risen.join('\n\n')}\n\n`
        + 'Generate on the server and pass data down. ⚠️ Do NOT add it to the register — that is a\n'
        + 'list of files that should stop reaching, and it may only shrink.'
      : 'ok').toEqual([])
  })

  it('a register entry that has been PAID is removed, not left to rot', () => {
    const stale: string[] = []
    for (const [entry, allowed] of Object.entries(CLIENT_REACH_BASELINE)) {
      if (!entries.includes(entry)) { stale.push(`${entry}: no longer a 'use client' file — drop it`); continue }
      const hits = (reached().get(entry) ?? []).map(h => h.raw)
      const paid = allowed.filter(a => !hits.includes(a))
      if (paid.length) stale.push(`${entry}: no longer reaches ${paid.join(', ')} — drop it from the register`)
    }
    expect(stale, stale.length ? `CLIENT REACH REGISTER IS STALE.\n${stale.join('\n')}` : 'ok').toEqual([])
  })

  it('the walker actually resolves a deep graph, so an empty result means something', () => {
    // A green result is only evidence if the walk reached past the entry
    // file. The first cut of a check like this can pass by resolving nothing.
    const graph = reach('components/marketing/TabbedPhone.tsx')
    expect(graph.size, 'the import walk should reach well past the entry file').toBeGreaterThan(10)
    expect(Array.from(graph.keys())).toContain('components/training/PlanCalendar.tsx')
    expect(Array.from(graph.keys())).toContain('lib/plan/weekResolution.ts')
  })
})
