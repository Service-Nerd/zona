import type { Plan } from '@/types/plan'
import type { InsightPriority, SpotlightSession, WeeklyReportData } from '@/lib/analysis/weeklyReport'
import { buildVoiceHeader } from './voiceRules'
import { type DistanceUnits } from '@/lib/format'
import { weeksUntilRace } from '@/lib/format'
import { FAST_FINISH_NOTE, FAST_FINISH_RULE, promptDistanceFormatters, spokenType } from '@/lib/ai/prompts/promptFormat'

// Few-shot examples — Zonna voice for each insight type
const FEW_SHOT_EXAMPLES: Partial<Record<InsightPriority, string>> = {
  load_spike: `
Headline: "You did too much."
Body: "Load ratio hit 1.4x this week — that's not building fitness, that's building fatigue debt. The gains come in recovery, not in the extra kilometres you added on Thursday. Next week: back off 15–20% on the easy sessions."
CTA: "Keep the long run. Cut one easy session entirely."`,

  zone_drift: `
Headline: "Easy runs weren't easy."
Body: "Zone 2 discipline dropped below 65% this week — most of it in the easy runs. You're training in no-man's land: hard enough to fatigue, not hard enough to build. The fix is slower, not harder."
CTA: "Hold the zone this week. If HR climbs past the ceiling on any run, walk until it comes down."`,

  shadow_load: `
Headline: "You're running more than the plan says."
Body: "Actual kilometres came in 22% over plan this week. That might feel good right now, but it's masking the recovery the plan built in. The plan isn't a floor — it's the target."
CTA: "This week: no unplanned runs. Run exactly what's in the plan, no more."`,

  ef_decline: `
Headline: "Your engine is getting less efficient."
Body: "Aerobic efficiency dropped 10% vs your 4-week average — you're working harder for the same speed. That's a fatigue signal. It usually means recovery has been compromised somewhere: sleep, extra activity, or just accumulated load."
CTA: "Don't chase pace or effort in the easy sessions this week — let the legs breathe."`,

  solid_week: `
Headline: "Solid week."
Body: "Zone discipline was above 80%, load came in on plan, and there's no alarm worth raising. This is the kind of week that quietly builds fitness. The boring ones add up."
CTA: "Keep the same structure next week."`,

  low_data: `
Headline: "Not enough data yet."
Body: "Only one run logged this week — can't say much that's useful from one data point. Get the sessions done and the picture gets clearer."
CTA: "Get the sessions done this week — the picture gets clearer."`,
}

// Mid-week variant for solid_week — "good start" framing, not "solid week" (week isn't done).
const SOLID_WEEK_MIDWEEK_EXAMPLE = `
Headline: "Good start — stay the course."
Body: "Zone discipline is up, load is on track, and there's nothing alarming in the data so far. The back half of the week is still to come — don't let a good start become a reason to push harder."
CTA: "Keep the same structure through the rest of the week."`

// In-flight today variant — runner has work scheduled later today.
// Used when the report fires mid-day with today's session still to do.
// Tells the model to frame today's run as present-tense intent, not miss.
const TODAY_IN_FLIGHT_EXAMPLE = `
Headline: "Two down, one to go today."
Body: "What's logged so far is on plan — zone discipline holding, load where it should be. Today's easy run is still in front of you; the week hangs on how you run it. Easy means easy."
CTA: "Hold the zone on today's run. The day isn't done yet."`

/** AI-DEPTH-04 — previous week's coaching, fed into this week's prompt for continuity. */
export interface PreviousReportSummary {
  headline: string
  body:     string
}

/**
 * Race debrief context. Present only when this week contains a completed goal
 * race. Switches the report from a training-week scorecard to a debrief: a race
 * is run at race effort, not by holding easy zones, so zone discipline and load
 * ratio are NOT failure signals here. `zoneDirection` lets the model read a
 * below-zone long race as smart pacing rather than "ran too hot".
 */
export interface RaceDebrief {
  dayName:       string                             // 'Saturday' — the actual race day
  distanceKm:    number | null
  zoneDirection: 'below' | 'above' | 'mixed' | null // where HR sat vs the prescribed zone
}

