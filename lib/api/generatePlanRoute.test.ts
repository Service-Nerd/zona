/**
 * ROUTE-E2E-GENERATE-01 — `POST /api/generate-plan`, walked end to end.
 *
 * 🔴 WHY THIS EXISTS. `ENGINE-ENTRY-01` (`1c10f90d`) put the engine behind one door
 * and left a residual it named in the backlog: **nothing walked the route.** `tsc`
 * catches a new `EngineOutcome` kind at the destructure, `engineOutcomeHandled.test.ts`
 * catches an unhandled branch, and `runEngine` is covered as a pure function — but no
 * test had ever executed `auth → tier → guard → the route's own gates → the engine →
 * the response`.
 *
 * ⚠️ AND `verify:parity` CANNOT STAND IN FOR ONE. It calls `generateRulePlan` at five
 * sites and never `composePlanWithFoundation` or `runEngine`, so IDENTICAL proves the
 * engine was not disturbed, not that the route still behaves the same. It would have
 * come back IDENTICAL on `FOUNDATION-META-ALIAS-01` — a real 30-day defect that lived
 * entirely in the composition path and cost every delayed-start free runner CA-01's
 * intro card. That case is arm E8 below, asserted on the route's actual JSON.
 *
 * ── WHAT IS DOUBLED, AND WHY EACH ONE ────────────────────────────────────────────
 * Four mocks, every one at a genuine IO boundary. Everything else is the real thing:
 * `getUserTier` → `resolveTier`, `getUserDisplayPrefs`, `guardAiRequest`'s body read,
 * `resolveAthleteFirstName`, the route-local `validate()`, `canGenerateDistance`,
 * `runEngine`, `recordOpsEvent`'s writes, the first-plan count, the NDJSON stream and
 * the `waitUntil` chain all execute.
 *
 *   · `@supabase/supabase-js`  — ONE fake `createClient` serves every caller: tier
 *     resolution, display prefs, the athlete's name, the first-plan count, the ops
 *     writes and the enriched-plan persist. Faking the client rather than each module
 *     is what keeps those modules real.
 *   · `getUserFromRequest`     — token validation is Supabase's, not this route's. The
 *     route's job is what it does with the ANSWER, which is arm B1.
 *   · `enrich` / `freeIntro`   — both call Anthropic. Mocked ALWAYS, never left to
 *     fail on an absent `ANTHROPIC_API_KEY`: a test that passes because a key is
 *     missing makes a real API call on a machine that has one.
 *
 * ⚠️ IF A MOCK EVER FAILS TO INTERCEPT, THIS FILE GOES RED, NOT QUIETLY GREEN. The
 * real `getUserFromRequest` returns no user without a Supabase session, so the route
 * answers 401 and every arm below fails. The harness arm (A) proves the double
 * positively rather than relying on that.
 *
 * ── WHAT THIS DOES NOT PROVE ─────────────────────────────────────────────────────
 *   · **No Postgres.** The double speaks PostgREST's shapes, not its semantics: RLS,
 *     constraints, triggers and real `count` behaviour are outside it. `vitest.config.ts`
 *     is `environment: 'node'`, and this repo has twice recorded that a test needing live
 *     credentials does not run in CI, which is the same as not existing.
 *   · **Not the platform.** `waitUntil` has no request context here, so it throws and the
 *     route's guard catches it — which is the degraded path, exercised, not the Vercel one.
 *   · **The 500 branch is reached through the I/O, not the engine.** A genuine engine fault
 *     needs an input that makes `generateRulePlan` throw something `isDesignedRefusal`
 *     rejects, and I have none that is not a fiction. So arm H1 makes a TABLE READ throw
 *     (`S.crashTable`), which reaches the same outer catch from the `tier` stage.
 *   · **Not the rate limiter.** The fake's `rpc` returns `true`; `checkAiRateLimit` fails
 *     OPEN, so a broken double would admit requests for the wrong reason. The 429 path is
 *     `lib/ai/guardAiRequest.test.ts`'s, deliberately.
 *   · **Not the client.** The frames are read with `readPlanStream`, the real consumer, but
 *     what `GeneratePlanScreen` does with them is its own.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { readPlanStream } from '@/lib/planStream'
import { nextMonday, formatDate } from '@/lib/plan/length'
import type { Plan, GeneratorInput } from '@/types/plan'

const UID = 'u1'

// ─── The test's own mutable state, hoisted above the mock factories ─────────────
const S = vi.hoisted(() => ({
  /** Rows, keyed by table. The whole database. */
  store: {} as Record<string, Record<string, unknown>[]>,
  user: null as { id: string } | null,
  /** CA-01's intro line, or null for the silent-fallback case. */
  freeIntro: null as string | null,
  /** A deferred the test opens to let a gated `enrich()` return — see arm F14.
   *  Created BEFORE the request, never inside the mock: a gate the mock installs
   *  only exists once `enrich` has been reached, so opening it a microtask early
   *  would arm it against nobody and hang the stream. */
  gate: null as null | { wait: Promise<void>; open: () => void },
  /** Every plan `enrich()` was handed, so §57 can be asserted on the real argument. */
  enrichSaw: [] as Plan[],
  freeIntroSaw: [] as Plan[],
  /** GENERATE-500-NO-TRACE-01 — a table whose reads THROW, to drive the route into its
   *  real outer catch. A fault in the I/O, not a fiction about the engine. */
  crashTable: null as string | null,
  /** A table whose reads never settle, for the facts-timeout arm. */
  stallTables: [] as string[],
  /** ADR027-B0-PROD-FINDINGS — every `recordPlanFindings` the route started. It runs AFTER the
   *  response by design, so each test drains these before the store is reset for the next one;
   *  otherwise a late `plan_findings` row lands in the NEXT test's `ops_events`. */
  findings: [] as Promise<void>[],
  /** ADR027-B2B-PROFILE — every request `runEngine` was handed, so an arm can see the facts. */
  engineReqs: [] as { facts?: unknown }[],
}))

/**
 * Minimal PostgREST double — the same local-and-explicit pattern as
 * `fetchRunAnalysis.test.ts`'s `fakeSupabase`, widened to be table-keyed because this
 * route's reads span six tables through four different modules.
 *
 * Honours exactly what the route's callers use: `select` (with `{ count, head }`),
 * `insert`, `update`, `eq`, `order`, `limit` and `maybeSingle`, and is awaitable directly for
 * the callers that never narrow to one row.
 *
 * 🔴 `order` AND `limit` WERE ADDED BECAUSE A STUB THAT CANNOT EXPRESS THE PRODUCTION CALL IS A
 * GAP IN THE HARNESS, NOT A REASON THE CALL IS WRONG. With `TRIAL_STARTS_AT_FIRST_READ` on,
 * `getUserTier` reads the runner's earliest `run_analysis` row — `.order().limit().maybeSingle()`
 * — and this double stopped at `.eq()`, so **nine arms of this file failed with
 * `.order is not a function` the moment the flag was flipped.** Found by flipping it and running
 * the whole suite, which is the only way to tell a wired flag from a wired-looking one.
 */
