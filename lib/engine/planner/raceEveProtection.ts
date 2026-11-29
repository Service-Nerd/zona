// FREE — infrastructure. ADR-027 B4l (ADR027-B4L-RACE-EVE): §39 Amendment 1's cross-week race-eve
// protection, as L3's own pass.
//
// 🔴 PARITY IS WORTHLESS FOR THIS PASS AND THE REASON IS STRUCTURAL, NOT A SAMPLING ACCIDENT.
// 📐 It reaches **0 of 39,744 `cohortGrid` plans**. `RACE_EVE_PROTECTED_DAYS` is 1, so the loop
// runs once with `idx = indexOf(raceDay) - 1`, and `idx >= 0` short-circuits every weekday except
// **Monday** — the only day whose eve falls in the PREVIOUS week. The grid's six race dates are all
// Saturdays or Sundays (**19,872 each, 0 Mondays**), so the whole pass is a no-op across it, and the
// parity grid pins its dates too.
//
// ✅ **It is NOT uncovered, and I checked before claiming it was.** `lib/plan/mondayRaceEve.test.ts`
// (MONDAY-RACE-EVE-LONG-RUN-01, 2026-11-22) generates four Monday-race runners through
// `generateRulePlan` and validates them — 5 cases. That suite plus byte-identity against
// `4b4a9da2` is this brick's evidence; an IDENTICAL parity run is not.
// 📐 **Boston Marathon is a Monday.** This is live code for real runners that no corpus reaches.
//
// ⚠️ TWO DECLARED SUBSTITUTIONS; the body is otherwise byte-identical.
//   · `type Day` from `@/lib/plan/days` (as B4k).
//   · **`DAY_INDEX[d]` → `DAY_ORDER.indexOf(d)`, and this one was FORCED.** `DAY_INDEX` is
//     `ruleEngine.ts`-private with three callers left behind, and ARCH-ENG-001 forbids an L3 module
//     importing from the engine it replaces — so the choice was to substitute or to COPY, and a
//     copy would make `DAY-ORDER-COPIES-01` worse by adding another encoding. The two agree **on
//     all seven days of the union** (`DAY_ORDER` is mon…sun; `DAY_INDEX` maps mon:0…sun:6) and an
//     arm asserts that rather than trusting this sentence. ⚠️ **They do NOT agree off the union,
//     and the first cut of this header said "by construction" with no qualifier** — `-1` where the
//     table gives `undefined`, which turns a no-op into rewriting the wrong day. A `< 0` refusal
//     at the top closes it; the claim is now the narrow one that is true.

import { GENERATION_CONFIG } from '@/lib/plan/generationConfig'
import { DAY_ORDER, type Day } from '@/lib/plan/days'
import { isLongRun } from '@/lib/plan/sessionRole'
import { roundDistance } from '@/lib/plan/sessionDistance'
import { sumWeeklyKm } from '@/lib/engine/planner/deliveredVolume'
import { computeLongRunHrs } from '@/lib/engine/planner/longRunAccess'
import { shakeoutSession } from './easySessionBuild'
import type { PaceGuide } from '@/lib/plan/paceBands'
import type { ZoneTargets } from '@/lib/plan/zones'
import type { Session, Week } from '@/types/plan'

/**
 * MONDAY-RACE-EVE-LONG-RUN-01 (hotfix, 2026-11-22; Coaching Board ADR027-B3-RAISED-LIST-01 ruled INCORRECT).
 *
 * §39 Am. 1 protects race eve on ANY weekday: no session within `RACE_EVE_PROTECTED_DAYS` of race day may exceed §30's
 * shakeout cap. The race-week builder enforces that inside race week only, so a race early in the week (a Monday race)
 * left the PREVIOUS week's session on race eve untouched: measured, the long run (63–85 min) the day before the race in
 * 4 of 37 golden plans. §77 already names the remedy: the preceding week carries the priming. So a session over the cap
 * on a protected day of the previous week becomes §30's race-eve shakeout with strides. That week's long run is not
 * moved: the only days left before it are two or more days out, and §26 asks for no fatigue-adding session that close.
 */
