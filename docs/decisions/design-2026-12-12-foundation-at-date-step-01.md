# Design Board — FOUNDATION-AT-DATE-STEP-01 (the remaining half of SHORT-RUNWAY-HANDLING-01)

**Date:** 2026-12-12 · **Input:** founder, *"SHORT-RUNWAY-HANDLING-01"*; the direction he approved 2026-12-07 (*"for a long runway, ask the foundation question there"*), left open by the 2026-12-11 sitting · **Trigger:** soft (a wizard step changes) · **Tier:** FREE

## Settled ground
- **`FOUNDATION-DECIDE-LATER-01` (SLT Fix A, 2026-09-18):** the question has exactly one trigger and two honest answers; no "decide later". Kept.
- **`SHORT-RUNWAY-HANDLING-01` screen half (2026-12-11):** the date step reads back the plan length only when the plan starts next Monday; a long runway shows the race day alone. Extended, not reversed.
- **`FOUNDATION-NAME-COLLAPSE-01`:** "foundation" and "base building" are different things. The runner-facing name stays *Foundation Block*, the words the sheet already uses.
- **UI principles:** modals only for destructive confirmations. Today the question is a sheet over the plan preview, a choice, not a destruction.

## Evidence
- **Production** (service-role read today): plans whose gap is a choice (>28 days): live 6 of 47 (3 added a block, 3 did not); archived versions 20 (14 added, 6 did not). It is a real decision, taken both ways.
- **Where it is asked now:** after the whole wizard and generation, as a sheet over the reveal. The date step, where the runner has just chosen a far race, says only *"Race day: ..."*.
- **The engine already takes the answer at generation** (`foundation_decision`, `runEngine` → `composePlanWithFoundation`). The wizard never sends it, so an *add* is applied afterwards by a second route, which has to re-run the rule engine for early-onset runners (`resizeForDeferredFoundationAdd`) to give the §91 credit a deferred decision missed.
- `start_now` and `skip` produce the same plan; the wizard needs two answers, not three.

## Seats
- **Zhuo (chair):** The decision exists; the only question is where. Asking it before generation also removes a workaround route from the runner's path.
- **Wroblewski:** At the date step it costs one tap, only for the runners it applies to, and they have the reason on screen (the plan starts weeks away). As a sheet over the reveal it interrupts the one moment the plan is shown.
- **Sierra:** Say what the block is, with its real length. The block is at most 3 weeks; if the gap is longer, the reveal's runway card already says what the rest is.
- **Silvanto:** Readback first (the facts), then the choice, in the wizard's existing `CardSelect`. No new component.
- **Collins:** Preselect *Add*, most runners take it. *(Recorded: lost. 9 of 26 did not; a preselected default hides a choice a third of runners make the other way, and the engine's own default is no block.)*

## Ruling: SHIP
1. **Readback for a long runway:** *"Race day: X. Training starts Monday D, N weeks from now."* For a gap the engine fills on its own (7–28 days) the readback states the plan's full length from its real first Monday, like the short case. Counts come from the engine's owners (`calcPlanLength`, `classifyGap`, `plannedFoundationWeeks`), verified against generated plans at build.
2. **Only when the gap is a choice:** two `CardSelect` rows under the date, *Add a Foundation Block* (*"N weeks of easy runs before it starts. No pressure."*) and *Start the plan as-is* (*"Nothing before Monday D."*). No preselection; Continue needs an answer.
3. The wizard sends `foundation_decision` (`add` or `skip`) with the plan request. **The post-generation sheet is removed.**
4. Artifacts: pattern (`ui-patterns.md`, wizard race-date step), constant (the decision values live in `lib/plan/raceDateRunway.ts` beside the readback), check (readback counts vs the engine across a date grid; the wizard sends the decision; no foundation sheet). Contract: `generate-plan` request.

**Veto:** none. **Routing:** none (no prescription changes: *add* and *skip* are existing engine paths). **Amended at build (code review):** with *Add* chosen the readback names the block's start; a new date or distance clears the answer; an answer the runway no longer needs (time shrinks the gap into the engine's own band) is cleared and the step shown again. **Not settled:** device feel; runners the engine stages are asked a question that does not apply to them (`FOUNDATION-ASK-BASEBUILD-01`); whether the now-uncalled `/api/generate-plan/foundation` route is deleted (filed).
