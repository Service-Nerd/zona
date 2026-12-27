// PRERUN-BAND-TYPE-UNUSED-01: what each past run was MEANT to be, so "last 5 similar easy runs" holds easy runs (§58).
//
// `run_analysis.session_type` is the plan's raw type, and a long run is stored as `easy` there (INV-CLASS). Only the
// plan the run was done on can tell the two apart: the live plan, or the archived copy the row's week belonged to.

import { coachingSessionType, copyKeys } from '@/lib/engine'
import type { Plan } from '@/types/plan'
import type { RunRecord } from '@/lib/analysis/runHistory'

/** One analysed run: which session it was linked to, its share of that session's zones, and the split that was read from. */
export interface AnalysedRunRow {
  strava_activity_id: number | string | null
  apple_health_uuid:  string | null
  session_type:       string | null
  week_n:             number | null
  session_day:        string | null
  created_at:         string
  superseded_at:      string | null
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

/** The plan this row's `week_n` counts in: the live one, or the first archived after the row was written. */
function planOf(a: AnalysedRunRow, plans: RunnerPlans): Plan | null {
  if (!a.superseded_at) return plans.live
  const written = Date.parse(a.created_at)
  const after = plans.archived.filter(p => Date.parse(p.archived_at) >= written)
  return after.sort((x, y) => Date.parse(x.archived_at) - Date.parse(y.archived_at))[0]?.plan_json ?? null
}

function plannedRole(run: RunRecord, a: AnalysedRunRow, plans: RunnerPlans): string | null {
  const week = planOf(a, plans)?.weeks?.find(w => w.n === a.week_n)
  const session = a.session_day ? (week?.sessions as Record<string, unknown> | undefined)?.[a.session_day] : null
  if (!week || !session) return null
  // Week 4 of one plan is not week 4 of the next. A day's slack each side: the week starts on a local date.
  const daysIn = (run.startDate.getTime() - Date.parse(`${week.date}T00:00:00Z`)) / DAY_MS
  if (!(daysIn >= -1 && daysIn < 8)) return null
  return coachingSessionType(session as never)
}

/** Null, never a guess, when a run stamped `easy` cannot be told from a long run. */
function roleOf(run: RunRecord, a: AnalysedRunRow, plans: RunnerPlans): string | null {
  // Any other stamp is already the role, and outranks a plan that has been edited since.
  if (a.session_type && a.session_type !== 'easy') return a.session_type
  const planned = plannedRole(run, a, plans)
  if (a.session_type === 'easy' && planned !== 'easy' && planned !== 'long') return null
  return planned
}

/** The runs whose role is known. A run never linked to a session has none and is left out. */
export function typedRuns(
  history: readonly RunRecord[], analyses: readonly AnalysedRunRow[], plans: RunnerPlans,
): TypedRun[] {
  const byKey = new Map<string, AnalysedRunRow[]>()
  for (const a of analyses) for (const k of copyKeys(a)) byKey.set(k, [...(byKey.get(k) ?? []), a])
  return history.flatMap(run => {
    const rows = Array.from(new Set(run.keys.flatMap(k => byKey.get(k) ?? [])))
      .map(a => ({ a, role: roleOf(run, a, plans) }))
    const role = rows.find(r => r.role)?.role
    return role ? [{ run, role, analyses: rows.filter(r => r.role === role).map(r => r.a) }] : []
  })
}
