#!/usr/bin/env node
// GUARD-UNUSED-DECL-01 — a dead declaration is invisible here, and nothing looked.
//
// 🔴 WHY THIS EXISTS. `tsconfig.json` has `noUnusedLocals` OFF, eslint is `verify:hooks` (react-hooks
// only) on `app/ components/ lib/`, and `tsc --noEmit` is silent about an import nobody reads. So a
// dead declaration leaves no trace at all. ADR-027's strangler creates them by construction — every
// brick moves a function and orphans whatever only it used — and B4r's remedy was a HAND-ROLLED
// one-reference grep over the two names I happened to expect. 📐 Run as a census on 2026-11-29, the
// compiler flag that already existed found **17 in `ruleEngine.ts`, of which ONE was that day's move**,
// and **332 repo-wide**. A check that depends on remembering which names to grep is not a check.
//
// ⚠️ IT IS A RATCHET, NOT A CLEAN-UP. 332 is declared debt, per file, in
// `lib/__fixtures__/unusedDeclBaseline.json`. Debt may FALL freely; it may not RISE. Turning
// `noUnusedLocals` on in `tsconfig.json` would fail the build 332 times and be reverted within the
// hour — this repo has recorded four times that a guard firing on ordinary work gets switched off,
// which it also records as equivalent to having no guard.
//
// ⚠️ PER FILE, NOT A TOTAL. A total lets a new dead import in one file hide behind a deletion in
// another, which is `A THRESHOLD CANNOT SEE A MISSING MEMBER` in a different costume.
//
// ⚠️ AN UNPARSEABLE RUN IS A REFUSAL, NEVER A PASS. `sweep-colours`'s first cut answered
// `CLEAN — 0 files` for a population it had failed to select; here, zero diagnostics against a
// non-empty baseline means the compiler did not run the way this script thinks it did.
//
// ⚠️ WHAT IT WILL NOT CHECK, printed every run: an unused EXPORT. `noUnusedLocals` is module-scoped,
// so a function exported and imported by nobody is invisible to it. That is a different gate
// (`knip`/`ts-prune` shaped) and a different decision.
//
// Usage: node scripts/check-unused.mjs [--write]
//   ZONNA_TSC_CMD  override the compiler command (the test injects a fixture producer, for the same
//                  reason `verify-cap-config.mjs` takes CAP_CONFIG_PATH and pre-push takes ZONNA_TSC_CMD)
//   ZONNA_UNUSED_BASELINE  override the baseline path (the test mutates a scratch copy)

import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { execSync } from 'node:child_process'
import { resolve } from 'node:path'

const ROOT = resolve(new URL('..', import.meta.url).pathname)
const BASELINE = process.env.ZONNA_UNUSED_BASELINE ?? resolve(ROOT, 'lib/__fixtures__/unusedDeclBaseline.json')
// 🔴 `--noUnusedParameters` IS HERE BECAUSE CODE REVIEW MEASURED THAT `--noUnusedLocals` DOES NOT
// COVER PARAMETERS, while this file's header, the baseline's own reason field and CLAUDE.md all said
// it did. Three records claiming a coverage the compiler does not give. Adding the flag costs **32
// more declarations** (320 → 352) and makes the claim true, which is the better of the two repairs:
// retracting it would have left the gap and the sentence would merely have stopped lying about it.
const TSC = process.env.ZONNA_TSC_CMD ?? 'npx tsc --noEmit --noUnusedLocals --noUnusedParameters --listFiles'
const WRITE = process.argv.includes('--write')

// The unused family, listed EXPLICITLY rather than matched as `TS61\d\d`: TS6133 'x' is declared
// but its value is never read · TS6138 property never read · TS6192 all imports in a declaration
// unused · TS6196 declared but never used · TS6198 all destructured elements unused · TS6199 all
// variables unused · TS6205 all type parameters unused.
// 🔴 TS6198 IS HERE BECAUSE THE FIRST RUN REFUSED ON IT, which is the arm below working: an
// unrecognised diagnostic is treated as "the tree does not compile" and stops the census rather than
// being silently dropped from it. A code added to this list is a DECISION; one missing is a loud
// refusal, never a quiet undercount.
const CODES = /error TS(6133|6138|6192|6196|6198|6199|6205):/

