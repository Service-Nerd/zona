'use client'

// DASHBOARD-SCREEN-EXTRACT-04 — lifted verbatim out of `DashboardClient.tsx`, the last
// of the fourteen. Module-level in the original, so it closed over nothing.
//
// ⚠️ Bodies UNCHANGED. Edit in a separate commit so the move stays a move.

import { weekIdentity, DELOAD_WEEK_NOTE, DELOAD_WEEK_NOTE_WITH_STRENGTH } from '@/lib/ui/weekVoice'
import {
  resolveEffectiveDay,
  sessionDisplayLabel,
  missingRpeNudges as missingRpeNudgesOf,
  SLOT_LABEL,
  doubleAdvice,
  type CheckpointConsent,
  renderPlanProse,
  planProseContext,
  easyPaceAsCeiling,
  isFatigueTag,
  isLongRun,
  isHardEffort,
  isRunSessionType,
  coachingSessionType,
  laterLongRunsOf,
  loadResidualWeekScope,
  HEAVIER_WEEK_COACH_LINE,
  parseLocalDate,
} from '@/lib/engine/client'
import { isEasedForRecovery } from '@/lib/ui/easedMark'
import { readingLine, runLine, strengthLine, overrideLabel, EASE_LABEL, type ReadingDetail, type ReadingFlags } from '@/lib/ui/recoveryCardCopy'
import { strengthEaseEligible } from '@/lib/strength-bridge/recoveryEases'
import AIMark from '@/components/shared/AIMark'
import Button from '@/components/ui/Button'
import CoachByline from '@/components/shared/CoachByline'
import CoachNoteBlock from '@/components/shared/CoachNoteBlock'
import ConnectRunsBanner from '@/components/dashboard/ConnectRunsBanner'
import ManualRunModal from '@/components/dashboard/ManualRunModal'
import NextGoalCard from '@/components/training/NextGoalCard'
import PendingAdjustmentBanner from '@/components/shared/PendingAdjustmentBanner'
import { PLAN_CHANGE_SAVE_FAILED, confirmFailedCopy } from '@/lib/ui/planChangeCopy'
import PostRaceReshapeCard from '@/components/training/PostRaceReshapeCard'
import PreRunBandCard, { type PreRunCohort } from '@/components/shared/PreRunBandCard'
import HrPendingStatusRow from '@/components/shared/HrPendingStatusRow'
import SessionCard from '@/components/shared/SessionCard'
import TodayRunCard from '@/components/shared/TodayRunCard'
import { runCardShape, runCardTime, runWalkLine } from '@/lib/ui/todayRunCard'
import SessionPopupInner from '@/components/dashboard/SessionPopupInner'
import TrendCard from '@/components/shared/TrendCard'
import ZoneBar from '@/components/shared/ZoneBar'
import type { NextGoalOption } from '@/lib/analysis/goalSequencing'
import type { Plan, Session, Week } from '@/types/plan'
import type { PostRunData, SessionEntry } from '@/components/dashboard/dashboardHelpers'
import type { ReshapeProposal } from '@/components/training/RaceResultSheet'
import type { Zone } from '@/components/shared/ZoneBar'
import { BRAND } from '@/lib/brand'
import { DOW_FULL, DOW_LETTER, DOW_ORDER, computeSessionDate, displayZonesForSession, fmtDurationMins, getSessionHRDisplay } from '@/components/dashboard/dashboardHelpers'
import { MICRO_LABELS } from '@/components/shared/microLabels'
import type { HandoverCopy } from '@/lib/ui/handoverCopy'
import { NotificationBell } from '@/components/shared/NotificationBell'
import { Wordmark } from '@/components/ui/Wordmark'
import { authedFetch } from '@/lib/supabase/authedFetch'
import { classifyHrPending } from '@/lib/analysis/hrPending'
import { convertDistanceString, convertPaceString, formatDate, formatDistance, formatDuration, formatRaceCountdown, resolveSessionMetric } from '@/lib/format'
import { EXTRA_RUN_TITLE, extraRunLine, extraRunsLead, extraRunsOn, offPlanLogDate, sameRunLine, withSavedAnswers, type ExtraRun, type LogRow, type SavedSameRun } from '@/lib/ui/extraRuns'
import { linkedRun, unlinkedRunKicker, unlinkedRunWhen, UNLINKED_RUN_EDGE } from '@/lib/ui/doneActuals'
import { DAY_CLOSE_LINE, DID_NOT_DO, DID_NOT_RUN, DONE_HERO_WORD, doneEffortLine, doneHeroLead, doneKicker, doneRunFacts, doneTitle, nextUp, PAST_HERO, pastDayName, SKIPPED_HERO, skippedHeroThen, type UpcomingEntry } from '@/lib/ui/doneDay'
import { DISTANCE_REPORTED_LABEL } from '@/components/shared/AddDistanceRow'
import DoneSessionCard, { type DoneStat } from '@/components/shared/DoneSessionCard'
import EasedMark from '@/components/shared/EasedMark'
import { sessionParts, trainingParts } from '@/lib/strength-bridge/sessionParts'
import { longRunFinishLine } from '@/lib/ui/longRunFinish'
import RPEScale from '@/components/shared/RPEScale'
import { InlineError } from '@/components/shared/InlineError'
import { DAY_LABELS } from '@/components/dashboard/MissedSessionSheet'
import { createClient } from '@/lib/supabase/client'
import { saveSessionEffort } from '@/lib/supabase/sessionEffort'
import { runStatParts } from '@/lib/ui/doneActuals'
import { runnerAuthoredTitle } from '@/lib/health/activityTitle'
import { getSessionColor, getSessionLabel } from '@/lib/session-types'
import { defaultSelectedKey, selectionResetKey } from '@/lib/ui/todaySelection'
import { matchContext, ownDayRun, resolveAutoMatch } from '@/lib/analysis/sessionAutoMatch'
import { useCallback, useEffect, useMemo, useState } from 'react'
import type { StrengthSession } from '@/packages/strength'
import { STRENGTH_AFTER_RUN_LINE, STRENGTH_HERO_ADVERB, sessionShapeLine, strengthSessionTitle, STRENGTH_REST_INVITE, isoLocalDate } from '@/lib/strength-bridge/display'
import { showsStrengthInvite } from '@/lib/strength-bridge/restInvite'
import { Glyph } from '@/components/shared/RowIcon'
import ActionRow from '@/components/shared/ActionRow'

export interface TodayStrength {
  sessionsByDate: Record<string, StrengthSession>
  completions: Record<string, 'done' | 'skipped'>
  onOpen: (s: StrengthSession) => void
  onSetStatus: (date: string, status: 'done' | 'skipped' | null) => Promise<boolean>
  /** STRENGTH-RECOVERY-01 — answers by date; a date with an answer is never offered again. */
  recoveryEases?: Record<string, 'eased' | 'declined'>
  onRecoveryAnswer?: (date: string, answer: 'eased' | 'declined') => Promise<boolean>
}
import { weightOf, zoneDiscipline } from '@/lib/analysis/weeklyZoneAggregate'

/** TODAY-DONE-STATE-01 — opens and closes a block above the week strip. The strip is what the runner is tapping, so it
 *  glides to its new place instead of jumping from under the finger. Closed content is out of reach, not only out of sight. */
function Reveal({ shown, name, children }: { shown: boolean; name: string; children: React.ReactNode }) {
  return (
    <div data-reveal={name} data-shown={shown} aria-hidden={!shown} style={{
      display: 'grid', gridTemplateRows: shown ? '1fr' : '0fr', visibility: shown ? 'visible' : 'hidden',
      transition: 'grid-template-rows 0.22s ease-out, visibility 0.22s',
    }}>
      <div style={{ overflow: 'hidden', minHeight: 0 }}>{children}</div>
    </div>
  )
}

// AdjustmentBanner — now wraps PendingAdjustmentBanner with API call logic.
// State management lives here (and in DashboardClient), UI delegated to the shared component.
function AdjustmentBanner({ adjustment, onConfirmed, onReverted, preferredUnits = 'km' }: {
  adjustment: any
  onConfirmed?: (plan: any) => void
  onReverted?:  (plan: any) => void
  preferredUnits?: 'km' | 'mi'
}) {
  const [loading, setLoading] = useState(false)
  const [dismissed, setDismissed] = useState(false)
  // PLAN-CHANGE-FAIL-VISIBLE-01 — said nothing on failure; now says so, cleared on retry.
  const [saveError, setSaveError] = useState<string | null>(null)

  if (dismissed) return null

  async function confirm() {
    setLoading(true); setSaveError(null)
    try {
      const res  = await authedFetch('/api/confirm-adjustment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ adjustment_id: adjustment.id }),
      })
      const data = await res.json()
      if (data.reason === 'closed') { onReverted?.(null); setDismissed(true); return }   // the offer is gone: so is its card
      if (!res.ok) { setSaveError(confirmFailedCopy(data.reason)); return }
      onConfirmed?.(data.plan)
    } catch { setSaveError(PLAN_CHANGE_SAVE_FAILED) } finally { setLoading(false) }
  }

  async function revert() {
    setLoading(true); setSaveError(null)
    try {
      const res  = await authedFetch('/api/revert-adjustment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ adjustment_id: adjustment.id }),
      })
      const data = await res.json()
      if (!res.ok && data.reason !== 'closed') throw new Error(data.error)
      onReverted?.(data.plan ?? null)
      setDismissed(true)
    } catch { setSaveError(PLAN_CHANGE_SAVE_FAILED) } finally { setLoading(false) }
  }

  // RESHAPE-FIX-WAVE2A — pass the structural diff to the banner so the
  // per-day before/after strip renders under the prose. Defends against
  // the 2026-06-26 incident pattern: AI summary said one thing, diff
  // showed another; the user could only see the prose.
  return (
    <div style={{ margin: '0 0 12px' }}>
      <PendingAdjustmentBanner
        onConfirm={confirm}
        onRevert={revert}
        loading={loading}
        error={saveError}
        sessionsBefore={adjustment.sessions_before ?? undefined}
        sessionsAfter={adjustment.sessions_after ?? undefined}
        laterLongRuns={laterLongRunsOf(adjustment.trigger_detail)}
        units={preferredUnits}
      >
        {adjustment.summary}
      </PendingAdjustmentBanner>
    </div>
  )
}

