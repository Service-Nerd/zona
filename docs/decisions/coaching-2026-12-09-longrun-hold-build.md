# Coaching Board — 2026-12-09 · `LONGRUN-HOLD-BUILD-01` (§9 Amendment 5)

**Trigger:** hard (`CoachingPrinciples.md`, `generationConfig.ts`) and soft (`longRunHold.ts`, `buildPlan.ts`).
**Brought by the founder:** *"fix the week 7 dip first"*, under the standing condition from the Am. 4 sitting:
*"whatever we do it has to be scalable and not have a negative impact on other plan generation."*

**Proposed change:** §9 Am. 4's final-pass hold applies to build loading weeks as well as base, every bound unchanged,
so a held block is not followed by a shorter long run in the first build week.

---

## Conflict scan

| § | Touched how |
|---|---|
| §9 Am. 4 | Extended: the phase set becomes `LONG_RUN_HOLD_PHASES` (base, build). Every bound stands |
| §4 | Peak long runs alternate by design. **Peak is excluded**: 801 of the residual "dips" first measured were that alternation, not a step back |
| §7 | 48 h between the two largest sessions. The first prototype added **597** spacing warnings: trimming tied easy runs in day order left the run beside the long run the larger. Ties now go to the run nearest the long run |
| §3 / §95 | The invariant's deload arm (a deload's long run may not exceed the held run before it). In **8** cohortGrid plans the unheld deload already exceeded the run a hold would reach; the gate's finding made §95 move those plans' deloads. Such a week is now not held |
| §40c | The weekday-cap shortfall counts easy runs pinned at the cap. Shortened donors read as unpinned: **252** plans changed the figure, **40** lost the note. Donors are read at their length before the hold |
| §1, §45, §52, §23 | Unchanged; measured below |

## Measured — full `cohortGrid` (41,472), base-only hold against base-and-build, same code otherwise

- Plans held: 3,816 → **4,336**; build weeks held: **10,332**.
- **Build loading weeks below the held run before the plan's own long run reaches the demonstrated run: 2,936 plans /
  8,400 weeks → 184 plans / 184 weeks, max 1.5 km** (the 50% share bound; the week is smaller). After catch-up, 380
  step-back weeks stay as the engine placed them (code review: the first cut held those too).
- **Weeks outside a held week that moved: 0. Held-week totals that moved: 0.** Refusals unchanged (1,728).
- New error findings: 0. Warning counts: unchanged.
- Plan meta (every field, both orderings checked): **0 fields move** against the base-only hold.
- `npm run scorecard`: never worse; `DELOAD-HARDER-THAN-PRIOR` −2. `audit:plans`: no regression.
  `measure:fitness`, `cohort:shape`: exit 0. `shallowAgeShape` re-baselined: long-run steps that needed §45's
  absolute allowance 2,701 → 2,586, 2,322 → 2,161, 2,390 → 2,218 (fewer large jumps), nothing else moved.
- **The founder's plan:** 16, 16, 8, 16, 16, 9, **16** (was 13.5), 18.5, 20.5 … unchanged after. Week 7 total 37, unchanged.

**Found on the way, from yesterday's ship:** the base hold had already dropped `volume_shortfall_pct` on **328** plans
(no note text changed; the figure is read only by a plan check). The pre-hold reading restores it. Also from
yesterday, on 40 plans whose held long run reaches the minutes cap, the maintenance note's reason now reads *"the long
run is already at its time cap"*, which is true of the held plan; left as is.

---

### 🏃 Alex Hutchinson (Chair)
The defect is a plan that asks for less in the phase meant to ask for more. Removing it with no week growing is the
cleanest outcome on the table. The three side effects the first prototype carried were each found by measurement and
each closed with a rule that names its reason. Satisfied.

### 📊 Stephen Seiler
§1 counts sessions; this moves kilometres between easy runs and the long run, so the ratio cannot move. Excluding peak
is right: alternation there is structure.

### 🎯 Greg McMillan
This is what I asked for at the re-sitting. The ordering rule for donors is a coach's instinct written down: take from
the run next to the long one.

### 🩹 Rich Willy
No week's load changes, the run never exceeds what the athlete has done, and the 50% share is unchanged. My 45% dissent
stands as recorded at Am. 4; this does not widen it.

### ⚕️ Stacy Sims
No objection from this seat. The hold still never applies to injury history or a fresh return.

## Ruling
**CORRECT.** Three artifacts: §9 Amendment 5 · `LONG_RUN_HOLD_PHASES` · `INV-PLAN-HELD-LONG-RUN-BOUNDED`'s phase arm
reads it.

**Not proven:** nothing ran on a device; new plans only. `verify:parity`'s grid holds nobody, so IDENTICAL there would
say nothing about this change. The 184 residual weeks are bounded by the share cap and are not closed.

**SLT escalation:** none.
