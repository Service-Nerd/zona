# `TodayScreen` — contract

**Component:** `components/dashboard/TodayScreen.tsx`

⚠️ **Written 2026-10-10 because `BASEBUILD-HANDOVER-01` added four props to it and it had
no contract at all**, while being one of the register-counted shared components (4
importers). `CLAUDE.md`: *"when changing any component prop interface, update
`docs/contracts/` in the same commit."*

## Job

**One screen, one question: what am I doing today?** Everything else on it is a card that
earns its place by being about today or about a state change the runner has not yet seen.

## Prop Interface

⚠️ **This list is GENERATED FROM SOURCE, not typed by hand.** On the sibling contract
written minutes earlier I invented a prop that did not exist and omitted two that did;
`componentContracts.test.ts` compares both directions and caught it. **50 props is past
what anyone transcribes reliably.**

⚠️ **AND GENERATING IT WAS NOT ENOUGH EITHER.** My extraction pattern was
`^  [a-zA-Z]+\??:`, which **excludes digits**, so `zone2Ceiling` was invisible to it; and
three props share a line with semicolons (`daysToRace: number; raceName: string; …`), which
the contract parser reads as one. **Both were caught by the gate, not by me.** One prop per
line here, deliberately.

```typescript
interface TodayScreenProps {
  recalTile?: React.ReactNode
  attributionRow?: React.ReactNode
  plan: Plan
  weekIndex: number
  daysToRace: number
  raceName: string
  preferredMetric: 'distance' | 'duration'
  sessionMetricOverrides: Record<string, 'distance' | 'duration'>
  stravaRuns: any[]
  activityRows?: LogRow[] | null   // REST-DAY-RUN-UNSEEN-01: the whole activity log, every source; null until read
  stagedTotalWeeks?: number   // TODAY-WEEK-OF-TOTAL-01: a staged plan's race timeline, from stagedDisplay in DashboardClient; eyebrow reads "Week N of M"
  allOverrides: { week_n: number; original_day: string; new_day: string; new_slot?: 'am' | 'pm' | null }[]
  overridesReady: boolean
  onOpenSession?: (s: any) => void
  allCompletions: Record<number, Record<string, any>>
  preferredUnits: 'km' | 'mi'
  zone2Ceiling: number | null
  onManualSaved?: () => void
  evidenceUnread?: boolean
  skipNotSaved?: { weekN: number; key: string; day: string } | null
  onDidNotRun?: (weekN: number, day: string, session: any) => void
  restingHR?: number | null
  maxHR?: number | null
  aerobicPace?: string | null
  stravaLoading?: boolean
  firstName?: string
  pendingAdjustment?: any | null
  readinessData?: {
  onAdjustmentConfirmed?: (plan: any) => void
  onAdjustmentReverted?: (plan: any) => void   // null: the offer was already gone, so the parent re-reads the pending one
  trialDaysLeft?: number | null
  onUpgrade?: () => void
  hasPaidAccess?: boolean
  dailyCoachNote?: string | null
  coachNoteSettled?: boolean
  checkpointLine?: string | null // NO-RUNNER-TURNED-AWAY-01 — checkpoint week, or passed-and-not-started; EVERY tier
  checkpointConsent?: CheckpointConsent | null // NO-RUNNER-TURNED-AWAY-01 C-2 — the checkpoint's consent screen
  onCheckpointOption?: (kind: CheckpointOption['kind']) => void
  runAnalysisMap?: Record<number, Record<string, any>>
  runAnalysisReady?: boolean
  onOpenCoach?: () => void
  onOpenPostRun?: (data: PostRunData) => void
  // NUDGE-EFFECTIVE-DAY-01 — see § "The missing-RPE nudge" below: `session.key` is the
  // ORIGINAL day (the completion key) and `session.day` is the day the runner RAN it.
  unreadNotifications?: number
  onOpenNotifications?: () => void
  showRacePrompt?: boolean
  pendingReshape?: ReshapeProposal | null
  nextGoalData?: { achievement: string; options: NextGoalOption[] } | null
  onPickNextGoal?: (opt: NextGoalOption) => void
  onDismissNextGoal?: () => void
  showMaintCard?: boolean
  onDismissMaintCard?: () => void
  showMaintTransition?: boolean
  handover?: HandoverCopy | null
  onBuildRacePlan?: () => void
  onDismissHandover?: () => void
  handoverBusy?: boolean
  /** MODIFY-WARN-ACK-01 — the card must show its OWN outcome; see below. */
  handoverError?: string | null
  handoverAckLabel?: string | null
  onHandoverAcknowledge?: () => void
  maintReengagement?: boolean
  maintThemeLine?: string
  onSeeMaintPlan?: () => void
  onAckMaintTransition?: () => void
  onLogRaceResult?: () => void
  onReshapeAccepted?: (plan: Plan) => void
  onReshapeDismissed?: () => void
  // STRENGTH-APP-01 (A, B), 2026-10-16. Run day: one compact strength row under the run.
  // No-run day: the strength session IS the day (hero, card, Mark complete) and no rest
  // copy renders. DateStrip: one dot, the run's; a strength-only day gets the strength dot.
  strength?: TodayStrength | null                   // { sessionsByDate, completions, onOpen, onSetStatus, recoveryEases?, onRecoveryAnswer? }
  // STRENGTH-ENTRY-01 (2026-10-17) — opens the strength setup. Passed only when strength is
  // available and NOT set up. The rest card shows one line ("Strength fits on days like
  // this") on the week's FIRST rest day only (`showsStrengthInvite`), so at most once a week.
  onStrengthInvite?: () => void
}
```

