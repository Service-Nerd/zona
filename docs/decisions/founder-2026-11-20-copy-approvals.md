# 👤 Founder copy approvals — 2026-11-20

The words for six rulings sat on 2026-11-20, where the board ruled the meaning and handed the words to the founder
(👤 FOUNDER: voice and tone). Drafted by the assistant in house voice; **approved by the founder as written, 2026-11-20.**
No em dashes in sentences (founder call 2026-09-11). These are copy decisions only; each lands with its item's build.

| Item | Surface | Approved copy |
|---|---|---|
| `BENCHMARK-DATE-REQUIRED-01` | in-field declaration option | **I don't remember** |
| `BENCHMARK-DATE-REQUIRED-01` | consequence line for a blank date | *No date, so we treat it as older and set your paces a touch easier.* |
| `PROFILE-BIRTH-YEAR-REQUIRED-01` | step subtitle (replaces the false *"Only to estimate your max heart rate…"*) | *Used to check your max heart rate and how often you get a recovery week.* |
| `PROFILE-BIRTH-YEAR-REQUIRED-01` | in-step decline label | **I'd rather not say** |
| `PROFILE-BIRTH-YEAR-REQUIRED-01` | consequence line for a decline | *Fine. Your max heart rate is used as you set it, and recovery weeks come more often.* |
| `WALKRUN-DELOAD-CLAIM-01` | walk-run deload week `theme` (replaces *"An easier week, on purpose."*) | *Same as last week, on purpose. No step up yet.* |
| `TUNE-UP-CALLOUT-INERT-01` | the tune-up week's line (replaces the PB / "not a race effort" sentence) | *Optional: a parkrun this week. Run it as a check, not a race.* |
| `COACH-READ-1027-FOLLOWUPS-01` (claim 5) | replaces *"not to chase a time"* on plans prescribing race/goal-pace work | *The race-pace runs are practice, not a target.* |
| `DOUBLE-STRIDES-01` | double-run advice when one half carries hill strides | *Doing both? Run the hill strides first.* |

