# The coaching engine — interface contract

**Component:** `lib/plan/ruleEngine.ts` → `generateRulePlan`

> 🎯 **WHY THIS EXISTS.** The founder intends to lift the coaching engine out of the app and
> host it centrally, so the app calls it as a service, and possibly to monetise it so other
> apps can too. **`docs/contracts/` governs API routes and component props; the engine's own
> interface was governed by nothing** — and it is the one interface that must be written down
> before anything external can call it. `ENGINE-CONTRACT-01`, 2026-10-14.
>
> 🔑 **Writing it found a defect before any code moved** — `PARITY-NO-BENCHMARK-01`, below.
> That is the second time in this repo that writing a contract surfaced one.
>
> 🧭 **TWO VERSIONS, ONE CONTRACT (ADR-027, 2026-11-21).** Every section from *The call* to *What
> this contract does NOT cover* is **v1: the engine as it runs today**. **§ v2** at the end is the
> service contract ADR-027 builds towards; its types are in `lib/engine/contracts/`. Nothing calls
> v2 yet, and v1 stays true until a plan kind is cut over (B4).

---

## The call

```ts
generateRulePlan(
  rawInput: GeneratorInput,
  tier: Tier,                                        // 'free' | 'trial' | 'paid'
  planStart?: string,                                // ISO date; defaults to next Monday
  catalogue: SessionCatalogueRow[] = V1_SESSION_CATALOGUE,
  todayOverride?: string,                            // ISO date; defaults to the wall clock
): Plan
```

**Deterministic given its arguments? No.** See § The clock.

---

## Input — `GeneratorInput`, 35 fields

**6 required**, and the engine cannot run without them:

| Field | Type |
|---|---|
| `race_date` | ISO date |
| `race_distance_km` | number |
| `goal` | `'finish' \| 'time_target'` |
| `current_weekly_km` | number |
| `longest_recent_run_km` | number |
| `days_available` | number |

🔴 **`age` LEFT THIS TABLE ON 2026-11-17 (`MAXHR-AGE-ABSENT-01`, Coaching Board), and it was never
really in it.** The only producer of `input.age` was `GeneratePlanScreen`, which satisfied the
`number` with a hardcoded `: 30` whenever the runner skipped the optional birth-year step — so
**a required field whose only caller always filled it by fabrication, which is an optional field
with a lie in front of it.** 16 of 56 live runners carry no age.

⚠️ **The absence now propagates rather than being priced:** §50's every *"estimate max from age"*
arm declines, and §3's masters cadence resolves to the cautious side. §55 still rejects a PRESENT
age outside 13–90 — absent became valid, nonsense did not.

**29 optional.** Full list and semantics in `types/plan.ts`; it is the source and this contract
does not restate it, because a second copy is how `deloadCadence` started.

⚠️ **Two traps in the optional set, both already paid for:**

- **`fitness_level` is NOT the wizard's answer.** It is an API-level structural override;
  the wizard's selection is `user_declared_level`. `types/plan.ts` says so in as many words,
  and reading the wrong one shipped a telemetry field that was inert from the day it landed
  (`REFUSAL-TELEMETRY-LEVEL-01`): 20 refusal events, **zero** carrying any level.
- **`resting_hr` must be absent, never `0`.** `PlanSchema` has required `.positive()` since
  the day it was written, and `resting_hr: rhr ?? 0` put a zero into ten live plans — a zero
  baseline makes the Karvonen reserve the entire max HR (`PLAN-RESTING-HR-ZERO-01`).

---

## Output — `Plan`, or a thrown refusal

**On success:** a `Plan`, validated against `PlanSchema` (`lib/plan/schema.ts`).

**On a designed refusal: the engine THROWS.** It does not return a refusal object.

🔴 **This is the single most important fact for a hosted engine**, because the naive
HTTP mapping of "threw" is **500**, and a designed refusal is the engine **working**. Five
names, and identification is by `error.name` — which is deliberate, and survives
serialisation across a process boundary where `instanceof` would not:

| `error.name` | Means | Principle |
|---|---|---|
| `PrepTimeError` | not enough weeks before the race | §44 |
| `DaysAvailableError` | not enough days per week | §52 |
| `BaseVolumeError` | base volume too low for the distance | §111 |
| `LongRunReadinessError` | longest recent run too short | §113 |
| `BudgetCannotClimbError` | the base build cannot climb inside the runner's weekday limit (`runEngine` constructs it where a ramp is generated and maps it; no generator throws it) | §116 Am. 14 |

`isDesignedRefusal(e)` in `lib/plan/designedRefusal.ts` is **the single owner** of
*"was that throw the engine working?"*. **Never match a refusal by its message** — that is a
recorded rule here, and the messages are runner-facing copy that changes.

**The app returns `422` for all four**, never 500. Any future HTTP surface must do the same.

---

## The clock — the engine is NOT a pure function of its arguments

`vdotFor` → `applyVdotDiscount(raw, benchmark, new Date())` reads the **real wall clock**,
not `todayOverride`. `todayOverride` controls plan anchoring; it does **not** control this.

⚠️ **This is deliberate and must not be "fixed".** `ruleEngine.ts:179` argues it: the
staleness ramp measures how long ago the runner *actually ran*, which is a fact about the wall
clock rather than about the plan's anchoring, and changing it *"would reprice every
stale-benchmark plan"*.

**The consequences a hosted service inherits, stated plainly:**

- **Responses cannot be cached by input hash.** The same input returns different paces as the
  benchmark ages.
- **Reproducing a plan for support requires the generation date**, not just the inputs.
- The drift is bounded: +1% per 4 weeks beyond 4, from a 3% base, **capped at 7%** — so a
  benchmark ≥ 16 weeks old is pinned and stable forever.
- An input with **no `benchmark`**, or a benchmark with **no `benchmark_date`**, reads no
  clock at all. `invariants.ts` already asserts the latter.

🔴 **`PARITY-NO-BENCHMARK-01`, found by writing this section.** `verify-parity.ts` had
**never set a benchmark** — zero occurrences across 6,066 cases — so the harness this repo
uses to prove *"my refactor changed nothing"* was **structurally blind to the entire VDOT and
pace path**. Fixed: two clock-stable variants, 6,102 cases, `benchmarkStability.test.ts`
machine-checking the arithmetic.

---

## `tier` — the engine reads it, the caller decides it

`'free' | 'trial' | 'paid'`. `tier` appears 16 times in `ruleEngine.ts` code (comments stripped, re-counted
2026-11-21; this line said "28 places" with no method), and the catalogue gate
(`tier !== 'free' || row.is_free_tier`) decides which rows are selectable: 4 of 31 catalogue rows are
paid-only.

⚠️ **Resolving the tier is NOT the engine's job and must not move inside it.** ADR-003 makes
the API route the auth boundary, and `lib/trial.ts → resolveTier` is the single owner of the
order `admin → subscription → charity grant → trial → free`. A hosted engine takes `tier` as
an argument from an authenticated caller; it never looks a user up.

---

## `catalogue` — a default argument, and that is a constraint

`catalogue: SessionCatalogueRow[] = V1_SESSION_CATALOGUE`.

⚠️ **A default argument hides an unwired parameter** — a recorded failure class here. Today
the default means the catalogue version is baked in at import time and a caller cannot ask for
a different one. **That is fine for one consumer and is a versioning problem for a service**:
two callers on different catalogue versions is the first thing an external API will need and
the first thing this signature cannot express.

---

## 📌 Where the extraction stands — 2026-10-14

| Part | State |
|---|---|
| **1 · `ENGINE-PURITY-GATE-01`** — the engine may not import the app | ✅ `05fa327e`. Parity IDENTICAL, 6,066 cases |
| **2 · `ENGINE-ENTRY-01`** — one entry point instead of 18 route imports | ✅ `2026-10-15`. **18 → 7**, route 806 → 605 lines. Parity IDENTICAL |
| **2b · `ADJUST-ENGINE-ENTRY-01`** — the same, for the adaptive engine | ✅ `2026-10-15`. **14 → 5** (`adjust-plan` 601 → 438 lines) |
| **3 · `ENGINE-CONTRACT-01`** — this document | ✅ `cc1d11b9`, 7 arms, 5 falsified |
| *(found en route)* **`PARITY-NO-BENCHMARK-01`** | ✅ `58135cf9`. Grid 6,066 → 6,102 |
| **ADR-027 B1 · `ADR027-B1-CONTRACTS`** — the v2 contract, types, v1↔v2 adapter, read model | ✅ 2026-11-21. See § v2 |

**Nothing a runner sees has changed.** Proven twice by `verify:parity`.

🔑 **The architect's position, recorded so it is not relitigated: do NOT extract yet.** A
service today buys a network hop on a path where enrichment takes 28–35 s, a second deploy
target, API versioning and a new failure mode — for **zero functional gain until a second
consumer exists**. These parts make the day-it-is-real a weekend rather than a rebuild.

⚠️ **Monetisation is an SLT question, not an architectural one** (uptime commitments,
versioning you cannot break, third-party auth, support), and the seat that would price it —
Traynor's — **is stood down**, so nobody at that table asks *"what is the traffic?"* at 48 users.

---

## What a service boundary would still need

Named so the work is visible rather than discovered later:

1. **Refusals over the wire** — `error.name` → status + body, never 500.
2. **Catalogue versioning** — see above.
3. **The clock** — either accept a `now` argument or publish the generation date with the plan.
4. **An outbound dependency**: `freeIntro` and `enrich` call Anthropic. A hosted engine carries
   a model dependency and a per-call cost, which is a commercial fact, not an architectural one.
5. ~~**`ENGINE-ENTRY-01`**~~ — ✅ **DONE 2026-10-15.** `app/api/generate-plan` imported
   **eighteen** engine modules and sequenced them itself, so the **route** was the
   orchestrator and extracting would have made all eighteen public API. It imported
   **eight** engine modules — `lib/plan/engine.ts` plus the seven the caller legitimately
   owns — and since `ENGINE-DB-REACH-STRUCTURAL-01` (2026-12-04) **it imports **none****. Two steps the same
   day: `ENGINE-ENRICH-ENTRY-01` took it 8 → 4 by putting the five enrichment modules behind one
   door, and `ENGINE-AI-LAYER-01` took it 4 → 3 by moving that door — and the three modules that
   actually call Anthropic — out of the engine entirely, to `lib/ai/`. The route still imports
   `enrichEntry`; it simply is not engine surface any more, which is the point. The five
   enrichment modules sit behind `lib/ai/enrichEntry.ts`, L6's door and this one's twin.
   ✅ **AND 3 → 2 ON 2026-12-03 (`ADR027-B7-ENGINE-INDEX`, B7 step 2): the route now reaches the
   engine through `@/lib/engine`, the declared API, rather than `@/lib/plan/engine`, a file inside
   it.** 🔑 **The two that remain are the two the index deliberately does NOT export** —
   `coaching/weeklyActualLoad` (a database read; the fetch is the caller's) and
   `plan/canUseFeature` (tier policy, which ADR-003 puts at the route boundary — and which LEFT the
   engine later the same day, below). So the route's
   residual engine surface is now exactly its non-engine concerns, which is the result the index
   was built to produce. ⚠️ **THAT SENTENCE WAS FALSE WHEN FIRST WRITTEN, AND THE FIX IS IN THE SAME
   COMMIT:** a THIRD deep import survived — `@/lib/engine/contracts/facts` for `RunnerFacts`, a type
   **the index already exported** — and the claim could not see it because `engineContract`'s reader
   matches `@/lib/(plan|coaching)` only while `engineConsumerSurface` counted 3. The route now takes
   `RunnerFacts` from `@/lib/engine`, which makes the claim true rather than argued. 🔑 **A count
   that two gates disagree about is a count to check in both.**
   ✅ **AND 2 → 1 LATER THE SAME DAY (`ENGINE-TIER-GATE-PLACEMENT-01`): `plan/canUseFeature` was TIER
   POLICY inside the engine** — `canUseFeature`, `isFeatureAllowed` and `canGenerateDistance` each
   take a `UserTier` and decide what it buys, which ADR-003 puts at the route boundary, and that
   module's own header said *"call from API routes… per ADR-003"* from inside the engine. It is
   `lib/featureAccess.ts` now. 🔑 **The route calls the same functions; it no longer reaches into the
   engine to find them.** 📐 **The ONE that remains is `coaching/weeklyActualLoad`**, the database
   read whose fetch is the route's own (`ENGINE-DB-REACH-STRUCTURAL-01`). `isPaidDistance` stayed as
   `lib/plan/paidDistance.ts`: it takes no tier and reads `PLAN_SIGNATURES`, so it is engine data.
   🥇 **AND 1 → ZERO ON 2026-12-04 (`ENGINE-DB-REACH-STRUCTURAL-01`), WHICH IS B7's EXIT CONDITION
   MET FOR THIS ROUTE:** *"there are no direct engine imports (gated)"*. The last one was
   `coaching/weeklyActualLoad`, and only its `fetchWeeklyLoad` — the activity-log READ the
   base-build checkpoint needs — which is I/O and therefore the caller's under ADR-003. It is
   `lib/supabase/fetchWeeklyLoad.ts` now; the module's nine pure exports stayed in the engine,
   because `adjustmentEngine` consumes them. 🔑 **The ladder was 18 → 8 → 4 → 3 → 2 → 1 → 0, and
   the last two steps are the same shape: neither moved the ROUTE, both moved a module that was
   never engine.** The residual was always the route's own non-engine concerns — tier policy and a
   database read — inside `lib/plan/` and `lib/coaching/` because of where their files sat rather
   than what they did. **The route did not get cleaner; the engine did.** ⚠️ One route of 32 with
   engine imports, and the index is still a BARREL import here: zero means zero DEEP imports, which
   is what becomes public API on extraction. ⚠️ The index is counted as a BARREL
   by `engineConsumerSurface` — apart from the deep count, for the reason that gate gives about
   `@/lib/plan`, except this barrel is pure engine API, so being imported is its purpose rather than
   a leak. **`engineContract` counts it as neither**, since its own pattern predates `lib/engine`.
   ✅ **`adjust-plan` imports **none**** either, since 2026-12-04 (`ADR027-B7-LEDGER-OUT`) —
   **one counting the `@/lib/plan` barrel**, which now holds `savePlanForUser` and `readPlanJson`
   and nothing else. 📐 Its ladder ran **14 → 5 → 6 → 4 → 3 → 2 → 0**, and the 5 → 6 is a module
   DECLARED rather than absorbed (`ADJUST-LEDGER-DUPLICATE-01`), which is the count working.
   🔑 **Four of the seven steps moved no code in that route**: two prompt builders, tier policy,
   the activity-log read and the ledger adapter each stopped living inside the engine.
   ⚠️ **`getCurrentWeekN` left the barrel in the same brick** — ADR-016 read-model API taken from
   the index instead, so the barrel is persistence only and any symbol joining it is a violation by
   definition. The activity-log **read** the base-build checkpoint needs (`fetchWeeklyLoad`,
   2026-10-24, `NO-RUNNER-TURNED-AWAY-01`) is IO and so the caller's; it left for
   `lib/supabase/fetchWeeklyLoad.ts` on 2026-12-04. The decision it feeds,
   `evaluateCheckpoint(input, stored, loads, units, planStart?, choice?)`, is behind the engine's door. It returns the
   race-block input, an `extend` plan, or a 422 consent body with engine-verified `options`; `choice`
   (`extend` | `run_walk` | `half`) is honoured only when it was on offer. Which refusals are staged is one decision,
   `stagingDoorKm(err, input, planStart)` in `stagedRacePlan.ts`, shared with `measure:envelope`.

   ⚠️ **IT IS NOT 18 → 1, because 1 contradicts this document** — and the figure this line
   quoted was wrong in a way worth keeping: it said **18 → 7** while `engineContract.test.ts`,
   the gate that measures it, asserted **EIGHT**. Both counted honestly; the seven omitted
   `coaching/weeklyActualLoad`, described two paragraphs above as the caller's. **Read the
   count from the gate.** Five of the eighteen (`enrich`, `enrichAttribution`, `enrichPartialRevert` (since 2026-10-28 reached through
   `enrichRepair`, the one owner of the copy-repair ladder, ENRICH-RESTORE-REPAIR-01),
   `enrichServerSave`, `freeIntro`) are assigned to the caller by § *What this contract does
   NOT cover*, and `freeIntro` calls Anthropic; `canGenerateDistance` is a commercial gate at
   the auth boundary (403, not 422). Collapsing those would drag the AI layer and persistence
   inside the engine, which `ENGINE-PURITY-GATE-01` exists to forbid.

   ✅ **`ENGINE-ENRICH-ENTRY-01` (2026-11-30) did NOT collapse them into the engine — it gave
   them their own door.** Those five stay the caller's by this contract; what changed is that
   the route no longer **sequences** them. `enrichPlanForRunner` owns the 169 lines that used
   to run inside a `ReadableStream` handler (baseline, enrich, re-attach the foundation weeks
   §57 keeps from the model, stamp, repair the narrowest rung that clears, record); the route
   keeps `waitUntil`, the NDJSON frames and the `ENRICH-SERVER-SAVE-01` write, because each is
   a property of the **response**. The seam: *what to enrich is L6's; how to deliver it is
   HTTP's.* ⚠️ `scripts/reenrich-plans.ts` still writes the same sequence out by hand against
   a different baseline and is **not** a caller of the entry — two chains is the honest count.

   🔴 **AND THIS LINE SAID "`adjust-plan` TEN" WHILE THE REAL FIGURE WAS FOURTEEN**, for as
   long as this contract has existed. `engineContract.test.ts` had an arm for the eighteen and
   **none for the ten** — and its reader was `from '@/lib/plan/([a-zA-Z]+)'`, which matches
   `@/lib/plan/` only. **Nine of adjust-plan's fourteen are `@/lib/coaching/*`**, so they were
   invisible to the gate written to protect the claim beside them. Both routes are counted now,
   by one shared reader that sees both directories and nested paths.

6. ~~**`ADJUST-ENGINE-ENTRY-01`**~~ — ✅ **DONE 2026-10-15.** `app/api/adjust-plan` was the
   last route in the same shape: **fourteen** engine modules, sequenced by the handler.
   `lib/coaching/adjustmentEngine.ts → runAdjustmentEngine()` now owns the synchronous
   path — row→signal assembly, the trigger stack, §69 magnitude, the prospective plan and
   the constitutional re-validation — and returns
   `{ kind: 'none' } | { kind: 'adjustment', … }`. `acceptAiSummary` is the second export,
   and the asymmetry it encodes is the one decision in this item that could **not** be
   copied from generate-plan:

   | | assigned to | why |
   |---|---|---|
   | `buildAdjustmentExplanationPrompt`, `buildAthleteContext` | **caller** | they take `units` and assemble runner-facing voice for a model the engine may not call. ADR-006 makes the pass silent, so its failure must not be an engine outcome |
   | `validateSummaryAgainstDiff` (via `acceptAiSummary`) | **engine** | it asks *"does this prose contradict what I changed?"*, and the engine is the only thing holding the diff. A hosted engine that withheld it would make every consumer re-derive it |

   So: **`adjust-plan` imports **none**** — **one counting the `@/lib/plan` barrel**.

   🔴 **THIS SENTENCE WENT STALE UNDER A GREEN GATE THREE TIMES IN THREE DAYS, AND THE GATE WAS
   READING IT.** `engineContract`'s `toContain` pin took its number from this prose, so the doc and
   the pin agreed with each other while both were wrong — *five* on 2026-12-03
   (`ENGINE-TIER-GATE-PLACEMENT-01`), *four* on 2026-12-04 (`ENGINE-DB-REACH-WEEKLYLOAD-OUT`), and
   each time the correction was written beside the lesson rather than instead of it.
   🔑 *A gate that reads a doc can be satisfied by the doc being wrong in the same direction.*
   ✅ **Which is why it is a BOUNDARY now and not a count:** *none* is a terminal state, so the
   pinned words stop moving every time a module is reassigned. The three dated notes above are
   collapsed into this one deliberately — restating the same lesson per brick is how the paragraph
   got long enough to hide its own contradiction (it still read *"the deep count is three"* two
   lines below a headline of *two*).

   ✅ **IT WAS SIX / SEVEN UNTIL 2026-12-01, AND THE TWO THAT LEFT ARE THE TWO THIS TABLE
   HAD ALREADY ASSIGNED TO THE CALLER** (`ADR027-B7-PROMPTS-OUT`). B7 step 1 moved
   `lib/coaching/prompts/` to `lib/ai/prompts/`, so `buildAdjustmentExplanationPrompt` and
   `buildAthleteContext` are no longer engine modules and the counter no longer sees them.
   🔑 **The assignment did not change; it stopped being a declaration and became
   structural.** This is the one shape of relocation that LOWERS a route's count, because the
   count asks which ENGINE modules a route names, and these two stopped being engine.

   ⚠️ **IT WAS FIVE UNTIL 2026-11-10, AND THE SIXTH IS DECLARED RATHER THAN ABSORBED**
   (`ADJUST-LEDGER-DUPLICATE-01`). `lib/supabase/adjustmentLedger.ts` — then in `lib/coaching/`, see
   below — → `duplicateOf` +
   `CAPPED_STATUSES` is assigned to the **caller** by the same rule as the two prompt builders:
   it decides whether the route WRITES a ledger row, which is persistence, and the engine holds
   no opinion about the ledger at all. ⚠️ The honest alternative was to hide it in a module the
   counter does not read (`lib/ops/*`, `lib/supabase/*`), which would have kept the headline at
   five and is exactly the behaviour this count exists to prevent. **The gate made the growth
   state itself, which is what it is for.**

   ✅ **AND IT IS `lib/supabase/adjustmentLedger.ts` SINCE 2026-12-04 (`ADR027-B7-LEDGER-OUT`),
   WHICH IS THE MOVE THIS NOTE REFUSED — because the thing it was protecting has changed.**
   🔑 The objection was about a COUNT: a count of two can be flattered by relocation. The arm is
   `directModules(route) === 0` plus a **positive-form** arm naming `@/lib/supabase/adjustmentLedger`
   and failing if the route stops reaching it — so the relocation is visible rather than hidden,
   which is what the warning actually asked for. The assignment never changed; it stopped being a
   declaration and became structural, exactly as the two prompt builders did.
   ⚠️ **What stayed coaching stayed:** `MAX_ADJUSTMENTS_PER_WEEK` is still
   `lib/coaching/constants.ts` and the engine still reads it. What moved is the mapping from ledger
   STATUSES to the `adjustmentsThisWeek` integer the engine is handed — a schema adapter, in a
   vocabulary (`'auto_applied'`) the engine does not have.

   🔴 **THE COUNT'S READER HAD A FOURTH HOLE AND THIS FOUND IT.** `from '@/lib/plan'` — the
   barrel, `lib/plan.ts` — needs no trailing slash, so `getCurrentWeekIndex` and
   `savePlanForUser` had been reaching the route unseen for as long as the gate existed.
   It is counted **separately**, not folded in, because `lib/plan.ts` imports
   `@supabase/supabase-js` and sits **outside** `enginePurity`'s glob (`lib/plan/**`, not
   `lib/plan.ts`): it re-exports engine leaves *and* owns persistence, so calling it an
   engine module would be as wrong as ignoring it. Both figures are asserted, and the
   barrel arm pins the symbol set so a third cannot join it silently.

   ⚠️ **`verify:parity` IS BLIND TO THIS PART ENTIRELY — more so than to part 2.** It calls
   `generateRulePlan` and never `checkAdjustmentTriggers`, `computeReshapeMagnitude` or
   `runAdjustmentEngine`: **zero occurrences**. IDENTICAL over 6,102 cases says the plan
   generator was not disturbed and says **nothing** about the adaptive engine. The evidence
   here is carried by the gates that stopped grepping the route and started calling the
   function.

## What this contract does NOT cover

`enrich` (the AI layer, ADR-006 — silent fallback by design), persistence, and the
`waitUntil` background chain. Those are the **caller's**, and `ENGINE-PURITY-GATE-01` exists
to keep them there.

✅ **AND THE AI LAYER NOW LIVES WHERE THIS SENTENCE PUTS IT.** For months the assignment was
declared here while the code sat in `lib/coaching/` and `lib/plan/`: `ENGINE-AI-LAYER-01`
(2026-11-30) moved the four model-callers to `lib/ai/`, and `ADR027-B7-PROMPTS-OUT` (2026-12-01)
moved all 15 prompt builders to `lib/ai/prompts/`. The criterion is **builds a prompt, calls the
model, or parses its response** — never the filename. So `packages/engine` will not carry the AI
layer inside it, and `enginePurity`'s transitive arm is what keeps it out.

✅ **AND SO DOES PERSISTENCE — WITH ONE CORRECTION THE SAME DAY. `ADR027-B7-PURITY-PAID` (2026-12-01)
EMPTIED `enginePurityBaseline.json`.**

