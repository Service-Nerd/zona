// BROWSER-PLAN-WRITES-01 — the flows that may write through `/api/plan/save`. Isomorphic on purpose:
// the server route and the browser saver both import it, and neither pulls in the other's client.
// The route refuses any other name, so a new browser write is added here on purpose.
export const BROWSER_PLAN_SAVE_FLOWS = [
  'modify_enrichment', 'modify_accept', 'hr_meta_sync', 'wizard_save',
  'wizard_enrichment', 'handover_seen', 'maintenance_transition_seen', 'legacy_migration',
] as const
export type BrowserPlanSaveFlow = typeof BROWSER_PLAN_SAVE_FLOWS[number]
