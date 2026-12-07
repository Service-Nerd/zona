# Coaching Board packet: load for runners under two years (`SHALLOW-AGE-LOAD-01`, `RAMP-SILENT-BAND-01`)

**Status:** prepared 2026-12-07, **sat 2026-12-07** (ruling in `docs/canonical/coaching-rulings.md`): A and B CORRECT WITH AMENDMENT, C INCORRECT (vetoed on the readiness below; HM-only variant INSUFFICIENT EVIDENCE), D CORRECT WITH AMENDMENT. Ruled, not built. Founder approved taking it to the board
(*"Yes"*, 2026-12-07), as a fact about the runner rather than outcome data (`DELIVERED-TAIL-LEVERS-01`'s closure
said *"reopen as a new item"*).

## The case

Enoch: half marathon, finish goal, 4 days, 20 km/week, longest run 8 km, `<6mo`, declared `intermediate`, age 19,
9-week runway. Delivered weeks 20 · 17 (deload) · 22 · **26 (+21%, warned)** · **31 (+19%, silent)** · 32 · taper.
Long run 7.5 · **11 · 14.5**. His input is the shape §94 Am. 4 already names as the delivered-ramp worst case
(`cwk=20 / longest=8 / 4-5 days`). Regenerated with the current engine: identical.

## The instrument

`shallowAgeGrid` in `lib/plan/cohortGrid.ts`: every 7th unset-age `cohortGrid` row, emitted at `<6mo`, `6-18mo` and a `2-5yr`
control, everything else identical (1,975 rows per age, 1,892 generate). Reduced by `summariseShallowAge` in `lib/plan/cohortShape.ts`
using `INV-PLAN-DELIVERED-RAMP`'s own cap, tolerance and floor. Gated by `shallowAgeShape.test.ts`; printed by
`npm run cohort:shape`. ⚠️ `cohortGrid` itself holds **no** runner under two years, so before this nothing could
measure a change for them.

| age | maintenance | weeks +10-20% (silent) | weeks >20% (warned) | plans with back-to-back big weeks | long-run steps over 20%, inside the 5 km allowance | over both caps |
|---|---|---|---|---|---|---|
| `<6mo` | 36.6% | 1,026 | 635 | **159** | 2,716 | 31 |
| `6-18mo` | 55.3% | 1,058 | 544 | 133 | 2,331 | 37 |
| `2-5yr` | 56.3% | 895 | 445 | 89 | 2,399 | 44 |

Split by starting volume (km/week):

| volume · age | maintenance | silent | warned | back-to-back |
|---|---|---|---|---|
| 20 · `2-5yr` | 20.9% | 458 | 374 | 70 |
| 20 · `6-18mo` | 20.9% | 627 | 478 | 112 |
| 20 · `<6mo` | 20.9% | 627 | 478 | 112 |
| 35 · `2-5yr` | 59.5% | 354 | 66 | 19 |
| 35 · `<6mo` | 43.0% | 360 | 128 | 45 |
| 50 · `2-5yr` | 70.7% | 72 | 5 | 0 |
| 50 · `<6mo` | 41.6% | 39 | 29 | 2 |

## Two causes, both localised

