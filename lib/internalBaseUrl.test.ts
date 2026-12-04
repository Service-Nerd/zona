import { describe, it, expect, afterEach } from 'vitest'
import { getInternalBaseUrl } from './internalBaseUrl'

// STRAVA-WEBHOOK-ANALYSE-01 — getInternalBaseUrl is the server→server base for
// the Strava-webhook and HealthKit-ingest calls to /api/analyse-run. GTM-SITE-01
// removed NEXT_PUBLIC_APP_URL and made `https://www.zonna.run` the committed
// default everywhere; this helper was missed and fell back to the per-deployment
// VERCEL_URL / localhost, silently degrading no-app run-analysis. These pin the
// committed default so it cannot regress again.

const KEYS = ['NEXT_PUBLIC_APP_URL', 'VERCEL', 'VERCEL_URL'] as const
const saved: Record<string, string | undefined> = {}
for (const k of KEYS) saved[k] = process.env[k]

afterEach(() => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k]
    else process.env[k] = saved[k]
  }
})

function clear() { for (const k of KEYS) delete process.env[k] }

describe('getInternalBaseUrl', () => {
  it('prefers an explicit NEXT_PUBLIC_APP_URL when set', () => {
    clear()
    process.env.NEXT_PUBLIC_APP_URL = 'https://staging.example.com'
    expect(getInternalBaseUrl()).toBe('https://staging.example.com')
  })

  it('defaults to the committed www canonical on Vercel, NOT the per-deployment URL', () => {
    // The regression: before the fix this returned `https://${VERCEL_URL}` — the
    // deployment-protected per-deployment host — which broke the internal
    // analyse-run call after NEXT_PUBLIC_APP_URL was removed.
    clear()
    process.env.VERCEL = '1'
    process.env.VERCEL_URL = 'zona-abc123.vercel.app'
    expect(getInternalBaseUrl()).toBe('https://www.zonna.run')
  })

  it('falls back to localhost only in local dev (no Vercel env)', () => {
    clear()
    expect(getInternalBaseUrl()).toBe('http://localhost:3000')
  })
  // ── ADR027-B7-BASEURL-OUT: the two holes composing `siteMeta` closes ──────────────
  //
  // Both were latent rather than live, because `NEXT_PUBLIC_APP_URL` is deliberately
  // unset (GTM-SITE-01) so the old bare `??` fired correctly in production. They are
  // pinned because CLAUDE.md contemplates re-adding the variable in as many words, and
  // on that day the twelve metadata surfaces would have been right and this one wrong.

  it('🔴 treats an EMPTY site URL as absent — `??` cannot see one, and `new URL(\'\')` throws', () => {
    clear()
    process.env.VERCEL = '1'
    process.env.NEXT_PUBLIC_APP_URL = ''
    // The old body returned '' here, so the hop fetched a relative URL server-side.
    expect(getInternalBaseUrl()).toBe('https://www.zonna.run')
  })

  it('🔴 strips a trailing slash, so the hop cannot build a double-slashed path', () => {
    clear()
    process.env.NEXT_PUBLIC_APP_URL = 'https://staging.example.com/'
    expect(getInternalBaseUrl()).toBe('https://staging.example.com')
    expect(`${getInternalBaseUrl()}/api/analyse-run`).toBe('https://staging.example.com/api/analyse-run')
  })

  it('🥇 trims, which only the SITE-META-01 owner does — so this composes it rather than copying it', () => {
    // A behavioural proof of composition, not a source grep: a source assertion passes
    // on a comment, and this file's docblock quotes the old body verbatim.
    clear()
    process.env.NEXT_PUBLIC_APP_URL = '  https://staging.example.com  '
    expect(getInternalBaseUrl()).toBe('https://staging.example.com')
  })
})
