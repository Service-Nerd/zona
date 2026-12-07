import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { wizardShapeViolations } from '@/lib/plan/wizardShape'
import { wizardBirthYearOrNull, WIZARD_BIRTH_YEAR_AGE_MIN, WIZARD_BIRTH_YEAR_AGE_MAX } from '@/lib/plan/wizardOptions'
import { INPUT_FIELD_RANGES } from '@/lib/plan/inputs'

// BENCHMARK-DATE-REQUIRED-01 + PROFILE-BIRTH-YEAR-REQUIRED-01 (Design Board 2026-11-20): a question the
// engine prices is answered or declared, and EVERY exit from the step takes the same gate. vitest runs in
// `node` here (no DOM), so the exit arms read the screen's source, each bounded to the function or step it
// is about rather than grepping the file.
const SRC = readFileSync('app/dashboard/GeneratePlanScreen.tsx', 'utf8')
const between = (from: string, to: string) => {
  const a = SRC.indexOf(from); const b = SRC.indexOf(to, a + from.length)
  expect(a, from).toBeGreaterThan(-1); expect(b, to).toBeGreaterThan(a)
  return SRC.slice(a, b)
}
const canProceed = between('function canProceed(): boolean {', "case 'your-week'")
const footer = between('Not sure, continue', '{ctaLabel}')
const submit = between('const ageYears      = hrGuardableAge(birthYear)', 'const input: GeneratorInput = {')
const birthStep = between("case 'birth-year': {", '// ── Benchmark')
const meta = between("'birth-year':      {", "'benchmark':       {")

describe('benchmark date: every exit takes the same gate', () => {
  it('Continue', () => { expect(canProceed).toMatch(/case 'benchmark':[\s\S]*?return benchmarkStepOk/) })
  it('Not sure, continue (it KEEPS the answer, so it gates too)', () => {
    // Anchored on the button's own text node, not the first mention (comments name it too).
    const at = SRC.indexOf('Not sure, continue\n          </Button>')
    expect(at).toBeGreaterThan(-1)
    const btn = SRC.slice(SRC.lastIndexOf('<Button', at), at)
    expect(btn).toContain("disabled={appStep === 'benchmark' && !benchmarkSkipOk}")
    expect(footer).toBeTruthy()
  })
  it('submit, so a restored draft cannot land past the step', () => {
    expect(submit).toContain("if (!benchmarkSkipOk) { setAppStep('benchmark'); return }")
  })
  it('the estimate exit is stamped, never silently dateless, and "Let me adjust" asks again', () => {
    const est = between('if (data.available && benchmarkTypeRef.current === null && !benchmarkTouchedRef.current) {', "setBenchMode('confirm')")
    expect(est).toContain('setBenchmarkDateUnknown(BENCHMARK_DATE_UNKNOWN.estimate)')
    const at = SRC.indexOf('Let me adjust →')
    const adjust = SRC.slice(SRC.lastIndexOf('<Button', at), at)
    expect(adjust).toContain('setBenchmarkDateUnknown(null)')
  })
  it('the gate is the one shared builder: complete means dated or declared', () => {
    expect(SRC).toMatch(/const benchmarkStepOk = benchmarkType === null \|\| \(builtBenchmark !== null && !benchmarkBlocked\)/)
  })
  it('the skip exits refuse an impossible OR complete-but-undated benchmark, and let a half-entered one go unsent', () => {
    expect(SRC).toContain('const benchmarkSkipOk = !benchmarkBlocked && !benchmarkUndated')
    expect(SRC).toMatch(/const benchmarkUndated = builtBenchmark === null && benchmarkType !== null\s*&& benchmarkFromFields\(\{ \.\.\.benchmarkValues, dateUnknown: BENCHMARK_DATE_UNKNOWN\.declared \}\) !== null/)
  })
  it('an estimate stamp only ever describes the app\'s numbers, and the estimate never overwrites an entered benchmark', () => {
    // A hand edit clears it, so a restored estimate edited by hand must answer the date.
    const change = between('const onBenchmarkChange = ', '/** BENCHMARK-DATE-REQUIRED-01')
    expect(change).toContain('else if (benchmarkDateUnknown === BENCHMARK_DATE_UNKNOWN.estimate) setBenchmarkDateUnknown(null)')
    expect(between('if (s.benchmarkDate)', 'if (s.weekPlan')).toContain('benchmarkTouchedRef.current = true')
    // Restored only with its confirm view; a late estimate after the cap is dropped.
    const restore = between('if (s.benchmarkDate)', 'if (s.weekPlan')
    expect(restore).toContain("if (s.benchmarkDateUnknown === 'estimate' && e?.available === true && typeof e.distanceKm === 'number'")
    expect(restore).toContain("setBenchMode('confirm')")
    expect(SRC).toContain('if (data.available && benchmarkTypeRef.current === null && !benchmarkTouchedRef.current) {')
    // ⚠️ Source assertions, not behaviour (vitest runs in node here, no DOM): the late path reaches the
    // terminal 'done', and a late read never re-hides the manual fields. Verified by reading, not by running.
    expect(SRC).toContain("setBenchEstimateStatus(st => st === 'idle' ? 'loading' : st)")
    expect(SRC).toMatch(/if \(!cancelled\) setBenchEstimateStatus\('done'\)\n\s*\}\)\(\)/)
    const effect = between("if (appStep !== 'benchmark' || benchEstimateStatus !== 'idle'", 'let cancelled = false')
    expect(effect).toContain("if (benchmarkType !== null) { setBenchEstimateStatus('done'); return }")
  })
})

