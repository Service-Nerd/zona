// PRERUN-BAND-TYPE-UNUSED-01: what each past run was MEANT to be, so "last 5 similar easy runs" holds easy runs (§58).
//
// `run_analysis.session_type` is the plan's raw type, and a long run is stored as `easy` there (INV-CLASS). Only the
// plan the run was done on can tell the two apart: the live plan, or the archived copy the row's week belonged to.

import { coachingSessionType, copyKeys } from '@/lib/engine'
import type { Plan } from '@/types/plan'
import type { RunRecord } from '@/lib/analysis/runHistory'

/** One run linked to a session. `session_completions` holds these for a runner with no analysis (free tier). */
export interface RunLink {
  strava_activity_id: number | string | null
  apple_health_uuid:  string | null
  week_n:             number | null
  session_day:        string | null
  created_at:         string
  superseded_at:      string | null
}

/** An analysed run also has the type it was scored as, its share of that session's zones, and the split it was read from. */
export interface AnalysedRunRow extends RunLink {
  session_type:       string | null
  hr_in_zone_pct:     number | null
  hr_pct_z1:          number | null
  hr_pct_z2:          number | null
  hr_pct_z3:          number | null
  hr_pct_z4_5:        number | null
}

export interface ArchivedPlan { archived_at: string; plan_json: Plan | null }
export interface RunnerPlans { live: Plan | null; archived: readonly ArchivedPlan[] }

/** A run, its coaching role (`long` for a long run), and the analyses that say so. */
export interface TypedRun { run: RunRecord; role: string; analyses: AnalysedRunRow[] }

const DAY_MS = 86_400_000

/** The plans a link's `week_n` may count in: the live one unless the row was replaced, then each archived after it. */
function plansFor(a: RunLink, plans: RunnerPlans): (Plan | null)[] {
  const written = Date.parse(a.created_at)
  const after = plans.archived.filter(p => Date.parse(p.archived_at) >= written)
    .sort((x, y) => Date.parse(x.archived_at) - Date.parse(y.archived_at)).map(p => p.plan_json)
  // A rebuild leaves rows live when the new plan has no such week, so a live row falls back to the archive too.
  return a.superseded_at ? after : [plans.live, ...after]
}

/** The role of the linked session, in the first of those plans whose week of that number is the week it was run in. */
function plannedRole(run: RunRecord, a: RunLink, plans: RunnerPlans): string | null {
  const isItsWeek = (date: string) => {
    // Week 4 of one plan is not week 4 of the next. A day's slack each side: the week starts on a local date.
    const daysIn = (run.startDate.getTime() - Date.parse(`${date}T00:00:00Z`)) / DAY_MS
    return daysIn >= -1 && daysIn < 8
  }
  const week = plansFor(a, plans).flatMap(p => p?.weeks ?? []).find(w => w.n === a.week_n && isItsWeek(String(w.date).slice(0, 10)))
  const session = a.session_day ? (week?.sessions as Record<string, unknown> | undefined)?.[a.session_day] : null
  return session ? coachingSessionType(session as never) : null
}

/** Null, never a guess, when a run stamped `easy` cannot be told from a long run. */
function roleOf(run: RunRecord, a: AnalysedRunRow, plans: RunnerPlans): string | null {
  // Any other stamp is already the role, and outranks a plan that has been edited since.
  if (a.session_type && a.session_type !== 'easy') return a.session_type
  const planned = plannedRole(run, a, plans)
  if (a.session_type === 'easy' && planned !== 'easy' && planned !== 'long') return null
  return planned
}

function byRun<T extends RunLink>(rows: readonly T[]): (run: RunRecord) => T[] {
  const byKey = new Map<string, T[]>()
  for (const a of rows) for (const k of copyKeys(a)) byKey.set(k, [...(byKey.get(k) ?? []), a])
  return run => Array.from(new Set(run.keys.flatMap(k => byKey.get(k) ?? [])))
}

/**
 * The runs whose role is known. A run never linked to a session has none and is left out, and so is a hand log:
 * it almost never has a heart rate (2 of 40), which is what the card reports. A completion speaks only for a
 * run with no analysis: an analysis that disagrees with the plan must not be overruled by the plan again.
 */
export function typedRuns(
  history: readonly RunRecord[], analyses: readonly AnalysedRunRow[], completions: readonly RunLink[], plans: RunnerPlans,
): TypedRun[] {
  const analysesOf = byRun(analyses), completionsOf = byRun(completions)
  return history.flatMap(run => {
    const rows = analysesOf(run).map(a => ({ a, role: roleOf(run, a, plans) }))
    const role = rows.length
      ? rows.find(r => r.role)?.role
      : completionsOf(run).map(c => plannedRole(run, c, plans)).find(r => r)
    return role ? [{ run, role, analyses: rows.filter(r => r.role === role).map(r => r.a) }] : []
  })
}
