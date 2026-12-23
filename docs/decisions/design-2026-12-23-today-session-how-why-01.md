# Design Board: TODAY-SESSION-HOW-WHY-01 (2026-12-23)

**Trigger:** Today layout, new block. Hard. **Tier:** FREE for the steps; the reason follows its existing tiers.
**Founder:** *"there is a lot of empty/un used space under the session. Can we better utilise that?"*
**Change:** under an unfinished run, show the run step by step, then the reason for it, and stop repeating the zone.
**Status: the THIRD sitting (at the end) is the ruling. The first two are vacated. Built the same day; what the build changed is at the end.**

## Settled ground

| Row | Bearing |
|---|---|
| `SESSION-TODAY-CARD-01` (10-22), Today silhouette DON'T SHIP | Refused because it made the **card** taller. This sits below the card and the Log button, so it moves neither |
| `TODAY-DONE-STATE-01` (12-23), Kit's words about a finished run: lost | *"One tap away; two reads of one run."* The closest precedent against. That was reflection after the run; this is what the runner needs to start. Priced, not ignored |
| `SESSION-STEP-SLOTS-01` Option E | Amounts follow the runner's distance / time choice; the target leads line 2. **The mockup broke both** (minutes for a runner set to distance) |
| TODAY-V2 preconditions | Kit's note does not move below the action. The hero does not shrink. A block must help the runner run today correctly |
| HOLD-THE-ZONE-01, ZONE-VIS-02 (`ui-patterns.md` §26, §21) | The zone bar stays. The mockup deleted **both** uses of the brand line; one must stay |
| `TODAY-CTA-CLEARANCE-01` | The Log button stays attached to the card |
| `screen-architecture.md` § Today | *One screen, one session, one day.* Rules out B |

## Evidence

Read-only from production, 47 plans, 2,615 runs, through `composeSession`:

- 2,585 (99%) have all three parts; 30 do not.
- 2,233 (85%) carry a coach note: median 59 characters, longest 352.
- **33 are run-walk, and 0 of the 33 mention walking in the main part.** The block as drawn would say *"Steady aerobic"* to a runner told
  *"Run 1 minute, walk 2"*.
- 160 of 226 structured sets are too long for one line, worst 401 characters (a 13-step pyramid).
- The founder's screenshot says *"Zone 2"* four times and *"Hold the zone"* twice.
- From the code, removing the eyebrow lifts the Log button by about 26px. **Not measured:** the built screen, any height at 320 or 375, any device.

## Seats

**Zhuo.** Empty space is the symptom. The problem is that the screen repeats one fact and leaves out two. Success: before leaving the house
the runner can say how the run goes without another tap, and the Log button sits no lower than it does now.

**Silvanto.** What matters now, then why. Right order. Quiet rows on the ground, no second card. One statement of the zone in words on the card,
one bar, one brand line.

**Sierra.** *"First 10 minutes easier than you think"* is the skill our runner lacks, so the steps earn their place even on an easy day. The
run-walk case is not a detail: that runner would be told the wrong thing.

**Wroblewski.** Steps go under the button, never above it. A pyramid is one line, not thirteen rows. On a two-session day the second session
must not be pushed away by an essay: steps yes, reason no.

**Collins.** Do not delete *"Hold the zone."* It is the one line here nobody else can say. And an easy run in three rows is thin: warm-up,
run, stop. Give easy days only the reason, set large.

## Disagreements

- **Collins lost** on easy days. The chair took Sierra: the slow start is the lesson, and a block that comes and goes by session type has to be
  relearned. He would be right if runners ignore it on easy days. We cannot see that today.
- **Sierra** wanted the reason on two-session days too. Lost to Wroblewski on length.

**Veto:** none.

## Ruling: SHIP WITH AMENDMENT (option A)

1. **Where:** today and future unfinished runs. Not done, skipped or past days. Order: card, zone bar, Log button, steps, any second session, reason, *"Hold the zone."*
2. **Steps:** three rows. Amounts in the runner's chosen metric, target first on line 2, from the owners the session screen uses.
3. **Run-walk:** the main row carries the run-walk instruction. Never *"Steady aerobic"*.
4. **Long sets:** one short line (*"13 steps, 1 to 5 min"* style). The full set stays on the session screen.
5. **Missing parts:** no block. Never a half-filled one.
6. **Reason:** the session's own note, AI mark only when a model wrote it. Not shown when Kit's daily note is, or on a two-session day.
7. **Repeats:** the *"Hold the zone · Zone 2"* eyebrow and the small right-hand zone go. The card says the zone once in words. The closing *"Hold the zone."* stays.
8. **Label:** *"Step by step"*, because *"How to run it"* already names the run-walk note on the session screen.

