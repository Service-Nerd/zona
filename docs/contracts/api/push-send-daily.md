# API Contract — /api/push/send-daily

**Method:** POST
**Auth:** `Authorization: Bearer <CRON_SECRET>` (the header Vercel cron sends) **or** `x-cron-secret`. Either must match `CRON_SECRET`. Returns 403 otherwise.
**Trigger:** Hourly at `:30` UTC via the `push-cron-daily` GitHub Action (Vercel Hobby caps crons at daily, so scheduling lives in Actions). The route sends to each eligible subscriber on the **first cron run that falls in their local morning window (06:00–11:00)**; the `daily_push_last_sent_on` idempotency stamp collapses the window to exactly one send per local day. This replaced an exact `hour === 6` match, which a delayed or dropped GitHub-cron run (drift is common) could miss entirely — losing the whole day's push. On a healthy cron the 06:30 run still wins.

**Query param `?test=1`** — admin-only delivery test. Bypasses the time-of-day, idempotency and already-engaged gates so a push fires immediately, and restricts the run to `is_admin` accounts (never reaches a real user). Does **not** stamp `daily_push_last_sent_on` and does **not** write to the inbox, so it can't interfere with the genuine morning push. On a day with no planned session it sends a generic "Test push" payload so the test always fires. Triggered via the `push-cron-daily` Action's manual run (`test` input = true); still `CRON_SECRET`-gated.

## Request body

Empty body accepted (cron invocation).

## Response — 200

```json
{ "sent": 3, "skipped": 47, "skipReasons": { "outside_window": 40, "already_sent": 5, "free_tier": 2 }, "errors": [] }
```

| Field | Meaning |
|---|---|
| `sent` | Number of users for whom at least one device delivery succeeded. |
| `skipped` | Users not pushed this run. |
| `skipReasons` | Per-reason tally of the `skipped` count, for diagnosis. Keys: `no_settings`, `push_disabled`, `test_non_admin`, `bad_timezone`, `outside_window`, `already_sent`, `recently_engaged`, `free_tier`, `no_plan`, `no_current_week`, `no_session`. |
| `errors` | Up to 5 per-user failure strings. Per-user errors are caught and do not abort the batch. |

## Error responses

| Status | Condition |
|--------|-----------|
| 403 | Missing or invalid cron secret |
| 500 | Subscription read from Supabase failed |

## Behaviour

For each `push_subscriptions` row (grouped by `user_id` so multi-device users are evaluated once):

1. Load `user_settings.{timezone, daily_push_enabled, daily_push_last_sent_on, last_today_open_at, is_admin}`. Skip if missing or `daily_push_enabled = false`.
2. Compute the user's local hour from `timezone` via `Intl.DateTimeFormat`. Skip if local hour is outside the morning window `[6, 11)`.
3. Skip if `daily_push_last_sent_on` already equals today's local date — this is what makes the widened window safe (only the first in-window run sends).
4. Skip if `last_today_open_at` is within the last 30 minutes (runner is already in the app).
5. Resolve tier via `getUserTier()`. Skip free tier.
6. Load plan + session overrides. Skip if no plan or no current week.
7. Resolve today's effective session via `getSessionsForDate` / `resolveEffectiveDay` (a list per day since ADR-025; the next-key-session scan walks every session in a day). **On a double day the body is `doubleAdvice()`** (*"Two easy runs today. Leave at least 6h between them, and eat in between."*), not the single-session line; the title still reads from the first session. Gate: `lib/plan/doubleConsumers.test.ts`. **Every planned session type pushes, rest included** (product decision 2026-05-27). Skip only if the day has no session at all.

   > ⚠️ **Collision semantics changed 2026-09-19 (EFFSESS-COLLISION-01), and this route is a consumer.**
   > `resolveEffectiveSessions` used to OVERWRITE the occupant when a one-sided move landed on an occupied day, so a
   > session could vanish from the week entirely and this route would push nothing for it. It now displaces the
   > occupant to the day the mover vacated, and refuses the move if that day is also taken. **Consequence for this
   > route: a displaced session is now pushed on its NEW day**, and a day that previously went silent after a
   > collision now sends. This route never ran the UI's guard, which is why the fix is in the resolver.
8. Build the payload via `lib/ui/voiceLines.ts → buildDailyPushTitle / buildDailyPushBody`:
   - `title` — e.g. `"Today: easy 45m."` Prefix comes from `BRAND.push.dailyTraining`.
   - `body` — voice line for the session (`getSessionVoiceLine`, which takes the whole session: a long run is `type: 'easy'` with a role, LR-VOICE-LINE-01).
   - `tag` — `daily-push-<YYYY-MM-DD>` so platforms collapse duplicates.
   - `data.url` — `/dashboard?screen=today`.
9. Dispatch to every device for this user: APNs for `platform='ios'`, Web Push otherwise.
10. On any successful device delivery, stamp `daily_push_last_sent_on = <local date>`.

## Notes

- **Strava-independent.** No run data is read on this path — source is the plan + session catalogue + voice lines.
- **Voice lines** live in `lib/ui/voiceLines.ts` (extracted from `DashboardClient.tsx` as part of HOOK-01).
- **Timezone capture** is automatic — `DashboardClient` writes `user_settings.timezone` from `Intl.DateTimeFormat().resolvedOptions().timeZone` on first load when the stored value is still the default `'UTC'`.
- **Heartbeat suppression** depends on `POST /api/me/today-heartbeat`, which `DashboardClient` calls when the Today screen mounts.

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
of 94 Supabase warnings in a day. **A database error is now logged and the route carries on as it does with no plan**, because the plan is optional here. It used to be silent.

## Key session — QUALITY-TYPE-NO-OWNER-01 (2026-10-24)

The morning push's "key session" comes from `keySessionLabel` (`lib/ui/voiceLines.ts`), which asks `isHardDay`
(`lib/plan/sessionRole.ts`). **The long run now counts**: it is typed `easy` with `role: 'long_run'`, so the old local
set's `'long'` never found it. Measured 2026-10-24: 348 future days across 28 of 36 live plans now name it. Request and
response shapes are unchanged.

⚠️ **2026-11-13 (BRAND-COACHNAME-HARDCODED-01)** — the coach's name is read from `BRAND.coachName` rather than typed. **No interface change**: same props, same payload, same copy; `BRAND.coachName` is `'Kit'`. Recorded because the file changed and a contract that silently lags its file is the thing this register exists to prevent.

> 2026-12-07 `BRAND-EMDASH-LIB-01`: the admin `?test=1` body is repunctuated, *"{coach} can reach you. Notifications are working."* Shape unchanged.
