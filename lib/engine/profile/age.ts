// The runner's age: ONE owner (`lib/engine/contracts/profile.ts`: "`user_settings.birth_year` (age at `as_of`'s year),
// else `date_of_birth`, else the posted `age`"). Its own module, with no engine imports beyond the validity bounds,
// because `lib/strava.ts` reaches the browser and the profile builder would carry the planner with it
// (AGE-DERIVATION-SECOND-COPY-01, 2026-12-06: `lib/strava.ts` held a private copy of this precedence with no bounds).
import type { SettingsFacts } from '@/lib/engine/contracts/facts'
import type { Fact, IsoDate } from '@/lib/engine/contracts/profile'
import { VALIDITY, within } from './validity'

const parseDateLocal = (iso: string) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d) }

export function ageFact(s: Pick<SettingsFacts, 'birth_year' | 'date_of_birth'> | null, statedAge: unknown, asOf: IsoDate, nulled: string[]): Fact<number> | null {
  const asOfYear = Number(asOf.slice(0, 4))
  if (s?.birth_year !== null && s?.birth_year !== undefined) {
    const a = within(asOfYear - Number(s.birth_year), VALIDITY.age)
    if (a !== null) return { value: a, source: 'confirmed' }
    nulled.push('settings.birth_year')
  }
  if (s?.date_of_birth) {
    const dob = parseDateLocal(String(s.date_of_birth).slice(0, 10))
    const at = parseDateLocal(asOf)
    if (Number.isFinite(dob.getTime())) {
      const had = at.getMonth() > dob.getMonth() || (at.getMonth() === dob.getMonth() && at.getDate() >= dob.getDate())
      const a = within(at.getFullYear() - dob.getFullYear() - (had ? 0 : 1), VALIDITY.age)
      if (a !== null) return { value: a, source: 'confirmed' }
    }
    nulled.push('settings.date_of_birth')
  }
  return boundedStated(statedAge, VALIDITY.age, 'input.age', nulled)
}

/**
 * The runner's age as of `asOf`, from the one owner (`ageFact`): `birth_year`, else `date_of_birth`, else the stated
 * age, each bounded by `VALIDITY.age`. `null` when none is usable. For callers that hold settings rather than a whole
 * profile: Strava's zone split and the strength bridge (AGE-DERIVATION-SECOND-COPY-01).
 */
export function runnerAge(
  settings: { birth_year?: number | null; date_of_birth?: string | null } | null | undefined,
  statedAge: unknown, asOf: IsoDate,
): number | null {
  const s = settings ? { birth_year: settings.birth_year ?? null, date_of_birth: (settings.date_of_birth ?? null) as IsoDate | null } : null
  return ageFact(s, statedAge, asOf, [])?.value ?? null
}

/** A stated value, bounded: out of range is not a value (it is named in `nulled`). Shared with the profile builder. */
export function boundedStated(v: unknown, b: { min: number; max: number }, name: string, nulled: string[]): Fact<number> | null {
  if (v === undefined || v === null) return null
  const n = within(v, b)
  if (n === null) { nulled.push(name); return null }
  return { value: n, source: 'stated' }
}
