# GET/POST `/api/ops/strava-webhook-health`

`STRAVA-WEBHOOK-OBS-01`. Daily check that the Strava webhook subscription exists, points at the
right callback, and is actually delivering. The subscription lives at Strava, not in the repo, so
nothing else can see it break (the www-canonical move once made the apex callback redirect, and
Strava drops a subscription whose callback keeps failing).

Called by `.github/workflows/ops-cron-strava-webhook-health.yml`. `GET` is `POST`.

## Auth

`CRON_SECRET` via `Authorization: Bearer` **or** `x-cron-secret`, compared with `secretMatches`.
403 before anything is read.

## Response

```
200 { healthy, subscription, silence, connected_athletes, expected_callback }
500 { error: "STRAVA_CLIENT_SECRET not set — cannot observe the subscription" }
502 { error: "Strava API unreachable: <message>" }
```

- `subscription`: `judgeSubscriptions` / `judgeApiFailure` from `lib/ops/stravaWebhookHealth.ts`.
  `{ ok: true, … }`, or `{ ok: false, reason: 'missing' | 'wrong_callback' | 'app_inactive', detail, … }`
  (`actual` on `wrong_callback`, `status` on `app_inactive`).
- `silence`: `isSilenceSuspicious`: `{ suspicious, hoursSince, reason }`. Silence counts only when
  athletes are connected and no `strava_webhook_received` event has arrived within
  `WEBHOOK_SILENCE_HOURS`.
- `healthy` is `subscription.ok && !silence.suspicious`.

## Side effects

Writes at most one of each per 20 hours (deduplicated against `ops_events`):

- `strava_subscription_missing` `{ reason, detail, expected_callback, actual_callback?, http_status?, remedy }`.
  `remedy` is the register command, or for `app_inactive`: *"Reactivate the Strava application in
  the Strava developer settings. This cannot be fixed from the repo."*
- `strava_webhook_silent` `{ reason, hours_since_last_delivery, connected_athletes, threshold_hours }`,
  only while the subscription itself is healthy.

Reads `user_settings.strava_athlete_id` (count) and `ops_events`. Writes no runner data.

> 2026-12-07 `BRAND-EMDASH-LIB-01`: contract written when `app/api` joined the em-dash check and
> the `app_inactive` remedy was repunctuated. The 500 body above is a developer message and keeps
> its wording.
