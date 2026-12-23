'use client'
// STRENGTH-ENGINE-01 Phase 2 — one strength session's full brief (Design Board STRENGTH-APP-01 D).
//
// SessionScreen's anatomy, so it reads as the same app: the shared SessionHeader (back, large
// title, session colour), one card that says how hard and how much, then the work in the
// SessionSteps section language. What differs is what a lift IS: a dumbbell for the rings,
// effort and rounds for the zone, a bracket for a superset (STRENGTH-SESSION-V2-01, Design Board
// 2026-12-23). It is a separate screen, not a SessionScreen variant, because every run block
// (zone, pace, auto-match, run feedback) would have to branch.
//
// Board rulings carried here: cues one tap deep, NO media placeholder until Phase 3,
// actions pinned on the tab bar, done or skipped only (no RPE until Phase 4).
// STRENGTH-SESSION-PARTS-01 (Design Board 2026-10-28 E): the work is shown in PARTS
// (`sessionParts`), each part saying its rounds and rest once; a row says the exercise and
// its dose; the effort is said once, on the card.
// Every string comes from `lib/strength-bridge/display.ts`.

import { STRENGTH_DELOAD_LINE } from '@/lib/ui/weekVoice'
import EasedMark from '@/components/shared/EasedMark'
import { isEasedForRecovery } from '@/lib/ui/easedMark'
import { useRef, useState } from 'react'
import SessionHeader from '@/components/shared/SessionHeader'
import { Chevron } from '@/components/shared/Chevron'
import { useNavHeight } from '@/components/shared/Sheet'
import { navReservePx } from '@/lib/ui/navReserve'
import { TAP_TARGET_MIN_PX } from '@/components/ui/tapTarget'
import Button from '@/components/ui/Button'
import { InlineError } from '@/components/shared/InlineError'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { StepSection } from '@/components/shared/SessionSteps'
import CoachNoteBlock from '@/components/shared/CoachNoteBlock'
import { MICRO_LABELS } from '@/components/shared/microLabels'
import { formatDuration } from '@/lib/format'
import {
  STRENGTH_AFTER_RUN_LINE, STRENGTH_KIND_TITLE, strengthSessionTitle,
  exerciseCount, exerciseCues, exerciseName,
  LIFT_FEEL_LABEL, LIFT_LOGGED, LIFT_WEIGHT_LABEL, liftSuggestionLine,
  STRENGTH_GUIDED_COPY, STRENGTH_NEW_LIFTS_LINE, effortHeadline, isNewLift, lostItsHeavyLegs, noLegsLine, partDoseSplit, partFoldLine, partRepeatLine, partTitle, sessionShapeLine,
} from '@/lib/strength-bridge/display'
import { sessionEffort, sessionParts, trainingParts, type SessionPart } from '@/lib/strength-bridge/sessionParts'
import { isLoadedLift, type LiftFeel, type LiftLog, type LiftSuggestion, type Prescription, type StrengthPlan, type StrengthSession } from '@/packages/strength'
import { TextField } from '@/components/shared/TextField'
import { Chip } from '@/components/shared/Chip'
import { formatWeight, weightToKg, weightUnit } from '@/lib/format'
import { PLAN_CHANGE_SAVE_FAILED } from '@/lib/ui/planChangeCopy'
import type { StrengthCompletion } from './useStrengthPlan'

const FONT = 'var(--font-ui)'
const ACCENT = 'var(--s-strength)'

/** STRENGTH-PROGRESSION-01 — what a main lift's row needs to show and log (absent on every other row). */
export interface LiftLogging {
  suggestion?: LiftSuggestion
  today?: LiftLog
  units: 'km' | 'mi'
  /** Resolves false when the save failed. Absent: logging is not offered (a future session, or strength off). */
  onLog?: (exerciseId: string, loadKg: number | null, feel: LiftFeel) => Promise<boolean>
}

/** Where a row sits in a superset: the bracket down the left is drawn a row at a time, so an opened row stretches it. */
type Join = 'first' | 'middle' | 'last'

/** The bracket's arms meet the first line of the exercise name: 11px of row padding plus half its line. */
const BRACKET_ARM_PX = 21

