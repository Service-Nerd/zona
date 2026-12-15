// ENRICH-SESSION-KEY-INVALID-01 (2026-12-15) — a session key the model got wrong must cost that one entry, not the
// whole reply.
//
// Both enrichers validate `weeks[].sessions` as a partial record over the seven day keys, and a schema failure is
// not retried: it discards every label, note, intro, score and debrief in the reply. Seen once in testing
// (`note_wed_strides`, PLAN-REVEAL-COACH-INTRO-RESTATE-01's A/B run); 0 of 72 live `plan_enrich_failed` events.
// Same shape as `clampConfidenceScore`: repair before validation, return what was repaired so the caller records it.
//
// Three cases, decided per key:
//   · a real day written another way (`Wed`, `WED`, `wednesday`, `wed `) is MOVED onto its key, so the copy the
//     model wrote for that day is kept (code review: an exact match dropped it as if invented);
//   · a key that is no day at all (`note_wed_strides`) is DROPPED: it names no session to merge into;
//   · if NO key in the whole reply is a day, nothing is touched. That is the model getting the format wrong
//     wholesale, and repairing it would empty every session map and report `applied` over a reply with no session
//     voice. Left alone, it fails validation as before and the enrichment-health metrics still count it.
import { DAY_KEYS } from '@/lib/engine'

export interface SessionKeyRepair {
  /** Keys that name no day, removed. Capped at 12, like `plan_enrich_week_copy_rejected`. */
  dropped: { week: number | null; key: string }[]
  /** Real days written another way, moved onto the day key. Capped at 12. */
  renamed: { week: number | null; from: string; to: string }[]
  /** Uncapped totals, so the cap cannot hide the size of a bad reply. */
  droppedCount: number
  renamedCount: number
}

const CAP = 12
const DAY_BY_NAME: Record<string, string> = Object.fromEntries(DAY_KEYS.flatMap(d => {
  const full = ({ mon: 'monday', tue: 'tuesday', wed: 'wednesday', thu: 'thursday', fri: 'friday', sat: 'saturday', sun: 'sunday' } as Record<string, string>)[d]
  return [[d, d], [full, d]]
}))

/** The day key a session key means, or null when it names no day. */
export function dayKeyFor(key: string): string | null {
  return DAY_BY_NAME[key.trim().toLowerCase()] ?? null
}

/** Repairs `weeks[i].sessions` keys IN PLACE as described above, and returns what it did (null: nothing to do). */
export function repairSessionKeys<T>(parsed: T): { parsed: T; repair: SessionKeyRepair | null } {
  const weeks = (parsed as { weeks?: unknown } | null)?.weeks
  if (!Array.isArray(weeks)) return { parsed, repair: null }
  type Plan = { w: Record<string, unknown>; n: number | null; key: string; day: string | null }
  const plans: Plan[] = []
  for (const w of weeks) {
    const sessions = (w as { sessions?: unknown } | null)?.sessions
    if (!sessions || typeof sessions !== 'object' || Array.isArray(sessions)) continue
    const n = (w as { n?: unknown }).n
    for (const key of Object.keys(sessions)) {
      plans.push({ w: sessions as Record<string, unknown>, n: typeof n === 'number' ? n : null, key, day: dayKeyFor(key) })
    }
  }
  const off = plans.filter(p => p.day !== p.key)
  if (!off.length) return { parsed, repair: null }
  if (!plans.some(p => p.day)) return { parsed, repair: null }   // wholesale wrong: let validation fail it

  const repair: SessionKeyRepair = { dropped: [], renamed: [], droppedCount: 0, renamedCount: 0 }
  for (const p of off) {
    const value = p.w[p.key]
    delete p.w[p.key]
    // A renamed key never overwrites copy already under the exact day key: the exact key is the model's own answer.
    if (p.day && !(p.day in p.w)) {
      p.w[p.day] = value
      repair.renamedCount++
      if (repair.renamed.length < CAP) repair.renamed.push({ week: p.n, from: p.key.slice(0, 40), to: p.day })
    } else {
      repair.droppedCount++
      if (repair.dropped.length < CAP) repair.dropped.push({ week: p.n, key: p.key.slice(0, 40) })
    }
  }
  return { parsed, repair }
}
