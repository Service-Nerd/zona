import { describe, it, expect } from 'vitest'
import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import BASELINE from './__fixtures__/enginePurityBaseline.json'

/**
 * ENGINE-PURITY-GATE-01 — the engine may not import the app.
 *
 * 🎯 THE GOAL, so this is not read as tidying. The founder intends to lift the coaching
 * engine out of the app and host it centrally, so the app calls it as a service, and
 * possibly to monetise it. **This file is not that extraction.** It makes the extraction
 * mechanical instead of a rebuild, and it pays for itself immediately: the purity below is
 * TRUE TODAY and was enforced by NOTHING.
 *
 * 📐 MEASURED 2026-10-14 before this existed. `lib/plan` is 98 files / ~79,000 lines and
 * `lib/coaching` 130 files, and between them they import `next/` ZERO times, `react` once,
 * `@/app/` zero and `@/components/` zero. Four files reach a Supabase client. That is a
 * boundary already standing; nobody had ever been stopped from walking through it.
 *
 * ⚠️ THIS GUARDS THE OPPOSITE DIRECTION FROM `BUNDLE-BOUNDARY-01`. That one stops the
 * ENGINE leaking into a CLIENT bundle (the homepage went 110 kB -> 249 kB when
 * `PlanCalendar` imported the `@/lib/plan` barrel). This one stops the APP leaking into the
 * ENGINE. Same discipline, opposite arrow, and neither substitutes for the other.
 *
 * ⚠️ THE BASELINE IS NOT A LIST OF EXCEPTIONS. Every entry is a file that should MOVE OUT
 * of the engine, not one that has earned its place inside it. Four of the five are leaves —
 * nothing in the engine imports them — so moving them is a path change, not a refactor. The
 * count may only fall; a new offender fails the build.
 */

// `lib/engine` (ADR-027 B1): the v2 contracts and the plan read model. Same boundary —
// the read model is what screens will import, so it must not import a screen.
const ENGINE_DIRS = ['lib/plan', 'lib/coaching', 'lib/engine']

