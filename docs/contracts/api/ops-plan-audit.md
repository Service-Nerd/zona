# API Contract — `GET|POST /api/ops/plan-audit` + the cause classifier (OPS-DIGEST-STORED-PLAN-DEBT-01)

**Tier:** Ops/internal — not user-facing, no FREE/PAID gate.
**Owner:** `app/api/ops/plan-audit/route.ts` (the pass) · `lib/ops/storedPlanProbes.ts` (schema + HR-band codes) · `lib/ops/regressionVsNewRule.ts` (**why** a code set changed) · `lib/ops/planWeekCollision.ts` (the collision probe).
**Auth:** `CRON_SECRET` via `Authorization: Bearer <secret>` or `x-cron-secret`. 403 otherwise.
**Closes:** `PLAN-AUDIT-01` (the daily constitutional audit) and `OPS-DIGEST-STORED-PLAN-DEBT-01` (what the change MEANS).

---

## What it does

Runs `validateStoredPlan` plus the schema and HR-band probes over **every stored plan** and
records breaches as `ops_events` of kind `plan_rule_invalid`.

🔴 **IT IS `validateStoredPlan`, AND THE DISPATCH IS THE POINT (AUDIT-PLAN-KIND-01 +
AUDIT-MAINTENANCE-KIND-01, 2026-10-09).** This line read *"Runs `validatePlan`"* and the route
in fact called `validateReshapedPlan` on **every plan kind**, which is the race-plan
constitution. `validateStoredPlan` now picks the constitution that applies to the plan's
`plan_kind`:

| `plan_kind` | validator |
|---|---|
| `base_build` | §116's `validateBaseBuildBlock` |
| `maintenance` | §75's `validateMaintenanceBlock`, from the three `source_*` fields the plan stamped |
| `race` / absent | `validateReshapedPlan` |

**Measured the day it changed: the fleet's reported errors went 363 → 262**, because the two
base-build plans were contributing **101 phantoms** — mean 50.5 against 8.2 for every other
plan — by being asked whether a plan with no start line had annotated its prep time. A reader
of this contract would have mis-read those counts.

⚠️ A maintenance plan **without** the `source_*` stamp falls through to
`validateReshapedPlan` rather than reporting clean. An empty result would read as *"this plan
is fine"*; the fall-through is loud and imperfect, which is the safer wrong answer.

It exists because `generateRulePlan` validates at generation time but in production only
`console.error`s and returns the plan — and a console line on a Vercel function is not a record.
A plan can also become invalid *after* generation, via a reshape or a maintenance-block append.

## It alerts on a TRANSITION, not on state — and that is deliberate

A first run over production found 15 of 15 stored plans invalid, almost all legitimate historical
debt: plans generated before a principle existed, which per the live-plan policy are **not**
backfilled. A probe that alerted on *"is this plan invalid?"* would fire on every row every day
forever and train everyone to ignore it.

So it alerts when a user's **set of violation codes differs from the last set recorded for them**:

| situation | behaviour |
|---|---|
| first sighting of a plan's debt | one row, then silence |
| a NEW violation class appears | alerts immediately — the regression case |
| a violation is FIXED | alerts once, so improvement is visible too |

Self-baselining: no snapshot to maintain and no cutoff date to go stale.

## 🔴 But a transition is AMBIGUOUS, which is what `cause` answers

A code set changes for two opposite reasons and they present identically:

| cause | right response |
|---|---|
| the engine started producing bad plans | **urgent** |
| we shipped an invariant that judges OLD plans | information, queue a remediation |

**Measured cost: on 2026-10-03 the morning digest reported two code-set changes as defects and a
full day went to proving neither was one** — §82's exemption was missing from a checker, and §121's
invariant was enforcing a proxy. Nothing in the report could distinguish them.

`lib/ops/regressionVsNewRule.ts` decides it by **regenerating the plan from its own stored
`generator_input` with today's engine** and re-validating. No date bookkeeping, no table of "when
did each invariant ship" to go stale.

