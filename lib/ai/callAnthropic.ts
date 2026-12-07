import { recordOpsEvent } from '@/lib/ops/recordOpsEvent'
import { callTimeoutMsFor, AI_LIMITS } from './limits'
import { usageCostUsd, ZERO_USAGE, type AiUsage } from './pricing'
import type { AiSurface } from './surfaces'
import { MODEL_REQUEST_EXTRAS } from './models'

/**
 * OPS-AI-OWNER-01 — the single owner of every call to Anthropic.
 *
 * SERVER-ONLY (it reaches `recordOpsEvent`, which holds the service-role key).
 *
 * WHY THIS EXISTS. There were FOURTEEN independent copies of this fetch, one
 * per surface, agreeing only by accident: same URL, same api-version header,
 * same `content?.[0]?.text` extraction, same `if (res.ok)` / silent-catch
 * shape, written out by hand every time. That is a D-08 duplicate-ownership
 * violation, and it is also the direct cause of BOTH open ops items:
 *
 *   - `OPS-AI-SPEND-01`  — not one of the fourteen read `response.usage`, so
 *     there was no token accounting anywhere and the cost estimate in the
 *     charity brief was derived from prompt-file sizes and `max_tokens`
 *     literals rather than measured.
 *   - `OPS-AI-FAILURE-ALERT-01` — every site degrades silently by design
 *     (ADR-006: the deterministic engine always succeeds, AI is enrichment),
 *     which is correct BEHAVIOUR and must not change, but nothing recorded
 *     that it was happening. The coaching layer could be degraded for days
 *     with no runner reporting it and no dashboard showing it.
 *
 * Both were filed as "smallest useful version: instrument the two or three
 * highest-traffic routes". With one owner there is no such trade: all fourteen
 * are instrumented at once, and the fifteenth is instrumented on the day it is
 * written. `noRawAnthropicCalls.test.ts` is what keeps that true.
 *
 * ⚠️ IT CHANGES NO BEHAVIOUR. Same URL, same headers, same body, same silent
 * fallback. The failure vocabulary is `enrich.ts`'s existing one
 * (`api_error` / `fetch_failed`) rather than a second set of names.
 */

// OPS-FN-DURATION-01 (2026-11-08) — `timeout` is its own reason, not a `fetch_failed`.
// An `AbortSignal.timeout` rejection IS a fetch rejection, so folding it into `fetch_failed`
// would have worked and told us nothing: "Anthropic refused us" and "we gave up waiting" need
// different fixes, and `aiSpend` already groups failures BY REASON, so a shared name would
// have hidden the new one inside a count that already exists.
// AI-MODEL-RETIRED-01 — `refusal`: a 200 whose `stop_reason` is `refusal` carries no answer. Read as
// a success it returned empty text, which every caller treats as the model's reply.
export type AiFailureReason = 'api_error' | 'fetch_failed' | 'timeout' | 'refusal'

export type AnthropicResult =
  | { ok: true; text: string; data: any; usage: AiUsage }
  | { ok: false; reason: AiFailureReason; status: number | null; detail: string }

export interface AnthropicCall {
  /** Which surface is calling. Shares one vocabulary with `AI_ROUTE_LIMITS`. */
  surface: AiSurface
  model: string
  maxTokens: number
  messages: Array<{ role: string; content: unknown }>
  /** A plain string, or Anthropic's content-block array (used for cache_control). */
  system?: unknown
  /** e.g. 'prompt-caching-2024-07-31'. Sent as the `anthropic-beta` header. */
  beta?: string
  /** Defaults to `process.env.ANTHROPIC_API_KEY`. */
  apiKey?: string
  /** Recorded on the ops event so spend can be attributed. Never a name. */
  userId?: string | null
  /** MAINT-ENRICH-EMDASH-01: `text` comes back with every em dash repaired (the founder's rule: no em
   *  dash in a sentence the runner reads). Set only by a caller that repairs the PARSED output itself
   *  because some of its fields are exempt (`label`, `detail`); the plan enricher is the one. */
  keepEmDashes?: boolean
}

/** The model's text with every em dash repaired, touching nothing but the dash and the comma it becomes.
 *  `withoutEmDashes` (the prose owner) trims, collapses whitespace and drops a trailing comma, which is right for one
 *  sentence and wrong for a model answer: it would join a weekly report's lines and strip pretty-printed JSON's commas.
 *  Each dash (with the spaces around it) becomes a marker first, so the tidy-up can only ever touch commas this
 *  inserted, never one the model wrote (code review, 2026-12-07). The marker becomes `, ` (the prose owner's choice
 *  of mark, for its reason) except: after other punctuation, doubled, or at the edge of a line or of a JSON string
 *  value, where it goes. Text with no em dash comes back unchanged. En dashes stay. */
