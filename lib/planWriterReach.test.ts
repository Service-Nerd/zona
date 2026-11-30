// ADR-027 B8 — "never a script `.update`", and the retirement list ADR-027 says exists.
//
// 🔑 B8 IS THE LIVE-PLAN RETRO-FIX, and ADR-027 states its mechanism outright: it *"runs through
// `adapt` / `create` and the one writer, **never a script `.update`**. The operator scripts' direct
// writes are listed for retirement."* **Nothing listed them.** This does.
//
// 🔴 WHAT A DIRECT WRITE SKIPS, and none of it is theoretical — each exists because of a measured
// defect recorded in `savePlanForUser`'s own comments:
//   · `validateSavedPlan` (SAVE-VALIDATE-01) — nine mutation routes wrote unchecked
//   · `PlanSchema` (SCHEMA-LIVE-01) — the canonical schema had never run on live engine output
//   · the archive, race-identity-guarded (ADR-013's 3x handoff)
//   · `supersedeWeekKeyedRows` (PLAN-WEEK-COLLISION-01)
//   · the `plan_weekly_notes` invalidation — "a cached note narrating sessions that no longer exist"
//   · `reanchorCharityGrant` (GTM-CHARITY-04)
//   · and since 2026-11-30, ARCH-ENG-016's concurrency probe
// **Seven behaviours, one `.update`.**
//
// 📐 MEASURED 2026-11-30: **18 script files making 35 direct writes**, and only TWO scripts touch
// `savePlanForUser` at all. The app side is closed but for **one** declared exception.
//
// ⚠️ THE APP SIDE IS THE STRONG ARM. Outside `lib/plan.ts` (the owner) and `scripts/`, exactly one
// file writes `plans` directly: `app/api/generate-plan/route.ts`'s enrichment backstop, with 38 live
// firings. ARCH-ENG-016 says the one-writer rule supersedes it — but it exists because the CLIENT may
// not persist the enriched plan, so its retirement is blocked on `BROWSER-PLAN-WRITES-01`. Declared
// with that reason rather than silently tolerated, and **anything NEW on the app side fails.**
//
// 🔻 It forbids nothing that exists. It is a RATCHET: the script debt may shrink and may not grow,
// and no new app writer may appear. B8 cannot now be done the way ADR-027 says not to do it.
//
// 📐 FALSIFIED, FIVE MUTATIONS, EACH ON ITS OWN ARM: a new app-side writer · a new script writer ·
// an app exception whose reason is a placeholder · the WRITE regex pointed at a table that does not
// exist (fires the owner-control arm, which is why the owner is asserted first) · a script's count
// read as a rise.
//
// 🔴 AND MY FIRST ATTEMPT AT THE TWO THAT MATTER MOST STAYED GREEN, BECAUSE THE PROBES WERE
// UNTRACKED. The population is `git ls-files` — the repo's own rule, so a scratch file is not a
// module — so an unstaged probe is invisible and both "new writer" arms passed on nothing. Staged
// with `git add -N`, both fire. ⚠️ **That is a real property of every git-populated gate here, not
// a defect: it judges TRACKED files, so it bites at `git add` time — which is when the pre-commit
// and pre-push hooks run it anyway.** Stated because a mutation that does not reach the population
// is indistinguishable from a passing check, and that is the third time in one session.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { execSync } from 'node:child_process'
import BASELINE from './__fixtures__/planWriterBaseline.json'

const ROOT = join(__dirname, '..')
const OWNER = BASELINE.owner as string

