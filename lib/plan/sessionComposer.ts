import { describeDerivedSet, type DerivedSet } from './resolveMainSet'
import { z } from 'zod'
// FREE — infrastructure
// Universal run format composer (CoachingPrinciples §16, ADR-009).
//
// Takes a Session + SESSION_FORMAT + optional catalogue row, returns a
// structured warm-up / main / cool-down output. The output is data — UI
// consumers (SessionCard, AI enricher prompts) render it. The composer
// doesn't render strings beyond short structural labels.
//
// Backward compat (4.3): handles legacy sessions without structured fields by
// falling back to whatever data is available; never throws.

import { SESSION_FORMAT, sessionSplit } from './sessionFormat'
import { GENERATION_CONFIG } from './generationConfig'
import { parsePaceMidpoint } from './paceParse'
import { isLongRun, isShakeout, isTimeTrial, isHardEffort } from './sessionRole'
import type { Session } from '@/types/plan'
import type { SessionCatalogueRow } from './sessionCatalogueData'

export interface SessionPart {
  duration_mins:  number
  zone:           string
  /** RUNWALK-STEPS-01: this part is walked (a §117 run-walk warm-up), not run. */
  walk?:          boolean
  description:    string
  /** Estimated distance for this part, in km. Derived from the SESSION's own
   *  overall pace (distance_km / duration_mins) — the same one-representative
   *  -pace convention the top-level session total already uses (a quality
   *  session's own `distance_km` is itself computed via main-set pace applied
   *  across the whole duration, Coaching Board 2026-09-03), so this doesn't
   *  invent a new precision claim — it reflects the one already baked into
   *  the total the runner already sees. Parts sum to the session total
   *  exactly (up to rounding), by construction. Absent when the session has
   *  no `distance_km` to derive a ratio from (a pure-duration session). The
   *  UI marks it as an estimate (`~`), same convention as the top-level card. */
  distance_km?: number
}

export interface StridesBlock {
  count:               number
  duration_secs:       number
  description:         string
}

export interface RacePaceSegment {
  duration_pct:    number   // % of the whole session (§25 — "of the long run")
  /** Absolute minutes the segment occupies (= round(total · pct/100)). Recorded
   *  so the card can show a real amount and the parts reconcile to the session
   *  total — before this the segment rendered as a bare "40%" with no km/min and
   *  the visible parts summed to (total − segment), never the total. */
  duration_mins:   number
  pace_target:     string   // e.g. "5:04 /km"
  description:     string
  /** Estimated distance for the segment, in km. Stamped by `withDistances` from
   *  the session's own overall pace, exactly like every `SessionPart`. */
  distance_km?:    number
  /** The pace in the runner's words, when it is not the race's own ("Half-marathon pace" on a 5K/10K plan, §24b). */
  name?:           string
}

/** §24b's marathon-pace middle. `pace_target` is null when the session carries no figure for it. */
export type LeadInSegment = Omit<RacePaceSegment, 'pace_target' | 'name'> & { pace_target: string | null; name: string }

export interface SessionStructure {
  warmup:             SessionPart
  strides?:           StridesBlock
  main:               SessionPart
  /** Runs between `main` and `race_pace_segment`. Only the §24b long run has one. */
  lead_in_segment?:   LeadInSegment
  race_pace_segment?: RacePaceSegment
  cooldown:           SessionPart
  total_duration_mins: number
  /** Stable identifier the UI may use to map to icons/labels. */
  shape: 'easy_run' | 'long_run' | 'long_run_with_mp' | 'long_run_progressive' | 'quality_continuous' | 'quality_repeats' | 'quality_progression' | 'time_trial' | 'shakeout' | 'race' | 'strength' | 'rest' | 'unknown'
}

// ─── Public API ────────────────────────────────────────────────────────────────

export interface ComposeArgs {
  session:        Session
  catalogueRow?:  SessionCatalogueRow | null
  goalPace?:      string | null
}

/**
 * Compose a structured session breakdown from a Session, an optional catalogue
 * row, and optional goal pace. Returns null only if duration cannot be
 * determined (no distance + no duration). Otherwise always returns a structure.
 */
