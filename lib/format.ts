// Distance formatting — single source of truth.
//
// Plan distances are stored in km. This helper converts to the user's preferred
// unit and rounds to a whole number ("6 km", "4 mi"). Race distances pass
// `exact: true` to preserve their iconic decimals (21.1 km, 13.1 mi, etc.).
//
// Rounding the displayed value means "sum of displayed sessions" and
// "displayed week total" must both be computed from rounded values, so they
// agree. See sumRoundedDistance below.

import type { Session } from '@/types/plan'
import { calendarDaysBetween, parseCalendarDate } from '@/lib/dates'

export const KM_PER_MI = 1.609344

export type DistanceUnits = 'km' | 'mi'

export interface FormatDistanceOpts {
  /** Race-style: keep 1 dp instead of rounding to whole. */
  exact?: boolean
  /** Omit the unit suffix, return just the number string. */
  noSuffix?: boolean
}

export function formatDistance(
  km: number | null | undefined,
  units: DistanceUnits = 'km',
  opts: FormatDistanceOpts = {},
): string | null {
  if (km == null || !Number.isFinite(km)) return null
  const value = units === 'mi' ? km / KM_PER_MI : km
  const rounded = opts.exact
    ? Math.round(value * 10) / 10
    : Math.round(value)
  if (opts.noSuffix) return String(rounded)
  return `${rounded}${units}`
}

/** Sum a list of session km distances, rounding each one before adding so the
 *  resulting total matches what the user sees in the per-session displays. */
export function sumRoundedDistance(
  distancesKm: Array<number | null | undefined>,
  units: DistanceUnits = 'km',
): number {
  return distancesKm.reduce<number>((sum, km) => {
    if (km == null || !Number.isFinite(km)) return sum
    const value = units === 'mi' ? km / KM_PER_MI : km
    return sum + Math.round(value)
  }, 0)
}

/** Apportion whole-unit display distances across a session's parts so the parts
 *  a runner reads sum EXACTLY to the displayed session total.
 *
 *  `sumRoundedDistance` gives session→week reconciliation ("what you add up is
 *  what you see") by rounding each session then summing. The within-session
 *  breakdown needs the opposite direction: the total is fixed (it is the number
 *  on the card) and the PARTS must be chosen to hit it. Rounding each part
 *  independently loses a unit (a 21.5 km MP long run showed 2 + 9 + 2 against a
 *  22 km header — the race-pace segment carried the missing ~9 and rendered as a
 *  bare "40%"). Largest-remainder apportionment fixes it: floor every part, then
 *  hand the leftover units to the largest fractional remainders (or reclaim from
 *  the smallest when the target sits below the sum of floors).
 *
 *  Inputs are km; the conversion to `units` happens here so callers pass raw km.
 *  Returns one whole-unit integer per input part, in order, guaranteed to sum to
 *  `Math.round(total-in-units)`. A null/non-finite part contributes 0. */
export function apportionRoundedDistance(
  partsKm: Array<number | null | undefined>,
  totalKm: number,
  units: DistanceUnits = 'km',
): number[] {
  const toUnit = (km: number) => (units === 'mi' ? km / KM_PER_MI : km)
  const values = partsKm.map(km =>
    km != null && Number.isFinite(km) ? toUnit(km) : 0)
  const target = Math.round(toUnit(totalKm))

  const out = values.map(v => Math.floor(v))
  let remainder = target - out.reduce((a, b) => a + b, 0)

  // Order parts by fractional remainder, largest first.
  const byFrac = values
    .map((v, i) => ({ i, frac: v - Math.floor(v) }))
    .sort((a, b) => b.frac - a.frac)

  for (let k = 0; k < byFrac.length && remainder > 0; k++) {
    out[byFrac[k].i] += 1
    remainder -= 1
  }
  // Target below the sum of floors (rare — heavy rounding down): reclaim from the
  // smallest fractional remainders, never taking a part below zero.
  for (let k = byFrac.length - 1; k >= 0 && remainder < 0; k--) {
    if (out[byFrac[k].i] > 0) {
      out[byFrac[k].i] -= 1
      remainder += 1
    }
  }
  return out
}

/**
 * UNITS-PROSE-01 — convert kilometre figures baked into PROSE at generation time.
 *
 * 🔴 WHY A READ-TIME REPAIR RATHER THAN A FIX AT THE PRODUCER. The engine writes
 * runner-facing sentences with `km` welded on — coach notes, constraint notes,
 * refusals — and stores them in `plan_json`. Measured 2026-09-23: **100% of
 * 1,167 generated plans** and **19 of 19 stored plans** carry one, including
 * **101 of 888 sessions** in `coach_notes`. Three independent reasons, any one
 * sufficient:
 *
 *   1. Every plan that already exists carries it. Fixing the producer repairs
 *      none of them.
 *   2. The units toggle is MUTABLE AFTER GENERATION. Baking miles at build time
 *      is wrong for the runner who switches back, which is the same trap
 *      `plan_json.meta.preferred_units` being NULL already records.
 *   3. The producer strings stay byte-identical, so §44's
 *      `REFUSAL_NAMES_NEXT_STEP` and every other prose matcher keep passing.
 *      This repo broke **8 prose matchers across 5 files** once by editing four
 *      refusal strings for tone; converting at the read cannot repeat it.
 *
 * ⚠️ PACE IS EXCLUDED BY CONSTRUCTION. A pace unit is always written `/km`, so
 * the pattern refuses a `km` preceded by a slash and leaves `6:30–7:30 /km`
 * alone — that string belongs to `convertPaceString`, which must remain the
 * only thing that touches it. Running both over the same text is safe in either
 * order for exactly this reason.
 *
 * ⚠️ IDEMPOTENT BY OUTPUT. Converted text contains `mi`, never `km`, so a second
 * pass finds nothing. Double conversion would divide by 1.609 twice and is the
 * failure this property rules out.
 *
 * ⚠️ NOT AN OWNER. `formatDistance` does the arithmetic; this only finds the
 * digits and hands them over. A second km→mi constant would be the
 * DELOAD-OWNER-01 shape.
 */
