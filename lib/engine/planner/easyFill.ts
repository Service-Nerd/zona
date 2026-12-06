// FREE — infrastructure. ADR-027 B4q (ADR027-B4Q-EASY-FILL): §9's easy-run fill, as L3's own pass.
//
// 🔑 FIFTH SEAM OUT OF `buildWeekSessions`, and the one that corrected the plan's own metric. B4o
// established choosing by CLOSURE SURFACE; this brick found that surface alone ranks wrong, because
// it ignores what a seam RETURNS:
//   seam              lines   in   out
//   0. volume           215   14    9   <- low in, NINE out: harder than it looks
//   1. long run         196   19    2
//   4. easy (this)      119   16    0
//   2. quality          272   37    0   <- still last, still a redesign
// 📐 Seams 2 and 4 need NOTHING downstream: they are procedures over `sessions`, like
// `planner/timeTrialStrides.ts`. Volume's surface of 14 hides a NINE-value return shape, so it is
// harder than easy despite looking easier — which is the opposite of the published order.
//
// 🔴 AND THE BANNER BOUNDARIES ARE NOT THE SEAM BOUNDARIES. Measured by banner this seam read 22
// values; cut where the easy fill actually ends it reads 16. The difference is B4o's own
// `applyTimeTrialAndStrides` call, which sits after the fill and inside the same banner, dragging
// `phase`, `isDeload`, `isRaceWeek`, `longDay`, `fitness` and `excludeHighTissueStress` into the
// count. A seam's boundary moves as earlier bricks land, and the number moves with it.
//
// ⚠️ SO THESE NUMBERS ARE AN UPPER BOUND AND `tsc` IS THE MEASUREMENT. The scan now has FOUR known
// defects, all found by using it — and this line said THREE while the fourth was named 50 lines
// below it, added after the header was written: a parameter with a DEFAULT was invisible to its regex (B4o), an
// enclosing local was tracked BY NAME with no scope analysis so a re-declared name read as external
// (B4o), and a short ARROW-FUNCTION PARAMETER that happens to match an earlier name is counted too
// (`s` here, from `.reduce((sum, s) => …)`). Lexing scope needs a parser. `tsc` has corrected the
// signature on all five bricks, which is the honest division of labour: the scan RANKS, the compiler
// MEASURES.
//
// ⚠️ Byte-identity is not the proof (see `planner/raceWeek.ts`); `verify:parity` is.

import { DAY_ORDER, dayGap, type Day } from '@/lib/plan/days'
import { waterFillEasyKm } from '@/lib/plan/easyDistribution'
import { weekdayBudgetFor } from '@/lib/plan/weekdayOverrunNote'
import { roundDistance, sessionKmOrZero } from '@/lib/plan/sessionDistance'
import { easySession } from './easySessionBuild'
import type { SessionFloors } from '@/lib/plan/sessionFloors'
import type { PaceGuide } from '@/lib/plan/paceBands'
import type { ZoneTargets } from '@/lib/plan/zones'
import type { GeneratorInput, Session } from '@/types/plan'

/**
 * CoachingPrinciples §9 — fill the week's remaining slots with easy runs.
 *
 * Re-derives the easy volume from the slots and volume ACTUALLY left, so a
 * quality session that failed to place returns its freed volume to the easy
 * runs rather than losing it. Mutates `sessions` and `used`; returns nothing.
 */
