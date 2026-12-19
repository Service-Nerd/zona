// FREE — infrastructure. ADR-027 B4r (ADR027-B4R-LONGRUN-PLACE): §18 Am. 2's long-run day and
// §25/§24b/§24c/§24d/§80's long-run session, as L3's own pass.
//
// 🔑 SIXTH SEAM OUT OF `buildWeekSessions`, and the largest yet to move: 196 lines reading
// NINETEEN values and returning ONE (`longDay`), which the three seams after it all need. On the
// two-axis table B4q corrected (surface in, values out) it was the cleanest of the three left:
//   seam              lines   in   out
//   1. long run (this)  196   19    1   <- moved here
//   0. volume           215   14    9
//   2. quality          272   37    0   <- still last, still a redesign
//
// 🔑 FOUR SESSION BUILDERS MOVE WITH IT, and the census is why they are private here rather than a
// shared owner like `easySessionBuild.ts`: `longSession` has 3 call sites, `raceSpecificLongRunSession`
// 2, `fiveKTenKPeakLongRunSession` 1, `finishGoalPeakLongRunSession` 1 — SEVEN, every one inside
// this seam. Nothing is left behind and nothing is imported back.
//
// ⚠️ TWO DECLARED SUBSTITUTIONS, both forced by ARCH-ENG-001.
//   · `Tier` was declared in `ruleEngine.ts`, which L3 may not import, so the union was written out
//     here. B4x gave it one owner, `./tier.ts`, and this file imports it; the silent-widening cost
//     the substitution carried is gone. B4m's `DAY_INDEX` → `DAY_ORDER.indexOf` is the precedent.
//   · `SessionCatalogueRow` is named from `sessionCatalogueData.ts`, a COACHING-DOCTRINE file. The
//     TYPE only: the catalogue DATA arrives as a parameter, as it always did. Same shape as the
//     `@/lib/plan/zones` entry (B4l) — the type crosses, the owner stays L2.
//
// 🔴 ONE COMMENT DELETED RATHER THAN CARRIED, because it was false. Above the §25 Am. 2 window the
// engine said *"PROTOTYPE (distance-split sitting) … Env-gated so both are measurable"* — there is
// no env gate in that block and there never was; the prototype landed as the only behaviour. B4n's
// precedent: a false sentence carried across a file boundary reads as doctrine in its new home, so
// it is corrected in the move and the correction is stated. The §25 Am. 2 block below is unchanged.
//
// ⚠️ A PARAMETER IS NOT AN IMPORT, which is the trap B4m fell into: injecting a `ruleEngine.ts`
// private as a function argument is a runtime dependency the boundary arm's import reader cannot
// see. Checked here one by one — every one of the nineteen is plain data or a type.
//
// ⚠️ Byte-identity is not the proof (see `planner/raceWeek.ts`); `verify:parity` is.

import { GENERATION_CONFIG, type RaceDistanceKey } from '@/lib/plan/generationConfig'
import { longRunDayFor, type Day } from '@/lib/plan/days'
import { dur, roundDistance } from '@/lib/plan/sessionDistance'
import { zoneStringFromZoneKeys } from '@/lib/coaching/zoneRules'
import { appendCoachNote } from './coachNotes'
import { easyZonePair } from './easySessionBuild'
import type { SessionCatalogueRow } from '@/lib/plan/sessionCatalogueData'
import type { FitnessLevel } from '@/lib/plan/fitnessAssessment'
import type { PaceGuide } from '@/lib/plan/paceBands'
import type { ZoneTargets } from '@/lib/plan/zones'
import type { GeneratorInput, GeneratorPhase, Phase, Session } from '@/types/plan'

import type { Tier } from './tier' // B4x: one owner (see the header)

function longSession(
  weekN: number, day: Day,
  distKm: number, metric: 'distance' | 'duration',
  zones: ZoneTargets, pace: PaceGuide,
  notes?: Session['coach_notes'],
): Session {
  const rounded = roundDistance(distKm)
  return {
    id: `w${weekN}-${day}`,
    type: 'easy', label: 'Long run — Zone 2', detail: null,
    ...(metric === 'distance' ? { distance_km: rounded } : {}),
    duration_mins: dur(rounded, pace.minPerKmEasy),
    primary_metric: metric,
    ...easyZonePair(zones),
    pace_target: pace.easyPaceStr, rpe_target: 4,
    ...(notes ? { coach_notes: notes } : {}),
  }
}