// A1 (Design Board, sitting three) — Today is ONE DAY; Plan owns weeks.
//
// This strip used to carry `‹ Week 4 of 12 ›` with working arrows, and the
// whole Today screen answered a horizontal swipe by changing week. So the two
// screens both navigated the plan, and `screen-architecture.md § Today` had
// already said they should not: "session history beyond today" and "weekly
// summaries or trends" are both listed under *does not belong here*.
//
// ⚠️ THIS IS A RESTORATION, NOT A NEW RULE. The doc was right and the code had
// drifted from it — which is why `weekIndex` / `onWeekChange` are gone from the
// props rather than defaulted: a prop nobody passes is how the drift comes back.
//
// The seven day cells stay. They are this week's shape, which is context for
// today's session, not navigation away from it.
function DateStrip({ sessions, completions, selectedKey, onSelect, strengthDots = {} }: {
  sessions: SessionEntry[]
  completions: Record<string, any>
  selectedKey: string | null
  onSelect: (key: string) => void
  /** STRENGTH-APP-01 (B) — strength sessions by calendar day key. The dot stays the RUN's;
   *  only a day with no run shows the strength dot. Never a second dot. */
  strengthDots?: Record<string, 'planned' | 'done' | 'skipped'>
}) {
  const sessionMap = Object.fromEntries(sessions.map(s => [s.displayKey, s]))
  /**
   * DAYDOT-TEALKEY-01 — the dot's STATE and its COLOUR are separate answers.
   *
   * 🔴 This returned a colour only, and the dot sized itself with
   * `dotColor === 'var(--teal)' ? '6px' : '4px'` — a string comparison against
   * `--teal`, a token `CLAUDE.md` lists as BANNED (retired in favour of `--moss`) and which survives only as a legacy alias in `globals.css`. So
   * the ONE redundant channel completion had was keyed on a retired token
   * name: the moment anyone did the obvious tidy-up and returned
   * `'var(--moss)'`, the dot would silently stop growing and completion would
   * be carried by colour alone. That is D-17 — never branch on a display
   * string another layer is allowed to rewrite — reappearing in the palette.
   *
   * The wider problem (session type, completion, skip and move all sharing one
   * colour channel) is `DESIGN-DAYDOT-CHANNEL-01`, Design Board § 6q, wave 3.
   * This fixes only the booby trap.
   */
  function getDot(key: string): { colour: string; complete: boolean; skipped: boolean } | null {
    const s = sessionMap[key]
    if (!s || s.type === 'rest') {
      const st = strengthDots[key]
      return st ? { colour: getSessionColor({ type: 'strength' }), complete: st === 'done', skipped: st === 'skipped' } : null
    }
    const comp = completions[s.key] // use originalDay for completion lookup
    // DESIGN-DAYDOT-CHANNEL-01 — THE HUE IS THE SESSION'S TYPE, ALWAYS.
    // It used to be overwritten: complete returned --teal and skipped returned
    // --text-muted, so a completed interval and a completed easy run were one
    // dot and the type was destroyed by finishing the run. State now rides on
    // the SHAPE (filled = done, ring = not yet) and on opacity (skipped),
    // which is the fill-vs-ring candidate the filing proposed and the one
    // encoding that survives at 4px, where neither a glyph nor a label fits.
    return {
      colour: getSessionColor(s),
      complete: comp?.status === 'complete',
      skipped: comp?.status === 'skipped',
    }
  }

  return (
    <div style={{ borderBottom: '0.5px solid var(--border-col)', background: 'var(--bg)', padding: '6px 0 10px' }}>
      {/* Day cells */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', padding: '0 8px', gap: '2px' }}>
        {DOW_ORDER.map(key => {
          const s = sessionMap[key]
          const isSelected = key === selectedKey
          const isToday = s?.today ?? false
          const dot = getDot(key)
          const dateNum = s ? s.rawDate.getDate().toString() : ''

          return (
            <Button variant="ghost" 
              key={key}
              onClick={() => onSelect(key)} style={{ flexDirection: 'column', gap: '3px', padding: '4px 2px', background: 'none', borderRadius: '12px' }}>
              {/* Day letter */}
              <span style={{ ...MICRO_LABELS.eyebrow, fontFamily: 'var(--font-ui)',
                color: isSelected ? 'var(--moss-strong)' : isToday ? 'var(--moss-strong)' : 'var(--text-secondary)' }}>
                {DOW_LETTER[key]}
              </span>

              {/* Date circle */}
              <div style={{
                width: '28px', height: '28px', borderRadius: '50%',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                background: isSelected ? 'var(--moss-strong)' : isToday && !isSelected ? 'var(--accent-soft)' : 'transparent',
                border: isToday && !isSelected ? '1px solid var(--accent-mid)' : 'none',
                transition: 'background 0.15s',
              }}>
                <span style={{
                  fontFamily: 'var(--font-ui)', fontSize: '14px',
                  color: isSelected ? 'var(--card)' : isToday ? 'var(--moss-strong)' : dateNum ? 'var(--text-muted)' : 'var(--text-primary)',
                  fontWeight: isToday || isSelected ? 600 : 400,
                }}>
                  {dateNum}
                </span>
              </div>

              {/* Session dot. The size reads the STATE, never the colour
                  (DAYDOT-TEALKEY-01), and now so does the FILL
                  (DESIGN-DAYDOT-CHANNEL-01): a done session is a solid dot in
                  its own type colour, an outstanding one is a ring in the same
                  colour, and a skipped one is that ring at half strength. Hue
                  is the type and only the type. Drawn at a constant 8px box so
                  the ring and the fill occupy the same space and the strip
                  does not reflow as runs are logged — the old 4px/6px swap
                  moved every dot on the row. */}
              <div style={{
                width: '8px', height: '8px', borderRadius: '50%',
                boxSizing: 'border-box',
                background: dot?.complete ? dot.colour : 'transparent',
                border: dot && !dot.complete ? `1.5px solid ${dot.colour}` : 'none',
                opacity: dot?.skipped ? 0.45 : 1,
                transition: 'background 0.15s, opacity 0.15s',
              }} />
            </Button>
          )
        })}
      </div>
    </div>
  )
}

// ReadinessSteadyChip — the calm/positive half of the SLT TD-READY spec
// (fresh/steady/cooked). When the readiness route returns `all_clear` or
// `no_trigger` with a baseline, render a small chip above the session card
// so the runner sees Kit IS watching, not just hears from him when something
// goes wrong. Tap once to expand the underlying numbers (RHR / HRV / sleep
// vs baseline). Rule-derived — no AIMark per Pattern 16 provenance.
//
// CoachingPrinciples §59. Gated upstream — only the cooked path writes a
// pending row; this chip surfaces the "we ran the check and it's fine" state
// the route already computes but never previously reached the UI.
function ReadinessSteadyChip({ detail }: {
  detail: {
    rhrBaseline?: number; rhrToday?: number
    hrvBaseline?: number; hrvToday?: number; hrvSd?: number
    sleepHours?: number
    samplesUsed?: number
  }
}) {
  const [expanded, setExpanded] = useState(false)

  // Compose individual signal lines only when the underlying numbers exist.
  // Some users will have RHR and sleep but not HRV (depends on watch).
  const lines: string[] = []
  if (detail.rhrToday != null && detail.rhrBaseline != null) {
    lines.push(`RHR ${detail.rhrToday} bpm (baseline ${Math.round(detail.rhrBaseline)})`)
  }
  if (detail.hrvToday != null && detail.hrvBaseline != null) {
    lines.push(`HRV ${detail.hrvToday} ms (baseline ${Math.round(detail.hrvBaseline)})`)
  }
  if (detail.sleepHours != null) {
    lines.push(`Sleep ${detail.sleepHours.toFixed(1)}h`)
  }
  if (lines.length === 0) return null

  return (
    <Button variant="secondary" fullWidth 
      onClick={() => setExpanded(v => !v)} style={{ marginBottom: 'var(--space-2)', position:     'relative' }}>
      {/* 3px moss left rail — same coaching-surface rule as elsewhere */}
      <div style={{
        position:     'absolute',
        left:         '8px',
        top:          '10px',
        bottom:       '10px',
        width:        '3px',
        background:   'var(--moss)',
        borderRadius: '2px',
      }} />
      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', justifyContent: 'space-between' }}>
        <span style={{
          fontFamily: 'var(--font-ui)', color: 'var(--moss-strong)', ...MICRO_LABELS.eyebrow,
        }}>
          Readiness · steady
        </span>
        <span style={{ fontFamily: 'var(--font-ui)', fontSize: '12px', color: 'var(--mute)' }}>
          {expanded ? '▴' : '▾'}
        </span>
      </div>
      {expanded && (
        <div style={{
          marginTop: 'var(--space-2)',
          fontFamily: 'var(--font-ui)', fontSize: '12px', color: 'var(--ink-2)',
          lineHeight: 1.55,
          fontVariantNumeric: 'tabular-nums',
        }}>
          {lines.join(' · ')}
        </div>
      )}
    </Button>
  )
}

function RestDayCard({ session, nextSession, weekPhase, weekType, fitnessLevel, firstName, onLogRun, onStrengthInvite, ran }: {
  session: SessionEntry | null
  /** REST-DAY-RUN-UNSEEN-01 — the day's run cards, in place of the rest message. */
  ran?: React.ReactNode
  nextSession: SessionEntry | null
  weekPhase?: string
  weekType?: string
  fitnessLevel?: string
  firstName?: string
  /**
   * 🔴 LOG-OFFPLAN-02 — a rest day had NO log control of any kind.
   *
   * `showSessionHero = isRunDay || isStrengthDay`, so on a rest day the whole
   * session block — including its log buttons — never rendered. On a 3-day plan
   * that is **4 of 7 days with no way to record a run.**
   *
   * ⚠️ IT IS `secondary`, NOT `primary`, AND THAT IS THE RULING NOT A TASTE.
   * This card's job is to say "do nothing, it helps" (§ rest copy, and the
   * brand's own voice example). A moss CTA here would argue with the sentence
   * above it. `ui-patterns.md:3699` gives it a surface because it is a real
   * action on this screen; `:456` keeps a de-emphasised action off moss.
   */
  onLogRun?: () => void
  /** STRENGTH-ENTRY-01 — the one strength line, for a runner without strength, on the week's
   *  first rest day only. Absent otherwise. */
  onStrengthInvite?: () => void
}) {
  const isRestOrEmpty = !session || session.type === 'rest'
  const copy = getRestCopy(weekType, weekPhase, isRestOrEmpty ? undefined : session?.type, fitnessLevel, firstName)

  return (
    <div style={{ margin: '12px 12px 0' }}>
      {ran ?? (
      <div style={{
        background: 'var(--card-bg)', borderRadius: '16px',
        border: '0.5px solid var(--border-col)', padding: '20px 18px', marginBottom: 'var(--space-3)',
      }}>
        <div style={{ ...MICRO_LABELS.eyebrow, fontFamily: 'var(--font-ui)', color: 'var(--text-muted)', marginBottom: 'var(--space-3)' }}>
          {copy.label}
        </div>
        <div style={{ fontSize: '22px', fontWeight: 500, color: 'var(--text-primary)', lineHeight: 1.25, marginBottom: 'var(--space-2)', letterSpacing: '-0.3px' }}>
          {copy.headline}
        </div>
        <div style={{ fontFamily: 'var(--font-ui)', fontSize: '12px', color: 'var(--text-muted)', lineHeight: 1.6 }}>
          {copy.body}
        </div>
      </div>
      )}

      {nextSession && (
        <div style={{
          background: 'var(--card-bg)', borderRadius: '12px',
          border: '0.5px solid var(--border-col)', padding: '14px 16px',
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        }}>
          <div>
            <div style={{ ...MICRO_LABELS.eyebrow, fontFamily: 'var(--font-ui)', color: 'var(--text-muted)', marginBottom: '4px' }}>
              Next run · {nextSession.day} {nextSession.date}
            </div>
            <div style={{ fontSize: '15px', color: 'var(--text-muted)', fontWeight: 600 }}>{nextSession.title}</div>
            {nextSession.detail && (
              <div style={{ fontFamily: 'var(--font-ui)', fontSize: '12px', color: 'var(--text-muted)', marginTop: '2px' }}>{nextSession.detail}</div>
            )}
          </div>
          <div style={{ width: '7px', height: '7px', borderRadius: '50%', background: getSessionColor(nextSession), flexShrink: 0, marginLeft: 'var(--space-3)' }} />
        </div>
      )}

      {/* STRENGTH-ENTRY-01 — quiet, under the rest copy and never above it: the card's job
          is still "do nothing", and this only says what a day like this can hold. */}
      {onStrengthInvite && (
        <div style={{ background: 'var(--card-bg)', borderRadius: '12px', border: '0.5px solid var(--border-col)', marginTop: 'var(--space-3)', overflow: 'hidden' }}>
          <ActionRow icon={<span style={{ color: 'var(--mute)', display: 'flex' }}><Glyph name="dumbbell" /></span>}
            title={STRENGTH_REST_INVITE.title} subtitle={STRENGTH_REST_INVITE.sub} onClick={onStrengthInvite} />
        </div>
      )}

      {/* LOG-OFFPLAN-02. "a run", never "this run" — there is no session to
          point at, and that one word is the whole distinction. */}
      {onLogRun && (
        <Button variant="secondary" fullWidth
          onClick={onLogRun} style={{ marginTop: 'var(--space-3)' }}>
          {ran ? 'Log another run' : 'Log a run'}
        </Button>
      )}
    </div>
  )
}

// TD-READY hero — readiness-led pre-session permission.
//
// When recovery signals (RHR / HRV / sleep) say today is cooked, the plan
// proposes an eased prescription. Default action: "Ease the session" — the
// app gives permission to back off. Override: "Run it anyway →" — never a
// coercive gate; the runner stays in charge. Rule-derived (no AIMark).
//
// Replaces the generic AdjustmentBanner for trigger_type === 'readiness_signal'
// so the call-to-action reads as permission, not as system-prompts-please-confirm.
// Other adjustment types (load_spike, fatigue, etc.) keep using AdjustmentBanner.
//
// CoachingPrinciples §59. PAID gated upstream — the readiness signal route
// returns null for free users, so no pending row is ever written.
function TdReadyHero({ adjustment, detail: reading, signals = null, strengthSession = null, strengthDate = null, onStrengthAnswer, units = 'km', onConfirmed, onReverted }: {
  /** The pending readiness ease for today's run, or null on a day only strength can ease. */
  adjustment: any | null
  /** The reading behind it (`/api/pre-session-readiness` detail) for line A. */
  detail?: ReadingDetail | null
  /** Which signals fired, when there is no run row to read them from (a strength-only day). */
  signals?: ReadingFlags | null
  /** STRENGTH-RECOVERY-01 — today's strength session when it is offered too (one card, one answer). */
  strengthSession?: StrengthSession | null
  strengthDate?: string | null
  onStrengthAnswer?: (date: string, answer: 'eased' | 'declined') => Promise<boolean>
  units?: 'km' | 'mi'
  onConfirmed?: (plan: any) => void
  onReverted?:  (plan: any) => void
}) {
  const [loading, setLoading] = useState(false)
  // PLAN-CHANGE-FAIL-VISIBLE-01 — said nothing on failure; now says so, cleared on retry.
  const [saveError, setSaveError] = useState<string | null>(null)
  const flags = adjustment?.trigger_detail ?? {}
  const reasonFlags = { isLowHRV: !!flags.isLowHRV, isElevatedRHR: !!flags.isElevatedRHR, isShortSleep: !!flags.isShortSleep, isPoorSleepQuality: !!flags.isPoorSleepQuality }
  // On a strength-only day there is no run row: the flags come from the route's `signals`.
  const reasons: ReadingFlags = adjustment ? reasonFlags : (signals ?? {})

  // Compose the reason chips from the boolean signals the engine recorded.
  const reasonChips: string[] = []
  if (reasons.isElevatedRHR) reasonChips.push('RHR up')
  if (reasons.isLowHRV)      reasonChips.push('HRV down')
  if (reasons.isShortSleep)  reasonChips.push('Short sleep')

  // Design Board 2026-10-18 — the reading first, then each session that changes, then one answer.
  const lineA = readingLine(reading, reasons)
  const lineB = runLine(adjustment, units)
  const lineC = strengthSession ? strengthLine(strengthSession) : null

  async function answer(kind: 'ease' | 'keep') {
    setLoading(true); setSaveError(null)
    try {
      if (adjustment) {
        const res  = await authedFetch(kind === 'ease' ? '/api/confirm-adjustment' : '/api/revert-adjustment', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ adjustment_id: adjustment.id }),
        })
        const data = await res.json()
        if (!res.ok) throw new Error(data.error)
        ;(kind === 'ease' ? onConfirmed : onReverted)?.(data.plan)
      }
      // The run's answer covers the lift (Coaching Board re-sitting). If this save fails the run is
      // already answered, so the card comes back strength-only and can be retried: never a silent half.
      if (strengthSession && strengthDate && onStrengthAnswer) {
        const ok = await onStrengthAnswer(strengthDate, kind === 'ease' ? 'eased' : 'declined')
        if (!ok) throw new Error('strength')
      }
    } catch { setSaveError(PLAN_CHANGE_SAVE_FAILED) } finally { setLoading(false) }
  }

  return (
    <div data-recovery-card style={{
      background:   'var(--card)',
      borderRadius: 'var(--radius-lg)',
      border:       '1px solid var(--line)',
      padding:      '18px 20px 16px 22px',
      position:     'relative',
      marginBottom: 'var(--space-4)',
    }}>
      {/* 3px warn left rail — coaching-warning rail, NOT moss CTA rail.
          Same colour rule as the discipline ledger: rule-derived caution
          uses --warn, never --danger (no red in training UI per INV-DS-005). */}
      <div style={{
        position:     'absolute',
        left:         '8px',
        top:          '14px',
        bottom:       '14px',
        width:        '3px',
        background:   'var(--warn)',
        borderRadius: '2px',
      }} />

      {/* Eyebrow + reason chips */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', marginBottom: 'var(--space-2)', flexWrap: 'wrap' }}>
        <span style={{ ...MICRO_LABELS.eyebrow, fontFamily: 'var(--font-ui)',
          color: 'var(--warn-strong)' }}>
          Readiness · easing today
        </span>
        {reasonChips.length > 0 && (
          <>
            <span style={{ fontFamily: 'var(--font-ui)', fontSize: '12px', color: 'var(--mute)', opacity: 0.5 }}>·</span>
            <span style={{ fontFamily: 'var(--font-ui)', fontSize: '12px', color: 'var(--mute)' }}>
              {reasonChips.join(' · ')}
            </span>
          </>
        )}
      </div>

      {/* A — the reading, against the runner's own normal (READINESS-SURFACE-01 item 2). */}
      {lineA && (
        <p style={{ fontFamily: 'var(--font-ui)', fontSize: '20px', fontWeight: 600, color: 'var(--ink)', lineHeight: 1.3, margin: '0 0 var(--space-2)', fontVariantNumeric: 'tabular-nums' }}>
          {lineA}
        </p>
      )}
      {/* B / C — one line per session that changes, in the card's body register. */}
      {[lineB, lineC].filter(Boolean).map(line => (
        <p key={line!} style={{ fontFamily: 'var(--font-ui)', fontSize: '15px', fontWeight: 400, color: 'var(--ink)', lineHeight: 1.55, margin: '0 0 var(--space-2)' }}>
          {line}
        </p>
      ))}

      {/* Two EQUAL answers (Design Board 2026-10-18). The override used to be a small ghost link beside
          a full-width primary, against "equally visible". Ruled half-width each; at 375pt "Ease the
          session" wrapped to two lines, so they stack full-width instead: same size, same tap target. */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)', marginTop: 'var(--space-3)' }}>
        <Button variant="primary" fullWidth onClick={() => answer('ease')} disabled={loading}>
          {EASE_LABEL}
        </Button>
        <Button variant="secondary" fullWidth onClick={() => answer('keep')} disabled={loading}>
          {overrideLabel(!!adjustment)}
        </Button>
      </div>
      {/* PLAN-CHANGE-FAIL-VISIBLE-01 — same error line as PendingAdjustmentBanner. */}
      {saveError && (
        <InlineError style={{ marginTop: 'var(--space-3)' }}>{saveError}</InlineError>
      )}
    </div>
  )
}

/** Parse legacy free-text detail field into structured distance/duration */
function parseSessionDetail(detail: string | null): { distance?: number; duration?: string } {
  if (!detail) return {}
  const s = detail.trim()
  const hm = s.match(/^(\d+)h(\d{2})\b/)
  if (hm) return { duration: `${hm[1]}h${hm[2]}` }
  const h = s.match(/^(\d+)h\b/)
  if (h) return { duration: `${h[1]}h` }
  const min = s.match(/^(\d+(?:\.\d+)?)\s*min\b/i)
  if (min) {
    const d = formatDuration(parseFloat(min[1]))
    if (d) return { duration: d }
  }
  const km = s.match(/^(\d+(?:\.\d+)?)\s*km\b/i)
  if (km) return { distance: parseFloat(km[1]) }
  return {}
}

function getRestCopy(weekType?: string, weekPhase?: string, sessionType?: string, fitnessLevel?: string, firstName?: string): { label: string; headline: string; body: string } {
  const name = firstName ? `, ${firstName}` : ''

  // Non-running session types
  if (sessionType === 'strength') return { label: 'Strength today', headline: 'No running today.', body: "Legs get a pass. The gym work matters. Don't skip it thinking you're saving energy for the run." }
  if (sessionType === 'cross') return { label: 'Cross-train today', headline: 'No running today.', body: 'Keep the effort aerobic. This counts. Your legs will thank you on the long run.' }

  // Special week types take priority
  if (weekType === 'race' || weekType === 'race_event') {
    return { label: 'Race week', headline: "It's race week.", body: "Your legs need to forget how tired they were. One more run fixes nothing. Leave it." }
  }
  if (weekType === 'deload' || weekType === 'deload_done') {
    return { label: 'Deload week', headline: "Deload week.", body: "You've been piling on the load. This is the week your body catches up. Don't ruin it with extra miles." }
  }

  // Phase-based rest copy — varied by fitness level
  const isBeginner    = fitnessLevel === 'beginner'
  const isExperienced = fitnessLevel === 'experienced'

  switch (weekPhase) {
    case 'taper':
      return {
        label: 'No run today',
        headline: 'Step away from the trainers.',
        body: isBeginner
          ? `You've earned this${name}. The fitness is there; rest is how it stays.`
          : isExperienced
          ? "Fitness is locked. Any run now is a liability. Leave it."
          : "You've done the work. The fitness is locked in. Resting now is the last thing on the plan.",
      }
    case 'peak':
      return {
        label: 'No run today',
        headline: "You're sharp enough.",
        body: isBeginner
          ? `Rest is part of the plan${name}. Your body is catching up to the training load.`
          : isExperienced
          ? "Peak sharpness requires restraint. One more run won't help. One bad recovery will."
          : "One more run won't make you fitter. This rest keeps you there. Trust it.",
      }
    case 'build':
      return {
        label: 'No run today',
        headline: 'The work is done.',
        body: isBeginner
          ? `Your body is adapting${name}. Rest is where the fitness actually gets built.`
          : isExperienced
          ? "The hard sessions are compressing your system. Recovery is the other half of the adaptation equation."
          : "The hard sessions are taxing your system. This is where adaptation happens. Sit down.",
      }
    case 'base':
    default:
      return {
        label: 'No run today',
        headline: 'Rest is the work.',
        body: isBeginner
          ? `This is how it works${name}. Run, rest, adapt, in that order. The rest day is non-negotiable.`
          : isExperienced
          ? "Aerobic base is built in the margins: the sleep, the rest, the boring discipline of doing nothing."
          : "Aerobic fitness isn't built during the run. It's built in the recovery that follows. This day matters.",
      }
  }
}

/** What the day came to: "6km, done.", "Skipped. Move on.", and a rest day's run. */
function DoneHero({ greeting, lead, then }: { greeting: string; lead: React.ReactNode; then: string }) {
  return (
    <div data-done-hero>
      <div style={{ fontFamily: 'var(--font-ui)', fontSize: '15px', fontWeight: 600, color: 'var(--mute)', marginBottom: '4px', lineHeight: 1 }}>
        {greeting}
      </div>
      <div style={{ fontFamily: 'var(--font-ui)', fontSize: '56px', fontWeight: 800, letterSpacing: '-2.5px', lineHeight: 1, marginBottom: 'var(--space-4)', fontVariantNumeric: 'tabular-nums' }}>
        <span style={{ color: 'var(--ink)' }}>{lead}</span>
        <br />
        <span style={{ color: 'var(--moss)' }}>{then}</span>
      </div>
    </div>
  )
}