## Invariants

1. **The card stack is ordered by HORIZON, not by feature.** Today's session leads;
   state-change announcements sit above ongoing status cards; nothing decorative.
2. 🔴 **A one-time announcement SUPPRESSES its ongoing sibling until acknowledged.**
   MAINT-06 established it and 🔬 Wood made it binding again for the base-build handover:
   **two cards competing at the moment of highest uncertainty is the failure mode.**
3. **Transition cards key off `plan_kind`, never off the race week**, and their seen-state
   lives on the plan's own meta so it survives the handoff (`maintenance_transition_seen`,
   `base_build_handover_seen`).
   🔴 **The seen-flag write may touch NEITHER `race_name` NOR `race_date`.**
   `savePlanForUser` archives on a race-identity change, so a variant that touched either
   would **archive the runner's block while announcing it.**
4. ⚠️ **A transition card's rail names the block that is ENDING.** `--s-recov` for
   post-race maintenance (a maintenance block *is* recovery); `--s-easy` for a finished
   base build (fifteen weeks of easy aerobic running). Cloning a sibling's rail makes the
   colour decorative at the second use.
5. **No AIMark on rule-engine output.** Provenance is honesty: the sparkle marks model
   output only, never engine copy, hand-authored strings or Strava data.
6. **Card copy lives in an owner module under `lib/ui/`, never in JSX** — *"a ternary in
   JSX cannot be called, so which branch renders cannot be proven"* (`handoverCopy.ts`,
   `linkPickerCopy.ts`).
7. **No modal, ever.** `CLAUDE.md` bars popups and Wood holds a standing kill-threat.
8. **Type sizes come from the declared scale.** 🔴 **13px is REFUSED, not merely undeclared** (`ADJUST-JOURNEY-TYPE-01`, Design Board 2026-10-14): 12→13 is 1.083× and 13→14 is 1.077×, so three levels inside two pixels is not a scale. Eleven uses on this screen converged to **Body 14/400**. Eight declarations remain and are **baselined, not converged** — the 22px/500 headline, a 40px metric, 17px ×3 and two glyphs — because each is a visible delta on the home screen that nobody has seen on a device. ⚠️ 13px is undeclared; copying it from
   a sibling card is how the register grows (`appTypeScale.test.ts`, which is a FALLING
   register).
9. **All five states ship together** — loading skeleton, empty, error, data, edge. *Empty
   means calm, not broken.*
