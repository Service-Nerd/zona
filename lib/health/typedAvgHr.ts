// MANUAL-HR-CLAMP-01 — the average heart rate a runner types for a run they log by hand.
//
// Read once, on save. It was forced into range on every key press, so 135 went 1 → 60, 603 → 240, 2405 → 240 and 240 was saved.
export const TYPED_AVG_HR_MIN = 60
export const TYPED_AVG_HR_MAX = 240

/** The bpm, null when the field was left blank, or `'invalid'`, which is asked about and never adjusted. */
export function readTypedAvgHr(text: string): number | null | 'invalid' {
  const t = text.trim()
  if (t === '') return null
  const n = Number(t)
  return Number.isFinite(n) && n >= TYPED_AVG_HR_MIN && n <= TYPED_AVG_HR_MAX ? Math.round(n) : 'invalid'
}

export const TYPED_AVG_HR_INVALID = `Enter ${TYPED_AVG_HR_MIN} to ${TYPED_AVG_HR_MAX}, or leave it blank.`