export function convertDistanceString(
  text: string | null | undefined,
  units: DistanceUnits = 'km',
): string | null | undefined {
  if (!text) return text
  if (units === 'km') return text
  // ⚠️ WHAT ACTUALLY KEEPS PACE OUT IS `\s*`, NOT A LOOKAROUND. An earlier
  // version of this comment credited a `(?<!/)` lookbehind that was never in the
  // pattern. `6:30–7:30 /km` is safe because the character between the digits
  // and `km` is a SLASH, which `\s*` cannot match — verified by running the
  // pattern with both lookarounds removed and watching pace survive untouched.
  // `(?<![\d.])` stops a match starting mid-number; `(?!\s*\/)` excludes a rate
  // like `10 km/h`. Neither is the pace guard, and saying so cost a falsification
  // that could not fail.
  return text.replace(/(?<![\d.])(\d+(?:\.\d+)?)\s*km\b(?!\s*\/)/g, (whole, num: string) => {
    const km = Number(num)
    if (!Number.isFinite(km)) return whole
    // 🔴 WHOLE UNITS FIRST, BECAUSE THE CARD IS WHOLE UNITS. The first cut of
    // this used `exact: true` throughout, which put **"9.9 mi" in a note beside
    // "10mi" on the card** — the precise disagreement ADR-015's amendment
    // (BUG-KIT-DECIMALS-01) exists to stop, where prompt and card differed on
    // 50.4% of prescribed distances. `formatDistance(km, units)` is what every
    // card calls, so prose calls it too and the two cannot drift.
    const asCard = formatDistance(km, 'mi', { noSuffix: true })
    if (asCard != null && Number(asCard) > 0) return `${asCard} mi`
    // Sub-unit: one decimal, because a whole number would erase it — "First 0.6
    // km at Zone 2" must not become "First 0 mi" (UNITS-SUBUNIT-01, in prose).
    const exact = formatDistance(km, 'mi', { exact: true, noSuffix: true })
    if (exact == null || Number(exact) === 0) return whole
    return `${exact} mi`
  })
}

// ─── Pace formatting — single source of truth (ADR-015, INV-FMT-001) ─────────
//
// Pace is stored as seconds per KILOMETRE everywhere (analysis, cohort, splits),
// regardless of what the runner prefers to read. This is the only place that
// becomes a display string, and the only place the mi conversion happens.
//
// Deliberately separate from formatDistance: pace is a rate, and "8:51/mi" is a
// different number from "5:30/km", not a relabelling. Before FMT-01 this rule was
// implemented four times (paceAnalysis.ts + private copies in sessionFeedback.ts
// and sessionReframe.ts + strava.ts), all of them km-only, so a miles runner was
// told their pace in km by every AI surface.
export function formatPace(
  secPerKm: number | null | undefined,
  units: DistanceUnits = 'km',
  opts: { noSuffix?: boolean } = {},
): string | null {
  if (secPerKm == null || !Number.isFinite(secPerKm) || secPerKm <= 0) return null
  const secPerUnit = units === 'mi' ? secPerKm * KM_PER_MI : secPerKm
  const m = Math.floor(secPerUnit / 60)
  const s = Math.round(secPerUnit % 60)
  // Carry a 60s rounding artefact into the minute rather than printing "5:60".
  const mm = s === 60 ? m + 1 : m
  const ss = s === 60 ? 0 : s
  const body = `${mm}:${String(ss).padStart(2, '0')}`
  return opts.noSuffix ? body : `${body}/${units}`
}

/**
 * PACE-UNITS-01 — convert a STORED pace string into the reader's units.
 *
 * ── WHY A STRING GOES IN ───────────────────────────────────────────────────
 * The engine bakes pace at GENERATION time: `ruleEngine.ts` writes
 * `` `${formatPace(fast)}–${formatPace(slow)} /km` `` into the plan, unit and
 * all. By the time a screen renders there is no number left, so `formatPace`
 * above — which has always converted correctly — is unreachable on this path.
 * Measured 2026-09-23: **674 of 888 stored sessions (76%)** carry `/km` inside
 * `pace_target`, and a miles runner read every one of them in km.
 *
 * ⚠️ THE STORED STRING STAYS IN KM, DELIBERATELY. `invariants.ts` parses
 * `pace_target` in SIX places via `parsePaceMidpoint`. Storing miles would have
 * the constitution comparing mi numbers against km thresholds — *a floor
 * measured in different units from the thing it guards is not a floor*, which
 * this repo has already paid for three times. So the conversion happens HERE,
 * at read time, and the plan is never rewritten.
 *
 * ⚠️ IT DELEGATES TO `formatPace` RATHER THAN CONVERTING. A second conversion
 * rule is how the pace formatter ended up existing four times before FMT-01.
 * This function's only job is parse → delegate → re-assemble.
 *
 * ⚠️ RUN IT BEFORE `easyPaceAsCeiling`, never after. That helper reads the unit
 * back out of the text (`paceTarget.includes('/km')`) and preserves it, so a
 * string converted afterwards keeps the km it was handed.
 *
 * Shape-preserving: a range stays a range, a single value stays single, and any
 * trailing prose ("or slower") survives untouched. Anything it cannot parse is
 * returned unchanged — a display helper must never blank a prescription.
 */
