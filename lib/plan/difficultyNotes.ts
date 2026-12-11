/**
 * VOLUME-SHORTFALL-NOTE-SILENT-01 — the difficulty sentence that points the runner at a shortfall
 * note. One constant, shared by the planner (which writes it) and the plan preview (which shows the
 * note it cites), so the two agree by identity rather than by matching a message.
 */
export const DIFFICULTY_SHORTFALL_LEAD = 'Demanding: this plan does not fully reach what this distance usually asks for.'
export const DIFFICULTY_SHORTFALL_NOTE = `${DIFFICULTY_SHORTFALL_LEAD} The shortfall note says which part, and what would lift it.`

/** The rationale labels a shortfall note renders under: the notes that sentence can mean. */
export const SHORTFALL_NOTE_LABELS: ReadonlySet<string> = new Set(['Volume', 'Your peak', 'Long run', 'Maintenance'])
