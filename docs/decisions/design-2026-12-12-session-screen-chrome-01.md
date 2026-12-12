# Design Board — SESSION-SCREEN-CHROME-01: the open session's pinned chrome, Up next, and its labels

**Date:** 2026-12-12 · **Input:** founder screenshots of the open session after a run arrived (*"I don't think the up next card looks right. Also not sure about the static header and the header underneath it when you scroll"*) · **Trigger:** soft (what the runner sees changes) · **Tier:** n/a

## Settled-ground scan
- **`LINK-ENTRY-JOURNEY-01` ruling (4), 2026-12-10:** *"the action block moves directly under the zone row, in every state, not a bottom bar."* The build departed (kept the pinned bar), argued on *"visible at every scroll position (measured 737 of 812)"*. **That measurement was the unrun state.** The matched state was not measured.
- **`LOG-ONE-INTENTION-01`:** before a run, *Log this run* + *Skip*; the strip appears once a run is matched or logged. Unchanged.
- **2026-10-22 `SESSION-LOGGED-HERO-01`:** a reopened LOGGED session reads card → Kit / locked preview → **Up next** → Unlink. No ruling places Up next on an unlogged session; the paid pre-run render came from `ee0010d2`'s condition `hasPaidAccess || isComplete`, never ruled.
- **`ui-patterns.md` § SESSION-SCREEN-V2-01:** *"a compact title that appears only once the large one has scrolled under it … see-through over the wash until the screen scrolls."* The first clause is the rule; the code does not meet it (below).
- **`ACTIVITY-NAME-WRITER-01`:** with no runner title, the date takes the title slot. Unchanged; only its case is in question.

## Evidence (real `SessionScreen`, 375×812, local dev harness, DOM-measured; fixture session, unlogged, a medium-confidence match, paid and free)
| | Measured |
|---|---|
| Pinned action bar, **matched** state | **241 pt** (match card + confirm + strip). With the 71 pt pinned header and the ~77 pt tab bar (from the founder's screenshot), **389 of ~815 pt (48%) never scrolls** |
| Pinned action bar, unrun state | 132 pt (one primary + Skip) |
| Up next, paid, unlogged | renders at **y 161**, directly under the hero (bottom 143), above the zone card. Free: not rendered |
| Compact title | opacity **1** at scroll 0, 1, 5, 20 while the large title sits **fully below** the pinned row (large title 78–107 vs row bottom 71 at scroll 20). Cause: `useScrolledContainer` flips at `scrollTop > 0` |
| Pinned row background | solid `--bg` once flipped, so it cuts the wash with a hard edge at the same moment |
| Founder's device | runs a build before `SESSION-SCREEN-V2-02` (two tiles, not the folded zone card): the clipped tiles in the screenshot are partly that build. The 48% is current code |

Not measured: a real device; the logged state's strip height.

## Seats
- **Zhuo (chair):** Two of these are the code not doing what was already ruled (the action block, the compact title). Treat them as that, not as new taste.
- **Silvanto:** The screen shows the run you might log before it shows the run you were asked to do. Today first, then what's next. Up next before the zone card is horizon inverted. And a header that turns solid while the title it replaces is still on screen is two titles and a seam: one event, so one threshold.
- **Sierra:** Up next pre-run answers a question the runner hasn't got yet. After the run it changes Saturday's decision; before it, it's noise.
- **Wroblewski:** 48% fixed chrome at 375 is the defect. Under the zone card the match block is above the fold (zone card ends near y 470), so nothing needs pinning in that state. Keep pinning only where it is one row of controls.
- **Collins:** I'd pin the confirm button alone; a pinned primary is what reads as slick. *(Recorded: lost. Wroblewski: under the zone card it is already visible without scrolling, and a pinned copy would be two controls for one intention, `LOG-ONE-INTENTION-01`.)*

## Rulings
1. **`SESSION-MATCH-BLOCK-PLACEMENT-01` — SHIP (restores ruling (4) for the matched state).** The match block (run card, confirm, strip) renders in the body directly under the zone card and scrolls. **The pinned bar holds controls and never a card** (`PINNED_BAR_FORBIDDEN`). *Amended at build: a one-row limit was ruled here first and is withdrawn, because the unrun bar the same ruling keeps is two rows (Log this run over Skip, 132 pt).* Unrun and logged keep their pinned single row (the 12-10 departure stands for them, re-measured). Check: a source arm that no card component renders inside the sticky bar, falsified by putting the match card back.
2. **`UP-NEXT-AFTER-LOG-01` — SHIP.** Up next renders only on a logged session, in the 2026-10-22 order. Check: the render condition, falsified by restoring `hasPaidAccess ||`.
3. **`SESSION-LARGE-TITLE-COLLAPSE-01` — SHIP (defect against the documented pattern).** The compact title and the solid row switch together, when the large title's bottom passes under the pinned row's bottom; until then the row stays see-through. One predicate (`largeTitleCollapsed`), unit-tested, falsified at the boundary. Pattern amended. *Amended at build (code review): only the compact title waits; the ground still turns solid when content enters the row, because a see-through row let the eyebrow and title draw under the back arrow.*
4. **`RUN-CARD-WHEN-CASE-01` — SHIP.** When the date stands in the title slot it is sentence case (*This evening*), owned by `RunStatCard`. Check: test, falsified by removing the case.
5. **`SESSION-LABEL-AGREE-01` — routed, not ruled.** The chip says EASY, the zone card *Zone 1 · recovery*, the main set *Final third in Zone 2*. What a shakeout IS (easy or recovery, and whether a Z1 run carries a Z2 finish) is meaning: **Coaching Board first**, then this board on the chip.

**Veto:** none. **Routing:** item 5 to the Coaching Board. **Not settled:** device feel; the logged strip height; the exact wording of any chip.
