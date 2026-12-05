// FREE — infrastructure. ADR-027 B4h (ADR027-B4H-COACH-NOTES): L3's coach-note writer,
// its "first session of the week" accessor, and the two passes that are nothing but those two.
//
// 🔴 SEVEN THINGS APPEND TO `coach_notes`, IN FOUR DIFFERENT ANSWERS AT THE CAP. Counted by SHAPE,
// because six of them have no name — and 🔴 **I published "four" and code review found three more,
// the fourth undercount of the day in the same direction.** Each of the three has its OWN cap
// behaviour, which is why the census is by answer and not by call count:
//   · this function              — keeps the three, DROPS the new note, skips an exact duplicate
//   · the positional ternary (×3) — EVICTS slot 3, keeps the new note, re-appends duplicates
//     (§28's hill strides, §28's stride conversion, `foundationBlock.ts`'s foundation strides)
//   · §30/§77's shakeout rebuild  — keeps slot 0 or a default, DISCARDS slots 1–2
//   · §28's shakeout stride note  — keeps slot 0, DISCARDS slots 1–2
//   · §96's Z2 ceiling cue        — INSERTS at slot 1, drops slot 3, reorders the rest
// ⚠️ Named by their RULE, never by line: this brick's own deletions moved two of the ternaries
// within the hour (3887 → 3890, 8499 → 8394), which is the one-file-pin class in prose form.
// 📐 Measured over 15,303 generated plans (cohort + targeted grids, stride 3 — coprime with
// 41,472 = 2^9 x 81, so every prefix is spread) plus 16 ultra shapes (50 and 100 km x the 8
// combinations `ultraFuelNote.test.ts` calls "the plans most likely to be full"): **63,188
// `appendCoachNote` calls, 0 at the cap and 0 duplicates**, so this function's two divergent
// branches have never run. ⚠️ **5,183 of those calls
// (8.2%) arrive with exactly TWO notes** — latent, and one note away. Nothing puts a third note on a
// session before these appends, so a single new note source makes all seven sites disagree the same
// day. Filed `COACH-NOTE-APPEND-OWNER-01`; NOT folded here — picking a winner at the cap changes
// which coaching message a runner does not see, which is a decision and not a move.
// ⚠️ §28's conversion path and `foundationBlock.ts` recorded 0 CALLS in that corpus: the first is a
// yield path, the second is composed by `composePlanWithFoundation`, outside `generateRulePlan`
// entirely. Unreached is not unreachable.
//
// `firstActiveSession` has exactly one implementation, verified by shape. 📐 There are four
// `for (… of DAY_ORDER)` walks across the engine: this one, §30/§77's stride-note strip (every day,
// not the first), `buildRunnerProfile`'s capacity row per day, and `firstRun.ts`'s `firstRunOfPlan`
// — ⚠️ **which IS a first-match and is still not this one**: plan-level, and it skips `rest` only,
// so a week opening with strength answers differently. Display layer, left alone, same reasoning as
// `scorecard/metrics.ts`'s own `longRunOf`. (No line numbers, for the reason two paragraphs up.)
//
// Both passes write copy and nothing else, which is why they could follow the helpers in one brick:
// V3 propagates the estimated-HR caveat, V7 explains the taper's length. No numerics.

import { DAY_ORDER } from '@/lib/plan/days'
import { isQualitySession } from '@/lib/plan/sessionRole'
import type { Session, Week } from '@/types/plan'

// Helper: append a coach note to a session, respecting the 3-element tuple cap
// declared in the schema. If the session already has 3 notes, the new note is
// dropped — better to lose a propagation note than to break a structurally
// important note (catalogue voice, segment pace target).
export function appendCoachNote(s: Session, note: string): void {
  const existing = s.coach_notes ?? []
  // Avoid exact duplicates so V3 propagation doesn't double-up if applied twice.
  if (existing.some(n => n === note)) return
  if (existing.length >= 3) return
  if (existing.length === 0)      s.coach_notes = [note]
  else if (existing.length === 1) s.coach_notes = [existing[0]!, note]
  else                            s.coach_notes = [existing[0]!, existing[1], note]
}