```ts
type CodeVerdict =
  | 'engine_regression'      // today's engine reproduces it from the same inputs. Act.
  | 'rule_newer_than_plan'   // it does not. Remediation queue.
  | 'undecidable'            // no comparable plan could be regenerated. NOT an all-clear.
```

Only codes that are **new since the last sighting** are classified — regeneration is not cheap and
a code already present was already triaged.

### ⚠️ Two properties that are load-bearing, both earned by falsification

1. **It runs the FULL pipeline.** `generateRulePlan` does **not** compose the foundation block —
   `composePlanWithFoundation` does (ADR-020). The first version stopped at generation, so all four
   affected live plans regenerated with **0 foundation weeks**;
   `INV-PLAN-FOUNDATION-WEEKDAY-HAS-DURATION` structurally could not fire and every one came back
   `rule_newer_than_plan`. **A real engine regression in a foundation week would have read as
   "nothing to see".** Composition is dated by the plan's `generated_at`, because the runway gap is
   a function of when the plan was MADE.
2. **It refuses to answer unless the regenerated plan is SHAPE-COMPARABLE** — same week count, same
   foundation weeks, same foundation weekday sessions, session count within 25%. Otherwise
   `undecidable`. A violation that vanished because the construct vanished is not a violation that
   was fixed.

## Response

```ts
{
  ...summary,                      // the existing audit summary
  // DIGEST-REPAIRABLE-01 — present ONLY when at least one plan carries a
  // violation that has a remedy. ABSENT, never zeroed, when there is nothing
  // to do. See § Repairable damage below.
  repairable?: {
    plans:    number,              // distinct plans, counted once each
    by_code:  Record<string, number>,   // commonest first
    command:  string,              // a DRY RUN; `--apply` is never advertised
  },
  // AUDIT-STEP-UNDECLARED-01 (2026-10-10) — WHEN `invalid` RISES, WHICH RULE IS NEW?
  // `lib/ops/planAuditCodeStep.ts` is the owner; the previous summary is read from
  // the history rows this route already fetches, so there is no second query.
  codes_seen: string[],            // every distinct violation code this run, sorted, @suffix stripped
  codes_new_since_last_run?: string[],  // present ONLY when a code is genuinely new — see below
  // RCA-1026 monitoring (2026-10-27) — runners told their goal is past their current fitness (§120 Am. 2), read from
  // the decision each plan RECORDED (`meta.goal_pace_reach` / `meta.goal_pace_withheld`), never re-derived.
  // `lib/ops/planAuditGoalGap.ts` is the owner. PRESENT EVERY RUN, zeros included (unlike `repairable`): a count that
  // is 0 today and 40 tomorrow is the signal. Plans built before 2026-10-27 carry neither field and count in neither.
  goal_gap: { decided: number; withheld: number; median_gap_pct: number | null },
  // OPS-AUDIT-CADENCE-DOC-01 (2026-11-08) — hours between the previous `plan-audit-summary`
  // row and this run, to one decimal. `lib/ops/planAuditCadence.ts` is the owner; the previous
  // summary's timestamp comes from the same history rows, so there is no second query.
  // ⚠️ ABSENT, NEVER ZERO — see below. A reader must treat absence as UNKNOWN, not as fine.
  hours_since_previous_run?: number,
  unchanged: number,               // breaching, same code set as last time — not re-reported
  changed:   number,
  flagged:   Array<{ user_id: string; codes: string[]; state: 'new' | 'changed' | 'resolved' }>,
  collisions: number,              // PLAN-WEEK-COLLISION probe hits

  cause: {
    engine_regression:  number,
    rule_newer_than_plan: number,
    undecidable:        number,
    regressionCodes:    string[],  // sorted; the codes to act on
    actionable:         boolean,   // ⚠️ TRUE for `undecidable` as well as for a regression
  },
  verdict_notes: string[],         // up to 20, why each classification reached its verdict
}
```

**`actionable` is the only field that should page anyone**, and it is deliberately true for
`undecidable`: *"we could not tell"* must never read as *"fine"*, which is precisely what the first
version of the classifier produced.

Per-plan verdicts are also written into the `plan_rule_invalid` event detail as `verdicts` and
`verdict_note`, so triage does not have to re-derive them — **and as a sentence in `reason`**, via
`verdictReason()`.

