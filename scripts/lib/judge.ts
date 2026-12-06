// ADR-027 B8: the scripts' one door to the gate, with the old checker's crash behaviour.
//
// `validatePlan` THREW when a rule crashed, so a script either stopped or skipped that plan, and either way the
// crash was visible. The gate turns a crash into a finding marked `unverified`, carrying the rule's own code and
// catalogue severity, so a script that tallies codes or filters on `severity === 'error'` would count a crash as
// a breach, or drop a crashed `warn` rule as a pass. This throws instead, which is what every script here was
// written against. A valid engine plan raises none (`verifierBattery.test.ts`).
import { gateViolations } from '@/lib/engine'
import type { Plan, GeneratorInput } from '@/types/plan'

export function judge(plan: Plan, input: GeneratorInput) {
  const found = gateViolations(plan, input, 'saved')
  const crashed = found.filter(v => v.unverified)
  if (crashed.length) throw new Error(`could not evaluate: ${crashed.map(v => `${v.code} (${v.message})`).join('; ')}`)
  return found
}
