// Canonical Anthropic model IDs.
// Every AI call site imports from here — never hardcode model strings elsewhere.
//
// Two-tier split (2026-05-11):
//   ANTHROPIC_MODEL       — fast, low-cost. Use for short single-shot surfaces
//                            where voice scaffolding does most of the lifting
//                            and reasoning depth is modest.
//                            Surfaces: daily-coach-note, analyse-run (session feedback).
//
//   ANTHROPIC_MODEL_DEEP  — synthesis tier. Use for surfaces that reason across
//                            multiple data points, multi-week context, or
//                            phase-level patterns. The cost delta is small at
//                            our call volume (these fire <1/day per active user).
//                            Surfaces: weekly-report, phase-summary,
//                            race-readiness, adjust-plan explanation.
//
// To bump either model, change it here in exactly one place.
//
// AI-MODEL-RETIRED-01 (2026-12-07): Sonnet 4.5 (`claude-sonnet-4-5-20250929`) was retired on
// 2026-11-30, so every DEEP call failed with `not_found_error` and each surface fell back to its
// rule copy in silence (ADR-006). Replaced by Sonnet 5.5, which differs in request shape: see
// `MODEL_REQUEST_EXTRAS` below. ⚠️ When you bump a model, read its migration notes first: a new
// model can 400 on a body the old one accepted, and the failure is just as silent.

export const ANTHROPIC_MODEL      = 'claude-haiku-4-5-20251001'  as const
export const ANTHROPIC_MODEL_DEEP = 'claude-sonnet-5-5' as const

export type AnthropicModel     = typeof ANTHROPIC_MODEL
export type AnthropicModelDeep = typeof ANTHROPIC_MODEL_DEEP

/**
 * Per-model request fields `callAnthropic` adds to the body, and beta headers it sends.
 *
 * Sonnet 5.5 runs adaptive thinking when `thinking` is omitted, and rejects
 * `{ type: 'disabled' }`. `between_tools` is its thinking-off mode: with no tools in the request it
 * thinks not at all, which keeps the DEEP surfaces as Sonnet 4.5 ran them (no thinking, so the
 * existing `max_tokens` ceilings still bound the reply alone).
 *
 * `fallbacks: 'default'` re-runs a declined request on Sonnet 5 inside the same call (beta
 * `server-side-fallback-2026-07-01`, which runs it there with thinking disabled). A decline the
 * fallback does not cover still comes back as `stop_reason: 'refusal'`, and `callAnthropic` records
 * that as a failure instead of returning empty text as a success.
 */
export const MODEL_REQUEST_EXTRAS: Record<string, { body: Record<string, unknown>; betas: string[] }> = {
  [ANTHROPIC_MODEL_DEEP]: {
    body:  { thinking: { type: 'between_tools' }, fallbacks: 'default' },
    betas: ['server-side-fallback-2026-07-01'],
  },
}