export function convertPaceString(
  stored: string | null | undefined,
  units: DistanceUnits = 'km',
): string | null | undefined {
  if (!stored) return stored
  // Only a km-denominated string can be converted. A string already in mi, or
  // one with no unit at all, is left exactly as it is.
  if (!/\/\s*km\b/.test(stored)) return stored
  if (units === 'km') return stored

  let failed = false
  const converted = stored.replace(/(\d{1,2}):(\d{2})/g, (whole, mm: string, ss: string) => {
    const secPerKm = Number(mm) * 60 + Number(ss)
    const out = formatPace(secPerKm, units, { noSuffix: true })
    if (out == null) { failed = true; return whole }
    return out
  })
  // A partial conversion is worse than none: half the range in mi and half in
  // km is a number nobody can act on.
  if (failed) return stored
  return converted.replace(/\/\s*km\b/g, `/${units}`)
}

/** A pace DELTA (e.g. "fade of 15s/km") converted to the reader's unit.
 *  Same rate conversion, expressed in whole seconds. */
export function formatPaceDelta(
  secPerKm: number | null | undefined,
  units: DistanceUnits = 'km',
): string | null {
  if (secPerKm == null || !Number.isFinite(secPerKm)) return null
  const v = units === 'mi' ? secPerKm * KM_PER_MI : secPerKm
  return `${Math.round(v)}s/${units}`
}

// ─── Distance for AI prompts (FMT-01) ────────────────────────────────────────
//
// formatDistance() rounds to whole units on purpose — the UI reads calmer, and
// four surfaces agreeing matters more than a tenth of a km (ADR-015).
//
// Prompts need the opposite. If the model is told a session was "6km" when it was
// 5.7km and the runner logged 5.8km, it narrates a shortfall the engine does not
// recognise (§66 fires from planAdjustment.ts arithmetic, not from prose) — the
// model would contradict the plan. So prompts convert units but keep precision.
//
// `dp` mirrors whatever precision the call site already used, so km output stays
// byte-identical to pre-FMT-01 and only mi users see a change. Do not use this
// for anything the user reads directly — that is formatDistance's job.
// `dp` mirrors whatever precision the call site already used. Pass `null` (the
// default) for "natural precision" — the sites that previously interpolated the
// raw number. On the km path natural precision is EXACT IDENTITY: the value is
// stringified untouched, so those prompts are byte-for-byte what they were before
// FMT-01. That property is verified, not assumed — a first cut forced 1dp here and
// silently turned "8.02km" into "8.0km" and "(100km)" into "(100.0km)".
//
// Do not use this for anything the user reads directly — that is formatDistance's job.
export function formatDistanceForPrompt(
  km: number | null | undefined,
  units: DistanceUnits = 'km',
  dp: number | null = null,
): string | null {
  if (km == null || !Number.isFinite(km)) return null
  if (units === 'km') {
    // Identity on the km path — never reformat a number we aren't converting.
    return `${dp == null ? km : km.toFixed(dp)}km`
  }
  const value = km / KM_PER_MI
  // Converted values need rounding; strip trailing zeros so a whole number reads
  // as "62mi", not "62.00mi".
  const body = dp == null ? String(Number(value.toFixed(2))) : value.toFixed(dp)
  return `${body}mi`
}

export type SessionMetric = 'distance' | 'duration'

/** Map of per-session metric overrides, keyed as `${weekN}_${sessionKey}`
 *  to match the localStorage key shape `rts_metric_${weekN}_${session.key}`. */
export type SessionMetricOverrides = Record<string, SessionMetric>

/** Resolve which metric a session should display, in priority order:
 *    1. Per-session override (user toggled it in the session detail screen)
 *    2. Plan-baked `primary_metric` (engine chose, e.g. duration for long runs)
 *    3. Global preference from MeScreen
 *    4. 'distance' fallback
 */
export function resolveSessionMetric(
  weekN: number,
  sessionKey: string,
  sessionPrimaryMetric: SessionMetric | undefined,
  overrides: SessionMetricOverrides,
  global: SessionMetric | undefined,
): SessionMetric {
  return overrides[`${weekN}_${sessionKey}`]
    ?? sessionPrimaryMetric
    ?? global
    ?? 'distance'
}

