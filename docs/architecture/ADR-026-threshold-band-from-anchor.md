# ADR-026 — Threshold is prescribed from its own pace anchor (✅ BUILT 2026-11-17, forward-only)

> **Status: BUILT, in three releases, every condition discharged.**
> **B1** `ANCHOR-BAND-OWNER-01` — the Daniels fractions get one owner; the band is built, gated and NOT wired.
> **B2** `ZONE-STRING-CLASSIFIER-01` — the prescription guards stop classifying by the display string.
> **B3** `ANCHOR-BAND-FLIP-01` — the band is wired, the invariants amended, the Zone 4 copy added.
> **Follow-up 2026-12-16** `THRESHOLD-BAND-UNBENCHMARKED-01` + `ANCHOR-BAND-ORDERING-PAIR-01` — a runner with no benchmark is banded at
> the VDOT their level table implies (§84 Am. 3), and the ordering check sorts by row, not zone text (§83 Am. 2). §6b.2's
> residual now applies only to plans with no resting or max HR (no HR reserve).
>
> 📐 **Measured on 5,678 cohort plans / 34,520 quality sessions carrying a band: 11,969 (34.7%) take a new zone and
> HR.** `Zone 4` ×9,384 · `Zone 4–5` ×1,681 · `Zone 5` ×904. 🎯 **McMillan's condition, reported separately:
> interval arm 904 of 2,294 (39.4%), threshold arm 11,065 of 32,226 (34.3%).** Zero ERROR violations across the
> corpus, including the new `INV-PLAN-HR-MATCHES-PACE`, which is satisfied by construction exactly as R4 predicted.
>
> 🔻 **FORWARD-ONLY, and the migration notice is NOT built.** `plan.meta.hr_band_source` keeps the change off
> existing plans, including through an unrelated HR correction — so nothing is silent, and those plans keep an
> incoherent band. **The notice will not ship: founder decision 2026-12-07** (`ANCHOR-BAND-MIGRATION-NOTICE-01`, re-measured
> at 5 active plans / 35 upcoming sessions). Those plans keep their band until they are regenerated.
>
> ⚠️ **Two consequences this document did not predict, both measured while building it:** the interval band's LABEL
> moves from `Zone 4–5` to `Zone 5` for a runner with a VDOT (§4's before/after table does not show it, and `Z5`'s
> education copy had to be rewritten with it); and `INV-PLAN-PACE-ZONE-COHERENT` **never fires**, so condition 3 is
> discharged by SCOPE rather than by the amendment it demanded — goal-paced work keeps the zone table because its
> pace is not a fraction of VDOT.
>
> ⚠️ **And `INV-PLAN-DISPLAY-ZONE-MATCHES-WORK` needed a different amendment from the one §9 names.** "Equals →
> overlaps" was built first as CONTAINMENT and the existing falsification arm caught it: 145–158 bpm is contained in
> `Zone 3–4`'s 145–172, so containment passed the very card §84 Amendment 1 was written for. The rule that works is
> Amendment 1's own — **the label names exactly the zones the target overlaps** — and it needed one shared overlap
> predicate, because an inclusive test reported Zone 3's own band as "Zone 2–4" (every zone boundary is shared).

**Status:** PROPOSED 2026-11-16. **Coaching Board: CORRECT WITH AMENDMENT (three conditions).** SLT: BUILD, FREE.
**Design Board: SHIP WITH AMENDMENT.** **Founder approved the direction 2026-11-16** ("one derived band, not five").
**Not built.** Condition 1 (the threshold/interval overlap) and the beginner exclusion are unresolved, and R1 below is
sequenced first.
**Item:** `THRESHOLD-BAND-ANCHOR-01`. **Report:** the 2026-11-16 intensity-model analysis.

## 1. The finding that shapes everything

The engine derives **pace** from Daniels fractions of VO2max and **heart rate** from Karvonen fractions of HR reserve,
and **never converts between the two scales**. For threshold work the two answers do not describe the same effort.

Measured from the code and from production (read-only, `wkppmpsvqkaxbekdgzdm`):

