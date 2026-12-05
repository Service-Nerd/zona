# Contract — POST /api/strava/link-activity

**Route:** `app/api/strava/link-activity/route.ts`. Bearer-authenticated (`getUserFromRequest`),
then tier-gated on `activity_intelligence`. Called when a runner **manually** links an activity to
a planned session. Apple Health is the system of record (STRAVA-WEBHOOK-SOR-01): the route never
stores a Strava row. An `apple_health_uuid` re-triggers `analyse-run`; a Strava id only patches an
existing Apple Health run, or is refused.

Written 2026-11-10 (`AI-ROUTE-HTTP-HOP-CEILING-01`) because the route changed and had no contract.
It is one of `CONTRACT-COVERAGE-01`'s declared-debt routes; that debt is now 11 of 71.

### Request

```json
{ "strava_activity_id": 123456789, "apple_health_uuid": "…", "week_n": 4, "session_day": "tue" }
```

| Field | Required | Meaning |
|---|---|---|
| `week_n`, `session_day` | **yes** | The planned session being linked. `422` if either is absent |
| `strava_activity_id` | one of | The Strava activity to pull and link |
| `apple_health_uuid` | one of | A HealthKit row already present; links it without touching Strava |

**`422`** if neither id is supplied. The two are not interchangeable: `apple_health_uuid` takes the
HealthKit-only branch and returns immediately.

### Responses