// ─── Duration formatting — single source of truth (ADR-015, INV-FMT-002) ──────
//
// Durations are stored in minutes everywhere (plan `duration_mins`, completions,
// analysis). This is the ONLY place a minute count becomes a display string.
//
// The rule (locked): under 60 min reads in minutes ("45 min"); at or above 60 it
// reads in hours. Whole hours drop the minutes ("2h"); otherwise the remainder is
// zero-padded and carries no unit — the `h` anchors it as a duration ("1h 18").
//
// Deliberately NO bare "m"/"min" glyph after the hour, and never a lone "78m":
// that ambiguity (minutes vs miles vs metres) is the defect this function retires.
// Every duration the user sees — card, plan, session detail, push, diff — routes
// here. Do not re-implement this rule anywhere (INV-FMT-001).
/**
 * ONE NOTATION FOR A ZONE, EVERYWHERE (SESSION-STEP-SLOTS-01, 2026-10-06).
 *
 * Founder: *"And the zones. Z etc. throughout all sessions the placement isn't
 * consistent."* He was looking at **three notations on one card** — `Z2-Z3` on a
 * step, `Zone 2` on the v1 main row, `Z1→Z2` on the warm-up header.
 *
 * 📐 Measured across the cohort grid: `session.zone` is already consistent at
 * **"Zone N"** with an en dash for ranges — 13,483 `Zone 2`, 1,705 `Zone 3`, 691
 * `Zone 4–5`, 505 `Zone 1`, 233 `Zone 2–3`. The outlier is `step.zone` at **373
 * `Z2-Z3` (2.2%)**, abbreviated AND hyphenated. So this is a defect fix toward
 * the dominant form, not a new convention: 16,384 strings were already right.
 *
 * Accepts `Z2`, `Z2-Z3`, `Z1→Z2`, `Zone 2`, `Zone 4–5` and returns the long form
 * with an en dash. Anything it does not recognise passes through untouched —
 * never guess at a string whose shape you have not seen.
 */
export function formatZone(zone: string | null | undefined): string {
  if (!zone) return ''
  const t = zone.trim()
  const range = t.match(/^Z\s?(\d)\s*[-–—→]\s*Z?\s?(\d)$/i)
  if (range) return `Zone ${range[1]}${t.includes('→') ? '→' : '–'}${range[2]}`
  const single = t.match(/^Z\s?(\d)$/i)
  if (single) return `Zone ${single[1]}`
  return t
}

/**
 * Split a formatted amount into its NUMBER and its UNIT, for the step row's
 * two-weight treatment (SESSION-STEP-SLOTS-01, Design Board 2026-10-06).
 *
 * ✋ Silvanto's register split: the number carries the weight, the unit sits in
 * the lighter one, so a glancing runner reads `1.4` before `km` without the unit
 * ever being dropped. It is the same construction the distance tile has used
 * since the pace-qualifier ruling (`10` at 22px, ` km` at 11px) — reused rather
 * than re-invented.
 *
 * Returns the whole string as `value` with an empty `unit` when there is no
 * trailing unit to split (a landmark, "until ready", a rep count).
 */
/**
 * REP-UNITS-01 (Design Board 2026-10-22, ui-patterns §21b Am.4b): a step whose PRESCRIPTION is a distance reads in the
 * unit it was prescribed in, for every runner: metres, or kilometres when it is a whole kilometre. `400m`, `1600m`,
 * `1km`. Converting it to the runner's unit printed `0.2mi` for both 300 m and 400 m (0.2 mi is 322 m) and `0.4km` for
 * a track 400. A derived ESTIMATE still converts: it is a measurement, not an instruction.
 */
export function formatPrescribedDistance(km: number): string {
  const m = Math.round(km * 1000)
  return m >= 1000 && m % 1000 === 0 ? `${m / 1000}km` : `${m}m`
}

export function splitAmount(amount: string): { value: string; unit: string } {
  const m = amount.match(/^(.*?)\s*([A-Za-z]+)$/)
  if (!m || !m[1]) return { value: amount, unit: '' }
  return { value: m[1].trim(), unit: m[2]! }
}

/**
 * A STEP's duration, for display — always carrying a unit.
 *
 * ADR-015 §1 owns every time string and states the rule this enforces:
 * *"never a lone `78m`. That glyph ambiguity (minutes vs miles vs metres) is the
 * defect this retires."*
 *
 * 🔴 TWO RENDERERS BROKE IT THE SAME WAY, ON TWO SURFACES, and neither knew the
 * other existed (SESSION-STEP-LEGIBILITY-01, 2026-10-06):
 *   · the APP card — `formatSecsShort` in `sessionSteps.ts`, which emitted
 *     `9 min` and `30s` with units and `9:20` **without**, into the column where
 *     sibling rows show `~1.4km`. The founder read his own session and asked
 *     *"9:20 what?"*
 *   · the WEBSITE plan pages — `stepParts` in `resolveMainSet.ts`, printing
 *     `jog 1:30`. **Found only by opening the page**: the consumer check had
 *     named `PlanPage.tsx` as a consumer and assumed it went through the app's
 *     renderer. It does not — it is a separate prose renderer.
 *
 * ⚠️ THE STORED `step.length` IS DELIBERATELY NOT CHANGED. `parseLength` accepts
 * a bare `^(\d+):(\d{2})$` and nothing else, so re-formatting at the source would
 * break the app's own round-trip and move every plan hash. This is a DISPLAY
 * rule, applied at the two display sites, which is exactly where ADR-015 puts it.
 */
export function formatStepDuration(secs: number): string {
  if (secs % 60 === 0) return `${secs / 60} min`
  if (secs < 60) return `${secs}s`
  return `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')} min`
}

/**
 * The same rule applied to a stored length STRING rather than a seconds count.
 *
 * `stepParts` holds `step.length` as text ("3 min", "1:30", "1000 m", "to the
 * bottom of the hill") and must leave everything that is not a bare clock
 * untouched — a landmark is prose, not a duration.
 */