🔴 **A PLAN WITH NO `meta.generator_input` IS NOT CLASSIFIABLE, AND IT IS NO LONGER SILENT ABOUT IT** *(`BASEBUILD-AUDIT-BLIND-01`, 2026-10-10)*. `classifyCodes` yields **no verdicts** for such a plan — correctly, there is nothing to regenerate from — and that produced a hole:

| | before | now |
|---|---|---|
| counted as invalid | ✅ yes | ✅ yes |
| `verdicts` | — (correctly empty) | — (correctly empty) |
| `verdict_note` | ❌ **dropped** — gated on verdicts existing | ✅ recorded whenever a note exists |
| `reason` (what Q4 prints) | ❌ **null** — `verdictReason` returned null on an empty map | ✅ `NOT CLASSIFIABLE — …` |

**Measured: 9 of 34 live plans** carry no stamp (2 `base_build`, 7 race plans from April–June 2026 that predate the field). Their violations were counted and **their cause was never reported**, which is the exact state this module's own `undecidable` branch exists to prevent — *"could not tell" is not "fine"*. The rule was written; one case escaped it.

⚠️ **The sentence says PERMANENT, not transient.** A regeneration failure may clear on the next run; a missing stamp never will for that row, and remediation is founder-gated under the live-plan policy. The sentence names `BASEBUILD-GENINPUT-REMEDIATION-01` so the reader does not re-triage it nightly.

⚠️ **`NO_INPUT_NOTE` is exported from `regressionVsNewRule.ts` and the route uses it** — `verdictReason` branches on that text, so a second literal in the route would silently stop matching. One copy, asserted.

⚠️ **`reason` is not a duplicate of `verdicts`; it is the field the CONSUMER already reads.** The
daily digest's Q4 selects `detail->>'reason'` and prints it, so writing there means the existing
consumer reports the verdict without depending on a second edit somewhere untestable. The three
sentences are mutually exclusive and a regression outranks an undecidable, asserted in
`regressionVsNewRule.test.ts` — a digest that reads "NOT A DEFECT" over a regression would be worse
than silence.

## ADR-027 B3 step 3 — the verifier's shadow run (`verifier_shadow`, 2026-11-25)

The route also runs `lib/engine/verifier/verifyPlan.ts` beside `validateStoredPlan` on every plan it reads, and reports
what would change if the verifier replaced the old checker. **Observe-only, and structurally so.** Owner:
`lib/ops/verifierShadow.ts`; gate `lib/ops/verifierShadow.test.ts` (35 cases).

⚠️ **Since the B3 cut-over (`ADR027-B3-CUTOVER`, 2026-12-04) `validateStoredPlan` IS the verifier gate**, so the shadow
compares the verifier against the OLD dispatch, `legacyValidateStoredPlan`, called separately. That call has its own
`try`: an old-checker throw costs the plan its shadow row, never the run. The per-user code set and the transition
alert read the gate's output. 📐 On the 45 live plans the two give an identical rule and severity set, so the switch
raises no transition alert.

```ts
verifier_shadow: {
  assessed: number,                      // plans the verifier could judge
  not_assessed?: Record<'no_generation_date' | 'context_failed' | 'verifier_threw', number>,
  plans_strict_only: number,             // would GAIN at least one code — the cut-over figure
  plans_reshape_exempt: number,          // flagged only by a rule the BASELINE drops (see below)
  plans_escalated: number,               // same rule, warn -> error
  plans_lost: number,                    // would LOSE a code the old checker reports today —
                                         // INCLUDING to a decline (see plans_unverified_only)
  plans_unverified_only: number,         // a rule COULD NOT EVALUATE: neither verdict nor silence
  plans_level_mismatch: number,          // the profile re-derives a level the plan was built at
  plans_strict_only_level_mismatch: number,   // the subtraction a reader needs
  strict_only_by_rule: Record<string, number>,
  reshape_exempt_by_rule: Record<string, number>,
  lost_by_rule: Record<string, number>,
  unverified_only_by_rule: Record<string, number>,
  rules_fired: number,
  rules_same_instances: number,
  instance_delta_by_rule: Record<string, [newCount: number, oldCount: number]>,
  new_findings: number, old_findings: number, unverified: number,
}
```