function fakeTable(name: string) {
  if (S.crashTable === name) throw new Error(`connection reset reading ${name}\nsecond line never stored`)
  const rows = () => (S.store[name] ??= [])
  const filters: [string, unknown][] = []
  let mode: 'select' | 'insert' | 'update' | 'upsert' | 'delete' = 'select'
  let head = false
  let payload: Record<string, unknown> | null = null
  // NO-RUNNER-TURNED-AWAY-01 — `fetchWeeklyLoad` (the checkpoint's read) narrows with `gte`/`lt` on an ISO date and
  // `is(col, null)` on `superseded_at`. Ranges compare as strings, which is correct for ISO-8601 at one offset; `is`
  // treats an absent column as null, as PostgREST would for a nullable one.
  const ranges: [string, 'gte' | 'lt' | 'lte', string][] = []
  const nulls: string[] = []
  // ADR027-B2B-PROFILE — `fetchRunnerFacts` narrows with `lte` and two `or()` disjunctions. STRICT, like the
  // adjust-plan double: only `col.eq.<v>` and `col.gt.<n>` terms are understood, and anything else THROWS, so a
  // new filter cannot be silently ignored. Without these the facts read crashed in EVERY test and fell back.
  const ors: ((r: Record<string, unknown>) => boolean)[] = []
  const sorts: [string, boolean][] = []
  let cap: number | null = null
  const matching = () => {
    const hit = rows().filter(r =>
      filters.every(([c, v]) => r[c] === v)
      && ranges.every(([c, op, v]) => op === 'gte' ? String(r[c]) >= v : op === 'lte' ? String(r[c]) <= v : String(r[c]) < v)
      && nulls.every(c => r[c] == null)
      && ors.every(f => f(r)))
    for (const [c, asc] of [...sorts].reverse()) {
      hit.sort((a, b) => (String(a[c]) < String(b[c]) ? -1 : String(a[c]) > String(b[c]) ? 1 : 0) * (asc ? 1 : -1))
    }
    return cap == null ? hit : hit.slice(0, cap)
  }
  const result = () => {
    if (mode === 'insert') { rows().push(payload!); return { data: null, error: null, count: 1 } }
    // BROWSER-PLAN-WRITES-01 — `savePlanForUser` upserts on `user_id` (its `onConflict`), so the
    // backstop reaches this now. Replace the runner's row, or add one.
    if (mode === 'delete') {
      const hit = new Set(matching())
      S.store[name] = rows().filter(r => !hit.has(r))
      return { data: null, error: null, count: hit.size }
    }
    if (mode === 'upsert') {
      const i = rows().findIndex(r => r.user_id === payload!.user_id)
      if (i >= 0) rows()[i] = { ...rows()[i], ...payload } ; else rows().push(payload!)
      return { data: null, error: null, count: 1 }
    }
    if (mode === 'update') {
      const hit = matching()
      for (const r of hit) Object.assign(r, payload)
      return { data: null, error: null, count: hit.length }
    }
    const m = matching()
    // `head: true` returns no rows and only a count — the first-plan probe's shape.
    return { data: head ? null : m, count: m.length, error: null }
  }
  const api: Record<string, unknown> = {
    select: (_cols?: string, opts?: { head?: boolean }) => { mode = 'select'; head = !!opts?.head; return api },
    insert: (row: Record<string, unknown>) => { mode = 'insert'; payload = row; return api },
    update: (row: Record<string, unknown>) => { mode = 'update'; payload = row; return api },
    upsert: (row: Record<string, unknown>) => { mode = 'upsert'; payload = row; return api },
    delete: () => { mode = 'delete'; return api },
    eq: (c: string, v: unknown) => { filters.push([c, v]); return api },
    gte: (c: string, v: string) => { ranges.push([c, 'gte', v]); return api },
    lt: (c: string, v: string) => { ranges.push([c, 'lt', v]); return api },
    lte: (c: string, v: string) => { ranges.push([c, 'lte', v]); return api },
    or: (expr: string) => {
      const terms = expr.split(',').map(t => {
        const m = /^(\w+)\.(eq|gt)\.(.+)$/.exec(t)
        if (!m) throw new Error(`fake or(): unsupported term ${t}`)
        const [, c, op, v] = m
        return op === 'eq' ? (r: Record<string, unknown>) => String(r[c]) === v
                           : (r: Record<string, unknown>) => typeof r[c] === 'number' && (r[c] as number) > Number(v)
      })
      ors.push(r => terms.some(f => f(r)))
      return api
    },
    is: (c: string, v: unknown) => { if (v === null) nulls.push(c); return api },
    // ⚠️ A REAL SORT, not a no-op that returns `api`. `getUserTier` takes the EARLIEST read, so
    // a stub that ignored the direction would hand it whichever row the fixture happened to list
    // first — green, and for the wrong reason, which is this file's own stated standard.
    order: (c: string, opts?: { ascending?: boolean }) => { sorts.push([c, opts?.ascending !== false]); return api },
    limit: (n: number) => { cap = n; return api },
    maybeSingle: () => {
      const r = result()
      const d = r.data as Record<string, unknown>[] | null
      // Real `maybeSingle` errors on more than one match. No read here is supposed to
      // find two, so reproducing it means a fixture mistake surfaces instead of hiding.
      if (d && d.length > 1) {
        return Promise.resolve({ data: null, error: { message: 'multiple rows returned' } })
      }
      return Promise.resolve({ ...r, data: d?.[0] ?? null })
    },
    then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) =>
      S.stallTables.includes(name) ? new Promise(() => {}) : Promise.resolve(result()).then(res, rej),
  }
  return api
}

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    from: (t: string) => fakeTable(t),
    // Explicit `true`: `checkAiRateLimit` fails OPEN, so a throwing double would
    // admit every request for a reason that has nothing to do with the limit.
    rpc: async () => ({ data: true, error: null }),
  }),
}))

vi.mock('@/lib/supabase/getUserFromRequest', () => ({
  getUserFromRequest: async () => S.user,
}))

vi.mock('@/lib/ai/freeIntro', () => ({
  generateFreeIntro: async (plan: Plan) => { S.freeIntroSaw.push(plan); return S.freeIntro },
}))

// ADR027-B0-PROD-FINDINGS — the REAL implementation (the validator and the ops write both
// run); the wrapper only records the promise so a test can wait for work the route deliberately
// does not await.
vi.mock('@/lib/ops/planFindings', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/ops/planFindings')>()
  return {
    ...real,
    recordPlanFindings: (...a: Parameters<typeof real.recordPlanFindings>) => {
      const p = real.recordPlanFindings(...a)
      S.findings.push(p)
      return p
    },
  }
})

// ADR027-B2B-PROFILE — the REAL engine; the wrapper only records what it was handed.
vi.mock('@/lib/plan/engine', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/plan/engine')>()
  return { ...real, runEngine: (req: Parameters<typeof real.runEngine>[0]) => { S.engineReqs.push(req); return real.runEngine(req) } }
})

