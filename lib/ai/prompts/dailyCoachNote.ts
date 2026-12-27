// dailyCoachNote prompt — generates the one-sentence coach note shown
// at the top of the Today screen for paid/trial users. Anchored in this
// user's last few days, not generic week-phase strings.
//
// Voice: sourced from voiceRules.ts (buildVoiceHeader) — do not inline
// voice instructions here. Output contract: exactly one sentence. No quotes.

import { buildVoiceHeader } from './voiceRules'
import { zoneVerdict } from '@/lib/analysis/zoneVerdict'
import { formatPace, formatPaceDelta, type DistanceUnits } from '@/lib/format'
import { promptDistanceFormatters } from '@/lib/ai/prompts/promptFormat'

export interface DailyCoachNoteInput {
  /** Reader's preferred units (FMT-01). Defaults to 'km' so km prompts stay
   *  byte-identical; only a miles reader sees a change. */
  units?: DistanceUnits
  /** "Tuesday" — for natural reference if the model wants it. */
  todayDayName: string
  /** Today's session type ("easy", "long", "rest", etc.) — or null if no plan today. */
  todaySessionType: string | null
  /** Today's session label from the plan — e.g. "Easy 10km", "Threshold intervals". Null on rest days. */
  todaySessionLabel: string | null
  /** Today's prescribed zone label, e.g. "Zone 2", "Zone 3". Null on rest days. */
  todayZoneLabel: string | null
  /** Today is a long run with a faster finish (`lr_segment_pace`). Not "race pace": a 5K or 10K runner's finishes at
   *  half-marathon pace. The prompt drops the zone (it describes the easy part only), the distance (it was split
   *  into invented parts, 5 of 45 samples) and the session's name ("marathon
   *  pace + HM-pace finish" was read as "open at marathon pace" in 7 of 10 samples), and states the order instead
   *  (COACH-NOTE-LONG-RUN-TYPE-01). */
  todayFastFinish?: boolean
  /** The app has already eased today's run for recovery (`eased_for`). */
  todayEased?: boolean
  /** Today's distance in km if applicable. */
  todayDistanceKm: number | null
  /** STRENGTH-APP-01 (A′) — a strength session today, when the runner has one. On a no-run
   *  day it makes the day a training day: the note must never say rest. Optional so every
   *  existing caller and golden prompt is byte-identical without it. */
  todayStrength?: { title: string; minutes: number } | null
  /** SESSION-SLOTS-01 (§126) — the runner made today a double: two easy runs. Optional so every
   *  existing caller and golden prompt is byte-identical without it. */
  todayDouble?: boolean

  /** Most recent completed session — what happened last time they ran. */
  lastSession: {
    daysAgo: number                 // 1 = yesterday, 2 = day before, etc.
    dayName: string                 // 'Sunday', 'Monday', etc. — the actual weekday of the run
    type: string                    // `coachingSessionType`: 'easy', 'long', 'quality', etc.
    /** A long run prescribed with a faster finish: its verdict and time above the ceiling are withheld. A run with no zone
     *  breakdown is scored against the easy ceiling alone, and the stored row does not say which it was. */
    fastFinish?: boolean
    verdict: string | null          // 'nailed' / 'close' / 'off_target' / 'concerning' / null
    hrAboveCeilingPct: number | null  // share of the run above the zone ceiling; reaches the model as words (`overCeiling`)
    rpe: number | null              // 1–10
    fatigueTag: string | null       // 'Fresh' / 'Fine' / 'Heavy' / 'Wrecked'
  } | null

  /** Plan context. */
  weekPhase: string | null          // 'base' / 'build' / 'peak' / 'taper'
  /** PHASE-ON-TODAY-01 — the week is a planned deload (badge). The note must not read it as a normal week. */
  deloadWeek?: boolean
  /** PLAN-NOTE-HEAVIER-WEEK-PLACEMENT-01 — this week is a stamped heavier week, in its scope (`non_long`: the injury
   *  history sets the ceiling it rises past). Null on an ordinary week. Read through `loadResidualWeekScope`. */
  heavierWeek?: 'week' | 'non_long' | null
  weekN: number
  totalWeeks: number
  /** True when today is past the end of the plan's final week — the plan is over. */
  planComplete?: boolean
  weeksToRace: number | null
  raceName: string | null
  raceDistanceKm: number | null