export function composeSession(args: ComposeArgs): SessionStructure | null {
  const { session, catalogueRow, goalPace } = args

  // No-op session types — return a minimal "shape" for the UI to handle.
  if (session.type === 'rest') {
    return zeroStructure('rest')
  }
  if (session.type === 'race') {
    return zeroStructure('race')
  }
  if (session.type === 'strength' || session.type === 'cross-train') {
    return zeroStructure('strength', session.duration_mins ?? 45)
  }

  // Determine total duration. Prefer duration_mins; fall back to distance × pace
  // estimate (6.5 min/km, matching DashboardClient's `~Xmin` heuristic) for
  // legacy plans where duration_mins is absent but distance_km is present.
  // Sessions with neither field still return null — there's nothing meaningful
  // to compose.
  let total = session.duration_mins ?? 0
  if (total <= 0 && typeof session.distance_km === 'number' && session.distance_km > 0) {
    total = Math.round(session.distance_km * 6.5)
  }
  if (total <= 0) return null

  // Coaching Board 2026-09-03 (cleared, ADR-015 display work) / SLT 2026-09-03
  // — the session's own overall pace, used to stamp a distance estimate onto
  // every part via `withDistances`. Null when there's no distance_km to derive
  // a ratio from (a pure-duration session) — parts then stay duration-only.
  const kmPerMin = typeof session.distance_km === 'number' && session.distance_km > 0 && total > 0
    ? session.distance_km / total
    : null

  const isQuality = isHardEffort(session)
  const isLong    = isLongRun(session)
  // RACE-PACE-OVERLAY-REACH-01 (Coaching Board 2026-09-14). This gate used to be
  // `label.includes('marathon-pace')` — a LABEL substring, the D-17 class ADR-018
  // exists to remove. §16 declares the overlay for "HM and MARATHON"; the label
  // only ever matched the marathon row's name ("Marathon-pace long run"), so the
  // HM row ("Long run with HM-pace finish") rendered a plain easy run. Measured
  // on the real display path: MARATHON 12/12, **HM 0 of 18**. Half a ratified
  // principle, unreachable, and invisible because the card simply looked calm.
  //
  // The join is now the row's own declared shape, the same discriminator
  // `invariants.ts` already uses. §24b's 5K/10K three-part long run has no
  // catalogue row and is NOT this shape: `progressiveLongRun` composes it.
  const isMpLong  = isLong && raceSegmentRow(catalogueRow)
  const isShake   = isShakeout(session)

  // Shakeout: short Z1 with brief warm-up only.
  if (isShake) {
    return withDistances(asRunWalk(session, {
      warmup:   part(2, 'Z1', 'Walk-jog opener.'),
      main:     part(Math.max(total - 4, 1), 'Z1', 'Easy through. Loose, not committed.'),
      cooldown: part(2, 'Z1', 'Easy walk-jog finish.'),
      total_duration_mins: total,
      shape: 'shakeout',
    }), kmPerMin)
  }

  // ── Easy / long runs ────────────────────────────────────────────────────────
  if (!isQuality) {
    const warmupMins   = Math.max(SESSION_FORMAT.UNIVERSAL.warmup_min_duration_mins, Math.round(total * SESSION_FORMAT.UNIVERSAL.warmup_pct / 100))
    const cooldownMins = Math.max(SESSION_FORMAT.COOLDOWN.min_duration_mins, Math.round(total * SESSION_FORMAT.UNIVERSAL.cooldown_pct / 100))
    const mainMins     = Math.max(0, total - warmupMins - cooldownMins)

    // The pace comes from the SESSION first. §107 records the prescribed segment
    // pace as `lr_segment_pace` and five invariants govern it, one of which says
    // the point of recording it is that "nothing downstream can check or render
    // them" otherwise. Nothing rendered it. `goalPace` stays as the fallback for
    // plans generated before §107.
    const segPace = session.lr_segment_pace ?? goalPace
    if (isMpLong && segPace) {
      // Long run with a race-pace segment (CoachingPrinciples §25, §5).
      const mpPct = raceSegmentPct(catalogueRow)
      // The row declares WHICH race pace this is ('MP' / 'HM'). The copy used to
      // hardcode "MP target", which is simply the wrong number to hand a
      // half-marathon runner on their key session.
      const zoneWord = raceSegmentZoneWord(catalogueRow)
      // §25's percentage is OF THE SESSION, so the segment's minutes come off the
      // total and the easy body is the residual. The parts now sum to the run.
      const segMins  = Math.round(total * mpPct / 100)
      const wuMins   = SESSION_FORMAT.LONG_RUN_PEAK.warmup_mins
      const easyMins = Math.max(0, total - wuMins - cooldownMins - segMins)
      return withDistances({
        warmup:   part(wuMins, 'Z1→Z2', 'Easy through warm-up. Build to Z2 over the first third.'),
        main:     part(easyMins, 'Z2', 'Easy aerobic. Stay calm.'),
        race_pace_segment: {
          duration_pct: mpPct,
          duration_mins: segMins,
          pace_target:  segPace,
          description:  `Final ${mpPct}% at ${zoneWord} target ${segPace}. Pace, not effort.`,
        },
        cooldown: part(cooldownMins, 'Z1', 'Easy walk-jog finish.'),
        total_duration_mins: total,
        shape: 'long_run_with_mp',
        // `distance_km` passed so the segment is priced at its own pace and the
        // body absorbs the residual. This is the only shape with a part that is
        // not run at the session's average pace.
      }, kmPerMin, session.distance_km ?? null)
    }

    if (isLong && isProgressiveLongRun(session, catalogueRow)) {
      return withDistances(progressiveLongRun(session, total, cooldownMins), kmPerMin)
    }

    return withDistances(asRunWalk(session, {
      warmup:   part(warmupMins, 'Z1→Z2', 'Easy through warm-up. Build to Z2 over the first third.'),
      main:     part(mainMins, session.zone ?? 'Z2', 'Steady aerobic.' ),
      cooldown: part(cooldownMins, 'Z1', SESSION_FORMAT.COOLDOWN.include_walk_for_long_runs && isLong ? 'Easy walk-jog finish.' : 'Easy finish.'),
      total_duration_mins: total,
      shape: isLong ? 'long_run' : 'easy_run',
    }), kmPerMin)
  }

  // ── 5K time trial (§78) ─────────────────────────────────────────────────────
  //
  // THE ONE SHAPE WHOSE PARTS DO NOT PARTITION THE TOTAL, and the reason this
  // branch exists. `ruleEngine.ts` builds the trial saying so in as many words:
  // `distance_km` IS the measurement and `duration_mins` is "a rough estimate of
  // the effort itself (warm-up/cool-down live in the note)". Every other shape
  // means the opposite by both fields, so the generic path below carved a
  // warm-up OUT of the 5 km — and a runner opening their benchmark session read
  // "warm-up ~3km · main set ~2km · cool-down ~0km" for a 5 km time trial,
  // while Kit's note beside it said 5 km (founder-reported, 2026-09-17).
  //
  // No new numerics. The warm-up is `warmup_min_duration_mins` because that IS
  // the ten minutes the ratified note already promises the runner, so the prose
  // and the structure now read the same constant instead of drifting; the
  // cool-down is the universal floor, which is what "cool down easy" means.
  if (isTimeTrial(session)) {
    // §117 Am. 9: a run-walk runner's trial is run-walked like the race. Walk warm-up, no strides.
    const runWalk = !!session.run_walk_strategy
    const wuMins = runWalk ? GENERATION_CONFIG.RUNWALK_WARMUP_WALK_MINS : SESSION_FORMAT.UNIVERSAL.warmup_min_duration_mins
    const cdMins = SESSION_FORMAT.COOLDOWN.min_duration_mins
    return {
      warmup: runWalk ? { ...part(wuMins, 'Z1', 'Brisk walk.'), walk: true } : part(wuMins, 'Z1→Z2', 'Easy build, then strides. Arrive ready, not tired.'),
      strides: runWalk ? undefined : {
        count:         SESSION_FORMAT.WARMUP.strides_count,
        duration_secs: SESSION_FORMAT.WARMUP.strides_duration_seconds,
        description:   `${SESSION_FORMAT.WARMUP.strides_count}×${SESSION_FORMAT.WARMUP.strides_duration_seconds}s strides at end of warm-up.`,
      },
      // The effort itself: the trial's own distance, at its own duration. NOT
      // apportioned and NOT an estimate — you run exactly this far and the
      // time is the result.
      main: { ...part(total, session.zone ?? 'Zone 4–5', mainSetDescription(catalogueRow, session)), distance_km: session.distance_km ?? undefined },
      cooldown: part(cdMins, 'Z1', 'Easy jog or walk. The measurement is done.'),
      // Time on feet, honestly — the warm-up and cool-down are ADDITIVE here,
      // not slices. `distance_km` stays the trial alone, because that is what
      // the plan counts (sumWeeklyKm, §1, §52) and changing it would be a
      // prescription change, not a display fix.
      total_duration_mins: wuMins + total + cdMins,
      shape: 'time_trial',
    }
  }

  // ── Quality session ─────────────────────────────────────────────────────────
  // Phase 3, Coaching Board 2026-09-03 (D-08/INV-CFG-001 defect fix) — single
  // owner is `sessionFormat.sessionSplit`, not a local re-derivation. This used
  // to add its own 5-minute cool-down floor that `mainSetMinutes` never had —
  // for a 25-minute session this disagreed with the invariant layer's own
  // number (5 min main here vs 7.5 min via mainSetMinutes).
  const split = sessionSplit(total)
  const warmupMins = Math.round(split.warmup)
  const cooldownMins = Math.round(split.cooldown)
  const mainMins = Math.max(1, total - warmupMins - cooldownMins)

  const strides: StridesBlock | undefined = SESSION_FORMAT.WARMUP.strides_required_for_quality
    ? {
        count:         SESSION_FORMAT.WARMUP.strides_count,
        duration_secs: SESSION_FORMAT.WARMUP.strides_duration_seconds,
        description:   `${SESSION_FORMAT.WARMUP.strides_count}×${SESSION_FORMAT.WARMUP.strides_duration_seconds}s strides at end of warm-up.`,
      }
    : undefined

  const mainShape = catalogueShapeFor(catalogueRow)
  const mainDesc  = mainSetDescription(catalogueRow, session)

  return withDistances({
    warmup:   part(warmupMins, 'Z1→Z2', 'Easy build through warm-up. Final third in Z2.'),
    strides,
    main:     part(mainMins, session.zone ?? 'Z3', mainDesc),
    cooldown: part(cooldownMins, 'Z1', 'Easy walk-jog finish.'),
    total_duration_mins: total,
    shape: mainShape,
  }, kmPerMin)
}

