# Design Board — `PLAN-ADJUSTED-FOR-YOU-01` (the "because of you" lines on the Plan screen)

**Date:** 2026-12-11 · **Trigger:** new runner-facing content on the Plan screen (soft, qualifies: a runner would notice) · **Tier:** FREE (engine output)
**Change:** show the §135 lines (`plan.meta.adjustments`) on the Plan screen, which has no answers readback.

## Settled-ground scan
- `WIZARD-ADJUSTED-FOR-YOU-01` (today): lines sit on their answer row in the preview's readback. 🔴 DON'T SHIP into *Why this plan* **because a note displaces another 1:1**. 🔴 DON'T SHIP a new card (Collins lost). It left the Plan screen open.
- `NOTE-SURFACE-INERT-01` (2026-11-09): *Why this plan* holds at most 3 notes / 180 words (`PLAN_RATIONALE_MAX_NOTES`, `PLAN_RATIONALE_MAX_WORDS`); the tile a board accepts losing is rarely the one it loses.
- A2 / R-4 (screen-architecture § Plan): race, arc, weeks, then what explains them. Nothing is cut.
- Token layer: `--ink-2` already used for the readback's third line. No new token.

## Evidence (measured 2026-12-11)
- cohortGrid, every 211th, uninjured bases, `planRationaleNotes(meta).length` on plans that carry a stamp: **knee 191 stamped: 0 notes 1, 1 note 48, 2 notes 93, 3 notes (at cap) 49. Age 50: 96 stamped, 40 at cap.** A line placed as a fourth note would be cut on 26% (knee) and 42% (age 50) of stamped plans, or would push out a constraint note.
- Production, service-role read: **47 live plans, 0 carry `adjustments`.** Every live plan predates the stamp, so this reaches new plans only (live-plan policy: no backfill).
- Not measured: anything on a device.

## Seats
🧭 **Zhuo.** The preview says it once and is gone. Plan is where the runner sees *"no hills for 18 weeks"* and wonders why. Success: every stamped line visible on Plan without opening anything; nothing displaced.
✋ **Silvanto.** Not a note and not a card. Inside *Why this plan*, after the notes, as plain lines in `--ink-2`, the readback's type. It must not enter the 3-note count or it repeats the defect we ruled against this morning.
🎓 **Sierra.** On Plan the answer row is not there, so the line must carry its own cause, and it does: *"No hill sessions, for your knee."* Good.
📱 **Wroblewski.** Zero input. Three lines at most (one per kind). On the one knee plan with no notes the section label renders for the lines alone; fine.
🎪 **Collins.** Wanted them at the top of Plan. **Lost again**: A2 puts the weeks first and nothing in this measurement argues for reordering a screen for a fact the runner reads once. Recorded.

## Ruling — SHIP WITH AMENDMENT (ruled, not built)
1. Under *Why this plan*, **after** the capped notes, one line per stamp from `adjustmentLine` (the same owner as the preview). Plain text, `--ink-2`, readback size. No `CoachNoteBlock`, no AIMark (rule-engine output).
2. **Outside the cap**: does not count toward `PLAN_RATIONALE_MAX_NOTES` or `_MAX_WORDS`, and never displaces a note.
3. If the plan has no notes but has a stamp, the *Why this plan* label renders for the lines alone. No stamp, nothing.
4. 🔴 DON'T SHIP at the top of Plan (Collins lost; A2 stands).
5. 🔴 DON'T SHIP on Me: Me owns the profile, the lines are about this plan.

## Artifacts owed at build
1. Pattern: `ui-patterns.md` § Answers readback (or § Why this plan): the lines' second home and the outside-the-cap rule.
2. Constant: none new.
3. Check: a markup arm: a stamped plan renders each line under *Why this plan*; a plan at the 3-note cap still renders all 3 notes plus the lines; no stamp, no line. Falsify by routing the lines through `planRationaleNotes`.

⛔ Veto: none. ⚠️ Does not settle: Today or Coach; how it looks on a device; existing plans (they carry no stamp).
