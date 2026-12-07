'use client'

// TIER-DIVERGENT — FREE:  locked state, upgrade CTA, hand-authored body copy
//                  PAID:  live/pending/skeleton states, AI gloss sentence when signal present
//
// Pattern 29 — TrendCard (AI-DEPTH-03, shipped 2026-05-30)
// Two-metric variant of RestraintCard (Pattern 11). Shows how the runner's
// avg HR on same-effort long runs has changed over a multi-month window.
// The numbers are formula-derived; the gloss sentence is model-written.
// AIMark lives on the model content only — via CoachByline below the metric pair.
//
// ui-patterns.md §29 — see docs/canonical/ui-patterns.md for full spec.

import { BRAND } from '@/lib/brand'
import { useState, useEffect, useRef } from 'react'
import CoachByline from './CoachByline'
import Sheet from './Sheet'
import { TrendSparkline } from './TrendSparkline'
import { buildTrendSparkline, type SparkBucket } from '@/lib/ui/trendSparkline'
import { paceContext } from '@/lib/analysis/trendSentence'
import { TREND_PACE_CONFOUND_SEC_PER_KM } from '@/lib/engine/client'
import EarnedLine from '@/components/shared/EarnedLine'
import { formatPace } from '@/lib/format'
import Button from '@/components/ui/Button'
import { MICRO_LABELS } from '@/components/shared/microLabels'
import { prefersReducedMotion } from '@/lib/ui/reducedMotion'

// ── Types ─────────────────────────────────────────────────────────────────────

export type TrendCardState = 'live' | 'pending' | 'steady' | 'locked' | 'skeleton'

interface TrendCardLive {
  state: 'live'
  /** Short month label for earliest bucket, e.g. 'Feb'. */
  earlierMonth: string
  earlierHr: number
  nowHr: number
  /** Total runs across all buckets. */
  cohortSize: number
  windowMonths: number
  /** Model-written gloss. Present when hrIsTrending and AI succeeded. */
  gloss?: string
  /** Mean pace (sec/km) of the earlier / latest bucket. Renders the qualifier
   *  that says whether the HR comparison is fair. The cohort matches on
   *  DISTANCE, so without these the card cannot know (TREND-PACE-CLAIM-01). */
  earlierPace?: number | null
  nowPace?: number | null
  /** Reader's distance unit. Props, not a hook — settings are fetched once at
   *  DashboardClient level and passed down (CLAUDE.md, global state pattern). */
  preferredUnits?: 'km' | 'mi'
  /** Full month-bucket series. Draws the line BETWEEN the two numbers — the
   *  part a runner reads a trend for. Absent, or fewer than three usable
   *  months, and the card is exactly what it was. */
  series?: SparkBucket[]
  /** Eyebrow label and CoachByline role. Default: 'Aerobic trend'. */
  label?: string
  /** Noun for metadata count, e.g. 'easy run'. Default: 'long run'. */
  sessionLabel?: string
  /** CO-ONE: numbers-only mode for Coach. Hides the AI gloss section so the
   *  trend reads as raw evidence with no second Kit voice. Trend interpretation
   *  folds into the one Kit read at the top of Coach instead. */
  glossless?: boolean
  /** COACH-SEEN-MOMENTS-01 (§131): the earned sentence, set by the caller only in the week it is earned. Drawn as the
   *  card's last line (Design Board 2026-10-30). Absent, and the card is exactly what it was. */
  moment?: string
  onUpgrade?: never
}
/** Every non-live state also needs to know WHICH trend it is. Before
 *  2026-09-12 they did not carry it and hardcoded 'Aerobic trend' / 'long
 *  runs' instead, so once the long-run card was retired a runner looking at
 *  the EASY RUN TREND card saw the wrong session type in three places. */