**B: DON'T SHIP.** Looking ahead is Plan's job. **C: DON'T SHIP.** It pushes the Log button down by the height of the whole block.

## Artifacts owed by the build

Pattern: `ui-patterns.md` § Today Screen, §26. Constant: the label and short-set wording, named. Check: a markup test covering order, run-walk,
missing parts, long sets, one zone in words, done and past days, falsified. Measure at 320 and 375 before shipping: the Log button is no lower
than now. Website: `PhoneFrame` draws Today and must match.

**Routing:** none. Nothing prescribed changes. **MUST/NEVER:** clean.

**Not settled:** whether anyone reads it. There is no measurement of Today's use, and nobody has seen this on a phone.

---

# Re-sitting, same day: the reason moves into the session

**Founder:** *"We do want people to open the session too."* New evidence: a goal the first sitting did not have.
**Change:** the steps stay; the reason leaves Today; a row under the steps opens the session. Mockup shown to the founder first.

**Settled ground:** reverses amendment 6 above. Fits `TODAY-DONE-STATE-01`'s *one tap away* rule better than the first ruling did.
`CTA-STANDARD-01`: this is navigation, so a row with a chevron, not a button.

**Evidence.** The unfinished `SessionCard` opens the session and **shows no sign of it**; `DoneSessionCard` has a chevron. No event records a
session being opened (`coach_open` exists, a session equivalent does not). 2,233 of 2,615 runs have their own reason; 363 of the other 382
fall back to `session_guidance`; **19 (`type: 'run'`) have no matching row, so *"Why this run"* could promise nothing.** Rendered at 402 × 874
in a mockup: *"Hold the zone"* clears the menu the day before, and is behind it on the day.

**Zhuo.** Better than what I approved. Each screen has a job again: Today says what, the session says why. State the measure: opens per
runner per week, before and after.
**Silvanto.** Less on the screen, and it breathes. But two green lines sit together and only one can be tapped.
**Sierra.** Fine, if the steps never get thinner to earn a tap. Anything needed to run it right stays on Today, run-walk included.
**Wroblewski.** The fault is the card. It has always been tappable and never said so. Fix that first; the row is the second way in. 44px
minimum. Link in ink, brand line in moss.
**Collins.** Name what is inside, not *"View details"*. This does.

**Disagreement.** Wroblewski would ship the chevron alone, with no row. **Lost:** the row says *why*, a chevron only says *more*. Revisit when opens are
counted. **Veto:** none.

## Ruling: SHIP WITH AMENDMENT. Replaces amendment 6; 1–5, 7 and 8 stand

- **a.** No reason on Today. A row under the steps, *"Why this run, and the full session"*, opens the session. At least 44px, `--ink` text, `--mute` chevron.
- **b.** No reason behind it: the row reads *"The full session"*.
- **c.** The unfinished card gains the same chevron the done card has, on Today.
- **d.** Nothing needed to run the session correctly is held back to earn the tap.
- **e.** On the day, *"Hold the zone."* may sit below the fold. The row may not.
- **f.** Record a session being opened, so the change can be judged.
- **g.** On a two-session day the row stays, since it is one line.

**Order now:** card, zone bar, Log button, steps, the row, any second session, *"Hold the zone."*

**Not settled:** whether more people open it. There is no baseline, because opens were never counted.

---

# Third sitting, same day: one card, one way in

**Both rulings above are VACATED.** Founder: *"Why give another link to the session when the session card is tappable. Pause a minute and
really consider the user journey."* They were right, and the second sitting missed it: a second door was added because the first was unmarked.

**Change:** the session card becomes the main object on Today. It draws the session (width = time, height = zone), says how long it takes, and
the whole card opens it. No steps list, no reason, no second link.

**Journey.** Night before: how long, how hard? On the day: a reminder, then go. After: log it. Steps and reason answer *"tell me more"*,
which is the session screen's job.

**Competitors, from published pages, not from using the apps.** Runna: one card, tap for everything, the rest of Today filled with other blocks
(Revyl screen map, third party). Garmin watches: headline, then scroll for steps (manual). Oura: one big thing (9to5Google). Nothing reliable
found on Nike or Strava. No claim that nobody else draws this.

## Settled ground

