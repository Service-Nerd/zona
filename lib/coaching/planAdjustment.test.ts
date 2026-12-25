import { describe, it, expect } from 'vitest'
import { checkAdjustmentTriggers } from './planAdjustment'
import { buildAdjustmentSignals } from './adjustmentEngine'
import {
  LONG_RUN_SHORTFALL_REDUCE_PCT,
  TAPER_PROTECTION_WEEKS,
} from './constants'
import type { Session } from '@/types/plan'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { formatDuration } from '@/lib/format'

// ENGINE-02 — long-run shortfall trigger.
// We exercise it through the public checkAdjustmentTriggers() entry point so the
// test also proves trigger priority + guards don't swallow it. The input below is
// deliberately "quiet" on every higher-priority signal (no fatigue, flat load
// ratio, no HR/EF data) so long_run_shortfall is the only thing that can fire.

const longSession = (km: number): Session => ({
  type: 'long',
  label: 'Long run',
  detail: null,
  distance_km: km,
})

const restSession = (): Session => ({
  type: 'rest',
  label: 'Rest',
  detail: null,
})

// 7-session week (mon→sun) with rest days everywhere except sun = long.
// RESHAPE-FIX-WAVE1: checkAdjustmentTriggers enforces a 7-element array of
// valid sessions at entry; tests must match the contract the engine sees in
// production. Rest sentinels here are the same shape the rule engine emits
// for empty days.
const longRunWeek = (longKm: number): Session[] => [
  restSession(), restSession(), restSession(),
  restSession(), restSession(), restSession(),
  longSession(longKm),
]

// §66 Amendment 1 — the duration-anchored sibling. A beginner's long run carries
// `duration_mins` with `distance_km` ABSENT (SESSION-KM-01: 95.8% of their
// sessions), which is the shape the trigger could not see at all until now.
const longSessionMins = (mins: number): Session => ({
  type: 'long',
  label: 'Long run',
  detail: null,
  duration_mins: mins,
} as unknown as Session)

const longRunWeekMins = (mins: number): Session[] => [
  restSession(), restSession(), restSession(),
  restSession(), restSession(), restSession(),
  longSessionMins(mins),
]

// A baseline input with all higher-priority triggers neutralised and guards open.
// Override per-test as needed.
const baseInput = () => ({
  currentWeekN: 6,
  totalWeeks: 12, // 6 weeks remaining > TAPER_PROTECTION_WEEKS → guards open
  currentWeekSessions: longRunWeek(20), plan: null,
  linkedKm: 40,
  offPlanKm: 0,
  plannedKm: 40, // shadow load ~0
  priorWeeksKm: [40, 40, 40, 40], // acute:chronic ~1.0
  hrInZoneData: [], // zone discipline → null, zone_drift skipped
  efTrendPct: null, // ef_decline skipped
  adjustmentsThisWeek: 0,
  currentPhase: 'build' as const,
})

describe('ENGINE-02 — long_run_shortfall', () => {
  it('🔴 short long runs with nothing left to cut are not answered with "fitness may have moved"', () => {
    const fast = [5, 5, 4, 4].map(weekN => ({ paceScore: 1, hrAboveCeilingPct: 0, weekN }))
    const done = longRunWeek(17).map((x, i) => i === 6 ? ({ ...x, trimmed: true } as Session) : x)
    const input = { ...baseInput(), currentWeekSessions: done, recentQualityAnalyses: fast }
    expect(checkAdjustmentTriggers(input)?.trigger.type, 'the fixture must earn the fitness signal').toBe('fitness_signal')
    expect(checkAdjustmentTriggers({ ...input, recentLongRunAnalyses: [
      { actualKm: 14, plannedKm: 20, weekN: 5 }, { actualKm: 13, plannedKm: 18, weekN: 4 },
    ] })).toBeNull()
  })

  it('fires when 2 consecutive long runs finish under 82% of plan', () => {
    const result = checkAdjustmentTriggers({
      ...baseInput(),
      recentLongRunAnalyses: [
        { actualKm: 14, plannedKm: 20, weekN: 5 }, // 70%
        { actualKm: 13, plannedKm: 18, weekN: 4 }, // 72%
      ],
    })

    expect(result).not.toBeNull()
    expect(result!.trigger.type).toBe('long_run_shortfall')
    expect(result!.adjustmentType).toBe('reduce_volume')
    expect(result!.requiresConfirmation).toBe(true)

    // The long run is trimmed by the configured reduce pct (20 → 17).
    const longAfter = result!.sessionsAfter.find(s => s.type === 'long')
    expect(longAfter?.distance_km).toBe(
      Math.round(20 * LONG_RUN_SHORTFALL_REDUCE_PCT * 10) / 10,
    )
    // avgCompletionPct is reported in trigger detail (71% here).
    expect(result!.trigger.detail.avgCompletionPct).toBe(71)
  })

  it('does NOT fire on a single short long run', () => {
    const result = checkAdjustmentTriggers({
      ...baseInput(),
      recentLongRunAnalyses: [{ actualKm: 14, plannedKm: 20, weekN: 5 }],
    })
    expect(result).toBeNull()
  })

  it('does NOT fire when long runs are at/above 82% completion', () => {
    const result = checkAdjustmentTriggers({
      ...baseInput(),
      recentLongRunAnalyses: [
        { actualKm: 18, plannedKm: 20, weekN: 5 }, // 90%
        { actualKm: 17, plannedKm: 18, weekN: 4 }, // 94%
      ],
    })
    expect(result).toBeNull()
  })

  it('does NOT fire when the two shortfalls are not in consecutive weeks', () => {
    const result = checkAdjustmentTriggers({
      ...baseInput(),
      recentLongRunAnalyses: [
        { actualKm: 14, plannedKm: 20, weekN: 8 },
        { actualKm: 13, plannedKm: 18, weekN: 2 }, // 6-week gap → not a pattern
      ],
    })
    expect(result).toBeNull()
  })

  it('is suppressed inside the taper-protection window (protects the peak long run)', () => {
    const result = checkAdjustmentTriggers({
      ...baseInput(),
      currentWeekN: 12 - TAPER_PROTECTION_WEEKS + 1, // inside protection window
      recentLongRunAnalyses: [
        { actualKm: 14, plannedKm: 20, weekN: 9 },
        { actualKm: 13, plannedKm: 18, weekN: 8 },
      ],
    })
    expect(result).toBeNull()
  })
})

