// STRENGTH-PAIR-STRIDE-01 — Willy's binding condition, as a gate (Coaching Board 2026-11-20, S10 Am. 6).
//
// The pairing fix freed time; the dose must not fall because of it. On the ruling's own grid (cohortGrid stride 1499
// + targetedGrid stride 187, every strength profile), per training session:
//   sets ≥ 15.433 · core sets ≥ 4.600 · lower main sets ≤ 2.280
// A breach means the build returns to the Coaching Board.
// ⚠️ NOT COVERED: the standalone path (a strength plan with no run plan, `generateStrengthPlan(p, null, …)`). The board
// measured only run-context plans, so that is the ratchet's population; a dose fall confined to standalone passes here.
// Not a tuning knob: these are the board's measured baseline (`docs/decisions/coaching-2026-11-20-strength-pair-stride-01-prototype.md`), so they live here, not in STRENGTH_CONFIG.
//
//   npm run verify:strength:dose

import { cohortGrid, targetedGrid, COHORT_PLAN_START } from '@/lib/plan/cohortGrid'
import { generateRulePlan } from '@/lib/engine'
import { isDesignedRefusal } from '@/lib/plan/designedRefusal'
import { planToRunContext } from '@/lib/strength-bridge/runContext'
import { strengthProfileGrid } from '@/lib/strength-bridge/profileGrid'
import { generateStrengthPlan, CATALOGUE_BY_ID, PATTERN_REGION } from '@/packages/strength'

const RATCHET = { setsMin: 15.433, coreMin: 4.6, lowerMainMax: 2.28 }
/** An empty or collapsed population passes every mean; unverified is never a pass. Measured 545,112 at the ruling. */
const MIN_SESSIONS = 500_000

const cg = cohortGrid(), tg = targetedGrid()
const inputs = [...cg.filter((_, i) => i % 1499 === 0), ...tg.filter((_, i) => i % 187 === 0)]
const profiles = strengthProfileGrid()

let sessions = 0, sets = 0, core = 0, lowerMain = 0
for (const input of inputs) {
  let rp
  try { rp = generateRulePlan(input, 'paid', COHORT_PLAN_START) } catch (e) { if (isDesignedRefusal(e)) continue; throw e }
  const ctx = planToRunContext(rp)
  for (const prof of profiles) {
    for (const w of generateStrengthPlan(prof, ctx).weeks) for (const s of w.sessions) {
      if (s.kind === 'mobility') continue
      sessions++
      for (const b of s.blocks) {
        if (b.role === 'warmup' || b.role === 'mobility') continue
        for (const it of b.items) {
          sets += it.sets
          if (b.role === 'core') core += it.sets
          if (b.role === 'main' && PATTERN_REGION[CATALOGUE_BY_ID.get(it.exercise_id)!.pattern] === 'lower') lowerMain += it.sets
        }
      }
    }
  }
}

const m = { sets: sets / sessions, core: core / sessions, lowerMain: lowerMain / sessions }
console.log(`strength dose ratchet · ${inputs.length} run inputs × ${profiles.length} profiles · ${sessions} training sessions`)
console.log(`  sets/session ${m.sets.toFixed(3)} (≥ ${RATCHET.setsMin}) · core ${m.core.toFixed(3)} (≥ ${RATCHET.coreMin}) · lower main ${m.lowerMain.toFixed(3)} (≤ ${RATCHET.lowerMainMax})`)
const fails: string[] = []
if (sessions < MIN_SESSIONS) fails.push(`population ${sessions} < ${MIN_SESSIONS}: the grid stopped building strength sessions`)
if (m.sets < RATCHET.setsMin) fails.push(`sets/session ${m.sets.toFixed(3)} fell below ${RATCHET.setsMin}`)
if (m.core < RATCHET.coreMin) fails.push(`core sets/session ${m.core.toFixed(3)} fell below ${RATCHET.coreMin}`)
if (m.lowerMain > RATCHET.lowerMainMax) fails.push(`lower main sets/session ${m.lowerMain.toFixed(3)} rose above ${RATCHET.lowerMainMax}`)
if (fails.length) {
  console.error(`✗ Willy's dose ratchet breached (S10 Am. 6): the build returns to the Coaching Board.\n  ${fails.join('\n  ')}`)
  process.exit(1)
}
console.log('✓ dose holds against the STRENGTH-PAIR-STRIDE-01 ratchet')
