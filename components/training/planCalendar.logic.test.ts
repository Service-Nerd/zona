import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { moveDayRole, type MoveDayRole } from './PlanCalendar.logic'

/**
 * MOVE-ANY-FREE-DAY-01 (2026-11-30) — a free day is a move target, whichever day it is.
 *
 * 🔴 WHAT THIS REPLACES. `REORDER-BLOCKED-DAY-01` (2026-11-16) made an empty day INERT when it
 * appeared in `days_cannot_train`, with a sentence naming it as the runner's own setting. The
 * ruling was sound reasoning on a false input: **both producers derive that field as the
 * COMPLEMENT of the days the runner tapped as running days** — `GeneratePlanScreen:1166` from
 * `week.restShort`, `modifyPlan.ts:386` as `DAY_ORDER.filter(d => !days.includes(d))` — and the
 * wizard asks one question, *"Which days do you run?"*, having replaced the old days-off step.
 *
 * 📐 Live, 2026-11-30: of 37 plans carrying the field, **35 have
 * `cannot.length + days_available === 7`** — the exact complement, no independent information. The
 * other 2 are the short-key wire format from the same complement logic. **Whether a runner meant
 * "can't" rather than "don't" is unrecoverable: it was never collected.**
 *
 * ⚠️ AND THE COPY ALREADY SAID SO. The removed sentence was *"You don't run Thursdays"* — true, and
 * a statement of HABIT. Its own comment recorded that `WeekGrid` cycles Rest → Run → Long so the
 * field is *"not a run day, nothing wider"*. **The copy was corrected and the behaviour stayed a
 * prohibition.** A day you don't usually run is a perfectly good day to move a run to.
 *
 * 📐 WHY THESE ARMS AND NOT A RENDER TEST: `vitest.config.ts` is `environment: 'node'` with no
 * jsdom, so the alternative was a source assertion, and **a source assertion passes on a comment**
 * (SHEET-RAF-FALLBACK-01). The verdict is a pure function for exactly that reason.
 */

/** Comments out, line and block, positions preserved. Searching for a thing finds the comment
 *  ABOUT the thing (HOOK-RGBA-COMMENTS-01) — and the reversal is RECORDED in comments in both
 *  files below, so every source arm here must read through this. */
/** ⚠️ LINE COMMENTS FIRST. Block-first is the defect `CLAUDE.md` records for
 *  `scripts/lib/strip-comments.py`: a `/*` inside a `//` comment opens a block that runs to the
 *  next `*&#47;`. Line-first cannot do the inverse damage — a `//` inside a block only shortens a
 *  line that is being blanked anyway. Measured 0 divergence on both files today; ordered because
 *  all three arms below are `not.toContain`, so a wrong strip reads as a pass. */