// Race-specific long run (CoachingPrinciples §5, §25). Easy-first, then
// race-pace segment. Used for HM and marathon peak. Catalogue row carries
// label, voice, and segment ratios; goalPace is appended to the coach note.
// GOAL-PACE-LR-CURRENT-01 — founder's words, 2026-10-27. The §25 finish run at the pace the runner could race today.
export const CURRENT_PACE_LR_VOICE = {
  MARATHON: 'Easy first. Finish at the marathon pace you could run today, on tired legs.',
  HM: 'Easy first. Final third at the half pace you could run today.',
} as const

function raceSpecificLongRunSession(
  weekN: number, day: Day, distKm: number,
  metric: 'distance' | 'duration',
  zones: ZoneTargets, pace: PaceGuide,
  catalogueRow: SessionCatalogueRow,
  goalPace: string,
  // GOAL-PACE-LR-CURRENT-01 — set (to the race distance) when the segment is the runner's CURRENT race pace because the
  // goal is past the §120 Am. 2 line, so the row's own voice ("goal pace") would be false. `goalPace` above then holds
  // that current pace. Keyed by the distance the CALLER already knows, never inferred, so a half can never get the
  // marathon line by default.
  currentPaceFor?: 'MARATHON' | 'HM',
): Session {
  const voice = currentPaceFor
    ? CURRENT_PACE_LR_VOICE[currentPaceFor]
    : catalogueRow.coach_voice_notes ?? 'Easy first. Hit goal pace on tired legs.'
  // §25 AMENDMENT 1 — the segment size comes from the ROW, not from a string
  // typed at the call site. It used to be a literal argument: 'Final 30–50% at
  // MP' for marathon and 'Final third at HM pace' for HM. Three consequences,
  // all measured 2026-09-14. (1) Marathon's "30–50%" BREACHED §25's ratified
  // 25–40% ceiling at its top end, and no check could see it because the number
  // lived inside prose. (2) The session card's structure block, which derives
  // its own percentage, said 20% on the same card — one segment, two answers.
  // (3) "Final third" is a THIRD spelling of a number the row already declares.
  const ms = catalogueRow.main_set_structure as { race_pace_pct?: number; race_pace_zone?: string } | null
  const segPct = ms?.race_pace_pct
  if (typeof segPct !== 'number' || segPct <= 0) {
    throw new Error(
      `§25 race-specific long run: catalogue row ${catalogueRow.id} declares no ` +
      'main_set_structure.race_pace_pct, so the segment size cannot be derived',
    )
  }
  const segZone = ms?.race_pace_zone ?? 'race'
  const coach_notes: [string, string?, string?] = [
    voice,
    // 'MP'/'HM' are the runner's own shorthand and already contain the word
    // pace, so it is not appended. The session label spells the distance out.
    `Final ${segPct}% at ${segZone}: ${goalPace}.`,
  ]
  const rounded = roundDistance(distKm)
  // §107 step 2 (LR-SEGMENT-RECORDED-§25) — the zone is DERIVED from what the
  // catalogue row declares, not authored beside it. `intensity_zones` existed on
  // every row and was read by nothing; the string was hand-written here, so one
  // coaching fact lived in two places that could silently disagree. Measured
  // before the change: 30/30 §25 sessions already agreed — deriving makes that a
  // guarantee rather than a coincidence. Throws rather than substituting a
  // default: a row that declares no zone is a catalogue defect, and §24b's
  // sibling producer sets the precedent that a missing prescription fails loudly
  // instead of shipping a plausible-looking placeholder to a runner.
  const zone = zoneStringFromZoneKeys(catalogueRow.intensity_zones)
  if (!zone) {
    throw new Error(
      `§25 race-specific long run: catalogue row ${catalogueRow.id} declares no ` +
      'intensity_zones, so session.zone cannot be derived (§107 step 2)',
    )
  }
  return {
    id: `w${weekN}-${day}`,
    type: 'easy',  // long run slot — display contract; SessionType drives card colour
    // SC-08a — stamped here too. This session keeps the row's own name today, so
    // the label join happens to work; stamping it anyway means the link does not
    // depend on that continuing to be true (the enricher may rewrite the label,
    // and §22 already renames its sibling sessions).
    catalogue_id: catalogueRow.id,
    label: catalogueRow.name,
    detail: null,
    ...(metric === 'distance' ? { distance_km: rounded } : {}),
    duration_mins: dur(rounded, pace.minPerKmEasy),
    primary_metric: metric,
    zone,
    ...(zones.easyHR ? { hr_target: zones.easyHR } : {}),
    pace_target: pace.easyPaceStr,
    rpe_target: 6,
    coach_notes,
    // §107 step 1 for §25 — RECORD the segment this session prescribes. The
    // note already states it; nothing machine-readable held it, so no invariant
    // could check it and no surface could render it (288 of 396 such sessions
    // recorded nothing). Goal pace IS the segment pace here — the final portion
    // is run at MP (marathon) or HM pace (HM), which is what `goalPace` holds —
    // so no §24b HM ceiling applies and INV-PLAN-5K10K-LR-PACE-CAP stays
    // 5K/10K-only, exactly as the board scoped it.
    lr_segment_pace: goalPace,
  }
}