vi.mock('@/lib/ai/enrich', () => ({
  enrich: async (plan: Plan) => {
    S.enrichSaw.push(plan)
    if (S.gate) await S.gate.wait
    // A deep copy with no copy CHANGES: the enricher's output must not introduce an
    // invariant violation, or the route's revert ladder fires and `meta.enrichment`
    // reads 'applied_partial' — a different arm's subject, not this one's.
    return { plan: JSON.parse(JSON.stringify(plan)) as Plan, outcome: { status: 'applied' } }
  },
}))

// ─── Fixtures ──────────────────────────────────────────────────────────────────
/** A race `weeks` from next Monday, landing on a Sunday. Relative to the clock on
 *  purpose: a pinned date would start refusing on §44 as it aged. */
const raceIn = (weeks: number): string => {
  const start = nextMonday()
  return formatDate(new Date(start.getTime() + (weeks * 7 - 1) * 86_400_000))
}

/** A runner the engine builds for: half marathon, well inside every gate. */
const READY = {
  race_distance_km: 21.1, goal: 'finish',
  current_weekly_km: 30, longest_recent_run_km: 14, days_available: 4,
  training_age: '2y+', age: 38, injury_history: [],
  recent_quality_training: 'regular', hard_session_relationship: 'neutral',
} as const

const body = (over: Record<string, unknown> = {}) =>
  ({ ...READY, race_date: raceIn(20), ...over })

async function post(payload: unknown, opts: { raw?: string; auth?: boolean } = {}) {
  const { POST } = await import('@/app/api/generate-plan/route')
  const { NextRequest } = await import('next/server')
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  // The bearer token is what `createUserScopedClient` keys on, so prefs and the
  // athlete's name are only reachable with it — exactly as on a real request.
  if (opts.auth !== false) headers.Authorization = 'Bearer test-token'
  const req = new NextRequest('https://www.zonna.run/api/generate-plan', {
    method: 'POST', headers,
    body: opts.raw ?? JSON.stringify(payload),
  })
  return POST(req)
}

const events = () => (S.store.ops_events ?? []).map(r => String(r.kind))
const eventDetail = (kind: string) =>
  (S.store.ops_events ?? []).find(r => r.kind === kind)?.detail as Record<string, unknown> | undefined

afterEach(async () => {
  vi.useRealTimers()
  await Promise.all(S.findings)
  S.findings = []
})

beforeEach(() => {
  // The off-switch is set per test; never let one test's '0' leak into the next.
  delete process.env.ENABLE_BASE_BUILD_ONRAMP
  for (const k of Object.keys(S.store)) delete S.store[k]
  S.store.user_settings = [{ id: UID, first_name: 'Sam', preferred_units: 'km', trial_started_at: null, is_admin: false }]
  S.store.subscriptions = []
  S.store.charity_codes = []
  S.store.plans = []
  S.store.ops_events = []
  S.user = { id: UID }
  S.crashTable = null
  S.stallTables = []
  S.freeIntro = null
  S.gate = null
  S.enrichSaw = []
  S.freeIntroSaw = []
  S.engineReqs = []
})

/** Hold `enrich()` until the test says go, so F14's ordering is asserted rather
 *  than left to the event loop. */
function armEnrichGate() {
  let open!: () => void
  const wait = new Promise<void>(resolve => { open = resolve })
  S.gate = { wait, open }
  return open
}

/** A live subscription — the route's paid path. */
const subscribe = () => S.store.subscriptions.push({
  user_id: UID, status: 'active',
  current_period_end: new Date(Date.now() + 30 * 86_400_000).toISOString(),
})

// ═══ A — the harness itself ═════════════════════════════════════════════════════
describe('A — the double reproduces the reads the route depends on', () => {
  /**
   * 🔴 THE ARM EVERY OTHER ARM RESTS ON. A fake that silently returns nothing makes
   * a 401 look like a tier bug and makes `{ count: 0 }` look like a first plan. This
   * repo's recorded failure is a check that passes for a reason other than its name,
   * so the double is proven POSITIVELY here rather than inferred from the fifteen green arms
   * below it.
   */
  it('A1 — serves every shape the route asks for, through the mocked client', async () => {
    const { createClient } = await import('@supabase/supabase-js')
    const sb = createClient('url', 'key') as unknown as {
      from: (t: string) => any
      rpc: (n: string) => Promise<{ data: unknown }>
    }

    // getUserTier's three reads
    expect((await sb.from('user_settings').select('is_admin').eq('id', UID).maybeSingle()).data)
      .toMatchObject({ first_name: 'Sam' })
    expect((await sb.from('subscriptions').select('status').eq('user_id', UID).maybeSingle()).data).toBeNull()
    expect((await sb.from('charity_codes').select('expires_at').eq('claimed_by', UID).maybeSingle()).data).toBeNull()

    // the first-plan probe: head + exact count
    expect((await sb.from('plans').select('*', { count: 'exact', head: true }).eq('user_id', UID)).count).toBe(0)
    S.store.plans.push({ user_id: UID, plan_json: { meta: {} } })
    expect((await sb.from('plans').select('*', { count: 'exact', head: true }).eq('user_id', UID)).count).toBe(1)

    // the ops write, and the update the persist backstop makes
    await sb.from('ops_events').insert({ kind: 'probe', user_id: UID, detail: {} })
    expect(events()).toEqual(['probe'])
    await sb.from('plans').update({ plan_json: { meta: { enrichment: 'applied' } } }).eq('user_id', UID)
    expect((S.store.plans[0].plan_json as { meta: { enrichment: string } }).meta.enrichment).toBe('applied')

    // the limiter — explicitly allowed, because it fails open
    expect((await sb.rpc('check_rate_limit')).data).toBe(true)
  })

  it('A2 — filters by the column it was given, so a wrong user id reads as absent', async () => {
    const { createClient } = await import('@supabase/supabase-js')
    const sb = createClient('url', 'key') as unknown as { from: (t: string) => any }
    expect((await sb.from('user_settings').select('*').eq('id', 'someone-else').maybeSingle()).data).toBeNull()
  })
})

// ═══ B — auth and the input boundary ════════════════════════════════════════════
describe('B — auth and the input boundary, before anything else', () => {
  it('B1 — no user: 401, and the engine never ran', async () => {
    S.user = null
    const res = await post(body())
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ error: 'Unauthorized' })
    // Nothing downstream of auth may leave a trace. An ops row here would mean a
    // gate ran for an unauthenticated caller.
    expect(events()).toEqual([])
  })

  it('B2 — a malformed body never reaches the engine: 400 Invalid JSON', async () => {
    const res = await post(null, { raw: '{ not json' })
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'Invalid JSON' })
    expect(events()).toEqual([])
  })

  it('B3 — auth outranks the body: an unauthenticated malformed request is 401, not 400', async () => {
    S.user = null
    const res = await post(null, { raw: '{ not json' })
    expect(res.status).toBe(401)
  })
})

