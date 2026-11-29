// FREE — infrastructure. ADR-027 B4s (ADR027-B4S-QUALITY-CATEGORY): §5 / §93 / §97's quality-category
// rotation, as L3's own owner.
//
// 🔑 A SHARED OWNER, NOT A SEAM, AND THAT IS WHY IT IS ITS OWN BRICK. The founder asked for the
// volume seam; the volume seam CALLS this (`primaryCat`), and so does the quality seam 184 lines
// later, and `buildRotationCategories` has a third caller outside both. So it cannot move INSIDE
// either seam — it has to be an owner both import, which is a decision of its own. 204 lines of
// ratified §5/§93/§97 rotation plus a 212-line seam in one commit is two jobs, not one.
//
// ✅ BYTE-IDENTITY IS AVAILABLE AS PROOF HERE, for the first time since B4m. Every brick since has
// been a SEAM — code that gains a parameter list, so its body changes by construction and only
// `verify:parity` can speak for it. This is a whole-function move: the three declarations are
// byte-for-byte what `git show` holds, and the diff proves it directly.
//
// 📐 THE PATTERN IS `easySessionBuild.ts` / `raceSessionBuild.ts` (B4l, B4m): an L3 module that
// `ruleEngine.ts` imports FROM. That direction is the one ARCH-ENG-001 permits; the forbidden one is
// an L3 module reaching back into the engine it replaces.
//
// ⚠️ `MIDWEEK_QUALITY_LADDER` MOVES WHOLE, because its only two reads are inside
// `buildRotationCategories` — censused, not assumed. Three other files NAME it in comments; none
// imports it. It stays unexported for that reason: nothing outside this module has ever read it.
//
// ⚠️ ONE NEW ALLOWED ENTRY, and it is a coaching-doctrine file: `@/lib/plan/planSignatures`. A VALUE
// import, not type-only. Same class as `@/lib/plan/generationConfig` — ARCH-ENG-003's "L2 config
// that a rule REFERENCES" — and L5's `verifier/verifyPlan.ts` already imports the same constant.
// The doctrine still lives at L2; L3 reads it.

import { GENERATION_CONFIG, type RaceDistanceKey } from '@/lib/plan/generationConfig'
import { PLAN_SIGNATURES } from '@/lib/plan/planSignatures'
import type { CatalogueCategory } from '@/lib/plan/sessionCatalogueData'
import type { GeneratorPhase } from '@/types/plan'

/** Aliased to the long-standing name in `ruleEngine.ts`, so the moved signatures are unchanged. */
type PhaseType = GeneratorPhase

// Maps phase → preferred catalogue category for the *quality* session slot.
// CoachingPrinciples §5 — specificity rises as race approaches.
//
// Note: for Marathon peak, race_specific (mp_long_run) is used in the LONG-RUN
// slot — so quality stays threshold. For 50K/100K, ultra_specific sessions
// (back_to_back_long, ultra_race_sim) are awkward as midweek single-day quality
// — quality stays threshold; ultra-specific work belongs in the long-run slot
// when the catalogue is widened to support it.
// Categories that can sit in the MIDWEEK QUALITY SLOT, ordered by intensity.
// `race_specific` and `ultra_specific` are deliberately absent: they are
// long-run-slot work (see the note above), not a midweek single-day session.
const MIDWEEK_QUALITY_LADDER: CatalogueCategory[] = ['aerobic', 'threshold', 'vo2max']

// The build phase's rotation for a distance, taken from its SIGNATURE.
//
// SC-07 / CD-16 (2026-08-20). `quality_categories_focus` was decorative in
// build: the 10K signature has declared `['vo2max', 'threshold']` since R23
// while this function returned a hardcoded 'threshold' for every distance, so
// half of every 10K build phase's declared focus was unreachable. Granting the
// vo2max catalogue rows build eligibility changes NOTHING on its own — verified
// experimentally before the board ruled. This is the lock that mattered.
//
// Sorted ASCENDING by intensity so the build phase OPENS on its least intense
// category. The first quality session of a plan should not be its hardest kind
// (§2 — and the reason applyVolumeStimulusSplit exists at all). For a 10K that
// means threshold → vo2max → threshold across build, which is also McMillan's
// "alternate, don't front-load" amendment.
//
// Every non-short distance is UNCHANGED by construction: HM/MARATHON focus on
// ['threshold', 'race_specific'] and 50K on ['threshold', 'ultra_specific'],
// whose second entry is filtered out as long-run-slot work, leaving threshold
// alone; 100K's ['ultra_specific'] filters to empty and falls back to threshold.
// Only 5K and 10K — the two distances CD-16 is about — see any change.
export function buildRotationCategories(distKey: RaceDistanceKey): CatalogueCategory[] {
  const focus = PLAN_SIGNATURES[distKey].quality_categories_focus as readonly CatalogueCategory[]
  const midweek = focus.filter(c => MIDWEEK_QUALITY_LADDER.includes(c))
  if (midweek.length === 0) return ['threshold']
  return [...midweek].sort(
    (a, b) => MIDWEEK_QUALITY_LADDER.indexOf(a) - MIDWEEK_QUALITY_LADDER.indexOf(b))
}

