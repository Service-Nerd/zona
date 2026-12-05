import { SCORE_WEIGHTS, VERDICT_BANDS } from '@/lib/coaching/constants'
import type { Session } from '@/types/plan'

export type Verdict = 'nailed' | 'close' | 'off_target' | 'concerning'

export interface SessionScoreInput {
  session: Session
  actualDistKm: number
  actualAvgHr: number | null
  actualAvgSpeedMs: number         // m/s from Strava average_speed
  hrInZonePct: number | null       // from HR stream
  efValue: number | null
  efBaseline: number | null
}

export interface SessionScoreResult {
  hrDisciplineScore: number | null  // null = no HR data available (not a bad score)
  // §108 Amendment 1, extended to this axis by HK-ZERO-DISTANCE-RUN-01 — NULL when the
  // run's distance was never measured (an indoor or treadmill run). Nullable so the
  // compiler forces every consumer to handle "we did not measure this" rather than
  // rendering a fabricated number, which is the mechanism that ruling praised.
  distanceScore:     number | null
  paceScore:         number
  efScore:           number
  // §108 Amendment 1 (Coaching Board 2026-09-13) — NULL when HR is unmeasured.
  // Nullable deliberately: the type IS the mechanical check, so every consumer is
  // forced by the compiler to handle "we did not measure this" rather than
  // silently rendering a fabricated number.
  totalScore:        number | null
  verdict:           Verdict | null
}

/** All inputs are pre-validated. Returns deterministic 0–100 scores. */
export function scoreSession(input: SessionScoreInput): SessionScoreResult {
  const hrDisciplineScore = computeHRScore(input)
  const distanceScore     = computeDistanceScore(input)
  const paceScore         = computePaceScore(input)
  const efScore           = computeEFScore(input)

  // §108 Amendment 1 — NO composite when the HR axis is unmeasured.
  //
  // This previously substituted 75 ("CLOSE") for the axis carrying HALF the
  // weight, so 37.5 of every no-HR score was invented. Measured in production
  // 2026-09-13: 12 of 126 scored runs (9.5%) had no HR at all, and SEVEN of
  // those were told **"nailed"** — a verdict about intensity discipline on a run
  // where intensity was never observed. §108 gives that axis 0.50 precisely
  // "because it is the only axis that speaks to intensity distribution, which is
  // the product's entire thesis"; defaulting it to a pass asserts the thesis was
  // satisfied when nothing measured it.
  //
  // It also inverted the incentive: the SAME run scored 41 ("off target") with a
  // monitor showing poor discipline and 69 ("close") with no monitor at all.
  // Not wearing the strap was worth 28 points, while the coach note told the
  // runner to wear it.
  //
  // Renormalising over the remaining axes was REJECTED by the board: it would
  // make a no-HR score MORE confident, not less. The honest output is no number.
  // Same principle as §107 — a session may not prescribe work it does not record.
  // HK-ZERO-DISTANCE-RUN-01 — the composite declines when EITHER weighted axis is
  // unmeasured, not only HR. Same reasoning, same ruling (§108 Am. 1).
  const totalScore = hrDisciplineScore === null || distanceScore === null
    ? null
    : Math.round(
        hrDisciplineScore * SCORE_WEIGHTS.hr_discipline +
        distanceScore     * SCORE_WEIGHTS.distance +
        paceScore         * SCORE_WEIGHTS.pace +
        efScore           * SCORE_WEIGHTS.ef
      )

  return {
    hrDisciplineScore,
    distanceScore,
    paceScore,
    efScore,
    totalScore,
    verdict: totalScore === null ? null : deriveVerdict(totalScore),
  }
}

function computeHRScore({ session, actualAvgHr, hrInZonePct }: SessionScoreInput): number | null {
  // Prefer stream-based zone % if available
  if (hrInZonePct !== null) {
    return Math.round(Math.min(100, hrInZonePct))
  }
  // Fallback: single avg HR point vs ceiling parsed from hr_target string e.g. "< 145 bpm"
  if (actualAvgHr !== null && session.hr_target) {
    const ceiling = parseHRCeiling(session.hr_target)
    if (ceiling !== null) {
      const breach = actualAvgHr - ceiling
      if (breach <= 0)  return 100
      if (breach <= 5)  return 80
      if (breach <= 10) return 60
      if (breach <= 15) return 40
      return 20
    }
  }
  return null // no HR data — caller uses 75 neutral only for total score
}

/** Parses ceiling from strings like "< 145 bpm", "135–145 bpm", "155–165 bpm" */
export function parseHRCeiling(hrTarget: string): number | null {
  // Range: "155–165 bpm" → upper bound 165
  const rangeMatch = hrTarget.match(/(\d+)[–\-](\d+)/)
  if (rangeMatch) return parseInt(rangeMatch[2])
  // Ceiling: "< 145 bpm"
  const ceilMatch = hrTarget.match(/<\s*(\d+)/)
  if (ceilMatch) return parseInt(ceilMatch[1])
  return null
}

