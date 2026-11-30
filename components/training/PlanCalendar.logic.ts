// PlanCalendar move-mode day roles — the ONE decision about what a day row is to a staged move.
//
// 🔴 WHY THIS IS A MODULE AND NOT TWO BOOLEANS IN THE JSX (REORDER-BLOCKED-DAY-01, 2026-11-16).
//
// `isMoveTarget` and `isSwapTarget` were derived inline in `WeekCard`'s row loop, from
// `choicesFor()`. A third role was needed — a day the runner declared they cannot train (§18
// `days_cannot_train`) — and a third inline boolean beside two others is how the day row ends up
// with four states nobody can enumerate. There is one verdict now and the component renders it.
//
// 🔴 REVERSED 2026-11-30 (`MOVE-ANY-FREE-DAY-01`). THE 'blocked' ROLE AND ITS SENTENCE ARE GONE.
//
// The ruling below read `days_cannot_train` as a constraint the runner DECLARED. It is not: both
// producers derive it as the COMPLEMENT of the days they tapped as running days
// (`GeneratePlanScreen:1166` from `week.restShort`; `modifyPlan.ts:386` as
// `DAY_ORDER.filter(d => !days.includes(d))`), and the wizard asks one question — "Which days do
// you run?" — having replaced the old days-off step. 📐 Live: **35 of 37 plans carrying the field
// have `cannot.length + days_available === 7`**, the exact complement; the other 2 are the short-key
// wire format from the same complement logic. **Whether a runner meant "can't" rather than "don't"
// is unrecoverable — it was never collected.**
//
// ⚠️ AND THE COPY BELOW ALREADY SAID SO. `blockedDayLine`'s own comment read *"the wizard's
// `WeekGrid` cycles each day Rest → Run → Long, so `days_cannot_train` is 'not a run day', nothing
// wider"* — and the sentence it produced, "You don't run Thursdays", is TRUE. **The copy was
// corrected to a statement of habit and the behaviour stayed a prohibition.** A day you don't
// usually run is a perfectly good day to move a run to, which is the whole point of the control.
//
// 🔑 So what the measurement below actually shows, read correctly: **7 of 14 live overrides were
// runners moving a session onto a free day — the feature working** — and the ruling turned the
// commonest legitimate use into an inert row. The §77 arm it protected is unaffected: an OCCUPIED
// day was never 'blocked', so swapping with a race still behaves.
//
// 📐 THE MEASUREMENT THAT MADE IT A DEFECT, taken on live data 2026-11-16, not from the item:
// across 563 live plan-weeks belonging to runners who declared blocked days, **1,688 of 3,941 day
// rows (42.8%) are days the runner said they cannot train, and 1,679 of those (99.5%) are EMPTY —
// *because* §18 honoured the constraint.** An empty day is a `move` target, so the engine's own
// compliance was rendered as the most inviting affordance on the screen: a dashed moss outline
// reading "Move here". **7 of 14 live non-superseded overrides took the invitation**, across four
// runners, the most recent 2026-11-14.
//
// ⚠️ THE ITEM SAID THE SAVE WAS REFUSED. IT IS NOT. `handleMove` writes `session_overrides`
// directly and posts `/api/adjust-plan` as `void` (fire-and-forget), so nothing anywhere refuses
// a move onto a blocked day; `INV-PLAN-NO-SESSIONS-ON-BLOCKED-DAYS` runs on GENERATED plans and
// never sees an override. The runner's own constraint is broken silently and persists.
//
// ⚠️ AND THE 9 OCCUPIED BLOCKED DAYS ARE ALL RACES, SO `blocked` IS SCOPED TO AN EMPTY DAY.
// §77 exempts race day from `days_cannot_train` deliberately — a runner who cannot train on
// Wednesdays can still race on one — and every one of the 9 measured occupants is a race. Marking
// an occupied blocked day "blocked" would deny a swap with a session that is legitimately there.
//
// Pure, so it is testable under `environment: 'node'` (there is no jsdom here). The alternative
// was a source assertion, and **a source assertion passes on a comment** (SHEET-RAF-FALLBACK-01).


/** What a day row is to the staged move. Exactly one of these, always. */
export type MoveDayRole =
  /** An empty day the source may move to: dashed outline, "Move here". */
  | 'move'
  /** An occupied day the source may swap or double with: solid outline, hint on the label. */
  | 'swap'
  /** Not a destination, and nothing to explain: the source's own day, or a day already holding two. */
  | 'none'

export function moveDayRole({ choices, occupied, rowHasSession }: {
  /** `moveChoices()`'s verdict for this day, or null when the day is not offerable at all. */
  choices: { target: boolean; swap: boolean; both: boolean } | null
  /** Does this DAY hold a non-rest session (any row of a double)? */
  occupied: boolean
  /** Does THIS ROW hold a non-rest session? A day's second row is `undefined` on a single day. */
  rowHasSession: boolean
}): MoveDayRole {
  // 🔴 `choices` IS NULL WHENEVER NO MOVE IS STAGED, SO THIS GUARD COMES FIRST AND THE WHOLE
  // FUNCTION IS ABOUT A STAGED MOVE. My first cut tested `blocked` above it, which made an empty
  // blocked day read 'blocked' on an ordinary render, and the caller then patched that with its own
  // `!!movingDay &&`. **Two places deciding one thing, inside the owner written to stop exactly
  // that** — found reviewing my own diff, not by a failing test, because the rendering was right.
  // ⚠️ In move mode an EMPTY day always has choices (`moveChoices().target` is true when a day is
  // unoccupied), so putting this first costs the blocked arm nothing real.
  if (!choices) return 'none'
  if (!occupied) return 'move'
  // `choicesFor` only returns non-null when `moveChoices().target` is true, and on an OCCUPIED day
  // that is true only when swap or both is allowed — so reaching here already means the day accepts
  // the source. Re-testing `choices.swap || choices.both` here would be a second copy of that rule.
  return rowHasSession ? 'swap' : 'none'
}