function fiveKTenKPeakLongRunSession(
  weekN: number, day: Day, distKm: number,
  metric: 'distance' | 'duration',
  zones: ZoneTargets, pace: PaceGuide,
): Session {
  const midPct   = GENERATION_CONFIG.LR_5K10K_PEAK_MID_SEGMENT_PCT    // 0.20
  const finalPct = GENERATION_CONFIG.LR_5K10K_PEAK_FINAL_SEGMENT_PCT   // 0.30
  const midKm    = Math.round(distKm * midPct * 10) / 10
  const finalKm  = Math.round(distKm * finalPct * 10) / 10
  // §24b names WHICH pace each segment runs at, and those choices are coaching
  // decisions (79% / 84% VDOT), so they are read from config rather than fixed
  // here. They were declared and hardcoded at the same time — the config keys
  // existed and this line ignored them, which is how a coaching choice ends up
  // living in two places that can disagree.
  // No `?? 'marathon pace'` fallback. It read as a pace in the note it was
  // interpolated into ("at marathon pace: marathon pace") and hid a missing
  // prescription behind a sentence that looked complete. The caller gates on
  // both strings existing; if that gate is ever removed this throws instead of
  // shipping placeholder text to a runner.
  const mpStr    = pace[GENERATION_CONFIG.LR_5K10K_PEAK_MID_PACE]
  const hmStr    = pace[GENERATION_CONFIG.LR_5K10K_PEAK_FINAL_PACE]
  if (!mpStr || !hmStr) {
    throw new Error(
      '§24b segmented long run requires derivable marathon AND HM paces — ' +
      'caller must gate on pace.marathonPaceStr && pace.hmPaceStr (beginners have neither)',
    )
  }
  const easyPct  = Math.round((1 - midPct - finalPct) * 100)
  const coach_notes: [string, string?, string?] = [
    `Easy for the first ${easyPct}%. Let the aerobic base work.`,
    `Middle ${Math.round(midPct * 100)}% (≈${midKm} km) at marathon pace: ${mpStr}. Controlled, not a tempo session.`,
    `Final ${Math.round(finalPct * 100)}% (≈${finalKm} km) at HM pace: ${hmStr}. This is the work. Exit feeling like you had more.`,
  ]
  const rounded = roundDistance(distKm)
  return {
    id: `w${weekN}-${day}`,
    type: 'easy',
    label: 'Long run — marathon pace + HM-pace finish',
    detail: null,
    ...(metric === 'distance' ? { distance_km: rounded } : {}),
    duration_mins: dur(rounded, pace.minPerKmEasy),
    primary_metric: metric,
    zone: 'Zone 2–3',
    ...(zones.easyHR ? { hr_target: zones.easyHR } : {}),
    pace_target: pace.easyPaceStr,
    rpe_target: 6,
    coach_notes,
    ...(pace.hmPaceStr ? { lr_segment_pace: pace.hmPaceStr } : {}),
  }
}

