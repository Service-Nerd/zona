// 🔴 STRANGLER-SWEEP-POPULATION-01 — a sweep that globs `lib/plan` must also glob `lib/engine`.
//
// ADR-027 moves prescription code out of `lib/plan/ruleEngine.ts` into `lib/engine/planner/` one
// brick at a time. 📐 **`ruleEngine.ts` has gone 10,846 → 8,777 lines across B4a–B4k, a net −2,069** (2,216 deletions /
// 147 insertions summed over the eleven brick commits, `wc -l` at both ends, read AFTER the commit —
// the first cut of this line said 8,774 / −2,072, measured before that commit's own review fixes). 🔴 **The figure read "1,206" until B4j and
// "9,125 / −1,721" until B4k, and BOTH were wrong** — the second because 10,846 was a `wc -l` newline
// count and 9,125 a split-on-newline count, two definitions either side of one subtraction. The
// per-commit sum through B4i was 1,510 and the range diff 1,488, so "1,206" matched nothing.
// Re-derived because a number in a record rots exactly as fast as a reason does. Every repo-wide
// sweep that hand-writes its population directory by directory therefore shrinks a little with each
// brick, silently, and a sweep whose population shrinks reports CLEANER, never redder.
//
// 🔴 TWO WERE ALREADY BLIND WHEN THIS WAS WRITTEN (found in B4i, both fixed in the same commit):
//   · `hardcodedUnits.test.ts` — 📐 28 hits in `lib/engine/` it had never opened. The only reason
//     anyone noticed is that ONE moved line happened to be registered debt, so the "every
//     registered site still exists" arm fired. **A fix fires that same arm, and a move is not a
//     fix** — so that arm was the only thing between the gate and silent shrinkage, and it can see
//     only the moves that happen to carry a registered site.
//   · `prescribedFieldsRendered.test.ts` — the gate whose whole subject is *"the engine writes it,
//     so something must render it"*. 📐 Every prescribed field had writer files it could not see
//     (`long_run_hrs` 6 → 10, `weekly_km` 40 → 50, `distance_km` 66 → 78). Verdicts unchanged at
//     8/8 both ways — **the population was wrong, not yet the answers.** Falsified on its RESERVED
//     arm, which is where it bites: a planted `fueling_protocol:` producer in
//     `lib/engine/planner/` fires with the wide glob and passes **8/8 GREEN** with the narrow one.
//     That is `run_walk_strategy` — invisible for three days while its invariant stayed green — in
//     its new home.
//
// ⚠️ MOST SWEEPS ARE FINE AND THAT IS THE POINT: the four others that mention `lib/plan` glob
// `git ls-files app lib components` whole and filter, so they followed the code without an edit.
// **The fix pattern already existed in this repo; two files did not use it.** This arm is the
// cheapest way to stop a third.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { execSync } from 'node:child_process'
import { stripComments } from './planner/__enginePopulation'

// 🔴 THREE FALSE POSITIVES BEFORE THIS ARM WAS RIGHT, EACH A LESSON THIS REPO ALREADY HAS:
//   1. **Grepped the whole file** → `raceNotesRetired.test.ts` carries `'lib/plan/goalPace5k.test.ts'`
//      as a key in an exemption MAP. A quoted path in a data structure is not a pathspec.
//      **Bound the region, never grep the file.**
//   2. **Judged the word `lib` by what follows it** → `git ls-files app components lib', { encoding…`
//      is the whole tree and read as narrow, because `lib` was followed by a quote, not a space.
//   3. **Read a `git ls-files` inside a COMMENT** → `hardcodedUnits.test.ts`'s header QUOTES
//      `git ls-files 'lib/plan/**/*.ts'` while explaining the 2026-09-23 defect, so this arm flagged
//      the very file it had just been used to fix. `HOOK-RGBA-COMMENTS-01`, from a third side.
//
// 🔴 AND THE REGEX I REACHED FOR FIRST COULD NOT BE MADE RIGHT: `git ls-files'` is immediately
// followed by the CLOSING quote of its own literal, so any alternation over quoted spans runs away
// into the rest of the statement. **Lexing JavaScript with a regex needs a parser** —
// `scripts/lib/strip-comments.py`'s suite records the same conclusion for the same reason. So the
// command text is assembled by a scanner instead: find the literal that CONTAINS `git ls-files`
// (walk back to its opening delimiter, forward to its close), then append each literal joined to it
// by `+`. Nothing outside those literals is ever read.