// ═══ C — the ORDER of the route's own gates ═════════════════════════════════════
describe('C — the gate ORDER, which is load-bearing and was unasserted', () => {
  /**
   * 🔴 THE ORDERING, STATED. `validate()` (days_available < 2) runs BEFORE
   * `canGenerateDistance`, so a 1-day marathon request on free tier is answered 422
   * "At least 2 training days per week are required." and NOT 403 "That distance needs
   * a subscription."
   *
   * ⚠️ WHY IT MATTERS RATHER THAN BEING TRIVIA. `lib/plan/engine.ts`'s header names
   * this as the reason `validate()` stayed in the route when the rest of the
   * synchronous path moved out — and a refactor that hoisted the commercial gate above
   * the input check would flip it with no test, no type error and no visible symptom:
   * the runner is refused either way. The 403 also WRITES
   * `plan_distance_gate_blocked`, so the flip would quietly contaminate the only
   * measurement of who the paywall turns away.
   */
  it('C4 — a 1-day marathon on FREE is 422 on days, never the 403 paywall', async () => {
    const res = await post(body({ race_distance_km: 42.2, days_available: 1, race_date: raceIn(30) }))
    expect(res.status).toBe(422)
    expect(await res.json()).toEqual({ error: 'At least 2 training days per week are required.' })
    // The paywall's own evidence: it must not have recorded a block.
    expect(events()).not.toContain('plan_distance_gate_blocked')
    // GENERATE-500-NO-TRACE-01 — and the refusal itself is now on the record.
    expect(eventDetail('plan_input_refused')).toEqual({ field: 'days_available', race_distance_km: 42.2 })
  })

  it('C5 — the same marathon with enough days IS the 403, with its ops row', async () => {
    const res = await post(body({ race_distance_km: 42.2, days_available: 5, race_date: raceIn(30) }))
    expect(res.status).toBe(403)
    expect(await res.json()).toMatchObject({
      error: 'That distance needs a subscription.',
      reason: 'paid_distance',
      race_distance_km: 42.2,
    })
    expect(events()).toContain('plan_distance_gate_blocked')
    expect(eventDetail('plan_distance_gate_blocked')).toMatchObject({ tier: 'free', race_distance_km: 42.2 })
  })

  it('C6 — a COMPED charity runner gets the marathon, not the 403', async () => {
    // TIER-OWNER-01's order through the real `resolveTier`: a grant resolves to `paid`
    // before the trial arm is reached, so a Make-A-Wish runner meets no gate here.
    // `distancePaywall.test.ts` composes this from pure functions; this walks the route.
    S.store.charity_codes.push({
      claimed_by: UID, expires_at: new Date(Date.now() + 80 * 86_400_000).toISOString(),
    })
    const res = await post(body({
      race_distance_km: 42.2, days_available: 5, current_weekly_km: 45,
      longest_recent_run_km: 22, race_date: raceIn(24),
    }))
    expect(res.status).toBe(200)
    expect(events()).not.toContain('plan_distance_gate_blocked')
    // Comped runners are paid, so they stream — proof the tier reached the tier branch
    // and not merely the distance gate.
    expect(res.headers.get('Content-Type')).toContain('application/x-ndjson')
  })
})

// ═══ D — a designed refusal, including the write only the route does ════════════
describe('D — a designed refusal crosses the seam and is recorded', () => {
  /**
   * `runEngine` computes the 422 body and the telemetry payload; writing the row is
   * the CALLER's (ADR-003 keeps the service-role client out of `lib/plan`). The engine
   * side is covered by `longRunReadiness.test.ts` and `levelResolution.test.ts`.
   * **Nothing asserted the route actually performs the write** — which is the half that
   * `REFUSAL-TELEMETRY-01` exists for and the half a refactor can drop silently.
   */
  it('D7 — §111 refuses, 422 carries base_volume, and the ops row lands (the =0 off-switch)', async () => {
    // Since 2026-10-25 a §111 refusal is STAGED by default; the refusal path is what the off-switch restores.
    process.env.ENABLE_BASE_BUILD_ONRAMP = '0'
    subscribe()  // paid, so the distance gate is not what answers
    const res = await post(body({
      race_distance_km: 42.2, current_weekly_km: 10, longest_recent_run_km: 6,
      days_available: 4, training_age: '<6mo', recent_quality_training: 'none',
      race_date: raceIn(26),
    }))
    expect(res.status).toBe(422)
    const json = await res.json() as Record<string, unknown>
    expect(json.reason).toBe('base_volume')
    expect(json.base).toBeDefined()

    expect(events()).toContain('plan_refused_by_design')
    const detail = eventDetail('plan_refused_by_design')!
    // Matched on the rule NAME, never the message — REFUSAL-COPY-02 recorded a tone
    // rewrite breaking four checks across three files.
    expect(detail.rule).toBe('BaseVolumeError')
    expect(detail.race_distance_km).toBe(42.2)
    // REFUSAL-TELEMETRY-LEVEL-01 — the five level fields, through the route.
    expect(Object.keys(detail)).toContain('fitness_level_assessed')
    expect(Object.keys(detail)).toContain('fitness_level_structural')
    delete process.env.ENABLE_BASE_BUILD_ONRAMP
  })
})

