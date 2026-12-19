// RECAL-GOAL-REACH-02 board evidence, sitting 2026-12-19. READ-ONLY, in memory. Run: NODE_ENV=production npx tsx <this>  (VARIANT=capped for the minutes-capped transplant).
// RECAL-GOAL-REACH-02 / -DECLINE-01 board evidence. READ-ONLY, generates in memory.
import { generateRulePlan } from '@/lib/plan/ruleGeneration'
import { applyRecalibration } from '@/lib/engine/planner/recalibration'
import { gateViolations } from '@/lib/engine/gate'
import { estimateRaceSeconds, formatRaceTime } from '@/lib/plan/aerobicEstimate'
import { benchmarkVdot } from '@/lib/plan/benchmarkCheck'
import { slowGoalDates } from '@/lib/plan/slowGoalGrid'
import type { GeneratorInput, Plan, Session } from '@/types/plan'

const NOW = new Date()
const { planStart, benchmarkDate } = slowGoalDates(NOW)
const GEN = NOW.toISOString().slice(0, 10)
const gen = (i: GeneratorInput) => generateRulePlan(i, 'paid', planStart, undefined, GEN)
const withheld = (p: Plan) => !!p.meta.goal_pace_withheld

const cases: Array<{ input: GeneratorInput; label: string }> = []
const BENCH_10K = ['0:45:00', '0:50:00', '0:55:00', '1:00:00']
const GAPS = [-0.02, 0.02, 0.04, 0.06, 0.08, 0.10]
for (const dist of [21.1, 42.2]) for (const t10 of BENCH_10K) for (const gap of GAPS) for (const days of [4, 5]) for (const lvl of ['intermediate', 'experienced'] as const) {
  const v = benchmarkVdot({ distance_km: 10, time: t10 })!
  const target = formatRaceTime(Math.round(estimateRaceSeconds(v, dist) * (1 - gap)))
  const raceDate = new Date(planStart); raceDate.setDate(raceDate.getDate() + (dist > 30 ? 18 : 14) * 7 - 1)
  cases.push({ label: `${dist}|${t10}|gap${gap}|d${days}|${lvl}`, input: {
    athlete_name: 'T', race_name: 'R', age: 40, goal: 'time_target', target_time: target, terrain: 'road',
    benchmark: { type: 'race', distance_km: 10, time: t10, benchmark_date: benchmarkDate },
    race_date: raceDate.toISOString().slice(0, 10), race_distance_km: dist, training_age: '2-5yr', days_available: days,
    current_weekly_km: dist > 30 ? 40 : 30, longest_recent_run_km: dist > 30 ? 18 : 14,
    user_declared_level: lvl, recent_quality_training: 'regular', injury_history: [],
  } as unknown as GeneratorInput })
}

const RAMP = /RAMP|STEP|INCREASE|JUMP|LOADING|DELOAD/
const slotKey = (s?: Session) => s ? `${s.catalogue_id ?? s.type}|${s.lr_segment_pace ?? ''}|${s.pace_target ?? ''}` : '-'
const mins = (s?: Session) => s?.duration_mins ?? null

