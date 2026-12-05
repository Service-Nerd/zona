import { describe, it, expect } from 'vitest'
import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { execSync } from 'node:child_process'
import * as INDEX from './index'

/**
 * ADR027-B7-ENGINE-INDEX — the engine's declared API, gated.
 *
 * 🎯 `lib/engine/index.ts` states what the engine's public API IS. This file is the thing that
 * stops it becoming a dumping ground, and ADR-027 § B7 decision 1 named the instrument before
 * either existed: *"the right instrument is already in this repo —
 * `packages/strength/boundary.test.ts` arm 4"*. Same discipline, one directory up.
 *
 * ⚠️ WHY AN ALLOWLIST AND NOT A COUNT. A barrel grows by one line at a time, each line obviously
 * reasonable, and a count-based arm is satisfied by a swap — which is exactly how
 * `BUNDLE-BOUNDARY-INERT-01`'s register certified a module it had never seen (`2 > 2` false,
 * `2 < 2` false, one day before this shipped). The API is NAMED here, so adding a symbol is a
 * decision somebody has to write down.
 */

const ROOT = join(__dirname, '..', '..')
const SRC = readFileSync(join(__dirname, 'index.ts'), 'utf8')

/**
 * 📐 THE DECLARED API. Value exports derived from measured consumer demand on 2026-12-03 — every
 * symbol any consumer actually imports from the three declared doors — never from what the doors
 * happen to export.
 */
const API = [
  // L1–L5 generation (lib/plan/engine)
  'runEngine', 'evaluateCheckpoint', 'isBaseBuildPlan', 'spacingOpts',
  // Adjustment (lib/coaching/adjustmentEngine)
  // 🔴 `buildAdjustmentSignals` WAS MISSING FROM THE FIRST CUT, and the reason is this repo's most
  // recorded blind spot: my demand sweep matched `from '(@/)?lib/coaching/adjustmentEngine'`, and
  // `scripts/backtest-adjustment-triggers.ts:158` writes `../lib/coaching/adjustmentEngine`.
  // **`ENGINE-SURFACE-RELATIVE-BLIND-01` — the alias-only regex — two days after it was recorded,
  // in the measurement I used to claim the export list was "derived from demand, not chosen".**
  // `runAdjustmentEngine` left with ADR027-B4B-ADAPT: adjust-plan reaches it through `adapt`, and nothing else did.
  'acceptAiSummary', 'changesSessions', 'buildAdjustmentSignals',
  // ADR-016's canonical plan read model (B7 step 4's first ruling, 2026-12-03). 12 of the
  // module's 14 exports, every one demanded outside the engine and every one a pure function of
  // `Plan['weeks']` and a date. `isDateBeforePlan` and `isDatePastWeek` were engine-internal then; since ADR027-B7-DOORS the server door's demand section exports `isDateBeforePlan` and the browser door `isDatePastWeek`.
  'parseLocalDate', 'getCurrentWeek', 'getCurrentWeekIndex', 'weekNAt', 'getCurrentWeekN',
  'getCurrentWeekOrdinal', 'lastWeekN', 'weekIndexOfN', 'getWeekIndexForDate', 'findWeekByN',
  'getSessionsForDate', 'dayKeyForDate',
  // ADR-020's single owner of plan.weeks mutation after generation
  'composePlanWithFoundation',
  // ADR-012's write-back (B7 step 4, `ADR027-B7-ADJUST-DAYS-API`, 2026-12-04). The FUNCTION is
  // demanded by `confirm-adjustment` and `revert-adjustment` and by nothing inside the engine;
  // the `ApplyResult` type beside it is demanded by nobody and is exported as part of the
  // signature, which this list cannot see either way — `import * as INDEX` is value exports only.
  // ⚠️ NOT the ADR-020 mutator above: `INV-PLAN-SINGLE-CONSTRUCTION` governs `plan.weeks`,
  // and this writes `week.sessions` of a week that already exists — its signature takes
  // `Pick<Week, 'sessions'>` and cannot reach a plan.
  // 🔻 `applyAdjustmentDays` REMOVED 2026-12-05 (ADR027-B4B-ADAPT): its two consumers raise `proposal_answered` now,
  // so demand outside the engine is 0 (measured by grep across app/ scripts/ components/ packages/ lib/).
  // The plan-JSON join that gives a COMPLETION its session type (B7 step 4,
  // `ADR027-B7-COMPLETION-TYPE-API`, 2026-12-04). Demanded by `race-readiness`, its only
  // non-test importer ever. ⚠️ `CompletionLike` is deliberately NOT exported — it is a
  // generic CONSTRAINT, not an argument or return type, so a caller never names it; the opposite
  // call from `ApplyResult` above, and the reason is written at the export.
  'withSessionType',
  // THE GATE (ADR-027 B3 exit, `ADR027-B3-CUTOVER`, 2026-12-04): the verifier plus its held checks. Demanded by
  // `validateMarketingPlan`, which must judge a published plan as its producer does. `validatePlan` stays FORBIDDEN.
  'gateViolations',
  // THE SECOND ENTRY (ADR-027 B4b, ARCH-ENG-012, `ADR027-B4B-ADAPT`, 2026-12-05): `runEngine` creates a plan,
  // `adapt` changes one. Demanded by seven routes: adjust-plan, pre-session-readiness, confirm- and
  // revert-adjustment, recalibrate-zones, recalibrate-taper and post-race-reshape.
  'adapt',
  'createMaintenancePlan',   // ARCH-ENG-012 `create`: the maintenance handoff (B4b), demanded by maintenance-block
  'maintenanceHandoffBlocked', // its trigger checks alone, so maintenance-block refuses before its reads
].sort()