// 🔴 THE EXIT STATUS WAS DISCARDED WITH `|| true` AND CODE REVIEW FALSIFIED IT: one diagnostic fed in
// against the real 320-entry baseline printed `✓ 131 file(s) improved` and exited 0. A compile that
// DIED reads as a tree that got better.
//
// 🔴 BUT THE FIRST REPAIR WAS WRONG AND IT FIRED ON A GOOD RUN. I wrote "0, 1 are measurements and 2+
// is fatal", which is TypeScript's `ExitStatus` enum read as if those names meant what they sound
// like. MEASURED, on this tree, same program, same day:
//     npx tsc --noEmit --noUnusedLocals --noUnusedParameters --listFiles   -> 1
//     npx tsc --noEmit --noUnusedLocals                                    -> 2
// `DiagnosticsPresent_OutputsSkipped` is 1 and `DiagnosticsPresent_OutputsGenerated` is 2, and WHICH
// one an ordinary diagnostic run returns depends on the flags. **So the exit code does not
// discriminate "diagnostics" from "died" at all**, and gating on it refused a correct census.
// ⚠️ It also explains an exit 2 I could not account for an hour earlier and recorded as unexplained:
// it was this arm, firing correctly on its own wrong premise.
//
// 🔑 THE DISCRIMINATOR IS THE CONTENT, NOT THE CODE, and the arms for it were already here: a
// non-unused diagnostic, an unknown unused code, an unparseable line, zero diagnostics against a
// non-empty baseline, and — the one that actually catches a DIED compile — a baselined file absent
// from `--listFiles`. A compile that fell over early lists few files or none, and that is measurable.
// Only 3+ (`InvalidProject`, `ProjectReferenceCycle`) is refused on the code alone.
function run() {
  try {
    const stdout = execSync(`${TSC} 2>&1`, { cwd: ROOT, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 })
    return { stdout, code: 0 }
  } catch (e) {
    return { stdout: (e.stdout ?? '') + (e.stderr ?? ''), code: e.status ?? 1 }
  }
}

const { stdout: out, code: tscCode } = run()
const lines = out.split('\n')

if (tscCode > 2) {
  console.error(`REFUSED — the compiler exited ${tscCode} (an invalid project or a reference cycle), so there is no program to census.`)
  console.error(`  command: ${TSC}`)
  for (const l of lines.filter(Boolean).slice(0, 8)) console.error('  ' + l)
  process.exit(2)
}

// ⚠️ `--listFiles` prints every file the program INCLUDED, which is how a narrowed compile is caught.
// A baselined file absent from that list was not compiled, so its zero is not an improvement — it is
// an absence written as a value, which is the thing this repo records most often.
const compiled = new Set(
  lines.filter(l => /\.(ts|tsx|d\.ts)$/.test(l.trim()) && !/error TS/.test(l))
       .map(l => l.trim().startsWith(ROOT) ? l.trim().slice(ROOT.length + 1) : l.trim()))

// A diagnostic that is NOT one of the unused codes means the tree does not compile, and then the
// unused census is measured against a different program than the one that ships. Refuse.
const otherErrors = lines.filter(l => /error TS\d+:/.test(l) && !CODES.test(l))
if (otherErrors.length > 0) {
  const unknownUnused = otherErrors.filter(l => /error TS61\d\d:/.test(l))
  if (unknownUnused.length > 0) {
    console.error('REFUSED — an unused-family diagnostic this script does not know. Add the code to CODES deliberately:')
    for (const l of unknownUnused.slice(0, 5)) console.error('  ' + l)
    process.exit(2)
  }
  console.error('REFUSED — the tree has non-unused type errors, so this census is not of the shipping program:')
  for (const l of otherErrors.slice(0, 10)) console.error('  ' + l)
  process.exit(2)
}

const counts = {}
for (const l of lines) {
  if (!CODES.test(l)) continue
  const m = l.match(/^(.+?)\((\d+),(\d+)\)/)
  if (!m) {
    console.error(`REFUSED — could not parse a diagnostic's file: ${l}`)
    process.exit(2)
  }
  counts[m[1]] = (counts[m[1]] ?? 0) + 1
}

