// SWAP-TO-EASY-REFUSED-REST-01 — the one owner of "this week's runs are made shorter" on the reshape path.
//
// Four builders in `planAdjustment.ts` did it by hand: they cut `distance_km` and left `duration_mins`, skipped a run set
// in minutes, went under §9's floor, and left the easy runs too close to the shortened long run, so the plan check refused
// the offer. Both anchors move here (`scaleSessionAnchors`), a run is never cut below its floor or raised to it, and the
// easy runs beside a shortened long run are held at long ÷ 1.25 (§9 Am. 2).
import { isLongRun, isShakeout } from '@/lib/plan/sessionRole'
import { sessionKmSelfPaced } from '@/lib/plan/sessionDistance'
import { scaleSessionAnchors, withDetailKm } from '@/lib/plan/scaleSessionAnchors'
import { sessionFloorsFor } from '@/lib/plan/sessionFloors'
import { GENERATION_CONFIG } from '@/lib/plan/generationConfig'
import type { Plan, Session } from '@/types/plan'

export interface EaseRunsOptions {
  factor: number
  /** Which runs are cut. The easy-run hold applies either way. */
  runs: 'long' | 'easy' | 'long_and_easy'
  plan: Pick<Plan, 'meta'> | null
  /** Days (0 = Monday) already answered: never rewritten. */
  settled?: ReadonlySet<number>
  /** The builder's own words for a run it shortened; null keeps the run's notes. */
  note: (before: Session, after: Session) => string | null
  /** §45 Am. 4: stamp the long run so next week's step is read from its planned size. Worn out or a load spike only (§112 Am. 3). */
  markSoftened?: boolean
}

export const isEasyRun = (s: Session) => s.type === 'easy' && !s.walk_run_level && !isLongRun(s) && !isShakeout(s)
const downTo = (n: number, step: number) => Math.floor(n / step + 1e-6) * step

function shorten(s: Session, factor: number, floorKm: number): Session {
  const km = sessionKmSelfPaced(s)
  // Already at or under the floor: leave it. Scaling to the floor would make it longer.
  if (km != null && km <= floorKm) return s
  return scaleSessionAnchors(s, km == null ? factor : Math.max(factor, floorKm / km))
}

/** The easy run, no longer than the long run ÷ §9's ratio, in the unit the easy run is set in. */
function heldBeside(s: Session, long: Session): Session {
  const ratio = GENERATION_CONFIG.LONG_RUN_MIN_RATIO_VS_EASY
  if (s.distance_km != null) {
    if (long.distance_km == null || s.distance_km * ratio <= long.distance_km + 0.01) return s
    const km = Math.round(downTo(long.distance_km / ratio, 0.1) * 10) / 10
    return withDetailKm({ ...s, distance_km: km, ...(s.duration_mins != null && { duration_mins: Math.round(s.duration_mins * km / s.distance_km) }) })
  }
  if (s.duration_mins == null || long.duration_mins == null || s.duration_mins * ratio <= long.duration_mins) return s
  return { ...s, duration_mins: Math.floor(long.duration_mins / ratio) }
}

/** The same array positions back; an untouched run is the same object. */
export function easeRuns(week: readonly Session[], o: EaseRunsOptions): Session[] {
  const floors = sessionFloorsFor(o.plan?.meta?.generator_input?.longest_recent_run_km)
  const open = (i: number) => !o.settled?.has(i)
  const cut = week.map((s, i) => {
    // A walk-run session's minutes ARE its level (§117): a shorter one is not a session the ladder has.
    if (!open(i) || s.walk_run_level) return s
    if (isLongRun(s)) {
      if (o.runs === 'easy' || s.trimmed) return s   // once a week, whichever trigger asked first (§112 Am. 2)
      const after = shorten(s, o.factor, floors.long)
      if (after === s) return s
      const share = (s.distance_km != null ? after.distance_km! / s.distance_km : after.duration_mins! / s.duration_mins!)
      return { ...after, trimmed: true as const, ...(o.markSoftened && { softened_to: share }) }
    }
    // An easy run too: once a week, whichever trigger asked first (§112 Am. 5).
    if (o.runs === 'long' || s.trimmed || !isEasyRun(s)) return s
    const after = shorten(s, o.factor, floors.easy)
    return after === s ? s : { ...after, trimmed: true as const }
  })
  const li = cut.findIndex(s => isLongRun(s))
  const long = li >= 0 && cut[li] !== week[li] ? cut[li] : null
  return cut.map((s, i) => {
    // §9's ratio may bring an easy run down again when the long run is cut second (§112 Am. 5, rule 3).
    const held = long && open(i) && isEasyRun(s) ? heldBeside(s, long) : s
    if (held === week[i]) return held
    const after = held === s ? s : { ...held, trimmed: true as const }
    const note = o.note(week[i], after)
    return note ? { ...after, coach_notes: [note] as [string] } : after
  })
}