describe('birth year: answered or declined', () => {
  it('the step is no longer optional, so the footer skip is gone from it', () => expect(meta).not.toContain('optional: true'))
  it('the false subtitle is gone and the founder\'s replaces it', () => {
    expect(meta).not.toContain('Only to estimate')
    expect(meta).toContain('Used to check your max heart rate and how often you get a recovery week.')
  })
  it('Continue waits for a moved wheel or a decline (an untouched wheel shows a year and records none)', () => {
    // Gated on a year the wheel lists (wizardBirthYearOrNull). Submit runs the same gate before the payload
    // is built, so `hrGuardableAge(birthYear)` there only ever sees a wheel year (14–90, inside its 10–100).
    expect(canProceed).toContain("case 'birth-year':     return wizardBirthYearOrNull(birthYear, new Date()) !== null || ageDeclined")
  })
  it('moving the wheel clears a decline; declining clears the year', () => {
    expect(birthStep).toContain('onChange={y => { setBirthYear(y); setAgeDeclined(false) }}')
    expect(birthStep).toContain('if (next) setBirthYear(null)')
    expect(birthStep).toContain('BIRTH_YEAR_DECLINE.consequence')
    // An untouched wheel shows a year it has not recorded, so the disabled Continue gets a reason.
    expect(birthStep).toContain(': birthYear === null && <FieldNote>{BIRTH_YEAR_DECLINE.prompt}</FieldNote>}')
  })
  it('a stored year is carried only if the wheel lists it (14–90), which is inside what generation accepts', () => {
    const now = new Date('2026-06-01T12:00:00')
    const at = (age: number) => wizardBirthYearOrNull(2026 - age, now)
    expect(at(13), 'accepted by generation, but the wheel cannot show it').toBeNull()
    expect(at(14)).toBe(2012); expect(at(90)).toBe(1936)
    expect(at(91), 'hrGuardableAge accepts 91; generation refuses it').toBeNull()
    expect(wizardBirthYearOrNull(null, now)).toBeNull()
    // The wheel window must stay inside the engine's, or a carried year is refused at the very end.
    expect(WIZARD_BIRTH_YEAR_AGE_MIN).toBeGreaterThanOrEqual(INPUT_FIELD_RANGES.age.min)
    expect(WIZARD_BIRTH_YEAR_AGE_MAX).toBeLessThanOrEqual(INPUT_FIELD_RANGES.age.max)
    expect(SRC).toContain('wizardBirthYearOrNull(initialBirthYear, new Date()))')
    expect(SRC).toContain("if (wizardBirthYearOrNull(s.birthYear, new Date()) !== null) setBirthYear(s.birthYear)")
  })
  it('a restored decline beats the profile year the state starts from', () => {
    expect(between('if (s.benchmarkDate)', 'if (s.weekPlan')).toContain('if (s.ageDeclined === true) { setAgeDeclined(true); setBirthYear(null) }')
  })
  it('submit checks the steps in their own order: birth-year before benchmark', () => {
    expect(submit.indexOf("setAppStep('birth-year')")).toBeGreaterThan(-1)
    expect(submit.indexOf("setAppStep('birth-year')")).toBeLessThan(submit.indexOf("setAppStep('benchmark')"))
  })
  it('the impossible-time alert does not wait for the date', () => {
    const comp = readFileSync('components/shared/BenchmarkFields.tsx', 'utf8')
    expect(comp).toContain('const built = benchmarkFromFields({ ...values, dateUnknown: values.dateUnknown ?? BENCHMARK_DATE_UNKNOWN.declared })')
  })
  it('submit is an exit too, and the decline is posted', () => {
    expect(submit).toContain("if (wizardBirthYearOrNull(birthYear, new Date()) === null && !ageDeclined) { setAppStep('birth-year'); return }")
    expect(SRC).toContain('age_declined:          ageYears === undefined && ageDeclined ? true : undefined,')
  })
})

