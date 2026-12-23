# `POST /api/health/samples` — daily HealthKit sample batch

**Route:** `app/api/health/samples/route.ts`

Written 2026-12-03 under `ENGINE-TIER-GATE-PLACEMENT-01`. ⚠️ **Not because the route changed in
substance** — the brick repointed one import — but because `audit-docs.sh` holds the rule *touch a
route, touch its contract*, and this was one of the ~20 routes that predate `docs/contracts/api/`
and had **no contract at all**. That arm exists precisely so the legacy debt is paid a route at a
time instead of never: *"touch one of them and you write its contract."*

## What it is

The iOS sync's **daily-sample** channel: resting HR, HRV, sleep (with per-stage minutes where the
source gives them) and VO2 max, one row per calendar date.

⚠️ **It is not the run channel.** Runs go to `POST /api/health/ingest` and land in
`strava_activities`; this writes `health_daily_samples`. ADR-011 § 3 assigns recovery data
(RHR/HRV/sleep) to `health_daily_samples` and HealthKit only — there is no Strava equivalent, and
`source` is hardcoded `'apple_health'` for that reason.

## Request

```ts
{ samples: Array<{
    sampleDate:   string                    // 'YYYY-MM-DD'; anything else is DROPPED, not rejected
    rhrBpm?:      number | null
    hrvMs?:       number | null
    sleepHours?:  number | null
    sleepStages?: { deep: number; rem: number; light: number; awake: number } | null   // DS-05
    vo2Max?:      number | null
  }> }
```

**The client sends the last 14 days on every app open**, so the endpoint is called far more often
than it has new data for.

## Responses

| Status | When |
|---|---|
| `200 {status:'ok', count:N}` | upserted `N` rows — **also the answer for an empty batch and for a batch whose every date was malformed**, with `count: 0` |
| `401` | no session (`getUserFromRequest`) |
| `403` | `isFeatureAllowed('activity_intelligence', tier)` is false. **Readiness and the VO2 cross-check are paid.** Stricter than `/api/health/ingest`, which stores a free runner's runs, so samples stop when a trial ends while runs keep arriving (HK-RECOVERY-ABSENT-01) |
| `400` | body is not JSON |
| `422` | `samples` is not an array |
| `500` | the upsert returned an error (logged, message not surfaced) |

## Behaviour worth knowing before changing it

- **Idempotent by construction:** `upsert(..., { onConflict: 'user_id,sample_date' })`. Re-sending
  the same 14 days overwrites them, which is what makes the client's blunt resend safe.
- 🔴 **A malformed `sampleDate` is silently DROPPED, not reported.** The filter is
  `/^\d{4}-\d{2}-\d{2}$/` and the response still says `ok` with a count that excludes it, so a
  client sending `2026-12-3` or an ISO timestamp would see success and persist nothing.
  **The count is the only signal**, and nothing compares it to `samples.length`.
- **Every field is nullable and `?? null` is explicit**, so a sample carrying only `rhrBpm` clears
  nothing else for that date — it writes nulls over the other columns on conflict. ⚠️ That is upsert
  semantics, not a merge: a partial resend can erase a value an earlier fuller sync wrote.
- **Tier is resolved per request** via `getUserTier(user.id)`, which issues its own reads; the gate
  is the route's, per ADR-003.
- **Service-role client, memoised** in a module-scope `_supabase`, so RLS is bypassed and the
  `user_id` on every row comes from the session rather than the payload.

## Not covered here

The sample→coaching path (what reads `health_daily_samples`), DS-05's stage semantics, and whether a
partial resend erasing a column has ever happened in production. ⚠️ **The last one is unmeasured**
and is the question this contract would ask first if it were a review rather than a record.