🔴 **AND AN EMPTY REGISTER MEANS *"NO ENGINE FILE IMPORTS THE SUPABASE PACKAGE"*, WHICH IS NARROWER
THAN WHAT SIX RECORDS CLAIMED OF IT** (`ENGINE-DB-REACH-STRUCTURAL-01`, found hours later while
designing B7 step 2's index). Three engine modules read tables with no such import:
`weeklyActualLoad.ts` (`supabase: { from: (t: string) => any }`, 3 tables), `autoAnalyse.ts`
(`supabase: any`, 3) and `fetchRunAnalysis.ts` (`supabase: any`, 1). ⚠️ **The lesson was written in
that brick's own record, that morning — *"the type import is the tell, not the mechanism"* — and
used only to argue the register was RIGHT about five type-only imports, never turned round to ask
what a module with no tell at all would look like.** ✅ `enginePurity.test.ts` now carries a
BEHAVIOUR arm (`.from('<literal>')`, however the client is typed or untyped) with the three as
declared may-only-fall debt; three mutations fire three different arms. The register had five entries and its own `_why` said every one should move out; it had
said so for **48 days**. 📐 Measured on the day it was paid: **127 of 248 engine-directory files are
outside the engine's own import closure**, **5 import `@supabase/`** and **1 imports `react`** — and
those six are the five baselined files. `lib/supabase/completions.ts` and
`lib/ui/useDisciplineLedger.ts` moved whole; `reframeTier`, `runHistory` and `supersede` were
**split**, because each mixed exactly one database call with pure analysis the engine still needs.

🔑 **THE SPLIT LINE IS THE INTERESTING PART AND IT IS NOT A PREFERENCE.** `lib/plan/modifyPlan.ts`
imports `isRaceIdentityChange`, so moving `supersede.ts` whole would have made an engine module
reach persistence TRANSITIVELY — the boundary restored instead of relocated. *"Is this a new race?"*
is plan logic; *"stamp these seven tables"* is a database write, and they are now different files.

✅ **AND SO DOES PRESENTATION** (`ADR027-B7-PRESENTATION-OUT`, 2026-12-01). The six modules ADR-027
§ B7 step 1 names as *"presentation and copy"* — `weekVoice`, `zoneTrace`, `kitReceipts`,
`ceremonyLines`, `sessionSilhouette`, `trendSparkline` — are now `lib/ui/`, beside the copy family
that was already there. 🥇 **The first brick to PREDICT its surface effect rather than explain it
afterwards, and the prediction was exact:** each module was measured for *how many engine modules
it reaches that nothing else outside already reaches* — **zero, for all nine** in the remaining
step-1 set — so −6 distinct and 0 joining was forecast, and the gate returned exactly that.

✅ **AND STEP 1'S WHOLE NAMED LIST IS DISCHARGED** (`ADR027-B7-PERSISTENCE-OUT`, 2026-12-01):
`healthkitConsolidate` to `lib/supabase/` and `enrichSaveCoordinator` to `lib/ui/`.

🔻 **ONE OF THE THREE DELIBERATELY STAYED, AND IT IS THE MORE USEFUL RESULT. `lib/plan/hrSaveResolution.ts`
IS NOT PERSISTENCE** — no Supabase client, no fetch, no I/O. It is **§50 doctrine applied at the save
boundary**, owning *"what max the PLAN is built from"* through `resolveMaxHr`, and its own docblock
files an open question to the Coaching Board. ADR-027 § B7 listed it as persistence **because its
filename contains "Save"**, which is `ENGINE-AI-LAYER-01`'s criterion read in reverse: *what it does,
never the filename.*

⚠️ **AND ITS DERIVATION CARRIES A LIMIT STEP 2 MUST ANSWER.** The step-1 work list was built from the
import closure of `runEngine` and `runAdjustmentEngine`, and **"not reachable from the two declared
entry points" is not the same claim as "not engine"**: the HR-save path is a third way plan content
gets decided. 🔻 The DON'T MOVE has a measured price — `hrSaveResolution` stays a target, so it is 1
of the 175 modules that become public API the moment the package extracts — and that is the right
trade against putting §50 in the display layer.

⚠️ **THE BASELINE'S STATED REASON WAS IMPRECISE IN FOUR OF THE FIVE CASES, and the imprecision is
worth keeping in view: they imported `@supabase/supabase-js` as `import type` only.** This same
gate's AI arm excludes type-only edges *by name* (*"erased at compile time, creates no ability to
call anything"*). The register was right about all five anyway — each took a `SupabaseClient`
PARAMETER and called `.from().upsert()` / `.update()` / `.select()` on it. **The type import is the
tell, not the mechanism**, and a future reader comparing the two arms should know they ask different
questions on purpose.

---

## v2: the engine as a service (ADR-027, B1)

**Status (2026-11-21, `ADR027-B1-CONTRACTS`):** contract written; types and schemas in
`lib/engine/contracts/`; the v1↔v2 plan adapter and the plan read model exist. **No producer and no
consumer uses them yet**, except `RunnerProfile`, which `runEngine` builds and reads since B2
(`ADR027-B2-PROFILE`, § L1 below). `runEngine` stays the entry (ADR-027 v1.1 § Reuse) and every v1 section above
is still what runs. The engine's prescription code is frozen; nothing here changes what a plan contains.

| File | Owns |
|---|---|
| `lib/engine/contracts/result.ts` | operations, the `plans.create` request, `EngineResult`, refusal codes, HTTP mapping |
| **`lib/engine/index.ts`** | 🥇 **THE ENGINE'S PUBLIC API, STATED ONCE** (`ADR027-B7-ENGINE-INDEX`, B7 step 2). **155 value exports** (`isZ2CeilingCue` joined 2027-01-01, WIZARD-PAID-INPUTS-TIER-01; `RACE_TOO_CLOSE_NOTE` joined 2027-01-01, for the AI merge; `restDayGone` joined 2026-12-29, for `/api/adjust-plan` closing a worn-out offer that can no longer be accepted; `labelChange` joined 2026-12-26, for the adjustment prompt; `dedupeRuns` and `isRun` joined the demand section 2026-12-22, for the run-record reality check and the fitness readers merging one run stored twice, and `DUPLICATE_ACTIVITY` for `findSimilarRuns` excluding the run under analysis by its duplicate window, DATA-DUPLICATE-RUN-01; `FATIGUE_TAGS` and `SKIP_REASONS` joined the demand section 2026-12-20, for the run-record data contract's vocabularies, DATA-CONTRACT-RUNS-01; `volumeOffRuler` joined the demand section 2026-12-18, for `/api/generate-plan` refusing a declared volume off the wizard's ruler, API-WEEKLY-KM-UNBOUNDED-01; `localIsoDate` joined the demand section 2026-12-17, for `/api/recalibrate-zones` dating the in-plan time trial, RECAL-TRIAL-UNDATED-01; `planScale`, `weeksWithoutStatedDistance`, `stagedRaceOf` and `stagedDisplay` joined the demand section 2026-12-15, for `lib/ai/introRestate.ts`; `loadResidualWeekScope` 2026-12-07, for the daily coach note route): 26 in the hand-written ENTRY API described in the rest of this cell, and since `ADR027-B7-DOORS` (2026-12-05) a demand-derived section below a marker holding every other name the app's server code imports, re-exported from the module that declares it (held by `lib/engine/doors.test.ts`: every name there must have an importer). The entry API is the entry points and their helpers (`runEngine`, `evaluateCheckpoint`, `isBaseBuildPlan`, `spacingOpts`, `acceptAiSummary`, `changesSessions`, `buildAdjustmentSignals`), ARCH-ENG-012's maintenance handoff `createMaintenancePlan` and its trigger checks `maintenanceHandoffBlocked` (a `create` entry, `ADR027-B4B-MAINTENANCE`, 2026-12-05, both demanded by maintenance-block), ARCH-ENG-012's second entry `adapt` (since `ADR027-B4B-ADAPT`, 2026-12-05, demanded by seven routes; `runAdjustmentEngine` and `applyAdjustmentDays` left the list the same day, because their only consumers now reach them through `adapt`), ADR-020's `composePlanWithFoundation`, the B3 cut-over's `gateViolations` (since `ADR027-B3-CUTOVER`, 2026-12-04, demanded by `validateMarketingPlan`; `validatePlan` stays excluded) and `gateRuleIds`, every rule the gate can emit (since ADR-027 B8 step 3, 2026-12-06, demanded by `verify:invariants`), `withSessionType` — the plan-JSON join that gives a COMPLETION its session type (since `ADR027-B7-COMPLETION-TYPE-API`, 2026-12-04; `AI-COMPLETION-COLUMN-01` ruled the type *“is not a column and should not become one”*, so the join walks `plan.weeks[n].sessions[day]`, which is plan-schema traversal and therefore engine. ⚠️ Its `CompletionLike` is **not** exported: a generic CONSTRAINT is not an argument or return type, which is the opposite call from `ApplyResult` and stated at the export), and — since `ADR027-B7-READ-MODEL-API` (2026-12-03) — **ADR-016's canonical plan READ MODEL**: `parseLocalDate`, `getCurrentWeek`, `getCurrentWeekIndex`, `weekNAt`, `getCurrentWeekN`, `getCurrentWeekOrdinal`, `lastWeekN`, `weekIndexOfN`, `getWeekIndexForDate`, `findWeekByN`, `getSessionsForDate`, `dayKeyForDate` (12 of `weekResolution`'s 14, every one demanded outside the engine; `isDateBeforePlan` and `isDatePastWeek` were engine-internal then, and since `ADR027-B7-DOORS` are in the server door's demand section and the browser door respectively) — plus each entry point's request/outcome types and the v2 contracts, type-only. 📐 **Derived from measured consumer demand, not chosen**: every symbol any consumer imports from the three declared doors. 🔴 **Deliberately NOT exported, each with its authority**: `fetchWeeklyLoad` (a database read — the fetch is the caller's, `ENGINE-DB-REACH-STRUCTURAL-01`), `canUseFeature`'s gates (tier policy, ADR-003's route boundary — **and as of `ENGINE-TIER-GATE-PLACEMENT-01` they are `lib/featureAccess.ts`, outside the engine, so there is nothing left to exclude**), `validatePlan` (retired by ADR-027 B8; the gate is `gateViolations`), and the `@/lib/plan` barrel (persistence — § B7 decision 4 rules it out by name). ⚠️ **SERVER ONLY**: a barrel over the whole engine, so it is named in `BUNDLE-BOUNDARY-01`'s `BANNED` — enforceable only because `BUNDLE-BOUNDARY-INERT-01` repaired that gate the day before. ✅ **ITS CLOSURE READS NO TABLES AT ALL, AS OF 2026-12-04.** 📐 **142 modules, 0 table readers** (re-measured 2026-12-05 with the gate's own walker, after `adapt` joined; it read 123 here while the closure was 139, so the count drifted 16 with nothing checking it) — measured with the gate's own walker (`engineIndex.test.ts` § *no NEW database reader joins the API's import closure*), and `CLOSURE_DB_READERS` is now an **empty object with its history in a comment**. 🔴 **THIS SENTENCE SAID “120 modules and exactly one reads a table (`weeklyActualLoad`, 3)” UNTIL CODE REVIEW MEASURED IT, and both halves were false.** The reader left with `ENGINE-DB-REACH-WEEKLYLOAD-OUT` (`fetchWeeklyLoad` → `lib/supabase/`, the nine pure exports stayed) and the count had drifted by three over four bricks — **this very diff took it 122 → 123.** ⚠️ **Only the value-export count is cross-read by a gate; the closure figures are gated by nothing**, which is why they rotted while the number beside them could not. ✅ **The barrel's cold-start cost is paid (`ENGINE-BARREL-LAMBDA-COST-01`, closed by `ADR027-B7-DOORS`, 2026-12-05):** `next.config.js` marks both doors `sideEffects: false`, so webpack keeps only the re-exports a route uses. Measured with `next build` against the tree before: no API route grew by more than 5 kB and ten shrank (`race-readiness` 1,037 → 992 kB of server chunks, `maintenance-block` 1,036 → 998, `generate-plan` 1,083 → 1,049, seven more −14 to −15 kB); the API total went 46.56 → 46.34 MB. 🔴 **The rule is load-bearing, measured both ways:** the same tree built WITHOUT it puts the whole engine in every route that imports a door (`coaching/trend` 342 → 1,058 kB, total 56.13 MB). ⚠️ A dynamic `import()` of a door cannot be pruned, so the three in `lib/analysis/autoAnalyse.ts` became one static import (measured against the same build with the rule on, they cost `health/ingest` +68 kB, 1,597 → 1,529; the route is back to its pre-wave 1,529). Gated may-only-fall by `engineIndex.test.ts`, ✅ **and that count is CHECKED against the live index since 2026-12-04** — code review found it reading **21** against 22 with nothing cross-referencing it, which is *a number in a doc drifts; a number a script checks does not*, in the contract for the gate built on that rule |
| **`lib/engine/client.ts`** | 🥇 **THE ENGINE'S BROWSER DOOR** (`ADR027-B7-DOORS`, B7 step 4, 2026-12-05). Every engine name a client-reachable file imports, re-exported by name from its declaring module; derived from the app's imports, and `lib/engine/doors.test.ts` fails if a name has no importer or a product file imports any engine module other than the two doors. Re-exports only, no code, so `next.config.js` can mark it `sideEffects: false`; `clientBundleBoundary.test.ts` walks it BY NAME on that basis and asserts the rule exists. ⚠️ It re-exports some modules that reach the generator and validator (`stagedRacePlan`, `modifyPlan`, `baseBuildHandover`, `maintenance`): the eleven client files that use them are the registered debt in `CLIENT_REACH_BASELINE`, down from twenty. |
| **`lib/engine/packageBoundary.test.ts`** | 🥇 **WHAT THE ENGINE MAY STAND ON** (`ADR027-B7-PACKAGE-BOUNDARY`, B7 step 3 gated in place, 2026-12-05). An engine source file imports only the engine, the KERNEL (`types/plan.ts`, `lib/format.ts`, `lib/dates.ts`, `lib/brand.ts`, `lib/health/runDistance.ts`, each declared with whose it is), `zod`, and `packages/strength` from `lib/engine/verifier/` and `lib/engine/contracts/` only. A kernel module imports only the kernel. A declared entry nothing uses fails. ⚠️ The `Derived*` set types are now declared in `types/plan.ts`; `lib/plan/resolveMainSet.ts` re-exports them, so existing imports still compile. |
| `lib/engine/contracts/profile.ts` | `RunnerProfile` v2, `Fact`, `WeekCapacity` (built by L1 since B2; § L1 below) |
| `lib/engine/contracts/facts.ts` | `RunnerFacts`, `ObservedAggregates`, `ResolvedAsOf`, the `AssembleRunnerFacts` type (B2) |
| `lib/engine/profile/` | L1: `buildRunnerProfile`, `factsFromInput`, `aggregateObserved`, `resolveAsOf`, validity bounds (B2) |
| `lib/engine/contracts/rule.ts` | `Rule` (Zod, strict), `resolveRuleConfigKey` |
| `lib/engine/catalogue/rules.ts` | `RULES`: L2, one entry per check (171 `INV-` + 50 `S-`, B3 step 1). `principle_ref` may also be `ADR-0nn` or `structural` (2 named rules); `related_refs` gathers every registry row's §; `explain` is null until B5; `config_key` is null on every INV rule until step 2 reads it from the check's code; `severity_note` keeps a conditional severity. `catalogue.test.ts` fails on a check with no rule, a rule with no check, a §, amendment or ADR that does not resolve (6 amendments named as debt), a kind that disagrees with `plan-invariants.md`, or an INV rule claiming a config key. Read by nothing yet |
| `lib/engine/contracts/decision.ts` | `Decision`, `Lever`, `Finding` (Zod), `findingFromViolation` |
| `lib/engine/contracts/planV2.ts` | Plan v2 (strict Zod), built by extending `lib/plan/schema.ts` |
| `lib/engine/contracts/planV1V2.ts` | `toV2`, `toV1`, `parsePlanV2` |
| `lib/engine/planner/composeBlocks.ts` | **L3: the block planner** — `composeBlocks`, the single owner of a race plan's phase table and of §97's `shortOnRamp` predicate (B4a; § L3 below) and `getPhaseForWeek`, the phase table's reader, moved in B4b |
| `lib/engine/planner/coachNotes.ts` | **L3: the coach-note writer** — `appendCoachNote`, `firstActiveSession`, V3's estimated-HR propagation, V7's taper rationale (B4h; § L3 below) |
| `lib/engine/planner/peakStepBacks.ts` | **L3: the peak step-back passes** — §47's step-back re-clamp, §80's delivered-volume step-back (B4g; § L3 below) |
| `lib/engine/planner/longRunCaps.ts` | **L3: the long-run cap passes** — §45's progression cap (since §45 Am. 3, `DELOAD-SECOND-STEP-01`, its required `easyMaxKmForDay` argument hands the long run's trimmed km to the first week back's easy runs, up to §9's ratio and the weekday limit; `null` for an injury history), §52's step-backs, §6 Am. 1's taper ceiling, §47's ramped specificity floor (B4f), and §4's repeat ceiling, the only CAP pass that can raise a long run (B4i); § L3 below |
| `lib/engine/planner/longRunHold.ts` | **L3: §9 Am. 4's demonstrated long-run hold** (`LONGRUN-SEED-01`) — `holdsDemonstratedLongRun` (plan-level eligibility) and `applyDemonstratedLongRunHold`, a FINAL pass that moves km from a base or build week's easy runs into its long run (§9 Am. 5 added build, `LONGRUN-HOLD-BUILD-01`; ties among donors go to the run nearest the long run, §7) and stamps `long_run_held`. Runs after every cap pass, so no cross-week pass reacts to it: every other week is unchanged and the held week's total is the same. Bounded by the demonstrated run, `LONG_RUN_HOLD_MAX_SHARE_PCT`, the plan's later build/peak long run, §9/§40's cap and §45 from the previous week |
| `lib/engine/planner/deloadReturnCap.ts` | **L3: §2 Am. 4's delivered return from a deload** (`DELOAD-SECOND-STEP-01`) — `applyDeloadReturnCap(weeks, pace, minEasyKm, peakStepBackWeeks, hasInjuryHistory)`. The first `DELOAD_RETURN_CAPPED_WEEKS` loading weeks after a deload are bounded by what was delivered (first: the best week so far; second: +`MAX_WEEKLY_VOLUME_INCREASE_PCT` from it), a §47 step-back week by the week before it. Trims easy runs only, nearest the long run first, never below the easy floor or past §52's share line; does nothing for an injury history. Never trims a week followed by a deload (unless it is a §47 step-back), and `windowFloors(weeks, i, capped, grow, stepBacks, pace)` sets a no-cliff floor under each capped week from the window's untrimmed last week (empty when the window is cut short by the taper, the race, a step-back or a gap). Runs after §47's step-back volume, before §6 Am. 2's taper re-anchor and the §9 Am. 4–5 hold. Checked by `INV-PLAN-DELOAD-RETURN-RAMP` |
| `lib/engine/planner/longRunClimb.ts` | **L3: §45 Am. 5, the same longest run in smaller steps** (`LR-STEP-SIZE-01`): `spreadLongRunClimb(weeks, pace, input, req)` builds ONE candidate (`req.mode` `shift` or `drop`; writes back `req.usedPct`), `climbShape` / `gentlerClimb` compare two plans. The search itself is `spreadClimb` in `lib/plan/ruleGeneration.ts`, which keeps a candidate only if the gate finds nothing more on it. |
| `lib/engine/planner/deloadEasyTrim.ts` | **L3: §3 Am. 3, a recovery week's cut comes from its easy runs** (`DELOAD-LR-CUT-YIELD-01`): `applyDeloadEasyTrim(weeks, pace, minEasyKm, volumeCappedInjury)`. Target is the long run's own cut, held between `RECOVERY_WEEK_MAX_VOLUME_PCT` and `deloadVolumeFraction`. Trims easy runs in distance or minutes, never the long run, never below the easy floor or past §52's share. After every pass that sets a long run, §9 Am. 4's hold included |
| `lib/engine/planner/taperDepth.ts` | **L3: §6 Amendment 2's delivered-taper re-anchor** (B4i; § L3 below). Trims easy runs largest first; on a tie, the run nearest the long run (§7; `DELOAD-SECOND-STEP-01`) |
| `lib/engine/planner/taperEasyCap.ts` | **L3: §6 Amendment 3, an easy run does not grow inside the taper** (`COACH-READ-1027-FOLLOWUPS-01` claim 6). After `taperDepth`; caps each taper week's easy runs at the previous week's largest, never below §9's easy floor; trimmed km leave the week |
| `lib/engine/planner/segmentPricing.ts` | **L3: §25/§24b's race-pace segment pricing** — a segmented long run is priced at the paces it prescribes (B4j); § L3 below |
| `lib/engine/planner/vo2Onset.ts` | **L3: §5's VO2max adaptation-window onset** (CD-16/CD-22/V2-SWAP-*), and `vo2MaxOnsetDeadlineWeekN`, the **single owner of §5's deadline arithmetic** — `vo2MustOpenBuild` used to recompute it (B4j); § L3 below |
| `lib/engine/planner/volumeQualitySplit.ts` | **L3: §2's V1 volume-quality stimulus split** — a week introducing intensity holds volume flat, two triggers (first quality, first VO2max — CD-16), plus `RAMP-PRODUCER-01`'s forward re-anchor. Four helpers moved with it; **nothing but the pass is exported** (B4k); § L3 below |
| `lib/engine/planner/raceEveProtection.ts` | **L3: §39 Am. 1's cross-week race-eve protection** — a Monday race's eve falls in the PREVIOUS week, which the race-week builder never touches. 📐 **0 of 39,744 cohort plans**: Monday only, and no grid has a Monday race (B4l); § L3 below. Also `easeLongRunBeforeRace` (§26 Am. 1, 2027-01-01): no long run in the 4 days before the race, which reaches Tuesday to Thursday races |
| `lib/engine/planner/easySessionBuild.ts` | **L3: the easy-session constructors** — `easyZonePair`, `easySession`, `shakeoutSession`. A SHARED owner, not exported from the pass, because all three keep callers in `ruleEngine.ts` (B4l); § L3 below |
| `lib/engine/planner/raceWeek.ts` | **L3: §77/§30/§39 Am. 1 — the whole of race week.** The first seam out of `buildWeekSessions`, and the only one of its nine that was already a function of its inputs (it returns early). 🔴 **Byte-identity is not the proof from here on** — a seam gains a parameter list, so parity is load-bearing (B4m); § L3 below |
| `lib/engine/planner/raceSessionBuild.ts` | **L3: the race session and its opening note.** A SHARED owner, not an export from the builder — `raceOpeningNote` keeps a caller in `ruleEngine.ts` (B4m); § L3 below |
| `lib/engine/planner/longRunFit.ts` | **L3: §114's "get you round" long-run fit** — the share bound, closed by §9/§40's absolute time cap. Reads SEVEN values and writes ONE, so a pure transform; the second seam out of `buildWeekSessions` (B4n); § L3 below |
| `lib/engine/planner/timeTrialStrides.ts` | **L3: §78's recalibration time trial and §28's strides** — the time trial CONVERTS a deload midweek easy run rather than adding one, so weekly volume is untouched; strides go on ONE midweek easy run, never after quality, never after the long run (Willy's bound), never inside §79's re-entry window. `applyRecalibrationTimeTrial` moved with it — one caller, inside the seam (B4o); § L3 below |
| `lib/engine/planner/sessionTypes.ts` | **L3: the week's session-type DECISION** — `decideWeekSessionTypes` returns `{ daysAvailable, includeQualityCount }`. The first seam whose output is a DECISION rather than a session or a number, which is the shape B5's explanation layer needs (B4p); § L3 below |
| `lib/engine/planner/easyFill.ts` | **L3: §9's easy-run fill** — re-derives easy volume from the slots and volume ACTUALLY left, so a quality session that failed to place returns its freed volume to the easy runs. A procedure over `sessions`/`used`: 16 values in, nothing out. ✅ It cannot see `isRaceWeek`, which makes §121's `placedKm` property stronger than it was inline (B4q); § L3 below |
| `lib/engine/planner/longRunPlace.ts` | **L3: §18 Am. 2's long-run DAY and §25/§24b/§24c/§24d/§80's long-run SESSION.** The sixth and largest seam out of `buildWeekSessions`: 195 lines, 19 values in, and it RETURNS the day because the TWO passes after it need it — quality placement and §78/§28; **not** §9's easy fill, which is never passed it. **Four session builders moved with it** — seven call sites, every one inside the seam (B4r); § L3 below |
| `lib/engine/planner/qualityCategory.ts` | **L3: §5 / §93 / §97's quality-category rotation** — `preferredQualityCategory` and `buildRotationCategories`. A SHARED owner, not an export from a seam: the volume seam, the quality seam and one site outside both all call into it, so it could not move inside either (B4s); § L3 below |
| `lib/engine/planner/qualityPlace.ts` | **L3: the week's quality session(s)** — `placeQuality`. The **eighth and last real seam** out of `buildWeekSessions`: 271 lines, **39 in, nothing out**, and it MUTATES `sessions` and `used`, which is why it went last. §36/§80/§120's taper alternation, §18 Am. 2's day, Stage B's budget swap, §21's hill exclusion, §22 Am. 3's rep pool, §8/CD-20's second session (B4u); § L3 below |
| `lib/engine/planner/weekdayCapPick.ts` | **L3: §81 Am. 4's pick on a capped weekday** — `pickWithinWeekdayCap`, `weekdayOverrunBound`. Called by `placeQuality` for both quality slots: a pick past §81's tolerance is re-selected within its own category among rows that fit, never last week's row; none fits → the normal pick stands, declared (WEEKDAY-OVERRUN-BOUND-01) |
| `lib/engine/planner/tendonOnset.ts` | **L3: §89 Am. 2's hold on the plan as delivered** — `holdTendonOnsetLongRun`. For a `hasTendonOnsetHistory` runner, after the long-run passes: the first non-deload quality week's long run is held to the last loading week's, its easy runs kept inside §9's ratio; `tendonOnsetWeekOf` reads the onset week from the plan as it stands (V2 and the quality yields move it); `boundTendonComebackLongRun` cuts the comeback week's long run (never below the pre-deload week's) and returns its `n`. `buildPlan` runs `reanchorAfterTendonOnset` (`volumeQualitySplit.ts`: bounds a comeback onset week to the week before the deload, re-anchors through the next deload) and, after a comeback cut, §45 and `reanchorAfterTendonCut`, for a non-peak onset week only (ACHILLES-QUALITY-ONSET-01) |
| `lib/engine/planner/qualityAnchors.ts` | **L3: the row-anchor predicates** — `resolveAnchorPace`, `hasMixedWorkAnchors`, `hasCvAnchoredWork`, moved out of `ruleEngine.ts` so the seam above can reach them and imported BACK by it (5 / 1 / 1 remaining call sites, comment-free). ⚠️ `invariants.ts` keeps its own copies of the latter two DELIBERATELY (B4u) |
| `lib/engine/planner/weekDistances.ts` | **L3: §9's WITHIN-week distance split** — `computeWeekDistances`. The seventh seam out of `buildWeekSessions`: 215 lines, **16 in, 6 out**, and it writes neither `sessions` nor `used`, so it is a pure transform. ⚠️ Not `composeWeekVolumes` (the per-WEEK km curve) and not `volumeQualitySplit` (a plan-level pass over that curve) — three close names, three questions (B4t); § L3 below |
| `lib/engine/explain/noteSources.ts` | **L4: the note REGISTER, not the layer** — `NOTE_SOURCES` (15 live plan-level notes with incidence, what checks each, the decision path L4 must read, the L3 owner that must emit it), `L3_DECISION_PATHS` (the 9 L3 emits), `UNCHECKED_NOTES`, `SCORECARD_ONLY_NOTES`. **Generates no note and holds no copy** — copy is the founder's delegation, surfaces the Design Board's. Population is the CORPUS, so a sixteenth note fails the build until declared (B5 step 0); § L4 below |
| `lib/engine/explain/planNoteTruth.ts` | **The notes, corrected against the FINAL weeks** — `reconcilePlanNotes(plan, input)`, called last in `buildPlan` (after `reconcileWeekdayOverrunNotes`), because §90 Am. 1's yield and the weekday cap move sessions after most notes are written. Swaps a sentence for its founder-approved variant (2026-12-05) only where the stored one is false; a true note is untouched. Mutates `plan.meta` notes and may append one coach note to the first lopsided long run; reads nothing outside the plan and the input. Judged by the B5 gate's own predicates, which share none of its helpers (`B5-NOTE-TRUTH-WORDING-01`). Also swaps the taper closer where every taper week holds within 5% of the peak and race week drops, and the returning-runner cause where the longest recent run bounds week 1 (`B5-NOTE-TRUTH-BOARD-01`) |
| `lib/engine/planner/zoneLabels.ts` | **No zone where no max HR is derivable** — `stripZonesWithoutAMax(plan)`, called in `buildPlan` just before `reconcilePlanNotes`, in `composePlanWithFoundation` on the composed weeks, and at the end of `generateBaseBuildPlan`, the maintenance handoff, `enrichPlanForRunner` and the maintenance-block route (both through the server door; `storedPlanHadZones` keeps a legacy race plan's zones). Only when `meta.hr_derived_max` is absent (§14 Am., `MAXHR-AGE-ABSENT-01`): deletes `zone: 'Zone 2'` and the ` — Zone 2` label suffix from sessions with no `hr_target`, and rewrites "Zone 2" in `detail` and coach notes to the founder's "easy, conversational" (`ZONE-TEXT-NO-ZONES-01`, seven shapes). Zone 2 only, because an effort-governed session keeps its row's zone with no HR band by design (§40b Am. 4). Mutates sessions in place; reads nothing else (`B5-NOTE-TRUTH-BOARD-01`) |
| `lib/engine/explain/noteTruthDebt.ts` | **B5's distance to its exit** — `NOTE_TRUTH_DEBT`, the number of golden-corpus plans each `NOTE_TRUTH` predicate fires on today. `noteTruth.test.ts` requires the counts to EQUAL the corpus, so a new false note fails and a fixed one must be recorded. With `NOTE_SOURCES.truth` and `NOTE_TRUTH_UNJUDGED` it is the note-truth gate (`ADR027-B5-NOTE-TRUTH-GATE`); § L4 below |
| `lib/engine/explain/weekLines.ts` | **The week-level lines the runner reads**, copy only and no imports: `TUNE_UP_LINE` (§32, stamped by `buildPlan` and `placeTuneUpClearOfRamp`, and rendered by the week card whenever `tune_up_callout` is set, so a stored retired sentence never reaches a runner), `HEAVIER_WEEK_LINE` / `HEAVIER_WEEK_COACH_LINE` by scope, `HEAVIER_SUFFIX`, `HEAVIER_WEEK_LABEL` (PLAN-NOTE-HEAVIER-WEEK-PLACEMENT-01, MULTIWEEK-RAMP-01, TUNE-UP-CALLOUT-INERT-01). Words from `docs/decisions/founder-2026-11-20-copy-approvals.md`. Reached by the browser through `lib/engine/client.ts` |
| `lib/plan/engineConsumerSurface.test.ts` | **B7's exit, gated** — a per-file RATCHET on every DEEP import of the engine from outside it (`lib/plan`, `lib/coaching`, `lib/engine`). 📐 **265 files · 937 imports · 175 modules** (2026-12-01, after `ADR027-B7-PERSISTENCE-OUT`; 266 / 942 / 177 after `ADR027-B7-PRESENTATION-OUT`, 268 / 955 / 183 after `ADR027-B7-PURITY-PAID`, 262 / 945 / 198 when the gate shipped, 266 / 967 / 200 after `ENGINE-AI-LAYER-01`, 269 / 963 / 185 after `ADR027-B7-PROMPTS-OUT`), against the two hand-named files `engineContract.test.ts` judged. ⚠️ **Read the live figure from the gate, not from this row.** Every deep import becomes public API when the engine is extracted, so this number IS B7's remaining work. Forbids nothing today; it may only fall; § B7 below |
| `lib/planWriterReach.test.ts` | **B8's mechanism, gated** — ADR-027: the retro-fix runs through the one writer, *“never a script `.update`”*. A ratchet over `lib/__fixtures__/planWriterBaseline.json`: **18 script files / 35 direct writes** listed for retirement, may shrink not grow; **the app side closed but for one declared exception** (generate-plan's enrichment backstop, 38 live firings, retirement blocked on `BROWSER-PLAN-WRITES-01`). A direct write skips seven behaviours `savePlanForUser` owns; § B8 below |
| `lib/plan.ts` → `savePlanForUser` | **The ONE plan writer** (ARCH-ENG-016). Validates (SAVE-VALIDATE-01), archives, supersedes week-keyed rows, upserts, invalidates notes, re-anchors a charity grant — and since 2026-11-30 takes a **required** `SaveConcurrency`: `{ expect_version }` for compare-and-set or `{ unchecked: <reason> }`. ⚠️ Observe-only: a mismatch records `plan_save_conflict` and **still writes** (B4b step 1); § ARCH-ENG-016 below |
| `lib/planRead.ts` → `readPlanJson`, `PlanVersion` | **The ONE read of a runner's `plans` row** (PLANS-SINGLE-NOT-MAYBE-01), now returning `version` — the stored `updated_at` — beside the plan. `fetchPlanWithVersion` in `lib/plan.ts` is the migrate-on-read sibling; `fetchPlanForUser` delegates to it, so there is still one read path |
| `lib/engine/planner/__enginePopulation.ts` | **test support** — the single owner of "every file the race-plan engine is spread across". Exists because a count pinned to one file went red on three separate relocations (§ L3 below) |
| `lib/engine/__engineBoundary.ts` | **test support** (`ADR027-B7-PACKAGE-BOUNDARY`, 2026-12-05) — the single owner of *"what is the engine, and what does a file import"* for `doors.test.ts` and `packageBoundary.test.ts`: the engine directories, the resolver (`null` for a library, `'?'` for a path that resolves to nothing tracked) and an import reader on `ts.preProcessFile`. The two gates had their own copies and already disagreed. Not engine code: it imports `typescript`, and the `__` prefix keeps it out of both gates' populations. |
| `lib/engine/planner/longRunAccess.ts` | **L3: the long-run accessor** — `longRunOf`, `longRunSessionOf`, `computeLongRunHrs`. One owner where the engine had FOUR (B4e; § L3 below) |
| `lib/engine/planner/weekdayCap.ts` | **L3: the per-day TRIM** — `applyWeekdayMinsCap`, §81/§82's weekday minutes trim. ⚠️ Not capacity's single owner: `ruleEngine.ts` hand-rolls the budget in 2 more places (`WEEKDAY-BUDGET-BYPASSERS-01`) (B4d; § L3 below) |
| `lib/engine/planner/deliveredVolume.ts` | **L3: the delivered-volume owner** — `sumWeeklyKm`, the HLD's defining property for the session placer, and `exactWeeklyKm`, the same sum before rounding (added `DELOAD-SECOND-STEP-01` for §2 Am. 4's §52 share guard; `sumWeeklyKm` rounds it, so the two cannot disagree about which sessions count). Re-exported from `ruleEngine.ts` so its 39 references are unchanged (B4c; § L3 below) |
| `lib/engine/planner/composeWeekVolumes.ts` | **L3: the week planner** — `composeWeekVolumes`, the single owner of each week's km: ramp, deloads, §2's cap and its injury tightening, the bounceback, the peak clamp, the taper step-down and §31's `compressed` verdict (B4b; § L3 below) |
| `lib/engine/readModel.ts` | typed plan accessors (ARCH-ENG-010) |

`lib/engine` is inside `ENGINE-PURITY-GATE-01`'s population: it may not import `next/`, `react`,
`@/app/`, `@/components/` or `@supabase/`.

### Operations

| Operation | Today's function | v2 response |
|---|---|---|
| `plans.create` | `runEngine` | `EngineResult` (below) |
| `plans.adapt` | `runAdjustmentEngine` | a proposed plan, its diff and its ADR-012 magnitude; the app decides whether to auto-apply or confirm |
| `checkpoint.evaluate` | `evaluateCheckpoint` | `EngineResult`; the two checkpoint refusals are codes |
| `strength.create` | `generateStrengthPlan` (`packages/strength`) | `EngineResult` over a strength plan (B6) |

Only `plans.create` has a request schema in B1 (`PlansCreateRequestSchema`). The other three get theirs in
the B-phase that serves them (B4 adapt, B6 strength); their shape is fixed here so it is not invented then.

### Request (`plans.create`)

```ts
{
  operation: 'plans.create',
  as_of: 'YYYY-MM-DD',          // REQUIRED. The date the request is evaluated at (ARCH-ENG-005)
  engine_version?: string,      // pin; an unserved version is invalid_input on `engine_version`
  input: GeneratorInput,        // strict: the 35 fields, nothing else
  options: {
    plan_start?: 'YYYY-MM-DD',  // default: the Monday after as_of
    accept_base_build?: boolean,
    acknowledged_days_warning?: boolean,
    display_units: 'km' | 'mi', // ADR-015: the caller reads the runner's units
  },
}
```

- **No `tier`.** The engine is tier-blind in v2 (ADR-027 v1.1, ADR-003). ⚠️ Today it is not: it takes
  `tier`, and 4 of 31 catalogue rows are paid-only. The HLD measured 0 output differences in 300 plans; that
  is a sample, not a proof, and removing the argument is a B4 cut-over decision measured on the scorecard.
- `input` becomes a `RunnerProfile` in L1 (B2, § L1 below). Since `ADR027-B2-PROFILE` `runEngine` builds
  one from the request alone and reads its levels, effective start km and both weeks-to-race counters from
  it. The remaining derivations (`effectiveBaseline`, `recommendFitnessLevel`, `validatePrepTime` and the
  call sites inside the producers) are `ADR027-B2B-PROFILE-ADOPTION`.
- `plan_start` and `acknowledged_days_warning` are **options, not input fields**. Today
  `acknowledged_days_warning` lives on `inputs.ts`'s internal type, and `plan_start` appears inside
  `meta.generator_input` on 29 of 123 stored rows and inside some `cohortGrid` rows.

### Response: a typed result, never a throw (ARCH-ENG-006)

| Variant | Fields |
|---|---|
| ok | `{ ok: true, plan: PlanV2, decisions: Decision[], findings: Finding[], stamps }`. `findings` holds `warn` only: a plan with an `error` finding never leaves the service |
| refused | `{ ok: false, refused: true, code, reason, levers: Lever[], offer?, requires_acknowledgment? }`. `reason` is runner-facing display copy and is never matched; `offer` is §118's get-running or staged plan, so no refusal is a dead end |
| invalid input | `{ ok: false, invalid_input: true, field, why }` |

An **engine fault** is not a result. It is a 500, and it emits a finding `engine_fault` carrying the
input hash.

### Refusal codes

| Today | v2 `code` | § | Levers |
|---|---|---|---|
| `PrepTimeError` | `prep_time` | §44 | `race_date` later; `acknowledged_prep_warning` on the warn tier |
| `DaysAvailableError` | `days_available` | §52 | `days_available` increase; `acknowledged_days_warning` on the warn tier |
| `BaseVolumeError` | `base_volume` | §111 | `accept_base_build`; `race_date` later; `current_weekly_km` |
| `LongRunReadinessError` | `long_run_readiness` | §113 | `accept_base_build`; `longest_recent_run_km` |
| `BudgetCannotClimbError` | `budget_cannot_climb` | §116 Am. 14 | `days_available` increase; `max_weekday_mins` / `day_budgets` raised. Raised on accept where the runner stated a weekday limit and the base-build ramp would never climb inside it. On a §111/§113 refusal the same levers ride as `budget` in place of `get_running`, and the refusal keeps its own reason. Body: `{ error, reason: 'budget_cannot_climb', budget: { days_available, max_weekday_mins, alternatives } }` |
| `evaluateCheckpoint` → `reason: 'checkpoint_no_base_build'` (409) | `checkpoint_no_base_build` | §116 Am. 9 | none: the stored plan is not a base build |
| `evaluateCheckpoint` → `reason: 'checkpoint_no_runs'` | `checkpoint_no_runs` | §116 Am. 9 | connect a health source; a later race |
| `InputFieldError` | not a refusal: `invalid_input`, `field` = `InputFieldError.field` | §55 | |

`REFUSAL_CODE_BY_ERROR_NAME` in `result.ts` is the map; `contracts.test.ts` fails if it stops covering
exactly `DESIGNED_REFUSAL_ERROR_NAMES`, or if a code there is missing from this table.

### HTTP mapping

| Result | Status |
|---|---|
| ok | 200 |
| refused | 422 (`checkpoint_no_base_build`: 409, a state conflict, as today) |
| invalid input | 400 |
| engine fault | 500 + an `engine_fault` finding |

⚠️ **400 for invalid input is a change, and it applies to the v2 endpoint only.** Today's
`/api/generate-plan` answers 422 for `InputFieldError` and keeps doing so; the client renders that 422.
Nothing moves until B7 puts the route behind the v2 contract.

### Versioning: four stamps on every plan the v2 engine builds

| Stamp | Meaning |
|---|---|
| `engine_version` | the planner build that made the plan |
| `rules_version` | a hash of the L2 rule catalogue (B3). The nightly verifier uses it to tell *"defect at creation"* from *"a rule changed since"*, so a doctrine change never reads as a regression |
| `as_of` | the request's evaluation date |
| `input_hash` | a hash of the validated request: `input`, `options` and `as_of` |

In Plan v2 they are the top-level `stamps`. Inside a v1 `plan_json` they travel as `meta.engine_stamps`, so
a v2-built plan stored through `savePlanForUser` keeps them. **A plan the current engine built has no
stamps**: `toV2` writes no `stamps` key and `planStamps(plan).engine` is `null`. Today's provenance fields
(`generated_at`, `generator_version`, `tier`, `enrichment`) are unchanged and read through the same accessor.

### Determinism (ARCH-ENG-005)

**Rule:** the same request, `as_of` included, returns the same plan apart from stamps. The engine reads no
wall clock.

**Today it does, in 16 places.** Measured 2026-11-21 over non-test `lib/plan`, `lib/engine`,
`packages/strength` and `lib/coaching/adjustmentEngine.ts`, comments stripped, pattern
`new Date()` / `Date.now()`. They are the known violations, held by a ratchet
(`lib/engine/contracts/determinism.test.ts`): a new one fails the build, a removed one must lower the baseline.

| Site | Kind | Note |
|---|---|---|
| `ruleEngine.ts` `vdotFor(input, now = new Date())` | **hard** in generation | the § The clock leak above. Since B2 the instant is a parameter; generation still omits it, L1 always passes `as_of` |
| `ruleEngine.ts` `applyRecalibration` → `applyVdotDiscount(…, new Date())` | **hard** | the same leak on the recalibration path |
| `weekResolution.ts` `getCurrentWeek` | **hard** | read side, not generation |
| `ruleEngine.ts` `buildRulePlanOnce` `todayOverride ?? new Date()` | default | pinned when the caller passes `today` |
| `engine.ts` `runEngine` `req.today ?? new Date()` | default | |
| `length.ts` `nextMonday(from = new Date())` | default | `planStart` defaults through it |
| `inputs.ts` `assertPlausibleBenchmark(today = new Date())`, `benchmarkCheck.ts`, `hrSaveResolution.ts`, `supersede.ts`, `slowGoalGrid.ts` | default | one each |
| `adjustmentEngine.ts` `req.now ?? new Date()` | default | twice |
| `ruleEngine.ts` `generated_at`, `baseBuildOnRamp.ts` `last_updated`, `taperRecalibration.ts` `taper_recalibrated_at` | stamp | a timestamp written into the plan |

A *default* is a hard read wherever a caller omits the argument; the only production caller of `runEngine`
omits `today`.

⚠️ **This does not contradict § The clock's "must not be fixed".** That section forbids changing what the
staleness ramp measures (how long ago the runner actually ran). ARCH-ENG-005 keeps the measure and moves
the read: in production `as_of` is today's date, so the price is the same, and it becomes an argument a
support reproduction can pin. Not built in B1 (the engine is frozen); it belongs to L1 in B2.

### L1: `RunnerFacts` and `RunnerProfile` v2 (B2, `ADR027-B2-PROFILE`)

ADR-027 v1.2 (ARCH-ENG-013/014/019) and the data dictionary (`docs/architecture/data-dictionary-runner-facts-2026-11-21.md` § 3 A–F).

**Two pure pieces and one fetcher:**

| Piece | Where | Pure? |
|---|---|---|
| `RunnerFacts` (input + `user_settings` row + observed aggregates) | `lib/engine/contracts/facts.ts` | type |
| `buildRunnerProfile(facts, { asOf, timezone, planStart? })` → `RunnerProfile` | `lib/engine/profile/buildRunnerProfile.ts` | yes: no clock, no I/O, never throws |
| `runEngine({ ..., facts? })`: `facts` is the route's `fetchRunnerFacts` result (B2b part 1). Absent means the request alone. Re-pinned to the request's `input`; its timezone resolves `as_of`. Carried only: no planner reads it before B4 | `lib/plan/engine.ts` | yes: the facts are data, read before the call |
| `aggregateObserved(rows, frame)` (windows, dedupe, validity) | `lib/engine/profile/observed.ts` | yes |
| `resolveAsOf(instant, timezone)` | `lib/engine/profile/asOf.ts` | yes |
| `runnerAge(settings, statedAge, asOf)` → `number \| null`: the runner's age from L1's one owner (`ageFact`: `birth_year`, else `date_of_birth`, else the stated age, each bounded by `VALIDITY.age`). Its own module so `lib/strava.ts`, which reaches the browser, does not carry the profile builder (`AGE-DERIVATION-SECOND-COPY-01`). Read by Strava's zone split and the strength route's masters flag | `lib/engine/profile/age.ts` | yes |
| `fetchRunnerFacts(db, userId, input, now)` (implements `AssembleRunnerFacts`) | `lib/supabase/fetchRunnerFacts.ts` | **no**: reads `user_settings`, `strava_activities`, `health_daily_samples`, `session_completions`, `run_analysis`; outside the purity gate |

**Profile v2 rules:**
- Every runner fact is `{ value, source }` or `null`. Precedence `observed` > `confirmed` (a value saved in
  Profile) > `stated` (posted with the request) > `derived` (computed by an owner). A client-computed value
  in the request is `stated`.
- **Derived fields delegate**: levels → `derivedLevelsFor`; VDOT → `vdotFor`; effective start →
  `effectiveStartKm`; weeks → `weeksBetweenLocal` (`weeks_to_race.plan`) and `weeksUntilRaceSigned`
  (`weeks_to_race.display`, the telemetry counter, kept separate); blocked days → `normaliseDays`; easy pace
  for `capacity` → `buildPaceFromVDOT` / `buildFallbackPace`. They are computed from the request exactly as
  the engine sees it.
- **Age has one owner**: `user_settings.birth_year` (age at `as_of`'s year), else `date_of_birth`, else the
  posted `age`. Resting HR: observed 7-day median > settings > request. Max HR: settings (its
  `max_hr_source` decides observed or confirmed) > request.
- **Validity bounds** (`lib/engine/profile/validity.ts`) turn an out-of-range carried value into `null` and
  list it in `data_quality.nulled`. They are data-quality bounds, not coaching numerics; physiology reuses
  §55's `INPUT_FIELD_RANGES`. A benchmark whose `time` is not a string is treated as absent, because
  `vdotFor` throws on it.
- **`as_of`** is resolved in the runner's IANA zone; unset, invalid or `UTC` gives `timezone_known: false`
  and the server's local date (what the engine used before L1).
- **`observed`** is CARRIED and read by no planner. 28-day window: logged km, longest run, run count, log
  coverage days, RHR 7-day median, latest max HR, RPE halves, fatigue counts, latest EF trend.
  **Prescribing from it is a pending Coaching Board ruling.**
- **`schedule.capacity`** (minutes per day from `day_budgets` / `max_weekday_mins`; km at the easy pace) is
  new and read by nothing yet.

**Readers today:** `runEngine` (levels, `volume.effective_start_km`, `weeks_to_race.plan`,
`weeks_to_race.display`), built with the route's facts when `/api/generate-plan` read them (B2b part 1) or
`factsFromInput(input)`, `asOf: <its one clock read>`; and **the L5 verifier** (`lib/engine/verifier`, watch-only),
which reads `levels.intensity` and `race.goal`. **`race.goal` is `coherentGoal`'s normalised goal** (a time
target with no time is a finish goal) and `race.goal_stated` is the request's (B3, 2026-11-21); a goal-dependent
check reads `race.goal`, never the raw input. ⚠️ `asOf` is the wall clock even when a caller pins `today`, because the refusal
telemetry it replaced measured the staleness ramp and `weeksUntilRaceSigned` to the wall clock.
`fetchRunnerFacts` is called by `/api/generate-plan` (B2b part 1). Gate: `lib/engine/profile/buildRunnerProfile.test.ts`
(equivalence over the golden corpus and a strided `cohortGrid` sample, as_of determinism, absence, purity),
`observed.test.ts`, `lib/supabase/fetchRunnerFacts.test.ts`.

### Plan v2

`PlanV2Schema` is **strict at every level**: top, meta, `generator_input`, week, session, phase, pre-plan
(the one opening is `v1_carry`, below).
It extends the v1 Zod objects rather than being a third schema, and `planV2.test.ts` fails if any field of
`PlanMeta`, `Session`, `Week`, `RaceResult` or `GeneratorInput` in `types/plan.ts` is not declared.

| | v1 Zod | TS type | v2 |
|---|---|---|---|
| meta keys | 61 | 118 | **144** |
| session keys | 24 | 28 | 28 |
| week keys | 18 | 18 | 18 (`badge` widened; see below) |
| `GeneratorInput` | none | 33 | 33 (+ `plan_start`, `acknowledged_days_warning` on the stored copy) |

The 83 meta keys v2 adds: **57** on `PlanMeta` but missing from `PlanMetaSchema`; **9** written only through
casts (the inventory counted 8 and missed `onramp_profile`, added 2026-11-21); **16** `GeneratorInput` keys
that `generateBaseBuildPlan`'s `...input` spread puts into a base-build plan's meta (one is
`accept_base_build`, a request-body field); and `engine_stamps`.

**Stored values v1's schema rejects, declared because they are stored** (production, 2026-11-21): `athlete`
absent on 2 live base-build plans; `handle`/`charity` `null` on 3 rows; `resting_hr: 0` on 7 archive rows
(the read model's `restingHr` returns null for it); `badge: 'key_session'` on 2 weeks of 1 archive row. 13 of 123
stored rows fail v1 `PlanSchema` today (2 + 1 live, 7 + 2 + 1 archive), each for exactly one of these;
123 of 123 parse as v2.

**One stored field is carried, not declared.** `week.race_notes` is on one week of 118 of 123 stored rows,
and RACE-NOTES-INERT-01 (Design Board, 2026-11-16) is held by `raceNotesRetired.test.ts`, which fails if any
file declares or reads it. So v2 does not declare it: `toV2` moves any week key v2 does not declare into the
opaque top-level `v1_carry`, and `toV1` puts it back. `carriedWeekKeys(plan)` names what was carried
(production: `race_notes` and nothing else), and `planV1V2.test.ts` asserts the engine's own plans carry
nothing, so a producer cannot hide a new field there.

**The adapter** (`planV1V2.ts`) is lossless and pure: v2 adds `schema_version: 2`, lifts
`meta.engine_stamps` to `stamps`, and carries undeclared week keys in `v1_carry`. Neither function parses; `parsePlanV2` validates separately, so *"the
adapter lost a field"* and *"the plan is not valid v2"* are different failures.

**The read model** (`readModel.ts`): `metaNotes` (the 16 `*_note` fields), `loadResidual` (the gate
`planRationaleNotes` applies), `planStamps`, `generatorInput`, `planKind`, `baseBuildFacts` (the keys read
through casts today), `restingHr`, `asPlanV2`. Each takes a v1 or a v2 plan. No consumer is migrated yet
(B4/B5); the gate that bans raw `plan.meta.<key>` reads lands with that migration.

### L2: the rule catalogue, its check parameters, the event vocabulary and the trigger catalogue (B3 steps 1, 2b D2/D3 and 4)

**What L2 is:** everything the engine BELIEVES, as data. No predicate, no clock, no I/O. ARCH-ENG-001 —
layers depend downward only — so **no module here may import `lib/coaching/` or `lib/plan/`**, and that
constraint is why two vocabularies moved rather than being imported from where they grew.

| Piece | Where | Pure? |
|---|---|---|
| `RULES` — the rule catalogue, **244 entries** | `lib/engine/catalogue/rules.ts` | data |
| `RuleSchema` / `Rule` / `RuleId` — the row shape, `z.strictObject` | `lib/engine/contracts/rule.ts` | type |
| `rulesSkippedBy(policy)` — the rules a caller's strictness exempts | `lib/engine/catalogue/rules.ts` | yes |
| `RUN_EVENTS` + `TRIGGER_EVALUATION_EVENTS` — the three run events | `lib/engine/contracts/events.ts` | data |
| `RUN_UNMATCHED_REASONS` — why a run produced no read | `lib/engine/contracts/runOutcome.ts` | data |
| `TRIGGER_TYPES` / `DETECTED_TRIGGER_TYPES` — the adjustment trigger vocabulary | `lib/engine/contracts/triggers.ts` | data |
| `TRIGGER_RULES` + `triggersFor(event)` — the ARCH-ENG-018 trigger catalogue | `lib/engine/catalogue/triggers.ts` | yes |
| `CHECK_PARAMS` + `checkParam(rule, name)` — a rule's own check parameters | `lib/engine/catalogue/checkParams.ts` | yes: throws on a missing parameter |

**The rule catalogue.** A row carries `id`, `principle_ref`, optional `related_refs`, `scope`, `kind`
(`hard` / `soft` / `prefer`), `config_key`, `explain`, optional `severity_note` and optional `skipped_by`.

- **A rule references its numeric and never copies it** (ARCH-ENG-003). `config_key` is a
  `{ object, path }` reference and `resolveRuleConfigKey` proves the key exists in the object it names.
  `explain` and `severity_note` are both refused by the schema if they contain a value: numbers reach copy
  through an L4 `{placeholder}` filled from a Decision.
- **`explain` is `null` on every row today, deliberately.** Explanations are B5's job on the founder's copy
  delegation; 222 placeholder sentences written at B3 would be invented copy.
- **`kind` sets severity, `severity_note` keeps a condition the registry states conditionally.** `soft` →
  `warn`, everything else → `error`; a rule whose registry row says *"error, OR warn on maintenance plans"*
  carries the stricter reading in `kind` and the condition in `severity_note` until its predicate is ported.
- 🔑 **`skipped_by` IS THE ONE LIST, and `lib/plan/invariants.ts` DERIVES `RESHAPE_SKIP_INVARIANTS` from it.**
  Strictness is a CALLER's policy, not a rule's — already settled in `validateStoredPlan.ts`, which runs one
  dispatch under three callers. Two lists with a human between them is the shape this repo keeps paying for:
  the verifier's first live shadow run read **6 of its 8 flagged plans off exactly that gap**.

📐 **244 = 192 `INV-` + 52 `S-`, AND THE DECOMPOSITION MATTERS BECAUSE TWO MODULES VERIFY THEM.**
⚠️ **243 → 244 on 2027-01-02:** `INV-PLAN-LR-NEW-TERRITORY`, §45 Am. 5 (`LR-STEP-SIZE-01`), shipped ported.
⚠️ **242 → 243 on 2027-01-01:** `INV-PLAN-DELOAD-EASY-YIELDS`, §3 Am. 3 (`DELOAD-LR-CUT-YIELD-01`), shipped ported.
⚠️ **241 → 242 on 2027-01-01:** `INV-PLAN-NO-BENCHMARK-PACES`, §136 (`PACE-GUIDE-PROVENANCE-01`), shipped ported, on its own stamp `meta.level_paced`.
⚠️ **240 → 241 on 2027-01-01:** `INV-PLAN-INJURY-RECENCY-SCOPE`, §9 Am. 3 (`INJURY-RECENCY-01`), shipped ported.
⚠️ **238 → 239 on 2026-12-17:** `INV-PLAN-STEPBACK-NOT-BESIDE-DELOAD`, §9 Am. 6 (`DELOAD-DELIVERED-REDUCTION-01`), shipped ported.
⚠️ **235 → 237 on 2026-12-13:** `INV-PLAN-ONRAMP-DELIVERED-MATCHES` and `INV-PLAN-ONRAMP-LR-SHARE`, §116 Amendment 14 (`BASEBUILD-DURATION-01`). Shipped ported; the held list is unchanged at 1.
⚠️ **234 → 235 on 2026-12-13:** `INV-PLAN-ONRAMP-LONG-RUN`, §116 Amendment 13 (`BASEBUILD-NO-LONG-RUN-01`). Shipped ported; the held list is unchanged at 1.
⚠️ **233 → 234 on 2026-12-13:** `INV-PLAN-TENDON-ONSET-EASY-HELD`, §89 Amendment 2 (`ACHILLES-QUALITY-ONSET-01`). Shipped ported; the held list is unchanged at 1.
⚠️ **232 → 233 on 2026-12-13:** `INV-PLAN-EFFORT-DISTANCE-FITS-DURATION`, §40b Amendment 5 (`S9-QUALITY-FLOOR-REACH-01`). Shipped ported; the held list is unchanged at 1.
⚠️ **237 → 238 on 2026-12-15:** `INV-PLAN-ONRAMP-PRICED`, §116 Am. 15 (`BASEBUILD-DURATION-UNBENCHMARKED-01`), shipped ported, on its own stamp `meta.onramp_priced`.
⚠️ **230 → 232 on 2026-12-12:** `S-PAIR-STRANDED` and `S-CLOCK-RECOUNT`, S10 Amendment 6 (`STRENGTH-PAIR-STRIDE-01`). Strength rules in `verifyStrength.ts`, so `PORTED_RULES` (179) and the held list (1) do not move.
⚠️ **228 → 229 on 2026-12-10:** `INV-PLAN-MASTERS-LOADING-RUN-BOUNDED`, §3 Amendment 2 (claim 7). Shipped ported.
⚠️ **227 → 228 on 2026-12-10:** `INV-PLAN-TAPER-EASY-NON-INCREASING`, §6 Amendment 3 (`COACH-READ-1027-FOLLOWUPS-01` claim 6). Shipped ported.
⚠️ **226 → 227 on 2026-12-10:** `INV-PLAN-UNBENCHMARKED-GOAL-BOUNDED`, §120 Amendment 4's third artifact
(`GOALPACE-UNBENCHMARKED-MARATHON-01`). Shipped ported; the held list is unchanged at 1.
⚠️ **225 → 226 on 2026-12-09:** `INV-PLAN-DELOAD-RETURN-RAMP`, §2 Amendment 4's third artifact
(`DELOAD-SECOND-STEP-01`). Shipped ported; the held list is unchanged at 1.
⚠️ **224 → 225 on 2026-12-08:** `INV-PLAN-HELD-LONG-RUN-BOUNDED`, §9 Amendment 4's third artifact
(`LONGRUN-SEED-01`). Shipped ported; the held list is unchanged at 1.
⚠️ **223 → 224 on 2026-12-08:** `INV-PLAN-RACE-WEEK-EASY-ORDER` is a NEW rule, §39 Amendment 2's third
artifact (`RACE-WEEK-EASY-PLACE-01`). It shipped ported, so the held list is unchanged at 1.
⚠️ **221 → 222 on 2026-11-28:** `INV-PLAN-TAPER-WEEKS-FLOOR` is a NEW rule, not a port — §49
Amendment 1's third artifact (`BLOCK-TAPER-SQUEEZE-01`). It shipped ported, so the held list was
unchanged at 9 and only the denominator moved.
🔴 **222 → 223 on 2026-11-29, AND THIS ONE MOVED THE HELD LIST TOO, 9 → 10 — the first time it has
GROWN.** `INV-PLAN-BUILD-ONE-VO2MAX` is §5 Amendment 3's third artifact
(`V5-ESCALATION-UNREACHABLE-BY-ARITHMETIC-01`); §5's one-VO2max-per-build cap had been doctrine since
2026-08-20 with **no mechanical check at all**. Unlike §49 Am. 1's, it shipped **UNPORTED**, so on that date the
verifier had no predicate for it and the cut-over gate widened by one. ✅ **Ported 2026-12-04**
(`HELD-RULE-DERIVE-01`), with no new permission.
Measured 2026-12-19, after `FOUNDER-PLAN-REVIEW-02` (§45's `INV-PLAN-LR-DELOAD-REBOUND`, shipped ported). **`PORTED_RULES` is 191, all `INV-`** — the 52 strength rules are named in
`verifyStrength.ts`, a separate entry point that does not feed `PORTED_RULES`. ⚠️ **So ADR-027's
*"222 of 223 ported"* was a SUM OVER BOTH MODULES** (now 191 + 52), and the 1 held rule is
`192 − 191`, not `244 − 243` applied to `PORTED_RULES`. Reasoning from `PORTED_RULES` against the 244
denominator gives **53 held**, which is wrong, and `heldRules.test.ts` derives the real list as
`RULES` INV ids minus `PORTED_RULES`. **Cite the family with the number.**
⏱️ **157 → 159 → 162 on 2026-11-27.** Batch 39: `DELIVERED-RAMP` and `TAPER-DELIVERED-DEPTH` left
the held list once their stated reason was re-derived — both "planner" helpers are `invariants.ts`'s
own locals. Batch 40: §28's `STRIDES-PRESENT`, `STRIDES-NO-CARRIER` and `BEGINNER-NEUROMUSCULAR`,
unblocked by a founder decision allowing two CLASSIFIERS from `neuromuscular.ts` by name — the same
class as `hasInjuryKeyword`, already allowed. ⏱ **162 → 167 on 2026-12-04** (`HELD-RULE-DERIVE-01`, batch 41):
`BUILD-ONE-VO2MAX`, `RACE-SPECIFIC-LONG-RUN`, `RACE-WEEK-SHARPENING` and `INJURY-NO-HILLS`, the last on a name
granted 2026-11-25 and never used. 🔴 **AND THAT IS TWICE THIS LEDGER HAS LAGGED THE PARAGRAPH ABOVE IT:**
code review found it at 159 against a published 162, then at 162 against a published 167. **Nothing pins the two
to each other** — `engineContractV2.test.ts` pins the paragraph's figure to `PORTED_RULES`, and this line is
prose beside it. Keep it current by hand or gate it. ⚠️ **This section published 157 and 14 while ADR-027 said 159 and 12 for part of that
commit**, which is the two-registers-with-a-human-between shape; `engineContractV2.test.ts` pins
these figures so the two cannot drift again.

**The event vocabulary.** Three events in the order a run passes through them — `run_arrived`,
`run_logged`, `run_analysed` — each carrying `evaluates_triggers` and the ruling that set it.

- **Only two evaluate triggers, and that is a RULING, not a preference** (Coaching Board 2026-11-21,
  sitting `docs/decisions/boards-2026-11-21-triggers-on-run-arrival.md`, register row in
  `coaching-rulings.md`). `run_arrived` does not: *"the evaluation event is `run_analysed`, never raw
  ingest."* The flag is DATA rather than a convention each call site remembers.
- ⚠️ **ADR-027 cites this as "§124 Amendment 1" and no such amendment exists** (verified 2026-11-26).
  The ruling is real and enforceable from the register; the principle artifact is owed as
  `S124-TRIGGER-ARRIVAL-AMENDMENT-01`. **Cite the sitting, never the amendment.**
- `run_arrived` carries `{ outcome: 'linked' | 'unmatched', reason? }`, with `reason` **required when
  unmatched and absent when linked, expressed in the type** — "unmatched with no reason" is absence written
  as a value. The reason vocabulary is read from `runOutcome.ts`; `lib/analysis/autoAnalyse.ts` re-exports
  the same object, so there is one definition and `engineTruths.test.ts` asserts **object identity**.
- 🔴 **NOTHING EMITS AN EVENT.** The names had **zero occurrences** in code before `events.ts` existed, so
  this is a first definition and not a migration. Raising `run_arrived` from the ingest route changes a
  production path and belongs to 4c / B4b.

**The trigger catalogue.** One `TRIGGER_RULES` row per trigger type: `evaluates_on`, `threshold_keys`
(symbol names), `raises`, `detected`.

- **Ten types, eight of which we DETECT.** The other two — `skip_with_reason`, `session_reorder` — are the
  runner telling us. ⚠️ **The honest count of things the product watches for is 8, not 10**
  (`ADJUST-TRIGGER-MANUAL-DEAD-01`: a dead union member became a marketing claim).
- **`threshold_keys` names SYMBOLS, never values**, resolved against `lib/coaching/constants.ts` by the gate.
  🔻 **The check is named→exists, NOT exists→named**, so an INCOMPLETE row passes; the reverse needs parsing
  the detector. Every DETECTED row must name at least one symbol, per row and not in aggregate.
- **`evaluates_on` is `never_on_arrival`, `week_close`, or a non-empty list of events** — the first two are
  ruled values and the array form is typed non-empty so an empty list cannot express them.
- 🔑 **IT HOLDS NO CONDITIONS AND NO PRIORITY ORDER, DELIBERATELY.** `lib/coaching/planAdjustment.ts` owns
  the predicates and `lib/coaching/triggerInputs.ts` is already a declared reflection of what feeds each
  one, so a third representation was the risk. The ORDER is real and load-bearing (an if-chain with early
  returns) and `triggerInputs.test.ts` **observes** it by peeling — fire, neutralise the winner, fire again.
  **The one thing most likely to drift is the one thing this layer does not copy.**
- 🔻 **Nothing evaluates it.** Wiring evaluation onto data arrival is `TRIGGERS-ON-DATA-ARRIVAL-01`, parked
  by founder decision because ARCH-ENG-018 routes its thresholds to the Coaching Board and its FREQUENCY to
  Design and the SLT.

**The check parameters** (D2/D3, Coaching Board 2026-11-22: *"tolerances become the rule's parameters in
the catalogue; row lists become a row attribute, not a list in the checker"*). One `CHECK_PARAMS` entry per
rule, holding the numbers that rule reads, plus a `note` opening `slack` or `prescription`.

- 🔑 **THEY ARE HERE AND NOT IN `GENERATION_CONFIG`, AND THE REASON IS A WRITTEN DISAGREEMENT.**
  `invariants.ts` carried the opposite argument in two places, citing CLAUDE.md's own tunability test:
  *"Enforcement tolerance (inline, not a coaching numeric — it tunes what the CHECKER flags, not what the
  engine prescribes)."* The sitting's conflict scan named only the no-benchmark paces, so it never saw that.
  Both halves hold: a tolerance is not a prescription, **and** a number written out three times with nothing
  holding the copies equal is a defect wherever it lives. The fix is ownership in the layer that reads it.
  A `GENERATION_CONFIG` key would also owe a `CoachingPrinciples` § per number (`configPrincipleSync` fails
  a new key without one), which is doctrine authoring rather than the naming the sitting ruled, against its
  own *"No value changes"* condition.
- **`slack` tunes what the checker flags; `prescription` is doctrine with no § yet.** Two entries are
  prescription — §85's over-under band and §30's shakeout RPE — and they are the set the board may adopt
  into config with a §. The gate asserts every note declares one or the other, so the two never blur.
- **A missing parameter THROWS.** A silent `0` turns every rounding artefact into a finding and a silent
  `Infinity` turns the rule off; both read as the rule working. Absence is never a value.
- 🔻 **Not a general home for every literal in a checker.** One entry per number the sitting named, and the
  gate refuses a parameter neither checker reads — the decorative-config class, three times paid for.

**The row attributes** (the other half of D3). `sized_from_steps`, `continuous_vo2` and `float_is_run` on
`SessionCatalogueRow` replace three `new Set([...])` written out in two or three modules at once.

- 🔴 **The fixed-shape list had TWO memberships: the producer's four rows against both checkers' two.** Two
  board rulings put `hm_pace_intervals` and `mp_blocks` on the producer's list deliberately, so the
  producer's was the true statement and the checkers held the stale copy. The attribute carries the four.
- ✅ **Both distance-priced rows are judged since 2027-01-01** (`CHECK-FIXED-SHAPE-DISTANCE-STEP-01`, §99 Am. 1): a distance
  step is timed at the pace shown for it. Before, it was skipped, so a 999-minute `hm_pace_intervals` raised nothing. The
  gate's last arm now fails if any fixed-shape row stops being timed.

**Readers today:** the L5 verifier reads `RULES` (severity, conditional severity, `skipped_by`);
`lib/plan/invariants.ts` derives `RESHAPE_SKIP_INVARIANTS` from `rulesSkippedBy('stored')`;
`lib/coaching/planAdjustment.ts` re-exports the trigger vocabulary. **The event and trigger catalogues have
no runtime reader at all.** Gates: `lib/engine/catalogue/catalogue.test.ts`,
`lib/engine/catalogue/triggers.test.ts`, `lib/engine/catalogue/checkParams.test.ts`,
`lib/engine/contracts/engineTruths.test.ts`, `lib/coaching/triggerProducers.test.ts`.
⚠️ **`CHECK_PARAMS` and the row attributes are the first L2 data BOTH checkers read at runtime**, so unlike
the rule and trigger catalogues this part of L2 is live rather than inert.

### L3: the block planner (B4a, `ADR027-B4A-BLOCKS`)

**What L3 is:** the delivered plan. The HLD builds it in three steps — block → week → session — and B4a is
the first: **how many weeks of base, build, peak and taper a race plan gets, and which rule bound each
number.** `lib/engine/planner/composeBlocks.ts` is the single owner.

🔑 **It is a MOVE, not a second derivation, and that is the design.** L5 is *required* to derive
everything itself, because a checker sharing the producer's code cannot catch the producer being wrong. **L3
IS the producer**, so a `composeBlocks` written beside `ruleEngine.ts`'s `computePhases` would be
`DELOAD-OWNER-01` with a layer diagram on top. `computePhases` had exactly one caller and is **deleted**;
that call site now calls L3. §97's `shortOnRamp` predicate moved with it — it was derived seven lines above
the call, had that one consumer, and selects which §91 cap binds the base, which is a phase length.

| Owns | Does **not** own, and why |
|---|---|
| The phase table: §4's order and floors, §49's authored taper, §89's shortened base, §91's week cap and foundation credit, §98's yield applied, §97's `shortOnRamp` | The §89 **gate** (it reads `peakKm` → `returningRunner` → the whole volume model: B4b) · `total_weeks` (§17, `lib/plan/length.ts`) · §98's ladder and §95 Am. 1's deload yield, which decide by REGENERATING the whole plan and measuring it, so they are the orchestrator's · `getPhaseForWeek`, which reads a phase table rather than composing one |

**Decisions (ARCH-ENG-009).** One `Decision` per phase length, plus §97's verdict and any phase dropped for
being empty. Each names the rule that bound it — tracked as the number is set, not reconstructed afterwards,
because by the end of the composition four rules could have set the same base and only the planner knows
which. `Decision.unit` gained **`'weeks'`** here: B4a is its first consumer, and a phase length written in
`null` units is absence written as a value. ⚠️ **Nothing reads the decisions yet** — L4 is B5.

**Evidence.** `verify:parity` IDENTICAL over 6,210 cases — ⚠️ **and that grid cannot see most of this
change.** It pins `today` to `planStart` and never sets `recent_quality_training`, so `early_onset` is false
and `foundation_weeks` 0 in **all** 6,210 rows: the entire `if (earlyOnset)` block is outside it
(`FOUNDATION-LONG-RUNWAY-01`'s class). 📐 So equivalence was measured directly instead, against the
pre-move function taken from `b41e3396`, over an exhaustive grid of 6 distances × 40 runways × onset × 7
foundation-week values × 4 relax rungs × 7 days-available: **94,080 cases, 0 differences**, with every branch
reached — early onset 47,040, foundation credit changing the base 34,778, the §98 yield moving it 34,398,
`shortOnRamp` 12,320, base reaching zero 8,840, taper squeezed 16,151. Falsified: widening §91's cap by one
week produced 12,748 differences. The probe is a scratch file and is deliberately **not committed** — a copy
of the old derivation living in `lib/engine/` is the duplicate this slice removed.

🔴 **One false claim was found by writing the tests, and it was in the old code's own comment.**
`computePhases` carried *"Preserves taper duration as authored"* beside its overage take-back. The take-back
never reduces the taper directly, but `taperEnd` is pinned to `totalWeeks` while `peakEnd` grows, so any
overage build and base cannot absorb comes out of the **taper**: it is the residual, not a protected block.
📐 Bounded by the §44 prep gate to exactly two producible cases, both 5K — a 5-week plan gets **no
taper phase** and a 6-week plan gets 1 against an authored 2 (shortest producible plan measured against
`generateRulePlan`: 5 weeks at 5K, 7 at 10K, 9 at HM, 11 at MARATHON, over 11 for both ultras). Filed as
`BLOCK-TAPER-SQUEEZE-01` (🏃 Coaching Board, non-blocking): whether a 5-week 5K *should* spend 2 of its 5
weeks tapering is a coaching question, not a defect to patch inside a move.

**Gates:** `lib/engine/planner/composeBlocks.test.ts` — §4's order/contiguity/coverage, §49's authored length
with the squeeze stated, §91/§98's bounds, §97's two scopes, **every phase-length decision equalling the
phase it describes** (the L4 contradiction class at its source), every `bound_by` resolving in the catalogue,
and the strangler boundary (no `function computePhases` in `ruleEngine.ts`; §97's config key named there
0 times, comments stripped first; L3 importing nothing from `lib/plan` but `generationConfig`). Each arm was
falsified. 🔻 **What the file cannot prove: that the move is faithful** — it shares the derivation. That
is what the 94,080-case probe and the suite are for.

#### B4b: the week planner (`ADR027-B4B-WEEKS`)

`composeWeekVolumes` owns **how many kilometres each week carries**. `buildVolumeSequence` had one
caller and is **deleted**; `getPhaseForWeek` moved to `composeBlocks.ts`, beside the phase table it
reads (which makes that file's B4a header line about it false, and it is corrected there).

🔴 **THE HLD SAYS *"sets volume within capacity"* AND THE SECOND HALF IS NOT BUILT.** The HLD's
own canonical-models table says why: `WeekCapacity | L1 → L3 | **Nothing; the curve never knew the
time budget**`. L1 has built `schedule.capacity` since B2 and **no planner reads it.** Reading it
would change what runners are prescribed, so it is a Coaching Board ruling, not a slice of a
byte-identical move — filed as `WEEK-VOLUME-CAPACITY-01` (🏃). **Step 2 is the curve, moved. It
does not read capacity.** ✅ **Ruled 2026-12-06 (§81 Am. 3): it never will.** Capacity is held per
day by §82's trim, which reads a day's cap through `weekdayBudgetFor`, the same owner L1 uses; every
overrun is declared. `WeekCapacity` stays carried, not read.

| Owns | Does **not** own |
|---|---|
| The ramp and its allowances (§2, returning-runner grace), deload drops and the §3 re-anchor, §2's week-on-week cap and its injury tightening, §2 Am. 3's bounceback bound, the §106 peak clamp, §6's taper step-down and race week, §31's `compressed` verdict | `start_km` / `peak_km` (the volume model) · `deload_weeks` (§87, `computeDeloadWeeks` — passed IN, never re-derived here, and a gate asserts this module never calls it) · `injury_cap_pct` · **capacity** |

**Decisions.** One `week.volume_km` per week naming the rule that **last wrote** it — three passes
write the same slot, so the binding rule is the last writer and only the planner knows which. Plus
`plan.volume_start_km` and `plan.volume_compressed`. ⚠️ **The init band has no invariant**: §2
documents both keys (`BUILD_VOL_INIT_FLOOR_VS_PEAK` / `_CEILING_VS_PEAK`) and nothing checks the
band, so the opening decision cites the ramp rule §94 cites §2 through, and says so rather than
naming a rule that does not check it.

🔻 **Two findings from reading the function, neither caused by the move.**
**(1) `recoveryFreq` was a dead parameter** — in the signature, referenced nowhere in 227 lines,
left behind when `DELOAD-OWNER-01` moved cadence out and `deload_weeks` came in. TypeScript does not
flag an unused parameter by default, so it survived every read. Dropped; the only signature change.
**(2) `phases.find(p => p.name === 'taper')!` is safe by luck, not design.** B4a proved a race plan
can have **no** taper phase (the 5-week 5K, `BLOCK-TAPER-SQUEEZE-01`), so it is `undefined` there. It
never throws only because pass 3 `continue`s on every non-taper week. Asserted in the test rather
than left to the next reader.

**Evidence.** 📐 **Exhaustive equivalence against the pre-move function from `98d227ad`: 76,032
cases, 0 differences**, every branch reached — deload drops 68,976 · injury cap 29,290 · bounceback
22,786 · peak clamp 45,086 · taper 71,712 · `compressed` 29,231 · **no taper phase 4,320** · start
below floor 25,344 · above ceiling 31,680. **Falsified three ways:** a deeper deload → 59,567
differences, a loosened peak clamp → 43,827, a loosened ramp cap → 52,177. ⚠️ The first falsification
attempt used `perl -pi -e` and the regexes did not match, so two mutations reported **0 differences
having never applied** — re-run with literal replacement and an assertion that the edit landed.
The probe is not committed, for the reason B4a's gives. `verify:parity` IDENTICAL over 6,210.
⚠️ **AND THE PARITY CLAIM WAS HALF FALSE AS FIRST WRITTEN:** I said its grid could not reach the
injury branches; it sweeps `['Knee']` and `['Shin splints']`, exactly `hasVolumeCappedInjury`'s
cohort. What it genuinely cannot reach is the **returning-runner** allowance — it never sets
`training_age`, which `isReturningRunner` requires.

⚠️ **`DELOAD-OWNER-01`'s pin had to widen, and it took two goes.**
`deloadCadence.test.ts` counted `deloadWeeks.has(` in `ruleEngine.ts` and pinned it at 6; three reads
moved, the count read 3, the arm went red. **A count scoped to one file cannot tell "three reads were
relocated" from "three cadence decisions were lost."** 🔴 My first repair was a **hand-typed
two-file list**, which code review called: a read landing in any third file would have kept it green,
so the pin no longer made a seventh site a deliberate act — the one thing it exists to do. Globbed
over `lib/` now; the total stays pinned at 6.

🔴 **CODE REVIEW FOUND SIX, ALL MINE, AND TWO WERE ATTRIBUTION DEFECTS OF THE KIND B4a HAD
ALREADY PAID FOR — ONE DAY EARLIER, FROM THE OTHER SIDE.**
**(1) The peak clamp was attributed to `INV-PLAN-PEAK-NOT-BELOW-START`, which is a FLOOR check**
("a plan never peaks BELOW where the runner already is"). Every loading week after the curve reaches
peak would have carried it, making a floor rule the most-cited binding in a long plan. 📐 **No
catalogue rule asserts a week may not EXCEED the peak target** — on the figure CLAUDE.md calls the
single most consequential in a plan. Attribution dropped to the ramp rule, the gap filed as
`PEAK-CEILING-NO-INVARIANT-01` (⚙️), and `composeWeekVolumes.test.ts`'s §106 arm is the first check of
the property anywhere. **(2) `plan.volume_start_km`'s lever was null on every FLOOR clamp**, where
the runner declaring more volume genuinely moves the number (peak 130 + declared 20 opens at 46);
only the ceiling clamp is immune. ⚠️ **And the fix was ungated — a mutation restoring the old
expression stayed GREEN**, so an arm was added and falsified. Plus: the gate cited a measurement the
record did not contain, the parity claim above, and an import left unused by the move.

#### B4c: the delivered-volume owner (`ADR027-B4C-VOLUME`)

The HLD's defining property for the session placer, made literal: *"the single owner of delivered
volume"*. `sumWeeklyKm` is that owner and now lives in L3.

🔑 **A MOVE WITH ZERO CONSUMER CHURN.** Unlike the block and week planners, this function was
EXPORTED, with **39 references across ~20 files** — `invariants.ts`, `planScale`, `cohortShape`,
`easyDistribution`, `sessionComposer` and nine suites. `ruleEngine.ts` re-exports it, so none of them
changed (the ARCH-ENG-001 precedent: `TRIGGER_TYPES` moved into L2 and `planAdjustment` kept
exporting it). The re-export is **load-bearing** — a gate asserts the two names are the same
function object, and a second a definition cannot reappear in the old home.

🔻 **WHAT THIS WAVE IS NOT.** The placer proper is `buildWeekSessions` (1,124 lines (1,250 before B4m took race week out; read after the commit)),
`applyWeekdayMinsCap` and some fifteen `apply*` post-passes, and **none of it has moved.** This is
the metric every placement rule reads — ADR-022's delivered ceiling, §82's easy trim, §52's long run.
⚠️ **No decisions:** a `Decision` records what L3 SET; this MEASURES. Emitting one would be decoration.

🔴 **THE OWNER'S OWN DOCSTRING SAID ITS PREDICATE "APPEARS THREE TIMES". IT APPEARS TWELVE,
AND MY FIRST CORRECTION SAID EIGHT.** That paragraph is the one forbidding a DRY — *"the single
owner would be the defect"* — so an undercount is the dangerous direction. 📐 Counted, **both
spellings**: `type === 'strength'` 8 times, `type !== 'strength'` 4 more. ⚠️ **The eight-figure was
mine and it was wrong by four because it counted one spelling** — code review found the negated
ones, two of them km comparisons with no race mention. **Five of the twelve sum or compare km and
never exclude the race, and not one is safe because its predicate is right:** each is safe because a
RACE WEEK is filtered one level up, by a guard written elsewhere and connected to none of them — an
early return **897 lines** before `placedKm`, a `w.type !== 'race'` filter before `exactWeekKm`, a
`w.type === 'race'` skip in `lopsidedWeek`, the same in `applyTaperLongRunCap`, and a `steppedBack`
set built from race-excluded peak weeks for `reclampPeakStepBacks`. All five verified.
⚠️ **AND I CLAIMED A SIXTH PROTECTION THAT DOES NOT EXIST:** an earlier draft said the easy fill was
also behind `!isRaceWeek`. Code review measured it false — the only nearby `!isRaceWeek` guards
§9's redistribution 548 lines away. **The early return is the SOLE protection**, and a reader who
believed in a second one could have removed it, leaving race week with no easy runs at all.
⚠️ **The divergence is the RULING, not debt:** §121 is explicitly *"DISPLAY AND TOTALS ONLY …
nothing placed in race week moves"*, so routing any of the five through the owner would change
PLACEMENT and breach the ruling's own scope. `placedKm` carried the comment *"Mirror sumWeeklyKm"*,
false in exactly the way that invites that breach; corrected. The count and all five guards are
pinned, so a thirteenth — **in either spelling** — is a deliberate act.

🔻 **A measured negative, recorded because it looks like a live defect and is not.**
`foundationBlock.ts` sums a capped deload week with `Number(x.distance_km ?? 0)`, which is
`SESSION-KM-01`'s exact shape — `?? 0` asserts "this session covered no ground", and beginners are
duration-anchored on 95.8% of sessions. 📐 **Measured: 10,206 foundation sessions across a
4×4×4×3×3×2 grid, 0 without `distance_km`, 0 weeks that would understate.**
`buildFoundationSessions` always sets it, so it is latent by construction. Not filed.

**Gates** (`lib/engine/planner/deliveredVolume.test.ts`, 9 arms, each falsified — **11 mutations**):
the re-export's identity · no second definition in the old home · the consumer population (>15 files,
`git grep --untracked`, because a tracked-only search reported the owner absent from its own
population) · the twelve-site count in both spellings · `placedKm` still omitting `race` · the five
upstream guards · the boundary · the excluded types and SESSION-KM-01's duration anchoring.
⚠️ **Two of the guard arms grepped the whole 3,744-line file and passed while the guard that mattered
was deleted** — both literals occur more than once. Bounded to their functions now, **by LINES not
characters**, because `strip` blanks comment text while preserving length, so a character window over
a commented function is mostly blanks. ⚠️ **And four falsification mutations stayed green because the
MUTATION was wrong, not the arm** — two replaced only the first of several occurrences, two added a
predicate that was not a `strength` test at all. Re-run until each went red. ⚠️ **The §121 race exclusion is deliberately
NOT re-asserted here, and that is checked rather than claimed:** removing it leaves this file 9/9
green and takes `raceNotVolume.test.ts` to 6 failed. The gate works where it was put.

#### B4d: the capacity rule (`ADR027-B4D-WEEKDAY-CAP`)

`applyWeekdayMinsCap` — §81/§82's per-day minutes trim. 4 call sites, all inside `ruleEngine.ts`,
no code outside it referenced the name.

🔴 **AND IT IS NOT CAPACITY'S SINGLE OWNER, WHICH THIS SECTION CLAIMED TWICE.** Code review
measured it: `ruleEngine.ts` hand-rolls `day_budgets?.[d] ?? max_weekday_mins` in the quality-day
selection and the easy-km ceiling, bypassing `weekdayBudgetFor`, plus two further direct cap reads.
⚠️ **That duplication has already shipped a defect** (`SHORTFALL-PINNED-DAY-BUDGET-01`). Filed as
`WEEKDAY-BUDGET-BYPASSERS-01`. **A single-ownership claim is the one thing in a move that must be
counted rather than asserted** — and I asserted it, in three places, in the same wave that found the
`sumWeeklyKm` docstring undercounting its own look-alikes by nine.

🔴 **`verify:parity` CANNOT TEST THIS FUNCTION AT ALL.** 📐 Its grid sets neither
`max_weekday_mins` nor `day_budgets` — **0 occurrences of either in `scripts/verify-parity.ts`** —
and the function's first line returns when both are absent. So across all 6,210 parity cases it
**does nothing**, and IDENTICAL reports exactly that. **Fourth wave in one day where a standing
harness came back green on a change it could not reach.**
📐 **The gate is an exhaustive equivalence diff against the pre-move function: 15,360 cases, 0
differences** (6 caps × 4 budget shapes × 4 longest-run values × race week × 8 session types × 5
durations × structured), every branch reached — trimmed 9,664 · long-run exempt 1,920 · structured
exempt 960 · floor-protected 228 · no-budget early return 640. **Falsified three ways:** a trim off
by one → 9,664 differences, the race exemption dropped → 1,280, `continue` → `break` → 384.

🔻 **THE ORDERING IS A KNOWN DEFECT AND THE MOVE DOES NOT BLESS IT.** It runs at four points, and
`S28-CAP-ORDER-01` records why that matters: §28 places its stride note in step 4 of
`buildWeekSessions` while this runs in step 5 **and can convert a quality session to easy**, so a run
that becomes stride-eligible afterwards is never offered strides. Pre-existing, at every level. The
call-site count is pinned at 4 so a fifth is a deliberate act.

⚠️ **And the look-alike count's population had to be globbed.** `deliveredVolume.test.ts` pinned the
twelve `strength` type-tests to `ruleEngine.ts` + the owner; this move took one of them to a new
address and the arm went red at 11. **Second time in one day a count pinned to one file could not
tell a relocation from a deletion.** The population is now `ruleEngine.ts` plus every L3 module.

### 📐 `WEEK-VOLUME-CAPACITY-01` — the measurement the board asked for

Produced here because this module IS the capacity logic. 135 corpus plans generated (225 refused):

| | |
|---|---|
| Runners who STATED a weekday budget | **118 of 135 (87.4%)** |
| Easy runs TRIMMED to fit | **914 session-days** |
| Overruns, all causes | **255** — long run exempt 59, structured exempt 196 |
| Overruns DECLARED (§81's note) | **255 — every single one** |
| §82 floor-protection stamped | **0** |
| Plans where it bound at least once | **intermediate 26 of 47 (55.3%)** · beginner 28 of 88 (31.8%) |

✅ **§81's promise holds exactly: 255 overruns, 255 notes.** ⚠️ **The first run of this measurement
reported 0 notes, and that was my branch ordering, not the engine** — the note was counted in an
`else` below the structured exemption, so every declared overrun on a structured session scored as an
exemption instead. The exemptions and the declaration are different facts about the same session.
🔴 **The §82 zero is NOT a sampling gap — it is arithmetically unreachable for any wizard input**:
`heldEasyMins = max(cap, min(floorKmMins, 30))` needs `cap < 30`, and the wizard's smallest budget
chip IS 30 (swept: 0 of 270 chip × floor × pace combinations). Reachable through the API, not the
product. Filed `EASY-FLOOR-DECLARATION-UNREACHABLE-01`.

🔻 **What this still does not settle, which is why `WEEK-VOLUME-CAPACITY-01` stays open.** The
board asked how often capacity binds — answered — **and whether the CURVE reading it would help.**
These numbers say the trim absorbs it 914 times and the declared overrun 255; they do not say whether
setting a lower weekly target up front would serve the runner better than trimming after placement.
That is the ruling, and it needs a comparison that does not exist yet.

#### B4e: the long-run accessor (`ADR027-B4E-LONGRUN-ACCESS`)

*"Which session is the long run of this week?"* — **one owner, where `ruleEngine.ts` had four.**

⚠️ **THIS WAS NOT THE INTENDED BRICK, AND MEASURING FIRST IS WHY IT CHANGED.** The next post-pass
slice was the long-run cap group (`applyTaperLongRunCap`, `applyLongRunStepBacks`,
`applyLongRunProgressionCap`, 289 lines — and it contains the one pass called **twice**, at `:7538`
and `:7552` with `reclampPeakStepBacks` between them). Its dependencies came first: the group calls
these accessors, which were private to `ruleEngine.ts`, and ARCH-ENG-001 forbids L3 importing the old
planner. **The dependency moves first or nothing moves.**

🔴 **EIGHT ANSWERERS, THREE SHAPES, AND MY FIRST COUNT SAID FOUR.** Two local
`const longRunOf` → `Session | null` (identical to each other), one → `{ day, session } | null`, a
module-level `longRunOfWeek` identical to it, a local `findLong` **byte-identical to it again**, a
local `lrOf` → `Session | undefined`, and **three inline `.find(sn => sn && isLongRun(sn))`
expressions**. 📐 All eight behaviourally identical — first `isLongRun` match in the session
object's own key order. **I published FOUR and code review found the other four, five of which
carried no name at all.** ⚠️ **Third count I got wrong in the same direction in one day**
(`sumWeeklyKm`'s docstring: three look-alikes → twelve; `weekdayCap`: "the only capacity reader" →
one of four). **A single-ownership claim has to be counted by SHAPE, not by name** — which is why
the gate pins the `isLongRun` use count in the old engine and categorises every survivor.
📐 All eight folded in; **29 call sites reach one owner** (counted with comments stripped — the raw line count said 23).

⚠️ **AND THE PINNED COUNT WAS WRONG ON ITS FIRST WRITING TOO — 18 from a raw `grep`, 17 after
stripping comments**, because one `isLongRun` sits inside a comment. `HOOK-RGBA-COMMENTS-01`, in the
same breath as building a gate to stop exactly this.

⚠️ **TWO LOOPS AND SIX OTHER USES ARE DIFFERENT QUESTIONS AND STAY.** `:4251` takes a max across
**every** long run in the week and `applyRacePaceSegmentDuration` processes each one — "every long
run" is not "the long run", and that they exist is evidence a week CAN hold two. Plus 11 predicates,
2 `.filter` collections, a PLAN-level first-day finder, and **one unclassified nested loop (`:7924`)
left alone rather than folded on a guess, named in the gate so it is a known gap.**

✅ **AND `verify:parity` IS GENUINE EVIDENCE HERE, WHICH IT WAS NOT FOR B4a–B4d.** These are pure
readers invoked on every week of every plan: 📐 measured, `long_run_hrs` is set on **15 of 16**
weeks of a sample HM plan, so `computeLongRunHrs` runs across essentially the whole grid. **IDENTICAL
over 6,210 therefore means something** — stated because the previous four bricks each came back
IDENTICAL on a change the grid could not reach, and the difference is the whole point.

🔻 **INSERTION ORDER IS PRESERVED AND IT IS A FRAGILITY, NOT A CHOICE.** All four copies iterated
the session object's own key order. Iterating `DAY_ORDER` would be deterministic by construction and
would answer differently for a week carrying two `isLongRun` sessions out of calendar order — a
prescription change, not a move. Recorded rather than silently "improved"; the test pins it.
⚠️ **`lib/scorecard/metrics.ts` has its own `longRunOf` and it must NOT be merged in**: it reads
`runsOf(w)`, which iterates `DAYS` in calendar order over run types only. Different question,
different layer — the same reasoning that keeps §121's look-alikes apart. It is excluded by the
one-owner gate's POPULATION (`lib/scorecard/` is outside the glob), not by a named exemption.

🔴 **AND `computeLongRunHrs` DOES NOT ALWAYS DESCRIBE THE SESSION `longRunOf` RETURNS**, which
co-locating them made visible. `longRunOf` takes the FIRST `isLongRun` session; `computeLongRunHrs`
SKIPS one with neither anchor and prices the next. On a week holding two long runs where the first is
anchorless, `week.long_run_hrs` describes a different session from the one the cap passes operate on.
⚠️ Pre-existing, and **no invariant forbids two long runs in a week**. Filed
`LONG-RUN-HRS-SECOND-SESSION-01`; not reconciled inside a move, because either reading changes a
rendered number.

**Gates** (`longRunAccess.test.ts`, 7 arms, **5 mutations all red**): the accessor's behaviour · null
rather than an invented session · hours from duration else distance at the easy pace, with absence
null not 0 (`SESSION-KM-01`) · insertion order pinned · **no NAMED implementation left in the old
engine** · **exactly one across the tracked engine** from `git ls-files` · and **the `isLongRun` use
count pinned at 17 with every survivor categorised**, because the name-based arm could not see five
of the eight.

#### B4f: the long-run cap passes (`ADR027-B4F-LONGRUN-CAPS`)

The four passes deciding how far the long run may go — §45's progression cap, §52's step-backs,
§6 Am. 1's taper ceiling, §47's ramped specificity floor. **The first post-pass group to move, and
the brick B4e existed to unblock.**

🔑 **THEY COULD NOT MOVE UNTIL THE ACCESSORS DID.** Every one called a long-run finder private to
`ruleEngine.ts` — `applyLongRunProgressionCap` had its own `findLong`, `applyTaperLongRunCap` an
inline `.find`. B4e folded eight implementations into one owner and `dur` (32 callers, the inverse of
`sessionDistance`'s own conversion) moved to that module in the same wave. **This module imports only
exported single owners; that was the precondition, and measuring it is what reordered the two bricks.**

⚠️ **THE CALL ORDER IS LOAD-BEARING AND ONE PASS RUNS TWICE:** step-backs → §45's cap →
`reclampPeakStepBacks` → **§45's cap AGAIN** → the taper ceiling. The second call is not redundant:
`reclampPeakStepBacks` re-reads the peak anchor and can lift a long run the first cap had lowered.
**The move changes none of it** — the call sites stay in `buildRulePlanOnce` until an orchestrator
owns the order. Recorded because a reader finding two calls to one pass will assume one is dead, and
`S28-CAP-ORDER-01` is this repo's standing evidence that pass ordering is where its silent defects live.
🔻 `reclampPeakStepBacks` deliberately stayed behind: it reads the peak step-back SET that
`buildRulePlanOnce` threads through several passes, so moving it means moving that state's owner too.

✅ `verify:parity` **IDENTICAL over 6,210**, and it is real evidence here — these passes run on every
race plan the grid builds.

🔴 **AND THREE ARMS WENT RED FOR A RELOCATION, WHICH IS THE THIRD TIME IN ONE DAY.** A count or a
region pinned to `ruleEngine.ts` cannot tell a move from a deletion — the one thing those pins exist
to distinguish. It happened in B4b (`deloadWeeks.has(` 6 → 3), in B4d (the `strength` look-alike count
12 → 11) and in B4f (three arms at once). **So the population stopped being re-invented per arm:**
`lib/engine/planner/__enginePopulation.ts` is the single owner of *"every tracked file the race-plan
engine is spread across"*, with `engineCode`, `engineSources` and `engineRegion` — the last searching
every engine file for a marker and **throwing when it is in none of them**, so a deleted guard still
fails while a moved one does not. ⚠️ From `git ls-files`, never `readdirSync`, and by LINES not
characters, for the reasons both of those already cost once.

🔴 **AND THE NEW SHARED OWNER SHIPPED THE 405-LINE BLIND SPOT AGAIN, IN ITS FIRST HOUR.**
`stripComments` was written block-pass-then-line-pass, so a `//` comment containing a `/*` opened a
block that blanked real code to the next `*/`. 📐 **92 code lines across 10 tracked non-test files
under `lib/`** by my measurement (code review measured 248 across 21 on a wider scope — different
method, same defect). ⚠️ **Restoring the broken version left the whole suite GREEN** — 67 arms read
through it and every one asserts what the engine CONTAINS, and a blanked window contains nothing.
**That is verbatim what `scripts/lib/strip-comments.test.py` already records for the same function in
Python**, and I reinvented it in TypeScript rather than porting the lesson. One ordered pass now,
with both declared limits asserted as cases, gated by `enginePopulation.test.ts` (9 arms) — because
the fix was otherwise **ungated**, which the restore proved.

🔴 **AND MY OWN EDIT HAD DELETED TWO OF B4e'S OWNERSHIP ARMS TWO HOURS AFTER WRITING THEM.** A
region-based replacement swallowed both; the survivor kept the ownership TITLE while carrying the
count's body, so a second named `longRunOfWeek` in `ruleEngine.ts` left every suite green. **A title
is not an assertion, and editing a test file by character offsets is the fastest way to produce
one.** Restored, re-falsified, and the shape pin now carries its 20-use breakdown (`ruleEngine.ts` 16
+ L3 4) rather than a bare number.

⚠️ Three smaller review findings, all the same shape: the SIBLING arm in `deloadCadence.test.ts`
still read raw source (half a fix reads exactly like a whole one); `deliveredVolume.test.ts` kept a
**byte-identical copy** of the stripper, which the ordering fix would never have reached; and
`engineSources` counted **itself**, whose header cites the very shapes the arms count.

**Gates:** `verify:parity` IDENTICAL · suite 871 files / 9,197 tests · property sweep 16,464 plans,
no new violations · the repaired arms re-falsified (a guard **deleted** in its new home → red · a new
finder in L3 → red · the population glob matching nothing → red · the old stripper → red · the
self-exclusion removed → red · `engineRegion` returning empty instead of throwing → red) · and the
`isLongRun` count re-pinned at **20 across the whole engine**, up from 17 **for a relocation plus a
widened population, not three new finders**.

#### B4g: the peak step-back passes (`ADR027-B4G-PEAK-STEPBACKS`)

§47's step-back re-clamp and §80's delivered-volume step-back. Second post-pass group; both call
sites stay exactly where they were in `buildRulePlanOnce`, so this is a code-ownership change and not
a sequencing one. `verify:parity` IDENTICAL over 6,210.

🔴 **B4f SAID THIS PAIR COULD NOT MOVE, AND THE REASON I GAVE WAS FALSE — WRITTEN THE SAME DAY.**
`longRunCaps.ts`'s header claimed `reclampPeakStepBacks` *"reads the peak-phase step-back SET that
`buildRulePlanOnce` computes and threads through several other passes, so moving it means moving that
state's owner too"*. 📐 It does not: `steppedBack` is a `ReadonlySet<number>` **parameter**, and
`applyPeakStepBackVolume` takes only `(weeks, pace, input)`. Both were movable all along.
⚠️ **I asserted an obstacle instead of reading the signature.** That is the day's miscount class in
the opposite direction — a claim that something is *harder* than it is costs a brick rather than
earning a correction, and nothing catches it because nothing fails. Corrected in that header too.

🔻 **THE NEXT GROUP NEEDS ITS HELPERS FIRST, MEASURED BEFORE STARTING IT.** The two note passes
(`applyV3HrEstimationNotePropagation`, `applyV7TaperRationale` — 62 lines) call `appendCoachNote`
and `firstActiveSession`, both still private to `ruleEngine.ts`. **Same precondition B4e existed
for.** ⚠️ **Both numbers here were wrong and the plan was too conservative:** `appendCoachNote` has
**SIX** call sites, not 7 (the seventh was its own declaration line), and B4h moved the helpers AND
both passes in one brick, because the passes turned out to depend on nothing else. 8 of the 10
post-passes remained at the time of writing.

✅ **AND THIS IS THE FIRST PROOF `__enginePopulation.ts` EARNS ITS PLACE.** Three gates fired for a
relocation on each of the three previous bricks. On this one **not a single count moved** — the
`isLongRun` pin, the look-alike count and the region readers all followed the code without an edit.
The only arm that fired was the contract-coverage gate asking for this section, which is its job.

#### B4h: the coach-note writer and the two note passes (`ADR027-B4H-COACH-NOTES`)

`appendCoachNote`, `firstActiveSession`, `HR_ESTIMATED_NOTE` and the two passes that are nothing but
those two — V3's estimated-HR propagation and V7's taper rationale — move to
`lib/engine/planner/coachNotes.ts`. Third post-pass group; both call sites unchanged.
`verify:parity` IDENTICAL over 6,210.

📐 **And the move is byte-identical, proven rather than asserted:** all five bodies
(`appendCoachNote`, `firstActiveSession`, `HR_ESTIMATED_NOTE`, V3, V7) were extracted from
`git show HEAD:lib/plan/ruleEngine.ts` by brace-matching and compared against the new module —
**identical in every case**, with only the `export` keyword added. That is a stronger claim than a
parity run, because it holds for every input rather than for 6,210 of them. One-off, not an arm: an
arm comparing against `HEAD` goes stale on the next commit, which is why B4a–B4d used throwaway
equivalence probes and deleted them.

⚠️ **AND IDENTICAL IS EVIDENCE FOR ONE OF THE TWO PASSES, NOT BOTH.** V7 runs on every plan with a
taper, and 📐 every plan has one (taper-week counts across 15,303 plans: 2 · 3 · 4, never fewer).
V3 needs `hr_zone_method === 'percent_of_estimated_max'`, which `hrZones.ts` returns only when
**both** `max_hr` and `resting_hr` are absent — and all 6,210 parity rows set both, so **V3 is
0 of 6,210, structurally**. Its evidence is three unit arms plus a direct measurement: remove both HR
inputs and 413 of 413 plans carry the note across 2,839 sessions. That is ADR-011's watchless
runner, a served cohort the grid cannot see. Filed `PARITY-GRID-FIXED-HR-01`.

🔴 **SEVEN THINGS APPEND TO `coach_notes`, IN FOUR DIFFERENT ANSWERS AT THE CAP.** Counted by SHAPE,
since six have no name — and ⚠️ **the first version of this section said FOUR; code review found
three more, the fourth undercount of the day in the same direction.** The answers:
`appendCoachNote` keeps the three and **drops the new note**; the positional ternary (×3 — §28's hill
strides, §28's stride conversion, `foundationBlock.ts`) **evicts slot 3** and re-appends duplicates;
§30/§77's shakeout rebuild and §28's shakeout stride note each **keep slot 0 and discard slots 1–2**;
§96's Z2 ceiling cue **inserts at slot 1**, drops slot 3 and reorders the rest.
📐 **0 of 63,188 calls have reached `appendCoachNote`'s divergent branches**, but **5,183 (8.2%)
arrive with exactly two notes**: latent, one note away, and nothing puts a third note on a session
before these appends run. Filed `COACH-NOTE-APPEND-OWNER-01`, not folded here — picking a winner
decides which coaching message a runner does not see, which is a decision and not a move.
⚠️ **Named by their RULE, never by line: this brick's own deletions moved two of the ternaries within
the hour** (3887 → 3890, 8499 → 8394), which is the one-file-pin class in prose form.

🔴 **V7's ONE-WEEK RATIONALE IS DEAD COPY, AND UNREACHABLE BY CONSTRUCTION RATHER THAN MERELY
UNMEASURED.** `taperWeeks <= 1` → *"More would risk arriving flat."* produced **0 of 15,303 plans**:
V7 returns early unless a NON-RACE taper week exists, and race week always carries `phase: 'taper'`
(0 of 3,613 otherwise), so `taperWeeks >= 2` whenever the function proceeds. Filed
`V7-SHORT-TAPER-RATIONALE-DEAD-01`. The unit arm reaches it only through a plan the engine cannot
produce, and **says so in the arm**, because an arm that exercises dead copy otherwise reads as
protecting something live.

🔴 **`DAY_ORDER` HAD FIVE DECLARATIONS, NOT TWO, AND THIS BRICK CLOSED TWO OF THEM.** ⚠️ The first
version of this section said *"two declarations and now has one"* — wrong by two, found by code
review in the same pass as the append census. Measured across `lib/plan`, `lib/engine` and
`lib/coaching`: five declarations of the same seven strings. Closed here: `ruleEngine.ts`'s
byte-identical private `Day[]` (which `firstActiveSession` needed the owner for anyway), and
`invariants.ts`'s third copy — **in a file already importing the owner as `DAY_ORDER_OWNED`**, so one
file held both, which is the shadowed-identifier class `zona-debug` catalogues. Three uses routed;
no behaviour delta, so no board. 🔻 `lib/plan/firstRun.ts` and `lib/coaching/diff/sessionDiff.ts` keep theirs
deliberately: both are `as const` TUPLES rather than `Day[]`, and `sessionDiff` derives its own `Day`
type from its tuple and re-exports it as `DIFF_DAY_ORDER`, so routing them changes types across a
public export. Filed `DAY-ORDER-COPIES-01`. ⚠️ **The census arm's population is wider than
`engineSources` on purpose:** two of the five sat in files it excludes, so an L3-scoped arm would
have reported this closed with three copies standing. `DAY_INDEX` is left alone — one declaration.

🔴 **THE GIT-BASED POPULATION MEANS A NEW MODULE MUST BE STAGED BEFORE ANY COUNT ARM IS HONEST.**
`engineSources` reads `git ls-files`, so while `coachNotes.ts` was untracked it was outside the
population and `deliveredVolume.test.ts`'s `strength` pin read **6 against 8** — a relocation into a
file the population could not see. `git add` fixed it, and the arm was right both times.
⚠️ Same shape as `stage-before-you-verify`: the check was correct and the input was not.

🔻 **The ownership arm counts DECLARERS BY FILE, not a negative match over the engine**, because the
owner's own `export function appendCoachNote` satisfies any pattern a rival would. Its population is
`ruleEngine.ts` + L3, so a rival in `invariants.ts` passes — falsified, stays green, and that is the
right boundary: L5 is required to derive independently, so an accessor of its own there is doctrine.

#### B4i: the taper's delivered depth and §4's long-run repeat ceiling (`ADR027-B4I-TAPER-DEPTH`)

§6 Amendment 2's delivered-taper re-anchor becomes `lib/engine/planner/taperDepth.ts`; §4's repeat
ceiling joins the four cap passes in `longRunCaps.ts`, because it is one — **the only pass that can
RAISE a long run**, reading §52's ratio and §6 Am. 1's taper ceiling as settled bounds. Both call
sites unchanged. `verify:parity` IDENTICAL over 6,210.

✅ **AND PARITY IS GENUINE EVIDENCE FOR BOTH, with the figures to say so:** 📐 `applyTaperDeliveredDepth`
reaches its loop on **100% of 9,182 generated plans** and §4 records an adjustment on **1,030
(11.2%)**. Bodies byte-identical to `HEAD`, proven by extraction and comparison — **except one line,
named rather than quietly dropped:** `const distKey = raceDistanceKey(raceDistanceKm)` was dead
*before* the move and was the only consumer of that import; both removed. Not the `race_pace_pct`
case, which was a ratified VALUE read by nothing; this is an unused local.

🔴 **THE REMAINING COUNT WAS WRONG, AND IT WAS MINE.** B4g and B4h both reported *"8 of the 10
post-passes remain"* and then *"6 remain"*. 📐 Enumerated from the call region instead of from a
list: there are **ELEVEN**, and `applyRacePaceSegmentDuration` (71 lines) appeared in no list I had
written. **Seven remained before this brick, five after it.** Measured dependencies at the same time,
which is what makes the next bricks orderable rather than guessed:

| Pass | Lines | Blocked on |
|---|---|---|
| `applyV2Vo2MaxOnsetTiming` | 208 | nothing |
| `applyRacePaceSegmentDuration` | 71 | nothing |
| `applyV5StimulusProgression` | 85 | — **DELETED 2026-11-29, §5 Am. 3; not ported** |
| `applyV1VolumeQualityStimulusSplit` | 52 | `flattenIntroducingWeek`, `reanchorWeekAfterTrim` |
| `protectCrossWeekRaceEve` | 47 | `DAY_INDEX`, `shakeoutSession` |

⚠️ **`exactWeekKm` IS A FOURTH WEEK-KM ACCUMULATOR AND IT STAYS.** The engine has four:
`deliveredVolume.sumWeeklyKm` (the owner), `verifyPlan.deliveredKm` and `invariants.ts`'s inline
total (both L5 deriving independently, which is doctrine), and this one. It differs twice — **it does
not round**, which is deliberate and documented (the invariant checking this pass measures unrounded,
and a producer and its checker must agree on the unit, D-16), and **it does not exclude
`type: 'race'` sessions**, which is undocumented and nothing says was chosen. 📐 Latent: **0 of 9,182
plans have a non-race week holding a `type: 'race'` session**, and the pass filters race WEEKS out
before calling it. Filed `TAPER-DEPTH-EXACT-WEEK-KM-01`; gated as a census of four, each named.

🔴 **I WROTE THE SAME HOLLOW ARM B4h SHIPPED, HOURS AFTER FIXING IT.** The "the engine must still
CALL this pass" assertion read `engineCode`, which **contains the owner**, whose own
`export function <fn>(` line matches `<fn>\(` — so it passed with **both call sites deleted**. It
reads `ruleEngine.ts` alone now, pins one call each, and was falsified by deleting the call site.
⚠️ **Knowing a trap and avoiding it are different acts**, and the gap between them was one wave.

✅ **AND ARCH-ENG-001 HAD A HOLE A RELATIVE IMPORT WALKED THROUGH.** The offender test matched
`@/lib/(plan|coaching)/…` specifiers only, so `'../../plan/ruleEngine'` — an ordinary spelling, and
relative imports are already normal inside L3 — reached the old engine with nothing to say about it.
Specifiers are resolved to the alias form before judging, and the failure names both spellings.
Falsified in both forms. ⚠️ Pre-existing, and it was the arm four hand-typed copies were consolidated
into: **consolidating a check does not widen what it can see.**

🔴 **AND THE BIGGEST FINDING OF THE BRICK IS NOT ABOUT THE BRICK: EVERY ADR-027 WAVE HAS BEEN
SHRINKING THE SWEEPS THAT GLOB `lib/plan` BY HAND.** 📐 **1,510 lines deleted (net −1,397, the file 10,846 → 9,449) from
`lib/plan/ruleEngine.ts` across B4a–B4i**, all of it landing in `lib/engine/planner/`, which was in
no hand-written population. ⚠️ **A sweep whose population shrinks reports CLEANER, never redder** —
so nothing fails and nothing warns. Two were blind: `hardcodedUnits.test.ts` (📐 **28 hits in
`lib/engine/` it had never opened**, none of them new debt — 26 are L5's ports of files already
exempt as violation messages, 2 are comparison keys) and `prescribedFieldsRendered.test.ts`, the gate
whose subject is *"the engine writes it, so something must render it"* (📐 `long_run_hrs` **6 → 10**
writer files, `weekly_km` 40 → 50, `distance_km` 66 → 78; **verdicts unchanged at 8/8 both ways — the
population was wrong, not yet the answers**).
🔑 **The falsification is the finding:** on the RESERVED arm, a planted `fueling_protocol:` producer
in `lib/engine/planner/` fires with the widened glob and **passes 8/8 GREEN with the old one** —
`run_walk_strategy`, invisible for three days while its invariant stayed green, in its new home.
⚠️ **Only one moved line revealed it, and only because it carried registered debt.** A *fix* fires
that same arm, and a move is not a fix. ✅ Gated by `lib/engine/stranglerPopulation.test.ts`, filed
and closed as `STRANGLER-SWEEP-POPULATION-01`. ⚠️ **The remaining four sweeps that mention `lib/plan`
glob `lib` whole and followed the code unaided — the right pattern was already here.**

🔑 **`longRunTimeCap` was added to the boundary allow-list, which that file calls a decision.** It is
§9/§40's single owner (`LONG-RUN-TIME-CAP-OWNER-01`) and V4 was the second of three hand-written
copies, so reading the owner is the whole point; a local re-derivation is falsified as a case.

#### B4j: §25's segment pricing, §5's VO2max onset, and one owner for the §5 deadline (`ADR027-B4J-VO2-ONSET`)

The last two post-passes with no private dependencies move. §25/§24b's segment re-pricing becomes
`lib/engine/planner/segmentPricing.ts`; §5's adaptation-window onset becomes
`lib/engine/planner/vo2Onset.ts`. Both call sites unchanged. `verify:parity` IDENTICAL over 6,210.

🔴 **AND PARITY IS GENUINE FOR ONE OF THEM AND WORTHLESS FOR THE OTHER — measured, not judged.**
📐 `applyRacePaceSegmentDuration` reaches **29,552 segmented long runs across 15,552 of 39,744
`cohortGrid` plans (39.1%)**, 22,064 of them distance-anchored and so actually re-priced, and its
trailing `long_run_hrs` recompute runs on **570,240 weeks (100%)**. 📐 `applyV2Vo2MaxOnsetTiming`
reaches **0 of 39,744**, 0 of `targetedGrid`'s 6,164 and 0 of `targetedGridExtra`'s 20 — neither of
its two adjustments appears once in any corpus. ⚠️ **An IDENTICAL run says nothing about code it
never executed**, so V2's evidence is the byte-identity of its body against `7d00af3d` (which holds
for every input, not for 6,210) plus `lib/plan/vo2maxOnsetPlacement.test.ts`'s CD-22 arm, which does
reach the unreachable branch — confirmed by breaking the arithmetic and watching that arm go red.
The swap branch itself stays inert: `V2-SWAP-INERT-01`, filed long before this brick.

🔴 **THE §5 DEADLINE HAD TWO PRODUCERS, AGREEING BY COMMENT.** `vo2MustOpenBuild`, inside
`buildWeekSessions`, carried the identical arithmetic under the note *"Mirrors
applyV2Vo2MaxOnsetTiming's arithmetic deliberately — same inputs, same answer"*. That is
`DELOAD-OWNER-01`'s shape exactly: **a sentence where a mechanism belongs.**
`vo2MaxOnsetDeadlineWeekN(totalWeeks, phases)` is the single owner now and both producers call it.
⚠️ **Only the `taperPhase` guard moved inside** (it returns `null`); every other guard stays with its
caller verbatim, because the two sites guard *differently* — V2 refuses below week 1 and records
`V2-vo2max-onset-unreachable` against the build start (CD-22), while `vo2MustOpenBuild` compares
against the build start to decide whether to construct the plan compliant in the first place. **The
NUMBER is shared; the POLICY is not.** 📐 The routed site is thoroughly reached, both ways —
`vo2MustOpenBuild` measured **true 19,872 / false 20,404** over 40,276 evaluations — so parity does
bear on the de-duplication even though it bears on nothing inside V2.

⚠️ **COUNTED BY ROLE, NOT BY NAME, and that is the only reason this was safe.**
`VO2MAX_ONSET_MIN_ADAPTATION_WEEKS` has four readers in code: the two producers above, plus
`invariants.ts` (`INV-PLAN-VO2MAX-ONSET`) and L5's `verifyPlan.ts`. **Those two are CHECKERS and are
deliberately NOT routed** — both derive the window from the PLACED sessions, and a checker that
shares its producer's predicate cannot catch the producer being wrong. Routing them would have read
as tidying and blinded two gates; an arm asserts each still reads the constant and does **not**
import the owner.

| Arm | Falsified by |
|---|---|
| one declarer per pass, **counted by FILE** | a second `function applyRacePaceSegmentDuration(` planted in `taperDepth.ts` |
| each pass still CALLED, read from `ruleEngine.ts` **alone** | deleting each call site, 1 → 0 |
| one producer of the deadline arithmetic | restoring the real pre-B4j six lines in `vo2MustOpenBuild` |
| both checkers independent | importing the owner into `invariants.ts` **as code** |
| the deadline owner's arithmetic | dropping `taperWeeks` — takes this arm *and* the CD-22 arm red |
| the population is non-empty | pointing `git ls-files` at a glob matching nothing — takes three arms with it |

⚠️ **Two of those mutations stayed GREEN on the first attempt and both were MY error, not the
check's.** One planted the owner's name in a **comment** (the arms strip comments, which is correct —
a comment naming an owner is prose, not a dependency) and one landed its edit on a *comment*
occurrence of `git ls-files` rather than the `execSync` call. **When a mutation stays green, suspect
your own mutation before the check.**

⚠️ **`catalogueLink` was added to the boundary allow-list**, which that file treats as a decision:
`catalogueRowFor` is ADR-018's single owner of the session→row join, and reading it is the point.

📐 **`lib/plan/ruleEngine.ts`: 342 deletions, 17 insertions** (committed `--numstat`; this line first said 338/14, measured pre-commit). Running total across B4a–B4j:
**1,852 deletions / 130 insertions**, the file 10,846 → 9,124 lines, a net **−1,722**. ⚠️ **And `9,125` / −`1,721` was itself off by one, corrected in B4k: two definitions either side of one subtraction.** `10,846` was a `wc -l` newline count and `9,125` a split-on-newline count, which counts the trailing empty string. The per-commit sum also read 1,848/127 because B4j measured its OWN commit before the final docs edits landed in it; the committed `--numstat` is 342/17, so the sum is 1,852/130. **`wc -l` is the definition from here on.** ⚠️ **This line first read
"1,544", which is `1,206 + 338` — built on the very figure this brick retracts.** Code review caught it.
The stale-base error is the whole point of `AUDIT-RECORD-TRUTH-01` and I committed it inside the fix. The population gate added in B4i (`lib/engine/stranglerPopulation.test.ts`) was
re-run rather than assumed, and `lib/engine/` is in both previously-blind sweeps.

### L3: §2's volume-quality split (B4k, `ADR027-B4K-VOLUME-QUALITY-SPLIT`)

`lib/engine/planner/volumeQualitySplit.ts` — §2's V1 rule: a week that introduces a new intensity
stress holds its volume flat. Two triggers, one rule: the first week carrying **any** quality
session (original §2) and the first carrying a **VO2max** session (Willy's binding condition on
CD-16). It trims EASY runs only, never the long run and never quality, and `RAMP-PRODUCER-01`
re-anchors the following week on what the runner actually ran rather than on the volume curve.

🔑 **FIVE functions moved, and the cluster is why this was the next brick of the three left.**
`applyV1VolumeQualityStimulusSplit` is the only export; `flattenIntroducingWeek`,
`trimWeekEasyToTarget` (the single trimmer both flatten paths share, on Willy's instruction
*"extend it rather than inventing a parallel rule"*), `smallestEasyKm` and `reanchorWeekAfterTrim`
each had **exactly one caller, inside the pass**, so nothing is exported and `ruleEngine.ts` imports
nothing back. ⚠️ **The first dependency count said three call sites for two of them** — the
declaration, a comment, and the one real call. **Count by what CALLS, never by what grep matches.**

📐 **Reach measured BEFORE the move, not inferred from a green parity run.** Of 39,744
`cohortGrid` inputs (1,728 designed refusals): **13,120 plans carry a V1 split (33.0%)**, **3,004
carry the re-anchor (7.6%)**, 16,444 weeks are touched, and **256 fire the second (VO2max) trigger**
on a week distinct from the first quality week. So `verify:parity` IDENTICAL over 6,210 is genuine
evidence here — unlike B4h's V3 (0 of 6,210) and B4j's §5 onset (0 across all three corpora).

⚠️ **ONE declared edit beyond `export`; the five bodies are otherwise byte-identical to
`7d00af3d`.** `type Day` was `ruleEngine.ts`'s own private copy of a union `@/lib/plan/days` already
owns, character for character, and the new module imports the owner. That is a **sliver** of
`DAY-ORDER-COPIES-01` and not its closure: `DAY_INDEX` is untouched and belongs to
`protectCrossWeekRaceEve`'s brick. An arm compares the two declarations so the copies cannot drift
apart underneath the move.

⚠️ **The declaration banner said `V1–V7` and named FIVE passes that had left.** V1 →
`volumeQualitySplit`, V2 → `vo2Onset`, V3 and V7 → `coachNotes`, V4 → `longRunCaps`; **V5 and V6**
are the two still declared in `ruleEngine.ts`. The **call-site** banner still reads V1–V7 and is
correct, because every one of those calls is still made there. 🔴 **AND THE RETITLED BANNER WAS
ITSELF WRONG ON ITS FIRST CUT, WHICH IS THE POINT RATHER THAN AN ASIDE:** it claimed "V5 is the only
one still declared" with `buildV6PrePlanGuidance` seventeen lines below it, and said "six" over a
list of five. Code review caught it. **Prose about a strangler goes stale on every brick** — B4j
shipped a comment claiming an arithmetic mirror the same commit had removed, and B4k's correction of
that habit reproduced it inside the same sentence.

| Arm | Falsified by |
|---|---|
| one declarer per cluster function, **counted by FILE** | a rival `function trimWeekEasyToTarget(` in `ruleEngine.ts` — takes two arms |
| the pass still CALLED, read from `ruleEngine.ts` **alone** | deleting the call, 1 → 0 |
| nothing but the pass is exported | `export` on `smallestEasyKm` |
| no helper is named in `ruleEngine.ts` again | importing `flattenIntroducingWeek` back, **as code** |
| the `Day` union the owner imports is the one it replaced | adding `\| 'hol'` to `days.ts` |
| the population is non-empty | pointing `git ls-files` at a glob matching nothing — takes two arms |

**Six mutations, six red, each on the arm it targeted.** Behaviour is covered end-to-end through
`generateRulePlan` by `volumeQualitySplitMessage.test.ts`, `deliveredRampDriver.test.ts` and
`invariants.ts`'s own arms, so `volumeQualitySplit.test.ts` asserts ownership and the cluster
property instead of restating it.

⚠️ **What this does not prove.** The parity grid's own V1 reach is NOT measured — the 33.0% is
the cohort grid. Byte-identity is the load-bearing proof and holds for every input rather than for
6,210. ✅ **BOTH of those are now gone:** `protectCrossWeekRaceEve` moved in B4l and
`applyV5StimulusProgression` was DELETED on 2026-11-29 by §5 Amendment 3 rather than ported.
📐 **So all TEN mutating post-passes are out of `ruleEngine.ts` — nine moved to L3, one deleted.**
⚠️ **Not "eleven", and I wrote eleven first:** `buildV6PrePlanGuidance` is still there. It sits in
the V1–V7 family but was never in the post-pass call region, because it builds the `pre_plan` block
beside `meta` and mutates no week — which is why the enumeration that produced "eleven" counted it
and the call region does not. **Derived from the code before publishing, which is the only reason the
number is right.** The next B4 step is `buildWeekSessions` (1,124 lines (1,250 before B4m took race week out; read after the commit)), which needs the Coaching
Board from the start. Originally: both
with helpers that have outside callers and so need an import-back decision, and then
`buildWeekSessions` (1,124 lines (1,250 before B4m took race week out; read after the commit)), which changes prescription and needs the Coaching Board from the
start.

📐 **`lib/plan/ruleEngine.ts`: 364 deletions, 17 insertions** (committed `--numstat`). Running
total across B4a–B4k: **2,216 deletions / 147 insertions**, the file 10,846 → **8,777** lines, a net
**−2,069** by `wc -l` at both ends. ⚠️ **Read AFTER the commit, because the first cut of this line
said 8,777 → 8,774 and 364/14 — measured before the code-review fixes added three lines to the same
commit. That is exactly the error B4j's registry row made about its own commit, and which this
brick's record was written to correct: third instance in three days.** `wc -l` after `git commit` is
the definition.

### L3: §39's cross-week race eve, and the easy-session constructors (B4l, `ADR027-B4L-RACE-EVE`)

`lib/engine/planner/raceEveProtection.ts` — §39 Amendment 1: a race's eve is protected on any
weekday, and for a **Monday** race that eve is the previous week's **Sunday**, which the race-week
builder never touches. `lib/engine/planner/easySessionBuild.ts` — `easyZonePair`, `easySession` and
`shakeoutSession`, the constructors the pass needs.

🔑 **THE CONSTRUCTORS GOT THEIR OWN OWNER RATHER THAN BEING EXPORTED FROM THE PASS, AND THAT WAS
THE ONE DECISION IN THIS BRICK.** The dependency chain is `protectCrossWeekRaceEve` →
`shakeoutSession` → `easySession` → `easyZonePair`, and **each of the three kept callers inside
`ruleEngine.ts`** (2, 3 and 2) — ⚠️ **true when written, and false for two of the three since B4r:**
`shakeoutSession` lost its engine-side callers to B4m's race-week move and `easyZonePair` lost its
last to B4r, both leaving a dead import line that nothing flags. Only `easySession` still has one.
**The decision was still right** — a constructor with any engine-side caller cannot be an export of
the pass that replaced that engine — but the count behind it is a snapshot, not a property. Exporting them from the pass would make `ruleEngine.ts` import from
the module that replaced part of it. ⚠️ **It was flagged beforehand as a new pattern needing an
architect decision, and on measurement it is not a new pattern at all:**
`lib/engine/planner/longRunAccess.ts` has been exactly this shared-owner shape since B4e. Reuse before writing, one rung down.

🔴 **PARITY'S VERDICT IS SPLIT, AND MEASURED BEFORE IT WAS QUOTED.** 📐 The three constructors
are reached hard — **66,528 shakeouts across 39,744 of 39,744 plans (100%)** and **1,890,180 easy
sessions** — so `verify:parity` IDENTICAL is real evidence for them. 📐 The **pass** reaches **0 of
39,744**, structurally: `RACE_EVE_PROTECTED_DAYS` is 1, so `indexOf(raceDay) - 1 >= 0`
short-circuits every weekday but Monday, and the grid's six race dates are all Saturdays or Sundays
(**19,872 each, 0 Mondays**). ✅ **It is NOT uncovered, and that was checked rather than assumed:**
`lib/plan/mondayRaceEve.test.ts` (MONDAY-RACE-EVE-LONG-RUN-01) drives four Monday-race runners
through `generateRulePlan`, and the tree holds **30 distinct Monday `race_date` literals** across ten
files. 📐 **Boston Marathon is a Monday** → `CORPUS-NO-MONDAY-RACE-01`.

⚠️ **TWO DECLARED SUBSTITUTIONS; all four bodies are otherwise byte-identical to `4b4a9da2`.**
`type Day` from `@/lib/plan/days` (as B4k), and **`DAY_INDEX[d]` → `DAY_ORDER.indexOf(d)`, which was
FORCED**: `DAY_INDEX` is `ruleEngine.ts`-private with three callers left behind, and ARCH-ENG-001
forbids an L3 module importing from the engine it replaces — so the choice was substitute or **copy**,
and a copy would make `DAY-ORDER-COPIES-01` worse. An arm reads both encodings off disk and compares
them, so the equivalence is asserted rather than claimed in a comment.

⚠️ **`@/lib/plan/zones` was added to the boundary allow-list**, which that file treats as a
decision: `ZoneTargets` is §14's type, the import is **type-only**, and `zones.ts` itself stays L2.
This is L3's first edge to it.

| Arm | Falsified by |
|---|---|
| one declarer per function, **counted by FILE** | a rival `function shakeoutSession(` in `ruleEngine.ts` |
| the pass still CALLED, read from `ruleEngine.ts` alone | deleting the call, 1 → 0 |
| the constructors are NOT exported from the pass | re-exporting `shakeoutSession` from `raceEveProtection.ts` |
| the forced `DAY_INDEX` rewrite is equivalent | rotating `DAY_ORDER` in `days.ts` |
| the pass carries no copy of the table | planting a `DAY_INDEX` const in it **as code** |
| the population is non-empty | pointing `git ls-files` at a glob matching nothing — takes two arms |

**Six mutations, six red first time.** ⚠️ **One arm failed on its first run for a reason worth
keeping:** the "no copy of the table" check read the raw file, and this module's own header *explains*
the substitution and so contains the word. **Searching for the hardcode finds the comment about the
hardcode** — `HOOK-RGBA-COMMENTS-01`, from the author's side. It strips comments now, as every guard
here does.

🔴 **V5 WAS THE OTHER CANDIDATE AND IT IS DELIBERATELY NOT MOVED.**
📐 `applyV5StimulusProgression` reaches its comparison loop on **32,400 of 39,744 plans (81.5%)**,
makes **85,064 comparisons**, detects **9,216 regressions** and escalates **0**. Every regression is
the same shape, `vo2max (5) → tempo (4)`; 3,888 are correctly skipped after a deload and the other
**5,328 are silently permitted** — no adjustment, no note. It computes `targetRank = prev.rank + 1`,
so the target is always **6**, and `STIMULUS_RANK` tops out at **5**. **It is unreachable by
arithmetic for that transition** — a 5→4 step targets rank 6 against a scale topping at 5 — and `STIMULUS_RANK` had no principle
(baselined debt in `configPrincipleSync.test.ts`) while nothing references `V5-stimulus-progression`.
Porting an arithmetically-dead rung and then rewriting it is double work →
`V5-ESCALATION-UNREACHABLE-BY-ARITHMETIC-01`, 🏃 **Coaching Board**.

📐 **`lib/plan/ruleEngine.ts`: 125 deletions, 5 insertions** (committed `--numstat`), the file
**8,777 → 8,657** lines. Running total across B4a–B4l: **2,341 deletions / 152 insertions**, 10,846
→ **8,657**, a net **−2,189** by `wc -l` at both ends. ⚠️ **Every figure here was read AFTER
`git commit`**, which is B4k's rule and the reason it exists: B4i, B4j and B4k each published a
number about their own commit from before it was finished.

⚠️ **What this does not prove.** The pass's own behaviour rests on `mondayRaceEve.test.ts` and
byte-identity, **not** on the parity run, and no sweep reaches a Monday race on any grid. **One
post-pass of eleven remains**, and it is V5, which needs a board sitting before it moves — so the
next brick after this is `buildWeekSessions` (1,124 lines (1,250 before B4m took race week out; read after the commit)), which also needs the board.

### L3: race week, the first seam out of `buildWeekSessions` (B4m, `ADR027-B4M-RACE-WEEK`)

`lib/engine/planner/raceWeek.ts` — §77/§30/§39 Am. 1's whole race week; `raceSessionBuild.ts` — the
race session and its opening note, a shared owner because `raceOpeningNote` keeps a second caller in
`ruleEngine.ts`. `firstAvailableDay` moved to `lib/plan/days.ts`, its family's owner
(`longRunDayFor`, `spreadDays`, `dayGap`).

🔑 **THE SEAM WAS CHOSEN ON A MEASUREMENT, AND THE MEASUREMENT IS THE DELIVERABLE.**
📐 `buildWeekSessions` is **1,124 lines (1,250 before B4m took race week out; read after the commit) in nine seams, and none of them is a function** — they are
inline blocks over **26 parameters and 146 shared locals**, mutated in sequence. The architecture pass
measured each seam's **closure surface** (parameters + earlier locals it reads), because the parameter
list is the risk rather than the line count:

| seam | lines | § | cfg | closure surface |
|---|---|---|---|---|
| preamble — types, deload inversion, §110 | 139 | 6 | 4 | **6** |
| §114 — the long run fits its week | 104 | 10 | 2 | **11** |
| which session types | 110 | 15 | 5 | 15 |
| recalibration TT + strides | 52 | 3 | 1 | 16 |
| volume distribution | 183 | 16 | 12 | 17 |
| long run placement | 196 | 13 | 2 | 22 |
| easy runs | 120 | 4 | 0 | 24 |
| **quality sessions** | **272** | **18** | 4 | **43** |
| weekday cap | 4 | 0 | 0 | 2 |

⚠️ **The weekday-cap seam is 4 lines and already one call into L3** (B4d), so it needed no brick.
⚠️ **The quality seam's 43 is not an extraction, it is a redesign**, and needs its own decision.

🔴 **BYTE-IDENTITY IS NO LONGER AVAILABLE AS THE PROOF, AND THAT CHANGES THE REMAINING PHASE.**
B4a–B4l each moved a WHOLE FUNCTION, so the body was diffed against the previous commit and shown
identical — which holds for every input, not for 6,210 cases. A seam becomes a function with a
parameter list, so the body changes by construction. What remains is `verify:parity` — **the same grid
this week proved blind to a Monday race (`CORPUS-NO-MONDAY-RACE-01`), to §5's onset (0 of three
corpora) and to V3 entirely (0 of 6,210).** Weigh an IDENTICAL run here accordingly.

⚠️ **THREE DECLARED SUBSTITUTIONS.** `DAY_INDEX[d]` → `DAY_ORDER.indexOf(d)` (forced — ARCH-ENG-001
forbids importing the engine this replaces, and a copy would add another encoding), plus `blocked`
and `distKey` recomputed from `input` through the same owners the caller uses rather than passed.
🔴 **My closure-surface figure for this seam said 6 and MISSED `distKey`:** I profiled the preamble
INCLUDING its declarations, then extracted only the branch, so a local that was *inside* the seam
became *earlier* once the seam shrank. `tsc` named all five gaps at once — which is the argument for
extracting against the compiler rather than against a scan.

⚠️ **`@/lib/plan/length`, `@/lib/plan/goalPaceReach` and `@/lib/format` were added to the boundary
allow-list**, which that file treats as a decision: `parseDateLocal` (L1's `buildRunnerProfile`
already depends on it), `RACE_OPENING_PREFIX` (the note's own marker) and ADR-015's display owner.
🔑 **Filed alongside:** `parseDateLocal` is a date utility living in a plan-length module with six
importers, and `lib/dates.ts` is its natural owner.

**THREE GATES FIRED ON THE MOVE AND ALL THREE WERE RIGHT**, which is the register-shrink class this
repo has now paid for six times:
| gate | what moved |
|---|---|
| `coachNotes.test.ts` census | a `slot-0 keep` append left `ruleEngine.ts`; the population globs `lib/engine/**` and the file was **untracked** — `git ls-files` is the population, so stage before you verify |
| `deliveredVolume.test.ts` | asserted the early return's **location** (*"897 lines away"*). **Re-aimed at the property** — the race-week path must return before `placedKm` — which is what was worth asserting all along |
| `weekdayCap.test.ts` | call sites in `ruleEngine.ts` 4 → 3, with 1 now in `raceWeek.ts`. **Total unchanged**, and the pin is split across both files so the ordering defect it guards is still covered |
| `hardcodedUnits` debt | three race-copy entries re-pathed, count unchanged at 54. **Fourth re-path for a strangler move**, and still the only gate that fires on a move carrying no other registered line |

📐 **`lib/plan/ruleEngine.ts`: 8,551 → 8,368.** `verify:parity` **IDENTICAL over 6,210**.

### L3: §114's long-run fit, and a duplicate the extraction question found (B4n, `ADR027-B4N-LONGRUN-FIT`)

`lib/engine/planner/longRunFit.ts` — §114's *"the long run fits the week it is in"*: the share bound,
closed by §9/§40's absolute time cap (`applyLongRunCap`; ⚠️ **I first wrote "§45's progression cap" in five
places — that is `applyLongRunProgressionCap`, a different export in the same file**). `applyLongRunCap`
moved to `lib/engine/planner/longRunCaps.ts`, which already
owned that family (`applyTaperLongRunCap`, `applyLongRunStepBacks`, `applyLongRunProgressionCap`,
`applyV4LongRunRepeatCeiling`); one caller stays in `ruleEngine.ts` and imports it.

🔑 **CHOSEN BY CLOSURE SURFACE, AS B4m ESTABLISHED.** 80 lines that read **seven** values and
write exactly **one** (`longKm`) — a pure transform, the cleanest shape left inside that function now
that race week (which returned early) is gone.

⚠️ **THE CUT IS AT §45's CAP, NOT AT THE NEXT BANNER.** The banner's block runs 104 lines, but its
last 24 declare `precision`, `floorDist` and `minDist`, which the seams AFTER it share. Extracting
those too would mean handing four values back into the caller's scope; cutting at `applyLongRunCap`
puts the boundary where the §114 decision actually ends.

📐 **AND THAT QUESTION FOUND A DUPLICATE NOTHING ELSE HAD.** `roundDist`, declared in the same
tail, was a **byte-for-byte re-implementation of `roundDistance`** from `sessionDistance.ts` — the
declared owner, same `DISTANCE_ROUNDING_PRECISION_KM`, same arithmetic — **already imported into
`ruleEngine.ts` with SEVEN call sites of its own**, with three call sites on the copy. `DELOAD-OWNER-01`'s
shape: a second implementation agreeing with the first by accident. Deleted, three sites repointed at
the owner, `verify:parity` **IDENTICAL over 6,210** before the seam itself moved. 🔑 **The only
reason it surfaced is that extracting a seam forces you to ask which of its locals the seams after it
depend on** — `roundDist` was one of two, and the other (`minDist`) is legitimate.

⚠️ **`applyLongRunCap` was NOT already in L3, and I said it was.** The B4m plan described this seam
as *"calls `applyLongRunCap`, already in L3"*; it was still private in `ruleEngine.ts` with two
callers. Stated here because the claim shaped the plan, not just a sentence.

⚠️ Byte-identity is not the proof here either (see `lib/engine/planner/raceWeek.ts`): the body is unchanged
statement for statement, `longKm` becomes a parameter returned rather than a mutated closure
variable, and parity is what stands behind it.

📐 **`lib/plan/ruleEngine.ts`: 8,368 → 8,282.** `buildWeekSessions` is now **1,051 lines** (I wrote 1,038 first and derived it), with
**EIGHT of B4m's nine seams left** — B4n removes exactly one, and I wrote "seven" first — and
**quality's 43-value surface still the last of them.**

### L3: §78's time trial and §28's strides (B4o, `ADR027-B4O-TT-STRIDES`)

`lib/engine/planner/timeTrialStrides.ts` — the third seam out of `buildWeekSessions`, carrying
`applyRecalibrationTimeTrial` (66 lines) with it because that helper had **exactly one caller, inside
the seam**. Nothing left behind, nothing imported back.

🔑 **Closure surface TWELVE. I said 12, "corrected" it to 11, and 12 was right** — the scan had
two defects that cancelled: its parameter regex required `?` or `:`, so a DEFAULTED parameter
(`excludeHighTissueStress = false`) was invisible, and it counted an earlier local by NAME even
where the seam RE-DECLARES it, so a shadowed `s` read as external.

📐 **THE PUBLISHED SEAM TABLE IS THEREFORE RE-MEASURED, AND SIX OF SEVEN ROWS MOVE:** preamble 6 ·
which-types **11** (was 15) · volume **16** (17) · long run **19** (22) · easy **23** (24) ·
**quality 38** (43) · cap 2. ✅ **The ordering conclusion survives** — quality is still far the
largest and still a redesign; which-types is now the next cleanest. ⚠️ **An instrument used to
choose three seams was wrong in both directions**, and only survived because the gaps were small
next to quality's. ⚠️ **Same class as B4m's `distKey`,
from the other direction: the surface moves as the seam's boundaries move**, so it has to be
re-measured against the exact cut rather than against the banner block.

🔴 **AND `tsc` DEFINED THE SIGNATURE, FOR THE SECOND BRICK RUNNING.** I hand-wrote the parameter
types and four were wrong: `PhaseType` is `ruleEngine.ts`-local (it aliases `GeneratorPhase`),
`longDay` is `Day` not `Day | null` (the caller defaults it to `'sun'`), `input` needs the whole
`GeneratorInput` because the strides branch reads `injury_history`, and `FitnessLevel` lives in
`fitnessAssessment`, not a `fitness` module. **Extract against the compiler, not against a scan** —
B4n's lesson, and it paid again immediately.

⚠️ **Two ALLOWED entries, each a decision:** `@/lib/plan/neuromuscular` (§28's own owner —
`strideCarrierDay`, `neuromuscularLabel`, `neuromuscularNote`, `isDayAfterLongRun`) and
`@/lib/plan/fitnessAssessment` (`FitnessLevel`, **type-only**; §79's assessor stays L2). ✅ **The
boundary arm widened in B4m caught both on the first run.**

⚠️ Byte-identity is not the proof (see `lib/engine/planner/raceWeek.ts`); `verify:parity` **IDENTICAL over
6,210**, with the caveat that grid carries. One `hardcodedUnits` debt entry re-pathed, count
unchanged at 54 — **the fifth re-path for a strangler move.**

📐 **`lib/plan/ruleEngine.ts`: 8,283 → 8,146.** ⚠️ This line said **8,171** — the figure before B4o's own
code-review fixes shrank the file further in the same commit. B4o's commit message, build-log entry and
both state blocks all say 8,146; **this contract line was the only one left behind**, which is the same
pre-commit-measurement class recorded three times today. `buildWeekSessions` and its seam count are stated
in the state blocks, read after the commit.

### L3: the week's session-type decision (B4p, `ADR027-B4P-SESSION-TYPES`)

`lib/engine/planner/sessionTypes.ts` — the fourth seam out of `buildWeekSessions`, and the cleanest
left on the **corrected** surface table (B4o re-measured which-types at **11**, published as 15).

🔑 **THE FIRST SEAM WHOSE OUTPUT IS A DECISION.** 110 lines that read eleven values and declare
**thirteen** locals — of which only **six** are read downstream, and two of those (`sessions`, `used`)
are the accumulators the rest of the function builds into and the caller initialises. So the return is
`{ daysAvailable, includeQualityCount }`: how many days this week has, and how many quality sessions
it gets. 🔑 **That is the shape B5's explanation layer needs** — *"why does this week have one
quality session"* is answerable from the decision plus its reasons, and is **not** answerable from the
finished week, which is the gap `CAT-DEPTH-01` and `INPUT-EFFECT-01` are both filed against.

⚠️ **`qualityCountInPeak` is a LEGACY ALIAS and the code says so** (*"legacy variable name for
downstream"*): assigned `includeQualityCount` verbatim. Kept at the CALL SITE rather than collapsed,
because collapsing touches downstream references and that is not an extraction.

✅ **ONE DECLARED SUBSTITUTION, AND I CHECKED IT WAS NOT A DUPLICATE FIRST.**
`hasVolumeCappedInjury(input)` → `hasVolumeCappedInjuryHistory(input.injury_history)`. The private one
is **not** a duplicate of the owner — it is a deliberate adapter under `INJURY-GUARD-PREDICATE-01`
that delegates to exactly this function so the producer and four checkers cannot hold different ideas
of §12's scope ('Shin splints' vs 'shin_splints' having already happened). Calling the owner directly
is what the adapter does, one hop fewer, and it keeps L3 off a `ruleEngine.ts` private.
📐 **Checked because `roundDist` in B4n WAS a duplicate** — the extraction question asks the same
thing of every helper and the answer is not always the same.

⚠️ **`tsc` corrected the signature for the third brick running:** `distKey: string` is too loose and
must be `RaceDistanceKey`, or the `[1, 0]` taper-shape lookup is an implicit `any`.

⚠️ Two ALLOWED entries, each a decision: `@/lib/plan/injuryScope` (§2/§12's scope owner) and
`@/lib/plan/qualityCeiling` (the per-level ceiling's single owner).

📐 **`lib/plan/ruleEngine.ts`: 8,146 → 8,048.** `verify:parity` **IDENTICAL over 6,210**.

### L3: §9's easy-run fill, and the plan's own metric corrected twice (B4q, `ADR027-B4Q-EASY-FILL`)

`lib/engine/planner/easyFill.ts` — the fifth seam out of `buildWeekSessions`.

🔴 **SURFACE ALONE RANKS WRONG, BECAUSE IT IGNORES WHAT A SEAM RETURNS.** Re-measured with the
return shape alongside it:

| seam | lines | in | out |
|---|---|---|---|
| 0. volume | 215 | 14 | **9** |
| 1. long run | 196 | 19 | 2 |
| **4. easy (this)** | **119** | **16** | **0** |
| 2. quality | 272 | 37 | 0 |

📐 **Seams 2 and 4 need NOTHING downstream** — they are procedures over `sessions`, like
`lib/engine/planner/timeTrialStrides.ts`, so their high surface is input-only. **Volume's surface of 14 hides a
NINE-value return shape**, which makes it harder than easy despite looking easier: the opposite of
the order B4m published.

🔴 **AND THE BANNER BOUNDARIES ARE NOT THE SEAM BOUNDARIES.** Measured by banner this seam read
**22** values; cut where the easy fill actually ends it reads **16**. The difference is B4o's own
`applyTimeTrialAndStrides` call, which sits after the fill inside the same banner and drags `phase`,
`isDeload`, `isRaceWeek`, `longDay`, `fitness` and `excludeHighTissueStress` into the count.
**A seam's boundary moves as earlier bricks land, and the number moves with it.**

⚠️ **SO THE SURFACE NUMBERS ARE AN UPPER BOUND AND `tsc` IS THE MEASUREMENT.** The scan has four
known defects, every one found by using it:
1. a parameter with a **default** was invisible to its regex (B4o);
2. enclosing locals tracked **by name, no scope analysis**, so a re-declared name read as external (B4o);
3. a short **arrow-function parameter** matching an earlier name is counted (`s`, from `.reduce((sum, s) => …)`);
4. **destructured declarations are invisible** — which is how B4p's own `daysAvailable` went missing
   from this seam's count until `tsc` named it.
🔑 It also reports **reads, not writes**: `easyKm` is REASSIGNED by this pass, and 0 references
survive the cut, so it became a local. **The scan RANKS; the compiler MEASURES** — it has corrected
the signature on all five seam bricks.

✅ **TWO EXISTING ARMS FIRED AND BOTH WERE RIGHT**, and re-aiming one made it stronger.
`deliveredVolume.test.ts` guards §121's ruling that `placedKm` must NOT exclude the race (*"DISPLAY
AND TOTALS ONLY — nothing placed in race week moves"*), and the *"no `!isRaceWeek` guard of its own"*
property. Both read `ruleEngine.ts`; `placedKm` moved here. 🔑 **Pointed at `easyFill.ts` the second
property is stronger than it was inline: this module cannot see `isRaceWeek` at all, because it is
not one of its parameters.** The order assertion is now *the early return precedes the `fillEasyRuns`
call*, which is the property rather than an address.

⚠️ ALLOWED gains `@/lib/plan/easyDistribution` (`waterFillEasyKm`, §9's easy-volume distributor).

📐 **`lib/plan/ruleEngine.ts`: 8,048 → 7,935.** `verify:parity` **IDENTICAL over 6,210**.

### L3: §18 Am. 2's long-run day and §25/§24b/§24c/§24d/§80's session (B4r, `ADR027-B4R-LONGRUN-PLACE`)

`lib/engine/planner/longRunPlace.ts` — the **sixth** seam out of `buildWeekSessions`, and the largest
yet to move.

🔑 **FOUR SESSION BUILDERS MOVED WITH IT, and the census is the reason they are PRIVATE here** rather
than a shared owner like `easySessionBuild.ts`: `longSession` 3 call sites, `raceSpecificLongRunSession`
2, `fiveKTenKPeakLongRunSession` 1, `finishGoalPeakLongRunSession` 1 — **seven, every one inside the
seam.** Nothing left behind, nothing imported back.

🔴 **THE PUBLISHED `out` FIGURE FOR THIS SEAM WAS 2 AND THE HONEST FIGURE IS 1, which is the ranking
metric wrong a THIRD time** — after B4q found it blind to the return shape and blind to the banner
boundary. `easyFill.ts` mutates `sessions` AND `used` and is recorded as **0 out**; this seam mutates
the same two and returns `longDay`, so under its own convention it is **1**. The 2 counted a mutation
on one row and not on the other. 🔑 **A metric is only comparable if the convention is applied the
same way to every row** — and this one has now been corrected once per brick that used it.

| seam | lines | in | out |
|---|---|---|---|
| **1. long run (this)** | **195** | **19** | **1** |
| 0. volume | 215 | 14 | 9 |
| 2. quality | **280** | 37 | 0 |

🔴 **AND TWO MORE FIGURES IN THAT TABLE WERE WRONG, BOTH INHERITED AND NEITHER RE-DERIVED.** Long run
is **195** lines banner-to-`used.push`, not 196 — the 196 counted the trailing blank. Quality is
**280** banner-to-banner (`2519`–`2798`), not the 272 published three times; the pre-move boundaries
gave 280 as well (`2899`–`3178`), so **272 was never a measurement of anything**. 🔑 **Four of this
one table's cells have now been corrected on four consecutive bricks.** Volume's 215 and both `in`
figures re-derive clean.

📐 **`tsc` confirmed 19 parameters and every one is READ — but my first count was prose, not code.**
Counted with `//` comments stripped, which is the only honest way when a parameter is called `pace`
and the block above it says "pace" eleven times: `pace` 16, `sessions` 13, `weekN` 9, `longKm` 9,
`metric` 7, `zones` 7, `distKey` 6, `input` 5, `phase` 4, `isDeload` 3, `phases` 2, `goalPace` 2,
`intensityFitness` 2, `catalogue` 2, `tier` 2, `used` 1, `deloadWeeksSet` 1, `blocked` 1,
`isFinishGoalPeakLongRun` 1. **Zero-read: none.** The figures I published first were wrong on 7 of 19
because they counted comment prose; the CONCLUSION — all 19 read, none decorative — survived, which
is exactly how a wrong number stays in a record. **The scan RANKS; the compiler MEASURES** — sixth
brick running.

⚠️ **TWO DECLARED SUBSTITUTIONS, both forced by ARCH-ENG-001, both stated in the module header.**
`Tier` is declared in `ruleEngine.ts` itself, which L3 may not import, so the union is written out —
and the cost is named: a fourth tier added there without touching this file would widen it silently.
`SessionCatalogueRow` is named from `sessionCatalogueData.ts`, a **coaching-doctrine file**, TYPE-ONLY;
the catalogue DATA arrives as a parameter, as it always did. Same shape as the `@/lib/plan/zones`
entry (B4l): the type crosses, the owner stays L2.

🔴 **ONE COMMENT DELETED RATHER THAN CARRIED, BECAUSE IT WAS FALSE.** Above the §25 Am. 2 window the
engine said *"PROTOTYPE (distance-split sitting) … Env-gated so both are measurable"* — **there is no
env gate in that block and there never was**; the prototype landed as the only behaviour. B4n's
precedent: a false sentence carried across a file boundary reads as doctrine in its new home.

✅ **A DEAD IMPORT WOULD HAVE BEEN INVISIBLE, AND TWO WERE CHECKED FOR.** `noUnusedLocals` is off, so
after the cut `longRunDayFor` and `easyZonePair` were each left with exactly ONE reference in
`ruleEngine.ts` — their own import line. Both removed. B4q's fifth-dead-import finding is why the
check now runs on every seam rather than waiting for review.

⚠️ ALLOWED gains `@/lib/coaching/zoneRules` (`zoneStringFromZoneKeys`, §14's zone-key→string owner,
shared with `invariants.ts`) and `@/lib/plan/sessionCatalogueData` (type-only). ✅ **Both falsified by
removal**: the arm names `lib/engine/planner/longRunPlace.ts → @/lib/coaching/zoneRules` and
`… → @/lib/plan/sessionCatalogueData` respectively, so neither entry is decorative.

📐 **`lib/plan/ruleEngine.ts`: 7,935 → 7,560.** `verify:parity` **IDENTICAL over 6,210**.
🔴 **AND 7,555 IS WHAT THIS LINE SAID FOR AN HOUR.** I measured it after the edits and published it after the
code-review round, which added five comment lines to the same file. B4n recorded that *a commit message cannot
carry a number derived after the commit it is part of*; this is the mirror — **a number derived before the review
round is not the number that shipped.** Measure after the last edit.

### L3: §5/§93/§97's quality-category rotation (B4s, `ADR027-B4S-QUALITY-CATEGORY`)

`lib/engine/planner/qualityCategory.ts` — **a shared OWNER, not a seam**, and the first of two bricks
for the volume seam.

🔑 **WHY IT IS ITS OWN BRICK.** The volume seam calls `preferredQualityCategory` for `primaryCat`;
**the quality seam calls it too**, 184 lines later; and `buildRotationCategories` has a third caller
outside both. So it cannot move INSIDE either seam — it has to be an owner both import, which is the
`easySessionBuild.ts` / `raceSessionBuild.ts` pattern (B4l, B4m) and a decision of its own. 204 lines
of ratified §5/§93/§97 rotation plus a 212-line seam in one commit is two jobs.

✅ **BYTE-IDENTITY IS AVAILABLE AGAIN, for the first time since B4m.** Every brick since has been a
SEAM — code that gains a parameter list, so its body changes by construction and only `verify:parity`
can speak for it. This is a whole-function move; the three declarations are byte-for-byte what
`git show` holds and the diff proves it directly. `MIDWEEK_QUALITY_LADDER` moves whole and stays
unexported, because its only two reads are inside `buildRotationCategories` — censused, not assumed.

⚠️ ALLOWED gains `@/lib/plan/planSignatures`, a **coaching-doctrine file** and a **VALUE** import, not
type-only. Same class as `@/lib/plan/generationConfig` — ARCH-ENG-003's *"L2 config that a rule
REFERENCES"* — and L5's `lib/engine/verifier/verifyPlan.ts` already imports the same constant. ✅ Falsified by
removal: the arm names `lib/engine/planner/qualityCategory.ts → @/lib/plan/planSignatures`.

### 📐 And the volume seam's own published figures were wrong in BOTH directions

Measured while planning the brick, before writing any of it:

| | published | measured | why it was wrong |
|---|---|---|---|
| lines | 215 | **212** | never re-derived |
| in | 14 | **16** | 🔴 `daysAvailable` and `includeQualityCount` are **destructured** from `decideWeekSessionTypes` — the scan's own documented defect #4, **the same two names it hid from the easy-fill count, one seam later** |
| out | 9 | **9, but only 6 are products** | `minRatio` and `precision` are single reads of a `GENERATION_CONFIG` constant and `minDist` is one call to `sessionFloorsFor`; they are declared inside the banner and are not outputs of anything |

🔑 **So the figure that made volume look like the hardest remaining seam — "nine out" — counts three
values the seam does not produce.** The genuine return is `longKm`, `easyKm`, `qualKmPerSession`,
`qualKmPrimary`, `isFinishGoalPeakLongRun` and `peakWeeksTotal`. **FIVE cells of this one table have
now been corrected on five consecutive bricks**, which is the measurement being rebuilt by use rather
than by design.

### 🔴 A dead declaration leaves no trace here, and nothing looked (`GUARD-UNUSED-DECL-01`)

`tsconfig.json` has **`noUnusedLocals` off**, `verify:hooks` is eslint react-hooks only, and
`tsc --noEmit` is silent about an import nobody reads. ADR-027's strangler **creates dead
declarations by construction** — every brick moves a function and orphans whatever only it used.

📐 **Run as a census with the flag that already existed: 17 in `ruleEngine.ts`, of which ONE was this
brick's own move, and 332 repo-wide.** ⚠️ **B4r's remedy was a hand-rolled one-reference grep over the
two names I happened to expect** — a check whose population is the names you remember is not a check.
B4s deleted **11 import diagnostics** (12 names — only the `maxHrGuard` line is a `TS6192`, which covers a
whole declaration) **plus `DAY_INDEX`**, which is 12 diagnostics in all: `ruleEngine.ts` **17 → 5** under
`--noUnusedLocals`. 🔴 **"12 import diagnostics (14 names)" is what this line said and it cannot reconcile with
17 → 5** — code review caught it; the 12 is the TOTAL cut, `DAY_INDEX` included.
⚠️ **AND THE CENSUS ITSELF WAS NARROWER THAN THREE RECORDS CLAIMED: `--noUnusedLocals` DOES NOT COVER
PARAMETERS.** This section, the baseline's own reason field and CLAUDE.md all said it did. Adding
`--noUnusedParameters` costs **32 more declarations (320 → 352, 131 → 137 files)** and makes the claim true,
which is the better repair: retracting it would have left the gap and merely stopped lying about it. Under both
flags `ruleEngine.ts` is **6** — the sixth is `hasInjury`'s own `input`, dead because `hasInjury` is.
The six that remain are two dead FUNCTIONS, a dead member of a `ctx` object type, and two dead locals, filed as
`ENGINE-DEAD-DECLS-01` because `hasInjury` is **named in seven comments across six files as the live
producer-side predicate**.

✅ **`npm run check:unused`, in `verify:ci`**, a per-file ratchet over
`lib/__fixtures__/unusedDeclBaseline.json` (**352 across 137 files**). Per FILE, never a total, so a new dead
import cannot hide behind a deletion elsewhere. 🔴 **FOUR REFUSAL ARMS, THREE OF THEM ADDED BY CODE REVIEW
AFTER IT FALSIFIED THE FIRST CUT:** an unparseable or unknown diagnostic (which fired on the very first run, on
a `TS6198` the code list did not know); **a FATAL compiler exit, which `|| true` had been discarding — one
diagnostic fed in against the real 320-entry baseline printed `✓ 131 file(s) improved` and exited 0, so a
compile that DIED read as a tree that got better**; **an ABSENT baseline, which silently became `{files:{}}`
and disarmed the zero-diagnostic arm** (`test-hooks.sh` already records that state as *the one state in which a
gutted suite passes*); and **a baselined file missing from `--listFiles`**, because a file that was not
compiled has no count, only an absence. 🔻 **It will not see an unused EXPORT**, printed every run: both flags
are module-scoped.

### ✅ And an existing arm fired on its own instruction

`raceEveProtection.test.ts` carried an equivalence arm comparing B4m's `DAY_ORDER.indexOf(d)`
substitution against `ruleEngine.ts`'s private `DAY_INDEX` table, with the message *"ruleEngine.ts no
longer declares DAY_INDEX: close DAY-ORDER-COPIES-01 and drop this arm"*. Deleting `DAY_INDEX` fired
it. 🔑 **Inverted rather than dropped, which is strictly stronger:** the old arm asserted the two
encodings AGREE; it now asserts there is only one, so they cannot disagree. ⚠️ **Its instruction was
half right** — `DAY-ORDER-COPIES-01` tracks `DAY_ORDER` TUPLE declarations, two of which stand
deliberately, and `DAY_INDEX` was the sixth encoding beside them rather than one of the five.

📐 **`lib/plan/ruleEngine.ts`: 7,560 → 7,358, −202.** Running total **10,846 → 7,358, net −3,488.**
`verify:parity` **IDENTICAL over 6,210**.

### L3: §9's within-week distance split (B4t, `ADR027-B4T-WEEK-DISTANCES`)

`lib/engine/planner/weekDistances.ts` — `computeWeekDistances(req)`. The **seventh** seam out of
`buildWeekSessions`, and the one B4s existed to unblock: given a week's kilometres, how far is the
long run, how far is each easy run, and how big is the hard part.

⚠️ **THREE MODULES NOW HAVE CLOSE NAMES AND THEY ANSWER DIFFERENT QUESTIONS.**
`composeWeekVolumes` decides how many kilometres **each week** carries (the ramp, the deloads, the
taper). `applyV1VolumeQualityStimulusSplit` is a plan-level pass **over that curve**. This decides
how **one week's** kilometres divide between its runs. The header says so, because the next reader
will not guess it.

🔑 **A PURE TRANSFORM: 16 in, 6 out, writes neither `sessions` nor `used`** — which is why it was
reachable at all, since every other candidate inside that function mutates the week.

| | published an hour earlier | measured |
|---|---|---|
| lines | 212 | **215** (2096–2310) |
| in | 16 | **16** ✅ |
| products | 6 | **6** ✅ |

📐 **The line count moved AGAIN, and this time in the other direction.** B4s's own table corrected
215 → 212; the seam is 215. `CLAUDE.md`'s *"an item is a snapshot"* applies to a plan I wrote an
hour before building it, not only to a backlog item filed weeks ago. **Sixth cell corrected on six
consecutive bricks.**

**What stayed at the call site, deliberately:** `minRatio`, `precision`, `minDist` — all three read
inside the seam AND after it. The first two are direct `GENERATION_CONFIG` reads, so a second read
is not a second answer; `minDist` calls `sessionFloorsFor`, the declared owner
(CB-SUBFLOOR-ADMIT-01). **Calling an owner twice with the same argument is not `DELOAD-OWNER-01`'s
shape — re-deriving its table would be.**

**Why `peakWeeksTotal` is returned from a function about distances:** it is §93's peak-phase length,
computed here because `qualKmPrimary` needs `primaryCat` which needs it, and read again by the
second `preferredQualityCategory` call downstream. Returning it is the alternative to deriving the
same phase span twice.

✅ **BYTE-IDENTICAL, 205 lines**, against `5d568419:lib/plan/ruleEngine.ts:2101–2305`, with one
declared relocation: the four-line *"`easyKm` here is provisional"* note sat after the last
statement and is now the doc comment on the field it describes. `verify:parity` **IDENTICAL over
6,210**. ⚠️ Byte-identity cannot say the 16 arguments are **bound** correctly; the request-object
signature makes a same-typed swap a compile error, and parity is the rest of the answer.

⚠️ ALLOWED gains `@/lib/plan/sessionFormat` (`durationForMainSet`) — the `generationConfig` class,
ARCH-ENG-003's *"L2 config that a rule REFERENCES"*.

🔻 `isRaceWeek` is threaded through to `fitLongRunToWeek` and is **provably false here**: §77 returns
for race week long before this. `longRunFit.ts:96` already recorded the parameter as dead on this
path. Passed through unchanged — dropping it is a correct simplification and **a decision of its
own**, not a slice of a move.

#### 🔴 The arm I would have written is FALSE, and the one I did write passed on a NaN

`weekDistances.test.ts` — six arms, all six falsified. Two findings worth more than the brick:

**(1) §9 is not a property of this function.** *"The long run is the longest run of the week"* is the
seam's stated purpose, so `longKm >= easyKm * minRatio` reads like the arm to write. Across a
9,600-case grid it **fails in 3,355 of the 7,680 rows where `easyKm > 0` (43.7%)** — e.g. a 2-day
8 km/week base week: long 2.00, easy 3.56, needs 4.44. That is correct: `easyKm` is **provisional**
and re-derived after placement, and `longKm` passes through the floors and the placement caps
afterwards. **§9 is a property of the PLACED week, which `INV-PLAN-LONG-RUN-LONGEST` owns.** Had the
measurement come after the assertion, this file would assert something untrue of the engine.
⚠️ **And the first figure published for it — 2,997 of 7,120, 42.1% — came from the broken fixture
described next, in six places, in the wave that diagnosed that fixture.** `NaN > 0` is false, so the
NaN rows left the denominator and their violations the numerator. Code review re-derived it.

**(2) 🔴 A GREEN `vitest` RUN ON A FILE `tsc` REJECTS IS NOT A GREEN RUN.** The fixture called
`buildPaceFromVDOT(40)`; it takes **two** required arguments and TypeScript says so
(`Expected 2 arguments, but got 1`) — but `vitest` does not typecheck, and I read its four green
arms as a pass. `rawVdot` was `undefined`, so `minPerKmInterval` was **NaN**, so
`Math.min(x, NaN)` is `NaN`, so `qualKmPrimary` was non-finite on **1,200 of 9,600 rows**. Because
`NaN !== NaN` is TRUE, the population arm read those 1,200 as *"the VO2max ceiling bites here"* and
passed, while both ceiling arms compared `NaN > NaN` and passed **vacuously**. ⚠️ **AND THAT IS WHY
`min`→`max` STAYED GREEN AND I NEARLY RECORDED IT AS FALSIFIED** — *when a mutation stays green,
suspect your own check*: it was the check, twice over. The product builds its pace guide as
`buildPaceFromVDOT(meta.vdot_training_anchor, meta.vdot)`; the fixture now does the same, there is a
**fixture-validity arm asserted before anything about the subject**, and a **finiteness arm** over
every output.

📐 With a valid pace guide the real population is **480 of 9,600 capped, 0 raised, 0 non-finite** —
asserted as an exact count, so a silent shift is visible.

| mutation | arm that fired |
|---|---|
| ceiling `min` → `max` | SC-10 / CD-14 |
| ceiling's category test disabled | population |
| finish-goal condition dropped | §80 (D3) |
| deload condition dropped | §80 (D3), direct case |
| non-finite `vo2maxCapKm` | finiteness |
| drifting module-level accumulator | purity |

📐 **`lib/plan/ruleEngine.ts`: 7,358 → 7,162, −196.** `buildWeekSessions` **602 → 406.** Running
total **10,846 → 7,162, net −3,684** over twenty bricks. Two imports orphaned by the move
(`rampedSpecificityFloor`, `fitLongRunToWeek`) deleted — `check:unused` caught both, **8 → 6, back
to baseline**, which is the gate B4s left doing exactly its job one brick later.

### L3: the week's quality session(s), and the last real seam (B4u, `ADR027-B4U-QUALITY-PLACE`)

`lib/engine/planner/qualityPlace.ts` — `placeQuality(args)`. **The EIGHTH and last real seam out of
`buildWeekSessions`**: which day the week's hard session lands on, which catalogue row it draws, and
whether the week carries a second one. **271 lines, 39 arguments in, nothing out.**

⚠️ **39, and the first cut of this section said 29** — code review counted the type. A number in
prose drifts the moment the parameter list moves; the call-site bind is what actually holds it.

🔑 **`buildWeekSessions` is now a sequence of seven L3 calls and nothing else** — 153 lines, of
which the body is ten statements: `decideWeekSessionTypes` → `computeWeekDistances` → `placeLongRun`
→ `placeQuality` → `fillEasyRuns` → `applyTimeTrialAndStrides` → `applyWeekdayMinsCap`. It was 1,250
lines at the start of 2026-11-29 and 406 before this brick.

**What it owns:** §36 / §80 / §120 Am. 2's taper threshold-vs-sharpener alternation, including SC-04's
sole-taper-week case · §18 Am. 2 / §6 / §8's day, excluding days too close to the long run BEFORE
choosing rather than choosing and rejecting · UX-WIZARD-01 Stage B's day-budget swap · §21's hill
exclusion, through `hasHillRestrictingInjury` · CAT-ROW-ELIGIBILITY-01's resolvable-anchor gate ·
§22 and Am. 3's goal-paced week and rep-only pool, offered FIRST rather than swapped in afterwards
· §8 / CD-20 / SC-01 / §93 / §79 / SC-10's second quality session.

**NOT a pure transform**, unlike `weekDistances.ts`. It writes `sessions` and pushes to `used`, so
it takes both and mutates them exactly as the inline code did. That is why it was the last seam
out: every earlier candidate either returned a value or wrote nothing.

#### What stands behind it, in three layers

| Layer | What it proves |
|---|---|
| Byte-identical body | Nothing in the 271 lines changed, bar ONE declared edit (below) |
| `verify:parity` **IDENTICAL over 6,210** | No plan on the parity grid moved |
| A throwaway probe, **8,640 cases identical, 6,480 with `day_budgets`** | The half parity **cannot** reach |

⚠️ **THE THIRD LAYER EXISTS BECAUSE THE SECOND IS STRUCTURALLY BLIND HERE.** `verify:parity`'s grid
sets neither `day_budgets` nor `max_weekday_mins`, so Stage B's swap is unreachable on **all 6,210**
of its rows — the same shape as B4d, whose function returned early on every parity case.

⚠️ **AND SETTING THE FIELD IS NOT REACHING THE BRANCH.** Instrumented on that probe: the day-budget
gate was entered **36,288** times and the swap fired **24,192**. *Varying an axis is not reaching the
interaction*, so the branch was counted, not assumed.

#### The one declared edit, and why it is not a parser

`const goalPaceMins = goalPace ? paceStrToMins(goalPace) : null` is gone from the body;
`goalPaceMins` arrives as an argument. `paceStrToMins` is private to `ruleEngine.ts` with seven
other call sites, and `lib/plan/paceParse.ts` declares itself the single owner of "pace string →
minutes" — so importing a parser here would have put a **third** copy in the tree. 🔻 The second
copy already existed and is filed as `PACE-PARSE-SECOND-COPY-01`; the two disagree on a BAND and no
live input distinguishes them.

#### The enabling move, declared

`resolveAnchorPace`, `hasMixedWorkAnchors` and `hasCvAnchoredWork` moved from `ruleEngine.ts` to
`lib/engine/planner/qualityAnchors.ts`, which `ruleEngine.ts` imports back for its remaining **5 / 1 / 1** call sites (comment-free; the
first cut published 13 / 4 / 2, which were raw `grep` occurrences including the import line). One body of each; bodies byte-identical, `export` the only edit. Three callbacks
threaded through the seam's parameter list was the alternative, and these are pure predicates over a
row and a `PaceGuide`, with no engine state behind them.

⚠️ **`invariants.ts`'s OWN copies of the latter two stay, and this module must not be wired into
it.** Both are labelled there as duplicated on purpose: a checker sharing the producer's predicate
cannot catch the producer being wrong.

#### `makeQualitySession` arrives as a callback, and the type is mirrored on purpose

ARCH-ENG-001 forbids L3 from importing `ruleEngine.ts` **at all** — the boundary arm matches the
import PATH and cannot tell `import type` from a value import, which that arm says in as many words
— so `typeof makeQualitySession` is unavailable and `MakeQualitySession` is declared structurally.

🔑 **A mirrored type that cannot silently drift, which is the only reason it is acceptable.** The
call site assigns the real function into that parameter, so under `strictFunctionTypes` every field
named must still exist on the real signature. **Not theoretical:** the first cut declared
`raceDistanceKm: number | null | undefined` and `tsc` REFUSED the assignment. ⚠️ A mirrored type
that is WRONG fails the build; one that is INCOMPLETE does not, and that is the residual.

#### What the gates said, including the two that were wrong

🔴 **The L3 boundary gate PASSED VACUOUSLY until the two new files were staged.** Its population is
`git ls-files`, deliberately, so an untracked module is invisible to it. Staged, it fired correctly
on `@/lib/plan/sessionStructureV2`, which is now on the allow-list with its reason (ADR-019's
structure schema plus `PACE_ANCHORS`: L2 data a rule references, the `generationConfig` class).
**`stage before you verify`, measured again.**

🔴 **The allow-list's *"TYPE-ONLY by INTENT"* note on `sessionCatalogueData` is now FALSE and is
removed rather than left reading as a rule.** L3 imports four VALUES from it —
`selectCatalogueSession`, `requiredPaceAnchors`, `rowFitsLevel`, `isRepStructured` — and that is
correct, not a breach: choosing a session from the catalogue is exactly L3's job, and it must go
through the catalogue's own selector rather than reimplement the eligibility rules beside it.

🔴 **`check:unused` caught 9 orphans the move created (6 → 15); they are DELETED, not
re-baselined**, so the file's declared debt is back at its pre-brick 6. It also **REFUSED** the
census while a type error stood, rather than reporting one for a tree that does not compile.

⚠️ **`tsc` rejected a test file `vitest` ran GREEN.** `Day` was imported from `@/types/plan`, which
does not export it; a type-only import erases, so all six arms passed on a file that does not
compile. `weekDistances.test.ts` records the same trap.

#### 🔴 A sixth mutation stayed green, and the CHECK was wrong rather than the arm

`lib/engine/planner/qualityPlace.test.ts` ships **6 property arms** — the spacing rule, the
second-session floor, the blocked-day and collision rules, Stage B's day choice, the no-quality
case, and a population arm so none of the others can pass vacuously. Five mutations each fire on
their own arm and only that arm.

**The sixth:** removing `!used.includes(d)` from Stage B's eligibility filter changed nothing, and
the reason is structural, not a gap in the fixtures. When this seam runs, `used` holds **exactly one
day**, the long run's (`longRunPlace.ts` has a single `used.push`, and `buildWeekSessions` places
nothing before it), and `dayGap(longDay, longDay)` is 0, so the spacing filter on the same line
already excludes it. **It is belt-and-braces today and becomes load-bearing the moment anything is
placed before quality** — recorded, rather than asserted as a rule the test proves.

⚠️ **And `MIN_TRAINING_DAYS_FOR_SECOND_QUALITY` → 2 was tried first and is NOT a valid
falsification:** the arm reads the same constant the module does, so the mutation moves both sides
and only the vacuity guard fires. *A checker sharing the producer's assumption*, caught by trying it.

#### What this brick does NOT prove

- **Nothing about whether the seam's rules are RIGHT.** Every layer above says the output did not
  change; the six arms state properties of the result. Neither speaks to coaching correctness, and
  no board was convened, because a move that changes no prescription is exempt.
- **The mirrored callback type is incomplete-safe, not complete.** A field added to the real
  `makeQualitySession` is invisible here.
- **`ruleEngine.ts` still holds ~15 `apply*` post-passes.** `buildWeekSessions` is done; the file
  is not.

### L3: the quality-session constructors (B4v, `ADR027-B4V-QUALITY-SESSION`)

`lib/engine/planner/qualitySession.ts`: `makeQualitySession(args)` → `Session`, and `hmGoalAnchorWithheld`. It turns
a catalogue row, a week and the runner's paces into the session the runner reads: the rep plan, the effort-governed
and progressive tempo shapes, the fixed shapes, continuous threshold, and the anchor HR band. **Moved out of
`ruleEngine.ts` unchanged** (that file 6,800 → 5,423 lines; the new module is 1,351). `verify:parity`: **6,210 cases, byte-for-byte identical.**
Two private helpers that nothing called, `qualitySession` and `bandOrZoneTable`, were deleted rather than moved.

`lib/engine/planner/paceString.ts`: `paceStrToMins(s)` → min/km or `null`. Moved so the constructors and the builder
share one parser rather than the planner importing `ruleEngine.ts` (ARCH-ENG-001).

Pure, no clock, no I/O. Callers: `buildWeekSessions` passes `makeQualitySession` to `placeQuality` as a callback;
`buildRulePlanOnce` calls it directly at the V2 resize seam. (Corrected after code review: this line named
`buildRulePlanOnce` as a callback caller.)

### L3: the pace and level helpers (B4w, `ADR027-B4W-PACE-LEVEL`)

Two modules, because L1 reads half of them.

`lib/plan/runnerPace.ts` (a shared owner, read by L1 and L3): the runner's VDOT and levels (`calcVDOTFromBenchmark`,
`applyVdotDiscount`, `vdotFor`, `derivedLevelsFor`) and the fallback pace guide (`buildFallbackPace`, reading `GENERATION_CONFIG.NO_BENCHMARK_PACES`, §136;
`CV_PACE_RATIO_OF_T`). The first cut put these in L3 and L1's `buildRunnerProfile` imported L3 directly, an UPWARD
import (ARCH-ENG-001); code review found it, and no arm checked it. L1 already read its other inputs from `lib/plan`
owners, so these joined them, and `buildRunnerProfile.test.ts` now forbids L1 reaching `lib/engine/planner`.

`lib/engine/planner/paceLevel.ts` (L3): the injury and returning-runner reads (`applyInjuryAdjustments`,
`hasVolumeCappedInjury`, `isReturningRunner`, `blockedDays`), the goal and race pace strings (`calcGoalPace`,
`currentRacePaceStr`, `kmPaceString`) and §98's yield copy (`INTENSITY_YIELD_NOTE`, `INTENSITY_YIELD_WEEK_THEME`).

Both **moved out of `ruleEngine.ts` unchanged**; `verify:parity`: **6,210 cases, byte-for-byte identical.** A private
`hasInjury` that nothing called was deleted.

⚠️ **`vdotFor` and `derivedLevelsFor` take `now` as a REQUIRED argument.** Neither L1 nor L3 reads the clock
(ARCH-ENG-005), and before the move `vdotFor` defaulted `now` to the wall clock. The default now lives in
`ruleEngine.ts`'s wrappers (one `wallClock()` read), so every existing caller is unchanged and the staleness ramp
still measures real time (§10). `buildRunnerProfile` always passes its own `as_of` instant.

Pure, no clock, no I/O. Callers: `ruleEngine.ts` (re-exported for every existing importer), `buildRunnerProfile`
(`runnerPace` only) and `recalibration.ts`.

### L3: the week builder, week copy, §47's alternation and recalibration (B4x, `ADR027-B4X-RECAL-WEEKCOPY`)

Every helper `ruleEngine.ts` still held above `generateRulePlan`, moved unchanged. `verify:parity`: **6,210 cases,
byte-for-byte identical.**

| Module | Exports | Job |
|---|---|---|
| `lib/engine/planner/weekSessions.ts` | `buildWeekSessions` | One week's day-by-day layout: the race-week early return, then session types, quality, long run, easy fill, the time trial and strides, and the weekday cap |
| `lib/engine/planner/weekCopy.ts` | `WeekContent`, `summariseWeek`, `weekLabel`, `weekTheme`, `refreshWeekCopyIfStale` | §27: a week's label and theme are chosen from what it contains, never from the phase name alone |
| `lib/engine/planner/longRunAlternation.ts` | `applyPeakLongRunAlternation` | §47's peak long-run step-backs, a post-pass; returns the weeks it stepped back |
| `lib/engine/planner/recalibration.ts` | `applyRecalibration`, `repriceWeeksFrom` | §125: re-price a plan's forward weeks from a new benchmark. Re-derivation only, never re-selection |
| `lib/engine/planner/tier.ts` | `Tier` | The one declaration of the tier union. `longRunPlace` and `qualityPlace` had each written it out again |
| `lib/engine/planner/reentryCopy.ts` | `REENTRY_OPENER`, `REENTRY_RETURNING_CAUSE` | The re-entry note's founder-approved opener, `'No all-out intervals this block.'`, and the returning variant's first clause (B5-NOTE-TRUTH-REENTRY-WORDING-01). Import-free, so the planner's three variants, `reconcilePlanNotes` and the NOTE_TRUTH predicate read one string |

⚠️ **`applyRecalibration` takes `now` as a REQUIRED argument here**, for the reason `vdotFor` does (B4w): `lib/engine`
reads no clock (ARCH-ENG-005). `ruleEngine.ts`'s `applyRecalibration` passes `wallClock()`, so the recalibrate-zones
route and every other caller are unchanged. `ruleEngine.ts` re-exports `repriceWeeksFrom`, `refreshWeekCopyIfStale`
and `Tier` for their existing importers.

Pure, no clock, no I/O. Callers: `buildRulePlanOnce` (the builder, the copy and the alternation) and the
`ruleEngine.ts` re-exports.

### L3: the plan builder (B4y, `ADR027-B4Y-BUILD-PLAN`)

`lib/engine/planner/buildPlan.ts` — `buildPlan(input, tier, planStartIso, catalogue, today, now, generatedAt,
onsetRelax?, suppressEarlyOnset?, deloadAvoidPosition2?)`. **The body of `buildRulePlanOnce`, moved unchanged**:
`verify:parity` **6,210 cases, byte-for-byte identical.** `ruleEngine.ts` goes from **4,258 lines to 333**.

What did NOT move, and why:

- **The clock.** `planStart`'s default, `today`, `now` and the `generated_at` stamp are all computed by
  `buildRulePlanOnce` from its one `wallClock()` read and passed in. `buildPlan.ts` reads no clock (ARCH-ENG-005).
  ⚠️ **Not the only read in a generation:** §55's `validateInputFields` → `assertPlausibleBenchmark` defaults `today`
  to its own clock (`lib/plan/inputs.ts`, baselined in `determinism.test.ts`).
- **The input check and the review.** `validateInputFields` (§55) runs before `buildPlan`, and
  the gate (`judgeForConstruction`) + `enforceViolations` after it, both in `buildRulePlanOnce`. **`buildPlan` returns an unreviewed
  plan**: an L3 module may not import the checker it is judged by (ARCH-ENG-001), and the review is the caller's.

`isRunningSession` and `planQualityCounts` moved from `invariants.ts` to **`lib/plan/qualityCounts.ts`**, which both the
builder and the checker import. `invariants.ts` re-exports them, so its importers are unchanged. The builder had been
importing them from the checker, which is the reach ARCH-ENG-001 forbids.

Pure, no clock, no I/O. Caller: `buildRulePlanOnce` (in `ruleGeneration.ts` since B4z), only.

### `ruleEngine.ts` empties: generation, the ladder and the clock (B4z, `ADR027-B4Z-GENERATE-LADDER`)

`lib/plan/ruleEngine.ts` is **re-exports only (337 → 23 lines)** and holds no code. Its importers are unchanged.
It is deleted when nothing imports it (B7).

- **`lib/plan/ruleGeneration.ts`**: `generateRulePlan(input, tier, planStart?, catalogue?, todayOverride?)`, together with
  §95 Am. 1's deload yield and §98's onset ladder around `buildRulePlanOnce` → L3's `buildPlan`. Caller contract unchanged.
- **`lib/plan/wallClock.ts`**: `wallClock()` (the one clock read in a generation), plus `vdotFor`, `derivedLevelsFor`
  and `applyRecalibration` with their clock defaults.

What changed:

- **The ladder's two searches now ask the gate** (`gateViolations(plan, input, 'saved')`), not `validatePlan`: whether
  a rung breaches `INV-PLAN-INTENSITY-DISTRIBUTION`, and the error count compared by the deload yield. As a result, the
  search and `runEngine`'s final judgement use one judge.
- Measured head to head against the pre-B4z file over every 7th `cohortGrid` row: 5,925 rows, 0 differ.
  - The ladder judged 236 plans and yielded on 34.
  - The deload comparison ran 14 times, and the gate's and the old checker's error counts never differed.
  - `verify:parity`: 6,210 cases, identical.
- **A rule that cannot be evaluated stops generation.** The gate returns a throwing rule as an `unverified: ` finding. The
  searches throw on one (`ruleGenerationJudge.test.ts`) rather than read it as a breach, as `validatePlan` did.

What did NOT change, and why:

- **`finalise` called `validatePlan` until ADR-027 B8.** `reconcileLoadResidualNote` reads `v.ramp` (rise, cap), and
  the gate did not carry it until `VERIFIER-DETAIL-CARRIES-VALUE-01`; since B8 `finalise` judges through
  `judgeForConstruction` and `validatePlan` is deleted.
- **The dev/test throw (`enforceViolations`) stays.** `generateRulePlan` is named in 389 files (`grep -rl` over `lib app components scripts packages`, 2026-12-05), many relying on it.
  `runEngine` gates the result as well.

🔻 **Not proved:**
- The deload yield was **never taken** in the sample, by either side. Its outcome is equal there only because it never
  fired.
- Parity does not vary `training_age` or estimated HR.

### `adapt(event)`: the second entry (B4b, `ADR027-B4B-ADAPT`)

`lib/engine/adapt.ts`, exported from `@/lib/engine`. `runEngine` creates a plan; `adapt` changes one (ARCH-ENG-012).
A caller names what happened and gets back the engine's result, and no longer edits plan JSON itself.

| Event | Raised by | Calls (unchanged) | Returns |
|---|---|---|---|
| `adjustment_check` | `adjust-plan` | `runAdjustmentEngine` | `AdjustmentOutcome` |
| `readiness_low` | `pre-session-readiness` | `checkAdjustmentTriggers` | a proposal, or `null` |
| `proposal_answered` | `confirm-adjustment`, `revert-adjustment` | clone + `findWeekByN` + `applyAdjustmentDays` + `settleReshapedWeek` / `unsettleReshapedWeek` by `answer` (2026-12-25) + `writeLaterLongRuns` for the later long runs in the optional `triggerDetail` (2026-12-26) | `{ ok, plan }` or `week_not_found` / `malformed` |
| `benchmark_recorded` | `recalibrate-zones` | `applyRecalibration` + the `recalibrations_applied` stamp | `{ ok: true, plan }`, or `{ ok: false, reason: 'benchmark_unusable' }` when the VDOT is unusable and nothing was re-priced (nothing stamped; BENCHMARK-STAMP-NO-REPRICE-01, 2026-12-18) |
| `taper_due` | `recalibrate-taper` | `computeTaperRecalibration` | `TaperRecalibrationResult` |
| `race_result` | `post-race-reshape` | `computePostRaceReshape` | `ReshapeOutput` or `null` |

- **Behaviour unchanged, by construction.** `adapt.test.ts` holds each event against a direct call of the function it
  wraps, and each arm also asserts a real outcome was reached (a proposal, an applied taper, a reshape), because two
  `null`s agree about nothing. The route arm asserts each route raises its event and no longer calls the function or
  edits plan JSON itself.
- **It does not save, and refuses once.** Every write still goes through `savePlanForUser`, which runs the gate;
  refusing on the gate in production is ARCH-ENG-017. The one refusal is `benchmark_recorded`'s
  `benchmark_unusable` (BENCHMARK-STAMP-NO-REPRICE-01, 2026-12-18), the one event no longer identical to a direct call.
- **No I/O, no tier, no clock read of its own** (ARCH-ENG-005). The three dispatched functions that would read one
  are handed `now` by their event (`adjustment_check`, `taper_due`, `benchmark_recorded`), and the route reads it with
  `new Date()`. ⚠️ Measured by those functions' DIRECT reads (grep); a read deeper in their call graphs is
  `determinism.test.ts`'s to find. `adapt.test.ts` asserts the taper stamp is the event's instant.
- **Two event names are not in ARCH-ENG-012's list:**
  - `adjustment_check` is adjust-plan's composite pass over run analyses, completions, RPE, skips and reorders.
    Splitting it into `run_analysed` / `fatigue_reported` / `session_skipped` is trigger-catalogue work
    (ARCH-ENG-018).
  - `proposal_answered` is a runner's answer to a proposal, which that list (runner data events) does not cover.

### `createMaintenancePlan(input)`: the maintenance handoff (B4b, `ADR027-B4B-MAINTENANCE`)

`lib/engine/maintenanceHandoff.ts`, exported from `@/lib/engine`. ARCH-ENG-012 lists the maintenance handoff under
`create`: the finished race plan ends and a standalone maintenance plan is born (§75, MAINT-06, ADR-013). Until this
brick `maintenance-block` derived §75's layers from the race plan's weeks and assembled the new plan's meta itself.

- **Input:** the stored plan, live completion rows, the Layer 4 recovery verdict, the request's `intent` and `now`.
  The route keeps the reads, the readiness computation, the save and the AI layer (`enrichMaintenanceBlock`, ADR-006),
  which re-voices the returned weeks.
- **Returns** `{ ok: true, plan, weeksAdded, raceResult }`, or `{ ok: false, reason }` with `already_maintained`
  (the route answers `{ plan, skipped: true }`), `no_race_week` or `no_result` (400 each, as before).
- **Behaviour unchanged, by construction**: the derivation moved line for line. `maintenanceHandoff.test.ts` holds
  the block against `generateMaintenanceBlock` called with §75's layers worked out by hand for the fixture, asserts the
  new meta field by field, and asserts the route no longer derives or assembles. `last_updated` is the route's `now`.
- **`maintenanceHandoffBlocked(plan)`** is the trigger checks alone. The route calls it before its completion and
  health reads, the order it always had; `createMaintenancePlan` runs the same checks, so the refusal holds either way.
- ⚠️ **`meta.last_updated` is the handoff's instant**, taken before the paid AI enrichment, where the route used to
  stamp it after. Nothing reads `meta.last_updated` (grep, 2026-12-05).

**What the maintenance meta drops (B5-NOTE-TRUTH-JUDGED-01, 2026-12-06).** The race plan's meta is spread in. Three
notes point at weeks of the race plan the block does not have, so they go with their pointers: `load_residual_note`/
`_week`, `short_opening_block_note`/`_weeks`, `uncovered_runway_note`/`_weeks`. The HR note loses its time-trial
promise when the block holds no trial. Everything else is still inherited, including notes and stamps about the race
plan (`MAINT-META-INHERITS-RACE-01`, open). "Behaviour unchanged" holds for the derivation.

### `lib/analysis/` is not the engine (`ADR027-B7-ANALYSIS-OUT`, 2026-12-05)

Run analysis, post-run reads and their scoring live in `lib/analysis/`. They read a run that happened; the engine
prescribes. Selected by reachability: no engine entry reaches any of them, and no engine module imports them. They
are engine CONSUMERS, so their engine imports count on the consumer surface like any other caller's.

### What B4b leaves where it is, and why

- **The post-race confirm/revert routes** make no engine decision: `race_result` made it, and they save the plan stored
  with the proposal through `applyAnsweredProposal` and the gate. They edit no plan JSON. Their exposure is the stored
  plan's age (`POSTRACE-PROPOSAL-VERSION-01`), a schema decision, not an engine one.
- **Overrides** (`session_overrides`, written from `PlanCalendar.tsx`) edit no plan JSON either: the runner's move is
  stored beside the plan and resolved at read by `effectiveSessions`. Putting them through the gate would mean refusing
  or flagging a runner's own move, a behaviour change outside B4b's "behaviour unchanged".
- **The eight browser plan writes** (`BROWSER-PLAN-WRITES-01`) already pass the gate inside `savePlanForUser`; moving
  them behind routes is that item's work, ruled observe-only by the founder.

### L4: the note register (B5 step 0, `ADR027-B5-NOTE-SOURCES`)

`lib/engine/explain/noteSources.ts` — **L4's register, not L4's layer.** ARCH-ENG-009 says notes are
generated ONLY from Decision records; this declares, for every plan-level note the engine actually
stamps, what checks it today, which decision path L4 must read, and which L3 owner has to emit it.
**It generates no note and holds no copy.**

🔴 **WHY THE REGISTER COMES BEFORE THE LAYER, and the measurement that settled it.** The HLD's B5 is
*"notes generated from decision records; the fallback chains are retired PER PLAN KIND AS IT CUTS
OVER"* — and no plan kind has cut over. Measured over the scorecard's own corpora, `NODE_ENV=production`,
through `runEngine` exactly as `lib/scorecard/planRead.ts` calls it:

| | |
|---|---|
| plans generated | **13,709** of 14,987 cases |
| carrying ≥ 1 plan-level note | **13,432 — 98.0%** |
| live plan-level notes | **15** (the type has 19 `*note*` fields; `assumption_note` is on the HR-zones object and `notes`/`coach_notes` are session fields) |
| decision paths L3 emits | **9**, from exactly **two** modules — `composeBlocks` (6) and `composeWeekVolumes` (3) |
| notes a decision could generate today | **0** |

🔑 **Every note is computed in `ruleEngine.ts`, which is not L3, so L4 has nothing to read.** The
register turns that blockage into a work list: each later brick moves one row from `null` to a real
`decision_path`, and `noteSources.test.ts` makes the progress legible.

**Incidence, 2026-11-30** (a snapshot — re-derive, never quote): difficulty 62.8% · hr_assumption
52.5% · volume_constraint 38.9% · hard_pref 33.1% · load_residual 32.8% · intensity_reentry_omission
28.5% · long_run_shortfall 25.5% · returning_runner 20.5% · uncovered_runway 17.6% · fitness_signal
17.4% · frequency_constraint 16.7% · volume_shortfall 12.2% · peak_shortfall 9.1% ·
short_opening_block 7.3% · goal_below_easy_ceiling 3.3% · terrain_effort **0%**.

#### 🔴 Four findings the measurement produced

1. **`load_residual_note` (32.8%) and `fitness_signal_note` (17.4%) are checked by NOTHING** — no
   invariant, not L5, no scorecard predicate — and both render to runners through `planRationale`.
   `load_residual_note` has its own PRODUCER (`lib/plan/loadResidualNote.ts`) and no checker: *a
   dedicated owner is not a check*, and from a grep the two look like the same kind of care.
   → `NOTE-UNCHECKED-01`.
2. **`hard_pref_note` (33.1%) and `frequency_constraint_note` (16.7%) are checked ONLY by the
   scorecard**, which is in no CI job and no `verify` chain — so on an ordinary day nothing checks
   them at all.
3. **The scorecard is ungated and currently RED**: `review.envelope.fit_pct.100km` is 98 against its
   `c121be9f` baseline of 100. ✅ Re-measured in a worktree at `5d568419`: **98 there too**, so B4t
   did not cause it and the parity grid (no ultra) could not have seen it either way. ⚠️ B5's stated
   exit is *"note truth 100% on the golden corpus"*, measured by that script; **the golden corpus
   and the `--corpus <module>#<export>` hook both exist, so the exit is RUNNABLE today.**
   ✅ **GATED on the founder's call the same day (`SCORECARD-UNGATED-01`, "Yes gate it"):** it runs
   as its own parallel job in `.github/workflows/verify.yml`, kept there by a `CI_ONLY` arm on
   `lib/ops/verifyChainInCi.test.ts`. 🔑 **And the red line was not a defect: it was a SECOND COPY.**
   Bisected to `686c141b` (hotfix 6), which re-baselined `envelopeBaseline.json` with its reason and
   not `scorecardBaseline.json`, which holds the same seven figures. Re-baselined to reconcile — one
   value, `100 → 98` — and `lib/ops/envelopeBaselineReconciled.test.ts` now compares the two
   registers every build, both directions. 🔻 The scorecard still KEEPS that copy rather than reading
   the envelope's register → `SCORECARD-ENVELOPE-SECOND-COPY-01`.
   🔴 **THIS ENTRY FIRST CLAIMED A SECOND REASON — that the golden corpus “does not exist”, citing
   it under lib/plan/ — AND IT WAS FALSE.** It exists at **`lib/corpus/goldenCorpus.ts`**, 453 lines, headed
   `ADR027-B0-GOLDEN-CORPUS`, imported by seven suites. I took the path from
   `lib/scorecard/corpora.ts`'s own stale comment and ran a single `ls` against it, then wrote the
   absence into a contract, two backlog items and both state blocks. ⚠️ **AND THE REMEDY I APPLIED
   WAS WORSE THAN THE ERROR: `backlog:verify` § 1b caught it immediately — that arm exists precisely
   to catch a contract citing a file that does not exist — and I added a permanent `DEAD_BY_DESIGN`
   exemption to silence it rather than checking the path.** Reverted. **A doc asserting an absence
   launders a bad search, and a gate firing on a claim is evidence about the claim.**
4. **`terrain_effort_note` is unreachable by every corpus** — §40b Am. 2 stamps it on
   `terrain: 'trail' | 'mixed'` and the five corpora contain the string `terrain` **zero** times
   between them, so the note and `INV-PLAN-TERRAIN-EFFORT-NOTE-DECLARED` sit outside `verify:sweep`,
   `cohort:shape`, `measure:fitness`, `audit:plans` and the scorecard alike. The
   `COHORT-GRID-UNSET-LEVEL-01` class. → `CORPUS-TERRAIN-UNSET-01`.

#### The gate, and what it refuses

`noteSources.test.ts` — **seven arms, population from the CORPUS, 20 cases per corpus (119 plans,
~740 ms).** Sized by measurement: 6/10/14/20 per corpus all reach the same 15 of 16 notes, so 20 is
the smallest size with headroom rather than the smallest that happened to work.

- the population is real (≥ 100 plans) and every note declared reachable is reached
- **a sixteenth note fails the build until declared** — `plan.meta` keys are scanned for `_note`
- **every `checked_by` claim is true in BOTH directions**: a claimed checker that does not name the
  note overstates coverage, an unclaimed one that does understates it, and the understatement is
  what hides a note already being checked
- **`L3_DECISION_PATHS` is what the planner emits, both directions**, read from git-tracked files
- every row carries a reason and an L3 owner; no row may claim a decision path L3 does not emit
- the two coverage gaps are a **ratchet**: they may shrink, not grow
- **no row has a `decision_path` yet**, asserted so "L4 is done" cannot be claimed while every row
  reads null

#### The note-truth gate (ADR027-B5-NOTE-TRUTH-GATE, 2026-12-05)

`noteTruth.test.ts` is B5's gate in the founder's scope: *"a mechanical gate that every note is true."*
It generates the **golden corpus** (1,156 rows → 663 plans, 0 thrown) through the scorecard's product-path
generator (`lib/scorecard/planRead.ts` `generate`, at each row's own tier), with `NODE_ENV=production` and
the clock pinned to `GOLDEN_AS_OF`, and holds four things:

- every register row names the `NOTE_TRUTH` predicates that judge its CLAIM (`NoteSource.truth`), or sits
  in `NOTE_TRUTH_UNJUDGED` with a reason; that map may shrink, not grow (six rows on 2026-12-05; **empty since 2026-12-06**, `B5-NOTE-TRUTH-JUDGED-01`)
- a note's `truth` is **exactly the predicates whose code calls `metaNote(…, '<note>')`**, in both directions:
  a declared predicate that does not read it, or a reader left undeclared, fails
- the plans each predicate fires on **equal** `NOTE_TRUTH_DEBT`, in both directions
- the headline count cannot read zero while debt remains

📐 **Measured 2026-12-05: 551 of 663 golden plans (83.1%) carry at least one note a predicate calls false**,
across 22 predicate classes (every predicate in the `NOTE_TRUTH` file, the FIX-class omission included) (`noteTruthDebt.ts`). B5's exit is the unjudged map empty and the debt at zero;
the fixes are `B5-NOTE-TRUTH-01`. 📐 **2026-12-06: the unjudged map is empty and 491 of 663 golden plans carry no false note; the 172 left were one class, `NT-REENTRY-OMISSION-WRONG`. Founder wording the same day ("No all-out intervals this block.", `B5-NOTE-TRUTH-REENTRY-WORDING-01`): 663 of 663 clean, `NOTE_TRUTH_DEBT` empty.**

⚠️ **What it does not prove.** A note with no predicate is unjudged, not true; a predicate judges the claim
it was written for, so a note can be false in a way no predicate reads; and 493 golden rows are refused,
so their notes (the refusal body's copy) are outside the population.
It counts PLANS per predicate, so a note made more false on a plan already counted moves nothing
(falsified: shifting the 22 wrong difficulty-note week counts by two more stayed green), and a note variant
the corpus never produces is never judged (the "Very demanding on N weeks" wording appears on 0 golden plans).

🔻 **NO ROW NAMES ITS BINDING RULE, and the empty column is deliberate.** I derived it twice and both
derivations were guesses: nearest preceding `code: 'INV-…'`, then ±40 lines. Both returned plausible
and WRONG answers — `volume_constraint_note` as bound by `INV-PLAN-TERRAIN-EFFORT-NOTE-DECLARED`,
`returning_runner_note` by `INV-PLAN-TAPER-DURATION-CAP` — because **proximity in a 6,000-line file
is not authorship**. The `GTM-CHARITY-02` substring class. The binding rule is read from the check
that asserts it, by the brick that wires each note.

🔴 **AND THIS FILE WENT GREEN UNDER `vitest` WHILE `tsc` REJECTED IT — the second time in one
session**, after B4t's NaN fixture. Spreading a `Map`/`Set`/`matchAll` iterator is a compile error
under this `tsconfig`'s target, which `CLAUDE.md` § TypeScript records in as many words. ⚠️ **And the
first cut of the decision-path arm was HOLLOW:** `readFileSync` on the planner DIRECTORY, whose only
outcome is a throw, under an assertion that could never be reached — a passing arm that read nothing.
Caught before the commit; the `--section-gap` / `flexShrink` shape.

📐 **Falsified, seven mutations, each firing on its own arm.** ⚠️ **Two of the seven did not run the
first time I claimed them:** the empty-`reason` mutation's anchor did not match, so the suite ran the
UNMUTATED file and printed `7 passed`; the retry broke the syntax and printed `no tests`. **A
mutation you predict is not one you ran**, and both failures look exactly like a green run.

### ARCH-ENG-016: one writer, and its concurrency check (B4b step 1, `ADR027-B4B-SAVE-CONCURRENCY`)

`savePlanForUser` (`lib/plan.ts`) is the one plan writer, and from 2026-11-30 it takes a **required**
`SaveConcurrency` saying what the caller knows about the version it is overwriting.

🔴 **THE RESIDUAL HOTFIX 7 NAMED AND LEFT OPEN:** *"the PLAN write is still last-writer-wins across
two devices — ARCH-ENG-016's job, not closed here."* Two readers, two writers, one row: the second
upsert silently discarded the first, and **a lost update leaves no trace**, so the live data cannot
show its rate. An event is the only way to learn it.

**The version is the stored `updated_at`, not a new column.** `plans` has five columns and none is a
version; adding one is DDL, which cannot run from this machine, so the check would have waited on a
hand-over. `updated_at` is already written by the one writer on every save. ⚠️ **What that costs,
stated:** the value comes from the CALLER's clock, so it is **not monotonic** across devices — fine
for compare-and-SET, which only tests equality with what was read, but it cannot ORDER two writes;
and at millisecond precision two saves in the same tick compare equal and the second is missed.
📐 Measured on 44 live rows: `updated_at` NULL on **0**, all 44 **distinct**, sub-second precision on
**36 of 44**. The failure mode of a collision is a MISSED conflict, which is today's behaviour — so
it is never worse.

🔑 **OBSERVE-ONLY, AND THAT IS THE WHOLE SCOPE OF THIS BRICK.** On a mismatch it records
`plan_save_conflict` and **then writes anyway**. Refusing a save is a runner-facing error state that
ARCH-ENG-016 does not specify and the **Design Board** owns; the validator twenty lines above logs
rather than blocks for a reason written there (*"a runner whose reshape fails to persist is worse off
than a runner holding a plan with a violation in it"*), and that applies with more force here because
the runner's change is what is at stake. **This brick buys the measurement a refusal decision needs.**

⚠️ **THE ARGUMENT IS REQUIRED, NOT OPTIONAL**, on `decideTrialEmails`'s precedent — *"the dangerous
default is send, so the compiler makes each call site answer"*. Here the dangerous default is
**overwrite blindly**, which is what all nineteen sites did. `tsc` named **40** of them (tests
included) and each one answered.

🔴 **`invalidateAfterPlanWrite` WAS EXTRACTED BY THIS, AND THE EXTRACTION IS THE INTERESTING PART.**
The probe's success path has already written the row, so it returns early — and that early return
would have **skipped the weekly-note invalidation and the charity-grant re-anchor on the path that
now does most of the saving**, silently. A relocation makes correct code wrong without touching it
(`/build` § 5b). An arm asserts it, and the mutation that removes it goes red.

#### Reach — 10 checked, 12 unchecked, 1 forwarded

| | |
|---|---|
| **checked** (compare-and-set) | 5 API routes · `confirm-adjustment` · `revert-adjustment` · 3 operator-script calls |
| **unchecked** | `DashboardClient` **8** · `lib/plan.ts` **2** · post-race `confirm`/`revert` **2** |
| **forwarded** | `applyAnsweredProposal` — it does not read the plan, its caller does, so it must not decide |

🔻 **The unchecked set is ARCH-ENG-016's remaining work list, ratcheted:** it may shrink and may not
grow. The eight in `DashboardClient` are the other half of the principle in as many words — *"the
browser never writes `plan_json`"* — and each is a different runner flow behind its own future route.
⚠️ **They cannot simply pass a version:** the component holds the plan in React state across a
session, so a version read at mount is stale by save time and would **report a conflict on every
ordinary save** — worse than no check, because it would bury the real ones. The two in `lib/plan.ts`
are migrate-on-read, where the absence of a stored row IS the branch condition. 🔴 **And the two
post-race proposal routes are an exposure, not an oversight:** `confirm` writes
`reshaped_plan_json` and `revert` writes `original_plan_json`, both snapshotted when the reshape was
PROPOSED, and neither reads the row it replaces — so a plan the runner changed in between is silently
overwritten. **The lost update through the front door.** Recording it needs the proposal to carry the
version it was computed against, which is a schema change. ⚠️ **This paragraph and the `revert`
route's own comment both said `reshaped_plan_json` for BOTH routes** — copied from the `confirm`
sibling, and wrong about the one field that names what is being written.

#### What this does not do, of ARCH-ENG-016's five parts

| part | state |
|---|---|
| optimistic concurrency | ✅ this brick, observe-only |
| archive | ✅ already |
| "the browser never writes `plan_json`" | 🔴 **false** — 8 sites, each its own brick |
| retire the generate-plan backstop write | 🔻 **38 live firings** (`plan_enrich_server_saved`); it exists because the client may not persist, so it depends on the line above |
| verify **(L5)** | ✅ the save judges through the gate since the B3 cut-over (2026-12-04); `validatePlan` was deleted in B8 (2026-12-06) |

🥇 **SEVEN SOURCE-ASSERTION TESTS CAUGHT THIS CHANGE, EVERY ONE THROUGH A WORKING VACUITY GUARD.**
`planRouteClient.test.ts` keys its population on the read helper's NAME, so moving three routes onto
`fetchPlanWithVersion` took it **4 → 1** — and its own arm fired, saying *"no route calls
`fetchPlanForUser`; has it been renamed?"*. **That is hotfix 7's recorded hazard arriving on the READ
side** (`CLIENT_ACCEPTING_HELPERS` keys on a route naming `savePlanForUser`); unfixed it would have
dropped three plan-fetching routes out of the service-client check in silence. The others:
`raceResultWriteBoundary`'s `at()` refuses a needle it cannot find rather than returning `-1`,
`benchmarkCheck`'s `toHaveBeenCalled` caught a stale mock, `planReadOwner` pins the read's exact
shape, and three markup tests pin the exact call text — which is why they noticed a fourth argument.

#### 🔴 Code review: six findings, every one a STATEMENT

No defect in the runtime path — the probe, the extraction and the reach counts all verified. All six
were things I had written:

1. **`revert` writes `original_plan_json`, not `reshaped_plan_json`** — copied from its sibling, and
   it propagated into this contract. The one field that names what is being written.
2. **The repair script's comment claimed the version "closes that window".** It does not: the probe
   is observe-only and falls through to the upsert, so an operator repair still overwrites a
   concurrent save. What the version buys is that the overwrite is no longer silent.
3. 🔴 **The precision measurement was wrong in both halves.** I wrote "36 of 44 carry sub-second
   precision, the other 8 landed on an exact second". Re-measured: **44 of 44 carry a fractional
   second, 0 on an exact second** (histogram {1:1, 2:7, 3:35, 6:1}). My test was `/\.\d{3,}/` —
   three or more PRINTED digits — and I read trailing-zero trimming as absent precision.
   **It understated it a thousandfold, in the paragraph whose only job is to bound collision risk.**
   A regex over a printed representation is not a measurement of precision.
4. **Two routes' `unchecked` fallback named "migrate-on-read or first write"** — neither exists on a
   path that 404s when the read returns no plan. The reason now says it is unreachable and why.
5. **`plan_save_conflict` was in no contract.** Added to `docs/contracts/api/ops-events.md` with its
   detail shape, its observe-only reason, the reach caveat, and a cookbook query — *the whole
   deliverable is a measurement someone must later read from there.*
6. **The latency gate's population excluded the new hot path.** Its arms only exercised `unchecked`,
   so the round-trip budget was unasserted on the path 10 of 23 sites now take. 📐 Bounded both ways:
   a MATCH costs **no extra trip** (depth 3, the conditional update replaces the upsert) and a
   CONFLICT costs **5** (probe + re-read + upsert). ⚠️ **And the first arm I wrote for it measured
   the wrong path**: the fixture could not produce a version match, so it reported 5 where it
   expected 3. **A fixture that cannot produce the case is not measuring it.**

📐 **Falsified, five mutations, each on its own arm:** skip the post-write steps on the early return ·
treat "no row" as a conflict · refuse instead of writing · disable the probe · let a probe failure
swallow the save. ⚠️ **And the reach sweep's first cut had the defect it exists to catch:** it read
`savePlanForUser(` only, so the four proposal routes were **invisible** — they hand their decision to
`applyAnsweredProposal`, which forwards it. I asserted those four as direct sites and the arm failed.
**A check whose population excludes the cases at risk**, in the sweep written to measure reach.

### B7: the engine's consumer surface, gated (`ADR027-B7-CONSUMER-SURFACE`)

B7's exit is *"app, website and scripts all call the API; **there are no direct engine imports
(gated)**"*. **That gate did not exist.**

🔴 **WHAT WAS GATED BEFORE, measured 2026-11-30.** `engineContract.test.ts` pins the direct
engine-module count for **two hand-named files** — `app/api/generate-plan/route.ts` and
`app/api/adjust-plan/route.ts`, the two that `ENGINE-ENTRY-01` and `ADJUST-ENGINE-ENTRY-01` paid
down. That pin works: generate-plan has held at **7** modules while the route itself grew
**605 → 726** lines. The rest of the tree was ungated.

📐 **The rest of the tree:**

| | |
|---|---|
| consumer files reaching into the engine | **152** |
| deep imports | **525** |
| distinct engine modules reached | **172** |
| barrel (`@/lib/plan`) imports | **32**, counted apart |
| files the old gate judged | **2** |

🔑 **WHY THE NUMBER MATTERS, in `ENGINE-ENTRY-01`'s own words: *"extract today and all 18 become
public API."*** Every deep import is a module that becomes public surface the moment the engine
becomes a package. **So 945 IS B7's remaining work**, and it was the one thing nobody could see. 🔴 **AND THE FIGURES ABOVE READ 152 / 525 / 172 UNTIL 2026-11-30 (`ENGINE-SURFACE-RELATIVE-BLIND-01`), BECAUSE THE GATE'S OWN REGEX MATCHED THE `@/` ALIAS ONLY.** `scripts/` does not use the alias — all **108** of its engine consumers write `../lib/plan/x` — so **45% of the surface (423 imports, 108 files, 31 modules) was invisible to the gate built to measure it**, and two of the 31 relative-only modules are coaching DOCTRINE (`sessionCatalogueData`, `sessionFormat`), reported as not-surface. ⚠️ **`ENGINE-PACKAGE-01` is gated on this number**, so the wrong one propagated into the ADR, the contract, a registry row, both state blocks and a memory within the hour. 🔑 **A number a script checks does not drift — but a number the script measures WRONG drifts everywhere at once, and faster.** The minimums are per HALF now: one combined minimum is satisfied by either half alone, which is exactly how a healthy alias count hid a relative count of zero. **Fifth instance in one session of a check's population excluding the cases at risk, and the first inside my own new gate.**

✅ **`lib/plan/engineConsumerSurface.test.ts` — a RATCHET, per file**, over
`__fixtures__/engineConsumerBaseline.json`. A file's count may FALL freely, may not RISE, and a file
absent from the baseline may not appear. ⚠️ **Per file, never a total** — `check:unused`'s lesson: a
total lets a new deep import hide behind a deletion elsewhere. It runs under `npm run test`, so it is
already inside `verify:ci`.

⚠️ **IT FORBIDS NOTHING TODAY.** 262 files legitimately import the engine, because the engine is
still a folder in the same repo. Nothing here says a deep import is wrong; it says the surface is
now visible and one-directional.

⚠️ **`ENGINE_DIRS` is REUSED from `enginePurity.test.ts`**, via the baseline, not re-declared — two
gates guard opposite directions of one boundary (engine→app, app→engine) and a second copy of the
boundary's definition would be `DELOAD-OWNER-01` sitting between them.

🔻 **What B7 still needs, and neither is one brick.** (1) **`packages/engine`** — the HLD's "a package
first"; `packages/` holds only `strength`, and moving ~171 files is a diff that touches every import
in the repo. (2) **The route's enrichment residual:** 5 of generate-plan's 7 engine imports are L6
(`enrich`, `enrichAttribution`, `enrichRepair`, `enrichServerSave`, `freeIntro`), and they are
**interleaved across 72 lines of a STREAMING handler** — ADR-006's two-phase response returns the
rule plan before enriching — so this is not the clean seam the B4 bricks were, and it sits on the
product's core live path.

📐 **My own first count of this was wrong and the correction is the lesson.** I reported "96 script
files" import the engine; that grep matched symbol names and test files. Counted as IMPORTS over
tracked non-test files, `scripts/` is **16 files / 52 imports**. **A count of occurrences is not a
count of imports** — the same mistake as the morning's `expect_version` census.

🔴 **AND MY RESUMPTION POINT FOR THIS PHASE WAS A STALE MEMORY.** It said `ENGINE-ENTRY-01` was "the
only piece left"; that item **shipped on 2026-10-15** (`1c10f90d`, 18 → 7), as did
`ADJUST-ENGINE-ENTRY-01` (14 → 5). **A memory is a snapshot too** — re-measured before planning
against it, which is what found the real gap.

### B8: one writer touches a live plan (`ADR027-B8-WRITER-REACH`)

B8 is the live-plan retro-fix, and ADR-027 states its mechanism outright: it *"runs through `adapt` /
`create` and the one writer, **never a script `.update`**. The operator scripts' direct writes are
listed for retirement."* **Nothing listed them.** `lib/planWriterReach.test.ts` does.

🔴 **WHAT A DIRECT `.update` SKIPS — seven behaviours, each there because of a measured defect**
recorded in `savePlanForUser`'s own comments: `validateSavedPlan` (SAVE-VALIDATE-01, nine routes
wrote unchecked) · `PlanSchema` (SCHEMA-LIVE-01, the canonical schema had never run on live engine
output) · the race-identity-guarded archive (ADR-013's 3× handoff) · `supersedeWeekKeyedRows`
(PLAN-WEEK-COLLISION-01) · the `plan_weekly_notes` invalidation · `reanchorCharityGrant`
(GTM-CHARITY-04) · and ARCH-ENG-016's concurrency probe.

📐 **Measured 2026-11-30:**

| | |
|---|---|
| scripts writing `plans`/`plan_archive` directly | **18 files, 35 writes** |
| scripts going through `savePlanForUser` | **2** |
| app-side direct writers outside the owner | **1** |
| the owner (`lib/plan.ts`) | 3 writes — the control |

⚠️ **THE APP SIDE IS THE STRONG ARM AND IT IS CLOSED BUT FOR ONE DECLARED EXCEPTION:**
`app/api/generate-plan/route.ts`'s enrichment backstop, **38 live firings** of
`plan_enrich_server_saved`. ARCH-ENG-016 says the one-writer rule supersedes it, but it exists
because the CLIENT may not persist the enriched plan — so its retirement is blocked on
`BROWSER-PLAN-WRITES-01`, not on this gate. Declared with that reason; **anything NEW on the app side
fails**, and an exemption whose reason is a placeholder fails too.

🔻 **The script list is a ratchet:** it may shrink, not grow. **B8 cannot now be done the way ADR-027
says not to do it.**

#### 📐 And B8 itself is blocked, by the founder's own ordering

| | |
|---|---|
| W8's stated precondition | *"After W1–W6"* |
| items W0–W6 name that are still **OPEN** | **17 of 34**, across every one of the six waves |

⚠️ **Three independent blocks, not one.** The ordering above; a production write, which this machine
refuses as a shared-resource change; and — the one that matters most — **regenerating live plans now
would bake in a half-migrated engine.** B4's strangler has one seam left, that seam is blocked on two
coaching items, and the whole point of *"after W1–W6"* is that the retro-fix delivers the FIXED
engine. A retro-fix run today would have to be run again.

📐 **The population, measured so it needs no re-deriving: of 44 live plans, 20 runners have no row in
the activity log; 15 of those also have no `session_completions`.**
🔑 **"Runners with no logged runs" has two readings and they differ by 5 — a quarter of the
population.** A runner who has marked sessions complete has engaged with the plan without an
ingested activity, and regenerating theirs discards what they have been following. **The safer
reading is 15, and the 5 are exactly where a founder decision is needed.**

### L5: the independent verifier (B3 step 2)

**What L5 is:** a second, independent answer to *"is this plan right?"*, derived from L1's view of the runner
rather than from the plan's own claims about itself. The B3 cut-over (2026-12-04) put it in
place of `validatePlan`, which B8 deleted (2026-12-06).

| Piece | Where | Pure? |
|---|---|---|
| `verifyPlan(plan, ctx, policy)` → `VerifierFinding[]` | `lib/engine/verifier/verifyPlan.ts` | yes: no clock, no I/O, never throws |
| `gateViolations(plan, input, policy, { reshapedWeekN? })` → `Violation[]`: **the cut-over gate** (`ADR027-B3-CUTOVER`, 2026-12-04). It is the verifier, plus `HELD_CHECKS`, which holds each rule the verifier does not yet check itself. That is one rule today, `STAGED-DOOR-RATIO`, run by the old `validateStagedRace` on a base-build plan only. Its keys must equal the derived held set, and `gate.test.ts` enforces that. Callers: `composePlanWithFoundation` (generation), `runEngine`'s three enforcement sites, `validateMarketingPlan`, `validateSavedPlan` / `validateStoredPlan` / `validateRepairedPlan` (save, audit, adjust, repair). ⚠️ **A `Violation` built from a finding carries `actual: ''` and `expected: ''`**, because the finding's `detail` is the whole message. A magnitude finding's message carries its measured value and the bound (`vs()` in `verifyPlan.ts`, `VERIFIER-DETAIL-CARRIES-VALUE-01`), so the reshape fingerprint reads a worsened breach as new; every fixed-text finding is a registered presence check (`reshapeWorsening.test.ts`). Do not parse the text for numbers. `reshapedWeekN` scopes only the two week-local rules the old reshape check scoped. **The date is read, never passed:** `planAsOf(plan)`, which is `generated_at`, then `plan_start`, then the first week's date. A plan with none of them gets one `INV-PLAN-COVERS-RACE-DATE` error instead of a throw, because the save path runs in the browser. Generation judges through `judgeForConstruction` and `generateMaintenanceBlock` through `verifyMaintenanceBlock` (ADR-027 B8). The adjust path decides worsening on the gate's findings alone (`classifyReshapeViolations`). A finding that could not be evaluated carries `unverified: true` (its message still starts with `UNVERIFIED_PREFIX`), so each caller decides: the generation ladder throws, the adjust path refuses one the reshape introduced | `lib/engine/gate.ts` | yes: no clock, no I/O, never throws |
| `rulesFor(plan, policy)` → `RuleId[]` — which rules judge THIS plan | `lib/engine/verifier/verifyPlan.ts` | yes |
| `PREDICATES` (the ported rules) and `PORTED_RULES` (their ids) | `lib/engine/verifier/verifyPlan.ts` | yes |
| `UNVERIFIED_PREFIX` / `isUnverified(f)` — the unverified contract | `lib/engine/verifier/verifyPlan.ts` | yes |
| `verifyStrengthPlan` / `verifyRecoveryEase` / `verifyProgression` → `StrengthFinding[]` | `lib/engine/verifier/verifyStrength.ts` | yes |
| Pace, zone and band maths the predicates need | `lib/engine/verifier/formulas.ts` | yes |
| `verifyMaintenanceBlock(weeks, facts)` — a maintenance block judged before it is wrapped as a plan (ADR-027 B8) | `lib/engine/verifier/verifyPlan.ts` | yes |
| `summariseUnverified` — the nightly count of rules that could not be evaluated on a live plan | `lib/ops/verifierUnverified.ts` | **no**: reads the gate's output for stored plans |

**`VerifyContext` is the whole point, and it has two rules.**

- **`input` is the request RAW.** The old `validatePlan` first normalised it with the planner's `coherentGoal`; the
  verifier may not import that (ARCH-ENG-001). **A goal-dependent rule reads `profile.race.goal` — the
  normalised goal — and NEVER `input.goal`.**
- **`profile` must be built AS OF THE PLAN'S GENERATION DATE.** §10's staleness ramp makes a runner's level
  depend on the instant the profile is built, so the nightly run against an old plan must not use "now".
- 🔑 **A rule that needs the runner's LEVEL reads the profile, never the plan's own `meta`.** Checking a plan
  against the label the plan gave itself is circular. `ADR027-B3-STRICT-01` row C1 took this from 2 rules to
  9, and on the stored path two of the register's directions INVERT.

**Findings.**

- `VerifierFinding` is `{ rule_id, severity, week, day, detail }`. **`week` is the week's `n`, never its
  position** (ARCH-ENG-015); foundation weeks are `n <= 0`.
- **Severity comes from the catalogue, not the predicate.** A predicate sets `severity` only for a rule whose
  severity is CONDITIONAL (its row has a `severity_note`); every other finding takes `kind`'s mapping.
- 🔴 **A PREDICATE THAT CANNOT EVALUATE RETURNS AN UNVERIFIED FINDING FOR ITS OWN RULE — NEVER A SILENT
  PASS, AND NEVER THE END OF THE RUN.** Each predicate is isolated, so one that throws does not lose every
  other rule's findings. **`UNVERIFIED_PREFIX` is the contract**: a consumer classifies on `isUnverified`,
  never on a string of its own. ⚠️ Those two WERE two independent literals with no gate until
  `ENGINE-CONTRACT-V2-COVERAGE-01` (2026-11-26) — rewording the message would have made the nightly run
  report 0 unverified for ever, reading as *"every rule evaluated cleanly"*.
- **An unverified finding is counted and lands in `strict_only`**, so a crashing rule reads as a plan GAINING
  a code. That is deliberate: loud, not silent.

**`rulesFor` owns BOTH halves of "which rules apply".**

- **The plan's KIND**: a base-build plan gets only the base-build validators, a maintenance plan that
  recorded its base volume only the maintenance validator, every other plan the race rules. Without this the
  race rules ran on base-build and maintenance plans and raised thousands of errors production never raises.
- **The caller's STRICTNESS**: `VerifierPolicy` is `'saved' | 'stored' | 'repaired'`, **required and with no
  default**, mirroring `validateStoredPlan.ts`'s three callers by name. Only `stored` skips anything today;
  `saved` and `repaired` are both strict and are named rather than collapsed, because they are different
  callers and the next exemption may split them.
- 🔑 **The two halves belong to one owner because the old checker learned it the expensive way:** when the
  kind dispatch and the strictness lived apart, eight repair scripts took the dispatch and skipped the policy.

**Coverage, and what the cut-over gate actually is.**

📐 **191 of 192 `INV-` rules have a predicate; 1 are HELD** and the old checker keeps judging it, so **the
cut-over gate is the verifier PLUS that 1** (`STAGED-DOOR-RATIO`, which regenerates the block it judges).

✅ **6 → 1 ON 2026-12-04 (`HELD-RULE-DERIVE-02`).** The five one-dependency rules each took one call: the copy-claim
reader (now `lib/plan/copyClaims.ts`), `weekIntensityFlags`/`isOverloadWeek`, `planWeekCap` and
`calendarWeeksBetween` are allowed by name as classifiers or rule data; `assessBaseBuild` and `runWalkPlan` are the
producer's own decisions, so §111 and §117's readiness bar are derived in the verifier.

✅ **10 → 6 ON 2026-12-04 (`HELD-RULE-DERIVE-01`), AND NOT ONE OF THE FOUR NEEDED A PERMISSION.** Five of the
ten carried **no recorded reason at all**, so the list was re-derived mechanically: each rule's real dependency
set out of `lib/plan/invariants.ts`, against what `verifyPlan.ts` already imports. Three needed **nothing** new;
`INJURY-NO-HILLS` needed only the name the founder granted on 2026-11-25 and which ADR-027 itself recorded as
unused. 🔴 **ADR-027 said six of them were "genuinely structural"; the answer is one** — `STAGED-DOOR-RATIO`,
which regenerates the block via `raceBlockVerdict` and is therefore the producer checking itself. That sentence
was written when the list stood at 12. ⚠️ **Fifth time re-deriving has shrunk this list.** `RACE-WEEK-SHARPENING`
was additionally **rewritten structurally** and carries a declared `stricter` divergence: its old arm matches
`session.label` against seven words, and measured per row, 12 of 31 catalogue rows are banned by the new arm and
permitted by the old, 0 the reverse — six of the 12 being `threshold`/`vo2max` category work. ⚠ **That said
FOUR until code review re-counted it**: the filter was over the names expected, so two VO2max rows called
"Thirty-thirty" and "Rolling reps" escaped the measurement of the defect they are.

The 6 are named
in ADR-027 § Build status and that paragraph is held to the derived list by `heldRules.test.ts` — it is the
one document a founder decision is read from, and it was hand-written beside a derivable set.
⚠️ **On 2026-11-29 it GREW for the first time** — §5 Am. 3's `BUILD-ONE-VO2MAX` shipped unported, and
`heldRules.test.ts` caught it on the first run, which is the half of that gate nobody had exercised.
⚠️ **The held list is a JUDGEMENT and re-deriving it had shrunk it every time until then** — four rules have
left it (`5K10K-LR-PACE-CAP`, `RACE-WEEK-SHAKEOUT-CAP`, `VO2MAX-FLOAT-IS-A-CEILING`, then `DELIVERED-RAMP`
and `TAPER-DELIVERED-DEPTH` together), each because the helper it was said to need turned out to be the old
checker's own. **Re-read a held reason before quoting the count.**
⚠️ **One ported rule, `ZONE-LABEL-HAS-PRESCRIPTION`, can never fire in production** and is named dead in the
harness. ⚠️ **Strength is a SEPARATE ENTRY POINT with a DIFFERENT finding shape** — `StrengthFinding` carries
`at: string | null` where `VerifierFinding` carries `day` — and its 50 rules are outside `PORTED_RULES` by
construction, which is why `heldRules.test.ts` pins its population to `INV-` only.

**Readers today:** the gate (`lib/engine/gate.ts`), which every runner-facing judgement goes through since the B3
cut-over, and `generateMaintenanceBlock` through `verifyMaintenanceBlock` (ADR-027 B8). The nightly shadow that
compared L5 with the old checker (the `verifierShadow` module) was deleted with the old checker's production paths. Gates: `lib/engine/verifier/verifierStrict.test.ts`,
`verifierAgreement.test.ts`, `verifierIndependence.test.ts`, `verifierBaseBuild.test.ts`,
`verifierMaintenance.test.ts`, `verifierStatic.test.ts`, `verifierStrength.test.ts`, `heldRules.test.ts`,
`formulas.test.ts`, `lib/ops/verifierUnverified.test.ts`. ⚠️ **There is no `verifyPlan.test.ts`** — this line
named one, and `backlog:verify § 1b` is what said so, on CI, after a code review had caught its twin.

🔻 **What L5 does not prove.** (This paragraph said it had never refused a save; that stopped being true at the B3 cut-over, 2026-12-04, when the gate became the save path's judge.) Its
agreement with the old checker is measured on the golden corpus and on the live fleet as of 2026-11-25 — **not on
plans stored since.** 📐 **44 stored plans: 1 would GAIN a code, 0 would LOSE one, 0 escalations, 0 unable to
evaluate.** ⚠️ **That `1` is not a rounding of zero and must be quoted with the rest**: it is the one plan whose level
is not comparable, so **0 COMPARABLE plans gain a code** — the figure the cut-over actually rests on, and the reason
`VERIFIER-STORED-LEVEL-01` was a blocker. A first draft of this paragraph quoted the three zeroes and dropped the
non-zero row, which reads as full agreement; code review caught it. And
`PREDICATES` is a map, so a rule can be ported, agree with the old checker on every corpus plan, and still be
unreachable for the population that matters: `invariant:liveness` is the harness for that question, and since
ADR-027 B8 it wakes the gate's rules.

### What stays outside the service

- **Tier resolution and auth** (ADR-003): `resolveTier` at the route. The distance paywall is a commercial
  403 at the route.
- **Persistence**: `savePlanForUser`, `plan_archive`, `supersedeWeekKeyedRows`.
- **Enrichment** (ADR-006, L6): an async job the route calls after the synchronous rule plan is returned.
  `generateFreeIntro` and `enrich` call Anthropic and stay the caller's; their output is re-verified.
- **IO the engine needs**: the route reads the stored plan and `fetchWeeklyLoad` for `checkpoint.evaluate`
  and hands them in.
- **Recording telemetry**: the engine returns events and findings; the caller writes `ops_events`.

### What § v2 does not prove

- Nothing serves it. The request schema, result union and HTTP mapping are unexercised by any route.
- **`Decision` has no producer.** Its shape will be tested by the B-phase that produces it (B4) and may need
  to change then. ⚠️ **This line said `Rule` had none either, and that stopped being true at B3 step 1** —
  `RULES` has 221 rows and L5 reads them, measured 2026-11-26 while writing § L2. A contract asserting an
  absence that has since been filled is the shape `audit-docs.sh` cannot see: it proves a record EXISTS, not
  that it is TRUE. `RunnerProfile` has a producer (B2); its `observed` block and `capacity` have no reader,
  and nothing has run `fetchRunnerFacts` against the live database.
- Plan v2's `derived_set.blocks` is checked as an array only; ADR-019's step shape is not schema-checked.
- `v1_carry` admits any undeclared week key on the adapter path. Only the corpus assertion stops a producer
  using it, and a cast-only week field written by a path the corpus does not reach would be carried silently.
- The stored-plan round trip ran once, read-only, on 2026-11-21 (43 live + 80 archive). It cannot run in CI;
  a plan stored after that date is covered only by the key-set gate and the corpus test.