describe('the product shape the corpus must match', () => {
  const base = {
    race_date: '2027-04-04', race_distance_km: 10, goal: 'finish', current_weekly_km: 30, longest_recent_run_km: 10,
    days_available: 4, user_declared_level: 'intermediate', preferred_long_run_day: 'sun',
  }
  // Derived from today, never a literal (PINNED-CLOCK-01): a pinned benchmark date ages under the engine.
  const monthAgo = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10)
  const codes = (x: object) => wizardShapeViolations(x as never).map(v => v.code)
  it('an age or a decline, never neither, never both', () => {
    expect(codes({ ...base, age: 40 })).not.toContain('AGE_ANSWER')
    expect(codes({ ...base, age_declined: true })).not.toContain('AGE_ANSWER')
    expect(codes(base)).toContain('AGE_ANSWER')
    expect(codes({ ...base, age: 40, age_declined: true })).toContain('AGE_ANSWER')
  })
  it('an age is one the wheel can post (14–90), so a corpus row the product cannot send is off-shape', () => {
    expect(codes({ ...base, age: 14 })).not.toContain('AGE_RANGE')
    expect(codes({ ...base, age: 90 })).not.toContain('AGE_RANGE')
    expect(codes({ ...base, age: 13 })).toContain('AGE_RANGE')
    expect(codes({ ...base, age: 95 })).toContain('AGE_RANGE')
  })
  it('a benchmark carries a date or a declared unknown, exactly one', () => {
    const b = { type: 'race', distance_km: 10, time: '0:50:00' }
    expect(codes({ ...base, age: 40, benchmark: { ...b, benchmark_date: monthAgo } })).not.toContain('BENCHMARK_DATE_ANSWER')
    expect(codes({ ...base, age: 40, benchmark: { ...b, benchmark_date_unknown: 'declared' } })).not.toContain('BENCHMARK_DATE_ANSWER')
    expect(codes({ ...base, age: 40, benchmark: b })).toContain('BENCHMARK_DATE_ANSWER')
    expect(codes({ ...base, age: 40, benchmark: { ...b, benchmark_date_unknown: 'maybe' } })).toContain('BENCHMARK_DATE_UNKNOWN_ENUM')
  })
})
