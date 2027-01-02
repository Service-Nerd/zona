# How plans are built: the 38 open items, in waves (2026-12-31)

**Founder instruction, 2026-12-31:** *"create a plan to work on all 38. I want them logically grouped and worked on in
waves with understanding of up and downstream impact. If coach engine is touched we must run coach review before we
start and after and ensure no negative impact."*

**Status:** Wave 0 done 2026-12-31 (`coaching-2026-12-31-plan-build-wave0.md`); Waves 1 and 2 done 2027-01-01; Wave 3 done 2027-01-02, with one item waiting for the founder; Waves 4 to 6 are plan only, not approved to build. Item detail stays in `docs/releases/backlog.md`; this file owns
the order and the reasons for it.

## Where we start

`npm run review:coaching` on `531d8d27`, 2026-12-31: **7 of 7 steps pass, no measured rate moved.** Whole product 94.6%;
2,881 coach objections, all inside the committed baseline; 0 error violations. This is the "before" for Wave 0.

Fresh measurement the same day: 8,482 plans (`cohortGrid` every 11th row and `targetedGrid` every 5th, with knee, achilles and back
overlays on every 4th of those; `trial` tier, foundation composed). Throwaway script, not kept. Live figures are a
read-only count of 48 stored plans.

| Item | What it found |
|---|---|
| RACE-WEEK-LONG-RUN-GAP-01 | **0** plans put a long run in race week |
| LONG-RUN-HRS-SECOND-SESSION-01 | **0** plans have a week with two long runs |
| TAPER-EASY-LONGEST-01 | **0** plans have a first taper week whose easy run is longer than every earlier one (§6 Am. 3 caps it) |
| LR-FINISH-WITHHELD-PRICING-01 | **226 of 226** HM/marathon plans withheld on an estimate build a plain long run, which is what the 2026-11-20 ruling asked for |
| CHECK-FIXED-SHAPE-DISTANCE-STEP-01 | the 10 to 26 minute understatement **did not reproduce**: 0 of 341 sessions short by 5 minutes or more (827 HM-and-longer plans; warm-up and cool-down approximated at 20 min). The check is still blind |
| TAPER-QUALITY-NOT-DELIVERED-01 | 1,745 plans have no hard session in taper week 1; **1,644 have none anywhere in the plan**. The real question is the other **101** |
| TAPER-HELD-AT-PEAK-01 | **336 (4.0%)** never drop 5% below peak, against 1.7% of golden plans when filed |
| STEPBACK-RATIO-UNITS-01 | **914 (10.8%)** mix km and minutes between the long run and easy runs, so the comparison can misfire |
| BEGINNER-BENCHMARKED-ANCHOR-01 | **16 of 48 live plans** |
| BEGINNER-BY-VOLUME-ALONE-01 | 3 of 48 live plans |
| MONDAY-RACE-TAPER-WEEK-01 | 0 live plans have a Monday race |

🔴 **Corrected the same day on the full test sets (112,491 plans).** Two rows above are wrong: CHECK-FIXED-SHAPE **does**
reproduce (270 of 474 golden sessions stated short, by up to 27 minutes) and TAPER-EASY-LONGEST is **2,174 of 30,440**
envelope plans, not 0. The sample could not reach those runners.

⚠️ These counts size the work. They are not rulings, and a sample of 0 is not proof of impossible.

## Why this order

The engine builds a plan in stages, and each stage reads the one before it: who the runner is, then weekly volume, then
long runs, then hard sessions, then the taper, then the words. **A change upstream moves everything after it**, so the
waves run in that order. Doing the taper first would mean measuring it twice.

## The waves

### Wave 0: confirm, guard, close (9 items). No prescription change
**Done.** Six closed. CHECK-FIXED-SHAPE waits for the founder; LONGRUN-FIT-DELOAD moves to Wave 2 and TAPER-EASY-LONGEST to Wave 5.

RACE-WEEK-LONG-RUN-GAP-01, LONG-RUN-HRS-SECOND-SESSION-01, EASY-FLOOR-DECLARATION-UNREACHABLE-01, TAPER-EASY-LONGEST-01,
LR-FINISH-WITHHELD-PRICING-01, LONGRUN-FIT-DELOAD-EXEMPTION-LATENT-01, HR-SAVE-UNEDITED-CONFIRMS-01 (status quo already
ratified), CHECK-FIXED-SHAPE-DISTANCE-STEP-01, DELIVERED-TONNAGE-VS-BAND-01.