  /** Pattern signals. */
  heavyFatigueTrend: boolean        // 2+ of last 3 fatigue tags are Heavy/Wrecked
  consecutiveNailed: number         // count of recent nailed sessions in a row

  /** Optional first name — model may use once, naturally. */
  firstName: string | null

  /** Pre-built athlete profile block (from buildAthleteContext). Empty string when no traits captured. */
  athleteContext?: string

  /** AI-DEPTH-10 — most recent weekly report's headline+body. Lets the daily note reference the week's coaching story when today's session connects to it. Null on first week or silent-fallback weeks. */
  previousWeeklyReport?: { headline: string; body: string } | null

  /** Deterministic achievement acknowledgement for a completed goal race
   *  (from `achievementLine`, CA-03 / `lib/analysis/goalSequencing.ts`). Present
   *  only when the plan is complete AND the last session was the goal race. The
   *  plan-complete branch leads with this framing instead of any plan-scoring
   *  verdict — finishing the distance is the achievement, the time is secondary.
   *  §71.2. */
  raceAchievement?: string | null
}

// Few-shot examples — Zonna voice anchored. Each shows a specific recent
// reality being acknowledged in one sentence. NEVER generic phase strings.
const FEW_SHOT_EXAMPLES = `
Example 1 — yesterday's easy ran hot, today is also easy:
Input: today=easy, last=easy 1 day ago, off_target, heart rate over the zone ceiling for part of the run
Output: "Yesterday's easy ran hot. Pull this one back from the start."

Example 2 — two nailed sessions, today is the long run:
Input: today=long, last=quality 2 days ago, nailed; consecutiveNailed=2
Output: "Two good ones banked. Don't ruin it on the long run."

Example 3 — heavy fatigue trend, today is easy:
Input: today=easy, heavyFatigueTrend=true
Output: "Body's been talking. Today's a 'do less' day, even on the easy run."

Example 4 — taper week, race close:
Input: today=easy, phase=taper, weeksToRace=2
Output: "Taper week. The work is already in the bank, so don't add to it."

Example 5 — rest day after a hard one:
Input: today=rest, last=intervals 1 day ago, nailed
Output: "Hard session yesterday. Do nothing today. It helps."

Example 6 — first quality of the cycle:
Input: today=quality, phase=build, no recent quality
Output: "First quality of the build. Hit the band, don't overcook it."

Example 7 — long run week, no fatigue concerns, no recent issue:
Input: today=easy, last=easy 2 days ago, nailed; long run on Saturday
Output: "Easy day. Saturday's long run is the anchor, so keep this one boring."

Example 8 — concerning RPE on last session:
Input: today=easy, last=easy 1 day ago, RPE 8
Output: "RPE 8 yesterday on what should've been easy. Check the legs before you start."

Example 9 — long gap since last run:
Input: today=easy, last=easy 5 days ago
Output: "Five days off. Today is a re-entry, not a comeback: keep it short and slow."

Example 10 — solid form, nothing notable:
Input: today=easy, last=easy 2 days ago, nailed; no flags
Output: "Easy day. You know the drill: embarrassingly slow, the whole way."

Example 11 — easy session, zone discipline is the message:
Input: today=easy (Zone 2), last=easy 1 day ago, off_target, heart rate over the zone ceiling for about half of the run
Output: "Hold the zone today. Yesterday's easy wasn't."

Example 11b — gap of 2+ days with a ceiling violation (use the day name, NOT "yesterday"):
Input: today=easy, last=easy on Sunday (2 days ago), off_target, heart rate over the zone ceiling for part of the run
Output: "Sunday's easy ran hot. Keep this one in the zone from the start."

Example 11c — the last run was the LONG RUN, so call it that, never "easy":
Input: today=easy, last=long run on Sunday (2 days ago), off_target, heart rate over the zone ceiling for part of the run
Output: "Sunday's long run ran hot. Keep this one in the zone from the start."

Example 12 — no recent sessions logged (new user or gap after a break):
Input: today=easy, no recent sessions
Output: "Nothing from the last few days to go on, so start easy and find your legs before you push them."

Example 13 — quality session today, last was easy and nailed, no flags:
Input: today=quality (Zone 3), last=easy 2 days ago, nailed; no flags
Output: "Easy sorted two days ago. Now make the tempo count: hit the band from the opening rep."
`

