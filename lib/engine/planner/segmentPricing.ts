// ADR-027 L3 — §25 / §24b: a long run with a race-pace segment is priced at the paces it
// prescribes, not entirely at easy pace (I7b, MKT-PLAN-SHAPE-01).
//
// B4j of the strangler. The body below is BYTE-IDENTICAL to `lib/plan/ruleEngine.ts` at
// `7d00af3d` — extracted by brace-matching, not retyped — and the old copy is DELETED in the
// same commit. A second implementation of a producer is `DELOAD-OWNER-01` with a layer diagram
// on top, which is the one thing this migration must not become.
//
// 📐 REACHED, so parity means something here. Measured on `cohortGrid` (41,472 inputs → 39,744
// plans): **29,552 segmented long runs across 15,552 plans (39.1%)**, of which **22,064 are
// distance-anchored** and so actually re-priced; the trailing `long_run_hrs` recompute runs on
// **570,240 weeks (100%)**. Contrast `vo2Onset.ts`, whose own header states the opposite.
//
// ⚠️ RUNS LAST OF THE LONG-RUN PASSES, by the caller's ordering — after §47's step-back rewrite
// (which strips `lr_segment_pace`) and after every cap that could still move the distance. Moving
// the call changes what it sees.

import { isLongRun } from '@/lib/plan/sessionRole'
import { catalogueRowFor } from '@/lib/plan/catalogueLink'
import { GENERATION_CONFIG } from '@/lib/plan/generationConfig'
import { computeLongRunHrs } from './longRunAccess'
import type { PaceGuide } from '@/lib/plan/paceBands'
import type { Session, Week } from '@/types/plan'






/**
 * §25 / §24b — price a race-pace long run at the paces its own coach note
 * prescribes (I7b, MKT-PLAN-SHAPE-01, 2026-09-21).
 *
 * THE DEFECT. Every long run in the engine is priced `dur(km, minPerKmEasy)`,
 * which is right for a long run that is entirely easy. The three constructors
 * that build a long run with a RACE-PACE SEGMENT inherited that line unchanged,
 * so the published marathon plan told the runner:
 *
 *     "Marathon-pace long run · 29 km · 192 min"
 *     "Final 40% at MP: 5:40 /km."
 *
 * 192 min over 29 km is **6:37/km**. The session states a 5:40/km segment in its
 * own second line and then prices none of it. Measured across the nine published
 * plans, all five segmented long runs overstate their duration, by 6–9%.
 *
 * ⚠️ WHY IT IS A DISPLAY FIX AND NOT A PRESCRIPTION CHANGE, which is what keeps
 * it out of the Coaching Board (ADR-017's "defect fixes restoring documented
 * intent"). The distance is unchanged, the segment is unchanged, the pace is
 * unchanged — the runner is asked to run exactly what they were asked to run
 * before. Only the minutes the card claims it will take are corrected, and they
 * only ever go DOWN, so no minutes-based ceiling (§9's `LONG_RUN_CAP_MINUTES`,
 * INV-PLAN-LONG-CAP-MINS) can be newly breached. ADR-015 already owns exactly
 * this assertion one layer up: the number shown to the runner must be the number
 * the prescription implies.
 *
 * ⚠️ THE DOSE IS READ AS A FRACTION OF DISTANCE, AND THE CODEBASE IS NOT
 * UNANIMOUS ABOUT THAT. §24b's own coach note states it in km ("Middle 20%
 * (≈3.7 km)"), which is the distance reading; `sessionComposer.ts` splits §25's
 * rows by TIME (`segMins = total * mpPct / 100`). For the five live sessions the
 * two readings differ by under a minute (marathon: 181 vs 180), so nothing here
 * turns on it — but it is a real ambiguity in §25's `race_pace_pct` and it is
 * filed rather than silently resolved (MKT-PLAN-SEGMENT-BASIS-01).
 */
/** Exported for `segmentTimeBasis.test.ts`: the §25 Am. 2 basis is only
 *  assertable with KNOWN paces, and a generated plan does not carry its pace
 *  guide (`minPerKmEasy` appears nowhere in the plan JSON), so a plan-level
 *  identity check cannot reconstruct it without re-deriving VDOT — which would
 *  be the checker computing the answer the same way the producer did. */
