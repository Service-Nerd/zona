'use client'

import { useRef, useState } from 'react'
import { MICRO_LABELS } from '@/components/shared/microLabels'
import Sheet from '@/components/shared/Sheet'
import Button from '@/components/ui/Button'
import RunStatCard from '@/components/shared/RunStatCard'
import { isRunSessionType, sessionDisplayLabel, SKIP_REASONS, type SkipReason } from '@/lib/engine/client'
import { runnerAuthoredTitle } from '@/lib/health/activityTitle'
import { DISTANCE_REPORTED_LABEL } from '@/components/shared/AddDistanceRow'
import { runDistance } from '@/lib/health/runDistance'
import { formatDate, type DistanceUnits } from '@/lib/format'
import { DID_NOT_DO, doneTitle, OPEN_DAY, PAST_HERO } from '@/lib/ui/doneDay'
import type { HeldRun } from '@/lib/ui/openDayAsk'

/** A reason tapped this soon after the reasons appear was aimed at the button they replaced. */
const DOUBLE_TAP_MS = 400

export const SKIP_QUESTION = 'What got in the way?'

export const DAY_LABELS: Record<string, string> = {
  mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday',
  fri: 'Friday', sat: 'Saturday', sun: 'Sunday',
}

/** A past session nobody has answered. The one place its reasons are asked: raised when the app opens, and by *I didn't
 *  run*. It never says "missed", because we do not know that (MISSED-SHEET-HAS-RUN-01, Design Board 2026-12-27). */
export default function MissedSessionSheet({
  day, session, asked = false, run = null, other = false, units = 'km', onSkip, onDidIt, onDismiss,
}: {
  day: string
  session: any
  /** The runner opened this by tapping *I didn't run*: it asks why, and offers no way to log. */
  asked?: boolean
  /** A run from that day no session holds. It is shown, and the reasons are not. */
  run?: HeldRun | null
  /** Not a run, or the other half of an answered double: "Did you do it?" */
  other?: boolean
  units?: DistanceUnits
  onSkip: (reason: SkipReason) => void
  /** `rejected`: they said the held run is not this one, so the session screen offers no match. */
  onDidIt: (rejected: boolean) => void
  onDismiss: () => void
}) {
  // *Not this one* saves nothing and is final for this sheet: from then on it is the question, and *Log this run* opens the
  // session, where every run is listed.
  const [answering, setAnswering] = useState(false)
  const held = !asked && !answering ? run : null
  // The reasons save at one tap, so they never appear by themselves under a thumb reaching for the quiet button: a run
  // taken away on screen (linked to the other half of a double) leaves that button in place, and a double tap is ignored.
  const [hadRun, setHadRun] = useState(false)
  if (held && !hadRun) setHadRun(true)
  const reasons = asked || answering || (!held && !hadRun)
  const revealedAt = useRef(0)
  // A typed distance says so and gives no pace: it was not measured (§128).
  const dist = held && runDistance({ distance_m: held.distance, reported_distance_m: held.reported_distance })
  const dayLabel = DAY_LABELS[day] ?? day
  const label = sessionDisplayLabel(session) || 'Session'
  const title = asked ? 'Not run' : OPEN_DAY.eyebrow
  // The session is named and its size is not: no recap of what was not done (FIRSTRUN-MARATHON-01).
  const planned = `Planned: ${doneTitle(label)}.`
  const isRun = isRunSessionType(session.type)

  return (
    <Sheet onClose={onDismiss} ariaLabel={title}>
      <div style={{ padding: '6px 20px 24px' }}>

        <p style={{ ...MICRO_LABELS.eyebrow, fontFamily: 'var(--font-ui)', color: 'var(--mute)', marginBottom: 6 }}>
          {title}
        </p>
        <p style={{ fontFamily: 'var(--font-ui)', fontSize: '17px', fontWeight: 700, color: 'var(--ink)', marginBottom: 4 }}>
          {asked ? `${label} — ${dayLabel}` : `${dayLabel}. ${held ? PAST_HERO.ran : other || hadRun ? PAST_HERO.askOther : PAST_HERO.ask}`}
        </p>
        <p style={{ fontFamily: 'var(--font-ui)', fontSize: '14px', color: 'var(--mute)', marginBottom: asked ? 24 : 20 }}>
          {asked ? SKIP_QUESTION : held ? `${planned} ${OPEN_DAY.isThisIt}` : planned}
        </p>

        {held && (
          <div style={{ marginBottom: 'var(--space-4)' }}>
            <RunStatCard title={runnerAuthoredTitle(held.source, held.name)} when={formatDate(held.start_date, 'weekday-short')}
              km={dist?.km} secs={dist?.reported ? null : held.moving_time} units={units}
              footer={dist?.reported ? <div style={{ fontSize: '12px', color: 'var(--mute)', marginTop: 'var(--space-1)' }}>{DISTANCE_REPORTED_LABEL}</div> : undefined} />
          </div>
        )}

        {!asked && (
          <Button variant="primary" fullWidth onClick={() => onDidIt(answering)} style={{ marginBottom: reasons ? 20 : 'var(--space-1)' }}>
            {isRun ? OPEN_DAY.logRun : OPEN_DAY.logOther}
          </Button>
        )}
        {!reasons && <Button variant="quiet" fullWidth onClick={() => { revealedAt.current = Date.now(); setAnswering(true) }}>{held ? OPEN_DAY.notThis : DID_NOT_DO}</Button>}

        {reasons && (
          <>
            {!asked && <p style={{ fontFamily: 'var(--font-ui)', fontSize: '14px', color: 'var(--mute)', marginBottom: 8 }}>{OPEN_DAY.reasons}</p>}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              {SKIP_REASONS.map(reason => (
                <Button variant="secondary" key={reason} onClick={() => { if (Date.now() - revealedAt.current > DOUBLE_TAP_MS) onSkip(reason) }}>
                  {reason}
                </Button>
              ))}
            </div>
          </>
        )}

        {/* 🔴 FIRSTRUN-MARATHON-01 — the DISMISS BUTTON IS GONE (Design Board
            re-sitting, 2026-10-05). 📱 Wroblewski: six controls on the screen
            where someone has just missed a run. `Sheet` already carries its own
            close, so this was a second way to do the one thing the sheet does by
            default — `LOG-ONE-INTENTION-01`'s class, one intention one control.
            The reasons and one way to log, then.

            ⚠️ AND NO SHIFT IS CLAIMED HERE, DELIBERATELY. The board's first
            ruling led this sheet with the locked line "Plan's been shifted."
            Measured: this sheet renders BEFORE anything shifts, `/api/adjust-plan`
            fires AFTER the runner answers and is `void authedFetch` (fire and
            forget), and for `'Too tired'` it is absorbed and NEVER fires. There is
            no moment here at which that sentence is true.
            The shift is announced where it actually happens, by surfaces that
            already exist and already gate on a real adjustment: the pending
            banner on Today, and "Changed this week" in Plan adjustments. */}
      </div>
    </Sheet>
  )
}