/** The shell command text of each `git ls-files` call: its own string literal plus `+`-joined ones. */
function lsFilesCommands(src: string): string[] {
  const out: string[] = []
  for (let i = src.indexOf('git ls-files'); i >= 0; i = src.indexOf('git ls-files', i + 1)) {
    let open = i
    while (open > 0 && !`'"\``.includes(src[open])) open--
    const q = src[open]
    if (!`'"\``.includes(q)) continue
    let end = open + 1
    while (end < src.length && src[end] !== q) end += src[end] === '\\' ? 2 : 1
    let cmd = src.slice(open + 1, end)
    // Follow `+ "…"` concatenations, which is how every multi-pathspec call here is written.
    let k = end + 1
    for (;;) {
      const m = /^\s*\+\s*(['"`])/.exec(src.slice(k))
      if (!m) break
      const q2 = m[1]
      let st = k + m[0].length
      let e2 = st
      while (e2 < src.length && src[e2] !== q2) e2 += src[e2] === '\\' ? 2 : 1
      cmd += src.slice(st, e2)
      k = e2 + 1
    }
    out.push(cmd)
  }
  return out
}

/** A pathspec naming `lib/plan` or `lib/coaching` — the strangler's SOURCE. */
const SOURCE = /'lib\/(plan|coaching)\/[^']*'/
/** A pathspec naming `lib/engine` — its DESTINATION. */
const DEST = /'lib\/engine\/[^']*'/
/** No pathspec at all, or a bare directory like `lib`: the whole tree, which follows the code itself.
 *  ⚠️ `lib` may be followed by a quote or a comma, not only whitespace — `git ls-files app components
 *  lib', { encoding…` was my second false positive. Judge the WORD, not what comes after it. */
const WHOLE_TREE = (args: string) => !/'/.test(args) || /(^|\s)lib(?=\s|'|,|$)/.test(args)

describe('STRANGLER-SWEEP-POPULATION-01', () => {
  const files = execSync("git ls-files 'lib/**/*.test.ts' 'lib/*.test.ts' 'scripts/**/*.ts' 'scripts/*.ts'",
    { cwd: process.cwd(), encoding: 'utf8' }).trim().split('\n').filter(Boolean)

  it('the population is real', () => {
    // A zero-length list would make the arm below pass vacuously, which this repo has shipped.
    expect(files.length, 'no candidate sweeps found — the glob is broken').toBeGreaterThan(50)
  })

  it('🔴 no sweep globs the strangler SOURCE without its DESTINATION', () => {
    const offenders: string[] = []
    for (const f of files) {
      // 🔴 AND COMMENTS ARE STRIPPED, which was my THIRD false positive and the same lesson from a
      // third side: `hardcodedUnits.test.ts`'s header QUOTES `git ls-files 'lib/plan/**/*.ts'` while
      // explaining the 2026-09-23 defect — so this arm flagged the file it had just been used to fix.
      // `HOOK-RGBA-COMMENTS-01`: a guard that reads prose about the defect reports the defect.
      const src = stripComments(readFileSync(join(process.cwd(), f), 'utf8'))
      for (const cmd of lsFilesCommands(src)) {
        if (WHOLE_TREE(cmd)) continue             // whole tree; follows the code by itself
        if (!SOURCE.test(cmd)) continue           // does not reach into the strangler's source
        if (DEST.test(cmd)) continue              // already follows it
        offenders.push(f)
        break
      }
    }
    expect(
      offenders,
      'This sweep reaches into `lib/plan` or `lib/coaching` by pathspec and cannot see ' +
      '`lib/engine`, so every ADR-027 brick quietly shrinks what it checks. Add ' +
      "\"'lib/engine/*.ts' 'lib/engine/**/*.ts'\" to its pathspecs, or glob `lib` whole and filter. " +
      'If the sweep genuinely must NOT see L3, say why in a comment beside its glob and add it here.',
    ).toEqual([])
  })
})