## Checked before filing
The birth-year consequence line makes two claims; both are asserted by `lib/plan/noInventedAge.test.ts`:
*"a max with no age is used AS GIVEN"* (§50 case 1) and *"an absent age takes the MASTERS cadence, the cautious side"* (§3).
The benchmark consequence line follows `INV-PLAN-VDOT-DISCOUNT-DATELESS` (an undated benchmark takes §10's ceiling discount).

## Conditions carried
- The tune-up line ships only if the 💼 SLT approves the surface (Design Board 2026-11-20).
- The birth-year decline does not change App Store 5.1.1's reading ("the declaration is required, the year is not").
- Each build re-checks its line against the code it renders beside; a copy claim that stops being true is a defect.

## Follow-up copy — decided by the assistant on the founder's delegation, 2026-11-20

The founder: *"I told you to sort the words."* Drafted to the follow-up sittings' conditions, filed as decided. No em
dashes; no `%`; a week line never says *"In week N"*.

| Item | Surface | Copy |
|---|---|---|
| `INJURY-RECENCY-01` | injuries step subtitle (replaces *"Old injuries that still show up. Skip if you're clean."*, which told the old-injury runners this follow-up is for not to tick) | *Anything you've had trouble with, even if it's settled. Skip if there's nothing.* |
| `INJURY-RECENCY-01` | field note (replaces *"Select any that are still an issue…"*) | *Tick any you've had. We'll shape the plan around them.* |
| `INJURY-RECENCY-01` | follow-up label, Back / Plantar fasciitis at HM or longer only | **When did it last flare up?** |
| `INJURY-RECENCY-01` | the two answers (unanswered = the first) | **In the last year** · **More than a year ago** |
| `PLAN-NOTE-HEAVIER-WEEK-PLACEMENT-01` | WeekCard line, healthy scope | *This week rises more than we normally allow. Keep the easy days easy, and move the long run rather than shorten it if the week goes badly.* |
| `PLAN-NOTE-HEAVIER-WEEK-PLACEMENT-01` | WeekCard line, injury scope (`non_long`) | *This week rises more than your injury history would normally allow. Keep the easy days easy, and move the long run rather than shorten it if the week goes badly.* |

**Checked:** the action half matches `lib/plan/loadResidualNote.ts`'s existing sentence, so the week card and the plan
tile give the same instruction. The injury line names the injury history, the Coaching Board's binding condition.
*"Last flare up"* is the meaning the Coaching Board ruled (McMillan, Sims).

## `WIZARD-PAID-INPUTS-TIER-01` — decided by the assistant on the founder's delegation

| Item | Surface | Words |
|---|---|---|
| Design follow-up | Wizard + Modify plan terrain, overdo card | As proposed in `design-2026-11-20-wizard-paid-inputs-tier-01.md`: terrain subtitle *Road, trail, or a bit of both. Off-road, effort leads and pace is a guide.* · Road *Pavement, track, mostly flat.* · Trail *Off-road, hills, rough ground. Effort leads, not pace.* · Mixed *Some of each. Off-road, effort leads, not pace.* · Modify plan *Adds a note on pacing off-road. Your sessions stay the same.* · Overdo *Rein me in. I know I'll push too hard if I can.* |
| Coaching follow-up (§40c) | Plan note, `love` × injury history | *You like the hard sessions. With your injury history, the plan keeps them at the standard amount.* |

**Checked:** no em dashes; the §40c line says why the answer had no effect, which is what §40c requires, and claims no outcome.

## `PLAN-NOTE-MULTIWEEK-RAMP-01` — plan tile, more than one heavier week (assistant, on the founder's delegation)

| Surface | Words |
|---|---|
| Plan-level tile, when the plan stamps more than one week | *A few weeks rise more than we normally allow. Each one is marked on its week.* |
| Same, when any stamped week carries the injury scope | *A few weeks rise more than your injury history would normally allow. Each one is marked on its week.* |

**Checked:** no numbers, no em dash; never names one week, so it cannot disagree with the calendar (Collins).

## Two lines rewritten at build, 2026-12-07 — both approved lines were false (assistant, on the founder's delegation)

The "Conditions carried" rule above fired: *a copy claim that stops being true is a defect.* Code review of the build found both.

| Item | Approved 2026-11-20 | Why it was false | Shipped |
|---|---|---|---|
| `BENCHMARK-DATE-REQUIRED-01` | *No date, so we treat it as older and set your paces a touch easier.* | §10 Am. (`BENCHMARK-DATELESS-FRESH-01`, 2026-11-16) prices an undated benchmark at the 3% base, the **freshest** figure; the ceiling was built and reverted. The "Checked before filing" note above cited the reverted behaviour. | *No date, so we read it as recent. If it was a while back, the paces may run a touch quick.* |
| `PROFILE-BIRTH-YEAR-REQUIRED-01` | *Fine. Your max heart rate is used as you set it, and recovery weeks come more often.* | True for §50 case 1 only. A runner with no max either (case 2) gets no heart rate number at all, and the wizard does not know which case until submit reads HealthKit. | *Fine. Heart rate targets then come only from a max you set or your watch recorded, and recovery weeks come more often.* |

| `WIZARD-PAID-INPUTS-TIER-01` (2027-01-01) | *You like the hard sessions. With your injury history, the plan keeps them at the standard amount.* | A knee, shin or Achilles history can mean fewer: 55 of 477 sampled plans. | *You like the hard sessions. With your injury history, the plan does not add more of them.* |

**Checked:** the benchmark line is now held to `applyVdotDiscount` by `benchmarkCheck.test.ts` (it must say *recent*, never *older* or *easier*, while an undated benchmark prices at the base). The birth-year line is true in both §50 cases, and §3's masters cadence is asserted by `noInventedAge.test.ts`. No em dashes.

**Added at the same build (whole-wave review):** `PROFILE-BIRTH-YEAR-REQUIRED-01`, the line under an untouched wheel, where Continue is off because the year shown has not been recorded: *Scroll to your year to choose it.* (`BIRTH_YEAR_DECLINE.prompt`). No em dash; claims nothing.

## Today's coach line for a heavier week, 2026-12-07 (assistant, on the founder's delegation)

The founder: *"Use heavier, keep the coach line, build it"* (the mockups, `docs/decisions/mockups-2026-12-07-heavier-week-and-tune-up.html`). The mockup's line said *"Keep today easy"*, which is false on the week's quality day, and most heavier weeks carry one. Shipped with the week card's own action half, so the two surfaces give the same instruction.

| Scope | Mockup | Shipped (`HEAVIER_WEEK_COACH_LINE`) |
|---|---|---|
| `week` | *Bigger week than usual. Keep today easy…* | *Bigger week than usual. Keep the easy days easy, and if the week goes badly, move the long run rather than shorten it.* |
| `non_long` | not drawn | *Bigger week than your injury history would normally allow. Keep the easy days easy, and if the week goes badly, move the long run rather than shorten it.* |

Also: the multi-week plan tile sentence (`LOAD_RESIDUAL_MULTI_NOTE`) gained its injury-scope twin, *A few weeks rise more than your injury history would normally allow. Each one is marked on its week.* **Checked:** no `%`, no em dash, no week number (`heavierWeek.markup.test.ts`).

## The founder's queue, 2026-12-07 (assistant as architect, on the founder's delegation)

The founder: *"act as architect to answer any product level questions. Anything else park."* Each line below is a
product call, not new voice. Nothing here adds a sentence; every change removes a false or repeated half, or swaps
a hardcoded name for `BRAND.name`.

| Item | Before | Shipped | Why |
|---|---|---|---|
| `BRAND-HARDCODE-01` | *"…is part of Zonna Plus."* / *See what Plus changes →* | *"…is part of the paid plan."* / *See the paid plan →* | There is no product called Plus: this tile was the only surface naming one. *"the paid plan"* is the house phrase (`MeScreen`: *"Run pings are part of the paid plan."*) |
| `BRAND-HARDCODE-01` | seven sentences naming *Zonna* | the same sentences, reading `BRAND.name` | No visible change today; a rename now reaches them |
| `GUIDES-HUB-PROMISE-01` | *…how slow easy should feel, and whether you are overtraining or just tired.* | *…starting with how slow easy should feel.* | One guide is live and it answers the first half only. Restore the second half when `RUNKED-GUIDES-01` ships the guide |
| `REENTRY-CUT-NOTE-FOLLOWUPS-01` | *No all-out intervals this block. You are coming back.* | *No all-out intervals this block.* | The tile is labelled *Coming back*; the second sentence said the label again |
| `BRAND-EMDASH-LIB-01` | *{coach} can reach you — notifications are working.* · *From 2 aerobic runs — add more to improve accuracy* | *{coach} can reach you. Notifications are working.* · *From 2 aerobic runs. Add more to improve accuracy* | Punctuation only |

**Decided, nothing built:**
- `B8-NO-LOGGED-RUN-POPULATION-01`: W8 retro-fixes **15**, not 20: no activity-log row **and** no completions. The 5 between have ticked sessions off by hand; regenerating takes away a plan someone is using. Written into W8's row in `coaching-build-plan-2026-11-20.md`.
- `STRENGTH-MEDIA-01`: **follow the SLT, do not buy yet.** Measured 2026-12-07: 40 `strength_exercise_opened` events from **1** runner, and strength is not on sale (`STRENGTH-RELEASE-01` open). Buy RepDB Standard + female ($598) when strength is released and row opens come from runners other than the founder. The condition now lives on `STRENGTH-RELEASE-01`.
- `ENGINE-COPY-SHARPEN-01`: **leave it.** One AI-enriched label (*"Taper — sharpen"*) on one plan, over a week whose strides ARE a sharpening stimulus (§28), so the copy is true. Fixing the check means a signature change on a shared predicate and a generation diff on injury weeks, for one warn in the daily audit.

**Parked for the founder (his words, not a product call):** `RUNKED-EFFORT-MESSAGE-01`, the *"effort, not pace"* line in our voice.
