# Coaching Board — FOUNDER-PLAN-REVIEW-01 (2026-12-16)

**Trigger:** hard (CoachingPrinciples.md, generationConfig.ts) and soft (planner, verifier, scan).
**Input:** a dry run of the founder's London plan (marathon, 18 weeks, 4 days, 35 km/week, longest 18 km,
10K 53:00 dateless, RHR 48 / max 185, VDOT anchor 36.2), reproduced byte-for-byte from `meta.generator_input`.
The founder generated this plan three times and was told each time it was ready; each time the review after
found defects. This sitting rules on all five before the next generation.

**Population:** a 1/7 coprime sample of `cohortGrid` (5,664 plans) unless stated.

## Conflict scan

§24 + §24 Am. 1 (the long-run floor and the "do not re-file" note on the time-cap exclusion), §35 Am. 2,
§9 / §40 (time cap), §45 (progression), §47 (peak alternation), §2 / §94 Am. 6–7 (delivered ramp), §3 / §87 /
§95 / §119 Am. 1 (deload placement, the count and worst-run bounds), §84 Am. 2–3 + ADR-026 (anchored bands;
ADR-026's beginner exclusion pending §24b), §8 (beginner intensity onset), §114 (the long run fits the week).
No zone-model translation issues: every band here is Zonna five-zone.

## Q1 — progressive tempo is banded from the zone table

`progressive_tempo`'s work anchors are `[E, T]`; `E` is not bandable, so `anchorHrBand` returns `null` for the
whole array and the session falls back to the zone table: `Zone 3, 144–158 bpm` beside a `5:31–5:46 /km`
header and a final third at T pace, which every other threshold session bands `159–167, Zone 4`. Its coach note
then says *"This is marathon-pace training"*. **4,625 of 4,625** anchor plans that carry the row. The verifier
is blind to it for the same reason (its band is `null`).

- 🏃 Hutchinson: this is ADR-026's defect surviving in one row. The E third is a ceiling, not a band.
- 📊 Seiler: the session's purpose is the threshold finish; banding it below threshold makes the finish
  unreachable by HR. No distribution effect (sessions are counted, not minutes).
- 🎯 McMillan: a runner reads one HR number per card. It must be the one the hard part asks for.

**Ruling: CORRECT (defect restoring ADR-026 R1 / §84 Am. 2).** A quality row's band is derived from its
**bandable** work anchors; a non-bandable anchor beside a bandable one is a ceiling and does not null the band.
Planner (`anchorsForQualityPrescription`) and verifier (`INV-PLAN-HR-MATCHES-PACE`) both. No new numeric.

## Q2 — a recovery week at week 2

Base 1–2, build 3–10, cadence 4. The §119 search finds no placement: week 3 opens a phase (§87), week 4 is
build position 2 (§95), and week 5 would lengthen the worst loading run past the walk's 3 (Sims's bound), so it
returns nothing and the legacy `{2,6,10}` stands. Week 1 is the runner's current load (37 against 35), so week 2
(26 km, 7.5 km long run) recovers from one week. **717 of 5,664**; every `INV-PLAN-MIN-LOADING-BLOCK` firing in
the sample is at week 2.

The submission proposed dropping the opening deload (count −1). **That breaks §119 Am. 1's bound that the count
may not fall** (Willy), and was withdrawn at the table. The alternative measured: when the search is infeasible
with §95's preference held, search again with §95 yielded (the mode §95 Am. 1 already defines) before falling
back. Founder's plan: deloads `{4,7,10}`, weeks 1–3 run 37 → 41 → 43, `MIN-LOADING-BLOCK` cleared, one
`DELOAD-PHASE-POSITION` warn instead.

- 🩹 Willy: count held, worst run held. A week-4 recovery after three loading weeks is what §119 asks for. A
  week-2 recovery after one is the defect §95 itself names.
- ⚕️ Sims: my bound holds. I accept §95 yielding; it is a preference, §119 is the principle.
- 🎯 McMillan: no runner understands a rest week in week 2 of a marathon block.

**Ruling: CORRECT WITH AMENDMENT — §119 Amendment 2.** §95's position-2 preference yields before §119 is broken.
Bounds unchanged. Measured on the sample before shipping (binding condition): `MIN-LOADING-BLOCK` and
`DELOAD-PHASE-POSITION` counts, `measure:fitness`, `cohort:shape`.

## Q3 — the last peak week jumps 17%

