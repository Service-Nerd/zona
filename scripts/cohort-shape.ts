// COHORT-SHAPE-01 — print or re-baseline the cohort shape.
//
//   npm run cohort:shape            # print the current shape
//   npm run cohort:shape -- --write # re-baseline (ONLY with a declared reason)
//
// Re-baselining is a deliberate, reviewable act: the JSON diff IS the statement
// of what a change did to the population. Never run --write to make a red test
// green; run it when you can say, in the commit, which number moved and why.

import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { generateRulePlan } from '../lib/plan/ruleEngine'
import { composePlanWithFoundation } from '../lib/plan/foundationCompose'
import { cohortGrid, shallowAgeGrid, COHORT_PLAN_START, isDesignedRefusal } from '../lib/plan/cohortGrid'
import { summariseCohort, summariseShallowAge, type CohortCase } from '../lib/plan/cohortShape'

export function runCohort(grid = cohortGrid()): CohortCase[] {
  return grid.map(input => {
    try {
      const raw = generateRulePlan(input, 'trial', COHORT_PLAN_START, undefined, COHORT_PLAN_START)
      // ADR-020 — compose is the single owner of plan.weeks post-generation, so
      // measuring raw engine output would measure a plan no runner receives.
      const plan = composePlanWithFoundation(raw, input, COHORT_PLAN_START, 'add').plan
      return { input, plan, refused: false }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      if (isDesignedRefusal(e)) return { input, plan: null, refused: true }
      console.error('UNEXPECTED FAILURE:', msg.split('\n')[0])
      return { input, plan: null, refused: false }
    }
  })
}

// Entry point only: `session-km-02-impact.ts` imports `runCohort`, and must not run both grids or write baselines.
if (process.argv[1]?.endsWith('cohort-shape.ts')) {
  const shape = summariseCohort(runCohort())
  // COHORT-GRID-TRAINING-AGE-01 — the runners under two years, against their own baseline.
  const shallow = summariseShallowAge(runCohort(shallowAgeGrid()))

  if (process.argv.includes('--write')) {
    const out = join(process.cwd(), 'lib', 'plan', '__fixtures__', 'cohortShapeBaseline.json')
    writeFileSync(out, JSON.stringify(shape, null, 2) + '\n')
    const out2 = join(process.cwd(), 'lib', 'plan', '__fixtures__', 'shallowAgeShapeBaseline.json')
    writeFileSync(out2, JSON.stringify(shallow, null, 2) + '\n')
    console.log(`Re-baselined → ${out}\nRe-baselined → ${out2}\n`)
  }
  console.log(JSON.stringify(shape, null, 2))
  console.log('\n── shallow training age (paired rows; 2-5yr is the control) ──')
  console.log('age      plans  maint%  noQual%  peakKm  silent  warned  back-to-back  LR>pct(abs ok)  LR>both')
  for (const [age, v] of Object.entries(shallow))
    console.log([age.padEnd(7), v.ramp.plans, v.shape.maintenancePct, v.shape.plansWithNoQualityPct, v.shape.meanDeliveredPeakKm,
      v.ramp.silentWeeks, v.ramp.warnedWeeks, v.ramp.plansBackToBack, v.ramp.longRunStepsAbsAllowed, v.ramp.longRunStepsOverBoth].join('  '))
}
