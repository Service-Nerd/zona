# Coaching Board: the last days before a midweek race (2027-01-01)

**Items:** `RACE-WEEK-SEVEN-DAYS-01`, `MONDAY-RACE-TAPER-WEEK-01`. **Trigger:** §26 (hard). **Ruled, then built the same day on the founder's yes.**
**Proposed change:** count the protected days before a race in days, not calendar weeks.

## Evidence

4,144 `cohortGrid` plans, the race moved to each weekday (592 a day; 189 inputs refused). Marathon, half, 10K and 5K; no ultras.

| Race day | Long run, days before | Running in the last 7 days, % of biggest week | With the ruling |
|---|---|---|---|
| Mon | 8 | 54 | 54 |
| Tue | 2 | 77 | 57 |
| Wed | 3 | 78 | 58 |
| Thu | 4 | 62 | 51 |
| Fri | 5 | 60 | 60 |
| Sat | 6 | 55 | 55 |
| **Sun (reference)** | 7 | 51 | 51 |

Medians. "With the ruling" is arithmetic on finished plans, not a build. The Tuesday long run is a median 69 minutes (5K) to 81 (10K, half),
at most 132. If it goes, the last long run is 9 days out (Tue), 10 (Wed) or 11 (Thu). Hard sessions in the last 7 days:
none within 4 days on any race day; Mon 5 days, Tue 6, Wed 7 days out, in 474 of 592 plans each, 39 minutes in the middle, 44 at most.
`measure:fitness` run as the before reading: marathon review personas peak at 20 to 30 km, 47 to 71% of the race. To be compared after a build.
Live: no race still to come has a long run inside 6 days; 9 of 44 plans race Tuesday to Friday.

## Conflict scan

- **§26** says 7 days for both halves, and the engine reads a calendar week. This amends it.
- **§39 Am. 1** holds race eve to 35 minutes and declined a longer window of REST. This is a ceiling, not rest, so it stands.
- **§39 / Am. 2**: the half and marathon easy run (7 to 9 km) can sit 2 to 4 days out when days are blocked. Not touched: this rules on long runs.
- **§30, §77**: shakeouts at 5 and 3 days. Not touched. §77's open Monday case is covered by counting days.
- **§6**: intensity stays in the taper, and fitness fades within about 10 days without it. This is why the hard session stays.
- **§3, §100**: distance taken off is not handed to another day.

## The board

**Hutchinson:** the evidence supports a big cut in volume before a race, and a Tuesday racer does not get one. There is no
trial that says four days rather than five. The number comes from matching the Sunday racer, and we should say so.
**Seiler:** no objection. No hard session moves, so the balance of easy and hard is unchanged.
**McMillan:** nobody coaches 80 minutes on Sunday for a Tuesday race. Saturday racers doing their long run the Sunday before
is ordinary practice. Leave it alone.
**Willy:** legs need days, not a new calendar week. I would protect five days: a 5K runner racing on Friday has the longest run
of the plan five days out.
**Sims:** four days matters more for older runners, who recover slower. No different number on this evidence.
**Blagrove:** strength already counts in days: heavy legs stop 10 days before the race and nothing is placed on race day or the day before.
Running should count the same way.

**Recorded disagreement.** Willy wants 5 days, McMillan 4. Friday sits at 60% against Sunday's 51%, and a cut there
would take it to 50% with no long run for 12 days. Runner feedback from Friday races would settle it.

## Ruling: CORRECT WITH AMENDMENT

1. **In the 4 days before a race there is no long run, whatever the weekday.** At 1 to 3 days it becomes an easy run within §30's 35
   minutes. At 4 days it is at most half the plan's longest. It stays on its day, and the distance is not moved elsewhere.
2. **5 and 6 days out (Friday and Saturday races) stay as they are.** §26's "7 days" is amended for long runs.
3. **The hard session 5 to 7 days before a Monday, Tuesday or Wednesday race stays.** It is short, and taking it out would leave the runner past
   §6's 10 days without one. §26's ban binds inside 4 days and in the calendar race week, as now.
4. **The plan says so.** That week must not name a long run it no longer has.

**Artifacts when built:** §26 Amendment 1 · one new constant, 4 days · `INV-PLAN-RACE-WEEK-SHARPENING` counting days, with a
plan in the liveness battery that breaks it.

**Build conditions:** coaching review before and after. Race days on every weekday added to a standing grid, because the cohort grid has
only weekend races and the parity grid cannot see this. Blocked days, duration-based beginners, foundation blocks and ultras each checked. New plans only.

**SLT:** none.

## As built (2027-01-01)

Same 4,144 plans: Tue 77 to 59, Wed 78 to 60, Thu 62 to 47; Monday and Friday to Sunday unchanged there. No plan lost or gained.
On 2,499 golden-corpus plans, which include blocked days, no run got longer; 183 of 384 Monday rows changed too, where the long run
falls two to four days before the race. Errors 185 before and after. Two advisory counts rose: the two biggest sessions of a week
close together (6,610 to 6,666: with no long run the two biggest are now easy runs) and taper depth (2 to 5: no long run left to excuse the week).
Additions the sitting did not spell out: at 4 days a run already half the longest or less stays; a replacement is never longer than
the run it replaces nor, at 4 days, than the week before's largest easy run; that week is out of §52's share test; the 4-day size check warns;
the note is kept when the AI rewrites the card. A Monday race eve (§39 Am. 1) now follows the same two rules: never longer than before, and no relabel.

## What this does not settle

Two races close together. Ultras, which this measurement did not include. And 4 is a judgement matched to
the Sunday racer, not a measured physiological limit.
