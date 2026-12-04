import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { secretMatches } from '@/lib/security/secrets'
import { recordOpsEvent } from '@/lib/ops/recordOpsEvent'
import { findWeekCollisions, type LiveWeekRow } from '@/lib/ops/planWeekCollision'
import { validateStoredPlan, legacyValidateStoredPlan } from '@/lib/plan/validateStoredPlan'
import { storedPlanCodes } from '@/lib/ops/storedPlanProbes'
import { summariseRepairable } from '@/lib/ops/repairableDamage'
import {
  classifyCodes, verdictReason, summariseVerdicts, foundationWeekViolations, NO_INPUT_NOTE,
  type CodeVerdict,
} from '@/lib/ops/regressionVsNewRule'
import { summarisePlanAges, type PlanAgeRow } from '@/lib/ops/planAuditAges'
import { summariseCodeStep } from '@/lib/ops/planAuditCodeStep'
import { summariseGoalGap } from '@/lib/ops/planAuditGoalGap'
import { cadenceSinceLastRun } from '@/lib/ops/planAuditCadence'
import {
  shadowVerifyPlan, summariseVerifierShadow, type ShadowRow,
} from '@/lib/ops/verifierShadow'
import type { Plan } from '@/types/plan'
import type { Violation } from '@/lib/plan/invariants'

// GET/POST /api/ops/plan-audit — PLAN-AUDIT-01 daily constitutional audit.
//
// Runs validatePlan over every STORED plan and records the ones that breach
// their own constitution.
//
// WHY THIS EXISTS
// `generateRulePlan` validates at generation time, but in production it only
// console.errors and returns the plan (never break the runner) — and a console
// line on a Vercel function is not a record. Worse, a plan can become invalid
// AFTER generation: a reshape or a maintenance-block append.
//
// On 2026-09-03 three separate INV-PLAN-MAX-WEEKDAY-MINS defects were found in a
// single day, each having shipped behind a green suite (792 tests, 18,060 swept
// plans) because the sweep's hand-authored grid could not reach them. Every one
// would have been caught here within 24 hours, because this probe does not
// depend on anyone having imagined the right input — it reads what real runners
// actually hold.
//
// FOUNDATION WEEKS — since ADR-020 Option A (2026-09-03), construction is
// server-side (composePlanWithFoundation, lib/plan/foundationCompose.ts) and
// validatePlan() sees them at generation time too, in the live path. This
// probe is no longer their only server-side check, but it stays valuable
// exactly the same way it is for main weeks: it catches a plan that became
// invalid AFTER generation (a stored plan predating this change, or a future
// reshape/maintenance-block path that touches a foundation week).
//
// Auth: CRON_SECRET via Authorization: Bearer or x-cron-secret header.

// ── Alert on CHANGE, not on state ───────────────────────────────────────────
//
// A first run over production found 15 of 15 stored plans invalid. Most of that
// is legitimate historical debt: plans generated before a principle existed
// (INV-PLAN-DIFFICULTY-ANNOTATED, INV-PLAN-CATALOGUE-LINK), plus the defects
// fixed on 2026-09-03 which — per the live-plan policy — are deliberately NOT
// backfilled into plans people are already running.
//
// So a probe that alerts on "is this plan invalid?" would fire on every row
// every day, forever, and train us to ignore it. That is precisely the failure
// the OPS-01 probe avoided by choosing a timestamp relationship over a content
// deep-equal: "an alert that always fires is an alert nobody reads".
//
// This one therefore alerts on a TRANSITION — the set of violation codes for a
// user differing from the last set recorded for them. Consequences:
//   - first sighting of a plan's debt  -> one row, then silence
//   - a NEW violation class appearing  -> alerts immediately (the regression case)
//   - a violation being FIXED          -> alerts once, so improvement is visible too
// Self-baselining: no snapshot to maintain, and no cutoff date to go stale.
const CODES_KEY = 'codes'

// Guard rail: this is a Vercel function, not a batch job. Well above the current
// plan count; if it is ever hit, the audit needs pagination rather than a
// silently truncated pass — so it is reported, never hidden.
const MAX_PLANS = 5000

export async function GET(req: NextRequest) { return POST(req) }