export function fillEasyRuns(a: {
  sessions: Partial<Record<Day, Session>>
  used: Day[]
  weekN: number
  weeklyKm: number
  easyKm: number
  daysAvailable: number
  longKm: number
  minDist: SessionFloors
  minRatio: number
  precision: number
  blocked: Set<Day>
  injuryVolumeCapped: boolean
  input: GeneratorInput
  metric: 'distance' | 'duration'
  zones: ZoneTargets
  pace: PaceGuide
}): void {
  const { sessions, used, weekN, weeklyKm, longKm, minDist, minRatio, precision,
    blocked, injuryVolumeCapped, input, metric, zones, pace, daysAvailable } = a
  // ⚠️ `easyKm` is REASSIGNED by this pass, and 0 references to it survive the cut, so it is a
  // local here rather than an in/out parameter. `tsc` is what said so — the scan reports reads,
  // not writes, and the fourth defect it has shown is that DESTRUCTURED declarations are invisible
  // to its regex, which is how B4p's own `daysAvailable` went missing from this seam's count.
  let easyKm = a.easyKm
  // ── 4. Easy runs (fill remaining slots) ───────────────────────────────────
  // Re-derive easyKm based on ACTUAL remaining slots and remaining volume.
  // Why re-derive: the upfront easyKm assumed all planned quality/strength
  // slots would be placed. When one fails (e.g. qual2 with no eligible day),
  // the freed slot is filled by an easy run — and the freed volume should
  // flow to that easy run, not be lost.
  //
  // Constraints (CoachingPrinciples §9):
  //   • Floor: every placed easy session is at least MIN_SESSION_DISTANCE_KM.easy.
  //     Below this, the session is too short to be coaching-meaningful.
  //   • Ceiling: easy must not exceed longKm / LONG_RUN_MIN_RATIO_VS_EASY —
  //     the long run is always the longest run of the week. If the freed volume
  //     would invert this, cap easy at the ratio limit and let the week run
  //     slightly under target volume rather than break the principle.
  //
  // The floors are self-consistent: minDist.long / minRatio = 5/1.25 = 4 =
  // minDist.easy, so the cap and floor never collide.
  const remainingSlots = daysAvailable - used.length
  // DELOAD-INVERSION-01 part 2b — how many easy runs to actually place. Normally
  // all remaining slots; for an INJURY-CAPPED week it is trimmed to what the
  // ceiling supports (below), dropping the excess to rest days.
  let easyToPlace = remainingSlots
  // Hoisted so the Stage B budget-weighted redistribution below can read them
  // (they were block-locals when the easy split was uniform).
  let remainingVolume = 0
  let easyCap = Infinity
  if (remainingSlots > 0) {
    // 🔴 THIS DOES NOT MIRROR `sumWeeklyKm`, AND THE COMMENT SAYING SO WAS FALSE (B4c).
    // It excludes `strength || rest` and NOT `race`, which the owner has excluded since §121.
    // ⚠️ THE DIVERGENCE IS CORRECT: §121's ruling is explicitly "DISPLAY AND TOTALS ONLY … nothing
    // placed in race week moves", so mirroring the owner here would change PLACEMENT and breach the
    // ruling's own scope. It cannot fire either way — race week RETURNS before this pass runs, so a
    // race session is never present when this is summed. **Safe by an early return that nothing
    // connected to it**, which `deliveredVolume.test.ts` now pins, because removing that return
    // would count a marathon here and leave race week with no easy runs.
    // ⚠️ This said `if (isRaceWeek) { … return sessions }` "897 lines above", which was true inline
    // and is now wrong twice: B4m made it a one-line `return buildRaceWeekSessions(…)` and B4q moved
    // THIS code into another file. 🔑 And the property is stronger here than it ever was inline:
    // this module cannot see `isRaceWeek` at all, because it is not one of its parameters.
    // What IS shared with the owner: distance metric reads `distance_km`, duration metric converts
    // `duration_mins` back to km via easy pace, and strength carries no volume.
    const placedKm = Object.values(sessions).reduce((sum, s) => {
      if (!s || s.type === 'strength' || s.type === 'rest') return sum
      return sum + sessionKmOrZero(s, pace.minPerKmEasy)
    }, 0)
    remainingVolume = Math.max(0, weeklyKm - placedKm)
    // DELOAD-INVERSION-01 part 2b (§12, Coaching Board 2026-09-06) — on an
    // injury-capped week the injury cap is a DELIVERED ceiling. The long run
    // (§52-protected) and count-capped quality are already placed; flooring EVERY
    // remaining easy slot at minDist.easy over-sums a low budget and breaks the
    // cap at delivery (the +36% sawtooth). So cap the NUMBER of easy runs to what
    // the ceiling budget supports at the floor, dropping the rest to rest days —
    // a reduced-but-whole week (McMillan), never the long run (§52). At least one
    // easy run is always kept so the week is not just long + quality. Healthy
    // weeks are untouched (Hutchinson scope): they keep all slots and may run
    // slightly over, which §52 already governs as lopsided → maintenance.
    if (injuryVolumeCapped) {
      const supported = Math.max(1, Math.floor(remainingVolume / minDist.easy))
      easyToPlace = Math.min(remainingSlots, supported)
    }
    // Cap rounded DOWN so post-round easyKm cannot exceed longKm/minRatio.
    // (`roundDistance` uses round-nearest and could otherwise lift easy across the cap,
    // breaking the long-vs-easy invariant by 0.5 km on the boundary.)
    easyCap = Math.floor((longKm / minRatio) / precision) * precision
    const naturalRounded = roundDistance(remainingVolume / Math.max(1, easyToPlace))
    easyKm = Math.max(Math.min(naturalRounded, easyCap), minDist.easy)
  }

  // Day-spacing heuristic: at each step, pick the candidate day whose minimum
  // gap to ANY already-used day is largest. Spreads runs across the week
  // instead of stacking them. (Bug fix: prior version filled in fixed
  // easyPreferred order, producing back-to-back runs when blocked days
  // narrowed the candidate pool — e.g. tue+thu blocked → fri/sat/sun consecutive.)
  // Place `easyToPlace` easy runs (all remaining slots, unless an injury-capped
  // week trimmed the count above). Unused days stay rest — a reduced-but-whole
  // week on a capped week (§12/§52, DELOAD-INVERSION-01).
  // Collect the easy days first (same max-spacing selection), THEN size them —
  // so Stage B can water-fill the fixed easy volume across them by budget. The
  // selection is identical to the old in-loop placement: spacing is scored
  // against the days already taken (used ∪ easy-days-so-far).
  const easyDays: Day[] = []
  while (easyDays.length < easyToPlace && (used.length + easyDays.length) < daysAvailable) {
    const taken: Day[] = [...used, ...easyDays]
    const candidates = DAY_ORDER.filter(d => !blocked.has(d) && !taken.includes(d))
    if (candidates.length === 0) break
    let best: Day = candidates[0]
    let bestScore = -1
    for (const c of candidates) {
      const score = taken.length === 0 ? 7 : Math.min(...taken.map(u => dayGap(c, u)))
      if (score > bestScore) {
        bestScore = score
        best = c
      }
    }
    easyDays.push(best)
  }

  // UX-WIZARD-01 Stage B item 4 — REDISTRIBUTION. Without per-day budgets every
  // easy day gets the uniform `easyKm` exactly as before (byte-identical,
  // verify:parity). With them, water-fill the same fixed easy volume across the
  // days weighted by each day's room, so a roomy day absorbs what a tight day
  // cannot hold instead of that volume being trimmed away. The per-day ceiling
  // is min(§9 long-vs-easy cap, this day's budget in km); weekends carry no
  // weekday cap and are bounded by §9 alone. The weekly total is unchanged.
  let easyKmForDay: (d: Day) => number = () => easyKm
  if (input.day_budgets && easyDays.length > 0) {
    const weekdayKeys = new Set<Day>(['mon', 'tue', 'wed', 'thu', 'fri'])
    const ceilOf = (d: Day): number => {
      // WEEKDAY-BUDGET-BYPASSERS-01: the day's cap from its one owner, not a hand-rolled copy of the precedence.
      const budgetMin = weekdayKeys.has(d) ? weekdayBudgetFor(input, d)?.cap : undefined
      const budgetKm = budgetMin != null && pace.minPerKmEasy > 0 ? budgetMin / pace.minPerKmEasy : Infinity
      return Math.min(easyCap, budgetKm)
    }
    const km = waterFillEasyKm(easyDays.map(ceilOf), remainingVolume, minDist.easy, precision)
    const byDay = new Map<Day, number>(easyDays.map((d, i) => [d, km[i]]))
    easyKmForDay = (d) => byDay.get(d) ?? easyKm
  }

  for (const d of easyDays) {
    sessions[d] = easySession(weekN, d, easyKmForDay(d), metric, zones, pace)
    used.push(d)
  }
}
