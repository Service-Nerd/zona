# Coaching Board — 2026-12-08 · `LONGRUN-SEED-01` and `RACE-WEEK-EASY-PLACE-01`

Both items were filed the same day from one real input: the founder's London Marathon plan
(marathon, 30 km/week, longest recent run 16 km, 4 days with Mon/Wed/Sat blocked, 60-minute
weekday cap, 19 weeks from 2026-12-14). Both were prototyped and measured before the sitting.

---

## `LONGRUN-SEED-01` — hold the long run the runner already does

**Trigger:** soft (`weekDistances.ts`), qualifies: it changes what the engine prescribes.
**Proposed change:** in base and build loading weeks, the long run is not sized below the runner's
longest recent run; the easy runs pay for it and no week grows (Willy's binding condition from
LONG-RUN-BELOW-LONGEST-01, 2026-10-28).

### Conflict scan
- **§9** sizes the long run at 28–40% of the week and calls anything over 35% *"a binge"*. Holding
  16 km in a 34 km week is **47%**. This is a direct conflict, not a translation problem.
- **§9's recorded structural finding (2026-09-19)**: six post-hoc long-run instruments each traded one
  defect for another; the named remedy is sizing the long run and the week **together** at
  construction.
- **§52**: 60% is a backstop, not a target.
- **§2 Am. 3**: the longest recent run is a CEILING on week 1's long run. This proposal would make
  it a floor as well.
- **LONG-RUN-BELOW-LONGEST-01**: asked for this prototype; never built until today.

### Measured (`audit:plans`, `measure:fitness`, `cohort:shape` against HEAD)

| version | what it does | result |
|---|---|---|
| v1 | hold at longest; easy fills to the volume curve | never-builds 35.0% → **46.4%**; maintenance 55.9% → **66.6%**; WEEK1-LEAP +146; M1 net build 161% → 135%, M4 47% → 33% |
| v2 | v1, but the week's total held at what it delivers today | never-builds +69; WEEK1-LEAP still +146 |
| v4 | v2, distance-anchored plans only | WEEK1-LEAP **0**; never-builds +41; severe binge +7; binge +12 |
| v5 | v4 + long run ≤ 50% of the week | never-builds +35; binge +17 / +12 |

⚠️ **v2's WEEK1-LEAP came from beginners**: duration-anchored easy runs already sit at their
32-minute floor, so they cannot yield, and a 12 km/week runner's week 1 went 18 → 20 km. Willy's
condition was unmet there by construction.

### Seats
- 🩹 **Willy.** My condition was that no week grows. v1 and v2 broke it; v4 met it and the binge
  count rose instead, which is the same hazard from the other side: a long run that is half the week.
  That the runner already does it is not evidence it is good for them. **Against, as prototyped.**
- 📊 **Seiler.** Half the week in one run is the shape I would not hand a four-hour-a-week runner.
  No objection to the goal; the instrument is wrong.
- 🎯 **McMillan.** Every coach I know would keep this runner's 16 km. But they would keep it with a
  fuller week, not a starved one: 16 km plus three 6 km runs is not the week I would write. The fix is
  the week, not the long run.
- ⚕️ **Sims.** No sex-specific objection. The masters personas lose the most build (M5 94% → 83%).
- 🏃 **Hutchinson (chair).** Five versions, each trading one defect for another, is §9's recorded
  finding exactly. The evidence says the remedy is where §9 put it.

### ⚖️ Ruling: **INCORRECT as prototyped (v1–v5). The question stands.**
No engine change. The question moves to §9's named remedy (long run and week sized together at
construction), which is an architecture item, not a numeric. A runner whose plan opens below their
longest run is served a §9-conformant base; this ruling records that this is a known cost.

**For the founder's plan:** the long run opens at 10 km (28% of 34 km) and passes 16 km in week 8.

---

## `RACE-WEEK-EASY-PLACE-01` — the race-week easy run

**Trigger:** soft (`raceWeek.ts`), qualifies for part (b).

### (a) Scope — ⚙️ EXEMPT, defect against documented intent
§39 reads *"For HM and marathon **time-targeted** plans"*. The engine checks only
`days_available >= 4`, so finish-goal plans get the run. Restoring the stated scope needs no sitting.
Measured: `RACE-WEEK-S39-ON-FINISH-GOAL` **3,880 → 0**.

### (b) Order — the §39 run comes before the shakeouts
**Proposed change:** when the earliest legal day for §39's run falls after a §30 shakeout, the §39
run takes the earliest of those days and the shakeouts follow it in their own order (the stride
shakeout first, the minimal one last).

**Conflict scan:** §30 (shakeout jobs and the `[5, 3]` offsets), §39 Am. 1 (earliest legal day;
nothing over the shakeout cap within one day of the race), §26 (no fatigue-adding session in race
week), §77 (offsets in days before the race). No conflict: §30's offsets are where shakeouts are
*preferred*, Am. 1 already moves them for an early-week race (CD-7), and every day used is one the
runner allowed and at least two days out.

**Founder's case:** Tue shakeout 5 · Thu shakeout 3 · **Fri 9 km** · Sun race becomes
**Tue 9 km** · Thu shakeout 5 with strides · Fri shakeout 3 · Sun race.

### Seats
- 🎯 **McMillan.** This is how it is written by hand: the longer run early, the legs woken up late.
- 🩹 **Willy.** Moves the biggest race-week load four days further from the gun. For.
- 📊 **Seiler**, ⚕️ **Sims.** No objection.
- 🏃 **Hutchinson.** For.

### The 480 that remain — §39's length against a short taper week
With (a) and (b), `RACE-WEEK-EASY-LONGER-THAN-TAPER` falls **3,687 → 480**. The remainder is §39's
9 km against a taper week whose weekday runs were short. **McMillan:** the run is there to stop the
taper going too deep; shortening it to match the shortest week of the plan defeats it.
**Willy:** at four days out, no load objection. **Ruled: the length stands.** The predicate stays as
a reading, not a rule.

### ⚖️ Ruling: **(a) EXEMPT, fixed. (b) CORRECT.**

**Found by code review the same day, before commit, and held to this ruling:**
- **Reach.** (b) is not only a blocked-days case. Wherever Amendment 1's day falls after a shakeout it
  applies, so an unconstrained Saturday race (Mon shakeout, Tue run, Wed shakeout) becomes Mon run,
  Tue stride shakeout, Wed shakeout, and a Thursday race's run moves from two days out to three. Both
  are the order McMillan described. `verify:parity` cannot see it: every race in its grid is a Sunday.
- **Length before order.** The weekday cap runs after the re-seat, so a runner with `day_budgets`
  {Tue 30, Thu 30, Fri 90} had the 9 km cut to 4.5 km on Tuesday while Friday carried a 3 km shakeout.
  The ruling above on length ("shortening it defeats it") decides it: the re-seat is skipped when the
  earlier day's own budget is tighter, and the invariant carries the same exception.

### 📦 Artifacts
1. **Principle:** §39 Amendment 2.
2. **Numeric:** none new. The order is a rule over existing offsets (`RACE_WEEK_SHAKEOUT_DAYS_BEFORE_RACE`,
   `RACE_EVE_PROTECTED_DAYS`), the same as §39 Am. 1's own rule.
3. **Invariant:** `INV-PLAN-RACE-WEEK-EASY-ORDER`. In race week, no running session other than a
   shakeout or the race falls after a shakeout, and a plan that is not time-targeted carries no such
   session. It reads session roles and order, never a label.

**SLT escalation:** none.
