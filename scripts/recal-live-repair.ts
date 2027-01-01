/* RECAL-LIVE-REPAIR-01 — re-price the live plans whose work steps were left at a
 * fitness their runner no longer has.
 *
 * WHY A SCRIPT. `RECAL-PACE-TWO-WRITER-01` fixed `applyRecalibration`, and the
 * fix reaches NO EXISTING PLAN: the live-plan policy is new-plans-only, and a
 * recalibration only re-prices when a runner logs a new benchmark and confirms.
 * These runners already confirmed theirs — against the broken writer.
 *
 * WHAT IT DOES. Re-runs the CORRECTED `applyRecalibration` with each plan's OWN
 * stored `meta.benchmark`, from the week the route would use. Nothing is
 * regenerated, no variant is re-chosen, no session is substituted, and the
 * work-minute dose is never written (§125, Coaching Board RECAL-SIZING-PROPERTY-01).
 * It is the same code path the runner's own next recalibration would take.
 *
 * ⚠️ THE POPULATION IS MEASURED, NEVER TYPED OUT. Plans are selected by
 * `INV-PLAN-STEP-PACE-FROM-GUIDE` firing on the STORED plan. A hand-written list
 * of three ids would have been a list of the plans I happened to look at, and
 * this repo has shipped four checks whose population could not contain the defect.
 *
 * SAFETY
 *   · DRY-RUN BY DEFAULT. `--apply` writes. Nothing else writes anything.
 *   · Per-plan before/after diff printed in both modes, so the dry run IS the
 *     review.
 *   · REFUSES TO WRITE a plan whose repair does not clear the defect, or which
 *     gains any new error code. Checked per plan, before that plan is touched.
 *   · Archives the prior plan to `plan_archive` first, and skips the write if the
 *     archive fails — `savePlanForUser` only archives on a RACE CHANGE, and the
 *     race is not changing here, so this has to be explicit.
 *   · Writes through `savePlanForUser`, the single owner of a plan write (it
 *     re-validates, throws on a failed upsert, and clears the stale
 *     `plan_weekly_notes` cache).
 *   · `--only <id-prefix>` to do one plan at a time.
 *
 * RUN
 *   npx tsx scripts/recal-live-repair.ts                      # review the diffs
 *   npx tsx scripts/recal-live-repair.ts --only c5d3ae8b      # one plan
 *   npx tsx scripts/recal-live-repair.ts --apply              # write
 *   npx tsx scripts/recal-live-repair.ts --verify             # read back; see § VERIFY
 */
import { hasAiCopy, stampRebuilt } from '../lib/plan/enrichmentState'
import { createClient } from '@supabase/supabase-js'
import * as fs from 'fs'
import {
  repriceWeeksFrom, storedFallbackPace, applyVdotDiscount, calcVDOTFromBenchmark,
  generateRulePlan,
} from '../lib/plan/ruleEngine'
import { composePlanWithFoundation } from '../lib/plan/foundationCompose'
import { withProfileHr, type ProfileHr } from '../lib/plan/rebuildInput'
import { fitnessAnchorMap } from '../lib/plan/fitnessAnchorMap'
import { alignDerivedToStructure } from '../lib/plan/derivedSetAnchors'
import { repairPlan, REPAIRABLE_CODES } from '../lib/plan/planRepairs'
import { buildPaceFromVDOT } from '../lib/plan/paceBands'
import { validateSavedPlan, validateRepairedPlan } from '../lib/plan/validateStoredPlan'
import type { Violation } from '../lib/plan/invariants'
// The one remaining direct caller is the REPAIR DRIVER, exempted by name below.
import { storedPlanInput } from '../lib/plan/storedPlanInput'
import { getCurrentWeek } from '../lib/plan/weekResolution'
import { qualityHeaderPace } from '../lib/plan/qualityHeaderPace'
import { savePlanForUser } from '../lib/plan'
import type { Plan, GeneratorInput, Session, BenchmarkInput } from '../types/plan'
import type { PaceGuide } from '../lib/plan/paceBands'
import type { FitnessLevel } from '../lib/plan/fitnessAssessment'

