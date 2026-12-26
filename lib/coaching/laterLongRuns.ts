// EASE-TRIMS-HOLD-BACK-01 — §112 Amendment 4. The one owner of a weekly change that reaches LATER weeks: which long runs
// come down, by how much, and how that is written onto the plan and taken off again.
import { isLongRun } from '@/lib/plan/sessionRole'
import { scaleSessionAnchors } from '@/lib/plan/scaleSessionAnchors'
import { sessionKmSelfPaced } from '@/lib/plan/sessionDistance'
import { sessionFloorsFor } from '@/lib/plan/sessionFloors'
import { GENERATION_CONFIG } from '@/lib/plan/generationConfig'
import { findWeekByN } from '@/lib/plan/weekResolution'
import { DAY_ORDER, type Day } from '@/lib/plan/days'
import type { Violation } from '@/lib/plan/invariants'
import type { Plan, Session, Week } from '@/types/plan'

/** One later long run, as it was and as it becomes. Stored on the adjustment row, so an undo can take it back. */
export interface LaterLongRun { weekN: number; day: Day; date: string; before: Session; after: Session }

export const LATER_LONG_RUN_NOTE = 'Held back a little. The long run before it was shortened, and this keeps the step up fair.'

const STEP_RULE = 'INV-PLAN-LR-PROGRESSION-CAP'

