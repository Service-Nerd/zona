# Zonna v2 engine vs Runna: London Marathon 2027, one runner

**Date:** 2026-12-10 · **Mode:** read-only. Dry run via `runEngine` (`lib/plan/engine.ts`), tier `paid`, `planStart` 2026-12-07; nothing persisted. Scripts: `scripts/.tmp/london.mts`, `london2.mts`, `paces.mts`.
**Runner:** Russ, 44, 4:00 target, 4 days (Tue/Thu/Fri/Sun), 35 km/wk, longest 16 km, max HR 183 (observed), RHR 51, 2–5 yr, occasional quality, loves hard sessions, 60-min weekday ceiling.
**Runna side:** the table in the brief. Runna session internals were not visible, so Runna is judged on structure, distance and placement only.

---

## Verdict

On the training itself, Zonna is the better plan for this runner. Its threshold pace is a real threshold pace; Runna's "tempo" (4:50–5:10 from a 51:40 10K) is 10K race pace or faster. Zonna keeps every weekday run inside the 60 minutes he gave, and its peak long run is about 3h05 against Runna's 3h40, which matters with an eccentric quad failure in July. Runna wins on fitting his actual calendar and on volume: it drops to 2 runs in the holiday weeks, uses Farnborough as a long run, and builds to 66 km. Zonna can express neither the holiday weeks nor the races, and it peaks at 54 km, 17% short of its own target, without saying so in Variant A.

## Scorecard

| # | Dimension | Winner | One-line reason |
|---|---|---|---|
| 1 | Volume curve | **Runna** | Peak 66 vs 54 km, total 838 vs 768 km. Zonna's ramps are smoother, but its peak is held 17% under target by the weekday ceiling (`volume_shortfall_pct` 16.9). |
| 2 | Long run | **Zonna** | Peak 28 km ≈ 3h05, under its 210-min marathon cap; Runna's 32 km ≈ 3h40. But Zonna's long-run share is *higher* at peak (50–55% vs 44–48%). |
| 3 | Intensity distribution | Tie | Both are 1 quality session out of 4 runs (75/25 by session, ~85/15 by time). Zonna has no quality in weeks 1–7. |
| 4 | Quality progression | **Zonna** (Runna internals unseen) | Threshold family W8–W15, CV in W16, two MP-finish long runs with a fuelling cue. Runna's one visible session is paced too fast. |
| 5 | Pace anchoring | **Zonna** | Derived from the benchmark with a declared 3% discount; withholds the goal pace when it is 6% beyond measured fitness (A) and uses it when within 3% (B). |
| 6 | Cutbacks and taper | **Runna**, slightly | Runna cuts back every 4th week through W16; Zonna's last cutback is W11, then +26% into W16 (the engine flags this itself). Tapers are comparable. |
| 7 | Real-life handling | **Runna** | Holiday weeks and the tune-up half are in Runna's plan. Zonna has no input for either. |
| 8 | Injury-history fit | Neither | Zonna cannot express a quad/eccentric injury; nearest chips (Knee, Hip) barely change the plan. Its shorter long run helps by accident, not by design. |
| 9 | Explainability | **Zonna** (Runna unverified) | Plan-level notes on goal gap, the W16 ramp and hard-session preference, plus per-session cues. One note missing (A) and one dangling (B). |

---

## Evidence by dimension

### 1. Volume curve

| | Runna | Zonna A |
|---|---|---|
| Total (W1–W19) | 838 km | 768 km |
| Peak week | 66 (W17) | 54 (W16) |
| Weeks >10% over prior week | W4, W5, W9, W13, W17: every one a rebound from a cutback or holiday; vs the pre-cutback week they are +3% to +9% | W4 +36% (post-deload), W8 +21%, W9 +12%, W12 +12%, W13 +11%, **W16 +26%** |
| ACWR proxy (week ÷ prior-4-week mean) >1.3 | W5 1.47, W6 1.54, W7 1.64, all caused by the holiday weeks dragging the chronic mean down | none |

- Zonna's ACWR is only clean because it assumes 4 runs in the holiday weeks. If Russ runs 2 that fortnight, the return spikes as Runna's does.
- **Why Zonna peaks at 54:** the 60-minute weekday ceiling caps every Tue/Thu/Fri run at ≤60 min (max weekday session measured: 60 min). Re-run with the ceiling at 90 min: peak 63 km, `volume_shortfall_pct` 16.9 → 3.1.
- Runna's weekday runs reach 11–14 km, ≈75–95 min at ~6:50/km. If Russ gave Runna the same 60-minute limit, Runna ignores it. Not verified.

### 2. Long run

