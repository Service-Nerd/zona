// WIZARD-ANSWERS-READBACK-01 (Design Board 2026-12-07, B + C) — the plan preview's
// "Built from your answers" disclosure: every question the runner was asked, grouped,
// value first, each row a way back to that one question.
//
// The rows are DERIVED from the step sequence the runner actually walked, never listed
// by hand, so a step added to `getStepSequence` cannot silently go missing from the
// readback: `wizardReadback.test.ts` fails until it is placed in a group or declared
// here as having no answer.
//
// Values arrive pre-formatted from the wizard, which owns the copy and calls the
// ADR-015 format owners. This module owns only grouping and order.

export type ReadbackGroupKey = 'race' | 'you' | 'week'

export const READBACK_GROUP_TITLE: Record<ReadbackGroupKey, string> = {
  race: 'The race',
  you: 'You now',
  week: 'Your week',
}

/** Teaching screens: no question, so no answer to read back. */
export const READBACK_NO_ROW = ['teach-easy', 'teach-easy-day'] as const

/** Which group each answered step reads back under. Order within a group follows the sequence. */
export const READBACK_STEP_GROUP: Record<string, ReadbackGroupKey> = {
  'distance': 'race',
  'race-details': 'race',
  'goal': 'race',
  'target-time': 'race',
  'weekly-volume': 'you',
  'longest-run': 'you',
  'training-age': 'you',
  'recent-quality': 'you',
  'your-level': 'you',
  'birth-year': 'you',
  'benchmark': 'you',
  'injuries': 'you',
  'your-week': 'week',
  'weekday-ceiling': 'week',
  'strength': 'week',
  'hard-sessions': 'week',
  'terrain': 'week',
}

/** The row's label: what the answer is OF. Short, because the value leads. */
export const READBACK_LABEL: Record<string, string> = {
  'distance': 'Distance',
  'race-details': 'Race',
  'goal': 'Goal',
  'target-time': 'Target',
  'weekly-volume': 'Weekly running',
  'longest-run': 'Longest run',
  'training-age': 'Running for',
  'recent-quality': 'Hard sessions lately',
  'your-level': 'Level',
  'birth-year': 'Born',
  'benchmark': 'Recent race',
  'injuries': 'Injuries',
  'your-week': 'Days',
  'weekday-ceiling': 'Weekday cap',
  'strength': 'Strength',
  'hard-sessions': 'You and hard sessions',
  'terrain': 'Terrain',
}

/** Founder copy (2026-12-08): the one-question edit's note and CTA. */
export const READBACK_EDIT_NOTE = 'Changing one answer rebuilds the plan. Everything else stays as you set it.'
export const READBACK_REBUILD_CTA = 'Rebuild my plan'

/** Founder copy (2026-12-08). A skipped step with no line here reads "Skipped" alone. */
export const READBACK_SKIPPED = 'Skipped'
export const READBACK_SKIP_NOTE: Record<string, string> = {
  'benchmark': 'paces from typical runners',
}

export interface ReadbackRow<S extends string = string> {
  step: S
  label: string
  /** The answer, formatted. `null` = skipped. */
  value: string | null
  /** Shown after "Skipped" when the step was skipped and the consequence has words. */
  skipNote?: string
}

export interface ReadbackGroup<S extends string = string> {
  key: ReadbackGroupKey
  title: string
  rows: ReadbackRow<S>[]
}

/**
 * One row per answered step in `sequence`, grouped. A step neither grouped nor declared
 * in `READBACK_NO_ROW` THROWS: a readback that quietly drops a question is the defect.
 */
export function readbackGroups<S extends string>(
  sequence: readonly S[],
  values: Partial<Record<S, string | null>>,
): ReadbackGroup<S>[] {
  const byGroup: Record<ReadbackGroupKey, ReadbackRow<S>[]> = { race: [], you: [], week: [] }
  for (const step of sequence) {
    if ((READBACK_NO_ROW as readonly string[]).includes(step)) continue
    const group = READBACK_STEP_GROUP[step]
    if (!group) throw new Error(`readbackGroups: step "${step}" has no readback group`)
    const value = values[step] ?? null
    byGroup[group].push({
      step,
      label: READBACK_LABEL[step] ?? step,
      value,
      skipNote: value === null ? READBACK_SKIP_NOTE[step] : undefined,
    })
  }
  return (Object.keys(byGroup) as ReadbackGroupKey[])
    .filter(k => byGroup[k].length > 0)
    .map(k => ({ key: k, title: READBACK_GROUP_TITLE[k], rows: byGroup[k] }))
}