// RESHAPE-FIX-WAVE1 — defects 1 and 2 regression tests. These prove the
// engine's structural contracts hold: a malformed week is loud (Defect 1),
// and a make-up session is written into the freeDay slot (Defect 2).
describe('RESHAPE-FIX-WAVE1 — structural invariants', () => {
  it('throws when currentWeekSessions has fewer than 7 entries (Defect 1 contract)', () => {
    expect(() =>
      checkAdjustmentTriggers({
        ...baseInput(),
        currentWeekSessions: [longSession(20)], // legacy 1-entry shape
      }),
    ).toThrow(/7 entries/)
  })

  it('throws when a day slot is null (Defect 1 contract)', () => {
    const week = longRunWeek(20)
    ;(week as Array<Session | null>)[3] = null // thu vacant
    expect(() =>
      checkAdjustmentTriggers({
        ...baseInput(),
        currentWeekSessions: week as Session[],
      }),
    ).toThrow(/thu.*not a valid session/)
  })

  it('writes the make-up session INTO the freeDay slot, not appended (Defect 2)', () => {
    // Week: mon easy, tue rest, wed strength (skipped), thu rest (free slot),
    // fri easy, sat easy, sun long. User skipped wed strength with "Life got
    // busy" — engine should propose make-up at thu (the first free remaining
    // slot), landing in array index 3.
    const easy = (km: number): Session => ({
      type: 'easy', label: 'Easy run', detail: null, distance_km: km,
    })
    const strength = (): Session => ({
      type: 'strength', label: 'Mobility only', detail: null,
    })
    const week: Session[] = [
      easy(8),         // 0 mon
      restSession(),   // 1 tue
      strength(),      // 2 wed — this is what was skipped
      restSession(),   // 3 thu — this is the freeDay
      easy(6),         // 4 fri
      easy(5),         // 5 sat
      longSession(18), // 6 sun
    ]

    const result = checkAdjustmentTriggers({
      ...baseInput(),
      currentWeekSessions: week,
      skipSignal: {
        reason: 'Life got busy',
        sessionType: 'strength',
        sessionDay: 'wed',
        weekSessionsByDay: {
          mon: week[0], tue: week[1], wed: week[2], thu: week[3],
          fri: week[4], sat: week[5], sun: week[6],
        },
      },
    })

    expect(result).not.toBeNull()
    expect(result!.trigger.type).toBe('skip_with_reason')
    // Critical: the array stays length-7; the make-up replaces thu's rest.
    expect(result!.sessionsAfter).toHaveLength(7)
    expect(result!.sessionsAfter[3].type).toBe('strength')
    expect(result!.sessionsAfter[3].label).toMatch(/Make-up/)
    // Pre-fix bug would have appended at index 7 and left thu as rest.
    expect((result!.sessionsAfter as any)[7]).toBeUndefined()
    expect(result!.trigger.detail.freeDay).toBe('thu')
  })
})

