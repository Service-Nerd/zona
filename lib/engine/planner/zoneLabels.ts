// FREE — infrastructure. B5-NOTE-TRUTH-01 (NT-ZONE-LABEL-NO-ZONES), 2026-12-05.
//
// §14 Amendment (MAXHR-AGE-ABSENT-01): with no age and no max HR, nothing is derivable, so a plan carries
// no zone and no target, and the note tells the runner to run by feel. That ruling removed the `zone`
// FIELD where the easy builders set it, and left the LABEL: every easy and long run still read
// "— Zone 2" beside a note saying "No heart-rate zones in this plan". 📐 Golden corpus: 1 plan, 62 labels.
// §47's step-back rewrite also re-set `zone: 'Zone 2'` unconditionally.
//
// Scoped to the no-derivable-max plan on purpose: race plans with a max legitimately carry some sessions
// with no `hr_target` (`ZONE-LABEL-RACE-SCOPE-01`, open), and nothing here rules on those.
// ⚠️ AND TO ZONE 2 ONLY. The ruling was about the EASY band's pair. An effort-governed session (§40b Am. 4)
// carries its row's zone with no HR range BY DESIGN; a first cut stripped every zone without a target and
// `INV-PLAN-EFFORT-GOVERNED-NO-INVENTED-BAND` threw on the hill reps.
// Foundation weeks are composed later, so `composePlanWithFoundation` calls this on them too (code review).
import type { Plan } from '@/types/plan'

const ZONE_SUFFIX = / — Zone 2$/

// ZONE-TEXT-NO-ZONES-01, founder wording 2026-12-05: "Easy, conversational" in place of "Zone 2" in a plan's text
// when the plan has no zones. Every shape a no-max plan carried, measured over 219 golden-derived no-max plans with
// foundation blocks composed on. Ordered: the longer shapes first, so a shorter one cannot split them.
const ZONE_TEXT: ReadonlyArray<[RegExp, string]> = [
  [/Zone 2 only\./g, 'Easy only.'],
  [/Zone 2 throughout\. Conversational pace\./g, 'Easy, conversational throughout.'],
  [/Zone 2 throughout\. Conversational for/g, 'Easy throughout. Conversational for'],
  [/Zone 2 throughout\./g, 'Easy, conversational throughout.'],
  [/Zone 2\. Conversational pace\./g, 'Easy, conversational pace.'],
  [/ at Zone 2\./g, ' easy, conversational.'],
  // The founder's own short form ("Easy only.") where "easy, conversational" would not read (code review).
  [/Zone 2 ceiling: if HR starts climbing,/g, 'Easy only: if your breathing climbs,'],
  [/Zone 2 ceiling:/g, 'Easy only:'],
  [/Zone 2 bulk,/g, 'Easy bulk,'],
]
const unzone = (t: string) => ZONE_TEXT.reduce((acc, [re, to]) => acc.replace(re, to), t)

// A max on meta: derived, or stored. ABSENT when the runner has none (`MAXHR-AGE-ABSENT-01`); 0 is the fallback
// plan's placeholder and the schema's "no max", so it is not one.
// The NOTE_TRUTH zone predicates restate this. verifyPlan and validatePlan read `hr_derived_max` alone, and judge
// FRESH plans, where buildPlan writes it whenever a max exists; a stored max without it is a read-back shape.
const metaHasMax = (plan: Plan): boolean => {
  const meta = plan.meta as unknown as Record<string, unknown>
  return [meta.hr_derived_max, meta.max_hr].some(v => typeof v === 'number' && v > 0)
}

/**
 * Did a STORED plan carry zones? For a plan read back later (maintenance, the deferred foundation block), meta alone
 * cannot answer: a plan stored before `hr_derived_max` existed lacks it though the runner has a max, and may carry
 * no `hr_target` either (a live plan: max_hr 182, 0 targets in 51 sessions). So a max on meta, derived or stored,
 * or any HR target is evidence. A `zone: 'Zone 2'` or a `— Zone 2` label is NOT: a no-max plan stored before the
 * strip shipped carries both with no target, and that is the defect the strip removes.
 */
export function storedPlanHadZones(plan: Plan): boolean {
  if (metaHasMax(plan)) return true
  return (plan.weeks ?? []).some(w => Object.values(w?.sessions ?? {}).some(s => !!s && !!s.hr_target))
}

/** Read-back callers gate this on `storedPlanHadZones`: a stored plan can have zones with no max on its meta. */
export function stripZonesWithoutAMax(plan: Plan): void {
  if (metaHasMax(plan)) return
  for (const w of plan.weeks ?? []) {
    for (const s of Object.values(w?.sessions ?? {})) {
      if (!s || s.hr_target) continue
      if (s.zone === 'Zone 2') delete s.zone
      if (typeof s.label === 'string' && ZONE_SUFFIX.test(s.label)) s.label = s.label.replace(ZONE_SUFFIX, '')
      if (typeof s.detail === 'string') s.detail = unzone(s.detail)
      if (Array.isArray(s.coach_notes)) s.coach_notes = s.coach_notes.map(n => typeof n === 'string' ? unzone(n) : n) as typeof s.coach_notes
    }
  }
}
