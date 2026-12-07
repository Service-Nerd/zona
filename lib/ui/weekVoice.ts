import { isLongRun, isHardEffort, HEAVIER_WEEK_LABEL } from '@/lib/engine/client'
import { weeksUntilRace } from '@/lib/format'
import type { Plan, Week } from '@/types/plan'

// ── PLAN-BASED COACHING ───────────────────────────────────────────────────
//
// ⚠️ EXTRACTED FROM `DashboardClient.tsx`, WHERE IT WAS PRIVATE. Nothing about
// these functions was ever app-specific: they are pure functions of (week,
// plan) with no hooks, no auth and no state, and the file they lived in is
// 14k lines of client component. The marketing device still needs the SAME
// words the product says — the founder's rule is that a marketing screen must
// be the app's screen — and the alternative was to type the headline into a
// mockup, which is the fiction this whole strand of work exists to stop.
//
// Behaviour is unchanged; `DashboardClient` imports them from here.
//
// Week-level coaching voice — rule-engine derived, shared by two surfaces:
//   • PlanScreen  → slim inline card above the calendar
//   • CoachScreen → full PlanCoachingCard with header + footer
//
// Pure functions of (currentWeek, plan). No AI involved — so per ui-patterns.md
// § AIMark provenance rule, neither surface gets a Kit / AIMark byline.

export interface WeekVoiceContext {
  phase?: string
  hasQuality: boolean
  hasLong: boolean
  /** ⚠️ NULL when the plan has no race date. It used to be `number` and the
   *  expression yielded **NaN** there — silent at the one consumer, but an
   *  absence written as a value. */
  weeksToRace: number | null
}

export function buildWeekVoiceContext(currentWeek: Week, plan: Plan): WeekVoiceContext {
  const sessions = Object.values((currentWeek as any).sessions ?? {}) as any[]
  return {
    phase: (currentWeek as any).phase as string | undefined,
    hasQuality: sessions.some(s => isHardEffort(s)),
    hasLong: sessions.some(s => s && isLongRun(s)),
    weeksToRace: weeksUntilRace(plan.meta.race_date),
  }
}

export function getWeekVoiceHeadline(ctx: WeekVoiceContext): string {
  if (ctx.phase === 'foundation') return "Foundation week. Easy only: build the base."
  if (ctx.phase === 'taper') return "Taper week. Back off and trust the work."
  if (ctx.phase === 'peak')  return "Peak week. You're sharp. Don't add more."
  if (ctx.hasQuality && ctx.hasLong) return "Quality and long run this week. Hard stuff first, long stuff rested."
  if (ctx.hasQuality) return "Quality session this week. Everything else is recovery."
  if (ctx.hasLong)    return "Long run week. Keep easy runs genuinely easy."
  return "Steady week. Execute consistently."
}

export function getWeekVoiceItems(ctx: WeekVoiceContext, max = 3): string[] {
  const items: string[] = []
  if (ctx.hasQuality && ctx.hasLong) {
    items.push("Do the quality session before fatigue builds. Earlier in the week is better.")
    items.push("The long run should be Zone 2 only. No heroics.")
  } else if (ctx.hasQuality) {
    items.push("Run the quality session when fresh, not back-to-back with another hard day.")
    items.push("Everything else this week is recovery. Treat it that way.")
  } else if (ctx.hasLong) {
    items.push("Keep the pace honest throughout. If HR climbs, walk.")
    items.push("Fuel and hydrate from the start, not when you're already behind.")
  }
  if (ctx.phase === 'base') items.push("Base phase: volume over intensity. The fitness accrues slowly. That's fine.")
  if (ctx.phase === 'taper') items.push("Resist adding miles. Your goal is to arrive fresh, not to cram.")
  if (ctx.weeksToRace !== null && ctx.weeksToRace <= 4 && ctx.weeksToRace > 0) items.push(`${ctx.weeksToRace} week${ctx.weeksToRace !== 1 ? 's' : ''} out. Stay disciplined.`)
  return items.slice(0, max)
}

export const PHASE_LABELS: Record<string, string> = {
  foundation: 'Foundation Block', base: 'Base', build: 'Build', peak: 'Peak', taper: 'Taper',
  // ADR-013 maintenance-plan phases — without these the raw lowercase phase leaks
  // through and the uppercase CSS renders "MAINTENANCE_RESTORATION" on the Plan card.
  maintenance_restoration: 'Restoration', maintenance_base: 'Base',
  // NO-RUNNER-TURNED-AWAY-01 — §116/§118 base-build weeks. Missing until 2026-10-25, so the Plan arc's rail showed the
  // raw key (uppercased by the eyebrow style: "BASE_BUILD") for every base-build runner. The SLT's name (§118).
  base_build: 'Base building',
  walk_run_start: 'Walk-run start',
}


/**
 * A phase key as a runner should read it. The single owner of that mapping,
 * so a surface never renders a raw `maintenance_restoration`.
 *
 * ⚠️ `ui-patterns.md` §12 claimed for months that "PHASE_LABELS has no
 * maintenance keys, so it falls back to raw keys". It has had them since
 * ADR-013. Stale doc, corrected with PLAN-ARC-V2.
 */
export function phaseDisplayLabel(raw: string | null | undefined): string | null {
  if (!raw) return null
  return PHASE_LABELS[raw] ?? raw
}

// ─── PHASE-ON-TODAY-01 (Design Board + Coaching Board 2026-10-26) ──────────────────────────────────────────────────
// The founder changed strength to an hour and saw 33 minutes: a deload week, and nothing on Today said so. 13.3% of
// plan weeks are deloads. Words founder-approved 2026-10-26; the strength clause only for a runner who has strength
// that week (Coaching Board: "fewer sets" is untrue for everyone else).

export const DELOAD_LABEL = 'Deload'
export const RACE_WEEK_LABEL = 'Race week'
export const DELOAD_WEEK_NOTE = 'Deload week. Less running. This is where the work lands.'
export const DELOAD_WEEK_NOTE_WITH_STRENGTH = 'Deload week. Less running, fewer sets. This is where the work lands.'
export const STRENGTH_DELOAD_LINE = 'Lighter week. Fewer sets, on purpose.'

export type WeekIdentity = { label: string | null; kind: 'race' | 'deload' | 'taper' | 'heavier' | 'phase' | 'none' }

/**
 * What kind of week this is, as the runner should read it. The single owner: race week, then deload, then taper,
 * then a heavier week, then the phase name through `PHASE_LABELS`. A week's badge outranks its phase because it changes
 * what today means; `phase` alone said "Build" through a deload week.
 *
 * `heavier` is the week's ramp stamp, read by the caller through `loadResidualWeekScope` (the one accessor,
 * PLAN-NOTE-MULTIWEEK-RAMP-01). Ranked race › deload › taper › heavier › phase (Design Board 2026-11-20).
 */
export function weekIdentity(week: { badge?: string | null; phase?: string | null } | null | undefined, heavier: boolean): WeekIdentity {
  if (!week) return { label: null, kind: 'none' }
  if (week.badge === 'race') return { label: RACE_WEEK_LABEL, kind: 'race' }
  if (week.badge === 'deload') return { label: DELOAD_LABEL, kind: 'deload' }
  if (week.phase === 'taper') return { label: phaseDisplayLabel('taper'), kind: 'taper' }
  if (heavier) return { label: HEAVIER_WEEK_LABEL, kind: 'heavier' }
  const label = phaseDisplayLabel(week.phase ?? null)
  return label ? { label, kind: 'phase' } : { label: null, kind: 'none' }
}
