import {
  validateSavedPlan,
  reconcileWeekdayOverrunNotes,
  PlanSchema,
  isRaceIdentityChange,
  calendarChangedWeeks,
} from '@/lib/engine/client'
import { recordOpsEvent } from './ops/recordOpsEvent'
import type { SupabaseClient } from '@supabase/supabase-js'
import { reanchorCharityGrant } from '@/lib/charity/reanchor'
import { supersedeWeekKeyedRows } from './supabase/supersedeWeekKeyedRows'
import type { Plan } from '@/types/plan'

export const DEFAULT_GIST_URL = process.env.NEXT_PUBLIC_GIST_URL ||
  'https://gist.githubusercontent.com/Service-Nerd/efec07a87f65494f0e078a1ccb136100/raw/rts_plan.json'

export const EMPTY_PLAN: Plan = {
  meta: {
    athlete: '', handle: '',
    race_name: '', race_date: '', race_distance_km: 0,
    charity: '', plan_start: '', quit_date: '',
    resting_hr: 0, max_hr: 0, zone2_ceiling: 145,
    version: '', last_updated: '', notes: '',
  },
  weeks: [],
}

const PLAN_FALLBACK: Plan = {
  meta: {
    athlete: '', handle: '',
    race_name: '', race_date: '', race_distance_km: 0,
    charity: '', plan_start: '', quit_date: '',
    resting_hr: 0, max_hr: 0, zone2_ceiling: 145,
    version: '', last_updated: '', notes: ''
  },
  weeks: []
}

export async function fetchPlanFromUrl(url: string): Promise<Plan> {
  try {
    const res = await fetch(url, { cache: 'no-store' })
    if (!res.ok) throw new Error('Plan fetch failed')
    return await res.json() as Plan
  } catch {
    return PLAN_FALLBACK
  }
}

// Legacy export — used as fallback
export async function fetchPlan(): Promise<Plan> {
  return fetchPlanFromUrl(DEFAULT_GIST_URL)
}

// PLANS-SINGLE-NOT-MAYBE-01 — the one plan READ and its error type live in `./planRead`,
// so a caller that must not touch this barrel (generate-plan, engine boundary) can import
// them directly. Re-exported here so every other caller is unchanged.
export { readPlanJson, PlanReadError } from './planRead'
import { readPlanJson, PlanReadError, type PlanVersion } from './planRead'

// Fetch plan for a user: plans table → gist_url auto-migrate → plan_json auto-migrate → EMPTY_PLAN.
// Auto-migration is fire-and-forget: existing users' plans move to Supabase on first load.
/**
 * `fetchPlanForUser`, plus the version of the row it came from (ARCH-ENG-016).
 *
 * 🔑 A SIBLING RATHER THAN A CHANGED RETURN TYPE. `fetchPlanForUser` has six callers and returns a
 * bare `Plan`; widening it would churn all six to serve the three that need a version. This does the
 * work and that one delegates, so there is still ONE read path.
 *
 * ⚠️ `version` IS NULL ON EVERY MIGRATE-ON-READ PATH, and that is correct rather than a gap: those
 * branches run precisely because no stored row existed, the auto-save is fire-and-forget, and the
 * version it will land on is not knowable here. A caller holding `null` has nothing to compare and
 * must say so — which `SaveConcurrency` makes it do.
 */