// Helper: find the first non-rest, non-strength session of a week, in mon→sun
// order. Used by V3 + V7 — they want "the first thing the runner sees" for
// that week, not the long run / quality slot specifically.
export function firstActiveSession(week: Week): Session | null {
  for (const d of DAY_ORDER) {
    const s = week.sessions[d]
    if (!s) continue
    if (s.type === 'strength' || s.type === 'rest') continue
    return s
  }
  return null
}

// V3 — propagate the meta-level HR-estimation note into session-level coach
// notes when the zones were derived from an estimated max HR. Targets:
//   • every session in Week 1
//   • the first session of each phase transition (base→build, build→peak,
//     peak→taper)
// Skipped on sessions whose week is already a recalibration week (the deload
// already carries the recalibration prompt — duplicate would be noise).
export const HR_ESTIMATED_NOTE = 'HR zones in this plan are estimated from age. Run the first session by feel (RPE 4 = conversational, easy). If your HR sits consistently above or below target at that effort, flag it for zone recalibration.'
// B5-NOTE-TRUTH-01 (founder-approved wording, 2026-12-05): the phase-start copy. "Run the first session by feel" is
// true only in week 1, and the first session of a new phase is often not an easy run.
export const HR_ESTIMATED_PHASE_NOTE = 'HR zones in this plan are estimated from age. If your HR sits well above or below target at the effort this session describes, flag it for zone recalibration.'

export function applyV3HrEstimationNotePropagation(
  weeks: Week[],
  hrZoneMethod: string | undefined,
  recalibrationWeeks: number[] | undefined,
): void {
  if (hrZoneMethod !== 'percent_of_estimated_max') return
  const recalSet = new Set(recalibrationWeeks ?? [])

  // Week 1 — every active session.
  if (weeks.length > 0 && !recalSet.has(weeks[0].n)) {
    for (const s of Object.values(weeks[0].sessions)) {
      if (!s || s.type === 'strength' || s.type === 'rest' || s.type === 'race') continue
      appendCoachNote(s, HR_ESTIMATED_NOTE)
    }
  }

  // Phase transitions — first active session of the new phase.
  for (let i = 1; i < weeks.length; i++) {
    const prev = weeks[i - 1]
    const curr = weeks[i]
    if (curr.phase === prev.phase) continue
    if (recalSet.has(curr.n)) continue
    const first = firstActiveSession(curr)
    if (first) appendCoachNote(first, HR_ESTIMATED_PHASE_NOTE)
  }
}

// V7 — taper rationale coach note. Adds a coach note to the first session of
// the first taper week (excluding race week) explaining why the taper length
// is what it is. Coaching rationale: athletes mistrust short tapers ("only
// one week?") and over-taper long ones ("three weeks is too much rest").
// A direct sentence about why it's the right length pre-empts both.
export function applyV7TaperRationale(
  weeks: Week[],
  raceDistanceKm: number,
): void {
  const firstTaperIdx = weeks.findIndex(w => w.phase === 'taper' && w.type !== 'race')
  if (firstTaperIdx < 0) return
  const target = firstActiveSession(weeks[firstTaperIdx])
  if (!target) return

  // analysis F9 — the note used to be chosen from race DISTANCE while the taper
  // length came from TAPER_QUALITY_PER_WEEK[distKey].length. Two owners for one
  // fact (D-08), so a 21.1 km race got a three-week taper described as "two
  // week taper". Count the weeks that actually exist.
  const taperWeeks = weeks.filter(w => w.phase === 'taper').length
  const WORDS = ['', 'One', 'Two', 'Three', 'Four', 'Five']
  const word = WORDS[taperWeeks] ?? String(taperWeeks)

  // "Intensity stays" is only true if the taper actually prescribes any.
  const taperHasQuality = weeks
    .filter(w => w.phase === 'taper')
    .some(w => Object.values(w.sessions).some(
      s => isQualitySession(s),
    ))

  let rationale: string
  if (taperWeeks <= 1) {
    rationale = 'More would risk arriving flat.'
  } else if (raceDistanceKm > 50) {
    rationale = 'Your aerobic base is what carries you; arriving rested matters more than last-minute fitness.'
  } else {
    rationale = 'Long enough for adaptation to consolidate without losing sharpness.'
  }

  const closer = taperHasQuality ? ' Intensity stays, volume drops.' : ' Volume drops. Trust the work.'
  appendCoachNote(target, `${word} week taper. ${rationale}${closer}`)
}