- **Work:** one full-grid confirmation, then a check where one is missing so the zero stays zero. DELIVERED-TONNAGE needs
  its named counts (level, distance, km over; injury and masters built explicitly) and closes if it is a handful under 1 km.
- **Upstream:** none. **Downstream:** the checks protect every later wave, which is why this goes first.
- **Proof:** `verify:parity` IDENTICAL.

### Wave 1: who the runner is (6 items)
**Ruled 2027-01-01** (`coaching-2027-01-01-wave1-who-the-runner-is.md`): two closed without a change. **Built the same day:** the two wizard items; HR-MAX-SOURCE was already stored. PACE-GUIDE-PROVENANCE was held, then shipped the same day once the founder accepted the measures it makes worse.

WIZARD-PAID-INPUTS-TIER-01 and INJURY-RECENCY-01 (both ruled, words decided), BEGINNER-BENCHMARKED-ANCHOR-01,
BEGINNER-BY-VOLUME-ALONE-01, PACE-GUIDE-PROVENANCE-01, HR-MAX-SOURCE-01.

- **Upstream:** the wizard, saved settings, benchmarks. **Downstream:** everything: level, paces, zones, which sessions
  are allowed. Also Modify plan, `docs/contracts/api/`, `/pricing` and the upgrade screen for the two wizard items.
- **Order inside:** the two ruled items first; then the beginner pair in one sitting (both ask what "beginner" governs);
  then PACE-GUIDE. HR-MAX-SOURCE only records the source; its rule waits for data.
- **Screens:** mock-ups to the founder before any code.
- **Risk:** INJURY-RECENCY loosens a long-run cap. Skipped or unanswered must mean *current* (Willy, binding).

### Wave 2: weekly build-up and lighter weeks (5 items)
**Done 2027-01-01** (`coaching-2027-01-01-plan-build-wave2.md`): DELOAD-LR-CUT and RAMP-SILENT-BAND-INJURY built; the other three closed by ruling.

DELOAD-LR-CUT-YIELD-01, LONGRUN-FIT-DELOAD-EXEMPTION-LATENT-01 (from Wave 0), SHALLOW-AGE-LOAD-01, DELOAD-ULTRA-PEAK-GROWS-01, RAMP-SILENT-BAND-INJURY-01.

- **Upstream:** Wave 1 levels and starting volume. **Downstream:** long-run size, step-backs, hard-session budget, taper
  depth (measured against peak), the heavier-week marks.
- **Order inside:** DELOAD-LR-CUT first (44.5% of lighter weeks; the others are measured against its shape). SHALLOW-AGE
  proposal A was suspended until DELOAD-SECOND-STEP-01 shipped, which it has, so it is re-measured. RAMP-SILENT-BAND last:
  it changes what is marked, not prescribed, and needs the Design Board on the number of marks.

### Wave 3: long runs (4 items). The largest build
**Done 2027-01-02** (`coaching-2027-01-02-plan-build-wave3.md`): LR-STEP-SIZE built, two step-back items closed by ruling. STEPBACK-RATIO-UNITS makes one measure worse and waits for the founder.

STEPBACK-RATIO-UNITS-01, STEPBACK-SHALLOW-RATIO-FLOOR-01, STEPBACK-QUALITY-LONGEST-01, LR-STEP-SIZE-01.

- **Upstream:** Wave 2 volumes and lighter weeks. **Downstream:** race readiness, long-run share of the week, the first
  hard week, the peak claims in the notes, the published plan pages.
- **Order inside:** units first, because the other two step-back items are measured with that comparison. LR-STEP-SIZE
  last and shipped alone.
- **Risk:** a flat cap is **vetoed** (2026-12-20: first-marathon peaks fell 26 to 18.5 km). Only the planned climb to the
  same peak is on the table, prototype first, and it ships only if no first-marathon persona loses peak long run.

### Wave 4: hard sessions (6 items)
ONSET-GATE-SPEED-NOT-TISSUE-01 (ruled), DOUBLE-STRIDES-01 (ruled), ACHILLES-ONSET-FLAT-WEEK-01,
HARD-AVERSE-DOSE-REACH-01, QUALITY-VARIETY-SCOPE-01, MARATHON-TT-COUNT-01.