// Plan-complete few-shots — the plan has ended (usually just after the goal
// race). There is NO session today; the note acknowledges that and points
// forward to recovery or the next goal. Never prescribes a run.
const PLAN_COMPLETE_EXAMPLES = `
Example A — race two days ago, plan finished:
Input: plan complete, last=race 2 days ago
Output: "Plan's done and the race is behind you. Nothing to chase today; let the legs come back."

Example B — plan finished, no recent race logged:
Input: plan complete, last=long 4 days ago
Output: "That's the plan finished. No session today: rest is the work now until the next one's set."

Example C — race yesterday, plan finished:
Input: plan complete, last=race yesterday
Output: "You raced yesterday. Today does nothing on purpose: recovery is the whole job."`

// Goal-race-complete few-shots — the last session was the GOAL RACE and the plan
// is over. Lead with the accomplishment (finishing IS the achievement; the time
// is secondary), never a shortfall or a plan-scoring verdict, then point at
// recovery. §71.1–71.2.
const RACE_COMPLETE_EXAMPLES = `
Example R1 — long goal race finished a few days ago, plan complete:
Input: plan complete, last=the goal race 3 days ago, 100km; achievement "100K done. In the book."
Output: "100K, done. That's the achievement; nothing to chase now, just let the legs come back."

Example R2 — goal race yesterday, plan complete:
Input: plan complete, last=the goal race yesterday, marathon; achievement "You ran 3:58 — 2:00 inside your goal."
Output: "You got the marathon done. Today does nothing on purpose: recovery is the whole job now."

Example R3 — goal race finished, no time recorded:
Input: plan complete, last=the goal race on Saturday (3 days ago); achievement "Marathon done. In the book."
Output: "The marathon's in the book. Rest is the work now; the next goal can wait."`

/** Nailed runs in a row, newest first. A run with a faster finish is stepped over: its verdict is not used anywhere
 *  in this prompt, so it neither adds to a streak nor ends one. */
export function nailedStreak(rows: readonly { verdict: string | null; fastFinish: boolean }[]): number {
  const judged = rows.filter(r => !r.fastFinish)
  const end = judged.findIndex(r => r.verdict !== 'nailed')
  return end === -1 ? judged.length : end
}

/** How a session type is said to the model. A bare "long" is not something a runner did. */
const spoken = (type: string): string => (type === 'long' ? 'long run' : type)

/** How much of the run was over the ceiling, in words. The number is a share of the TIME, and given as one it was repeated
 *  as an amount: "ran 99% hot", "past the ceiling by 74 percent" (83 of 612 stored notes, COACH-NOTE-ABOVE-CEILING-WORDS-01). */
export function overCeiling(pct: number): string {
  const share = pct >= 90 ? 'nearly all' : pct >= 60 ? 'most' : pct >= 40 ? 'about half' : 'part'
  return `heart rate over the zone ceiling for ${share} of the run`
}