// ─── §12 Amendment 1 / TRIGGER-AUDIT-01 — the zone_drift trigger ──────────────
//
// ⚠️ This trigger had NO coverage. Every existing test passed `hrInZoneData: []`,
// which makes the score null and skips the gate entirely, so the suite was green
// while the trigger fired on the wrong quantity in production.
//
// The defect: it gated on `zoneDisciplineScore < 50` — the km-weighted mean of
// `hr_in_zone_pct`, a BAND. §12 prescribes a CAP ("Easy runs are capped at the
// top of Z2"), so running BELOW Z2 breaks no principle. Measured 2026-09-13:
// 3 of 17 runs under that threshold were predominantly too EASY, and the trigger
// then silently rewrote every easy/long coach note to "Easy sessions trending
// hard". Same class as R30, but this one changes the PLAN, not a card.
describe('§12 Amendment 1 — zone_drift is directional', () => {
  const gentleWeek = [
    // A runner doing genuinely easy running: well BELOW the cap, nothing above it.
    { hrInZonePct: 17, aboveCeilingPct: 0,  actualLoadKm: 10 },
    { hrInZonePct: 47, aboveCeilingPct: 2,  actualLoadKm: 8 },
    { hrInZonePct: 52, aboveCeilingPct: 1,  actualLoadKm: 12 },
  ]
  const hotWeek = [
    // A runner turning easy runs into medium ones: over the cap for much of it.
    { hrInZonePct: 40, aboveCeilingPct: 47, actualLoadKm: 10 },
    { hrInZonePct: 30, aboveCeilingPct: 65, actualLoadKm: 8 },
    { hrInZonePct: 55, aboveCeilingPct: 23, actualLoadKm: 12 },
  ]

  it('does NOT fire on a runner who ran too EASY (the defect)', () => {
    // Every one of these sits under the old `< 50 in zone` gate, so the previous
    // implementation flagged them and told them they were "trending hard".
    const result = checkAdjustmentTriggers({ ...baseInput(), hrInZoneData: gentleWeek })
    expect(result?.trigger.type).not.toBe('zone_drift')
  })

  it('a week with ZERO time above the cap can never be drift', () => {
    const result = checkAdjustmentTriggers({
      ...baseInput(),
      hrInZoneData: [{ hrInZonePct: 17, aboveCeilingPct: 0, actualLoadKm: 10 }],
    })
    expect(result?.trigger.type).not.toBe('zone_drift')
  })

  it('DOES fire when the easy running actually sat above its ceiling', () => {
    const result = checkAdjustmentTriggers({ ...baseInput(), hrInZoneData: hotWeek })
    expect(result?.trigger.type).toBe('zone_drift')
  })

  it('the summary states what was measured, and it is now true', () => {
    const result = checkAdjustmentTriggers({ ...baseInput(), hrInZoneData: hotWeek })
    expect(result?.summary).toMatch(/above its zone ceiling/)
    // The old copy asserted "Easy sessions trending hard" even for the gentle
    // week. Whatever it says now must be derived from the measured direction.
    expect(result?.summary).toMatch(/\d+%/)
  })

  it('APPENDS its note instead of destroying the prescription', () => {
    // It assigned a fresh single-element array, deleting whatever the engine had
    // already put there — §24e's ultra fuelling cue, §96's overdo cue, §80's
    // time-on-feet note. A silent auto-applied adjustment was erasing coaching
    // the board had ruled on.
    const withNote = longRunWeek(20).map(s =>
      s.type === 'rest' ? s : { ...s, coach_notes: ['Fuel every 25–30 minutes.'] as [string] })
    const result = checkAdjustmentTriggers({
      ...baseInput(),
      currentWeekSessions: withNote,
      hrInZoneData: hotWeek,
    })
    expect(result?.trigger.type).toBe('zone_drift')
    const long = result!.sessionsAfter.find(s => s.type !== 'rest')!
    const notes = (long.coach_notes ?? []).filter(Boolean) as string[]
    expect(notes, 'the original prescription survives').toContain('Fuel every 25–30 minutes.')
    expect(notes.some(n => /HR ceiling enforced/.test(n)), 'and the cue is added').toBe(true)
  })

  it('does not stack its own note on repeat firings', () => {
    const alreadyFlagged = longRunWeek(20).map(s =>
      s.type === 'rest' ? s : { ...s, coach_notes: ['Zone 2 only. HR ceiling enforced: if HR climbs, slow down.'] as [string] })
    const result = checkAdjustmentTriggers({
      ...baseInput(),
      currentWeekSessions: alreadyFlagged,
      hrInZoneData: hotWeek,
    })
    const long = result!.sessionsAfter.find(s => s.type !== 'rest')!
    const notes = (long.coach_notes ?? []).filter(Boolean) as string[]
    expect(notes.filter(n => /HR ceiling enforced/.test(n)).length).toBe(1)
  })
})