| | Runna | Zonna A |
|---|---|---|
| Peak | 32 km (W17, 20 days out) | 28 km (W16, 27 days out), last 40% at MP |
| Est. duration at peak | ≈3h40 at 6:50/km | ≈3h05 (engine: 184 min) |
| Share of week, build/peak | 43–48% | 48–55% |
| Time cap | none visible | 210 min marathon cap (`LONG_RUN_CAP_MINUTES`); not binding here |

- The brief's observation holds for Runna (44–48%). **Zonna's share is higher**, because the weekday ceiling shrinks the rest of the week while the long run keeps growing. In W13 it is 27.5 of 50 km (55%).

### 3. Intensity distribution

| | Runna | Zonna A |
|---|---|---|
| Quality sessions | 1 per week, W1–W20 | 0 in W1–W7 (strides from W4); 1 per week W8–W19 including two 5K TTs |
| Share by session | 25% | 0% base, 25% build/peak |

- Zonna delays quality because early onset (§89) requires `recent_quality_training: 'regular'`, and he entered "occasional". It tells him why in `hard_pref_note`. It is defensible doctrine, but for a runner who "loves" hard sessions, Runna's plan is the more engaging one.

### 4. Quality progression

| Zonna weeks | Session |
|---|---|
| W7, W11 | 5K time trial (benchmark checkpoint) |
| W8–W10 | Continuous tempo → Cruise intervals → Progressive tempo |
| W12–W15 | Over-unders → 1600 m repeats → Pyramid → Threshold ladder |
| W16 | CV intervals 6 × 4 min |
| W14, W16 Sun | MP long run, final 40% at 5:53–6:14 (current-fitness MP, since the goal pace is withheld) |
| W17–W19 | Tempo/progressive, shrinking |

- Order is threshold → CV → MP; there is no I-pace VO2 work at all. That is defensible for a marathon.
- Runna alternates tempo and intervals from W1. Internals not visible.
- MP specificity in the final 8 weeks: Zonna has two MP-finish long runs (≈10 and 11 km at MP). Runna's is unknown.

### 5. Pace anchoring

Computed with the engine's own functions (`calcVDOT`, `applyVdotDiscount`, `buildPaceFromVDOT`):

| Benchmark | VDOT raw → trained | Threshold | MP | Easy | Marathon projection |
|---|---|---|---|---|---|
| A: 53:30 | 36.96 → 35.85 (−3%) | 5:34–5:49 | 5:53–6:14 | 6:23–7:37 | 4:15 |
| B: 51:40 | 38.50 → 37.35 (−3%) | 5:23–5:38 | goal 5:41 (gap 2.9%, not withheld) | 6:11–7:22 | 4:06 |
| B undiscounted | 38.50 | 5:15–5:30 | 5:33–5:54 | | 4:01 |

- **Runna's 4:50–5:10 tempo from 51:40 sits 5–25 s/km faster than undiscounted Daniels threshold, and its slow end equals his 10K race pace (5:10/km).** That is a 10K-pace session labelled tempo. Zonna's threshold is 10–15 s/km slower again, because of the 3% conservatism discount.
- **Optimistic goal:** in A, the 4:00 goal is 6% beyond measured fitness. Zonna withholds the goal pace, sets MP from current fitness and tells him so (`difficulty_note`). In B the gap is 2.9%, so it trains at goal pace.
- **The in-app 10K estimate of 49:17 from the 49:00 entered 18 Oct.** It comes from `app/api/race-times/route.ts` (state 1): `applyVdotDiscount(meta.vdot, benchmark, today)`, then `projectRaceTimes` at the 10K fraction 0.922. So it uses the **discounted training anchor**, not raw VDOT 41.
  - At 3% that gives 49:18. The 1 s difference is rounding.
  - Two defects:
    1. **The projector does not round-trip.** Raw VDOT 40.97 projects to **48:07**, not 49:00. The 3% discount happens to nearly cancel that error.
    2. **The estimate gets slower with no new data.** The staleness ramp adds 1% per 4-week block, so it is 49:43 today (4%) and about 50:08 from mid-January (5%). The route's own comment describes the same problem for the old baseline point; the hero figure still has it.

### 6. Cutbacks and taper

| | Runna | Zonna A |
|---|---|---|
| Cutbacks | W3–4 (holiday), W8 −32%, W12 −33%, W16 −33% | W3 −26%, W7 −20% (+TT), W11 −9% (+TT); W15 −10% dip; none W12–W16 |
| Taper | W18 −23%, W19 −42%, race week | W17 −19%, W18 −35%, W19 −52%, race week |
| Last long run ≥28 km | 20 days out | 27 days out |

- Runna's cutbacks are deeper and run all the way to peak. Zonna's W16 jump (+26%) is the largest load step in either plan. Zonna says so in `load_residual_note`, but it does not fix it.

