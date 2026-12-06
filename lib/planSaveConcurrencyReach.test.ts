// ARCH-ENG-016 — WHICH plan writes compare-and-set, as a ratchet over the tree.
//
// 🔑 WHY A SWEEP AS WELL AS THE BEHAVIOURAL SUITE. `planSaveConcurrency.test.ts` proves the probe
// WORKS. It cannot say how much of the product uses it, and that is the number that matters: the
// guard is only worth what its reach is. `configConsumer.test.ts` exists one layer down for the
// same reason — a value can be authored, correct and read by nothing.
//
// 🔻 THE UNCHECKED SET IS THE WORK LIST, AND IT MAY SHRINK, NOT GROW. Eight of the twelve are
// `DashboardClient`, which is ARCH-ENG-016's other half in as many words: "the browser never writes
// `plan_json`". Each is a different runner flow behind its own future route. Two are
// migrate-on-read, where the absence of a stored row IS the branch condition. Two are the post-race
// proposal routes, which save a plan computed at proposal time and never read the row they replace.
//
// ⚠️ IT CLASSIFIES BY THE FOURTH ARGUMENT, PARSED, not by grepping the file. The first census I ran
// counted `expect_version` and `unchecked` occurrences per FILE and reported 9 and 9 — wrong both
// ways, because the five routes pass a TERNARY holding both and the parameter declaration itself
// matched the call pattern. **A count of occurrences is not a count of call sites.**
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { execSync } from 'node:child_process'

const ROOT = join(__dirname, '..')

/** Split a call's argument list on TOP-LEVEL commas — a nested object or ternary is one argument. */
function topLevelArgs(body: string): string[] {
  let depth = 0
  const parts: string[] = ['']
  for (const ch of body) {
    if ('([{'.includes(ch)) depth++
    else if (')]}'.includes(ch)) depth--
    if (ch === ',' && depth === 0) parts.push('')
    else parts[parts.length - 1] += ch
  }
  return parts
}

type Kind = 'checked' | 'unchecked' | 'forwarded'