/**
 * 🔴 WHAT THE INDEX MUST NEVER EXPORT, each with the authority that says so. These are not
 * oversights to be fixed later; publishing any of them would make the index wrong.
 */
const FORBIDDEN: ReadonlyArray<{ name: string; why: string }> = [
  { name: 'fetchWeeklyLoad',    why: 'a DATABASE READ. The fetch is the caller\'s (ENGINE-DB-REACH-STRUCTURAL-01); all three paid routes pass the result in' },
  { name: 'canGenerateDistance', why: 'tier policy. ADR-003 puts the paid/free decision at the route boundary' },
  { name: 'isFeatureAllowed',   why: 'tier policy, same reason' },
  { name: 'validatePlan',       why: 'runEngine already runs it on its own output; publishing it invites a second opinion about the constitution' },
  { name: 'savePlanForUser',    why: 'persistence. ADR-027 § B7 decision 4: lib/plan stays in the app as the writer it is' },
  // 🔴 `getCurrentWeekN` WAS LISTED HERE ON 2026-12-03 AND THE ENTRY WAS WRONG — caught one brick
  // later by this very arm. Its stated reason was *"reaches adjust-plan through the @/lib/plan
  // barrel and stays there"*, which is true of the BARREL and says nothing about the SYMBOL.
  // `getCurrentWeekN` is defined in `lib/plan/weekResolution.ts` as a pure function of
  // `Plan['weeks']`, and it is ADR-016 read-model API by the same reading as the eleven beside it
  // in the allowlist. 🔑 **What § B7 decision 4 keeps in the app is `lib/plan.ts`, the persistence
  // BARREL — not every engine function that barrel happens to re-export.** Conflating the two would
  // permanently exclude a dozen read-model functions because the writer re-exports them, and would
  // leave `adjust-plan` reaching through a persistence module for an engine answer. The exclusion
  // below is the barrel itself, which is the thing the decision actually names.
]

/**
 * The index's value exports, FROM THE MODULE rather than from its source text.
 *
 * 🔴 THE FIRST CUT PARSED `SRC` WITH A REGEX AND WAS WRONG IN BOTH DIRECTIONS (code review,
 * 2026-12-03). Falsified live: appending `export * from '@/lib/plan/engine'` publishes
 * `validatePlan` — a symbol named in FORBIDDEN below — as a callable through the index, and **all
 * seven arms stayed GREEN**, because a star export names nothing for a regex to find. In the other
 * direction, a line comment merely MENTIONING `validatePlan` turned the forbidden arm RED: the
 * `HOOK-RGBA-COMMENTS-01` shape, in a gate written the day after I repaired that class elsewhere.
 *
 * 🔑 `import * as INDEX` gives exactly the value exports — types are erased — so the runtime
 * answers the question the source could only be asked about. A star export is banned outright by
 * its own arm below, because an allowlist cannot describe a wildcard.
 */