function Bracket({ join }: { join: Join }) {
  const line = `2px solid ${ACCENT}`
  return (
    <span aria-hidden data-superset-bracket={join} style={{
      position: 'absolute', left: '14px', width: '9px', boxSizing: 'border-box', borderLeft: line,
      top: join === 'first' ? BRACKET_ARM_PX : 0,
      ...(join === 'last' ? { height: BRACKET_ARM_PX, borderBottom: line, borderBottomLeftRadius: '6px' } : { bottom: 0 }),
      ...(join === 'first' ? { borderTop: line, borderTopLeftRadius: '6px' } : null),
    }} />
  )
}

function ExerciseRow({ item, rounds, join, logging, onOpen, newSaidOnce }: { item: Prescription; rounds: number; join?: Join; logging?: LiftLogging; onOpen?: () => void; newSaidOnce: boolean }) {
  const [open, setOpen] = useState(false)
  const cues = exerciseCues(item.exercise_id)
  const dose = partDoseSplit(item, rounds)
  // Design Board 2026-10-18 — the suggestion sits on the collapsed row, before the set. When EVERY main lift is new,
  // "start light" is said once for the session, under the tiles (2026-10-28 E); when only some are, their rows say it.
  const suggestion = logging && !(newSaidOnce && isNewLift(logging.suggestion)) ? liftSuggestionLine(logging.suggestion, item.reps, logging.units) : null
  return (
    <div data-part-row style={{ position: 'relative', zIndex: 1, background: 'var(--card)', paddingLeft: join ? '19px' : undefined }}>
      {join && <Bracket join={join} />}
      <button
        type="button"
        onClick={() => { if (!open) onOpen?.(); setOpen(o => !o) }}
        aria-expanded={open}
        style={{
          display: 'block', width: '100%', minHeight: TAP_TARGET_MIN_PX, padding: '11px 13px', border: 0,
          background: 'transparent', textAlign: 'left', cursor: 'pointer', fontFamily: FONT,
        }}
      >
        <span style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 'var(--space-3)' }}>
          <span style={{ fontSize: '14px', fontWeight: 600, color: 'var(--ink)', paddingTop: '1px' }}>{exerciseName(item.exercise_id)}</span>
          <span style={{ fontSize: '15px', fontWeight: 800, color: 'var(--ink)', fontVariantNumeric: 'tabular-nums', lineHeight: 1.1, flex: 'none', whiteSpace: 'nowrap' }}>
            {dose.amount}{dose.side && <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--mute)' }}> {dose.side}</span>}
          </span>
        </span>
        {suggestion && (
          <span data-lift-suggestion style={{ display: 'block', fontSize: '12px', fontWeight: 400, color: 'var(--ink-2)', marginTop: '3px', lineHeight: 1.4, fontVariantNumeric: 'tabular-nums' }}>{suggestion}</span>
        )}
        {open && cues.length > 0 && (
          <span style={{ display: 'block', marginTop: 'var(--space-2)' }}>
            {cues.map(c => (
              <span key={c} style={{ display: 'block', fontSize: '12px', color: 'var(--ink-2)', lineHeight: 1.5 }}>{c}</span>
            ))}
          </span>
        )}
      </button>
      {open && logging?.onLog && <LiftLogPanel item={item} logging={logging} />}
    </div>
  )
}