🔴 **A DECLINE IS NOT A VERDICT, AND BEFORE 2026-11-27 IT WAS COUNTED AS ONE**
(`VERIFIER-UNVERIFIED-KEY-COLLISION-01`). An `unverified:` finding means *"this rule could not
evaluate"*. It used to be folded into the verdict population as an ordinary `error`, so
`plans_strict_only` counted a decline as a code the verifier GAINED, `plans_escalated` read a `warn`
old finding against it as an escalation, `new_findings` and `instances` counted it as a finding —
and **`plans_lost`, which joins on rule id, could not see a real old finding REPLACED by one.**

So read these three together:

| Field | Means |
|---|---|
| `plans_strict_only` | the verifier reached a verdict the old checker did not |
| `plans_lost` | the old checker reached a verdict the verifier did not — **including where the verifier declined** |
| `plans_unverified_only` | a rule could not evaluate at all. Excluded from every verdict figure above |

⚠️ **`plans_unverified_only` is not a subset of `plans_lost`.** A rule may decline where the old
checker was also silent (no loss) or where it had a verdict (a loss). The two are read side by side.

📐 **Live, 2026-11-27 (44 plans):** `plans_strict_only` **0**, `plans_lost` **0**,
`plans_escalated` **0**, `plans_unverified_only` **0**, `unverified` **0**,
`plans_level_mismatch` **0**, `rules_fired` **48** with **46** identical instance counts,
`new_findings`/`old_findings` **467 / 484**. Two instance deltas:
`INV-PLAN-LARGEST-SESSIONS-SPACED` **[102, 95]** and `INV-PLAN-NO-INVENTED-AGE` **[1, 25]**.
⚠️ **Read these from the route, never from here** — the figures this section published before that
date (1 strict-only on the level-mismatched plan, 51 rules fired) were true when written and went
stale when `VERIFIER-STORED-LEVEL-01` shipped, and nothing compares the two.

Also recorded as `plan_rule_invalid` with `source: 'plan-audit-verifier-shadow'` — **a third source, read by
neither existing consumer**: the per-user dedupe filters `source === 'plan-audit'` and the fleet step reads
`'plan-audit-summary'`. So a strict reading cannot enter the transition alert, and that holds without anyone
remembering it.

**The profile is built as of each plan's `meta.generated_at`** (falling back to the row's `created_at`), never from
the clock: §10's staleness ramp moves a runner's level with time, so a profile built "now" is not the one the plan was
built against. 🔑 **When neither date exists the plan is NOT assessed** — reaching for today would write absence as a
value, in the measurement a cut-over decision rests on. Measured 2026-11-25: 0 of 44.

⚠️ **THE JOIN IS BY RULE ID**, because the transition alert compares CODE SETS: a rule both checkers fire on different
weeks changes nothing a digest reads. `instance_delta_by_rule` covers what that cannot see — see below.

🔴 **TWO READINGS ARE NOT STRICTNESS, AND THE FIRST RUN COUNTED BOTH AS IF THEY WERE.** It reported 8 plans flagged;
7 were the comparison asking a harsher question than its baseline, and the 8th a level the profile re-derives.
- **`reshape_exempt`** — the baseline is `validateReshapedPlan`, which filters `RESHAPE_SKIP_INVARIANTS`
  (`INV-PLAN-COVERS-RACE-DATE`, `INV-PLAN-RACE-ON-RACE-DAY`) because they fire on every legacy plan that ends short of
  race day. The verifier has no such policy: **7 of 44 live plans, 12 findings.** `VERIFIER-RESHAPE-POLICY-01`.
  ⚠️ The set is **read from its owner in `invariants.ts`**, never copied, so the two cannot drift.
- **`level_mismatch`** — `storedPlanInput` takes the levels from `meta`, but `fitnessAssessment.ts:201` lets
  `input.fitness_level` win the INTENSITY band and nothing reads `input.fitness_intensity_level`, so a §79-elevated
  plan re-derives as a beginner: **1 of 44, judged against a quality ceiling of 0 for 7 weeks.**
  `VERIFIER-STORED-LEVEL-01`. ⚠️ **Deliberately not patched here** — composing a different profile inside the
  measurement would only make it agree with itself.

