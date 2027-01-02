/**
 * NOTE-TRUTH — a note may not claim something false about its own plan.
 *
 * Final plan read, cause 3: "about a third of the new classes are a note that is false about its
 * own plan", because notes are written by fallback chains reading different facts from the
 * sessions. Each predicate below reads the sentence AND the plan's own fields, and fires when the
 * plan contradicts the sentence. ⚠️ They match the stored wording, so a copy change can silence one
 * without the plan changing; the scorecard's ratchet then reads it as a fall. That is a
 * definition move, never an improvement (coaching-measurement.md § 2).
 *
 * A predicate that judges a plan-level note reads it by NAME (`metaNote(p, '<field>')`), never the
 * concatenation of every note: B5's gate (`lib/engine/explain/noteTruth.test.ts`) binds each note to
 * its predicates by that name. Three phrase predicates read `metaNotes` until 2026-12-05; the golden
 * corpus put each phrase in exactly one field, so the narrowing moved no count there.
 */
import { isLongRun, isQualitySession, isTimeTrial } from '@/lib/plan/sessionRole'
import { DAY_ORDER } from '@/lib/plan/days'
import { FITNESS_RANK, fitnessFromVdot, fitnessFromVolume, type FitnessLevel } from '@/lib/plan/fitnessAssessment'
import { vdotFor } from '@/lib/plan/runnerPace'
import {
  isDeloadWeek, loadingWeeks, longRunKm, longRunOf, metaNote, metaNotes, peakWeekKm, qualityCount,
  runsOf, sessionNotes, timeTrials, trainingWeeks, km, weekEasyMinPerKm,
} from '../metrics'
import type { Plan } from '@/types/plan'
import type { PlanPredicate } from '../types'

/** The re-entry note's opener, restated (the scorecard may not reach further into the engine). `planNoteTruth.test.ts`
 *  holds it EQUAL to the engine's `REENTRY_OPENER`, so a wording change cannot leave this arm matching nothing. */
export const REENTRY_OPENER_RESTATED = 'No all-out intervals this block.'
/** The catalogue's VO2max and threshold rows, restated (the scorecard may not reach further into the engine).
 *  `planNoteTruth.test.ts` holds both EQUAL to the catalogue, so a new row cannot slip past this check. */
export const VO2MAX_ROWS_RESTATED: ReadonlyArray<readonly [string, string]> = [
  ['intervals_classic', 'Classic VO2max'], ['intervals_short', 'Short VO2max'], ['intervals_long', 'Long VO2max'],
  ['intervals_30_30', 'Thirty-thirty'], ['intervals_rolling', 'Rolling reps'], ['hill_reps', 'Hill reps'],
]
export const THRESHOLD_IDS_RESTATED: readonly string[] = [
  'tempo_continuous', 'tempo_cruise', 'tempo_cruise_short', 'progressive_tempo', 'threshold_ladder',
  'tempo_over_under', 'threshold_mile_repeats', 'threshold_pyramid', 'cv_intervals',
]
const VO2MAX_ROWS = new Set(VO2MAX_ROWS_RESTATED.map(([id]) => id))
const THRESHOLD_IDS = new Set(THRESHOLD_IDS_RESTATED)
const escapeRe = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** A session NAME the runner reads as all-out: a VO2max row's own name, or the plain words. */
const ALL_OUT_LABEL = new RegExp(`\\b(${VO2MAX_ROWS_RESTATED.map(([, n]) => escapeRe(n)).join('|')}|VO2(\\s?max)?|sprints?|all[- ]out|max(imal)? effort)\\b`, 'i')

/** Goal-pace work, judged from what the plan RECORDS: nothing on a plan with no recorded goal pace or whose goal pace
 *  was withheld (§120 Am. 2); otherwise a race-pace session, or, on a marathon or HM plan, a long-run segment run at
 *  the recorded goal pace. A bare `lr_segment_pace` is not enough: withheld plans put current race pace there, and a
 *  5K/10K peak long run HM pace, which can match a slow goal to the second. */
function worksGoalPace(p: Plan): boolean {
  const goal = p.meta.goal_pace_per_km
  if (!goal || p.meta.goal_pace_withheld) return false
  for (const w of p.weeks) for (const r of runsOf(w)) {
    if (r.s.stimulus === 'race_pace') return true
    // §25's race-specific long run exists on marathon and HM plans only.
    if (p.meta.race_distance_km >= 21 && r.s.lr_segment_pace === goal) return true
  }
  return false
}

/** §79's benchmark-variant `fitness_signal_note` names its two levels: `(X on benchmark, Y on volume)`. */
const signalLevels = (note: string) => {
  const m = /\((beginner|intermediate|experienced) on benchmark, (beginner|intermediate|experienced) on volume\)/.exec(note)
  if (!m) return null
  const [a, b] = [m[1] as FitnessLevel, m[2] as FitnessLevel]
  return { a, b, cautious: FITNESS_RANK[a] <= FITNESS_RANK[b] ? a : b, bold: FITNESS_RANK[a] <= FITNESS_RANK[b] ? b : a }
}

/** The levels, only where the note still states §79's rule ("the more cautious ... the less cautious"). */
const ruleClaimed = (note: string) => /the more cautious of the two for how much you run, and the less cautious for how hard/.test(note) ? signalLevels(note) : null

const hasHard = (p: Parameters<PlanPredicate['test']>[0]) => qualityCount(p) > 0 || timeTrials(p).length > 0