interface TrendCardLabels   { label?: string; sessionLabel?: string }
interface TrendCardPending  extends TrendCardLabels {
  state: 'pending';  onUpgrade?: never
  /** COACH-TREND-PENDING-01: how close the series is (`trendReadiness`). Absent, the card keeps its dashes. */
  progress?: { runs: number; needRuns: number }
}
/** COACH-TREND-PENDING-01 (Coaching Board 2026-10-30): the series exists but heart rate moved less than the noise
 *  floor. Shown as numbers with the word "steady": no colour, no up/down word, the floor unchanged. */
interface TrendCardSteady   extends TrendCardLabels {
  state: 'steady'; onUpgrade?: never
  earlierHr: number; nowHr: number
  /** Full month name of the earliest bucket, e.g. 'August'. */
  sinceMonth: string
  cohortSize: number
  noiseFloorBpm: number
  earlierPace?: number | null; nowPace?: number | null
  preferredUnits?: 'km' | 'mi'
}
interface TrendCardLocked   extends TrendCardLabels { state: 'locked';   onUpgrade?: () => void }
interface TrendCardSkeleton extends TrendCardLabels { state: 'skeleton'; onUpgrade?: never }

/** Fallbacks, in one place rather than repeated at each use site. */
export const TREND_CARD_DEFAULTS = { label: 'Aerobic trend', sessionLabel: 'long run' } as const

export type TrendCardProps =
  | TrendCardLive
  | TrendCardPending
  | TrendCardSteady
  | TrendCardLocked
  | TrendCardSkeleton

const capitalise = (w: string) => w.charAt(0).toUpperCase() + w.slice(1)

// ── Count-up hook ─────────────────────────────────────────────────────────────

/**
 * Animates a number from 0 to `target` over `duration`ms using ease-out cubic.
 * Returns the current display value and whether the animation is complete.
 * Only runs once — subsequent re-renders with a different `target` do not
 * re-trigger (stable for the lifetime of the component).
 */
function useCountUp(target: number, duration = 600): { value: number; done: boolean } {
  const [value, setValue] = useState(0)
  const [done,  setDone]  = useState(false)
  const startRef = useRef<number | null>(null)
  const rafRef   = useRef<number | null>(null)

  useEffect(() => {
    // 🧭 A11Y-REDUCED-MOTION-01 — the one animation in the app that honoured nothing.
    //
    // The number arrives at its final value and `done` flips immediately, so the gloss that
    // `ui-patterns.md` fades in *"after count-up completes"* still arrives rather than waiting
    // on a loop that never runs. **This is the documented house shape, not an invention:**
    // `globals.css`'s own reduced-motion block describes the JS half as *"the hero never starts
    // its loop and sets `drawn` immediately"*, which is exactly `HeroTrace`.
    //
    // ⚠️ The pattern's stated intent is that the count-up *"makes the data feel earned, not
    // loaded"*. Under reduced motion we give up the earning and keep the number — the runner
    // asked for that trade at the OS level, and this card is a health figure, not a flourish.
    if (prefersReducedMotion()) {
      setValue(target)
      setDone(true)
      return
    }
    startRef.current = null
    function tick(ts: number) {
      if (startRef.current === null) startRef.current = ts
      const elapsed = ts - startRef.current
      const t       = Math.min(elapsed / duration, 1)
      const eased   = 1 - Math.pow(1 - t, 3) // ease-out cubic
      setValue(Math.round(target * eased))
      if (t < 1) {
        rafRef.current = requestAnimationFrame(tick)
      } else {
        setDone(true)
      }
    }
    rafRef.current = requestAnimationFrame(tick)
    return () => { if (rafRef.current) cancelAnimationFrame(rafRef.current) }
  // HOOKS-ORDER-01 — was `[]` ("fire once on mount"). It has to depend on
  // `target` now that the call is hoisted above the early returns: on a
  // skeleton render the target is 0, and with `[]` the animation would run to
  // zero once and never move again when the real value arrived.
  }, [target, duration])

  return { value, done }
}

// ── MetricPair ────────────────────────────────────────────────────────────────

