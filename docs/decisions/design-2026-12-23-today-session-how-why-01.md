# Design Board: TODAY-SESSION-HOW-WHY-01 (2026-12-23)

**Trigger:** Today layout, new block. Hard. **Tier:** FREE for the steps; the reason follows its existing tiers.
**Founder:** *"there is a lot of empty/un used space under the session. Can we better utilise that?"*
**Change:** under an unfinished run, show the run step by step, then the reason for it, and stop repeating the zone.
**Status: RULED, NOT BUILT.** The founder asked for the board only.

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
