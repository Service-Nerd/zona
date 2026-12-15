// CONFIDENCE-SCALE-01 — the plan reveal's confidence badge, read on the scale the model actually scores on.
//
// The enricher's prompt scores 1–10 ("Start at 10. Deduct …", `lib/ai/enrich.ts`) and the schema holds it there
// (`confidence_score: z.number().int().min(1).max(10)`). The badge was written for 0–100 (80+ high, 60+ moderate), so
// every score a runner could receive read as "Lower confidence", and in `--danger`, which the training UI may never
// use. Live from R20 to 2026-12-15 for every paid runner. `confidenceBand.test.ts` binds SCALE to the schema.

export const CONFIDENCE_SCALE = 10

export interface ConfidenceBand { label: string; colour: 'var(--moss)' | 'var(--warn)'; text: string }

/** 8–10: no more than two points deducted. 6–7: moderate. Below 6: lower. Amber, never red (no red in training UI). */
export function confidenceBand(score: number): ConfidenceBand {
  const text = `${score}/${CONFIDENCE_SCALE}`
  if (score >= 8) return { label: 'High confidence', colour: 'var(--moss)', text }
  if (score >= 6) return { label: 'Moderate confidence', colour: 'var(--warn)', text }
  return { label: 'Lower confidence', colour: 'var(--warn)', text }
}
