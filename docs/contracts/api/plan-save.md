# Contract — POST /api/plan/save

**Route:** `POST /api/plan/save` · `app/api/plan/save/route.ts`
**Item:** `BROWSER-PLAN-WRITES-01` (ADR-027 ARCH-ENG-016: *"The browser never writes `plan_json`"*) · FREE (infrastructure)

The browser's one door to the `plans` row. The dashboard calls it through
`savePlanViaServer` (`lib/supabase/savePlanViaServer.ts`); the write runs on the server through
`savePlanForUser` (validate, archive on a race change, persist).

## Request

Bearer auth (`authedFetch`). JSON body:

| Field | Type | |
|---|---|---|
| `plan` | `Plan` | Must have a `weeks` array and a `meta` object, else 422 |
| `flow` | one of `BROWSER_PLAN_SAVE_FLOWS` (`lib/supabase/browserPlanSaveFlows.ts`) | `modify_enrichment`, `modify_accept`, `hr_meta_sync`, `wizard_save`, `wizard_enrichment`, `handover_seen`, `maintenance_transition_seen`, `legacy_migration`. Any other name is 422, so a new browser write is added to the list on purpose |
| `expect_version` | `string \| null` | The version of the plan this change was derived from, or null when the browser does not know it |

## Response

| Status | Body | When |
|---|---|---|
| 200 | `{ ok: true, version: string }` | Saved. `version` is the version THIS write stored, returned by `savePlanForUser` itself; never a re-read, which could hand back a later writer's version and hide a lost update |
| 400 | `{ error }` | Body is not JSON |
| 401 | `{ error: 'Unauthorized' }` | No signed-in user |
| 422 | `{ error }` | Not a plan, or an unknown flow |
| 500 | `{ error: 'Could not save your plan' }` | The write failed. The browser's `savePlanViaServer` throws, so each flow's existing error handling applies unchanged |

## Concurrency

Observe-only, as on every other writer (founder, 2026-11-30: *"Leave it as is"*). With a version,
`savePlanForUser` compare-and-sets and records `plan_save_conflict` on a mismatch, then writes.
Without one, the write is `unchecked` with the flow named in the reason.

The dashboard keeps the version beside the exact plan **object** it belongs to (`planVersionRef`,
set at boot and after each save). A save expects it only when the plan it was derived from is that
object (`expectedVersionFor`); a plan that arrived another way has no known version.

## Checks

- `lib/api/planSaveRoute.test.ts`: 401 / 422 / compare-and-set / unchecked / 500, and the identity rule.
- `lib/browserNeverWritesPlan.test.ts`: no client module calls `savePlanForUser` or writes the
  `plans` table, and a browser migrate-on-read fetch hands over `saveMigrated`.
- `lib/planSaveConcurrencyReach.test.ts`: the route is the one counted call site.