// ─── Helpers ───────────────────────────────────────────────────────────────────

/**
 * LR-SEGMENT-UNDRAWN-01: §24b's 5K/10K peak long run. It is built inline, so a stamped finish pace with no catalogue row
 * is its signal, the same one `segmentPricing.ts` reads. A stamped `catalogue_id` whose row was not passed is NOT this
 * run: a §25 long run must never be drawn with §24b's shares.
 */
function isProgressiveLongRun(session: Session, row: SessionCatalogueRow | null | undefined): boolean {
  return !!session.lr_segment_pace && !row && !session.catalogue_id && !session.run_walk_strategy
}

const SEGMENT_PACE_NAME = { marathonPaceStr: 'Marathon pace', hmPaceStr: 'Half-marathon pace' } as const

/** The middle's pace exists only in the engine's own note, which the enricher must keep word for word. */
function middlePace(session: Session): string | null {
  for (const n of session.coach_notes ?? []) {
    const m = n?.match(/^Middle \d+% .*?: (\d+:\d{2}(?:\s*[–-]\s*\d+:\d{2})? \/km)/)
    if (m) return m[1]
  }
  return null
}

function progressiveLongRun(session: Session, total: number, cooldownMins: number): SessionStructure {
  const { LR_5K10K_PEAK_MID_SEGMENT_PCT: mid, LR_5K10K_PEAK_FINAL_SEGMENT_PCT: final } = GENERATION_CONFIG
  const midMins = Math.round(total * mid)
  const finalMins = Math.round(total * final)
  const easy = Math.max(0, total - midMins - finalMins - cooldownMins)
  // Never more than half the easy share: on a short or eased run a full warm-up left the easy part at 0 minutes.
  const wuMins = Math.min(SESSION_FORMAT.LONG_RUN_PEAK.warmup_mins, Math.floor(easy / 2))
  const midPct = Math.round(mid * 100)
  const finalPct = Math.round(final * 100)
  const midName = SEGMENT_PACE_NAME[GENERATION_CONFIG.LR_5K10K_PEAK_MID_PACE]
  const finalName = SEGMENT_PACE_NAME[GENERATION_CONFIG.LR_5K10K_PEAK_FINAL_PACE]
  return {
    warmup:   part(wuMins, 'Z1→Z2', 'Easy through warm-up. Build to Z2 over the first third.'),
    main:     part(easy - wuMins, 'Z2', 'Easy aerobic. Stay calm.'),
    lead_in_segment: { name: midName, duration_pct: midPct, duration_mins: midMins, pace_target: middlePace(session), description: `Middle ${midPct}% at ${midName.toLowerCase()}.` },
    race_pace_segment: { name: finalName, duration_pct: finalPct, duration_mins: finalMins, pace_target: session.lr_segment_pace!, description: `Final ${finalPct}% at ${finalName.toLowerCase()} ${session.lr_segment_pace}.` },
    cooldown: part(cooldownMins, 'Z1', 'Easy walk-jog finish.'),
    total_duration_mins: total,
    // Distances come from the uniform rate, not `totalKm`: the note on the same card states each part as a share of the
    // run's kilometres, and pricing the finish at its own pace would give a second figure beside it.
    shape: 'long_run_progressive',
  }
}