// ═══ I — NO-RUNNER-TURNED-AWAY-01: the checkpoint is measured HERE ════════════════
describe('I — the base-build checkpoint gates on what was RUN, measured by the server', () => {
  // A staged plan that finished last week: 3 weeks of base building, 10 → 12 km, race 21 weeks after next Monday.
  const DAY = 86_400_000
  const start = formatDate(new Date(nextMonday().getTime() - 5 * 7 * DAY))
  const RACE = {
    race_distance_km: 42.2, race_name: 'London Marathon', goal: 'finish', current_weekly_km: 10,
    longest_recent_run_km: 8, days_available: 4, training_age: '<6mo', age: 30, injury_history: [],
    recent_quality_training: 'none', hard_session_relationship: 'neutral', race_date: raceIn(21),
  }
  const stage = async () => {
    const { generateStagedRacePlan } = await import('@/lib/plan/stagedRacePlan')
    const plan = generateStagedRacePlan(RACE as never, start, 12)!
    S.store.plans = [{ user_id: UID, plan_json: plan }]
    return plan
  }
  const ran = (plan: Plan, kmPerWeek: number) => {
    S.store.strava_activities = plan.weeks.flatMap(w => [0, 2].map(d => ({
      user_id: UID, start_date: new Date(Date.parse(`${w.date}T07:00:00Z`) + d * DAY).toISOString(),
      distance_m: (kmPerWeek / 2) * 1000, sport_type: 'Run', activity_type: 'Run', apple_health_uuid: `${w.n}-${d}`,
    })))
  }
  const handover = async (plan: Plan, claimKm: number) => {
    const { handoverInput } = await import('@/lib/plan/baseBuildHandover')
    const gi = (plan.meta as unknown as { generator_input: Record<string, unknown> }).generator_input
    return post({ ...handoverInput(plan, gi as never), current_weekly_km: claimKm, checkpoint: true })
  }

  it('I1 — ran the door: the race plan builds, and the observed figure is on the record beside the planned one', async () => {
    subscribe(); const plan = await stage(); ran(plan, 13)
    const res = await handover(plan, 13)
    expect(res.status).toBe(200)
    expect(eventDetail('plan_checkpoint_evaluated')).toMatchObject({ observed_km: 13, door_km: 12, staged: true })
  })
  it('🔴 I2 — the CLIENT\'s volume is ignored: it claims 40, the runner ran 4, and the plan\'s own target is not reached', async () => {
    subscribe(); const plan = await stage(); ran(plan, 4)
    const res = await handover(plan, 40)
    expect(res.status).toBe(422)
    const json = await res.json() as { reason?: string; observed_km?: number; target_km?: number }
    expect(json.reason).toBe('checkpoint_not_reached')
    expect(json.observed_km).toBe(4)
    expect(eventDetail('plan_checkpoint_evaluated')?.observed_km).toBe(4)
  })
  it('I5 — a plain (un-staged) base build has no target, so §111 decides on the observed volume, and its refusal is staged', async () => {
    subscribe(); const plan = await stage()
    delete (plan.meta as unknown as Record<string, unknown>).staged_race
    ran(plan, 4)
    const res = await handover(plan, 40)
    // On by default since 2026-10-25: §111 refuses 4 km/week, and the engine stages that refusal (a walk-run start).
    expect(res.status).toBe(200)
    const out = (await res.json()) as { plan?: { meta?: { staged_race?: unknown } } }
    expect(out.plan?.meta?.staged_race).toBeTruthy()
  })
  it('D8 — on by default: the same §111 runner gets a staged plan for their race, and plan_staged_for_race lands', async () => {
    delete process.env.ENABLE_BASE_BUILD_ONRAMP
    subscribe()
    const res = await post(body({
      race_distance_km: 42.2, current_weekly_km: 10, longest_recent_run_km: 6,
      days_available: 4, training_age: '<6mo', recent_quality_training: 'none',
      race_date: raceIn(26),
    }))
    expect(res.status).toBe(200)
    expect(((await res.json()) as { plan?: { meta?: { staged_race?: unknown } } }).plan?.meta?.staged_race).toBeTruthy()
    expect(events()).toContain('plan_staged_for_race')
  })
  it('I6 — a client cannot switch §29 off by sending volume_observed itself (the =0 off-switch, so §111 answers)', async () => {
    process.env.ENABLE_BASE_BUILD_ONRAMP = '0'
    subscribe()
    const res = await post({ ...RACE, current_weekly_km: 15, training_age: '2-5yr', longest_recent_run_km: 6, volume_observed: true })
    const res2 = await post({ ...RACE, current_weekly_km: 15, training_age: '2-5yr', longest_recent_run_km: 6 })
    // §29's heuristic fires (2-5yr, under 25 km, long run under 10), so the engine starts this runner at 70% of 15
    // and §111 refuses. Honouring a client's volume_observed would start them at 15 and change the answer (measured: at 15 the engine builds with the flag and refuses without it; at 10 it refuses both, which is why this is not 10).
    expect(res2.status).toBe(422)
    expect(((await res2.json()) as { reason?: string }).reason).toBe('base_volume')
    expect(res.status).toBe(422)
    expect(((await res.json()) as { reason?: string }).reason).toBe('base_volume')
    delete process.env.ENABLE_BASE_BUILD_ONRAMP
  })
  it('I3 — no runs recorded is its own answer, never a pass and never a refusal on zero', async () => {
    subscribe(); const plan = await stage()
    const res = await handover(plan, 12)
    expect(res.status).toBe(422)
    expect(((await res.json()) as { reason?: string }).reason).toBe('checkpoint_no_runs')
    expect(eventDetail('plan_checkpoint_evaluated')?.observed_km).toBeNull()
  })
  it('I7 — the checkpoint is exempt from the ruler: the server replaces the volume, so an off-ruler body is measured, not refused', async () => {
    // API-WEEKLY-KM-UNBOUNDED-01. A checkpoint-built plan stores the MEASURED volume (3.1 km is a real answer), and
    // the handover re-sends it; refusing it here would turn away the runner the checkpoint exists for.
    subscribe(); const plan = await stage(); ran(plan, 13)
    const res = await handover(plan, 3.1)
    expect(res.status).toBe(200)
    expect(eventDetail('plan_checkpoint_evaluated')).toMatchObject({ observed_km: 13 })
    expect(eventDetail('plan_input_refused')).toBeUndefined()
  })
  it('I4 — no base-build plan stored: 409, and nothing is generated', async () => {
    subscribe()
    const res = await post({ ...RACE, checkpoint: true })
    expect(res.status).toBe(409)
    expect(events()).not.toContain('plan_checkpoint_evaluated')
  })
})

// ═══ L — API-WEEKLY-KM-UNBOUNDED-01: a DECLARED volume is a stop on the wizard's ruler ═══
describe('L — the route refuses a declared volume the wizard cannot send', () => {
  const fieldOf = async (res: Response) => ((await res.json()) as { field?: string }).field

  it('🔴 L1 — weekly volume off the step-5 ruler is 422 naming the field, and plan_input_refused lands', async () => {
    for (const cw of [1.2, 7, 162]) {
      S.store.ops_events = []
      const res = await post(body({ current_weekly_km: cw }))
      expect(res.status, `cw ${cw}`).toBe(422)
      const j = (await res.json()) as { field?: string; error?: string }
      expect(j.field).toBe('current_weekly_km')
      expect(j.error, 'a readable value is not "could not read"').not.toMatch(/could not read/)
      expect(eventDetail('plan_input_refused')).toEqual({ field: 'current_weekly_km', race_distance_km: 21.1 })
    }
  })
  it('L2 — longest run off its step-1 ruler is 422 naming that field', async () => {
    const res = await post(body({ longest_recent_run_km: 8.5 }))
    expect(res.status).toBe(422)
    expect(await fieldOf(res)).toBe('longest_recent_run_km')
  })
  it('L3 — every stop on the ruler, including zero, is not refused by this check', async () => {
    for (const cw of [0, 5]) {
      expect((await post(body({ current_weekly_km: cw, longest_recent_run_km: 0 }))).status, `cw ${cw}`).toBe(200)
    }
    // The top stop: refused by the engine on another ground with this pair, never by the ruler.
    const top = await post(body({ current_weekly_km: 160, longest_recent_run_km: 0 }))
    expect(top.status).toBe(422)
    expect(await fieldOf(top)).not.toBe('current_weekly_km')
  })
  it('L4 — a client cannot exempt itself by sending volume_observed: with no stored plan it is stripped, then refused', async () => {
    const res = await post(body({ current_weekly_km: 3.1, volume_observed: true }))
    expect(res.status).toBe(422)
    expect(await fieldOf(res)).toBe('current_weekly_km')
  })
  it('🔴 L5 — a FAITHFUL replay of a stored measured volume is not refused (Modify after a checkpoint)', async () => {
    subscribe()
    const input = body({ current_weekly_km: 13.4, longest_recent_run_km: 7.6, volume_observed: true })
    S.store.plans = [{ user_id: UID, plan_json: { weeks: [], meta: { generator_input: input } } }]
    expect((await post(input)).status, 'the stored measured volume builds').toBe(200)
    expect(eventDetail('plan_input_refused')).toBeUndefined()
    // the LONGEST run edited alone also drops the flag, so it is ruler-checked (code review: the server once compared
    // the weekly figure only, and an edited longest run rode the exemption)
    const resL = await post({ ...input, longest_recent_run_km: 8.5 })
    expect(resL.status).toBe(422)
    expect(await fieldOf(resL)).toBe('current_weekly_km')
    // and the same numbers, edited away from what is stored, ARE refused
    const res2 = await post({ ...input, current_weekly_km: 13.3 })
    expect(res2.status).toBe(422)
    expect(await fieldOf(res2)).toBe('current_weekly_km')
  })
})

