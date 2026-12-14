import { describe, it, expect } from 'vitest'
// 🔴 DASHBOARD-SCREEN-EXTRACT-04 — the subject moved into `components/dashboard/`.
// A single-file read is a vacuous green after a move. Population from the single owner.
import { dashboardSource } from '@/lib/testing/dashboardSources'
import fs from 'node:fs'
import path from 'node:path'

/**
 * LINK-HIERARCHY-01 — Design Board, 2026-09-26. SHIP (4 clauses).
 *
 * Founder: *"The buttons look too big/fat… the Run (Connect) above Log without
 * activity is actually a button, it's not clear… is it clear which buttons we
 * prefer the user to select? Ideally we want them to connect to a run right?
 * This is a real moment."*
 *
 * 🔴 THE FINDING UNDER THE OTHER THREE: THE SCREEN ARGUED WITH ITSELF. The
 * runner taps a green **MATCH A RUN** and lands on a screen whose loudest
 * control says **LOG WITHOUT ACTIVITY**, while the run they came to link sits
 * above it as a `<div>` painted the exact colour of its own ground.
 *
 * ⚠️ AND THE PREFERENCE IS DOCTRINAL, NOT TASTE. ADR-011: HealthKit is the SOR
 * and carries the HR stream; a manual log carries none, and CLAUDE.md states the
 * consequence — those runners *"get no HR-based coaching"*. Linking is materially
 * better COACHING.
 */
