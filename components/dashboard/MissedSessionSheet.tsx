'use client'

import { MICRO_LABELS } from '@/components/shared/microLabels'
import Sheet from '@/components/shared/Sheet'
import Button from '@/components/ui/Button'
import { sessionDisplayLabel, SKIP_REASONS, type SkipReason } from '@/lib/engine/client'

export const SKIP_QUESTION = 'What got in the way?'

export const DAY_LABELS: Record<string, string> = {
  mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday',
  fri: 'Friday', sat: 'Saturday', sun: 'Sunday',
}

/** Why a past session was not done. The one place Today asks it: raised on opening the app, and by *I didn't run*. */
export default function MissedSessionSheet({
  day, session, asked = false, onSkip, onDidIt, onDismiss,
}: {
  day: string
  session: any
  /** The runner opened this by tapping *I didn't run*: it asks why, and no longer offers *I actually ran it*. */
  asked?: boolean
  onSkip: (reason: SkipReason) => void
  onDidIt: () => void
  onDismiss: () => void
}) {
  const dayLabel = DAY_LABELS[day] ?? day
  const title = asked ? 'Not run' : 'Missed session'

  return (
    <Sheet onClose={onDismiss} ariaLabel={title}>
      <div style={{ padding: '6px 20px 24px' }}>

        <p style={{ ...MICRO_LABELS.eyebrow, fontFamily: 'var(--font-ui)', color: 'var(--mute)', marginBottom: 6 }}>
          {title}
        </p>
        <p style={{ fontFamily: 'var(--font-ui)', fontSize: '17px', fontWeight: 700, color: 'var(--ink)', marginBottom: 4 }}>
          {sessionDisplayLabel(session) || 'Session'} — {dayLabel}
        </p>
        <p style={{ fontFamily: 'var(--font-ui)', fontSize: '13px', color: 'var(--mute)', marginBottom: 24 }}>
          {asked ? SKIP_QUESTION : <>Looks like {dayLabel}&apos;s session wasn&apos;t logged. What happened?</>}
        </p>

        {/* Skip reason buttons */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 12 }}>
          {SKIP_REASONS.map(reason => (
            <Button variant="secondary" 
              key={reason}
              onClick={() => onSkip(reason)}>
              {reason}
            </Button>
          ))}
        </div>

        {/* I actually did it */}
        {!asked && <Button variant="primary" fullWidth
          onClick={onDidIt} style={{ marginBottom: 8 }}>
          I actually ran it →
        </Button>}

        {/* 🔴 FIRSTRUN-MARATHON-01 — the DISMISS BUTTON IS GONE (Design Board
            re-sitting, 2026-10-05). 📱 Wroblewski: six controls on the screen
            where someone has just missed a run. `Sheet` already carries its own
            close, so this was a second way to do the one thing the sheet does by
            default — `LOG-ONE-INTENTION-01`'s class, one intention one control.
            Five now: four reasons and the escape.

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