/**
 * RUNWALK-STEPS-01 (§117 Am.6 addendum, Coaching Board 2026-10-22). A §117 run-walk session walks its warm-up for
 * `RUNWALK_WARMUP_WALK_MINS`, then the main set (drawn by `runWalkSet`) starts on a run. The cool-down is unchanged and
 * the main set absorbs the difference, so the parts still sum to the session. Any other session passes through.
 */
function asRunWalk(session: Session, s: SessionStructure): SessionStructure {
  if (!session.run_walk_strategy) return s
  // §116 floor note, L3 (Coaching Board 2026-10-25): a walk-run START session is its walk warm-up and its repeats, no
  // cool-down. The 30 minutes are time on feet, and the walk breaks are already the recovery.
  const cooldown = session.walk_run_level ? { ...s.cooldown, duration_mins: 0 } : s.cooldown
  const wu = Math.min(GENERATION_CONFIG.RUNWALK_WARMUP_WALK_MINS, Math.max(0, s.total_duration_mins - cooldown.duration_mins))
  return {
    ...s,
    warmup: { ...part(wu, 'Z1', 'Brisk walk.'), walk: true },
    main: { ...s.main, duration_mins: Math.max(0, s.total_duration_mins - wu - cooldown.duration_mins) },
    cooldown,
  }
}

