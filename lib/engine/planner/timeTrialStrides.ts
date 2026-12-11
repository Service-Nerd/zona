// FREE — infrastructure. ADR-027 B4o (ADR027-B4O-TT-STRIDES): §78's recalibration time trial and
// §28's strides, as L3's own pass.
//
// 🔑 THIRD SEAM OUT OF `buildWeekSessions`, chosen by closure surface as B4m established: 52 lines
// reading TWELVE values, and `applyRecalibrationTimeTrial` (66 lines) has exactly ONE caller — inside
// it — so nothing is left behind and nothing is imported back.
//
// 🔴 I SAID 12, THEN "CORRECTED" IT TO 11, AND 12 WAS RIGHT — BECAUSE THE SCAN HAD TWO DEFECTS
// THAT CANCELLED. Its parameter regex required `?` or `:` after the name, so a parameter with a
// DEFAULT (`excludeHighTissueStress = false`) was invisible; and it counted an earlier local by NAME
// even where the seam RE-DECLARES it, so a shadowed `s` read as external. Drop one, add one, same
// total. The honest membership is 8 declared params + `excludeHighTissueStress` + `blocked`,
// `longDay`, `sessions` — twelve, which is exactly this function's parameter count.
//
// 📐 SO THE PUBLISHED SEAM TABLE WAS WRONG AND IS RE-MEASURED WITH BOTH FIXED. Six of seven rows
// move: preamble 6 · which-types **11** (was 15) · volume **16** (17) · long run **19** (22) ·
// easy **23** (24) · **quality 38** (43) · cap 2. 🔑 **The ordering conclusion survives** — quality
// is still far the largest and still a redesign, and which-types is now the next cleanest seam.
// ⚠️ A measuring instrument used to choose three seams was wrong in BOTH directions; the only
// reason it never misled the choice is that the gaps were small next to quality's.
//
// ⚠️ Byte-identity is not the proof here (see `planner/raceWeek.ts`): a seam gains a parameter list,
// so the body changes by construction. The statements are unchanged; `verify:parity` is what stands
// behind it, with the caveat that grid carries.
//
// This pass does two things the week has already decided it wants:
//   · §78 — convert a deload week's midweek easy run into a 5K time trial. CONVERTS rather than adds,
//     so weekly volume is untouched.
//   · §28 — strides on ONE midweek easy run, never the day after quality, never the day after the
//     long run (Willy's bound), and never inside §79's intensity re-entry window.

import { GENERATION_CONFIG } from '@/lib/plan/generationConfig'
import { dayGap, type Day } from '@/lib/plan/days'
import { dur, sessionKmOrZero } from '@/lib/plan/sessionDistance'
import { hasHillRestrictingInjury, isDayAfterLongRun, isHillStrideWeek, neuromuscularLabel, neuromuscularNote, strideCarrierDay } from '@/lib/plan/neuromuscular'
import type { PaceGuide } from '@/lib/plan/paceBands'
import type { ZoneTargets } from '@/lib/plan/zones'
import type { FitnessLevel } from '@/lib/plan/fitnessAssessment'
import type { Session, GeneratorInput } from '@/types/plan'
import type { GeneratorPhase } from '@/types/plan'

/**
 * CoachingPrinciples §78 — convert a deload week's midweek easy run into a 5K
 * time trial. Converts rather than adds: distance and duration are preserved, so
 * weekly volume is untouched and the session reads as what a time trial actually
 * is — warm up, run 5K hard, cool down.
 *
 * Typed `hard`, not `quality`, deliberately. `hard` already maps to Z4-5 in
 * zoneRules (the correct band for a maximal effort, so the coaching pipeline
 * doesn't flag the runner for exceeding a Z3 ceiling they were never given), and
 * INV-PLAN-QUALITY-PER-WEEK counts only `quality` — so a beginner on a
 * zero-quality plan still gets this. A benchmark is a measurement, not a
 * training stimulus.
 *
 * Returns the day converted, or null when no slot is long enough to hold a real
 * 5K plus warm-up and cool-down. The caller must then NOT list the week as a
 * recalibration week — metadata follows the plan, never the intent.
 */
