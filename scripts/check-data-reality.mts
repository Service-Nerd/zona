// npm run check:data-reality — the run-record contract against PRODUCTION rows (read-only, service role).
//
//   npm run check:data-reality                      check now
//   npm run check:data-reality -- --files a.ts b.ts only if a listed file is covered by the contract (the pre-push hook)
//   npm run check:data-reality -- --write --reason "…" --item ID   declare the current failures as known debt
//
// Exit 0: nothing new or worse. Exit 1: a new or worsened finding. Exit 2: could not measure. Unverified is never a pass.
import nextEnv from '@next/env'
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'
import { RUN_RECORD_TABLES, RUN_RECORD_CONTRACT } from '@/lib/contracts/runRecordContract'
import { realityFindings, recoveryStale, acceptedSpans, judge, rebaseline, type AcceptedWindows, type Rows, type BaselineEntry } from '@/lib/contracts/runRecordReality'
import { derive } from '@/lib/contracts/runRecordDerive'
import { loadSources } from '@/lib/contracts/runRecordSources'

const BASELINE = 'lib/__fixtures__/runRecordRealityBaseline.json'
const WINDOW_DAYS = 30
const argv = process.argv.slice(2)
const arg = (k: string) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined }

// ── relevance: is anything in this push covered by the contract? ─────────────────────────────────────────────
if (argv.includes('--files')) {
  const touched = argv.slice(argv.indexOf('--files') + 1).filter(a => !a.startsWith('--'))
  const d = derive(loadSources())
  const covered = new Set<string>(['docs/contracts/data/run-record.md', BASELINE])
  for (const t of RUN_RECORD_TABLES) {
    d[t].readers.forEach(f => covered.add(f)); d[t].writers.forEach(f => covered.add(f))
    for (const [f, s] of Object.entries(RUN_RECORD_CONTRACT[t].fields)) { s.producers.forEach(p => covered.add(p)); d[t].fields[f].users.forEach(u => covered.add(u)) }
  }
  const hit = touched.filter(f => covered.has(f) || f.startsWith('lib/health/') || f.startsWith('lib/contracts/') || f.startsWith('supabase/migrations/') || f.startsWith('ios/App/App/'))
  if (!hit.length) { console.log(`  data reality: not touched (${touched.length} file(s) in the push, none covered by the run-record contract)`); process.exit(0) }
  console.log(`  data reality: ${hit.length} covered file(s) in the push, e.g. ${hit.slice(0, 3).join(', ')}`)
}

nextEnv.loadEnvConfig(process.cwd())
const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY
if (!url || !key) { console.error('✗ data reality NOT MEASURED: no Supabase service credentials (.env.local). Unverified is not a pass.'); process.exit(2) }
const sb = createClient(url, key)

// Every contract column EXCEPT the large JSON ones (`raw_payload` holds up to 10,000 HR samples a run; reading it would
// time out as the table grows and block pushes). Their PRESENCE is read separately, as the ids that are null.
const HEAVY: Record<string, string[]> = { strava_activities: ['raw_payload'] }
async function all(table: string, dateCol: string, since: string, tiebreak: string): Promise<Record<string, unknown>[]> {
  const heavy = HEAVY[table] ?? []
  const cols = Object.keys(RUN_RECORD_CONTRACT[table as keyof typeof RUN_RECORD_CONTRACT].fields).filter(c => !heavy.includes(c))
  const out: Record<string, unknown>[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from(table).select(cols.join(',')).gte(dateCol, since).order(dateCol).order(tiebreak).range(from, from + 999)  // a unique tiebreak, or a page boundary repeats or skips rows
    if (error) { console.error(`✗ data reality NOT MEASURED: ${table} read failed: ${error.message}`); process.exit(2) }
    out.push(...((data ?? []) as unknown as Record<string, unknown>[]))
    if (!data || data.length < 1000) break
  }
  for (const h of heavy) {
    const nullIds = new Set<unknown>()
    for (let from = 0; ; from += 1000) {
      const { data, error } = await sb.from(table).select('id').gte(dateCol, since).is(h, null).order('id').range(from, from + 999)
      if (error) { console.error(`✗ data reality NOT MEASURED: ${table}.${h} presence read failed: ${error.message}`); process.exit(2) }
      for (const r of data ?? []) nullIds.add((r as { id: unknown }).id)
      if (!data || data.length < 1000) break
    }
    for (const r of out) r[h] = nullIds.has(r.id) ? null : true   // presence only; the checks never read its content
  }
  return out
}

const now = Date.now()
const since = new Date(now - WINDOW_DAYS * 86_400_000).toISOString()
const rows: Rows = {
  strava_activities: await all('strava_activities', 'start_date', since, 'id'),
  health_daily_samples: await all('health_daily_samples', 'sample_date', since.slice(0, 10), 'user_id'),
  session_completions: await all('session_completions', 'created_at', since, 'id'),
}
if (!rows.strava_activities.length) { console.error('✗ data reality NOT MEASURED: zero runs in the window, which is not a healthy pipeline'); process.exit(2) }

