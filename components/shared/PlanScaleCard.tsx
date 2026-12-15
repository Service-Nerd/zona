// PlanScaleCard — FIRSTRUN-MOMENTS-01d + 01e.
//
// The third beat of the reveal, after 01a ("you're eleven weeks early") and 01b
// ("here's where it starts"): the honest size of the thing. Two facts, one job —
// SCALE — which is why they are one card and not two. A fourth card on this
// screen would be card soup, and ui-patterns' "one job per surface" cuts the
// other way here: total and ceiling answer the same question.
//
// PROVENANCE: rule-engine arithmetic, not model output, so NO AIMark /
// CoachByline / moss AI-rail (AI-PROVENANCE-01). Same plain metric-led card
// family as RunwayRevealCard and FirstRunCard.
//
// Content is computed by lib/plan/planScale.ts, which derives LIVE on every
// render — Hutchinson's binding condition, because the hardest-run line is a
// promise about a plan that can reshape.

import type { PlanScale } from '@/lib/engine/client'
import { MICRO_LABELS } from '@/components/shared/microLabels'

export default function PlanScaleCard({
  totalDistance, raceDistance, hardestRun, hardestMonth, variant = 'card',
}: PlanScale & {
  /** PLAN-REVEAL-ORIENTATION-01: `line` is the total's one sentence, no card, no longest-run line. The reveal puts it
   *  inside its plan card and states the longest run as a metric, so neither number is said twice. */
  variant?: 'card' | 'line'
}) {
  if (variant === 'line') {
    return (
      <div data-plan-scale-line style={{ fontFamily: 'var(--font-ui)', fontSize: '14px', color: 'var(--ink-2)', lineHeight: 1.6, marginTop: 'var(--space-3)' }}>
        About <span style={{ fontWeight: 700, color: 'var(--ink)' }}>{totalDistance}</span> of training between now and race day. Then {raceDistance} on the day.
      </div>
    )
  }
  return (
    <div
      style={{
        background:   'var(--card)',
        border:       '1px solid var(--line)',
        borderRadius: 'var(--radius-lg)',
        boxShadow:    'var(--shadow-card)',
        padding:      '16px 18px',
      }}
    >
      <div
        style={{ ...MICRO_LABELS.eyebrow, fontFamily:    'var(--font-ui)',
          color:         'var(--moss-strong)',
          marginBottom:  '8px' }}
      >
        The shape of it
      </div>

      {/* The number leads — bold metric, quiet context (design system), matching
          RunwayRevealCard's treatment so the reveal reads as one family. The
          first cut set "About 780km" all at one weight and the value did not
          dominate, which is the rule ui-patterns states and the sibling card
          already demonstrated. */}
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 'var(--space-2)', marginBottom: 'var(--space-3)', flexWrap: 'wrap' }}>
        <span style={{ fontFamily: 'var(--font-ui)', fontSize: '15px', fontWeight: 600, color: 'var(--mute)' }}>
          About
        </span>
        <span style={{ fontFamily: 'var(--font-ui)', fontSize: '32px', fontWeight: 800, color: 'var(--ink)', letterSpacing: '-0.5px', lineHeight: 1 }}>
          {totalDistance}
        </span>
      </div>

      {/* ⚠️ "of it" WAS A LIE THE MOMENT §121 LANDED, and nothing but this
          consumer check would have caught it. The sentence read "The race itself
          is 42.2km of it" while the number above it counted only training — so
          the card claimed the race was part of a total it had just been taken
          out of. §121 is a subtraction, not a re-label: the race is still named,
          it is simply named as what comes AFTER the training rather than as a
          slice of it. Voice unchanged — dry, one sentence, no reassurance. */}
      <div style={{ fontFamily: 'var(--font-ui)', fontSize: '14px', fontWeight: 400, color: 'var(--ink-2)', lineHeight: 1.6 }}>
        of training between now and race day. Then {raceDistance} on the day.
      </div>

      {/* Dread lives in the unknown, so the worst day gets a number. Omitted
          entirely when the plan has no long run to name — never a half-sentence. */}
      {hardestRun && (
        <div style={{ fontFamily: 'var(--font-ui)', fontSize: '13px', fontWeight: 400, color: 'var(--mute)', lineHeight: 1.6, marginTop: 'var(--space-3)' }}>
          The longest single run is {hardestRun}
          {hardestMonth ? `, once, in ${hardestMonth}.` : ', once.'}
        </div>
      )}
    </div>
  )
}
