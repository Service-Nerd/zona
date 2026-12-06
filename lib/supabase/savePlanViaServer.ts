// BROWSER-PLAN-WRITES-01 (ARCH-ENG-016) — the browser's only way to write `plan_json`: a POST to
// `/api/plan/save`, which runs `savePlanForUser` on the server. Throws on any failure, as
// `savePlanForUser` did, so every caller's existing error handling still applies.
import { authedFetch } from '@/lib/supabase/authedFetch'
import type { PlanVersion } from '@/lib/planRead'
import type { Plan } from '@/types/plan'

export { BROWSER_PLAN_SAVE_FLOWS, type BrowserPlanSaveFlow } from './browserPlanSaveFlows'
import type { BrowserPlanSaveFlow } from './browserPlanSaveFlows'

/** Saves `plan` and returns the version this write stored (null only if a 200's body could not be
 *  read, in which case the save HAS landed). `expectVersion` is the version of the plan this change
 *  was derived from, or null when the caller does not know it. */
export async function savePlanViaServer(
  plan: Plan,
  flow: BrowserPlanSaveFlow,
  expectVersion: PlanVersion | null,
): Promise<PlanVersion | null> {
  const res = await authedFetch('/api/plan/save', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ plan, flow, expect_version: expectVersion }),
  })
  if (!res.ok) {
    let detail = ''
    try { detail = ((await res.json()) as { error?: string }).error ?? '' } catch { /* body not JSON */ }
    throw new Error(`plan save failed (${res.status})${detail ? `: ${detail}` : ''}`)
  }
  // The server has saved by now. An unreadable body must not turn a landed save into a failure.
  try {
    const json = (await res.json()) as { version?: PlanVersion | null }
    return json.version ?? null
  } catch {
    return null
  }
}

/** The version to expect when saving a change derived from `base`: the known version only if `base`
 *  IS the plan object that version belongs to (identity, not equality). Anything else is unknown. */
export function expectedVersionFor(
  known: { plan: Plan; version: PlanVersion } | null,
  base: Plan | null | undefined,
): PlanVersion | null {
  return known && base && known.plan === base ? known.version : null
}