const SITES = (() => {
  const files = execSync("git ls-files 'app' 'lib' 'components' 'scripts'", { cwd: ROOT, encoding: 'utf8' })
    .trim().split('\n')
    .filter(f => /\.(ts|tsx)$/.test(f) && !f.includes('.test.'))
  const out: Array<{ file: string; kind: Kind; arg: string }> = []
  for (const f of files) {
    const t = readFileSync(join(ROOT, f), 'utf8')
    // 🔴 BOTH WRITERS, AND THE SECOND ONE IS WHY THE FIRST CUT OF THIS SWEEP WAS WRONG. It read
    // `savePlanForUser(` only — so the FOUR proposal routes were invisible, because they hand their
    // decision to `applyAnsweredProposal`, which forwards it. I then asserted those four as direct
    // sites and the arm failed, which is the population excluding the cases at risk, in the sweep
    // written to measure reach. `applyAnsweredProposal`'s `concurrency:` property is the same
    // decision at the same altitude and belongs in the same census.
    for (const m of Array.from(t.matchAll(/savePlanForUser\(/g))) {
      const before = t.slice(Math.max(0, m.index! - 40), m.index!)
      if (/function\s+$/.test(before)) continue
      let depth = 1, j = m.index! + m[0].length
      while (j < t.length && depth > 0) {
        if ('([{'.includes(t[j]!)) depth++
        else if (')]}'.includes(t[j]!)) depth--
        j++
      }
      const args = topLevelArgs(t.slice(m.index! + m[0].length, j - 1))
      if (args.length < 4) continue
      const arg = args[3]!.trim()
      // A bare identifier or property access FORWARDS its caller's decision; it is not a site's own.
      const kind: Kind = arg.includes('expect_version') ? 'checked'
        : /^[A-Za-z_$][\w$]*(\.[\w$]+)*$/.test(arg) && !/^[A-Z_]+$/.test(arg) ? 'forwarded'
        : 'unchecked'
      out.push({ file: f, kind, arg })
    }
    // The proposal routes' decision, named rather than positional.
    for (const m of Array.from(t.matchAll(/applyAnsweredProposal\(/g))) {
      const before = t.slice(Math.max(0, m.index! - 40), m.index!)
      if (/function\s+$/.test(before)) continue
      let depth = 1, j = m.index! + m[0].length
      while (j < t.length && depth > 0) {
        if ('([{'.includes(t[j]!)) depth++
        else if (')]}'.includes(t[j]!)) depth--
        j++
      }
      const body = t.slice(m.index! + m[0].length, j - 1)
      const mm = /concurrency:\s*([\s\S]*?)(?:,\n|\n\s*\})/.exec(body)
      if (!mm) continue
      const arg = mm[1]!.trim()
      out.push({
        file: f,
        kind: arg.includes('expect_version') ? 'checked' : 'unchecked',
        arg,
      })
    }
  }
  return out
})()

const by = (k: Kind) => SITES.filter(s => s.kind === k)
const countByFile = (k: Kind) => {
  const m: Record<string, number> = {}
  for (const s of by(k)) m[s.file] = (m[s.file] ?? 0) + 1
  return m
}

describe('ARCH-ENG-016 — concurrency reach across every plan write', () => {
  it('the population is real', () => {
    // Without this every arm below is satisfied by finding nothing at all.
    expect(SITES.length, 'no savePlanForUser call sites found — the parser or the glob is broken')
      .toBeGreaterThanOrEqual(15)
  })

  it('📐 every call site is classified — none is left unanswered', () => {
    // `tsc` already makes the argument REQUIRED, so an unclassified site cannot compile. This arm
    // guards the PARSER: a shape it cannot read would silently drop a site from both counts.
    expect(SITES.filter(s => !s.arg).length).toBe(0)
    expect(by('checked').length + by('unchecked').length + by('forwarded').length).toBe(SITES.length)
  })

  it('🔴 the CHECKED sites are the measured ones', () => {
    expect(countByFile('checked')).toEqual({
      'app/api/adjust-plan/route.ts': 1,
      'app/api/confirm-adjustment/route.ts': 1,
      // BROWSER-PLAN-WRITES-01: the enrichment backstop, a direct `.update` until 2026-12-06.
      'app/api/generate-plan/route.ts': 1,
      'app/api/maintenance-block/route.ts': 1,
      // BROWSER-PLAN-WRITES-01: the browser's door. Checked when the browser holds the version its
      // change was derived from, `unchecked` (with the flow named) when it does not; one call site.
      'app/api/plan/save/route.ts': 1,
      'app/api/post-race-reshape/route.ts': 1,
      'app/api/recalibrate-taper/route.ts': 1,
      'app/api/recalibrate-zones/route.ts': 1,
      'app/api/revert-adjustment/route.ts': 1,
      'scripts/recal-live-repair.ts': 2,
      'scripts/repair-adjust-week-coord.ts': 1,
    })
  })

  it('🔻 the UNCHECKED set is the work list, and it may shrink but not grow', () => {
    // A ratchet. Closing one of these is progress and edits this arm with the reason in the commit;
    // a NEW unchecked write is a regression and fails here. ⚠️ Changing a number to go green is the
    // one thing this must never be used for — `cohort:shape`'s rule, one layer up.
    expect(countByFile('unchecked')).toEqual({
      // ARCH-ENG-016's other half CLOSED (BROWSER-PLAN-WRITES-01): DashboardClient's 8 are gone; the
      // browser posts to `/api/plan/save`, counted above. `browserNeverWritesPlan.test.ts` holds it.
      // Migrate-on-read: these branches run only when no stored row exists.
      'lib/plan.ts': 2,
      // The plan is `reshaped_plan_json`, computed at proposal time; the row is never read.
      'app/api/post-race-reshape/confirm/route.ts': 1,
      'app/api/post-race-reshape/revert/route.ts': 1,
    })
  })

  it('every `unchecked` reason is a real sentence, not a placeholder', () => {
    // The type requires a string; it cannot require a MEANING. An empty or one-word reason is the
    // thing the register pattern exists to prevent — "an entry with no reason is just a shorter
    // list", as `backlog-verify`'s own DEAD_BY_DESIGN says.
    const sources = Array.from(new Set(by('unchecked').map(s => s.file)))
    for (const f of sources) {
      const t = readFileSync(join(ROOT, f), 'utf8')
      for (const m of Array.from(t.matchAll(/unchecked:\s*(?:'([^']*)'|"([^"]*)")/g))) {
        const reason = m[1] ?? m[2] ?? ''
        expect(reason.length, `${f}: an \`unchecked\` reason must say what would make it a check`)
          .toBeGreaterThan(40)
      }
    }
  })

  it('only ONE site forwards its caller\'s decision, and it is the shared proposal writer', () => {
    // `applyAnsweredProposal` does not read the plan — its caller does — so it must not decide.
    // A second forwarder would mean a second place where the decision has no owner.
    expect(countByFile('forwarded')).toEqual({ 'lib/supabase/applyAnsweredProposal.ts': 1 })
  })
})
