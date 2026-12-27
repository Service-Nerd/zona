import { MICRO_LABELS } from './microLabels'
// PreRunBandCard — R25 Cut #2, Today screen pre-run context band.
//
// Shows past-self stats for similar-distance runs before today's session —
// "Your last N similar easy runs: 147 bpm avg · 88% in zone."
// Formula-derived only: no AIMark, no CoachByline (provenance honesty).
//
// Deliberately compact — sits above the session card as a quiet context strip,
// not a competing surface. Uses --bg-soft (inset / informational) rather than
// --card so it reads as secondary to the session card beneath it.
//
// "in zone" is each past run's OWN prescribed zone, over runs of today's type, and is left off when fewer than three
// of them can say (COHORT-IN-ZONE-WRONG-BAND-01).
//
// States:
//   live     — cohort data available, ≥ 3 similar runs
//   skeleton — loading shimmer while fetch is in flight
// Pending (not enough runs): parent renders nothing — no empty-state clutter.
//
// ⚠️ ui-patterns.md has NO section for this component. It cited §30, which is
// PullToRefresh — a dangling reference, corrected to say so rather than point
// somewhere plausible (2026-09-12).

export interface PreRunCohort {
  cohortSize: number
  avgHr: number | null
  avgInZonePct: number | null
  /** How many of the cohort's runs `avgInZonePct` covers. */
  inZoneRuns: number
  medianDistanceKm: number
}

type PreRunBandCardProps =
  | { state: 'live'; cohort: PreRunCohort; sessionType: string }
  | { state: 'skeleton' }

/** Friendly session noun for display, e.g. "easy run", "long run".
 *
 * 🔻 `'long'` IS UNREACHABLE FOR EVERY ENGINE-GENERATED PLAN, and the branch is left in place
 * deliberately rather than deleted (`PRERUN-BAND-TYPE-UNUSED-01`, found 2026-12-01). The
 * generator models a long run as `type: 'easy'` (INV-CLASS — §58's own third-axis paragraph
 * says so), and `TodayScreen` passes `selectedSession.type`, so **a long run reads "easy run"**.
 *
 * ⚠️ **This is `PLAN-LONGRUN-COLOUR-01` in a display map** — a declared branch nothing can
 * reach, for the identical reason: resolve the role, never the raw type. The fix belongs with
 * `PRERUN-BAND-TYPE-UNUSED-01`, because §58 Amendment 7 binds the LABEL to the POOL (*"the
 * reported label is the same value the filter used"*) and the pool is wrong first. Deleting the
 * branch now would make the card permanently unable to say "long run" once the pool is fixed.
 */
function sessionNoun(type: string): string {
  switch (type) {
    case 'easy':      return 'easy run'
    case 'long':      return 'long run'   // 🔻 unreachable today — see the header
    case 'quality':
    case 'tempo':     return 'tempo run'
    case 'intervals': return 'interval session'
    case 'recovery':  return 'recovery run'
    default:          return 'run'
  }
}

export default function PreRunBandCard(props: PreRunBandCardProps) {
  if (props.state === 'skeleton') {
    return (
      <div style={{
        background:   'var(--bg-soft)',
        borderRadius: 'var(--radius-md)',
        padding:      '10px 14px',
        marginBottom: 'var(--space-3)',
      }}>
        <div style={{ height: '9px', width: '55%', background: 'var(--line)', borderRadius: '3px', marginBottom: 'var(--space-2)', opacity: 0.6 }} />
        <div style={{ height: '13px', width: '72%', background: 'var(--line)', borderRadius: '3px', opacity: 0.4 }} />
      </div>
    )
  }

  const { cohort, sessionType } = props
  const noun = sessionNoun(sessionType)

  // Build the stats string — only include fields we have data for.
  const parts: string[] = []
  if (cohort.avgHr != null)       parts.push(`${Math.round(cohort.avgHr)} bpm avg`)
  // Fewer runs can say what zone they were meant for than ran the distance, so the figure names its own count.
  if (cohort.avgInZonePct != null) parts.push(`${Math.round(cohort.avgInZonePct)}% in zone${cohort.inZoneRuns < cohort.cohortSize ? ` (${cohort.inZoneRuns} runs)` : ''}`)

  // If we somehow have no usable stats, don't render.
  if (!parts.length) return null

  return (
    <div style={{
      background:   'var(--bg-soft)',
      borderRadius: 'var(--radius-md)',
      padding:      '10px 14px',
      marginBottom: 'var(--space-3)',
    }}>
      <div style={{
        fontFamily:    'var(--font-ui)',
        ...MICRO_LABELS.eyebrow,
        color:         'var(--mute)',
        marginBottom:  '4px',
      }}>
        Last {cohort.cohortSize} similar {noun}{cohort.cohortSize !== 1 ? 's' : ''}
      </div>
      <div style={{
        fontFamily: 'var(--font-ui)',
        fontSize:   '13px',
        fontWeight: 400,
        color:      'var(--ink-2)',
        lineHeight: 1.4,
      }}>
        {parts.join(' · ')}
      </div>
    </div>
  )
}