export function modelTextWithoutEmDashes(text: string): string {
  if (!text.includes(EM_DASH)) return text
  return text
    .replace(/[ \t]*—+[ \t]*/g, MARK)
    .replace(/\u0000(?:\u0000)+/g, MARK)
    .replace(/(^|\n)\u0000/g, '$1')
    .replace(/((?:^|[:[{,(\s])")\u0000/g, '$1')
    .replace(/\u0000(?=\n|$|"\s*(?:[,}\]\n]|$))/g, '')
    .replace(/([.,;:!?])\u0000/g, '$1 ')
    .replace(/\u0000/g, ', ')
}
const EM_DASH = '—'
const MARK = '\u0000'

const ANTHROPIC_API_URL = 'https://api.anthropic.com/v1/messages'

/**
 * `recordOpsEvent` documents itself as never-throwing, and it is careful. But
 * awaiting it unguarded would make that promise load-bearing for every AI call
 * in the product: one unhandled rejection inside telemetry would take down the
 * coaching surface it exists to watch. A monitor must not be able to break the
 * thing it monitors, so the guarantee is enforced here rather than assumed.
 */
async function record(kind: 'ai_call' | 'ai_call_failed', detail: Record<string, unknown>, userId: string | null) {
  try {
    await recordOpsEvent(kind, detail, userId)
  } catch (e) {
    console.error('[ai] ops telemetry failed', kind, e)
  }
}

/** Anthropic's usage block is snake_case and its cache fields are optional. */
function readUsage(raw: unknown): AiUsage {
  const u = (raw ?? {}) as Record<string, unknown>
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
  return {
    inputTokens:         n(u.input_tokens),
    outputTokens:        n(u.output_tokens),
    cacheCreationTokens: n(u.cache_creation_input_tokens),
    cacheReadTokens:     n(u.cache_read_input_tokens),
  }
}

export async function callAnthropic(call: AnthropicCall): Promise<AnthropicResult> {
  const { surface, model, maxTokens, messages, system, beta, userId = null } = call
  const apiKey = call.apiKey ?? process.env.ANTHROPIC_API_KEY!

  const headers: Record<string, string> = {
    'Content-Type':      'application/json',
    'x-api-key':         apiKey,
    'anthropic-version': '2023-06-01',
  }
  const extras = MODEL_REQUEST_EXTRAS[model]
  const betas = [...(beta ? [beta] : []), ...(extras?.betas ?? [])]
  if (betas.length > 0) headers['anthropic-beta'] = betas.join(',')

  const body: Record<string, unknown> = { model, max_tokens: maxTokens, messages, ...(extras?.body ?? {}) }
  if (system !== undefined) body.system = system

  let res: Response
  const startedAt = Date.now()
  try {
    // 🔴 OPS-FN-DURATION-01 (2026-11-08) — THERE WAS NO TIMEOUT HERE AT ALL, and the
    // consequence was not a slow request: it was an INVISIBLE one. A hung connection ran until
    // the platform killed the function, and **a function the platform kills cannot log its own
    // death** — `ai_call_failed` had 0 rows, ever, which read as "nothing has ever failed".
    //
    // `CALL_TIMEOUT_MS` is derived from `ROUTE_MAX_DURATION_SECONDS`, not from throughput, so
    // it fires BEFORE the platform and the failure lands in the ledger. The arithmetic is
    // gated: `aiRouteMaxDuration.test.ts` fails if the timeout ever reaches the route ceiling,
    // because a timeout at or above it is not a timeout.
    res = await fetch(ANTHROPIC_API_URL, {
      method: 'POST', headers, body: JSON.stringify(body),
      // AI-TIMEOUT-PER-SURFACE-01 — sized from THIS call's token ceiling, not from the surface.
      // Measured: duration tracks generation size, and the ceilings already separate (80-300
      // for every short surface, 2048-14000 for the three large ones). A hung
      // `daily-coach-note` now holds a function for 60 s rather than 240.
      signal: AbortSignal.timeout(callTimeoutMsFor(maxTokens)),
    })
  } catch (e) {
    const detail = e instanceof Error ? e.message : String(e)
    // `AbortSignal.timeout` rejects with a DOMException named `TimeoutError`. Matched on the
    // NAME, never the message: the message is runtime wording and differs between Node
    // versions and undici releases, which is this repo's `never match a refusal by its
    // MESSAGE` lesson.
    const timedOut = e instanceof Error && e.name === 'TimeoutError'
    const reason: AiFailureReason = timedOut ? 'timeout' : 'fetch_failed'
    const ms = Date.now() - startedAt
    console.error(`[ai:${surface}] ${timedOut ? `timed out after ${ms}ms` : 'fetch failed'}`, detail)
    await record('ai_call_failed', { surface, model, reason, ms, detail: detail.slice(0, 200) }, userId)
    return { ok: false, reason, status: null, detail }
  }

  if (!res.ok) {
    const detail = await res.text().catch(() => '')
    console.error(`[ai:${surface}] Anthropic error`, res.status, detail)
    await record(
      'ai_call_failed',
      { surface, model, reason: 'api_error', status: res.status, detail: detail.slice(0, 200) },
      userId,
    )
    return { ok: false, reason: 'api_error', status: res.status, detail }
  }

  let data: any
  try {
    data = await res.json()
  } catch (e) {
    // 🔴 A TIMEOUT DURING THE BODY READ IS STILL A TIMEOUT — code review, 2026-11-08.
    // `AbortSignal.timeout` covers the whole fetch including the body stream, so a slow or
    // stalled response aborts HERE, after a 200 header. This block recorded that as
    // `reason: 'api_error', status: 200` — **the exact misattribution the new reason was added
    // to prevent**, and the worst possible label: a 200 that failed reads as the model's fault.
    // One predicate, matched on the DOMException NAME, in both places.
    if (e instanceof Error && e.name === 'TimeoutError') {
      const ms = Date.now() - startedAt
      const detail = e.message
      console.error(`[ai:${surface}] timed out reading the response after ${ms}ms`, detail)
      await record('ai_call_failed', { surface, model, reason: 'timeout', ms, detail: detail.slice(0, 200) }, userId)
      return { ok: false, reason: 'timeout', status: res.status, detail }
    }
    // A 2xx whose body is not JSON. Rare, but it used to read as an empty
    // string at every call site and vanish into the silent fallback.
    const detail = e instanceof Error ? e.message : String(e)
    console.error(`[ai:${surface}] response was not JSON`, detail)
    await record('ai_call_failed', { surface, model, reason: 'api_error', status: res.status, detail: detail.slice(0, 200) }, userId)
    return { ok: false, reason: 'api_error', status: res.status, detail }
  }

  const usage = readUsage(data?.usage)
  const costUsd = usageCostUsd(model, usage)
  const costField = costUsd === null ? null : Number(costUsd.toFixed(6))

  // AI-MODEL-RETIRED-01 — a refusal is ONE `ai_call_failed` row that carries its tokens and cost (a
  // decline can be billed). Writing an `ai_call` as well counted it as a call and a failure, which
  // halved the failure rate `aiSpend` reports (code review, 2026-12-07).
  if (data?.stop_reason === 'refusal') {
    const detail = String(data?.stop_details?.category ?? 'unknown')
    console.error(`[ai:${surface}] model declined`, detail)
    await record(
      'ai_call_failed',
      { surface, model, reason: 'refusal', status: res.status, detail, ...usage, cost_usd: costField },
      userId,
    )
    return { ok: false, reason: 'refusal', status: res.status, detail }
  }

  await record(
    'ai_call',
    {
      surface,
      model,
      ms: Date.now() - startedAt,
      ...usage,
      // `null` when the model has no price entry — never 0. See pricing.ts.
      cost_usd: costField,
      // AI-MODEL-RETIRED-01 — set only when a server-side fallback answered on another model.
      ...(typeof data?.model === 'string' && data.model !== model ? { served_model: data.model } : {}),
    },
    userId,
  )

  // AI-MODEL-RETIRED-01 — read TEXT blocks by type. A model that thinks returns `thinking` blocks
  // first, and the old `content[0].text` read one of those as an empty answer.
  const raw: string = Array.isArray(data?.content)
    ? data.content
        .filter((b: any) => typeof b?.text === 'string' && (b.type === undefined || b.type === 'text'))
        .map((b: any) => b.text)
        .join('')
    : ''
  return { ok: true, text: call.keepEmDashes ? raw : modelTextWithoutEmDashes(raw), data, usage: usage ?? ZERO_USAGE }
}