function applyRecalibrationTimeTrial(
  sessions: Partial<Record<Day, Session>>,
  longDay: Day,
  zones: ZoneTargets,
  pace: PaceGuide,
): Day | null {
  const cfg = GENERATION_CONFIG.RECALIBRATION_TIME_TRIAL
  const candidates = (Object.keys(sessions) as Day[])
    .filter(d => d !== longDay)
    // §78 Am.2 / §7 (TT-BEFORE-LONG-01): never the day either side of the long run. The sort below already prefers
    // the furthest day; this is for when the only slot big enough is the adjacent one (a day budget under a weekday
    // cap with a Saturday long run did exactly that). Its runner's limits and long-run day are never moved instead.
    .filter(d => dayGap(d, longDay) >= cfg.min_gap_days_from_long_run)
    .filter(d => {
      const s = sessions[d]
      if (!s || s.type !== 'easy') return false
      const km = sessionKmOrZero(s, pace.minPerKmEasy)
      return km >= cfg.min_slot_km
    })
    // Furthest from the long run — freshest legs, and it keeps the hard effort
    // and the week's longest run apart (§7 spacing intent).
    .sort((a, b) => dayGap(b, longDay) - dayGap(a, longDay))

  const day = candidates[0]
  if (!day) return null

  const s = sessions[day]!
  s.type = 'hard'
  s.label = `${cfg.distance_km}K time trial`
  s.zone = 'Zone 4–5'
  s.rpe_target = 9
  // CD-8 / §78 — a 5K time trial is a DISTANCE-fixed measurement: you cover the
  // 5 km and the time is the result. It was inheriting the easy slot's shape
  // (duration-primary, ~63 min, no distance), which is incoherent — the app had
  // no distance to measure the effort against. Fix the distance; the duration is
  // a rough estimate of the effort itself (warm-up/cool-down live in the note).
  s.distance_km = cfg.distance_km
  s.primary_metric = 'distance'
  s.duration_mins = dur(cfg.distance_km, pace.minPerKmQuality)
  // A time trial has NO pace target — prescribing one would defeat the point.
  // The session exists to discover the runner's current pace, not to rehearse
  // the stale one.
  delete s.pace_target
  // CD-8 — HR is RECORDED, not targeted. You don't cap heart rate on a maximal
  // effort, and the old ceiling (zones.intervalsHR) topped at an estimated max
  // the runner has never observed. Effort is led by RPE; HR is an output.
  delete s.hr_target
  s.coach_notes = [
    `Warm up easy for 10 minutes, then ${cfg.distance_km} km as hard as you can hold. Cool down easy.`,
    // TIER-HONEST, and it names no screen (TT-NOTE-HONESTY-01, 2026-09-17).
    // It used to promise "Log the result in your profile and your paces update
    // for the next block" to EVERY runner. Two things were wrong with that.
    // (1) Recalibration is PAID (`dynamic_reshape_r20`, ADR-014) and free plans
    // carry the trial too — measured, both tiers get `recalibration_weeks: [8]`
    // — so the free runner was promised an outcome the tier cannot deliver,
    // while `RecalibrationTile` sitting one surface away already told them the
    // truth. (2) "In your profile" is the wrong place: the entry point is a
    // tile on Today, and Me's route is labelled "Race benchmark".
    // "You'll get the option" is what actually happens at BOTH tiers, and it
    // keeps ADR-014's prompted-and-confirmed model honest: the rewrite is never
    // silent. The tile stays the single owner of what the option costs.
    "This is a measurement, not a session. Log the time when you're done and you'll get the option to rebuild your paces around it.",
    'A parkrun counts. So does a solo effort, just make it honest.',
  ]
  return day
}
/**
 * §78's recalibration time trial and §28's strides, applied to a week whose
 * sessions are already placed. Mutates `sessions` in place and returns nothing.
 */
/**
 * ⚠️ A NAMED OBJECT, NOT TWELVE POSITIONAL PARAMETERS, and the reason is specific: three of them
 * are mutually assignable booleans (`isDeload`, `isRaceWeek`, `excludeHighTissueStress`). Positionally
 * they compile in any order, so a future edit could swap two and misfire §78 or §28 in silence —
 * and neither has an invariant on this shape to catch it. Code review flagged it on the first cut;
 * `TIER-OWNER-01` and `SESSION-KM-01/02` are both in this repo for the same class of silent pass.
 */
