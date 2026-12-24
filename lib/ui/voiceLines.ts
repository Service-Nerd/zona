import { isHardEffortType, isHardDay, isLongRun, coachingSessionType } from '@/lib/engine/client'
import type { Session } from '@/types/plan'
import { BRAND } from '@/lib/brand'
import { formatSessionMetric, type DistanceUnits, type SessionMetric } from '@/lib/format'

// One-line voice anchors per session type — used wherever the app needs a
// single concrete coaching sentence in Zonna voice. Extracted from
// DashboardClient (HOOK-01) so the daily push cron and unit tests can use it
// without dragging in the dashboard tree.
//
// Returns null for unknown types so callers can render nothing.
//
// LR-VOICE-LINE-01: takes the SESSION, never its `type`. The engine types a long run `easy` (`role: 'long_run'`), so a
// type string gave every long run the easy line, on the session screen and in the morning push.
type VoicedSession = Pick<Session, 'type'> & Partial<Pick<Session, 'role' | 'label' | 'lr_segment_pace' | 'duration_mins'>>
export function getSessionVoiceLine(session: VoicedSession | null | undefined): string | null {
  if (!session) return null
  // 👤 Founder's words, 2026-12-24. A long run that finishes at race pace is not slow, or conversational, the whole way.
  if (isLongRun(session) && session.lr_segment_pace) return 'Hold back early. The work is at the end.'
  switch (coachingSessionType(session)) {
    case 'easy':
    case 'run':       return "Conversational the whole way. If you can talk, you're in."
    // Under an hour, or with no time on the session, "Hours" would be untrue (148 of 577 live long runs, 2026-12-24).
    case 'long':      return (session.duration_mins ?? 0) >= 60 ? 'Hours, not effort. Slower than you think you should.' : 'Slower than you think you should.'
    case 'quality':
    case 'tempo':     return "Comfortably hard. Not all-out. Hold the line."
    // The reps line is RIGHT for intervals and was shared with 'hard', which has none.
    case 'intervals': return "Hard on the reps. Easy on the rests. Don't blur it."
    // 🔴 IT DESCRIBED A SESSION THE RUNNER IS NOT DOING — §33's failure mode, the same
    // class as ULTRA-VOICE-REPURPOSED-01. There are no reps and no rests in a time trial;
    // the prescription is `{distance} km as hard as you can hold`, so the copy names the
    // real failure mode instead, which is starting faster than you can sustain.
    case 'hard':      return "As hard as you can hold, all the way. Not as hard as you can start."
    case 'race':      return "This is the day. Trust the work."
    case 'recovery':  return "Slower than easy. Yes, that slow."
    case 'strength':  return "Build the body that holds the zones."
    case 'rest':      return "Do nothing. It helps."
    default:          return null
  }
}

// The distance/duration summary appended to the title comes from the single
// formatter (ADR-015 / INV-FMT-001). The caller passes the ALREADY-RESOLVED
// metric + units: send-daily resolves per-session override → plan primary_metric
// → global preference via resolveSessionMetric, and fetches units via
// getUserDisplayPrefs. So the push and the in-app card can never disagree, and
// the push honours km/mi instead of the old hardcoded 'km'.
export interface PushDisplay {
  units: DistanceUnits
  metric: SessionMetric
}
const DEFAULT_PUSH_DISPLAY: PushDisplay = { units: 'km', metric: 'distance' }

/** The next demanding session this training week, used to give an easy/recovery
 *  day its purpose ("Intervals Thursday"). Computed by the caller from the plan. */
export interface NextKeySession {
  type: string
  dayName: string
}

/** The key-session label for a session (its `keySessionNoun` key), or null if it is not one. Used by the morning
 *  push to find "the next key session this week". */