/** REST-DAY-RUN-UNSEEN-01 (Design Board 2026-12-26) — the runs on a day the plan gave none, one card each. */
function ExtraRunCards({ runs, day, now, pending, onAnswer }: {
  runs: ExtraRun[]
  day: Date
  now: Date
  pending: { key: string; state: 'saving' | 'failed' } | null
  onAnswer: (run: ExtraRun, same: boolean) => void
}) {
  const when = day.toDateString() === now.toDateString() ? 'Today' : formatDate(day, 'weekday-name')
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)', marginBottom: 'var(--space-3)' }}>
      {runs.map(r => {
        const [pace, paceUnit] = r.pace?.split('/') ?? []
        const saving = pending?.key === r.key && pending.state === 'saving'
        return (
          <DoneSessionCard key={r.key} extra
            kicker={[when, r.at].filter(Boolean).join(' · ')}
            title={EXTRA_RUN_TITLE}
            colour="var(--mute)"
            value={r.distance}
            note={r.typed ? DISTANCE_REPORTED_LABEL : null}
            sub={extraRunLine(r)}
            stats={[
              ...(r.time ? [{ label: 'Time', value: r.time }] : []),
              ...(pace ? [{ label: 'Pace', value: pace, unit: `/${paceUnit}` }] : []),
              ...(r.avgHr ? [{ label: 'Avg HR', value: String(r.avgHr), unit: ' bpm' }] : []),
            ]}
          >
            {r.ask && (
              <div data-same-run style={{ marginTop: 'var(--space-3)', paddingTop: 'var(--space-3)', borderTop: '1px solid var(--line)', fontSize: '14px', lineHeight: 1.45 }}>
                <div style={{ fontWeight: 600, color: 'var(--ink)' }}>{sameRunLine(r)}</div>
                <div style={{ color: 'var(--ink-2)' }}>Same run?</div>
                <div style={{ display: 'flex', gap: 'var(--space-2)', marginTop: 'var(--space-3)' }}>
                  <div style={{ flex: 1 }}><Button variant="secondary" fullWidth disabled={saving} onClick={() => onAnswer(r, true)}>Same run</Button></div>
                  <div style={{ flex: 1 }}><Button variant="secondary" fullWidth disabled={saving} onClick={() => onAnswer(r, false)}>Two runs</Button></div>
                </div>
                {pending?.key === r.key && pending.state === 'failed' && <InlineError style={{ marginTop: 'var(--space-2)' }}>Didn&apos;t save. Tap it again.</InlineError>}
              </div>
            )}
          </DoneSessionCard>
        )
      })}
    </div>
  )
}

/** The hero's greeting line: one owner for every hero variant (was three inline copies). */
function heroGreeting(firstName?: string | null): string {
  const h = new Date().getHours()
  const greeting = h >= 5 && h < 12 ? 'Good morning' : h >= 12 && h < 17 ? 'Good afternoon' : h >= 17 && h < 22 ? 'Good evening' : 'Evening'
  return firstName ? `${greeting}, ${firstName}` : greeting
}