/** The opened main-lift row's log: the weight (loaded lifts), then a feel. The feel tap is the save. */
export function LiftLogPanel({ item, logging }: { item: Prescription; logging: LiftLogging }) {
  const loaded = isLoadedLift(item.exercise_id)
  const prefill = logging.today?.load_kg ?? logging.suggestion?.load_kg ?? null
  const [weight, setWeight] = useState(prefill != null ? String(Number(formatWeight(prefill, logging.units)?.split(' ')[0])) : '')
  const [feel, setFeel] = useState<LiftFeel | null>(logging.today?.feel ?? null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const value = Number(weight.replace(',', '.'))
  const weightOk = !loaded || (Number.isFinite(value) && value > 0)

  async function log(next: LiftFeel) {
    if (!weightOk || busy) return
    setBusy(true); setError(false)
    const ok = await logging.onLog!(item.exercise_id, loaded ? weightToKg(value, logging.units) : null, next)
    setBusy(false)
    if (ok) setFeel(next); else setError(true)
  }

  return (
    <div data-lift-log style={{ padding: '0 13px 12px', display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
      {loaded && (
        <TextField value={weight} onChange={setWeight} inputMode="decimal" unit={weightUnit(logging.units)} ariaLabel={LIFT_WEIGHT_LABEL} placeholder={LIFT_WEIGHT_LABEL} />
      )}
      <div role="group" aria-label="How it felt" style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
        {(['easy', 'right', 'hard'] as const).map(f => (
          <Chip key={f} label={LIFT_FEEL_LABEL[f]} active={feel === f} onClick={() => void log(f)} />
        ))}
      </div>
      {feel && !error && <span style={{ fontFamily: FONT, fontSize: '12px', color: 'var(--mute)' }}>{LIFT_LOGGED}</span>}
      {error && <InlineError>{PLAN_CHANGE_SAVE_FAILED}</InlineError>}
    </div>
  )
}

interface PartProps {
  part: SessionPart
  newSaidOnce: boolean
  logging?: (exerciseId: string) => LiftLogging | undefined
  onOpen?: (exerciseId: string) => void
}

function PartRows({ part, logging, onOpen, newSaidOnce }: PartProps) {
  const linked = part.kind === 'superset'
  const last = part.items.length - 1
  return (
    <>
      {part.items.map((item, i) => (
        <div key={`${item.exercise_id}-${i}`} style={{ borderTop: i === 0 || linked ? undefined : '1px solid var(--line)' }}>
          <ExerciseRow item={item} rounds={part.rounds} join={linked ? (i === 0 ? 'first' : i === last ? 'last' : 'middle') : undefined}
            logging={item.role === 'main' ? logging?.(item.exercise_id) : undefined} onOpen={onOpen && (() => onOpen(item.exercise_id))} newSaidOnce={newSaidOnce} />
        </div>
      ))}
    </>
  )
}

/** A training part. "4×" leads the way a run's repeat block does ("6× ROUNDS OF"), then how the round runs. */
function PartCard({ n, sessionRir, ...rows }: PartProps & { n: number; sessionRir: number | null }) {
  const { part } = rows
  return (
    <StepSection name={partTitle(part, n)} accent={ACCENT} tintPct={12} totalStr="" zoneStr="">
      <div data-part-repeat style={{ position: 'relative', zIndex: 1, background: 'var(--card)', padding: '9px 13px 1px', fontFamily: FONT, fontSize: '14px', color: 'var(--ink-2)', fontVariantNumeric: 'tabular-nums' }}>
        <span style={{ fontSize: '17px', fontWeight: 800, fontStyle: 'italic', color: ACCENT, marginRight: 'var(--space-2)' }}>{part.rounds}×</span>{partRepeatLine(part, sessionRir)}
      </div>
      <PartRows {...rows} />
    </StepSection>
  )
}

/** Warm-up and cool-down, folded to one line that still says how much there is. The guided session walks both. */
function FoldedPart(rows: PartProps) {
  const [open, setOpen] = useState(false)
  return (
    <div data-part-fold={rows.part.kind} style={{ background: 'var(--card)', border: '1px solid var(--line)', borderRadius: '12px', overflow: 'hidden', marginTop: 'var(--space-3)' }}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(o => !o)} style={{
        display: 'flex', alignItems: 'center', gap: 'var(--space-2)', width: '100%', minHeight: TAP_TARGET_MIN_PX, padding: '0 13px', border: 0, cursor: 'pointer', textAlign: 'left',
        background: 'color-mix(in srgb, var(--moss) 8%, var(--card))', fontFamily: FONT, color: 'var(--ink-2)',
      }}>
        <span style={{ ...MICRO_LABELS.sectionLabel, color: 'var(--ink-2)' }}>{partTitle(rows.part, null)}</span>
        <span style={{ marginLeft: 'auto', fontSize: '12px' }}>{partFoldLine(rows.part)}</span>
        <span style={{ display: 'inline-flex', transform: open ? 'rotate(-90deg)' : 'rotate(90deg)', transition: 'transform var(--motion-ui)' }}><Chevron size={14} /></span>
      </button>
      {open && <PartRows {...rows} />}
    </div>
  )
}

/** Past this many parts the labels under the bar are numbers alone: "Part 9" does not fit under a ninth of the card. */
const PART_WORD_MAX = 5

/** The rounds, one mark each, in the slot where a run draws its zone bar. */
function RoundsBar({ training }: { training: SessionPart[] }) {
  return (
    <div data-rounds-bar role="img" aria-label={`Rounds in each part: ${training.map(p => p.rounds).join(', ')}`} style={{ display: 'flex', gap: 'var(--space-2)', marginTop: 'var(--space-2)' }}>
      {training.map((p, i) => (
        <div key={i} style={{ flex: `${p.rounds} 1 0`, minWidth: 0 }}>
          <div style={{ display: 'flex', gap: '3px', marginBottom: '4px' }}>
            {Array.from({ length: p.rounds }, (_, r) => <span key={r} data-round style={{ flex: 1, height: '5px', borderRadius: '2px', background: ACCENT }} />)}
          </div>
          <div style={{ ...MICRO_LABELS.dataLabel, textTransform: 'none', fontFamily: FONT, color: 'var(--mute)', textAlign: 'center', whiteSpace: 'nowrap' }}>
            {training.length <= PART_WORD_MAX ? `Part ${i + 1}` : i + 1}
          </div>
        </div>
      ))}
    </div>
  )
}

/** The session in one card, on the run zone card's frame: how hard, how many rounds, how long. */
function BriefCard({ session, training, effort }: { session: StrengthSession; training: SessionPart[]; effort: number | null }) {
  const mobility = session.kind === 'mobility'
  const n = exerciseCount(session)
  return (
    <div data-strength-brief style={{ background: 'var(--card)', border: '1px solid var(--line)', borderLeft: `3px solid ${ACCENT}`, borderRadius: 'var(--radius-lg)', padding: '14px 16px 12px', fontFamily: FONT }}>
      {!mobility && (
        <div style={{ paddingBottom: 'var(--space-3)', marginBottom: 'var(--space-3)', borderBottom: '1px solid var(--line)' }}>
          {effort != null && (
            <>
              <div style={{ ...MICRO_LABELS.eyebrow, fontFamily: FONT, color: 'var(--ink-2)', marginBottom: 'var(--space-2)' }}>Effort</div>
              <div style={{ fontSize: '17px', fontWeight: 800, color: ACCENT, letterSpacing: '-0.015em', lineHeight: 1.15 }}>{effortHeadline(effort)}</div>
            </>
          )}
          <RoundsBar training={training} />
        </div>
      )}
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 'var(--space-3)' }}>
        <span style={{ fontSize: '17px', fontWeight: 700, color: 'var(--ink)', lineHeight: 1.2, fontVariantNumeric: 'tabular-nums' }}>{formatDuration(session.estimated_minutes) ?? '–'}</span>
        <span style={{ fontSize: '12px', color: 'var(--ink-2)' }}>{mobility ? `${n} ${n === 1 ? 'exercise' : 'exercises'}` : sessionShapeLine(training)}</span>
      </div>
    </div>
  )
}