// §66 AMENDMENT 1 — the shortfall is measured on the axis the session is
// anchored on (Coaching Board 2026-09-14, LR-SHORTFALL-DURATION-01).
//
// §66 as originally written said duration-primary long runs were "out of scope
// (no distance to fall short of)". True, and incomplete: §80 — written later —
// holds that a duration-anchored session's prescription IS its time on feet, so
// there IS something to fall short of. Measured on the 621-plan cohort grid
// before this change: 2,547 of 7,965 long runs (32.0%) were dropped, and the
// trigger was completely dead on 153 of 621 plans (24.6%).
describe('§66 Amendment 1 — duration-anchored long runs', () => {
  it('fires when 2 consecutive long runs finish under 82% of prescribed TIME', () => {
    const result = checkAdjustmentTriggers({
      ...baseInput(),
      currentWeekSessions: longRunWeekMins(90),
      recentLongRunAnalyses: [
        { actualKm: 9, plannedKm: null, actualMins: 62, plannedMins: 90, weekN: 5 }, // 69%
        { actualKm: 8, plannedKm: null, actualMins: 58, plannedMins: 80, weekN: 4 }, // 73%
      ],
    })
    expect(result, 'the trigger was dead for this cohort before §66 Amendment 1').not.toBeNull()
    expect(result!.trigger.type).toBe('long_run_shortfall')
    expect(result!.requiresConfirmation, '§66: a structural change is the runner\'s call').toBe(true)
  })

  it('trims in MINUTES and never writes a kilometre figure', () => {
    // THE SECOND GATE. The trim read `if (isLongRun(s) && s.distance_km)`, so a
    // firing trigger would have shown a confirmation tile promising a change
    // that did nothing. Writing km onto a duration-anchored session would also
    // convert the runner's plan to an axis it has never spoken in (§80).
    const result = checkAdjustmentTriggers({
      ...baseInput(),
      currentWeekSessions: longRunWeekMins(90),
      recentLongRunAnalyses: [
        { actualKm: null, plannedKm: null, actualMins: 62, plannedMins: 90, weekN: 5 },
        { actualKm: null, plannedKm: null, actualMins: 58, plannedMins: 80, weekN: 4 },
      ],
    })
    const longAfter = result!.sessionsAfter.find(s => s.type === 'long')
    expect(longAfter?.duration_mins).toBe(Math.round(90 * LONG_RUN_SHORTFALL_REDUCE_PCT))
    expect(longAfter?.distance_km, 'must stay absent — the plan does not speak in km').toBeUndefined()
    // ⚠️ ASSERTED AGAINST THE OWNER, NOT A SPELLING. This read `toContain('min')`
    // as a proxy for "this note is a DURATION", and went red when the note
    // started obeying ADR-015's ≥60 rule: 72 minutes is `1h 12`, and the word
    // "min" is not in it. The guarantee is that the note speaks in TIME and
    // never in distance — which is what these two assertions now say.
    const note = String(longAfter?.coach_notes?.[0])
    expect(note).toContain(formatDuration(Math.round(90 * LONG_RUN_SHORTFALL_REDUCE_PCT))!)
    expect(note, 'the plan does not speak in km').not.toMatch(/\d\s*(km|mi)\b/)
  })

  it('a runner who completes the FULL time but slowly is NOT short', () => {
    // ⚠️ THE CASE THAT DECIDED THE AXIS. Deriving km from the pace band would
    // recover 100% of these sessions — and would report this runner short,
    // because §80 expects walk breaks and time on feet accumulates whether or
    // not every step is running. They did the session exactly as prescribed.
    const result = checkAdjustmentTriggers({
      ...baseInput(),
      currentWeekSessions: longRunWeekMins(90),
      recentLongRunAnalyses: [
        { actualKm: 9.5, plannedKm: null, actualMins: 90, plannedMins: 90, weekN: 5 },
        { actualKm: 8.9, plannedKm: null, actualMins: 80, plannedMins: 80, weekN: 4 },
      ],
    })
    expect(result, 'full time completed — reducing this runner would be punishing them for walking').toBeNull()
  })

  it('the same 82% governs both axes — parity, recorded as a default not a finding', () => {
    const justInside = checkAdjustmentTriggers({
      ...baseInput(),
      currentWeekSessions: longRunWeekMins(100),
      recentLongRunAnalyses: [
        { actualKm: null, plannedKm: null, actualMins: 83, plannedMins: 100, weekN: 5 },
        { actualKm: null, plannedKm: null, actualMins: 83, plannedMins: 100, weekN: 4 },
      ],
    })
    expect(justInside, '83% is above the 82% floor').toBeNull()

    const justOutside = checkAdjustmentTriggers({
      ...baseInput(),
      currentWeekSessions: longRunWeekMins(100),
      recentLongRunAnalyses: [
        { actualKm: null, plannedKm: null, actualMins: 81, plannedMins: 100, weekN: 5 },
        { actualKm: null, plannedKm: null, actualMins: 81, plannedMins: 100, weekN: 4 },
      ],
    })
    expect(justOutside).not.toBeNull()
  })

  it('DISTANCE still wins when the session carried one — no axis flip-flopping', () => {
    // A row carrying both must be judged on distance, because that is what the
    // session prescribed. Guards against the time axis quietly taking over.
    const result = checkAdjustmentTriggers({
      ...baseInput(),
      recentLongRunAnalyses: [
        // 95% of distance (fine) but only 60% of time — a fast run, not a short one.
        { actualKm: 19, plannedKm: 20, actualMins: 72, plannedMins: 120, weekN: 5 },
        { actualKm: 17, plannedKm: 18, actualMins: 68, plannedMins: 115, weekN: 4 },
      ],
    })
    expect(result, 'distance-anchored sessions are judged on distance').toBeNull()
  })

  it('a row comparable on NEITHER axis is still dropped', () => {
    const result = checkAdjustmentTriggers({
      ...baseInput(),
      currentWeekSessions: longRunWeekMins(90),
      recentLongRunAnalyses: [
        { actualKm: null, plannedKm: null, actualMins: null, plannedMins: null, weekN: 5 },
        { actualKm: null, plannedKm: null, actualMins: null, plannedMins: null, weekN: 4 },
      ],
    })
    expect(result).toBeNull()
  })
})