- **Upstream:** Waves 1 to 3 (level, weekly budget, long-run size). **Downstream:** the easy/hard split (§1), injury
  bounce-backs, the time-trial re-pricing path, strength placement on hard days.
- **Order inside:** ONSET-GATE and DOUBLE-STRIDES, then ACHILLES (re-measured after both ONSET and Wave 3), then the rest.
- **Note:** ONSET-GATE needs a *measured* record of 4 hard sessions in 6 weeks. It reads stored completions, so the route
  fetches it and the engine stays free of the database. Most runs are still unmatched, so few runners will qualify at first.

### Wave 5: taper and race week (7 items)
**RACE-WEEK-SEVEN-DAYS-01 first** (found in Wave 0: a near-full long run two days before a Tuesday race), then TAPER-EASY-LONGEST-01 (from Wave 0), TAPER-HELD-AT-PEAK-01, TAPER-DEPTH-AFTER-RACE-EVE-01, TAPER-QUALITY-NOT-DELIVERED-01, BEGINNER-TAPER-RACE-ROW-01 (ruled),
MONDAY-RACE-TAPER-WEEK-01.

- **Upstream:** all of the above; taper depth is measured against peak. **Downstream:** race-day notes, race-week
  strength, §68's taper check on eased plans.
- **Order inside:** HELD-AT-PEAK and DEPTH in one sitting (one is too shallow, the other too deep), then the 101 plans
  with a missing taper session, then the beginner row, then Monday races.

### Wave 6: what the plan says (4 items)
MAINT-META-INHERITS-RACE-01, RUNWAY-LR-NOTE-LEVER-01, COACH-NOTE-APPEND-OWNER-01, SESSION-LABEL-AGREE-01.

- **Upstream:** the final plan shape, which is why the words come last. **Downstream:** Today, session and Plan screens,
  the post-race block, the AI rewrite, `/api/ops/plan-audit`.
- MAINT-META has no dependency on the other waves and can be pulled forward if a runner is about to finish a race.

**Count:** 9 + 6 + 4 + 4 + 6 + 5 + 4 = 38.

## The same steps every wave

1. **Before:** `npm run review:coaching` and `npm run scorecard` on a clean `main`; keep the output.
2. **Re-measure each item**, for the runners it concerns. If it no longer holds, close it with the number.
3. **Board:** one sitting per wave, each item ruled on its own, conflict scan including amendments. The founder sees the
   rulings in plain words before any build.
4. **Build one item at a time**, each its own commit with principle, number and check. Every new check is broken on
   purpose once.
5. **After each item:** the runners meant to change changed, everyone else is identical (`verify:parity`,
   `cohort:shape`), and no runner went from getting a plan to being refused, checked runner by runner.
6. **After the wave:** `review:coaching` and `scorecard` again, side by side with step 1; archetype matrix; property
   sweep; invariant liveness; the founder's plan and the charity personas read week by week; `/code-review` high, and
   again on the fixes.
7. **Ship** only when green, then read CI and the live site. The next wave starts from this wave's "after".

## What counts as a negative impact

Any one of these stops the item. It is reworked or dropped, never re-baselined to pass:

- any new error-level violation;
- any runner who had a plan and is now refused;
- whole-product fit below 94.6%, or any distance or volume band falling;
- more plans that never build the runner, or a lower share of race distance reached in the peak long run;
- any coach-objection class rising.

If the board thinks a rise is a fair trade, it goes to the founder with the number before it ships.

## Limits

- New plans only. Existing plans do not change when the engine does (standing policy).
- Every figure is from generated plans. Nothing here measures injuries or race results.
- Not re-measured today: ONSET-GATE, SHALLOW-AGE, RAMP-SILENT-BAND, DELOAD-LR-CUT, DELOAD-ULTRA, STEPBACK-SHALLOW,
  STEPBACK-QUALITY, LR-STEP-SIZE, ACHILLES, HARD-AVERSE, QUALITY-VARIETY, RUNWAY-LR-NOTE, COACH-NOTE-APPEND, the
  easy-floor and share-bound items. Their figures are the ones they were filed with; step 2 re-takes them.