📐 **AND THE TOTALS NEARLY CANCELLED**, which is why `instance_delta_by_rule` exists: 489 new findings against 487 old
read as agreement, and that `+2` was **+8 on one plan's `INV-PLAN-LARGEST-SESSIONS-SPACED`** (B3's ranking fix
reaching the fleet: 103 against 96 over the same 18 plans) and **−24 on one plan's `INV-PLAN-NO-INVENTED-AGE`**
(plan-wide for the verifier, per-week for the old checker) almost netting out. Neither changes a code set. The field
lists ONLY the rules whose counts differ — **5 of 51 fired** — so a doubling cannot hide inside a sum again.

**Live result, 2026-11-25 (44 plans, 39 race + 5 base-build):** 44 assessed · **1** would gain a code and it is the
one level-mismatched plan, so **0 comparable plans gain a code from a held reading** · **0** would lose one · **0**
escalations · **0** rules failed to evaluate.

## Consumers

- The **daily ops digest** — a cloud routine, not repo code (editable via RemoteTrigger).
  ✅ **Wired 2026-10-04**: its Q4 now selects `verdicts` and `verdict_note`, carries the three-way
  interpretation, and gained a pre-escalation check 0 — *the violation may be a defect in the
  CHECKER, not in the plan*. Verified byte-identical after the write; next run 2026-10-04 06:09.
  ⚠️ **`reason` is the belt to that braces**: even with the prompt unchanged, the digest would have
  printed the verdict, because `reason` is a field it already read.
- No app or website surface reads this route. It is ops-only.

## Limits, stated

- `MAX_PLANS = 5000`. If hit, the audit needs pagination rather than a silently truncated pass, so
  it is reported, never hidden.
- A plan with **no `generator_input`** cannot be classified at all — `verdict_note` says so rather
  than defaulting to a verdict. 🔴 **And it cannot be VALIDATED either**, so it is absent from
  `invalid`, from `flagged`, and from `cause`. **Measured 2026-10-04: 8 of 30 stored plans.** Seven
  pre-date the field; the eighth is a `plan_kind: base_build` on-ramp plan from 2026-10-02 whose
  producer never writes it, so that blindness is **permanent for that plan type and grows with every
  on-ramp runner** — `BASEBUILD-AUDIT-BLIND-01`. ⚠️ **`checked` is therefore NOT the plan count**, and
  a reader who treats it as one will believe the fleet is fully audited when 27% of it is not.
- The known baseline, so a RISE is visible. ⚠️ **TWO DIFFERENT MEASURES, AND CONFUSING THEM CAUSED A
  FALSE ALARM** (`PLAN-AUDIT-BASELINE-UNITS-01`, 2026-10-05):
  - **`invalid` counts PLANS with ANY code** from the three probes — invariants at **any severity**,
    plus `SCHEMA:` and `HR-`. Earlier figures: 10/21, 11/23, 16/29, 15/30.
    🔴 **THE "10–16 EVERY DAY" BAND IN THIS LINE WENT STALE AND THE DAILY DIGEST QUOTED IT BACK AS
    EVIDENCE OF A REGRESSION** (2026-10-10). Measured from `ops_events`:

    | date | checked | invalid |
    |---|---|---|
    | 10-05 | 30 | **15** |
    | 10-06 | 30 | **20** |
    | 10-07 | 30 | 20 |
    | 10-08 | 31 | 21 |
    | 10-09 | 33 | 21 |
    | 10-10 | 34 | **22** |

    **The step was 15 → 20 on 2026-10-06 with `checked` FLAT at 30**, caused by
    `INV-PLAN-PEAK-RACE-SPECIFIC-REACHED` shipping at 13:55 that day (`e56f8e7a`, §93 Am.1,
    severity `error`) — the audit ran 34 minutes later. A new error invariant judging existing
    plans is CORRECT (the live-plan policy never backfills doctrine); the defect was that the step
    was never DECLARED, so the digest reached for *"the audit is seeing more plans"*, which
    `checked` flatly contradicts. **Six of those plans were regenerated clean on 2026-10-10; one
    was reverted — see `REGEN-LIVE-PLAN-GUARD-01`.** ⚠️ **Do not re-pin a band here.** A band in a
    contract is a number that rots and then gets quoted; `codes_new_since_last_run` below is the
    mechanism that replaces it.
  - **30 violations across 7 plans** counts only **error-severity invariant** violations on plans that
    have a stored `generator_input` — the remediation queue (`STORED-PLAN-DEBT-QUEUE-01`), expected to
    persist because the live-plan policy forbids the regeneration that would clear them.
  🔴 The digest prompt was given the second figure as a floor for the first. **They were never
  comparable**, and on 2026-10-05 the digest correctly spotted the mismatch and wrongly blamed the
  audit. Corrected in the prompt the same day.

