// REST-DAY-RUN-UNSEEN-01 — the runner's answers to "Same run?", kept in the hand-logged run's own identity.
//
// An off-plan log's `manual_uuid` is `manual-offplan-{ms}-{rand}`. Each answer adds `~same~{apple_health_uuid}` or
// `~two~{apple_health_uuid}`, naming the recorded run it was about. Every reader that counts runs already selects
// `manual_uuid` for `dedupeRuns`, which stops counting a `same` log. Nothing is deleted; removing the suffix undoes it.
const OFF_PLAN = /^manual-offplan-(\d+)-[a-z0-9]+(?=~|$)/

export type SameRunAnswer = 'same' | 'two'

export const isOffPlanLog = (uuid: string | null | undefined): uuid is string => !!uuid && OFF_PLAN.test(uuid)

/** The key as the log sheet minted it, without any answers. */
export const offPlanLogBase = (uuid: string): string | null => uuid.match(OFF_PLAN)?.[0] ?? null

/** What the runner has said about this log, per recorded run. Empty when they have not answered. */
export function sameRunAnswers(uuid: string | null | undefined): { answer: SameRunAnswer; of: string }[] {
  return isOffPlanLog(uuid)
    ? Array.from(uuid.matchAll(/~(same|two)~([^~]+)/g)).map(m => ({ answer: m[1] as SameRunAnswer, of: m[2] })) : []
}

/** The log's key with this answer on it. An earlier answer about the same recorded run is replaced; others stay. */
export function withSameRunAnswer(uuid: string, answer: SameRunAnswer, of: string): string {
  const kept = sameRunAnswers(uuid).filter(a => a.of !== of)
  return [uuid.match(OFF_PLAN)?.[0] ?? uuid, ...[...kept, { answer, of }].map(a => `~${a.answer}~${a.of}`)].join('')
}

type Ids = { manual_uuid?: string | null; apple_health_uuid?: string | null; strava_activity_id?: string | number | null }

/** An off-plan log no device has since claimed. Ingest can turn a hand log into the recorded run; that row IS the run. */
export const isUnclaimedOffPlanLog = (r: Ids): boolean =>
  isOffPlanLog(r.manual_uuid) && r.apple_health_uuid == null && r.strava_activity_id == null

/**
 * A log whose stored time says nothing about when the run was: it was put on a past day by the runner, or they have
 * already answered about it. One typed as the run happened keeps the ordinary time-and-distance merge.
 */
export function isUntimedOffPlanLog(r: Ids & { start_date: string }): boolean {
  if (!isUnclaimedOffPlanLog(r)) return false
  const typedAt = Number(r.manual_uuid!.match(OFF_PLAN)![1])
  return sameRunAnswers(r.manual_uuid).length > 0 || Math.abs(new Date(r.start_date).getTime() - typedAt) > 3_600_000
}

/** The runner said this hand log is a run we also recorded, so it is not a second one. */
export const isAnsweredSame = (r: Ids): boolean => isUnclaimedOffPlanLog(r) && sameRunAnswers(r.manual_uuid).some(a => a.answer === 'same')
