# API Contract — /api/discipline-ledger

**Method:** GET
**Auth:** Supabase session cookie (`getUserFromRequest`). Returns 401 otherwise.
**Tier:** All tiers. Tier is resolved server-side via `getUserTier()` and embedded in the response.

## Request

No body. No query params.

## Response — 200

```json
{
  "weeksWithinLines":  4,
  "currentWeekStatus": "pending",
  "advancedThisWeek":  true,
  "tier":              "free"
}
```

| Field | Type | Meaning |
|---|---|---|
| `weeksWithinLines` | integer ≥ 0 | Consecutive past weeks meeting the tier's criteria, ending at the most recent fully-judged week (excludes the in-flight week). |
| `currentWeekStatus` | `'on_track' \| 'broken' \| 'pending'` | Status of the in-flight week. `broken` only when an immediate-break signal has already landed (Heavy/Wrecked fatigue tag, or a skipped quality session). `pending` otherwise. `on_track` reserved for future use. |
| `advancedThisWeek` | boolean | True when the most recent past week pushed the count up by one and is adjacent to the current calendar week. Drives DOCTRINE-01's conditional brand-statement surface on SessionCompleteCard. |
| `tier` | `'free' \| 'trial' \| 'paid'` | Active tier — embedded so the client doesn't need a separate lookup. |

## Error responses

| Status | Condition |
|---|---|
| 401 | No authenticated user |

## Behaviour

Lazy compute on every request — no cron, no cached table. Pure function `lib/coaching/disciplineLedger.ts → computeLedger` does the work; the route is just plumbing.

**Free criteria** (per ISO week):
- ≥ 75% of planned non-rest sessions in that week have `session_completions.status='complete'`.
- No `fatigue_tag IN ('Heavy','Wrecked')` across the week's completions.
- No skipped session whose plan slot is in the quality family (`quality / tempo / intervals / hard`).

**Paid criteria** (in addition to free):
- Median `run_analysis.hr_in_zone_pct` across that week's analysed runs ≥ 75. Weeks with no analyses pass silently — the engine doesn't penalise infrastructure failures.

**Current-week evaluation** uses only the immediate-break criteria (fatigue tag, skipped quality). Completion ratio + paid zone discipline lock in once the week ends.

## Notes

- Counter, not a streak. Resets to 0 silently on a broken week. No notifications, no push, no toast — the number returning to 0 is the only feedback.
- Reads `plans`, `session_completions`, and (paid/trial only) `run_analysis`. No writes. RLS bypassed via service-role client.
- No cron — fire-on-view from `useDisciplineLedger()`, which is `lib/ui/useDisciplineLedger.ts`. ⚠️ **It sat under
  `lib/coaching/` until `ADR027-B7-PURITY-PAID` (2026-12-01)** — a React hook inside the engine directory, and the
  one entry in `enginePurityBaseline.json` that broke the `react` rule rather than the `@supabase/` one. A hook
  cannot run in a service. 🔑 **The old path is named as a DIRECTORY here, not a file, on purpose:**
  `backlog:verify` § 1b fails a contract that cites a file existing nowhere, and it caught this very line — which
  is the arm working exactly as intended, since it cannot tell a history note from a live citation and must not
  try.

## Consumers (LEDGER-REACH-01, 2026-09-29)

| Surface | Fetches? | Tier reach |
|---|---|---|
| **Me index** — `<LedgerCard surface="me" />` | **yes**, via the hook (no prop passed) | **all tiers** |
| **Coach** — `<LedgerCard ledger={…} surface="coach" />` | no — CoachScreen prefetches and passes the snapshot; the hook is skipped | paid/trial only |
| `SessionPopupInner` reflect view | yes | reads `advancedThisWeek` for DOCTRINE-01 |
| `PostRunScreen` | yes | same |

🔴 **THE ME SURFACE IS THE TIER-CRITICAL ONE.** `computeLedger` has explicit FREE
criteria that need no HR, and between `353cbbad` (2026-05-23) and `LEDGER-REACH-01` the
only render site was inside the **paid** Coach screen. The route served free users a value
nothing rendered for them. Guarded by `components/shared/ledgerReach.test.ts`, whose
decisive arm asserts the Me render site is **ungated**, not merely present — the first
version asserted "present" and falsification showed re-adding `hasPaidAccess` kept it green.

⚠️ **`ledger_view` carries `surface: 'me' | 'coach'`**, required with no default, and is
fired from **one place** (inside `LedgerCard`). Two render sites firing one undifferentiated
event would have destroyed the only signal `OPS-ARTIFACT-PLACEMENT-01` is waiting on.
- Constants: `LEDGER_FREE_MIN_COMPLETION_PCT = 0.75`, `LEDGER_PAID_MIN_ZONE_DISCIPLINE_PCT = 75`. Exported from `lib/coaching/disciplineLedger.ts` — tune-by-edit, validated by `disciplineLedger.test.ts`.

## Data scoping — PLAN-WEEK-COLLISION-01 (2026-09-18)

Every read this route makes against a **week-keyed** table
(`session_completions`, `run_analysis`, `session_overrides`,
`session_metric_overrides`, `session_reflections`) filters
`superseded_at IS NULL`, so it sees the LIVE plan only.

`week_n` is a within-plan coordinate: a new race plan restarts `week.n` at 1 and
would otherwise resolve against the previous plan's rows. No request or response
shape changes — this is a scoping guarantee, and the route's output for a runner
on their first plan is byte-identical to before.

⚠️ Reads that resolve a **RUN** rather than a week (`apple_health_uuid`,
`strava_activity_id`) are deliberately NOT filtered: `run_analysis` is
`UNIQUE (user_id, apple_health_uuid)`, so hiding a superseded row would make the
caller believe none exists and the follow-up insert would violate the constraint.

Enforced by `lib/plan/supersedeCoverage.test.ts`.


## Plan read — PLANS-SINGLE-NOT-MAYBE-01 (2026-10-16)

The `plans` row is read through `readPlanJson` (`lib/planRead.ts`), the one owner of that query. It uses
`.maybeSingle()`, so a runner with **no plan is `null` with no error**, not the PostgREST 406 that made up 89
of 94 Supabase warnings in a day. It already used `.maybeSingle()`; it now goes through the shared read, with **no change in behaviour**.