- 🔴 **`computeZones` can express exactly FOUR HR bands** — `easyHR`, `shakeoutHR`, `qualityHR`, `intervalsHR`
  (`lib/plan/zones.ts`). `hrBandFor` can return four values. **The entire threshold and tempo complex — nine
  catalogue rows — maps to one of them**, `qualityHR` = Z3 low–Z3 top = 70–80% HRR.
- 📐 **169 threshold-category sessions across 23 live plans; 164 carry `Zone 3`.**
- 📐 **Across 28 plans / 231 quality sessions the product shows a mean of 5.36 session names, 2.36 distinct paces
  and 1.18 distinct HR bands** (maximum 2, on every plan). The names and paces differentiate; the heart rate does not.
- 🔑 **The threshold floor IS the easy ceiling, by construction and on every persona.** `qualityHR` is
  `z3Low–z3Top` and `easyHR` is `< z2Top`; `z2Top` and `z3Low` are the same number. **A hard session's prescription
  begins exactly where easy running ends.**
- ⚠️ **A second, independent reach failure:** the catalogue already declares `tempo_over_under` and `cv_intervals`
  as `['Z3','Z4']`. All 19 live sessions carry `Zone 3`, because no band spans Z3–Z4 and `qualityZone` is the
  literal string `'Zone 3'`. **The catalogue's own Z4 declaration is unreachable for those rows.**

### The evidence

29 real runs (8 runners) whose average pace falls inside the prescribed threshold band. Of the **26** where the
Z3/Z4–5 split genuinely occurred:

| | |
|---|---|
| Time in **Zone 4–5** | **51%** |
| Time in Zone 3 | 26% |
| Runs spending > 1/3 above the ceiling | **19 of 26** |
| Mean peak HR above the prescribed ceiling | **13 bpm** |

The instrument is the engine's own: `bucketHRHistogram` buckets `pctZ4_5` as `hr > z3Boundary`, and `z3Boundary`
is the top of Z3 — **the very ceiling the session prescribes**.

⚠️ **The first measurement said the opposite.** Whole-activity average HR for those runs was 159 bpm / 75% HRR,
*inside* the band. It is diluted by warm-up, cool-down and recoveries. **Time-in-zone is the instrument; an average
over a session with a warm-up is not a measurement of the work.**

## 2. This was already ruled, and the ruling named what was missing

`CoachingPrinciples.md §84 Amendment 1` (Coaching Board, 2026-09-04) identified this and declined to act:

> *Hutchinson and Seiler both hold that neither current number is right for the work: `qualityHR`'s floor equals the
> Zone 2 ceiling … a 27-beat span is "a weather forecast, not a target" (Seiler). Narrowing that band is a real
> prescription change and **needs observed HR data for this cohort, which Zonna does not hold.** Its own ruling, not
> this one.*

**Both objections are now confirmed by measurement** (the floor equals the ceiling on all three personas; the live
band is 13–14 bpm wide), and the named settling artefact partially exists: **437 activities with HR, 373 with a full
bpm histogram, 24 users, 2026-04-24 → 2026-11-15.** This ADR discharges that ruling. It does not claim a controlled
measurement — see §6.

## 3. Options