function dateOf(monday: string, day: Day): string {
  const d = new Date(`${monday}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + DAY_ORDER.indexOf(day))
  return d.toISOString().slice(0, 10)
}

const longDayOf = (week: Week) => DAY_ORDER.find(d => { const s = week.sessions[d]; return !!s && isLongRun(s) })
export function longRunDayPassed(week: Week, nowIso: string): boolean {
  const day = longDayOf(week)
  return !!day && dateOf(week.date, day) < nowIso.slice(0, 10)
}

/** `before`, one rounding step shorter than `now`, in the unit the run is set in. Null when it cannot get shorter. */
function stepDown(before: Session, now: Session, floorKm: number): Session | null {
  const by = before.distance_km != null ? GENERATION_CONFIG.DISTANCE_ROUNDING_PRECISION_KM : GENERATION_CONFIG.LATER_LONG_RUN_STEP_MINS
  const [full, cur] = before.distance_km != null ? [before.distance_km, now.distance_km] : [before.duration_mins, now.duration_mins]
  if (!full || cur == null) return null
  const size = (Math.ceil(cur / by - 1e-6) - 1) * by
  const next = size > 0 ? scaleSessionAnchors(before, size / full) : null
  return next && (sessionKmSelfPaced(next) ?? 0) >= floorKm ? next : null
}

/**
 * The later long runs, each held back only until the step up to it is one §45 allows. `cut` is the plan with this week already
 * changed; `errorsOf` is the plan check, so the rule itself decides what a fair step is. Null when nothing needs holding or it
 * cannot be done: a build-up block repeats its runs, so holding one back does not work there (Coaching Board 2026-12-25).
 */
export function holdLaterLongRuns(plan: Plan, cut: Plan, weekN: number, errorsOf: (p: Plan) => readonly Violation[],
  noted: (before: Session, after: Session, line: string) => Session): LaterLongRun[] | null {
  const stepErrors = (p: Plan) => errorsOf(p).filter(v => v.code === STEP_RULE && !v.unverified && v.week > weekN)
  const already = new Set(stepErrors(plan).map(v => v.week))
  const floor = sessionFloorsFor(plan.meta?.generator_input?.longest_recent_run_km).long
  const work = structuredClone(cut)
  const held = new Map<number, LaterLongRun>()
  // Ends: every turn makes one run shorter, and a run stops at its floor.
  for (;;) {
    const at = stepErrors(work).map(v => v.week).filter(n => !already.has(n)).sort((a, b) => a - b)[0]
    if (at == null) break
    const week = findWeekByN(work.weeks, at)
    const day = week && longDayOf(week)
    if (!week || !day || week.phase === 'base_build') return null
    const now = week.sessions[day] as Session, before = held.get(at)?.before ?? now
    const shorter = stepDown(before, now, floor)
    if (!shorter) return null
    const after = noted(before, shorter, LATER_LONG_RUN_NOTE)
    week.sessions[day] = after
    held.set(at, { weekN: at, day, date: dateOf(week.date, day), before, after })
  }
  return held.size ? Array.from(held.values()).sort((a, b) => a.weekN - b.weekN) : null
}

/** Key order is not kept by the database, so it is not compared. */
const canon = (v: unknown): string => JSON.stringify(v, (_, x) =>
  x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x) ?? 'undefined'
/** In the unit the run is set in: a pace update moves the minutes of a run set in distance, and it is still the same run. */
const sameSize = (a: Session, b: Session) => a.distance_km != null || b.distance_km != null ? a.distance_km === b.distance_km : a.duration_mins === b.duration_mins

const RACE_PACE_LINE = /^(?:Middle|Final) \d+% /
function notesFrom(run: Session, from: Session, to: Session): (string | undefined)[] | undefined {
  const same = (x: string | undefined, y: string | undefined) => x === y || (!!x && !!y && x.match(RACE_PACE_LINE)?.[0] === y.match(RACE_PACE_LINE)?.[0] && RACE_PACE_LINE.test(x))
  return to.coach_notes?.map(line => {
    const now = run.coach_notes?.find(n => same(n, line)), was = from.coach_notes?.find(n => same(n, line))
    // Its share is still true; the kilometres in brackets are the other size's.
    return now && was && now !== was ? now.replace(/ \(≈[^)]*\)/, '') : line
  })
}

/**
 * Put the held runs on the plan (`apply`) or take them off (`undo`). Mutates `plan`. Only the fields the hold changed move, so
 * new paces set in between are kept. A run that is no longer the size the hold left it, or whose day has passed, is left alone.
 */
export function writeLaterLongRuns(plan: Plan, later: readonly LaterLongRun[], way: 'apply' | 'undo', nowIso: string): void {
  for (const l of later) {
    const week = findWeekByN(plan.weeks, l.weekN)
    const run = week?.sessions[l.day] as Session | undefined
    const [from, to] = way === 'apply' ? [l.before, l.after] : [l.after, l.before]
    if (!week || !run || !isLongRun(run) || !sameSize(run, from) || l.date < nowIso.slice(0, 10)) continue
    const next = { ...run } as Record<string, unknown>, a = from as unknown as Record<string, unknown>, b = to as unknown as Record<string, unknown>
    for (const k of Array.from(new Set([...Object.keys(a), ...Object.keys(b)]))) {
      if (canon(a[k]) === canon(b[k])) continue
      if (canon(next[k]) !== canon(a[k])) {
        // A pace update rewrote a race-pace line: that line is kept, the rest are the ones being written.
        if (k === 'coach_notes') next[k] = notesFrom(run, from, to)
        // The minutes moved with it too: they follow the distance.
        else if (k === 'duration_mins' && run.duration_mins != null && from.distance_km && to.distance_km) next[k] = Math.round(run.duration_mins * to.distance_km / from.distance_km)
        continue
      }
      if (b[k] === undefined) delete next[k]
      else next[k] = b[k]
    }
    week.sessions[l.day] = next as unknown as Session
  }
}

/** The held runs off a stored row's `trigger_detail`. A row without them, or with a malformed one, holds none. */
export function laterLongRunsOf(detail: unknown): LaterLongRun[] {
  const list = (detail as { later_long_runs?: unknown } | null)?.later_long_runs
  if (!Array.isArray(list)) return []
  const ok = (l: LaterLongRun) => !!l && typeof l.weekN === 'number' && DAY_ORDER.includes(l.day) && typeof l.date === 'string' && !!l.before && !!l.after
  return list.every(ok) ? list as LaterLongRun[] : []
}