export async function POST(req: NextRequest) {
  const bearer = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ?? null
  const secret = bearer || req.headers.get('x-cron-secret')
  if (!secretMatches(secret, process.env.CRON_SECRET)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
  )

  const { data: rows, error } = await supabase
    .from('plans')
    // `created_at` is selected for the AGE metric (PLAN-AUDIT-AGE-SOURCE-01). It was not,
    // which is why the age was computed from `updated_at` and a 166-day-old plan read as
    // under a day old once a remediation script rewrote it.
    .select('user_id, plan_json, created_at, updated_at')
    .limit(MAX_PLANS)
  if (error) {
    console.error('[plan-audit] query failed', error.message)
    return NextResponse.json({ error: 'query failed' }, { status: 500 })
  }

  // Last recorded violation-code set per user, newest first. Only rows written by
  // THIS probe count — the generate-plan route writes the same kind at creation
  // time, and its codes describe a different moment.
  const { data: history } = await supabase
    .from('ops_events')
    .select('user_id, detail, created_at')
    .eq('kind', 'plan_rule_invalid')
    .order('created_at', { ascending: false })
    .limit(1000)
  const lastSeen = new Map<string, string>()
  // AUDIT-STEP-UNDECLARED-01 — the previous SUMMARY's code set, read from the rows
  // this loop already has rather than a second query. `null` means no baseline in
  // the window, and `summariseCodeStep` then declines to call anything new.
  let prevCodesSeen: string[] | null = null
  // OPS-AUDIT-CADENCE-DOC-01 — the previous SUMMARY's timestamp, from the same rows.
  // Captured independently of `codes_seen`: a previous run that recorded no codes still
  // happened, and keying the cadence off the code set would make a clean day look like a
  // missed one.
  let prevSummaryAt: string | null = null
  for (const row of history ?? []) {
    const d = row.detail as Record<string, unknown> | null
    if (!d) continue
    if (d.source === 'plan-audit-summary') {
      if (prevCodesSeen == null && Array.isArray(d.codes_seen)) prevCodesSeen = d.codes_seen as string[]
      if (prevSummaryAt == null) prevSummaryAt = row.created_at as string
      continue
    }
    if (d.source !== 'plan-audit') continue
    if (!lastSeen.has(row.user_id)) {
      lastSeen.set(row.user_id, JSON.stringify(((d[CODES_KEY] as string[]) ?? []).slice().sort()))
    }
  }

  let checked = 0, invalid = 0, skipped = 0, unchanged = 0, changed = 0
  const flagged: Array<{ user_id: string; codes: string[]; state: 'new' | 'changed' | 'resolved' }> = []
  // RCA-1026 monitoring: the plans the goal-gap count reads (every plan that was checked).
  const checkedPlans: Plan[] = []
  // AGE OF EVERY BREACHING PLAN, newest first. See the summary block at the end
  // for why this is the number that makes the audit readable.
  // BOTH timestamps per breaching plan; `summarisePlanAges` decides what each means.
  const invalidPlanRows: PlanAgeRow[] = []
  // Every code seen this run, for the fleet-level step. Per-USER transitions are
  // already detected below; this is the FLEET view, which is what was missing.
  const codesThisRun: string[] = []
  // OPS-DIGEST-STORED-PLAN-DEBT-01 — WHY did this code set change?
  //
  // The transition logic above is right and is not the problem: it fires once per change,
  // then goes quiet. The problem is that one alert is AMBIGUOUS. A new violation class
  // appears both when the engine regresses and when we ship a new invariant that judges
  // old plans, and those two demand opposite responses. On 2026-10-03 the morning digest
  // reported two such changes as defects and a full day went to proving neither was one.
  //
  // So every CHANGED or NEW finding is now classified by regenerating the plan from its
  // own stored `generator_input` with today's engine. Only the changed set is regenerated
  // — this is a Vercel function, and generation is not cheap.
  const verdictsByPlan: Array<Record<string, CodeVerdict>> = []
  // REPAIRABLE DAMAGE (DIGEST-REPAIRABLE-01) — collected per plan here and
  // summarised by `summariseRepairable`, which owns the reasoning for why this
  // one is a STANDING report rather than a transition alert.
  const repairableRows: Array<{ user_id: string; codes: string[] }> = []
  const verdictNotes: string[] = []
  // ADR-027 B3 step 3 — one row per plan, summarised after the loop. Kept in its own array and
  // out of every other collector: `codesThisRun`, `repairableRows` and `lastSeen` all feed alerts.
  const shadowRows: ShadowRow[] = []

  for (const row of rows ?? []) {
    const plan = row.plan_json as Plan | null
    if (!plan?.weeks?.length || !plan.meta) { skipped++; continue }

    // ADR-027 B3 step 3 — the FULL list, every severity. The audit alerts on errors only, but
    // the verifier shadow below compares against error AND warn: judging its output against the
    // error-only slice would report every pre-existing warn as a new strict reading. One call,
    // both uses — validating twice per plan is cost this route does not need.
    let all: Violation[]
    try {
      // Single owner for "validate a stored plan" — it picks the constitution
      // that applies to this plan's KIND, then (for a race plan) prefers the
      // persisted meta.generator_input and falls back for pre-PV2-A plans. A
      // second implementation here would be free to drift (D-08).
      //
      // ⚠️ IT USED TO CALL `validateReshapedPlan` DIRECTLY, WHICH IS THE RACE-PLAN
      // VALIDATOR, ON EVERY PLAN KIND. Measured 2026-10-09: the two base-build
      // plans in the fleet produced 101 of its 363 reported errors — 28%, mean
      // 50.5 against 8.2 for every other plan — and every one was a phantom,
      // because a plan with no start line has no prep-time status to annotate.
      // `baseBuildValidate.ts`'s own header had predicted it in writing.
      all = validateStoredPlan(plan)
    } catch (e) {
      // A validator throw is itself a finding, but must not abort the audit.
      console.error('[plan-audit] validate threw', e)
      skipped++
      continue
    }
    const errors = all.filter(v => v.severity === 'error')
    checked++
    checkedPlans.push(plan)
    // ADR-027 B3 step 3 — THE VERIFIER, BESIDE THE OLD CHECKER, OVER THE LIVE FLEET.
    //
    // OBSERVE-ONLY, and structurally so: the row goes into `shadowRows` and nowhere else. It is
    // deliberately NOT joined to `codes` below, so a strict reading cannot enter the per-user
    // alert set, and its summary is recorded under its own event `source` that neither the
    // per-user dedupe nor the fleet step reads. Nothing here can wake anyone before the founder
    // has ruled on the cut-over, which is McMillan's order in the B3 sitting.
    //
    // Never throws — `shadowVerifyPlan` returns an UNASSESSED row with a named reason instead,
    // including when the plan cannot say when it was generated. An ops probe that can fail the
    // run it is observing is worse than no probe.
    // ⚠️ SINCE THE B3 CUT-OVER `all` IS THE GATE, which is the verifier — so the shadow compares the
    // verifier against the OLD checker explicitly, as the drift detector it now is, until B8.
    // ⚠️ The OLD checker can throw on a plan the gate survived (code review, 2026-12-04), and the argument is
    // evaluated before `shadowVerifyPlan` can catch anything. A throw costs this plan its shadow row, never the run.
    let legacy: Violation[] | null = null
    try { legacy = legacyValidateStoredPlan(plan) } catch (e) { console.error('[plan-audit] legacy shadow threw', e) }
    if (legacy) shadowRows.push(shadowVerifyPlan(plan, legacy, row.created_at as string | null))
    // PLAN-STORED-SCHEMA-DRIFT-01 — two questions this audit never asked, joined
    // to the SAME per-user code set so PLAN-AUDIT-01's alert-on-transition rule
    // covers them: a known-bad legacy plan reports once, a new break alerts the
    // next morning. `validatePlan` alone was blind to both — `meta.resting_hr: 0`
    // made 10 plans schema-invalid for months, and a VO2max session rewritten
    // into the threshold band is self-CONSISTENT, which is all
    // INV-PLAN-DISPLAY-ZONE-MATCHES-WORK asks.
    const codes = storedPlanCodes(plan as never, errors.map(v => v.code))
    // Which of this plan's violations have a remedy, read from the SAME list the
    // repair script's own population filter reads (`planRepairs.ts`). One list,
    // so the digest cannot advertise a command that does not cover the damage.
    repairableRows.push({ user_id: row.user_id as string, codes })
    const prev = lastSeen.get(row.user_id)
    const now = JSON.stringify(codes)

    // ⚠️ `codes.length`, NOT `errors.length`. This branch read `errors` until
    // PLAN-STORED-SCHEMA-DRIFT-01, and the moment `codes` carried anything the
    // invariants do not produce, a plan with a schema break and no invariant
    // error would have taken the CLEAN path and never been reported. That is the
    // same "the check reads a different source from the thing it reports" class
    // the schema probe was added to catch — one line away from reintroducing it.
    if (!codes.length) {
      // A plan that WAS flagged and is now clean: record the improvement once,
      // so a fix is as visible as a regression.
      if (prev && prev !== '[]') {
        flagged.push({ user_id: row.user_id, codes: [], state: 'resolved' })
        await recordOpsEvent(
          'plan_rule_invalid',
          { source: 'plan-audit', codes: [], resolved: true, previously: JSON.parse(prev) },
          row.user_id,
        )
      }
      continue
    }

    invalid++
    // Age is recorded for EVERY breaching plan, including the ones the dedupe
    // below skips. The dedupe is right for per-user events (do not re-report an
    // unchanged finding) and wrong for the summary: a plan that breaches
    // identically every day still counts toward "how much of the fleet is
    // breaching", and excluding it would make the fleet look like it was
    // healing every time a finding went quiet.
    codesThisRun.push(...codes)
    invalidPlanRows.push({
      created_at: row.created_at as string | null,
      updated_at: row.updated_at as string | null,
    })
    if (prev === now) { unchanged++; continue }
    changed++
    flagged.push({ user_id: row.user_id, codes, state: prev ? 'changed' : 'new' })

    // Classify only the codes that are NEW since the last sighting — those are the ones
    // whose cause is in question. A code that was already there was already triaged.
    const previously: string[] = prev ? JSON.parse(prev) : []
    const newCodes = codes.filter(c => !previously.includes(c))
    const input = (plan.meta as unknown as { generator_input?: Parameters<typeof classifyCodes>[1] })
      .generator_input
    let verdicts: Record<string, CodeVerdict> = {}
    // The string is the OWNER's, not a local literal — `verdictReason` branches on
    // it, and two copies of a sentence that decides a branch is the
    // `deloadCadence` defect in prose form.
    let verdictNote: string = NO_INPUT_NOTE
    if (input && newCodes.length) {
      const c = classifyCodes(plan, input, newCodes)
      verdicts = c.verdicts
      verdictNote = c.note
    } else if (!newCodes.length) {
      verdictNote = 'no new codes to classify'
    }
    if (Object.keys(verdicts).length) verdictsByPlan.push(verdicts)
    verdictNotes.push(verdictNote)

    await recordOpsEvent(
      'plan_rule_invalid',
      {
        source: 'plan-audit',
        codes,
        ...(prev ? { previously: JSON.parse(prev) } : {}),
        // Why the set changed, per NEW code. `engine_regression` is the only value that
        // means "the engine is doing this now"; `rule_newer_than_plan` is a remediation
        // queue item; `undecidable` means regeneration could not produce a comparable
        // plan and MUST NOT be read as clean.
        // ⚠️ `verdict_note` IS RECORDED EVEN WITH NO VERDICTS (2026-10-10). It used
        // to be gated on `verdicts` being non-empty, so the no-input case — 9 of
        // 34 live plans — recorded neither a verdict, nor a note, nor a reason.
        // The violations were counted and their cause was never reported.
        ...(Object.keys(verdicts).length ? { verdicts } : {}),
        ...(verdictNote ? { verdict_note: verdictNote } : {}),
        // ⚠️ ALSO AS PROSE IN `reason`, because that is the field the daily digest ALREADY
        // selects and prints. The structured map above is for triage; this is what makes the
        // existing consumer say the right thing tomorrow without a second edit elsewhere.
        ...(verdictReason(verdicts, verdictNote) ? { reason: verdictReason(verdicts, verdictNote) } : {}),
        // Foundation weeks (n <= 0) are the class no other server-side check
        // sees at all — call them out so triage starts in the right place.
        //
        // 🔴 WAS `errors.filter(v => (v.week ?? 1) <= 0).length` AND IT WAS WRONG ON EVERY
        // PLAN THAT HAD ANY VIOLATION (`AUDIT-FOUNDATION-MISCOUNT-01`, 2026-10-09).
        // ADR-020 gives a foundation week `n <= 0`; `invariants.ts:1013` uses `week: 0` to
        // mean "input-level, plan-wide, NO specific week". **64 invariants use `week: 0`**,
        // so the expression counted plan-wide violations as foundation ones.
        // ⚠️ Measured across all 32 stored plans: reported >0 on **19**, true value **0 on
        // all 19**, across **15 distinct codes**. The comment above says this field exists
        // so triage starts in the right place; it was sending it to the wrong one, and on
        // 2026-10-08 it sent the digest's recommended fix at a generator doing nothing wrong.
        // Now derived from the plan's OWN foundation week numbers, in the single owner.
        foundation_week_violations: foundationWeekViolations(plan, errors),
        // `sample` carries INVARIANT detail only — the schema and HR-band probes
        // return codes with no week/day, and `codes` above is where they appear.
        // Said explicitly so an empty sample beside a non-empty `codes` reads as
        // "this finding came from a probe", not as a truncation bug.
        sample: errors.slice(0, 5).map(v => ({ code: v.code, week: v.week, day: v.day, message: v.message })),
        plan_updated_at: row.updated_at,
      },
      row.user_id,
    )
  }

  if ((rows?.length ?? 0) >= MAX_PLANS) {
    console.error(`[plan-audit] hit MAX_PLANS (${MAX_PLANS}) — audit is truncated and needs pagination`)
  }

  // ── THE CUT THAT MAKES THIS READABLE (2026-09-15) ──────────────────────────
  //
  // Measured that day: 43 events over 11 days, 26 distinct invariant codes, 16
  // users holding a plan that breaches its own constitution, and NOBODY had read
  // any of it. The probe was not broken — it was unreadable, which has the same
  // effect and is harder to notice.
  //
  // The reason it was unreadable is the LIVE-PLAN POLICY: doctrine and engine
  // fixes are deliberately never backfilled to existing plans. So a plan built
  // in April is validated against a constitution that has gained dozens of
  // invariants since, and it breaches BY DESIGN. Measured, the correlation is
  // almost perfect: April plan 14 codes, June plans 5-10, September plans 1-3.
  // A reader cannot tell that expected backlog from a real regression, so they
  // stop reading, and then a genuinely new breach lands in the same stream and
  // is invisible. NOISE-GATE-01, applied to an ops probe rather than an invariant.
  //
  // ONE NUMBER FIXES IT: the age of the NEWEST breaching plan. The only question
  // this audit can answer about the engine as it stands today is "did it recently
  // produce a bad plan?", and nothing older than the last engine change can speak
  // to that. If the newest breaching plan is weeks old, the fleet is carrying
  // history and nothing is wrong now. If it is hours old, something is.
  //
  // Deliberately NOT a fixed threshold: "current" would have to mean "since the
  // last deploy", which this route cannot know, and a hardcoded window would rot
  // silently the first time the deploy cadence changed. An age distribution needs
  // no maintenance and says more.
  // PLAN-AUDIT-AGE-SOURCE-01 — `newest_invalid_plan_age_days` now measures what its name
  // says: the age of the PLAN, by `created_at`. It was computed from `updated_at`, so on
  // 2026-10-04 twenty-three plans landed in the "0-1d" bucket and nine of them had been
  // generated 63 to 166 days earlier — rewritten, not regenerated, by two remediation
  // scripts the day before. The digest reads that bucket as "the current engine has
  // recently produced a bad plan" and raised a false alarm on it the next morning.
  //
  // The modification signal is KEPT as its own field, because "a reshape pushed a
  // previously-valid plan into breach" is a real and separate hazard.
  // ⚠️ ABSENT WHEN THERE IS NOTHING TO DO, not present-and-zero. A digest line
  // that reads "repairable: 0" every morning is the noise this field exists to
  // avoid being.
  const repairable = summariseRepairable(repairableRows)

  const summary = {
    checked, invalid, skipped,
    ...summarisePlanAges(invalidPlanRows),
    // AUDIT-STEP-UNDECLARED-01 — `checked` and `invalid` alone cannot say WHY the
    // number moved, and on 2026-10-06 it moved with `checked` flat. This names the
    // rule. Absent when empty or when there is no baseline; see the module.
    ...summariseCodeStep({ codesThisRun, prevCodesSeen }),
    ...(repairable ? { repairable } : {}),
    // RCA-1026 monitoring — runners told their goal is past their fitness (§120 Am. 2). Present every run.
    ...summariseGoalGap(checkedPlans),
    // OPS-AUDIT-CADENCE-DOC-01 — hours since the previous run, so the digest reads an
    // INTERVAL instead of asking "did it run today". The schedule is 07:45 UTC and the
    // run lands 11:46-17:27, so a morning digest was reliably asking about a run that
    // had not happened yet. Absent, never zero, when there is no previous summary in
    // the window above; see the module for why absence cannot mean "fine".
    ...cadenceSinceLastRun({ now: new Date(), previousRunAt: prevSummaryAt }),
  }

  // A SUMMARY EVENT, so a digest has one row to read instead of N per-user rows.
  // Recorded under the existing kind with a distinct `source`: the audit's own
  // history lookup filters on `source === 'plan-audit'`, so this cannot pollute
  // the per-user dedupe, and it needs no new OpsEventKind or migration.
  //
  // Recorded on EVERY run, including clean ones. A backstop nobody can see
  // firing is one nobody trusts — the same argument that made
  // `plan_enrich_server_saved` record its success case.
  await recordOpsEvent('plan_rule_invalid', { source: 'plan-audit-summary', ...summary }, null)

  // ── ADR-027 B3 step 3 — THE CUT-OVER FIGURE ─────────────────────────────────
  //
  // `plans_strict_only` is the answer to the only question the B3 sitting left open: how many
  // plans people are RUNNING would gain a finding if the verifier became the live checker. The
  // agreement corpus cannot answer it — its ~100 fixtures are deliberately broken, and a rate
  // over them says nothing about a fleet. `lost_by_rule` is the other half: a cut-over that
  // drops a finding the old checker makes today is the direction nobody would notice.
  //
  // A THIRD `source`, read by neither consumer above (`plan-audit` for the per-user dedupe,
  // `plan-audit-summary` for the fleet step), so observe-only holds without anyone remembering
  // it. Recorded every run, clean or not: a zero here is a measurement, and the absence of a
  // row would be indistinguishable from the probe never running.
  const verifierShadow = summariseVerifierShadow(shadowRows)
  await recordOpsEvent(
    'plan_rule_invalid',
    { source: 'plan-audit-verifier-shadow', ...verifierShadow },
    null,
  )

  // ── PLAN-WEEK-COLLISION-01 — does any LIVE week-keyed row predate its plan? ──
  //
  // Piggy-backs on this probe because it has already fetched every user's plan,
  // and a second daily cron for one query is cost with no added coverage. The
  // detector is pure (`lib/ops/planWeekCollision.ts`) and tested at a pinned
  // clock; this half only supplies the rows.
  //
  // Never throws. An ops probe that can fail the run it is observing is worse
  // than no probe: it takes the plan audit down with it.
  let collisions: ReturnType<typeof findWeekCollisions> = []
  try {
    const WEEK_KEYED: Array<[string, string]> = [
      ['session_completions', 'created_at'],
      ['run_analysis', 'created_at'],
      ['session_reflections', 'created_at'],
      ['session_overrides', 'updated_at'],
      ['session_metric_overrides', 'updated_at'],
    ]
    const byUser = new Map<string, Record<string, LiveWeekRow[]>>()
    for (const [table, tsCol] of WEEK_KEYED) {
      const { data } = await supabase
        .from(table)
        .select(`user_id, week_n, ${tsCol}`)
        .is('superseded_at', null)
        .limit(20000)
      for (const r of (data ?? []) as any[]) {
        const bucket = byUser.get(r.user_id) ?? {}
        ;(bucket[table] ??= []).push({ week_n: r.week_n, at: r[tsCol] ?? null })
        byUser.set(r.user_id, bucket)
      }
    }
    for (const row of rows ?? []) {
      const found = findWeekCollisions(
        row.user_id, row.plan_json as any, byUser.get(row.user_id) ?? {})
      collisions.push(...found)
    }
    for (const c of collisions) {
      await recordOpsEvent('plan_week_collision', { ...c }, c.userId)
    }
  } catch (e) {
    console.error('[plan-audit] week-collision probe failed', e)
  }

  // ── THE LINE A DAILY REPORT SHOULD LEAD WITH ────────────────────────────────
  //
  // `cause` answers the question the transition alert could not: of the findings that
  // CHANGED today, how many are the engine misbehaving now, and how many are an older
  // plan meeting a newer rule? `actionable` is the only field that should wake anyone,
  // and it is deliberately TRUE for `undecidable` as well as for a regression — "we could
  // not tell" must never read as "fine", which is the whole lesson of the vacuous zero
  // that the first version of this classifier produced.
  const cause = summariseVerdicts(verdictsByPlan)

  return NextResponse.json({
    ...summary, unchanged, changed, flagged,
    collisions: collisions.length,
    cause,
    // ADR-027 B3 step 3. Returned as well as recorded, so the number can be read by running the
    // route rather than by querying `ops_events` for it.
    verifier_shadow: verifierShadow,
    // Kept for triage: the reason each classification reached its verdict, so an
    // `undecidable` can be chased without re-deriving it by hand.
    verdict_notes: verdictNotes.slice(0, 20),
  })
}