export function keySessionLabel(s: Pick<Session, 'type' | 'role'> & { key_session?: boolean | null }): string | null {
  // QUALITY-TYPE-NO-OWNER-01: a hard DAY. The long run is `easy` + `role: long_run`, so the old set's 'long' never
  // found it; `coachingSessionType` names it 'long', which `keySessionNoun` already words as "Long run".
  if (isHardDay(s)) return coachingSessionType(s)
  return s.type === 'race' || s.key_session ? s.type : null
}

// Short noun for an upcoming key session — the "why" tag on an easy/recovery day.
function keySessionNoun(type: string): string {
  switch (type) {
    case 'intervals': return 'Intervals'
    // PUSH-TT-NOUN-01 — `type: 'hard'` IS the time trial and nothing else
    // (`isTimeTrial` in sessionRole.ts is exactly `type === 'hard'`), so sharing the
    // 'intervals' word told every runner their benchmark was a rep session. It is a
    // continuous maximal effort: `{distance} km as hard as you can hold`, RPE 9, no pace
    // target (SESSION-COLOUR-TT-01, §78/CD-8).
    // ⚠️ NOT "5K time trial": the distance is `cfg.distance_km` and `NextKeySession`
    // carries only a type and a day name, so naming 5 here would invent a number.
    case 'hard':     return 'Time trial'
    case 'quality':
    case 'tempo':    return 'Tempo'
    case 'long':     return 'Long run'
    case 'race':     return 'Race day'
    default:         return 'A hard one'
  }
}

// Push title (HOOK-01, redesigned POST-RUN-02-era). Drops the bureaucratic
// "Today:" prefix — the lock screen already shows the app name and a morning
// timestamp — and instead carries the temporal anchor naturally ("...today") in
// a register that fits the day: relief on rest, respect on the long/hard days,
// reassurance on easy. The session metric (the genuinely useful "what") is kept.
//
// On easy/recovery days, when a key session is coming later this week, the title
// names it ("Easy 45m today. Intervals Thursday.") — reframing the easy day from
// a lesser run into the thing that protects the hard one, which is the whole
// zone-discipline thesis. Body copy (buildDailyPushBody) carries the execution
// coaching and is unchanged.
export function buildDailyPushTitle(
  session: (VoicedSession & Pick<Session, 'duration_mins' | 'distance_km'>) | null,
  nextKey: NextKeySession | null = null,
  display: PushDisplay = DEFAULT_PUSH_DISPLAY,
): string {
  if (!session) return 'Nothing today. On purpose.'
  const metric = formatSessionMetric(session, display.metric, display.units)

  switch (coachingSessionType(session)) {
    case 'easy':
    case 'run':
    case 'recovery': {
      const word = session.type === 'recovery' ? 'Recovery' : 'Easy'
      const base = metric ? `${word} ${metric} today.` : `${word} one today.`
      return nextKey ? `${base} ${keySessionNoun(nextKey.type)} ${nextKey.dayName}.` : base
    }
    case 'long':
      return metric ? `The long one today. ${metric}.` : 'The long one today.'
    case 'quality':
    case 'tempo':
      return metric ? `The hard one's today. ${metric}.` : "The hard one's today."
    case 'intervals':
      return metric ? `Intervals today. ${metric}.` : 'Intervals today.'
    case 'hard':
      // The same wrong noun, on the day's own title, which the item did not name:
      // a runner opening their phone on benchmark morning read "Intervals today".
      // ⚠️ 'intervals' and 'hard' SHARED this branch, so the first cut of the fix handed
      // interval sessions the time-trial title — the defect mirrored. A pre-existing arm
      // caught it, which is the argument for running the whole file rather than the new arms.
      return metric ? `Time trial today. ${metric}.` : 'Time trial today.'
    case 'race':
      return 'Race day.'
    case 'strength':
      return 'Strength today.'
    case 'cross-train':
      return metric ? `Cross-train today. ${metric}.` : 'Cross-train today.'
    case 'rest':
      return 'Nothing today. On purpose.'
    default:
      return metric ? `Training today. ${metric}.` : 'Training today.'
  }
}

