// PLAN-REVEAL-COACH-INTRO-RESTATE-01 (2026-12-15) — the figures the plan reveal already shows, and whether Kit's
// coach intro repeats them.
//
// On the founder's plan the intro restated 35 → 64 km, the 28 km long run and "4 days", every one already on the
// same screen (the plan card, the readback). The prompt is now handed these figures and asked to say what they MEAN;
// this module is the measurement, because a rule in a prompt is not a constraint. It never rejects an intro (a
// repeated number is noise, not harm): `enrich()` records how many it found, so the rate is countable.
//
// ⚠️ ONE OWNER FOR BOTH SIDES: the prompt lists `onScreenFigures(...)` and the detector checks the same list, so
// the two cannot disagree about what "on screen" means.

import type { Plan, GeneratorInput } from '@/types/plan'
import type { DistanceUnits } from '@/lib/format'
import { formatDistance } from '@/lib/format'
import { planScale } from '@/lib/plan/planScale'
import { weeksWithoutStatedDistance } from '@/lib/plan/sessionDistance'
import { stagedRaceOf, stagedDisplay } from '@/lib/plan/stagedRacePlan'

export type ScreenFigureKind = 'weeks' | 'biggest_week' | 'total' | 'longest_run' | 'days' | 'current_weekly' | 'checkpoint_target'

export interface ScreenFigure {
  kind: ScreenFigureKind
  /** As the runner reads it on screen, e.g. "64km", "3h 07", "4 days". */
  shown: string
  /** The bare number the detector looks for, in the runner's units. Hours for a duration. */
  value: number
  /** Minutes part of a duration (longest run only). */
  minutes?: number
}

/** The plan reveal's figures, under the SAME conditions the reveal renders them: `PlanHeroMetrics` (a staged plan shows
 *  weeks to the race and its checkpoint target instead), the total line (`showTotalLine` in GeneratePlanScreen: not
 *  staged, a longest run exists, every week states a distance), and the readback (days, current volume). */
export function onScreenFigures(plan: Plan, input: GeneratorInput, units: DistanceUnits): ScreenFigure[] {
  const out: ScreenFigure[] = []
  const dist = (kind: ScreenFigureKind, km: number | null | undefined, exact = false) => {
    const shown = formatDistance(km, units, exact ? { exact: true } : {})
    const value = shown ? parseFloat(shown) : NaN
    if (shown && Number.isFinite(value) && value > 0) out.push({ kind, shown, value })
  }
  const weeksFig = (n: number) => { if (n > 0) out.push({ kind: 'weeks', shown: `${n} ${n === 1 ? 'week' : 'weeks'}`, value: n }) }

  const staged = stagedRaceOf(plan)
  const view = stagedDisplay(plan)
  const scale = planScale(plan, units)
  if (staged && view) {
    weeksFig(view.totalWeeks)
    dist('checkpoint_target', staged.door_km, true)
  } else {
    weeksFig(plan.weeks?.length ?? 0)
    const weekly = (plan.weeks ?? []).map(w => w.weekly_km ?? 0)
    if (weekly.length) dist('biggest_week', Math.max(...weekly))
    if (scale?.hardestRun) {
      const m = /^(\d+)h\s*(\d+)?$/.exec(scale.hardestRun.trim())
      const mins = /^(\d+)\s*min$/.exec(scale.hardestRun.trim())
      if (m) out.push({ kind: 'longest_run', shown: scale.hardestRun, value: Number(m[1]), minutes: Number(m[2] ?? 0) })
      else if (mins) out.push({ kind: 'longest_run', shown: scale.hardestRun, value: 0, minutes: Number(mins[1]) })
      if (weeksWithoutStatedDistance(plan) === 0) {
        const v = parseFloat(scale.totalDistance)
        if (Number.isFinite(v)) out.push({ kind: 'total', shown: scale.totalDistance, value: v })
      }
    }
  }

  if (input.days_available) out.push({ kind: 'days', shown: `${input.days_available} days`, value: input.days_available })
  dist('current_weekly', input.current_weekly_km)
  return out
}

const ONES = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve',
  'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen']
/** 1–39 as words ("twenty-three" and "twenty three"): plan lengths run to ~30 weeks. */
const WORD: Record<number, string> = Object.fromEntries(Array.from({ length: 39 }, (_, i) => {
  const n = i + 1
  if (n < 20) return [n, ONES[n]]
  const tens = n < 30 ? 'twenty' : 'thirty'
  return [n, n % 10 ? `${tens}[\\s-]${ONES[n % 10]}` : tens]
}))
const esc = (n: number) => String(n).replace('.', '\\.')

/** Each on-screen figure the intro states again. Matches the number with its unit, never a bare digit, so "Zone 2"
 *  or "4:00" (a goal time, not on the card) is not a restatement. */
export function restatedFigures(intro: string, figures: ScreenFigure[]): ScreenFigureKind[] {
  const text = intro.toLowerCase()
  const hit: ScreenFigureKind[] = []
  for (const f of figures) {
    let re: RegExp
    switch (f.kind) {
      case 'weeks':
        re = new RegExp(`(?<![\\w.])(${esc(f.value)}${WORD[f.value] ? `|${WORD[f.value]}` : ''})[\\s-]+weeks?\\b`)
        break
      case 'days': {
        // The weekly schedule only ("4 days a week", "four runs per week", "a 4-day week"), so "take two days easy
        // after the long run" is not counted (code review).
        const n = `(${esc(f.value)}${WORD[f.value] ? `|${WORD[f.value]}` : ''})`
        re = new RegExp(`(?<![\\w.])${n}[\\s-]+(training\\s+)?(days?|runs?|sessions?)\\s+(a|per|each)\\s+week|(?<![\\w.])${n}-day\\s+(training\\s+)?weeks?\\b`)
        break
      }
      case 'longest_run': {
        const mm = String(f.minutes ?? 0).padStart(2, '0')
        re = f.value > 0
          ? new RegExp(`(?<![\\d.])${f.value}\\s*(hours?\\b|hrs?\\b|h(?![a-z]))${f.minutes ? `\\s*0?${f.minutes}\\b` : '(\\s*0?0)?(?![\\s:]*\\d)'}|(?<![\\d.])${f.value}:${mm}\\b`)
          : new RegExp(`(?<![\\d.])${f.minutes}\\s*(min|minutes?)\\b`)
        break
      }
      default:
        re = new RegExp(`(?<![\\d.])${esc(f.value)}\\s*(km|kilomet|mi\\b|miles?)`)
    }
    if (re.test(text)) hit.push(f.kind)
  }
  return hit
}
