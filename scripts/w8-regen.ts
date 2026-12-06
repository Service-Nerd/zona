/* W8 — rebuild the plans of runners who have not started, onto today's engine.
 *
 * Founder decisions, 2026-12-06: the population is "no logged run AND no session ticked off" (15 of
 * 45 live plans, `B8-NO-LOGGED-RUN-POPULATION-01`), and "Yes" to rebuilding the ones that change,
 * with their AI-written copy restored.
 *
 * Weeks dated today or earlier are kept exactly as stored; only weeks not yet begun are rebuilt.
 *
 * Who is rebuilt: every plan whose runner has no activity, no completion and no run analysis, is
 * not an admin, has a stored generator_input, and whose plan has NOT STARTED and whose race is in
 * the future (`regenRefusalReason`, except that AI copy is not a refusal here: it is re-written).
 * A plan today's engine rebuilds identically is left alone.
 *
 * Safety:
 *   · dry-run by default; `--apply` writes.
 *   · the rebuilt plan may not break any error rule the current plan does not already break.
 *   · a plan that had AI copy is re-enriched through the same entry the wizard uses
 *     (`enrichPlanForRunner`); if that does not come back enriched, it is NOT written, because
 *     writing would delete the copy the runner already has.
 *   · before any write, every target's current plan is saved to a local backup file.
 *   · written through `savePlanForUser` (the one writer) with the version read, so a runner's own
 *     save in between is refused rather than overwritten; then read back.
 *
 * Run:  NODE_ENV=production npx tsx scripts/w8-regen.ts [--apply]
 */
import { loadEnvConfig } from '@next/env'
loadEnvConfig(process.cwd())
import { createClient } from '@supabase/supabase-js'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { regenRefusalReason } from '../lib/ops/regenEligibility'
import { hasAiCopy } from '../lib/engine'
import { regenerateFromStored } from '../lib/plan/storedPlanRegen'
import { enrichPlanForRunner } from '../lib/ai/enrichEntry'
import { validateRepairedPlan, validateSavedPlan } from '../lib/plan/validateStoredPlan'
import { savePlanForUser } from '../lib/plan'
import type { Plan } from '../types/plan'
import { normalizeDisplayPrefs } from '../lib/userPrefs'

const APPLY = process.argv.includes('--apply')
const TODAY = new Date().toISOString().slice(0, 10)
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)

/** What the runner is PRESCRIBED, without the copy a rebuild re-writes (session label/coach notes, week
 *  label/theme): every session field (targets, paces, HR, steps), the week's volume and phase, and every
 *  engine note on the plan. Two plans that agree here differ only in copy. */
const COPY = new Set(['label', 'coach_notes', 'enrichment_reverted'])  // copy, and the marker saying a session's copy was reverted to the rule copy
/** JSON with every object's keys sorted, at every depth: Postgres `jsonb` does not keep key order, so a plain
 *  `JSON.stringify` reads a stored plan as different from the identical plan in memory (first --apply,
 *  2026-12-06: every read-back "did not match" and the three rebuilt plans read as changed again). */