| Status | Body | When |
|---|---|---|
| 200 | `{ ok: true, mode: 'healthkit' }` | `apple_health_uuid` path — the row already exists; nothing is fetched from Strava |
| 200 | `{ ok: true, mode: 'enriched_healthkit' }` | `tryEnrichHealthKitRow` found a matching HealthKit row and **patched** it (ADR-011's supplement path) |
| 409 | `{ ok: false, mode: 'discarded_no_healthkit_match' }` | No HealthKit row matched. **Nothing is stored** (STRAVA-WEBHOOK-SOR-01, 2026-11-21); a `strava_activity_discarded` ops event is recorded. Until 2026-11-21 this path upserted a Strava-canonical row as `created_strava`. ⚠️ The completion was already saved with the Strava id and is **left as it is**: a client clean-up was built and trimmed (STRAVA-SOR-REVIEW-FIX-03), because it could clear a valid link. Strava is a founder-only supplement (founder, 2026-11-21) |
| 400 | `{ error: 'Strava not connected' }` | No token in `user_settings` |
| 403 | `{ error: 'Subscription required' }` | `activity_intelligence` not allowed for the tier |
| 422 | `{ error: 'Activity is not a run' }` | Strava returned a non-run activity |
| 502 | `{ error: 'Strava activity fetch failed', status }` | Strava's own error, with its status passed through |
| 500 | `{ error: 'Failed to persist activity' }` | The `strava_activities` upsert failed |

`mode` is the field a caller should branch on: the three 200s are materially different outcomes
and were previously indistinguishable to anyone reading only the status.

⚠️ **Known gap, deliberately left (STRAVA-SOR-REVIEW-FIX-03).** `enriched_healthkit` returns without
triggering `analyse-run`, and a Strava id that is already on an Apple Health row (a re-link) finds no
unattached row and is answered 409. A review round fixed both and the fix was trimmed, because it
re-keyed `run_analysis` writes for every runner; Strava is connected by the founder only. A refused link is **left as it is**
on the completion; a client clean-up was built and trimmed because it could clear a valid link.

## ✅ ADR-011 / INV-DATA-008 — resolved 2026-11-21 (STRAVA-WEBHOOK-SOR-01)

The founder ruled: *"Apple health is sor for run data."* This route no longer writes `strava_activities`. A Strava
activity either patches a matching Apple Health row through `tryEnrichHealthKitRow`, or is discarded with a recorded
event. The tension this section used to record is closed. The pre-commit allowlist and the tree sweep in
`lib/strava/stravaSor.test.ts` both forbid the write.

<details><summary>The tension as it was recorded before 2026-11-21</summary>



This route **upserts `strava_activities`** (`route.ts:132`) on the `created_strava` path.

🔴 **CLAUDE.md says two different things about that, and this contract records the tension rather
than resolving it.** INV-DATA-008 reads: *"writes to `strava_activities` are only allowed via
`/api/health/ingest` (insert) or `lib/supabase/healthkitConsolidate.ts` (patch). Any new code that
calls `.insert(...)` or `.upsert(...)` on `strava_activities` outside these paths is a doctrine
violation"* — and ADR-011's summary says *"If no matching HK row exists, the Strava activity is
**discarded** — never stored."* But the `STRAVA-WEBHOOK-OBS-01` paragraph in the same document
says the webhook *"consolidates onto the HealthKit row first and **only stores a Strava-canonical
row when no HK row exists** (ADR-011)"*.

**This route deliberately mirrors the webhook** — its own header says so — so its write is the
intended behaviour under the second reading and a violation under the first.

⚠️ **There is no mechanical gate for INV-DATA-008.** It is named in comments in
`lib/coaching/weeklyActualLoad.ts`, `lib/supabase/healthkitConsolidate.test.ts` and
`app/api/health/ingest/route.ts`,
and nothing enumerates the writers. Measured 2026-11-10, the files that write the table at all:
`health/ingest` (sanctioned), `healthkitConsolidate` (sanctioned), **`strava/link-activity`
(upsert)**, `recalibrate-hr` (updates), `race-times` and `post-run-reframe` (reads). **Which of
those the invariant intends to permit is an ADR-011 wording question, not a code question**, and
it is recorded here so the next reader does not have to re-derive it from two sentences that
disagree.

## Duration ceiling and the outbound hops (AI-ROUTE-HTTP-HOP-CEILING-01, 2026-11-10)

`export const maxDuration = 300`, and **both** outbound `fetch`es to `/api/analyse-run` carry
`signal: AbortSignal.timeout(AI_LIMITS.HOP_TIMEOUT_MS)` (30 s).

🔴 **This route was missed twice over.** `OPS-FN-DURATION-01` set `maxDuration` on every route in
`callAnthropic`'s **import** closure, which is the wrong population for a route that reaches an AI
route through a **URL string**; and the item that filed the gap named three waiting sites and
**neither of this route's two**. `lib/ai/aiRouteHopCeiling.test.ts` derives the population instead
of listing it, for that reason.

🔴 **And it was the last file carrying a hand-built server→server base.** Both hops read
`process.env.NEXT_PUBLIC_APP_URL ?? (VERCEL_URL ? …)` where `getInternalBaseUrl()` is the one
owner (GTM-SITE-01). The owner's own comment names the cost: `VERCEL_URL` *"carries Vercel
Deployment Protection and is not the canonical host"*, and it *"silently degraded the no-app
run-analysis on both ingest paths after 2026-09-10"*. `NEXT_PUBLIC_APP_URL` is deliberately
**unset**, so in production both hops resolved to a protected deployment URL — and the `catch`
only `console.warn`s, so it reported nothing. Both now call the owner — since 2026-12-04 at `lib/internalBaseUrl.ts`, see below — and
the gate's last arm fails if the hand-built form returns anywhere.

</details>

## 2026-12-03 — tier gate repointed (`ENGINE-TIER-GATE-PLACEMENT-01`)

This route's paid/free check now imports `isFeatureAllowed` from **`@/lib/featureAccess`** instead
of `@/lib/plan/canUseFeature`. 🔑 **No interface change**: same function, same arguments, same
result, same 403 behaviour. The module moved because it was tier POLICY living inside the engine,
and ADR-003 puts the paid/free decision at the route boundary — so it was counted as engine
consumer surface and would have become public API when the engine extracts.

⚠️ Recorded here because `audit-docs.sh` holds the rule *touch a route, touch its contract*, and
that rule has no exemption for a mechanical repoint — deliberately, since a gate with an
"it's only an import" escape hatch is a gate that stops noticing.

### ADR027-B7-BASEURL-OUT (2026-12-04) — the server→server base left the engine

`getInternalBaseUrl()` moved from `lib/analysis/autoAnalyse.ts` to **`lib/internalBaseUrl.ts`**.
No behavioural change to the value, and two repairs it inherits by composing
`lib/marketing/siteMeta.ts` instead of repeating its env read: an **empty**
`NEXT_PUBLIC_APP_URL` is now treated as absent (a bare `??` returned `''`, and the hop then fetched
a relative URL server-side) and a **trailing slash** is stripped. Both were latent — the variable
is deliberately unset (GTM-SITE-01) — and both are pinned in `lib/internalBaseUrl.test.ts`,
falsified against the previous body.

🔑 **Why it moved:** `ENGINE_DIRS` is `lib/plan`, `lib/coaching`, `lib/engine`, so a
fourteen-line read of `process.env` counted as engine consumer surface and would have become public
API when the engine extracts. An app's own hostname is not the engine's business — the same
judgement as `fetchWeeklyLoad` (the read is the caller's), the tier gates (ADR-003 puts the decision
at the route boundary) and the ledger adapter (a schema concern).

📐 **This route now imports NO engine module at all — not even the index**, and the two hops
above are the reason it was ever counted as one: both wanted a hostname. Gated alongside
`push/send-weekly-report` in `lib/plan/engineContract.test.ts`.