// Push body: one voice line, no emoji. Rest days return the rest voice line.
// Unknown types fall back to the brand voice anchor so the push is never empty.
export function buildDailyPushBody(session: VoicedSession | null | undefined): string {
  return getSessionVoiceLine(session) ?? BRAND.voiceAnchor
}

// ─── Link-time post-run push (POST-RUN-02) ──────────────────────────────────

// Highest bpm integer in a plan hr_target string — the zone ceiling.
// Formats: "< 145 bpm" (single ceiling) | "155–168 bpm" (range upper bound).
// Returns null when no number is present (legacy/untargeted sessions).
function parseHrCeiling(hrTarget: string | null | undefined): number | null {
  const nums = hrTarget?.match(/\d+/g)
  if (!nums?.length) return null
  return Math.max(...nums.map(Number))
}

// Session types where staying *under* the HR ceiling is the whole point.
const CONTROLLED_ZONE_TYPES = new Set(['easy', 'long', 'recovery', 'run'])
// Hard days — high HR is expected, so we acknowledge the effort, never an HR verdict.

/**
 * Copy for the confident auto-link push that fires the instant a run matches a
 * planned session (autoAnalyse.ts), BEFORE the analysis round-trip.
 *
 * Behavioural intent (POST-RUN-02): the lock-screen line should prove Kit
 * actually *looked* — a morsel drawn from data we already hold at link time
 * (average HR vs the planned zone) — and frame RPE entry as the runner's half
 * of the read, not a chore. The title carries recognition; the body keeps the
 * "how did it feel?" CTA that the Post-Run screen header mirrors, so the
 * tap-through is a continuation, not a new question.
 *
 * Why it does NOT call the reframe risk gate (reframeRiskGate.ts): that gate
 * needs this session's coaching_flag and HR drift — neither is computed yet at
 * link time (firing early is the point). So praise here is safe-by-construction
 * instead: the only praise line ("Held the zone") fires solely when average HR
 * sat at or under the planned ceiling — a fact about THIS run's control, never
 * a verdict on the training trajectory — so it can't become praise-against-a-
 * warning. Severity (drift/overload) is still caught by the in-app gate on the
 * very screen this push opens.
 */
export function buildLinkPushCopy(
  session: (Pick<Session, 'type' | 'hr_target'> & Partial<Pick<Session, 'lr_segment_pace'>>) | null | undefined,
  avgHr: number | null | undefined,
): { title: string; body: string } {
  const type    = session?.type
  const ceiling = parseHrCeiling(session?.hr_target)
  const hasHr   = typeof avgHr === 'number' && avgHr > 0

  // Controlled-zone day with a ceiling we can compare against. A long run that finishes at race pace is not one:
  // `hr_target` caps its easy part only, so its whole-run average says nothing either way (LONG-RUN-TYPE-READERS-01).
  if (type && !session?.lr_segment_pace && CONTROLLED_ZONE_TYPES.has(type) && hasHr && ceiling != null) {
    return avgHr <= ceiling
      ? { title: 'Held the zone on that one.', body: 'Numbers look good. How did it feel?' }
      : { title: 'Bit warm, that one.',        body: 'Numbers say one thing. How did it feel?' }
  }

  // Hard session — credit the effort, leave the HR read for inside.
  if (isHardEffortType(type)) {
    return { title: "That's the hard one done.", body: `${BRAND.coachName}'s reading it. How did it feel?` }
  }

  // No HR, no parseable target, strength/cross/race/rest: neutral recognition,
  // the read is on its way.
  return { title: "That one's in.", body: `${BRAND.coachName}'s reading it. How did it feel?` }
}

/** RUN-UNMATCHED-PROMPT-01 — the prompt for a run that could not be linked. 👤 Wording is the founder's, approved 2026-12-07;
 *  it must never name what did not match (Design Board 2026-12-07, Collins LOST). */
export function buildUnmatchedPushCopy(): { title: string; body: string } {
  return { title: 'Run saved.', body: 'Which session was it? Tap to log it.' }
}