**1. At 20 km, the protection is for returners only.** Every `2-5yr` row at 20 km (494 of 494) is read as a fresh
return (`isFreshReturn`, §29's heuristic: experienced history, low volume, short long run), so its start is reduced,
and 392 also get §79's re-entry window. A runner under two years with the same numbers gets neither: the heuristic
requires a deep history by construction. **The runner with no tissue history gets less protection than the one
with some.** §79 Am. 3 already named this inversion for intensity (*"scoped backwards relative to risk"*); this is
the same inversion for load.

**2. At 35 km and above, CD-6's start cap creates a ramp.** `<6mo` starts are capped at 30 km (§10/CD-6), but the
peak target is unchanged, so runners who would have been held at maintenance (59.5% → 43.0% at 35 km,
70.7% → 41.6% at 50 km) instead build back up from 30, and warned weeks rise (66 → 128, 5 → 29). A protection
on the start, with no matching change to the destination, produces the steeper climb it was meant to prevent.
Not Enoch's case.

## Proposals for the sitting (architect's, not ruled)

| | Proposal | Layer | Expected effect |
|---|---|---|---|
| A | A `<6mo` / `6-18mo` runner at low volume takes the same start reduction and re-entry window a fresh returner does | L1 fact + L3 | Closes cause 1. Moves the 20 km rows toward the control |
| B | Under CD-6's cap, the peak target is bounded from the capped start, not the declared volume | L3 | Closes cause 2 |
| C | For `<6mo`, the long run's absolute allowance (`LONG_RUN_PROGRESSION_CAP_ABS_KM` 5) does not apply; the 20% cap governs | L3 | Enoch: 7.5 → 9 → 10.8 → 13 instead of 7.5 → 11 → 14.5 (arithmetic, not generated) |
| D | `RAMP-SILENT-BAND-01`: the delivered-ramp tolerance becomes a rounding allowance (about 2 points), so +19% is warned | L5 | Disclosure only; parity identical |

**Level classification is deliberately not proposed** (rating a `<6mo` runner beginner removes all quality for the
cohort; the risk named here is load, not intensity).

## What the board must weigh

- ⚠️ **C can collide with a short runway.** §52 sets a race-specific long run; on 9 weeks a gentler long-run build
  may not reach it. `measure:fitness` must report readiness for the shallow grid before ruling.
- ⚠️ **§2 Am. 2's predicate is "frozen until we hold adherence or injury data".** A, B and C tighten rather than
  relax, and D changes disclosure; whether "frozen" covers tightening is the board's call.
- ⚠️ **D raises how many weeks carry the heavier-week mark** (Design Board, ADR-023: the volume of marks).

## Readiness before the sitting (measured 2026-12-07)

⚠️ **`shallowAgeGrid` cannot answer the short-runway question: every plan in it is 15+ weeks.** So the
readiness numbers come from a constructed Enoch-shaped set: a `<6mo` row and a `2-5yr` control, HM and
marathon, 8/9/10/12/14-week runways, 20/30/40 km/week, longest run 8/12/16 km, finish and time goals,
3–5 days (960 rows, 480 generate; every refusal is a designed one). **Proposal C is not built**, so
its effect is a projection: each plan's real long-run sequence, re-stepped so that no step exceeds 20%
of the previous long run. The script is a throwaway in `scripts/.tmp/` and was not committed.

| runway · distance | `<6mo` plans C shortens | peak long run now → under C (median) | median cut, shortened plans |
|---|---|---|---|
| 8–10 wk · HM | 18 of 72 | 15.0–16.5 → unchanged | 1.0–2.1 km |
| 12–14 wk · HM | 48 of 96 | 18.0 → 16.8 km | 1.2 km |
| 10 wk · marathon | **24 of 24** | **27.0 → 16.6 km** | **10.4 km** |
| 12–14 wk · marathon | 42 of 48 | 29.5 → 24.2–24.9 km | 4.8–7.1 km |

The `2-5yr` control is the same shape (10-week marathon 29.5 → 20.7 km). Enoch-shaped row (HM, 9 weeks,
20 km, longest 8, finish): long runs 6 → 7 → 6 → 9 → 13.5 → 14.5 → 14.5 → 10; under C the peak is
12.4 km instead of 14.5.

**What it says for the sitting:**
- **C is cheap for half marathons**: at most about 2 km off the peak long run, usually nothing.
- **C as written breaks short-runway marathons.** On 10 weeks it removes about 10 km from the peak long
  run, leaving a first marathoner with 17 km. It would need a runway floor, a marathon exclusion, or a
  refusal path, and that is a board question, not a build detail.
- **The +5 km steps are not specific to runners under two years.** Steps over 20% appear at similar
  rates in the control (the absolute allowance is used routinely), so C as a `<6mo`-only rule
  treats a general pattern for one group.
- `measure:fitness` was not re-run: no engine code has changed, so its gated baseline cannot have moved.
  It also has no bucket by training age, so it could not have answered this.

## Regression protocol for any ruling built

`verify:parity` (now varies training age: 432 rows, falsified) · `cohort:shape` incl. this grid ·
`measure:fitness` · `review:coaching` · `deliveredRampTail.test.ts` · `invariant:liveness` for any new rule ·
code review. New plans only (live-plan policy).
