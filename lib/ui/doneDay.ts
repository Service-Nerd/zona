// TODAY-DONE-STATE-01 (Design Board 2026-12-23): what Today says once a session is done. Pure, so the node-env suite
// can reach it. A number that was not measured is never shown as if it had been: it carries "planned".
import { formatDate, formatDuration, type DistanceUnits, type SessionMetric } from '@/lib/format'
import { runDistance } from '@/lib/health/runDistance'
import { linkedRun, parseEffortCount, runStatParts } from '@/lib/ui/doneActuals'

export const DONE_HERO_WORD = 'done.'
/** The founder's words (TODAY-SKIPPED-TENSE-01, 2026-12-25). */
export const SKIPPED_HERO = { lead: 'Skipped.', then: 'Move on.', hurt: 'Rest up.' } as const
// A member of the engine's SKIP_REASONS; `todayDone.markup.test.ts` fails if that wording changes.
const HURT = 'Injury / illness'
/** The hero's second line. "Move on." is no thing to say to someone who is hurt or ill. */
export const skippedHeroThen = (reasons: (string | null | undefined)[]) => reasons.includes(HURT) ? SKIPPED_HERO.hurt : SKIPPED_HERO.then
export const DAY_CLOSE_LINE = "That's the day. Nothing to prove now."

/** PAST-DAY-HERO-TENSE-01 (Design Board 2026-12-26) — a past planned day with no answer asks; it does not instruct.
 *  `ran` is said only over a run from that day. A day that was not a run never says "run". */
export const PAST_HERO = { ask: 'Did you run?', ran: 'You ran.', askOther: 'Did you do it?' } as const
/** MISSED-SHEET-HAS-RUN-01 (Design Board 2026-12-27) — the sheet that opens with the app. It never says "missed". */
export const OPEN_DAY = { eyebrow: 'Not logged yet', isThisIt: 'Is this it?', notThis: 'Not this one', logRun: 'Log this run', logOther: 'Log it', reasons: 'If not, what got in the way?' } as const
export const DID_NOT_RUN = "I didn't run"
/** The other run of a double whose first half is logged. */
export const DID_NOT_DO = "I didn't do it"

type Completion = Parameters<typeof linkedRun>[0] & { avg_hr?: number | null; rpe?: number | null; fatigue_tag?: string | null; strava_activity_name?: string | null }
type Run = NonNullable<Parameters<typeof linkedRun>[1]>[number] & { start_date?: string | null; average_heartrate?: number | null; reported_distance?: number | null }

export interface DoneRunFacts {
  distance: string | null
  time: string | null
  pace: string | null
  avgHr: number | null
  /** Moving time in minutes, for a runner who reads sessions by time. */
  mins: number | null
  /** When the run was run, when a run is linked. */
  ranOn: Date | null
  /** The distance is one the runner typed, so the card says so (§128). */
  reported: boolean
}

export function doneRunFacts(comp: Completion | undefined, runs: Run[] | undefined, units: DistanceUnits): DoneRunFacts {
  const run = linkedRun(comp, runs) as Run | null
  const measured = runDistance({ distance_m: run?.distance, reported_distance_m: run?.reported_distance })
  const reported = !!measured?.reported
  const stored = comp?.strava_activity_km || 0
  const ranOn = run?.start_date ? new Date(run.start_date) : null
  // "Add a run" keeps the first run's link and stores the TOTAL. The total is what they did; the first run's time, pace
  // and heart rate are not the total's, so they are left out. 0.1 clears the stored total's one-decimal rounding. A typed
  // distance is never in that total (it started from the device's 0), so it is put back; without added runs, a stored
  // distance on such a run is one the runner entered by hand, and it stands.
  const joined = parseEffortCount(comp?.strava_activity_name) > 1
  const total = reported && joined && measured ? measured.km + stored : stored
  if (measured && (reported ? joined && stored > 0 : stored - measured.km > 0.1))
    return { ...runStatParts(total, null, units), avgHr: null, mins: null, ranOn, reported }
  const secs = run?.moving_time && run.moving_time > 0 ? run.moving_time : null
  const hr = comp?.avg_hr || run?.average_heartrate || null
  const parts = runStatParts(reported && stored > 0 ? stored : measured?.km ?? stored, secs, units)
  // No pace from a typed distance: it would read as measured (§128).
  return { ...parts, pace: reported ? null : parts.pace, avgHr: hr ? Math.round(hr) : null, mins: secs ? secs / 60 : null, ranOn, reported }
}

/** The hero's first line: what they did, in the metric they read, else the kind of session. */
export function doneHeroLead(facts: DoneRunFacts, metric: SessionMetric): string {
  return (metric === 'duration' ? formatDuration(facts.mins) ?? facts.distance : facts.distance ?? formatDuration(facts.mins)) ?? 'Run'
}

const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()

/** "Done today" / "Done Tuesday" / "Done 14 Dec". The day it was RUN when that is known, else the day it was planned. */
export function doneKicker(on: Date, now: Date, verb: 'Done' | 'Skipped' = 'Done'): string {
  const days = Math.round((dayStart(now) - dayStart(on)) / 864e5)
  if (days === 0) return `${verb} today`
  return `${verb} ${formatDate(on, days > 0 && days < 7 ? 'weekday-name' : 'short')}`
}

/** The past day, for the hero: "Wednesday", with "Wed" for a phone it does not fit. A week or more back, the date. */
export function pastDayName(on: Date, now: Date): { full: string; short: string } {
  const recent = Math.round((dayStart(now) - dayStart(on)) / 864e5) < 7
  const as = (style: 'weekday-name' | 'weekday-only' | 'short') => formatDate(on, style) ?? ''
  return recent ? { full: as('weekday-name'), short: as('weekday-only') } : { full: as('short'), short: as('short') }
}

/** "Easy run — Zone 2" → "Easy run": the zone was the instruction, and the instruction has been followed. */
export function doneTitle(title: string): string {
  return title.replace(/\s+[—–-]\s+Zone\s+[\d–-]+\s*$/i, '')
}

/** "3 / 10 · Fine", or whichever half exists. */
export function doneEffortLine(comp: Completion | undefined): string | null {
  return [comp?.rpe != null ? `${comp.rpe} / 10` : null, comp?.fatigue_tag || null].filter(Boolean).join(' · ') || null
}

export interface UpcomingEntry { date: Date; title: string; colour: string; settled: boolean }

/** The next session after `now` that is not already logged or skipped, or null. */
export function nextUp(entries: UpcomingEntry[], now: Date): { title: string; colour: string; when: string } | null {
  const next = entries
    .filter(e => dayStart(e.date) > dayStart(now) && !e.settled)
    .sort((a, b) => dayStart(a.date) - dayStart(b.date))[0]
  if (!next) return null
  const days = Math.round((dayStart(next.date) - dayStart(now)) / 864e5)
  return { title: doneTitle(next.title), colour: next.colour, when: days === 1 ? 'Tomorrow' : formatDate(next.date, days < 7 ? 'weekday-name' : 'weekday-short') ?? '' }
}