// ═══ E — the free path, and the defect parity could not see ═════════════════════
// ═══ H — GENERATE-500-NO-TRACE-01: a failure leaves a record ═══════════════════════
describe('H — a failed or refused generation is on the record, so it cannot look like "never tried"', () => {
  it('🔴 H1 — a crash is still 500 to the runner, and now writes plan_generate_failed with its stage', async () => {
    S.crashTable = 'subscriptions'   // getUserTier's first read
    const res = await post(body())
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: 'Unexpected error' })
    S.crashTable = null
    const d = eventDetail('plan_generate_failed')
    expect(d, 'a crash left no trace again').toBeDefined()
    expect(d).toMatchObject({ stage: 'tier', error_name: 'Error', message: 'connection reset reading subscriptions', tier: null })
    // First line only: a stack or a multi-line provider error must not land in the ledger.
    expect(String(d!.message)).not.toContain('second line')
    // Attributed to the verified caller, so the funnel can be read per runner.
    expect((S.store.ops_events ?? []).find(r => r.kind === 'plan_generate_failed')?.user_id).toBe(UID)
  })

  it('H2 — a §55 refusal (an age out of range) is 422 AND writes plan_input_refused naming the field, never its value', async () => {
    // 🔴 THIS USED `age: undefined` UNTIL 2026-11-17 AND NOW RETURNS 200 FOR IT. `MAXHR-AGE-ABSENT-01`
    // (Coaching Board) made an ABSENT age valid: 16 of 56 live runners have none, and the old
    // "requirement" was satisfied by the wizard fabricating 30, so the refusal fired for nobody.
    //
    // ⚠️ THE ARM'S SUBJECT IS UNCHANGED AND IS NOT ABOUT AGE: a §55 refusal must name the FIELD
    // and never the VALUE. A present-but-impossible age still refuses, which is the §55/§50
    // distinction the amendment preserved — absent became valid, nonsense did not.
    const res = await post(body({ age: 7 }))
    expect(res.status).toBe(422)
    expect(eventDetail('plan_input_refused')).toEqual({ field: 'age', race_distance_km: 21.1 })
  })

  it('H2b — an ABSENT age now BUILDS, and that is the ruling rather than a relaxation', async () => {
    // The other half, asserted so nobody re-adds the throw: §50's own principle is that the
    // engine never refuses to generate for missing HR inputs, and age is an HR input.
    const res = await post(body({ age: undefined }))
    expect(res.status).toBe(200)
    await res.text()
    expect(events()).not.toContain('plan_input_refused')
  })

  it('H3 — a plan that builds records neither', async () => {
    const res = await post(body())
    expect(res.status).toBe(200)
    await res.text()
    expect(events()).not.toContain('plan_generate_failed')
    expect(events()).not.toContain('plan_input_refused')
  })
})

describe('E — the free path: CA-01 and GEN-FIX-02 on the plan the route RETURNS', () => {
  /**
   * 🔴 FOUNDATION-META-ALIAS-01, ASSERTED ON THE RESPONSE. The route stamped
   * `plan_intro` and `enrichment` on the foundation-FREE plan and returned the COMPOSED
   * one, relying on a shared `meta` reference that `FOUNDATION-LONG-RUNWAY-01` had
   * quietly stopped providing. For 30 days every DELAYED-START free runner lost CA-01's
   * intro — the single AI surface a free runner gets — and `meta.enrichment` was absent
   * on 76.6% of a uniform sweep, which is the declared denominator of `enrich-health`.
   *
   * ⚠️ `foundationMetaAlias.test.ts` already holds the OWNER (compose returns a fresh
   * meta) and reads the route's source for the stamp target. What it cannot do is
   * execute the route: its behavioural arm replays the route's order BY HAND. This arm
   * is the response body.
   */
  it('E8 — a free FIRST plan with a DELAYED start keeps plan_intro and enrichment: skipped', async () => {
    S.freeIntro = 'Sixteen weeks. The slow bits are the point.'
    // 50 weeks out against a ~16-week ideal: §76 delays the start rather than finishing
    // early, which is the case that produced a fresh `meta`.
    const res = await post(body({ race_date: raceIn(50) }))
    expect(res.status).toBe(200)
    expect(res.headers.get('Content-Type')).toContain('application/json')
    const { plan } = await res.json() as { plan: Plan }

    // The precondition, asserted rather than assumed: an arm that silently stopped
    // exercising the delayed-start path would still pass everything below.
    expect(
      plan.meta.plan_start! > formatDate(nextMonday()),
      `plan_start ${plan.meta.plan_start} is not delayed past next Monday — this arm no ` +
      'longer reaches the composition path FOUNDATION-META-ALIAS-01 lived in',
    ).toBe(true)

    expect(plan.meta.plan_intro, 'CA-01: the free runner\'s only AI surface').toBe(S.freeIntro)
    expect(plan.meta.enrichment, 'GEN-FIX-02: absent must mean "before this shipped"').toBe('skipped')
    expect(plan.meta.tier).toBe('free')
    // §57 — the intro is generated FROM the foundation-free plan and stamped ON the
    // composed one. Two different objects, which is the whole lesson of the defect.
    expect(S.freeIntroSaw).toHaveLength(1)
    expect(S.freeIntroSaw[0]).not.toBe(plan)
  })

  it('E9 — a free runner who already has a plan row gets no intro call at all', async () => {
    S.freeIntro = 'should never be used'
    S.store.plans.push({ user_id: UID, plan_json: { meta: { generated_at: 'old' } } })
    const res = await post(body({ race_date: raceIn(50) }))
    const { plan } = await res.json() as { plan: Plan }
    expect(S.freeIntroSaw, 'the first-plan probe found a row; the AI call must be skipped').toEqual([])
    expect(plan.meta.plan_intro).toBeUndefined()
    expect(plan.meta.enrichment).toBe('skipped')
  })

  it('E10 — a failed intro is silent (ADR-006): the plan still comes back whole', async () => {
    S.freeIntro = null
    const res = await post(body())
    expect(res.status).toBe(200)
    const { plan } = await res.json() as { plan: Plan }
    expect(plan.meta.plan_intro).toBeUndefined()
    expect(plan.meta.enrichment).toBe('skipped')
    expect(plan.weeks.length).toBeGreaterThan(0)
  })

  it('E11 — the athlete\'s name comes from the profile, not the body', async () => {
    // PROFILE-NAME-01 — resolved at the auth boundary and un-spoofable.
    const res = await post(body({ athlete_name: 'Spoofed' }))
    const { plan } = await res.json() as { plan: Plan }
    expect(plan.meta.athlete).toBe('Sam')
  })
})