export function applyTimeTrialAndStrides(a: {
  sessions: Partial<Record<Day, Session>>
  weekN: number
  phase: GeneratorPhase
  isDeload: boolean
  isRaceWeek: boolean
  blocked: Set<Day>
  longDay: Day
  input: GeneratorInput
  zones: ZoneTargets
  pace: PaceGuide
  fitness: FitnessLevel
  excludeHighTissueStress: boolean
  /** §135 — set when §21 turned a hill-stride week into flat strides. */
  adjSink?: { hillsWithheld: boolean }
}): void {
  const { sessions, weekN, phase, isDeload, isRaceWeek, blocked, longDay, input, zones, pace,
    fitness, excludeHighTissueStress, adjSink } = a
  // ── 4a. Recalibration time trial (CoachingPrinciples §78) ─────────────────
  // Deload weeks in base/build carry the benchmark the week's theme has always
  // promised. Runs before strides so the converted session is no longer type
  // 'easy' and can't also pick up a stride note.
  const isRecalibrationWeek = isDeload && (phase === 'base' || phase === 'build')
  if (isRecalibrationWeek) {
    applyRecalibrationTimeTrial(sessions, longDay, zones, pace)
  }

  // ── 4b. Strides on a midweek easy run (CoachingPrinciples §28) ────────────
  // From W3 onwards (skip race week and deloads), pick a midweek easy session
  // that is NOT the day before the long run, NOT the day after a quality, and
  // append "4×20s strides at 5K effort, full recovery" as a coach note. This
  // preserves neuromuscular sharpness without adding fatigue.
  // BUG-FIX-STRIDES: weekN > 0 guards against foundation weeks (weekN ≤ 0).
  // The STRIDES_FIRST_WEEK (≥3) check already implies this for correctly-numbered
  // weeks, but the explicit guard prevents misfire if a future caller passes a
  // foundation-week weekN into this function.
  if (weekN > 0
      && weekN >= GENERATION_CONFIG.STRIDES_FIRST_WEEK
      && !isRaceWeek
      && !isDeload) {
    // §28 + §28 Am.1 — placement delegates to `lib/plan/neuromuscular.ts`, which
    // the INVARIANT also calls. The eligibility rule used to live only here, and
    // when the invariant re-derived it the two disagreed on 2-day plans: 12 cases
    // in the property sweep, invisible to both cohort grids.
    const carrier = strideCarrierDay(sessions, longDay, blocked)
    if (carrier) {
      const s = sessions[carrier]!
      // §28 Am.3 — a carrier the Am.3 fallback found is almost always the day
      // after the long run, and hills are refused there (Willy's bound). Passed
      // as a STRUCTURAL fact from the shared predicate, never inferred from the
      // note or label afterwards (D-17).
      const postLR = isDayAfterLongRun(carrier, longDay)
      // ▲ §28 Am.1 Am.4 (Coaching Board 2026-11-03, `STRIDE-ASSESSED-LEVEL-01`) — the
      // RESOLVED structural level. This read `input.fitness_level`, which the wizard
      // never sends, so the hill arm was false for every real runner: hill strides on
      // 0 of 39 live plans against 23 live beginners. Structural, not intensity — §79,
      // because hills are tendon loading and tissue takes the conservative read.
      // `excludeHighTissueStress` is §79's EXISTING per-week owner of "this week is inside
      // the re-entry window" — reused, never re-derived (the §28 Am.4 re-sitting's condition).
      const note = neuromuscularNote(weekN, fitness, input.injury_history, postLR, excludeHighTissueStress)
      // §135 — the same call without the injury history says whether §21 removed a hill week.
      if (adjSink && hasHillRestrictingInjury(input.injury_history)
          && isHillStrideWeek(weekN, fitness, undefined, postLR, excludeHighTissueStress)) adjSink.hillsWithheld = true
      const e0 = s.coach_notes?.[0]
      const e1 = s.coach_notes?.[1]
      s.coach_notes = e0 && e1 ? [e0, e1, note] : e0 ? [e0, note] : [note]
      // STRIDE-VISIBILITY-01 (SLT) — the label names what the session contains.
      // Derived HERE, where "strides were placed" is a structural fact, never
      // re-parsed from the string afterwards (D-17).
      if (s.label) s.label = neuromuscularLabel(s.label, weekN, fitness, input.injury_history, postLR, excludeHighTissueStress)
    }
  }

}