| Row | Bearing |
|---|---|
| `SESSION-TODAY-CARD-01` (10-22): silhouette on Today, DON'T SHIP, not permanent | **Reversed, on its own terms.** It failed because it made Today taller and because *"a shape without the scale says less"*. This removes the eyebrow, label and bar to pay for the height, and draws the five-zone scale |
| HOLD-THE-ZONE-01: the zone bar | Its job (*you are here* in the five zones) moves into the drawing. The brand line stays once |
| Same item, Coaching Board Part 12 | Time shows as `~41–49 min` on easy and long runs, an estimate, never a limit. My mockup said *"About 46 min"* |
| Part 11b: a time range cut off the pace target | Its own line here. Measured below |
| `WARN-TEXT-CONTRAST-01`, `hueText` | The mockup's amber *"Zone 4"* fails contrast. Labels go through `hueText` |

## Evidence

Browser render of a mockup, 375 × 815, menu bar top at 733. Kit's note at 97 characters, three lines:

| On the day, with Kit's note | Log button |
|---|---|
| Now | 682–730 |
| The version shown to the founder | **790–838, wholly behind the menu** |
| 96px drawing, repeats removed | 735–783, behind |
| **40px drawing, repeats removed** | **683–731** |

- Without the note, either height clears. At 320 the button is below the fold now and stays there. The longest target line in miles wraps
  to two lines at 320 and is never cut.
- Kit's 597 stored notes: median 114 characters, 90th percentile 150. A longer note pushes the button down by the same amount as today.
- `sessionSilhouette` draws all 2,615 live runs. Easy and long runs share 8 shapes, hard ones 32; all 266 hard sessions reach zone 3 or above.
- 859 runs have no distance: those cards lead with time. 33 run-walk sessions still need checking: older plans may draw as one flat block.
- **Not measured:** the built screen, or any device.

## Seats

**Zhuo.** This is the first version that starts from the journey. The one the founder liked hid the Log button from every paying runner, and we only
know because it was measured. Success: length and hardness answered at a glance; Log no lower than now.
**Silvanto.** One object, given its size. Two heights are justified by two moments: planning, then going.
**Sierra.** After three weeks a runner starts to see that easy is low and hard is tall. That is a skill, not decoration. Run-walk must be right.
**Wroblewski.** One target, the whole card, marked. Log stays outside it: a button inside a tappable card fights it.
**Collins.** I lost this in October. This is the picture only we have a reason to draw. Make it bigger on the day too.

**Disagreement.** Collins wanted 96px every day. **Lost** to the measurement: it puts Log behind the menu. **Veto:** none.

## Ruling: SHIP WITH AMENDMENT

1. Card, in order: name and distance; time; the drawing; the target with a chevron. The whole card opens the session.
2. Height: `SILHOUETTE_HEIGHT_PX` (40) on the day, a named 96 on any other unfinished day.
3. The drawing comes from `sessionSilhouette`, the one owner, with five zone lines and the zone named once. The main part is solid on easy runs too.
4. Removed for runs: the *"Hold the zone · Zone 2"* eyebrow, the day label and small zone above the card, the separate zone bar, the zone in the name on this card.
   *"Hold the zone."* stays, once.
5. Time: `~` always; a range on easy and long runs, one figure on hard ones. Cards that lead with time do not repeat it.
6. Run-walk: the card says the run-walk instruction. Never only a flat block.
7. Done, skipped, rest, strength, second sessions and Plan rows are unchanged.
8. A session being opened is recorded, so this can be judged.
9. Website: the homepage cards and `PhoneFrame` are checked; `PhoneFrame` draws Today and must match.

**Artifacts owed:** `ui-patterns.md` § Today, §21, §26 and `session-card.md`; the 96 constant; a falsified markup test for 1–7; the Log
button re-measured on the real screen at 320 and 375 before it ships.

**Routing:** none; the time wording is already ruled. **Not settled:** whether more people open the session. There is no baseline.

## Built

- **Measured on the real screen** (static render, Chrome, 375 and 320; no device): with Kit's note, Log at 678–724 before and after. The first
  build put it at 694–740, behind the menu edge, because the real note is taller than the mockup's. Won back from the card's own padding on the day.
- A run-walk card is one line taller (the instruction): Log 3px lower, still clear.
- **The rep count (*"2 × 1600m"*) is not on the card.** The mockup showed it; 160 of 226 structured sets have no short form. The drawing shows the reps.
- A time trial shows no time, like a race: it would read as a target.
- The website's phone renders the real card.
- **Two defects found and fixed:** Plan and Today handed the session screen a hand-picked list of fields that left out the run-walk
  instruction (33 live sessions), the weekday-overrun note and, from Plan, the race-pace finish; and the drawing took a race-pace segment off an easy
  body that already excluded it, losing up to 40% of the run (live since 2026-10-21).