Peak 51 / 56 / 55 / 66. §94 Am. 7 (ruled 2026-12-10 from this same runner's plan) changed only how the jump is
**measured**; the producer still builds it. Week 14's easy runs go 10.5 → 14 km on weekdays. Week theme copy
then states the jump to the runner. **1,074 of 5,664** carry a delivered-ramp warn, 181 in the last peak week.

- 🩹 Willy: a +17% week immediately before the taper, carried by weekday easy runs, is the load spike §2 exists
  for. Telling the runner about it does not make it safe.
- 🎯 McMillan: the biggest week should be big because of the long run, not because two Tuesday runs became 14 km.

**Ruling: CORRECT — §94 Amendment 8.** The producer honours §94 Am. 7: the week after a §47 step-back delivers
no more than §2's cap over the higher of the step-back week and the week before it (built in `applyDeloadReturnCap`,
the pass that already bounds the step-back week; measured on delivered km, because a week's stored label can differ).
The excess comes off easy runs only, never the long run or quality, never below the easy floor; any residual
stays declared by the existing warn. No new numeric.

⚠️ **All or nothing (code review, same day).** The first build trimmed part-way where easy runs could not reach the
bound. That fixed nothing for the runner and moved §111's refusal line: 24 low-base (15 km/week) marathon cases lost
1–2 km of peak, landed exactly on the 4× base-build ratio and were served a race plan still rising +27%, where they
had been staged into a base-build (`review:cohort` WEEK1-LEAP +2.6pp, BINGE-WEEK new). Where the bound cannot be
met from easy runs, the week is left as built. 24 → 0 flipped cases; the founder plan is unchanged. A second review
round added two guards from the windowed pass beside it: the trim never runs on a week followed by a deload (§3),
and is undone if it would leave the next loading week more than §2's 10% above it (the jump moved a week later).

## Q4 — the long-run floor and the time cap

The plan asks the peak long run for 32 km (§24 floor 0.75 × 42.2 = 31.65). §9's 210-minute marathon cap at
this runner's easy pace (6:56/km) is **30.3 km**, so the long run stops at 30 and the plan is reclassified
`maintenance`: *"built to get you round, not to chase a time"*, and the note blames *"ran out of weeks"*.
§24 Am. 1 recorded the time-cap exclusion as DEAD (*"the cap allows 33.5 km against a 31.65 km floor … never
binds"*, "do not re-file"). **New evidence:** that premise was a population property. Time-goal marathon plans
in `cohortGrid`: **3,408**; `maintenance` **3,400**; the cap at the runner's easy pace sits below the floor in
**3,264**, all of them `maintenance`.

- 🏃 Hutchinson: two of our own rules ask for different things and the runner is told it is their fault.
- 🩹 Willy: the cap wins. I will not have a 3.5-hour run raised for a ratio.
- 🎯 McMillan: a 4:00 marathoner whose long run is 30 km at 3½ hours has a normal time plan. Calling it
  "get you round" is wrong, and so is "ran out of weeks".
- ⚕️ Sims: agreed; and the note must name the real reason.

**Ruling: CORRECT WITH AMENDMENT — §24 Amendment 2.** §24's long-run floor is the lower of its ratio and what
§9/§40's time cap allows at the runner's easy pace. A long run at the cap meets the floor. The cap is unchanged
and still wins (Willy). §24 Am. 1's "do not re-file" is superseded on this evidence; its §45 ruling stands.

## Q5 — a beginner's first threshold session reads Zone 4 (CI red on main)

§84 Am. 3 banded every unbenchmarked runner from the level-table VDOT, beginners included, so the canonical
5K beginner's first quality (`Cruise intervals`) reads `Zone 4`. The coach scan (rule 7, §8's spirit) calls that
HIGH. ADR-026 was accepted **with beginners excluded pending §24b**; the §84 Am. 3 sitting did not carry that
condition forward.

- ⚕️ Sims / 🩹 Willy: the ADR's condition was binding. Restore it.
- 📊 Seiler: a beginner's T-pace work is a different fraction of reserve; the anchored band is not wrong, but
  the condition is the board's own and has not been discharged.

**Ruling: CORRECT — §84 Amendment 4.** Beginners keep the zone table until §24b is ruled for them (ADR-026's
condition). Rule 7 unchanged. Benchmarked beginners are unchanged by this ruling.

## Artifacts

| Q | Principle | Numeric | Check |
|---|---|---|---|
| 1 | §84 Am. 2 note (bandable anchors) | none | `INV-PLAN-HR-MATCHES-PACE` now sees the row |
| 2 | §119 Am. 2 | none | `INV-PLAN-MIN-LOADING-BLOCK` (existing) |
| 3 | §94 Am. 8 | none | `INV-PLAN-DELIVERED-RAMP` (existing) |
| 4 | §24 Am. 2 | none | the classification test; `cohort:shape` re-baselined with the number |
| 5 | §84 Am. 4 | none | `verify:coaching` rule 7 |

No new numerics: every ruling reuses an existing constant. Stated rather than omitted.

## Measured after the build (binding condition)

| Measure | Before | After | Cause |
|---|---|---|---|
| `cohort:shape` maintenance | 56.2% | 55.1% | Q4 (HM 47.1 → 44.5, marathon 72.5 → 70.2) |
| mean delivered peak | 37.06 km | 37.02 km | Q3 |
| `measure:fitness` other masters never-builds | 14.8% | 14.9% | Q3: 24 10K plans lose the 1 km over the +2% line, the +16% jump removed |
| ramp warned weeks (<6mo / 6–18mo / 2–5yr) | 625 / 541 / 499 | 588 / 517 / 488 | Q3 |
| scorecard `LONG-RUN-STEP-OVER-5KM` | 317 | 321 | Q2: five marathon plans' deloads move, so a §47 step-back return (29, 24, 30) reads as +6 km. The predicate counts the step-back as a loading week; 30 is 1 km over the last heavy long run, inside §45. The founder's plan has this shape |
| `review:cohort` | unchanged | unchanged | Q3's first cut moved it (24 low-base marathons crossed §111's line); all-or-nothing returns it |
| `weekdayOverrunBound` | 167 | 169 | Q2: one plan's week 10 now loads |
| `verifierBattery` PEAK-OVER-BASE declines | 13 | 17 | Q4: more plans enter the rule's population |
| founder plan | 4 warnings, `maintenance` | 0 errors, 3 warnings, `build` | all five |

Each cause was isolated by switching that one change off. Golden snapshots: 6 progressive tempos Zone 3 → Zone 4 and
one beginner's estimate stamp, nothing else.