// Race debrief few-shot — acknowledges the race, refuses to score it on zone
// discipline / load, reads below-zone on a long race as discipline.
const RACE_DEBRIEF_EXAMPLE = `
Headline: "Race run. Now recover."
Body: "Saturday's race is done — and you paced most of it under the prescribed zone, which on a race that long is discipline, not drift. The week's load and zone numbers spike on race day by design; they're not a warning. The work is behind you."
CTA: "Rest properly this week — the plan's finished and the next goal can wait."`

/** The example is copied closely, so it may not praise a zone score the report leaves out, nor call today's long run easy. */
function fitExample(example: string, noZoneScore: boolean, longRunToday: string | undefined): string {
  const swaps: [string, string][] = [
    ...(noZoneScore ? [
      ['Zone discipline was above 80%, load came in on plan', 'Load came in on plan'],
      ['Zone discipline is up, load is on track', 'Load is on track'],
      ['zone discipline holding, load where it should be', 'load where it should be'],
    ] as [string, string][] : []),
    ...(longRunToday ? [
      ["Today's easy run is still in front of you; the week hangs on how you run it. Easy means easy.", "Today's long run is still in front of you; the week hangs on how you run it."],
      ["Hold the zone on today's run.", longRunToday.includes(FAST_FINISH_NOTE) ? "Start today's long run easy." : "Keep today's long run easy all the way."],
    ] as [string, string][] : []),
  ]
  return swaps.reduce((text, [from, to]) => text.replace(from, to), example)
}

export function buildWeeklyReportPrompt(
  data: WeeklyReportData,
  plan: Plan,
  weekN: number,
  firstName?: string,
  dayOfWeek?: string,
  sessionsPlannedToDate?: number,
  plannedKmToDate?: number,
  remainingScheduledSessions?: string[],
  missedSessionTypes?: string[],
  spotlight?: SpotlightSession | null,
  athleteContext?: string,
  previousReport?: PreviousReportSummary | null,
  raceDebrief?: RaceDebrief | null,
  /** Reader's units (FMT-01). Optional + last so every existing positional
   *  call — including the tests — defaults to 'km' and stays byte-identical. */
  units: DistanceUnits = 'km',
  /** The race distance inside `data.totalKmPlanned`, 0 on every other week
   *  (RACE-WEEK-ZERO-KM-01). Optional + last for the same reason as `units`. */
  raceKmPlanned = 0,
): string {
  const { fmtDist, fmtPlanned, fmtRace } = promptDistanceFormatters(units)
  const weeksToRace = weeksUntilRace(plan.meta.race_date)
  const raceName = plan.meta.race_name ?? 'target race'
  const raceContext = raceDebrief
    ? `${raceName}${raceDebrief.distanceKm ? ` (${fmtRace(raceDebrief.distanceKm)})` : ''} — run on ${raceDebrief.dayName}, now complete`
    : plan.meta.race_name
      ? `${plan.meta.race_name}${plan.meta.race_distance_km ? ` (${fmtRace(plan.meta.race_distance_km)})` : ''}${weeksToRace !== null ? `, ${weeksToRace} weeks away` : ''}`
      : 'target race'

  // Race debrief instruction block — the single most important framing override.
  const raceDebriefBlock = raceDebrief
    ? `
RACE WEEK — this is a debrief, not a scorecard. The athlete's goal race (${raceDebrief.dayName}${raceDebrief.distanceKm ? `, ${fmtRace(raceDebrief.distanceKm)}` : ''}) is done. Rules:
- Acknowledge the race first. Reference it by its day — "${raceDebrief.dayName}'s race".
- Do NOT judge the race by zone discipline or load ratio. A race is run at race effort, not by holding easy zones; the load-ratio spike and low zone-discipline figure on a race week are EXPECTED and correct — never frame them as overload, drift, or "ignoring the plan".${
      raceDebrief.zoneDirection === 'below'
        ? `\n- HR ran BELOW the prescribed zone for much of the race. On a race this long that is smart, conservative pacing — discipline, not a failure. NEVER say it "ran too hot" or that they went too hard.`
        : raceDebrief.zoneDirection === 'above'
          ? `\n- HR ran above the prescribed zone — normal for a hard race effort. Note it plainly if useful, but don't scold; racing hard is the point of race day.`
          : ''
    }