function MetricPair({
  value,
  label,
  muted = false,
}: {
  value: string
  label: string
  muted?: boolean
}) {
  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
      <div style={{
        fontFamily: 'var(--font-ui)', fontSize: '44px', fontWeight: 800,
        color: muted ? 'var(--mute)' : 'var(--ink)',
        opacity: muted ? 0.5 : 1,
        fontVariantNumeric: 'tabular-nums',
        letterSpacing: '-0.03em',
        lineHeight: 1,
      }}>
        {value}
      </div>
      <div style={{
        fontFamily: 'var(--font-ui)', fontSize: '13px', fontWeight: 400,
        color: 'var(--mute)',
      }}>
        {label}
      </div>
    </div>
  )
}

// ── Skeleton ──────────────────────────────────────────────────────────────────

function TrendCardSkeleton({ label = TREND_CARD_DEFAULTS.label }: { label?: string }) {
  return (
    <div style={{
      background: 'var(--card)', border: '1px solid var(--line)',
      borderRadius: 'var(--radius-lg)', padding: '20px',
      boxShadow: 'var(--shadow-card)',   // v2 (design_handoff_v2)
    }}>
      {/* Eyebrow */}
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 'var(--space-5)' }}>
        <div style={{ height: '10px', width: '38%', background: 'var(--bg-soft)', borderRadius: '4px' }} />
        <div style={{ height: '10px', width: '28%', background: 'var(--bg-soft)', borderRadius: '4px' }} />
      </div>
      {/* Metric pair */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', marginBottom: 'var(--space-5)' }}>
        <div style={{ flex: 1, height: '44px', background: 'var(--bg-soft)', borderRadius: '6px' }} />
        <div style={{ width: '24px', height: '20px', background: 'var(--bg-soft)', borderRadius: '4px' }} />
        <div style={{ flex: 1, height: '44px', background: 'var(--bg-soft)', borderRadius: '6px' }} />
      </div>
      {/* Byline + gloss */}
      <div style={{ borderTop: '1px solid var(--line)', paddingTop: 'var(--space-4)', position: 'relative', paddingLeft: '14px' }}>
        <div style={{ position: 'absolute', left: '8px', top: '14px', bottom: '0', width: '3px', background: 'var(--moss)', borderRadius: '2px', opacity: 0.3 }} />
        <div style={{ marginBottom: 'var(--space-3)' }}>
          <CoachByline working role={label} />
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
          <div style={{ height: '13px', width: '85%', background: 'var(--bg-soft)', borderRadius: '4px' }} />
          <div style={{ height: '13px', width: '60%', background: 'var(--bg-soft)', borderRadius: '4px' }} />
        </div>
      </div>
    </div>
  )
}

// ── Explanation sheet ─────────────────────────────────────────────────────────

