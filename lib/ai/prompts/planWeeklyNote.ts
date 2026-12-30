import { buildVoiceHeader } from './voiceRules'
import { type DistanceUnits } from '@/lib/format'
import { FAST_FINISH_NOTE, FAST_FINISH_RULE, promptDistanceFormatters } from '@/lib/ai/prompts/promptFormat'

export interface PlanWeeklyNotePromptInput {
  /** Reader's preferred units (FMT-01). Defaults to 'km' so km prompts stay
   *  byte-identical; only a miles reader sees a change. */
  units?: DistanceUnits
  /** 1-indexed week number. */
  weekN: number
  /** Phase label for this week: 'foundation' | 'base' | 'build' | 'peak' | 'taper'. */
  phase: string | null
  /** Weeks until race (0 means race week). Null when no race date. */
  weeksToRace: number | null
  /** Race name from plan meta. Optional. */
  raceName: string | null
  /** Race distance label ('5K', '10K', 'HM', 'Marathon', etc.). Optional. */
  raceDistance: string | null
  /**
   * Sessions in the week — one row per non-rest day.
   * `type` is `sessionWords`, so the long run reads "long run", never "easy". A session set in minutes is listed without
   * them: given "50 min", the model wrote "a 50 km long run" in 4 of 10 samples.
   */
  sessions: Array<{ day: string; type: string; distanceKm?: number | null; fastFinish?: boolean }>
  /** First name — used for a single optional address per voice rules. */
  firstName?: string | null
  /** Pre-built athlete profile block (from buildAthleteContext). Empty string when no traits captured. */
  athleteContext?: string
  /**
   * AI-DEPTH-10 continuity — the previous week's plan note.
   * Null on week 1 or when invalidated by a plan regeneration.
   */
  previousWeeklyNote?: { weekN: number; headline: string; items: string[] } | null
  /**
   * Classification flag computed by the route from plan data — true ONLY when
   * the week is genuinely rest-heavy (foundation/taper phase, deload type/badge,
   * or ≤2 non-rest sessions). Grounds the AI so it doesn't pattern-match
   * "no quality session" → "rest week" and tell the user their easy/long week
   * is a rest week.
   */
  isRestHeavyWeek: boolean
  /** A make-up sits beside the skipped session it copies, so a count would tell the runner to do both. */
  hasMakeUp?: boolean
}

const PHASE_LABELS: Record<string, string> = {
  foundation: 'Foundation',
  base:       'Base',
  build:      'Build',
  peak:       'Peak',
  taper:      'Taper',
}

/**
 * Builds the prompt for the Plan-screen weekly voice card.
 *
 * Output contract (parsed by route):
 *   HEADLINE: <one sentence — the week's job>
 *   ITEM: <one line — the priority session>
 *   ITEM: <optional second line — pacing/recovery cue>
 *
 * The model is instructed to emit exactly this format. The route falls back to
 * the rule-engine voice on parse failure (silent degrade per ADR-006).
 */