| | Option | Verdict |
|---|---|---|
| A | **A zone per session type**, each with its own %HRR range and pace band (the original brief) | 🔴 **REJECTED on measurement.** Deriving every band from its Daniels fraction maps easy to **55–72% HRR**, crossing the Z2 ceiling and **raising the easy ceiling into the grey zone §1 exists to prevent — a §12 breach**. It also sends intervals to 95–100% HRR (178–185 bpm for a VDOT-41 runner), which is not an achievable average for 1 km reps |
| B | **Threshold at 85–88% HRR** (the brief's figure) | 🔴 **REJECTED.** ~3 points hot. The engine's own T fraction implies **81–87%**; 85–88% is nearer 10K effort |
| C | **Give "tempo" a slower band of its own** | 🔴 **REJECTED.** No support in the catalogue: `tempo_continuous` anchors to `T`, and a Daniels tempo run *is* T-pace. It differs from cruise intervals in structure, not intensity |
| D | **Change the zone table** | 🔴 **REJECTED.** Measured coherent (Karvonen Z3 = 79.3–86.2% of max against the declared 80–87%, mean gap 3.1 bpm), and moving `z3Boundary` would silently invalidate every stored `hr_pct_z*` — including the evidence base above |
| E | **One threshold band, derived from the pace anchor the session already uses** | ✅ **ACCEPTED.** One derivation instead of two, so the two prescriptions cannot disagree |

## 4. The decision

**R1 — One derivation, not two.** A threshold session's HR band is computed **from the pace anchor it already uses**
(`T`, 0.83–0.88 of VO2max) through the %HRR ≈ %VO2R identity, rather than from a zone constant chosen independently.

**R2 — The label follows the band.** The zone string is read off `GENERATION_CONFIG.ZONES` from the resulting band,
naming every zone it overlaps. This extends **§84 Amendment 1's own rule** — *"the zone string is DERIVED from the HR
target, not authored beside it"* — one step further back. It yields `Zone 4` for a trained runner and `Zone 3–4` for
a beginner, which is correct: the same T-pace session is a different fraction of two different runners' reserves, and
**a single hardcoded `'Zone 3'` cannot express that.**

**R3 — Scope is the threshold band only.** Easy, shakeout and interval bands unchanged. CV pace unchanged.

**R4 — A coherence invariant.** `INV-PLAN-HR-MATCHES-PACE`: for any session carrying both a `pace_target` and a range
`hr_target`, the band implied by the pace anchor and the prescribed HR band must overlap by at least a declared
tolerance, or generation fails at `error`. For threshold this is satisfied by construction after R1; **its job is the
next band that drifts.**

### Before and after

| Persona | Threshold pace | Now | Proposed |
|---|---|---|---|
| max 185, rest 48, VDOT 41.0 | 5:07–5:22 /km | Zone 3, 144–158 bpm (14 bpm wide, floor = easy ceiling) | **Zone 4, 160–167 bpm** (7 bpm) |
| max 190, rest 50, VDOT 44.6 | 4:47–5:01 /km | Zone 3, 148–162 bpm (14 bpm, floor = easy ceiling) | **Zone 4, 164–172 bpm** (8 bpm) |
| max 191, rest 60, VDOT 20.2 | 8:53–9:17 /km | Zone 3, 152–165 bpm (13 bpm, floor = easy ceiling) | **Zone 3–4, 164–172 bpm** (8 bpm) |

Computed by calling the real producers (`computeZones`, `buildPaceFromVDOT`, `calcVDOT`), not by hand. **No pace
moves.** Seiler's "27-beat span" objection is discharged (14 → 7 bpm) and Hutchinson's floor objection is discharged
(+12 to +16 bpm clear of the easy ceiling).

## 5. ✅ The overlap, RESOLVED by the second sitting (2026-11-16)

🔑 **The ladder is already closed by the fractions the engine owns.** E 0.59–0.74 · **T 0.83–0.88** · **CV 0.88–0.92** ·
**I 0.95–1.00**: every boundary from T upward is a **shared fraction**, so anchoring each band — the same move R1
makes for threshold, one rung further — makes an overlap impossible *by construction* rather than by a chosen number.

| persona | interval floor TODAY | ruled new floor (CV ceiling) |
|---|---|---|
| max 185, rest 48, VDOT 41.0 | 158 | **173** |
| max 190, rest 50, VDOT 44.6 | 162 | **178** |
| max 191, rest 60, VDOT 20.2 | 165 | **178** |
| max 190, rest 65, VDOT 16.2 | 165 | **177** |

🔴 **The overlap was understated when this ADR was written, and the error is mine.** §5 as filed compared the threshold
**floor** (160) to the interval floor (158), which reads as 2 bpm. The right comparison is the threshold **ceiling**
(167): the overlap is **9 bpm at VDOT 41 — 9 · 10 · 7 · 6 across the four personas — which EXCEEDS the 7-bpm
width of the proposed threshold band itself.** The whole band sits inside today's interval band, with room to spare.

🔴 **And R1 as drafted creates a second incoherence, in the opposite direction.** `cv_intervals` and `tempo_over_under`
are `category: 'threshold'`, so `hrBandFor` returns `'quality'` and **19 live sessions** would take the **T**-anchored
band while prescribing **CV** pace — and **R4's own `INV-PLAN-HR-MATCHES-PACE` would fire on them**, which is
condition 3 repeating. **R3 is therefore narrowed: "the threshold band only" becomes "easy and shakeout are
excluded", and R1 governs — the band follows the session's own anchor.**

⚠️ **Easy is the ladder's boundary and that is a ruling, not an omission.** E's own fraction gives **55–72% HRR**, and
71.6% breaches §12's 70% Z2 ceiling — the same measurement that made the board reject the brief's own proposal (§3,
option A). **Anchored from T upward; easy and shakeout keep the zone table.**

📊 **Seiler's steady-state-vs-ramp doctrine is granted, as the justification for the widths rather than a substitute
for closing the overlap:** threshold is 7–8 bpm because HR plateaus at a steady state; an interval band is 12–18 bpm
because HR climbs through each rep. The engine treats them identically today, and that is the accident.

⚠️ **Raising the interval floor is itself a prescription change** (158–185 → 173–185) and must ship in the **same
release** as the threshold band, or the overlap exists between them. 🎯 **McMillan's recorded condition:** the interval
arm reports its own `measure:fitness` and `cohort:shape` figures, separately, before the release ships.

🔑 **Declared, and to be measured before shipping: 144–160 bpm becomes prescribed by nothing.** The grey zone §1 exists
to prevent becomes literally unprescribable, which is the right outcome — and `progressive_tempo`'s middle third must
keep its deliberate `Z2-Z3` transition target.

## 5b. The original filing, kept because its numbers are what the ruling corrects

**The proposed threshold floor (160 bpm for a VDOT-41 runner) is above the current interval floor (158 bpm)**, because
`intervalsHR` is `z4Low–max` and `z4Low` is the same number as `z3Top`. **Threshold would sit inside intervals.**

Today the two bands are contiguous and tidy — threshold ends at 158, intervals begin at 158 — and that tidiness is the
artefact of both being wrong in the same direction. Fixing threshold exposes that the interval floor is the same number.

📊 **Seiler, blocking:** *"do not ship a threshold band that overlaps the interval band … If the answer is that
threshold is a steady state and an interval band is a ramp — and I think it is — write that down as doctrine. Two
bands of different kinds is a real distinction; two bands that overlap by accident is a bug waiting to be found by a
runner."*

Two options, a coaching judgement and **not decided here**:

1. **Raise the interval floor** toward the CV/I region, keeping a strict ladder.
2. **Ratify steady-state-vs-ramp as doctrine** — threshold is a narrow band where HR plateaus; an interval band is a
   wide one because HR climbs through each rep. The engine currently treats them identically.

## 6. What this does not prove

- 🔴 **CORRECTED 2026-11-16, same day, before any build: my claim that "a completion never joins to its activity"
  was FALSE.** `strava_activity_id` is null on all 161 completions **because HealthKit is the SOR (ADR-011) and the
  join is `apple_health_uuid`** — and **16 of 161 are device-linked, all 16 of which join an activity successfully.**
  I measured the wrong column and filed a defect that does not exist (`COMPLETION-ACTIVITY-JOIN-01`, closed).
- **What is actually true, and it is worse for the evidence.** 80 completions carry an `avg_hr`, but **only 8 are
  device-backed; 72 were typed by hand** on the manual path. Of completed **Zone-3 quality** sessions there are
  **9, of which 5 carry an HR and exactly 1 is device-backed** — and that one is a `progressive_tempo`, which
  declares `['Z2','Z3']` and ramps by design, so **its whole-session average is sub-threshold on purpose and cannot
  test the T band at all.** Direct device-backed evidence for this question is therefore **n = 0 usable.**
- **The 29-run sample is whole activities selected by *average pace*, not confirmed threshold sessions.** It remains
  the best available telemetry and it is indirect.
- ⚠️ **And the direct observations point the other way.** The five completed Zone-3 sessions with any HR average
  **17–33 bpm BELOW** the prescribed ceiling at RPE 4–7. That is not a contradiction — the 29 are runs where the
  runner *did* hit the prescribed pace, the 5 are prescribed sessions where mostly they did not — but it means
  **the observed behaviour is runners undershooting both numbers**, which is a different problem from the one this
  ADR fixes and may matter more.
- **No number here is a measured threshold HR.** 81–87% HRR is the engine's own T fraction converted through the
  %HRR ≈ %VO2R identity (ACSM / Swain & Leutholtz). ⚕️ **Sims:** the chain is male-derived end to end — Daniels'
  VDOT tables and the conversion cohorts — and *"the ADR should say so rather than presenting the conversion as
  neutral arithmetic."* It is a coherent re-expression of the pace prescription, not a physiological measurement of
  these runners.
- 🩹 **Willy's denominator is unmeasured:** *"this change makes the session harder only for the runners who were
  obeying the heart rate."* A pace-follower is already running at the pace and already spending half the session
  above the old ceiling. An HR-follower has been training at 151 mid-band and will be asked for 163. **How many
  follow HR rather than pace is unknown**, and it is unknowable until the completion join lands.
- **Nothing has run on a device.** ✋ Silvanto: `Zone 3–4` is four characters longer than `Zone 3` in a Today eyebrow
  that is tight at 375pt, and nobody has measured it.

## 6b. 🔴 Three things this ADR got wrong about itself, measured 2026-11-17 while building it

**1. Willy's condition is answerable, and §7 is wrong that it is not.** §7 says *"no code change creates
more of those — only usage does"*, which is true of the SAMPLE SIZE and false of the INSTRUMENT. §6 looked
for an **activity-id** join. The answerable join is a **calendar date**: `meta.plan_start` and `week.date`
are both stored and `getSessionsForDate` is ADR-016's canonical resolver. 📐 **7 runs have ever landed on a
prescribed-threshold day; 2 of them honoured the HR band and missed the pace.** Willy's cohort is **2 of 7**,
not unknown. ⚠️ Bounded: only **29 of 274** working runs of these runners fall inside the current plan's
window at all. 🔴 **And the 29-run sample in §1 cannot contain an HR-follower by construction** — it selects
on pace falling INSIDE the band, and an HR-follower runs slower than it. The 13-bpm overshoot measures
pace-followers only. Evidence: `scripts/board-evidence-hr-follower.ts`.

**2. The precondition §4 never states: 56 of 159 live threshold sessions (35.2%) cannot take the new band.**
%HRR ≈ %VO2R needs an HR RESERVE and the anchor is a fraction of VO2max. **14 of 43 live plans carry no
resting HR, 2 no max HR, 22 no VDOT; only 14 carry all three.** §4's three worked personas all carry all
three, which is how it went unstated. ⚠️ **Not a plumbing defect — checked: 0 of 16** plans missing a resting
HR have one in `health_daily_samples`. Those sessions keep the zone-table band, so the
floor-equals-easy-ceiling incoherence **survives for 35.2% of them**, declared rather than hidden.

**3. §9 names two invariants to amend. Four classifiers flip, because R2 makes `session.zone`
runner-dependent.** Measured by wiring the band and generating 1,074 cohort plans: **1,910 of 6,516 quality
sessions (29.3%) take a new label** (`Zone 4` 1,741, `Zone 5` 169 — ⚠️ **the interval band moving into Z5 is
a label change §4 does not mention**). Besides `INV-PLAN-DISPLAY-ZONE-MATCHES-WORK` and
`INV-PLAN-PACE-ZONE-COHERENT`, these branch on the zone STRING with no structural fallback:
`INV-PLAN-LABEL-MATCHES-PACE`, `INV-PLAN-PACE-INVERSION`, `INV-PLAN-VO2MAX-MAIN-SET-CAP`, and `physBucket`
in §53's label-variety path — the last being prescription-visible. The VO2max dose cap fired in the probe,
applying a 12–18 min VO2max bound to a 24-minute **CV threshold** session. 🔑 **INV-CLASS exactly**:
*classify by a structural signal the producer stamps, never by a display string another layer can rewrite.*
The signal is already stamped (`catalogue_id`, ADR-018).

### Consequence: the release is three, not one

| | | |
|---|---|---|
| **B1** | the mechanism at **zero prescription delta** | ✅ **SHIPPED 2026-11-17** (`ANCHOR-BAND-OWNER-01`) |
| **B2** | re-key the four label-based classifiers to `catalogue_id` | 🔲 `ZONE-STRING-CLASSIFIER-01` |
| **B3** | flip the band on: R1/R2, the invariant amendments, `ZONE_COPY['Z4']`, the prompted migration | 🔲 `ANCHOR-BAND-FLIP-01` |

Shipping R1 without R2 reintroduces §84 Amendment 1's defect; shipping R2 over four label-based classifiers
ships a prescription guard that reads a label. **Neither half is a release.**

## 7. Conditions on shipping (Coaching Board, binding)

1. ✅ **CLEARED 2026-11-16 (second sitting) — the threshold/interval overlap is resolved** by anchoring every band
   from T upward, so T · CV · I share their boundaries. See §5.
2. ✅ **CLEARED — and the condition was built on a false premise of mine.** Measured on the level the catalogue gate
   actually reads (`fitness_intensity_level ?? fitness_level`, which `INV-PLAN-CATALOGUE-ELIGIBLE` uses): **4 of 16
   beginner plans carry threshold work, every one `time_target`, and the only rows reached are `tempo_continuous` and
   `progressive_tempo` — exactly the two §110b rung 4 grants and §110 Am. 2 conditions on a time target. Zero
   violations.** The VDOT-16.2 runner is a **structural** beginner whose **intensity** level is `intermediate`, by
   their own declaration. **There was nothing to exclude beginners from**, and the grant survives the band change: no
   row and no pace moves, only the HR expression of the same T-pace. ⚠️ Sims' fuelling arm carries forward; the
   surviving half of the condition is filed as `INTENSITY-DECLARATION-FLOOR-01`. ⚠️ **§24b was also the wrong venue** —
   it governs long-run segment sizing; the beginner intensity question lives in **§110 Am. 2 / §110b**.
3. 🔴 **`INV-PLAN-PACE-ZONE-COHERENT` amended in the same commit.** It asserts
   `intervalEffort ? 'interval zone (Z4–5)' : 'threshold zone (Z3)'`. **If threshold becomes Zone 4 it starts firing
   on correct plans** and the release goes red.

4. ✅ **CLEARED 2026-11-17 — and the measurement reversed its direction.** This condition was re-opened on the
grounds that *"there is no join to fix"*. **There was: a calendar date, not an activity id** — see §6b.1.
Willy's cohort is **2 of 7** threshold attempts, and the one visible case ran 6.0 km at **7:39 /km with HR 149**
against a prescription of 5:07–5:22 /km and 144–158 bpm: they honoured the heart rate and ran **2:17 /km slower
than prescribed.** The band was not shielding them from a hard session; it was certifying an easy one as their
tempo. 🩹 Willy accepts the discharge and keeps the residual — two observations is not a cohort, and the prompted
migration is the mitigation rather than a courtesy. ⚠️ The sample size remains what §6 says it is, and no code
change raises it.

🔑 **Which leaves the coherence argument, and it needs no cohort data at all:**
`z2Top` **IS** `z3Low`, so **the threshold floor is the easy ceiling by construction**; and pace comes from
%VO2max while HR comes from %HRR with **no conversion anywhere in the engine**. Both are provable from the code on
any machine, for every runner, today. **That is the ground this ADR should stand on** — the telemetry is
corroboration, not the case.

## 8. Migration — and ADR-012 does not cover this

**43 live plans, 23 carrying threshold sessions, 164 sessions whose `zone` and `hr_target` would change.**

The tool exists: `applyHrToPlan` is already the single owner of *"this runner's HR changed, bring their plan with
it"*, is pure, writes both strings together, and touches nothing structural — so `week_n`/`day` keys survive and
completions, run links and overrides stay aligned.

🔴 **But ADR-012's magnitude test has no term for intensity.** Its structural triggers are day-of-week moves,
session-type swaps, >15% trims and >15% week-volume changes; anything below them **auto-applies silently**. A band
moving +16 bpm moves no day, swaps no session and changes no volume, so **ADR-012 as written would apply this change
silently** — which is exactly the class of surprise it exists to prevent. Filed as an ADR-012 amendment.

**Migration, per ADR-014's nearer precedent** (a time-trial result rewrites forward paces only when prompted and
confirmed, never silently):