### 7. Real-life handling

| Constraint | Runna | Zonna |
|---|---|---|
| Fixed days Tue/Thu/Fri/Sun | yes | yes (`days_cannot_train`) |
| Holiday weeks (w/c 21 and 28 Dec, ≤2 runs) | 12 and 18 km, 2 runs each | **not expressible.** It prescribes 4 runs, 28 and 38 km |
| Farnborough Half, Sun 7 Feb (W9) | 21.1 km long run that day | **not expressible.** A 21.5 km Zone 2 long run lands on it by coincidence |
| Fleet Half, Sun 14 Mar (W14) | clashes with a 28 km long run | **not expressible.** Clashes with a 24 km MP long run |
| Thu quality → Fri easy back to back | yes | yes, forced by the fixed days |

### 8. Injury-history fit

- The wizard's chips are `Achilles, Knee, Back, Hip, Shin splints, Plantar fasciitis` (`lib/plan/wizardOptions.ts`). There is no quad, eccentric-load or downhill option.
- Proxies measured: **Knee** changes W3 from 28 to 31 km and sets `compressed: true`; otherwise the plan is the same. **Hip** changes nothing.
- No downhill or terrain cue, and no eccentric-strength cue. The run plan has no strength block.
- The one protective feature is the shorter peak long run, and that comes from progression and the time cap, not from his injury.

### 9. Explainability

What Zonna tells him in Variant A:
- the goal is 6% ahead of fitness, so paces are set to now;
- the W16 rise is about 26%, and what to do if the week goes badly;
- why "you love hard sessions" did not buy early intensity;
- per-session cues, e.g. *"Rep three is the test"*, *"Final 40% at MP: 5:53–6:14"*, fuelling practice on long runs.

Defects found:
1. **A: silent volume shortfall.** `volume_shortfall_pct` is 16.9, but no note tells him the 60-minute weekday ceiling costs about 9 km of peak week.
2. **B: dangling reference.** The note reads *"The shortfall note says which part"*, and the plan carries no shortfall note.
3. **MP long-run header contradicts the body.** The card top shows the easy band (6:23–7:37, <143 bpm) while 40% of the run is at MP.
4. **Threshold HR bands differ on the same pace band.** Continuous tempo shows 158–165, progressive tempo 143–157, over-unders 158–171. This is the known ADR-026 problem.

---

## Zonna strengths (current production behaviour, verified on this run)

- Threshold, CV, MP and easy paces all derive from the runner's benchmark, with a declared conservatism discount.
- When the goal is more than about 3% beyond measured fitness, Zonna withholds the goal pace and says so in plain language.
- Every weekday session stays inside the stated weekday ceiling: 60 min max, measured across all 19 weeks.
- Marathon long runs are capped at 210 min. This plan's peak was 184 min.
- Two built-in 5K time trials (W7, W11) offer to rebuild the paces.
- MP-finish long runs carry a fuelling-practice cue.
- The engine flags its own load-rule breach (W16) instead of hiding it.

## Zonna gaps, ranked by runner impact

| # | Gap | Evidence | Proposed fix | Effort | Coaching logic? |
|---|---|---|---|---|---|
| 1 | No reduced-availability weeks | Holiday fortnight gets 4 runs, 28 + 38 km, when he can do 2. He either ignores the plan or adapt reacts after the fact | Per-week availability override (dates × max runs) in the wizard and in `GeneratorInput`; the engine builds those weeks to fit and protects the long run | L | **Y**: Coaching Board on how a constrained week is built, Design Board on the input |
| 2 | No tune-up races | Farnborough lands on a Z2 21.5 km long run by luck; Fleet clashes with a 24 km MP long run; no mini-taper or recovery around either | `tune_up_races[]` input; place the race, shape the 2–3 days before and the recovery after, and count it as the MP or long-run stimulus that week | L | **Y** |
| 3 | Volume shortfall is silent (A) and dangling (B) | `volume_shortfall_pct` 16.9 with no note; B's note points at a shortfall note that does not exist | Emit the shortfall note whenever the shortfall is above threshold and name the binding input ("60-min weekdays cost ~9 km at peak"); fix B's reference | S | N: defect restoring intent |
| 4 | Injury list cannot express his injury | No quad/eccentric/downhill chip; Knee/Hip proxies barely change the plan | Add a quad/eccentric option that caps long-run duration, adds downhill guidance, and cues eccentric quad strength | M | **Y** |
| 5 | Last cutback is W11, then +26% into W16 | Engine's own `load_residual_note`; Runna cuts back through W16 | Re-check deload placement for marathon plans at 4 days with a weekday ceiling, so a step-back sits before the peak jump | M | **Y** |
| 6 | Race-time estimate drifts and does not round-trip | 49:00 → 49:17 shown, 49:43 today, about 50:08 from mid-January with no new run; raw VDOT projects 48:07 | Project from a round-trip-consistent inverse of `calcVDOT`; show the discount as a caveat, not as a slower prediction | S–M | Y (§10 owns the discount) |
| 7 | MP long-run card shows the easy band and <143 bpm | W14/W16 header vs "Final 40% at MP" | Header shows both bands, or the MP band, for an MP-finish run | S | N: display |
| 8 | No quality for 7 weeks for a runner who loves hard sessions | W1–W7 easy only; §89 gate needs `regular` | Leave as is, or let "love" plus "occasional" open a light threshold session from W4. Board call | M | **Y** |