describe('the guard is against the REAL assembly, not a mirror of it', () => {
  // 🔴 THIS BLOCK USED TO READ `app/api/adjust-plan/route.ts` AS TEXT, and its own
  // comment said why: *"planAdjustment is pure and testable; the ROUTE is where the
  // axes are assembled, and the original defect lived there."* True of a Next
  // handler. **False of the problem** — `ADJUST-ENGINE-ENTRY-01` moved the assembly
  // behind `buildAdjustmentSignals`, which is a function of its arguments, so the
  // §66 Amendment 1 rule is now asserted as DATA instead of as a substring.
  //
  // ⚠️ ONE SOURCE ARM SURVIVES AND IS CORRECT WHERE IT IS: the `.select()` is a
  // property of the QUERY, which is persistence and stayed in the route (ADR-003).
  // Nothing but reading the route can check that a column is fetched at all.
  const routeSrc = readFileSync(join(process.cwd(), 'app/api/adjust-plan/route.ts'), 'utf8')

  it('the route selects both axes from run_analysis', () => {
    expect(routeSrc).toContain('actual_load_mins, planned_load_mins')
  })

  /** A duration-anchored long run: `duration_mins` set, `distance_km` ABSENT.
   *  95.8% of a beginner's sessions are this shape and 0% of an experienced
   *  runner's, which is why the km-only derivation went unnoticed. */
  const durationLongRun = (mins: number): Session => ({
    type: 'long', label: 'Long run', detail: null, duration_mins: mins,
  } as unknown as Session)

  const planWith = (session: Session) => ({
    weeks: [
      { n: 1, date: '2026-09-28', weekly_km: 30, sessions: { sun: session } },
      { n: 2, date: '2026-10-05', weekly_km: 30, sessions: { sun: session } },
    ],
  } as never)

  const signalsFor = (session: Session, row: Record<string, unknown>) =>
    buildAdjustmentSignals({
      plan: planWith(session),
      weekN: 2,
      isManual: false,
      adjustmentsThisWeek: 0,
      analyses: [{
        week_n: 1, session_day: 'sun',
        hr_in_zone_pct: null, actual_load_km: null, planned_load_km: null,
        actual_load_mins: null, planned_load_mins: null, ef_trend_pct: null,
        pace_score: null, hr_above_ceiling_pct: null, distance_score: null,
        ...row,
      }],
      completions: [],
      weeklyLoad: new Map(),
    })

  it('🔴 a TIME-comparable long run survives the assembly — the defect, as data', () => {
    // The row carries minutes and no kilometres at all. Under the old
    // `plannedKm: s.distance_km ?? null` derivation this row was dropped
    // downstream and the trigger was blind to every duration-anchored plan.
    const signals = signalsFor(durationLongRun(70), {
      actual_load_mins: 52, planned_load_mins: 70,
    })
    expect(signals.recentLongRunAnalyses, 'a time-comparable row was dropped').toHaveLength(1)
    const [r] = signals.recentLongRunAnalyses!
    expect(r.plannedMins).toBe(70)
    expect(r.actualMins).toBe(52)
    // §66 Am.1: BOTH axes are passed and `shortfallAxis` picks. A km of null is
    // the honest answer for a session anchored on time, never a zero.
    expect(r.plannedKm).toBeNull()
    expect(r.actualKm).toBeNull()
  })

  it('and the stored analysis wins over the plan, because the plan can be reshaped since', () => {
    // `planned_load_km` on the row is what the runner was measured against;
    // `distance_km` on the session is what the plan says TODAY.
    const signals = signalsFor(
      { type: 'long', label: 'Long run', detail: null, distance_km: 24 } as Session,
      { actual_load_km: 18, planned_load_km: 20 },
    )
    expect(signals.recentLongRunAnalyses![0].plannedKm).toBe(20)
  })

  it('a row comparable on NEITHER axis is dropped, which is the other direction', () => {
    // An arm that only proves rows get through cannot tell a filter from a
    // pass-through. This is the half that keeps the filter honest.
    const signals = signalsFor(durationLongRun(70), { pace_score: 100 })
    expect(signals.recentLongRunAnalyses).toHaveLength(0)
  })

  it('analyse-run writes both axes', () => {
    const analyseSrc = readFileSync(join(process.cwd(), 'app/api/analyse-run/route.ts'), 'utf8')
    expect(analyseSrc).toContain('planned_load_mins:')
    expect(analyseSrc).toContain('actual_load_mins:')
    // Moving time, not elapsed — walking registers as movement (§80/Willy).
    expect(analyseSrc).toContain('activity.moving_time_s')
  })
})