/** `.from('plans'|'plan_archive')` followed, within one statement's reach, by a write verb. */
const WRITE = /from\('(plans|plan_archive)'\)[\s\S]{0,200}?\.(update|upsert|insert)\(/g

const SURVEY = (() => {
  const tracked = execSync('git ls-files', { cwd: ROOT, encoding: 'utf8' }).trim().split('\n')
    .filter(f => /\.(ts|tsx)$/.test(f) && !f.includes('.test.'))
  const scripts: Record<string, number> = {}
  const app: Record<string, number> = {}
  let ownerWrites = 0
  for (const f of tracked) {
    let t: string
    try { t = readFileSync(join(ROOT, f), 'utf8') } catch { continue }
    const n = Array.from(t.matchAll(WRITE)).length
    if (!n) continue
    if (f === OWNER) { ownerWrites = n; continue }
    if (f.startsWith('scripts/')) scripts[f] = n
    else app[f] = n
  }
  return { scripts, app, ownerWrites, scanned: tracked.length }
})()

describe('ADR-027 B8 — only one writer touches a live plan', () => {
  it('the population is real and the OWNER itself still writes', () => {
    // If the regex stops matching, every arm below passes on nothing. The owner is the control: it
    // must always have writes, because it is the thing doing the writing.
    expect(SURVEY.scanned).toBeGreaterThanOrEqual(400)
    expect(SURVEY.ownerWrites, `${OWNER} has no plan writes — the WRITE regex has stopped matching`)
      .toBeGreaterThanOrEqual(2)
  })

  it('🔴 no NEW app-side writer of `plans` — the app side is closed but for its declared exception', () => {
    const declared = BASELINE.app_exceptions as Record<string, number>
    const reasons = BASELINE.app_exception_reasons as Record<string, string>
    const bad: string[] = []
    for (const [f, n] of Object.entries(SURVEY.app)) {
      if (declared[f] === undefined) bad.push(`${f}: ${n} direct plan write(s), undeclared`)
      else if (n > declared[f]!) bad.push(`${f}: ${declared[f]} → ${n}`)
    }
    expect(bad, 'App code writes a live plan through the one writer, `savePlanForUser`. A direct '
      + '.update skips seven behaviours it owns (see the header). If this is deliberate, declare it '
      + 'in planWriterBaseline.json WITH the reason it cannot go through the owner.').toEqual([])
    // An exemption with no reason is just a shorter list — `backlog-verify`'s DEAD_BY_DESIGN rule.
    for (const f of Object.keys(declared)) {
      expect((reasons[f] ?? '').length, `${f} is exempt with no stated reason`).toBeGreaterThan(60)
    }
  })

  it('🔻 the script retirement list may shrink and may not grow', () => {
    const base = BASELINE.scripts as Record<string, number>
    const worse: string[] = []
    for (const [f, n] of Object.entries(SURVEY.scripts)) {
      const was = base[f]
      if (was === undefined) worse.push(`${f}: NEW script with ${n} direct plan write(s)`)
      else if (n > was) worse.push(`${f}: ${was} → ${n}`)
    }
    expect(worse, 'ADR-027 B8: "the operator scripts\' direct writes are listed for retirement". '
      + 'A new one adds to a list that is supposed to be emptying. Route it through '
      + '`savePlanForUser`, as recal-live-repair.ts and repair-adjust-week-coord.ts do.').toEqual([])
  })

  it('📐 the totals are the measured ones', () => {
    const t = BASELINE.totals as Record<string, number>
    const sf = Object.keys(SURVEY.scripts).length
    const sw = Object.values(SURVEY.scripts).reduce((a, b) => a + b, 0)
    expect(sf, `script files writing plans directly: ${sf} against ${t.script_files}`).toBeLessThanOrEqual(t.script_files!)
    expect(sw, `direct script writes: ${sw} against ${t.script_writes}`).toBeLessThanOrEqual(t.script_writes!)
    expect(Object.keys(SURVEY.app).length).toBeLessThanOrEqual(t.app_files!)
  })

  it('🔑 reconciles with the adjacent register — the two scripts that DO use the owner are in it', () => {
    // `planSaveConcurrencyReach.test.ts` counts `savePlanForUser` call sites and lists exactly these
    // two scripts as checked consumers. They appear here TOO, because both also insert into
    // `plan_archive` directly — which is the owner's job as well. Two registers, one boundary: a
    // script in neither, or in one only, means one of them is wrong about what a plan write is.
    for (const f of ['scripts/recal-live-repair.ts', 'scripts/repair-adjust-week-coord.ts']) {
      const src = readFileSync(join(ROOT, f), 'utf8')
      expect(src.includes('savePlanForUser('), `${f} no longer uses the owner`).toBe(true)
      expect((BASELINE.scripts as Record<string, number>)[f], `${f} missing from the retirement list`)
        .toBeGreaterThan(0)
    }
  })
})