## The code step — `codes_seen` / `codes_new_since_last_run` (AUDIT-STEP-UNDECLARED-01, 2026-10-10)

**`checked` and `invalid` cannot say WHY the number moved**, and on 2026-10-06 it moved with
`checked` flat. Per-USER code transitions were already detected (that is what `flagged` and
`verdicts` are); what was missing was the **FLEET** view.

- **`codes_seen`** — every distinct violation code across breaching plans this run, sorted.
  ⚠️ The per-site suffix is stripped: `INV-INPUT-LONGEST-LE-WEEKLY@w0:-` and the bare form are
  the **same rule**, and live data carries both. Comparing them raw would report a rule as new for
  firing on a different week, which is the exact false alarm this field exists to prevent.
- **`codes_new_since_last_run`** — codes present now and absent from the previous summary.

**Two absence rules, both load-bearing:**
1. ⚠️ **ABSENT when nothing is new**, following `repairable`'s convention in this same route: a
   digest line reading *"new codes: 0"* every morning is the noise the field exists to avoid being.
2. 🔴 **ABSENT when there is NO BASELINE.** With no previous summary in the history window every
   code looks new, so a first run would declare the entire constitution as a step. **A confident
   wrong answer is worse than silence**, so the field requires a prior set to compare against.

Owner: `lib/ops/planAuditCodeStep.ts` (pure, so it is testable without the route). Gated by
`lib/ops/planAuditCodeStep.test.ts` — 7 arms, falsified 5 ways.

## The cadence field — `hours_since_previous_run` (OPS-AUDIT-CADENCE-DOC-01, 2026-11-08)

🔴 **THE DIGEST ASKED *"did the audit run today?"* AND REPORTED *"ran once and has not run
since"* — true within a calendar day and false about the world.** The workflow is scheduled
`45 7 * * *`, and GitHub Actions best-effort scheduling on free runners lands it hours later, so
a reader checking at 09:00 UTC is asking about a run that will not happen for five more hours.

📐 **MEASURED over 54 consecutive days (2026-09-16 → 2026-11-08), zero gaps:**

| | |
|---|---|
| Landings | **11:46 – 17:27 UTC** |
| Lag vs 07:45 | **241 – 582 min** (4 h 01 m – 9 h 42 m); mean 374, p50 379, p95 504 |
| Over 6 h late | 29 of 54 runs; over 8 h, 6 |
| Interval between runs | **21.8 h – 26.9 h**, and over 24 h on **25 of 53** intervals |

🔑 **So the route publishes the INTERVAL and the reader stops doing calendar arithmetic.**
Hours-since is a property of the data; "did it run today" is a property of whichever clock the
reader happens to hold.

⚠️ **ABSENT, NEVER ZERO.** `?? 0` on a staleness field asserts *"it ran a moment ago"*, which
is the most dangerous available value for this particular number — the absence-as-a-value class
this repo has paid for repeatedly. **Absence means UNKNOWN and must never be read as fine.**

🔻 **AND ABSENCE IS A FUNCTION OF FLEET SIZE, NOT OF TIME.** The previous summary is read
out of a 1,000-row window over `kind='plan_rule_invalid'`, which also holds one row per breaching
plan per run. At ~16 rows a day that window is about two months; as the fleet grows it shrinks in
days, and the field goes absent before anything is wrong.

