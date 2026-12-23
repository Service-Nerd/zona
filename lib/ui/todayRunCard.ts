// TODAY-SESSION-HOW-WHY-01 (Design Board 2026-12-23, third sitting): what the run card on Today says and draws.
// Pure, no I/O. The card itself (`components/shared/TodayRunCard.tsx`) only lays it out. Pattern: ui-patterns.md § 17e.
import { catalogueRowFor, composeSession, displayDerivedSet } from '@/lib/engine/client'
import { formatDurationRange } from '@/lib/format'
import { isHardEffort, isTimeTrial } from '@/lib/plan/sessionRole'
import type { DerivedSet, Session } from '@/types/plan'
import { sessionSilhouette, type SilhouetteSegment } from './sessionSilhouette'

/** `goalPace` is the fallback for a plan older than `lr_segment_pace`, as on the session's own screen. */
const compose = (session: Session, goalPace?: string | null) => composeSession({ session, catalogueRow: catalogueRowFor(session), goalPace })

/**
 * The session's drawing, with the part that IS the session solid. `sessionSilhouette` marks only hard steps as work, which
 * leaves an easy run all pale; here an easy run's main part is the work. Null when there is no main part to draw.
 */
export function runCardShape(session: Session, goalPace?: string | null): SilhouetteSegment[] | null {
  const structure = compose(session, goalPace)
  // A 5K/10K peak long run (§24b) has a race-pace finish the composer cannot place, and would draw as hard throughout.
  if (session.lr_segment_pace && !structure?.race_pace_segment) return null
  const segments = sessionSilhouette(structure, displayDerivedSet(session, structure) as DerivedSet | null)
  const main = segments?.filter(s => s.part === 'main') ?? []
  if (!segments || main.length === 0) return null
  if (main.some(s => s.work)) return segments
  const top = Math.max(...main.map(s => s.level))
  return segments.map(s => ({ ...s, work: s.part === 'main' && s.level === top }))
}

/**
 * "~41–49 min", or null. Always an estimate (Coaching Board 2026-10-22, session-screens-runna Part 12). A range needs one
 * pace band to govern the whole run, so a race-pace finish, walk breaks and hard sessions get the single figure.
 * A race and a time trial say nothing: a time there reads as a target.
 */
export function runCardTime(session: Session, leadsWithTime: boolean, goalPace?: string | null): string | null {
  if (leadsWithTime || session.type === 'race' || isTimeTrial(session)) return null
  const paces = Array.from((session.pace_target ?? '').matchAll(/(\d+):(\d{2})/g)).map(m => Number(m[1]) + Number(m[2]) / 60)
  const oneBand = !isHardEffort(session) && !session.lr_segment_pace && !compose(session, goalPace)?.race_pace_segment && !session.run_walk_strategy
  const text = oneBand && session.distance_km && paces.length === 2
    ? formatDurationRange(session.distance_km * Math.min(...paces), session.distance_km * Math.max(...paces))
    : formatDurationRange(session.duration_mins, session.duration_mins)
  return text && `~${text}`
}

/** "Run 6 minutes, walk 1. Repeat." The rest of the instruction is on the session screen. */
export function runWalkLine(strategy: string | null | undefined): string | null {
  return strategy ? strategy.split(/(?<=\.)\s+/).slice(0, 2).join(' ') : null
}
