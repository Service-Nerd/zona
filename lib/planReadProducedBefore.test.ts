// SAVEPLAN-PARTIAL-THROW-01 — the weekly-note cache regenerates a note produced before the plan's current version,
// so a notes clear that failed after a save cannot leave a stale note on screen.
import { describe, it, expect } from 'vitest'
import { producedBeforeVersion } from './planRead'

describe('producedBeforeVersion', () => {
  it('a note older than the plan is stale; one written after it is not', () => {
    expect(producedBeforeVersion('2026-12-18T07:00:00.000Z', '2026-12-18T07:00:01.000Z')).toBe(true)
    expect(producedBeforeVersion('2026-12-18T07:00:02.000Z', '2026-12-18T07:00:01.000Z')).toBe(false)
    expect(producedBeforeVersion('2026-12-18T07:00:01.000Z', '2026-12-18T07:00:01.000Z'), 'same instant is fresh').toBe(false)
  })
  it('🔴 compares instants, not text: Postgres trims fractional zeros', () => {
    // As TEXT, '…:00.12+00:00' < '…:00.120Z' is decided by '+' vs '0', not by time. They are the same instant.
    expect(producedBeforeVersion('2026-12-18T07:00:00.12+00:00', '2026-12-18T07:00:00.120Z')).toBe(false)
    // As text '…:00+00:00' sorts AFTER '…:00.5Z'? No: '+' < '.', so text says older. As time it is older too; keep it.
    expect(producedBeforeVersion('2026-12-18T07:00:00+00:00', '2026-12-18T07:00:00.5Z')).toBe(true)
    // A later instant written with fewer digits must not read as older.
    expect(producedBeforeVersion('2026-12-18T07:00:00.9+00:00', '2026-12-18T07:00:00.10Z')).toBe(false)
  })
  it('unknown on either side keeps the cache', () => {
    expect(producedBeforeVersion(null, '2026-12-18T07:00:00Z')).toBe(false)
    expect(producedBeforeVersion('2026-12-18T07:00:00Z', null)).toBe(false)
    expect(producedBeforeVersion('not a date', '2026-12-18T07:00:00Z')).toBe(false)
  })
})