export function qualifyStepLength(raw: string): string {
  return /^\d+:\d{2}$/.test(raw.trim()) ? `${raw.trim()} min` : raw
}

export function formatDuration(mins: number | null | undefined): string | null {
  if (mins == null || !Number.isFinite(mins) || mins < 0) return null
  const total = Math.round(mins)
  if (total < 60) return `${total} min`
  const h = Math.floor(total / 60)
  const m = total % 60
  return m === 0 ? `${h}h` : `${h}h ${String(m).padStart(2, '0')}`
}

/** An estimate at both ends: "41–49 min", "1h 43–1h 54". One figure when both ends read the same. */
export function formatDurationRange(lo: number | null | undefined, hi: number | null | undefined): string | null {
  const a = formatDuration(lo), b = formatDuration(hi)
  if (!a || !b || a === b) return a ?? b
  return a.endsWith(' min') && b.endsWith(' min') ? `${a.slice(0, -4)}–${b}` : `${a}–${b}`
}

// ─── One metric summary for a session (ADR-015) ───────────────────────────────
//
// The single entry point for "what's the one-line distance-or-duration for this
// session?" — used by collapsed cards, the plan, session detail, and the daily
// push, so those surfaces are mechanically incapable of disagreeing.
//
// `metric` is the ALREADY-RESOLVED choice (via resolveSessionMetric): caller has
// applied per-session override → plan primary_metric → global preference. This
// function only formats it, falling back to the other metric when the preferred
// one has no value (never render nothing when data exists). Returns null only
// when the session carries neither distance nor duration.
export function formatSessionMetric(
  session: Pick<Session, 'distance_km' | 'duration_mins'>,
  metric: SessionMetric,
  units: DistanceUnits = 'km',
): string | null {
  const dist = () => formatDistance(session.distance_km, units)
  const dur = () => formatDuration(session.duration_mins)
  const primary = metric === 'duration' ? dur() : dist()
  if (primary != null) return primary
  return metric === 'duration' ? dist() : dur()
}

// ─── Clock times and elapsed deltas (ADR-015) ────────────────────────────────
//
// A race time is a display string, so it belongs here and not in whichever
// component happened to need it first. Before UX-COACH-01 this exact function
// existed TWICE, byte-identical, in `app/api/race-times/route.ts` and
// `components/shared/RaceTimesCard.tsx` — the route formatted the projections
// and the card re-formatted the arc, and nothing would have caught them
// drifting apart. Same pattern as the `formatPace` duplicate retired earlier.

/**
 * Seconds → clock string. Drops the hour segment below an hour, so a 5K reads
 * `23:42` and a marathon reads `3:53:36`. Never a bare `14162s`.
 */
export function formatClockTime(totalSeconds: number | null | undefined): string | null {
  if (totalSeconds == null || !Number.isFinite(totalSeconds) || totalSeconds < 0) return null
  const whole = Math.round(totalSeconds)
  const h = Math.floor(whole / 3600)
  const m = Math.floor((whole % 3600) / 60)
  const s = whole % 60
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
  return `${m}:${String(s).padStart(2, '0')}`
}

/**
 * BENCHMARK-INPUT-01 (Design Board, 2026-10-16) — a benchmark field reads back the
 * DECISION, not the keystrokes: `5K in 25:20 · 5:04/km`, `5.4 km in 30 min · 5:33/km`.
 *
 * 🔴 WHY THE PACE HALF. A runner typed 5:04, their pace, as a 5K finish time and
 * nothing on the screen disagreed. Read back, that entry says `5K in 5:04 · 1:01/km`,
 * and a runner knows their own pace on sight. The TT distance is the runner's own
 * string, so `7.1` is shown as `7.1`, never rounded.
 *
 * Null when there is nothing to read back yet: an empty field renders nothing.
 */
export function formatBenchmarkReadback(
  b:
    | { kind: 'race'; distanceLabel: string; distanceKm: number; totalSeconds: number }
    | { kind: 'tt'; distanceKmText: string },
  units: DistanceUnits = 'km',
): string | null {
  if (b.kind === 'race') {
    if (!(b.distanceKm > 0) || !(b.totalSeconds > 0)) return null
    const time = formatClockTime(b.totalSeconds)
    const pace = formatPace(b.totalSeconds / b.distanceKm, units)
    return time && pace ? `${b.distanceLabel} in ${time} · ${pace}` : null
  }
  const text = b.distanceKmText.trim()
  const km = Number(text)
  if (text === '' || !Number.isFinite(km) || km <= 0) return null
  const pace = formatPace(1800 / km, units)
  return pace ? `${text} km in 30 min · ${pace}` : null
}

/**
 * A gap between two clock times, as a human phrase: `5m 24s`, `5m`, `24s`.
 *
 * UNSIGNED by design — the caller owns the direction and says it in words or
 * an arrow. Returning "-5m 24s" invites a call site to render a minus sign
 * next to an arrow that already means the same thing, and `Math.abs()` inside
 * a caller is how direction gets lost entirely.
 */
