/**
 * HK-BG-AUTH-401-01 — health syncs skipped because the device had no usable session.
 *
 * `CapacitorBoot` mounts in the root layout, so the HealthKit sync and its observers run on the sign-in screen and
 * on a phone whose session has gone. With no session every upload is refused (401), and a device with no sync
 * watermark looks back 30 days, so one wake sent ~25 refused uploads. The sync now skips instead. A skip cannot be
 * reported (the report needs a sign-in too), so it is counted here and carried on the next signed-in sweep report.
 *
 * The ledger belongs to ONE runner: the last one a sync saw signed in. A fresh install, or a phone after an explicit
 * sign-out (which clears it), counts nothing, so a skip means "this runner's session disappeared without them
 * signing out". Two kinds, because they have different fixes: no stored session at all, and a stored session whose
 * refresh failed (an expired access token on a weak background wake).
 *
 * Pure over an injected store, so it is testable in the node test environment.
 */
export const SYNC_SKIP_LEDGER_KEY = 'zonna_sync_skip_ledger'

/** `refused`: a sweep that HAD a session and was stopped by a 401 mid-way (the sweep's own report is refused too). */
export type SkipKind = 'no_session' | 'refresh_failed' | 'refused'

export interface SkipCounts { no_session: number; refresh_failed: number; refused: number }
interface Ledger extends SkipCounts { user: string }

export interface CountStore {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

const ZERO: SkipCounts = { no_session: 0, refresh_failed: 0, refused: 0 }
const nat = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0)

function read(store: CountStore | null): Ledger | null {
  try {
    const raw = store?.getItem(SYNC_SKIP_LEDGER_KEY)
    if (!raw) return null
    const v = JSON.parse(raw) as Partial<Ledger>
    if (typeof v?.user !== 'string' || !v.user) return null
    return { user: v.user, no_session: nat(v.no_session), refresh_failed: nat(v.refresh_failed), refused: nat(v.refused) }
  } catch { return null }
}
function write(store: CountStore | null, l: Ledger): void {
  try { store?.setItem(SYNC_SKIP_LEDGER_KEY, JSON.stringify(l)) } catch { /* best effort */ }
}

/** A sync saw `userId` signed in. A different runner starts a fresh ledger: counts never cross accounts. */
export function rememberSignedIn(store: CountStore | null, userId: string): void {
  const l = read(store)
  if (l?.user !== userId) write(store, { user: userId, ...ZERO })
}

/** Counted only for a runner this device last saw signed in. */
export function noteSkipped(store: CountStore | null, kind: SkipKind): void {
  const l = read(store)
  if (!l) return
  l[kind] += 1
  write(store, l)
}

/**
 * Takes this runner's counts OUT of the ledger synchronously, so two sweeps reporting at once cannot both send them.
 * A failed report hands them back with `restoreSkipped`.
 */
export function takeSkipped(store: CountStore | null, userId: string): SkipCounts {
  const l = read(store)
  if (!l || l.user !== userId) return { ...ZERO }
  const taken = { no_session: l.no_session, refresh_failed: l.refresh_failed, refused: l.refused }
  if (taken.no_session || taken.refresh_failed || taken.refused) write(store, { user: l.user, ...ZERO })
  return taken
}

export function restoreSkipped(store: CountStore | null, userId: string, counts: SkipCounts): void {
  const l = read(store)
  if (!l || l.user !== userId) return
  write(store, { user: l.user, no_session: l.no_session + counts.no_session, refresh_failed: l.refresh_failed + counts.refresh_failed, refused: l.refused + counts.refused })
}

/** An explicit sign-out: whatever the phone does next is not this runner losing a session. */
export function clearSkipLedger(store: CountStore | null): void {
  try { store?.removeItem(SYNC_SKIP_LEDGER_KEY) } catch { /* best effort */ }
}

/** A sweep stops posting at the first 401: the rest would be refused for the same reason. */
export function isAuthRefusal(outcome: { ok: boolean; status: number | null }): boolean {
  return !outcome.ok && outcome.status === 401
}