🔻 **NO THRESHOLD, DELIBERATELY** — no `stale`, no `late`, no verdict. A line drawn at a day
would fire on 25 of 53 ordinary intervals, which is NOISE-GATE-01; and the route's own
`newest_invalid_plan_age_days` block already makes the argument that *"a hardcoded window would
rot silently the first time the deploy cadence changed"*.

🔻 **NO LAG-AGAINST-SCHEDULE FIELD, EITHER.** The route cannot tell a cron POST from a
`workflow_dispatch` or a hand-run GET, so a per-run *"late by N minutes"* would be computed
against a schedule that may not have triggered it — a number whose meaning depends on provenance
the route does not have. That measurement is stated once, with its method and date, in
`.github/workflows/ops-cron-plan-audit.yml`'s header.

⚠️ **THE OTHER HALF OF THE ITEM IS OUTSIDE THIS REPO.** The daily digest is a cloud routine; it
must be changed to read this field instead of asking "today". Publishing the number is what makes
that change possible, and it is not the same thing as having made it.

---

## The age fields — `newest_invalid_plan_age_days` means CREATION (PLAN-AUDIT-AGE-SOURCE-01)

🔴 **It was computed from `updated_at` while being named for the plan's age**, and the route did not
even `select` `created_at`. Measured on the 2026-10-04 run: **23 plans fell in the `0-1d` bucket and
nine had been generated 63–166 days earlier** — rewritten by `RACE-WEEK-VOLUME-REMEDIATE-01` and
`FOUNDATION-BUDGET-01` the day before, not regenerated. One created **2026-04-21** was reported as
under a day old. The digest's escalation rule reads that bucket as *"the current engine has recently
produced a bad plan"*, so the inference was false for nine of them.

```ts
newest_invalid_plan_age_days      // by created_at — "did we just GENERATE this badly?"
invalid_by_plan_age               // same question, bucketed 0-1d / 2-7d / 8-30d / 31d+
newest_invalid_modified_age_days  // by updated_at — "did something just TOUCH a plan into breach?"
modified_recently_but_older       // the divergence, counted: written <1d but generated earlier
```

⚠️ **The modification signal is kept, not replaced.** A reshape or a maintenance-block append pushing
a previously-valid plan into violation is a real hazard and is the case the route's own header was
reaching for. Collapsing the two into one number is what made both unreadable.

Owner: `lib/ops/planAuditAges.ts → summarisePlanAges()`, extracted so it can be gated — the route had
no test, and an inline reduce in a Vercel handler cannot have one. `ageDays` returns **null** for a
missing, unparseable or future timestamp, never 0: a 0 would read as "brand new".
- `cause` counts **codes**, not plans: one plan contributing three new codes contributes three.

## `foundation_week_violations` counts REAL foundation weeks (AUDIT-FOUNDATION-MISCOUNT-01, 2026-10-09)

The field counts violations whose `week` is a week **the plan actually carries at `n <= 0`**
(ADR-020), derived by `lib/ops/regressionVsNewRule.ts → foundationWeekViolations(plan, errors)`.
**The route must not compute this itself.**

🔴 **It was `errors.filter(v => (v.week ?? 1) <= 0).length`, and that was wrong on every plan
that had any violation.** Two conventions collide on one sentinel:

| | |
|---|---|
| ADR-020 | a foundation week has `n <= 0` |
| `invariants.ts:1013` | `week: 0` means *"input-level, plan-wide, NO specific week"* |

**64 invariants use `week: 0`.** Measured across all 32 stored plans: **49 phantom
"foundation" violations on 19 plans, true value 0 on every one**, across 15 distinct codes.
On 2026-10-08 it made the daily digest escalate a non-existent engine regression and
recommend a generator fix for a data-entry problem.

## Verdicts, and the one that is new