10. **A double day (SESSION-SLOTS-01, ui-patterns § 10d).** The week is resolved from the override
    ROWS (never an original→new map, which drops `new_slot`) plus the week's `type`/`badge`, so a
    race-week double is refused. The hero is the day's first session not yet done; the other is the
    compact `SessionCard` row under an AM / PM eyebrow with `doubleAdvice()` once beneath. One CTA.
    Gate: `components/dashboard/todayDouble.markup.test.ts`.
11. **One recovery card a day (STRENGTH-RECOVERY-01 × READINESS-SURFACE-01 item 2, Design Board 2026-10-18).**
    `TdReadyHero` shows for a pending readiness row, or for TODAY's lift (never the selected day's) when
    `readinessData.warranted` and the lift is easeable, not done and unanswered (`strength.recoveryEases`). One
    `answer(kind)` covers both sessions; equal stacked buttons; copy from `lib/ui/recoveryCardCopy.ts`.
    `TodayStrength` gains `recoveryEases` and `onRecoveryAnswer`; `readinessData` gains `warranted`, `signals` and
    `detail.sleepBaseline`. Gate: `components/dashboard/recoveryCard.markup.test.ts`.
12. 🔴 **A day with no planned run shows a run that was run on it** (`REST-DAY-RUN-UNSEEN-01`, Design Board 2026-12-26), today or
    past. On a rest day it replaces the rest message, the rest hero and the coach note; on a strength or cross-training day it sits
    under that day's card. Facts from `extraRunsOn` (`lib/ui/extraRuns.ts`); a run any completion holds is not extra. *"Same run?"*
    posts `/api/health/same-run`, then `onManualSaved`, which must re-read `activityRows`. A hand log made while looking at a past
    rest day is dated that day. Gate: `components/dashboard/restDayRun.markup.test.ts`.
13. **A run on a planned day** (`EXTRA-RUN-PLANNED-DAY-01`, Design Board 2026-12-26): the *Extra run* card shows once `matchContext().settledOn`
    says every planned run that day is skipped or holds its recording. The match takes `allCompletions`, `activityRows`, `plan` and `allOverrides`,
    so a run any session holds is never offered (`MATCH-LINKED-RUN-01`). Gate: `components/dashboard/plannedDayRun.markup.test.ts`.
14. **A past day never answered** (`PAST-DAY-HERO-TENSE-01`, Design Board 2026-12-26): the hero asks. `evidenceUnread` holds the question and
    `onDidNotRun` back until the runs and the log are read. `onDidNotRun` saves nothing; it opens `MissedSessionSheet`. `skipNotSaved` is a skip that
    failed to save. The parent lays an unsaved skip over `allCompletions` (`lib/ui/pendingSkips.ts`). "You ran." comes from `ownDayRun`, which the sheet on opening asks too (`MISSED-SHEET-HAS-RUN-01`). Gate: `pastDayHero.markup.test.ts`.

## Not this component's

What the engine prescribes (Coaching Board), tier and pricing (SLT), and the decision of
*whether* a transition card should appear — that is its owner module
(`lib/plan/baseBuildHandover.ts`), deliberately pure so it can be tested without a DOM.

## Gates

`lib/plan/baseBuildHandover.test.ts` (16 arms) · `lib/ui/handoverCopy.test.ts` (7) ·
`components/ui/buttonGeometry.test.ts` · `lib/ui/appTypeScale.test.ts` ·
`lib/contracts/componentContracts.test.ts` (this contract against the real interface).

## The handover card shows its own outcome — MODIFY-WARN-ACK-01 (2026-10-13)

🔴 **This card is on Today; the plan preview and every refusal surface render under
`screen === 'plan'`.** So tapping "Build the marathon plan" and SUCCEEDING looked
identical to being REFUSED: nothing happened, on a screen that renders neither.

Now the refusal reason renders on the card (`--warn`, never `--danger` — a designed
refusal is not an error state, §INV-DS-005), with §44/§52's consent step beneath it when
the 422 is acknowledgeable. A SUCCESS navigates to Plan, where the preview lives.

Affects the two live base-build runners when their blocks end (~11 Jan and ~18 Jan);
Tom's is a time goal and lands in §44's warn band, so his is the refusal path.


