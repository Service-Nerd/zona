/**
 * B5-NOTE-TRUTH-01 — the notes, corrected against the plan as it was finally built.
 *
 * Most plan-level notes are composed mid-build, from the decision that produced them, and two later
 * passes still move sessions (§90 Am. 1's quality yield and §82 Am. 2's weekday cap). A note written
 * from the decision can therefore describe a plan the runner does not hold. This pass runs once, at
 * the end of `buildPlan`, reads the FINAL weeks, and swaps a sentence for its founder-approved
 * variant (2026-12-05) only where the stored one is false. A note that is true is left alone.
 *
 * Each correction names the B5 gate class it answers. The gate (`noteTruth.test.ts`) judges the
 * result with its own predicates, which read the plan independently of the facts below: a checker
 * that shared these helpers could not catch them being wrong.
 */
import type { GeneratorInput, Plan, Week } from '@/types/plan'
import { DAY_ORDER } from '@/lib/plan/days'
import { isLongRun, isQualitySession, isTimeTrial } from '@/lib/plan/sessionRole'
import { V1_SESSION_CATALOGUE } from '@/lib/plan/sessionCatalogueData'
import { sessionKmSelfPaced } from '@/lib/plan/sessionDistance'
import { FITNESS_RANK, type FitnessLevel } from '@/lib/plan/fitnessAssessment'
import { formatDuration } from '@/lib/format'
import { appendCoachNote } from '@/lib/engine/planner/coachNotes'
import { GENERATION_CONFIG } from '@/lib/plan/generationConfig'
import { REENTRY_OPENER } from '@/lib/engine/planner/reentryCopy'

// ── Facts read from the final weeks ──────────────────────────────────────────────────────────────

const NOT_A_RUN = new Set(['rest', 'strength', 'cross-train', 'cross_train', 'cross'])
// Mon→sun, not key insertion order: a moved session is re-keyed, and "the first long run" must be the same session
// the gate's `longRunOf` reads (code review).
const runs = (w: Week) => DAY_ORDER.map(d => w.sessions?.[d]).filter((s): s is NonNullable<typeof s> => !!s && !NOT_A_RUN.has(s.type))
const training = (p: Plan) => p.weeks.filter(w => w.n > 0 && w.type !== 'race' && w.phase !== 'foundation')
const loading = (p: Plan) => training(p).filter(w => w.type !== 'deload' && w.badge !== 'deload' && w.phase !== 'taper')
const peakKm = (p: Plan) => Math.max(0, ...loading(p).map(w => w.weekly_km ?? 0))
const week1Km = (p: Plan) => training(p).find(w => w.n === 1)?.weekly_km ?? 0
/** The claim every variant makes after the opener: a statement about the plan's FIRST quality session. */
const REENTRY_OPENS_CLAIM = /(starts|opens|leads) with tempo and threshold/
const qualityCount = (p: Plan) => training(p).reduce((a, w) => a + runs(w).filter(s => isQualitySession(s)).length, 0)
const hasTimeTrial = (p: Plan) => p.weeks.some(w => w.type !== 'race' && runs(w).some(s => isTimeTrial(s)))
/** Work at the runner's GOAL pace. Not any `lr_segment_pace`: on a withheld plan (§120 Am. 2) that field holds the
 *  runner's current race pace, and on a 5K/10K peak long run it holds HM pace (code review). A long-run segment
 *  counts only when it IS the goal pace the plan records. */
