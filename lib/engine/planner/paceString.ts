// ADR-027 B4 (`ADR027-B4V-QUALITY-SESSION`): the pace-string parser, moved out of `ruleEngine.ts` so the
// quality-session constructors and the plan builder share one owner. Pure; no behaviour change.

/** Parse a pace string ("5:00 /km" or "5:00") to total minutes per km, or `null` if it is not one. */
export function paceStrToMins(s: string): number | null {
  const m = s.match(/^(\d+):(\d+)/)
  if (!m) return null
  const mins = parseInt(m[1], 10)
  const secs = parseInt(m[2], 10)
  if (!Number.isFinite(mins) || !Number.isFinite(secs)) return null
  return mins + secs / 60
}