export async function fetchPlanWithVersion(
  userId: string,
  supabase: SupabaseClient,
  opts: {
    gistUrl?: string | null
    legacyPlanJson?: Plan | null
    /** BROWSER-PLAN-WRITES-01 — how a migrated plan is persisted. Server callers leave it out and
     *  the write goes straight through `savePlanForUser`; the browser passes its route-backed saver,
     *  because the browser never writes `plan_json`. */
    saveMigrated?: (plan: Plan) => Promise<unknown>
  } = {}
): Promise<{ plan: Plan; version: PlanVersion | null }> {
  const { plan: stored, version, error } = await readPlanJson(supabase, userId)
  // 🔴 A FAILED READ IS NOT "NO PLAN". Falling through here would auto-save the runner's
  // old gist/legacy plan over the one the database could not return.
  if (error) throw new PlanReadError(error)
  if (stored) return { plan: stored, version }

  // OPS-01: these migrate-on-read saves are fire-and-forget, but a throw must
  // not become an unhandled rejection (this module is isomorphic — imported by
  // client components — so it can't use the service-role recordOpsEvent; the
  // daily integrity probe backstops the resulting stale state). Surface it.
  if (opts.gistUrl) {
    const plan = await fetchPlanFromUrl(opts.gistUrl)
    if (plan.weeks.length > 0) {
      void (opts.saveMigrated ? opts.saveMigrated(plan) : savePlanForUser(userId, plan, supabase, {
        // This branch runs only because `readPlanJson` returned no plan, so there is no version to
        // expect: the upsert IS the first write. Not a gap — the absence is the branch condition.
        unchecked: 'migrate-on-read from the legacy gist: this branch only runs when no stored row exists',
      })).catch((err) => console.error('[fetchPlanForUser] gist auto-save failed', err))
      return { plan, version: null }
    }
  }

  if (opts.legacyPlanJson && (opts.legacyPlanJson as Plan).weeks?.length > 0) {
    const legacy = opts.legacyPlanJson
    void (opts.saveMigrated ? opts.saveMigrated(legacy) : savePlanForUser(userId, legacy, supabase, {
      unchecked: 'migrate-on-read from user_settings.plan_json: same branch condition as the gist path above',
    })).catch((err) => console.error('[fetchPlanForUser] legacy auto-save failed', err))
    return { plan: opts.legacyPlanJson, version: null }
  }

  return { plan: EMPTY_PLAN, version: null }
}

export async function fetchPlanForUser(
  userId: string,
  supabase: SupabaseClient,
  opts: Parameters<typeof fetchPlanWithVersion>[2] = {}
): Promise<Plan> {
  return (await fetchPlanWithVersion(userId, supabase, opts)).plan
}


/**
 * ARCH-ENG-016 — what this caller knows about the version it is overwriting. REQUIRED.
 *
 * 🔑 REQUIRED, NOT OPTIONAL, AND THE PRECEDENT IS IN THIS REPO. `decideTrialEmails` takes a
 * REQUIRED access argument "because the dangerous default is *send* -- the compiler makes each call
 * site answer". The dangerous default here is **overwrite blindly**, which is what all nineteen
 * call sites did. An optional parameter defaulting to no-check is an unwired parameter: the guard
 * would be off everywhere and nothing would say so.
 *
 * 🔻 `unchecked` TAKES A REASON, not a boolean, and the reasons are a WORK LIST: every site that
 * cannot supply a version is a site that does not read one, and for the eight in `DashboardClient`
 * that is ARCH-ENG-016's other half ("the browser never writes `plan_json`").
 */
export type SaveConcurrency =
  /** Compare-and-set against the `version` this caller got from `readPlanJson`. */
  | { expect_version: PlanVersion }
  /** No version in hand. The string says what would have to change for this to become a check. */
  | { unchecked: string }

/** Did the database itself refuse this save? A refusal carries a Postgres (`42501`) or PostgREST (`PGRST204`) code. A
 *  lost connection does not, or carries a connection code (08…, 57P0…, PGRST000 or 001), and its write may still land. */
export const saveWasRefused = (err: unknown): boolean =>
  /^(?!08|57P0)(?=.*\d)[0-9A-Z]{5}$|^PGRST(?!00[01]$)\d+$/.test(String((err as { code?: unknown } | null)?.code ?? ''))