export default function TodayScreen({ plan, weekIndex, stagedTotalWeeks, daysToRace, raceName, preferredMetric, sessionMetricOverrides, stravaRuns, activityRows = null, allOverrides, overridesReady, onOpenSession, allCompletions, preferredUnits, zone2Ceiling, onManualSaved, onDidNotRun, evidenceUnread = false, skipNotSaved = null, restingHR, maxHR, aerobicPace, stravaLoading, firstName, pendingAdjustment, readinessData, onAdjustmentConfirmed, onAdjustmentReverted, trialDaysLeft, onUpgrade, hasPaidAccess, dailyCoachNote, coachNoteSettled, runAnalysisMap, runAnalysisReady, onOpenCoach, onOpenPostRun, unreadNotifications = 0, onOpenNotifications, showRacePrompt, pendingReshape, nextGoalData, onPickNextGoal, onDismissNextGoal, showMaintCard, onDismissMaintCard, showMaintTransition, handover, onBuildRacePlan, onDismissHandover, handoverBusy, handoverError = null, handoverAckLabel = null, onHandoverAcknowledge, maintReengagement, maintThemeLine, onSeeMaintPlan, onAckMaintTransition, onLogRaceResult, onReshapeAccepted, onReshapeDismissed, recalTile, attributionRow, strength = null, onStrengthInvite, checkpointLine = null, checkpointConsent = null, onCheckpointOption }: {
  recalTile?: React.ReactNode
  /** OPS-ATTRIB-01 — passed as a NODE, the same shape as `recalTile`, so Today
   *  does not need a Supabase client or the answered-state. Design Board
   *  2026-09-28: renders LAST, below everything, because it is admin. */
  attributionRow?: React.ReactNode
  plan: Plan
  /** A1 — the week Today RENDERS. Always the current week: there is no longer
   *  a setter, because Today does not navigate weeks (Plan does). */
  weekIndex: number
  daysToRace: number; raceName: string; preferredMetric: 'distance' | 'duration'
  sessionMetricOverrides: Record<string, 'distance' | 'duration'>
  stravaRuns: any[]
  /** REST-DAY-RUN-UNSEEN-01 — the whole activity log, every source; null until read. */
  activityRows?: LogRow[] | null
  /** TODAY-WEEK-OF-TOTAL-01 — a staged plan's race timeline length, from `stagedDisplay` in the dashboard (it imports the engine, so it stays out of this client file). */
  stagedTotalWeeks?: number
  allOverrides: { week_n: number; original_day: string; new_day: string; new_slot?: 'am' | 'pm' | null }[]
  overridesReady: boolean
  onOpenSession?: (s: any) => void
  /** STRENGTH-APP-01 — the runner's strength sessions by local date, when strength is on.
   *  Fetched once in DashboardClient; Today only reads it. */
  strength?: TodayStrength | null
  /** STRENGTH-ENTRY-01 — opens the strength setup. Passed only when strength is available
   *  and not set up; the rest card decides the day. */
  onStrengthInvite?: () => void
  allCompletions: Record<number, Record<string, any>>
  preferredUnits: 'km' | 'mi'
  zone2Ceiling: number | null
  onManualSaved?: () => void
  /** *I didn't run* on a past day: opens the reasons sheet. Nothing is saved until a reason is picked. */
  /** The recorded runs or the log are not in yet, or failed to load: nothing there does not mean nobody ran. A Strava
   *  link that is refused does not count: it stays refused, and Apple Health is the record (ADR-011). */
  evidenceUnread?: boolean
  /** A skip that did not save: said beside that day's button, or on whichever day is showing. */
  skipNotSaved?: { weekN: number; key: string; day: string } | null
  onDidNotRun?: (weekN: number, day: string, session: any) => void
  restingHR?: number | null; maxHR?: number | null; aerobicPace?: string | null
  stravaLoading?: boolean
  firstName?: string
  pendingAdjustment?: any | null
  /** Captured response from /api/pre-session-readiness — drives the steady chip
   *  on Today (fresh/steady half of the SLT TD-READY spec). Cooked path is on
   *  pendingAdjustment, not here. */
  readinessData?: {
    adjustment?: any | null
    reason?: string
    detail?: {
      rhrBaseline?: number; rhrToday?: number
      hrvBaseline?: number; hrvToday?: number; hrvSd?: number
      sleepHours?: number; sleepBaseline?: number
      samplesUsed?: number
    }
    /** STRENGTH-RECOVERY-01 — recovery is off today (the route computed it), whether or not a run row exists. */
    warranted?: boolean
    /** Which signals fired, on a strength-only day (no run row carries them). */
    signals?: { isElevatedRHR?: boolean; isLowHRV?: boolean; isShortSleep?: boolean; isPoorSleepQuality?: boolean }
  } | null
  onAdjustmentConfirmed?: (plan: any) => void
  onAdjustmentReverted?: (plan: any) => void
  trialDaysLeft?: number | null
  onUpgrade?: () => void
  hasPaidAccess?: boolean
  dailyCoachNote?: string | null
  /** NO-RUNNER-TURNED-AWAY-01 (Design Board amendment 4) — set only in the last week of a STAGED base build. It takes
   *  the coach-note slot for EVERY tier: it says how the plan works, which is access, not richness. */
  checkpointLine?: string | null
  /** NO-RUNNER-TURNED-AWAY-01 (Design Board amendments 5, 7, 8) — the checkpoint did not pass, or saw no runs. The
   *  handover card becomes its consent screen: what they ran, why, and only the options the engine will build,
   *  recommended first. Built by `checkpointConsent()`; no meter, ever. */
  checkpointConsent?: CheckpointConsent | null
  onCheckpointOption?: (kind: CheckpointConsent['options'][number]['kind']) => void
  coachNoteSettled?: boolean
  runAnalysisMap?: Record<number, Record<string, any>>
  runAnalysisReady?: boolean
  /** Navigates to the Coach tab — wired to Kit chip on AI-generated notes. */
  onOpenCoach?: () => void
  /** POST-RUN-01: route the retroactive RPE nudge into PostRunScreen. */
  onOpenPostRun?: (data: PostRunData) => void
  /** NOTIF-01: unread count + opener for the bell on the wordmark row. */
  unreadNotifications?: number
  onOpenNotifications?: () => void
  /** AI-DEPTH-08: post-race prompt and reshape card. */
  showRacePrompt?: boolean
  pendingReshape?: ReshapeProposal | null
  nextGoalData?: { achievement: string; options: NextGoalOption[] } | null
  onPickNextGoal?: (opt: NextGoalOption) => void
  onDismissNextGoal?: () => void
  /** MAINT-01 — quiet "Base running" card visible during the maintenance block. */
  showMaintCard?: boolean
  onDismissMaintCard?: () => void
  /** #1 — one-time post-race announcement that the maintenance block is live. */
  showMaintTransition?: boolean
  /** `BASEBUILD-HANDOVER-01` — the base-build block has finished. */
  handover?: HandoverCopy | null
  onBuildRacePlan?: () => void
  onDismissHandover?: () => void
  handoverBusy?: boolean
  /**
   * 🔴 MODIFY-WARN-ACK-01 (2026-10-13) — THE CARD HAD NOWHERE TO PUT ITS OWN OUTCOME.
   *
   * This card lives on Today; the preview and every refusal render under
   * `screen === 'plan'`. So a handover that SUCCEEDED and one that was REFUSED
   * looked identical from here: nothing happened. The refusal text and §44/§52's
   * consent step now render on the card itself, next to the button that caused them.
   */
  handoverError?: string | null
  handoverAckLabel?: string | null
  onHandoverAcknowledge?: () => void
  /** MAINT-07 — runner is in the §75 Phase 3 window (real current week, not the
   *  viewed one: the register follows where they actually are). */
  maintReengagement?: boolean
  /** Rule-engine line for the ongoing maintenance card — the real current week's
   *  `theme`, which is already phase-correct per §75. */
  maintThemeLine?: string
  onSeeMaintPlan?: () => void
  onAckMaintTransition?: () => void
  onLogRaceResult?: () => void
  onReshapeAccepted?: (plan: Plan) => void
  onReshapeDismissed?: () => void
}) {
  const currentWeek = plan.weeks[weekIndex]
  // week_n keyed by canonical week.n, not array position (MAINT-06) — so a
  // standalone maintenance plan keys completions at 26+ not 1. No-op for race plans.
  const weekNum = (currentWeek as any)?.n ?? (weekIndex + 1)
  // Display ordinal (1-indexed array position) — what the user sees ("Week 4"),
  // never the week.n key (which reads "Week 29" on a maintenance plan). ADR-013.
  const weekOrdinal = weekIndex + 1
  // TODAY-WEEK-OF-TOTAL-01 — the same count Plan's arc shows: a staged plan's race block is part of the timeline.
  const totalWeeks = stagedTotalWeeks ?? plan.weeks.length

  // HOOKS-ORDER-02 — the empty-plan guard used to return HERE, above fourteen
  // hooks. `currentWeek` flipping between renders then changed the hook COUNT,
  // which is React error 310 and takes the whole screen down — the same defect
  // that crashed Coach (HOOKS-ORDER-01, TrendCard). The guard now returns below
  // the last hook; every `currentWeek` read between here and there is defensive
  // for that one render, and none of those values reach the DOM.

  // Completions for this week — derived from shared allCompletions prop
  const completions = allCompletions[weekNum] ?? {}
  const [showManualLog, setShowManualLog] = useState(false)
  /** LOG-OFFPLAN-02 — a run the plan did not prescribe. Separate state from
   *  `showManualLog` on purpose: that one logs THE SESSION, this one logs A RUN,
   *  and collapsing them is how the modal would bind an off-plan run to a
   *  prescribed day again. */
  const [showOffPlanLog, setShowOffPlanLog] = useState(false)

  // MAINT-02 — AI weekly debrief for the viewed maintenance week (PAID; present
  // only when the enricher ran). Distinct from the rule-engine card copy so the
  // provenance byline marks only the model output.
  const maintDebrief =
    currentWeek?.phase === 'maintenance_restoration' || currentWeek?.phase === 'maintenance_base'
      ? currentWeek.coach_debrief
      : undefined

  // #1 — shape summary for the transition announcement (rule-engine; no AIMark).
  // Days/week from a representative maintenance week; rest/cross-train excluded.
  const maintWeeksAll = plan.weeks.filter(
    w => (w as any).phase === 'maintenance_restoration' || (w as any).phase === 'maintenance_base',
  )
  const maintWeekCount = maintWeeksAll.length
  const maintDaysPerWeek = maintWeekCount
    ? Object.values(maintWeeksAll[0].sessions ?? {}).filter(
        (s: any) => s && s.type !== 'rest' && s.type !== 'cross-train' && s.type !== 'cross_train',
      ).length
    : 0

  // POST-RUN-01: retroactive RPE nudges. Sessions auto-completed via the
  // webhook (strava_activity_id set, status='complete') but missing RPE in the
  // last 7 days. Tap → PostRunScreen with the analysis pre-loaded. Capped at
  // 3 to avoid burying Today.
  // NUDGE-EFFECTIVE-DAY-01 — resolution lives in `lib/plan/rpeNudges.ts`, a pure owner, because
  // nothing here is reachable by a test (`vitest.config.ts` is `environment: 'node'`) and this
  // defect shipped to a real runner under a green suite for exactly that reason.
  const missingRpeNudges = useMemo(() => missingRpeNudgesOf({
    weeks:             plan?.weeks as any,
    completionsByWeek: allCompletions as any,
    overrides:         allOverrides,
    now:               new Date(),
    weekStartOf:       w => parseLocalDate((w as any).date),
    dateOf:            computeSessionDate,
  }), [plan, allCompletions, allOverrides])

  // Derive this week's overrides from shared prop — no fetch needed
  // SESSION-SLOTS-01 — the rows themselves, not an original→new map: a map has nowhere to keep
  // `new_slot`, and without it a "Do both" double resolves as a swap on Today while Plan shows two.
  const overrides = useMemo(
    () => allOverrides.filter(o => o.week_n === weekNum),
    [allOverrides, weekNum],
  )

  // Swipe whole screen = week change
  // A1 — the screen-wide swipe-to-change-week is GONE with the strip's arrows.
  // Leaving the gesture while removing its visible control would be worse than
  // either: an undiscoverable way to end up on a week Today cannot explain.

  // Build 7-day session list
  const now = new Date()
  now.setHours(0, 0, 0, 0)
  const todayDow = ['sun','mon','tue','wed','thu','fri','sat'][now.getDay()]
  // HOOKS-ORDER-02: `parseLocalDate(undefined)` THROWS (explicitly, since it
  // delegates — it used to throw on `.split`), so this is
  // the line the guard used to protect. Never rendered when the week is missing
  // — the guard below returns before any of it reaches the DOM.
  const weekStartDate = currentWeek ? parseLocalDate((currentWeek as any).date) : new Date()
  const todayStr = formatDate(now, 'short')
  const ws = (currentWeek as any)?.sessions ?? {}

  // Pre-start state: viewing the first plan week before its start date.
  // Plans created with a future start date land here on the first open and
  // need different framing — the regular session hero would render the
  // first session ("5km, slowly.") as if today, which falsely implies the
  // user should be running. Gated on weekIndex === 0 so a user swiping to
  // future weeks for a peek doesn't trip the pre-start view.
  const planStartDate = plan.weeks[0] ? parseLocalDate((plan.weeks[0] as any).date) : new Date()
  const daysToPlanStart = Math.max(0, Math.ceil((planStartDate.getTime() - now.getTime()) / 86400000))
  const planNotStarted = planStartDate > now && weekIndex === 0

  // Apply overrides — memoised so it recomputes when overrides state changes
  // Each entry carries originalDay so completion lookups always use the stable key
  // 🔴 SESSION-SLOTS-01 Phase 0 — through the ONE owner. This was a hand-rolled copy whose
  // `result[newDay] = …` overwrote whatever sat on the target day, the collision the owner was
  // fixed for (EFFSESS-COLLISION-01) and this copy never was. Same flattened shape as before.
  // SESSION-SLOTS-01 Phase 3 — every session of each day. The week's type/badge go in too, so the
  // owner can refuse a race-week double (§126). `effectiveWs[day]` is the day's HERO: the first
  // session not yet done (Design Board), so a finished AM run hands the hero to the PM one.
  const dayLists = useMemo(() => {
    const result: Record<string, any[]> = {}
    const eff = resolveEffectiveDay({ sessions: ws, type: (currentWeek as any)?.type, badge: (currentWeek as any)?.badge }, overrides)
    for (const [day, list] of Object.entries(eff)) result[day] = (list ?? []).map(e => ({ ...e.session, originalDay: e.originalDay, slot: e.slot }))
    return result
  }, [overrides, weekIndex])
  const effectiveWs = useMemo(() => {
    const result: Record<string, any> = {}
    for (const [day, list] of Object.entries(dayLists)) {
      const open = list.find(e => !completions[e.originalDay]?.status)
      // All settled: the one that was done leads, so a skipped half never speaks for the day.
      if (list.length) result[day] = open ?? list.find(e => completions[e.originalDay]?.status === 'complete') ?? list[0]
    }
    return result
  }, [dayLists, completions])

  const toEntry = (key: string, s: any): SessionEntry => {
    const originalDay = s?.originalDay ?? key
    const d = computeSessionDate(weekStartDate, key)
    // `?? ''` — the owner returns null on an unparseable date; this row's
    // `date` field is a required string.
    const displayDate = formatDate(d, 'short') ?? ''
    // Parse legacy free-text detail as fallback for hand-authored plans
    const parsed = s ? parseSessionDetail(s.detail ?? null) : {}
    return {
      // The whole session first: a hand-picked list dropped the run-walk instruction and the weekday-overrun note.
      ...s,
      key: originalDay,
      displayKey: key,
      day: DOW_FULL[key],
      // SESSION-LABEL-STALE-01 — a stored label that merely restates the type
      // ("Quality") yields to the catalogue row's own name ("Pyramid").
      title: sessionDisplayLabel(s),
      detail: s?.detail ?? '',
      type: s?.type ?? 'rest',
      date: displayDate,
      rawDate: d,
      today: key === todayDow && d.toDateString() === now.toDateString(),
      distance: s?.distance_km ?? parsed.distance,
      duration: s?.duration_mins != null ? fmtDurationMins(s.duration_mins) : parsed.duration,
      label: sessionDisplayLabel(s) || undefined,
    }
  }
  const sessions: SessionEntry[] = useMemo(() => DOW_ORDER.map(key => toEntry(key, effectiveWs[key])),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [effectiveWs, weekIndex])

  // Default selected day. selectedKey holds the calendar day (displayKey),
  // not the session's originalDay — otherwise a moved session and the now-empty
  // origin day collide on the same key and the lookup picks the wrong entry.
  // TODAY-DAY-TAP-01 — one owner of the default (`lib/ui/todaySelection.ts`), and the reset keyed on CONTENT. It was keyed
  // on `sessions`, which became a new array on every render (completions `?? {}`), so every tap snapped back to today.
  const typeOf = (k: string) => effectiveWs[k]?.type as string | undefined
  const [selectedKey, setSelectedKey] = useState<string>(() => defaultSelectedKey(sessions, typeOf, now) ?? 'mon')
  const selectionKey = selectionResetKey(weekIndex, overridesReady, dayLists)

  // Reset the selected day when the week, readiness or the planned days change. Never on a completions refresh.
  useEffect(() => {
    const d = defaultSelectedKey(sessions, typeOf, now)
    if (d) setSelectedKey(d)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectionKey])

  const selectedSession = sessions.find(s => s.displayKey === selectedKey) ?? null
  // ADR-015 / INV-FMT-001 — single-owner metric resolution. The Today-screen
  // hero used to decide distance-vs-duration by field presence alone
  // (`selectedSession.distance != null ? ... : selectedSession.duration ...`),
  // never reading `primary_metric` — the exact drift ADR-015 exists to
  // prevent. Resolved once here via the same resolver the session-detail card
  // already calls (line ~7738), consumed by the hero below.
  const heroMetric = selectedSession
    ? resolveSessionMetric(weekNum, selectedSession.key, selectedSession.primary_metric, sessionMetricOverrides, preferredMetric)
    : 'distance'
  const selectedEntry = selectedSession ? effectiveWs[selectedSession.displayKey] : null
  // SESSION-SLOTS-01 — the other half of a double on the selected day (never more than two, §126).
  const selectedDay = selectedSession ? dayLists[selectedSession.displayKey] ?? [] : []
  const companion = selectedDay.length >= 2 ? selectedDay.find(e => e !== selectedEntry) ?? null : null
  const companionEntry = companion && selectedSession ? toEntry(selectedSession.displayKey, companion) : null
  // Completion lookups must use the session's originalDay (stable id), not the
  // calendar day — completions are keyed by originalDay so they survive moves.
  const selectedCompletionKey = selectedSession?.key ?? ''

  // R25 Cut #2 — pre-run band: cohort stats for similar past runs shown above
  // today's session card. PAID only. Fires when a today session with a planned
  // distance is selected; silently absent when < 3 similar runs exist.
  const [preRunBand, setPreRunBand] = useState<PreRunCohort | null>(null)
  const [preRunBandLoading, setPreRunBandLoading] = useState(false)
  // The role, not the raw type: a long run is typed `easy`, and the card's words must match the runs it counted (§58).
  const preRunRole = selectedSession ? coachingSessionType(selectedSession) : ''
  useEffect(() => {
    const PRE_RUN_TYPES = new Set(['easy', 'long', 'run', 'quality', 'tempo', 'intervals', 'recovery'])
    if (!hasPaidAccess || !selectedSession?.today || !PRE_RUN_TYPES.has(preRunRole) || !selectedSession.distance) {
      setPreRunBand(null)
      setPreRunBandLoading(false)   // a cancelled fetch does not clear it, and the skeleton would stay up
      return
    }
    setPreRunBandLoading(true)
    const params = new URLSearchParams({
      session_type: preRunRole,
      distance_km:  String(selectedSession.distance),
    })
    // 🔴 CANCELLATION, because this effect re-fires on every day the runner taps and the
    // responses can land out of order (code review of `ADR027-B7-PURITY-PAID`, 2026-12-01).
    // Without it two quick taps render the EARLIER day's cohort under the LATER day's noun:
    // the card asserts "Last 5 similar easy runs" about a distance the runner is not doing
    // today. ⚠️ **`useDisciplineLedger`, which moved in the same brick, has had this guard
    // since LEDGER-01** — this fetch is the same shape with the same hazard and never got it.
    let cancelled = false
    authedFetch(`/api/coaching/prerun-band?${params}`)
      .then(r => r.ok ? r.json() : null)
      .then((data: { cohort: PreRunCohort | null } | null) => {
        if (!cancelled) setPreRunBand(data?.cohort ?? null)
      })
      .catch(() => { if (!cancelled) setPreRunBand(null) })
      .finally(() => { if (!cancelled) setPreRunBandLoading(false) })
    return () => { cancelled = true }
  // displayKey changes with the day; role and distance change when a two-session day moves on to its second session,
  // and the runs are picked by role (COHORT-IN-ZONE-WRONG-BAND-01).
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedSession?.displayKey, preRunRole, selectedSession?.distance, hasPaidAccess])

  const isRunDay      = selectedEntry && isRunSessionType(selectedEntry.type)
  const isStrengthDay = selectedEntry?.type === 'strength'
  // STRENGTH-APP-01 (A) — the strength engine's session on the selected date. On a run
  // day it is a second, quieter row; on a no-run day it IS the day, and nothing on
  // Today may call it a rest day. The legacy run-engine `type:'strength'` row yields
  // to it rather than rendering twice.
  const strengthToday = strength && selectedSession ? strength.sessionsByDate[isoLocalDate(selectedSession.rawDate)] ?? null : null
  // STRENGTH-RECOVERY-01 — TODAY's lift (never the selected day's), offered on the recovery card only
  // while recovery is off, it is easeable, not yet done, and the runner has not answered.
  const todayIso = isoLocalDate(new Date())
  const todayLift = strength?.sessionsByDate[todayIso] ?? null
  const recoveryStrength = strength && strengthEaseEligible(todayLift) && !todayLift.eased_for
    && !strength.recoveryEases?.[todayIso] && !strength.completions[todayIso]
    && (readinessData?.warranted === true || pendingAdjustment?.trigger_type === 'readiness_signal')
    ? todayLift : null
  const strengthStatus = strengthToday?.date ? strength?.completions[strengthToday.date] ?? null : null
  const strengthOnly = !!strengthToday && !isRunDay
  const strengthDots: Record<string, 'planned' | 'done' | 'skipped'> = {}
  if (strength) for (const e of sessions) {
    const ss = strength.sessionsByDate[isoLocalDate(e.rawDate)]
    if (ss?.date) strengthDots[e.displayKey] = strength.completions[ss.date] ?? 'planned'
  }
  const showSessionHero = isRunDay || (isStrengthDay && !strengthToday)

  // HR-SYNC-02: per-card retry state. Tracks which apple_health_uuid is
  // currently mid-retry so the matching SessionCard renders the "Checking…"
  // copy. Single key — only one retry can be in flight at a time (matches
  // the throttle behaviour in retryHrFromUi).
  /**
   * 🔴 LOG-ONE-INTENTION-01 — Today answers "which run" ITSELF now.
   *
   * It could always have done: `stravaRuns` is already a prop and
   * `resolveAutoMatch` is pure. Not asking is what produced TWO buttons —
   * "Log this session" and "Log manually" — which are the same intention
   * ("I did this run") differing only in whether we can find the data. Collins
   * filed that in September; the founder hit it on his own device.
   *
   * ⚠️ ONE OWNER, not a copy of the session screen's `useMemo`. That copy was
   * the obvious move and it is how a parallel classifier is born.
   */
  // TODAY-ONE-TAP-EFFORT-01 — the done card asks for today's effort itself, so today's session leaves the nudge
  // list while that scale is on screen: one question, asked once.
  const effortAskedOnCard = !!selectedSession?.today && completions[selectedCompletionKey]?.status === 'complete'
    && selectedSession.type !== 'rest'
  const nudgesShown = missingRpeNudges.filter(n => !(effortAskedOnCard && n.weekN === weekNum && n.dayKey === selectedSession?.key))
  // TODAY-ONE-TAP-EFFORT-01 — the rating just tapped, shown before the refresh lands; one record via saveSessionEffort.
  const [effortTapped, setEffortTapped] = useState<{ key: string; rpe: number } | null>(null)
  const [effortError, setEffortError] = useState(false)
  async function rateEffort(rpe: number) {
    if (!selectedSession) return
    const comp = completions[selectedCompletionKey]
    setEffortTapped({ key: selectedCompletionKey, rpe }); setEffortError(false)
    const { error } = await saveSessionEffort(
      createClient(),
      (url, body) => authedFetch(url, { method: 'POST', body: JSON.stringify(body) }),
      {
        weekN: weekNum, sessionKey: selectedSession.key, session: selectedSession as never,
        status: comp?.status === 'skipped' ? 'skipped' : 'complete',
        rpe, avgHr: comp?.avg_hr ?? null, zone2Ceiling,
      },
    )
    if (error) { setEffortTapped(null); setEffortError(true); return }
    onManualSaved?.()
  }

  const runLog = useMemo(() => matchContext({ completions: allCompletions, rows: activityRows, weeks: plan.weeks, overrides: allOverrides }), [allCompletions, activityRows, plan, allOverrides])
  const [sameRun, setSameRun] = useState<{ key: string; state: 'saving' | 'failed' } | null>(null)
  const [savedSameRun, setSavedSameRun] = useState<SavedSameRun[]>([])
  async function answerSameRun(run: ExtraRun, same: boolean) {
    if (!run.ask || sameRun?.state === 'saving') return
    setSameRun({ key: run.key, state: 'saving' })
    const { manualUuid, appleHealthUuid } = run.ask
    const res = await authedFetch('/api/health/same-run', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ manualUuid, appleHealthUuid, same }),
    }).catch(() => null)
    if (!res?.ok) { setSameRun({ key: run.key, state: 'failed' }); return }
    setSavedSameRun(held => [...held, { manualUuid, appleHealthUuid, same }])
    setSameRun(null)
    onManualSaved?.()
  }

  // PAST-DAY-RUN-UNSEEN-01 (Design Board 2026-12-26) — a past day too: the run did not go away when the day did.
  const todayAutoMatch = useMemo(() => {
    if (!selectedSession || (!selectedSession.today && selectedSession.rawDate > new Date())) return null
    return resolveAutoMatch(selectedSession, (currentWeek as any)?.date, selectedSession.key, stravaRuns, runLog)
  }, [selectedSession, currentWeek, stravaRuns, runLog])

  const [retryingForHrUuid, setRetryingForHrUuid] = useState<string | null>(null)
  const handleHrRetry = useCallback(async (uuid: string) => {
    setRetryingForHrUuid(uuid)
    try {
      const { retryHrFromUi } = await import('@/lib/health/clientSync')
      await retryHrFromUi()
    } finally {
      // Brief hold so the "Checking…" state is felt even on instant returns.
      setTimeout(() => setRetryingForHrUuid(cur => (cur === uuid ? null : cur)), 400)
    }
  }, [])

  // Guard against empty plan (e.g. failed Gist fetch). HOOKS-ORDER-02: this
  // returns BELOW every hook on purpose — moving it back above them reinstates
  // React error 310. `rules-of-hooks` now enforces that in `npm run verify`.
  if (!currentWeek) return (
    <div style={{ padding: '32px 16px', textAlign: 'center', fontFamily: 'var(--font-ui)', fontSize: '12px', color: 'var(--text-muted)' }}>
      Unable to load plan. Check your connection and try again.
    </div>
  )

  // Next run session after selected day
  const nextRunSession = sessions.find(s =>
    s.rawDate > (selectedSession?.rawDate ?? now) && isRunSessionType(s.type)
  ) ?? null


  // Week narrative data — phase, session progress, km target
  const totalSessionsThisWeek = sessions.filter(s => s.type !== 'rest').length
  const completedSessionsThisWeek = sessions.filter(s =>
    s.type !== 'rest' && (completions[s.key]?.status === 'complete' || completions[s.key]?.status === 'skipped')
  ).length
  const weeklyKm = (currentWeek as any).weekly_km as number | undefined
  // PHASE-ON-TODAY-01 — through the one owner. This was a local four-name map (base/build/peak/taper), so base
  // building, walk-run start, foundation and maintenance read just "Week N", and a deload week read as its phase.
  // PLAN-NOTE-HEAVIER-WEEK-PLACEMENT-01 / MULTIWEEK-RAMP-01 — the week's ramp stamp, through the one accessor.
  const heavierScope = loadResidualWeekScope(plan.meta as any, weekNum)
  const weekId = weekIdentity(currentWeek as any, heavierScope !== null)
  const weekPhaseLabel = weekId.label
  const isDeloadWeek = weekId.kind === 'deload'
  const isHeavierWeek = weekId.kind === 'heavier'
  // "Fewer sets" only for a runner with strength in THIS calendar week (strength weeks count from their own start).
  const weekStartIso = String((currentWeek as any).date ?? '').slice(0, 10)
  const weekEndIso = weekStartIso ? new Date(Date.parse(`${weekStartIso}T00:00:00Z`) + 6 * 864e5).toISOString().slice(0, 10) : ''
  const strengthThisWeek = !!strength && !!weekStartIso && Object.keys(strength.sessionsByDate).some(d => d >= weekStartIso && d <= weekEndIso)

  // Fatigue trend — last 5 tagged completions sorted chronologically
  const fatigueHistory = (() => {
    const entries: { tag: string; weekN: number; dayIdx: number }[] = []
    Object.entries(allCompletions).forEach(([wn, days]) => {
      const wNum = Number(wn)
      Object.entries(days).forEach(([day, c]: [string, any]) => {
        // FIRSTRUN-MISSED-01 — `if (c?.fatigue_tag)` accepted ANY truthy value,
        // so a missed-session reason entered this window and displaced real
        // fatigue data. The backfill moved the existing ones to `skip_reason`;
        // this makes it structurally impossible for a non-fatigue value to
        // re-enter, rather than trusting that no writer ever gets it wrong again.
        if (isFatigueTag(c?.fatigue_tag)) {
          const di = DOW_ORDER.indexOf(day)
          entries.push({ tag: c.fatigue_tag, weekN: wNum, dayIdx: di >= 0 ? di : 99 })
        }
      })
    })
    entries.sort((a, b) => a.weekN !== b.weekN ? a.weekN - b.weekN : a.dayIdx - b.dayIdx)
    return entries.slice(-5)
  })()

  // Fatigue warning — 2+ of last 3 tags are Heavy or Wrecked
  const heavyFatigue = fatigueHistory.length >= 3 &&
    fatigueHistory.slice(-3).filter(f => ['Heavy', 'Wrecked', 'Cooked'].includes(f.tag)).length >= 2

  // Fitness level from plan meta — for RestDayCard copy calibration
  const fitnessLevel = (plan.meta as any)?.fitness_level as string | undefined

  if (!overridesReady) return (
    <div style={{ paddingBottom: 'var(--space-2)' }}>
      <div style={{ padding: '16px 16px 6px' }}>
        <div style={{ width: '180px', height: '28px', borderRadius: '6px', background: 'var(--border-col)', marginBottom: 'var(--space-2)' }} />
        <div style={{ width: '100px', height: '14px', borderRadius: '4px', background: 'var(--border-col)' }} />
      </div>
      <div style={{ margin: '12px', height: '60px', borderRadius: '12px', background: 'var(--border-col)' }} />
      <div style={{ margin: '12px', height: '120px', borderRadius: '14px', background: 'var(--border-col)' }} />
    </div>
  )

  // ── Hero display line builder ────────────────────────────────────────
  // Derives the two-part hero: "[distance]km," (ink) + "[adjective]." (moss)
  // For rest days: "Today, you rest" / "Do nothing." / "It helps."
  // Fatigue-aware: heavy trend on easy sessions → "really slowly"
  function getHeroAdverb(type: string): string {
    if (heavyFatigue && ['easy', 'recovery', 'run'].includes(type)) return 'really slowly'
    const map: Record<string, string> = {
      easy:          'slowly',
      recovery:      'slowly',
      long:          'long and slow',
      quality:       'at tempo',
      tempo:         'at tempo',
      intervals:     'hard',
      hard:          'hard',
      race:          'fast',
      strength:      'with weights',
      'cross-train': 'easy',
      cross:         'easy',
      run:           'slowly',
    }
    return map[type] ?? 'steadily'
  }

  // ── Coaching note headline (plan-derived + fatigue + injury context) ─
  function getPlanCoachNote(): string {
    const phase = (currentWeek as any).phase as string | undefined
    const ws = (currentWeek as any).sessions ?? {}
    const sessionList = Object.values(ws) as any[]
    const hasQuality = sessionList.some(s => isHardEffort(s))
    const hasLong    = sessionList.some(s => s && isLongRun(s))
    const injuries   = (plan.meta as any)?.injury_history as string[] | undefined

    // Fatigue context — prepend when there's a heavy trend
    const fatiguePrepend = heavyFatigue ? "Heavy effort showing. " : ""

    // Injury context on long run weeks
    const injuryNote = (() => {
      if (!hasLong || !injuries?.length) return ""
      if (injuries.some(i => i.includes('achilles'))) return " Watch the achilles on the long run."
      if (injuries.some(i => i.includes('knee')))     return " Protect the knee on hills."
      if (injuries.some(i => i.includes('shin')))     return " Easy on the downhills. Shin splints risk."
      return ""
    })()

    let base: string
    if (isDeloadWeek) base = strengthThisWeek ? DELOAD_WEEK_NOTE_WITH_STRENGTH : DELOAD_WEEK_NOTE
    // A heavier week carries its action ahead of the phase lines, in that week's scope (Design Board 2026-11-20).
    else if (isHeavierWeek && heavierScope) base = HEAVIER_WEEK_COACH_LINE[heavierScope]
    else if (phase === 'taper') base = "Taper week. Back off and trust the work."
    else if (phase === 'peak')  base = "Peak week. You're sharp. Don't add more."
    else if (hasQuality && hasLong) base = "Quality and long run this week. Hard stuff first, long stuff rested."
    else if (hasQuality) base = "Quality session this week. Everything else is recovery."
    else if (hasLong)    base = `Long run week. Keep easy runs genuinely easy.${injuryNote}`
    else base = "Steady week. Execute consistently."

    return fatiguePrepend + base
  }

  // ── Zone discipline (HR-derived, time-weighted) ──────────────────────
  // Show actual % of time spent in each session's PRESCRIBED zone (i.e.
  // Z2 for easy/long, Z3 for tempo, Z4-5 for intervals), weighted by run
  // distance. Until 2026-05-22 the underlying figure was always "% in Z2"
  // regardless of session type — so a perfectly executed tempo run pulled
  // the discipline score down. The figure now honours each session's own
  // prescription. Sessions without run_analysis data (no Strava/HK HR
  // stream) are excluded from the denominator.
  const completedThisWeek = sessions.filter(s =>
    s.type !== 'rest' && completions[s.key]?.status === 'complete'
  )
  // Through the single owner (`weeklyZoneAggregate`). This and the Coach
  // screen's figure were the same formula written twice, and the Coach one
  // carried a comment promising they would agree. They now agree by
  // construction rather than by promise.
  //
  // ⚠️ The `completedThisWeek` filter above excludes `type === 'rest'`, which
  // the Coach site does not. Preserved rather than unified: a rest day has no
  // run_analysis row, so it is dropped by the `!a` guard either way, and
  // quietly changing a filter while extracting a function is how a refactor
  // stops being behaviour-neutral.
  const analysisRows = completedThisWeek
    .map(s => {
      const a = runAnalysisMap?.[weekNum]?.[s.key]
      if (!a || a.hr_in_zone_pct == null) return null
      return { inZone: a.hr_in_zone_pct as number, weight: weightOf(a.actual_load_km as number | null) }
    })
    .filter((v): v is { inZone: number; weight: number } => v !== null)
  const { pct: zoneDisciplinePercent, hits: zoneDisciplineHits } = zoneDiscipline(analysisRows)

  // ── TODAY-DONE-STATE-01 — a finished session stops being an instruction ──
  const selectedComp = completions[selectedCompletionKey]
  const runDone = !!showSessionHero && selectedComp?.status === 'complete'
  // TODAY-SESSION-HOW-WHY-01 — a run still to do is one card that draws it; its zone is not said again around it.
  const runSkipped = !!showSessionHero && selectedComp?.status === 'skipped'
  const drawsRun = !!isRunDay && !runDone && !runSkipped
  const strengthDone = strengthOnly && strengthStatus === 'done'
  const selectedDone = runDone || strengthDone
  // TODAY-SKIPPED-TENSE-01 — a skipped session is settled too: nothing on screen may still tell the runner to do it.
  const strengthSkipped = strengthOnly && strengthStatus === 'skipped'
  const selectedSkipped = runSkipped || strengthSkipped
  const selectedSettled = selectedDone || selectedSkipped
  // The day is closed only when nothing on it is left to do: a run with the lift still to come is not "the day".
  // `selectedEntry` is null on a day whose run was moved away, where the key still finds the moved run's completion.
  const hasPlanSession = !!selectedEntry && !['rest', 'strength'].includes(selectedEntry.type)
  const planStillOpen = hasPlanSession && !completions[selectedCompletionKey]?.status
  const daySettled = selectedSettled && !!selectedSession?.today && !planStillOpen
    && (strengthOnly || !strengthToday || !!strengthStatus)
    && (!companionEntry || !!completions[companionEntry.key]?.status)
  // One half skipped, the other done: the day has something done in it, and the hero names that.
  const otherDone = runSkipped && strengthStatus === 'done' ? 'Strength'
    : strengthSkipped && hasPlanSession && selectedComp?.status === 'complete' && selectedSession ? getSessionLabel(selectedSession) : null
  const dayClosed = daySettled && (selectedDone || !!otherDone)
  const heroSkipped = selectedSkipped && !otherDone
  // Every plan session skipped on this day: being hurt is about the runner, not about which session leads.
  const skipReasons = [hasPlanSession ? selectedComp : null, companionEntry ? completions[companionEntry.key] : null]
    .map(c => c?.status === 'skipped' ? c.skip_reason : null)
  const doneFacts = doneRunFacts(selectedComp, stravaRuns, preferredUnits)
  // Kit's note is about TODAY, before the session: never over a settled one, never over another day.
  // REST-DAY-RUN-UNSEEN-01 — a day the plan gave no run, and the runner ran. `restRun` replaces the rest message; on a
  // strength or cross-training day the run sits under that day's own card.
  // EXTRA-RUN-PLANNED-DAY-01 — on a planned day too, once `settledOn` says every planned run has its own recording or was skipped.
  const extraRuns = selectedSession && !planNotStarted && runLog.settledOn(selectedSession.rawDate)
    ? extraRunsOn(withSavedAnswers(activityRows, savedSameRun), selectedSession.rawDate, runLog.linked, preferredUnits) : []
  const restRun = extraRuns.length > 0 && !showSessionHero && !strengthOnly && (!selectedEntry || selectedEntry.type === 'rest')
  const showCoachNote = !selectedSettled && !restRun && (!!selectedSession?.today || !sessions.some(s => s.today))
  const upNext = daySettled ? nextUp(upcomingEntries(), now) : null

  // PAST-DAY-HERO-TENSE-01 — a past day with its session still unanswered: the hero asks, and nothing instructs.
  const pastOpen = !!selectedSession && !planNotStarted && !selectedSettled && selectedSession.rawDate < now
    && (!!showSessionHero || strengthOnly)
  // A race result is held on the week, not as a completion.
  const raceResult = selectedSession?.type === 'race' && !!(currentWeek as { result_embedded?: unknown }).result_embedded
  // One run of a double is already answered, done or skipped, so "did you run" is not the question about the other.
  const otherAnswered = !!companionEntry && !!completions[companionEntry.key]?.status
  const ranThatDay = pastOpen && (raceResult || !!ownDayRun(todayAutoMatch, selectedSession!.rawDate, otherAnswered, runLog,
    { weekStart: (currentWeek as { date: string }).date, dayKey: selectedSession!.key }))
  // Until the runs and the log are in we cannot know: the question waits, or it would ask a runner whose run we hold.
  const mayAsk = pastOpen && !evidenceUnread && !ranThatDay
  const unsaved = skipNotSaved && skipNotSaved.weekN === weekNum && !completions[skipNotSaved.key]?.status ? skipNotSaved : null
  const unsavedHere = !!unsaved && mayAsk && !!isRunDay && unsaved.key === selectedCompletionKey
  const didNotRun = () => {
    if (!selectedSession) return
    const { rawDate } = selectedSession
    onDidNotRun?.(weekNum, DOW_ORDER[(rawDate.getDay() + 6) % 7], { ...selectedSession, rawDate: rawDate.toISOString() })
  }
  const pastDay = pastOpen ? pastDayName(selectedSession!.rawDate, now) : null

  const extraRunCards = selectedSession && <ExtraRunCards runs={extraRuns} day={selectedSession.rawDate} now={now} pending={sameRun} onAnswer={(r, same) => { void answerSameRun(r, same) }} />

  const plannedValue = !selectedSession ? null
    : heroMetric === 'duration' && selectedSession.duration ? selectedSession.duration
    : formatDistance(selectedSession.distance, preferredUnits, { exact: selectedSession.type === 'race' }) ?? selectedSession.duration ?? null
  const openSelected = () => {
    if (!selectedSession) return
    onOpenSession?.({
      ...selectedSession,
      rawDate: selectedSession.rawDate.toISOString(),
      completion: selectedComp,
      isPast: selectedSession.rawDate < now && !selectedSession.today,
      isFuture: !selectedSession.today && selectedSession.rawDate > now,
      weekN: weekNum,
    })
  }

  /** What is left this week and next, runs through the one owner of moved days, then strength. */
  function upcomingEntries(): UpcomingEntry[] {
    const out: UpcomingEntry[] = []
    for (const week of [currentWeek, plan.weeks[weekIndex + 1]] as any[]) {
      if (!week) continue
      const start = parseLocalDate(week.date)
      const done = allCompletions[week.n] ?? {}
      const eff = resolveEffectiveDay({ sessions: week.sessions ?? {}, type: week.type, badge: week.badge }, allOverrides.filter(o => o.week_n === week.n))
      for (const [day, list] of Object.entries(eff)) for (const e of list ?? []) {
        if (e.session.type === 'rest' || (strength && e.session.type === 'strength')) continue
        out.push({ date: computeSessionDate(start, day), title: sessionDisplayLabel(e.session as any), colour: getSessionColor(e.session), settled: !!done[e.originalDay]?.status })
      }
    }
    for (const [date, ss] of Object.entries(strength?.sessionsByDate ?? {}))
      out.push({ date: parseLocalDate(date), title: strengthSessionTitle(ss), colour: getSessionColor({ type: 'strength' }), settled: !!strength?.completions[date] })
    return out
  }

  return (
    <div style={{ paddingBottom: 'var(--space-6)' }}>

      {/* CONNECT-01 — one-shot reminder banner for users who skipped the
          ConnectRuns ceremony. Self-contained; renders null on the wrong
          platform / state. Dismiss stamps connect_runs_banner_dismissed_at
          so the banner never reappears — the runner can still connect later
          via the Me-screen Apple Health row. */}
      <ConnectRunsBanner />

      {/* PV2-H — recalibration prompt (the living plan). Renders when a recovery-week
          time trial is completed and not yet applied; null otherwise. */}
      {recalTile && <div style={{ padding: '12px 16px 0' }}>{recalTile}</div>}

      {/* ── WORDMARK ROW ─────────────────────────────────────────────── */}
      <div style={{
        padding: '16px 16px 0',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 'var(--space-2)',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
          <Wordmark size="xs" className="wordmark-today" />
          {/* Moss dot with soft halo */}
          <div style={{ position: 'relative', width: '8px', height: '8px', flexShrink: 0 }}>
            <div style={{
              position: 'absolute', inset: '-3px',
              borderRadius: '50%',
              background: 'var(--moss-soft)',
            }} />
            <div style={{
              position: 'absolute', inset: 0,
              borderRadius: '50%',
              background: 'var(--moss)',
            }} />
          </div>
        </div>
        {/* NOTIF-01 — bell. Paid/trial only (free users can't have notifications).
            Negative margins absorb the 44px tap target so it doesn't balloon the row. */}
        {hasPaidAccess && onOpenNotifications && (
          <div style={{ margin: '-11px -10px -11px 0' }}>
            <NotificationBell unreadCount={unreadNotifications} onClick={onOpenNotifications} />
          </div>
        )}
      </div>

      {/* ── HERO BLOCK ───────────────────────────────────────────────── */}
      <div style={{ padding: '20px 16px 0' }}>

        {/* Context row: Phase · Week N · hairline · "10 weeks out"
            (formatRaceCountdown — weeks, flipping to days inside the final
            week. NOT raw days; that was the pre-2026 format.) */}
        <div style={{
          display: 'flex',
          alignItems: 'center',
          gap: 'var(--space-2)',
          marginBottom: 'var(--space-3)',
        }}>
          {/* PHASE-ON-TODAY-01 — an exceptional week (deload) is named in ink and marks the hairline with the
              recovery hue: colour on the mark, ink on the words. Ordinary phases keep --mute and --line.
              A heavier week is named in ink too, with NO new hue on the hairline (Design Board 2026-11-20). */}
          <span data-week-identity={weekId.kind} style={{
            fontFamily: 'var(--font-ui)',
            color: isDeloadWeek || isHeavierWeek ? 'var(--ink)' : 'var(--mute)',
             ...MICRO_LABELS.eyebrow,
          }}>
            {weekPhaseLabel ? `${weekPhaseLabel} · ` : ''}Week {weekOrdinal} of {totalWeeks}
          </span>
          <div data-week-mark={isDeloadWeek ? 'deload' : undefined} style={{ flex: 1, height: '1px', background: isDeloadWeek ? 'var(--s-recov)' : 'var(--line)' }} />
          {daysToRace > 0 && (
            <span style={{
              fontFamily: 'var(--font-ui)',
              fontSize: '11px',
              fontWeight: 600,
              color: 'var(--moss-strong)',
              letterSpacing: '0.04em',
              background: 'var(--moss-soft)',
              borderRadius: '20px',
              padding: '3px 9px',
            }}>
              {formatRaceCountdown(daysToRace, { suffix: 'out' })}
            </span>
          )}
        </div>

        {/* Hero label + display */}
        {planNotStarted ? (
          <>
            <div style={{
              fontFamily: 'var(--font-ui)',
              fontSize: '15px',
              fontWeight: 600,
              color: 'var(--mute)',
              marginBottom: '4px',
              lineHeight: 1,
            }}>
              {heroGreeting(firstName)}
            </div>
            <div style={{ lineHeight: 1, marginBottom: 'var(--space-3)' }}>
              <span style={{
                fontFamily: 'var(--font-ui)',
                fontSize: '56px',
                fontWeight: 800,
                color: 'var(--ink)',
                letterSpacing: '-2.5px',
                fontVariantNumeric: 'tabular-nums',
              }}>
                {daysToPlanStart === 1 ? 'Tomorrow.' : `${daysToPlanStart} days.`}
              </span>
              <br />
              <span style={{
                fontFamily: 'var(--font-ui)',
                fontSize: '56px',
                fontWeight: 800,
                color: 'var(--moss)',
                letterSpacing: '-2.5px',
              }}>
                {/* CD-5/N7 — a short gap before the plan can rest; a longer one
                    must keep ticking over, or the runner detrains before week 1. */}
                Until then, {daysToPlanStart > 3 ? 'keep it easy.' : 'rest up.'}
              </span>
            </div>
            <div style={{
              fontFamily: 'var(--font-ui)',
              fontSize: '14px',
              color: 'var(--mute)',
              marginBottom: daysToPlanStart > 3 ? '8px' : '20px',
            }}>
              Plan begins {formatDate(planStartDate, 'weekday-long')}.
            </div>
            {daysToPlanStart > 3 && (
              <div style={{
                fontFamily: 'var(--font-ui)',
                fontSize: '14px',
                color: 'var(--ink-2)',
                lineHeight: 1.5,
                marginBottom: 'var(--space-5)',
              }}>
                A few easy runs a week, nothing hard. Arrive at week one fresh.
              </div>
            )}
          </>
        ) : selectedSettled ? (
          <DoneHero greeting={heroGreeting(firstName)}
            lead={heroSkipped ? SKIPPED_HERO.lead : `${otherDone ?? (strengthDone || isStrengthDay ? 'Strength' : doneHeroLead(doneFacts, heroMetric))},`}
            then={heroSkipped ? skippedHeroThen(skipReasons) : DONE_HERO_WORD} />
        ) : restRun ? (
          <DoneHero greeting={heroGreeting(firstName)} lead={`${extraRunsLead(extraRuns, heroMetric)},`} then={DONE_HERO_WORD} />
        ) : pastDay ? (
          <DoneHero greeting={heroGreeting(firstName)}
            lead={<><span className="hero-day-full">{pastDay.full}.</span><span className="hero-day-short">{pastDay.short}.</span></>}
            then={ranThatDay ? PAST_HERO.ran : mayAsk ? (!isRunDay || otherAnswered ? PAST_HERO.askOther : PAST_HERO.ask) : '\u00a0'} />
        ) : showSessionHero && selectedSession ? (
          <>
            <div style={{
              fontFamily: 'var(--font-ui)',
              fontSize: '15px',
              fontWeight: 600,
              color: 'var(--mute)',
              marginBottom: '4px',
              lineHeight: 1,
            }}>
              {heroGreeting(firstName)}
            </div>
            <div style={{ lineHeight: 1, marginBottom: 'var(--space-4)' }}>
              {(heroMetric === 'distance' ? selectedSession.distance != null : selectedSession.duration == null) && selectedSession.distance != null ? (
                <>
                  <span style={{
                    fontFamily: 'var(--font-ui)',
                    fontSize: '56px',
                    fontWeight: 800,
                    color: 'var(--ink)',
                    letterSpacing: '-2.5px',
                    fontVariantNumeric: 'tabular-nums',
                  }}>
                    {formatDistance(selectedSession.distance, preferredUnits, { exact: selectedSession.type === 'race' })},{' '}
                  </span>
                  <br />
                  <span style={{
                    fontFamily: 'var(--font-ui)',
                    fontSize: '56px',
                    fontWeight: 800,
                    color: 'var(--moss)',
                    letterSpacing: '-2.5px',
                  }}>
                    {getHeroAdverb(selectedSession.type)}.
                  </span>
                </>
              ) : selectedSession.duration ? (
                <>
                  <span style={{
                    fontFamily: 'var(--font-ui)',
                    fontSize: '56px',
                    fontWeight: 800,
                    color: 'var(--ink)',
                    letterSpacing: '-2.5px',
                  }}>
                    {selectedSession.duration},{' '}
                  </span>
                  <br />
                  <span style={{
                    fontFamily: 'var(--font-ui)',
                    fontSize: '56px',
                    fontWeight: 800,
                    color: 'var(--moss)',
                    letterSpacing: '-2.5px',
                  }}>
                    {getHeroAdverb(selectedSession.type)}.
                  </span>
                </>
              ) : (
                <span style={{
                  fontFamily: 'var(--font-ui)',
                  fontSize: '40px',
                  fontWeight: 800,
                  color: 'var(--ink)',
                  letterSpacing: '-1.5px',
                }}>
                  {selectedSession.title}
                </span>
              )}
            </div>
          </>
        ) : strengthOnly && strengthToday ? (
          <>
            <div style={{ fontFamily: 'var(--font-ui)', fontSize: '15px', fontWeight: 600, color: 'var(--mute)', marginBottom: '4px', lineHeight: 1 }}>
              {heroGreeting(firstName)}
            </div>
            <div style={{ lineHeight: 1, marginBottom: 'var(--space-4)' }}>
              <span style={{ fontFamily: 'var(--font-ui)', fontSize: '56px', fontWeight: 800, color: 'var(--ink)', letterSpacing: '-2.5px', fontVariantNumeric: 'tabular-nums' }}>
                {fmtDurationMins(strengthToday.estimated_minutes)},{' '}
              </span>
              <br />
              <span style={{ fontFamily: 'var(--font-ui)', fontSize: '56px', fontWeight: 800, color: 'var(--moss)', letterSpacing: '-2.5px' }}>
                {STRENGTH_HERO_ADVERB}.
              </span>
            </div>
          </>
        ) : (
          <>
            <div style={{
              fontFamily: 'var(--font-ui)',
              fontSize: '15px',
              fontWeight: 600,
              color: 'var(--mute)',
              marginBottom: '4px',
            }}>
              {heroGreeting(firstName)}
            </div>
            <div style={{ lineHeight: 1, marginBottom: 'var(--space-4)' }}>
              <span style={{
                fontFamily: 'var(--font-ui)',
                fontSize: '56px',
                fontWeight: 800,
                color: 'var(--ink)',
                letterSpacing: '-2.5px',
              }}>
                Do nothing.{' '}
              </span>
              <span style={{
                fontFamily: 'var(--font-ui)',
                fontSize: '56px',
                fontWeight: 800,
                color: 'var(--moss)',
                letterSpacing: '-2.5px',
              }}>
                It helps.
              </span>
            </div>
          </>
        )}

        {/* TD-CLOSE: said once, and only when nothing is left to do today. */}
        <Reveal name="close" shown={dayClosed}>
          <p style={{ margin: '0 0 var(--space-4)', fontFamily: 'var(--font-ui)', fontSize: '17px', fontWeight: 600, letterSpacing: '-0.3px', lineHeight: 1.3, color: 'var(--ink-2)' }}>
            {DAY_CLOSE_LINE}
          </p>
        </Reveal>

        {/* Trial nudge — appears when ≤4 days remain (TRIAL-NUDGE-01).
            Day-keyed escalation: factual → attachment → loss preview → stark.
            Calm reminder, not a paywall. Plan stays either way; coaching pauses. */}
        {trialDaysLeft != null && trialDaysLeft > 0 && trialDaysLeft <= 4 && (() => {
          // 🔴 THE DAY-3 LINE CLAIMED A READ COUNT IT DERIVED FROM THE CALENDAR, AND IT IS FALSE
          // FOR MOST RUNNERS TODAY — not only under `TRIAL_STARTS_AT_FIRST_READ`. It read
          // `TRIAL_DAYS - trialDaysLeft` and rendered *"Kit's read 11 days of your runs."* to
          // anyone on day 11. 📐 Measured 2026-11-12: **33 of 37 trialists have never had a
          // single run read**, so for almost all of them that sentence was a claim about
          // something that never happened — the same class as `LockedCoachingPreview` telling a
          // linked runner we had no runs.
          //
          // ⚠️ And under the flag it got worse rather than differently wrong: `trialDaysLeft`
          // counts down from the CAP, so a runner 27 days in with zero reads would be told Kit
          // had read eleven days of them.
          //
          // The count now comes from the reads themselves. ⚠️ It is PLAN-SCOPED (§71 Am. 1):
          // `runAnalysisMap` holds the live plan's reads, so a runner who regenerated mid-trial
          // sees fewer than their lifetime total. **Understating is the safe direction for a
          // nudge; overstating is what this replaced.**
          const readCount = Object.values(runAnalysisMap ?? {})
            .reduce((n, week) => n + Object.values(week ?? {}).filter(Boolean).length, 0)
          const messages: Record<1 | 2 | 3 | 4, { headline: string; sub: string }> = {
            4: { headline: 'Four days of full access left.',                 sub: 'Plan is yours either way.' },
            3: readCount > 0
              ? { headline: `${BRAND.coachName}'s read ${readCount} ${readCount === 1 ? 'run' : 'runs'} of yours.`,
                  sub: 'Three days left to keep him.' }
              // Nothing read, so nothing to be attached to. The honest beat is what is about to
              // stop, and it is still true for a runner who has run and never been matched.
              : { headline: 'Three days of full access left.',
                  sub: `Run once and ${BRAND.coachName} will tell you what he saw.` },
            2: { headline: 'Two days. Then this becomes a static plan.',     sub: 'Plan still works. Coaching stops.' },
            1: { headline: 'One day left.',                                  sub: `${BRAND.coachName} goes quiet at midnight.` },
          }
          const msg = messages[trialDaysLeft as 1 | 2 | 3 | 4]
          return (
            <div style={{ marginBottom: 'var(--space-4)' }}>
              <Button variant="secondary" 
                onClick={onUpgrade} style={{ justifyContent: 'flex-start', width: '100%', textAlign: 'left', padding: '14px 16px', background: 'var(--card)', borderLeft: '3px solid var(--moss)', borderRadius: 'var(--radius-md)', gap: 'var(--space-3)' }}>
                <div>
                  <div style={{ fontFamily: 'var(--font-ui)', fontSize: '14px', fontWeight: 600, color: 'var(--ink)', marginBottom: '2px' }}>
                    {msg.headline}
                  </div>
                  <div style={{ fontFamily: 'var(--font-ui)', fontSize: '12px', color: 'var(--mute)', lineHeight: 1.4 }}>
                    {msg.sub}
                  </div>
                </div>
                <span style={{ fontFamily: 'var(--font-ui)', fontSize: '12px', fontWeight: 600, color: 'var(--moss-strong)', whiteSpace: 'nowrap' }}>
                  See plans →
                </span>
              </Button>
            </div>
          )
        })()}

        {/* Trial expired banner — shown when trial has ended and no active subscription.
            Voice aligned with UpgradeScreen trial-expired headline (TRIAL-NUDGE-01).
            Warn accent (not moss — this is not a nudge). Plan still runs. */}
        {trialDaysLeft === 0 && !hasPaidAccess && (
          <div style={{ marginBottom: 'var(--space-4)' }}>
            <Button variant="secondary" 
              onClick={onUpgrade} style={{ justifyContent: 'flex-start', width: '100%', textAlign: 'left', padding: '14px 16px', background: 'var(--card)', borderLeft: '3px solid var(--warn)', borderRadius: 'var(--radius-md)', gap: 'var(--space-3)' }}>
              <div>
                <div style={{ fontFamily: 'var(--font-ui)', fontSize: '14px', fontWeight: 600, color: 'var(--ink)', marginBottom: '2px' }}>
                  {BRAND.coachName}&rsquo;s gone quiet.
                </div>
                <div style={{ fontFamily: 'var(--font-ui)', fontSize: '12px', color: 'var(--mute)', lineHeight: 1.4 }}>
                  Plan still runs. Coaching needs a sub.
                </div>
              </div>
              <span style={{ fontFamily: 'var(--font-ui)', fontSize: '12px', fontWeight: 600, color: 'var(--warn-strong)', whiteSpace: 'nowrap' }}>
                Bring {BRAND.coachName} back →
              </span>
            </Button>
          </div>
        )}

        {/* AI-DEPTH-08: post-race reshape prompt + card ───────────────────
            Shown when the race week is in the past and no result logged yet.
            Priority order: pendingReshape card > prompt button > nothing. */}
        {pendingReshape && (
          <div style={{ marginBottom: 'var(--space-4)', animation: 'zonna-fade-in 0.2s ease-out' }}>
            <PostRaceReshapeCard
              state="live"
              reshapeId={pendingReshape.reshapeId}
              summary={pendingReshape.summary}
              weeksAffected={pendingReshape.weeksAffected}
              sessionsModified={pendingReshape.sessionsModified}
              distanceBucket={pendingReshape.distanceBucket}
              onAccepted={(reshapedPlan) => {
                // PostRaceReshapeCard called /api/post-race-reshape/confirm which
                // saved the plan to Supabase and returned the reshaped_plan_json.
                // We set local state directly to avoid a round-trip fetch.
                onReshapeAccepted?.(reshapedPlan)
              }}
              onDismiss={() => onReshapeDismissed?.()}
            />
          </div>
        )}

        {showRacePrompt && !pendingReshape && (
          <div style={{ marginBottom: 'var(--space-4)' }}>
            {hasPaidAccess ? (
              <Button variant="secondary" fullWidth 
                onClick={() => onLogRaceResult?.()}>
                <div>
                  <div style={{ ...MICRO_LABELS.eyebrow, fontFamily: 'var(--font-ui)', color: 'var(--moss-strong)', marginBottom: '3px' }}>
                    Race done
                  </div>
                  <div style={{ fontFamily: 'var(--font-ui)', fontSize: '15px', fontWeight: 600, color: 'var(--ink)', lineHeight: 1.2 }}>
                    How did it go?
                  </div>
                  <div style={{ fontFamily: 'var(--font-ui)', fontSize: '12px', color: 'var(--mute)', marginTop: '2px' }}>
                    Log your result · {BRAND.name} will adjust your plan
                  </div>
                </div>
                <span style={{ fontFamily: 'var(--font-ui)', fontSize: '18px', color: 'var(--moss)', flexShrink: 0 }}>→</span>
              </Button>
            ) : (
              <PostRaceReshapeCard
                state="locked"
                onUpgrade={() => onUpgrade?.()}
                onDismiss={() => onReshapeDismissed?.()}
              />
            )}
          </div>
        )}

        {/* MAINT-01/02: quiet "Base running" card — visible throughout the
            maintenance block. No ceremony, no push. When the AI enricher (MAINT-02,
            PAID) has written a weekly debrief, the card carries Kit's voice with a
            CoachByline + moss rail (Pattern 16b); otherwise it shows the rule-engine
            line with NO provenance mark. AIMark marks the enriched copy only. */}
        {/* #1 — one-time transition announcement. Marks the race done, explains
            (§75) why the plan eased, shows the block shape. Auto-live: the
            affordance is "See the plan" (→ adjust on the Plan screen), never
            accept/decline. Rule-engine copy → NO AIMark. Recovery-green rail
            mirrors the Plan-screen seam. */}
        {/* `BASEBUILD-HANDOVER-01` — THE BLOCK ENDED AND SOMETHING HAS TO SAY SO.
            A base-build plan is finite. It ran out, and until now NOTHING NOTICED: the
            only route to the race plan it was building toward was the wizard, **which
            archives the block the runner just completed.**

            💼 SLT 2026-10-10: this is MAINT-06's TWIN, not a new surface. ADR-013 §36
            names `user generates next race` in the same lifecycle MAINT-06 solved, so
            this reuses that card's anatomy exactly: one-time announcement, keyed off
            `plan_kind`, seen-state on the plan's own meta, rail + eyebrow + headline +
            one line + muted metric + primary and secondary.

            ⚠️ THE RAIL IS `--s-easy`, NOT MAINT-06's `--s-recov`, AND THE RULE IS
            GENERALISABLE: **the transition card's rail names the block that is ENDING.**
            A maintenance block IS recovery, so that card is recovery-green; a base-build
            block is fifteen weeks of easy aerobic running. Cloning the maintenance rail
            would have made the colour decorative at the second use.

            ⚠️ NO AIMark: rule-engine output, not model output.
            ⚠️ Copy comes from `lib/ui/handoverCopy.ts`, never assembled here, because a
            ternary in JSX cannot be called and hard rule 7 binds every string in it. */}
        {handover && (
          <div style={{ marginBottom: 'var(--space-4)' }}>
            <div style={{
              position: 'relative',
              background: 'var(--card)', boxShadow: 'var(--shadow-card)',
              borderRadius: 'var(--radius-lg)',
              padding: '16px 16px 12px 19px',
              border: '1px solid var(--line)',
              overflow: 'hidden',
            }}>
              <span style={{
                position: 'absolute', left: '8px', top: '16px', bottom: '16px',
                width: '3px', borderRadius: '2px', background: 'var(--s-easy)',
              }} />
              <div style={{ ...MICRO_LABELS.eyebrow, fontFamily: 'var(--font-ui)',
                color: 'var(--ink-2)', marginBottom: 'var(--space-2)' }}>
                {handover.eyebrow}
              </div>
              <div style={{
                fontFamily: 'var(--font-ui)', fontSize: '17px', fontWeight: 800,
                color: 'var(--ink)', letterSpacing: '-0.01em', marginBottom: 'var(--space-2)',
              }}>
                {checkpointConsent ? checkpointConsent.heading : handover.title}
              </div>
              {/* ⚠️ 14px, NOT the 13px this card's sibling uses. `appTypeScale.test.ts`
                  declares {10,11,12,14,15,17,20,26,44,56} and **13 is undeclared** — I
                  copied it from MAINT-06 and the gate caught the import of its debt
                  (243 vs a 242 baseline). The register is meant to FALL, so a new card
                  may not add to it. One pixel from its sibling, and nobody has seen
                  either on a device, so that difference is arithmetic and not an
                  observation. */}
              {(checkpointConsent ? checkpointConsent.why : handover.line) && (
                <p style={{
                  fontFamily: 'var(--font-ui)', fontSize: '14px', color: 'var(--ink-2)',
                  lineHeight: '1.45', margin: '0 0 10px',
                }}>
                  {checkpointConsent ? checkpointConsent.why : handover.line}
                </p>
              )}
              {/* The achievement, stated as fact. Absent rather than half-stated when the
                  block recorded no volumes. */}
              {!checkpointConsent && handover.metric && (
                <div style={{ ...MICRO_LABELS.sectionLabel, fontFamily: 'var(--font-ui)',
                  color: 'var(--mute)', marginBottom: 'var(--space-4)' }}>
                  {handover.metric}
                </div>
              )}
              {/* The consent screen's options, recommended first: the first is the primary action, the rest are
                  secondary, each its own label (`MODIFY-CONFIRM-DIFF-01`'s shape, Design Board amendment 7). */}
              {checkpointConsent ? checkpointConsent.options.map((o, i) => (
                <Button key={o.kind} variant={i === 0 ? 'primary' : 'secondary'} fullWidth
                  data-checkpoint-option={o.kind}
                  onClick={() => onCheckpointOption?.(o.kind)} disabled={handoverBusy}
                  style={{ marginBottom: '4px' }}>
                  {handoverBusy && i === 0 ? 'Building…' : o.label}
                </Button>
              )) : (
                <Button variant="primary" fullWidth
                  onClick={onBuildRacePlan} disabled={handoverBusy}
                  style={{ marginBottom: '4px' }}>
                  {handoverBusy ? 'Building…' : handover.primary}
                </Button>
              )}
              {/* The outcome, where the action was. `--warn`, never `--danger`:
                  a designed refusal is not an error state (§INV-DS-005). */}
              {handoverError && (
                <div style={{
                  // 14px, not 13: 13 is not in the app type scale's declared set
                  // (TYPESCALE-APP-GATE-01), and a new undeclared size is a new
                  // size whatever it looks like.
                  marginTop: 'var(--space-2)', fontFamily: 'var(--font-ui)',
                  fontSize: '14px', lineHeight: 1.5, color: 'var(--warn-strong)',
                }}>
                  {handoverError}
                </div>
              )}
              {handoverError && handoverAckLabel && onHandoverAcknowledge && (
                <Button variant="secondary" fullWidth
                  onClick={handoverBusy ? undefined : onHandoverAcknowledge}
                  disabled={handoverBusy} style={{ marginTop: 'var(--space-2)' }}>
                  {handoverAckLabel}
                </Button>
              )}
              <Button variant="secondary" fullWidth
                onClick={onDismissHandover} disabled={handoverBusy}>
                {handover.secondary}
              </Button>
            </div>
          </div>
        )}

        {showMaintTransition && (
          <div style={{ marginBottom: 'var(--space-4)' }}>
            <div style={{
              position: 'relative',
              background: 'var(--card)', boxShadow: 'var(--shadow-card)',
              borderRadius: 'var(--radius-lg)',
              padding: '16px 16px 12px 19px',
              border: '1px solid var(--line)',
              overflow: 'hidden',
            }}>
              <span style={{
                position: 'absolute', left: '8px', top: '16px', bottom: '16px',
                width: '3px', borderRadius: '2px', background: 'var(--s-recov)',
              }} />
              <div style={{ ...MICRO_LABELS.eyebrow, fontFamily: 'var(--font-ui)',
                color: 'var(--s-recov-strong)',
                marginBottom: 'var(--space-2)' }}>
                After the race
              </div>
              <div style={{
                fontFamily: 'var(--font-ui)', fontSize: '17px', fontWeight: 800,
                color: 'var(--ink)', letterSpacing: '-0.01em', marginBottom: 'var(--space-2)',
              }}>
                {(() => {
                  const src = (plan.meta as any).source_race_name as string | undefined
                  return src ? `That's ${src} done.` : "That's the race done."
                })()}
              </div>
              <p style={{
                fontFamily: 'var(--font-ui)', fontSize: '14px', color: 'var(--ink-2)',
                lineHeight: '1.45', margin: '0 0 10px',
              }}>
                Your body&apos;s still repairing. The plan&apos;s eased to base running while it does.
              </p>
              {maintWeekCount > 0 && (
                <div style={{ ...MICRO_LABELS.sectionLabel, fontFamily: 'var(--font-ui)',
                  color: 'var(--mute)', marginBottom: 'var(--space-4)' }}>
                  {maintDaysPerWeek} day{maintDaysPerWeek === 1 ? '' : 's'}/week · {maintWeekCount} week{maintWeekCount === 1 ? '' : 's'} · below your base, on purpose
                </div>
              )}
              <Button variant="primary" fullWidth
                onClick={onSeeMaintPlan} style={{ marginBottom: '4px' }}>
                See the plan
              </Button>
              <Button variant="secondary" fullWidth 
                onClick={onAckMaintTransition}>
                Got it
              </Button>
            </div>
          </div>
        )}

        {/* MAINT-07 — §75 Phase 3. In the block's final weeks the card changes
            register: it takes back the recovery-green rail and the "After the
            race" eyebrow it opened the chapter with (the transition card, above),
            so the block closes in the same voice that opened it — the app coming
            back, not a card appearing. Rule-engine copy → NO AIMark. When the PAID
            debrief is present it owns the card instead (CoachByline + moss rail);
            never both marks at once — provenance stays unambiguous. */}
        {showMaintCard && (
          <div style={{ marginBottom: 'var(--space-4)' }}>
            <div style={{
              position: 'relative',
              background: 'var(--card)', boxShadow: 'var(--shadow-card)',
              borderRadius: 'var(--radius-lg)',
              padding: (maintDebrief || maintReengagement) ? '14px 16px 10px 19px' : '14px 16px 10px',
              border: '1px solid var(--line)',
              overflow: 'hidden',
            }}>
              {maintDebrief ? (
                <>
                  {/* Moss left rail — canonical AI-card signal (Pattern 16b) */}
                  <span style={{
                    position: 'absolute', left: '8px', top: '14px', bottom: '34px',
                    width: '3px', borderRadius: '2px', background: 'var(--moss)',
                  }} />
                  <div style={{ marginBottom: 'var(--space-2)' }}>
                    <CoachByline color="moss" role="Maintenance" />
                  </div>
                  <p style={{
                    fontFamily: 'var(--font-ui)', fontSize: '14px', color: 'var(--ink-2)',
                    lineHeight: '1.45', margin: '0 0 10px',
                  }}>
                    {maintDebrief}
                  </p>
                </>
              ) : (
                <>
                  {maintReengagement && (
                    <>
                      {/* Recovery-green rail — the transition card's rail, returning */}
                      <span style={{
                        position: 'absolute', left: '8px', top: '14px', bottom: '34px',
                        width: '3px', borderRadius: '2px', background: 'var(--s-recov)',
                      }} />
                      <div style={{ ...MICRO_LABELS.eyebrow, fontFamily: 'var(--font-ui)',
                        color: 'var(--s-recov-strong)',
                        marginBottom: 'var(--space-2)' }}>
                        After the race
                      </div>
                    </>
                  )}
                  {/* The week's own theme — rule-engine copy, already phase-correct
                      (§75 voice register). Phase 3 weeks carry PHASE3_THEME, so the
                      closing line needs no separate string. Replaces a hardcoded
                      "…while you decide what's next", which was forward-goal
                      language during Phase 1, where §75 forbids it. */}
                  <p style={{
                    fontFamily: 'var(--font-ui)',
                    fontSize: '14px',
                    color: 'var(--ink-2)',
                    lineHeight: '1.4',
                    margin: '0 0 10px',
                  }}>
                    {/* COACH-INTRO-TOKEN-01 — a week theme can be AI-written
                        (`/api/post-race-reshape` writes `enrichment.theme`), so it
                        can carry an unresolved `{{token}}`. Through the owner. */}
                    {renderPlanProse(
                      maintThemeLine,
                      planProseContext(plan.meta),
                      t => convertDistanceString(t, preferredUnits),
                    ) || 'Base running.'}
                  </p>
                </>
              )}
              <Button variant="secondary" fullWidth 
                onClick={onDismissMaintCard}>
                Dismiss
              </Button>
            </div>
          </div>
        )}

        {/* CA-03: post-race "what next" goal ladder — sequenced next goals that
            seed the wizard. Rule-engine output (no AIMark).
            MAINT-07: when a maintenance block exists, this is held until its §75
            Phase 3 window (gate: `nextGoalGateOpen`) so it never lands beside the
            "plan's eased to base running" announcement, and never asks for a
            racing decision while the runner is still repairing. */}
        {nextGoalData && (
          <div style={{ marginBottom: 'var(--space-4)' }}>
            <NextGoalCard
              achievement={nextGoalData.achievement}
              options={nextGoalData.options}
              onPick={(opt) => onPickNextGoal?.(opt)}
              onDismiss={() => onDismissNextGoal?.()}
            />
          </div>
        )}

        {/* Pending adjustment — above coach note, prominent position.
            TD-READY: readiness-signal adjustments render as a permission
            pill instead of the generic confirm/revert banner — "ease the
            session" reads as permission, not as system-please-confirm.
            Other adjustment triggers (load_spike, fatigue, etc.) keep the
            existing banner. */}
        {/* STRENGTH-RECOVERY-01 (Design Board 2026-10-18) — ONE card a day: the run's ease, the lift's,
            or both. A strength-only day has no pending row, so it shows on the route's reading. */}
        {recoveryStrength && pendingAdjustment?.trigger_type !== 'readiness_signal' && (
          <TdReadyHero adjustment={null} detail={readinessData?.detail ?? null} signals={readinessData?.signals ?? null}
            strengthSession={recoveryStrength} strengthDate={todayIso} onStrengthAnswer={strength?.onRecoveryAnswer} units={preferredUnits} />
        )}
        {pendingAdjustment && (
          pendingAdjustment.trigger_type === 'readiness_signal' ? (
            <TdReadyHero
              adjustment={pendingAdjustment}
              detail={readinessData?.detail ?? null}
              strengthSession={recoveryStrength}
              strengthDate={todayIso}
              onStrengthAnswer={strength?.onRecoveryAnswer}
              units={preferredUnits}
              onConfirmed={onAdjustmentConfirmed}
              onReverted={onAdjustmentReverted}
            />
          ) : (
            <div style={{ marginBottom: 'var(--space-4)' }}>
              <AdjustmentBanner key={pendingAdjustment.id}
                adjustment={pendingAdjustment}
                onConfirmed={onAdjustmentConfirmed}
                onReverted={onAdjustmentReverted}
                preferredUnits={preferredUnits}
              />
            </div>
          )
        )}

        {/* Coach note — paid/trial only. Free users see no coach card.
            AI note (cached daily) preferred; rule-based fallback when AI is
            unavailable so paid users always see something.
            While the fetch is in flight (coachNoteSettled = false) we show a
            skeleton so the rule-based copy never flashes before the AI note. */}
        {checkpointLine && (
          <div style={{ marginBottom: 'var(--space-5)' }}>
            {/* Rule-engine copy, the founder's words (`checkpointCopy.ts`): no AIMark. */}
            <CoachNoteBlock label="CHECKPOINT">{checkpointLine}</CoachNoteBlock>
          </div>
        )}
        <Reveal name="coach-note" shown={showCoachNote}>
        {!checkpointLine && hasPaidAccess && (() => {
          if (!coachNoteSettled) {
            return (
              <div style={{ marginBottom: 'var(--space-5)' }}>
                <div style={{
                  background: 'var(--warn-bg)',
                  borderRadius: '14px',
                  padding: '16px 18px',
                }}>
                  <div style={{ height: '8px', width: '48px', background: 'var(--warn)', opacity: 0.25, borderRadius: '4px', marginBottom: 'var(--space-3)' }} />
                  <div style={{ height: '10px', background: 'var(--warn)', opacity: 0.12, borderRadius: '4px', marginBottom: 'var(--space-2)', animation: 'ai-mark-pulse 1.6s ease-in-out infinite' }} />
                  <div style={{ height: '10px', width: '70%', background: 'var(--warn)', opacity: 0.12, borderRadius: '4px', animation: 'ai-mark-pulse 1.6s ease-in-out infinite' }} />
                </div>
              </div>
            )
          }
          const ruleNote = getPlanCoachNote()
          const coachLabel = weekPhaseLabel ?? 'COACH'
          if (dailyCoachNote) {
            return (
              <div style={{ marginBottom: 'var(--space-5)' }}>
                <CoachNoteBlock label={coachLabel} aiGenerated onChipClick={onOpenCoach}>
                  {dailyCoachNote}
                </CoachNoteBlock>
              </div>
            )
          }
          if (heavyFatigue) {
            return (
              <div style={{ marginBottom: 'var(--space-5)' }}>
                <CoachNoteBlock label="COACH">
                  Heavy trend. {ruleNote ? `${ruleNote} ` : ''}Ease it back today.
                </CoachNoteBlock>
              </div>
            )
          }
          return (
            <div style={{ marginBottom: 'var(--space-5)' }}>
              <CoachNoteBlock label={coachLabel}>
                {ruleNote}
              </CoachNoteBlock>
            </div>
          )
        })()}
        </Reveal>
      </div>

      {/* ── DATE STRIP ───────────────────────────────────────────────── */}
      <DateStrip
        sessions={sessions}
        completions={completions}
        selectedKey={selectedKey}
        onSelect={setSelectedKey}
        strengthDots={strengthDots}
      />

      {/* ── HOLD THE ZONE ──────────────────────────────────────────────
          First daily use of BRAND.voiceAnchor in the product UI. Renders
          only when today is a zone-bearing run session (skipped on rest /
          strength / cross-train). Names the zone explicitly without
          hijacking the hero's poetic slot. */}
      {showSessionHero && !runDone && !runSkipped && !drawsRun && selectedSession && (() => {
        const dz = displayZonesForSession(selectedSession)
        if (!dz) return null
        return (
          <div style={{
            padding: '0 16px',
            marginTop: 'var(--space-3)',
            display: 'flex', alignItems: 'center', gap: 'var(--space-2)',
          }}>
            <span style={{
              width: '6px', height: '6px', borderRadius: '50%',
              background: 'var(--moss)',
              animation: 'ai-mark-pulse 2.4s ease-in-out infinite',
              flexShrink: 0,
            }} />
            <span style={{
              fontFamily: 'var(--font-ui)', color: 'var(--moss-strong)', ...MICRO_LABELS.eyebrow,
            }}>
              Hold the zone · {dz.rangeLabel}{selectedSession.today ? ' today' : ''}
            </span>
          </div>
        )
      })()}

      {/* ── TODAY'S SESSION ──────────────────────────────────────────── */}
      <div style={{ padding: '16px 16px 0' }}>

        {/* Section label */}
        {showSessionHero && selectedSession && (
          <>
            {!runDone && !runSkipped && !drawsRun && <div style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: 'var(--space-3)',
            }}>
              <span style={{
                fontFamily: 'var(--font-ui)',
                ...MICRO_LABELS.eyebrow,
                color: 'var(--mute)',
              }}>
                {selectedSession.today ? "Today's session" : selectedSession.day}
              </span>
              {/* Right metric: zone or type */}
              {(selectedSession.zone || selectedSession.type !== 'rest') && (
                <span style={{
                  fontFamily: 'var(--font-ui)',
                  fontSize: '10px',
                  color: 'var(--mute)',
                }}>
                  {selectedSession.zone ?? getSessionLabel(selectedSession)}
                </span>
              )}
            </div>}

            {/* R25 Cut #2 — pre-run band. Shows cohort stats for similar past
                runs when the user is about to head out. PAID, today only.
                Formula-derived: no AIMark. Absent when < 3 similar runs.
                TD-READY (Decision #3): hides when a readiness-signal pending
                adjustment exists. Both want this real-estate; readiness wins
                because permission > confirmation on a cooked morning.
                TD-CLOSE: also hides when today is done — pre-run guidance
                is irrelevant after the run. */}
            {/* TD-READY steady chip — the calm/positive half of fresh/steady/
                cooked. Renders ONLY when: paid, today is selected, today's
                session is eligible (route returns detail only for quality/
                long/intervals/tempo), no cooked adjustment firing (TdReadyHero
                gets that), today isn't done, baseline exists. Tap to expand
                the numbers (RHR / HRV / sleep vs baseline). Rule-derived,
                no AIMark per Pattern 16 provenance. */}
            {hasPaidAccess
              && selectedSession.today
              && pendingAdjustment?.trigger_type !== 'readiness_signal'
              && !completions[selectedCompletionKey]?.status
              && selectedSession.type !== 'rest'
              && readinessData
              && !readinessData.adjustment
              && (readinessData.reason === 'all_clear' || readinessData.reason === 'no_trigger')
              && readinessData.detail
              && <ReadinessSteadyChip detail={readinessData.detail} />
            }

            {hasPaidAccess && selectedSession.today && pendingAdjustment?.trigger_type !== 'readiness_signal' && !completions[selectedCompletionKey]?.status && selectedSession.type !== 'rest' && (
              preRunBandLoading
                ? <PreRunBandCard state="skeleton" />
                : preRunBand
                ? <PreRunBandCard state="live" cohort={preRunBand} sessionType={preRunRole} />
                : null
            )}

            {/* Session card.
                Pace fallback chain: plan-baked pace_target → live aerobicPace
                (computed from Strava history) → '—' placeholder while Strava
                runs are still loading and an aerobic pace is expected. The
                placeholder reserves the slot so the detail line doesn't
                reflow when aerobicPace lands a beat later. */}
            {runDone ? (() => {
              const run: any = linkedRun(selectedComp, stravaRuns)
              // HR-SYNC-02: a watch run whose heart rate has not arrived says so, instead of leaving a silent gap.
              const pending = selectedComp?.apple_health_uuid && run?.source === 'apple_health'
                ? classifyHrPending({ source: run.source, avg_hr: doneFacts.avgHr ?? run.average_heartrate ?? null, start_date: run.start_date ?? null, moving_time_s: run.moving_time ?? null }, new Date())
                : null
              const hrState = pending === 'pending' || pending === 'fallback' ? pending : null
              // The pace unit is split from its number so it can sit quieter beside it.
              const [pace, paceUnit] = doneFacts.pace?.split('/') ?? []
              const stats: DoneStat[] = [
                ...(doneFacts.time ? [{ label: 'Time', value: doneFacts.time }] : []),
                ...(pace ? [{ label: 'Pace', value: pace, unit: `/${paceUnit}` }] : []),
                ...(doneFacts.avgHr ? [{ label: 'Avg HR', value: String(doneFacts.avgHr), unit: ' bpm' }] : []),
              ]
              // The scale stays for the visit it was answered in, so a wrong tap can be put right; after that it is a fact.
              const tapped = effortTapped?.key === selectedCompletionKey
              const asks = !!selectedSession.today && (tapped || effortError || selectedComp?.rpe == null)
              const activityName = selectedComp?.strava_activity_id ? selectedComp?.strava_activity_name : null
              return (
                <DoneSessionCard
                  kicker={doneKicker(doneFacts.ranOn ?? selectedSession.rawDate, now)}
                  title={doneTitle(selectedSession.title)}
                  colour={getSessionColor(selectedSession)}
                  strength={isStrengthDay}
                  value={doneFacts.distance ?? plannedValue}
                  note={!doneFacts.distance ? 'planned' : doneFacts.reported ? DISTANCE_REPORTED_LABEL : null}
                  sub={activityName && <><span aria-hidden="true" style={{ color: 'var(--strava)' }}>●</span> via Strava · {activityName}</>}
                  stats={stats}
                  effort={asks ? null : doneEffortLine(selectedComp)}
                  eased={isEasedForRecovery(selectedSession) ? <EasedMark /> : undefined}
                  onOpen={onOpenSession && openSelected}
                >
                  {hrState && (
                    <div style={{ marginTop: 'var(--space-3)' }}>
                      <HrPendingStatusRow state={hrState} size="sm" isRetrying={retryingForHrUuid === selectedComp.apple_health_uuid}
                        onRetry={hrState === 'fallback' ? () => handleHrRetry(selectedComp.apple_health_uuid) : undefined} />
                    </div>
                  )}
                  {/* TODAY-ONE-TAP-EFFORT-01 — the same scale and record as the session screen; nothing waits on it. */}
                  {asks && (
                    <div data-today-effort style={{ marginTop: 'var(--space-3)', paddingTop: 'var(--space-3)', borderTop: '1px solid var(--line)' }}>
                      <RPEScale label="How hard did it feel?" value={tapped ? effortTapped!.rpe : selectedComp?.rpe ?? null} onChange={n => { void rateEffort(n) }} />
                      {effortError && <InlineError>Didn&apos;t save. Tap it again.</InlineError>}
                    </div>
                  )}
                </DoneSessionCard>
              )
            })() : runSkipped ? (
              <DoneSessionCard
                skipped
                kicker={doneKicker(selectedSession.rawDate, now, 'Skipped')}
                title={doneTitle(selectedSession.title)}
                colour={getSessionColor(selectedSession)}
                strength={isStrengthDay}
                value={plannedValue}
                note="planned"
                reason={selectedComp?.skip_reason}
                onOpen={onOpenSession && openSelected}
              />
            ) : (() => {
              const expectsAerobicPace = (selectedSession.type === 'easy' || selectedSession.type === 'run') && !selectedSession.pace_target
              // PACE-UNITS-01 — same conversion, same reason, before the ceiling helper.
              const rawPaceForDetail = convertPaceString(selectedSession.pace_target, preferredUnits)
                ?? (expectsAerobicPace ? aerobicPace : null)
                ?? (expectsAerobicPace && stravaLoading ? '—' : null)
              // CD-11 / §12 — an easy run's pace is a ceiling, not a window.
              const paceForDetail = easyPaceAsCeiling(rawPaceForDetail, selectedSession.type)
              // Route HR through `getSessionHRDisplay`, which §84 requires to read the
              // PRESCRIPTION. ⚠️ The detail line below prints `selectedSession.zone` beside
              // this string, so passing the type here printed `Zone 4–5 · 151–163 bpm` on the
              // app's primary screen (EFFORT-GOVERNED-HR-DISPLAY-01) — the same contradiction
              // `sameWeekZoneHrCoherent.test.ts` guards on the marketing site.
              const liveHrStr = getSessionHRDisplay(
                selectedSession,
                restingHR ?? null,
                maxHR ?? null,
                zone2Ceiling ?? undefined,
              )
              const finish = longRunFinishLine(selectedSession.lr_segment_pace, preferredUnits)
              if (drawsRun) {
                const leadsWithTime = heroMetric === 'duration' ? !!selectedSession.duration_mins : selectedSession.distance == null
                return (
                  <TodayRunCard
                    title={doneTitle(selectedSession.title)}
                    colour={getSessionColor(selectedSession)}
                    value={leadsWithTime ? formatDuration(selectedSession.duration_mins)
                      : formatDistance(selectedSession.distance, preferredUnits, { exact: selectedSession.type === 'race' })}
                    time={runCardTime(selectedSession as Session, leadsWithTime, plan.meta?.goal_pace_per_km)}
                    shape={runCardShape(selectedSession as Session, plan.meta?.goal_pace_per_km)}
                    zone={displayZonesForSession(selectedSession)?.rangeLabel}
                    target={[liveHrStr ? `${liveHrStr} bpm` : null, paceForDetail].filter(Boolean).join(' · ')}
                    finish={finish}
                    runWalk={runWalkLine(selectedSession.run_walk_strategy)}
                    eased={isEasedForRecovery(selectedSession) ? <EasedMark /> : undefined}
                    tall={!selectedSession.today}
                    onOpen={openSelected}
                  />
                )
              }
              return (
            <SessionCard
              type={selectedSession.type}
              role={selectedSession.role}
              catalogueId={selectedSession.catalogue_id}
              name={selectedSession.title}
              detail={[
                selectedSession.zone,
                liveHrStr ? `${liveHrStr} bpm` : undefined,
                paceForDetail,
              ].filter(Boolean).join(' · ') || undefined}
              segment={finish ?? undefined}
              distanceKm={selectedSession.distance}
              units={preferredUnits}
              metric={resolveSessionMetric(weekNum, selectedSession.key, selectedSession.primary_metric, sessionMetricOverrides, preferredMetric)}
              durationMin={selectedSession.duration_mins}
              eased={isEasedForRecovery(selectedSession)}
              state={selectedSession.today ? 'current' : 'future'}
              onClick={openSelected}
            />
              )
            })()}

            {/* TODAY-UNLINKED-RUN-CARD-01 (Design Board 2026-12-10) — the run we think this was, not linked yet:
                muted and dashed so it never reads as a second session. It is evidence, not a second control:
                the "Log this run" button below opens it in the session screen to confirm (one action). */}
            {todayAutoMatch && !completions[selectedCompletionKey]?.status && (() => {
              const act: any = todayAutoMatch.activity
              const p = runStatParts(typeof act.distance === 'number' ? act.distance / 1000 : null, act.moving_time, preferredUnits)
              const facts = [p.distance, p.time, p.pace].filter(Boolean).join(' · ')
              const when = unlinkedRunWhen(act.start_date, selectedSession.rawDate)
              return (
                <div data-unlinked-run style={{
                  marginTop: 'var(--space-2)', border: UNLINKED_RUN_EDGE, borderRadius: 'var(--radius-md)',
                  padding: '10px 14px', fontFamily: 'var(--font-ui)',
                }}>
                  {/* ACTIVITY-NAME-WRITER-01: a runner's own title when there is one; otherwise the facts lead. */}
                  <div style={{ ...MICRO_LABELS.eyebrow, color: 'var(--mute)' }}>{unlinkedRunKicker(when)}</div>
                  {runnerAuthoredTitle(act.source, act.name) && (
                    <div style={{ fontSize: '14px', fontWeight: 600, color: 'var(--ink-2)', marginTop: '2px' }}>{runnerAuthoredTitle(act.source, act.name)}</div>
                  )}
                  {facts && <div style={{ fontSize: '14px', fontWeight: 600, color: 'var(--ink-2)', marginTop: '2px', fontVariantNumeric: 'tabular-nums' }}>{facts}</div>}
                </div>
              )
            })()}

            {/* Zone bar — 5-segment strip under the session card. Reinforces
                "you are here" in the 5-zone arc. No labels on Today (this is
                glance-only); Session Detail's prescription card carries the
                labelled version. Renders only for zone-bearing sessions. */}
            {!runDone && !runSkipped && !drawsRun && (() => {
              const dz = displayZonesForSession(selectedSession)
              if (!dz) return null
              return <ZoneBar activeZones={dz.zones} style={{ marginTop: 'var(--space-3)' }} />
            })()}

            {/* Primary CTA — only on today's session if not yet done.
                🔴 NOT DOCKED, AND THAT IS A MEASURED REVERSAL (TODAY-CTA-CLEARANCE-01,
                reverted 2026-09-25 within the hour). `position: sticky` pinned this
                button above the nav, which cleared it — and with Today's real content
                height the pin lands at 685-736 while the session card is at 760-852,
                **entirely below the fold**. The CTA floated over empty ground 167px
                ABOVE the card it refers to. Founder: *"we've moved the log session
                button too close to the session with spacing. It looks awful."*

                ⚠️ THE LESSON IS ABOUT WHICH ACTIONS CAN DOCK. A sticky primary works
                for a GLOBAL action — a form's submit, a sheet's apply — where the
                button means "finish this screen". This one means "log THAT session",
                so it is bound to the card above it, and detaching it breaks the
                sentence. Clearance is still owed; docking is not the way to pay it. */}
            {/* 🔴 LOG-ONE-INTENTION-01 — ONE BUTTON. It was two: "Log this
                session" (moss) and "Log manually" (white), which the founder
                read as an unexplained choice — *"We have a Log manually CTA. Do
                we actually need that? … It doesn't make that clear."*

                They were never a choice. "Log manually" did not log an EXTRA
                run; it logged the SAME prescribed session without a device.
                So the question the runner was being asked — match or manual? —
                is one the app can answer, and now does, above.

                ⚠️ THE TAP COUNT DOES NOT GET WORSE FOR ANYONE, and that is the
                condition this whole collapse turned on. No match goes STRAIGHT
                to manual entry, exactly as "Log manually" did: one tap, same as
                before. A match goes to the session screen, where the run is
                named and confirmed. There is deliberately no "we could not find
                a run" screen in between — that would tax the runner whose runs
                never reach HealthKit (ADR-011 §5) for our failure to find them.

                "run", not "session": the runner ran. `session` is the engine's
                noun. */}
            {(selectedSession.today || selectedSession.rawDate < now)
              && !completions[selectedCompletionKey]?.status && (
              <Button variant="primary" fullWidth
                onClick={() => {
                  if (todayAutoMatch) {
                    onOpenSession?.({
                      ...selectedSession,
                      rawDate: selectedSession.rawDate.toISOString(),
                      completion: completions[selectedCompletionKey],
                      isPast: !selectedSession.today,
                      isFuture: false,
                      weekN: weekNum,
                      openedBy: 'log',
                    })
                    return
                  }
                  setShowManualLog(true)
                }} style={{ marginTop: 'var(--space-3)' }}>
                Log this run
              </Button>
            )}
            {/* Quiet, because not doing it is not a peer of doing it (RUN-ACTIONBAR-GROUND-01). */}
            {mayAsk && isRunDay && onDidNotRun && (
              <Button variant="quiet" fullWidth style={{ marginTop: 'var(--space-1)' }}
                onClick={didNotRun}>
                {otherAnswered ? DID_NOT_DO : DID_NOT_RUN}
              </Button>
            )}
            {unsavedHere && (
              <InlineError align="center" style={{ marginTop: 'var(--space-1)' }}>That didn&apos;t save. Try again.</InlineError>
            )}

            {/* SESSION-SLOTS-01 (Design Board) — the other run of a double: the same compact
                SessionCard row as strength's second session, under its AM / PM eyebrow, and the
                spacing advice said ONCE, on the double day only. No second hero, no second CTA. */}
            {companion && companionEntry && (
              <div style={{ marginTop: 'var(--space-3)' }}>
                <div data-slot={companion.slot ?? undefined} style={{ ...MICRO_LABELS.eyebrow, fontFamily: 'var(--font-ui)', color: 'var(--mute)', marginBottom: 'var(--space-1)' }}>
                  {SLOT_LABEL[(companion.slot ?? 'pm') as 'am' | 'pm']}
                </div>
                <SessionCard
                  type={companionEntry.type}
                  role={companionEntry.role}
                  catalogueId={companionEntry.catalogue_id}
                  name={companionEntry.title}
                  distanceKm={companionEntry.distance}
                  units={preferredUnits}
                  metric={resolveSessionMetric(weekNum, companionEntry.key, companionEntry.primary_metric, sessionMetricOverrides, preferredMetric)}
                  durationMin={companionEntry.duration_mins}
                  state={completions[companionEntry.key]?.status === 'complete' ? 'done'
                    : completions[companionEntry.key]?.status === 'skipped' ? 'skipped' : 'future'}
                  onClick={() => onOpenSession?.({
                    ...companionEntry,
                    rawDate: companionEntry.rawDate.toISOString(),
                    completion: completions[companionEntry.key],
                    isPast: companionEntry.rawDate < now && !companionEntry.today,
                    isFuture: !companionEntry.today && companionEntry.rawDate > now,
                    weekN: weekNum,
                  })}
                />
                <div style={{ fontFamily: 'var(--font-ui)', fontSize: '12px', color: 'var(--mute)', marginTop: 'var(--space-2)', lineHeight: 1.4 }}>
                  {doubleAdvice()}
                </div>
              </div>
            )}

            {/* STRENGTH-APP-01 (A) — the second session on a run day: one compact row,
                the after-run gap said once, here. No zone, no hero, no second CTA. */}
            {strengthToday && strength && (
              <div style={{ marginTop: 'var(--space-3)' }}>
                <SessionCard
                  type="strength"
                  name={strengthSessionTitle(strengthToday)}
                  eased={isEasedForRecovery(strengthToday)}
                  detail={strengthToday.after_quality_run ? STRENGTH_AFTER_RUN_LINE : undefined}
                  durationMin={strengthToday.estimated_minutes}
                  metric="duration"
                  state={strengthStatus === 'done' ? 'done' : strengthStatus === 'skipped' ? 'skipped' : 'future'}
                  onClick={() => strength.onOpen(strengthToday)}
                />
              </div>
            )}
          </>
        )}

        {/* STRENGTH-APP-01 (A) — a no-run day that holds a strength session IS a training
            day: the strength session takes the session slot and the rest card does not
            render. Logging sits here exactly as "Log this run" does on a run day. */}
        {(strengthDone || strengthSkipped) && strengthToday && strength && selectedSession && (() => {
          const training = trainingParts(sessionParts(strengthToday))
          return (
            <DoneSessionCard
              skipped={strengthSkipped}
              kicker={doneKicker(selectedSession.rawDate, now, strengthSkipped ? 'Skipped' : 'Done')}
              title={strengthSessionTitle(strengthToday)}
              colour={getSessionColor({ type: 'strength' })}
              strength
              value={fmtDurationMins(strengthToday.estimated_minutes)}
              note="planned"
              sub={strengthToday.kind !== 'mobility' && training.length > 0 ? sessionShapeLine(training) : null}
              eased={!strengthSkipped && isEasedForRecovery(strengthToday) ? <EasedMark /> : undefined}
              onOpen={() => strength.onOpen(strengthToday)}
            />
          )
        })()}

        {strengthOnly && !strengthDone && !strengthSkipped && strengthToday && strength && selectedSession && (
          <>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 'var(--space-3)' }}>
              <span style={{ fontFamily: 'var(--font-ui)', ...MICRO_LABELS.eyebrow, color: 'var(--mute)' }}>
                {selectedSession.today ? "Today's session" : selectedSession.day}
              </span>
            </div>
            <SessionCard
              type="strength"
              name={strengthSessionTitle(strengthToday)}
              eased={isEasedForRecovery(strengthToday)}
              durationMin={strengthToday.estimated_minutes}
              metric="duration"
              state={selectedSession.today ? 'current' : 'future'}
              onClick={() => strength.onOpen(strengthToday)}
            />
            {(selectedSession.today || selectedSession.rawDate < now) && !strengthStatus && (
              <Button variant="primary" fullWidth onClick={() => void strength.onSetStatus(strengthToday.date!, 'done')} style={{ marginTop: 'var(--space-3)' }}>
                Mark complete
              </Button>
            )}
          </>
        )}

        {unsaved && !unsavedHere && (
          <InlineError style={{ marginTop: 'var(--space-3)', marginBottom: 'var(--space-3)' }}>{DAY_LABELS[unsaved.day] ?? 'That day'}&apos;s answer didn&apos;t save.</InlineError>
        )}

        {/* Rest day — show RestDayCard */}
        {!showSessionHero && !strengthOnly && (
          <RestDayCard
            ran={restRun ? extraRunCards : undefined}
            onLogRun={() => setShowOffPlanLog(true)}
            session={selectedSession}
            nextSession={nextRunSession}
            weekPhase={(currentWeek as any).phase}
            weekType={(currentWeek as any).type}
            fitnessLevel={fitnessLevel}
            firstName={firstName}
            onStrengthInvite={onStrengthInvite && showsStrengthInvite(sessions, selectedKey) ? onStrengthInvite : undefined}
          />
        )}

        {extraRuns.length > 0 && !restRun && <div style={{ marginTop: 'var(--space-3)' }}>{extraRunCards}</div>}

        {/* Up next: the one decision left once today is closed. A line, not a control. */}
        {upNext && (
          <div data-up-next style={{ marginTop: 'var(--space-5)', fontFamily: 'var(--font-ui)' }}>
            <div style={{ ...MICRO_LABELS.eyebrow, color: 'var(--mute)', marginBottom: 'var(--space-2)' }}>Up next</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', fontSize: '15px' }}>
              <span aria-hidden="true" style={{ width: '8px', height: '8px', borderRadius: '50%', background: upNext.colour, flexShrink: 0 }} />
              <span style={{ flex: 1, minWidth: 0, fontWeight: 600, color: 'var(--ink)' }}>{upNext.title}</span>
              <span style={{ fontSize: '14px', color: 'var(--mute)' }}>{upNext.when}</span>
            </div>
          </div>
        )}

      </div>

      {/* ── RETROACTIVE RPE NUDGES (POST-RUN-01) ─────────────────────── */}
      {/* For paid users only — sessions auto-linked from Strava that the user
       *  never came back to rate. One subtle row per missing RPE; tap routes
       *  to PostRunScreen so they can add it now. Capped at 3. */}
      {hasPaidAccess && nudgesShown.length > 0 && onOpenPostRun && (
        <div style={{ padding: '12px 16px 0', display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
          {nudgesShown.map(nudge => {
            // SESSION-DIST-UNITS-01 — km with a "mi"/"K" suffix, unconverted.
            const distLabel = nudge.distKm != null
              ? (formatDistance(nudge.distKm, preferredUnits, { exact: true }) ?? 'run')
              : 'run'
            return (
              <Button variant="secondary" fullWidth 
                key={`${nudge.weekN}-${nudge.dayKey}`}
                onClick={() => onOpenPostRun({
                  session: { ...nudge.session, key: nudge.dayKey, day: nudge.dayName, weekN: nudge.weekN },
                  weekN:   nudge.weekN,
                  pendingActivityId: null,  // already linked
                  linkedActivity: nudge.stravaActivityName ? {
                    name: nudge.stravaActivityName,
                    km:   nudge.distKm,
                  } : null,
                })}>
                <span aria-hidden="true" style={{
                  width: '6px', height: '6px', borderRadius: '50%',
                  background: 'var(--moss)', flexShrink: 0,
                }} />
                <span style={{
                  flex: 1, minWidth: 0,
                  fontFamily: 'var(--font-ui)', fontSize: '14px', fontWeight: 600,
                  color: 'var(--ink-2)', lineHeight: 1.4,
                }}>
                  Tell {BRAND.coachName} how {nudge.dayName}&apos;s {distLabel} felt
                </span>
                <span aria-hidden="true" style={{
                  fontFamily: 'var(--font-ui)', fontSize: '14px',
                  color: 'var(--moss-strong)', fontWeight: 600, flexShrink: 0,
                }}>
                  →
                </span>
              </Button>
            )
          })}
        </div>
      )}

      {/* ── VOICE ANCHOR STRIP (ZONE-VIS-02) ─────────────────────────────
          Replaces the Today-screen RestraintCard. The discipline NUMBER now
          lives on Coach (where retrospection belongs); Today keeps the
          discipline RHETORIC — a single moss line that anchors the day's
          job. Source: BRAND.voiceAnchor ("Hold the zone."). No card chrome:
          the strip earns presence through typography, not borders. */}
      {!selectedSettled && !pastOpen && <div style={{ padding: '18px 16px 0' }}>
        <div
          style={{
            fontFamily: 'var(--font-ui)',
            fontSize: '14px',
            fontWeight: 600,
            color: 'var(--moss-strong)',
            letterSpacing: '-0.005em',
            lineHeight: 1.3,
          }}
        >
          {BRAND.voiceAnchor}
        </div>
      </div>}

      {/* ── ATTRIBUTION (OPS-ATTRIB-01) ───────────────────────────────────
          LAST on the screen, by ruling. Silvanto: "today's job is the next
          decision; this is admin." It sits below the closing voice moment
          rather than interrupting it, and is visually inert so it cannot
          compete with the Moss line above. */}
      {attributionRow}

      {/* "Done this week" retrospective list removed — it duplicated the Plan
          calendar (which shows completed/skipped state per session) and added a
          second, review-shaped job to a present-moment screen. Today's own
          completion still shows via the hero card's `done` state above. */}

      {/* LOG-OFFPLAN-02 — no sessionKey, no sessionName, no planned distance.
          The modal's `offPlan` branch writes the activity row and nothing else. */}
      {showOffPlanLog && (
        <ManualRunModal
          weekN={weekNum}
          sessionKey={null}
          offPlan
          sessionDate={offPlanLogDate(selectedSession?.rawDate, new Date())}
          preferredUnits={preferredUnits}
          onClose={() => setShowOffPlanLog(false)}
          onSaved={() => { setShowOffPlanLog(false); onManualSaved?.() }}
        />
      )}

      {/* Manual log modal */}
      {showManualLog && (
        <ManualRunModal
          weekN={weekNum}
          // MANUAL-LOG-SAME-DATE-01 — the SELECTED session's key, the one the
          // button above gates on. It was `today ? key : null`, from when the
          // button showed on today only; once it opened to past days, a null
          // key fell back to TODAY's slot while the date stayed the selected
          // day's, so Monday's run logged on Friday completed Friday's session.
          sessionKey={selectedCompletionKey || null}
          sessionDate={selectedSession?.rawDate ?? null}
          preferredUnits={preferredUnits}
          onClose={() => setShowManualLog(false)}
          onSaved={() => { setShowManualLog(false); onManualSaved?.() }}
          sessionName={selectedSession?.title}
          plannedSession={selectedSession ?? undefined}
          plannedDistanceKm={selectedSession?.distance}
        />
      )}

      {/* Smoke tracker removed per brand-product-alignment v2 */}

    </div>
  )
}
