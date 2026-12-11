// planAdjustments.ts — §135 (WIZARD-ADJUSTED-FOR-YOU-01): the single owner of what a plan
// adjustment SAYS to the runner, and of which injury labels triggered it.
//
// The planner stamps `meta.adjustments` where each rule fires (`buildPlan.ts`); this module only
// words them. Coaching Board 2026-12-11: a line says what the plan does and why, never what it
// prevents, and exists only for a stamp. Design Board 2026-12-11: it sits on the answer row it
// came from in "Built from your answers", and the closed summary names it.
import { GENERATION_CONFIG } from './generationConfig'
import { hasInjuryKeyword, VOLUME_CAPPED_INJURY_KEYWORDS } from './injuryScope'
import { hasHillRestrictingInjury } from './neuromuscular'
import type { PlanAdjustment } from '@/types/plan'

/** The runner's own history entries that match §21's hill list. */
export function hillRestrictingInjuries(history: readonly string[] | null | undefined): string[] {
  // Through §21's owner, one entry at a time, so the stamp can never name a different list.
  return (history ?? []).filter(i => hasHillRestrictingInjury([i]))
}

/** The runner's own history entries that match §2's volume-cap list. */
export function volumeCappedInjuries(history: readonly string[] | null | undefined): string[] {
  return (history ?? []).filter(i => VOLUME_CAPPED_INJURY_KEYWORDS.some(k => hasInjuryKeyword([i], k)))
}

/** "knee", "Achilles", "knee and Achilles". Stored labels are lower case; Achilles is a name. */
function injuryPhrase(injuries: readonly string[]): string {
  const words = injuries.map(i => i.trim().toLowerCase().replace(/_/g, ' ').replace(/\bachilles\b/, 'Achilles').replace(/\bitb\b/, 'ITB'))
  return words.length <= 1 ? (words[0] ?? '') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`
}

/** The answer-row line for one adjustment. */
export function adjustmentLine(a: PlanAdjustment): string {
  switch (a.kind) {
    case 'masters_recovery': {
      const why = `because you're ${GENERATION_CONFIG.MASTERS_AGE_THRESHOLD} or over.`
      if (a.standard_recovery_weeks === 0) return `${a.recovery_weeks === 1 ? 'A recovery week' : `${a.recovery_weeks} recovery weeks`}, ${why}`
      return `${a.recovery_weeks} recovery week${a.recovery_weeks === 1 ? '' : 's'} instead of ${a.standard_recovery_weeks}, ${why}`
    }
    case 'no_hills':
      return `No hill sessions, for your ${injuryPhrase(a.injuries)}.`
    case 'weekly_cap':
      return `Weekly distance builds more slowly, for your ${injuryPhrase(a.injuries)}.`
  }
}

/** The wizard step each adjustment explains. */
const STEP_OF: Record<PlanAdjustment['kind'], 'injuries' | 'birth-year'> = {
  masters_recovery: 'birth-year',
  no_hills: 'injuries',
  weekly_cap: 'injuries',
}

/** Lines keyed by the readback step they sit under, in stamp order. */
export function adjustmentLinesByStep(adjustments: readonly PlanAdjustment[] | null | undefined): Record<string, string> {
  const out: Record<string, string[]> = {}
  for (const a of adjustments ?? []) (out[STEP_OF[a.kind]] ??= []).push(adjustmentLine(a))
  return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, v.join(' ')]))
}

/** The closed readback's clause, e.g. "adjusted for your knee and age". Null when nothing was. */
export function adjustmentSummaryClause(adjustments: readonly PlanAdjustment[] | null | undefined): string | null {
  const subjects: string[] = []
  for (const a of adjustments ?? []) {
    if (a.kind === 'masters_recovery') { if (!subjects.includes('age')) subjects.push('age'); continue }
    for (const i of a.injuries) {
      const w = injuryPhrase([i])
      if (!subjects.includes(w)) subjects.push(w)
    }
  }
  if (subjects.length === 0) return null
  // Age last, so it reads "your knee and age".
  subjects.sort((x, y) => (x === 'age' ? 1 : 0) - (y === 'age' ? 1 : 0))
  return `adjusted for your ${injuryPhrase(subjects)}`
}

/**
 * PLAN-ADJUSTED-FOR-YOU-01 — every §135 line, in stamp order, for a surface with no answers readback
 * (the Plan screen). Same owner as the preview's wording. Never routed through `planRationaleNotes`:
 * the lines sit outside its 3-note cap so they can never displace a note (Design Board 2026-12-11).
 */
export function adjustmentLines(adjs: readonly PlanAdjustment[] | null | undefined): string[] {
  return (adjs ?? []).map(adjustmentLine)
}
