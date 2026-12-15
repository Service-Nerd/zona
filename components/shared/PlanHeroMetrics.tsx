'use client'

import {
  stagedRaceOf,
  stagedDisplay,
  weeksWithoutStatedDistance,
  STAGED_HERO_TARGET_LABEL,
  STAGED_HERO_CHECKPOINT_LABEL,
} from '@/lib/engine/client'
import type { ReactNode } from 'react'
import type { Plan } from '@/types/plan'
import { MICRO_LABELS } from '@/components/shared/microLabels'
import { formatDistance, formatDate } from '@/lib/format'
import { PAID_FEATURES } from '@/lib/marketing/pricing'

/**
 * P-06(c) — the hero metric panel on the plan preview.
 *
 * The preview told the runner the week count, the start date and the race
 * distance, and nothing about the SHAPE of what they had just been given. The
 * two numbers that answer "what am I actually signing up for" — how big the
 * biggest week gets, and how far the whole block runs — were computable from
 * the plan in front of them and never shown.
 *
 * ⚠️ DERIVED, NEVER STORED. The filing is explicit and the repo has the scar:
 * a total written at generation goes stale the moment a plan is reshaped, and
 * "a value read mid-pipeline was stale by the time the runner saw it" is a
 * recorded failure class here (LONG-SESSION-FUEL-01, COPY-STALE-GEN-01). Both
 * figures are computed from `plan.weeks` at render.
 *
 * ⚠️ WHAT WAS DELIBERATELY NOT TAKEN FROM THE TEARDOWN. The brief proposed a
 * deep-ink hero panel with a tonal wave and a ticket-notch divider. The Dark
 * Ground pattern is scoped in `ui-patterns.md` to **marketing pages** ("exactly
 * one near-black section per marketing page... a punctuation mark, not a
 * theme"), and the design principles bar decorative chrome outright: "No
 * chrome. No stacked box-shadows. No gradient on gradient. No decorative
 * dividers." So this takes the IDEA (lead with the numbers that matter) and
 * not the styling, which is how the rest of this teardown has been handled.
 * Our own hierarchy — value large, label small underneath — is already
 * specified and is what the panel uses.
 */

/** The `dynamic_reshape_r20` row. Its `detail` IS the adaptation promise. */
const RESHAPE_ROW = PAID_FEATURES.find(f => f.gate === 'dynamic_reshape_r20')

export default function PlanHeroMetrics({
  plan,
  units,
  canReshape,
  eyebrow,
  thirdMetric,
  children,
}: {
  plan: Plan
  units: 'km' | 'mi'
  /**
   * `dynamic_reshape_r20`. Verified: FALSE for free, true for trial and paid.
   * A free runner must not be promised adaptation they do not get — hard rule
   * 7, and the same class as the "full access" claim that was false for weeks.
   */
  canReshape: boolean
  /** PLAN-REVEAL-ORIENTATION-01: the card's job, named (the reveal's "The plan"). Absent: no eyebrow, as before. */
  eyebrow?: string
  /** PLAN-REVEAL-ORIENTATION-01: replaces "in total" on a race plan when the caller states the total ONCE elsewhere
   *  (the reveal's scale line). Absent: the total renders here, as before. Staged plans are unaffected. */
  thirdMetric?: { value: string; label: string }
  /** Rendered inside the card, under the metrics: the reveal puts its arc and the total's sentence here. */
  children?: ReactNode
}) {
  const weeklyKms = plan.weeks.map(w => w.weekly_km ?? 0)
  const peakKm    = weeklyKms.length ? Math.max(...weeklyKms) : 0
  const totalKm   = weeklyKms.reduce((a, b) => a + b, 0)
  // Design Board 2026-10-25 (S2): a STAGED plan's built weeks are not the plan. Its hero states the weeks to the race
  // (the arc's own denominator: two week counts on one scroll is a ruled defect), the checkpoint target, and the
  // checkpoint's date, never "33 km in total" for a marathon.
  // 🧭 HERO-WALKRUN-TOTAL-01 — a total that silently omits weeks is not a total. Keyed on the
  // ABSENCE OF A DISTANCE, not on a plan kind, because keying on `staged_race` is exactly how the
  // 2026-10-25 ruling's mechanism came to be narrower than its intent.
  const unstatedWeeks = weeksWithoutStatedDistance(plan)
  const staged = stagedRaceOf(plan)
  const view = stagedDisplay(plan)

  const metric = (value: string, label: string) => (
    <div key={label} style={{ flex: 1, minWidth: 0 }}>
      <div style={{
        fontFamily: 'var(--font-ui)', fontSize: '22px', fontWeight: 800,
        color: 'var(--ink)', letterSpacing: '-0.3px', lineHeight: 1.1,
      }}>{value}</div>
      <div style={{
        fontFamily: 'var(--font-ui)', fontSize: '11px', color: 'var(--mute)',
        marginTop: '3px', lineHeight: 1.3,
      }}>{label}</div>
    </div>
  )

  return (
    <div style={{
      background: 'var(--card)', borderRadius: 'var(--radius-lg)',
      border: '1px solid var(--line)', padding: '16px 18px',
    }}>
      {eyebrow && (
        <div style={{ ...MICRO_LABELS.eyebrow, fontFamily: 'var(--font-ui)', color: 'var(--moss-strong)', marginBottom: 'var(--space-3)' }}>
          {eyebrow}
        </div>
      )}
      <div style={{ display: 'flex', gap: 'var(--space-4)' }}>
        {staged && view ? (<>
          {metric(String(view.totalWeeks), 'weeks')}
          {metric(formatDistance(staged.door_km, units, { exact: true }) ?? '—', STAGED_HERO_TARGET_LABEL)}
          {metric(formatDate(view.checkpointWeekStart, 'short') ?? '—', STAGED_HERO_CHECKPOINT_LABEL)}
        </>) : (<>
          {metric(String(plan.weeks.length), 'weeks')}
          {metric(formatDistance(peakKm, units) ?? '—', 'biggest week')}
          {/* The total is withheld, not estimated, when any week has no stated distance.
              "Empty means calm, not broken" (ux-principles) — and an invented number for a
              walk-run week is the one thing §116 forbids. */}
          {thirdMetric
            ? metric(thirdMetric.value, thirdMetric.label)
            : unstatedWeeks === 0
              ? metric(formatDistance(totalKm, units) ?? '—', 'in total')
              : null}
        </>)}
      </div>

      {/* The adaptation promise. ⚠️ The SENTENCE is the `/pricing` row's own,
          not a second string making the same claim — that row is already
          covered by `pricing.test.ts` and `pricingRowTruth.test.ts`, and a
          restatement here would be a second owner of one promise. */}
      {children && <div style={{ marginTop: 'var(--space-4)' }}>{children}</div>}

      {canReshape && RESHAPE_ROW && (
        <div style={{
          fontFamily: 'var(--font-ui)', fontSize: '12px', color: 'var(--mute)',
          lineHeight: 1.55, marginTop: 'var(--space-4)', borderTop: '1px solid var(--line)', paddingTop: 'var(--space-3)',
        }}>
          {RESHAPE_ROW.detail}
        </div>
      )}
    </div>
  )
}