export function buildPlanWeeklyNotePrompt(input: PlanWeeklyNotePromptInput): string {
  const units: DistanceUnits = input.units ?? 'km'
  const { fmtPlanned } = promptDistanceFormatters(units)
  const {
    weekN, phase, weeksToRace, raceName, raceDistance,
    sessions, firstName, athleteContext, previousWeeklyNote, isRestHeavyWeek,
  } = input

  const phaseLabel = phase ? (PHASE_LABELS[phase] ?? phase) : null

  const voiceHeader = buildVoiceHeader({
    role:              'writing the week-ahead voice card for the plan',
    outputConstraint:  'One HEADLINE line and one or two ITEM lines. No other text. No markdown.',
    includeVoiceAnchor: true,
    firstName,
    units,
  })

  const sessionList = sessions.length === 0
    ? 'All rest / no run sessions this week.'
    : sessions
        .map(s => {
          const dist = s.distanceKm != null && s.distanceKm > 0
            ? ` · ${fmtPlanned(s.distanceKm)}`
            : ''
          return `${s.day}: ${s.type}${dist}${s.fastFinish ? ` (${FAST_FINISH_NOTE})` : ''}`
        })
        .join('\n')

  // The count is made here: asked to separate the long run, the model still wrote "four easy runs, then the long run" for three.
  const counts = new Map<string, number>()
  for (const s of sessions) counts.set(s.type, (counts.get(s.type) ?? 0) + 1)
  const countLine = counts.has('long run') && !input.hasMakeUp
    ? `Count: ${Array.from(counts, ([type, n]) => `${n} ${type}`).join(', ')} (${sessions.length} in all)`
    : null

  const raceLine = weeksToRace !== null
    ? weeksToRace === 0
      ? `Race week${raceName ? ` (${raceName})` : ''}.`
      : weeksToRace === 1
        ? `1 week to race${raceName ? ` (${raceName})` : ''}.`
        : `${weeksToRace} weeks to race${raceName ? ` (${raceName})` : ''}.`
    : 'No race date set.'

  // §57 — foundation weeks carry n <= 0 (they sit BEFORE Week 1). Rendering the
  // raw number gives the model "Week -2", which it will faithfully echo to the
  // runner. Express the position the way the runner experiences it instead.
  // |n| is the number of weeks before Week 1: n = -1 is the week immediately
  // before the plan starts.
  const weeksBeforeStart = Math.max(1, Math.abs(weekN))
  const weekHeading = weekN <= 0
    ? `Foundation week — ${weeksBeforeStart} week${weeksBeforeStart === 1 ? '' : 's'} before Week 1 of the plan`
    : `Week ${weekN}`

  const dataBlock = [
    `${weekHeading}${phaseLabel ? ` — ${phaseLabel} phase` : ''}`,
    `Week classification: ${isRestHeavyWeek ? 'rest-heavy / deload' : 'normal training week'}`,
    raceLine,
    raceDistance ? `Race distance: ${raceDistance}` : null,
    '',
    'Sessions this week:',
    sessionList,
    countLine,
  ].filter(v => v !== null).join('\n')

  const previousBlock = previousWeeklyNote
    ? `

Previous week's note (use only for continuity, never quote verbatim):
- Week ${previousWeeklyNote.weekN} headline: "${previousWeeklyNote.headline}"
- Items: ${previousWeeklyNote.items.map(i => `"${i}"`).join(' / ')}

Continuity rule: reference last week's framing AT MOST ONCE, only when this week tracks against it — e.g. last week emphasised easy discipline and this week's quality session lands on top of it, or last week was a deload and this week reintroduces volume. Never reference gratuitously.`
    : ''

  const instructions = `
Write the week-ahead voice card. Rules:
- HEADLINE: one sentence naming the week's job in plain words (e.g. "Quality and long run this week. Hard stuff first.").
- ITEM lines: each is one short coaching cue. Prefer the priority session ("Run the quality session when fresh.") and/or one pacing/recovery cue ("Easy runs must be conversational — no exceptions.").
- Maximum TWO item lines. One is fine.
- Honest and specific. Reference the actual session shape — name a day or type when it helps.
- Never start an ITEM with "Tip:" or "Remember:". Just say it.
${sessions.some(s => s.type === 'long run') ? `- A long run listed above is called the long run, never one of the easy runs${countLine ? ': use the Count line above for how many of each' : ''}. You do not know whether it is their first or longest, so do not say so. Unless the list says it gets faster, never tell them to run any part of it faster or at race effort.\n` : ''}${sessions.some(s => s.fastFinish) ? `- ${FAST_FINISH_RULE}.\n` : ''}- Race week: address the race; everything else is execution detail.
- Rest-heavy / deload week (only when Week classification says so): name the restraint, don't apologise for it.
- HARD RULE on the word "rest": only use it when Week classification = "rest-heavy / deload". An easy week, a base-volume week, or a build week with only easy runs is NOT a rest week. Easy runs are not rest. If you're tempted to write "rest week" on a normal-classification week, write "easy week" or name the actual sessions instead.

Output EXACTLY this format. Nothing else.

HEADLINE: ...
ITEM: ...
ITEM: ...`

  return `${voiceHeader}
${athleteContext ?? ''}${previousBlock}

${dataBlock}
${instructions}`
}

/**
 * Parses the structured response from the Plan weekly note prompt.
 * Returns null on parse failure — the route falls back to rule-engine voice.
 */
export function parsePlanWeeklyNoteResponse(raw: string): { headline: string; items: string[] } | null {
  const lines = raw.split('\n').map(l => l.trim()).filter(Boolean)
  let headline: string | null = null
  const items: string[] = []

  for (const line of lines) {
    if (line.toUpperCase().startsWith('HEADLINE:')) {
      headline = line.slice('HEADLINE:'.length).trim()
    } else if (line.toUpperCase().startsWith('ITEM:')) {
      const item = line.slice('ITEM:'.length).trim()
      if (item) items.push(item)
    }
  }

  if (!headline) return null
  return { headline, items: items.slice(0, 2) }
}