function part(duration_mins: number, zone: string, description: string): SessionPart {
  return { duration_mins, zone, description }
}

// Coaching Board 2026-09-03 (cleared without a ruling — pure display, ADR-015
// territory) / SLT 2026-09-03 (build now, build completely, FREE tier) —
// stamps a distance estimate onto every part of a composed structure, using
// the SESSION's own overall pace (distance_km / duration_mins) so parts
// always sum to the session total exactly. Applied once, centrally, rather
// than threading a ratio through every `part(...)` call site.
function withDistances(
  structure: SessionStructure,
  kmPerMin: number | null,
  totalKm: number | null = null,
): SessionStructure {
  if (kmPerMin == null) return structure
  const stamp = <T extends { duration_mins: number; distance_km?: number }>(p: T, rate: number): T =>
    p.duration_mins > 0 ? { ...p, distance_km: +(p.duration_mins * rate).toFixed(2) } : p

  const seg = structure.race_pace_segment

  // ── MKT-PLAN-SEGMENT-BASIS-01 (Coaching Board 2026-09-30) ──────────────────
  //
  // 🔴 EVERY PART WAS PRICED AT THE SESSION'S AVERAGE PACE, WHICH UNDERSTATES THE
  // ONE PART THAT IS NOT RUN AT AVERAGE PACE. On a 30 km marathon long run (easy
  // 6:00, MP 5:00, `race_pace_pct: 40`) the 67-minute race-pace segment displayed
  // as 10.7 km against the 13.3 km the runner actually covers — out by ~11% on the
  // key segment of the key session of the block. ADR-015's rule is that the number
  // shown must be the number the prescription implies, and McMillan's seat named
  // the consequence: someone budgeting their Sunday around 10.7 km at marathon
  // pace meets 13.3.
  //
  // The segment is priced at ITS OWN pace and the easy body absorbs the residual,
  // so the parts STILL sum to the session total exactly — the property the uniform
  // rate existed to protect. Warm-up, main and cool-down then carry an implied
  // pace slower than average, which is correct: they are Z1/Z2 while the segment
  // is at goal pace.
  //
  // ⚠️ FALLS BACK TO THE UNIFORM RATE, never to a wrong number, when the pace
  // cannot be parsed or the arithmetic is degenerate. `parsePaceMidpoint` returns
  // `null` rather than 0 precisely so this choice stays with the caller.
  if (seg && seg.duration_mins > 0 && totalKm != null && totalKm > 0) {
    const segMinPerKm = parsePaceMidpoint(seg.pace_target ?? '')
    if (segMinPerKm != null && segMinPerKm > 0) {
      const segKm = seg.duration_mins / segMinPerKm
      const bodyMins = structure.warmup.duration_mins
        + structure.main.duration_mins + structure.cooldown.duration_mins
      const bodyKm = totalKm - segKm
      // Degenerate only if the segment would consume the whole run, or there is no
      // body to absorb the rest. Either means the inputs disagree; the uniform rate
      // is wrong but bounded, so prefer it to a negative distance.
      if (bodyKm > 0 && bodyMins > 0) {
        const bodyRate = bodyKm / bodyMins
        return {
          ...structure,
          warmup: stamp(structure.warmup, bodyRate),
          main: stamp(structure.main, bodyRate),
          cooldown: stamp(structure.cooldown, bodyRate),
          race_pace_segment: { ...seg, distance_km: +segKm.toFixed(2) },
        }
      }
    }
  }

  return {
    ...structure,
    warmup: stamp(structure.warmup, kmPerMin),
    main: stamp(structure.main, kmPerMin),
    cooldown: stamp(structure.cooldown, kmPerMin),
    // The race-pace segment is a real chunk of the run (§25, up to 40%). Stamp it
    // too, or the parts on the card sum to (total − segment), not the total.
    ...(structure.lead_in_segment ? { lead_in_segment: stamp(structure.lead_in_segment, kmPerMin) } : {}),
    ...(seg ? { race_pace_segment: stamp(seg, kmPerMin) } : {}),
  }
}

