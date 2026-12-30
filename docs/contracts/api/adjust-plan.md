# API Contract — /api/adjust-plan

**Method:** POST  
**Auth:** Bearer token (paid/trial).  
**Gate:** `dynamic_reshape_r20` — returns 403 for free tier.

## Request body

All fields optional. Signals determine which trigger fires.

```json
{
  "manual": true,
  "rpe": 8,
  "sessionType": "easy",
  "skipReason": "Life got busy",
  "sessionDay": "week_3_tue",
  "fromDay": "tue",
  "toDay": "thu"
}
```

| Field | Trigger | Notes |
|-------|---------|-------|
| `manual: true` | Manual reshape (T-manual) | Forces confirmation regardless of risk level |
| `rpe` + `sessionType` | T5 — RPE disconnect | `rpe ≥ 8` on `easy`/`long` fires coach note |
| `skipReason` + `sessionType` + `sessionDay` | T2 — Skip with reason | Reasons: `"Too tired"` / `"Life got busy"` / `"Bad weather"` / `"Injury / illness"` |
| `fromDay` + `toDay` | T1 — Session reorder | Day keys: `mon`–`sun` |
| _(empty body)_ | Auto triggers (T3-T4) | Runs full trigger stack; respects `dynamic_adjustments_enabled` opt-out |

`skipReason` and `fromDay/toDay` signals bypass the `dynamic_adjustments_enabled` opt-out (user-initiated).

## Response — 200 (adjustment found)

```json
{
  "adjustment": { "id": "uuid", "status": "pending", "trigger_type": "skip_with_reason", "summary": "...", "sessions_before": [...], "sessions_after": [...] },
  "requires_confirmation": true
}
```

## Response — 200 (DEDUPLICATED: this adjustment is already in the ledger)

```json
{ "adjustment": { "id": "uuid", "status": "auto_applied", ... }, "requires_confirmation": false, "deduplicated": true }
```

🔴 **`deduplicated` exists because the guard that was meant to prevent this could not see it**
(`ADJUST-LEDGER-DUPLICATE-01`, 2026-11-10). The route already returned an existing **pending**
adjustment rather than creating a duplicate — and **an auto-applied adjustment never passes
through `pending`**, so the only status that guard protected was the one that already blocks
itself, while every status that actually duplicated in production (`auto_applied`, `reverted`)
was unguarded.

The match is on **`trigger_type` + `trigger_detail`** among the week's live rows
(`lib/supabase/adjustmentLedger.ts → duplicateOf`; it was `lib/coaching/` until 2026-12-04,
`ADR027-B7-LEDGER-OUT`), and the payload is the measured
discriminator rather than a design preference: of the five sub-ten-second pairs in production,
**four are distinct moves** (week 21 `wed → thu` then `tue → wed` two seconds later — a runner
shuffling two sessions in one interaction) and **one is a true duplicate** (week 6 `zone_drift`,
identical payload). ⚠️ **A unique index on `(user_id, week_n, trigger_type)` would have forbidden
all four of those real moves.**

⚠️ **`requires_confirmation` mirrors the EXISTING row's status, not the new detection's**
(`existing?.status === 'pending'`) — a deduplicated response describes a row already in the
ledger, so an `auto_applied` or `reverted` row answers `false` and a `pending` one `true`. Clients
may ignore `deduplicated` safely: it is additive, and reports why no new row was written.

## Response — 200 (no adjustment needed)

```json
{ "adjustment": null, "message": "No adjustment needed" }
```

## Response — 200 (REFUSED: the reshape would break the plan's rules)

```json
{ "adjustment": null, "refused": "plan_invalid", "message": "No adjustment needed" }
```

🔴 **`refused` exists because these two responses used to be IDENTICAL** (PLAN-CHECK-REFUSED-01,
2026-11-03). `ReshapeScreen` reads `adjustment: null` as `status: 'clean'`, which renders a
green tick over **"Plan looks good."** and *"No adjustment signals in your recent sessions.
Keep going."*, and `onChecked(false)` stamped "Last checked …" as a check that ran. So a
refusal was shown to the runner as reassurance.

**Measured at the time:** the validator returned *every* error-severity violation in the plan,
so one historical defect anywhere refused every adjustment — **18 of 39 live plans (46%)** —
20 / 51% when first measured, before the 2 plans §40b Am.4 had frozen were remediated on
2026-11-03. Those runners were told their plan looks good by a check that declined to run.
⚠️ Only 4 `reshape_invalid` events exist in all of production history, so it is a landmine
rather than a daily outage.

- **`adjustment: null` is retained deliberately.** `refused` is additive, so no existing caller
  changes behaviour; the only consumer that reads it is `ReshapeScreen`.
- **The client must branch on `refused` BEFORE `adjustment`**, and must **not** call
  `onChecked` — the check did not run, so nothing may claim it did. Pinned by
  `lib/plan/planCheckRefused.test.ts`.
- The `reshape_invalid` ops event is unchanged. It was already correct, and it is what the
  daily digest used to find this.

