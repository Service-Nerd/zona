import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { isFeatureAllowed } from '@/lib/featureAccess'
import { buildUserMessage, mergePlan } from './enrich'
import type { Plan, GeneratorInput } from '@/types/plan'

/**
 * TIER-TRIAL-CONFIDENCE-01 — the enricher and the gate must agree.
 *
 * They did not. `featureGates.ts` has always listed `confidence_score` as
 * allowed on trial; `enrich.ts` asked `tier === 'paid'` and the engine won, so
 * a trial runner never received `confidence_score`, `confidence_risks` or
 * `coach_intro` while the homepage said "Two weeks, full access" and
 * `BRAND.signupSub` said "14 days, no limits".
 *
 * Nothing caught it. `pricing.test.ts` proves every PAID gate has a ROW on the
 * pricing page; it cannot prove the gate is honoured. This is the missing half.
 */

const plan = {
  meta: { race_name: 'Test', race_distance_km: 10, race_date: '2027-01-01' },
  weeks: [{ n: 1, phase: 'base', weekly_km: 20, sessions: [] }],
} as unknown as Plan

const input = {
  race_distance_km: 10, days_available: 4, goal: 'finish', athlete_name: 'A',
} as unknown as GeneratorInput

describe('the enricher reads the gate rather than restating it', () => {
  it('asks for the paid fields on exactly the tiers the gate allows', () => {
    for (const tier of ['free', 'trial', 'paid'] as const) {
      const allowed = isFeatureAllowed('confidence_score', tier)
      const msg = buildUserMessage(plan, input, allowed, 'km')
      if (allowed) {
        expect(msg, `${tier}: gate allows confidence_score but the prompt forbids it`)
          .toContain('Include confidence_score')
      } else {
        expect(msg, `${tier}: gate denies confidence_score but the prompt asks for it`)
          .toContain('Do NOT include confidence_score')
      }
    }
  })

  it('grants the trial the paid fields — the live claim is "14 days, no limits"', () => {
    expect(isFeatureAllowed('confidence_score', 'trial')).toBe(true)
  })

  it('still withholds them on free', () => {
    expect(isFeatureAllowed('confidence_score', 'free')).toBe(false)
  })

  // The structural half. A future edit could reintroduce a hand-written tier
  // predicate here and the assertions above would still pass, because they
  // drive `buildUserMessage` directly. This reads the source.
  it('does not hold its own copy of the tier rule', () => {
    const src = readFileSync(join(process.cwd(), 'lib/ai/enrich.ts'), 'utf8')
    const decl = src.split('\n').find(l => l.includes('const wantPaidFields'))
    expect(decl, 'wantPaidFields declaration not found').toBeDefined()
    expect(
      decl,
      'wantPaidFields compares the tier by hand again. Ask isFeatureAllowed — ' +
      'a second copy of the gate is what produced TIER-TRIAL-CONFIDENCE-01.',
    ).toContain('isFeatureAllowed')
  })
})

/**
 * ENRICH-TRIAL-CONFIDENCE-DROPPED-01 — the OTHER half. The prompt above asked the gate from 2026-09-20; `mergePlan`
 * kept `tier === 'paid'`, so a trial runner was asked for the fields and then had them discarded. Each half had its
 * own green test. This one walks the composition: for every tier, what is ASKED FOR must equal what is KEPT.
 */
describe('what the prompt asks for is what the merge keeps, on every tier', () => {
  const enriched = {
    meta: { confidence_score: 8, confidence_risks: ['Four days is tight.'], coach_intro: 'You are chasing 4:00.' },
    weeks: [],
  }
  const base = () => ({ meta: { race_name: 'Test' }, weeks: [] }) as unknown as Plan
  for (const tier of ['free', 'trial', 'paid'] as const) {
    it(`${tier}: asked ${isFeatureAllowed('confidence_score', tier)}, kept the same`, () => {
      const asked = buildUserMessage(plan, input, isFeatureAllowed('confidence_score', tier), 'km')
        .includes('- Include confidence_score, confidence_risks, and coach_intro in meta.')
      const merged = mergePlan(base(), enriched as never, tier)
      const kept = [merged.meta.confidence_score, merged.meta.confidence_risks, merged.meta.coach_intro]
      expect(kept.every(v => v != null), 'all three kept').toBe(asked)
      expect(kept.every(v => v == null), 'all three dropped').toBe(!asked)
    })
  }

  it('the trial keeps all three (the defect), and free keeps none (INV-PLAN-008)', () => {
    const t = mergePlan(base(), enriched as never, 'trial')
    expect([t.meta.confidence_score, t.meta.coach_intro]).toEqual([8, 'You are chasing 4:00.'])
    const f = mergePlan(base(), enriched as never, 'free')
    expect([f.meta.confidence_score, f.meta.confidence_risks, f.meta.coach_intro]).toEqual([undefined, undefined, undefined])
  })

  it('mergePlan holds no copy of the tier rule either', () => {
    const src = readFileSync(join(process.cwd(), 'lib/ai/enrich.ts'), 'utf8')
    // Bounded to mergePlan's own body (to the next top-level declaration), and code only, in ONE ordered pass so a
    // `/*` inside a `//` comment cannot open a block (the strip-comments.py lesson): the fix's comment names the old check.
    const start = src.indexOf('export function mergePlan(')
    const next = src.slice(start + 1).search(/\n(export )?(async )?function |\nexport const /)
    const raw = next < 0 ? src.slice(start) : src.slice(start, start + 1 + next)
    const body = raw.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, '')
    expect(body).not.toMatch(/tier\s*===\s*'paid'/)
    expect(body).toContain("isFeatureAllowed('confidence_score', tier)")
  })
})