function zeroStructure(shape: SessionStructure['shape'], total = 0): SessionStructure {
  return {
    warmup: part(0, '—', ''),
    main:   part(total, '—', ''),
    cooldown: part(0, '—', ''),
    total_duration_mins: total,
    shape,
  }
}

/**
 * Does this catalogue row declare the peak race-pace long-run shape?
 *
 * `long_run_with_segment` is the row's OWN declaration of what it is, and it is
 * already the discriminator `INV-PLAN-*` uses (invariants.ts) — so the display
 * and the checker classify the session the same way, from the same field.
 */
function raceSegmentRow(row: SessionCatalogueRow | null | undefined): boolean {
  return (row?.main_set_structure as { type?: string } | null)?.type === 'long_run_with_segment'
}

/**
 * The fraction of the LONG RUN spent at race pace, from the row that declares it.
 *
 * §25 ratifies "the final 25–40% of the long run" for this session and the rows
 * carry the per-distance number inside that range (HM 35, MP 40). §16's flat 20%
 * is the GENERAL default for a long run with a race-pace segment; §25 is the
 * specific principle for this one and overrides it.
 *
 * ⚠️ It is a percentage of the SESSION, not of the main set — §25 says "of the
 * long run". Reading it against the main set delivered ~16% where the coach note
 * on the same card said "Final third" / "Final 30–50%", so one card carried two
 * different answers for one segment.
 */
function raceSegmentPct(row: SessionCatalogueRow | null | undefined): number {
  const p = (row?.main_set_structure as { race_pace_pct?: number } | null)?.race_pace_pct
  return typeof p === 'number' && p > 0 ? p : SESSION_FORMAT.LONG_RUN_PEAK.race_pace_segment_pct
}