1. **Forward-only** for plans generated after the release. No back-fill.
2. **Existing plans: prompted, never silent.** One notice, old and new numbers side by side, with the reason.
3. **No regeneration** — it would move days, sessions and volume for a change that needs to move two strings.

🔬 **Wood:** *"A runner who has been holding 144–158 has built a habit around a number. You are about to change the
cue … an unexplained cue change does not produce a new habit, it produces abandonment of the old one — and in this app
the behaviour being abandoned is looking at the heart-rate target at all."* No streak, no badge, no celebration.

## 9. Artifacts, when it ships

| | |
|---|---|
| **Principle** | `§84 Amendment 2` — the band is derived from the anchor; plus the steady-vs-ramp distinction from §5 |
| **Numeric** | the named conversion constant in `GENERATION_CONFIG` (the T fraction already exists) |
| **Invariant** | **add** `INV-PLAN-HR-MATCHES-PACE`; **amend** `INV-PLAN-DISPLAY-ZONE-MATCHES-WORK` (equals → overlaps) and `INV-PLAN-PACE-ZONE-COHERENT`; rows in `plan-invariants.md` |
| **Pattern** | `ui-patterns.md` — the band-change notice as a `PendingAdjustmentBanner` variant: inset, no new ground, under the session, once |
| **Token** | `ZONE_COPY['Z4']` — a fifth voice, and `zoneCopyByNumber(4)` repointed to it |
| **Check** | `zoneCopyReach.test.ts` — every zone string `computeZones` can emit resolves to education copy that describes that work |