## A failed confirm or revert is said — PLAN-CHANGE-FAIL-VISIBLE-01 (2026-10-16)

The two cards that act on a `pendingAdjustment` (`AdjustmentBanner` for a plan change, `TdReadyHero` for a
readiness signal) used to catch a failed `/api/confirm-adjustment` or `/api/revert-adjustment` call with
nothing said, keeping the card on screen as if the tap had not registered. Each now holds its own
`saveError`, cleared at the start of every attempt, and renders `PLAN_CHANGE_SAVE_FAILED`
(*"Could not save that change. Try again."*) through `InlineError`. **No prop interface change:** the state is
internal, and the routes now leave the adjustment `pending` on a failed save (ADJUST-STATUS-WITHOUT-SAVE-01),
so a retry is real. Check: `components/shared/planChangeFailVisible.markup.test.ts`.

**Strength session title (STRENGTH-SESSION-TITLE-01, 2026-10-19).** Any strength session's name comes from `strengthSessionTitle(session)` (`lib/strength-bridge/display.ts`), read from what it holds (*Lower body*, *Upper body and light legs*, else the kind title), never `STRENGTH_KIND_TITLE[kind]`. Gate: `lib/strength-bridge/sessionTitle.test.ts`.

- **Session card hue (SESSION-INTERVALS-HUE-01, 2026-10-22):** both run `SessionCard`s pass `catalogueId={…catalogue_id}`, so a VO2 session (typed `quality`) takes the intervals coral on Today. The strength cards pass none.

**Selected day (TODAY-DAY-TAP-01, 2026-10-22).** The strip's selection defaults via `defaultSelectedKey` and resets only when `selectionResetKey(weekIndex, overridesReady, dayLists)` changes (`lib/ui/todaySelection.ts`): a new week, overrides becoming ready, or a session moving. A completions refresh never resets it, so a tapped day stays selected. Held by `lib/ui/todaySelection.test.ts`.

- **Hard-effort week check (QUALITY-TYPE-NO-OWNER-01, 2026-10-24):** "does this week carry a hard session" reads
  `isHardEffort` from `lib/plan/sessionRole.ts` instead of a hand-written type list. Identical answer for every type that
  occurs; no prop change.

## The checkpoint line — NO-RUNNER-TURNED-AWAY-01 (2026-10-25)

`checkpointLine` is set by `DashboardClient` (`todayCheckpointLine`) while `isCheckpointWeek(plan, now)` is true, the
last week of a **staged** base build, and, after the checkpoint passes, from accepting the race plan until it starts
(`checkpointPassed`: `checkpointPassedLine`, the measured figure; amendment 6). It takes the coach-note slot as a rule-engine
`<CoachNoteBlock label="CHECKPOINT">`, with no AI provenance, and **for every tier**: it tells the runner how their plan
works, which is access, not richness (CLAUDE.md, free users are never abandoned). While it is set, the paid daily coach
note does not render beside it (one note per slot). The words are `CHECKPOINT_THIS_WEEK_LINE` in
`lib/plan/checkpointCopy.ts`, founder-approved 2026-10-24. Guarded by `components/shared/stagedRaceScreens.markup.test.ts`.

### The checkpoint's consent screen (Phase C-2, 2026-10-25)

When the base build of a staged plan ends, the handover card's copy is `stagedHandoverCopy` (the race block's title and
line; **no metric and never "That's the base done"**, which stated PLANNED volume). Tapping it sends `checkpoint: true`.
A checkpoint 422 arrives as `checkpointConsent` and the **same card** becomes the consent screen: the heading (the
observed figure, plainly, or *"We haven't seen any runs yet."*), one sentence of why, and the engine's options in its
order, first as the primary button (amendments 5, 7, 8). No meter or progress element. `onCheckpointOption`:
`extend` / `run_walk` re-send with `checkpoint_choice`; `later_race` opens the wizard; `connect_health` opens Me →
Connections. On a staged plan **"Not yet" hides the card for the session only** and writes no seen-flag, because the
race is still waiting. ⚠️ The ruling said "a consent screen"; it is built on the card, not as its own screen.