/**
 * The race pace this row's segment is run at, as the runner's own word for it.
 * `race_pace_zone` is declared per row ('MP' on mp_long_run, 'HM' on
 * hm_pace_long_run) and was read by nothing until now. Falls back to the
 * distance-neutral phrase rather than guessing a distance.
 */
function raceSegmentZoneWord(row: SessionCatalogueRow | null | undefined): string {
  const z = (row?.main_set_structure as { race_pace_zone?: string } | null)?.race_pace_zone
  return typeof z === 'string' && z.length > 0 ? z : 'race pace'
}

function catalogueShapeFor(row: SessionCatalogueRow | null | undefined): SessionStructure['shape'] {
  if (!row) return 'quality_continuous'
  const t = (row.main_set_structure as { type?: string } | null)?.type
  if (t === 'repeats')     return 'quality_repeats'
  if (t === 'progression') return 'quality_progression'
  return 'quality_continuous'
}

// The session stores `derived_set` as `unknown` (schema.ts keeps DerivedSet's
// shape owned by resolveMainSet.ts rather than duplicating it in Zod — D-08).
// This is the narrow runtime guard for reading it back at the display boundary.
const DerivedSetSchema = z.object({
  version: z.literal(2),
  blocks: z.array(z.object({
    repeat: z.number(),
    label: z.string().optional(),
    steps: z.array(z.object({
      role: z.enum(['work', 'recovery', 'transition']),
      modality: z.enum(['run', 'jog', 'walk', 'stand', 'hike']),
      terrain: z.enum(['flat', 'uphill', 'downhill', 'rolling']).optional(),
      length: z.string(),
      pace: z.string().nullable(),
      pace_mode: z.enum(['target', 'ceiling', 'floor']).optional(),
      zone: z.string().optional(),
      rpe: z.number().optional(),
      advance: z.enum(['auto', 'manual']),
      note: z.string().optional(),
    })),
  })),
}) satisfies z.ZodType<unknown>

function mainSetDescription(row: SessionCatalogueRow | null | undefined, session: Session): string {
  // SC-08b — a v2 session carries the set RESOLVED FOR THIS RUNNER, so it takes
  // precedence over anything derived from the shared row. The row's v1 text is
  // generic by construction ("4 × 1000m @ 5K pace"); the derived set has this
  // runner's actual paces in it.
  //
  // Everything below stays exactly as it was for v1 rows — D-03: old shapes are
  // never silently reinterpreted.
  if (session.derived_set) {
    const parsed = DerivedSetSchema.safeParse(session.derived_set)
    if (parsed.success) return `${describeDerivedSet(parsed.data)}.`
    // Malformed derived set: fall through to the v1 path rather than render
    // nothing. INV-PLAN-DERIVED-SET catches it at generation.
  }

  if (!row) {
    // Fallback: use catalogue purpose if available, else zone-only generic.
    return session.label ?? 'Quality main set.'
  }
  const m = row.main_set_structure as Record<string, unknown>
  if (m.type === 'repeats' && typeof m.reps === 'number' && m.work && m.recovery) {
    const w = m.work as { duration_mins?: number; distance_m?: number; pace_target?: string; zone?: string }
    const r = m.recovery as { duration_mins?: number; duration_secs?: number; type?: string }
    const workStr = w.distance_m ? `${w.distance_m}m` : w.duration_mins ? `${w.duration_mins} min` : 'main'
    const targetStr = w.pace_target ? ` @ ${w.pace_target} pace` : w.zone ? ` ${w.zone}` : ''
    const recStr = r.duration_secs ? `${r.duration_secs}s` : r.duration_mins ? `${r.duration_mins} min` : ''
    return `${m.reps} × ${workStr}${targetStr}, ${recStr} ${r.type ?? 'jog'} recovery.`
  }
  if (m.type === 'continuous' && typeof m.duration_mins === 'number') {
    return `${m.duration_mins} min sustained at ${m.zone ?? 'target zone'}.`
  }
  if (m.type === 'progression') {
    return `${m.duration_mins ?? '—'} min progression: ${m.zone_start ?? 'Z2'} → ${m.zone_end ?? 'Z3'}.`
  }
  if (m.type === 'fartlek') {
    return `Free-play surges. Pick a tree, run hard, jog easy until breathing returns.`
  }
  return row.purpose
}