const APPLY  = process.argv.includes('--apply')
const VERIFY = process.argv.includes('--verify')
/**
 * MODE 2 — REPAIR (`--repair`, or `--from-anchor` which is kept as an alias).
 *
 * Four remedies, every one scoped by the invariant that names the defect, so the
 * fix and the check are the same predicate by construction. See
 * `lib/plan/planRepairs.ts` for what each does and the two wrong turns that
 * shaped them.
 *
 * The default mode re-prices only a step that reads what its anchor meant at the
 * OLD fitness, which is accountable and right when the provenance survives. On a
 * plan recalibrated more than once it does not: Duncan's week-9 VO2max step reads
 * 4:15–4:25, a band NEITHER of his recorded benchmarks produces, so the default
 * mode changes nothing and the gate refuses him.
 *
 * ⚠️ THE PROVENANCE IS UNRECOVERABLE; THE CORRECT VALUE IS NOT, AND I CONFLATED
 * THE TWO. The step's anchor is recoverable from the catalogue structure
 * (`alignDerivedToStructure`), and the anchor plus the plan's own current guide
 * determine the answer exactly: his step is `I`-anchored and his guide's I band
 * is 4:45–4:57, so his reps are ~30 s/km too fast for a VO2max interval. No
 * guess is involved.
 *
 * Scope is the invariant's own: it touches ONLY a work step whose band the plan's
 * guide cannot produce — i.e. exactly what `INV-PLAN-STEP-PACE-FROM-GUIDE` flags.
 * The fix and the check therefore agree by construction rather than by my reading.
 */
const REPAIR = process.argv.includes('--repair') || process.argv.includes('--from-anchor')
/**
 * MODE 3 — REGENERATE. For a plan re-pricing cannot repair, because more than its
 * paces are wrong. Clay's sessions are labelled "Quality: Threshold" with
 * CV-anchored steps, so correcting the pace breaks `INV-PLAN-LABEL-MATCHES-PACE`;
 * his whole plan is on fallback-table pacing with generic labels and no catalogue
 * identity, from an older engine. Measured: stored 23 weeks / 27 errors →
 * regenerated 23 weeks (3 foundation) / 0 errors, with real session names.
 *
 * ⚠️ IT INJECTS `meta.benchmark` INTO THE INPUT, and that is the load-bearing
 * part. His `generator_input` has no benchmark — he gave his 5K in the wizard but
 * it never reached the stored input — so regenerating from the input alone
 * reproduces fault 1 by pricing him off the level table again.
 */
const REGENERATE = process.argv.includes('--regenerate')
const ONLY   = (() => {
  const i = process.argv.indexOf('--only')
  return i >= 0 ? process.argv[i + 1] : null
})()

const CODE = 'INV-PLAN-STEP-PACE-FROM-GUIDE'
const TODAY = new Date().toISOString().slice(0, 10)

const env = Object.fromEntries(
  fs.readFileSync('.env.local', 'utf8').split('\n').filter(Boolean).map(l => {
    const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1)]
  }),
)
const sb = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY)

// STORED-PLAN-VALIDATOR-INPUT-01 (2026-11-08) — §116's kind dispatch, which this script had
// no access to while it called `validatePlan` directly. Same strictness; a base-build or
// maintenance plan is no longer judged by the race constitution.
// ⚠️ IT TAKES AN EXPLICIT INPUT AND KEEPS DOING SO, because it serves TWO populations: a
// STORED plan (where the caller passes `storedPlanInput`, for the level merge) and a
// FRESHLY GENERATED candidate (where the input is the one it was generated from, and a
// stored-plan derivation would be the wrong answer).
const errCodes = (p: Plan, gi: GeneratorInput) =>
  validateSavedPlan(p, gi).filter(v => v.severity === 'error')

const stale = (p: Plan) => errCodes(p, storedPlanInput(p)).filter(v => v.code === CODE)

/**
 * ⚠️ THE POPULATION IS WHAT THE REPAIRS CAN FIX, NOT ONE CODE. Selecting on
 * `INV-PLAN-STEP-PACE-FROM-GUIDE` alone meant that once a plan's steps were
 * repaired it dropped out of the target set entirely — and the motivating plan
 * still had EIGHT other repairable violations at that moment, invisible to the
 * tool written for them. The list lives in `planRepairs.ts` beside the remedies.
 */
const repairableViolations = (p: Plan) =>
  errCodes(p, storedPlanInput(p)).filter(v => (REPAIRABLE_CODES as readonly string[]).includes(v.code))

/** Work-step paces of a session, in order, for the diff. */
const steps = (s: Session): string[] =>
  (s.derived_set?.blocks ?? []).flatMap(b => b.steps)
    .filter(st => st.role === 'work' && st.pace).map(st => st.pace as string)

interface Row { id: string; user_id: string; plan_json: Plan; updated_at: string }

async function load(): Promise<Row[]> {
  const { data, error } = await sb.from('plans').select('id, user_id, plan_json, updated_at')
  if (error) { console.error(`query failed: ${error.message}`); process.exit(2) }
  return (data ?? []) as Row[]
}

