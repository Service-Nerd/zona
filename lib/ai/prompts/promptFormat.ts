// Distance formatting for model prompts — BUG-KIT-DECIMALS-01.
//
// ADR-015 makes `lib/format.ts` the sole owner of every distance string the
// runner reads. `formatDistanceForPrompt()` was carved out of that rule on the
// argument that a prompt is not a display surface: it keeps full precision so
// the model can do arithmetic that agrees with the engine's own.
//
// That hole is the width of the AI layer. A number handed to Kit BECOMES
// user-facing the moment Kit repeats it — and Kit repeats distances constantly.
// Founder, 2026-09-11: "Kit says 5.7km, the plan says 6km, on the same screen."
//
// So the carve-out narrows to what it was actually for. The split is by what
// the number IS, not by which prompt it lands in:
//
//   fmtPlanned — a distance the ENGINE PRESCRIBED (session distance, weekly
//                target). The runner is looking at this number on the session
//                card or the plan header, where `formatDistance()` rounds it to
//                whole units. Kit must quote the same string.
//   fmtRace    — a race distance. The race card carries its iconic decimal
//                (`exact: true` → "21.1km", "42.2km"), never "42.195km".
//   fmtDist    — a MEASURED or ANALYTICAL value: what the runner actually ran,
//                a cohort median, a multi-month trend anchor, a phase total.
//                Precision is legitimate here and `dp` stays explicit.
//
// ⚠️ THE ONE EXCEPTION, and it is not an oversight. On a PLANNED-vs-ACTUAL
// COMPARISON — sessionFeedback / sessionReframe's "Planned distance / Actual
// distance", weeklyReport's volume line — the planned number goes through
// `fmtDist(km, 1)`, NOT `fmtPlanned`. Two reasons, both load-bearing:
//   1. Both sides of a comparison must carry the SAME precision. Quote a 5.5km
//      session as "6km" beside an actual of "5.5km" and the model narrates a
//      shortfall that did not happen — its own few-shot example is "Cut it 2km
//      short". That risk is what `formatDistanceForPrompt`'s raw km path was
//      built for (FMT-01, §66) and the reason is still good.
//   2. It is what the runner sees there anyway. The comparison line the app
//      renders beside Kit's feedback uses `formatDistance(…, { exact: true })`
//      for BOTH numbers (`manualSessionFeedback.ts`, `DashboardClient` distLine),
//      so 1dp matches that surface exactly.
// Measured 2026-09-11: every prescribed session distance the engine emits is at
// most 1dp (25,959 sessions over 621 cohort plans; 49.6% whole, 50.4% one
// decimal), so 1dp on a comparison is lossless.
//
// Guarded by `promptDistanceParity.test.ts`, which fails if a prompt builder
// passes a prescribed field through `fmtDist`.

import { formatDistance, formatDistanceForPrompt, type DistanceUnits } from '@/lib/format'

export const PROMPT_DISTANCE_FALLBACK = '—'

export interface PromptDistanceFormatters {
  /** Measured / analytical distances. `dp` null keeps the raw value. */
  fmtDist: (km: number | null | undefined, dp?: number | null) => string
  /** A distance the engine prescribed — matches the session card and plan header. */
  fmtPlanned: (km: number | null | undefined) => string
  /** A race distance — matches the race card's iconic decimal. */
  fmtRace: (km: number | null | undefined) => string
}

/**
 * One set of distance formatters bound to the runner's unit preference.
 *
 * Replaces the `const fmtDist = …` closure that was redeclared identically in
 * nine prompt builders; they now share an owner, so the planned/measured split
 * cannot be got right in one file and wrong in the next.
 */
export function promptDistanceFormatters(units: DistanceUnits): PromptDistanceFormatters {
  return {
    fmtDist: (km, dp = null) => formatDistanceForPrompt(km, units, dp) ?? PROMPT_DISTANCE_FALLBACK,
    fmtPlanned: (km) => formatDistance(km, units) ?? PROMPT_DISTANCE_FALLBACK,
    fmtRace: (km) => formatDistance(km, units, { exact: true }) ?? PROMPT_DISTANCE_FALLBACK,
  }
}

/**
 * A share of a run's TIME, in words: "most of the run". Heart-rate time outside the zone reaches the model this way,
 * because a percentage was repeated as an amount: "80% above your zone ceiling" (POST-RUN-CEILING-WORDS-01).
 */
export function shareOfRun(pct: number): string {
  const share = pct >= 90 ? 'nearly all' : pct >= 60 ? 'most' : pct >= 40 ? 'about half'
    : pct >= 10 ? 'part' : pct >= 0.5 ? 'a little' : 'none'
  return `${share} of the run`
}

