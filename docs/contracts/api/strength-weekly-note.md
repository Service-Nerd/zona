# API Contract — /api/strength/weekly-note

**Item:** `STRENGTH-NOTE-01` (STRENGTH-ENGINE-01, ADR-024 §6b). **Route:** `app/api/strength/weekly-note/route.ts`.
**Auth:** Bearer token, then `strengthGate` (404 without release access), then `guardAiRequest` (surface
`strength-weekly-note`, default AI rate limit). **Model:** Haiku via `callAnthropic` (logged as `ai_call`).

**Prompt source:** `lib/ai/prompts/strengthWeeklyNote.ts` — the AI layer, which lives in `lib/ai/` and not in the engine (`docs/contracts/engine.md` § *What this contract does NOT cover*; moved by `ADR027-B7-PROMPTS-OUT`, 2026-12-01).

## POST

```json
{ "week_n": 4 }
```

**200** `{ "note": string | null, "cached"?: true }`.
- Cache first: `strength_plans.weekly_notes[weekNoteKey(week)]`, where the key is `"<week_n>:<hash of the
  week's sessions>"`, so a re-placed week misses and is regenerated.
- On a miss: one Haiku call; the reply passes `parseStrengthNote` (no outcome or injury claim, no prescription,
  no em dash, ≤2 sentences, ≤260 chars) or it is dropped. A kept note is stored; keys for weeks no longer in the
  plan are pruned on the same write.
- ⚠️ **Silent on failure (ADR-006):** a failed call, a refused reply, an unknown week or no plan all answer
  `{ "note": null }` with 200, and nothing is stored. The screen renders nothing.

**422** a non-integer `week_n`. **401 / 404** the gate.

**Strength session title (STRENGTH-SESSION-TITLE-01, 2026-10-19).** Any strength session's name comes from `strengthSessionTitle(session)` (`lib/strength-bridge/display.ts`), read from what it holds (*Lower body*, *Upper body and light legs*, else the kind title), never `STRENGTH_KIND_TITLE[kind]`. Gate: `lib/strength-bridge/sessionTitle.test.ts`.

## Execution ceiling

`export const maxDuration = 300` — this route can reach the model, so it states its own ceiling
rather than inheriting a platform default that has changed twice. The reasoning, the measured
durations and the client-side `AbortSignal` timeout are owned by
**`docs/contracts/api/ai-route-duration.md`** and are referenced, never restated here: fourteen
copies of one number is how the number drifts (`OPS-FN-DURATION-01`, 2026-11-08).