👥 **Sierra, and the chair agreed:** the education copy ships **with** the band, not after it. `ZONE_COPY` is keyed
`Z1 / Z2 / Z3 / Z4-5 / Z5` and `zoneCopyByNumber(4)` returns the **`Z4-5`** entry, so a runner on a 20-minute tempo
labelled `Zone 4` taps it and reads *"Hard. Genuinely hard. Intervals, hill reps, fast finishes. You can't talk."*
**That is not their session, and now they have learned something false about their own training.**

## 10. Docs that are stale and become true again

| Where | Says | Status |
|---|---|---|
| `zone-rules.md:77` | the engine writes `"Zone 3–4"` for threshold | **Stale since §84 Am. 1**, which changed it to `'Zone 3'` (41 golden-snapshot lines). No live plan carries it. **This ADR makes it true again** |
| `zone-rules.md:27, :72` | Z3 is *"Threshold — comfortably hard, sustainable ~30–60 min"* / *"the sustained threshold band"* | Needs amending to name the band threshold actually uses |
| `ruleEngine.ts:1702`, `renderGuidance.ts:25` | comments citing `Zone 3–4` | Same staleness, in code comments |

⚠️ **Not a conflict, checked before filing:** §1 calls Z3 *"the grey zone"* while `zone-rules.md` calls it the
threshold band. §84 Am. 1 already reconciles this — *"§1 governs easy runs drifting into Z3, not threshold work
deliberately prescribed there."* Further, since **CD-19 §1 counts SESSIONS, not minutes**, moving a band moves no §1
number at all.
