// REST-DAY-RUN-UNSEEN-01 (Design Board 2026-12-26): the runs on a day the plan prescribed none, as Today says them.
// Pure, so the node-env suite can reach it. Rows are the whole activity log (`recentActivity`), the one load counts.
import {
  copyKeys, dedupeRuns, DUPLICATE_ACTIVITY, isLinked, isOffPlanLog, isRun, isUnclaimedOffPlanLog, sameRunAnswers, withSameRunAnswer, type ActivityLogRow,
} from '@/lib/engine/client'
import { formatDuration, formatTimeOfDay, type DistanceUnits, type SessionMetric } from '@/lib/format'
import { runDistance } from '@/lib/health/runDistance'
import { runStatParts } from '@/lib/ui/doneActuals'

/** A device writes stray fragments (measured: 27 s, 0 km). Below both of these a row is not a run anyone went on. */
export const EXTRA_RUN_MIN = { KM: 0.5, MINS: 5 } as const

export const isRealRun = (km: number, secs: number | null | undefined) => km >= EXTRA_RUN_MIN.KM || (secs ?? 0) / 60 >= EXTRA_RUN_MIN.MINS

export type LogRow = ActivityLogRow & { avg_hr?: number | null }

export interface ExtraRun {
  key: string
  distance: string | null
  time: string | null
  pace: string | null
  avgHr: number | null
  mins: number | null
  /** When it started. Null for a hand log: its stored time is when it was typed. */
  at: string | null
  /** The runner typed the distance, so the card says so (§128). */
  typed: boolean
  /** A pair not yet answered: `distance` is the other run's, and `onLog` says this card is the hand log. */
  ask: { manualUuid: string; appleHealthUuid: string; distance: string; onLog: boolean } | null
}

const km = (r: LogRow) => runDistance(r)?.km ?? 0
const isHandLog = (r: LogRow) => !!r.manual_uuid && copyKeys(r).length === 0
const appleId = (r: LogRow) => r.apple_health_uuid ?? copyKeys(r).find(k => k.startsWith('h:'))?.slice(2) ?? null
const onDay = (iso: string, day: Date) => new Date(iso).toDateString() === day.toDateString()

export type SavedSameRun = { manualUuid: string; appleHealthUuid: string; same: boolean }
/** The log with answers already saved but not yet read back, so the card changes on the save and not on the next read. */
export function withSavedAnswers(rows: readonly LogRow[] | null, saved: readonly SavedSameRun[]): readonly LogRow[] | null {
  if (!rows || saved.length === 0) return rows
  // Matched on the key the question was asked with: a re-read row carries its new key and is left alone.
  return rows.map(r => {
    const a = saved.find(s => s.manualUuid === r.manual_uuid)
    return a ? { ...r, manual_uuid: withSameRunAnswer(a.manualUuid, a.same ? 'same' : 'two', a.appleHealthUuid) } : r
  })
}

/** Every run on `day` that no session holds, earliest first. A hand log still in question sits on the run it may be. */
export function extraRunsOn(rows: readonly LogRow[] | null | undefined, day: Date, linkedKeys: ReadonlySet<string>, units: DistanceUnits): ExtraRun[] {
  const all = dedupeRuns((rows ?? []).filter(r => isRun(r) && onDay(r.start_date, day)))
    .filter(r => isRealRun(km(r), r.moving_time_s))
  const held = (r: LogRow) => isLinked(r, linkedKeys)
  // A session's own hand log (`manual-w…`) belongs to that session.
  const runs = all.filter(r => !held(r) && (!isHandLog(r) || isOffPlanLog(r.manual_uuid)))

  // Every recorded run that day can be the one, a session's included. Closest distance first, one question per card.
  const pairs = runs.filter(r => isHandLog(r) && isUnclaimedOffPlanLog(r)).flatMap(log => all
    .filter(r => !isHandLog(r) && km(r) > 0 && km(log) > 0)
    // An answer names one stored copy; a second copy of that run is not a new question.
    .filter(r => !!appleId(r) && !sameRunAnswers(log.manual_uuid).some(a => a.of === appleId(r) || copyKeys(r).includes(`h:${a.of}`)))
    .map(run => ({ log, run, ratio: Math.max(km(run), km(log)) / Math.min(km(run), km(log)) })))
    .filter(p => p.ratio <= DUPLICATE_ACTIVITY.MAX_DISTANCE_RATIO)
    .sort((a, b) => a.ratio - b.ratio)
  const asked = new Map<LogRow, ExtraRun['ask']>(), inQuestion = new Set<LogRow>(), usedRun = new Set<LogRow>(), usedLog = new Set<LogRow>()
  for (const { log, run } of pairs) {
    if (usedRun.has(run) || usedLog.has(log)) continue
    usedRun.add(run); usedLog.add(log)
    // The recorded run's card asks. One a session holds has no card here, so the hand log's own asks.
    const onLog = held(run)
    asked.set(onLog ? log : run, {
      manualUuid: log.manual_uuid!, appleHealthUuid: appleId(run)!, onLog,
      distance: runStatParts(km(onLog ? run : log), null, units).distance!,
    })
    if (!onLog) inQuestion.add(log)
  }

  return runs.filter(r => !inQuestion.has(r)).map(r => {
    const secs = r.moving_time_s && r.moving_time_s > 0 ? r.moving_time_s : null
    // A hand log already merged with its recording can be the copy kept; its distance is still the typed one.
    const hand = isHandLog(r), typed = hand || isUnclaimedOffPlanLog(r) || !!runDistance(r)?.reported
    const parts = runStatParts(km(r), secs, units)
    return {
      key: (hand ? r.manual_uuid : copyKeys(r)[0]) ?? r.start_date,
      ...parts,
      pace: typed ? null : parts.pace,
      avgHr: r.avg_hr ? Math.round(r.avg_hr) : null,
      mins: secs ? secs / 60 : null,
      at: r.manual_uuid ? null : formatTimeOfDay(r.start_date),
      typed,
      ask: asked.get(r) ?? null,
    }
  })
}

/** The hero's first line: "10.8km", "1h 19", or "2 runs". */
export function extraRunsLead(runs: readonly ExtraRun[], metric: SessionMetric): string {
  if (runs.length > 1) return `${runs.length} runs`
  const r = runs[0], time = formatDuration(r?.mins)
  return (metric === 'duration' ? time ?? r?.distance : r?.distance ?? time) ?? 'Run'
}

export const EXTRA_RUN_TITLE = 'Extra run'
/** Only a run with a distance adds to the week's kilometres, so only that one is said to count. */
export const extraRunLine = (r: ExtraRun) => r.distance ? 'Not on your plan. Counts toward your week.' : 'Not on your plan.'

export const sameRunLine = (r: ExtraRun) => r.ask?.onLog
  ? `You also recorded ${r.ask.distance} that day.` : `You also logged ${r.ask?.distance} by hand.`

/** The day an extra run is logged for: the middle of a past day the runner is looking at, else now (null).
 *  The minute is the clock's, so two logs for one day are not stored at one instant. */
export function offPlanLogDate(day: Date | null | undefined, now: Date): Date | null {
  if (!day || day.toDateString() === now.toDateString() || day > now) return null
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), 12, now.getMinutes(), now.getSeconds())
}