const lineStyle = { fontFamily: FONT, fontSize: '14px', color: 'var(--ink-2)', lineHeight: 1.5, margin: 'var(--space-2) 0 0' } as const

export interface StrengthSessionScreenProps {
  session: StrengthSession
  /** e.g. "Thursday". */
  dayLabel: string
  /** e.g. 4. */
  weekN: number | null
  status: StrengthCompletion | null
  /** Logging is offered on the day and after it, as on a run. */
  canLog: boolean
  onBack: () => void
  onSetStatus: (status: StrengthCompletion | null) => Promise<boolean>
  /** STRENGTH-NOTE-01 — this week's AI note, or null (absent, loading or failed all render nothing). */
  note?: string | null
  /** STRENGTH-PROGRESSION-01 — suggestions + today's logs per main lift, and the save. Absent: no logging. */
  lifts?: { suggestions: Record<string, LiftSuggestion>; today: Record<string, LiftLog>; units: 'km' | 'mi'; onLog?: LiftLogging['onLog'] }
  /** STRENGTH-ROW-OPEN-01 — called the first time each exercise row is opened on this visit (the demand measure). */
  onExerciseOpen?: (exerciseId: string) => void
  /** PHASE-ON-TODAY-01 — the strength week is a deload: say the short session is on purpose. */
  deloadWeek?: boolean
  /** STRENGTH-GUIDED-SESSION-01 — open the guided session. Absent: not offered (another day, or already logged). */
  onStart?: () => void
  /** S3 Am.3 — on a session that lost its heavy legs: the hard run beside it, and the plan's swap day. */
  noLegs?: { beside: 'quality' | 'long' | null; swap?: StrengthPlan['legs_day_suggestion'] | null }
}

