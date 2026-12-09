# Coaching Board — 2026-12-09 · `DELOAD-SECOND-STEP-01` (§2 Amendment 4, §45 Amendment 3)

**Trigger:** hard (`CoachingPrinciples.md`) and soft (`longRunCaps.ts`, `buildPlan.ts`): changes what the engine prescribes.
**Brought by:** the 2026-12-08 ruling (INSUFFICIENT EVIDENCE, *"prototype the deferred §2 producer change and measure,
then sit"*) and the founder's London plan, which has the shape: 43 → 28 (deload) → **37** → 44 (+19%), and
48 → 38 → 44 → 52 → **61** (+17%, silent).

**Proposed change:** two passes, one owner each.
1. **§45 Amendment 3, the cap trims the long run, not the week.** When §45 shortens a long run, the kilometres it
   removes go to that week's easy runs, each up to §9's long ÷ 1.25 ratio and the runner's weekday limit. Never to the
   long run (Willy's binding condition stands) and never above what the week held before the cap.
2. **§2 Amendment 4, the return is delivered as written.** The first loading week after a deload delivers no more
   than the runner's best loading week so far; the second no more than 10% above it; a §47 peak step-back week no
   more than the week before it. Easy runs pay, nearest the long run first (§7), never below the easy floor.

---

## Localised first (the founder's plan, pass by pass)

Placement delivers its curve: week 7 = 44, week 11 = 53. §45's first call cuts them to 36.5 and 44. Week 7 is the
first build week, its long run placed at 21 km by the §24 specificity ramp, 8.5 km above the base pre-deload run, so
the bounceback exemption does not apply. §45 caps it against the deload's 9 km (to 13.5) and the 7.5 km removed is
dropped from the week. The following week then climbs back: +21% (warned), and later +16% (silent). No placement
shortfall here. The easy runs were not cut by the ratio clamp (8 km < 13.5 ÷ 1.25).

## Conflict scan

| § | Touched how |
|---|---|
| §2 (bounceback, 2026-08-06) | Delivered rather than declared: *"may return to the pre-deload volume … growth resumes from there the following week."* The curve already did this; delivery did not |
| §2 Am. 2 (frozen predicate) | Not relaxed. This tightens delivery to the existing rule; the 10% / 20% predicates are unchanged |
| §2 Am. 3 (injury bounceback) | Unchanged; the injury cap still binds inside its own pass. The new pass only ever lowers a week |
| §45 | Long-run cap unchanged. Am. 3 governs only where the removed kilometres go |
| §45 binding (Willy): *"the long run may not grow past §45 to absorb them"* | Honoured: the long run never receives them |
| §9 ratio (long ≥ 1.25 × easy) | The redistribution stops at it |
| §18 / §81 weekday limit | The redistribution stops at it. The first prototype ignored it and the §9 Am. 4 hold then built **23** long runs over 60% of the week once the final weekday pass trimmed the easy runs back; fixed |
| §7 (48 h between the two largest) | Trim order nearest the long run first. Largest-first had added **114** spacing warnings (cohort sample) and **72** (shallow); the tie-break returns them to **0** and **+2** |
| §47 | A peak step-back week may not exceed the week before it. The first prototype broke this on **10** plans (trimmed the week before below the step-back); the step-back week is now capped to its predecessor |
| §3 / §95 / §9 Am. 4–5 | The pass runs before the hold, so a held long run's share bound is judged on the trimmed week (the first placement, after the hold, broke `INV-PLAN-HELD-LONG-RUN-BOUNDED` on **60** plans) |
| §1 | Sessions, not km: cannot move |

## Measured — cohortGrid sample (every 13th, 3,058 plans) and shallowAgeGrid sample (every 3rd, 1,892 plans)

| | baseline | proposed | |
|---|---|---|---|
| `INV-PLAN-DELIVERED-RAMP` warnings | 788 · 635 | **682 · 552** | −13% · −13% |
| week rises > 20% | 1,060 · 796 | **970 · 653** | −8% · −18% |
| weeks > 10% above the runner's best week | 3,215 · 2,648 | **3,134 · 2,509** | |
| total plan km, mean | 419.6 · 388.2 | **419.6 · 388.2** | unchanged: load moves in time, not in amount |
| delivered peak, mean km | 37.26 · 36.17 | 37.22 · 36.11 | −0.04 · −0.06 |
| maintenance plans | 1,701 · 693 | 1,709 · 699 | +8 · +6 |
| errors | 0 · 0 | **0 · 0** | |
| `INV-PLAN-LARGEST-SESSIONS-SPACED` | 438 · 194 | 438 · 196 | 0 · +2 |
| `INV-PLAN-LR-MAX-WEEKLY-PCT` (warn) | 1,745 · 743 | 1,800 · 789 | **+55 · +46**: smaller weeks, same long run |
| `measure:fitness` never-builds (standard · masters) | 9.4% · 14.2% | 9.8% · 14.3% | **+0.4pp · +0.1pp** |
| Marathon personas M1–M5, M1d | — | identical peak long run and net build | |

**The never-builds flips, named:** 17 of 6,912 cohortGrid plans (every 6th) cross the 2% line; **every one already
built ≤ 5.1%**. A plan whose only rise was a post-deload week above its best week was already a maintenance-shaped
plan, and §2 says that rise should not happen. 0 plans moved the other way. An earlier cut measured from the week
immediately before the deload and flipped two plans that built 12–13%, because that week was itself a lighter one;
it now measures from the best loading week.

**Rejected on measurement:** the growth cap on every week (not only the two after a deload): ramp warnings −33% · −50%
but never-builds +0.7pp · +0.9pp, M2/M4/M5 net build 60 → 48, 47 → 40, 94 → 74. A §2 relaxation of the 10% predicate:
not proposed (Am. 2 freeze). Relaxing §9's ratio after a deload: the ratio was not binding in any traced case.

**The founder's plan:** 34 39 26 39 43 28 **42 47** 48 38 **48 53** 61 54 62 50 42 29 17
(was 34 39 26 39 43 28 37 44 48 38 44 52 61 54 62 …). Both returns land on the best week; both second steps ≤ 10%.
⚠️ Week 12 → 13 (53 → 61, +15%) is the third week after the deload and the first peak week; it is outside this item and
is `RAMP-SILENT-BAND-01`'s territory. Stated, not hidden.

---

### 🏃 Alex Hutchinson (Chair)
§2 already says this. The plan the runner gets did not. That is the kind of change I like: no new belief, a delivered
plan that matches the stated one, and total load unchanged. The evidence is engine evidence, not outcome evidence, and
nobody is claiming otherwise. The rejected wide cap is the important negative: it bought a third of the warnings with
real build lost, and the board should not want it.

### 📊 Stephen Seiler
Distribution is session-counted; nothing here moves it. Smoothing the same kilometres across the block is neutral to
intensity.

### 🎯 Greg McMillan
A fuller first week back is what a coach writes. Seven kilometres dropped on the floor after a deload was never a
choice, it was an accident of where §45 ran. And the second week now grows like a second week. The 17 plans that "stop
building" were not building.

### 🩹 Rich Willy
The jump week after a deload is the injury vector in this item, and it is the one that moves. My binding condition on
§45 is honoured: the long run never absorbs the removed load. The +55 / +46 long-run-share warnings are the cost: the
long run stays while the week around it is trimmed. Accept with that declared; the share warnings are warnings because
§52's error line is 60%, and none reached it (0 errors).

### ⚕️ Stacy Sims
No sex-specific concern. A smoother return after a recovery week suits a runner whose recovery is less predictable.

### 💪 Richard Blagrove
No strength interaction. Silent.

---

### ⚡ Recorded disagreements
None on the ruling. Willy wants the long-run-share warnings watched: if a later change lifts any of them to §52's
error line, this pass is the first suspect.

### ⚖️ Ruling
**CORRECT.** Both passes ship as proposed, with the measured costs declared above.

### 📦 Required artifacts
1. Principle — §2 Amendment 4; §45 Amendment 3.
2. Numeric — `DELOAD_RETURN_CAPPED_WEEKS: 2` (`generationConfig.ts`); the growth figure is §2's existing
   `MAX_WEEKLY_VOLUME_INCREASE_PCT`.
3. Invariant — `INV-PLAN-DELOAD-RETURN-RAMP` (warn: a week may be held up by the easy floor), re-derived from the plan
   alone: in the first `DELOAD_RETURN_CAPPED_WEEKS` loading weeks after a deload, delivered ≤ best prior loading week
   (first) / × 1.10 (second), plus one rounding step. §45 Am. 3 is not separately checkable (the removed kilometres leave
   no trace in the plan); its effect is measured above and gated by `cohort:shape`.

### ↗️ SLT escalation
None.

### 🔧 Narrowed after the full suite (same day, no re-sitting)

The board ruled on 4,950 sampled plans. The full suite, the scorecard and a code review then found five things the sample did not. Each narrowing
moves the change toward a rule already in force, so none reopens the ruling; each is recorded in §2 Am. 4.

| gate that went red | measured | narrowing |
|---|---|---|
| `useCaseEnvelope` binge-week objection; then the scorecard's beginner-marathon corpus | 10K 0 → 2.3%, marathon 0.6 → 3.9%; beginner marathon 0 → 9 | the trim stops at §52's one-session share line, judged on the smaller of the rounded stored week and its exact sum (judged on a running sum, it stopped at 42.5 km and the stored 42 read 61%) |
| `deliveredRampTail` (Willy's gate) | injury tail 42 → 56; unactionable share 72% → 81% | no injury runners (§2 Am. 3 and ADR-022 govern that return) |
| `marketingPlanShape` I6 | sub-4 marathon page: longest easy run 11 → 8.5 km | both passes hold `EASY_RUN_MAX_DROP_PCT` (I6's 20%, moved into config) |
| scorecard jump-30 / easy-run-150-min | +3 / +1 | §45 Am. 3 applies to the first week after a deload only |
| code review: pass order | 5 `cohortGrid` tapers short of §6 Am. 2 (sized on a week this pass then trimmed) | runs before the taper re-anchor |
| that reorder's spacing cost | `LARGEST-SESSIONS-SPACED` +9 / +37 | §6 Am. 2's trim breaks ties toward the run nearest the long run (§7; §9 Am. 5's donor rule): taper weeks only, 260 of 3,058 plans, no week total moved |

Re-measured on the final code (same samples): ramp warnings 788 → 668 · 635 → 533; rises over 20% 1,060 → 960 · 796 →
630; total km 419.6 → 419.3 · 388.2 → 387.5; long-run-share warnings +0 · +0 (ruled on +55 · +46); spacing warnings
438 → 294 · 194 → 167 (ruled on +0 · +2); taper-depth 0 · 0; never-builds 9.4 → 9.7% · 14.2 → 14.3% (the same 17
plans); personas M1–M5 unchanged. `verify:parity`: 993 of 6,642 rows changed; the deload passes reach no beginner or
injury runner, the taper tie-break reaches every cohort. `INV-PLAN-DELOAD-RETURN-RAMP` now fires 23 · 11
times as a warning: weeks the floor or the I6 bound held above their limit. The founder's plan: 43 → 28 → 42 → 44 → 48
and 48 → 38 → 48 → 52.

### 🔧 Narrowed after CI's full scorecard (same day, no re-sitting)

The pushed commit (`13a46ed8`) passed every local gate; the full Scorecard v2 had not been run locally and failed in CI.

| line | measured | narrowing |
|---|---|---|
| `LOADING-WEEK-JUMP-30` | +46 (beginner marathon +31, envelope +14, `cohortGrid` +2): 22 → 24 → 26 → 35 where it had been 22 → 30 → 33 → 35 | no trim makes a week-to-week rise steeper than the rise already placed into the window's untrimmed last week, or than §2's 10% |
| `DELOAD-SHALLOW` | +6: the week before a deload trimmed to the deload's level | a week followed by a deload is not trimmed (§3); a §47 step-back still is |
| `QUALITY-SHARE-35` | +7, the same trimmed weeks | +5 of 604 remain (envelope +4, `cohortGrid` +1), declared: a trimmed week's quality session passes 35% of it |

Full scorecard on the final code, against the pre-change baseline: `LOADING-WEEK-JUMP-30` 1,657 → 1,645,
`DELOAD-HARDER-THAN-PRIOR` 1,554 → 1,552, `QUALITY-SHARE-35` 604 → 609, never-builds +20 plans (declared at the sitting);
re-baselined with that reason. Same harness both sides (`7b14a30d` → final):
`INV-PLAN-DELIVERED-RAMP` 788 → 693 · 635 → 535; loading-week rises over 20% 939 → 857 · 735 → 563; spacing 438 → 294 ·
194 → 167; long-run-share and taper-depth +0; never-builds unchanged; founder plan unchanged. The verifier mirrors both
limits but holds the floor to 10%, so `INV-PLAN-DELOAD-RETURN-RAMP` fires 7 · 1 on those samples (weeks where the
producer kept a steeper rise already placed into the anchor). Code review of this narrowing found three defects before
push, all fixed with tests: the first verifier mirror took its slack from the very week it judged and went blind to a
+30% week back; floors were set on windows cut short by the taper, so a capped week anchored a floor and was trimmed
anyway; and the pre-deload exemption overrode a §47 step-back's bound.

**Governance.** No re-sitting: both limits move the ruling back toward §2's 10% and §3's deload cut, which are already
doctrine, and recover lines the ruling never accepted as costs. Exemption basis: a defect fix restoring documented
intent (ADR-017).

