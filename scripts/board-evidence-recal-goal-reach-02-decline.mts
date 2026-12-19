// RECAL-GOAL-REACH-DECLINE-01 board evidence, sitting 2026-12-19. READ-ONLY, in memory. Run: NODE_ENV=production npx tsx <this>  (AMEND=1 also re-prices race-pace sessions and ignores the Am. 2 clause it would amend).
import { generateRulePlan } from '@/lib/plan/ruleGeneration'
import { applyRecalibration } from '@/lib/engine/planner/recalibration'
import { gateViolations } from '@/lib/engine/gate'
import { estimateRaceSeconds, formatRaceTime } from '@/lib/plan/aerobicEstimate'
import { benchmarkVdot } from '@/lib/plan/benchmarkCheck'
import { slowGoalDates } from '@/lib/plan/slowGoalGrid'
import type { Plan, Session } from '@/types/plan'
const NOW = new Date(); const { planStart, benchmarkDate } = slowGoalDates(NOW); const GEN = NOW.toISOString().slice(0, 10)
const gen = (i: any) => generateRulePlan(i, 'paid', planStart, undefined, GEN)
const res: any = { flips: 0, finishesRepriced: 0, openingsRepriced: 0, minutesChanged: 0, sessionsChanged: 0, plansClean: 0, intro: {} as Record<string, number>, ex: [] as string[] }
for (const dist of [21.1, 42.2]) for (const t10 of ['0:45:00', '0:50:00', '0:55:00', '1:00:00']) for (const gap of [-0.02, 0.02, 0.04, 0.06, 0.08, 0.10]) for (const days of [4, 5]) for (const lvl of ['intermediate', 'experienced']) {
  const v = benchmarkVdot({ distance_km: 10, time: t10 })!
  const rd = new Date(planStart); rd.setDate(rd.getDate() + (dist > 30 ? 18 : 14) * 7 - 1)
  const input: any = { athlete_name: 'T', race_name: 'R', age: 40, goal: 'time_target', target_time: formatRaceTime(Math.round(estimateRaceSeconds(v, dist) * (1 - gap))), terrain: 'road',
    benchmark: { type: 'race', distance_km: 10, time: t10, benchmark_date: benchmarkDate }, race_date: rd.toISOString().slice(0, 10), race_distance_km: dist, training_age: '2-5yr', days_available: days,
    current_weekly_km: dist > 30 ? 40 : 30, longest_recent_run_km: dist > 30 ? 18 : 14, user_declared_level: lvl, recent_quality_training: 'regular', injury_history: [] }
  const P = gen(input)
  for (const W of [5, 9]) for (const d of [-0.02, -0.04]) {
    const trial: any = { type: 'race', distance_km: 5, time: formatRaceTime(Math.round(estimateRaceSeconds(v * (1 + d), 5))), benchmark_date: GEN }
    const R = applyRecalibration(P, trial, W, NOW), T = gen({ ...input, benchmark: trial })
    if (!!R.meta.goal_pace_withheld || !T.meta.goal_pace_withheld) continue
    res.flips++
    const X: Plan = JSON.parse(JSON.stringify(R))
    for (const w of X.weeks) {
      if (w.n < W) continue
      const tw = T.weeks.find(x => x.n === w.n)!
      for (const day of Object.keys(w.sessions)) {
        const s = (w.sessions as any)[day] as Session, t = (tw.sessions as any)[day] as Session | undefined
        if (!s) continue
        const before = JSON.stringify(s)
        if (s.lr_segment_pace && (s.catalogue_id === 'mp_long_run' || s.catalogue_id === 'hm_pace_long_run')) {
          const own = T.weeks.flatMap(x => Object.values(x.sessions)).find((y: any) => y?.catalogue_id === s.catalogue_id && y.lr_segment_pace)?.lr_segment_pace
          if (own) { const old = s.lr_segment_pace; s.lr_segment_pace = own; s.coach_notes = s.coach_notes?.map(n => n?.split(old).join(own)); res.finishesRepriced++ }
        }
        if (process.env.AMEND && s.stimulus === 'race_pace' && !s.lr_segment_pace && s.pace_target) {
          const own = T.weeks.flatMap(x => Object.values(x.sessions)).find((y: any) => (y?.catalogue_id === 'mp_long_run' || y?.catalogue_id === 'hm_pace_long_run') && y.lr_segment_pace)?.lr_segment_pace
          if (own) { const old = s.pace_target; const str = JSON.stringify(s).split(old).join(own); Object.assign(s, JSON.parse(str)); res.rpRepriced = (res.rpRepriced ?? 0) + 1 }
        }
        if (s.type === 'race' && s.race_opening_pace && t?.type === 'race') { s.race_opening_pace = t.race_opening_pace; s.coach_notes = t.coach_notes; res.openingsRepriced++ }
        if (JSON.stringify(s) !== before) { res.sessionsChanged++; if ((JSON.parse(before) as Session).duration_mins !== s.duration_mins) res.minutesChanged++ }
      }
    }
    X.meta.goal_pace_reach = { ...(T.meta.goal_pace_reach as any), from_week: W }
    X.meta.goal_pace_withheld = T.meta.goal_pace_withheld
    X.meta.difficulty_note = T.meta.difficulty_note
    const seen = new Set(gateViolations(R, input, 'saved').map(v => `${v.code}|${v.week}`))
    const intro = gateViolations(X, input, 'saved').filter(v => !seen.has(`${v.code}|${v.week}`))
      .filter(v => !(process.env.AMEND && v.message === 'still rehearses goal pace: race-pace session'))
    if (!intro.length) res.plansClean++
    for (const v of intro) { res.intro[`${v.code}:${v.severity}`] = (res.intro[`${v.code}:${v.severity}`] ?? 0) + 1; if (res.ex.length < 4) res.ex.push(`${dist}|${t10}|${gap}|W${W}|d${d} ${v.code} wk${v.week}: ${JSON.stringify(v).slice(0, 260)}`) }
  }
}
console.log(JSON.stringify(res, null, 1))