export async function savePlanForUser(
  userId: string,
  plan: Plan,
  supabase: SupabaseClient,
  concurrency: SaveConcurrency,
): Promise<PlanVersion> {
  // SAVE-VALIDATE-01 (2026-09-19) — THE LAST GATE BEFORE THE DATABASE.
  //
  // Nine mutation routes call this function and NONE of them validated.
  // Only `generate-plan` and `adjust-plan` did, leaving `post-race-reshape`
  // (+confirm/revert), `recalibrate-zones`, `recalibrate-taper`,
  // `maintenance-block`, `confirm-adjustment` and `revert-adjustment` writing
  // unchecked, with `ops/plan-audit` — a DAILY cron — as the only net. That
  // DETECTS rather than prevents, so an invalid plan could be live until the next
  // audit. ⚠️ THAT IS NOT 24 HOURS, and this line said it was until 2026-11-08
  // (OPS-AUDIT-CADENCE-DOC-01). Measured over 54 consecutive runs, the interval
  // between audits is 21.8-26.9 h and EXCEEDS 24 h on 25 of 53 intervals, because
  // GitHub Actions schedules best-effort and the 07:45 job lands 11:46-17:27.
  //
  // Here rather than on the routes: one owner covers every current writer and
  // every future one. Nine copies of one rule is a D-08 violation whose tenth
  // copy is the one somebody forgets.
  //
  // ⚠️ NEVER BLOCKS A SAVE IN PRODUCTION. A runner whose reshape fails to
  // persist is worse off than a runner holding a plan with a violation in it,
  // and the daily audit still sweeps. This turns 24 hours into minutes.
  // It throws only under NODE_ENV=test, where we control the inputs — the same
  // split `generateRulePlan` already uses.
  //
  // ⚠️ GATED ON `generator_input`, WHICH IS A REAL LIMITATION AND IS MEASURED.
  // `validatePlan` needs the input the plan was built from. Generated plans
  // stamp it (17 keys, survives the JSON round trip through `plan_json`), but
  // legacy plans predate it and are skipped rather than guessed at. Measured
  // across the whole test suite: 8 saves, ALL skipped for want of it — so this
  // check is inert in tests except where a test supplies it deliberately, and
  // `planSaveValidate.test.ts` is that test.
  //
  // ⚠️ BUNDLE COST, MEASURED, SO NOBODY RE-LITIGATES IT. `savePlanForUser` is
  // imported by `DashboardClient`, a CLIENT component, so these static imports
  // pull the 7,018-line invariants module and Zod toward the dashboard bundle.
  // That looks alarming and is not: /dashboard First Load JS is 346 kB with
  // static imports and 345 kB with both behind `await import()`. ONE kB —
  // because the client already imports twelve `lib/plan/*` modules directly
  // (`generationConfig`, `maintenance`, `sessionComposer` among them), so the
  // dependency graph is almost entirely present already. The lazy version was
  // built and measured before being reverted: it bought a rounding error and
  // cost a dynamic import in a hot path.
  //
  // ⚠️ AND THE CHECKER IS CHOSEN BY PLAN KIND, NOT ASSUMED. `validatePlan` is the
  // RACE-plan constitution. `generateBaseBuildPlan` began stamping
  // `generator_input` in BASEBUILD-GENINPUT-01, which opened this door for a plan
  // kind that has no race week, no taper and no peak — 61 "errors" on a valid
  // base-build plan, every one of them the validator asking a plan with no start
  // line whether it annotated its prep time. `validateSavedPlan` owns the
  // dispatch; §116's `validateBaseBuildBlock` is the base-build constitution.
  // It keeps `validatePlan` for a race plan — NOT the reshape variant, which
  // skips two race-week invariants and would quietly weaken this gate.
  const generatorInput = plan?.meta?.generator_input
  if (generatorInput && plan.weeks?.length) {
    // OVERRUN-NOTE-ALL-01 — the overrun note is DERIVED from each session's minutes, and eleven routes rewrite sessions
    // after generation (adjust-plan trims, post-race reshape, recalibration, the deferred foundation). Reconciled here,
    // at the one save boundary, so a stored note always matches the session it sits on. On a COPY: client callers pass
    // weeks shared with React state, and a refused save must leave the caller's plan untouched (code review 3).
    plan = { ...plan, weeks: structuredClone(plan.weeks) }
    reconcileWeekdayOverrunNotes(plan.weeks, generatorInput)
    const errors = validateSavedPlan(plan, generatorInput).filter(v => v.severity === 'error')
    if (errors.length) {
      const detail = {
        count: errors.length,
        codes: Array.from(new Set(errors.map(v => v.code))).slice(0, 8),
        first: errors[0]?.message?.slice(0, 200) ?? null,
        weeks: plan.weeks.length,
      }
      if (process.env.NODE_ENV === 'test') {
        throw new Error(`savePlanForUser: refusing to persist an invalid plan in test — ${detail.codes.join(', ')}`)
      }
      void recordOpsEvent('plan_save_invalid', detail, userId)
    }
  }

  // SCHEMA-LIVE-01 (2026-09-19) — run the CANONICAL SCHEMA on the live path.
  //
  // `lib/plan/schema.ts` opens by declaring itself the "single source of runtime
  // validation for plan JSON", "shared by the rule engine (R23), enricher (R23),
  // reshaper (R20), and multi-race (R24)". Four declared consumers. `PlanSchema`
  // had ONE — a conformance test written the same day as this — and had never
  // been run against live engine output in the repo's history. PHASE-EMPTY-01
  // hid in exactly that gap: the engine emitted a shape its own canonical schema
  // rejected, and no code path existed that would have noticed.
  //
  // ⚠️ IT NEVER THROWS, IN ANY ENVIRONMENT, TEST INCLUDED — deliberately unlike
  // the `validatePlan` block above. The schema is a DESCRIPTION of the plan
  // shape, not the constitution; it has drifted from the engine once already,
  // and a throwing check would then refuse real runners for drift rather than
  // for defects. `validatePlan` is the rule with teeth. This is the smoke alarm.
  //
  // ⚠️ SO ITS LIVENESS CANNOT COME FROM A THROW. It is proved two ways instead:
  // `planSchemaConformance.test.ts` asserts `PlanSchema.safeParse` directly on
  // generated plans, and `planSaveValidate.test.ts` spies on `recordOpsEvent` to
  // prove THIS call site fires on a non-conforming plan. A check whose only
  // evidence is that it never complained is the failure class this repo keeps
  // finding under a green tick.
  //
  // Cost measured before wiring: 0.22 ms per parse on a 20-week marathon plan.
  const shape = PlanSchema.safeParse(plan)
  if (!shape.success) {
    void recordOpsEvent('plan_schema_drift', {
      issues: shape.error.issues.length,
      paths: Array.from(new Set(shape.error.issues.map(i => i.path.join('.')))).slice(0, 8),
      first: shape.error.issues[0]?.message?.slice(0, 200) ?? null,
      weeks: plan?.weeks?.length ?? 0,
    }, userId)
  }
  // Plan history (data protection + the Me → Plan history screen): archive the
  // CURRENTLY-stored plan before it's overwritten. Centralised HERE so every
  // mutation path archives consistently — previously only the wizard's
  // handlePlanSaved did, so reshapes, recalibrations, adjustments and the
  // maintenance block all silently bypassed it and history stayed near-empty.
  //
  // Archive only on a RACE-IDENTITY change. Same-race mutations (reshape,
  // recalibrate, sub-threshold auto-apply, the appended maintenance block) must
  // NOT create near-duplicate "Race to Stones · replaced today" rows — the
  // history screen is race-labelled, so that would be pure noise. A genuinely new
  // race plan replacing a prior one is what belongs in history.
  const { data: priorRow } = await supabase
    .from('plans')
    .select('plan_json')
    .eq('user_id', userId)
    .maybeSingle()
  const prior = priorRow?.plan_json as Plan | undefined
  if (prior && (prior.weeks?.length ?? 0) > 0) {
    const priorSig = `${prior.meta?.race_name ?? ''}|${prior.meta?.race_date ?? ''}`
    // PLAN-WEEK-COLLISION-01 — the race-identity test now has ONE owner
    // (`isRaceIdentityChange`), shared with the supersede stamp below. It was
    // written out by hand here as a `priorSig !== nextSig` comparison, and a
    // second copy of that rule is how the archive and the stamp would drift:
    // a plan archived without its rows stamped is precisely this defect
    // returning. Same D-16 class as the tier ladder (three copies) and the
    // deload cadence (five). `priorSig` survives because the archive
    // idempotency check below matches on it.
    // PLAN-REBUILD-SUPERSEDE-01 — a same-race plan on a NEW CALENDAR is a new plan too (it was treated as an edit,
    // so its weeks inherited the old plan's completions). Archive it as one; stamp only the weeks that moved.
    const raceChanged = isRaceIdentityChange(prior.meta, plan.meta)
    const movedWeeks = raceChanged ? [] : calendarChangedWeeks(prior, plan)
    if (raceChanged || movedWeeks.length > 0) {
      // Idempotency (ADR-013 follow-on): the race→maintenance handoff fired
      // savePlanForUser 3× near-simultaneously and archived the SAME completed
      // race plan 3× — every concurrent read saw the pre-handoff plan before any
      // upsert landed. Skip if an identical prior snapshot was already archived
      // in the last few minutes: dedupes the handoff burst without blocking a
      // genuine re-archive of the same-named race months later. (Residual: two
      // truly simultaneous callers can still race between this SELECT and the
      // INSERT — the only airtight fix is a unique index, deferred to avoid a
      // migration; the recency window closed the observed 140–350ms burst.)
      const RECENT_ARCHIVE_WINDOW_MS = 10 * 60_000
      const since = new Date(Date.now() - RECENT_ARCHIVE_WINDOW_MS).toISOString()
      // SAVE-PATTERN-01 — the archive and the stamp are independent, so they run together. The runner waits on a
      // phone for every sequential call here; the stamp alone was seven of them, one table at a time.
      const archiveStep = async () => {
        const { data: recent } = await supabase
          .from('plan_archive')
          .select('race_name, race_date')
          .eq('user_id', userId)
          .gte('archived_at', since)
        const alreadyArchived = (recent ?? []).some(
          (r: any) => `${r.race_name ?? ''}|${r.race_date ?? ''}` === priorSig
        )
        if (!alreadyArchived) {
          // N-015: don't silently swallow a SOR-adjacent write. Archiving is
          // best-effort relative to the primary upsert below (it must never block a
          // plan save), so log — don't throw — but make failure visible, never an
          // unhandled rejection.
          const archiveRes = await supabase.from('plan_archive').insert({
            user_id: userId,
            plan_json: prior,
            race_name: prior.meta?.race_name ?? null,
            race_date: prior.meta?.race_date ?? null,
          })
          if (archiveRes.error) {
            console.error(`[savePlanForUser] plan_archive insert failed — ${archiveRes.error.message}`)
          }
        }
      }

      // PLAN-WEEK-COLLISION-01 — stamp the outgoing plan's week-keyed rows.
      //
      // `week_n` is a WITHIN-PLAN coordinate that five tables use as a
      // cross-plan key, and a new race plan restarts `week.n` at 1 — so without
      // this, the new plan inherits the old plan's completions, run analyses,
      // day-swaps, metric overrides and reflections. Measured on production
      // 2026-09-18: a fresh 12-week 10K plan arrived 94% pre-completed, five
      // sessions linked to runs from five months earlier.
      //
      // DELIBERATELY OUTSIDE the `alreadyArchived` guard. That guard dedupes a
      // burst of identical archive writes; the stamp is idempotent on its own
      // (it filters `superseded_at IS NULL`), and skipping it because an archive
      // row already existed is how a plan ends up archived with its rows live.
      //
      // THROWS on failure, and correctly: this runs BEFORE the plan is written, so a
      // throw here really does mean nothing changed. (The `plan_weekly_notes` clear
      // below runs AFTER the write and so records instead: SAVEPLAN-PARTIAL-THROW-01.)
      // These rows ARE the sessions a cached note narrates, and a silent failure
      // here is the defect itself.
      await Promise.all([
        archiveStep(),
        supersedeWeekKeyedRows(userId, supabase, new Date(), raceChanged ? undefined : movedWeeks),
      ])
    }
  }

  // RESHAPE-FIX-WAVE1 (Defect 9): surface upsert errors. Prior code awaited
  // the upsert without checking `.error`, so RLS rejections, schema issues,
  // and constraint failures landed silently. The reshape engine then
  // believed it had persisted state that the DB never accepted. Throw so the
  // caller route surfaces a 500; better a visible failure than a phantom
  // success that corrupts downstream coaching reads.
  // ── ARCH-ENG-016 — OPTIMISTIC CONCURRENCY, OBSERVE-ONLY (2026-11-30, B4b step 1) ──────────
  //
  // 🔴 THE RESIDUAL HOTFIX 7 NAMED: "the PLAN write is still last-writer-wins across two devices".
  // Two devices (or a route and the dashboard) both read a plan, both modify it, both upsert: the
  // second silently discards the first. Nothing detected it, and **a lost update leaves no trace**
  // — which is why the live data cannot show its rate and an event is the only way to learn it.
  //
  // ⚠️ IT RECORDS AND THEN WRITES ANYWAY, AND THE BEHAVIOUR IS DELIBERATELY UNCHANGED. Refusing a
  // save is a runner-facing error state that ARCH-ENG-016 does not specify and the Design Board
  // owns. The validator twenty lines above logs rather than blocks for a reason written there — "a
  // runner whose reshape fails to persist is worse off than a runner holding a plan with a
  // violation in it" — and that reasoning applies with more force here, because the runner's change
  // is the thing at stake. **So this brick buys the measurement a refusal decision needs; it does
  // not make the decision.** Every path below ends in the same unconditional upsert as before.
  //
  // ⚠️ THE CONDITIONAL UPDATE IS NOT THE WRITE. It is the PROBE: it tells us whether the row we are
  // about to overwrite is the one the caller read. On a match it has already done the write and we
  // stop; on a miss we distinguish "no row yet" from "someone else wrote" and then upsert.
  // BROWSER-PLAN-WRITES-01 — the version this call writes, RETURNED to the caller. A re-read after
  // the write could return a later writer's version instead, which would make the caller's next
  // compare-and-set match a row it never saw: a lost update with no event. No trigger touches
  // `plans.updated_at`, so the instant written is the version stored.
  let probeMayLand = false
  if ('expect_version' in concurrency) {
    const probeAt = new Date().toISOString()
    const probe = await supabase
      .from('plans')
      .update({ plan_json: plan, updated_at: probeAt })
      .eq('user_id', userId)
      .eq('updated_at', concurrency.expect_version)
      .select('user_id')
    if (probe.error) {
      probeMayLand = !saveWasRefused(probe.error)
      // A failed probe must never cost the runner their save: fall through to the upsert, which is
      // what would have happened before this block existed.
      void recordOpsEvent('plan_save_conflict',
        { outcome: 'probe_failed', detail: probe.error.message.slice(0, 200) }, userId)
    } else if ((probe.data ?? []).length === 1) {
      // The row we read is the row we wrote. This IS the save; there is nothing left to do.
      await invalidateAfterPlanWrite(userId, plan, supabase)
      return probeAt
    } else {
      // Zero rows matched: either there is no row at all (a first write) or its version moved.
      // ⚠️ `0 rows` ALONE IS NOT A CONFLICT, and reporting it as one would make every first save
      // look like a lost update — absence written as a value.
      const current = await readPlanJson(supabase, userId)
      if (current.error) {
        void recordOpsEvent('plan_save_conflict',
          { outcome: 'probe_failed', detail: `reread: ${current.error.slice(0, 180)}` }, userId)
      } else if (current.version !== null) {
        void recordOpsEvent('plan_save_conflict', {
          outcome: 'conflict',
          // The versions themselves, because "a conflict happened" cannot tell a clock skew from a
          // genuine race, and the gap between them is what distinguishes those.
          expected: concurrency.expect_version,
          found: current.version,
          weeks: plan.weeks?.length ?? null,
        }, userId)
      }
      // else: no row exists. A first write, not a conflict. Fall through to the upsert.
    }
  }

  const writtenAt = new Date().toISOString()
  const upsertRes = await supabase
    .from('plans')
    .upsert(
      { user_id: userId, plan_json: plan, updated_at: writtenAt },
      { onConflict: 'user_id' }
    )
  if (upsertRes.error) {
    throw Object.assign(new Error(`savePlanForUser: plan upsert failed — ${upsertRes.error.message}`), { code: probeMayLand ? undefined : upsertRes.error.code })
  }

  await invalidateAfterPlanWrite(userId, plan, supabase)
  return writtenAt
}