// 🔴 A MISSING BASELINE SILENTLY BECAME `{files:{}}`, WHICH DISARMED THE ZERO-DIAGNOSTIC REFUSAL
// BELOW — code review falsified it: no baseline plus a silent compiler exited 0 reporting
// `baseline 0`. `test-hooks.sh` already records this exact state as "the one state in which a gutted
// suite passes". An absent register is a refusal; only `--write` may create one.
if (!existsSync(BASELINE) && !WRITE) {
  console.error(`REFUSED — no baseline at ${BASELINE}. Create it deliberately with \`--write\`; an absent register is not an empty one.`)
  process.exit(2)
}
const baseline = existsSync(BASELINE) ? JSON.parse(readFileSync(BASELINE, 'utf8')) : { files: {} }
const base = baseline.files ?? {}
const total = Object.values(counts).reduce((a, b) => a + b, 0)
const baseTotal = Object.values(base).reduce((a, b) => a + b, 0)

// The population arm: every file the baseline names must have been compiled, or its count is not a
// measurement. Skipped when the compiler is injected without `--listFiles` (the test's fixtures),
// which is stated rather than silent.
if (compiled.size === 0) {
  if (!process.env.ZONNA_TSC_CMD) {
    console.error('REFUSED — the compiler printed no file list, so the population is unknown. `--listFiles` must be in the command.')
    process.exit(2)
  }
  console.log('  ⚠️  population arm SKIPPED: the injected compiler printed no file list (unverified, not passed).')
} else {
  const uncompiled = Object.keys(base).filter(f => !compiled.has(f) && existsSync(resolve(ROOT, f)))
  if (uncompiled.length > 0) {
    console.error(`REFUSED — ${uncompiled.length} baselined file(s) exist on disk but were not compiled, so their counts are absences, not zeros:`)
    for (const f of uncompiled.slice(0, 10)) console.error('  ' + f)
    process.exit(2)
  }
}

if (total === 0 && baseTotal > 0) {
  console.error(`REFUSED — 0 diagnostics parsed against a baseline of ${baseTotal}. The compiler did not run as expected.`)
  console.error(`  command: ${TSC}`)
  console.error(`  output head: ${lines.slice(0, 3).join(' | ')}`)
  process.exit(2)
}

if (WRITE) {
  writeFileSync(BASELINE, JSON.stringify({
    item: 'GUARD-UNUSED-DECL-01',
    reason: 'Declared debt: unused locals/imports/params per file. `noUnusedLocals` is off in tsconfig.json, '
      + 'so these are invisible to `tsc --noEmit`. Debt may FALL freely and may NOT RISE. Re-baseline with '
      + '`npm run check:unused -- --write` and say in the commit which file moved and why — never to go green.',
    measured: new Date().toISOString().slice(0, 10),
    total,
    files: Object.fromEntries(Object.entries(counts).sort(([a], [b]) => a.localeCompare(b))),
  }, null, 2) + '\n')
  console.log(`baseline written — ${total} unused declarations across ${Object.keys(counts).length} files`)
  process.exit(0)
}

const risen = []
const newFiles = []
const fallen = []
for (const [f, n] of Object.entries(counts)) {
  const b = base[f]
  if (b == null) newFiles.push([f, n])
  else if (n > b) risen.push([f, n, b])
}
for (const [f, b] of Object.entries(base)) {
  const n = counts[f] ?? 0
  if (n < b) fallen.push([f, n, b])
}

console.log(`unused declarations: ${total} across ${Object.keys(counts).length} files (baseline ${baseTotal})`)
if (fallen.length > 0) {
  console.log(`  ✓ ${fallen.length} file(s) improved — re-baseline with \`npm run check:unused -- --write\``)
  for (const [f, n, b] of fallen.slice(0, 8)) console.log(`      ${f}: ${b} → ${n}`)
}
console.log('  ⚠️  WILL NOT CHECK: an unused EXPORT. Both flags are module-scoped, so a function')
console.log('      exported and imported by nobody is invisible here. That needs knip/ts-prune —')
console.log('      a different gate with its own false-positive surface, and a separate decision.')

if (newFiles.length === 0 && risen.length === 0) {
  console.log('\n✓ no new unused declarations.')
  process.exit(0)
}

console.error('\n✗ NEW UNUSED DECLARATIONS — delete them, or re-baseline with a stated reason:')
for (const [f, n, b] of risen) console.error(`  ${f}: ${n}, was ${b}`)
for (const [f, n] of newFiles) console.error(`  ${f}: ${n}, not in the baseline`)
process.exit(1)