function ExplanationSheet({
  onClose,
  state,
  windowMonths,
  eyebrow = TREND_CARD_DEFAULTS.label,
  runNoun = TREND_CARD_DEFAULTS.sessionLabel,
  hasLine = false,
}: {
  onClose: () => void
  state: TrendCardState
  windowMonths?: number
  /** Only explain the line when one is actually drawn. */
  hasLine?: boolean
  /** Must match the CARD's eyebrow. Hardcoded until 2026-09-12, so after the
   *  long-run card was retired every runner opening this sheet from the EASY
   *  RUN TREND card was told it was about long runs. */
  eyebrow?: string
  /** Plural noun for the session type this trend is built from. */
  runNoun?: string
}) {
  return (
    <Sheet onClose={onClose} ariaLabel="What this number means">
      {(close) => (
      <>
        <div style={{ padding: '0 20px 4px' }}>
          <div style={{ ...MICRO_LABELS.eyebrow, fontFamily: 'var(--font-ui)', color: 'var(--mute)', marginBottom: 'var(--space-2)' }}>
            {eyebrow}
          </div>
          <div style={{ fontFamily: 'var(--font-ui)', fontSize: '24px', fontWeight: 600, color: 'var(--ink)', letterSpacing: '-0.4px', lineHeight: 1.15 }}>
            What this number means
          </div>
        </div>

        <div style={{ padding: '18px 20px 8px', display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
          {state === 'pending' ? (
            <>
              <div style={{ fontFamily: 'var(--font-ui)', fontSize: '15px', fontWeight: 400, color: 'var(--ink-2)', lineHeight: 1.55 }}>
                {BRAND.name} compares your average heart rate on {`${runNoun}s`} of a similar distance, month by month. When you have enough comparable runs across multiple months, the trend becomes visible.
              </div>
              <div style={{ fontFamily: 'var(--font-ui)', fontSize: '15px', fontWeight: 400, color: 'var(--ink-2)', lineHeight: 1.55 }}>
                Keep logging runs. The signal lands when there are at least two months of comparable data.
              </div>
            </>
          ) : (
            <>
              <div style={{ fontFamily: 'var(--font-ui)', fontSize: '15px', fontWeight: 400, color: 'var(--ink-2)', lineHeight: 1.55 }}>
                Your average heart rate on {`${runNoun}s`} of a similar distance, compared across{windowMonths ? ` the last ${windowMonths} months` : ' time'}. When HR drops and your pace holds, your aerobic base is growing: the same running costs you less.
              </div>
              <div style={{ fontFamily: 'var(--font-ui)', fontSize: '15px', fontWeight: 400, color: 'var(--ink-2)', lineHeight: 1.55 }}>
                This is what zone discipline produces. Not faster runs. Lower heart rate for the same running.
              </div>
              <div style={{ fontFamily: 'var(--font-ui)', fontSize: '15px', fontWeight: 400, color: 'var(--ink-2)', lineHeight: 1.55 }}>
                {BRAND.name} requires at least a 4 bpm shift across 2 or more months before surfacing a trend, so when you see a number here, there&apos;s enough data to mean something.
              </div>
              <div style={{ fontFamily: 'var(--font-ui)', fontSize: '15px', fontWeight: 400, color: 'var(--ink-2)', lineHeight: 1.55 }}>
                Pace is not held fixed, so it is shown alongside. If you were running
                noticeably slower, a lower heart rate is easier running rather than
                fitter running, and this card will say so instead of claiming the win.
              </div>
              {hasLine && (
                <div style={{ fontFamily: 'var(--font-ui)', fontSize: '15px', fontWeight: 400, color: 'var(--ink-2)', lineHeight: 1.55 }}>
                  The line is one point per month, spaced by time rather than evenly, so a month you didn&apos;t run shows as a longer gap. Months without enough comparable runs are left out rather than guessed at.
                </div>
              )}
            </>
          )}
        </div>

      </>
      )}
    </Sheet>
  )
}

// ── Main component ────────────────────────────────────────────────────────────

export default function TrendCard(props: TrendCardProps) {
  const [sheetOpen, setSheetOpen] = useState(false)

  // ── HOOKS-ORDER-01 (2026-09-11) — REACT ERROR 310, AND IT WAS THIS ────────
  //
  // These two calls used to sit at the bottom, below the skeleton / locked /
  // pending early returns. `useCountUp` is a hook containing FIVE hooks
  // (2 useState, 2 useRef, 1 useEffect), so this component rendered ONE hook in
  // its skeleton state and ELEVEN in its live state.
  //
  // On the Coach screen TrendCard mounts as `skeleton` while the aerobic trend
  // is fetched, then flips to `live` when it lands. 1 hook → 11 hooks on the
  // next render is precisely "Rendered more hooks than during the previous
  // render", and it took down the whole screen through the error boundary —
  // deterministically, for any runner with enough history for the trend to
  // return. A runner with no trend data never saw it, which is why it looked
  // like a mystery rather than a rule violation.
  //
  // Hoisted, so the hook count is identical in every state. `props` is a
  // discriminated union on `state`, so the live fields are read through a
  // narrowed local rather than asserted.
  const live    = props.state === 'live' ? props : null
  const earlier = useCountUp(live?.earlierHr ?? 0)
  const now     = useCountUp(live?.nowHr ?? 0)

  // ── Skeleton ─────────────────────────────────────────────────────────────
  if (props.state === 'skeleton') return <TrendCardSkeleton label={props.label} />

  // ── Locked (free tier) ────────────────────────────────────────────────────
  if (props.state === 'locked') {
    return (
      <div style={{
        background: 'var(--bg-soft)', border: '1px solid var(--line)',
        borderRadius: 'var(--radius-lg)', padding: '20px',
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 'var(--space-5)' }}>
          <span style={{ fontFamily: 'var(--font-ui)', ...MICRO_LABELS.eyebrow, color: 'var(--mute)' }}>
            {props.label ?? TREND_CARD_DEFAULTS.label}
          </span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', marginBottom: 'var(--space-4)' }}>
          <div style={{ flex: 1 }}>
            <div style={{ fontFamily: 'var(--font-ui)', fontSize: '44px', fontWeight: 800, color: 'var(--mute)', opacity: 0.4, fontVariantNumeric: 'tabular-nums', lineHeight: 1 }}>—</div>
            <div style={{ fontFamily: 'var(--font-ui)', fontSize: '13px', fontWeight: 400, color: 'var(--mute)', marginTop: 'var(--space-2)' }}>earlier</div>
          </div>
          <div style={{ fontFamily: 'var(--font-ui)', fontSize: '20px', color: 'var(--mute)', opacity: 0.3 }}>→</div>
          <div style={{ flex: 1 }}>
            <div style={{ fontFamily: 'var(--font-ui)', fontSize: '44px', fontWeight: 800, color: 'var(--mute)', opacity: 0.4, fontVariantNumeric: 'tabular-nums', lineHeight: 1 }}>—</div>
            <div style={{ fontFamily: 'var(--font-ui)', fontSize: '13px', fontWeight: 400, color: 'var(--mute)', marginTop: 'var(--space-2)' }}>now</div>
          </div>
        </div>
        <div style={{ fontFamily: 'var(--font-ui)', fontSize: '13px', fontWeight: 400, color: 'var(--mute)', lineHeight: 1.5, marginBottom: 'var(--space-4)' }}>
          The receipt for your easy days. Months of same-effort runs, compared.
        </div>
        {props.onUpgrade && (
          <Button variant="quiet"
            onClick={props.onUpgrade}>
            Unlock trend →
          </Button>
        )}
      </div>
    )
  }

  // ── Pending (paid, not enough data yet) ───────────────────────────────────
  if (props.state === 'pending') {
    return (
      <>
        <div
          onClick={() => setSheetOpen(true)}
          style={{
            background: 'var(--card)', border: '1px solid var(--line)',
            borderRadius: 'var(--radius-lg)', padding: '20px',
            boxShadow: 'var(--shadow-card)',   // v2 (design_handoff_v2)
            cursor: 'pointer',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 'var(--space-5)' }}>
            <span style={{ fontFamily: 'var(--font-ui)', ...MICRO_LABELS.eyebrow, color: 'var(--mute)' }}>
              {props.label ?? TREND_CARD_DEFAULTS.label}
            </span>
            <span style={{ fontFamily: 'var(--font-ui)', fontSize: '11px', color: 'var(--mute)' }}>ⓘ</span>
          </div>
          {props.progress ? (
            // COACH-TREND-PENDING-01 (founder-approved mockup, 2026-10-30): progress toward the first answer.
            <>
              <div data-trend-progress style={{ fontFamily: 'var(--font-ui)', fontSize: '44px', fontWeight: 800, color: 'var(--ink)', fontVariantNumeric: 'tabular-nums', lineHeight: 1, letterSpacing: '-1px' }}>
                {Math.min(props.progress.runs, props.progress.needRuns)}{' '}
                <span style={{ fontSize: '20px', fontWeight: 600, color: 'var(--mute)', letterSpacing: 0 }}>of {props.progress.needRuns}</span>
              </div>
              <div aria-hidden style={{ display: 'flex', gap: 'var(--space-1)', margin: 'var(--space-3) 0 var(--space-3)' }}>
                {Array.from({ length: props.progress.needRuns }, (_, i) => (
                  <div key={i} style={{ flex: 1, height: '6px', borderRadius: '3px', background: i < props.progress!.runs ? 'var(--moss)' : 'var(--bg-soft)' }} />
                ))}
              </div>
              <div style={{ fontFamily: 'var(--font-ui)', fontSize: '14px', fontWeight: 400, color: 'var(--ink-2)', lineHeight: 1.5 }}>
                {(props.sessionLabel ?? 'easy run') === 'easy run'
                  ? 'Easy runs at your usual distance, two a month for two months. Then I can tell you whether easy is costing you less heart rate.'
                  : `${capitalise(props.sessionLabel!)}s at your usual distance, two a month for two months. Then I can tell you whether they are costing you less heart rate.`}
              </div>
            </>
          ) : (
            <>
              <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', marginBottom: 'var(--space-4)' }}>
                <div style={{ flex: 1 }}>
                  <div style={{ fontFamily: 'var(--font-ui)', fontSize: '44px', fontWeight: 800, color: 'var(--mute)', opacity: 0.5, fontVariantNumeric: 'tabular-nums', lineHeight: 1 }}>—</div>
                  <div style={{ fontFamily: 'var(--font-ui)', fontSize: '13px', fontWeight: 400, color: 'var(--mute)', marginTop: 'var(--space-2)' }}>earlier</div>
                </div>
                <div style={{ fontFamily: 'var(--font-ui)', fontSize: '20px', color: 'var(--mute)', opacity: 0.4 }}>→</div>
                <div style={{ flex: 1 }}>
                  <div style={{ fontFamily: 'var(--font-ui)', fontSize: '44px', fontWeight: 800, color: 'var(--mute)', opacity: 0.5, fontVariantNumeric: 'tabular-nums', lineHeight: 1 }}>—</div>
                  <div style={{ fontFamily: 'var(--font-ui)', fontSize: '13px', fontWeight: 400, color: 'var(--mute)', marginTop: 'var(--space-2)' }}>now</div>
                </div>
              </div>
              <div style={{ fontFamily: 'var(--font-ui)', fontSize: '13px', fontWeight: 400, color: 'var(--ink-2)', lineHeight: 1.5 }}>
                The trend lands after a few months of same-effort runs. Compounds quietly.
              </div>
            </>
          )}
        </div>
        {sheetOpen && (
          <ExplanationSheet
            onClose={() => setSheetOpen(false)}
            state="pending"
            eyebrow={props.label}
            runNoun={props.sessionLabel}
          />
        )}
      </>
    )
  }

  // ── Steady (series exists, change below the noise floor) ─────────────────
  // COACH-TREND-PENDING-01, Coaching Board 2026-10-30: numbers and the word "steady"; no colour, no up/down word.
  // The pace line states a pace change plainly: steady heart rate at a faster pace IS progress, and the card must not
  // hide it behind "not calling it yet".
  if (props.state === 'steady') {
    const units = props.preferredUnits ?? 'km'
    const from = formatPace(props.earlierPace ?? null, units)
    const to   = formatPace(props.nowPace ?? null, units)
    const paceMoved = props.earlierPace != null && props.nowPace != null
      && paceContext({ earlierHr: props.earlierHr, nowHr: props.nowHr, earlierMonth: props.sinceMonth, earlierPace: props.earlierPace, nowPace: props.nowPace }) !== 'unknown'
      && Math.abs(props.nowPace - props.earlierPace) >= TREND_PACE_CONFOUND_SEC_PER_KM
    const noun = props.sessionLabel ?? TREND_CARD_DEFAULTS.sessionLabel
    return (
      <div data-trend-steady style={{
        background: 'var(--card)', border: '1px solid var(--line)',
        borderRadius: 'var(--radius-lg)', padding: '20px', boxShadow: 'var(--shadow-card)',
      }}>
        <div style={{ marginBottom: 'var(--space-4)' }}>
          <span style={{ fontFamily: 'var(--font-ui)', ...MICRO_LABELS.eyebrow, color: 'var(--mute)' }}>
            {props.label ?? TREND_CARD_DEFAULTS.label}
          </span>
        </div>
        <div style={{ fontFamily: 'var(--font-ui)', fontSize: '44px', fontWeight: 800, color: 'var(--ink)', fontVariantNumeric: 'tabular-nums', lineHeight: 1, letterSpacing: '-1px' }}>
          {Math.round(props.earlierHr)}{' '}
          <span style={{ fontSize: '20px', fontWeight: 600, color: 'var(--mute)', letterSpacing: 0 }}>→</span>{' '}
          {Math.round(props.nowHr)}
          <span style={{ fontSize: '17px', fontWeight: 600, color: 'var(--mute)', marginLeft: 'var(--space-1)', letterSpacing: 0 }}>bpm</span>
        </div>
        <div style={{ fontFamily: 'var(--font-ui)', fontSize: '14px', fontWeight: 400, color: 'var(--ink-2)', lineHeight: 1.5, marginTop: 'var(--space-3)' }}>
          Steady since {props.sinceMonth}, across {props.cohortSize} {noun}s. A change under {props.noiseFloorBpm} bpm is noise, so I am not calling it yet.
          {paceMoved && from && to ? ` You were running ${from}, now ${to}.` : ''}
        </div>
      </div>
    )
  }

  // ── Live ──────────────────────────────────────────────────────────────────
  // Props confirmed as TrendCardLive here.
  const { earlierMonth, earlierHr, nowHr, cohortSize, windowMonths, gloss, label, sessionLabel, glossless, series, earlierPace, nowPace, preferredUnits, moment } = props
  const eyebrow    = label        ?? TREND_CARD_DEFAULTS.label
  const runNoun    = sessionLabel ?? TREND_CARD_DEFAULTS.sessionLabel
  const spark      = buildTrendSparkline(series)

  // ADR-015: every pace string comes from `lib/format.ts` and converts to the
  // reader's unit. A hardcoded "/km" here is the FMT-02 defect, again.
  const paceCtx = paceContext({ earlierHr, nowHr, earlierMonth, earlierPace, nowPace })
  const paceNote = (() => {
    const units = preferredUnits ?? 'km'
    const from = formatPace(earlierPace, units)
    const to   = formatPace(nowPace, units)
    if (!from || !to) return null
    if (paceCtx === 'confounds') {
      return `You were running ${from}, now ${to}, so this is not a like-for-like comparison.`
    }
    return `At a similar pace: ${from} then, ${to} now.`
  })()

  // Count-up values come from the hoisted calls above (HOOKS-ORDER-01).
  // Gloss fades in after both count-ups complete.
  const glossVisible = earlier.done && now.done

  return (
    <>
      <div
        onClick={() => setSheetOpen(true)}
        style={{
          background: 'var(--card)', border: '1px solid var(--line)',
          borderRadius: 'var(--radius-lg)', padding: '20px',
          cursor: 'pointer',
        }}
      >
        {/* Eyebrow */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 'var(--space-5)' }}>
          <span style={{ fontFamily: 'var(--font-ui)', ...MICRO_LABELS.eyebrow, color: 'var(--mute)' }}>
            {eyebrow}
          </span>
          <span style={{ fontFamily: 'var(--font-ui)', fontSize: '10px', fontWeight: 400, color: 'var(--mute)', opacity: 0.8 }}>
            across {cohortSize} {runNoun}{cohortSize !== 1 ? 's' : ''} · {windowMonths}mo
          </span>
        </div>

        {/* Metric pair: earlier → now */}
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 'var(--space-3)', marginBottom: 'var(--space-5)' }}>
          <MetricPair value={String(earlier.value)} label={`${earlierMonth} avg`} />
          <div style={{
            fontFamily: 'var(--font-ui)', fontSize: '20px', fontWeight: 400,
            color: 'var(--mute)', lineHeight: 1, marginTop: 'var(--space-3)', flexShrink: 0,
          }}>
            →
          </div>
          <MetricPair value={String(now.value)} label="now" />
        </div>

        {/* ── Is the comparison fair? ──────────────────────────────────
            SLT 2026-09-12 rejected pace as a METRIC here: a pace number in
            moss on a trend card is a reward attached to easy-run speed, which
            points away from the one behaviour this product exists to enforce
            (Wood's kill mandate, unopposed). It survives only as EVIDENCE —
            uncoloured, unranked, subordinate to the HR claim it qualifies.
            Sutherland: same digits, different position, different object. ── */}
        {paceNote && (
          <div style={{
            fontFamily: 'var(--font-ui)', fontSize: '12px', color: 'var(--mute)',
            lineHeight: 1.45, marginTop: '-12px', marginBottom: 'var(--space-4)',
          }}>
            {paceNote}
          </div>
        )}

        {/* ── The line between the two numbers ──────────────────────────
            The series was always in the trend payload and the Coach fetch
            read buckets[0] and buckets[last] and dropped the middle, so the
            card could say "151 to 144" but not whether that was a steady
            drift or a spike and a recovery. Renders only when three or more
            months are usable (`SPARKLINE_MIN_POINTS`) — two points are a
            straight segment between numbers already shown in 44pt. ── */}
        {spark && (
          <div style={{ marginBottom: 'var(--space-5)' }}>
            <TrendSparkline
              spark={spark}
              // Moss only when the fall is an achievement. If pace explains the
              // heart rate, the sentence above refuses the claim — the line
              // must not go on celebrating it in brand colour. One verdict per
              // card, from one owner (`paceContext`).
              improving={spark.delta < 0 && paceCtx !== 'confounds'}
              runNoun={runNoun}
            />
          </div>
        )}

        {/* COACH-SEEN-MOMENTS-01: the earned line, the card's conclusion. Ink, one moss dot, no motion. */}
        {moment && (
          <div style={{ marginBottom: glossless ? 0 : 'var(--space-4)' }}>
            <EarnedLine text={moment} />
          </div>
        )}

        {/* AI section — CoachByline + gloss, separated by a border + left rail.
            CO-ONE: glossless mode hides this block entirely on Coach so the
            trend reads as raw evidence with no second Kit voice. Interpretation
            folds into the one Kit read at the top of the screen. */}
        {!glossless && (
          <div style={{ borderTop: '1px solid var(--line)', paddingTop: 'var(--space-4)', position: 'relative', paddingLeft: '14px' }}>
            {/* 3px moss left rail — AI-card companion (Pattern 16b) */}
            <div style={{
              position: 'absolute', left: '8px', top: '14px', bottom: '0',
              width: '3px', background: 'var(--moss)', borderRadius: '2px',
            }} />

            <div style={{ marginBottom: gloss ? '10px' : 0 }}>
              <CoachByline
                working={!gloss && !glossVisible}
                role={eyebrow}
              />
            </div>

            {gloss && (
              <p style={{
                fontFamily: 'var(--font-ui)', fontSize: '13px', fontWeight: 400,
                color: 'var(--ink-2)', lineHeight: 1.55, margin: 0,
                opacity: glossVisible ? 1 : 0,
                transition: 'opacity 0.2s ease-out',
              }}>
                {gloss}
              </p>
            )}

            {/* When no gloss came back from AI (silent fallback) */}
            {!gloss && glossVisible && (
              <p style={{ fontFamily: 'var(--font-ui)', fontSize: '13px', fontWeight: 400, color: 'var(--mute)', lineHeight: 1.55, margin: 0 }}>
                {runNoun.charAt(0).toUpperCase() + runNoun.slice(1)} HR, {earlierMonth} to now.
              </p>
            )}
          </div>
        )}
      </div>

      {sheetOpen && (
        <ExplanationSheet
          onClose={() => setSheetOpen(false)}
          state="live"
          windowMonths={windowMonths}
          eyebrow={eyebrow}
          runNoun={runNoun}
          hasLine={!!spark}
        />
      )}
    </>
  )
}