/** What the engine may not reach for, and why each one matters once it is a service. */
const FORBIDDEN: ReadonlyArray<{ pattern: RegExp; what: string; why: string }> = [
  { pattern: /from\s+['"]next\//, what: 'next/',
    why: 'a hosted engine has no Next runtime — headers(), cookies(), NextRequest all vanish' },
  { pattern: /from\s+['"]react['"]/, what: 'react',
    why: 'a hook cannot run in a service; it also drags React into every consumer' },
  // ⚠️ BOTH SPELLINGS, AND THE OTHER THREE NEED ONLY ONE. `next`, `react` and `@supabase/` are
  // bare package specifiers — there is no relative form of them — but `@/app/` and
  // `@/components/` can equally be written `../../app/x`, and the alias-only pattern would not
  // see it. **0 live instances**, measured 2026-11-30; widened anyway, because the sibling gate
  // `engineConsumerSurface.test.ts` had the identical hole WITH 108 live instances
  // (`ENGINE-SURFACE-RELATIVE-BLIND-01`) and this repo's rule is to fix the pair, not the
  // instance. A declared limit with no live example is the dangerous kind.
  //
  // The segment must be exactly `app` / `components`: `./myapp/x` is not the app, so the
  // alternation anchors on a `/` boundary rather than matching the substring.
  { pattern: /from\s+['"](?:@\/app\/|\.\.?(?:\/[A-Za-z0-9_.-]+)*\/app\/)/, what: '@/app/',
    why: 'the app is the CALLER. An engine importing its caller cannot be lifted at all' },
  { pattern: /from\s+['"](?:@\/components\/|\.\.?(?:\/[A-Za-z0-9_.-]+)*\/components\/)/, what: '@/components/',
    why: 'presentation. Same reason, and it would pull JSX into a server package' },
  // `lib/analysis/` (ADR027-B7-ANALYSIS-OUT, 2026-12-05): the post-run analysis family left the
  // engine because no engine entry reaches it, and it imports the engine (constants, load maths).
  // An engine module importing it back is a cycle AND re-admits a module that reads tables. Both
  // spellings, for the reason given above for `@/app/`.
  { pattern: /from\s+['"](?:@\/lib\/analysis\/|\.\.?(?:\/[A-Za-z0-9_.-]+)*\/analysis\/)/, what: '@/lib/analysis/',
    why: 'post-run analysis is the CALLER. It depends on the engine, so the engine may not depend on it' },
  { pattern: /from\s+['"]@supabase\//, what: '@supabase/',
    why: 'persistence. The engine takes inputs and returns a plan; who stores it is the caller’s' },
]

function engineFiles(): string[] {
  return execSync(`git ls-files ${ENGINE_DIRS.map(d => `'${d}/**/*.ts'`).join(' ')} ${ENGINE_DIRS.map(d => `'${d}/*.ts'`).join(' ')}`,
    { encoding: 'utf8' })
    .trim().split('\n')
    .filter(f => f && !f.includes('.test.') && !f.includes('__fixtures__'))
}

/** A comment is prose. `strip` keeps line count so positions still line up. */
function strip(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, m => m.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:])\/\/[^\n]*/g, (m, p) => p + ' '.repeat(m.length - p.length))
}

function offences(file: string): string[] {
  const src = strip(readFileSync(file, 'utf8'))
  return FORBIDDEN.filter(f => f.pattern.test(src)).map(f => f.what)
}


/** The baseline carries a `_why` string beside the file rows. Keys starting with `_` are
 *  metadata, not paths — the first cut of this file read `_why` as a filename and the
 *  stale arm failed on it. Filtered in ONE place so the two arms cannot disagree. */
function fileEntries(b: Record<string, unknown>): Record<string, string[]> {
  return Object.fromEntries(
    Object.entries(b).filter(([k]) => !k.startsWith('_')) as [string, string[]][],
  )
}

const FILES = engineFiles()
const found: Record<string, string[]> = {}
for (const f of FILES) {
  const o = offences(f)
  if (o.length) found[f] = o
}

describe('ENGINE-PURITY-GATE-01 — the engine may not import the app', () => {
  it('the population is real', () => {
    // An empty or collapsed population passes every other arm silently. Four of this
    // repo's measured check defects were a short population.
    expect(FILES.length).toBeGreaterThan(150)
    expect(FILES.some(f => f.startsWith('lib/plan/'))).toBe(true)
    expect(FILES.some(f => f.startsWith('lib/coaching/'))).toBe(true)
    // the engine's own heart must be in the set, or the gate is pointed at the wrong place
    expect(FILES).toContain('lib/plan/ruleEngine.ts')
    expect(FILES).toContain('lib/plan/invariants.ts')
    expect(FILES).toContain('lib/engine/contracts/planV2.ts')
    expect(FILES).toContain('lib/engine/readModel.ts')
  })

  it('the matcher finds a real import and ignores prose', () => {
    // Both directions. A stripper that blanks too much turns the gate green on everything.
    const probe = (src: string) => FORBIDDEN.filter(f => f.pattern.test(strip(src))).map(f => f.what)
    expect(probe("import { x } from 'next/headers'")).toEqual(['next/'])
    expect(probe("import { createClient } from '@supabase/supabase-js'")).toEqual(['@supabase/'])
    expect(probe("// we deliberately do not import from 'next/headers' here")).toEqual([])
    expect(probe("/* a comment about @supabase/supabase-js */")).toEqual([])
    expect(probe("const s = 'next/headers'")).toEqual([])          // a string is not an import
    expect(probe("import { x } from './nextWeek'")).toEqual([])    // not a false prefix match
  })

  it('🔴 no engine file imports the app, beyond the declared baseline', () => {
    const base = fileEntries(BASELINE as Record<string, unknown>)
    const news: string[] = []
    for (const [f, o] of Object.entries(found)) {
      const allowed = base[f] ?? []
      const extra = o.filter(x => !allowed.includes(x))
      if (extra.length) news.push(`${f} → ${extra.join(', ')}`)
    }
    expect(news, news.length
      ? `THE ENGINE REACHED INTO THE APP.\n${news.join('\n')}\n\n`
        + FORBIDDEN.map(f => `  ${f.what} — ${f.why}`).join('\n')
        + '\n\nThe engine takes inputs and returns a Plan. If it needs data, the CALLER fetches it.'
      : 'ok').toEqual([])
  })

  it('a baseline entry that has been PAID is removed, not left to rot', () => {
    const base = fileEntries(BASELINE as Record<string, unknown>)
    const stale: string[] = []
    for (const [f, allowed] of Object.entries(base)) {
      const actual = found[f] ?? []
      const gone = allowed.filter(x => !actual.includes(x))
      if (gone.length) stale.push(`${f}: no longer imports ${gone.join(', ')} — drop it from the baseline`)
    }
    expect(stale, stale.length ? `BASELINE IS STALE.\n${stale.join('\n')}` : 'ok').toEqual([])
  })

  it('the baseline says these files should MOVE, not that they are allowed', () => {
    // A baseline read as an exception list is a boundary with a hole in it. The reason
    // lives beside the data so it cannot be separated from it.
    // ⚠️ PARSE IT, do not substring the raw text. The first cut was
    // `expect(raw).toContain('_why')`, which `hollowTestShapes.test.ts` rejects on sight:
    // a bare identifier matched against source would also pass on `_whyever`, or on the
    // word appearing in a comment. My own lint caught my own test.
    const parsed = JSON.parse(
      readFileSync('lib/plan/__fixtures__/enginePurityBaseline.json', 'utf8'),
    ) as Record<string, unknown>
    expect(Object.keys(parsed)).toContain('_why')
    expect(typeof parsed._why).toBe('string')
    expect(parsed._why as string).toMatch(/move out/i)
  })

  /**
   * 🔴 A POSITIVE PROBE, BECAUSE THE TREE CANNOT BE ONE (code review, 2026-11-30).
   *
   * The `@/app/` and `@/components/` patterns were widened to catch the relative spelling
   * (`../../app/x`) after the sibling gate `engineConsumerSurface.test.ts` was found blind to
   * exactly that — with **108 live instances**. Here there are **0**, which is the harder case:
   * every arm above passes whether the widening works or not, so the widening would silently
   * revert to alias-only and nothing would say so. **A declared limit with no live example is the
   * dangerous kind, and the answer is a probe, not a note.**
   *
   * ⚠️ Both directions. The relative alternation must anchor on a `/` boundary: `./myapps/x` is
   * not the app, and a pattern that fires on it is a guard that fires on ordinary work, which
   * this repo has recorded four times as equivalent to having no guard.
   */
  /**
   * 🔴 THE ENGINE MAY NOT REACH THE MODEL (`ENGINE-AI-LAYER-01`, 2026-11-30).
   *
   * `docs/contracts/engine.md` § *What this contract does NOT cover* has always said the AI layer
   * is **the caller's** — and until today four model-calling modules lived in `lib/plan/`
   * (`enrich`, `freeIntro`, `enrichMaintenance`, `enrichEntry`). **The claim existed; nothing
   * enforced it**, so the folder would have carried the AI layer into `packages/engine` against
   * the contract that governs it.
   *
   * ⚠️ TRANSITIVE, not a direct-import check. `lib/plan/enrich.ts` never named
   * `api.anthropic.com`; it called `callAnthropic`, the single owner `noRawAnthropicCalls.test.ts`
   * establishes. Reaching the model through two hops is reaching the model, so this walks the
   * import closure. **A one-hop version of this arm would have passed on the code it was written
   * to forbid.**
   *
   * ⚠️ TYPE-ONLY EDGES ARE EXCLUDED, DELIBERATELY. `import type` is erased at compile time and
   * creates no ability to call anything — and the one edge the move left behind was exactly that
   * (`enrichAttribution` importing `type { EnrichFailureReason }`). Counting it would make the arm
   * fire on a module that provably cannot reach the model, which is a guard firing on correct
   * code. The type was moved to `types/plan.ts` anyway, so there is no live instance either way.
   */
  it('🔴 no engine module can reach the model, however many hops away', () => {
    const MODEL = 'lib/ai/callAnthropic'
    // Same predicate `engineConsumerSurface.test.ts` uses, over the `ENGINE_DIRS` THIS file owns.
    const inEngine = (f: string) => ENGINE_DIRS.some(d => f.startsWith(`${d}/`) || f === `${d}.ts`)
    const norm = (f: string) => f.replace(/\.tsx?$/, '')
    const resolve = (from: string, spec: string): string | null => {
      if (spec.startsWith('@/')) return norm(spec.slice(2))
      if (!spec.startsWith('.')) return null
      const out: string[] = []
      for (const part of `${from.split('/').slice(0, -1).join('/')}/${spec}`.split('/')) {
        if (part === '.' || part === '') continue
        else if (part === '..') out.pop()
        else out.push(part)
      }
      return norm(out.join('/'))
    }
    // Bare repo-relative paths, matching this file's existing style (cwd is the repo root).
    const tracked = execSync('git ls-files', { encoding: 'utf8' })
      .trim().split('\n').filter(f => /\.tsx?$/.test(f) && !f.includes('.test.'))
    const edges = new Map<string, Set<string>>()
    for (const f of tracked) {
      let src: string
      try { src = readFileSync(f, 'utf8') } catch { continue }
      // Value imports only: `import type` is erased, so it cannot carry a call.
      //
      // ⚠️ `[\s\S]` NOT `[^;\n]` (code review, 2026-11-30). The first cut could not match a
      // MULTI-LINE `import type { … }` — 20+ live in these directories — nor `import { type X }`
      // nor `export type { X } from`, so all three counted as VALUE edges: **the exact false
      // positive this comment claims to avoid.** No live instance, because the one type edge the
      // move left was relocated; latent all the same, and a doc that describes a behaviour the
      // code does not have is the shape this repo keeps paying for.
      const bare = src
        .replace(/import\s+type\s+[\s\S]*?from\s+'[^']+'/g, '')
        .replace(/export\s+type\s+[\s\S]*?from\s+'[^']+'/g, '')
        // `import { type X, y }` is a MIXED edge: `y` is a value, so the line stays — only the
        // `type X` specifier is dropped, which is why this is a narrow strip and not a line kill.
        .replace(/\btype\s+[A-Za-z0-9_]+\s*(,|\})/g, '$1')
      const outs = new Set<string>()
      for (const m of Array.from(bare.matchAll(/from '([^']+)'|\bimport\(\s*['"]([^'"]+)['"]\s*\)/g))) {
        const r = resolve(f, (m[1] ?? m[2]) as string)
        if (r) outs.add(r)
      }
      edges.set(norm(f), outs)
    }
    // The population must be real before any claim about it — this file's own recorded rule.
    expect(edges.has(MODEL), `${MODEL} must exist, or this arm proves nothing`).toBe(true)
    // 🔑 A REVERSE WALK FROM THE MODEL, not a memoised DFS per module (code review, 2026-11-30).
    // The first cut cached `false` for nodes whose only unexplored path was cut by the per-root
    // `seen` set, so a module could be reported clean on one root's walk and the OFFENDER LIST
    // could come back short. The verdict survived — something always reaches it — but a fix
    // instruction that does not name every offender is a fix instruction someone has to repeat.
    // Inverting the graph removes the question: one BFS, no recursion, no memo, complete.
    const inbound = new Map<string, Set<string>>()
    for (const [from, outs] of Array.from(edges.entries())) {
      for (const to of Array.from(outs)) {
        if (!inbound.has(to)) inbound.set(to, new Set())
        inbound.get(to)!.add(from)
      }
    }
    const reaching = new Set<string>()
    const queue = [MODEL]
    while (queue.length) {
      const n = queue.shift()!
      for (const dep of Array.from(inbound.get(n) ?? [])) {
        if (reaching.has(dep)) continue
        reaching.add(dep)
        queue.push(dep)
      }
    }
    const offenders = Array.from(reaching)
      .filter(n => inEngine(`${n}.ts`) || inEngine(`${n}/`))
      .sort()
    expect(offenders, 'these engine modules can reach Anthropic. The AI layer is the CALLER\'s '
      + '(docs/contracts/engine.md § What this contract does NOT cover) — move them to `lib/ai/`, '
      + 'as ENGINE-AI-LAYER-01 did for enrich/freeIntro/enrichMaintenance/enrichEntry. A hosted '
      + 'engine carries no model dependency and no per-call cost.').toEqual([])
    // And the walk must be live: something OUTSIDE the engine must reach the model, or the
    // closure is broken and the arm above is vacuous.
    expect(Array.from(reaching).filter(n => !inEngine(`${n}.ts`)).length,
      'nothing at all reaches the model — the import closure is broken, not the tree')
      .toBeGreaterThanOrEqual(5)
  })

  it('🔑 every FORBIDDEN pattern is proven against a sample, in both directions', () => {
    const match = (what: string, line: string) =>
      FORBIDDEN.find(f => f.what === what)!.pattern.test(line)

    // Must FIRE — the alias spelling and the relative one, for both app-facing patterns.
    expect(match('@/app/', `import { x } from '@/app/dashboard/thing'`)).toBe(true)
    expect(match('@/app/', `import { x } from '../../app/dashboard/thing'`)).toBe(true)
    expect(match('@/components/', `import { x } from '@/components/shared/Thing'`)).toBe(true)
    expect(match('@/components/', `import { x } from '../components/shared/Thing'`)).toBe(true)

    // Must NOT fire. 🔴 THE FIRST CUT OF THESE WAS THE WRONG SHAPE AND A LOOSENED ANCHOR PASSED
    // THEM. I wrote `myapps/` and `componentsOfLoad`, which test the TRAILING boundary — and
    // `app/` already cannot match `apps/`, so a pattern with no leading anchor passes too. The
    // hazard is a segment ENDING in the word: `subapp/` and `loadComponents/` match
    // `[^/]*app\/` but not `\/app\/`. **A mutation that stays green means suspect the check, and
    // here the check was genuinely too weak to tell the two patterns apart.**
    expect(match('@/app/', `import { x } from '../coaching/subapp/thing'`)).toBe(false)
    expect(match('@/components/', `import { x } from '../plan/loadComponents/x'`)).toBe(false)
    // And the trailing-boundary cases, which were the only ones here before.
    expect(match('@/app/', `import { x } from '../coaching/myapps/thing'`)).toBe(false)
    expect(match('@/components/', `import { x } from './componentsOfLoad'`)).toBe(false)
    expect(match('@/app/', `import { x } from './sessionDistance'`)).toBe(false)

    // The three bare specifiers have no relative form, so they are single-spelling by
    // construction — asserted so that "why is this one different?" has an answer in the file.
    expect(match('react', `import { useState } from 'react'`)).toBe(true)
    expect(match('react', `import { x } from './reactish'`)).toBe(false)
    expect(match('next/', `import { NextRequest } from 'next/server'`)).toBe(true)
    expect(match('@supabase/', `import { createClient } from '@supabase/supabase-js'`)).toBe(true)
    expect(match('@/lib/analysis/', `import { inferLimiter } from '@/lib/analysis/limiter'`)).toBe(true)
    expect(match('@/lib/analysis/', `import { inferLimiter } from '../analysis/limiter'`)).toBe(true)
    expect(match('@/lib/analysis/', `import { x } from './analysisSource'`)).toBe(false)
  })

  /**
   * 🔴 THE IMPORT IS A PROXY FOR THE BEHAVIOUR, AND THREE MODULES HAVE THE BEHAVIOUR WITHOUT THE
   * PROXY (`ENGINE-DB-REACH-STRUCTURAL-01`, found 2026-12-01 while designing B7 step 2's index).
   *
   * `ADR027-B7-PURITY-PAID` emptied `enginePurityBaseline.json` the same morning and I wrote, in
   * six records, that **"the engine stopped reaching a database"**. 🔴 **THAT CLAIM WAS FALSE.**
   * The `@supabase/` pattern above catches an IMPORT of the package, and a module can read tables
   * without one:
   *
   *   lib/coaching/weeklyActualLoad.ts   `supabase: { from: (t: string) => any }`  — 3 tables
   *   lib/coaching/autoAnalyse.ts        `supabase: any`                           — 3 tables
   *   lib/coaching/fetchRunAnalysis.ts   `supabase: any`                           — 1 table
   *
   * ⚠️ **AND I HAD WRITTEN THE LESSON MYSELF, HOURS EARLIER, IN THE RECORD FOR THAT VERY BRICK:**
   * *"the type import is the TELL, not the mechanism."* I applied it to argue the register was
   * RIGHT about five files whose import was type-only — and did not turn it round to ask what a
   * module with no tell at all would look like. **The empty register means "no engine file imports
   * the Supabase package", which is a narrower claim than every record made of it.**
   *
   * 🔑 So this arm asks the BEHAVIOUR: does the file name a table through a PostgREST `.from()`?
   * That is what "the engine takes inputs and returns a plan" actually forbids, and it does not
   * care how the client arrived or whether it is typed at all.
   *
   * ⚠️ DECLARED DEBT, NOT A BUILD BREAK. The three are real and want moving to `lib/supabase/`
   * (filed as `ENGINE-DB-REACH-STRUCTURAL-01`), and failing the build on them today would get
   * this arm reverted inside the hour — which this repo records four times as equal to having no
   * guard. The count may FALL and may not RISE: a NEW engine module that reads a table fails here
   * with nothing to add it to.
   */
  const DB_READERS_BASELINE: Record<string, number> = {
    // Each one is a file that should MOVE OUT, not one allowed to stay — the same reading as
    // `enginePurityBaseline.json`'s `_why`, which these three were invisible to.
    // ✅ `lib/coaching/weeklyActualLoad.ts` WAS HERE WITH 3 AND IS PAID (2026-12-04,
    //    `ENGINE-DB-REACH-STRUCTURAL-01`): `fetchWeeklyLoad` moved to
    //    `lib/supabase/fetchWeeklyLoad.ts` and the nine pure exports stayed. First of the three
    //    cleared. The register may only fall, and this is what falling looks like.
    // ✅ THE OTHER TWO LEFT WITH THE RUN-ANALYSIS FAMILY (2026-12-05, `ADR027-B7-ANALYSIS-OUT`):
    //    `autoAnalyse` (3) and `fetchRunAnalysis` (1) moved to `lib/analysis/`, which is not an
    //    engine directory, because no engine entry reaches them. ⚠️ THEIR READS DID NOT MOVE TO
    //    `lib/supabase/`: they are post-run analysis, caller-side by the B7 ruling, and a caller
    //    reading tables is the contract working. Paid by RELOCATION, said here so it does not
    //    read as a refactor. The register is empty and may not grow.
  }

  /** A PostgREST table read: `.from('session_completions')`. Not `Array.from`, not `.from(variable)`. */
  const TABLE_READ = /\.from\(\s*['"][a-z_][a-z0-9_]*['"]\s*\)/g

  it('🔴 no engine module reaches a DATABASE, however its client is typed', () => {
    const found: Record<string, number> = {}
    for (const f of FILES) {
      const n = (strip(readFileSync(f, 'utf8')).match(TABLE_READ) ?? []).length
      if (n) found[f] = n
    }
    const news = Object.entries(found)
      .filter(([f, n]) => n > (DB_READERS_BASELINE[f] ?? 0))
      .map(([f, n]) => `${f} → ${n} table read(s), baseline ${DB_READERS_BASELINE[f] ?? 0}`)
    expect(news, news.length
      ? `AN ENGINE MODULE READ A DATABASE.\n${news.join('\n')}\n\n`
        + 'The engine takes inputs and returns a Plan: who reads the rows is the CALLER\'s\n'
        + '(ADR-003, CLAUDE.md § Auth at the Route Boundary). Move the read to lib/supabase/ and\n'
        + 'pass the result in. ⚠️ Do NOT add it to the baseline — that register is a list of files\n'
        + 'that should leave, and it may only shrink.'
      : 'ok').toEqual([])
  })

  it('a DB_READERS_BASELINE entry that has been PAID is removed, not left to rot', () => {
    const stale: string[] = []
    for (const [f, n] of Object.entries(DB_READERS_BASELINE)) {
      const actual = (strip(readFileSync(f, 'utf8')).match(TABLE_READ) ?? []).length
      if (actual < n) stale.push(`${f}: ${actual} table read(s) now, baseline says ${n} — lower it`)
    }
    expect(stale, stale.length ? `DB BASELINE IS STALE.\n${stale.join('\n')}` : 'ok').toEqual([])
  })

  it('🔑 the table-read matcher fires on every shape these three use, and not on prose or Array.from', () => {
    const hit = (src: string) => (strip(src).match(TABLE_READ) ?? []).length
    // The three live shapes, each with a differently-typed client — the point of the arm.
    expect(hit(`supabase.from('strava_activities').select('x')`)).toBe(1)
    expect(hit(`await db.from('run_analysis')\n  .select('*')`)).toBe(1)
    expect(hit(`client\n  .from('session_completions')\n  .update({ a: 1 })`)).toBe(1)
    // Must NOT fire: a comment ABOUT a table read is prose (HOOK-RGBA-COMMENTS-01), and
    // `Array.from` / a variable table name are not a literal table.
    expect(hit(`// we deliberately do not call .from('session_completions') here`)).toBe(0)
    expect(hit(`const a = Array.from(seen)`)).toBe(0)
    expect(hit(`supabase.from(tableName).select('x')`)).toBe(0)
  })
})
