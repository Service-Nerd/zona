// FREE — infrastructure. ADR-027 B4l (ADR027-B4L-RACE-EVE): the easy-session constructors, as L3's
// shared owner.
//
// 🔑 THREE CONSTRUCTORS, AND THIS MODULE EXISTS SO THAT NOTHING IMPORTS BACK FROM A PASS.
// `protectCrossWeekRaceEve` (planner/raceEveProtection.ts) needs `shakeoutSession`, which needs
// `easySession`, which needs `easyZonePair` — and each of the three keeps callers inside
// `ruleEngine.ts` (2, 3 and 2 respectively). Exporting them from the PASS would have made
// `ruleEngine.ts` import from the module that replaced part of it. The established shape is a
// shared owner both sides import, which is what `planner/longRunAccess.ts` has been since B4e, so
// this is not a new pattern and was not agreed as one.
//
// 📐 PARITY IS GENUINE FOR ALL THREE OF THESE, measured rather than assumed: across the 39,744-input
// `cohortGrid`, `shakeoutSession` produces **66,528 shakeouts in 39,744 plans (100%)** and the easy
// path produces **1,890,180 easy sessions**. ⚠️ The PASS that pulled them out here is the opposite —
// 0 of 39,744 — so B4l's verdict is split and `planner/raceEveProtection.ts` says so in its own header.
//
// ⚠️ `type Day` comes from `@/lib/plan/days`, whose union is character-identical to the private
// copy `ruleEngine.ts` still declares — the same declared substitution B4k made, gated the same way.
// Bodies are otherwise byte-identical to `4b4a9da2`.

import { GENERATION_CONFIG } from '@/lib/plan/generationConfig'
import { dur, roundDistance } from '@/lib/plan/sessionDistance'
import type { PaceGuide } from '@/lib/plan/paceBands'
import type { ZoneTargets } from '@/lib/plan/zones'
import type { Day } from '@/lib/plan/days'
import type { Session } from '@/types/plan'

/**
 * The easy-band zone/HR pair, omitted TOGETHER when nothing is derivable.
 *
 * 🔴 `zone: 'Zone 2'` WAS A HARDCODED LITERAL BESIDE A DERIVED HR (MAXHR-AGE-ABSENT-01). With no
 * age and no max the HR is absent and the literal stayed, which is exactly what §14 Amendment 2
 * forbids in as many words: *"`session.zone` without `session.hr_target` is a label about
 * nothing."* 📐 Measured on the constructed ageless case before the fix: 0 of 55 sessions had an
 * `hr_target` and 48 of 55 still claimed a zone.
 *
 * ⚠️ THE PAIR, ALWAYS — the same rule §84 Amendment 1 exists for, one band down from the quality
 * sessions that already obey it.
 */
export function easyZonePair(zones: ZoneTargets) {
  return zones.easyHR ? { zone: 'Zone 2', hr_target: zones.easyHR } : {}
}

export function easySession(
  weekN: number, day: Day,
  distKm: number, metric: 'distance' | 'duration',
  zones: ZoneTargets, pace: PaceGuide,
  label = 'Easy run — Zone 2',
  rpe = 4,
  notes?: Session['coach_notes'],
): Session {
  // Round to nearest 0.5 km — cleaner display (11.9 → 12.0; 14.7 → 14.5).
  const rounded = roundDistance(distKm)
  return {
    id: `w${weekN}-${day}`,
    type: 'easy', label, detail: null,
    ...(metric === 'distance' ? { distance_km: rounded } : {}),
    duration_mins: dur(rounded, pace.minPerKmEasy),
    primary_metric: metric,
    ...easyZonePair(zones),
    pace_target: pace.easyPaceStr, rpe_target: rpe,
    ...(notes ? { coach_notes: notes } : {}),
  }
}

/**
 * §30 (amended, F14) — the two race-week shakeouts are not the same session.
 * They were emitted identically (4 km, same label, differing only by a stride
 * note), which reads as a copy-paste rather than a plan.
 *
 * `slot` 0 is the earlier one: longer, carries the strides. `slot` 1 is the
 * final run before the race: minimal, and meant to leave the runner wondering
 * whether it was enough.
 */
export function shakeoutSession(
  weekN: number, day: Day, zones: ZoneTargets, pace: PaceGuide, slot: 0 | 1 = 0,
): Session {
  const km = GENERATION_CONFIG.RACE_WEEK_SHAKEOUT_KM[slot]
    ?? GENERATION_CONFIG.RACE_WEEK_SHAKEOUT_KM[0]
  const label = slot === 0 ? 'Easy shakeout' : 'Pre-race shakeout'
  const note = slot === 0
    ? 'Short and relaxed. Wake the legs, nothing more.'
    : 'The last one before race day. Short on purpose: if it feels too easy, that is the point.'
  const session = easySession(weekN, day, km, 'distance', zones, pace, label, 2, [note])
  // MAXHR-AGE-ABSENT-01 — §78's shakeout keeps its Z1 claim only while it has a Z1 NUMBER.
  if (zones.shakeoutHR) session.zone = 'Zone 1'
  else delete session.zone
  if (zones.shakeoutHR) session.hr_target = zones.shakeoutHR
  else delete session.hr_target
  session.role = 'shakeout'   // structural, label-independent (see sessionRole.ts)
  return session
}