const hasGoalPaceWork = (p: Plan) => {
  const goal = p.meta.goal_pace_per_km
  // No recorded goal pace, no goal-pace work: `race_pace` can be stamped from a label alone (code review). And a
  // segment counts only on a marathon or HM plan, where §25's race-specific long run finishes at the goal pace; a
  // 5K/10K long run's HM-pace finish can match a slow goal to the second without being goal-pace work.
  const raceLongRun = (p.meta.race_distance_km ?? 0) >= 21
  return !!goal && !p.meta.goal_pace_withheld && p.weeks.some(w => runs(w).some(s =>
    s.stimulus === 'race_pace' || (raceLongRun && s.lr_segment_pace === goal)))
}
const km = (s: Parameters<typeof sessionKmSelfPaced>[0]) => sessionKmSelfPaced(s) ?? 0
/** Every loading week whose long run is over §52's cap share of the week, with that long run. */
// Never below a half: the sentence it triggers says "more than half of some weeks", whatever the cap is tuned to.
const LR_CAP = Math.max(GENERATION_CONFIG.LONG_RUN_MAX_PCT_OF_WEEKLY / 100, 0.5)
const lopsidedWeeks = (p: Plan) => loading(p).flatMap(w => {
  const tot = runs(w).reduce((a, s) => a + km(s), 0)
  const lr = runs(w).find(s => isLongRun(s) && km(s) > LR_CAP * tot)
  return tot > 0 && lr ? [{ w, lr }] : []
})
/** A whole-km figure strictly below `limit`, or one decimal where rounding would reach it. */
const below = (x: number, limit: number) => (Math.round(x) < limit ? Math.round(x) : Math.floor(x * 10) / 10)

// ── The approved sentences (founder, 2026-12-05) ─────────────────────────────────────────────────

const AT_CEILING_OPENING = 'Your weekly volume is already where this distance wants it, so this plan sharpens rather than builds. '
const GAINS_CLOSING = ' The gains here come from the quality sessions, not from more miles.'
const HOLDS_OPENING = 'This plan holds your fitness rather than growing it.'
const NOT_CHASE_OPENING = 'This plan is built to get you round, not to chase a time. '
const STILL_FITTER = ' You will still get fitter: starting from where you are, you could hardly not.'
const NOT_BUILD_OPENING = 'This plan is built to get you round, not to build you up. '
const NO_HARD_OPENING = 'This plan has no hard sessions in it.'
const SIGNAL_RULE = 'The plan uses the more cautious of the two for how much you run, and the less cautious for how hard. Building volume is where injuries come from, holding back intensity is where progress is lost.'
const RETURN_QUALITY = "So the plan keeps the mileage cautious while it rebuilds, but gives you real quality work rather than a true beginner's easy-only plan. Hard sessions ease in over the first few weeks (your fitness returns faster than your tendons and bones do), and recovery"
// Where a sentence's own claim stops being true. These are what the WORDS mean, not coaching choices: a peak at 97%
// of today still "holds" fitness, and a peak 10% over week 1 is not yet "building you up". The B5 predicates
// (`NT-HOLDS-BUT-CUTS`, `NT-SAYS-NOT-BUILD-BUT-BUILDS`) carry the same bands, written separately.
const HOLDS_BAND = 0.95
const BUILDS_RATIO = 1.25
const LOPSIDED_DECLARED = /most of the week|long run dominates weekly volume|more than half of some weeks/
// V7's closers (`coachNotes.ts`) and the founder's replacements for a taper that holds.
const TAPER_DROPS = ' Volume drops. Trust the work.'
const TAPER_DROPS_QUALITY = ' Intensity stays, volume drops.'
const TAPER_HOLDS = ' Volume holds close to your biggest week until race week, then drops.'
const TAPER_HOLDS_QUALITY = ' Intensity stays. Volume holds close to your biggest week until race week, then drops.'
// Founder wording 2026-12-05 (TAPER-FIRST-WEEK-HOLDS-01): one taper week holds, a later one drops.
const TAPER_HOLDS_FOR_NOW = ' Volume holds close to your biggest week for now, then drops before race day.'
const TAPER_HOLDS_FOR_NOW_QUALITY = ' Intensity stays. Volume holds close to your biggest week for now, then drops before race day.'
// A word-meaning band, like HOLDS_BAND, not a prescription: it decides when "because of a break" is the wrong cause,
// and changes no session. Measured: break notes sit at 0.80+ of the break's start, other-cause plans at 0.48.
const RETURNING_PLACEMENT_BAND = 0.75
const RETURNING_BREAK = /^Week 1 starts at (\d+) km rather than the (\S+) km you are running now, because you are coming back from a break\. It climbs from there\.$/