const stable = (v: unknown): string => Array.isArray(v) ? `[${v.map(stable).join(',')}]`
  : v && typeof v === 'object' ? `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`).join(',')}}`
  : JSON.stringify(v) ?? 'undefined'
const sessionView = (x: unknown) => stable(Object.fromEntries(Object.entries(x as object).filter(([k]) => !COPY.has(k))))
const weekView = (w: Plan['weeks'][number]) => stable([w.n, w.date, w.phase, w.type, w.weekly_km,
  Object.entries(w.sessions ?? {}).filter(([, x]) => x).map(([d, x]) => `${d}=${sessionView(x)}`).sort()])
const noteView = (p: Plan) => stable(Object.fromEntries(Object.entries(p.meta).filter(([k]) => k.endsWith('_note'))))
const changedWeeks = (a: Plan, b: Plan) => {
  let n = 0
  for (let i = 0; i < Math.max(a.weeks.length, b.weeks.length); i++) {
    if (!a.weeks[i] || !b.weeks[i] || weekView(a.weeks[i]) !== weekView(b.weeks[i])) n++
  }
  return n
}
/** A plan carries model-written copy: stamped, or (13 of 41 stored plans have no stamp) a coach intro. */
const carriesAiCopy = (p: Plan) => hasAiCopy(p.meta) || !!(p.meta as { coach_intro?: string }).coach_intro

/** Every row of a select, paged: one unpaged select stops at PostgREST's row cap, and a row past it is
 *  silently absent (a runner with logged runs reads as one without; an admin reads as not one). */
async function allRows<T>(table: string, cols: string, orderBy: string): Promise<T[]> {
  const out: T[] = []
  const PAGE = 1000
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await sb.from(table).select(cols).order(orderBy).range(from, from + PAGE - 1)
    if (error) throw new Error(`${table}: ${error.message}`)
    out.push(...((data ?? []) as T[]))
    if ((data ?? []).length < PAGE) return out
  }
}
const userIds = async (table: string) => new Set((await allRows<{ user_id: string }>(table, 'user_id', 'user_id')).map(r => r.user_id))

async function main() {
  console.log(`W8 rebuild · ${APPLY ? 'APPLY (writing)' : 'DRY-RUN (nothing is written)'} · today ${TODAY}\n`)
  type PlanRow = { user_id: string; plan_json: Plan; updated_at: string }
  type Settings = NonNullable<Parameters<typeof regenerateFromStored>[1]> & { id: string; is_admin?: boolean; preferred_units?: string | null; preferred_metric?: string | null }
  const [plans, acts, comps, analyses, settingsRows] = await Promise.all([
    allRows<PlanRow>('plans', 'user_id, plan_json, updated_at', 'user_id'),
    userIds('strava_activities'), userIds('session_completions'), userIds('run_analysis'),
    allRows<Settings>('user_settings', 'id, is_admin, max_hr, resting_hr, max_hr_source, preferred_units, preferred_metric', 'id'),
  ])
  const settings = new Map(settingsRows.map(s => [s.id, s]))
  const population = plans.filter(r => !acts.has(r.user_id) && !comps.has(r.user_id))
  console.log(`live plans ${plans.length} · no logged run and nothing ticked off: ${population.length}\n`)

  const targets: { user_id: string; updated_at: string; before: Plan; after: Plan }[] = []
  for (const r of population) {
    const before = r.plan_json as Plan
    const meta = before.meta as Plan['meta'] & { generator_input?: unknown; plan_start?: string; race_date?: string }
    const id = r.user_id.slice(0, 8)
    const refusal = regenRefusalReason({
      planStart: meta.plan_start, raceDate: meta.race_date, hasGeneratorInput: !!meta.generator_input,
      isAdmin: !!settings.get(r.user_id)?.is_admin, hasCompletions: false, hasRunAnalysis: analyses.has(r.user_id),
      hasActivities: false, hasAiCopy: false,   // AI copy is re-written below, not a reason to skip
    }, TODAY)
    if (refusal) { console.log(`${id}  skip: ${refusal}`); continue }

    let regen: ReturnType<typeof regenerateFromStored>
    try { regen = regenerateFromStored(before, settings.get(r.user_id)) }
    catch (e) { console.log(`${id}  REFUSED: the engine threw (${(e as Error).message.split('\n')[0]})`); continue }
    const { rulePlan, composed, input, tier } = regen
    // A week dated today or earlier (a foundation week the runner is in, or has passed) is KEPT exactly as
    // stored: only weeks that have not begun are rebuilt. The week numbers must line up for that to be safe.
    const kept = new Map(before.weeks.filter(w => String(w.date) <= TODAY).map(w => [w.n, w]))
    if (Array.from(kept.keys()).some(n => !regen.fresh.weeks.some(w => w.n === n && String(w.date) === String(kept.get(n)!.date)))) {
      console.log(`${id}  REFUSED: the rebuild does not keep the weeks already under way on the same dates`); continue
    }
    const fresh: Plan = { ...regen.fresh, weeks: regen.fresh.weeks.map(w => kept.get(w.n) ?? w) }
    const n = changedWeeks(before, fresh)
    const notesChange = noteView(before) !== noteView(fresh)
    if (n === 0 && !notesChange) { console.log(`${id}  skip: today's engine builds the same plan`); continue }
    // A rebuild may not ADD an error: every error rule it breaks must already be broken by the plan the runner has.
    // An error that comes from the runner's own answers (e.g. a longest run above their weekly total) cannot be
    // removed by any rebuild, so requiring zero would leave them on a plan with more errors, not fewer.
    // Judged as a stored plan is judged: the kind dispatch, the meta-first input and the runner's current HR.
    const bad = (p: Plan) => validateRepairedPlan(p, { profile: settings.get(r.user_id) }).filter(v => v.severity === 'error' || v.unverified)
    const beforeErrors = bad(before)
    const had = new Set(beforeErrors.map(v => v.code))
    const errors = bad(fresh)
    const added = errors.filter(v => v.unverified || !had.has(v.code))
    if (added.length) {
      console.log(`${id}  REFUSED: the rebuild breaks rule(s) the current plan does not: ${Array.from(new Set(added.map(v => v.code))).join(', ')}`)
      continue
    }
    const errNote = `errors ${beforeErrors.length} → ${errors.length}${notesChange ? ' · notes change' : ''}`

    let after: Plan = fresh
    // The one AI line a FREE runner gets (CA-01) is written by the wizard's route, not the engine: carry it.
    const intro = (before.meta as { plan_intro?: string }).plan_intro
    if (intro) after = { ...after, meta: { ...after.meta, plan_intro: intro } as Plan['meta'] }
    // The dry run does not call the model: an AI call records an ops event, which is a production write.
    if (carriesAiCopy(before) && !APPLY) {
      console.log(`${id}  REBUILD: ${n} of ${before.weeks.length} weeks change · ${errNote} · starts ${meta.plan_start} · race ${meta.race_date} · written on --apply only if its AI copy comes back`)
      targets.push({ user_id: r.user_id, updated_at: r.updated_at, before, after })
      continue
    }
    if (carriesAiCopy(before)) {
      try {
        // The baseline is the plan being enriched, KEPT weeks included: the engine's own `composed.violations`
        // describe the unspliced rebuild, so an error in a kept stored week read as the model's and the whole
        // copy was reverted (02ed8b4b on the first --apply, 2026-12-06).
        after = await enrichPlanForRunner({
          rulePlan, composedRule: after, composeViolations: validateSavedPlan(after, input), input, tier,
          userId: r.user_id, displayUnits: normalizeDisplayPrefs(settings.get(r.user_id)).units, gapClass: composed.gapClass,
        })
      } catch (e) { console.log(`${id}  REFUSED: AI copy could not be restored (${(e as Error).message})`); continue }
      if (!hasAiCopy(after.meta)) {
        console.log(`${id}  REFUSED: AI copy did not come back (enrichment: ${after.meta.enrichment ?? 'none'}); writing would delete it`)
        continue
      }
      const errs = bad(after)
      if (errs.length > errors.length || errs.some(v => v.unverified || !had.has(v.code))) { console.log(`${id}  REFUSED: the AI copy added a failing check`); continue }
    }
    console.log(`${id}  REBUILD: ${n} of ${before.weeks.length} weeks change · ${errNote} · starts ${meta.plan_start} · race ${meta.race_date} · AI copy ${hasAiCopy(after.meta) ? 'restored' : 'none'}`)
    targets.push({ user_id: r.user_id, updated_at: r.updated_at, before, after })
  }

  console.log(`\n${targets.length} plan(s) to rebuild.`)
  if (!APPLY || !targets.length) { if (!APPLY) console.log('DRY-RUN: nothing written. Add --apply to write.'); return }

  const backup = path.join(os.homedir(), `zonna-w8-backup-${new Date().toISOString().replace(/[:.]/g, '-')}.json`)
  fs.writeFileSync(backup, JSON.stringify(targets.map(t => ({ user_id: t.user_id, updated_at: t.updated_at, plan_json: t.before })), null, 2))
  console.log(`backup of the current plans: ${backup}\n`)

  let ok = 0
  for (const t of targets) {
    const id = t.user_id.slice(0, 8)
    try { await savePlanForUser(t.user_id, t.after, sb as never, { expect_version: t.updated_at }) }
    catch (e) { console.log(`${id}  WRITE FAILED: ${(e as Error).message}`); continue }
    const { data } = await sb.from('plans').select('plan_json').eq('user_id', t.user_id).single()
    const back = data?.plan_json as Plan | undefined
    // The read-back covers the prescription AND the copy and notes this script restores.
    const meta = (p: Plan) => p.meta as unknown as Record<string, unknown>
    const m = (p: Plan) => stable([noteView(p), meta(p).enrichment ?? null, meta(p).coach_intro ?? null, meta(p).plan_intro ?? null,
      p.weeks.map(w => [w.label, w.theme, Object.values(w.sessions ?? {}).map(x => x && [x.label, x.coach_notes])])])
    if (back && changedWeeks(back, t.after) === 0 && m(back) === m(t.after)) { ok++; console.log(`${id}  WRITTEN and read back`) }
    else console.log(`${id}  WRITTEN but the read-back does not match: check this plan`)
  }
  console.log(`\n${ok} of ${targets.length} rebuilt.`)
  if (ok !== targets.length) process.exit(1)
}

main().catch(e => { console.error(e); process.exit(1) })