### ✅ `refused` now means the RESHAPE broke something, not the plan (§134, 2026-11-03)

Two changes shipped the same day, in this order, and the order matters.

1. **`RESHAPE-VALIDATOR-KIND-01`** — the route validates through `validateStoredPlan`, which
   dispatches on `meta.plan_kind`. It called `validateReshapedPlan` directly, so the 3
   base-build plans in production were asked whether they had annotated their prep time: 59 /
   21 / 41 errors against the dispatching owner's **0**. Clean plans 21 → 24.
2. **`RESHAPE-SCOPE-TO-CHANGE-01` / §134** — the route refuses only on violations the reshape
   **INTRODUCED**: `classifyReshapeViolations(before, after)`, identified by
   `code | week | severity | actual | expected | message` as a **multiset**, `day` excluded.
   Of the 15 plans still carrying violations, a simulated reorder on every one introduces a
   blocking violation on **1**.

**So `refused: 'plan_invalid'` is now a much narrower and more accurate claim.** The response
shape is unchanged and `ReshapeScreen` needs no change.

- **A new ops kind, `reshape_preexisting_tolerated`**, is recorded whenever a reshape proceeds
  over violations the plan already carried — codes and weeks, not a counter. It is the
  Coaching Board's binding condition (🩹 Willy) and is kept **separate** from
  `reshape_invalid` so the refusal rate stays readable. Recorded **before** the refusal
  check, which returns early.
  A violation the gate could not evaluate carries `unverified: true` in that payload
  (VERIFIER-DETAIL-CARRIES-VALUE-01), so the debt list does not read a crash as a breach.
  An unverified violation is fingerprinted like any other, by its exact message: the same
  crash is tolerated, and a crash whose text changed refuses (never an unchecked save).
- **`actual` and `expected` are in the identity deliberately**, so a pre-existing breach whose
  number worsens still refuses. Gate violations carry the number in `message` instead (`actual`/`expected` are
  empty), and the split reads the gate alone (VERIFIER-DETAIL-CARRIES-VALUE-01, 2026-12-06).
- **§18 holds:** a session moved onto a blocked day still refuses in 29 of 29 plans where
  `INV-PLAN-NO-SESSIONS-ON-BLOCKED-DAYS` fires, because the day is in `actual`.

🔻 **Still open:** the tolerated breaches themselves are debt and nothing repairs them —
`STORED-PLAN-DEBT-REPAIR-01`. Tolerating a breach is not fixing it.

## Response — 200 (opt-out)

```json
{ "skipped": true, "reason": "user_disabled" }
```

## Error responses

| Status | Condition |
|--------|-----------|
| 401 | No valid session |
| 403 | Free tier |
| 404 | No plan found |
| 500 | DB insert failed |

## Notes

- Returns existing pending adjustment if one already exists (deduplication).
- Auto-applied (low-risk) adjustments update the plan immediately and return `status: "auto_applied"`.
- An auto-applied, non-manual adjustment writes the inbox row `BRAND.push.planAdjusted` ("Plan's been shifted.") **only when a session changed** (`changesSessions`) (WATCHED-SIGNALS-DISCLOSURE-01, 2026-11-21). ⚠️ A no-op proposal (`shadow_load`, `fitness_signal`) is still written `auto_applied`, re-saves the plan, sets `found_change`, counts toward the cap and lists under "Changed this week". How observations are stored is `TRIGGERS-ON-RUN-ARRIVAL-01`'s to design: `fitness_signal`'s benchmark CTA reads the row, so not writing it is not the fix.
- Hard caps: max 2 adjustments/week, 3-week taper protection (bypassed for T1/T2).
- AI explanation via claude-haiku (max 150 tokens). Silent fallback to rule-based summary.
- Trigger priority: T1 skip → T1 reorder → guard check → T4 fatigue → T3 acute/chronic → zone drift → shadow load → EF decline → T5 RPE.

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

## Weekly load — LOG-OFFPLAN-01 (Coaching Board 2026-09-27)

The week's load figure no longer comes from a hand-rolled sum over
`run_analysis`. `fetchWeeklyLoad()` is the **single owner**, and it reads the
**activity log** (`strava_activities`), which holds every ingested run whether or
not it matched a prescribed session.

⚠️ **It lives in `lib/supabase/fetchWeeklyLoad.ts`, not in `lib/coaching/`**
(`ENGINE-DB-REACH-WEEKLYLOAD-OUT`, 2026-12-04). The fetch is I/O and the caller's,
which this contract already said one section down; the nine pure exports it feeds
(`dedupeRuns`, `isRun`, `bucketLoadByPlanWeek`, `priorWeeks`, `isInsidePlanWeek`,
…) stay in `lib/coaching/weeklyActualLoad.ts`, because `adjustmentEngine`
consumes them. **The split line came from the consumer counts — four for the
fetch, twelve for the pure half — not from the filename.**

It returns two figures per plan week, and **which trigger reads which is the
board's ruling, not an implementation detail**:

| Figure | Read by | Why |
|---|---|---|
| `linkedKm` | **acute:chronic ratio**, `priorWeeksKm` | `acute_chronic_high` fires at `LOAD_RATIO.watch` after one week and calls `buildReduceVolumeAdjustment`, which trims easy and long sessions ~15%. Whether it asks first is ADR-012's magnitude rule; the builder's `requiresConfirmation` is never read (WATCHED-SIGNALS-DISCLOSURE-01). **Clause 2:** a runner's own extra easy run must not shrink next week without them asking |
| `linkedKm + offPlanKm` | **shadow load**, `total_km_actual` | **Clause 1:** actual load is a measurement of what happened, and excluding real running makes it wrong. `buildShadowLoadAdjustment` copies `sessionsBefore` into `sessionsAfter` unchanged and reports *"Flagged — no auto-change applied"* — it was already clause 2's shape |

**Measured on production 2026-09-27:** of runs that happened while a plan
existed, **21 of 78 (26.9%) were off-plan, carrying 173 km of 848 (20.4%)**.
Those runs are shorter and *more* zone-disciplined than prescribed ones
(median 7.5 vs 8.0 km; 68.8% vs 60.0% in Z2), so this is ordinary aerobic
volume, not hidden hard training.

⚠️ **That 26.9% counts runs after the plan ROW was created; the owner is stricter** — `isInsidePlanWeek` keeps only runs inside an actual plan WEEK, so it is an upper bound. On production today the shipped path sees **3 plan-weeks with any logged run and produces zero new `shadow_load` flags**, because 15 of 25 live plans have not reached their first week.

⚠️ **Two corrections folded into the owner, because the raw sum is wrong
without them.** Runs that **predate the plan** are dropped (HealthKit history
backfill — 79% of the naive figure), and rows describing the **same physical
run ingested twice** are collapsed (63 km, 4.2% of the log).

⚠️ **No request or response shape changes.** For a runner who logs only what was
prescribed, `offPlanKm` is 0 and the route's output is byte-identical to before.

⚠️ **Clause 3 is NOT implemented.** Including off-plan volume in §2's injury cap
was ruled CORRECT and is blocked on sample size. The cap still reads `linkedKm`.

Enforced by `lib/coaching/offPlanLoad.test.ts` and
`lib/coaching/weeklyActualLoad.test.ts`.

## The Anthropic call — OPS-AI-OWNER-01 (2026-09-20)

This route no longer calls Anthropic directly. It goes through
**`lib/ai/callAnthropic.ts`**, the single owner, as surface **`adjust-plan`**.

- **Behaviour is unchanged.** Same URL, same headers, same body, same silent
  fallback (ADR-006 — the deterministic path always succeeds, AI is enrichment).
- **Every call is now recorded**: `ai_call` with real token counts and an
  estimated cost, or `ai_call_failed` with the reason, status and a truncated
  body. Read them at `GET /api/ops/ai-spend`.
- **A 2xx whose body is not JSON is now a failure**, not an empty answer. This
  route previously could not tell those apart.
- `noRawAnthropicCalls.test.ts` fails the build if this file names
  `api.anthropic.com` again. Full contract: `docs/contracts/api/ops-ai-spend.md`.

## Display units — PROMPT-UNITS-ADJUST-01 (2026-10-06)

This route now **reads `getUserDisplayPrefs(supabase, user.id)`** and threads `units`
into `buildAdjustmentExplanationPrompt`. It did not before, and the consequence was
user-facing: **a miles runner received a km-voiced explanation of their own plan
change**, and the structural diff fed to the model was in kilometres too, because
every `summariseDiff` line runs through `labelSession`, which formats a distance.

ADR-015 Amendment governs this: **the AI layer is a display surface.** A number handed
to the model becomes user-facing the moment the model repeats it.

- `buildAdjustmentExplanationPrompt(adjustment, units, athleteContext?, previousAdjustment?)`
  — `units` is **required and second**. Required because a default is exactly what let
  this defect exist; second because TypeScript will not take a required parameter after
  an optional one.