- Voice: honest, calm, forward-looking to recovery. No scolding, no "hard not smart".`
    : ''

  // Every day is in flight until midnight. The week is only "done" once
  // tomorrow is Monday — i.e. we're reading the report any time before the
  // week's end-of-week boundary. dayOfWeek is undefined only when called
  // from a pre-week-start preview path.
  const isInFlight = dayOfWeek !== undefined

  // Does the runner still have a session scheduled for today?
  const hasTodayWork = (remainingScheduledSessions ?? []).some(s => /\(today/.test(s))
  const longRunToday = (remainingScheduledSessions ?? []).find(s => /\(today/.test(s) && /: long run/.test(s))

  // Pick the few-shot example:
  //   - in-flight + clean week + still work to do today  → today-in-flight variant
  //   - in-flight + clean week                            → solid-week-midweek variant
  //   - otherwise                                          → standard per-insight example
  const example =
    raceDebrief
      ? RACE_DEBRIEF_EXAMPLE
      : (isInFlight && data.primaryInsight === 'solid_week' && hasTodayWork)
        ? TODAY_IN_FLIGHT_EXAMPLE
        : (isInFlight && data.primaryInsight === 'solid_week')
          ? SOLID_WEEK_MIDWEEK_EXAMPLE
          : (FEW_SHOT_EXAMPLES[data.primaryInsight] ?? FEW_SHOT_EXAMPLES.solid_week!)

  const sessionLine = (isInFlight && sessionsPlannedToDate !== undefined)
    ? `Sessions completed: ${data.sessionsCompleted} of ${data.sessionsPlanned} this week (${sessionsPlannedToDate} due by end of yesterday)`
    : `Sessions completed: ${data.sessionsCompleted} of ${data.sessionsPlanned}`
  // 🔴 RACE-WEEK-ZERO-KM-01 (2026-11-09) — §121 Amendment 1 IS BINDING HERE, and a
  // prompt is a display surface (ADR-015 Amendment). Sims: race week shows what the
  // runner TRAINS and what they RACE **separately, never one folded number**. The
  // caller now sends a single-basis `totalKmPlanned` so the comparison is coherent;
  // this names the race inside it so the model is not told a 42.2 km target was
  // ordinary training. `raceKmPlanned` is 0 on every other week, so this clause and
  // every existing prompt are byte-identical off race week.
  // Two forms, because the in-flight line already sits inside parentheses and
  // nesting them reads as a typo to a model being asked to write prose.
  const racePart = raceKmPlanned && raceKmPlanned > 0 ? `incl. ${fmtRace(raceKmPlanned)} race` : ''
  const volumeLine = (isInFlight && plannedKmToDate !== undefined)
    ? `Volume: ${fmtDist(data.totalKmActual, 1)} actual vs ${fmtDist(plannedKmToDate, 1)} due by end of yesterday (${fmtDist(data.totalKmPlanned, 1)} full-week target${racePart ? `, ${racePart}` : ''})`
    : `Volume: ${fmtDist(data.totalKmActual, 1)} actual vs ${fmtDist(data.totalKmPlanned, 1)} planned${racePart ? ` (${racePart})` : ''}`

  const remainingLine = (remainingScheduledSessions && remainingScheduledSessions.length > 0)
    ? `\n- Remaining sessions already in the plan: ${remainingScheduledSessions.join(', ')}`
    : ''

  const fastFinishLine = (remainingScheduledSessions ?? []).some(s => s.includes(FAST_FINISH_NOTE)) ? `\n${FAST_FINISH_RULE}.` : ''

  const missedLine = (missedSessionTypes && missedSessionTypes.length > 0)
    ? `\n- Missed sessions so far: ${missedSessionTypes.join(', ')}`
    : ''

  // AI-DEPTH-04 — last week's coaching, rendered as compact context so the model
  // can reference progress (improvement) or repeat-issue (regression) at most once.
  const previousReportBlock = previousReport
    ? `

Last week's coaching (for continuity only):
- Headline: "${previousReport.headline}"
- Body: "${previousReport.body}"