const valueExports = (): string[] => Object.keys(INDEX).sort()

/**
 * ADR027-B7-DOORS (2026-12-05): below the marker the index carries what the app's SERVER code
 * imports, derived from demand rather than chosen, and `doors.test.ts` holds that section the other
 * way round: every name there must have an importer. So the hand-written allowlist above stays the
 * engine's ENTRY API (the calls a caller makes to have the engine decide something), and the
 * demand section is what the app reads off it.
 */
const DEMANDED: ReadonlySet<string> = (() => {
  const at = SRC.indexOf('B7 step 4 (ADR027-B7-DOORS')
  const out = new Set<string>()
  if (at < 0) return out
  for (const m of Array.from(SRC.slice(at).matchAll(/^export\s+\{([^}]*)\}\s*from/gm)))
    for (const raw of m[1].split(',')) { const x = raw.trim(); if (x) out.add((x.split(/\s+as\s+/)[1] ?? x).trim()) }
  return out
})()

/**
 * 🔴 A JUDGE OR AN ENTRY BYPASS IN THE DEMAND SECTION IS A DECISION, NOT DEMAND (code review of
 * ADR027-B7-DOORS, 2026-12-05). The demand section crosses the allowlist above on one importer, so
 * without this a second judge of plan correctness, the thing `validatePlan`'s FORBIDDEN entry
 * refuses, could become public API with nobody deciding it. Every name the demand section takes
 * from a module that JUDGES a plan or GENERATES one outside `runEngine` must be declared here.
 */
const JUDGING_MODULE = /^(@\/lib\/plan\/(invariants|validateStoredPlan|ruleGeneration)|\.\/(gate|verifier\/))/
const DECLARED_JUDGES: Record<string, string> = {
  enforceViolations: 'generate-plan/foundation enforces the gate verdict on a composed plan (ADR-020)',
  labelImplications: 'lib/ai/enrich reads what a session label implies; a lookup, not a verdict',
  RESHAPE_SKIP_INVARIANTS: 'verifierShadow compares checkers on reshaped plans with the same skip list',
  validateStoredPlan: 'the stored-plan judge, the verifier gate since B3; plan-audit, enrichMaintenance, regressionVsNewRule, verifierShadow',
  validateSavedPlan: 'the save path\'s judge (lib/plan, enrichEntry, enrichMaintenance, planFindings), the verifier gate since B3',
  legacyValidateStoredPlan: 'plan-audit\'s SHADOW of the old checker, kept until B8 retires it; never a verdict',
  verifyPlan: 'verifierShadow, the B3 parity shadow; ops only',
  rulesFor: 'verifierShadow, same',
  isUnverified: 'verifierShadow, same',
  generateRulePlan: 'bypasses runEngine: marketing demos, previews, plan-audit and regressionVsNewRule regenerate a stored plan. Not yet routed through runEngine',
}