- `summariseDiff(diff, { units })` carries it to all seven `labelSession` call sites.
- **Two halves, and a test must cover both.** `units` reaches the prompt by two
  independent paths — the `buildVoiceHeader` instruction line (*"The runner measures
  distance in MILES"*) and the diff lines. A test asserting only the diff stays green
  when the header is hardcoded back; `adjustmentUnits.test.ts` asserts both, and that
  arm exists because the falsification did not go red without it.
- No request or response shape changes. An unset preference resolves to `'km'` inside
  `getUserDisplayPrefs`, as every other surface already does.

## The week handed to the engine — seven real slots (ADJUST-ENGINE-DEAD-01, 2026-10-08)

`currentWeekSessions` MUST be **exactly seven non-null `Session` objects, mon=0 … sun=6**,
produced by `lib/plan/weekSessions.ts → orderedWeekSessions(week)`. Nothing else is a valid
input. ⚠️ **Since `ADJUST-ENGINE-ENTRY-01` the ROUTE does not build it at all** — it is
assembled inside `lib/coaching/adjustmentEngine.ts → buildAdjustmentSignals`, and the
route hands over rows.

🔴 **This is contracted because getting it wrong took the whole engine down for 104 days.**
`Week.sessions` is `Partial<Record<Day, Session>>` and the generator omits a rest day's key,
so **no real plan carries seven days** (measured across all 31 live plans:
`1×1 · 2×2 · 3×13 · 4×10 · 5×2 · 6×3`). The route previously passed
`DAY_ORDER.map(d => week.sessions[d] ?? null)` and `checkAdjustmentTriggers` throws on a
null slot, so **31 of 31 plans threw on every check** from 2026-06-26 to 2026-10-08.

⚠️ **The throw is correct and must not be relaxed.** `{...null}` is `{}` in JavaScript, so a
null slot would pass through all eleven positional `sessions.map(s => ({...s}))` consumers
in the engine as a typeless object and corrupt a reshape with **no error**. The assertion is
the only thing standing between a sparse week and a silently wrong plan.

**An absent day becomes an explicit `{type:'rest', label:'Rest', detail:null}`.** §64 as
amended by GEN-FIX-09 declares the explicit entry and the absent day to be equally valid
representations of a rest day, so this conversion is lossless and sanctioned rather than a
workaround.

⚠️ **Failure mode to know when reading logs:** the route 500s **before**
`recordAdjustmentCheck`, so a throw here leaves `last_adjustment_check_at` untouched and the
Me screen's "Last checked …" line simply never advances. Every client caller is
`void authedFetch(...)` with no `res.ok`, so the 500 is discarded on the way back too. A
broken engine is indistinguishable from an engine with nothing to suggest.

## Supabase client — ADJUST-PLAN-SAVE-CLIENT-01 (2026-10-13)

**This route authenticates off the Bearer token, so every write must go through a client
that sets `auth.uid()` or deliberately bypasses RLS.** It passes **`createServiceClient`**
into `savePlanForUser`.

It previously passed the cookie client (`createClient()` from `@/lib/supabase/server`).
On native there is no cookie session, so `auth.uid()` is NULL, `plans` RLS refuses the
upsert and `savePlanForUser` throws — **after** the caller has already recorded its work.
Measured 3× on production, all one account, all
`new row violates row-level security policy for table "plans"`.

🔴 **THIS SECTION SAID `createUserScopedClient(req)` UNTIL 2026-10-15, AND IT WAS THE
REVERTED FIRST CUT OF THE FIX.** Written in `bead506a` and falsified by `4c6dfa97`
**the same day**; the doc kept the argument for the version that was abandoned.
**Service, not user-scoped, and the reason is a HELPER rather than a table:** the first
cut reasoned that `plans`, `plan_archive` and `plan_weekly_notes` all carry
`auth.uid() = user_id` policies so RLS could stay live — which checked what
`savePlanForUser` *writes* and not what it *calls*. It invokes `reanchorCharityGrant`,
which UPDATEs `charity_codes`, and a user-scoped client may only SELECT that table: the
write would have no-opped **silently** and charity grants would have stopped re-anchoring
to race day for the 500 Make-A-Wish runners. `rlsCoverage.test.ts` caught it.

⚠️ **AND NO GATE COULD SEE THE DIVERGENCE.** `lib/plan/planRouteClient.test.ts` accepts
**either** `createServiceClient` or `createUserScopedClient` — correctly, since which one
is right differs per route — so it was green against a contract that named the wrong one.
A doc claim is only ever as checked as the thing checking it. Found while writing
`ADJUST-ENGINE-ENTRY-01`; this is the fourth time in this repo that writing or revising a
contract surfaced something the code already knew.

## The engine entry point — ADJUST-ENGINE-ENTRY-01 (2026-10-15)

This route is no longer the orchestrator. The synchronous adjustment path lives behind
**`lib/coaching/adjustmentEngine.ts → runAdjustmentEngine()`**, which returns a
discriminated union and never throws a designed outcome:

```ts
type AdjustmentOutcome =
  | { kind: 'none' }
  | { kind: 'adjustment'; proposed; magnitude; requiresConfirmation;
      status: 'pending' | 'auto_applied'; updatedPlan; reshapeErrors; ruleEngineVersion }
```

**Engine imports: 14 → 5 → ZERO** (601 → 438 lines at the 14 → 5 step). The table below is the
history of that fall: every row is a concern the route KEEPS and the engine no longer holds, and
four of the five have since left `lib/plan/` / `lib/coaching/` altogether. Why each is the
caller's, not an oversight:

| import | why it stays |
|---|---|
| ~~`lib/coaching/adjustmentEngine`~~ → **`@/lib/engine`** | the door itself — and since `ADR027-B7-LEDGER-OUT` (2026-12-04) the route takes it from the **declared API**, not from a file inside the engine. `getCurrentWeekN` comes through the same import (ADR-016 read-model API, an index export since `ADR027-B7-READ-MODEL-API`), which is what emptied the barrel of engine symbols. The four symbols are pinned exhaustively by `engineContract.test.ts` |
| `lib/featureAccess` | the **403** paywall. ⚠️ **Was `lib/plan/canUseFeature` until 2026-12-03; ENGINE-TIER-GATE-PLACEMENT-01 (2026-12-03): tier policy left the engine, so it is `lib/featureAccess.ts`.**  A commercial gate at the auth boundary (ADR-003); a second consumer of a hosted engine would not apply Zonna's price list |
| ~~`lib/coaching/weeklyActualLoad`~~ | `fetchWeeklyLoad` is **I/O**. The fetch is the caller's; `priorWeeks` and the linked/off-plan split moved inside with the triggers that read them. ✅ **And since `ENGINE-DB-REACH-WEEKLYLOAD-OUT` (2026-12-04) it is no longer an ENGINE module either** — the fetch lives in `lib/supabase/fetchWeeklyLoad.ts`, so this row is structural rather than declared, exactly as the two prompt builders' rows below became |
| `lib/ai/prompts/planAdjustment` | the **AI layer** (ADR-006). It takes `units` and assembles runner-facing voice for a model the engine may not call; its failure must be silent, so it cannot be an engine outcome. ✅ **Since `ADR027-B7-PROMPTS-OUT` (2026-12-01) it is no longer an ENGINE module at all** — it lives in `lib/ai/prompts/`, so the engine-module counter stops seeing it and the assignment above is structural rather than declared |
| `lib/ai/prompts/athleteContext` | same, and the same relocation |

✅ **SO `adjust-plan` imports **none**** — **one counting the `@/lib/plan` barrel**, which now
holds `savePlanForUser`, `saveWasRefused` and `readPlanJson` and nothing else. This route reaches the engine
only through `@/lib/engine`, which is ADR-027 B7's stated exit, met for the **second** route
(`ADR027-B7-LEDGER-OUT`, 2026-12-04).

📐 **The ladder: 14 → 5 → 6 → 4 → 3 → 2 → 0.** The 5 → 6 is a module *declared* rather than
absorbed (`ADJUST-LEDGER-DUPLICATE-01`) — the count going UP is it working. 🔑 **Four of the
seven steps moved no code in this route**: the two prompt builders, tier policy, the activity-log
read and the ledger adapter each stopped living inside the engine. **The route did not get cleaner;
the engine did** — it still does every one of those things, from outside, and
`engineContract.test.ts` asserts each one in the **positive** form, so a departure cannot quietly
become an absence.

⚠️ **`getCurrentWeekN` left the barrel in the same brick, and the NECESSITY argument this
paragraph used to make for it was the wrong one.** It resolves `weekN`, which scopes three of this
route's own queries, so it must be known before the engine is called — all true, and it is still
**engine**: ADR-016 read-model API, taken from the index now. The barrel was never the right home
for an engine symbol; it only looked like one because `lib/plan.ts` re-exports the leaf. The
symbol set `engineContract` pins is therefore **persistence only**, which makes any addition a
violation by definition rather than a judgement call.

**What did NOT move, and must not:** auth, `getUserTier`, the paywall, every Supabase
read and write, `recordAdjustmentCheck`, `recordOpsEvent`, the notification sends, and
the Anthropic call.

### `acceptAiSummary` — the one assignment that is not generate-plan's

The engine exports a second function, and the asymmetry it encodes was argued rather than
inherited: the **prompt builders are the caller's**, the **summary validator is the
engine's**. `acceptAiSummary(proposed, text)` asks *"does this prose contradict what I
changed?"*, and the engine is the only thing holding the diff. **The fallback is still the
caller's** — on `ok: false` it keeps the rule-engine summary silently (ADR-006) and logs
`reason` so prompt drift surfaces.

⚠️ **It replaced a hand-assembled pair, and what removed the risk is a TYPE, not a test.**
The route used to call `computeSessionDiff` then `validateSummaryAgainstDiff` by name,
where a *mismatched* pair was expressible and silent. Taking the proposal makes the pair
unmakeable. ⚠️ **Measured: the validator is symmetric in before/after by construction** —
all three of its patterns union both sides and the changed-day set is identical under a
swap — so a swapped composition is **not detectable by any input**. Recorded in
`adjustmentOutcomeHandled.test.ts` so nobody adds a guard for a property that cannot be
guarded.

### The constitutional layer — the check moved, the reaction did not

`validateReshapedPlan` runs **inside** the engine, before anything is persisted, and
error-severity violations come back on the outcome. The route keeps its own dev/test
`throw new Error('reshape produced invalid plan: …')` and its production
`reshape_invalid` ops event **verbatim**, because both are observable and a refactor must
not quietly reword either.

**No request or response shape changes.** `{ adjustment, requires_confirmation }`,
`{ adjustment: null, message }`, `{ skipped: true, reason }`, 401/403/404/500/503 are all
byte-identical.

⚠️ **`verify:parity` cannot see any of this.** It calls `generateRulePlan` and never
`checkAdjustmentTriggers`, `computeReshapeMagnitude` or `runAdjustmentEngine` — zero
occurrences. The evidence is `adjustmentOutcomeHandled.test.ts` plus two gates that
stopped grepping this file and started calling the function: `weekSessions.test.ts` (a
sparse week survives the engine — the 104-day `ADJUST-ENGINE-DEAD-01` outage, as
behaviour) and `planAdjustment.test.ts` (§66 Am.1's two-axis comparability, as data).

## Walked end to end — ROUTE-E2E-ADJUST-01 (2026-10-15)

`lib/api/adjustPlanRoute.test.ts` executes `POST /api/adjust-plan`: **23 arms**, covering
auth → tier → `guardAiRequest` → the opt-out → the plan → the load → the engine →
persist → respond. Before it, nothing had ever run the handler — `tsc` caught a new
`AdjustmentOutcome` kind at the destructure and `adjustmentOutcomeHandled.test.ts` caught
an unhandled branch, but neither executes the route.

**Three mocks, all at IO boundaries:** `@supabase/supabase-js` (one fake `createClient`
serves every caller), `getUserFromRequest`, and `callAnthropic`. `getUserTier` →
`resolveTier`, `isFeatureAllowed`, `guardAiRequest`, `getUserDisplayPrefs`,
`fetchWeeklyLoad`, `runAdjustmentEngine` and everything behind it, the prompt builders,
`acceptAiSummary`, `savePlanForUser` with its real `PlanSchema`, `recordOpsEvent` and
`notifyUser` all run for real.

⚠️ **The fixture plan is generated by the real engine**, not hand-written.
`savePlanForUser` runs `PlanSchema` and **throws in test** on an invalid plan, and the
route runs `validateReshapedPlan` and throws on an error-severity violation — so a
hand-rolled plan fails for fixture reasons and reads as a route defect.

### The gate order, now pinned

**401 → 403 (`dynamic_reshape_r20`) → `guardAiRequest` → opt-out → 404 → 503 → engine.**

🔴 **Arm B4 is the one with no visible symptom.** A free-tier runner with no plan can be
answered **403** or **404**; the order decides which, and the runner is refused either
way. Flipping it tells someone whose problem is that they have not paid that no plan was
found. Same class as `ROUTE-E2E-GENERATE-01`'s 422-before-403 finding on the sibling route.

### What the stamp means, asserted three ways

`last_adjustment_check_at` reports that the **engine ran**, not that it changed something.
So 401 / 403 / `user_disabled` / 404 / 503 deliberately do **not** stamp, `adjustment:
null` stamps with `found_change: false`, and both the pending-dedup return and a real
adjustment stamp `true`.

### Two orderings that protect the records

- **Insert before save.** A failed `plan_adjustments` insert is **500** and the live plan
  is untouched — the inverse order would produce a changed plan with nothing recording it.
- **A refused save takes its row back** (ADJUST-ROW-BEFORE-SAVE-01, 2026-12-30). `plan_save_failed` is recorded first,
  with `refused`, and the error is re-thrown. When the database refused the save (`saveWasRefused`, an error code: neither
  of the two writes in `savePlanForUser` can have landed), the row becomes `status: 'reverted'` with `superseded_at`
  set, which every reader skips: nothing claims the change and the next check can make it. A dropped connection keeps the
  row, because the change may have landed or land later; `ops/reshape-integrity` reports a row with no save after it.
  Taking the row back is tried twice; a second failure records `unsaved_change_not_retired`. Arms I2 to I6.

⚠️ **WHAT THIS DOES NOT PROVE.** No Postgres — the double speaks PostgREST's shapes, not
RLS, constraints, triggers or real `or()` filtering, so `ADJUST-PLAN-SAVE-CLIENT-01` (an
RLS refusal) **could not** have been caught here; `planRouteClient.test.ts` guards that by
reading which client the route passes. `ADJUST-STATUS-WITHOUT-SAVE-01` is in
`confirm-adjustment` / `revert-adjustment`, different routes, still open. The 500 branch is
exercised for an insert failure only. Not the rate limiter (the fake's `rpc` returns `true`
and `checkAiRateLimit` fails OPEN by design). Not the push transport —
`push_subscriptions` is empty, so what is asserted is that the route *calls* `notifyUser`.

📐 **MEASURED: breaking the double's `eq()` is noticed by exactly ONE arm (A1).** The other
22 pass against a database ignoring its own filters. That is why arm A proves the harness
**positively** instead of inferring it from the green arms — the second time this property
has been measured in this repo, after `ROUTE-E2E-GENERATE-01`.


## Plan read — PLANS-SINGLE-NOT-MAYBE-01 (2026-10-16)

The `plans` row is read through `readPlanJson` (`lib/planRead.ts`), the one owner of that query. It uses
`.maybeSingle()`, so a runner with **no plan is `null` with no error**, not the PostgREST 406 that made up 89
of 94 Supabase warnings in a day. **A database error now answers `500 { error: 'Could not load your plan' }`.** It used to be indistinguishable from "no plan" and answered as if the runner had none.

## A change that breaks the plan is never offered — SKIP-MAKEUP-DAY-01 (2026-10-25)

🔴 **Found on the founder's own plan by the daily ops digest.** A Tuesday easy run skipped with
*"Life got busy"*, logged on the Sunday, produced a pending adjustment that **kept Tuesday's run
and added an empty "Make-up easy run" on Wednesday**, which was (a) a day he had said he cannot
train, (b) already past, and (c) no distance, time or pace. `reshape_invalid` fired, and the route
**wrote the pending row anyway**, because in production the check only logged.

**Two changes, one response shape that already existed:**

- **The route.** On error-severity violations in production it records `reshape_invalid` (now with
  `trigger` in `detail`) and returns `{ adjustment: null, message: 'No adjustment needed' }`. **No
  `plan_adjustments` row is written.** Dev/test still throws. This reverses "the reaction did not
  move" above for production only: offering a runner a change we have just measured as breaking
  their plan is not a soft degrade.
- **The make-up (`buildSkipAdjustment`).** The free day must be after the skipped day, **not
  before today** (`earliestDayIdx`, from the week's own date and `req.now`), and **not in
  `generator_input.days_cannot_train`** (`blockedDays`). The make-up **is the skipped session**
  (distance, time, pace, HR, zone) minus its `id`, relabelled. No such day → no make-up.

`session_reorder` is not the same defect: the runner chooses `toDay`.

Tests: `lib/coaching/planAdjustment.test.ts` § SKIP-MAKEUP-DAY-01, six arms, each falsified.

## Execution ceiling

`export const maxDuration = 300` — this route can reach the model, so it states its own ceiling
rather than inheriting a platform default that has changed twice. The reasoning, the measured
durations and the client-side `AbortSignal` timeout are owned by
**`docs/contracts/api/ai-route-duration.md`** and are referenced, never restated here: fourteen
copies of one number is how the number drifts (`OPS-FN-DURATION-01`, 2026-11-08).

## Week coordinate — ADJUST-WEEK-COORD-01 (2026-11-21)

`weekN` is the current week's **`week.n`** (`getCurrentWeekN`), not `getCurrentWeekIndex + 1`. It scopes the `plan_adjustments` count, is stored as the row's `week_n`, and is the week the engine reads AND writes (it now looks the week up by `n`, never `plan.weeks[weekN - 1]`). The engine's `totalWeeks` is the final week's `n`, so taper protection counts weeks remaining in one coordinate. Before this, on a plan with foundation weeks (`n <= 0`), the row and the write landed a foundation block's length LATER than the runner's week. No change for a plan whose `n` equals its position (byte-identical over 1,040 cases). Request and response shapes unchanged. The owner is `lib/plan/weekResolution.ts` (`getCurrentWeekN`, `weekNAt`, `findWeekByN`, `weekIndexOfN`, `lastWeekN`; `getCurrentWeekOrdinal` for display only), and `lib/plan/weekCoordinate.test.ts` fails the build on a position written as a key (ARCH-ENG-015).

## Concurrency (ARCH-ENG-016, 2026-11-30)

This route reads the plan's **version** (the stored `updated_at`) with the plan itself and passes it
to `savePlanForUser` as `{ expect_version }`, so the write is a **compare-and-set**: it lands only if
the row is still the one the route read.

⚠️ **OBSERVE-ONLY. A mismatch does not change the response.** The writer records a
`plan_save_conflict` ops event and then writes anyway — refusing a save is a runner-facing error
state the Design Board owns, and `ADR027-B4B-SAVE-CONCURRENCY` deliberately did not make that
decision. **So this route's contract is unchanged; what is new is that a lost update now leaves a
trace.** See `docs/contracts/api/ops-events.md` § `plan_save_conflict`.

## Engine entry: `adapt` (ADR-027 B4b, `ADR027-B4B-ADAPT`, 2026-12-05)

The route computes its change with `adapt({ kind: 'adjustment_check', … })` from `@/lib/engine` (ARCH-ENG-012). Previously it called `runAdjustmentEngine(request)` directly.
**Behaviour unchanged**: `adapt` calls the same function with the same arguments, and `lib/engine/adapt.test.ts` holds
each event against a direct call. Request, response, status codes and the save path are as above.

## A swap to easy builds the easy run — SWAP-TO-EASY-KEEPS-SESSION-01 (2026-12-25)

`fatigue_accumulation` and `ef_decline` write a new easy session into `sessions_after` (`lib/coaching/easySwap.ts`), never the hard
one with its `type` changed. The old shape broke `INV-PLAN-EASY-RUN-ZONE-CAP`, so this route answered `adjustment: null` for it.
A day the runner has answered this week (done or skipped, tagged or not; a second `session_completions` read, 503 if it fails) is never swapped. With nothing left to
ease there is no swap, and no "fitness may have moved" signal either.

## A worn-out runner's easing — SWAP-TO-EASY-REFUSED-REST-01 (2026-12-25)

`fatigue_accumulation` (§112 Am. 2): the long run is cut 20% in whichever unit it is set in, never under its floor, and stamped `softened_to` in
`sessions_after`; easy runs too long beside it are shortened; the strides, fuelling and race-pace lines stay in `coach_notes`. If the whole breaks a rule the
engine tries the swap alone, then the cut alone, and returns the first that passes, so `adjustment_type` is `reduce_volume` when nothing is swapped. VO2 timing and
session variety no longer refuse a swap to easy (either trigger); they are recorded as `reshape_preexisting_tolerated`. `acute_chronic_high`,
`long_run_shortfall` and the injury skip use the same owner (`lib/coaching/easeRuns.ts`), unstamped (a load cut may be: next section), and leave days already answered alone; load and injury fall back to the easy runs only. An injury skip drops the week's strides (note and label), walk-run sessions are never cut, and with nothing to change it returns no adjustment. Request and response shapes unchanged.

## A load spike resumes once — EASE-TRIMS-RACE-PLANS-01 (2026-12-26)

`acute_chronic_high` (§112 Am. 3) is tried whole, then whole with the long run stamped `softened_to` so next week steps from its planned size, then on the easy runs only; the first that passes is returned.
A week with an *Injury / illness* skip is never stamped. A `fatigue_accumulation` easing refused with the stamp is tried without it; refused in every form, it is offered as easy runs only, after which neither trigger cuts that week again. Request and response shapes unchanged.

## A worn-out build-up week, and words alone — EASE-TRIMS-BEGINNER-HOLD-01 (2026-12-29)

§112 Am. 6. In a build-up week of three equal runs or more, `fatigue_accumulation` returns `adjustment_type: 'extend_recovery'` with one run replaced by a rest session, always `pending`. Two runs, or none that can come out: the easy runs 20% shorter.
Where every change is refused, or a build-up week has nothing left to cut, it returns `flag_for_review`, `auto_applied`: a line on each run still to do, and `summary` shown as written (no model call). Its inbox title is `BRAND.push.planNeedsReview`, because nothing shifted; no push is sent. `trigger_detail.words_only` is `true` on it, a manual check included: it is never `pending`, does not count toward the week's cap, and does not match a later cut as a duplicate. The response adds `advice` (the words) and `plan` (the copy just saved). It is said once a week, after which the answer is `adjustment: null` with `advice` and no `refused`: the client shows `advice` before anything else.
The route reads the week's `session_overrides` (a failed read is the same 503 as a failed read of the logged sessions), the skipped days and the runner's timezone. A pending rest-day offer whose run has since been logged, moved or missed is retired (`status: 'reverted'` with `superseded_at` set, so no reader sees it) and the check carries on; a write that fails is recorded as `stale_offer_not_retired`. A rest day's `trigger_detail` names its day (`rest_day`), and any other fatigue easing names the days it changes (`days`), so another day is another offer. The duplicate match sorts keys first (jsonb returns them in its own order, so some rows never matched), and a manual check, a skip or a move ignores declined rows: asked by hand, the offer is made again.
`/api/confirm-adjustment` answers 409 with `reason: 'rest_day_gone'` when the run has been logged, moved or missed since the offer; the row stays `pending` and declining it still works. Every 409 from the engine now carries its `reason`, and a failed read of the week's sessions is a 503.

## Each run is shortened once a week, and an injury skip is always answered — LOAD-EASY-TRIM-REPEATS-01 (2026-12-28)

§112 Am. 5. A run any weekly trigger shortened comes back with `trimmed: true` in `sessions_after`, easy runs now included, and no weekly trigger shortens it again (§9's hold beside a long run cut second excepted). A trigger with nothing left to shorten falls through to the next.
An *Injury / illness* skip puts its line on every run still to do. With no run shortened, `adjustment_type` is `flag_for_review` and only `injury_flag: true`, a hard session's note and strides change; still `pending`. `injury_flag` is a new optional session field, on a run left at its length. When every cut is refused, that is what is returned. When the runs already carry the line and nothing else would change, `adjustment` is `null`. Nothing else in the request or response changed.

## A change can reach later weeks — EASE-TRIMS-HOLD-BACK-01 (2026-12-26)

On a race plan, a `long_run_shortfall`, injury skip or worn-out cut that would make a later long run too big a step is tried again with the later long runs held back (§112 Am. 4). When that is what passes, the row's `trigger_detail` gains
`later_long_runs: { weekN, day, date, before, after }[]`; read it with `laterLongRunsOf(trigger_detail)`, which returns `[]` for any other row. Such a change is always `pending`, whatever its size. `sessions_before` and `sessions_after` stay this week only.
The model is told the later runs, and prose saying later weeks carry on as planned is refused for the rule's own summary. No migration.

## A build-up week restates its total — EASE-TRIMS-NEXT-WEEK-01 (2026-12-25)

On a `base_build` week every cut lowers `weekly_km` with the runs and records the planned figures and its trigger in `eased_from`; the ramp rules use them only when every trigger there is `fatigue_accumulation` or `acute_chronic_high` (§116 Am. 17).
When the worn-out easing is refused there, half the usual cut is tried, then the easy runs alone. A shortened run's `detail` states its new distance. Request and response shapes unchanged.
