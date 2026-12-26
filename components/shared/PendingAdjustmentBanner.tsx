// PendingAdjustmentBanner — Zonna Phase 2 shared component
// Hero-level feature — this is the proof point for "the plan adapts to your life."
// Visual: warm amber banner, CoachByline eyebrow, action row with confirm + revert.
// API calls live in the parent. This component is pure UI.
// See docs/canonical/ui-patterns.md § PendingAdjustmentBanner.
//
// AI-VIS-01: replaced the "!" warning circle eyebrow with a CoachByline.
// Plan adjustments are coach advice (model output), not system alerts. The
// byline tells users this is an AI suggestion they can accept or revert.
//
// RESHAPE-FIX-WAVE2A: accepts optional sessions_before/sessions_after and
// renders a per-day before/after diff strip beneath the prose via the new
// `<AdjustmentDiff />` component. The 2026-06-26 incident root cause was
// a runner who could not see what Confirm would do — only AI prose that
// lied. Two-layer doctrine: prose handles WHY (AI, with byline), diff
// handles WHAT (rule-engine, no byline).

import { InlineError } from './InlineError'
import CoachByline from './CoachByline'
import { TAP_TARGET_MIN_PX } from '@/components/ui/tapTarget'
import AdjustmentDiff from './AdjustmentDiff'
import LaterLongRuns from './LaterLongRuns'
import type { SessionLike, LaterLongRun } from '@/lib/engine/client'
import type { DistanceUnits } from '@/lib/format'
import Button from '@/components/ui/Button'

type Props = {
  /** Byline role line — default "PLAN ADJUSTED". Use coach voice (e.g. "MOVED YOUR TEMPO"). */
  title?: string
  /** Description of what changed */
  children: React.ReactNode
  /** Called when user taps Confirm. Omit for informational adjustments (e.g. fitness_signal) — hides the Confirm button. */
  onConfirm?: () => void
  /** Called when user taps Revert */
  onRevert: () => void
  /** Disable both actions while an API call is in flight */
  loading?: boolean
  /**
   * RESHAPE-FIX-WAVE2A — optional per-day diff payload. When both are
   * supplied AND there is at least one non-unchanged day, the diff strip
   * renders beneath the prose. Omit to retain the legacy prose-only
   * behaviour (informational adjustments, fitness_signal, etc.).
   */
  sessionsBefore?: ReadonlyArray<SessionLike | null | undefined>
  sessionsAfter?:  ReadonlyArray<SessionLike | null | undefined>
  /** Long runs in later weeks held back by the same change (ui-patterns § 10, *Changes to later weeks*). */
  laterLongRuns?: readonly LaterLongRun[]
  /** User's preferred distance units, forwarded to the diff strip. Default 'km'. */
  units?: DistanceUnits
  /**
   * PLAN-CHANGE-FAIL-VISIBLE-01 (2026-10-16) — the caller's message when Confirm or
   * Revert failed. Before this every caller caught the failure and kept the banner
   * visible with NOTHING said, so a failed save looked like a tap that did not register.
   * Null or absent renders nothing.
   */
  error?: string | null
}

export default function PendingAdjustmentBanner({
  title = 'Plan adjusted',
  children,
  onConfirm,
  onRevert,
  loading = false,
  sessionsBefore,
  sessionsAfter,
  laterLongRuns,
  units = 'km',
  error = null,
}: Props) {
  const verticalPadding   = 14
  const horizontalPadding = 16

  return (
    <div
      style={{
        position:     'relative',
        background:   'var(--warn-bg)',
        borderRadius: '14px',
        padding:      `${verticalPadding}px ${horizontalPadding}px ${verticalPadding}px ${horizontalPadding + 8}px`,
      }}
    >
      {/* AI provenance left-rail */}
      <span
        aria-hidden="true"
        style={{
          position:     'absolute',
          left:         '8px',
          top:          `${verticalPadding}px`,
          bottom:       `${verticalPadding}px`,
          width:        '3px',
          borderRadius: '2px',
          background:   'var(--warn)',
        }}
      />

      {/* Byline eyebrow */}
      <div style={{ marginBottom: 'var(--space-3)' }}>
        <CoachByline color="warn" role={title} />
      </div>

      {/* Body — AI prose (WHY) */}
      <div
        style={{
          fontFamily: 'var(--font-ui)',
          fontSize:   '14px',
          fontWeight: 400,
          lineHeight: 1.55,
          color:      'var(--coach-ink)',
          marginBottom: 'var(--space-4)',
        }}
      >
        {children}
      </div>

      {/* RESHAPE-FIX-WAVE2A — Rule-engine diff (WHAT). No AIMark. */}
      {sessionsBefore && sessionsAfter && (
        <div style={{ marginBottom: 'var(--space-4)' }}>
          <AdjustmentDiff sessionsBefore={sessionsBefore} sessionsAfter={sessionsAfter} units={units} />
          <LaterLongRuns runs={laterLongRuns} units={units} />
        </div>
      )}

      {/* Actions */}
      <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
        {/* Primary — Confirm (hidden when onConfirm not provided, e.g. fitness_signal) */}
        {onConfirm && (
          <button
            onClick={onConfirm}
            disabled={loading}
            style={{
              // 🔴 TAP-TARGET-DECISIONS-01 — was 36px.
              // ⚠️ NOT converted: `Button variant="primary"` is MOSS and this is
              // `--warn`, which is the coaching voice on this banner. Conversion
              // would delete the semantic colour — the fatigue-tag class.
              minHeight:    TAP_TARGET_MIN_PX,
              flex:         1,
              padding:      '10px 0',
              background:   loading ? 'var(--warn-bg)' : 'var(--warn-strong)',
              border:       'none',
              borderRadius: '100px',
              fontFamily:   'var(--font-ui)',
              fontSize:     '14px',
              fontWeight:   600,
              color:        'var(--card)',
              cursor:       loading ? 'default' : 'pointer',
              opacity:      loading ? 0.6 : 1,
              transition:   'opacity 0.15s',
            }}
          >
            {loading ? '…' : 'Confirm'}
          </button>
        )}

        {/* Ghost — Revert */}
        <Button variant="ghost" 
          onClick={onRevert}
          disabled={loading} style={{ flex:         1, padding:      '10px 0', background:   'transparent', borderRadius: '100px', fontSize:     '14px', fontWeight:   600, color:        'var(--coach-ink)', cursor:       loading ? 'default' : 'pointer', opacity:      loading ? 0.6 : 1 }}>
          Revert
        </Button>
      </div>

      {/* PLAN-CHANGE-FAIL-VISIBLE-01 — an ERROR, so the error colour (`--danger` is
          "errors only", and "no red in training UI" carves out exactly this). The
          STRONG variant because this banner sits on `--warn-bg`: measured --danger
          4.46:1 (fails AA at 14px), --danger-strong 5.38:1 (DANGER-TEXT-CONTRAST-01). */}
      {error && (
        <InlineError style={{ marginTop: 'var(--space-3)' }}>{error}</InlineError>
      )}
    </div>
  )
}
