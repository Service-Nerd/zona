import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { rememberSignedIn, noteSkipped, takeSkipped, restoreSkipped, clearSkipLedger, isAuthRefusal, SYNC_SKIP_LEDGER_KEY, type CountStore } from './syncSkipLedger'

function mem(): CountStore & { map: Map<string, string> } {
  const map = new Map<string, string>()
  return { map, getItem: k => map.get(k) ?? null, setItem: (k, v) => { map.set(k, v) }, removeItem: k => { map.delete(k) } }
}

describe('HK-BG-AUTH-401-01 — the skip ledger', () => {
  it('counts nothing on a device that has never seen anyone signed in (fresh install, sign-in screen)', () => {
    const s = mem(); noteSkipped(s, 'no_session'); noteSkipped(s, 'refresh_failed')
    expect(s.map.size).toBe(0)
  })
  it('counts both kinds for the runner last seen signed in, and takes them out once', () => {
    const s = mem(); rememberSignedIn(s, 'u1')
    noteSkipped(s, 'no_session'); noteSkipped(s, 'no_session'); noteSkipped(s, 'refresh_failed'); noteSkipped(s, 'refused')
    expect(takeSkipped(s, 'u1')).toEqual({ no_session: 2, refresh_failed: 1, refused: 1 })
    // A second sweep reporting at the same moment gets nothing: the counts left the ledger synchronously.
    expect(takeSkipped(s, 'u1')).toEqual({ no_session: 0, refresh_failed: 0, refused: 0 })
  })
  it('a refused report hands the counts back', () => {
    const s = mem(); rememberSignedIn(s, 'u1'); noteSkipped(s, 'no_session')
    const t = takeSkipped(s, 'u1'); noteSkipped(s, 'no_session')
    restoreSkipped(s, 'u1', t)
    expect(takeSkipped(s, 'u1')).toEqual({ no_session: 2, refresh_failed: 0, refused: 0 })
  })
  it('counts never cross accounts', () => {
    const s = mem(); rememberSignedIn(s, 'u1'); noteSkipped(s, 'no_session')
    expect(takeSkipped(s, 'u2')).toEqual({ no_session: 0, refresh_failed: 0, refused: 0 })
    rememberSignedIn(s, 'u2')
    expect(takeSkipped(s, 'u2')).toEqual({ no_session: 0, refresh_failed: 0, refused: 0 })
    expect(takeSkipped(s, 'u1')).toEqual({ no_session: 0, refresh_failed: 0, refused: 0 })
  })
  it('an explicit sign-out clears it, so the signed-out phone counts nothing', () => {
    const s = mem(); rememberSignedIn(s, 'u1'); clearSkipLedger(s); noteSkipped(s, 'no_session')
    expect(s.map.has(SYNC_SKIP_LEDGER_KEY)).toBe(false)
  })
  it('garbage in storage reads as no ledger, and a throwing store never throws out', () => {
    const s = mem(); s.map.set(SYNC_SKIP_LEDGER_KEY, '{nope'); noteSkipped(s, 'no_session')
    expect(s.map.get(SYNC_SKIP_LEDGER_KEY)).toBe('{nope')
    const bad: CountStore = { getItem: () => { throw new Error('x') }, setItem: () => { throw new Error('x') }, removeItem: () => { throw new Error('x') } }
    expect(() => { rememberSignedIn(bad, 'u'); noteSkipped(bad, 'no_session'); restoreSkipped(bad, 'u', { no_session: 1, refresh_failed: 0, refused: 0 }); clearSkipLedger(bad) }).not.toThrow()
    expect(takeSkipped(bad, 'u')).toEqual({ no_session: 0, refresh_failed: 0, refused: 0 })
  })
  it('only a 401 is an auth refusal', () => {
    expect(isAuthRefusal({ ok: false, status: 401 })).toBe(true)
    for (const status of [400, 403, 500, null]) expect(isAuthRefusal({ ok: false, status })).toBe(false)
    expect(isAuthRefusal({ ok: true, status: 401 })).toBe(false)
  })
})

// The sync's behaviour is held in healthSyncReport.test.ts; these hold the route and sign-out halves.
describe('HK-BG-AUTH-401-01 — the other halves', () => {
  it('the route records both counts', () => {
    const route = readFileSync(join(__dirname, '../../app/api/ops/health-sync-report/route.ts'), 'utf8')
    expect(route).toContain('skipped_no_session: count(body.skippedNoSession)')
    expect(route).toContain('skipped_refresh_failed: count(body.skippedRefreshFailed)')
    expect(route).toContain('skipped_refused: count(body.skippedRefused)')
  })
  it('sign-out clears the ledger before the revoke and again once it has settled', () => {
    const src = readFileSync(join(__dirname, '../auth/signOut.ts'), 'utf8')
    const start = src.indexOf('export async function signOutAndReturnToLogin')
    const fn = src.slice(start, src.indexOf('\n}\n', start))
    const revoke = fn.indexOf('auth.signOut()')
    expect(fn.indexOf('clearLedger()')).toBeGreaterThan(-1)
    expect(fn.indexOf('clearLedger()')).toBeLessThan(revoke)
    expect(fn.slice(fn.indexOf('} finally {'))).toContain('clearLedger()')
    expect(src).toMatch(/function clearLedger\(\)[^{]*\{[^}]*clearSkipLedger\(/)
  })
})