/**
 * § VERIFY — and read this before trusting it.
 *
 * ⚠️ A NON-ZERO READING MEANS "NOT REPAIRED YET", NOT "THE REPAIR FAILED". The
 * two are indistinguishable from the violation count alone, which is why
 * `updated_at` is printed beside it: a write moves it, so an unchanged timestamp
 * with a non-zero count means the script never ran on that plan.
 *
 *   count 0                      → repaired.
 *   count > 0, old updated_at    → not run yet. Run with --apply.
 *   count > 0, fresh updated_at  → it ran and did NOT fix it. Stop and tell me.
 *
 * This is the only honest form for a live-data check: there is no local
 * before/after to prove the predicate against, so it has to say what every
 * outcome means, including the one where nothing happened.
 */
async function verify() {
  console.log(`RECAL-LIVE-REPAIR-01 · VERIFY · ${new Date().toISOString()}\n`)
  let dirty = 0
  for (const r of await load()) {
    const gi = r.plan_json?.meta?.generator_input as GeneratorInput | undefined
    if (!r.plan_json?.weeks?.length || !gi) continue
    const n = stale(r.plan_json).length
    if (n === 0) continue
    dirty++
    console.log(`${r.id.slice(0, 8)}  ${String(n).padStart(2)} stale session(s)  updated_at ${r.updated_at}`)
  }
  console.log(`\n${dirty === 0
    ? 'CLEAN — no stored plan carries a step priced at a fitness its runner no longer has.'
    : `${dirty} plan(s) still carry it. Compare updated_at above against when you ran --apply:`
      + `\n  old timestamp  -> never ran on that plan; run with --apply`
      + `\n  fresh timestamp -> it ran and did not fix it; stop and report this`}`)
}

/**
 * MODE 3 — regenerate a plan re-pricing cannot repair. Same safety as the
 * re-price path: dry-run by default, per-plan diff, refuses unless the result
 * validates CLEAN, archives before writing, writes through `savePlanForUser`.
 */