export const NOTE_TRUTH: PlanPredicate[] = [
  {
    id: 'NT-NO-HARD-SESSIONS-FALSE', section: '§41', cls: 'NOTE-TRUTH', source: 'read: marathon, 5K/10K',
    description: '"This plan has no hard sessions" on a plan that carries a quality session or a time trial',
    test: p => {
      const n = metaNote(p, 'hard_pref_note')
      if (/has no hard sessions/.test(n) && hasHard(p)) return `${qualityCount(p)} quality, ${timeTrials(p).length} TT`
      // The approved variant (2026-12-05) claims time trials and nothing else hard.
      if (/No hard sessions apart from the time trials/.test(n) && (qualityCount(p) > 0 || timeTrials(p).length === 0))
        return `"apart from the time trials": ${qualityCount(p)} quality, ${timeTrials(p).length} TT`
      return null
    },
  },
  {
    id: 'NT-GAINS-FROM-QUALITY-NONE', section: '§34', cls: 'NOTE-TRUTH', source: 'read: 5K/10K (2,560)',
    description: '"Gains here come from the quality sessions" on a plan with no quality session',
    test: p => /gains here come from the quality sessions/i.test(metaNote(p, 'volume_constraint_note')) && qualityCount(p) === 0 ? '0 quality sessions' : null,
  },
  {
    id: 'NT-HOLDS-BUT-CUTS', section: '§106', cls: 'NOTE-TRUTH', source: 'read: 5K/10K (504), HM',
    description: '"Holds your fitness" on a plan whose peak week is below 95% of the runner\'s current volume',
    test: (p, i) => /holds your fitness/i.test(metaNote(p, 'volume_constraint_note')) && i.current_weekly_km > 0 && peakWeekKm(p) < 0.95 * i.current_weekly_km
      ? `peak ${peakWeekKm(p)} vs current ${i.current_weekly_km}` : null,
  },
  {
    id: 'NT-AT-CEILING-BUT-CUTS', section: '§106, §23', cls: 'NOTE-TRUTH', source: 'triage rows 2 and 5 (FIX the note)',
    description: '"Already where this distance wants it" on a plan whose peak week is below the runner\'s current volume',
    test: (p, i) => /already where this distance wants it/.test(metaNote(p, 'volume_constraint_note')) && peakWeekKm(p) < i.current_weekly_km
      ? `peak ${peakWeekKm(p)} vs current ${i.current_weekly_km}` : null,
  },
  {
    id: 'NT-SAYS-NOT-BUILD-BUT-BUILDS', section: '§38', cls: 'NOTE-TRUTH', source: 'read: marathon',
    description: 'The volume note says the plan is "not to build you up" and the peak is 25%+ above week 1',
    test: p => {
      const w1 = trainingWeeks(p).find(w => w.n === 1)?.weekly_km ?? 0
      return /not to build you up/.test(metaNote(p, 'volume_constraint_note')) && w1 > 0 && peakWeekKm(p) / w1 >= 1.25
        ? `week 1 ${w1} → peak ${peakWeekKm(p)}` : null
    },
  },
  {
    id: 'NT-NOT-CHASE-WITH-GOAL-PACE', section: '§22', cls: 'NOTE-TRUTH', source: 'read: marathon, HM',
    description: 'A note says the plan is "not to chase a time" while the plan prescribes goal-pace work',
    test: p => /not to chase a time/.test(metaNote(p, 'volume_constraint_note'))
      && worksGoalPace(p) ? 'goal-pace work present' : null,
  },
  {
    id: 'NT-FREQUENCY-UNDERSTATES-W1', section: '§18 Am.', cls: 'NOTE-TRUTH', source: 'read: marathon',
    description: 'The frequency note says week 1 uses N runs and week 1 places more',
    test: p => {
      const note = metaNote(p, 'frequency_constraint_note')
      const m = /uses (\d+), building to (\d+)/.exec(note)
      const w1 = trainingWeeks(p).find(w => w.n === 1)
      if (m && w1 && runsOf(w1).length > Number(m[1])) return `note ${m[1]}, week 1 ${runsOf(w1).length}`
      if (m) {
        // "building to" also claims the count does not go DOWN on the way: outside deloads, before the taper.
        const seq = trainingWeeks(p).filter(w => w.phase !== 'taper' && !isDeloadWeek(w)).map(w => runsOf(w).length)
        const k = seq.findIndex((c, i) => i > 0 && c < seq[i - 1])
        return k > 0 ? `"building to" but ${seq[k - 1]} → ${seq[k]}` : null
      }
      // The approved range form (2026-12-05) claims every training week sits in [lo, hi], and both are reached.
      const r = /uses (\d+) to (\d+) depending on the week/.exec(note)
      if (!r) return null
      const counts = trainingWeeks(p).map(w => runsOf(w).length), lo = Number(r[1]), hi = Number(r[2])
      return Math.min(...counts) !== lo || Math.max(...counts) !== hi ? `note ${lo}-${hi}, plan ${Math.min(...counts)}-${Math.max(...counts)}` : null
    },
  },
  {
    // B5-NOTE-TRUTH-WORDING-01 (code review): the closing sentences make claims of their own, and the range form
    // left them reading numbers counted over build and peak weeks only.
    id: 'NT-FREQUENCY-CLOSING-WRONG', section: '§18 Am.', cls: 'NOTE-TRUTH', source: 'code review, B5-NOTE-TRUTH-WORDING-01',
    description: 'The frequency note says "N honest runs" and N is not the fewest any training week places, or says "the days come back" on a plan whose run count falls before the taper',
    test: p => {
      const note = metaNote(p, 'frequency_constraint_note')
      // "until then" is while volume builds: the fewest runs before the taper, outside deloads.
      const counts = trainingWeeks(p).filter(w => w.phase !== 'taper' && !isDeloadWeek(w)).map(w => runsOf(w).length)
      const n = /until then, (\d+) honest runs/.exec(note)
      if (n && counts.length && Number(n[1]) !== Math.min(...counts)) return `note ${n[1]}, fewest ${Math.min(...counts)}`
      if (/The days come back as the volume grows/.test(note)) {
        const seq = trainingWeeks(p).filter(w => w.phase !== 'taper' && !isDeloadWeek(w)).map(w => runsOf(w).length)
        const k = seq.findIndex((c, i) => i > 0 && c < seq[i - 1])
        if (k > 0) return `"days come back" but ${seq[k - 1]} → ${seq[k]}`
      }
      return null
    },
  },
  {
    id: 'NT-PACE-NOTES-CONTRADICT', section: '§120, §34', cls: 'NOTE-TRUTH', source: 'read: marathon, 5K/10K',
    description: 'The goal-below-easy note and a "quicker than your current fitness supports" difficulty note on one plan',
    test: p => metaNote(p, 'goal_below_easy_ceiling_note') && /quicker than your current fitness supports/.test(metaNote(p, 'difficulty_note'))
      ? 'both notes present' : null,
  },
  {
    // B5-NOTE-PACE-CONTRADICT-01 (code review): the difficulty note's chain has no catch-all, so a band arm with no
    // sentence of its own would read demanding and the card would render nothing. Absence is the false claim here:
    // the band says "this is hard" and nothing says why.
    id: 'NT-DEMANDING-WITHOUT-NOTE', section: '§44, §38', cls: 'NOTE-TRUTH', source: 'code review, B5-NOTE-PACE-CONTRADICT-01',
    description: 'The plan reads demanding or very demanding and carries no difficulty_note to say why',
    test: p => p.meta.difficulty_band && p.meta.difficulty_band !== 'comfortable' && !metaNote(p, 'difficulty_note')
      ? `band ${p.meta.difficulty_band}, no note` : null,
  },
  {
    id: 'NT-BENCHMARK-NOTE-WITHOUT-BENCHMARK', section: '§34', cls: 'NOTE-TRUTH', source: 'read: 5K/10K',
    description: 'A note refers to "your benchmark" on a plan built without one',
    test: (p, i) => !i.benchmark && /your benchmark/i.test(metaNote(p, 'difficulty_note') + sessionNotes(p)) ? 'no benchmark in input' : null,
  },
  {
    id: 'NT-FIRST-SESSION-NOTE-AFTER-W1', section: '§50', cls: 'NOTE-TRUTH', source: 'read: marathon, 5K/10K',
    description: '"Run the first session by feel" on a session after week 1',
    test: p => p.weeks.some(w => w.n > 1 && runsOf(w).some(r => (r.s.coach_notes ?? []).some(n => /Run the first session by feel/.test(n ?? ''))))
      ? 'after week 1' : null,
  },
  {
    id: 'NT-LR-SHORTFALL-FIGURE-WRONG', section: '§80, §80 Am. 1', cls: 'NOTE-TRUTH', source: 'B5-NOTE-TRUTH-BOARD-01',
    description: 'The long-run shortfall note states a peak-weeks long run that is not the plan\'s, or one that is not short of the figure it names',
    test: p => {
      const note = metaNote(p, 'long_run_shortfall_note')
      const m = /tops out at (?:(\d+)h(?: (\d+))?|(\d+) min)\..*?nearer (?:(\d+)h(?: (\d+))?|(\d+) min)/.exec(note)
      if (!note) return null
      if (!m) return 'note does not state its figures'
      const stated = m[3] ? Number(m[3]) : Number(m[1]) * 60 + Number(m[2] ?? 0)
      const wanted = m[6] ? Number(m[6]) : Number(m[4]) * 60 + Number(m[5] ?? 0)
      // Read here, not shared with the producer: the peak phase's longest long run, deloads out.
      // Every easy long run in each week, not the first: a week can hold two (code review). A long run with no
      // duration cannot be compared, so it refuses rather than reading as 0 minutes.
      const lrs = p.weeks.filter(w => w.phase === 'peak' && !isDeloadWeek(w))
        .flatMap(w => runsOf(w).map(r => r.s).filter(s => isLongRun(s) && s.type === 'easy'))
      if (lrs.some(s => s.duration_mins == null)) return 'a peak long run has no duration to compare'
      const actual = Math.max(0, ...lrs.map(s => s.duration_mins!))
      if (Math.abs(actual - stated) > 1) return `note ${stated} min, plan ${Math.round(actual)} min`
      return stated >= wanted ? `stated ${stated} min is not short of ${wanted} min` : null
    },
  },
  // NT-WALK-BREAKS-ABOVE-BAR is RETIRED by ruling (Coaching Board 2026-12-05, WALK-BREAKS-FINISH-GOAL-01). The
  // long-run shortfall note is produced for finish-goal plans only, and §80 sanctions walk breaks on every one of
  // them ("run-walk is expected"; its honest failure case IS "take walk breaks early rather than late"). Narrowed
  // to the cases §80 does not cover, the population is zero by construction, so it was deleted rather than kept
  // as a check that cannot fire.
  {
    id: 'NT-DIFFICULTY-WEEKS-WRONG', section: '§44', cls: 'NOTE-TRUTH', source: 'read: HM (prep-weeks off by one), marathon',
    description: 'The difficulty note states a number of weeks that is not the plan\'s',
    test: p => {
      // Three shapes. The old "on N weeks" claimed the plan's length; the 2026-12-05 wording claimed "N weeks of
      // training before race week"; the 2026-12-15 wording (DIFFICULTY-NOTE-WEEKS-01) says "N weeks of training, then
      // race week", optionally after "K easy weeks, then", and K is judged against the composed foundation weeks.
      const old = /on (\d+) weeks/.exec(metaNote(p, 'difficulty_note'))
      if (old) { const n = p.weeks.filter(w => w.n > 0).length; return Number(old[1]) !== n ? `note ${old[1]}, plan ${n}` : null }
      // DIFFICULTY-NOTE-WEEKS-01 (2026-12-15) reworded it to "N weeks of training, then race week"; both shapes are
      // read, so a wording change cannot silently take a note out of this check's population.
      const pre = /(\d+) weeks of training(?: before race week|, then race week)/.exec(metaNote(p, 'difficulty_note'))
      const n = p.weeks.filter(w => w.n > 0 && w.type !== 'race').length
      if (pre && Number(pre[1]) !== n) return `note ${pre[1]} weeks of training, plan ${n}`
      // The new wording must name exactly the foundation weeks the plan has, none included: a missing clause on a
      // composed plan is the contradiction this exists to catch (code review), and a clause on a bare plan is a lie.
      if (!/, then race week/.test(metaNote(p, 'difficulty_note'))) return null
      const easy = Number(/(\d+) easy weeks?, then/.exec(metaNote(p, 'difficulty_note'))?.[1] ?? 0)
      const fnd = p.weeks.filter(w => w.n <= 0).length
      return easy !== fnd ? `note ${easy} easy weeks, plan ${fnd}` : null
    },
  },
  {
    id: 'NT-TWO-SHORTFALL-CAUSES', section: '§80 Am. 1', cls: 'NOTE-TRUTH', source: 'read: HM (duplicate and contradictory notes)',
    description: 'A volume shortfall note and a peak shortfall note both present, each naming its own cause',
    test: p => metaNote(p, 'volume_shortfall_note') && metaNote(p, 'peak_shortfall_note') ? 'both present' : null,
  },
  {
    id: 'NT-RETURNING-WRONG-CAUSE', section: '§51, §29', cls: 'NOTE-TRUTH', source: 'read: base-build/foundation (246), HM',
    description: '"Coming back from a break" when week 1 sits below 75% of the break\'s own start (52.5% of current volume), so something else holds it',
    test: (p, i) => {
      if (!/coming back from a break/.test(metaNote(p, 'returning_runner_note'))) return null
      const w1 = p.weeks.find(w => w.n === 1)?.weekly_km ?? 0
      // Below 75% of the break's own start (70% of current): placing sessions on a week delivers up to ~20% under its
      // curve (ADR-022), and that gap is not another cause. Measured 2026-12-05 over every corpus: every break note
      // sat at 0.80 or above of that start; the two real other-cause plans sat at 0.48. Was "−1.5 km", which flagged
      // 378 targeted-grid plans whose week 1 the break, and only the break, had set (RETURNING-HELD-BY-CAPS-01).
      return w1 < 0.7 * i.current_weekly_km * 0.75 ? `week 1 ${w1} vs current ${i.current_weekly_km}` : null
    },
  },
  {
    id: 'NT-TUNE-UP-BESIDE-TT', section: '§32, §78', cls: 'NOTE-TRUTH', source: 'read: 5K/10K (3,312)',
    description: 'A tune-up race callout in a week next to a time trial',
    test: p => p.weeks.some((w, k) => !!w.tune_up_callout
      && [p.weeks[k - 1], w, p.weeks[k + 1]].some(x => x && runsOf(x).some(r => isTimeTrial(r.s)))) ? 'tune-up beside TT' : null,
  },
  {
    id: 'NT-ZONE-LABEL-NO-ZONES', section: '§14', cls: 'NOTE-TRUTH', source: 'read: HM',
    description: 'A session label names a zone ("Zone 2") on a plan that carries no HR target anywhere',
    test: p => {
      const all = p.weeks.flatMap(w => runsOf(w))
      // A max on meta, derived or stored, restated as a literal (checker independence): a maintenance plan carries no
      // hr_target by design, and copies the race plan's meta, so a max there means real zones. 0 is not a max.
      if ([p.meta.hr_derived_max, p.meta.max_hr].some(v => typeof v === 'number' && v > 0)) return null
      if (all.some(r => r.s.hr_target)) return null
      const n = all.filter(r => /Zone \d/.test(r.s.label ?? '')).length
      return n ? `${n} labels` : null
    },
  },
  {
    id: 'NT-ZONE-TEXT-NO-ZONES', section: '§14', cls: 'NOTE-TRUTH', source: 'ZONE-TEXT-NO-ZONES-01',
    description: 'A session\'s text or coach notes say "Zone 2" on a plan that carries no HR target anywhere',
    test: p => {
      const all = p.weeks.flatMap(w => runsOf(w))
      // A max on meta, derived or stored, restated as a literal (checker independence): a maintenance plan carries no
      // hr_target by design, and copies the race plan's meta, so a max there means real zones. 0 is not a max.
      if ([p.meta.hr_derived_max, p.meta.max_hr].some(v => typeof v === 'number' && v > 0)) return null
      if (all.some(r => r.s.hr_target)) return null
      const n = all.filter(r => /Zone 2/.test([r.s.detail ?? '', ...(r.s.coach_notes ?? [])].join(' '))).length
      return n ? `${n} sessions` : null
    },
  },
  {
    id: 'NT-TAPER-UNDECLARED', section: '§6, §34', cls: 'NOTE-TRUTH', source: 'read: 5K/10K (888)',
    description: 'A taper that holds at the peak and a note saying volume drops; one that says it holds when it does not; a held taper week whose own card or session notes say volume drops; a week saying it holds for now that does not hold, or has no lighter week after it; or a held first taper week no note mentions',
    test: p => {
      // Reads session notes as well as meta since 2026-12-05: the taper's own note is V7's, on a session, and a
      // meta-only read called 4 plans undeclared whose session note told the truth.
      const pk = peakWeekKm(p)
      const tws = trainingWeeks(p).filter(w => w.phase === 'taper')
      // And the taper weeks' themes: the week card says it too (code review).
      const notes = metaNotes(p) + ' ' + sessionNotes(p) + ' ' + tws.map(w => w.theme ?? '').join(' ')
      if (!tws.length || !(pk > 0)) return null
      const held = tws.every(w => (w.weekly_km ?? 0) >= 0.95 * pk)
      if (held && /[Vv]olume drops/.test(notes)) return `taper held at ${tws.map(w => w.weekly_km).join('/')} vs peak ${pk}, note says volume drops`
      if (!held && /Volume holds close to your biggest week until race week/.test(notes)) return 'note says the taper holds; it drops'
      // "…for now, then drops before race day" is a claim about its own week: that week holds, and a later one drops.
      const raceKm = p.weeks.find(w => w.type === 'race')?.weekly_km
      // Every week carrying it, not the first (code review).
      for (const forNow of tws.filter(w => /for now, then drops before race day/.test([w.theme ?? '', ...runsOf(w).flatMap(r => r.s.coach_notes ?? [])].join(' ')))) {
        const later = [...tws.filter(w => w.n > forNow.n && w.weekly_km != null).map(w => w.weekly_km!), ...(raceKm != null ? [raceKm] : [])]
        if ((forNow.weekly_km ?? 0) < 0.95 * pk || !later.some(k => k < 0.95 * pk)) return `W${forNow.n} says it holds for now; it does not`
      }
      // Each week's own card, judged against that week (code review): a theme is a claim about one week.
      // Its sessions' notes are claims about that week too.
      const weekText = (w: (typeof tws)[number]) => [w.theme ?? '', ...runsOf(w).flatMap(r => r.s.coach_notes ?? [])].join(' ')
      const card = tws.find(w => (w.weekly_km ?? 0) >= 0.95 * pk && /[Vv]olume drops/.test(weekText(w)))
      if (card) return `taper W${card.n} ${card.weekly_km} vs peak ${pk}, its card says volume drops`
      const tw = tws[0]
      return (tw.weekly_km ?? 0) >= 0.95 * pk && !/taper/i.test(notes) ? `taper W${tw.n} ${tw.weekly_km} vs peak ${pk}` : null
    },
  },
  {
    id: 'NT-RETURNING-LR-CAUSE-WRONG', section: '§29, §9', cls: 'NOTE-TRUTH', source: 'B5-NOTE-TRUTH-BOARD-01',
    description: 'The returning note blames the longest recent run, and the figures or the shape it states are not the plan\'s',
    test: (p, i) => {
      const m = /^Week 1 starts at (\d+) km rather than the (\S+) km you are running now, because your longest recent run is (\S+) km and the other runs stay shorter than the long run/.exec(metaNote(p, 'returning_runner_note'))
      if (!m) return null
      const w1 = p.weeks.find(w => w.n === 1)
      if (!w1) return 'no week 1'
      if (Number(m[1]) !== Math.round(w1.weekly_km ?? 0)) return `week 1 ${w1.weekly_km}, note ${m[1]}`
      if (Number(m[2]) !== i.current_weekly_km || Number(m[3]) !== i.longest_recent_run_km) return 'figures not the runner\'s'
      const lr = longRunOf(w1)
      if (!lr || runsOf(w1).some(r => r.s !== lr && km(r.s) >= km(lr))) return 'a week-1 run is not shorter than the long run'
      // 0.5 km written here, not read from the producer's rounding constant.
      return Math.abs(km(lr) - i.longest_recent_run_km) > 0.5 ? `week-1 long run ${km(lr)} is not the longest recent run` : null
    },
  },
  {
    id: 'NT-LOPSIDED-UNDECLARED', section: '§52, §34, §80 Am. 1', cls: 'FIX', source: 'triage row 10 (BINGE undeclared)',
    description: 'A loading week whose long run is over 60% of the week, and the lopsided-week fact is written nowhere',
    test: p => {
      if (/most of the week|long run dominates weekly volume|more than half of some weeks/.test(metaNotes(p) + sessionNotes(p))) return null
      const w = loadingWeeks(p).find(x => {
        const tot = runsOf(x).reduce((a, r) => a + km(r.s), 0)
        // 0.6 is §52's cap written here on purpose, not read from config: the producer reads the config, and a
        // checker that shared it could not catch the two drifting apart.
        return tot > 0 && runsOf(x).some(r => isLongRun(r.s) && km(r.s) > 0.6 * tot)
      })
      return w ? `W${w.n} long run ${longRunKm(w)}` : null
    },
  },
  {
    id: 'NT-LOPSIDED-DAYS-WRONG', section: '§52, §18 Am.', cls: 'NOTE-TRUTH', source: 'B5-NOTE-TRUTH-WORDING-01 code review',
    description: 'A session says "With N (to M) running days, the long run is more than half of some weeks" and that is not the run count of the weeks whose long run is more than half',
    test: p => {
      const lopsided = loadingWeeks(p).filter(x => {
        const tot = runsOf(x).reduce((a, r) => a + km(r.s), 0)
        return tot > 0 && runsOf(x).some(r => isLongRun(r.s) && km(r.s) > 0.6 * tot)
      }).map(w => runsOf(w).length)
      for (const w of p.weeks) for (const r of runsOf(w)) for (const note of r.s.coach_notes ?? []) {
        const m = /^With (\d+)(?: to (\d+))? running days?\b/.exec(String(note))
        if (!m || !/more than half of some weeks/.test(String(note))) continue
        const lo = Number(m[1]), hi = Number(m[2] ?? m[1])
        if (!lopsided.length || lo !== Math.min(...lopsided) || hi !== Math.max(...lopsided))
          return `W${w.n} says ${m[0].slice(5)}, lopsided weeks place ${lopsided.join('/') || 'none'}`
      }
      return null
    },
  },
  // ── fitness_signal_note (ADR027-B5-NOTE-TRUTH-GATE, 2026-12-05) ───────────────────────────────
  // The register's one note with NO check of any kind (NOTE-UNCHECKED-01). One predicate per claim
  // the sentence makes, so a fix can close one claim without hiding the others.
  {
    id: 'NT-FITNESS-SIGNAL-LEVELS-WRONG', section: '§79', cls: 'NOTE-TRUTH', kinds: ['race', 'base_build'],
    source: 'B5 note-truth gate (NOTE-UNCHECKED-01)',
    description: '"Your race benchmark and your training volume point to different levels (X on benchmark, Y on volume)" where the runner\'s own inputs give other levels, or the same one',
    // The levels are derived AGAIN from the input, through the two owners of "level from a signal".
    // Comparing the sentence with itself could never fire (code review, 2026-12-05). The clock is the
    // wall clock because the engine's VDOT staleness reads the wall clock too (engine.md § The clock).
    test: (p, i) => {
      const l = signalLevels(metaNote(p, 'fitness_signal_note'))
      if (!l) return null
      const vdot = vdotFor(i, new Date()).vdot
      if (vdot === undefined) return 'no benchmark VDOT for the runner'
      const [bench, vol] = [fitnessFromVdot(vdot), fitnessFromVolume(i.current_weekly_km, i.longest_recent_run_km)]
      if (bench === vol) return `both signals read ${bench}`
      return l.a !== bench || l.b !== vol ? `note ${l.a}/${l.b}, inputs ${bench}/${vol}` : null
    },
  },
  {
    id: 'NT-FITNESS-SIGNAL-VOLUME-NOT-CAUTIOUS', section: '§79', cls: 'NOTE-TRUTH', kinds: ['race', 'base_build'],
    source: 'B5 note-truth gate (NOTE-UNCHECKED-01)',
    description: '"Uses the more cautious of the two for how much you run" and the plan\'s level is not the more cautious of the two it names',
    test: p => {
      const l = ruleClaimed(metaNote(p, 'fitness_signal_note'))
      return l && p.meta.fitness_level !== l.cautious ? `plan ${p.meta.fitness_level}, note says ${l.cautious}` : null
    },
  },
  {
    id: 'NT-FITNESS-SIGNAL-INTENSITY-BELOW-BOLD', section: '§79', cls: 'NOTE-TRUTH', kinds: ['race', 'base_build'],
    source: 'B5 note-truth gate (NOTE-UNCHECKED-01)',
    description: '"And the less cautious for how hard" while the plan\'s intensity sits BELOW the less cautious of the two levels it names (a declared level capping it)',
    test: p => {
      const l = ruleClaimed(metaNote(p, 'fitness_signal_note'))
      const lvl = p.meta.fitness_intensity_level ?? p.meta.fitness_level
      return l && lvl && FITNESS_RANK[lvl] < FITNESS_RANK[l.bold] ? `intensity ${lvl}, note says ${l.bold}` : null
    },
  },
  {
    id: 'NT-FITNESS-SIGNAL-INTENSITY-ABOVE-BOLD', section: '§79', cls: 'NOTE-TRUTH', kinds: ['race', 'base_build'],
    source: 'B5 note-truth gate (NOTE-UNCHECKED-01)',
    description: '"And the less cautious for how hard" while the plan\'s intensity sits ABOVE both levels it names (a declared level raising it)',
    test: p => {
      const l = ruleClaimed(metaNote(p, 'fitness_signal_note'))
      const lvl = p.meta.fitness_intensity_level ?? p.meta.fitness_level
      return l && lvl && FITNESS_RANK[lvl] > FITNESS_RANK[l.bold] ? `intensity ${lvl}, note says ${l.bold}` : null
    },
  },
  {
    id: 'NT-FITNESS-SIGNAL-RETURN-NO-QUALITY', section: '§79', cls: 'NOTE-TRUTH',
    source: 'B5 note-truth gate (NOTE-UNCHECKED-01)',
    description: 'The returning-runner level note promises "real quality work" on a race plan with no quality session',
    test: p => /gives you real quality work/.test(metaNote(p, 'fitness_signal_note')) && qualityCount(p) === 0
      ? '0 quality sessions' : null,
  },
  {
    // B5-NOTE-TRUTH-01: the founder's 2026-12-05 sentences state a peak figure; it must be the plan's.
    id: 'NT-PEAK-FIGURE-WRONG', section: '§34', cls: 'NOTE-TRUTH', source: 'B5-NOTE-TRUTH-01 approved wording',
    description: 'The volume note says the plan "peaks at X km, below the Y km you run now", and X is not the plan\'s peak or is not below Y',
    test: p => {
      const m = /peaks at ([\d.]+)km, below the ([\d.]+)km you run now/.exec(metaNote(p, 'volume_constraint_note'))
      if (!m) return null
      const x = Number(m[1]), y = Number(m[2]), peak = peakWeekKm(p)
      return !(x > 0) || Math.abs(x - peak) > 0.5 || !(x < y) ? `note ${x} below ${y}, plan peak ${peak}` : null
    },
  },
  {
    id: 'NT-BUILD-CLAIM-WRONG', section: '§22, §38', cls: 'NOTE-TRUTH', source: 'B5-NOTE-TRUTH-01 approved wording',
    description: 'The volume note says the plan "works on your goal pace" with no goal-pace work, or "builds from week 1" when it does not',
    test: p => {
      const n = metaNote(p, 'volume_constraint_note')
      const goal = worksGoalPace(p)
      if (/works on your goal pace/.test(n) && !goal) return 'no goal-pace work'
      const w1 = trainingWeeks(p).find(w => w.n === 1)?.weekly_km ?? 0
      if (/It builds from week 1/.test(n) && !(peakWeekKm(p) > w1)) return `peak ${peakWeekKm(p)} vs week 1 ${w1}`
      return null
    },
  },
  {
    id: 'NT-FITNESS-SIGNAL-USED-WRONG', section: '§79', cls: 'NOTE-TRUTH', kinds: ['race', 'base_build'], source: 'B5-NOTE-TRUTH-01 approved wording',
    description: 'The level note names the levels the plan used for volume and intensity, or the declared level, and they are not the plan\'s',
    test: p => {
      const n = metaNote(p, 'fitness_signal_note')
      const m = /sets how much you run at (\w+) and how hard at (\w+)\./.exec(n)
      if (!m) return null
      const structural = p.meta.fitness_level, intensity = p.meta.fitness_intensity_level ?? p.meta.fitness_level
      if (m[1] !== structural || m[2] !== intensity) return `note ${m[1]}/${m[2]}, plan ${structural}/${intensity}`
      const d = /(\w+) because that's the level you told us/.exec(n)
      return d && d[1].toLowerCase() !== p.meta.fitness_level_declared ? `declared ${p.meta.fitness_level_declared}, note ${d[1]}` : null
    },
  },
  // ── B5-NOTE-TRUTH-01: the six notes no predicate judged (2026-12-06). Each restates its band as a literal. ──
  {
    id: 'NT-HR-ASSUMPTION-WRONG', section: '§14, §50', cls: 'NOTE-TRUTH', source: 'B5-NOTE-TRUTH-01',
    description: 'The HR note states a max, an age estimate or a Zone 2 ceiling the plan does not use, names an input the runner did or did not give, or promises a time trial the plan does not hold',
    test: (p, i) => {
      const n = metaNote(p, 'hr_assumption_note')
      if (!n) return null
      const dm = p.meta.hr_derived_max
      const tanaka = Number.isFinite(i.age) ? Math.round(208 - 0.7 * i.age!) : null
      const given = (v: unknown) => typeof v === 'number' && v > 0
      const ceil = /Zone 2 ceiling ≈ (\d+) bpm/.exec(n)
      if (ceil && Number(ceil[1]) !== p.meta.zone2_ceiling) return `ceiling ${ceil[1]}, plan ${p.meta.zone2_ceiling}`
      let m
      if ((m = /estimated from age \((\d+) bpm/.exec(n)) && (Number(m[1]) !== dm || Number(m[1]) !== tanaka || given(i.max_hr))) return `age estimate ${m[1]}, plan ${dm}`
      if ((m = /Both max and resting HR missing: .*max ≈ (\d+) bpm/.exec(n)) && (Number(m[1]) !== dm || given(i.max_hr) || given(i.resting_hr))) return `"both missing", max ${m[1]}, plan ${dm}`
      if ((m = /on file \((\d+) bpm\) is well above .*age estimate of (\d+) bpm/.exec(n)) && (Number(m[1]) !== i.max_hr || Number(m[2]) !== dm || Number(m[2]) !== tanaka)) return `"well above": ${m[1]}/${m[2]}, plan ${dm}`
      if ((m = /on file \((\d+) bpm\) is below the age estimate for age (\d+) \((\d+) bpm\)/.exec(n)) && (Number(m[1]) !== i.max_hr || Number(m[2]) !== i.age || Number(m[3]) !== dm || Number(m[1]) >= Number(m[3]))) return `"below": ${m.slice(1).join('/')}, plan ${dm}`
      if (/Zones derived from max HR only/.test(n) && (given(i.resting_hr) || !given(i.max_hr) || dm !== Math.round(i.max_hr!))) return '"max HR only" does not match the inputs'
      if ((m = /Max HR \((\d+) bpm\) is the highest your device/.exec(n)) && Number(m[1]) !== dm) return `observed ${m[1]}, plan ${dm}`
      if (/time trial in your recalibration weeks/.test(n) && !timeTrials(p).length) return 'promises a time trial the plan does not hold'
      if (/No heart-rate zones in this plan/.test(n) && dm != null) return `"no zones" with max ${dm}`
      if ((m = /Zones use the max HR on file \((\d+) bpm\) exactly as given/.exec(n)) && (Number(m[1]) !== dm || Number.isFinite(i.age))) return `"exactly as given" ${m[1]}, plan ${dm}`
      return null
    },
  },
  {
    id: 'NT-LOAD-RESIDUAL-WRONG', section: '§34, §90', cls: 'NOTE-TRUTH', source: 'B5-NOTE-TRUTH-01',
    description: 'The ramp note names a week whose rise is not what it says, or not above the ceiling it names; or says the race sets the long run on a 10K or shorter',
    test: (p, i) => {
      const n = metaNote(p, 'load_residual_note')
      if (!n) return null
      type W = (typeof p.weeks)[number]
      const sess = (w: W) => Object.values(w.sessions ?? {}).filter(Boolean) as NonNullable<W['sessions'][keyof W['sessions']]>[]
      // §90 Am. 4's measure: every session but the long run, a minutes-based one priced with the week's easy pace.
      const nonLongKm = (w: W) => { const e = weekEasyMinPerKm(sess(w)); return sess(w).filter(x => !isLongRun(x)).reduce((a, x) => a + km(x, e), 0) }
      // PLAN-NOTE-MULTIWEEK-RAMP-01: the tile names no week when more than one is stamped. True only if more than one IS
      // stamped, each of those weeks rises in its own scope's measure, and the injury wording matches the scopes.
      if (/^A few weeks rise more than /.test(n)) {
        const stamped = (p.meta as { load_residual_weeks?: { week: number; scope: 'week' | 'non_long' }[] }).load_residual_weeks ?? []
        if (stamped.length < 2) return `"a few weeks" with ${stamped.length} stamped`
        if (/injury history/.test(n) !== stamped.every(x => x.scope === 'non_long')) return 'injury wording does not match the stamped scopes'
        for (const { week, scope } of stamped) {
          const at = p.weeks.findIndex(w => w.n === week)
          if (at < 1) return `no week ${week}`
          const v = (w: W) => scope === 'non_long' ? nonLongKm(w) : sess(w).reduce((a, x) => a + km(x), 0)
          if (!(v(p.weeks[at]) > v(p.weeks[at - 1]))) return `W${week} does not rise`
        }
        return null
      }
      // LOAD-NOTE-INFINITY-01: the week before prices to 0 km, so there is no percentage to state.
      const step = /^Week (\d+) is a big step up from last week\./.exec(n)
      if (step) {
        const at = p.weeks.findIndex(w => w.n === Number(step[1]))
        if (at < 1) return `no week ${step[1]}`
        // Only the whole-week check can reach this: the injury arm skips a week whose base is 0.
        const prev = sess(p.weeks[at - 1]).reduce((a, x) => a + km(x), 0)
        if (prev !== 0) return `"big step up" from a ${prev.toFixed(1)} km week`
        if (/Your race sets the long run/.test(n) !== (i.race_distance_km > 10)) return `race-sets-the-long-run clause on a ${i.race_distance_km} km race`
        return null
      }
      const m = /[Ww]eek (\d+)[^%]* rises about (\d+)%, above the (\d+)%/.exec(n)
      if (!m) return 'unparsed'
      const [wn, rise, cap] = [Number(m[1]), Number(m[2]), Number(m[3])]
      if (!(rise > cap)) return `rise ${rise}% is not above ${cap}%`
      const at = p.weeks.findIndex(w => w.n === wn)
      if (at < 1) return `no week ${wn}`
      // The injury variant ("easy and quality running") is every session but the long run (§90 Am. 4); the whole-week
      // variant is every session, which is what §94 measures (the volume the runner received).
      const nonLong = /easy and quality running/.test(n)
      const vol = (w: W) => nonLong ? nonLongKm(w) : sess(w).reduce((a, x) => a + km(x), 0)
      // §94 Am. 7: after a §47 step-back, a runner §90 does not govern is measured against the higher of the step-back
      // and the week before it. This reader does not re-derive §90's scope (an engine import it should not take), so
      // after a step-back it accepts either base; everywhere else the week before is the only one.
      const pw = p.weeks[at - 1], pre = at >= 2 ? p.weeks[at - 2] : null
      const rel = (base: number) => base > 0 ? (vol(p.weeks[at]) / base - 1) * 100 : NaN
      const actual = rel(vol(pw))
      const altBase = !nonLong && pw.peak_stepback === true && !!pre && pre.n >= 1 && vol(pre) > vol(pw) ? rel(vol(pre)) : NaN
      if (!(Math.abs(actual - rise) <= 2) && !(Math.abs(altBase - rise) <= 2)) return `W${wn} rises ${Number.isFinite(actual) ? actual.toFixed(1) : '?'}%, note ${rise}%`
      if (/Your race sets the long run/.test(n) !== (i.race_distance_km > 10)) return `race-sets-the-long-run clause on a ${i.race_distance_km} km race`
      return null
    },
  },
  {
    id: 'NT-REENTRY-OMISSION-WRONG', section: '§79', cls: 'NOTE-TRUTH', source: 'B5-NOTE-TRUTH-01',
    description: 'The re-entry note on a plan that holds what it says is absent, or opens differently from how it says: for "No all-out intervals" (founder wording, 2026-12-06) a VO2max row or a session NAMED like all-out work, or a first quality session that is not threshold where the note says it opens with tempo and threshold; for the old "No interval or hill sessions" a stored plan may carry, a session NAMED intervals, reps, repeats or hills',
    test: p => {
      const n = metaNote(p, 'intensity_reentry_omission_note')
      const block = p.weeks.filter(w => w.n >= 1).flatMap(w => runsOf(w).map(r => ({ w: w.n, s: r.s })))
      if (n.startsWith(REENTRY_OPENER_RESTATED)) {
        // ⚠️ The engine stamps this note only when no week holds a VO2max ROW, so a row test alone restates the stamp
        // and cannot go red on a new plan. The runner reads the NAME: so any session whose label reads as all-out
        // fires too, by the VO2max rows' own names or by plain words, stamped or not (a legacy session carries no id).
        // 📐 Decided, not missed: "5K-pace reps", "CV intervals", "Cruise intervals" and hill STRIDES are threshold
        // or race-pace rows and read as hard, not all-out (2026-12-06, every session beside the note on 188 plans).
        const vo2 = block.filter(({ s }) => VO2MAX_ROWS.has(s.catalogue_id ?? '') || ALL_OUT_LABEL.test(s.label ?? ''))
        if (vo2.length) return `${vo2.length} all-out: ${vo2.slice(0, 2).map(({ w, s }) => `W${w} ${s.label}`).join('; ')}`
        // "starts / opens / leads with tempo and threshold": a claim about the FIRST quality session, so there must be
        // one and it must be a threshold row. Unstamped sessions are not judged on this clause.
        if (/(starts|opens|leads) with tempo and threshold/.test(n)) {
          const first = p.weeks.filter(w => w.n >= 1).flatMap(w => DAY_ORDER.map(d => w.sessions?.[d]).filter(s => !!s && isQualitySession(s)))[0]
          if (!first) return 'says how quality opens; the plan has no quality session'
          const id = first!.catalogue_id
          if (id && !THRESHOLD_IDS.has(id)) return `opens with ${first!.label} (${id}), not threshold`
        }
        return null
      }
      if (!/No interval or hill sessions this block/.test(n)) return null
      // The runner reads the session's NAME, not its catalogue category.
      const named = block.filter(({ s }) => /interval|\breps?\b|repeats|hill/i.test(s.label ?? '')).map(({ w, s }) => `W${w} ${s.label}`)
      return named.length ? `${named.length} named: ${named.slice(0, 2).join('; ')}` : null
    },
  },
  {
    id: 'NT-UNCOVERED-RUNWAY-WRONG', section: '§57, §76', cls: 'NOTE-TRUTH', source: 'B5-NOTE-TRUTH-01',
    description: 'The runway note states a number of uncovered weeks the plan does not record, or names the wrong thing they sit before',
    test: p => {
      const n = metaNote(p, 'uncovered_runway_note')
      if (!n) return null
      const m = /You have (\d+) weeks? (before your foundation weeks begin|before this plan starts)/.exec(n)
      if (!m) return 'unparsed'
      const foundation = p.weeks.filter(w => w.n <= 0).length
      // ⚠️ The plan does not store the `today` its gap was measured from: `generated_at` is a UTC instant and the
      // route's `today` the runner's local date, and on corpus rows with their own as-of date the two differ by weeks.
      // So the count is held to the plan's own stamp, which the uncovered weeks are written from.
      const stamped = (p.meta as { uncovered_runway_weeks?: number }).uncovered_runway_weeks
      if (Number(m[1]) !== stamped) return `says ${m[1]} weeks, plan stamps ${stamped}`
      if ((foundation > 0) !== (m[2] === 'before your foundation weeks begin')) return `"${m[2]}" with ${foundation} foundation weeks`
      return null
    },
  },
  {
    id: 'NT-SHORT-OPENING-WRONG', section: '§119', cls: 'NOTE-TRUTH', source: 'B5-NOTE-TRUTH-01',
    description: 'The early-recovery note names a week that is not a recovery week, or one that arrives after a full block',
    test: p => {
      const n = metaNote(p, 'short_opening_block_note')
      if (!n) return null
      const m = /^Weeks? ([\d]+(?: and \d+)*) (?:is an|are) early recovery weeks?\. You recover every (\d+) weeks/.exec(n)
      if (!m) return 'unparsed'
      const every = Number(m[2])
      for (const wn of m[1].split(' and ').map(Number)) {
        const at = p.weeks.findIndex(w => w.n === wn)
        if (at < 0) return `no week ${wn}`
        if (!isDeloadWeek(p.weeks[at])) return `W${wn} is not a recovery week`
        // "before a full block": fewer loading weeks since the last recovery (or the plan's start) than a full block.
        let built = 0
        for (let j = at - 1; j >= 0 && p.weeks[j].n >= 1 && !isDeloadWeek(p.weeks[j]); j--) built++
        if (built >= every - 1) return `W${wn} follows ${built} loading weeks, a full block at every ${every}`
      }
      return null
    },
  },
  {
    id: 'NT-TERRAIN-EFFORT-WRONG', section: '§40b', cls: 'NOTE-TRUTH', source: 'B5-NOTE-TRUTH-01',
    description: '"Off-road, let effort and HR lead" for a runner who is not off-road, or naming HR on a plan with none (or omitting it on a plan with zones)',
    test: (p, i) => {
      const n = metaNote(p, 'terrain_effort_note')
      if (!/^Off-road, let effort( and HR)? lead/.test(n)) return null
      if (!['trail', 'mixed'].includes(i.terrain ?? '')) return `terrain ${i.terrain ?? 'unset'}`
      const hr = /and HR lead/.test(n), max = p.meta.hr_derived_max != null
      if (hr && !max) return 'no max HR, so HR cannot lead'
      return !hr && max ? 'the plan has HR zones, and the note leaves HR out' : null
    },
  },
]
