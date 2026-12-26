# `POST /api/health/same-run` — is this hand log the recorded run?

**Route:** `app/api/health/same-run/route.ts` · FREE · `REST-DAY-RUN-UNSEEN-01` (Design Board 2026-12-26)

The runner's answer to *"Same run?"* on Today, for a hand-logged extra run beside a recorded one.

## Request

```ts
{ manualUuid: string, appleHealthUuid: string, same: boolean }
```

## Responses

| Status | When |
|---|---|
| `200 {status:'ok'}` | stored; sending it again, or the other answer, also succeeds |
| `401` | no session |
| `404` | either run is not this runner's, or `manualUuid` is not an off-plan log |
| `422` | a field is missing or the wrong type |
| `500` | a read or the write failed |

## Behaviour

- **Nothing is deleted.** The answer is a suffix on the hand log's own `manual_uuid` (`lib/coaching/offPlanLog.ts`): `~same~{uuid}` or
  `~two~{uuid}`, naming the recorded run. Removing it undoes the answer. The log is found by the key it was minted with, so a screen
  holding an older key still works.
- `dedupeRuns` never counts a `~same~` log, so every volume, load and fitness reader follows. A `~two~` log counts, and is not asked about that run
  again. A log ingest has since turned into a recorded run is always counted.
- A log put on a past day is never merged with a recorded run on its time, and ingest never turns an off-plan log into one.
- Written through `recordSameRunAnswer` (`lib/supabase/healthkitConsolidate.ts`), a patch (INV-DATA-008).

Checks: `lib/ui/extraRuns.test.ts`.