async function regenerate() {
  console.log(`RECAL-LIVE-REPAIR-01 · REGENERATE · ${APPLY ? 'APPLY (WRITING)' : 'DRY-RUN (nothing is written)'}`
    + `${ONLY ? ` · only ${ONLY}` : ''}\n`)
  if (!ONLY) {
    console.log('REFUSED — regeneration REPLACES a runner\'s sessions, so it is never a sweep.')
    console.log('          Name the plan: --regenerate --only <id-prefix>')
    return
  }
  const rows = (await load()).filter(r => r.id.startsWith(ONLY))
  if (!rows.length) { console.log(`no plan matches ${ONLY}`); return }

  for (const r of rows) {
    const before = r.plan_json
    const short = r.id.slice(0, 8)
    const meta = before.meta as unknown as Record<string, unknown>
    const storedInput = meta.generator_input as GeneratorInput | undefined
    const planStart = meta.plan_start as string | undefined
    console.log('─'.repeat(78))
    console.log(`PLAN ${short}  ${meta.race_name ?? '—'} ${meta.race_date ?? '—'}  starts ${planStart ?? '—'}`)

    if (!storedInput || !planStart) {
      console.log('  SKIP — no stored generator_input or plan_start; nothing to regenerate from.')
      continue
    }
    const completions = await sb.from('session_completions')
      .select('week_n', { count: 'exact', head: true }).eq('user_id', r.user_id)
    const analyses = await sb.from('run_analysis')
      .select('week_n', { count: 'exact', head: true }).eq('user_id', r.user_id)
    console.log(`  logged: ${completions.count ?? 0} completions · ${analyses.count ?? 0} analyses`)
    if ((completions.count ?? 0) > 0 || (analyses.count ?? 0) > 0) {
      // 🔴 A REGENERATION REPLACES SESSIONS, AND COMPLETIONS ARE KEYED BY WEEK.
      // A runner with history would have their logged work pointing at sessions
      // that no longer exist — PLAN-WEEK-COLLISION-01's shape. Refused outright.
      console.log('  REFUSED — this runner has logged work. Regeneration would leave it')
      console.log('            pointing at sessions that no longer exist. Re-price or hand-fix.')
      continue
    }

    // ⚠️ THE BENCHMARK INJECTION IS THE POINT. `generator_input` may carry no
    // benchmark even though the runner gave one in the wizard (`meta.benchmark`
    // holds it), and regenerating from the input alone then prices them off the
    // fallback LEVEL TABLE again — which is the original fault, reproduced.
    const bm = meta.benchmark as BenchmarkInput | undefined
    // REBUILD-HR-FROM-PROFILE-01 — heart rate from the profile, never the stored snapshot.
    const { data: hrRow } = await sb.from('user_settings').select('max_hr, resting_hr, max_hr_source').eq('id', r.user_id).maybeSingle()
    const input = { ...withProfileHr(storedInput, hrRow as ProfileHr | null) } as GeneratorInput & { benchmark?: BenchmarkInput }
    if (!input.benchmark && bm?.time && bm?.distance_km) {
      input.benchmark = bm
      console.log(`  benchmark injected from meta: ${bm.distance_km}km in ${bm.time}`)
    }

    // REBUILD-VOICE-LOSS-01: regenerating deletes model-written copy.
    if (hasAiCopy(before.meta)) { console.log('  SKIP — plan carries AI-written copy a regeneration would drop'); continue }
    const tier = ((meta.tier as string) === 'free' ? 'free'
      : (meta.tier as string) === 'paid' ? 'paid' : 'trial') as 'free' | 'trial' | 'paid'
    let candidate: Plan
    try {
      const rule = generateRulePlan(input, tier, planStart, undefined, TODAY)
      // REBUILD-STAMP-ENRICHMENT-01 — the state this rebuild leaves, stated not inferred.
      candidate = stampRebuilt(composePlanWithFoundation(rule, input, TODAY, 'add').plan)
    } catch (e) {
      console.log(`  SKIP — regeneration threw: ${(e as Error).message.split('\n')[0]}`)
      continue
    }

    const errsBefore = errCodes(before, storedPlanInput(before))
    const errsAfter = errCodes(candidate, input)
    const fnd = (p: Plan) => p.weeks.filter(w => w.n <= 0).length
    const labels = (p: Plan) => Array.from(new Set(p.weeks.filter(w => w.n > 0)
      .flatMap(w => Object.values(w.sessions).filter(x => x?.type === 'quality').map(x => x!.label))))
    console.log(`  weeks   ${before.weeks.length} (${fnd(before)} foundation)  ->  ${candidate.weeks.length} (${fnd(candidate)} foundation)`)
    console.log(`  errors  ${errsBefore.length} [${Array.from(new Set(errsBefore.map(v => v.code))).join(', ')}]`)
    console.log(`       -> ${errsAfter.length} [${Array.from(new Set(errsAfter.map(v => v.code))).join(', ')}]`)
    console.log(`  quality sessions BEFORE: ${labels(before).join(' | ')}`)
    console.log(`  quality sessions AFTER : ${labels(candidate).slice(0, 8).join(' | ')}`)

    if (errsAfter.length > 0) {
      console.log(`  REFUSED — the regenerated plan is not clean (${errsAfter.length} errors).`)
      continue
    }
    if (candidate.weeks.length !== before.weeks.length) {
      // Not fatal in principle, but it changes the runner's race countdown, so it
      // is a decision rather than a repair. Measured for Clay: 23 -> 23.
      console.log(`  ⚠️  WEEK COUNT CHANGES ${before.weeks.length} -> ${candidate.weeks.length} — read this before applying.`)
    }
    console.log('  ✅ CLEAN — regenerated plan validates with 0 errors.')
    if (!APPLY) continue

    const arch = await sb.from('plan_archive').insert({
      user_id: r.user_id, plan_json: before,
      race_name: before.meta.race_name ?? null, race_date: before.meta.race_date ?? null,
    })
    if (arch.error) {
      console.log(`  ! ARCHIVE FAILED (${arch.error.message}) — NOT writing.`)
      continue
    }
    try {
      // ARCH-ENG-016 — this script reads `updated_at` with the row (see `Row`), so a repair that
      // races a live runner's own save is detected rather than silently winning.
      await savePlanForUser(r.user_id, candidate, sb as never, { expect_version: r.updated_at })
      console.log('  WRITTEN (prior plan archived first).')
    } catch (e) {
      console.log(`  ! WRITE FAILED: ${(e as Error).message}`)
    }
  }
  console.log('─'.repeat(78))
  if (!APPLY) console.log('DRY-RUN — nothing written. Review above, then add --apply.')
}