export function preferredQualityCategory(
  phase: PhaseType,
  distKey: RaceDistanceKey,
  isTimeTarget: boolean,
  // Index of this week within the build phase's NON-DELOAD weeks. Deload weeks
  // carry no quality, so counting them would let the rotation skip a beat and
  // drop vo2max out of a build phase entirely.
  buildRotationIndex = 0,
  // True when the VO2max adaptation deadline lands on the FIRST build quality
  // week, so the rotation must open on vo2max rather than on the gentlest
  // category. See the note below — this is why the rotation is deadline-aware
  // rather than letting V2 swap afterwards.
  vo2MustOpenBuild = false,
  // §93 — index of this week within the peak phase's NON-DELOAD weeks, the peak
  // twin of `buildRotationIndex`. Peak had no rotation at all: its category was
  // a constant per distance, so the phase could not vary however long it grew.
  peakRotationIndex = 0,
  // §93 — how many non-deload weeks the peak phase actually has. The VO2max
  // allowance is the LESSER of PEAK_MAX_VO2MAX_SESSIONS and half the phase, so
  // peak is never majority-general however short it is. Without the second
  // term a two-week peak spends both slots on VO2max and delivers 0% specific
  // against §5's declared 60% — which is the pre-existing shape measured on the
  // non-gated control.
  peakWeeksTotal = 0,
  // §97 — the build-rotation index at which VO2max becomes ELIGIBLE, i.e. the
  // first rotating build week not inside an intensity re-entry window. Computed
  // by the caller, which owns both the deload cadence and the re-entry window;
  // deriving it here would duplicate two rules that already have owners.
  vo2BuildSlotIndex?: number,
  // §79 vs §5 PRECEDENCE (Coaching Board, ruled before 2026-09-14: "§79 wins
  // that conflict"). True when an intensity re-entry window is OPEN on this
  // plan. Only then does the window outrank §5's adaptation deadline — with no
  // window there is no conflict, and §5 behaves exactly as it always has.
  reentryActive = false,
): CatalogueCategory {
  if (phase === 'base')  return 'aerobic'
  if (phase === 'build') {
    const cats = buildRotationCategories(distKey)
    // DEADLINE-AWARE ORDERING, and the reason is a defect, not neatness.
    //
    // Left to the plain ascending rotation, a 12-week 10K opens build on
    // threshold (W5) and reaches vo2max at W6 — one week past the adaptation
    // deadline. V2 then SWAPS the two sessions to fix the timing, and that swap
    // is where it goes wrong: `goalPaceWeek` (§22 — second-half build quality
    // must be goal-pace work for a time target) is applied when the session is
    // CONSTRUCTED, so the displaced threshold session arrives in W6 still
    // wearing W5's treatment and immediately breaks INV-PLAN-RACE-SPECIFIC-
    // EXPOSURE. Caught by the archetype matrix on 02-10k-intermediate.
    //
    // Patching the session after the swap would mean re-deriving naming, pace
    // and notes outside the one place that owns them. Building the plan
    // correctly the first time is the smaller and more honest change: when the
    // deadline binds, the rotation simply opens on vo2max and no swap happens.
    // V2 stays as the safety net for shapes this does not cover.
    const ordered = vo2MustOpenBuild && cats.includes('vo2max')
      ? ['vo2max', ...cats.filter(c => c !== 'vo2max')] as CatalogueCategory[]
      : cats

    // §97 — THE SINGLE BUILD VO2MAX SLOT IS PLACED, NOT DISCOVERED.
    //
    // This used to read the slot off the rotation's own modulo and then veto
    // any OTHER index that happened to land on vo2max. That works while the
    // slot's week is always available — and breaks silently when it is not.
    // With §79/§97's intensity re-entry withholding VO2max over the opening
    // weeks, the slot's week could be inside the window: the week returned
    // threshold, the slot was spent, and build ended with ZERO VO2max. The
    // first exposure then landed in peak, past the §5 adaptation deadline,
    // firing V2's swap safety net — which carries its own documented defect
    // (a session built for an early week arrives in a second-half week still
    // wearing the early week's goal-pace treatment). One dropped slot, four
    // steps downstream, and every step looked locally correct.
    //
    // Stating the slot positively fixes it: build carries exactly one VO2max
    // exposure, at the first eligible rotation index, and every other index
    // rotates through the non-VO2max categories. `vo2BuildSlotIndex` is
    // undefined for runners with no re-entry window, so their slot stays at the
    // rotation's own index and nothing moves.
    //
    // §79 vs §5 — WHICH ONE DECIDES. `vo2MustOpenBuild` used to win
    // unconditionally, so §5's deadline overrode §79's withhold on every plan
    // where both applied and the re-entry window was silently ignored for the
    // exact runner it protects. The board ruled §79 wins THAT CONFLICT.
    //
    // The conflict only exists when a window is open, and the scoping is the
    // whole fix: a previous attempt made `vo2BuildSlotIndex` win outright and
    // broke 29 tests including `cohortShape`, because with no window the slot
    // index IS the rotation's natural index and overriding §5 there changes
    // plans that had no §79 claim on them at all.
    //
    // `undefined` under an OPEN window means the walk found no eligible week —
    // the window withheld VO2max for the whole build. -1 matches no rotation
    // index, so build carries none, and §79 Amendment 2's omission note then
    // declares it to the runner rather than dropping it silently.
    const vo2Slot = reentryActive
      ? (vo2BuildSlotIndex ?? -1)
      : (vo2MustOpenBuild ? 0 : vo2BuildSlotIndex ?? ordered.indexOf('vo2max'))
    if (ordered.includes('vo2max') && buildRotationIndex === vo2Slot) return 'vo2max'
    const nonVo2 = ordered.filter(c => c !== 'vo2max')
    if (nonVo2.length > 0) return nonVo2[buildRotationIndex % nonVo2.length]
    const picked = ordered[buildRotationIndex % ordered.length]

    // ONE VO2MAX EXPOSURE IN BUILD, AND NO MORE — Seiler's binding constraint
    // on CD-16: "moving VO2max earlier must not become MORE VO2max. The value
    // is in the exposures landing early enough to adapt to, not in adding a
    // third hard session to a four-hour-a-week runner's week."
    //
    // Without this cap the modulo rotation cycles back: a three-week build runs
    // vo2max / threshold / vo2max, which with peak's two gives FOUR VO2max
    // sessions where the plan previously had two. That is the over-correction
    // Seiler named, arriving through the front door with a physiological
    // justification. The intended shape is one build exposure — early enough to
    // open the adaptation window — plus peak's two: three spread exposures,
    // replacing two crammed before the taper.
    //
    // Everything after that exposure falls back to the next category in the
    // rotation, which is threshold for both 5K and 10K.
    return picked
  }
  if (phase === 'taper') return 'threshold'

  // ── peak ──────────────────────────────────────────────────────────────────
  //
  // §93 (CB-SPEC-01). This branch used to read
  // `if (distKey === '5K' || distKey === '10K') return 'vo2max'` — unconditional,
  // every peak week, both goals. It is the leftover CD-16 identified and did not
  // remove: *"peak-only was a leftover from the superseded assumption that VO2max
  // was the specific work for a 10K."* SC-05 reclassified 10K race pace as the
  // specific work and VO2max as GENERAL; §5's ladder then asks peak for 60%
  // SPECIFIC. Measured, 10K peak delivered 0% — the exact inverse — while HM,
  // whose signature carries `race_specific`, delivered 5/5.
  //
  // 5K is deliberately untouched: §22/SC-05 (board-ratified 2026-09-03) excludes
  // it because race pace ~ I-pace there, so the VO2max rows ARE the specific work.
  // Requiring a separate race-pace row at 5K demands a distinction the physiology
  // does not make (Seiler).
  if (distKey === '5K') return 'vo2max'
  if (distKey === '10K') {
    // CD-16's own arithmetic, now enforced instead of assumed: "one build
    // exposure ... plus peak's two". Beyond that the peak turns to race-specific
    // work for a time goal — which is what §5 asked for all along — or to
    // threshold for a finish goal, which has no goal pace to run (CD-2/§80).
    const vo2Allowance = peakWeeksTotal > 0
      ? Math.min(GENERATION_CONFIG.PEAK_MAX_VO2MAX_SESSIONS, Math.ceil(peakWeeksTotal / 2))
      : GENERATION_CONFIG.PEAK_MAX_VO2MAX_SESSIONS
    if (peakRotationIndex < vo2Allowance) return 'vo2max'
    return isTimeTarget ? 'race_specific' : 'threshold'
  }
  // CD-2 / §22 / §80 — race-pace ("race_specific") work is a TIME-TARGET tool.
  // A finish-goal runner has no goal pace to run it at, so selecting it here left
  // the engine naming a session "HM-pace intervals" and then prescribing generic
  // threshold pace (a §19 label-integrity violation). Finish goals train the peak
  // on threshold + the long run (§80, time on feet).
  // §93 Amendment 1 — read from config, not a per-distance `if` chain. HM takes
  // `hm_pace_intervals`; MARATHON takes `mp_blocks`, whose own purpose field is
  // *"marathon pace away from the long run"* and which was selected 0.14 times
  // per plan before this. See the constant for the measurement and for why 50K
  // and 100K are deliberately absent.
  if (isTimeTarget
      && (GENERATION_CONFIG.TIME_TARGET_PEAK_RACE_SPECIFIC_DISTANCES as readonly string[])
        .includes(distKey)) return 'race_specific'
  // MARATHON, 50K, 100K peak quality stays threshold; race-specific work goes in long-run slot.
  return 'threshold'
}