/** Which side of the zone was the larger, when a run spent real time on both: the words alone can be the same for 39% and 11%. */
export function largerSide(abovePct: number | null | undefined, belowPct: number | null | undefined): string {
  if (abovePct == null || belowPct == null || Math.min(abovePct, belowPct) < 10) return ''
  const [above, below] = [Math.round(abovePct), Math.round(belowPct)]
  return above === below ? '' : above > below ? '; of the time outside it, more was above than below' : '; of the time outside it, more was below than above'
}

/** A share of a run in everyday fractions. */
export const partOfRun = (pct: number): string =>
  pct === 100 ? 'the whole run' : pct >= 85 ? 'nearly all of the run' : pct >= 71 ? 'about three quarters of the run'
    : pct >= 61 ? 'about two thirds of the run' : pct >= 53 ? 'just over half the run' : pct >= 47 ? 'about half the run'
      : pct >= 42 ? 'nearly half the run' : pct >= 36 ? 'over a third of the run' : pct >= 29 ? 'about a third of the run' : pct >= 20 ? 'about a quarter of the run'
        : pct >= 10 ? 'a small part of the run' : 'almost none of the run'

/**
 * Where the heart rate was, largest first, with the comparison already made. Given three percentages, the model compared them itself and got it
 * wrong: a run 51% in and 38% above "spent more time above the band than in it" (FEEDBACK-SPLIT-MISREAD-01).
 */
export function zoneSplitLine(inPct: number | null | undefined, abovePct: number | null | undefined, belowPct: number | null | undefined): string {
  const parts = ([['in the prescribed band', inPct], ['above it', abovePct], ['below it', belowPct]] as const)
    .flatMap(([where, pct]) => (pct == null ? [] : [{ where, pct }]))
    .sort((a, b) => b.pct - a.pct)
  if (parts.length === 0) return ''
  const [first, ...rest] = parts
  const said = rest.filter(p => p.pct > 0).map(p => `${p.where} for ${partOfRun(p.pct)}`)
  const never = rest.filter(p => p.pct === 0).map(p => `never ${p.where}`)
  const nearTie = rest.length > 0 && first.pct - rest[0].pct <= 3
  const headline = nearTie ? ', about the same as the next part' : parts.length < 3 ? '' : first.pct > 50 ? ', more than everywhere else put together' : ', the largest part but not most of the run'
  return [`${first.where} for ${partOfRun(first.pct)}${headline}`, ...said, ...never].join('; ')
}

/** How a session type is said to the model. A bare "long" is not something a runner did. */
export const spokenType = (type: string): string => (type === 'long' ? 'long run' : type)

/** For a note written AFTER a long run (AFTER-RUN-LONG-RUN-TYPE-01). */
export const LONG_RUN_DONE_RULE = 'This was the long run. Call it the long run, never an easy run, and never compare it with their easy runs'
/** The same, for one planned to get faster later on: the easy-zone figures are left out, because they would read as faults. */
export const FAST_FINISH_DONE_RULE = 'This long run was planned to start easy and get faster later on, on purpose. A faster second half and a rising heart rate are what was asked for: never call them a fault, never say they ran too hard or should have held an even or easy effort, and never say it was meant to be all easy. You have no record of the faster part: a high effort or tired legs do not show it happened. Never say the second half, the finish or the session worked, went as planned or as intended, did its job or was missed, and do not name its pace. A low effort score is fine: never say they held back, had more to give, or should push harder next time. About this run, talk only of how far they went (against the plan, if it gives a distance), the effort and how they felt'
/** With no planned distance to hold it against, the model invented a shortfall. */
export const LONG_RUN_BY_TIME_RULE = 'The plan set this run by time, not distance: never say it was short or long, and never tell them to go further next time'
/** In place of the average, which was read against the easy zone. */
export const FAST_FINISH_HR_LINE = 'Heart rate: recorded, but one average cannot measure this run, so do not cite a figure or a zone'
/** On such a run heat may explain how it felt, never the heart rate: that was planned to rise. */
export const FAST_FINISH_HEAT_RULE = 'The weather can make a run feel harder. Say nothing about what it did to heart rate or pace'
/** One the app cut back after planning it: what the runner was asked to do is no longer the faster finish. */
export const FAST_FINISH_CUT_RULE = 'The app cut this long run back after it was planned, so its heart rate and pace cannot be judged: say nothing about whether they were right. About this run, talk only of how far they went (against the plan, if it gives a distance), the effort and how they felt'

/** Said beside a long run that is built to get faster, in a list of the week's sessions. */
export const FAST_FINISH_NOTE = 'starts easy and gets faster later on, on purpose'
/** What may not be said about one (COACH-NOTE-LONG-RUN-TYPE-01's rule, for the weekly prompts). */
export const FAST_FINISH_RULE = 'A long run that gets faster later on starts easy: never tell them to open at a faster pace, never say that run is all easy, all conversational or in one zone, never urge them to push the faster part, and never name its pace or a split'