// ═══ G — §118 / P-15, the third HTTP answer shape ══════════════════════════════
describe('G — accept_base_build returns JSON, not a stream', () => {
  /**
   * The route's third answer, and the only 200 that is neither the free JSON nor the
   * paid stream: a PAID runner who accepts the §118 offer gets `{ plan }` back
   * directly, with no enrichment and no foundation composition, because
   * `plan_kind: 'base_build'` is its own plan object judged by its own constitution.
   *
   * `engineOutcomeHandled.test.ts` proves the branch EXISTS and that the kind is
   * reachable; `refusalOffer.markup.test.ts` proves the engine produces it. Neither
   * can see the route answering with the wrong content type for it — which is what a
   * fall-through would do, silently, since the stream also returns 200.
   */
  it('G15 — a paid runner accepting the offer gets a base-build plan as JSON', async () => {
    subscribe()
    const res = await post(body({
      race_distance_km: 42.2, current_weekly_km: 10, longest_recent_run_km: 6,
      days_available: 4, training_age: '<6mo', recent_quality_training: 'none',
      race_date: raceIn(26),
      accept_base_build: true,
    }))
    expect(res.status).toBe(200)
    expect(
      res.headers.get('Content-Type'),
      'a base build must not fall through into the enrichment stream',
    ).toContain('application/json')
    const { plan } = await res.json() as { plan: Plan }
    expect(plan.meta.plan_kind).toBe('base_build')
    // No enrichment on this path at all — not 'skipped', not 'pending'.
    expect(S.enrichSaw).toEqual([])
    expect(S.freeIntroSaw).toEqual([])
  })
})

// ═══ F — the paid stream, read by its real consumer ═════════════════════════════
describe('F — the NDJSON stream, through readPlanStream', () => {
  it('F12 — two frames: rule_plan pending, then final_plan applied', async () => {
    subscribe()
    const res = await post(body())
    expect(res.status).toBe(200)
    expect(res.headers.get('Content-Type')).toBe('application/x-ndjson; charset=utf-8')
    expect(res.headers.get('Cache-Control')).toBe('no-cache, no-transform')

    const frames: { type: string; plan: Plan }[] = []
    for await (const m of readPlanStream(res as unknown as Response)) frames.push(m)

    expect(frames.map(f => f.type)).toEqual(['rule_plan', 'final_plan'])
    // GEN-FIX-02's fingerprint, on the frame that actually carries it — the half
    // FOUNDATION-META-ALIAS-01 cost every delayed-start runner.
    expect(frames[0].plan.meta.enrichment).toBe('pending')
    expect(frames[1].plan.meta.enrichment).toBe('applied')
    expect(frames[1].plan.meta.tier).toBe('paid')

    // §57 — `enrich()` is handed the foundation-free plan, never the composed one.
    expect(S.enrichSaw).toHaveLength(1)
    expect(S.enrichSaw[0]).not.toBe(frames[0].plan)
  })

  it('F13 — nothing is persisted when the runner never saved (shouldServerPersist)', async () => {
    subscribe()
    const res = await post(body())
    for await (const _ of readPlanStream(res as unknown as Response)) { /* drain */ }
    expect(S.store.plans).toEqual([])
    expect(events()).not.toContain('plan_enrich_server_saved')
  })

  /**
   * 🔴 ENRICH-SERVER-SAVE-01, AS THE RACE IT EXISTS FOR. The runner taps "Use this
   * plan" on the `rule_plan` frame and locks the phone; the enricher resolves ~30 s
   * later and the SERVER must write the enriched copy over the row. Observed on a real
   * trial plan: saved 5 s after generation, never written again.
   *
   * ⚠️ DETERMINISTIC, NOT TIMED. `enrich()` waits on a gate this test opens after
   * seeding the row, so the ordering is the one being asserted rather than whatever the
   * event loop happened to do.
   */
  it('F14 — a row saved mid-stream IS overwritten with the enriched plan', async () => {
    subscribe()
    const openGate = armEnrichGate()
    const res = await post(body())

    const it2 = readPlanStream(res as unknown as Response)
    const first = await it2.next()
    expect(first.value!.type).toBe('rule_plan')

    // The client's own save, exactly as `handleUsePlan` writes it.
    S.store.plans.push({ user_id: UID, plan_json: first.value!.plan })
    expect((S.store.plans[0].plan_json as Plan).meta.enrichment).toBe('pending')

    openGate()                                // the enricher returns
    const second = await it2.next()
    expect(second.value!.type).toBe('final_plan')
    await it2.next()                          // let the stream close

    const stored = S.store.plans[0].plan_json as Plan
    const failed = (S.store.ops_events ?? []).filter(r => r.kind === 'plan_enrich_server_save_failed')
    expect(failed.map(r => JSON.stringify(r.detail))).toEqual([])
    expect(stored.meta.enrichment, 'the backstop never wrote: a persistent "pending" is the defect')
      .toBe('applied')
    expect(events()).toContain('plan_enrich_server_saved')
    expect(eventDetail('plan_enrich_server_saved')).toMatchObject({ enrichment: 'applied', tier: 'paid' })
  })
})

