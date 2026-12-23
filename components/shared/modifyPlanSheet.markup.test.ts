import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { MODIFIABLE_ROWS } from '@/lib/plan/modifyPlan'

/**
 * P-02 — the modify-plan sheet's wiring.
 *
 * The edit logic is unit-tested in `lib/plan/modifyPlan.test.ts`, including
 * the collision semantic. This pins the things that can go wrong in the
 * plumbing without a single sentence changing.
 */
const strip = (s: string) => s
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .split('\n').filter(l => !l.trim().startsWith('//')).join('\n')

const SHEET   = strip(readFileSync(join(process.cwd(), 'components/shared/ModifyPlanSheet.tsx'), 'utf8'))
const CONFIRM = strip(readFileSync(join(process.cwd(), 'components/shared/ModifyPlanConfirm.tsx'), 'utf8'))
const DASH_RAW = readFileSync(join(process.cwd(), 'app/dashboard/DashboardClient.tsx'), 'utf8')
const DASH = strip(DASH_RAW)

describe('P-02 — the save path is the single writer', () => {
  it('⚠️ applies through the one writer, never a direct plan_json write', () => {
    // Nine routes once bypassed it and persisted unvalidated plans
    // (SAVE-VALIDATE-01). It is ALSO what supersedes week-keyed rows, so a
    // direct write would skip the collision guard as well.
    // ⚠️ ASSERTS THE INVARIANT, NOT THE LITERAL LINE. This used to pin the exact
    // expression `savePlanForUser(user.id, modifyPreview.next, supabase)`, and
    // `PLAN-SAVE-TWO-WRITER-01` (2026-10-08) legitimately changed it: accept now reads
    // `pending` (the ref, so a detached stream drain can update it) and saves a SECOND
    // time when the coordinator hands back a plan that arrived mid-save. The rule being
    // guarded — every write goes through `savePlanForUser` and never touches `plans`
    // directly — is unchanged, and a test that pins the spelling of a correct line fails
    // on a correct change while catching nothing extra.
    const i  = DASH.indexOf('async function acceptModify')
    const fn = DASH.slice(i, i + 1600)
    // ⚠️ A FOURTH ARGUMENT since ADR-027 B4b — ARCH-ENG-016's required concurrency decision,
    // `BROWSER_WRITE` here because the browser still writes `plan_json`. Matched rather than
    // loosened to `.*`: the point of this arm is that the save goes through the ONE writer with
    // the arguments it actually takes, and a wildcard would stop noticing the next change.
    // BROWSER-PLAN-WRITES-01 (2026-12-06): the browser no longer calls `savePlanForUser`; it posts
    // to `/api/plan/save` through `persistPlan`, which runs `savePlanForUser` on the server. Matched
    // on its real arguments for the same reason the old arm was.
    expect(fn).toMatch(/await persistPlan\(pending\.next, 'modify_accept', versionOf\(before\)\)/)
    expect(fn).not.toMatch(/savePlanForUser\(/)
    expect(fn).not.toMatch(/from\('plans'\)|plan_json/)
    // 🔴 And the second write — the queued enrichment — must go through it too. That is
    // the write the two-writer race was losing.
    expect(fn).toContain('const queued = modifyCoordRef.current.saveCompleted()')
  })

  it('nothing regenerates until Apply, and nothing saves until Accept', () => {
    // Two separate gates. The sheet only ever calls onApply; the save only
    // happens from the confirm step.
    expect(SHEET).toContain('onApply(applyEdits(base, edits), resets)')
    expect(SHEET).not.toContain('savePlanForUser')
    expect(CONFIRM).not.toContain('savePlanForUser')
  })

  it('the confirm step is always shown before a change lands', () => {
    // Acceptance criterion, and a brand rule: no silent structural change.
    expect(DASH).toContain('setModifyPreview({ next, resets: resetsFor(next) })')   // PLAN-REBUILD-SUPERSEDE-01: the preview asks the calendar too
    expect(DASH).toContain('<ModifyPlanConfirm')
  })
})

describe('P-02 — gated on the stored input', () => {
  it('the entry point is withheld when the plan has none', () => {
    // 45% of live plans on 2026-09-20. Regenerating from guessed inputs would
    // silently change what the runner never asked to change.
    expect(DASH).toContain("canModifyPlan(plan) ? () => { setPlanReadback(null); setModifyOrigin('plan'); setModifyOpen(true) } : undefined")
    // PLAN-DOORS-01 — Me's door has the same condition.
    expect(DASH).toContain("onOpenModify={plan && canModifyPlan(plan) ? () =>")
    expect(DASH).toContain('{onOpenModify && (')
  })
})

describe('P-02 — presentation and copy live where they belong', () => {
  it('🔴 SAVE-PATTERN-01: a SCREEN, not a sheet, and it REPLACES Plan', () => {
    // Design Board 2026-10-18 reversed P-02's sheet by name: changing a plan is one journey of screens.
    // SHEET-PRESENT-01's lesson still holds: no hand-rolled overlay, no z-index of its own.
    expect(SHEET).not.toMatch(/<Sheet\b|import Sheet\b/)
    // PLAN-CHANGE-HEADER-01 (6t-l): the pinned ScreenHeader, arrow inside, as Strength setup.
    expect(SHEET).toContain('<ScreenHeader title={ADJUST_PLAN_TITLE} sub="Nothing changes until you apply." onBack={onClose}')
    expect(SHEET).not.toMatch(/<FloatingBackButton\b/)
    expect(SHEET).not.toMatch(/position: 'fixed'|zIndex/)
    expect(DASH, 'Plan is hidden while the edit screen is up').toContain("!modifyPreview && !(modifyOpen && plan) && <PlanScreen")
  })

  it('🔴 the act-in bar is the shared pinned bar, which rests on the nav', () => {
    // This arm used to DEMAND `bottom: navH`, which was the defect: the scroller already reserves the nav, so the bar
    // floated 98pt above it with the page showing beneath (RUN-ACTIONBAR-GROUND-01).
    expect(SHEET).toMatch(/\{pending\.length > 0 && \(\s*<PinnedActions gutter="20px">/)
    expect(SHEET).not.toMatch(/position: 'sticky'/)
  })

  it('never renders a disabled primary as the resting state', () => {
    // ⚠️ THE SHAPE CHANGED, THE RULE DID NOT (R-5, PLANVERB-01). This used to
    // read `pending.length === 0 ?` — a ternary choosing between a full-width
    // Close and Apply N. The resting state is now NO BAR AT ALL: a top-right
    // dismiss in the header, and the bottom bar arrives with the work. The
    // rule is satisfied more completely than before, because there is no
    // primary in the resting state to be disabled.
    expect(SHEET, 'the act-in bar is gated on there being something to apply')
      .toContain('{pending.length > 0 && (')
    // ⚠️ THE DISMISS MOVED TO `Sheet`, THE RULE DID NOT (SHEET-CLOSE-OWNER-01,
    // 2026-09-25). This asserted the sheet renders its OWN top-right cross
    // under `{pending.length === 0 && (`. Six sheets hand-rolled three
    // different ways out, so `Sheet` now owns the close and every sheet gets
    // the same one — plus swipe-down, which the drag pill had been promising
    // and not delivering since it was written.
    //
    // 🔴 THIS TEST FAILING IS WHAT CAUGHT THAT, and the right response was to
    // follow the rule to its new home, not to delete the assertion. The
    // behaviour asserted — a browse state with a dismiss and no bottom bar —
    // is unchanged and is now guaranteed for EVERY sheet rather than this one.
    // SAVE-PATTERN-01: the browse-state dismiss is now the screen's back arrow (top-left), not a sheet's cross.
    expect(SHEET, 'the browse state still has a way out').toContain('backLabel="Back to your plan"')
    expect(SHEET, 'and no cross of its own').not.toContain('ariaLabel="Close"')
    // CTA-COMPACT-SCOPE-01 (2026-10-14) renamed this. The GUARANTEE is unchanged --
    // a pending state can still be cleared -- but "Discard changes" named the X's
    // outcome, not its own: it clears the selections and LEAVES YOU ON THE SHEET.
    expect(SHEET, 'and a pending state can still be cleared').toContain('Reset my selections')
    // The thing actually forbidden, stated directly rather than implied by a
    // ternary's presence: no `disabled` primary painted in the CTA colour
    // while nothing is pending.
    expect(SHEET).not.toMatch(/disabled=\{pending\.length === 0\}/)
  })

  it('a pending edit reads in MOSS, not amber', () => {
    // Amber is coaching-warning voice; an unapplied edit is not a warning.
    const dot = SHEET.slice(SHEET.indexOf('changed &&'), SHEET.indexOf('changed &&') + 300)
    expect(dot).toContain('var(--moss)')
    expect(dot).not.toContain('var(--warn)')
  })

  it('the row copy comes from the owner, not the component', () => {
    for (const r of MODIFIABLE_ROWS) {
      expect(SHEET, `"${r.consequence}" is retyped in the sheet`).not.toContain(r.consequence)
      expect(SHEET, `"${r.label}" is retyped in the sheet`).not.toContain(`>${r.label}<`)
    }
    expect(SHEET).toMatch(/\bMODIFIABLE_ROWS\b/)
  })

  it('reuses AdjustmentDiff rather than building a second diff', () => {
    expect(CONFIRM).toContain('<AdjustmentDiff')
    expect(CONFIRM).not.toContain('computeSessionDiff')
  })

  it('no hardcoded hex, no hardcoded font stack', () => {
    for (const [name, src] of [['sheet', SHEET], ['confirm', CONFIRM]] as const) {
      expect(src, name).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
      expect(src, name).toContain('var(--font-ui)')
    }
  })

  it('no em dash in user-facing copy', () => {
    for (const src of [SHEET, CONFIRM]) {
      for (const m of src.match(/'[^']{15,}'/g) ?? []) expect(m).not.toContain('—')
    }
  })
})

describe('P-02 — a refused edit reads as a coaching decision, not a fault', () => {
  it('a 422 surfaces the engine’s own message', () => {
    // The runner's edit can produce inputs the engine will not build (too few
    // weeks, below the base door). That is a designed refusal, not an error.
    expect(DASH).toContain("setModifyError(data.error ?? 'That change could not be built into a plan.')")
  })
})

/**
 * MODIFY-CONFIRM-01 — Design Board, 2026-09-27. The founder, on his own device:
 * *"There is no back button top left… the message with mon, tues, wed, thurs.
 * Is that across the whole plan? It doesn't tell me a lot."*
 *
 * 🔴 THE DEFECT UNDER THE MISSING ARROW WAS WORSE THAN THE MISSING ARROW.
 * `edits` was `useState` INSIDE `ModifyPlanSheet`, and reaching the confirm
 * screen unmounts that sheet. So the diff's only exit — "Keep my current plan"
 * — **destroyed every edit**, and there was no other way back. Wanting to
 * change one of two edits cost you both. His screenshot says "Apply 2 changes".
 */
describe('MODIFY-CONFIRM-01 — the diff is reversible and names its own scale', () => {
  it('🔴 clause 1 — the sheet does NOT own `edits`; the caller does', () => {
    // This is the whole fix. A back arrow over sheet-local state would return
    // the runner to an EMPTY sheet, which is the same loss with extra steps.
    expect(SHEET, 'edits went back to sheet-local state — the arrow is now a lie')
      .not.toMatch(/useState<PlanEdits>/)
    expect(SHEET).toMatch(/edits,\s*\n\s*onEditsChange,/)
    expect(DASH, 'the caller must own the edits').toMatch(/const \[modifyEdits, setModifyEdits\] = useState<PlanEdits>/)
  })

  it('🔴 clause 1 — BACK returns to the sheet and does NOT clear the edits', () => {
    // ⚠️ BOUND THE REGION. A fixed-width slice here ran past the end of the
    // handler into the NEXT prop (`onCancel={clearModify}`) and failed on a
    // string that was not in the expression under test. Same class this repo
    // has recorded four times; caught by it firing on correct code.
    const start = DASH.indexOf('onBack={() =>')
    const onBack = DASH.slice(start, DASH.indexOf('}}', start) + 2)
    expect(onBack, 'back must re-open the sheet').toContain('setModifyOpen(true)')
    expect(onBack, '🔴 back must NOT discard — that was the defect').not.toContain('setModifyEdits')
    expect(onBack, 'back must not call the discard owner either').not.toContain('clearModify')
  })

  it('🔴 clause 3 — DISCARD is the only thing that drops the edits, and it is one owner', () => {
    expect(DASH).toMatch(/function clearModify\(\)/)
    const fn = DASH.slice(DASH.indexOf('function clearModify()'), DASH.indexOf('function clearModify()') + 260)
    expect(fn).toContain('setModifyEdits({})')
    expect(DASH, '"Keep my current plan" is the discard').toMatch(/onCancel=\{clearModify\}/)
  })

  it('🔴 clause 2 — the two scales are named, because they are different objects', () => {
    // The white card is the WHOLE PLAN (weeks.length / max / sum); the day rows
    // are ONE WEEK (`p.weeks[weekIndex]`). They rendered adjacent with nothing
    // between them, and the founder read them as one list.
    expect(CONFIRM).toContain('Your whole plan')
    // ⚠️ AMENDED 2026-10-13 (Design Board `MODIFY-CONFIRM-DIFF-01`, amendment 1).
    // Clause 2's requirement — the two scales are NAMED — still holds and is what
    // this arm guards. The week label gained its filter: only CHANGED days render,
    // and live plans average 3.6 sessions of 7 days, so a bare "This week" promised
    // a week and delivered a diff.
    expect(CONFIRM).toMatch(/What changes this week\{weekLabel\}/)
    expect(CONFIRM, 'the week must name itself, not say "this week" and stop')
      .toMatch(/week \$\{weekN\} of \$\{a\.weeks\}/)
  })

  it('🔴 clause 2 — the accessible name is no longer a LIE about scope', () => {
    const DIFF = strip(readFileSync(join(process.cwd(), 'components/shared/AdjustmentDiff.tsx'), 'utf8'))
    expect(DIFF, 'aria-label was hardcoded "Plan changes" on ONE WEEK of data')
      .not.toMatch(/aria-label="Plan changes"/)
    expect(DIFF).toMatch(/aria-label=\{scopeLabel\}/)
    expect(CONFIRM, 'the confirm screen must pass the scope it is actually showing')
      .toMatch(/scopeLabel=/)
  })

  it('🔴 the back arrow is the OWNER, not a second hand-rolled one', () => {
    // UI-BACKARROW-01. `backArrowOwner.test.ts` pins the import form; this pins
    // that the control exists on this screen at all.
    // SAVE-PATTERN-01 — the frame moved to the shared ChangeConfirm; the confirm screen must use it.
    const FRAME = readFileSync(join(process.cwd(), 'components/shared/ChangeConfirm.tsx'), 'utf8')
    expect(CONFIRM).toMatch(/<ChangeConfirm\b[\s\S]{0,80}onBack=\{onBack\}/)
    // PLAN-CHANGE-HEADER-01 (6t-l): the back arrow is ScreenHeader's, pinned, so a long diff cannot scroll it away.
    expect(FRAME).toMatch(/<ScreenHeader title="Here is what changes"[^>]*onBack=\{onBack\} backLabel=\{backLabel\}/)
    expect(FRAME).not.toMatch(/<BackButton\b/)
  })
})