## Marketing-safe claims (proven by this analysis)

- "Zonna sets your tempo pace from your own benchmark, not from your goal."
- "If your goal is ahead of your fitness, Zonna tells you, and trains you at the pace you can run now."
- "Zonna keeps your weekday runs inside the time you said you have."
- "Marathon long runs are capped at three and a half hours."

**Not proven, do not use:**
- Zonna is better than Runna overall.
- Zonna prevents injury, or is safer for injured runners.
- Zonna adapts to holidays or tune-up races. It does not.
- Anything comparing explainability with Runna, since Runna's internals were not seen.

> Any outcome or physiology claim on a marketing surface goes to the Coaching Board first (W-03).

---

## Full Zonna plan, Variant A (10K 53:30)

Paces:
- Easy 6:23–7:37, HR <143
- Threshold 5:34–5:49, HR 158–165
- CV 5:21–5:34
- MP (current fitness) 5:53–6:14

`+s` = strides (4×20s).

| Wk | w/c | Tue easy | Thu session | Thu km | Fri easy | Sun long | Week km |
|---|---|---|---|---|---|---|---|
| 1 | 07 Dec | 6.5 | Easy | 7 | 7 | 16 | 37 |
| 2 | 14 Dec | 7 | Easy | 7.5 | 7 | 16 | 38 |
| 3 | 21 Dec | 6.5 | Easy (deload) | 6.5 | 6.5 | 8.5 | 28 |
| 4 | 28 Dec | 7 +s | Easy | 7.5 | 7 | 16 | 38 |
| 5 | 04 Jan | 7.5 +s | Easy | 8 | 7.5 | 16 | 39 |
| 6 | 11 Jan | 8 +s | Easy | 8.5 | 8 | 16 | 41 |
| 7 | 18 Jan | 8 | 5K time trial (deload) | 5 | 8 | 11.5 | 33 |
| 8 | 25 Jan | 8.5 +s | Continuous tempo | 6 | 8.5 | 16.5 | 40 |
| 9 | 01 Feb | 8 +s | Cruise intervals | 7 | 8 | 21.5 | 45 |
| 10 | 08 Feb | 8.5 +s | Progressive tempo | 7 | 8.5 | 19.5 | 44 |
| 11 | 15 Feb | 8.5 | 5K time trial (deload) | 5 | 8.5 | 17.5 | 40 |
| 12 | 22 Feb | 7.5 +s | Over-unders | 7 | 7.5 | 22.5 | 45 |
| 13 | 01 Mar | 7.5 +s | 1600 m repeats | 6.5 | 8 | 27.5 | 50 |
| 14 | 08 Mar | 8.5 +s | Pyramid | 7 | 8.5 | 24 (MP finish) | 48 |
| 15 | 15 Mar | 6 +s | Threshold ladder | 8 | 6 | 23 | 43 |
| 16 | 22 Mar | 8.5 +s | CV intervals | 9 | 8.5 | 28 (MP finish) | 54 |
| 17 | 29 Mar | 8.5 +s | Progressive tempo | 6 | 8.5 | 21 | 44 |
| 18 | 05 Apr | 4.5 +s | Continuous tempo | 5.5 | 8.5 | 16 | 35 |
| 19 | 12 Apr | 4 +s | Progressive tempo | 6 | 4 | 11.5 | 26 |
| 20 | 19 Apr | 8.5 | – | – | 5 shakeout | RACE Sat 42.2 | 14 + race |

Variant B (51:40) has the same structure within ±2 km a week (peak 53 km). Paces are 10–12 s/km faster, and MP work runs at the 5:41 goal pace because the gap is 2.9%.

## What this does not prove

- One runner, one engine run per variant. Nothing here generalises to the cohort.
- Runna's session internals, adaptation behaviour and explainability were not observed.
- Whether Russ gave Runna the same 60-minute weekday ceiling is unknown. If he did not, the volume comparison is not like for like.