| Verdict | Means | Pages? |
|---|---|---|
| `engine_regression` | today's engine reproduces it from the same inputs | **yes** |
| `rule_newer_than_plan` | the rule post-dates the plan; remediation queue | no |
| `undecidable` | no comparable plan could be regenerated. **Not clean** | **yes** |
| `input_breach` ⭐ | an `INV-INPUT-*` code: the runner's STATED input is wrong. **Not clean** | no |

⚠️ **`input_breach` exists because replay cannot speak to the engine here.** The input is
stored, so regenerating from it reproduces an input breach **by construction** — the code
could only ever receive `engine_regression`. It does not page (waking someone for a
data-entry problem is the noise that made this field unread in the first place) and it is
**not** clean: `summariseVerdicts().inputBreaches` carries it, and `verdictReason` names it
in prose.

⚠️ **The discriminator is the `INV-INPUT-` PREFIX, never `week === 0`** — the shared sentinel
is the collision above, so reusing it would rebuild the defect inside its own fix.

⚠️ **This path is ENVIRONMENT-DEPENDENT.** `generateRulePlan` and `validatePlan` throw on
error severity under `NODE_ENV=test`/`development` and log in production (ADR-006). A
breaching input therefore yields `undecidable` under test and reached `engine_regression` in
production. Any test of this path must stub `NODE_ENV=production` or it asserts a verdict the
live system never emits.



## Repairable damage — `repairable` (DIGEST-REPAIRABLE-01, 2026-10-09)

**The audit described; this field instructs.** `lib/ops/repairableDamage.ts →
summariseRepairable` owns it.

🔴 **IT IS A STANDING REPORT, AND THAT IS THE OPPOSITE RULE FROM THE CODE-SET
ALERT ABOVE.** `PLAN-AUDIT-01` alerts on a **transition** because *"an alert that
always fires is an alert nobody reads"* — correct for debt with no known remedy.
It is wrong for damage that has one, and the six-day gap is the proof: the
recalibration defect (`RECAL-PACE-TWO-WRITER-01`) broke three live plans on
**2026-10-03**, the transition alert fired once and then went quiet — correctly,
by its own rule, because nothing changed after that — and **the damage sat for six
days** while the digest said nothing. It surfaced only because the founder read an
unrelated line in the same report and asked about it.

A standing count does not decay into noise here because it is **self-clearing**:
one command fixes it and the field disappears. *"Something happened"* is worth
saying once; *"this is still true, and here is the fix"* is worth saying until it
is not.

⚠️ **ABSENT, NEVER ZEROED.** A digest line reading `repairable: 0 plans` every
morning is exactly the noise this exists to avoid being. Absence is the clean
signal.

⚠️ **ONE LIST, SHARED.** The codes it counts come from `REPAIRABLE_CODES` in
`lib/plan/planRepairs.ts` — the same list the repair script's own population
filter reads. So the digest can never advertise a command that does not cover the
damage it is reporting. That drift already happened once inside the script itself:
it selected plans by one code, and a plan carrying eight repairable violations
dropped out of its target set the moment the first was fixed.

⚠️ **THE COMMAND IS A DRY RUN AND IS ASSERTED TO BE.** `--apply` is never
advertised: a digest should not hand over a live write. The dry run prints a
per-plan before/after diff, and every write archives the prior plan first.

**Verified against production both ways (2026-10-09):** 21 invalid plans and the
field **absent**, because the repairs had already run; with one synthetic damaged
plan added it returns `{ plans: 1, by_code: { INV-PLAN-HEADER-PACE-MATCHES-WORK:
1 }, command: … }`.

🔻 **THE DIGEST PROMPT ITSELF IS NOT REPO CODE.** The daily ops digest is a cloud
routine. This field makes the information available; **surfacing it is a one-line
change to that routine's prompt**, which is the founder's to make.

**2026-12-05 (`ADR027-B7-DOORS`):** engine imports now come through `@/lib/engine`. The route's request and response are unchanged. ⚠️ One behaviour fix rides with it, in `lib/ops/regressionVsNewRule.ts`: a fresh plan is now judged with `validateStoredPlan`, the same checker that produced the stored codes it is compared against. Before, the fresh side used `validatePlan` and the stored side the verifier gate (since B3). Whether that ever misreported a code on a live plan is not measured.