/** NT-REENTRY-OMISSION-WRONG, on its own so the reshape path can re-check it: an adjustment that downgrades the
 *  first threshold session makes "leads with tempo and threshold" false after generation said it was true
 *  (REENTRY-CUT-NOTE-FOLLOWUPS-01). */
export function reconcileReentryNote(plan: Plan): void {
  // NT-REENTRY-OMISSION-WRONG: every variant says the quality work opens with tempo and threshold. 13 golden plans
  // carry the note with no quality session, and 34 cohort-grid plans open on goal-pace reps. The opener alone is true
  // there (founder wording, 2026-12-06); nothing is added. An unclassifiable first session is left alone.
  // Same claim, same reading as the predicate: the catalogue row's category. A generated quality session is always
  // stamped (INV-PLAN-CATALOGUE-LINK); on a stored plan an unstamped first session is unclassifiable and left alone.
  // Every cause keeps the opener alone. A returning runner's tile is already labelled "Coming back", so the bare
  // "You are coming back." under it said the label twice (REENTRY-CUT-NOTE-FOLLOWUPS-01, 2026-12-07).
  const m = plan.meta
  if (m.intensity_reentry_omission_note && REENTRY_OPENS_CLAIM.test(m.intensity_reentry_omission_note)) {
    const first = plan.weeks.filter(w => w.n >= 1).flatMap(w => DAY_ORDER.map(d => w.sessions?.[d]).filter(s => !!s && isQualitySession(s)))[0]
    const cls = first ? V1_SESSION_CATALOGUE.find(r => r.id === first.catalogue_id)?.category : undefined
    if (!first || (cls && cls !== 'threshold')) {
      // A note stored before REENTRY-CAUSE-01 has no cause stamp, and its tile label is read from the words "coming
      // back" (`reentryNoteLabel`). The cut removes those words, so the cause they carried is stamped first, or a
      // reshape would move a returning runner's note from "Coming back" to "Quality timing" (code review, 2026-12-07).
      if (!m.intensity_reentry_cause && /coming back/i.test(m.intensity_reentry_omission_note)) m.intensity_reentry_cause = 'returning'
      m.intensity_reentry_omission_note = REENTRY_OPENER
    }
  }
}

/** NT-HR-ASSUMPTION-WRONG: the observed-max HR note promises "the NK time trial in your recalibration weeks", written
 *  before trials are placed. Where the plan holds none, the promise goes and the sentence before it stands alone. Every
 *  producer of the note calls this: race plans (here), base-build plans and the maintenance handoff (code review). */
export function dropUnplacedTrialPromise(plan: Plan): void {
  const m = plan.meta as unknown as Record<string, string | undefined>
  const hr = m.hr_assumption_note
  if (hr && !hasTimeTrial(plan)) m.hr_assumption_note = hr.replace(/ The [\d.]+K time trial in your recalibration weeks will sharpen this\./, '')
}

