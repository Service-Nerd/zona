// L3 — week copy: what a week contains, and the label and theme chosen from it (§27).
// ADR-027 B4x, `ADR027-B4X-RECAL-WEEKCOPY`. Moved out of `lib/plan/ruleEngine.ts` unchanged; the
// four functions and `WeekContent` are exported so the planner and the re-export can reach them.
import type { Day } from '@/lib/plan/days'
import type { GeneratorPhase, Plan, Session } from '@/types/plan'
import { isQualitySession } from '@/lib/plan/sessionRole'
import { outVolumedByAnotherMainWeek, isPlanVolumePeak } from '@/lib/plan/weekIntensityFlags'

type PhaseType = GeneratorPhase

// ─── Week metadata ────────────────────────────────────────────────────────────

/**
 * What a week actually contains. CoachingPrinciples §27 — copy is chosen from
 * this, never from the phase name alone.
 *
 * The 2026-08-06 incident (analysis F4): `weekLabel` and `weekTheme` were pure
 * functions of `(phase, index)` and never saw `sessions`, so a beginner — for
 * whom QUALITY_SESSIONS_PER_WEEK_MAX is 0 by design — was told "Build — first
 * quality session" over three easy runs, for fourteen weeks. The §27 guards
 * bolted onto the call site patched the peak and taper symptoms and left the
 * build case, because they were written as string exceptions rather than as a
 * rule about where copy comes from.
 */
export interface WeekContent {
  phase:        PhaseType
  phaseWeekN:   number   // 1-indexed within the phase
  isDeload:     boolean
  isRaceWeek:   boolean
  hasQuality:   boolean  // a prescribed quality/intervals session
  hasBenchmark: boolean  // §78 recalibration time trial
  isVolumePeak: boolean  // highest weekly_km of any non-deload week so far
}

export function summariseWeek(
  sessions: Partial<Record<Day, Session>>,
  phase: PhaseType,
  phaseWeekN: number,
  isDeload: boolean,
  isRaceWeek: boolean,
  isVolumePeak: boolean,
): WeekContent {
  const values = Object.values(sessions)
  return {
    phase, phaseWeekN, isDeload, isRaceWeek, isVolumePeak,
    hasQuality:   values.some(s => isQualitySession(s)),
    hasBenchmark: values.some(s => s?.type === 'hard'),
  }
}

// Copy is paired with the content that makes it true. Every string promising
// intensity lives only in a `withQuality` list; every list is safe for any week
// that satisfies its key. Adding copy here means answering "what must be in the
// week for this to be honest?" — which is the whole point.
const WEEK_LABELS: Record<PhaseType, { withQuality: string[]; easyOnly: string[] }> = {
  base: {
    withQuality: ['Base — first quality session', 'Base — adding a little sharpness'],
    easyOnly:    ['Base — easy start', 'Base — building consistency', 'Base — aerobic development', 'Base — aerobic discipline'],
  },
  build: {
    withQuality: ['Build — first quality session', 'Build — extending the work', 'Build — raising the ceiling', 'Build — holding the work'],
    easyOnly:    ['Build — building the engine', 'Build — extending the long run', 'Build — aerobic volume', 'Build — consistency'],
  },
  peak: {
    withQuality: ['Peak — highest volume', 'Peak — second peak week', 'Peak — sharpening'],
    easyOnly:    ['Peak — consistency', 'Peak — holding the volume', 'Peak — steady'],
  },
  taper: {
    withQuality: ['Taper — trust the work', 'Taper — sharpening', 'Taper — final cut'],
    easyOnly:    ['Taper — trust the work', 'Taper — winding down', 'Taper — final cut'],
  },
}

export function weekLabel(c: WeekContent): string {
  if (c.isRaceWeek) return 'Race week'
  if (c.isDeload) {
    return c.hasBenchmark ? `${capitalise(c.phase)} — recovery + benchmark` : `${capitalise(c.phase)} — recovery week`
  }
  // "highest volume" is a claim about the plan, not just the week.
  if (c.phase === 'peak' && !c.isVolumePeak) {
    const opts = WEEK_LABELS.peak.easyOnly
    return opts[Math.min(c.phaseWeekN - 1, opts.length - 1)]
  }
  const opts = c.hasQuality ? WEEK_LABELS[c.phase].withQuality : WEEK_LABELS[c.phase].easyOnly
  return opts[Math.min(c.phaseWeekN - 1, opts.length - 1)]
}

export function weekTheme(c: WeekContent): string {
  if (c.isRaceWeek) return 'The work is done. Arrive rested.'
  if (c.isDeload) {
    return c.hasBenchmark
      ? 'Deload week. One hard effort in the middle: log the result and your zones refresh for the next block.'
      : 'Adaptation happens in recovery. This week counts.'
  }
  switch (c.phase) {
    case 'base':
      return 'HR discipline. Slower than feels right. That is correct.'
    case 'build':
      return c.hasQuality
        ? 'One quality session. Everything else stays easy.'
        : 'Aerobic volume. The work is showing up, not going hard.'
    case 'peak':
      if (c.hasQuality && c.isVolumePeak) return 'This is where the fitness is built. It will feel hard. That is correct.'
      return 'Consistency. The work is the volume.'
    case 'taper':
      return c.hasQuality
        ? 'Volume drops. Intensity stays. Trust the work you have done.'
        : 'Volume drops. Trust the work you have done.'
  }
}