export function protectCrossWeekRaceEve(weeks: Week[], zones: ZoneTargets, pace: PaceGuide): void {
  const raceIdx = weeks.findIndex(w => Object.values(w.sessions ?? {}).some(s => s?.type === 'race'))
  if (raceIdx < 1) return
  const raceDay = (Object.keys(weeks[raceIdx].sessions) as Day[]).find(d => weeks[raceIdx].sessions[d]?.type === 'race')
  if (!raceDay) return
  const prev = weeks[raceIdx - 1]
  // 🔴 THE ONE PLACE THE FORCED SUBSTITUTION IS *NOT* EQUIVALENT, CLOSED RATHER THAN ARGUED AWAY
  // (code review). `DAY_INDEX[d]` on a key outside the union gives `undefined`, so `undefined - k`
  // is `NaN`, `NaN >= 0` is false, and `DAY_ORDER[7 + NaN]` is `undefined` — the loop no-ops.
  // `DAY_ORDER.indexOf(d)` gives **-1**, so `idx` is -2 and `DAY_ORDER[5]` is `'sat'`: the previous
  // week's SATURDAY would be rewritten as a shakeout. `raceDay` arrives through an `as Day[]` cast,
  // so the compiler is not the guard here. Unreachable from the single caller today (the engine
  // builds these weeks), and it stays unreachable by construction rather than by luck.
  const raceDayIdx = DAY_ORDER.indexOf(raceDay)
  if (raceDayIdx < 0) return
  const cap = GENERATION_CONFIG.RACE_WEEK_SHAKEOUT_MAX_MINS
  let changed = false
  for (let k = 1; k <= GENERATION_CONFIG.RACE_EVE_PROTECTED_DAYS; k++) {
    const idx = raceDayIdx - k
    if (idx >= 0) continue                          // inside race week: the race-week builder owns it
    const day = DAY_ORDER[7 + idx]
    const s = prev.sessions[day]
    if (!s || s.type === 'rest' || s.type === 'race') continue   // the same sessions the race-eve check judges
    const mins = s.duration_mins ?? (s.distance_km != null ? s.distance_km * pace.minPerKmEasy : 0)
    if (mins <= cap && !isLongRun(s)) continue
    const shake = shakeoutSession(prev.n, day, zones, pace, 0)
    // §30's cap binds the shakeout itself, as the race-week builder's enforceCap does (a slow runner's 4 km is > 35 min).
    if (shake.duration_mins != null && shake.duration_mins > cap) {
      const ratio = cap / shake.duration_mins
      shake.duration_mins = cap
      if (shake.distance_km != null) shake.distance_km = roundDistance(shake.distance_km * ratio)
    }
    // §28 allows strides on ONE easy run a week and never the day after quality. The race-eve priming (§30, §77) takes
    // the week's stride note when it can; otherwise the week keeps the strides it already has.
    const before = prev.sessions[DAY_ORDER[(DAY_ORDER.indexOf(day) + 6) % 7]]
    if (before?.type !== 'quality') {
      for (const d of DAY_ORDER) {
        const other = prev.sessions[d]
        if (!other?.coach_notes) continue
        // The label names the strides it carried (STRIDE-VISIBILITY-01); it must lose them with the note (code review).
        if (other.coach_notes.some(note => !!note && /strides/i.test(note)) && other.label) other.label = other.label.replace(/ \+ (hill strides|strides)/, '')
        const kept = other.coach_notes.filter(note => !!note && !/strides/i.test(note))
        if (kept.length) other.coach_notes = kept as Session['coach_notes']
        else delete other.coach_notes   // the schema wants at least one note when the field is present
      }
      shake.coach_notes = [shake.coach_notes?.[0] ?? 'Short and relaxed. Wake the legs, nothing more.', '4×100m strides at 5K effort, full recovery between.']
    }
    // A duration-anchored runner keeps duration-anchored sessions (§79's beginner default).
    if (s.primary_metric === 'duration') { shake.primary_metric = 'duration'; delete shake.distance_km; if (s.duration_anchored) shake.duration_anchored = true }
    prev.sessions[day] = shake
    changed = true
  }
  if (changed) {
    prev.weekly_km = sumWeeklyKm(prev.sessions, pace)
    prev.long_run_hrs = computeLongRunHrs(prev.sessions, pace)   // every pass that edits sessions restates it (code review)
  }
}