const out = { cases: 0, refused: 0, recal: 0, byDir: {} as Record<string, any> }
for (const c of cases) {
  let P: Plan
  try { P = gen(c.input) } catch { out.refused++; continue }
  out.cases++
  const rawV = benchmarkVdot({ distance_km: 10, time: (c.input.benchmark as any).time })!
  for (const W of [5, 9]) for (const d of [0.04, 0.02, -0.02, -0.04]) {
    const trial = { type: 'race', distance_km: 5, time: formatRaceTime(Math.round(estimateRaceSeconds(rawV * (1 + d), 5))), benchmark_date: GEN } as any
    let R: Plan, T: Plan
    try { R = applyRecalibration(P, trial, W, NOW) } catch { continue }
    try { T = gen({ ...c.input, benchmark: trial }) } catch { continue }
    out.recal++
    const dir = d > 0 ? 'improve' : 'decline'
    const b = (out.byDir[`${dir} W${W}`] ??= { n: 0, flips: 0, swaps: 0, more: 0, moreMax: 0, less: 0, same: 0, deltas: [] as number[], noMins: 0, slotMismatch: 0, weekCountDiff: 0, introduced: {} as Record<string, number>, plansWithRamp: 0, plansWithAny: 0, tIntro: {} as Record<string, number> })
    b.n++
    if (withheld(R) === withheld(T)) continue
    b.flips++
    if (T.weeks.length !== R.weeks.length) { b.weekCountDiff++; continue }
    const X: Plan = JSON.parse(JSON.stringify(R))
    for (const w of X.weeks) {
      if (w.n < W) continue
      const tw = T.weeks.find(x => x.n === w.n)!
      for (const day of Object.keys({ ...w.sessions, ...tw.sessions })) {
        const r = (w.sessions as any)[day] as Session | undefined, t = (tw.sessions as any)[day] as Session | undefined
        if (slotKey(r) === slotKey(t)) continue
        const Q = (x?: Session) => !!x && (['quality','tempo','intervals','hard','race'].includes(x.type as string) || !!x.lr_segment_pace)
        if (!Q(r) && !Q(t)) continue          // easy and plain long runs are never transplanted
        if (!r || !t) { b.slotMismatch++; continue }
        if ((r.lr_segment_pace || t.lr_segment_pace) && (r.distance_km ?? null) !== (t.distance_km ?? null)) b.lrDistDiff = (b.lrDistDiff ?? 0) + 1
        b.kinds = b.kinds ?? {}; const k = `${r.type}${r.lr_segment_pace ? '+MP' : ''}->${t.type}${t.lr_segment_pace ? '+MP' : ''}`; b.kinds[k] = (b.kinds[k] ?? 0) + 1
        b.swaps++
        const mr = mins(r), mt = mins(t)
        if (mr == null || mt == null) b.noMins++
        else { const dd = mt - mr; b.deltas.push(dd); if (dd > 0) { b.more++; b.moreMax = Math.max(b.moreMax, dd) } else if (dd < 0) b.less++; else b.same++ }
        if (process.env.VARIANT === 'capped') {
          if (r.lr_segment_pace || t.lr_segment_pace) {
            // keep R's long run (distance untouched), move only the finish to T's pace if both carry one
            if (r.lr_segment_pace && t.lr_segment_pace) { (w.sessions as any)[day] = { ...r, lr_segment_pace: t.lr_segment_pace, coach_notes: t.coach_notes }; b.lrPaceOnly = (b.lrPaceOnly ?? 0) + 1 }
            else b.lrShapeKept = (b.lrShapeKept ?? 0) + 1
            continue
          }
          if (mt != null && mr != null && mt > mr) { b.keptLonger = (b.keptLonger ?? 0) + 1; continue }
          b.applied = (b.applied ?? 0) + 1
        }
        ;(w.sessions as any)[day] = t
      }
    }
    X.meta.goal_pace_reach = T.meta.goal_pace_reach ? { ...T.meta.goal_pace_reach, from_week: W } as any : undefined
    X.meta.goal_pace_withheld = T.meta.goal_pace_withheld
    X.meta.difficulty_note = T.meta.difficulty_note
    const seen = new Set(gateViolations(R, c.input, 'saved').map(v => `${v.code}|${v.week}`))
    const intro = gateViolations(X, c.input, 'saved').filter(v => !seen.has(`${v.code}|${v.week}`))
    if (intro.length) b.plansWithAny++
    if (intro.some(v => RAMP.test(v.code))) b.plansWithRamp++
    if (!b.ex) { const e = intro.find(v => /REACHABLE|LR-PROGRESSION|RACE-SPECIFIC-EXPOSURE|DELIVERED-RAMP/.test(v.code)); if (e) b.ex = `${c.label} ${e.code} wk${e.week}: ${(e as any).detail ?? (e as any).message ?? ''}`.slice(0, 300) }
    for (const v of intro) b.introduced[`${v.code}:${v.severity}`] = (b.introduced[`${v.code}:${v.severity}`] ?? 0) + 1
    const tSeen = new Set(gateViolations(T, { ...c.input, benchmark: trial }, 'saved').map(v => v.code))
    for (const v of intro) if (tSeen.has(v.code)) b.tIntro[v.code] = (b.tIntro[v.code] ?? 0) + 1
  }
}
for (const b of Object.values(out.byDir) as any[]) { b.deltas.sort((a: number, z: number) => a - z); b.deltaRange = b.deltas.length ? [b.deltas[0], b.deltas[b.deltas.length - 1]] : null; delete b.deltas }
console.log(JSON.stringify(out, null, 1))