// ─── SKIP-MAKEUP-DAY-01 (2026-10-25, the founder's own plan) ──────────────────────────────────────────────────────
// A Tuesday easy run skipped ("Life got busy") was given a make-up on Wednesday: a day he cannot train, already past
// (it was Sunday), and an empty session (no distance, time or pace). The route then offered it as pending.
describe('SKIP-MAKEUP-DAY-01 — a make-up lands on a day you can train, not in the past, and is the run you skipped', () => {
  const tue: Session = { type: 'easy', label: 'Easy run — Zone 2', detail: null, distance_km: 9, duration_mins: 60,
    pace_target: '5:53–7:02 /km', hr_target: '< 145 bpm', zone: 'Zone 2' } as Session
  const fri: Session = { ...tue }
  const sun: Session = { type: 'easy', label: 'Long run — Zone 2', detail: null, distance_km: 12.5, duration_mins: 81 } as Session
  const week: Session[] = [restSession(), tue, restSession(), restSession(), fri, restSession(), sun]
  const byDay = { mon: week[0], tue: week[1], wed: week[2], thu: week[3], fri: week[4], sat: week[5], sun: week[6] }
  const skip = (over: Record<string, unknown> = {}) => checkAdjustmentTriggers({
    ...baseInput(), currentWeekSessions: week,
    skipSignal: { reason: 'Life got busy', sessionType: 'easy', sessionDay: 'tue', weekSessionsByDay: byDay, ...over },
  } as never)

  it('🔴 the founder\'s case: Mon/Wed/Thu/Sat blocked, logged on Sunday → no make-up is proposed at all', () => {
    expect(skip({ blockedDays: ['monday', 'wednesday', 'thursday', 'saturday'], earliestDayIdx: 6 })).toBeNull()
  })
  it('🔴 never a blocked day: Wednesday blocked, Thursday open → Thursday', () => {
    const r = skip({ blockedDays: ['wednesday'], earliestDayIdx: 1 })!
    expect(r.trigger.detail.freeDay).toBe('thu')
  })
  it('🔴 never a day that has passed: logged on Thursday, Wednesday open → Saturday, not Wednesday', () => {
    const r = skip({ blockedDays: [], earliestDayIdx: 3 })!
    expect(r.trigger.detail.freeDay).toBe('thu')
    const r2 = skip({ blockedDays: ['thursday'], earliestDayIdx: 3 })!
    expect(r2.trigger.detail.freeDay).toBe('sat')
  })
  it('🔴 the make-up is the skipped run: same distance, time, pace and heart rate', () => {
    const r = skip({ blockedDays: [], earliestDayIdx: 1 })!
    const m = r.sessionsAfter[2]
    expect(m.label).toMatch(/Make-up/)
    expect([m.distance_km, m.duration_mins, m.pace_target, m.hr_target]).toEqual([9, 60, '5:53–7:02 /km', '< 145 bpm'])
  })
  it('no skipped run on that day → no make-up', () => {
    expect(skip({ sessionDay: 'wed', blockedDays: [], earliestDayIdx: 1 })).toBeNull()
  })
})