// Each runner's last recovery sample with NO window, so a feed that stopped weeks ago stays visible.
const lastSampleEver: Record<string, string> = {}
for (const u of Array.from(new Set(rows.strava_activities.map(r => String(r.user_id))))) {
  const { data, error } = await sb.from('health_daily_samples').select('sample_date').eq('user_id', u).order('sample_date', { ascending: false }).limit(1)
  if (error) { console.error(`✗ NOT MEASURED: last-sample read failed: ${error.message}`); process.exit(2) }
  if (data?.[0]) lastSampleEver[u] = String(data[0].sample_date)
}
// Each runner's last HRV day with NO window, for gap:hrv_stopped (HK-RECOVERY-STALE-01): runners with a sample row.
const lastHrvEver: Record<string, string> = {}
for (const u of Array.from(new Set(rows.health_daily_samples.map(r => String(r.user_id))))) {
  const { data, error } = await sb.from('health_daily_samples').select('sample_date').eq('user_id', u).not('hrv_ms', 'is', null).order('sample_date', { ascending: false }).limit(1)
  if (error) { console.error(`✗ NOT MEASURED: last-HRV read failed: ${error.message}`); process.exit(2) }
  if (data?.[0]) lastHrvEver[u] = String(data[0].sample_date)
}
// HK-RECOVERY-ABSENT-01 — when each runner's samples were accepted. Any failed read exits 2: it must not excuse a runner.
const accepted: AcceptedWindows = {}
await Promise.all(Object.keys(lastSampleEver).map(async u => {
  const [set, sub, grant, read] = await Promise.all([
    sb.from('user_settings').select('is_admin, trial_started_at, trial_extended_at').eq('id', u).maybeSingle(),
    sb.from('subscriptions').select('status, created_at, current_period_end').eq('user_id', u).maybeSingle(),
    sb.from('charity_codes').select('claimed_at, expires_at').eq('claimed_by', u).maybeSingle(),
    sb.from('run_analysis').select('created_at').eq('user_id', u).order('created_at').limit(1),
  ])
  const failed = set.error ?? sub.error ?? grant.error ?? read.error
  if (failed) { console.error(`✗ data reality NOT MEASURED: plan read failed: ${failed.message}`); process.exit(2) }
  accepted[u] = acceptedSpans({
    isAdmin: set.data?.is_admin, sub: sub.data, grant: grant.data,
    trial: { trialStartedAt: set.data?.trial_started_at, trialExtendedAt: set.data?.trial_extended_at, firstReadAt: read.data?.[0]?.created_at },
  })
}))
const excused = recoveryStale(rows, now, lastSampleEver).value - recoveryStale(rows, now, lastSampleEver, accepted).value
if (excused) console.log(`    · ${excused} runner(s) with old recovery samples not counted: the app only synced while they were on the free plan, which refuses them`)
const { all: findings, failing } = realityFindings(rows, now, lastSampleEver, lastHrvEver, accepted)
const baseline: Record<string, BaselineEntry> = existsSync(BASELINE) ? JSON.parse(readFileSync(BASELINE, 'utf8')) : {}

if (argv.includes('--write')) {
  // Lowering a declared value needs no flag. Declaring a NEW finding, raising one, or re-declaring one with fresh
  // instances needs its id in --declare: locking in an improvement must never sweep an unseen regression in with it.
  const reason = arg('--reason'), item = arg('--item')
  const declare = new Set((arg('--declare') ?? '').split(',').filter(Boolean))
  if (declare.size && (!reason || !item)) { console.error('--declare needs --reason and --item'); process.exit(2) }
  const { next, declared, refused } = rebaseline(baseline, failing, reason ?? '', item ?? '', new Date(now).toISOString().slice(0, 10), declare)
  writeFileSync(BASELINE, JSON.stringify(next, null, 2) + '\n')
  for (const id of declared) console.log(`  declared: ${id} = ${next[id].value} (${next[id].item})`)
  for (const id of refused) console.log(`  ✗ NOT declared (new, worse or fresh; name it in --declare to accept): ${id}`)
  console.log(`wrote ${BASELINE}: ${Object.keys(next).length} declared finding(s)`)
  process.exit(refused.length ? 1 : 0)
}

const { news, worse, known, improved } = judge(failing, baseline, findings)
console.log(`  data reality, last ${WINDOW_DAYS} days: ${rows.strava_activities.length} runs, ${rows.health_daily_samples.length} recovery days, ${rows.session_completions.length} completions`)
for (const f of findings.filter(f => f.id.startsWith('gap:'))) console.log(`    ${f.value > f.limit ? '✗' : '✓'} ${f.id} ${f.value}${f.unit === '%' ? '%' : ` ${f.unit}`} (limit ${f.limit}): ${f.detail}`)
for (const f of known) console.log(`    ⚠ known: ${f.id} ${f.value}${f.unit === '%' ? '%' : ''} (declared ${baseline[f.id].value}, ${baseline[f.id].item}, since ${baseline[f.id].since})`)
for (const id of improved) console.log(`    ↓ improved: ${id} is below its declared ${baseline[id].value} (fixed, or old instances aged out of the window). Lock it in (lowering needs no flag):\n        npm run check:data-reality -- --write`)
if (news.length || worse.length) {
  console.log('')
  for (const f of news) console.log(`  ✗ NEW: ${f.id} ${f.value}${f.unit === '%' ? '%' : ` ${f.unit}`}: ${f.detail}`)
  for (const f of worse) console.log(`  ✗ WORSE: ${f.id} ${f.value} (declared ${baseline[f.id].value}): ${f.detail}`)
  process.exit(1)
}
console.log(`  ✓ data reality: nothing new or worse (${known.length} declared)`)