export function reconcilePlanNotes(plan: Plan, input: GeneratorInput): void {
  const m = plan.meta as unknown as Record<string, string | undefined>
  const current = input.current_weekly_km
  // No loading week, no peak to state: `Math.max(0, …)` would say "peaks at 0km" (code review).
  const hasPeak = loading(plan).length > 0

  // ── volume_constraint_note ──
  let v = m.volume_constraint_note
  if (v) {
    // NT-AT-CEILING-BUT-CUTS: "already where this distance wants it" on a plan that peaks below today.
    if (v.startsWith(AT_CEILING_OPENING) && hasPeak && current > 0 && peakKm(plan) < current) {
      v = `You already run more than this distance usually needs, so this plan peaks at ${below(peakKm(plan), current)}km, `
        + `below the ${current}km you run now, rather than adding to it. ` + v.slice(AT_CEILING_OPENING.length)
    }
    // NT-GAINS-FROM-QUALITY-NONE: the closing credits quality sessions the plan does not contain.
    if (v.includes(GAINS_CLOSING) && qualityCount(plan) === 0) v = v.replace(GAINS_CLOSING, '')
    // NT-HOLDS-BUT-CUTS: "holds your fitness" on a plan peaking under HOLDS_BAND of today's volume.
    if (v.startsWith(HOLDS_OPENING) && hasPeak && current > 0 && peakKm(plan) < HOLDS_BAND * current) {
      v = `This plan peaks at ${below(peakKm(plan), current)}km, below the ${current}km you run now.` + v.slice(HOLDS_OPENING.length)
    }
    // NT-NOT-CHASE-WITH-GOAL-PACE: "not to chase a time" on a plan that works the goal pace.
    if (v.startsWith(NOT_CHASE_OPENING) && hasGoalPaceWork(plan)) {
      // The opening's paired reassurance goes with it: it answers "get you round", and kept beside the
      // approved sentence it took the note to 122 words against PLAN-NOTE-LENGTH-01's 117.
      v = "This plan works on your goal pace, but it can't build the volume this distance usually asks for. "
        + v.slice(NOT_CHASE_OPENING.length).replace(STILL_FITTER, '')
    }
    // NT-SAYS-NOT-BUILD-BUT-BUILDS: "not to build you up" on a plan whose peak is BUILDS_RATIO × week 1 or more.
    const w1 = week1Km(plan)
    if (v.startsWith(NOT_BUILD_OPENING) && hasPeak && w1 > 0 && peakKm(plan) / w1 >= BUILDS_RATIO) {
      v = 'This plan is built to get you round. It builds from week 1, but not as far as this distance usually asks. ' + v.slice(NOT_BUILD_OPENING.length)
    }
    m.volume_constraint_note = v
  }

  // NT-LOPSIDED-UNDECLARED: a long run over §52's cap share of a loading week, said nowhere. Written on such a
  // long run rather than appended to the volume note, which would take that note past the rationale's
  // length ratchet (PLAN-NOTE-LENGTH-01, measured 150 words against 117).
  // ⚠️ A session holds at most three coach notes and `appendCoachNote` drops a fourth WITHOUT A WORD, so the
  // sentence goes on the first lopsided long run with room, else on another run in a lopsided week, since it is
  // about the week (measured: one golden plan's only lopsided long run already carried three).
  const lops = lopsidedWeeks(plan)
  // Session notes count as declared too, as the gate reads them, so a re-run cannot write the sentence twice.
  const declaredText = Object.keys(m).filter(k => k.endsWith('_note')).map(k => m[k]).join(' ') + ' '
    + plan.weeks.flatMap(w => runs(w).flatMap(s => s.coach_notes ?? [])).join(' ')
  if (lops.length && !LOPSIDED_DECLARED.test(declaredText)) {
    const weekday = input.max_weekday_mins != null ? formatDuration(input.max_weekday_mins) : null
    const hasRoom = (s: Parameters<typeof appendCoachNote>[0]) => (s.coach_notes ?? []).length < 3
    const at = lops.find(x => hasRoom(x.lr)) ?? lops.find(x => runs(x.w).some(hasRoom))
    const room = at && (hasRoom(at.lr) ? at.lr : runs(at.w).find(hasRoom))
    // The count is the runs placed in the lopsided weeks, not `days_available`: the frequency note often says the
    // plan uses fewer days than were declared, and the two notes must not disagree. Where those weeks differ, the
    // range (code review).
    const ns = lops.map(x => runs(x.w).length), lo = Math.min(...ns), hi = Math.max(...ns)
    const days = lo === hi ? `${lo} running day${lo === 1 ? '' : 's'}` : `${lo} to ${hi} running days`
    if (at && room) appendCoachNote(room, `With ${days}${weekday ? ` and ${weekday} on weekdays` : ''}, the long run is more than half of some weeks. That's the shape your days allow, not a mistake.`)
  }

  // ── fitness_signal_note (§79) ──
  const f = m.fitness_signal_note
  if (f) {
    const lv = /\((beginner|intermediate|experienced) on benchmark, (beginner|intermediate|experienced) on volume\)/.exec(f)
    if (lv && f.includes(SIGNAL_RULE)) {
      // NT-FITNESS-SIGNAL-*: the note states §79's rule; say the levels the plan actually used when they differ.
      const [a, b] = [lv[1] as FitnessLevel, lv[2] as FitnessLevel]
      const cautious = FITNESS_RANK[a] <= FITNESS_RANK[b] ? a : b, bold = cautious === a ? b : a
      const structural = plan.meta.fitness_level as FitnessLevel
      const intensity = (plan.meta.fitness_intensity_level ?? structural) as FitnessLevel
      if (structural !== cautious || intensity !== bold) {
        const declared = plan.meta.fitness_level_declared
        const why = intensity !== bold && declared === intensity ? ` ${cap1(intensity)} because that's the level you told us.`
          : structural !== cautious && declared === structural ? ` ${cap1(structural)} because that's the level you told us.` : ''
        m.fitness_signal_note = f.replace(SIGNAL_RULE, `This plan sets how much you run at ${structural} and how hard at ${intensity}.${why}`)
      }
    }
    // NT-FITNESS-SIGNAL-RETURN-NO-QUALITY: the return variant promises quality work the plan does not contain.
    if (f.includes(RETURN_QUALITY) && qualityCount(plan) === 0) {
      m.fitness_signal_note = f.replace(RETURN_QUALITY, 'So the plan keeps the mileage cautious while it rebuilds, and the quality work comes in once the base is back. Recovery')
    }
  }

  // ── hard_pref_note — NT-NO-HARD-SESSIONS-FALSE: "no hard sessions" on a plan with time trials ──
  const h = m.hard_pref_note
  // Only where the time trials ARE the hard sessions: with quality work too, "apart from the time trials" is false.
  if (h?.startsWith(NO_HARD_OPENING) && hasTimeTrial(plan) && qualityCount(plan) === 0) {
    m.hard_pref_note = 'No hard sessions apart from the time trials, which show how your fitness is moving.' + h.slice(NO_HARD_OPENING.length)
  }

  // ── hr_assumption_note — NT-HR-ASSUMPTION-WRONG: a device-observed max promises "the 5K time trial in your
  // recalibration weeks", written before the trials are placed; §78 places none where no week has room. Measured on the
  // golden corpus 2026-12-06: 30 of 64 such notes had no trial. The promise goes; the sentence before it stands alone.
  dropUnplacedTrialPromise(plan)
  reconcileReentryNote(plan)

  // ── NT-TWO-SHORTFALL-CAUSES: one shortfall, two notes naming two causes. ──
  // The injury cap's sentence carries the weekday limit as a second cause. It is kept in
  // `volume_shortfall_note`'s field, because that field is what INV-PLAN-VOLUME-SHORTFALL-DECLARED
  // requires and what the rationale ranks with the constraints; `peak_shortfall_note` then goes.
  const peak = m.peak_shortfall_note, vol = m.volume_shortfall_note
  if (peak && vol) {
    const lever = /If you want it back, (.+) is the lever\./.exec(vol)?.[1]
    const limit = /Your weekday limit of ([^:]+?) is shaping/.exec(vol)?.[1]
    // Without a weekday limit this is not the shape the fold was written for: both notes stay. A guard, never a
    // `return`, so a correction added below this block cannot be skipped (code review).
    if (limit) {
      m.volume_shortfall_note = `${peak} Your weekday limit of ${limit} also holds it down${lever ? `; ${lever} would lift that part` : ''}.`
      delete m.peak_shortfall_note
    }
  }
  // ── NT-TAPER-UNDECLARED (founder wording 2026-12-05): "Volume drops" on a taper that never drops. ──
  // Measured: on 12 golden plans every taper week is within HOLDS_BAND of the peak, because the short runs sit at
  // their floor and the long run holds (the prescription question is filed for the Coaching Board,
  // TAPER-HELD-AT-PEAK-01). Only the false closer moves, and only where race week then does drop.
  const tapers = training(plan).filter(w => w.phase === 'taper')
  const raceWk = plan.weeks.find(w => w.type === 'race')
  const pk = peakKm(plan)
  if (hasPeak && tapers.length && tapers.every(w => (w.weekly_km ?? 0) >= HOLDS_BAND * pk)
    && raceWk?.weekly_km != null && raceWk.weekly_km < HOLDS_BAND * pk) {
    // "…until race week, then drops" claims race week drops, so it needs race week's km. Absent, "Volume drops"
    // stays: false, and it reaches the runner; only the corpus gate (NT-TAPER-UNDECLARED) would see it, and no
    // golden plan has the shape (0 of 649 race weeks lack km).
    for (const w of plan.weeks) for (const sn of Object.values(w.sessions ?? {})) {
      if (!sn?.coach_notes) continue
      sn.coach_notes = sn.coach_notes.map(n => n && /^\w+ week taper\./.test(n)
        ? n.replace(TAPER_DROPS_QUALITY, TAPER_HOLDS_QUALITY).replace(TAPER_DROPS, TAPER_HOLDS)
        : n) as typeof sn.coach_notes
    }
    // The taper week's THEME says "Volume drops" too (`weekTheme`, weekCopy.ts), on the week card itself (code
    // review). Same approved sentence, without the leading space the coach-note closer carries.
    for (const w of tapers) {
      if (w.theme?.startsWith('Volume drops. Intensity stays.')) w.theme = TAPER_HOLDS_QUALITY.trim()
      else if (w.theme?.startsWith('Volume drops.')) w.theme = TAPER_HOLDS.trim()
    }
  } else if (hasPeak && tapers.length) {
    // TAPER-FIRST-WEEK-HOLDS-01: the taper as a whole drops, but a week inside it holds near the peak, and that
    // week's card and notes say "Volume drops". Judged per week: only a held week with a lighter week after it.
    // A race week with no `weekly_km` is not a lighter week: absence is not 0 (code review), and the gate skips it too.
    const after = (w: Week) => [...tapers, ...(raceWk ? [raceWk] : [])].filter(x => x.n > w.n && x.weekly_km != null)
    for (const w of tapers) {
      if ((w.weekly_km ?? 0) < HOLDS_BAND * pk) continue
      if (!after(w).some(x => (x.weekly_km ?? 0) < HOLDS_BAND * pk)) continue
      if (w.theme?.startsWith('Volume drops. Intensity stays.')) w.theme = TAPER_HOLDS_FOR_NOW_QUALITY.trim()
      else if (w.theme?.startsWith('Volume drops.')) w.theme = TAPER_HOLDS_FOR_NOW.trim()
      for (const sn of Object.values(w.sessions ?? {})) {
        if (!sn?.coach_notes) continue
        sn.coach_notes = sn.coach_notes.map(n => n && /^\w+ week taper\./.test(n)
          ? n.replace(TAPER_DROPS_QUALITY, TAPER_HOLDS_FOR_NOW_QUALITY).replace(TAPER_DROPS, TAPER_HOLDS_FOR_NOW)
          : n) as typeof sn.coach_notes
      }
    }
  }

  // ── NT-RETURNING-WRONG-CAUSE (founder wording 2026-12-05): "coming back from a break" where week 1 sits well
  // under where the break alone would put it, and what holds it there is the runner's longest recent run. ──
  const r = m.returning_runner_note
  const ret = r && RETURNING_BREAK.exec(r)
  const wk1 = training(plan).find(w => w.n === 1)
  const lrRecent = input.longest_recent_run_km
  // "Well under": below RETURNING_PLACEMENT_BAND of where the break alone puts week 1, past what session placement
  // takes off a week. The gate's predicate states the same band in its own words.
  if (ret && wk1 && lrRecent > 0
    && week1Km(plan) < GENERATION_CONFIG.FRESH_RETURN_START_FRACTION * current * RETURNING_PLACEMENT_BAND) {
    const rs = runs(wk1), lr = rs.find(s => isLongRun(s))
    // AT the longest recent run, not merely under it: a long run well below it is held by something else.
    const lrBound = lr && Math.abs(km(lr) - lrRecent) <= GENERATION_CONFIG.DISTANCE_ROUNDING_PRECISION_KM
    if (lr && lrBound && rs.every(s => s === lr || km(s) < km(lr))) {
      // The final week's figure, not the one captured when the note was first written.
      m.returning_runner_note = `Week 1 starts at ${Math.round(week1Km(plan))} km rather than the ${ret[2]} km you are running now, `
        + `because your longest recent run is ${lrRecent} km and the other runs stay shorter than the long run. It climbs from there.`
    }
  }
}


const cap1 = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