describe('SKIP-MAKEUP-DAY-01 — the route never offers a change that breaks the plan\'s rules', () => {
  it('a reshape with error violations returns no adjustment, after recording it', () => {
    const src = readFileSync(join(process.cwd(), 'app/api/adjust-plan/route.ts'), 'utf8')
    const at = src.indexOf("'reshape_invalid',")
    expect(at).toBeGreaterThan(-1)
    const after = src.slice(at, src.indexOf('const adjustmentRow', at))
    // SKIP-MAKEUP-DAY-01's property: no adjustment is OFFERED. Pinned on the field, not the
    // whole literal — the literal changed under PLAN-CHECK-REFUSED-01 and this arm caught it,
    // which is the suite doing its job.
    expect(after).toMatch(/return NextResponse\.json\(\{[^)]*adjustment:\s*null/)

    // 🔴 PLAN-CHECK-REFUSED-01 (2026-11-03) — AND THE REFUSAL MUST SAY SO.
    //
    // This arm used to pin the exact string `{ adjustment: null, message: 'No adjustment
    // needed' }`, which is the SAME body the route returns when the engine genuinely found
    // nothing to change. `ReshapeScreen` reads `adjustment: null` as `clean` and renders a
    // green tick over "Plan looks good." — so for the 18 of 39 live plans that carry a
    // pre-existing error, a refusal was displayed as reassurance.
    //
    // ⚠️ THE OLD ASSERTION WAS NOT WRONG, IT WAS INCOMPLETE. It proved the change was not
    // offered and said nothing about what the runner is told, so the honest-refusal half
    // could not fail it. Both halves are pinned now.
    expect(after).toMatch(/refused:/)
  })
})

// 🔴 READINESS-LONG-DURATION-01 (2026-11-10) — A WARRANTED EASE THAT CHANGED NOTHING, AND TOLD
// THE RUNNER IT HAD.
//
// `buildReadinessAdjustment` read `isLongRun(s) && s.distance_km` and fell through otherwise,
// so on a duration-anchored long run the session came back UNCHANGED — **86.8% of a beginner's
// long runs (21,916 of 25,250 generated; intermediate and experienced are 0%)**. `SESSION-KM-01/02`'s
// class: the rule and the code that applies it were blind to the same cohort.
//
// 🔴 THE SECOND DEFECT WAS LARGER AND HIT THE MAJORITY. Of 48,221 generated long runs,
// `distance_km` without `duration_mins` **never occurs** (0) while **34,264 carry BOTH** — and
// the old code trimmed distance and left duration alone, so 71% of eased long runs showed a cut
// distance beside the full original duration.
//
// 🔴 AND THE CLAIM CAME FROM THE SIGNAL, NOT THE COMPUTATION. `summary` read
// `signal.sessionType === 'long'` regardless of whether the edit happened, so the untouched
// beginner was still told **"Long run trimmed 15%."** with no `eased_for` mark to match.
const readinessInput = (sessions: Session[]) => ({
  ...baseInput(),
  currentWeekSessions: sessions,
  readinessSignal: {
    hasBaseline: true, softeningWarranted: true,
    sessionType: 'long' as const, sessionDay: 'sun' as const,
    isElevatedRHR: true, isLowHRV: false, isShortSleep: false, isPoorSleepQuality: false,
  },
})

describe('READINESS-LONG-DURATION-01 — the ease scales whichever anchor the session carries', () => {
  it('🔴 a DURATION-anchored long run is trimmed — it used to come back untouched', () => {
    const r = checkAdjustmentTriggers(readinessInput(longRunWeekMins(180)))
    expect(r?.trigger.type, 'the readiness trigger did not fire at all').toBe('readiness_signal')
    const after = r!.sessionsAfter[6]!
    expect(after.duration_mins, '180 min was returned unchanged').toBe(153)  // 180 × 0.85
    expect(after.eased_for, 'no "Eased for recovery" mark, so the surface cannot show it').toBe('recovery')
  })

  it('🔴 a long run carrying BOTH anchors has BOTH trimmed — duration used to be left behind', () => {
    const both = longRunWeek(20).map((s, i) =>
      i === 6 ? ({ ...s, duration_mins: 140 } as Session) : s)
    const after = checkAdjustmentTriggers(readinessInput(both))!.sessionsAfter[6]!
    expect(after.distance_km).toBe(17)     // 20 × 0.85
    expect(after.duration_mins, 'the duration kept its original value beside a cut distance').toBe(119)  // 140 × 0.85
  })

  it('a run already softened this week keeps its planned size on record when the day eases it again', () => {
    const cut = longRunWeek(16).map((x, i) => i === 6 ? ({ ...x, softened_to: 0.8, trimmed: true } as Session) : x)
    const after = checkAdjustmentTriggers(readinessInput(cut))!.sessionsAfter[6]!
    expect(after.distance_km).toBe(13.6)
    expect(after.distance_km! / after.softened_to!).toBeCloseTo(20, 5)
  })

  it('…and the SUMMARY claims a trim only when one happened', () => {
    const r = checkAdjustmentTriggers(readinessInput(longRunWeekMins(180)))!
    expect(r.summary).toContain('Long run trimmed')
    expect(r.adjustmentType).toBe('reduce_volume')
    expect(r.sessionsAfter[6]!.eased_for).toBe('recovery')
  })

  it('🔴 THE DISCRIMINATOR: a long run with NO anchor yields no readiness adjustment at all', () => {
    // ⚠️ THIS ARM EXISTS BECAUSE THE ONE ABOVE WAS HOLLOW. With the summary merely derived from
    // the edited session, reverting it to `signal.sessionType` left every other arm green: the
    // only case that distinguishes them is a long run the ease cannot touch, and the builder
    // now returns `null` for it rather than a proposal that changed nothing. The old code
    // returned `reduce_volume` + "Long run trimmed 15%." here, having edited nothing.
    const noAnchor = longRunWeek(20).map((s, i) =>
      i === 6 ? ({ type: 'long', label: 'Long run', detail: null } as unknown as Session) : s)
    const r = checkAdjustmentTriggers(readinessInput(noAnchor))
    expect(r?.trigger.type, 'a readiness adjustment was proposed that changed nothing')
      .not.toBe('readiness_signal')
  })

  it('a QUALITY day still swaps to easy and does NOT claim a volume trim', () => {
    // The other branch, unchanged: the fix must not turn a swap into a trim.
    const quality = longRunWeek(20).map((s, i) =>
      i === 6 ? ({ type: 'quality', label: 'Tempo', detail: null, distance_km: 10 } as Session) : s)
    const r = checkAdjustmentTriggers({
      ...readinessInput(quality),
      readinessSignal: { ...readinessInput(quality).readinessSignal, sessionType: 'quality' as const },
    })!
    expect(r.adjustmentType).toBe('swap_session')
    expect(r.summary).toContain('Quality swapped to easy')
    expect(r.sessionsAfter[6]!.type).toBe('easy')
  })
})

// WATCHED-SIGNALS-DISCLOSURE-01 (2026-11-21). The Profile disclosure quoted LOAD_RATIO.flag and
// "two weeks running"; the trigger fires at LOAD_RATIO.watch after ONE week. These arms bind the
// figure the runner reads to the place the trigger actually fires, not to a constant it chose.
describe('WATCHED-SIGNALS-DISCLOSURE-01 — the disclosed load figure is where the trigger fires', () => {
  it('🔴 one week at the disclosed ratio fires the trim; just under it does not', async () => {
    const { WATCHED_SIGNALS } = await import('@/lib/analysis/watchedSignals')
    const disclosed = parseFloat(WATCHED_SIGNALS.acute_chronic_high.figure)
    const at = checkAdjustmentTriggers({ ...baseInput(), linkedKm: 40 * disclosed, plannedKm: 40 * disclosed })
    expect(at?.trigger.type, 'the trigger did not fire at the ratio the runner is told').toBe('acute_chronic_high')
    expect(at?.adjustmentType).toBe('reduce_volume')
    const under = checkAdjustmentTriggers({ ...baseInput(), linkedKm: 40 * (disclosed - 0.01), plannedKm: 40 * disclosed })
    expect(under?.trigger.type, 'the trigger fires below the disclosed ratio').not.toBe('acute_chronic_high')
  })

  it('changesSessions: an identical before/after is not a change; any edit is', async () => {
    const { changesSessions } = await import('./planAdjustment')
    const s = baseInput().currentWeekSessions
    expect(changesSessions({ sessionsBefore: s, sessionsAfter: s.map(x => ({ ...x })) })).toBe(false)
    expect(changesSessions({ sessionsBefore: s, sessionsAfter: s.map((x, i) => (i === 0 ? { ...x, coach_notes: ['n'] } : x)) })).toBe(true)
  })

  it('🔴 shadow_load is exactly that empty diff, which is why the route must not announce it', () => {
    const r = checkAdjustmentTriggers({ ...baseInput(), linkedKm: 40, offPlanKm: 20, plannedKm: 40 })
    expect(r?.trigger.type).toBe('shadow_load')
    expect(JSON.stringify(r!.sessionsAfter)).toBe(JSON.stringify(r!.sessionsBefore))
  })
})