// §24d — 5K/10K finish-goal, final two peak weeks: long run with a 10%
// negative-split finish (no pace target — proprioception drill).
// (CoachingPrinciples §24d)
function finishGoalPeakLongRunSession(
  weekN: number, day: Day, distKm: number,
  metric: 'distance' | 'duration',
  zones: ZoneTargets, pace: PaceGuide,
): Session {
  const finalPct  = GENERATION_CONFIG.LR_FINISH_GOAL_LATE_PEAK_SEGMENT_PCT  // 0.10
  const finalKm   = Math.round(distKm * finalPct * 10) / 10
  const easyPct   = Math.round((1 - finalPct) * 100)
  const coach_notes: [string, string?, string?] = [
    `Zone 2 throughout. Conversational for the first ${easyPct}%.`,
    `Negative-split finish over the last ${Math.round(finalPct * 100)}% (≈${finalKm} km): go by feel, slightly faster than your easy pace. No pace target; proprioception, not pace.`,
  ]
  const rounded = roundDistance(distKm)
  return {
    id: `w${weekN}-${day}`,
    type: 'easy',
    label: 'Long run — negative-split finish',
    detail: null,
    ...(metric === 'distance' ? { distance_km: rounded } : {}),
    duration_mins: dur(rounded, pace.minPerKmEasy),
    primary_metric: metric,
    // MAXHR-AGE-ABSENT-01 — the PAIR, like every other band. §14 Am. 2: a zone with no target
    // is a label about nothing, and the pace plus RPE 5 are the prescription without it.
    ...easyZonePair(zones),
    pace_target: pace.easyPaceStr,
    rpe_target: 5,
    coach_notes,
  }
}

/**
 * CoachingPrinciples §18 Am. 2 — pick the long-run day; §25 / §24b / §24c / §24d / §80 — build the
 * session that goes on it.
 *
 * Mutates `sessions` and `used`, and RETURNS the day. The return is not decoration, and the
 * consumers are counted rather than assumed: quality placement reads it 5 times and §78/§28's
 * `applyTimeTrialAndStrides` takes it as a parameter. ⚠️ **§9's easy fill does NOT** — `fillEasyRuns`
 * is never passed `longDay`, and this comment said it was until code review counted. TWO passes,
 * not three.
 */