const ROOT = path.resolve(__dirname, '../..')
const RAW = dashboardSource()
// Comments blanked: this file's own explanation quotes the defect, and a check
// that fires on prose describing the bug it guards gets switched off.
const blank = (m: string) => m.replace(/[^\n]/g, '')
const SRC = RAW
  .replace(/\/\*[\s\S]*?\*\//g, blank)
  .replace(/\{\/\*[\s\S]*?\*\/\}/g, blank)
  .replace(/^[ \t]*\/\/.*$/gm, '')

/** The activity picker: from the list open to its closing tag. */
const picker = () => {
  const i = SRC.indexOf('stravaRuns.slice(0, 20)')
  expect(i, 'the activity list has moved — re-anchor this test').toBeGreaterThan(-1)
  return SRC.slice(i, i + 1800)
}

describe('LINK-HIERARCHY-01', () => {
  // LINK-PICKER-STAT-CARDS-01 (2026-12-10) — the row MOVED into `RunStatCard`, shared with the session screen's
  // matched run. Both arms now read the picker's call AND the card, because a check left on the picker alone
  // would pass on an empty slice (the button is no longer written here).
  const CARD = fs.readFileSync(path.join(process.cwd(), 'components/shared/RunStatCard.tsx'), 'utf8')

  it('🔴 the run row is a real <button>, not a clickable div', () => {
    const p = picker()
    expect(p, 'each run is a RunStatCard with a select handler and its selection').toMatch(/<RunStatCard[\s\S]{0,900}?selected=\{isSelected\}[\s\S]{0,200}?onSelect=/)
    expect(CARD, 'a selectable card renders a button').toMatch(/<button type="button"[^>]*onClick=\{onSelect\}/)
    expect(CARD, 'selection must be announced — a ✓ glyph announces nothing').toMatch(/aria-pressed=\{!!selected\}/)
    expect(p, 'the clickable div is gone').not.toMatch(/<div key=\{run\.id\} onClick/)
  })

  it('🔴 it takes a SURFACE — it was --bg painted on --bg, zero levels', () => {
    // The card's own ground is --card (white), which differs from the page's --bg by more than --bg-soft did;
    // the edge is --chrome-edge (ICON-EDGE-01), and selection is the conditional moss fill `:240` permits.
    expect(CARD, 'never --bg on --bg').not.toMatch(/background: selected \? [^:]*: 'var\(--bg\)'/)
    expect(CARD).toMatch(/selected \? 'var\(--moss-soft\)' : 'var\(--card\)'/)
    expect(CARD, 'a selectable card carries the control edge').toMatch(/onSelect \? 'var\(--chrome-edge\)'/)
    expect(CARD, '§ 20: always 1px, never 0.5px').not.toMatch(/0\.5px/)
    expect(CARD, 'legacy aliases resolve to real tokens').not.toMatch(/--teal|--border-col|--text-primary/)
  })

  it('🔴 the primary is the LINK, and it cannot fire before a run is picked (CTA-STANDARD-01)', () => {
    // Was: the primary EMERGED on selection (a row with no primary, deliberately). CTA-STANDARD-01 (Design Board
    // 2026-12-14) keeps the layout fixed under the thumb instead: "Link this run" is always the primary, shown and
    // disabled until a run is picked. The escape hatch is the SECONDARY beneath it, and it never routes to a bare
    // stub (RESHAPE-FIX-WAVE2B): it goes to reflect.
    const i = SRC.indexOf('data-picker-actions')
    expect(i, 'the picker action row has moved — re-anchor').toBeGreaterThan(-1)
    const row = SRC.slice(i, SRC.indexOf('</div>', SRC.indexOf('Mark done without a run', i)))
    // …and cannot re-link the run already linked: a linked session seeds `selectedActivity` with it (code review).
    expect(row).toMatch(/variant="primary"[\s\S]*disabled=\{saving \|\| !selectedActivity \|\| selectedActivity\.id === linkedActivityId\}[\s\S]*'Link this run'/)
    expect(row, 'the escape hatch is the secondary, BELOW the primary (stacked: see the measurement at the call site)')
      .toMatch(/variant="primary"[\s\S]*'Link this run'[\s\S]*variant="secondary"[\s\S]*setView\('reflect'\)[\s\S]*Mark done without a run/)
    expect(SRC.slice(SRC.indexOf('data-picker-actions'), SRC.indexOf('data-picker-actions') + 200), 'stacked').toMatch(/flexDirection: 'column'/)
    expect(row, 'the old uppercase "Just mark it done" is gone').not.toMatch(/Just mark it done/)
  })

  it('🔴 manual entry is there while the list loads (code review: gating it on loading hid it and then shifted the stack)', () => {
    const i = SRC.indexOf('data-log-manually')
    expect(i, 'the manual row has moved — re-anchor').toBeGreaterThan(-1)
    const guard = SRC.slice(SRC.lastIndexOf('{linkedActivityId == null', i), i)
    expect(guard).toMatch(/^\{linkedActivityId == null && \(/)
    expect(guard).not.toMatch(/loading/i)
  })

  it('🔴 both action rows are `compact`, because `regular` WRAPPED', () => {
    // 📐 Measured at 375pt: `regular` → both labels on two lines, row **74px**
    // against a 44px floor. `compact` → one line, exactly 44.
    // ⚠️ Sentence case with no tracking measured **identical at 74px**, so the
    // cause is the size class, not the copy and not the uppercase.
    //
    // 🔴 THE FIRST CUT OF THIS ARM ANCHORED ON THE WRONG BUTTONS. It used
    // `setShowManualModal(true)` and `onClick={handleMarkComplete}`, and BOTH
    // appear EARLIER on the same screen in other views — so it was reporting on
    // controls this ruling never touched. The population class, this time in the
    // anchor rather than the set. Anchors are now the `flex`/`minWidth` pairs
    // that are unique to these two rows.
    // ⚠️ `[^>]*` CANNOT BE USED HERE — a style prop contains arrow functions,
    // so `>` appears inside the tag. Walk back to the opening `<Button` from a
    // prop that is unique to the row, and read the whole tag.
    const tagAround = (needle: string) => {
      const i = SRC.indexOf(needle)
      expect(i, `${needle}: anchor not found — re-anchor this test`).toBeGreaterThan(-1)
      const open = SRC.lastIndexOf('<Button', i)
      return SRC.slice(open, i + needle.length)
    }
    // ⚠️ RE-ANCHORED 2026-09-27 (LOG-ONE-INTENTION-01). The `minWidth: '100px'`
    // anchor was the session row's SECONDARY — "Log manually" — and that button
    // no longer exists: the row collapsed to one primary, because "Match a run"
    // and "Log manually" were the same intention. The ruling this arm protects
    // is UNCHANGED (a wrapped label is what "too big/fat" was, and `compact` is
    // what fixes it); there is simply one row to grade instead of two.
    //
    // 🥇 THE TEST FAILED LOUDLY RATHER THAN PASSING ON AN EMPTY SET, which is
    // the whole point of `tagAround`'s explicit anchor assertion — three other
    // guards in this area quietly matched nothing when their anchor moved.
    for (const [what, needle] of [
      ["the session row's primary",   "minWidth: '120px'"],
    ] as const) {
      expect(tagAround(needle), `${what}: a wrapped label is what "too big/fat" was`)
        .toMatch(/size="compact"/)
    }
    // CTA-STANDARD-01: the picker's bottom Back is GONE (the header back steps back to the session from it), so ONE
    // remains: the skip confirmation's, which is the "no" of a yes/no, not navigation. Every `Back` is still graded.
    const backs = Array.from(SRC.matchAll(/<Button[\s\S]{0,200}?>Back<\/Button>/g))
    expect(backs.length, 'expected one Back button (the skip confirmation); the screen has changed').toBe(1)
    for (const b of backs) expect(b[0]).toMatch(/size="compact"/)
    const picker = SRC.slice(SRC.indexOf("view === 'complete' && ("), SRC.indexOf("view === 'skip' && ("))
    expect(picker, 'no second Back on the picker (CTA-STANDARD-01)').not.toMatch(/>\s*Back\s*<\/Button>/)
    // The picker's actions are a STACK now (see the call site), so they are `regular`: CTA-COMPACT-SCOPE-01 owns that
    // rule and buttonSizeScope.test.ts enforces it. Asserted here only so this file states the picker's shape.
    const actions = picker.slice(picker.indexOf('data-picker-actions'), picker.indexOf('</div>', picker.indexOf('Mark done without a run')))
    for (const btn of Array.from(actions.matchAll(/<Button\b[^]*?fullWidth/g))) expect(btn[0]).not.toMatch(/size="compact"/)
  })
})