/**
 * A clock time at MINUTE precision, for an estimate that cannot support seconds.
 *
 * RACE-PROJ-PRECISION-01 (SLT 2026-09-17). The race-projections card rendered
 * `3:54:16` — sixteen seconds of precision — for a runner with no benchmark and
 * no run history, whose estimate came from a 3x4 lookup table indexed on two
 * wizard answers. Measured on the live database: **11 of 19 plans (58%) have no
 * benchmark**, so that was the majority path, and `confidence` drove only the
 * colour of a chip, never the precision of the number beside it.
 *
 * Sutherland's point, and the reason this function exists rather than a label
 * change: **precision is a louder signal than any caveat.** A runner reads
 * sixteen seconds as a measurement whatever the grey pill next to it says.
 *
 * Rounds to the nearest minute and drops the seconds field entirely, so the
 * shape itself says "estimate": `3:54` / `49` rather than `3:54:16` / `49:09`.
 * Under an hour it returns bare minutes, because `49:00` re-implies the
 * precision this removes.
 */
export function formatClockTimeCoarse(totalSeconds: number | null | undefined): string | null {
  if (totalSeconds == null || !Number.isFinite(totalSeconds) || totalSeconds < 0) return null
  const mins = Math.round(totalSeconds / 60)
  const h = Math.floor(mins / 60)
  const m = mins % 60
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}`
  return `${m} min`
}

export function formatElapsedDelta(seconds: number | null | undefined): string | null {
  if (seconds == null || !Number.isFinite(seconds)) return null
  const abs = Math.round(Math.abs(seconds))
  const m = Math.floor(abs / 60)
  const s = abs % 60
  if (m > 0 && s > 0) return `${m}m ${s}s`
  if (m > 0)          return `${m}m`
  return `${s}s`
}

/**
 * The RUNNER-FACING name of a race-distance key — D2 (MKT-PLAN-SHAPE-01,
 * 2026-09-21).
 *
 * `raceDistanceKey()` returns an ENUM (`'5K' | '10K' | 'HM' | 'MARATHON' | ...`)
 * and §22 interpolates it straight into a session label and a coach note:
 * `` `${distLabel}-pace ${shape}` ``. For `5K`/`10K` the enum happens to read as
 * a name, which is why nobody noticed that `MARATHON` does not — the nine
 * published plan pages shipped **"MARATHON-pace reps"**, **"MARATHON-pace
 * ladder"** and **"MARATHON-pace progression"** to a runner, shouting the word
 * in the middle of a sentence written in Zonna's voice.
 *
 * ⚠️ AN ENUM VALUE THAT READS LIKE A LABEL IS THE TRAP. Four of the six keys are
 * safe by coincidence of capitalisation; two are not, and `50K`/`100K` will be
 * the next surprise the day a §22 rename reaches an ultra. This is the one
 * place that decides, so the coincidence stops being load-bearing.
 *
 * Deliberately NOT a `.toLowerCase()` + capitalise: `HM`, `5K`, `50K` and `100K`
 * must all keep their own casing, so the mapping is stated rather than derived.
 */
export function raceDistanceDisplayName(key: string): string {
  switch (key) {
    case 'MARATHON': return 'Marathon'
    default:         return key   // 5K, 10K, HM, 50K, 100K already read correctly
  }
}

// ── Time to race — ONE vocabulary, one owner (S5, Design Board 2026-09-22) ──
//
// The board measured three vocabularies for one fact on two screens the runner
// sees in the same session:
//
//   Plan   "214 days to go"
//   Today  "30 weeks 4 days out"
//   (and)  "77 days until then"
//
// Collins: *three vocabularies for one fact is the product not knowing what it
// is saying.* Underneath the wording there were also FOUR independent
// arithmetic sites — three `Math.ceil`, one `Math.round` — so two surfaces
// could legitimately disagree by a day either side of midnight.
//
// ⚠️ The formatter already existed. It was a private function inside
// `DashboardClient.tsx` and THREE of its four call sites went round it, which
// is the shape of every single-owner defect in this repo: the owner is written,
// and then not used. ADR-015 makes this file the sole owner of every
// time/distance/metric string, so it belongs here and nowhere else — including
// the marketing device, whose own comment said it "mirrors formatRaceCountdown"
// by hand.

/**
 * Whole CALENDAR days from `now` to race day, never negative.
 *
 * ⚠️ This said `Math.ceil` until 2026-11-15 — applied to a UTC-parsed date, so
 * it read "Race day" from 16:00 the previous afternoon in LA. Days belong to
 * `lib/dates.ts` (D-08).
 *
 * ⚠️ CLAMPED AT 0. A caller that must know the race is BEHIND the runner needs
 * `weeksUntilRaceSigned` or `calendarDaysBetween`.
 *
 * Returns null for a missing or unparseable date — never 0, which would read as
 * "race day" on a plan that has no race at all.
 */
/**
 * DATE-OWNER-01 — the single owner of every date a runner reads.
 *
 * ADR-015 made this file the sole owner of *"every time/distance/metric
 * string"*. Dates were never brought under it. Measured 2026-09-23: **9
 * distinct formats across 22 hand-written sites, no owner, every one
 * hardcoding `'en-GB'`**, plus **one raw ISO string shown to a runner**
 * (`starts 2026-12-07`).
 *
 * ⚠️ THIS IS NOT A LOCALISATION FIX, AND THE SLT DECLINED TO MAKE IT ONE.
 * **Not one format was ambiguous** — every one names its month, so `24 Apr
 * 2027` reads correctly to an American, merely in an unfamiliar order. The
 * defect is that the app looked *assembled rather than designed*: one screen
 * said `24 Apr 2027`, another `Mon 16 Nov`, a third `2026-12-07`.
 *
 * Fried, on adding the date preference the founder originally asked for:
 * *"a new setting is permanent surface area — a preference, a migration, a
 * Me-screen row and a branch in every call, to change WORD ORDER for people
 * who can already read the date."* **No preference was built.** Recall the
 * decision if we ship outside the anglosphere or a runner actually asks.
 *
 * ⚠️ DISPLAY ONLY. `plan_start` and `race_date` are ISO strings and remain so
 * — they are storage keys and sort keys. Measured before building: **no
 * formatted date is ever parsed back, persisted, sent, sorted or compared**
 * (all 9 round-trip candidates are `new Date(iso).toLocale…`, one-way).
 *
 * 🔴 This said *"no test asserts a date format"* — which is how the owner shipped
 * rendering the WRONG DAY west of UTC for its whole life. Four zones asserted
 * now (`PLAN-COUNTDOWN-SOURCE-01`).
 */
export type DateStyle =
  /** `24 Apr` — the workhorse. Within the current season, year is noise. */
  | 'short'
  /** `24 Apr 2026` — when the year genuinely disambiguates. */
  | 'medium'
  /** `24 April 2026` — a stated, consequential date: race day, grant expiry. */
  | 'long'
  /** `Mon 24 Apr` — a row the runner scans by weekday. */
  | 'weekday-short'
  /** `Monday 24 April` — a single date given weight. */
  | 'weekday-long'
  /** `Mon` — inside seven days, the weekday IS the date. */
  | 'weekday-only'
  /** `Tuesday`: the same, where the word has room. */
  | 'weekday-name'

const DATE_STYLES: Record<DateStyle, Intl.DateTimeFormatOptions> = {
  'short':         { day: 'numeric', month: 'short' },
  'medium':        { day: 'numeric', month: 'short', year: 'numeric' },
  'long':          { day: 'numeric', month: 'long',  year: 'numeric' },
  'weekday-short': { weekday: 'short', day: 'numeric', month: 'short' },
  'weekday-long':  { weekday: 'long',  day: 'numeric', month: 'long' },
  'weekday-only':  { weekday: 'short' },
  'weekday-name':  { weekday: 'long' },
}

/**
 * Format a date for a runner to read.
 *
 * ⚠️ `'en-GB'` IS DELIBERATE AND IS THE STATUS QUO, not a default that slipped
 * in. All 22 previous sites hardcoded it; keeping it means this change alters
 * **word order nowhere**. The moment a locale decision is actually made, it is
 * made HERE, once, instead of in 22 places.
 *
 * Returns `null` on a missing or unparseable input — never a fabricated date
 * and never "Invalid Date", which is what a bare `toLocaleDateString` renders.
 */
export function formatDate(
  date: string | Date | null | undefined,
  style: DateStyle = 'short',
): string | null {
  if (date == null) return null
  // 🔴 `parseCalendarDate`, never `new Date(date)`: a bare `YYYY-MM-DD` parses as
  // UTC midnight, which rendered the PREVIOUS day west of UTC on every date a
  // runner reads. `PLAN-COUNTDOWN-SOURCE-01`.
  const d = parseCalendarDate(date)
  if (Number.isNaN(d.getTime())) return null
  return d.toLocaleDateString('en-GB', DATE_STYLES[style])
}

/**
 * The time of day a run started: `07:12`. TODAY-UNLINKED-RUN-CARD-01 (2026-12-10).
 *
 * 🔴 A bare `toLocaleTimeString([], …)` takes the RUNTIME's locale, so the same instant read
 * `07:12 AM` on the server and `07:12` in the browser — a hydration mismatch, and two answers
 * for one value. `'en-GB'` and 24-hour, the same deliberate status quo as `formatDate`.
 * Returns `null` on a missing or unparseable input.
 */
export function formatTimeOfDay(date: string | Date | null | undefined): string | null {
  if (date == null) return null
  const d = date instanceof Date ? date : new Date(date)
  if (Number.isNaN(d.getTime())) return null
  return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false })
}

export function daysUntilRace(raceDate: string | Date | null | undefined, now: Date = new Date()): number | null {
  if (!raceDate) return null
  if (!Number.isFinite(parseCalendarDate(raceDate).getTime())) return null
  // ⚠️ CALENDAR DAYS, NOT A MILLISECOND QUOTIENT — `lib/dates.ts` owns the
  // arithmetic (D-08).
  return Math.max(0, calendarDaysBetween(now, raceDate))
}

/**
 * Signed whole weeks: NEGATIVE when the race is behind the runner.
 *
 * 🔴 THE CLAMP IS A KNOWN BUG CLASS, so it gets an owner rather than a
 * `Math.max` per call site: `sessionFeedback.ts`'s own comment says a clamp
 * *"made a finished race look imminent (the §73 in-flight-vs-done bug class)"*.
 */
export function daysUntilRaceSigned(raceDate: string | Date | null | undefined, now: Date = new Date()): number | null {
  if (!raceDate) return null
  if (!Number.isFinite(parseCalendarDate(raceDate).getTime())) return null
  return calendarDaysBetween(now, raceDate)
}

export function weeksUntilRaceSigned(raceDate: string | Date | null | undefined, now: Date = new Date()): number | null {
  if (!raceDate) return null
  if (!Number.isFinite(parseCalendarDate(raceDate).getTime())) return null
  return Math.round(calendarDaysBetween(now, raceDate) / 7)
}

/**
 * Whole weeks to race, for the surfaces that speak in weeks — five AI prompts,
 * which ADR-015 Am. 1 makes display surfaces.
 *
 * ⚠️ `Math.round` is the convention the copies already used, kept so the fix
 * changed the FRAME only. Stated consequence: a race **4 days** away is handed to
 * the model as **"1 week"**, and so is **10 days** — MEANING, one line now.
 */
export function weeksUntilRace(raceDate: string | Date | null | undefined, now: Date = new Date()): number | null {
  const signed = weeksUntilRaceSigned(raceDate, now)
  return signed === null ? null : Math.max(0, signed)
}

/**
 * The runner-facing string. Runners think in weeks because plans are weekly, so
 * raw days are harder to scale mentally; inside the final week the unit flips,
 * because "5 days" is more useful than "0 weeks, 5 days".
 *
 *   1 day   → "1 day"      ·  5 days  → "5 days"
 *   7 days  → "1 week"     ·  8 days  → "1 week, 1 day"
 *   65 days → "9 weeks, 2 days"
 *   ≤ 0     → ""  — the caller decides what race day and the past look like
 *
 * `suffix` is the only permitted variation ("out"), and it is a variation in
 * PLACEMENT, not vocabulary: the number and its unit are identical either way.
 */
export function formatRaceCountdown(days: number, opts?: { suffix?: string }): string {
  if (days <= 0) return ''
  const suffix = opts?.suffix ? ` ${opts.suffix}` : ''
  if (days < 7) return `${days} ${days === 1 ? 'day' : 'days'}${suffix}`
  const weeks = Math.floor(days / 7)
  const rem   = days % 7
  const wPart = `${weeks} ${weeks === 1 ? 'week' : 'weeks'}`
  if (rem === 0) return `${wPart}${suffix}`
  return `${wPart}, ${rem} ${rem === 1 ? 'day' : 'days'}${suffix}`
}

// ── Weight (STRENGTH-PROGRESSION-01, ADR-015) ────────────────────────────────
/** Pounds in a kilogram. A fact, not a choice. */
export const LB_PER_KG = 2.20462

/**
 * The one owner of a lifted weight on screen. Stored in kg; shown in lb when the runner's units are miles
 * (the app's single unit preference). kg keeps a half (22.5 kg); lb rounds to a whole pound (50 lb).
 */
export function formatWeight(kg: number | null | undefined, units: DistanceUnits = 'km'): string | null {
  if (kg == null || !Number.isFinite(kg)) return null
  if (units === 'mi') return `${Math.round(kg * LB_PER_KG)} lb`
  return `${Math.round(kg * 2) / 2} kg`
}

/** The runner typed a weight in their own unit; store it in kg. */
export function weightToKg(value: number, units: DistanceUnits = 'km'): number {
  return units === 'mi' ? Math.round((value / LB_PER_KG) * 100) / 100 : value
}

/** The weight unit's label for an input suffix. */
export function weightUnit(units: DistanceUnits = 'km'): 'kg' | 'lb' {
  return units === 'mi' ? 'lb' : 'kg'
}

/**
 * The one owner of a VDOT on screen (ADR-015: `lib/format.ts` owns every metric string).
 *
 * 🔴 WHY IT EXISTS — PLAN-VDOT-ROUNDTRIP-01 (2026-11-08). `meta.vdot` and
 * `meta.vdot_training_anchor` used to be rounded to 1dp AT THE STAMP, while generation
 * priced every band from the unrounded values. So a plan could not describe itself: the Zones
 * screen, `applyRecalibration` and `INV-PLAN-STEP-PACE-FROM-GUIDE` all rebuild the PaceGuide
 * from those two numbers, and rebuilt it ONE SECOND PER KM out.
 *
 * Measured over the wizard-reachable 5K benchmark space (14:00 to 40:00 at 5-second steps,
 * 313 times): **241 of them, 77.0%, rebuild at least one band differently from the one the
 * plan was priced with.** The invariant had already paid for it — it false-fired **25,811
 * times across 14,268 plans**, every one by exactly that second, and was changed to compare
 * numerically instead.
 *
 * ⚠️ The fix is to round HERE and not at the stamp, because rounding at the stamp destroys
 * the value the engine actually used. Display precision is a display decision.
 */
export function formatVdot(vdot: number | null | undefined): string | null {
  if (vdot == null || !Number.isFinite(vdot)) return null
  // 1dp is what the screen has always shown, and it is the precision Daniels' own tables use.
  // A whole number reads as false precision the other way: 42 and 42.4 train differently.
  return (Math.round(vdot * 10) / 10).toFixed(1)
}

/**
 * RUN-CARD-WHEN-CASE-01 (Design Board 2026-12-12) — a relative time standing on its own as a title.
 *
 * `formatRelativeTime` returns lower case because it is written to sit inside a sentence ("logged this
 * evening"). Where it takes a title's slot (`RunStatCard`, ACTIVITY-NAME-WRITER-01) it reads as missing data
 * in lower case. Only the first character changes; the rest is the owner's.
 */
export function asStandaloneLabel(s: string | null | undefined): string | null {
  if (!s) return s ?? null
  return s.charAt(0).toUpperCase() + s.slice(1)
}
