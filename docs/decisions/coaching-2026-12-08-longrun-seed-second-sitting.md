# Coaching Board — 2026-12-08 (second sitting) · `LONGRUN-SEED-01` v7

**Trigger:** soft, qualifies (`weekDistances.ts`, `buildPlan.ts`'s deload long-run pass): it changes what the
engine prescribes. Hard trigger on landing (`CoachingPrinciples.md`, `generationConfig.ts`).
**Brought by the founder:** *"whatever we do it has to be scalable and not have a negative impact on other plan
generation."* That sentence is the acceptance test.

**Proposed change:** in base loading weeks, a runner who already runs a long run well beyond §9's share of their
week keeps it, and the easy runs pay for it exactly, so no week delivers more than it did before.

---

## What changed since the first sitting (same day, ruled INCORRECT as prototyped)

v1–v5 each broke a different measure. v7 was built by localising each regression to its mechanism, not by tuning
a bound. Every condition below exists because a named population regressed without it:

| condition | without it, measured |
|---|---|
| bounds are against the week's **delivered** total (floor-rounded long run, easy runs under §9's 1.25 ratio and above their floors), not its curve target | week 1 rose 35 → 37 km on HM runners whose easy runs §9's ratio had held down; NEVER-BUILDS +264 on a 2,716-plan sample |
| the weekday cap must not already be cutting the easy runs | a 30-minute-cap runner's easy runs could not yield, so every km the long run gained was added to the week; maintenance flips 254 |
| base phase only | a 70 km/week, 3-day marathoner's first build week rose 40 → 51 km as a longer long run lifted §9's ratio cap; EASY-RUN-150-MIN +48 |
| the gap is at least one §45 absolute step (5 km), judged once per plan from declared volume | 15–20 km/week runners gained 1.5–2 km and their first build week jumped >30%; LOADING-WEEK-JUMP-30 +28 |
| only in weeks the plan grows (curve week ≥ declared volume) | plans that deliberately cut a 70 km/week runner to ~50 tipped into "never builds" on a 1 km rounding wobble; masters never-builds +0.1pp |
| in the deload after a held week, the easy runs give back what the deload long-run raise adds, and what they cannot give comes off the raise | deloads 1–3 km shallower; DELOAD-SHALLOW +159 |
| §29 fresh-return runners excluded | added at this sitting (Willy, below) |

## Measured (v7, before the §29 exclusion; the exclusion only removes holds)

- **Scope:** 824 of 39,744 `cohortGrid` plans change (2.1%; HM 224, marathon 600). **Every changed plan held a
  week; 0 plans changed that did not.**
- `audit:plans`: no regression against the committed baseline.
- `measure:fitness`: every bucket identical to baseline; 0 invariant violations; marathon personas M1–M5 unchanged.
- `cohort:shape`: unchanged (maintenance 55.9%, HM 47.1%, marathon 72.9%).
- `npm run scorecard`: **never worse on every line**; 8 lines better: NEVER-BUILDS −3, DELOAD-SHALLOW −9,
  DELOAD-NOT-A-REDUCTION −7, MAX-LONG-RUN-BELOW-DECLARED −8 (each with its corpus sub-line).
- **The founder's plan** (marathon, 30 km/week, longest recent 16 km, 4 days): long run
  **16 16 10.5 16 16 10 15 20**, then unchanged; week totals identical in weeks 1–6, +1 and +2 km in weeks 7–8
  (the progression continues from 16 rather than from 12.5).

## Conflict scan

- **§9 (28–40% of the week; ">35% is a binge").** Direct conflict, narrowed: the held run reaches 47% of a base
  week for the founder and is bounded at 50%. Resolved by amendment, not by reading §9 loosely.
- **§9's recorded structural finding (2026-09-19).** Post-hoc long-run bounds ratchet the trajectory down. This is
  not post-hoc: the hold is decided inside `computeWeekDistances`, the construction seam, and the deload
  give-back is the one post-pass it touches. It is a narrow first step of §9's named remedy, not the remedy; the
  finding stays open for everyone else.
- **§52 (60% backstop).** Unaffected; the hold is bounded below it.
- **§2 Am. 3 / §113 (week 1 from the longest run; session-load arm).** The held run never exceeds the runner's
  longest recent run, so §2 Am. 3's ceiling holds; this adds a floor beside it for this cohort only.
- **§45 (progression cap).** The return after a deload is to the pre-deload long run, which §45 already permits.
- **§3 (deload depth).** Protected by the give-back; measured shallower deloads 0, and 19 fewer overall.
- **§9 Am. 3 (back/plantar 120-minute cap)** and **§12 (injury caps).** No injury history is eligible.
- **§57 (foundation weeks).** Excluded: `n ≥ 1` only.
- **§29 (fresh from layoff).** Not covered by v7 as brought; the seats below require it.
- **§1.** Base weeks carry no quality; session counts unchanged.
- **§4 (long-run repeat ceiling, V4).** ⚠️ **Missed by this scan, found by the invariant after the sitting** (see the re-sitting below).

## Seats