// ═══ J — the verifier, observe-only, on every plan the route returns ═════════════
describe('J — ADR027-B0-PROD-FINDINGS: one plan_findings event per generation', () => {
  /** Waits for the route's deferred work, then returns every plan_findings row. */
  const findingsRows = async () => {
    await vi.waitFor(() => expect(S.findings.length).toBeGreaterThan(0))
    await Promise.all(S.findings)
    return (S.store.ops_events ?? []).filter(r => r.kind === 'plan_findings')
      .map(r => r.detail as Record<string, unknown>)
  }

  it('J1 — free: exactly one event, after the response, with the validator\'s counts', async () => {
    const res = await post(body())
    expect(res.status).toBe(200)
    const { plan } = await res.json() as { plan: Plan }
    const rows = await findingsRows()
    expect(rows).toHaveLength(1)
    const d = rows[0]
    expect(d.kind).toBe('race')
    expect(d.race_distance_km).toBe(21.1)
    expect(d.engine_version).toBe(plan.meta.generator_version)
    expect(typeof d.errors).toBe('number')
    expect(typeof d.warns).toBe('number')
    const codes = d.codes as string[]
    expect(Array.isArray(codes)).toBe(true)
    expect(codes.length).toBeLessThanOrEqual(40)
    expect(new Set(codes).size).toBe(codes.length)
    // The counts are the validator's, on the plan the runner received: recomputed here from the
    // response body with the input the route built (the body plus the profile's first name).
    const { planFindingsDetail } = await import('@/lib/ops/planFindings')
    const input = (plan.meta as unknown as { generator_input?: GeneratorInput }).generator_input
    expect(input, 'the plan stores the input it was built from').toBeDefined()
    expect(d).toEqual(planFindingsDetail(plan, input!))
  })

  it('J2 — paid stream: one event, on the FINAL plan, not delaying the final_plan frame', async () => {
    subscribe()
    const res = await post(body())
    const frames: { type: string }[] = []
    for await (const m of readPlanStream(res as unknown as Response)) frames.push(m)
    expect(frames.map(f => f.type)).toEqual(['rule_plan', 'final_plan'])
    const rows = await findingsRows()
    expect(rows).toHaveLength(1)
    expect(rows[0].race_distance_km).toBe(21.1)
  })

  it('J3 — a base-build plan is judged by its own kind (validateSavedPlan dispatches)', async () => {
    subscribe()
    const res = await post(body({
      race_distance_km: 42.2, current_weekly_km: 10, longest_recent_run_km: 6,
      days_available: 4, training_age: '<6mo', recent_quality_training: 'none',
      race_date: raceIn(26), accept_base_build: true,
    }))
    expect(res.status).toBe(200)
    await res.json()
    const rows = await findingsRows()
    expect(rows).toHaveLength(1)
    expect(rows[0].kind).toBe('base_build')
  })

  it('J4 — a refusal returns no plan and records no findings', async () => {
    const res = await post(body({ race_distance_km: 42.2, days_available: 1, race_date: raceIn(30) }))
    expect(res.status).toBe(422)
    await new Promise(r => setTimeout(r, 20))
    expect(S.findings).toHaveLength(0)
    expect(events()).not.toContain('plan_findings')
  })
})

describe('K — ADR027-B2B-PROFILE part 1: the runner\'s stored facts reach the engine, and change no plan', () => {
  const stamp = (p: unknown) => JSON.stringify(p, (k, v) => (k === 'generated_at' ? undefined : v))
  const planOf = async (res: Response) => {
    const text = await res.text()
    const first = text.trim().split('\n')[0]
    const parsed = JSON.parse(first) as { plan?: unknown }
    return parsed.plan
  }

  it('🔴 K1 — a normal build reads the facts on the server, including the runner\'s timezone', async () => {
    S.store.user_settings[0].timezone = 'Europe/London'
    S.store.strava_activities = [{ user_id: UID, start_date: new Date(Date.now() - 2 * 86_400_000).toISOString(),
      distance_m: 8000, reported_distance_m: null, moving_time_s: 2700, max_hr: 170, activity_type: 'Run', sport_type: 'Run' }]
    const res = await post(body())
    expect(res.status).toBe(200)
    await res.text()
    expect(events(), 'the facts read failed and fell back').not.toContain('runner_facts_unavailable')
    const facts = S.engineReqs.at(-1)?.facts as { settings?: { timezone?: string }; observed?: { run_log?: { run_count?: number } } } | undefined
    expect(facts?.settings?.timezone).toBe('Europe/London')
    expect(facts?.observed?.run_log?.run_count, 'the run log reached the engine').toBe(1)
    expect((S.engineReqs.at(-1) as { clock?: Date }).clock, 'one clock: the engine gets the read instant').toBeInstanceOf(Date)
  })

  it('🔴 K2 — a failed facts read is recorded and the runner STILL gets a plan', async () => {
    S.crashTable = 'health_daily_samples'   // read by fetchRunnerFacts only
    const res = await post(body())
    expect(res.status).toBe(200)
    expect(await planOf(res)).toBeTruthy()
    expect(events()).toContain('runner_facts_unavailable')
    expect(S.engineReqs.at(-1)?.facts, 'no facts means the request alone').toBeUndefined()
  })

  it('🔴 K4 — a facts read that STALLS times out, is recorded, and the runner still gets a plan', async () => {
    const { RUNNER_FACTS_TIMEOUT_MS } = await import('@/lib/supabase/fetchRunnerFacts')
    S.stallTables = ['health_daily_samples']
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const pending = post(body())
      await vi.advanceTimersByTimeAsync(RUNNER_FACTS_TIMEOUT_MS + 10)
      const res = await pending
      expect(res.status).toBe(200)
      expect(await planOf(res)).toBeTruthy()
      await vi.runAllTimersAsync()   // drain the deferred findings work before restoring real timers
    } finally { vi.useRealTimers() }
    expect(S.engineReqs.at(-1)?.facts, 'a timed-out read hands the engine no facts').toBeUndefined()
    expect(events()).toContain('runner_facts_unavailable')
    expect(String(eventDetail('runner_facts_unavailable')?.message)).toMatch(/timed out/)
  })

  it('🔴 K5 — the DATABASE stalls, so the ops log stalls too: the runner still gets a plan', async () => {
    const { RUNNER_FACTS_TIMEOUT_MS } = await import('@/lib/supabase/fetchRunnerFacts')
    S.stallTables = ['health_daily_samples', 'ops_events']
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const pending = post(body())
    await vi.advanceTimersByTimeAsync(RUNNER_FACTS_TIMEOUT_MS + 10)
    const res = await pending
    expect(res.status, 'the runner waited on a log write about unused data').toBe(200)
    S.findings = []   // the deferred findings write hangs on the stalled ops table by design here
  })

  it('🔴 K3 — the plan is identical with and without the facts (carried, not prescribed from: STARTVOL-OBSERVED-01)', async () => {
    // UTC+14 at 20:00 UTC: the runner's date is a day AHEAD of the server's, asserted rather than assumed.
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-21T20:00:00Z'))
    S.store.user_settings[0].timezone = 'Pacific/Kiritimati'
    const { resolveAsOf } = await import('@/lib/engine/profile/asOf')
    expect(resolveAsOf(new Date(), 'Pacific/Kiritimati').as_of).not.toBe(new Date().toISOString().slice(0, 10))
    S.store.user_settings[0].resting_hr = 44
    S.store.user_settings[0].max_hr = 201
    S.store.strava_activities = Array.from({ length: 6 }, (_, i) => ({ user_id: UID,
      start_date: new Date(Date.now() - (i + 1) * 86_400_000).toISOString(), distance_m: 15000, reported_distance_m: null,
      moving_time_s: 4800, max_hr: 190, activity_type: 'Run', sport_type: 'Run' }))
    const withFacts = await planOf(await post(body()))
    expect(events()).not.toContain('runner_facts_unavailable')
    S.crashTable = 'health_daily_samples'
    const without = await planOf(await post(body()))
    expect(events()).toContain('runner_facts_unavailable')
    vi.useRealTimers()
    expect(stamp(withFacts)).toBe(stamp(without))
  })
})