async function main() {
  if (VERIFY) return verify()
  if (REGENERATE) return regenerate()

  console.log(`RECAL-LIVE-REPAIR-01 · ${APPLY ? 'APPLY (WRITING)' : 'DRY-RUN (nothing is written)'}`
    + `${ONLY ? ` · only ${ONLY}` : ''}\n`)

  const rows = await load()
  const targets = rows.filter(r => {
    const gi = r.plan_json?.meta?.generator_input as GeneratorInput | undefined
    if (!r.plan_json?.weeks?.length || !gi) return false
    if (ONLY && !r.id.startsWith(ONLY)) return false
    return (REPAIR ? repairableViolations : stale)(r.plan_json).length > 0
  })

  console.log(`${rows.length} stored plans · ${targets.length} carry a ${REPAIR ? 'repairable violation' : 'stale step'}`
    + `${ONLY ? ' (filtered)' : ''}\n`)
  if (targets.length === 0) {
    console.log('Nothing to repair.')
    return
  }

  let repairable = 0
  const applied: string[] = []

  for (const r of targets) {
    const before = r.plan_json
    const gi = before.meta.generator_input as GeneratorInput
    const bm = before.meta.benchmark as BenchmarkInput | undefined
    const short = r.id.slice(0, 8)
    const email = await sb.from('user_settings').select('email').eq('id', r.user_id).single()
      .then(x => (x.data?.email as string) ?? '')

    console.log('─'.repeat(78))
    console.log(`PLAN ${short}  ${email}`)
    console.log(`  race        ${before.meta.race_name ?? '—'}  ${before.meta.race_date ?? '—'}`
      + `   starts ${before.meta.plan_start ?? '—'}`)

    if (!bm?.time || !bm?.distance_km) {
      console.log('  SKIP — no stored meta.benchmark, so there is nothing to re-price FROM.')
      continue
    }

    // Exactly what `/api/recalibrate-zones` does, so the repair is the path the
    // runner's own next recalibration would take — not a second one.
    const fromWeekN = getCurrentWeek(before.weeks)?.n ?? 1
    console.log(`  benchmark   ${bm.distance_km}km in ${bm.time}   re-pricing from week ${fromWeekN}`)

    const completions = await sb.from('session_completions')
      .select('week_n', { count: 'exact', head: true }).eq('user_id', r.user_id)
    console.log(`  completions ${completions.count ?? 0} logged`
      + `   (weeks before ${fromWeekN} are not touched)`)

    // 🔴 THE DEFECT DESTROYED THE RECORD OF WHAT THE STEPS READ, SO THE CALLER
    // HAS TO SUPPLY IT. `applyRecalibration` derives the OLD pace guide from
    // `meta.vdot`, which is right for a live recalibration and useless here: the
    // broken writer moved `meta.vdot` forward and left the steps behind, so on a
    // damaged plan the metadata describes a fitness the steps never had. The
    // first version of this script ran `applyRecalibration` straight and was a
    // NO-OP on all three plans for exactly that reason.
    //
    // `repriceWeeksFrom` takes the as-priced guide as a PARAMETER, so this says
    // explicitly what the steps read. There are two ways a plan can have been
    // priced, and BOTH are in the live data:
    //
    //   (a) FROM A BENCHMARK — `meta.generator_input.benchmark` survives, because
    //       it is the field the broken writer never updates. Same VDOT path
    //       generation used, discount included.
    //
    //   (b) FROM THE LEVEL TABLE — a runner who generated a plan with NO
    //       benchmark gets `buildFallbackPace(level)`, a hardcoded table, not a
    //       VDOT. ⚠️ I first called this plan unrepairable because the script
    //       only knew (a). It is not: its stale steps are the `intermediate`
    //       row verbatim — easy `6:30–7:30`, and CV `5:21–5:34` from quality
    //       5:45 × 0.95 — and **no VDOT between 25 and 55 produces either band**,
    //       which is how the table was identified rather than guessed.
    const giBm = (before.meta.generator_input as GeneratorInput | undefined)?.benchmark as
      BenchmarkInput | undefined
    const level = (before.meta.fitness_level_declared ?? before.meta.fitness_level
      ?? (before.meta.generator_input as GeneratorInput | undefined)?.user_declared_level) as
      FitnessLevel | undefined

    let asPriced: PaceGuide | null = null
    if (giBm?.time && giBm?.distance_km) {
      const raw = calcVDOTFromBenchmark(giBm)
      const { vdot } = applyVdotDiscount(raw, giBm, new Date())
      asPriced = buildPaceFromVDOT(Math.round(vdot * 10) / 10, Math.round(raw * 10) / 10)
      console.log(`  as priced   BENCHMARK ${giBm.distance_km}km in ${giBm.time}`
        + `  ->  easy ${asPriced.easyPaceStr}  T ${asPriced.qualityPaceStr}`)
    } else if (level && ['beginner', 'intermediate', 'experienced'].includes(level)) {
      asPriced = storedFallbackPace(level, before.meta)
      console.log(`  as priced   LEVEL TABLE "${level}" (no benchmark at generation)`
        + `  ->  easy ${asPriced.easyPaceStr}  T ${asPriced.qualityPaceStr}`)
    }
    if (!asPriced) {
      console.log('  SKIP — neither a stored benchmark nor a declared level, so nothing')
      console.log('         records what these steps were priced at. Not repairable.')
      continue
    }

    const nowPace = before.meta.vdot != null && before.meta.vdot_training_anchor != null
      ? buildPaceFromVDOT(before.meta.vdot_training_anchor, before.meta.vdot)
      : null
    if (!nowPace) {
      console.log('  SKIP — the plan stamps no VDOT, so there is no current guide to re-price TO.')
      continue
    }
    console.log(`  re-price to easy ${nowPace.easyPaceStr}  T ${nowPace.qualityPaceStr}`
      + `  (from meta.vdot ${before.meta.vdot})`)

    let after: Plan
    try {
      after = JSON.parse(JSON.stringify(before)) as Plan
      if (REPAIR) {
        // Every repair is driven by the invariant's OWN verdicts — see the module
        // header for why that is load-bearing rather than tidy. Four remedies,
        // measured on this runner: 9 error-severity violations become 1.
        // ✅ ON THE OWNER SINCE 2026-11-10 (`RECAL-REPAIR-DRIVER-VALIDATOR-01`). It was the last
        // declared exemption from `STORED-PLAN-VALIDATOR-INPUT-01`, because `repairPlan` READS
        // these verdicts and acts on them: a more correct verdict set means the remedies DO
        // SOMETHING DIFFERENT, on a script that writes to production.
        //
        // 🔴 AND THE ITEM SAID THE CALIBRATION "CANNOT BE RE-MEASURED FROM A DEV MACHINE".
        // IT CAN — `plan_archive` HOLDS THE PRE-REPAIR STATE. Replayed across all 80 archived
        // snapshots: **9 carry a REPAIRABLE code, and on every one the two verdict sets are
        // IDENTICAL** — the full error set AND the driver's input (1/6/13/8/16/13/8/1/7 repairable
        // verdicts each, including the 16- and 13-code calibration cases). `repairPlan` is a
        // pure function of the verdicts it is handed, so identical input means identical
        // remedies by construction, which is a stronger proof than replaying them.
        //
        // ⚠️ AND THE DRY-RUN DIFF THE ITEM ASKED FOR IS UNSATISFIABLE AS WRITTEN: **0 of 41
        // live plans carry a stale step**, so a before/after on production is 0 → 0 and proves
        // nothing. The archive was the only population that could answer it.
        //
        // ⚠️ THREE COMPOSITIONS, AND ONLY ONE IS THE OWNER. `validatePlan(before, gi)` had no
        // dispatch and a RAW `meta.generator_input`; `errCodes(before, gi)` dispatches on the
        // same raw input; `validateRepairedPlan(before)` dispatches AND composes
        // `storedPlanInput`, which is the meta-first level merge the item named. The third is
        // what was measured and the third is what ships — *measure with the composition the
        // producer calls*.
        //
        // ⚠️ I ONCE CHANGED THIS AND WROTE "deliberately the same call as before" NEXT TO THE
        // CHANGE. It was not the same call. `make the fix read the check's verdicts` cuts both
        // ways: change the check and you have changed the fix.
        // 🔴 ALL SEVERITIES, AND NARROWING TO `error` WAS A BEHAVIOUR CHANGE I ASSERTED WAS NONE
        // (/code-review, 2026-11-10). The original passed `validatePlan(before, gi)` whole, warns
        // included, and `matchHeadersToSteps` dispatches on the CODE alone.
        // 📐 Measured on the archive: `INV-PLAN-HEADER-PACE-MATCHES-WORK` is `warn` under §22's
        // goal-pace override, and on **2 of 9** snapshots it is the ONLY repairable verdict — so
        // runner `ed0ebddf`'s header/step mismatch would simply never have been repaired.
        // ⚠️ AND MY OWN MEASUREMENT MISSED IT BECAUSE IT SHARED THE BUG: the replay filtered to
        // errors before counting repairable codes, which is why the commit said **7** snapshots
        // carry one when the answer is **9**. *Measure with the composition the producer calls.*
        const r = repairPlan(after, validateRepairedPlan(before), nowPace)
        console.log(`  repairs: ${r.steps} stale step(s) · ${r.headers} header(s) matched to their steps`
          + ` · ${r.stripped} effort-governed pace(s) REMOVED · ${r.segments} long-run segment(s) re-priced`)
      } else {
        repriceWeeksFrom(after, asPriced, nowPace, fromWeekN)
      }

      // 🔴 THE HEADER IS RESOLVED, NOT SCALED, AND IT WAS WRONG TWICE BEFORE THIS.
      // `repriceWeeksFrom` scales the header by the factor its steps moved, which
      // is correct for a live recalibration where the two start in sync. Here they
      // do not: the broken writer moved the header to the NEW fitness and left the
      // steps at the old one, so scaling overshoots — measured 5:36–5:52 ->
      // 6:02–6:19, a header SLOWER than its own re-priced steps, 13 new violations.
      // Restoring the stored value wholesale was then wrong on ONE row, because the
      // writer flattened EVERY quality header to the category band and a
      // CV-anchored row's stored header is therefore the THRESHOLD band.
      //
      // §120's rule is right for both: the header is the band its own work steps
      // run. Resolved through `qualityHeaderPace`, its owner, with the stored value
      // as the fallback — which leaves a §85 mixed-anchor row (a mean that equals
      // no single step, skipped by the invariant by design) exactly as it was.
      // ⚠️ ONLY WHERE THE STEPS ACTUALLY MOVED, AND THE FIRST VERSION MISSED
      // THIS. Resolving the header from a session whose steps were NOT re-priced
      // makes the header match a STALE step — which is this defect inverted, and
      // strictly worse than leaving it alone. Measured on `8a2858ab`: it would
      // have pulled four correct headers from 5:24–5:39 to 4:48–5:00 and
      // 4:15–4:25, i.e. FASTER, on a runner whose fitness had gone the other
      // way. The gate refused that plan for an unrelated reason, which is luck,
      // not design.
      for (const w of after.weeks) {
        const bw = before.weeks.find(x => x.n === w.n)
        if (!bw) continue
        for (const day of Object.keys(w.sessions) as (keyof typeof w.sessions)[]) {
          const a = w.sessions[day], b = bw.sessions[day]
          if (!a || !b || b.pace_target == null) continue
          if (steps(a).join(',') === steps(b).join(',')) continue   // steps held — leave the header
          a.pace_target = qualityHeaderPace({
            derivedSet: a.derived_set ?? null,
            categoryBand: b.pace_target,
          })
        }
      }
    } catch (e) {
      console.log(`  SKIP — re-pricing threw: ${(e as Error).message.split('\n')[0]}`)
      continue
    }

    // ── the per-plan diff ────────────────────────────────────────────────────
    const staleBefore = stale(before)
    const wk = new Map(after.weeks.map(w => [w.n, w]))
    let changed = 0
    for (const w of before.weeks) {
      const aw = wk.get(w.n)
      if (!aw) continue
      for (const [day, b] of Object.entries(w.sessions) as [string, Session | undefined][]) {
        const a = aw.sessions[day as keyof typeof aw.sessions]
        if (!b || !a) continue
        const bs = steps(b).join(', '), as_ = steps(a).join(', ')
        if (b.pace_target === a.pace_target && bs === as_) continue
        changed++
        console.log(`    w${String(w.n).padStart(2)} ${day}  ${b.label}`)
        if (b.pace_target !== a.pace_target) {
          console.log(`         header  ${b.pace_target}  ->  ${a.pace_target}`)
        }
        if (bs !== as_) console.log(`         steps   ${bs}  ->  ${as_}`)
        // Named explicitly, because these are the two §125 promises a reviewer
        // most needs to see held rather than asserted.
        if (b.duration_mins !== a.duration_mins) {
          console.log(`         🔴 DOSE MOVED ${b.duration_mins} -> ${a.duration_mins} — §125 clause 1 breach, REPORT THIS`)
        }
        if (b.catalogue_id !== a.catalogue_id) {
          console.log(`         🔴 SESSION SUBSTITUTED ${b.catalogue_id} -> ${a.catalogue_id} — §125 clause 2 breach, REPORT THIS`)
        }
      }
    }

    const errsBefore = errCodes(before, storedPlanInput(before))
    const errsAfter = errCodes(after, storedPlanInput(after))
    const wasKeys = new Set(errsBefore.map(v => `${v.code}|${v.week}|${v.message}`))
    const introduced = errsAfter.filter(v => !wasKeys.has(`${v.code}|${v.week}|${v.message}`))
    const staleAfter = stale(after)

    console.log(`  sessions changed ${changed}`)
    console.log(`  ${CODE}: ${staleBefore.length} -> ${staleAfter.length}`)
    console.log(`  total error violations: ${errsBefore.length} -> ${errsAfter.length}`
      + `   introduced: ${introduced.length}`)
    for (const v of introduced.slice(0, 5)) console.log(`    NEW ${v.code} w${v.week}: ${v.message}`)

    // ── the gate ─────────────────────────────────────────────────────────────
    if (staleAfter.length > 0) {
      for (const v of staleAfter) console.log(`    STILL STALE w${v.week}: ${v.message}`)
      console.log(`  REFUSED — the repair does not clear the defect (${staleAfter.length} left).`)
      continue
    }
    if (introduced.length > 0) {
      console.log(`  REFUSED — the repair introduces ${introduced.length} new violation(s).`)
      continue
    }
    // §120: the header IS the work pace, ±3%. This is what proves the header pass
    // was the right call rather than a convenient one.
    //
    // ⚠️ THE GATE IS "STRICTLY BETTER", NOT "PERFECT", AND IT USED TO BE THE
    // LATTER. Requiring ZERO header violations was right for the first plan,
    // which came out fully clean, and WRONG as a universal rule: it refused a
    // correct single-session repair because FOUR UNRELATED header violations
    // already existed on that plan (generic-label sessions, a separate defect
    // family). A gate that demands a whole plan be perfect before any part of it
    // may be repaired keeps every imperfect plan broken forever.
    //
    // ⚠️ AND IT IS NOT A WEAKENING TO LET MY CHANGE THROUGH — that is the
    // "guard that absorbs a regression" failure and it is worth naming out loud.
    // The three conditions below are what "strictly better" means, and they are
    // jointly stronger than the old single one on the thing that matters: the
    // targeted defect must clear, NOTHING new may appear, and no code's count
    // may rise. A residual is then printed rather than silently tolerated.
    const countBy = (vs: typeof errsAfter) => {
      const m = new Map<string, number>()
      for (const v of vs) m.set(v.code, (m.get(v.code) ?? 0) + 1)
      return m
    }
    const cBefore = countBy(errsBefore), cAfter = countBy(errsAfter)
    const worse = Array.from(cAfter).filter(([code, n]) => n > (cBefore.get(code) ?? 0))
    const hdrBefore = cBefore.get('INV-PLAN-HEADER-PACE-MATCHES-WORK') ?? 0
    const hdrAfter = cAfter.get('INV-PLAN-HEADER-PACE-MATCHES-WORK') ?? 0
    console.log(`  INV-PLAN-HEADER-PACE-MATCHES-WORK: ${hdrBefore} -> ${hdrAfter}`)
    if (worse.length > 0) {
      console.log(`  REFUSED — a code got WORSE: ${worse.map(([c, n]) => `${c} ${cBefore.get(c) ?? 0}->${n}`).join(', ')}`)
      continue
    }
    if (errsAfter.length > 0) {
      console.log(`  ⚠️  RESIDUAL, pre-existing and NOT fixed by this repair:`)
      for (const [code, n] of Array.from(cAfter)) console.log(`        ${code} x${n}`)
      console.log(`      These are a different defect family. The repair is strictly better, not complete.`)
    }
    if (changed === 0) {
      console.log('  REFUSED — nothing changed, so this plan is not repairable by re-pricing.')
      continue
    }
    repairable++
    for (const v of errsAfter) console.log(`    residual (pre-existing, not a pricing fault) ${v.code} w${v.week}`)
    console.log('  ✅ REPAIRABLE — defect cleared, nothing introduced, dose and variants untouched.')

    if (!APPLY) continue

    const arch = await sb.from('plan_archive').insert({
      user_id: r.user_id, plan_json: before,
      race_name: before.meta.race_name ?? null, race_date: before.meta.race_date ?? null,
    })
    if (arch.error) {
      console.log(`  ! ARCHIVE FAILED (${arch.error.message}) — NOT writing this plan.`)
      continue
    }
    try {
      await savePlanForUser(r.user_id, after, sb as never, { expect_version: r.updated_at })
      applied.push(short)
      console.log('  WRITTEN (prior plan archived first).')
    } catch (e) {
      console.log(`  ! WRITE FAILED: ${(e as Error).message}`)
    }
  }

  console.log('─'.repeat(78))
  console.log(`Repairable: ${repairable} of ${targets.length}`)
  if (APPLY) {
    console.log(`WRITTEN: ${applied.length}${applied.length ? ` — ${applied.join(', ')}` : ''}`)
    console.log('Now run with --verify. A non-zero count there means NOT REPAIRED YET,')
    console.log('not "repair failed" — read updated_at beside it (see § VERIFY in this file).')
  } else {
    console.log('DRY-RUN — nothing written. Review the diffs above, then re-run with --apply.')
  }
}
main()