- 🩹 **Willy.** My objection this morning was that doing a thing is not evidence it is good for you, and v1–v5
  changed the load the runner carried. This does not: every week delivers what it delivered before, and the run
  is one the tissue has carried weekly for two months. Cutting it to 10 km and rebuilding to 16 by week 8 is a dip
  the tissue did not need. **Condition:** exclude §29 fresh-return runners, whose "longest recent run" can be a
  memory rather than a load. Injury history stays excluded. **For, with that condition.**
- 🎯 **McMillan.** This is the runner's own week shape: one long run, short runs around it. I said this morning the
  fix was a fuller week; the measurements show the fuller week arrives on its own by week 8, and what was wrong was
  the long run, not the week. **For.**
- 📊 **Seiler.** Base weeks are all easy, so distribution is untouched. 50% in one easy run is the top of what I
  would hand a four-day runner, and the bound is what keeps it from being a target. **No objection.**
- ⚕️ **Sims.** No sex-specific input reaches this, and the weekly load is unchanged, so energy availability and bone
  load are unchanged by construction. Masters buckets are identical. **No objection.**
- 🏃 **Hutchinson (chair).** §9's "binge" claim is about an acute load. A run the athlete does every week is chronic
  load. The case is defensible because it is narrow and every number above is stated. It does not close §9's
  structural finding and nothing here may say it does.

## ⚡ Recorded disagreement

Willy would prefer the 50% bound at 45% until adherence data exists; Seiler and McMillan hold that 45% would
exclude the exact runner the item was filed for (47%). Not settled by corpus measurement; settled by outcome data
when it exists (§2 Am. 2's standard).

## ⚖️ Ruling: **CORRECT WITH AMENDMENT**

v7 ships with: (1) §29 fresh-return runners excluded; (2) foundation weeks excluded (`n ≥ 1`); (3) the held run is
**stamped** on the session so the check can find it without re-deriving the producer, and so a later surface can
say why the long run is what it is (copy is the founder's).

## 📦 Artifacts

1. **Principle:** §9 Amendment 4.
2. **Numeric:** `LONG_RUN_HOLD_MAX_SHARE_PCT = 50`. The gap reuses `LONG_RUN_PROGRESSION_CAP_ABS_KM` and §9's base
   share reuses `LONG_RUN_PCT_OF_WEEKLY_VOLUME.base`; no other new number.
3. **Invariant:** `INV-PLAN-HELD-LONG-RUN-BOUNDED`: a held long run sits in a base loading week of an eligible plan,
   is no longer than the runner's longest recent run, no more than `LONG_RUN_HOLD_MAX_SHARE_PCT` of its week and no
   longer than the plan's build/peak long run; the deload after it does not have the longer long run (as amended at
   the re-sitting below).

**SLT escalation:** none.

---

## Re-sitting, same evening: the build broke the ruling's own premise, and the remedy changed the mechanism

**What the clean build found.** The new invariant fired on 61 corpus plans the moment it existed: §4's repeat
ceiling (V4) raised the third of three identical held runs by 1 km, past the demonstrated run. §4 was **missing from
this sitting's conflict scan**. Measuring the premise directly, held against unheld, then showed the sentence the
ruling rested on (*"every week delivers what it delivered before"*) **had never been measured** and was not true:
what the sitting measured was which plans change and the scorecard lines. Deciding the hold during construction fed
every cross-week pass after it (§45, the deload raise, §4), so untouched weeks moved both ways: a build week 64 → 77
km, the published sub-4 marathon page gained an I3 "peaks before its peak phase" finding, and 8 of 600 plans put
their longest run in base.

**Remedy.** The hold became a **final pass**: kilometres move between sessions of one week, after every other
long-run pass. Two eligibility conditions existed only for the construction-time mechanism and went with it
(*curve week ≥ declared volume*; *weekday cap not already cutting the easy runs*, replaced by: a weekday run over its
budget is not a donor). The deload give-back went too: no deload is touched. Two bounds were added: the plan's
later build/peak long run (base is never the longest phase) and §45's step from the previous week (without it a
held week 2 followed an unheld week 1, 17 → 29 km).

**Measured, held against unheld.** Full `cohortGrid` (41,472 inputs): **3,816 plans hold** (HM 2,064, marathon
1,752); **0 non-held weeks changed, 0 held-week totals changed, 0 refusals changed**, held share at most 50%. Every
corpus behind the scorecard: 0 weeks grew, 0 peaks moved, 0 unheld plans changed. (The sitting's "824 of 39,744" was
the construction-time mechanism, which also excluded weekday-capped and below-declared-volume weeks.)

- 🩹 **Willy.** This is the condition I set, now as a property of the code rather than a sentence. **For.**
- 🎯 **McMillan.** The first build week can be shorter than the held run (the founder's plan: 16, 16, 8, 16, 16, 9,
  then 13.5). That is the plan's own build week, not something the hold did. I would rather it carried on; that is a
  new question for build weeks and not this ruling. **For.**
- 📊 **Seiler**, ⚕️ **Sims.** No change to distribution or load by construction. **No objection.**
- 🏃 **Hutchinson.** The first ruling was made on a premise nobody had measured, and its own invariant found that
  within the hour. **The ruling stands on the corrected mechanism.** Recorded so the next sitting asks for the
  held-versus-unheld comparison before it rules, not after.

**Ruling: CORRECT WITH AMENDMENT, re-affirmed** with the mechanism and bounds above.
