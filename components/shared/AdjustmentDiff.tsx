// RESHAPE-FIX-WAVE2A — AdjustmentDiff
//
// Per-day before/after strip rendered under the PendingAdjustmentBanner
// prose. Lets the user see the structural change in plain terms before
// tapping Confirm. The 2026-06-26 incident root cause was a runner who
// could not see what Confirm would do — only the AI summary, which lied.
//
// Layering doctrine (SLT 2026-06-26): voice prose handles WHY, the
// rule-engine diff handles WHAT.
//
// AI provenance rule (ui-patterns.md § AIMark): this component is
// rule-engine output — derived deterministically from sessionsBefore /
// sessionsAfter — and does NOT carry the AIMark glyph. The AIMark
// belongs only on the prose above (via CoachByline in the parent).
// Mixing provenance signals here would teach users to ignore the mark.

import { computeSessionDiff, labelSession, labelChange, type SessionLike } from '@/lib/engine/client'
import type { DistanceUnits } from '@/lib/format'
import { MICRO_LABELS } from '@/components/shared/microLabels'

interface Props {
  sessionsBefore: ReadonlyArray<SessionLike | null | undefined>
  sessionsAfter:  ReadonlyArray<SessionLike | null | undefined>
  /** User's preferred distance units — so the diff reads in the same units as
   *  the rest of the app (ADR-015 / INV-PREF-001). Defaults to 'km'. */
  units?: DistanceUnits
  /**
   * 🔴 THE ACCESSIBLE NAME, AND IT USED TO BE A LIE (MODIFY-CONFIRM-01, 2026-09-27).
   *
   * This was hardcoded `aria-label="Plan changes"` — on ONE WEEK's sessions.
   * In `ModifyPlanConfirm` it renders directly beneath a card of WHOLE-PLAN
   * totals, so a sighted reader had no boundary between two scales and a screen
   * reader was told the wrong one outright.
   *
   * Callers name the scope they are actually passing. Default unchanged for the
   * two pending-adjustment call sites, which are genuinely a week.
   */
  scopeLabel?: string
  /** CONFIRM-STAGGER-01 — opt IN to the arriving sequence. Default off: this
   *  component has three consumers and only the confirm screen was ruled, so a
   *  hardcoded class would animate the pending-adjustment banner and the
   *  adjustments screen, which no board has looked at. */
  stagger?: boolean
}

const DAY_LABEL: Record<string, string> = {
  mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu',
  fri: 'Fri', sat: 'Sat', sun: 'Sun',
}

export default function AdjustmentDiff({ sessionsBefore, sessionsAfter, units = 'km', scopeLabel = 'Changes to this week', stagger = false }: Props) {
  const diff = computeSessionDiff(sessionsBefore, sessionsAfter)
  const changes = diff.filter(d => d.kind !== 'unchanged')

  if (changes.length === 0) {
    // No structural changes — nothing to render. The prose covers it.
    return null
  }

  return (
    <div
      role="list"
      aria-label={scopeLabel}
      className={stagger ? 'zonna-stagger--late' : undefined}
      style={{
        display:      'flex',
        flexDirection:'column',
        gap:          '4px',
        marginTop:    '12px',
        paddingTop:   '12px',
        borderTop:    '1px solid var(--coach-line)',
      }}
    >
      {changes.map(entry => {
        const dayLabel = DAY_LABEL[entry.day] ?? entry.day
        const [beforeLabel, afterLabel] = entry.before && entry.after ? labelChange(entry.before, entry.after, units)
          : [entry.before ? labelSession(entry.before, units) : 'empty', entry.after ? labelSession(entry.after, units) : 'empty']

        return (
          <div
            key={entry.day}
            role="listitem"
            style={{
              display:    'flex',
              alignItems: 'baseline',
              gap:        '8px',
              fontFamily: 'var(--font-ui)',
              fontSize:   '12px',
              lineHeight: 1.45,
            }}
          >
            <span
              style={{ ...MICRO_LABELS.eyebrow, minWidth:      '32px',
                color:         'var(--coach-ink, var(--ink))' }}
            >
              {dayLabel}
            </span>
            {/* 🔴 AMENDMENT 2 (Design Board, 2026-10-13) — THE ACCEPTED VALUE
                OUTRANKS THE ONE IT REPLACES. Wroblewski: "on a 375px screen,
                outdoors, that is two numbers of equal weight and a thin line.
                The NEW plan is what they are accepting; it should not be the
                same size as the thing it replaces." The old value is context,
                not a choice — it drops a step on the type scale. 12px is
                declared (TYPESCALE-APP-GATE-01); 13 is not. */}
            <span
              style={{
                color:           'var(--mute)',
                fontSize:        '12px',
                textDecoration:  'line-through',
                textDecorationColor: 'var(--coach-line-faint)',
                flex:             '0 0 auto',
              }}
            >
              {beforeLabel}
            </span>
            <span
              aria-hidden="true"
              style={{ color: 'var(--mute)', fontSize: '12px' }}
            >
              →
            </span>
            <span
              style={{
                color:      'var(--warn-strong)',
                fontWeight: 600,
                flex:       '1 1 auto',
              }}
            >
              {afterLabel}
            </span>
          </div>
        )
      })}
    </div>
  )
}