describe('ADR027-B7-ENGINE-INDEX — the engine API is stated once, and cannot grow silently', () => {
  it('no `export *` — an allowlist cannot describe a wildcard', () => {
    // The bypass that kept all seven arms green while the index published `validatePlan`.
    expect(SRC.replace(/\/\*[\s\S]*?\*\//g, ''), 'a star export makes every arm below vacuous')
      .not.toMatch(/^export\s+\*/m)
  })

  it('🔴 the CONTRACT states the live export count — the one register nothing cross-read', () => {
    // Code review, 2026-12-04: `docs/contracts/engine.md` said **21 value exports** while the
    // index had 22, and no check compared them. CLAUDE.md's rule is *a number in a doc drifts; a
    // number a script checks does not* — and this was the contract FOR the gate built on it.
    // ⚠️ Bound to the phrase, not to a line number, so an edit elsewhere in the cell cannot
    // silence it; an absent phrase FAILS rather than passing.
    const contract = readFileSync('docs/contracts/engine.md', 'utf8')
    // 🥇 COUNTED FROM THE MODULE, not from `API` above: `valueExports()` reads
    // `import * as INDEX`, so this cannot agree with a stale allowlist — *ask the module, not
    // its source*, the lesson the `export *` bypass taught this same file on 2026-12-03.
    const live = valueExports().length
    const m = /\*\*(\d+) value exports\*\*/.exec(contract)
    expect(m, 'the contract no longer states a value-export count in the pinned form').not.toBeNull()
    expect(Number(m![1]), `the contract says ${m![1]} value exports; the index exports ${live}`)
      .toBe(live)
  })

  it('the declared API is EXACTLY the allowlist — a new export is a decision, not a line', () => {
    const declared = valueExports()
    const added = declared.filter(s => !API.includes(s) && !DEMANDED.has(s))
    const gone  = API.filter(s => !declared.includes(s))
    expect({ added, gone }, added.length || gone.length
      ? `THE ENGINE'S PUBLIC API CHANGED.\n`
        + (added.length ? `  exported but not declared: ${added.join(', ')}\n` : '')
        + (gone.length ? `  declared but not exported: ${gone.join(', ')}\n` : '')
        + '\nEvery name here becomes public API the moment the engine is extracted\n'
        + '(ENGINE-ENTRY-01: "extract today and all 18 become public API"). Add it to API above\n'
        + 'with the consumer that needs it, or do not export it.'
      : 'ok').toEqual({ added: [], gone: [] })
  })

  it('every declared export is real and callable — a name is not an implementation', () => {
    // A source-only arm passes on a comment. This imports the index and asks the runtime.
    const bad = API.filter(s => typeof (INDEX as Record<string, unknown>)[s] !== 'function')
    expect(bad, bad.length ? `not callable through the index: ${bad.join(', ')}` : 'ok').toEqual([])
  })

  it('🔴 the index exports none of the things that would make it wrong', () => {
    // From the MODULE. Grepping the source made a comment that NAMES a forbidden symbol fail, and
    // missed a star export that actually published one.
    const declared = new Set(valueExports())
    const leaked = FORBIDDEN.filter(f => declared.has(f.name))
    expect(leaked, leaked.length
      ? `THE INDEX PUBLISHES SOMETHING THAT IS NOT ENGINE API.\n`
        + leaked.map(f => `  ${f.name} — ${f.why}`).join('\n')
      : 'ok').toEqual([])
  })

  it('🔴 a judge or an entry bypass in the demand section is declared, with its reason', () => {
    const at = SRC.indexOf('B7 step 4 (ADR027-B7-DOORS')
    expect(at, 'the demand-section marker is gone').toBeGreaterThan(0)
    const judging: string[] = []
    for (const m of Array.from(SRC.slice(at).matchAll(/^export\s+\{([^}]*)\}\s*from\s+'([^']+)'/gm))) {
      if (!JUDGING_MODULE.test(m[2])) continue
      for (const raw of m[1].split(',')) { const x = raw.trim(); if (x) judging.push((x.split(/\s+as\s+/)[1] ?? x).trim()) }
    }
    expect(judging.length, 'the judging-module pattern matched nothing: it has gone blind').toBeGreaterThan(0)
    const undeclared = judging.filter(n => !(n in DECLARED_JUDGES))
    expect(undeclared, `published from a judging module with no declared reason: ${undeclared.join(', ')}`).toEqual([])
    const stale = Object.keys(DECLARED_JUDGES).filter(n => !judging.includes(n))
    expect(stale, `declared but no longer published: ${stale.join(', ')}`).toEqual([])
  })

  it('it is CONSUMED by real code — an index nobody imports is decorative config', () => {
    /**
     * 🔴 THE FAILURE CLASS THIS REPO HAS PAID FOR MOST. A value can be authored, ratified,
     * documented, guarded by an invariant and INERT: §1's `INTENSITY_DISTRIBUTION` wrong for four
     * months, §5's `SPECIFICITY_BY_PHASE` delivering 0% against a declared 60%,
     * `ZONE_DISCIPLINE_BANDS` read only by a function with no call sites. `configConsumer.test.ts`
     * exists for exactly this. An API with no caller is the same shape.
     */
    const files = execSync('git ls-files app components lib scripts', { cwd: ROOT, encoding: 'utf8' })
      .trim().split('\n').filter(f => /\.tsx?$/.test(f) && !f.includes('.test.') && f !== 'lib/engine/index.ts')
    const consumers = files.filter(f => {
      try { return /from\s+'@\/lib\/engine'/.test(readFileSync(join(ROOT, f), 'utf8')) } catch { return false }
    })
    expect(consumers.length, 'nothing imports `@/lib/engine` — the index is decorative').toBeGreaterThan(0)
    // Named, so the first consumer cannot silently become zero while the count is met by a test.
    expect(consumers).toContain('app/api/generate-plan/route.ts')
  })

  it('🔴 it is named in BUNDLE-BOUNDARY-01, so "server only" is enforced rather than asserted', () => {
    /**
     * The index is a barrel over the whole engine: one `'use client'` file reaching it drags
     * `ruleEngine`, `invariants` and the zod schema into a browser bundle, measured at
     * 110 kB → 249 kB when `PlanCalendar` imported the `@/lib/plan` barrel.
     *
     * ⚠️ This arm can only mean anything because `BUNDLE-BOUNDARY-INERT-01` repaired that gate the
     * day before: four of its five rules named paths its own resolver never returns, so they could
     * not fire at all. A cross-gate assertion against an inert gate is theatre.
     */
    const bundle = readFileSync(join(ROOT, 'lib/marketing/clientBundleBoundary.test.ts'), 'utf8')
    expect(bundle, 'the index must be in BUNDLE-BOUNDARY-01 BANNED — it is a barrel over the engine')
      .toMatch(/path:\s*'lib\/engine\/index(\.ts)?'/)
  })

  /**
   * 🔴 THE LIMIT, MEASURED RATHER THAN OMITTED — and stated precisely, because the loose version
   * of this claim is false.
   *
   * The index exports NO database read, so the API is clean. What is not clean is the import
   * CLOSURE: `adjustmentEngine` imports `priorWeeks`, `EMPTY_LOAD` and `type WeeklyLoad` from
   * `lib/coaching/weeklyActualLoad`, whose other half, `fetchWeeklyLoad`, reads three tables. The
   * engine never calls it — but the module TRAVELS with the engine into whatever step 3 extracts.
   *
   * ⚠️ "The index publishes a database read" would be WRONG. "The package will contain one" is
   * right. The remedy is the SPLIT the three modules in `ADR027-B7-PURITY-PAID` got — the one
   * fetch out to `lib/supabase/`, the nine pure exports stay — tracked as
   * `ENGINE-DB-REACH-STRUCTURAL-01`. **May only fall.**
   */
  const CLOSURE_DB_READERS: Record<string, number> = {
    // ✅ EMPTY SINCE 2026-12-04, AND THAT IS THE POINT OF HAVING WRITTEN IT DOWN.
    // `lib/coaching/weeklyActualLoad.ts` sat here with 3 for exactly one day: this file declared
    // that the engine's API was clean while the PACKAGE would carry a Supabase reader, named the
    // remedy (the split `ADR027-B7-PURITY-PAID` applied to three modules) and pointed at
    // `ENGINE-DB-REACH-STRUCTURAL-01`. `fetchWeeklyLoad` is `lib/supabase/fetchWeeklyLoad.ts` now
    // and the nine pure exports stayed, so **the closure of the engine's declared API reads no
    // tables at all.** 🔑 A declared limit with a named remedy and an id is the kind that gets
    // paid; the dangerous kind is the one with no live example.
  }

  it('🔴 no NEW database reader joins the API\'s import closure', () => {
    const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').map(l => l.replace(/\/\/.*$/, '')).join('\n')
    const TABLE_READ = /\.from\(\s*['"][a-z_][a-z0-9_]*['"]\s*\)/g
    const resolve = (spec: string, from: string): string | null => {
      let base: string
      if (spec.startsWith('@/')) base = join(ROOT, spec.slice(2))
      else if (spec.startsWith('.')) base = join(ROOT, from, '..', spec)
      else return null
      for (const e of ['', '.ts', '.tsx', '/index.ts']) {
        if (existsSync(base + e) && !existsSync(base + e + '/')) return (base + e).slice(ROOT.length + 1)
      }
      return null
    }
    // Both spellings plus the dynamic form, for the reason `BUNDLE-BOUNDARY-INERT-01` records:
    // a walker that knows one spelling of "import" goes blind on a barrel.
    const specs = (src: string) => {
      const out: string[] = []
      for (const m of Array.from(src.matchAll(/^\s*(?:import|export)\s+(type\s+)?([\s\S]*?)from\s+['"]([^'"]+)['"]/gm))) {
        if (m[1]) continue
        const named = m[2].match(/\{([\s\S]*)\}/)
        if (named && !/(^|,)\s*(?!type\s)[A-Za-z_$]/.test(named[1]) && !/^\s*[A-Za-z_$][\w$]*\s*,/.test(m[2])) continue
        out.push(m[3] as string)
      }
      for (const m of Array.from(src.matchAll(/\bimport\(\s*['"]([^'"]+)['"]\s*\)/g))) out.push(m[1] as string)
      return out
    }
    const seen = new Map<string, string[]>()
    const walk = (f: string, path: string[]) => {
      if (seen.has(f)) return
      seen.set(f, path)
      if (!existsSync(join(ROOT, f))) return
      for (const s of specs(readFileSync(join(ROOT, f), 'utf8'))) {
        const n = resolve(s, f); if (n) walk(n, [...path, n])
      }
    }
    walk('lib/engine/index.ts', ['lib/engine/index.ts'])
    expect(seen.size, 'the closure walk resolved almost nothing — an empty result means nothing')
      .toBeGreaterThan(50)

    const news: string[] = []
    for (const f of Array.from(seen.keys())) {
      if (!/\.tsx?$/.test(f) || !existsSync(join(ROOT, f))) continue
      const n = (strip(readFileSync(join(ROOT, f), 'utf8')).match(TABLE_READ) ?? []).length
      const allowed = CLOSURE_DB_READERS[f] ?? 0
      if (n > allowed) news.push(`${f} → ${n} table read(s), declared ${allowed}\n      via ${seen.get(f)!.join('\n       -> ')}`)
    }
    expect(news, news.length
      ? `A DATABASE READER JOINED THE ENGINE API'S IMPORT CLOSURE.\n${news.join('\n')}\n\n`
        + 'The engine takes inputs and returns a Plan: who reads the rows is the CALLER\'s.\n'
        + 'Move the read to lib/supabase/ and pass the result in. ⚠️ Do NOT add it here — this\n'
        + 'register is what the package will carry, and it may only shrink.'
      : 'ok').toEqual([])
  })

  it('a CLOSURE_DB_READERS entry that has been PAID is removed, not left to rot', () => {
    const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').map(l => l.replace(/\/\/.*$/, '')).join('\n')
    const TABLE_READ = /\.from\(\s*['"][a-z_][a-z0-9_]*['"]\s*\)/g
    const stale: string[] = []
    for (const [f, n] of Object.entries(CLOSURE_DB_READERS)) {
      if (!existsSync(join(ROOT, f))) { stale.push(`${f}: gone — drop it from the register`); continue }
      const actual = (strip(readFileSync(join(ROOT, f), 'utf8')).match(TABLE_READ) ?? []).length
      if (actual < n) stale.push(`${f}: ${actual} table read(s) now, register says ${n} — lower it`)
    }
    expect(stale, stale.length ? `CLOSURE REGISTER IS STALE.\n${stale.join('\n')}` : 'ok').toEqual([])
  })
})