/**
 * The two writes that MUST follow every successful plan write, whichever branch did it.
 *
 * 🔴 EXTRACTED BY ARCH-ENG-016's CONCURRENCY PROBE, AND THE EXTRACTION IS THE POINT. The probe's
 * success path has already written the row, so it returns early — and an early return that skipped
 * these would silently drop the note invalidation and the grant re-anchor on the one path that now
 * does most of the saving. **A relocation makes correct code wrong without touching it** (`/build`
 * § 5b): these two steps were correct where they were and would have become unreachable.
 *
 * ⚠️ Called from BOTH branches, and the old branch's `await` position is preserved exactly.
 */
async function invalidateAfterPlanWrite(
  userId: string,
  plan: Plan,
  supabase: SupabaseClient,
): Promise<void> {
  // PLAN-VOICE-AI: invalidate cached weekly notes whenever the plan changes.
  // Reshapes, confirmed adjustments, reverts, recalibrations, and full
  // regenerations all flow through here — a cached note narrating sessions
  // that no longer exist is brand-destroying, so invalidation is en bloc and
  // the route regenerates lazily on next Plan-screen view.
  // SAVE-PATTERN-01 — the notes clear and the grant re-anchor (below) are independent; run together.
  const [firstRes] = await Promise.all([
    supabase.from('plan_weekly_notes').delete().eq('user_id', userId),
    reanchorCharityGrant(userId, plan.meta?.race_date, supabase),
  ])
  // SAVEPLAN-PARTIAL-THROW-01 (2026-12-18) — THIS RUNS AFTER THE PLAN HAS SAVED, SO IT NO LONGER THROWS.
  // It used to, and every caller reads a throw as "the save failed": the four proposal routes answered 500 and
  // the client said nothing changed, for a change that had applied. The throw protected nothing either: it
  // cannot un-save the plan, and the stale note it worried about stays cached whether it throws or not. So:
  // one retry, then a recorded `plan_save_followup_failed`, and the save is reported as what it was.
  let deleteRes = firstRes
  if (deleteRes.error) deleteRes = await supabase.from('plan_weekly_notes').delete().eq('user_id', userId)
  if (deleteRes.error) {
    await recordOpsEvent('plan_save_followup_failed',
      { step: 'weekly_notes_invalidation', detail: deleteRes.error.message.slice(0, 200) }, userId)
  }

  // GTM-CHARITY-04 — a comped charity runner's grant runs to race day + 7, and
  // the race date only exists once a plan does. Re-anchored HERE rather than in
  // the wizard route so every path that can set a race date is covered (wizard,
  // reshape, recalibration, maintenance handoff) and the next new route cannot
  // silently miss it. No-op and one indexed read for everyone without a grant,
  // which is almost everyone. Never throws: a grant date is not worth failing a
  // plan save over. (Awaited above, beside the notes clear.)
}