export function applyRacePaceSegmentDuration(weeks: Week[], pace: PaceGuide): void {
  for (const w of weeks) {
    for (const s of Object.values(w.sessions) as (Session | undefined)[]) {
      if (!s || !isLongRun(s)) continue
      if (!s.lr_segment_pace) continue          // §47 strips this on a step-back
      const distKm = s.distance_km
      if (distKm == null || distKm <= 0) continue   // duration-anchored: §79/§80's metric contract

      const row = catalogueRowFor(s)
      const mss = row?.main_set_structure as
        { type?: string; race_pace_pct?: number; race_pace_zone?: string } | undefined

      // Segments as { fraction of distance, min/km }. Two shapes exist and
      // neither is inferred from a label (D-17): §25's rows DECLARE their dose
      // in `main_set_structure.race_pace_pct`, and §24b's inline 5K/10K session
      // has no row at all, so its own two config constants are the authority.
      let segments: { frac: number; minPerKm: number }[] = []
      if (mss?.type === 'long_run_with_segment' && typeof mss.race_pace_pct === 'number') {
        const segMinPerKm = mss.race_pace_zone === 'HM' ? pace.minPerKmHM : pace.minPerKmMarathon
        if (segMinPerKm == null) continue
        segments = [{ frac: mss.race_pace_pct / 100, minPerKm: segMinPerKm }]
      } else if (!row && pace.minPerKmMarathon != null && pace.minPerKmHM != null) {
        segments = [
          { frac: GENERATION_CONFIG.LR_5K10K_PEAK_MID_SEGMENT_PCT,   minPerKm: pace.minPerKmMarathon },
          { frac: GENERATION_CONFIG.LR_5K10K_PEAK_FINAL_SEGMENT_PCT, minPerKm: pace.minPerKmHM },
        ]
      } else continue

      const segFrac = segments.reduce((a, x) => a + x.frac, 0)
      if (segFrac <= 0 || segFrac > 1) continue
      // §25 AMENDMENT 2 (Coaching Board 2026-09-30) — `race_pace_pct` IS A SHARE
      // OF THE LONG RUN'S DURATION, NOT ITS DISTANCE.
      // MKT-PLAN-SEGMENT-ENGINE-BASIS-01, a defect fix restoring documented
      // intent: `sessionComposer.ts` was already on the time basis and this
      // function was not, so the engine and the composer disagreed about the same
      // declared dose.
      //
      // On the time basis the segment occupies `p` of the TOTAL TIME, so for a
      // distance-anchored session the total follows from the distance rather than
      // being summed from per-segment distances:
      //
      //     distKm = T * ( Σ frac_i / minPerKm_i  +  (1 − segFrac) / easyMinPerKm )
      //   → T      = distKm / ( Σ frac_i / minPerKm_i  +  (1 − segFrac) / easyMinPerKm )
      //
      // i.e. the HARMONIC form where the old code used the arithmetic one.
      //
      // ⚠️ BOUNDED AND ALWAYS DOWNWARD. By Cauchy-Schwarz the harmonic mean never
      // exceeds the arithmetic, so no minutes ceiling (§9's LONG_RUN_CAP_MINUTES,
      // INV-PLAN-LONG-CAP-MINS) can be newly breached by this change. On the
      // board's own example: 168 → 167 min.
      //
      // ⚠️ THE KILOMETRES DO NOT CHANGE. The session is distance-anchored and this
      // function only ever writes `duration_mins`; `distKm` is read, never
      // assigned. So the runner covers exactly the same ground.
      //
      // ⚠️ REACHES DISTANCE-ANCHORED RUNNERS ONLY — the `distKm == null` guard
      // above returns early, and per SESSION-KM-01/02 beginners are
      // duration-anchored on 95.8% of sessions. The cohort is intermediate and
      // experienced time-target HM/marathon runners in peak.
      const invRate = segments.reduce((a, x) => a + x.frac / x.minPerKm, 0)
        + (1 - segFrac) / pace.minPerKmEasy
      if (!(invRate > 0)) continue
      const mins = distKm / invRate
      const priced = Math.round(mins)
      // Only ever REDUCES — a race-pace segment is by definition faster than
      // easy. A guard, not an expectation: if a pace table ever inverts, the
      // session keeps the conservative number rather than silently growing.
      if (priced > 0 && priced < (s.duration_mins ?? Infinity)) s.duration_mins = priced
    }
    w.long_run_hrs = computeLongRunHrs(w.sessions, pace)
  }
}