Continuity rule: you may reference last week's coaching at most ONCE in the Body, and only when this week's data tracks against it — i.e. the issue improved, persisted, or got worse. Never reference it gratuitously. If this week's data is unrelated to last week's story, do not mention it at all.`
    : ''

  const spotlightBlock = spotlight
    ? (() => {
        const type = spokenType(spotlight.type)
        const run  = spotlight.type === 'long' ? type : `${type} run`
        const header = spotlight.polarity === 'concerning'
          ? 'Spotlight session (the single session that pulled this week\'s signal down hardest):'
          : 'Spotlight session (the standout session of the week — use as a positive anchor):'

        const dataLines = [
          `- Day: ${spotlight.dayLabel}`,
          `- Session: ${type}${spotlight.distanceKm != null ? ` (${fmtPlanned(spotlight.distanceKm)} planned)` : ''}`,
          `- Score: ${spotlight.totalScore}/100, verdict: ${spotlight.verdict}`,
          spotlight.hrInZonePct != null
            ? `- Time in prescribed zone: ${spotlight.hrInZonePct.toFixed(0)}%`
            : null,
          spotlight.efTrendPct != null
            ? `- Aerobic efficiency vs 4-week baseline: ${spotlight.efTrendPct >= 0 ? '+' : ''}${spotlight.efTrendPct.toFixed(1)}%`
            : null,
        ].filter(Boolean).join('\n')

        const namingRule = spotlight.polarity === 'concerning'
          ? `Naming rule: in the Body, name this session explicitly by day and type at least once — e.g. "${spotlight.dayLabel}'s ${run}". This is what went wrong. Use only the numbers listed above; do not invent pace, splits, or HR values that aren't in this block.`
          : `Naming rule: in the Body, name this session as the anchor of the week — e.g. "${spotlight.dayLabel}'s ${run} set the bar" or "${spotlight.dayLabel}'s ${type} was the one that mattered". Don't over-celebrate — one line of credit, then move on. Use only the numbers listed above.`

        return `\n\n${header}\n${dataLines}\n\n${namingRule}`
      })()
    : ''

  const voiceHeader = buildVoiceHeader({
    role: 'writing a weekly check-in',
    // Output format is complex (three labelled fields) — specified separately below.
    outputConstraint: null,
    firstName,
    units,
  })

  return `${voiceHeader}
${athleteContext ?? ''}${isInFlight ? `\nImportant: it is currently ${dayOfWeek} and the day is not over. Today is in flight — sessions due today are NOT missed. Compare what's logged against what was due by end of yesterday only. Today's still-to-do sessions are listed under "remaining" — frame them as present-tense intent ("today's run is still ahead of you"), never as failure.` : ''}${raceDebriefBlock}
Critical rule: the athlete's sessions are already scheduled in their training plan — never suggest they need to "schedule", "block time", or "plan" their runs. The plan is fixed; the only question is execution.${fastFinishLine}

Output format — exactly three fields:
Headline: [one punchy sentence, 8 words max]
Body: [2–3 sentences, specific and data-driven]
CTA: [one actionable sentence starting with a verb]

${fitExample(example, !!data.zoneScoreMixed, longRunToday)}

Now write the weekly report for this athlete:

Race: ${raceContext}
Week: ${weekN} of ${plan.weeks.length}

This week's data:
- ${sessionLine}
- ${volumeLine}${remainingLine}${missedLine}
- Load ratio (vs 4-week avg): ${data.acuteChronicRatio !== null ? `${data.acuteChronicRatio.toFixed(2)}x` : 'no recent weeks to compare against yet; say nothing about load relative to normal'}
- Zone discipline score: ${data.zoneScoreMixed ? 'no usable figure this week: a long run that gets faster later on is inside it. Say nothing about zone discipline for the week' : data.zoneDisciplineScore !== null ? `${data.zoneDisciplineScore}/100 (70+ = healthy; below 65 = zone drift concern)` : 'no signal (no Strava-analysed sessions yet)'}
${data.avgRpe !== null ? `- Avg RPE: ${data.avgRpe.toFixed(1)}\n` : ''}- Dominant coaching flag: ${data.dominantFlag}
- Primary insight: ${data.primaryInsight}${previousReportBlock}${spotlightBlock}

Write the three fields above. No extra commentary. No headers. No markdown.`
}