function computeDistanceScore({ session, actualDistKm }: SessionScoreInput): number | null {
  const planned = session.distance_km
  if (!planned || planned === 0) return 75 // duration-primary session — neutral
  // 🔴 HK-ZERO-DISTANCE-RUN-01 (2026-10-08) — NULL WHEN THE RUN'S DISTANCE WAS NEVER
  // MEASURED, following §108 Amendment 1 rather than inventing a number for it.
  //
  // `/api/health/ingest` now accepts a run with no distance (an indoor or treadmill run:
  // ADR-011 makes HealthKit the SOR and §80 makes time on feet the prescription). Those
  // rows reach here as `actualDistKm = 0` — `(activity.distance_m ?? 0) / 1000` — and the
  // ratio arithmetic below would return **20, the worst band, for a run that HAS no
  // distance to compare.**
  //
  // ⚠️ §108 Am. 1 ruled exactly this shape for the HR axis: substituting a neutral for an
  // unmeasured axis meant "37.5 of every no-HR score was invented", and SEVEN no-HR runs
  // were told **"nailed"**. It also recorded that renormalising was REJECTED, because it
  // makes an unmeasured score MORE confident. *"The honest output is no number."*
  //
  // ⚠️ 75 WOULD REPEAT THE DEFECT THAT RULING NAMED, so this returns null and the
  // composite declines, exactly as it does for HR. **Nullable deliberately: the type IS
  // the mechanical check.**
  //
  // 🏃 ROUTED TO THE COACHING BOARD FOR RATIFICATION, not permission — §108 Am. 1 is
  // explicit for HR and silent on distance, and extending a principle is the board's.
  // If they rule a neutral instead, it is one line.
  if (!actualDistKm) return null
  const ratio = actualDistKm / planned
  if (ratio >= 0.95 && ratio <= 1.10) return 100
  if (ratio >= 0.85 && ratio <  0.95) return 80
  if (ratio >  1.10 && ratio <= 1.20) return 80
  if (ratio >= 0.70 && ratio <  0.85) return 50
  if (ratio >  1.20)                  return 50
  return 20
}

function computePaceScore({ session, actualAvgSpeedMs }: SessionScoreInput): number {
  if (!session.pace_target) return 75
  const target = parsePaceTarget(session.pace_target)
  if (!target) return 75
  const actualSecPerKm = 1000 / actualAvgSpeedMs
  const { loSec, hiSec } = target

  if (actualSecPerKm >= loSec && actualSecPerKm <= hiSec) return 100
  // Too fast (lower sec/km = faster)
  if (actualSecPerKm < loSec) {
    const over = (loSec - actualSecPerKm) / loSec
    if (over <= 0.05) return 80
    if (over <= 0.10) return 60
    return 30
  }
  // Too slow
  const under = (actualSecPerKm - hiSec) / hiSec
  if (under <= 0.05) return 80
  if (under <= 0.15) return 60
  return 40
}

function computeEFScore({ efValue, efBaseline }: SessionScoreInput): number {
  if (efValue === null || efBaseline === null || efBaseline === 0) return 75
  const changePct = ((efValue - efBaseline) / efBaseline) * 100
  if (changePct >= 3)   return 100
  if (changePct >= 0)   return 90
  if (changePct >= -3)  return 80
  if (changePct >= -8)  return 60
  if (changePct >= -15) return 40
  return 20
}

function deriveVerdict(score: number): Verdict {
  if (score >= VERDICT_BANDS.nailed)     return 'nailed'
  if (score >= VERDICT_BANDS.close)      return 'close'
  if (score >= VERDICT_BANDS.off_target) return 'off_target'
  return 'concerning'
}

/** Parses "5:30–6:00/km" or "5:30/km" into seconds/km bounds */
function parsePaceTarget(pace: string): { loSec: number; hiSec: number } | null {
  const rangeMatch = pace.match(/(\d+):(\d+)[–\-](\d+):(\d+)/)
  if (rangeMatch) {
    const lo = parseInt(rangeMatch[1]) * 60 + parseInt(rangeMatch[2])
    const hi = parseInt(rangeMatch[3]) * 60 + parseInt(rangeMatch[4])
    return { loSec: lo, hiSec: hi }
  }
  const singleMatch = pace.match(/(\d+):(\d+)/)
  if (singleMatch) {
    const sec = parseInt(singleMatch[1]) * 60 + parseInt(singleMatch[2])
    return { loSec: sec * 0.95, hiSec: sec * 1.05 }
  }
  return null
}