const code = (s: string) => s
  .replace(/(^|[^:])\/\/[^\n]*/g, (m, p) => p + ' '.repeat(m.length - p.length))
  .replace(/\/\*[\s\S]*?\*\//g, m => m.replace(/[^\n]/g, ' '))

const OFFERABLE = { target: true, swap: false, both: false }
const SWAPPABLE = { target: true, swap: true, both: false }

function role(over: Partial<Parameters<typeof moveDayRole>[0]> = {}): MoveDayRole {
  return moveDayRole({ choices: OFFERABLE, occupied: false, rowHasSession: false, ...over })
}

describe('moveDayRole — the move-mode day verdict', () => {
  it('🔴 an EMPTY day is a move target, and the verdict no longer asks WHICH day it is', () => {
    // The fix, in one line: the role is a function of occupancy and offerability only. There is no
    // day-identity input left, so a non-running day cannot be singled out.
    expect(role()).toBe('move')
    //
    // 🔴 THE FIRST VERSION OF THIS ARM WAS HOLLOW AND A MUTATION CAUGHT IT. It read
    // `Object.keys({ choices, occupied, rowHasSession })` — a literal written in THIS FILE, so it
    // asserted nothing whatever about the function. Re-adding a `targetDay` + `blocked` input and
    // the blocked arm to `moveDayRole` left all eight arms GREEN, because the roles sweep below
    // never passes those keys so the restored arm cannot fire. **A gate whose population is the
    // test's own literal is measuring the test.**
    //
    // The signature is the thing to pin, and it lives in source: no pure call can see a parameter
    // the caller declines to pass.
    const OWNER = readFileSync('components/training/PlanCalendar.logic.ts', 'utf8')
    expect(OWNER, 'the verdict must take exactly occupancy and offerability — no day identity')
      .toContain('export function moveDayRole({ choices, occupied, rowHasSession }: {')
    expect(code(OWNER), "and must not resolve a 'blocked' role again").not.toContain("'blocked'")
  })

  it('an occupied day whose row holds a session is still a swap target', () => {
    expect(role({ choices: SWAPPABLE, occupied: true, rowHasSession: true })).toBe('swap')
  })

  it('🔴 §77 STILL HOLDS: a race on a non-running day keeps its swap', () => {
    // §77 exempts race day from `days_cannot_train` deliberately, and all 9 live occupied instances
    // are races. The old code protected this with an `!occupied` guard on the blocked arm; with the
    // arm gone the protection is structural, and this arm says so rather than assuming it.
    expect(role({ choices: SWAPPABLE, occupied: true, rowHasSession: true })).toBe('swap')
  })

  it('a day that is not offerable at all is "none"', () => {
    // The source day itself, and a day already holding two sessions (§126): nothing to explain.
    expect(role({ choices: null })).toBe('none')
    // An occupied day whose THIS row is the empty continuation slot is not a swap target.
    expect(role({ choices: SWAPPABLE, occupied: true, rowHasSession: false })).toBe('none')
  })

  it('returns exactly one of THREE roles — the fourth is gone and cannot come back', () => {
    const seen = new Set<MoveDayRole>()
    for (const choices of [null, OFFERABLE, SWAPPABLE]) {
      for (const occupied of [false, true]) {
        for (const rowHasSession of [false, true]) {
          seen.add(moveDayRole({ choices, occupied, rowHasSession }))
        }
      }
    }
    // 🔑 THE REGRESSION ARM. Before MOVE-ANY-FREE-DAY-01 this was four, including 'blocked'.
    expect(Array.from(seen).sort()).toEqual(['move', 'none', 'swap'])
  })
})

describe('the wiring — what a pure call cannot reach', () => {
  const SRC = readFileSync('components/training/PlanCalendar.tsx', 'utf8')
  const CALLER = readFileSync('app/dashboard/DashboardClient.tsx', 'utf8')

  it('the day row takes its target state from the OWNER, not from inline booleans', () => {
    expect(SRC).toContain("const isMoveTarget = role === 'move'")
    expect(SRC).toContain("const isSwapTarget = role === 'swap'")
    expect(SRC).not.toContain('const isMoveTarget = !!choices')
    expect(SRC).not.toContain('const isSwapTarget = !!choices')
  })

  it('🔑 THE MOVE UI DOES NOT READ THE RUNNER\'S NON-RUNNING DAYS — the property the board ruled', () => {
    // The field stays in the plan and the ENGINE keeps using it for placement (§18,
    // INV-PLAN-NO-SESSIONS-ON-BLOCKED-DAYS) — correct, and untouched. What must not happen again is
    // a CONTROL treating it as a prohibition.
    //
    // 🔴 AND MY HEADLINE FOR THIS ARM WAS FALSE, CAUGHT BY CODE REVIEW. It said "FAILS BEFORE AND
    // PASSES AFTER" of all three assertions. Measured against `HEAD`: `days_cannot_train` appeared
    // in the pre-fix component **three times, all in COMMENTS**, and this arm reads the stripped
    // source — so that assertion was green before the fix too. **It is a FORWARD guard** (it would
    // catch a future direct read), not a regression one. The two that actually bite are
    // `blockedLine` and `blockedDays`, and the regression claim belongs to them.
    // ⚠️ Comments stripped: searching for the thing finds the comment about the thing
    // (HOOK-RGBA-COMMENTS-01), and the header above deliberately names the field.
    expect(code(SRC), 'PlanCalendar must not read the runner\'s non-running days')
      .not.toContain('days_cannot_train')
    expect(code(SRC), 'nor carry a blocked-day role or sentence').not.toContain('blockedLine')
    expect(code(CALLER), 'and the caller must not pass them in').not.toContain('blockedDays')
  })

  it('the move-mode day line keeps ONE type register, so it cannot drift back to a literal', () => {
    // ⚠️ One caller now, and kept deliberately: the const is what took this line out of
    // `microLabel.test.ts`'s population, so inlining it would return that register to 18 while the
    // real debt is unchanged — the consolidation-hides-debt trap, run backwards.
    expect(SRC).toContain('const MOVE_MODE_LINE: React.CSSProperties')
    expect(SRC).toContain("{ ...MOVE_MODE_LINE, color: 'var(--moss-strong)' }")
    // ⚠️ BOUNDED TO THE MOVE-HERE BRANCH, not the file. My first cut was
    // `not.toMatch(/fontSize: '11px'[^}]*letterSpacing/)` over the whole source and went red on an
    // unrelated, legitimate section-label const at the top — *bound the region, never grep the
    // file*, which this repo has recorded four times. The property is that the move line takes its
    // type from the const, so assert the branch spreads it and spells no size of its own.
    // ⚠️ AND LOCATED IN THE STRIPPED SOURCE, because `indexOf('Move here')` on the raw file finds
    // the COMMENT about the line — twice above, in this very file's header. Third instance of
    // HOOK-RGBA-COMMENTS-01 in one sitting, and the reason the reader is shared.
    const SRC_CODE = code(SRC)
    const at = SRC_CODE.indexOf('Move here')
    expect(at, 'the Move here line must exist in CODE, not only in a comment').toBeGreaterThan(0)
    const branch = SRC_CODE.slice(SRC_CODE.lastIndexOf('{isMoveTarget ?', at), at)
    expect(branch, 'the move line must not re-inline a size').not.toMatch(/fontSize:/)
    expect(branch).toContain('MOVE_MODE_LINE')
  })
})