export default function StrengthSessionScreen({ session, dayLabel, weekN, status, canLog, onBack, onSetStatus, note = null, lifts, onExerciseOpen, deloadWeek = false, noLegs, onStart }: StrengthSessionScreenProps) {
  // Once per exercise per visit: reopening a row to re-read a cue is not a second look-up.
  const opened = useRef(new Set<string>())
  const onOpen = onExerciseOpen && ((id: string) => { if (opened.current.has(id)) return; opened.current.add(id); onExerciseOpen(id) })
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const mobility = session.kind === 'mobility'
  const parts = sessionParts(session)
  const training = trainingParts(parts)
  const effort = sessionEffort(parts)
  // Loaded mains only: a bodyweight main has no weight to start light with.
  const loadedMains = lifts ? session.blocks.filter(b => b.role === 'main').flatMap(b => b.items).filter(i => lifts.suggestions[i.exercise_id] && lifts.suggestions[i.exercise_id].kind !== 'bodyweight') : []
  const newLifts = loadedMains.length > 0 && loadedMains.every(i => isNewLift(lifts!.suggestions[i.exercise_id]))
  const lostLegs = !!noLegs && lostItsHeavyLegs(session)
  // The plan's swap fixes the day it replaces, not every converted day (code review 2026-10-29).
  const swap = noLegs?.swap && noLegs.swap.replaces === session.day ? noLegs.swap : null

  async function set(next: StrengthCompletion | null) {
    setBusy(true); setFailed(false)
    const ok = await onSetStatus(next)
    setBusy(false)
    if (!ok) setFailed(true)
  }

  const rowProps = {
    onOpen, newSaidOnce: newLifts,
    logging: lifts ? (id: string) => ({ suggestion: lifts.suggestions[id], today: lifts.today[id], units: lifts.units, onLog: canLog ? lifts.onLog : undefined }) : undefined,
  }
  // The ground under the pinned bar covers what the scroller reserves for the nav, so nothing shows through beneath it.
  const underBar = navReservePx(useNavHeight())

  return (
    <div style={{ minHeight: `calc(100dvh - ${underBar}px)`, background: 'var(--bg)', position: 'relative', isolation: 'isolate', display: 'flex', flexDirection: 'column' }}>
      <SessionHeader
        title={strengthSessionTitle(session)}
        eyebrow={[dayLabel, weekN ? `Week ${weekN}` : ''].filter(Boolean).join(' · ')}
        chip="Strength" color={ACCENT} mark="dumbbell" onBack={onBack}
      />

      <div style={{ padding: `0 16px ${canLog ? 'var(--space-4)' : 'var(--space-6)'}` }}>
        <BriefCard session={session} training={training} effort={effort} />

        {/* STRENGTH-RECOVERY-01 — the record, as on the run's session screen (ui-patterns § 10e). */}
        {isEasedForRecovery(session) && <p style={{ margin: 'var(--space-3) 0 0' }}><EasedMark /></p>}
        {session.after_quality_run && <p style={lineStyle}>{STRENGTH_AFTER_RUN_LINE}.</p>}
        {/* PHASE-ON-TODAY-01 — the founder read a deload's 33 minutes as his 60-minute setting ignored. */}
        {deloadWeek && <p data-strength-deload style={lineStyle}>{STRENGTH_DELOAD_LINE}</p>}
        {newLifts && <p data-strength-new-lifts style={lineStyle}>{STRENGTH_NEW_LIFTS_LINE}</p>}
        {lostLegs && <p data-strength-no-legs style={lineStyle}>{noLegsLine(noLegs!.beside, swap)}</p>}

        {/* A mobility session's one part IS the session, so it is laid out, never folded. */}
        {parts.map((p, i) => {
          const at = training.indexOf(p)
          if (at >= 0) return <PartCard key={`${p.kind}-${i}`} part={p} n={at + 1} sessionRir={effort} {...rowProps} />
          if (!mobility) return <FoldedPart key={`${p.kind}-${i}`} part={p} {...rowProps} />
          return (
            <StepSection key={`${p.kind}-${i}`} name={p.kind === 'cooldown' ? STRENGTH_KIND_TITLE.mobility : partTitle(p, null)} accent="var(--moss)" tintPct={8} totalStr={partFoldLine(p)} zoneStr="">
              <PartRows part={p} {...rowProps} />
            </StepSection>
          )
        })}

        {/* STRENGTH-NOTE-01 — the week's note, said once, here (not Today, not Plan). STRENGTH-SESSION-TOP-01
            (Design Board 2026-10-29): at the BOTTOM, after the work and before the actions, as the run session puts its
            coach note (§ Session Card Layout). Above the work it pushed Part 1 behind the nav. */}
        {note && (
          <div data-strength-note style={{ marginTop: 'var(--space-4)' }}>
            <CoachNoteBlock aiGenerated>{note}</CoachNoteBlock>
          </div>
        )}

        {/* STRENGTH-SESSION-V2-01 — Skip ends the page, out of the pinned bar: not doing it is not a peer of doing it. */}
        {canLog && !status && (
          <Button variant="quiet" fullWidth onClick={() => void set('skipped')} disabled={busy} style={{ marginTop: 'var(--space-3)' }}>{STRENGTH_GUIDED_COPY.skip}</Button>
        )}
      </div>

      {/* STRENGTH-GUIDED-DEVICE-01 (Design Board 2026-11-04) — THE ACTIONS ARE STICKY. The founder's session had nine
          parts, so Start session sat below nine cards and he scrolled past it; pinning fixes it for ANY part count.
          🔴 `bottom: 0`, NOT the nav height. A sticky offset resolves against the scroller's padding box, which already
          reserves the nav; adding it again floated the bar 111pt up the founder's screen with the session showing under
          it (STRENGTH-SESSION-V2-01, 2026-12-23; the trap is written at ui-patterns § 7a). `marginTop: auto` rests it at
          the foot when the session is shorter than the screen; the root's height is in dvh because the wrapper PullToRefresh
          puts around every screen has none, so a percentage resolves to nothing there. STICKY-SCROLLER-01: no ancestor may gain `overflow`. */}
      {canLog && (
        <div data-strength-actions style={{
          position: 'sticky', bottom: 0, marginTop: 'auto', zIndex: 2,
          padding: '12px 16px 0', background: 'var(--bg)', borderTop: '1px solid var(--line)',
        }}>
          <span aria-hidden data-under-bar style={{ position: 'absolute', top: '100%', left: 0, right: 0, height: `${underBar}px`, background: 'var(--bg)' }} />
          {failed && <InlineError style={{ marginBottom: 'var(--space-2)' }}>Couldn&apos;t save that. Try again.</InlineError>}
          {status ? (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--space-3)' }}>
              <StatusBadge label={status === 'done' ? 'Done' : 'Skipped'} tone={status === 'done' ? 'held' : 'none'} />
              <Button variant="ghost" onClick={() => void set(null)} disabled={busy}>Undo</Button>
            </div>
          ) : onStart ? (
            // STRENGTH-GUIDED-SESSION-01 (Design Board F): one primary, Start session, on the day; marking it done
            // without the guided flow stays one tap away, beside it.
            <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
              <Button variant="primary" onClick={onStart} disabled={busy} style={{ flex: '1.5 1 0' }}>{STRENGTH_GUIDED_COPY.start}</Button>
              <Button variant="secondary" onClick={() => void set('done')} busy={busy} style={{ flex: '1 1 0', paddingInline: 'var(--space-2)', whiteSpace: 'nowrap' }}>{STRENGTH_GUIDED_COPY.markWithoutStarting}</Button>
            </div>
          ) : (
            <Button variant="primary" fullWidth onClick={() => void set('done')} busy={busy}>Mark complete</Button>
          )}
        </div>
      )}
    </div>
  )
}
