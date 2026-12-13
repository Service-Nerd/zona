// §81 Amendment 4 (WEEKDAY-OVERRUN-BOUND-01, Coaching Board 2026-11-20; built 2026-12-13).
//
// On a capped weekday, a quality pick whose sized session would run past the cap by more than §81's own tolerance
// (`LONG_RUN_WEEKDAY_OVERRUN_MAINTENANCE_PCT`, no second number per §81 Am. 2) is re-selected from its OWN category
// among the rows that fit. Never shrunk, never re-categorised, never dropped: where no row of its kind fits, the normal
// pick stands and §81 Am. 2's note declares it.
//
// A substitute is never last week's row, and on a capped weekday a fitting pick that repeats last week's row is
// re-picked from the other rows that fit, where one exists. The prototype allowed both repeats and they were the
// whole of its residual defects: at a 30-minute cap one VO2 row fits, so a plan took it five weeks running (a §53
// error), and a forced threshold repeat in peak left the taper repeating another row (a §36 error) that pushed §95's
// deload placement into yielding, which cost 6 plans a quality week (the ruling's condition C1).
//
// The trial pick runs on copies of the rotation state, so only the real pick is recorded in `rowUsage`, `rowLast` and
// §53's pool sizes. A substitute's pool size is the pool it really chose from.
import { GENERATION_CONFIG } from '@/lib/plan/generationConfig'
import { weekdayBudgetFor, WEEKDAY_ORDER } from '@/lib/plan/weekdayOverrunNote'
import { selectCatalogueSession, isHillSession, type SessionCatalogueRow } from '@/lib/plan/sessionCatalogueData'
import type { GeneratorInput } from '@/types/plan'

export type SelectArgs = Parameters<typeof selectCatalogueSession>[0]

/** The bound a structured session may reach on a day capped at `cap` minutes. */
export function weekdayOverrunBound(cap: number): number {
  return cap * (1 + GENERATION_CONFIG.LONG_RUN_WEEKDAY_OVERRUN_MAINTENANCE_PCT / 100)
}

/** The day's cap, on a weekday that has one. §81 caps weekdays only. */
function capFor(day: string, input: Pick<GeneratorInput, 'day_budgets' | 'max_weekday_mins'>): number | undefined {
  return (WEEKDAY_ORDER as readonly string[]).includes(day) ? weekdayBudgetFor(input, day)?.cap : undefined
}

/**
 * The same rule for a path that picks from a RANKED list rather than through the selector (the odd-taper race-specific
 * pick, most specific first): the first row within the bound, else the first row, which then stands and is declared.
 */
export function firstWithinWeekdayCap(
  ranked: SessionCatalogueRow[],
  day: string,
  input: Pick<GeneratorInput, 'day_budgets' | 'max_weekday_mins'>,
  sizeOf: (row: SessionCatalogueRow) => number,
): SessionCatalogueRow | undefined {
  const cap = capFor(day, input)
  if (cap == null) return ranked[0]
  return ranked.find(r => sizeOf(r) <= weekdayOverrunBound(cap)) ?? ranked[0]
}

/**
 * The quality row for `day`. `sizeOf` sizes a row through the one sizer (`makeQualitySession`) and must not write
 * state; `select` is the selector, a parameter only so a test can watch what it is offered. `avoidId` is a row a
 * substitute may not be: the second slot passes the first slot's row, so a substitute never doubles a session in its
 * own week (§93).
 */
export function pickWithinWeekdayCap(
  a: SelectArgs,
  day: string,
  input: Pick<GeneratorInput, 'day_budgets' | 'max_weekday_mins'>,
  sizeOf: (row: SessionCatalogueRow) => number,
  select: typeof selectCatalogueSession = selectCatalogueSession,
  avoidId?: string,
): SessionCatalogueRow | null {
  // Each row is sized once per pick: the sizer is the expensive part, and the trial is a member of its own category.
  const sized = new Map<string, number>()
  const minsOf = (r: SessionCatalogueRow) => sized.get(r.id) ?? (sized.set(r.id, sizeOf(r)), sized.get(r.id)!)
  const cap = capFor(day, input)
  if (cap == null) return select(a)
  // §135's "hills were withheld for your injury" asks what the healthy twin would have been given, and on a capped day
  // the twin's pick goes through THIS rule. The claim is made only when the twin's NORMAL pick is a hill that the rule
  // keeps: a hill re-selected away is not withheld by the injury, and a hill the rule reaches only as a substitute rests
  // on this plan's rotation state, not the twin's (measured: one sampled Achilles plan was stamped while its healthy
  // twin had no hill anywhere). Asked on copies of the state; the selector's own answer is switched off here.
  if (a.excludeHillSessions && a.hillWithheldSink) {
    const copy = (): SelectArgs => ({ ...a, excludeHillSessions: false, hillWithheldSink: undefined,
      rowUsage: a.rowUsage ? new Map(a.rowUsage) : undefined, rowLast: a.rowLast ? new Map(a.rowLast) : undefined,
      poolSizes: undefined })
    const twinNormal = select(copy())
    const twin = pickWithinWeekdayCap(copy(), day, input, minsOf, select, avoidId)
    if (twin && twinNormal && twin.id === twinNormal.id && isHillSession(twin)) a.hillWithheldSink.hillsWithheld = true
    a = { ...a, hillWithheldSink: undefined }
  }
  const bound = weekdayOverrunBound(cap)
  // The trial records the pool the normal pick would have recorded. §53's variety cap is built from those sizes, and a
  // substitute chosen from a filtered list would record a smaller pool and loosen that cap for the whole plan.
  const trialPool: number[] = []
  const trial = select({
    ...a, rowUsage: a.rowUsage ? new Map(a.rowUsage) : undefined, rowLast: a.rowLast ? new Map(a.rowLast) : undefined,
    poolSizes: trialPool, hillWithheldSink: undefined,
  })
  if (!trial) return select(a)
  const lastId = a.rowLast?.get(a.preferredCategory ?? 'any')
  if (trial.id !== lastId && minsOf(trial) <= bound) return select(a)
  const fresh = a.catalogue.filter(r => r.category === trial.category && r.id !== lastId && r.id !== avoidId
    && minsOf(r) <= bound)
  const sub = fresh.length > 0 ? select({ ...a, catalogue: fresh, poolSizes: undefined }) : null
  if (!sub) return select(a)
  a.poolSizes?.push(...trialPool)
  return sub
}
