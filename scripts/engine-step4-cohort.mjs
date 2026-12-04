#!/usr/bin/env node
/**
 * ADR-027 B7 step 4 — HOW MANY RULINGS IS EACH ROUTE FROM THE ENGINE'S DOOR?
 *
 * 🔴 WHY THIS IS A COMMITTED SCRIPT AND NOT A NUMBER IN A DOC. The per-route distribution was
 * published twice from an ad-hoc script that no longer exists (12-03 and 12-04, both stating a
 * one-ruling-away cohort of **10**), and re-deriving it on 2026-12-04 gave **13 → 13 → 12** across
 * the three commits — by two independent derivations that agree. The rulings count reproduced; the
 * cohort size did not. **A number a script prints can be re-run; a number in a record is quoted.**
 *
 * It is a REPORT, not a gate: it refuses an empty population (the one state in which "0 blockers
 * everywhere" would read as success), and `engineConsumerSurface.test.ts` is what ratchets the
 * surface itself. Run it when a step-4 ruling lands, and put its output in the record.
 *
 * 📐 WHAT IT MEASURES. For every tracked non-test file outside the engine, the distinct ENGINE
 * modules it imports deeply — alias, relative and dynamic spellings, the same three
 * `engineConsumerSurface` counts, because an alias-only regex has produced a wrong answer here
 * three times (`ENGINE-SURFACE-RELATIVE-BLIND-01`). A module is NOT a blocker if `lib/engine/index.ts`
 * re-exports from it, since the route can take it from the door instead. The barrels
 * (`lib/plan`, `lib/coaching`, `lib/engine` themselves) are not deep imports, exactly as that gate
 * has it.
 *
 * ⚠️ IT IS MODULE-LEVEL. A route wanting a symbol the index does not export from a module it DOES
 * re-export reads as unblocked here. Measured 2026-12-04: a symbol-level derivation gave the
 * identical distribution, so the two agree today — but they can diverge, and this is the looser of
 * the two.
 */
import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const ENGINE_DIRS = ['lib/plan', 'lib/coaching', 'lib/engine']
const inEngine = f => ENGINE_DIRS.some(d => f.startsWith(`${d}/`) || f === `${d}.ts`)
const DEEP = /from\s+['"]@\/(lib\/(?:plan|coaching|engine)\/[A-Za-z0-9_\-/.]+)['"]/g
const REL = /from\s+['"](\.[^'"]+)['"]/g
const DYN = /import\(\s*['"]([^'"]+)['"]\s*\)/g

const resolveRel = (from, spec) => {
  const parts = from.split('/').slice(0, -1)
  for (const seg of spec.split('/')) {
    if (seg === '.' || seg === '') continue
    if (seg === '..') parts.pop()
    else parts.push(seg)
  }
  return parts.join('/').replace(/\.tsx?$/, '')
}

/** The modules the index re-exports from — parsed, never listed, so it cannot go stale. */
const covered = (() => {
  const idx = readFileSync('lib/engine/index.ts', 'utf8')
  const out = new Set()
  for (const m of idx.matchAll(/from\s+'(?:@\/)?(\.?[^']+)'/g)) {
    const r = m[1]
    out.add(r.startsWith('.') ? resolveRel('lib/engine/index.ts', r) : r.replace(/\.tsx?$/, ''))
  }
  return out
})()
if (covered.size === 0) {
  console.error('REFUSED: parsed 0 re-export sources from lib/engine/index.ts — the reader is broken, '
    + 'and every module would read as a blocker.')
  process.exit(1)
}

const tracked = execSync('git ls-files', { encoding: 'utf8' }).trim().split('\n')
const rows = []
for (const f of tracked) {
  if (!/\.(ts|tsx)$/.test(f) || f.includes('.test.') || inEngine(f)) continue
  let t
  try { t = readFileSync(f, 'utf8') } catch { continue }
  const mods = new Set()
  for (const h of t.matchAll(DEEP)) mods.add(h[1])
  for (const re of [REL, DYN]) {
    for (const h of t.matchAll(re)) {
      const spec = h[1]
      const r = spec.startsWith('.') ? resolveRel(f, spec)
        : spec.startsWith('@/') ? spec.slice(2).replace(/\.tsx?$/, '') : null
      if (r && !ENGINE_DIRS.includes(r) && (inEngine(`${r}.ts`) || inEngine(`${r}/`))) mods.add(r)
    }
  }
  if (mods.size) rows.push({ f, blockers: Array.from(mods).filter(m => !covered.has(m)) })
}
if (rows.length === 0) {
  console.error('REFUSED: 0 files import the engine deeply. Either B7 is finished — in which case '
    + 'delete this script — or the three import regexes have stopped matching.')
  process.exit(1)
}

const api = rows.filter(r => r.f.startsWith('app/api/'))
const dist = {}
for (const r of api) dist[r.blockers.length] = (dist[r.blockers.length] ?? 0) + 1
const rulings = new Set()
for (const r of api) r.blockers.forEach(b => rulings.add(b))
const counts = {}
for (const r of api) r.blockers.forEach(b => { counts[b] = (counts[b] ?? 0) + 1 })

console.log(`app/api routes with deep engine imports: ${api.length}`)
console.log(`distinct rulings they are waiting on:    ${rulings.size}`)
console.log(`blockers per route:                      ${JSON.stringify(dist)}`)
console.log(`flippable NOW (0 blockers):              ${api.filter(r => !r.blockers.length).length}`)
console.log('\none ruling away:')
for (const r of api.filter(x => x.blockers.length === 1).sort((a, b) => a.f < b.f ? -1 : 1)) {
  // ⚠️ `/route.tsx?` — a literal '/route.ts' left `weekly-zone-card` printing as
  // `weekly-zone-cardx`, because the OG routes are `.tsx`. A display bug becomes a record.
  console.log(`  ${r.f.replace('app/api/', '').replace(/\/route\.tsx?$/, '').padEnd(28)} ${r.blockers[0]}`)
}
console.log('\ntop blockers by routes waiting:')
for (const [m, n] of Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 6)) {
  console.log(`  ${String(n).padStart(2)}  ${m}`)
}
console.log(`\n🔑 A blocker with ONE importer flips its route and promotes nobody; cheapest-first`)
console.log(`   compounds only through blockers several routes share. Tree-wide, outside app/api,`)
console.log(`   ${rows.length - api.length} more files import the engine deeply.`)