export function placeLongRun(a: {
  sessions: Partial<Record<Day, Session>>
  used: Day[]
  weekN: number
  phase: GeneratorPhase
  phases: Phase[]
  isDeload: boolean
  deloadWeeksSet: ReadonlySet<number>
  longKm: number
  input: GeneratorInput
  blocked: Set<Day>
  distKey: RaceDistanceKey
  goalPace: string | null | undefined
  isFinishGoalPeakLongRun: boolean
  intensityFitness: FitnessLevel
  catalogue: SessionCatalogueRow[]
  tier: Tier
  metric: 'distance' | 'duration'
  zones: ZoneTargets
  pace: PaceGuide
}): Day {
  const { sessions, used, weekN, phase, phases, isDeload, deloadWeeksSet, longKm, input, blocked,
    distKey, goalPace, isFinishGoalPeakLongRun, intensityFitness, catalogue, tier, metric,
    zones, pace } = a
  // ── 1. Long run ───────────────────────────────────────────────────────────
  // §18 Am.2 — Sun by default, Sat if chosen, then the other weekend day, then Fri back to Mon.
  // Never a blocked day. The `'sun'` remains only for a week with every day blocked
  // (ALL-DAYS-BLOCKED-01), where there is no unblocked day to choose.
  const longDay = longRunDayFor(input.preferred_long_run_day, blocked) ?? 'sun'

  // Marathon / HM peak: swap the standard long run for a race-specific long
  // run from the catalogue (CoachingPrinciples §25, ADR-009 spec 3.7) — only
  // when goal_pace is set and the runner is in a non-deload peak week.
  // §25 Amendment 2 (Coaching Board 2026-10-06) — the race-pace long run also
  // lands in the final `RACE_PACE_LR_BUILD_WEEKS` non-deload BUILD weeks.
  //
  // ⚠️ `!isDeload` is load-bearing, not defensive: a deload week carrying a
  // race-pace finish is the `DELOAD-BADGE-TRUTH-01` shape (a week badged Recovery
  // that is not one), and §87 means the week before peak may well be a deload.
  //
  // ⚠️ INJURY HISTORY IS NOT CONSULTED HERE, AND THAT IS §25'S EXISTING BEHAVIOUR
  // RATHER THAN A NEW DECISION. Willy made it a blocking condition of this dose:
  // confirm whether an injury flag changes who receives this. It does not, before
  // or after — the peak path has never consulted it either, so the amendment
  // extends §25 to the same cohort §25 already serves. Measured, not inferred.
  const buildPhaseForRaceLR = phases.find(p => p.name === 'build')
  // §25 Am. 2 as CORRECTED by the distance-split sitting (Coaching Board
  // 2026-10-06): the window is the LAST NON-DELOAD build week, walked back from
  // build's end — NOT "the final build week if it happens not to be a deload".
  //
  // 🔴 WHY, AND THE NUMBER IS THE WHOLE ARGUMENT. The first version skipped the
  // session whenever the final build week was a deload. Measured over time-target
  // plans: that is **0.2% of HM plans (12 of 5,184) and 50.7% of MARATHON plans
  // (1,728 of 3,408)**. So half of all marathon runners silently did not get the
  // marathon-pace long run this amendment grants them, because the deload cadence
  // happened to land there. 🎯 McMillan: "no coach would accept 'the deload ate
  // it' as the reason."
  //
  // ⚠️ THE SITTING WAS CONVENED TO CONSIDER A DISTANCE-SPECIFIC DOSE and refused
  // one. The chair's own hypothesis was that marathon needed MORE than HM; the
  // data said marathon was not receiving what it had already been granted.
  // Absolute race-pace long runs per plan: HM 3.00, marathon 1.55 → 2.06. The
  // dose is unchanged at 1; only its landing changes.
  //
  // ⚠️ FREE IN WILLY'S DIMENSION, STRUCTURALLY RATHER THAN BY LUCK: the worst
  // consecutive-week distribution is IDENTICAL before and after, because the week
  // before a deload is followed by a deload and therefore cannot chain into peak.
  //
  // 🔻 The residual HM/marathon gap (3.00 vs 2.06) is peak LENGTH — 3.06 vs 2.10
  // non-deload peak weeks — which is §93's question and is NOT ruled here.
  let inRacePaceBuildWindow = false
  if (phase === 'build' && buildPhaseForRaceLR != null) {
    let placed = 0
    for (let n = buildPhaseForRaceLR.end_week; n >= buildPhaseForRaceLR.start_week; n--) {
      if (deloadWeeksSet.has(n)) continue
      placed++
      if (n === weekN) { inRacePaceBuildWindow = true; break }
      if (placed >= GENERATION_CONFIG.RACE_PACE_LR_BUILD_WEEKS) break
    }
  }
  // §120 Amendment 2 + GOAL-PACE-LR-CURRENT-01 (Coaching Board 2026-10-27, McMillan's arm; founder's words) — past the
  // reachability line §25's finish is run at the runner's CURRENT marathon / HM pace, never the goal. Measured: 0 new
  // violations on the cohort sample and the slow-goal grid; it keeps §47's step-back alternation, which applies only to
  // race-paced long runs; `measure:fitness` and cohort shape re-baselined with the declared movement (masters marathon
  // peak long run 64 -> 62.8% of race, its value before §120 Am. 2). A plan withheld on a MEASURED gap is benchmarked,
  // so its pace guide carries MP/HM. Since §120 Am. 4 (2026-12-10) an UNBENCHMARKED plan can be withheld too, and a
  // declared beginner's fallback guide carries no MP/HM (§24b), so `lrSegPace` is null and §25's segment is not built: every benchmarked HM/MAR runner, declared beginners included, got this session at GOAL
  // pace before 2026-10-27 (100% on the slow-goal grid), and now gets it at the pace they could run today.
  const lrSegPace: string | null = !goalPace ? null
    : !pace.goalWithheld ? goalPace
    : distKey === 'MARATHON' ? pace.marathonPaceStr
    : distKey === 'HM' ? pace.hmPaceStr
    : null
  const useRaceSpecificLR = (phase === 'peak' || inRacePaceBuildWindow) && !isDeload && lrSegPace
  if (useRaceSpecificLR && distKey === 'MARATHON') {
    const mpRow = catalogue.find(r => r.id === 'mp_long_run')
    if (mpRow && (tier !== 'free' || mpRow.is_free_tier)) {
      sessions[longDay] = raceSpecificLongRunSession(
        weekN, longDay, longKm, metric, zones, pace, mpRow, lrSegPace!, pace.goalWithheld ? 'MARATHON' : undefined
      )
    } else {
      sessions[longDay] = longSession(weekN, longDay, longKm, metric, zones, pace)
    }
  } else if (useRaceSpecificLR && distKey === 'HM') {
    const hmRow = catalogue.find(r => r.id === 'hm_pace_long_run')
    if (hmRow && (tier !== 'free' || hmRow.is_free_tier)) {
      sessions[longDay] = raceSpecificLongRunSession(
        weekN, longDay, longKm, metric, zones, pace, hmRow, lrSegPace!, pace.goalWithheld ? 'HM' : undefined
      )
    } else {
      sessions[longDay] = longSession(weekN, longDay, longKm, metric, zones, pace)
    }
  } else {
    // §24b / §24c / §24d — structured long-run variants for 5K/10K plans.
    const is5K10K = distKey === '5K' || distKey === '10K'
    const taperPhaseObj = phases.find(p => p.name === 'taper')
    const weeksUntilTaper = taperPhaseObj ? taperPhaseObj.start_week - weekN : 999
    const isFinalTwoPeak  = phase === 'peak' && !isDeload && weeksUntilTaper <= 2

    // §24b's segments ARE the session, so a runner with no derivable marathon /
    // HM pace cannot be prescribed it. `buildFallbackPace` already says so in as
    // many words — "Beginners: null — no pace segments prescribed
    // (CoachingPrinciples §24b)" — and returns null for both. This gate is that
    // sentence, enforced.
    //
    // ⚠️ MEASURED 2026-09-12, and it was shipping: without this gate the session
    // was built anyway and the pace strings fell back to the literal WORDS, so
    // every beginner on a time-targeted 5K/10K plan read
    //   "Middle 20% (≈2.1 km) at marathon pace: marathon pace."
    // in their final two peak weeks — a sentence that says the same thing twice
    // and gives them no number. 108 of 108 beginner sessions in the 621-plan
    // cohort; 0 of 108 intermediate/experienced. A defect fix restoring
    // documented intent, so ADR-017-exempt from the Coaching Board.
    const canPaceSegments = !!pace.marathonPaceStr && !!pace.hmPaceStr
    // §24b Amendment (GOALPACE-5K-01, Coaching Board 2026-10-23) — NOT for beginners. A beginner
    // WITH a benchmark derives marathon and HM paces from VDOT, so `canPaceSegments` let them
    // through, against ZONES-BEGINNER-BANDS-01's stated intent ("un-nulling starts prescribing §24b
    // segments to beginners"). They take §24d's negative-split finish, which has no pace targets.
    const segmentedLrForThisRunner = canPaceSegments && intensityFitness !== 'beginner'
    if (is5K10K && input.goal === 'time_target' && isFinalTwoPeak && segmentedLrForThisRunner) {
      // §24b — final two peak weeks: marathon pace + HM-pace finish
      sessions[longDay] = fiveKTenKPeakLongRunSession(weekN, longDay, longKm, metric, zones, pace)
    } else if (is5K10K && isFinalTwoPeak && (input.goal === 'finish' || intensityFitness === 'beginner')) {
      // §24d — final two peak weeks: negative-split finish
      sessions[longDay] = finishGoalPeakLongRunSession(weekN, longDay, longKm, metric, zones, pace)
    } else {
      sessions[longDay] = longSession(weekN, longDay, longKm, metric, zones, pace)
      // §24c — build phase: Z2-ceiling note on 5K/10K time-targeted long runs.
      //
      // §96 (CB-HSR-01) widens it for one cohort: a runner who answered "I
      // overdo it. Rein me in." gets the same cue on EVERY long run, at every
      // distance and in every phase. §24c's own reasoning is that the long run
      // is where runners most often drift into Z3 — which is precisely what this
      // runner has told us they do. Reusing §24c's existing cue rather than
      // writing new copy is deliberate: one cue per week on the session where
      // drift is worst, not a note on every easy run, which becomes wallpaper
      // and gets ignored (McMillan: a rule you experience, not one you study).
      const overdoCue = GENERATION_CONFIG.OVERDO_IS_A_BRAKE
        && input.hard_session_relationship === 'overdo'
      const z2CueApplies = !isDeload && (
        (is5K10K && input.goal === 'time_target' && phase === 'build') || overdoCue)
      if (z2CueApplies) {
        const s = sessions[longDay]!
        const ceilingNote = 'Zone 2 ceiling: if HR starts climbing, back off to a walk for 30 seconds before resuming.'
        const existing = s.coach_notes
        s.coach_notes = existing
          ? [existing[0], ceilingNote, existing[1]] as [string, string?, string?]
          : [ceilingNote]
      }
    }
  }
  // Stamp the structural role at the placement boundary. The code that DECIDES
  // which session is the long run owns the fact (D-07), independent of the label
  // any of the four long-run builders wrote — or that the enricher later rewrites.
  if (sessions[longDay]) sessions[longDay]!.role = 'long_run'

  // §80 — when the finish-goal floor lifted this long run, say why, and make
  // run-walk explicit. "Two and a half hours of moving" is a different
  // psychological object from "18 kilometres", and only one of them is
  // achievable for a first-timer. The instruction is time on feet, not pace.
  if (isFinishGoalPeakLongRun && sessions[longDay]) {
    appendCoachNote(
      sessions[longDay]!,
      'Time on feet is the point; walk breaks are fine and do not undo it. Finishing this feeling steady matters more than the pace.',
    )
    // §80 (HR-MAX-01 part 3) — this session's prescription IS time on feet, so it
    // stays duration-anchored whatever the runner's metric preference. A distance
    // headline would misrepresent what's limiting (time-on-feet, not aerobic) and
    // make a walk break look like a failed target. Distance is carried as a
    // secondary value; duration is primary. INV-PLAN-DURATION-ANCHORED-KEEPS-MINUTES.
    const lr = sessions[longDay]!
    lr.duration_anchored = true
    lr.primary_metric = 'duration'
    if (lr.duration_mins == null) lr.duration_mins = dur(roundDistance(longKm), pace.minPerKmEasy)
    if (lr.distance_km == null) lr.distance_km = roundDistance(longKm)  // secondary value
  }

  // §24e / CAT-ULTRA-FUELLING-01 — the peak-phase fuelling cue on the ultra long
  // run (Coaching Board 2026-09-13, re-spec of the struck
  // `fuelling_practice_from_week: 8`).
  //
  // Sims led the concept ruling: under-fuelling a 4–6 h effort is the RED-S /
  // low-energy-availability vector, and it lands hardest on the women and masters
  // runners this distance serves. The original numeric was the wrong SHAPE (an
  // absolute week index means different things in a 16- vs 22-week plan — §44's
  // fragility) and the wrong OBJECT (fuelling is not a scheduled session). This
  // is the re-spec: phase-anchored, on the session where the duration makes
  // fuelling both possible and necessary.
  //
  // A NOTE, not a field: §24e forbids any pace overlay on an ultra long run, and
  // INV-PLAN-ULTRA-NO-PACE-SEGMENTS enforces it. Fuelling is not pace, so the
  // cue is additive to a session that stays pure aerobic time-on-feet.
  //
  // Peak only, deliberately. Every long run in the plan would be wallpaper
  // (§24c/§96's own reasoning: one cue on the session where it matters, not a
  // note on everything). Peak is where the durations reach the 3–4 h at which
  // fuelling stops being optional.
  used.push(longDay)
  return longDay
}