/**
 * CoachingPrinciples §27 — re-derive a week's copy when the sessions beneath it
 * have changed and the existing copy has become false.
 *
 * The reshaper (R20) downgrades quality sessions to easy — "aerobic efficiency
 * trending down" — and never touched `label` / `theme`, so a week could keep
 * "Build — first quality session" over four easy runs. That is F4 recurring
 * through the reshape path rather than at generation (analysis open-Q4).
 *
 * Deliberately surgical: it rewrites ONLY when the current copy claims something
 * the week no longer contains. Enriched copy is Kit's voice and a paid
 * deliverable — blanket-refreshing every reshaped week would silently revert
 * trial/paid users to rule-engine strings. A lie gets replaced; a voice does not.
 *
 * Returns true when the copy was rewritten.
 */
export function refreshWeekCopyIfStale(plan: Plan, weekN: number, always = false): boolean {
  const idx = plan.weeks.findIndex(w => w.n === weekN)
  if (idx < 0) return false
  const w = plan.weeks[idx]
  const phase = w.phase
  // Foundation and maintenance weeks are generated elsewhere with their own copy.
  if (!phase || phase === 'foundation' || phase === 'maintenance_restoration' || phase === 'maintenance_base') {
    return false
  }

  const hasIntensity = Object.values(w.sessions).some(
    x => isQualitySession(x))
  const hasBenchmark = Object.values(w.sessions).some(x => x?.type === 'hard')
  const copy = `${w.label ?? ''} | ${w.theme ?? ''}`.toLowerCase()

  const claimsIntensity = /quality|threshold|tempo|interval|vo2|sharpen|raising the ceiling|intensity stays|feels? hard/.test(copy)
  const claimsBenchmark = /benchmark|time trial/.test(copy)

  // ENRICH-PEAK-CLAIM-01: a peak claim the plan does not bear out is stale too. Without it a stored week carrying a
  // false enriched "highest volume" line would be refused on every reshape that changes its km (the gate's detail
  // carries the km, so the inherited finding reads as new) — code review, 2026-12-18.
  // The phrase, as the gate reads it (ENRICH-PEAK-CLAIM-01).
  const claimsPeak = /highest volume|fitness is built/.test(copy)

  const copyIsStale = (claimsIntensity && !hasIntensity && !hasBenchmark)
    || (claimsBenchmark && !hasBenchmark)
    || (claimsPeak && !isPlanVolumePeak(w, plan.weeks))
  if (!copyIsStale && !always) return false

  let phaseWeekN = 0
  for (let i = 0; i <= idx; i++) if (plan.weeks[i].phase === phase) phaseWeekN++

  // Judged against the whole plan, as `demoteFalseVolumePeakClaims` (claim 4a): not "above the week before".
  // The same test that decided the claim was stale, or the relabel writes the false claim straight back (code review).
  const isVolumePeak = plan.meta.volume_profile !== 'maintenance' && isPlanVolumePeak(w, plan.weeks)

  const content = summariseWeek(
    w.sessions, phase as PhaseType, phaseWeekN,
    w.type === 'deload', w.type === 'race', isVolumePeak,
  )
  w.label = weekLabel(content)
  w.theme = weekTheme(content)
  return true
}

function capitalise(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1)
}

/**
 * "Highest volume" is a claim about the PLAN (COACH-READ-1027-FOLLOWUPS-01 claim 4a, Coaching Board 2026-11-20,
 * exempt defect against `weekLabel`'s own comment). `isVolumePeak` is computed at construction as "above the week
 * before", which is "highest so far"; later passes and later weeks can out-volume it. Run last, on the weeks the
 * runner holds: a week whose copy claims overload and that a LATER main, non-race, non-deload week out-volumes is
 * relabelled with `isVolumePeak` false. "Later" in the first cut; any other main week now (an earlier one counts too). Rule-engine copy only (an enriched week is not built yet at this point); enriched copy is held by the same predicate through the prompt flag and `INV-PLAN-COPY-MATCHES-SESSIONS` (ENRICH-PEAK-CLAIM-01).
 * Copy unchanged: the labels are the existing ones. Returns the weeks rewritten.
 */
export function demoteFalseVolumePeakClaims(plan: Plan): number[] {
  const main = plan.weeks.filter(w => w.n >= 1)
  const out: number[] = []
  main.forEach(w => {
    const phase = w.phase
    if (!phase || phase === 'foundation' || phase === 'maintenance_restoration' || phase === 'maintenance_base') return
    if (!/highest volume|fitness is built/.test(`${w.label ?? ''} | ${w.theme ?? ''}`.toLowerCase())) return
    // Every OTHER main week, earlier included: a peak week after a §47 step-back beats the week before it and can still
    // sit under an earlier, bigger week (code review, 2026-12-10).
    if (!outVolumedByAnotherMainWeek(w, plan.weeks)) return
    const phaseWeekN = plan.weeks.slice(0, plan.weeks.indexOf(w) + 1).filter(p => p.phase === phase).length
    const content = summariseWeek(w.sessions, phase as PhaseType, phaseWeekN, w.type === 'deload', w.type === 'race', false)
    w.label = weekLabel(content)
    w.theme = weekTheme(content)
    out.push(w.n)
  })
  return out
}