export function buildDailyCoachNotePrompt(input: DailyCoachNoteInput): string {
  const units: DistanceUnits = input.units ?? 'km'
  const { fmtPlanned, fmtRace } = promptDistanceFormatters(units)
  // Plan-complete branch — the plan is over, so there is no "today's session".
  // Prescribing one (the old bug pulled the final week's stale weekday slot)
  // is wrong; the note is a recovery / what's-next line anchored on the last run.
  if (input.planComplete) {
    // §71.1 — a finished goal race is debriefed, not scored. When the last
    // session was the race, suppress the plan-scoring verdict entirely (an
    // `off_target` on a race is scoring race effort by plan adherence) and
    // lead with the achievement instead.
    const lastWasRace = input.lastSession?.type === 'race'
    const facts: string[] = ['The training plan has finished — there is NO session scheduled today.']
    if (input.lastSession) {
      const ls  = input.lastSession
      const ago = ls.daysAgo === 1 ? 'yesterday' : `on ${ls.dayName} (${ls.daysAgo} days ago)`
      facts.push(lastWasRace
        ? `Last session: the goal race, ${ago}`
        : `Last session: ${spoken(ls.type)} ${ago}${ls.verdict && !ls.fastFinish ? `, verdict: ${ls.verdict}` : ''}`)
    } else {
      facts.push('No recent completed sessions')
    }
    if (input.raceName) facts.push(`Goal race: ${input.raceName}${input.raceDistanceKm ? ` (${fmtRace(input.raceDistanceKm)})` : ''}`)
    if (lastWasRace && input.raceAchievement) {
      facts.push(`Achievement to lead with (use this framing — do NOT invent a finish time, and do NOT invent a shortfall): "${input.raceAchievement}"`)
    }

    const voiceHeaderPC = buildVoiceHeader({
      role: 'writing a short note now the plan has finished',
      outputConstraint: 'One or two short sentences. No headers, no quotes around the output.',
      firstName: input.firstName,
    units,
  })

    // §71.1–71.2 — race-debrief rules replace the generic "acknowledge the plan"
    // line when the last session was the goal race.
    const raceDebriefRules = lastWasRace
      ? `
- This was the athlete's GOAL RACE and it is behind them. Open by acknowledging the accomplishment — finishing the distance IS the achievement; the time is secondary. Use the achievement framing given in the facts below.
- NEVER frame the race as a shortfall or a disappointment. Do not say it "didn't land", "wasn't what you wanted", "off target", or reference goals, targets, verdicts, or what "shifted". You do not know how the runner feels about it — do not tell them.
- Do not analyse the race. No pacing, HR, or fade commentary. Witness it, then point at recovery.`
      : `
- If a race was the last session, acknowledge it's behind them. Otherwise acknowledge the plan is done.`

    return `${voiceHeaderPC}
${input.athleteContext ?? ''}
Your job: write a short note (one or two sentences) for an athlete whose plan is now complete.

Critical rules:
- There is NO session today. Never prescribe, suggest, or reference "today's run/session" as if one exists.${raceDebriefRules}
- Point at recovery or "what's next", not at a workout. Honest and calm — no cheerleading.
${lastWasRace ? RACE_COMPLETE_EXAMPLES : PLAN_COMPLETE_EXAMPLES}

Now write the note for this athlete:

${facts.join('\n')}

Output: one or two short sentences in the voice described above. No quotes. No prefix. Just the note.`
  }

  const facts: string[] = []

  // Today — surface day name, session label and zone so the model has full context
  if ((input.todaySessionType === 'rest' || !input.todaySessionType) && input.todayStrength) {
    facts.push(`Today (${input.todayDayName}): no run. A ${input.todayStrength.minutes}-minute strength session (${input.todayStrength.title.toLowerCase()}). This is NOT a rest day: never tell them to rest or do nothing`)
  } else if (input.todaySessionType === 'rest' || !input.todaySessionType) {
    facts.push(`Today (${input.todayDayName}): rest day`)
  } else {
    const dist = input.todayDistanceKm && !input.todayFastFinish ? `${fmtPlanned(input.todayDistanceKm)} ` : ''
    const zone  = input.todayZoneLabel && !input.todayFastFinish ? ` (${input.todayZoneLabel})` : ''
    const label = input.todaySessionLabel && !input.todayFastFinish ? ` — "${input.todaySessionLabel}"` : ''
    facts.push(`Today (${input.todayDayName}): ${dist}${spoken(input.todaySessionType)}${zone}${label}`)
    if (input.todayFastFinish) facts.push('This long run starts at EASY pace and gets faster later on, on purpose. The start is always easy: never tell them to open at any faster pace, never say the whole run is easy or in one zone, and never urge them to push the faster part. The session shows where it starts and how fast it is: you do not know, so never name its pace, a distance or a split')
    // An eased run keeps its faster finish on the card (RESHAPE-LR-SEGMENT-NOTE-01 is open), so the note must not sell it.
    if (input.todayFastFinish && (input.todayEased || input.heavyFatigueTrend)) facts.push('Their body is asking for less today. The message is to hold back; do not mention the faster part at all')
    if (input.todayStrength) facts.push('A strength session follows the run later today. The app already shows it; do not repeat it')
    // §126: a double is a scheduling choice, never extra training (Hutchinson); the app states the gap.
    if (input.todayDouble) facts.push('The runner moved a run to make today a double: two easy runs, both kept easy. The app already says to space them; do not repeat it, and never call it extra training')
  }

  // Last session — when daysAgo > 1, anchor on the day name so the model
  // doesn't paraphrase the few-shot examples and call it "yesterday".
  if (input.lastSession) {
    const ls = input.lastSession
    const ago = ls.daysAgo === 1
      ? 'yesterday'
      : `on ${ls.dayName} (${ls.daysAgo} days ago)`
    const parts: string[] = [`${spoken(ls.type)} ${ago}${ls.fastFinish ? ', planned with a faster finish (whether they hit it is not known: say the run is done, never that it went well or badly)' : ''}`]
    // §71.1 — never surface a plan-scoring verdict or a zone-ceiling "ran hot"
    // fact for a race. A race is run at race effort, not held in a zone.
    // The same holds for a long run with a faster finish: it may have been scored against the easy ceiling it was told to pass.
    const noVerdict = ls.type === 'race' || !!ls.fastFinish
    if (ls.verdict && !noVerdict) parts.push(`verdict: ${ls.verdict}`)
    // Said only past the app's own drift line. Under it only the session's own verdict is given.
    if (ls.hrAboveCeilingPct !== null && zoneVerdict(ls.hrAboveCeilingPct) === 'drifted' && !noVerdict) parts.push(overCeiling(ls.hrAboveCeilingPct))
    if (ls.rpe !== null) parts.push(`RPE ${ls.rpe}`)
    if (ls.fatigueTag) parts.push(`tagged ${ls.fatigueTag}`)
    facts.push(`Last session: ${parts.join(', ')}`)
  } else {
    facts.push('No recent completed sessions')
  }

  // Plan context
  if (input.weekPhase) facts.push(`Phase: ${input.weekPhase} (week ${input.weekN}/${input.totalWeeks})`)
  if (input.deloadWeek) facts.push('This is a planned deload week: running volume (and strength sets, if any) are cut on purpose so the training settles. Say so plainly; never suggest adding work')
  if (input.heavierWeek) facts.push(`This week rises more than ${input.heavierWeek === 'non_long' ? "the runner's injury history" : 'the plan'} would normally allow. Advise keeping the easy days easy, and moving the long run rather than shortening it if the week goes badly. Never state a percentage`)
  if (input.weeksToRace !== null && input.weeksToRace >= 0) {
    facts.push(`Race: ${input.raceName ?? 'target race'}${input.raceDistanceKm ? ` (${fmtRace(input.raceDistanceKm)})` : ''}, ${input.weeksToRace} weeks away`)
  }

  // Pattern signals
  if (input.heavyFatigueTrend) facts.push('Pattern: heavy/wrecked fatigue tag in 2+ of last 3 sessions')
  // Beside a last run that may not be judged, a streak reads as praise for it.
  if (input.consecutiveNailed >= 2 && !input.lastSession?.fastFinish) facts.push(`Pattern: ${input.consecutiveNailed} nailed sessions in a row`)

  const voiceHeader = buildVoiceHeader({
    role: 'writing a one-sentence daily coach note',
    outputConstraint: 'One sentence. Always. No headers, no quotes around the output.',
    firstName: input.firstName,
    units,
  })

  const previousWeeklyBlock = input.previousWeeklyReport
    ? `
Recent weekly coaching pattern (broad theme only — NEVER extract specific session names, day names, fatigue tags, or HR numbers from this block; those are last week's details, not today's facts):
- Headline: "${input.previousWeeklyReport.headline}"
- Body: "${input.previousWeeklyReport.body}"
`
    : ''

  return `${voiceHeader}
${input.athleteContext ?? ''}${previousWeeklyBlock}
Your job: write ONE sentence framing today, anchored in a specific fact from below.

Critical rules:
- Only say "yesterday" when the fact line literally says "yesterday". For any other gap, use the day name (e.g. "Sunday's easy") or the count ("two days ago"). Never invent a day relationship that isn't in the facts.
- The athlete may have done non-running training (e.g. strength) since their last run — only the last run is in the facts. Don't claim they ran on a day not listed below.
- Never reference a specific session, day name, fatigue tag, or HR value from the "Recent weekly coaching pattern" block above. That block gives you a broad theme only — anchor specific claims in the facts section below.

${FEW_SHOT_EXAMPLES}

Now write the daily coach note for this athlete:

${facts.join('\n')}

Output: one sentence in the voice described above, anchored in the most relevant fact above. No quotes. No prefix. Just the sentence.`
}