## Week identity — PHASE-ON-TODAY-01 (2026-10-26)

No prop change. The context row's label comes from `weekIdentity(currentWeek)` (`lib/ui/weekVoice.ts`), not a
local map. `data-week-identity` carries the kind (`race` | `deload` | `taper` | `phase` | `none`); a deload adds
`data-week-mark="deload"` to the hairline (`--s-recov`) and inks the label. In a deload week the rule coach note is
`DELOAD_WEEK_NOTE_WITH_STRENGTH` when `strength.sessionsByDate` has a date inside the current week, else
`DELOAD_WEEK_NOTE`. The coach card stays paid/trial (`hasPaidAccess`), so a free runner sees the name and the mark only.

---

## Heavier week — PLAN-NOTE-HEAVIER-WEEK-PLACEMENT-01 + MULTIWEEK (2026-12-07)

No prop change. `heavierScope = loadResidualWeekScope(plan.meta, weekNum)` (through `lib/engine/client.ts`) feeds
`weekIdentity(currentWeek, heavierScope !== null)`, whose `heavier` argument is now REQUIRED. Ranked race › deload ›
taper › heavier › phase; the eyebrow is ink, no new hue. On the paid coach-note card, after deload,
`HEAVIER_WEEK_COACH_LINE[scope]`. A plan stored with only `load_residual_week` reads `null`. Held by
`components/training/heavierWeek.markup.test.ts` (free: identity, no coach line; paid: the scope's line).

## The missing-RPE nudge (`NUDGE-EFFECTIVE-DAY-01`, 2026-11-04)

Resolution is **not** in this component. It lives in `lib/plan/rpeNudges.ts → missingRpeNudges()`, a pure
function, because `vitest.config.ts` is `environment: 'node'` and nothing inside a `useMemo` here is
reachable by a test — which is why the defect below shipped under a green suite.

**Two different days, and conflating them is the bug.**

| Field | Which day | Used for |
|---|---|---|
| `dayKey` | the **original** (planned) day | the `session_completions` key, and `session.key` passed to `onOpenPostRun` so PostRunScreen writes back to the right row |
| `dayName` | the **effective** day, after the runner's moves | display only — *"Tell Kit how Monday's 4.2mi felt"* |
| `sessionDate` | the **effective** day's date | the 7-day window, the `> now` guard, and the most-recent-first sort |

Completions are keyed by `original_day` (`effectiveSessions.ts`) — correct, and **not** the day the runner
ran. The old code named the day by array position over the raw plan keys and never consulted the
overrides, so a session moved `tue → mon` and completed on the Monday was announced as *"Tuesday's"*,
while the week strip in the same component resolved it correctly.

⚠️ **`sessionDate` was the scheduled date too, and that half was worse than the label.** The
`sessionDate > now` guard **suppressed the prompt entirely** until the planned day came round: a run moved
earlier could not be rated on the evening it was run, and `sat → mon` stayed hidden for five days.

**Unchanged guards** — a fix here must not widen what prompts: `status === 'complete'`, `rpe == null`, a
linked activity (`strava_activity_id` or `apple_health_uuid`), inside `NUDGE_WINDOW_DAYS` (7), capped at
`NUDGE_MAX` (3), paid only.

## The trial nudge (`TRIAL-NUDGE-01`), amended 2026-11-12

Renders on `trialDaysLeft` 1–4, day-keyed: factual → attachment → loss preview → stark.

🔴 **The day-3 line claimed a read count it derived from the CALENDAR, and it was false for most
runners.** It read `TRIAL_DAYS - trialDaysLeft` and rendered *"Kit's read 11 days of your runs."*
to anyone on day 11. 📐 Measured 2026-11-12: **33 of 37 trialists have never had a single run
read**, so for almost all of them that sentence described something that never happened — the
same class as `LockedCoachingPreview` telling a linked runner we had no runs. Under
`TRIAL_STARTS_AT_FIRST_READ` it got worse rather than differently wrong: `trialDaysLeft` counts
down from the CAP, so a runner 27 days in with zero reads would have been told Kit had read
eleven days of them.

**The count now comes from the reads.** `runAnalysisMap` is already a prop, so no new data:
`readCount > 0` names the number, and zero makes no claim at all and says what is about to stop.

⚠️ **It is PLAN-SCOPED** (§71 Am. 1): `runAnalysisMap` holds the live plan's reads, so a runner
who regenerated mid-trial sees fewer than their lifetime total. **Understating is the safe
direction for a nudge; overstating is what this replaced.**

⚠️ `TRIAL_DAYS` is no longer imported here. The screen does no trial arithmetic — `trialDaysLeft`
arrives already resolved from `resolveTrialWindow`, the single owner.

⚠️ **2026-11-13 (BRAND-COACHNAME-HARDCODED-01)** — the coach's name is read from `BRAND.coachName` rather than typed. **No interface change**: same props, same payload, same copy; `BRAND.coachName` is `'Kit'`. Recorded because the file changed and a contract that silently lags its file is the thing this register exists to prevent.

## The session detail line reads the PRESCRIBED HR band (EFFORT-GOVERNED-HR-DISPLAY-01, 2026-11-14)

The detail line prints `selectedSession.zone` beside the HR string, and the HR string came from
`getSessionHRDisplay(selectedSession.type, …)` — so the label was the prescription and the number
was the type's band, rendering `Zone 4–5 · 151–163 bpm` for a VO2max session on the app's primary
screen. §84 has required the number to derive from `session.zone` since 2026-09-04.

The whole session is handed to `getSessionHRDisplay` now; `lib/coaching/zoneRules.ts →
prescribedHrBand` owns the precedence. No prop interface changed.

Guarded by `components/dashboard/sessionHrDisplay.test.ts`, whose call-site arm fails if any
caller here narrows the session back down to its type.


## `parseLocalDate` must FAIL LOUD here (PLAN-COUNTDOWN-SOURCE-01, 2026-11-15)

`weekStartDate` calls `parseLocalDate((currentWeek as any).date)`, and the render guard above it
relies on that call THROWING when the week is missing. ⚠️ **It used to throw incidentally, on
`.split`**; when it was changed to delegate to `lib/dates.ts`'s `parseCalendarDate` the throw
briefly became an Invalid Date, which resolves to **week 1**. It now throws an explicit
`TypeError`, and the comment in this component names the mechanism rather than the old accident.

## Pre-run band — the fetch now cancels (`ADR027-B7-PURITY-PAID`, 2026-12-01)

The `/api/coaching/prerun-band` effect re-fires on every day the runner taps
(`selectedSession.displayKey`), and its responses can land out of order. It had **no cancellation
guard**, so two quick taps could set state from the earlier request and render the earlier day's
cohort under the later day's noun: the card asserting *"Last 5 similar easy runs"* about a distance
the runner is not doing today. It now sets a `cancelled` flag in the effect's teardown and checks it
in all three handlers.

⚠️ **`useDisciplineLedger`, which moved out of the engine in the same brick, has had this guard
since LEDGER-01** — same fetch-on-change shape, same hazard, and this one never got it. Found by
code review of that brick, not by a test.

The request and the card's words both use the session's role (`coachingSessionType`), so a long run asks for and names long
runs (`PRERUN-BAND-TYPE-UNUSED-01`, 2026-12-27). See `docs/contracts/api/coaching-prerun-band.md`.

> 2026-12-05 `ADR027-B7-ANALYSIS-OUT`: import paths only (`lib/coaching/*` analysis modules now live in `lib/analysis/` or `lib/ui/`). No prop, state or behaviour change.

> 2026-12-07 `BRAND-HARDCODE-01`: the race-result line reads `BRAND.name` instead of a hardcoded name. No prop, state or behaviour change.

## The done card asks for effort; an unlinked run is shown (TODAY-ONE-TAP-EFFORT-01, TODAY-UNLINKED-RUN-CARD-01, 2026-12-10)

No prop change. **Effort:** a logged session's close card carries `RPEScale` (*How hard did it feel?*). A tap writes
through `saveSessionEffort` with **no fatigue tag** (an unset tag leaves the stored one alone), then calls
`onManualSaved`; a failure shows an `InlineError` and clears the optimistic value. While that scale shows, today's
session is dropped from the missing-RPE nudge list (`nudgesShown`), so the runner is asked once.
**Unlinked run:** when `todayAutoMatch` exists (today or a past day, `PAST-DAY-RUN-UNSEEN-01`) and the session has no completion, a muted dashed card under the
session card shows *Not linked yet · time*, the runner's own title if any, and distance · time · pace
(`runStatParts`). It has no control of its own: the existing *Log this run* button opens the session to confirm.
⚠️ Eligibility is `resolveAutoMatch` (the same match the button acts on), not `RUN-UNMATCHED-PROMPT-01`'s predicate
named in the ruling: that predicate decides who gets a push for a run the matcher could NOT link, which is the
opposite set.
**Manual log key (`MANUAL-LOG-SAME-DATE-01`, 2026-12-22):** *Log this run* shows for today and past days, so the
log sheet it opens gets `selectedCompletionKey`, the key the button gates on. It used to get `today ? key : null`,
and a null key falls back to TODAY's slot while the date stays the selected day's: a past session logged later
completed today's session (9 logs, 4 runners). Held by `lib/coaching/manualLogKey.test.ts`. No prop change.

## The unlinked run's time and the done line's pace (2026-12-10, after a browser walk-through)

No prop change. The unlinked card's time is `formatTimeOfDay` (`lib/format.ts`, en-GB 24-hour), not a bare `toLocaleTimeString`, which read differently on server and browser. The done line finds a Strava-API run by its `id` (it has no `strava_activity_id`) and works pace from the run's measured distance before the completion's rounded km, so it agrees with the session screen's card.

## The unlinked card's kicker and edge have one owner (2026-12-14, `CTA-STANDARD-01`)

No prop change. The kicker is `unlinkedRunKicker(when)` and the edge is `UNLINKED_RUN_EDGE` (`lib/ui/doneActuals.ts`), shared with the link picker's `RunStatCard`, so a recorded run not linked yet looks the same on both screens.


## A finished session (TODAY-DONE-STATE-01, 2026-12-23)

No prop change. When the selected session is done (`runDone` or `strengthDone`), today or any past day: the hero is `<fact>, done.`; the
slot is `DoneSessionCard`; the zone eyebrow, zone bar, section label and voice anchor do not render. `dayClosed` (today, and nothing on the
day left to log) adds the close line and *Up next*. `showCoachNote`: Kit's note shows only on today, before the session is done; it and
the close line sit in `Reveal`, so the week strip glides. This replaces the done half of TD-CLOSE.
The effort scale stays for the visit it was answered in, then becomes the *Effort* line. Check: `todayDone.markup.test.ts`.

**Skipped (TODAY-SKIPPED-TENSE-01, 2026-12-25).** No prop change. `selectedSettled` = done or skipped, and gates every instruction. The hero is
`SKIPPED_HERO` (`skippedHeroThen(reasons)`: *Rest up.* when any session skipped that day says *Injury / illness*), the slot is `DoneSessionCard` with `skipped`. `daySettled` adds *Up next*; `dayClosed` (settled, and something on it was done) alone
adds the close line. When every session of a double is settled the finished one leads; `otherDone` covers a finished lift beside a skipped run, and finished cross-training beside a skipped lift.

**Run types (TODAY-TIME-TRIAL-REST-01, 2026-12-23).** `hard` (the 5K time trial) is a run day. It was missing from this screen's own list, so the day rendered as rest; the list is now `isRunSessionType` (`lib/plan/sessionRole.ts`), shared with the session screen. No prop change.

**2026-12-26 (EASE-TRIMS-HOLD-BACK-01):** the plan-change card also lists later long runs the change holds back, read from the row's `trigger_detail`. Props unchanged.

**2026-12-31 (REFRAME-DRIFT-FAST-FINISH-01):** `ManualRunModal` is given the planned session whole, not its type. Props unchanged.
