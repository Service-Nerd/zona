import { describe, it, expect } from 'vitest'
import { inferLimiter, type LimiterInputs } from './limiter'
import { LIMITER } from '@/lib/coaching/constants'
import type { HrStreamSummary } from './streamAnalysis'
import type { PaceFadeSummary } from './paceAnalysis'
import { formatDistance } from '@/lib/format'

const baseInputs = (): LimiterInputs => ({
  units: 'km' as const,
  sessionType:            'easy',
  actualAvgHr:            null,
  prescribedHrCeiling:    null,
  hrAboveCeilingPct:      null,
  hrBelowFloorPct:        null,
  riseIsPlanned:          false,
  streamSummary:          null,
  paceFadeSummary:        null,
  tempC:                  null,
  rpe:                    null,
  fatigueTag:             null,
  recentHighFatigueCount: 0,
  actualDistKm:           null,
  plannedDistKm:          null,
})

const paceFade = (overrides: Partial<PaceFadeSummary> = {}): PaceFadeSummary => ({
  firstHalfAvgPaceSecPerKm: 300,
  backHalfAvgPaceSecPerKm:  330,
  paceFadeSecPerKm:         30,
  paceFadePct:              0.1,
  splitsUsed:               10,
  sparse:                   false,
  ...overrides,
})

const stream = (overrides: Partial<HrStreamSummary> = {}): HrStreamSummary => ({
  firstThirdAvgHr: 140,
  lastThirdAvgHr:  155,
  hrDriftBpm:      15,
  hrDriftPct:      0.107,
  samplesCount:    600,
  coveragePerMin:  0.8,
  sparse:          false,
  ...overrides,
})

describe('inferLimiter', () => {
  it('returns null when no signal crosses any threshold', () => {
    expect(inferLimiter(baseInputs())).toBeNull()
  })

  // §71.3 — a confident wrong diagnosis is worse than silence. The limiter stays
  // silent on a race, an ultra-distance effort, or an athlete-reported injury —
  // even when a signal that would otherwise fire is present.
  describe('silence guards (§71)', () => {
    // A strong muscular signal that WOULD fire without a guard — the control.
    const wouldFireMuscular = (): LimiterInputs => ({
      ...baseInputs(),
      paceFadeSummary: paceFade({ paceFadeSecPerKm: 40 }),
      streamSummary:   stream({ hrDriftBpm: 2 }),
    })

    it('control: the muscular signal fires without any guard', () => {
      expect(inferLimiter(wouldFireMuscular())?.category).toBe('muscular')
    })

    it('states the two half-paces as real mm:ss, which the runner reads', () => {
      // `npm run test:liveness` perturbed the `60` in this limiter's own
      // seconds-to-mm:ss arithmetic and every assertion still passed: the tests
      // checked the CATEGORY and never the sentence. The reasoning string is the
      // only part of a limiter the runner actually sees, so a broken conversion
      // there is a user-facing defect that reads as a working classifier.
      // Fixture halves are 300 and 330 s/km, which are 5:00 and 5:30.
      const r = inferLimiter(wouldFireMuscular())
      expect(r?.reasoning).toContain('5:00/km')
      expect(r?.reasoning).toContain('5:30/km')
      expect(r?.reasoning, 'the fade figure itself must survive too').toContain('40s/km')
    })

    it('zero-pads the seconds rather than emitting 5:0/km', () => {
      // The padStart is a second, separate thing that can break silently.
      const r = inferLimiter({
        ...baseInputs(),
        paceFadeSummary: paceFade({
          paceFadeSecPerKm: 40, firstHalfAvgPaceSecPerKm: 305, backHalfAvgPaceSecPerKm: 360,
        }),
        streamSummary: stream({ hrDriftBpm: 2 }),
      })
      expect(r?.reasoning).toContain('5:05/km')
      expect(r?.reasoning).toContain('6:00/km')
    })

    it('returns null for a race regardless of signal', () => {
      expect(inferLimiter({ ...wouldFireMuscular(), sessionType: 'race' })).toBeNull()
    })

    it('returns null for an ultra-distance effort (≥ 50km)', () => {
      expect(inferLimiter({ ...wouldFireMuscular(), actualDistKm: 100 })).toBeNull()
    })

    it('returns null when an acute injury is flagged', () => {
      expect(inferLimiter({ ...wouldFireMuscular(), injuryFlagged: true })).toBeNull()
    })

    it('still fires just under the ultra threshold', () => {
      expect(inferLimiter({ ...wouldFireMuscular(), actualDistKm: 42 })?.category).toBe('muscular')
    })

    it('goes silent AT the ultra threshold exactly, not just past it', () => {
      // `npm run test:liveness` flipped `actualDistKm >= SUPPRESS_ULTRA_DISTANCE_KM`
      // to `>` and this file stayed green: the fixtures were 42 and 100, either
      // side of the line and never on it. §72 is explicit that the suppression
      // applies "at/above the ultra threshold", so 50.0 km itself must be silent —
      // and a runner finishing a 50K exactly is the commonest case of all.
      expect(inferLimiter({ ...wouldFireMuscular(), actualDistKm: LIMITER.SUPPRESS_ULTRA_DISTANCE_KM }))
        .toBeNull()
      expect(inferLimiter({
        ...wouldFireMuscular(), actualDistKm: LIMITER.SUPPRESS_ULTRA_DISTANCE_KM - 0.1,
      })?.category, 'one tenth of a km under the threshold must still read normally').toBe('muscular')
    })
  })

  describe('heat', () => {
    it('fires high-confidence when warm + HR over ceiling', () => {
      const r = inferLimiter({
        ...baseInputs(),
        tempC:               26,
        actualAvgHr:         162,
        prescribedHrCeiling: 148,
      })
      expect(r?.category).toBe('heat')
      expect(r?.confidence).toBe('high')
      expect(r?.reasoning).toMatch(/26°C/)
      expect(r?.reasoning).toMatch(/14bpm above/)
    })

    it('fires AT the heat threshold exactly, not just above it', () => {
      // Same class as the ultra boundary above: fixtures at 26°C and 18°C never
      // sat on HEAT_C_THRESHOLD itself, so flipping `>=` to `>` was invisible. A
      // threshold that excludes its own value silently withholds the heat
      // explanation from every runner on a day at exactly that temperature.
      const at = inferLimiter({
        ...baseInputs(),
        tempC:               LIMITER.HEAT_C_THRESHOLD,
        actualAvgHr:         162,
        prescribedHrCeiling: 148,
      })
      expect(at?.category, 'a run at exactly the heat threshold lost its heat reading').toBe('heat')
      const justUnder = inferLimiter({
        ...baseInputs(),
        tempC:               LIMITER.HEAT_C_THRESHOLD - 1,
        actualAvgHr:         162,
        prescribedHrCeiling: 148,
      })
      expect(justUnder?.category).not.toBe('heat')
    })

    it('does not fire when temp is below the heat threshold', () => {
      const r = inferLimiter({
        ...baseInputs(),
        tempC:               18,
        actualAvgHr:         162,
        prescribedHrCeiling: 148,
        hrAboveCeilingPct:   55,
      })
      // Heat doesn't fire — should fall through to pacing
      expect(r?.category).toBe('pacing')
    })

    it('does not fire when HR is only marginally over ceiling', () => {
      const r = inferLimiter({
        ...baseInputs(),
        tempC:               24,
        actualAvgHr:         151,  // only 3bpm over, below 5bpm bar
        prescribedHrCeiling: 148,
      })
      expect(r).toBeNull()
    })
  })

  describe('recovery', () => {
    it('fires high-confidence when accumulation pattern + high RPE on easy', () => {
      const r = inferLimiter({
        ...baseInputs(),
        sessionType:            'easy',
        rpe:                    8,
        recentHighFatigueCount: 2,
      })
      expect(r?.category).toBe('recovery')
      expect(r?.confidence).toBe('high')
    })

    it('does not fire on a hard session — high RPE on tempo is expected', () => {
      const r = inferLimiter({
        ...baseInputs(),
        sessionType:            'tempo',
        rpe:                    8,
        recentHighFatigueCount: 2,
      })
      expect(r?.category).not.toBe('recovery')
    })
  })

  describe('aerobic', () => {
    it('fires high-confidence on dense stream with significant drift', () => {
      const r = inferLimiter({
        ...baseInputs(),
        streamSummary: stream({ hrDriftBpm: 14 }),
      })
      expect(r?.category).toBe('aerobic')
      expect(r?.confidence).toBe('high')
      expect(r?.reasoning).toMatch(/back third/)
    })

    it('drops to medium confidence when the stream is sparse', () => {
      const r = inferLimiter({
        ...baseInputs(),
        streamSummary: stream({ hrDriftBpm: 14, sparse: true }),
      })
      expect(r?.category).toBe('aerobic')
      expect(r?.confidence).toBe('medium')
    })

    it('does not fire below the drift threshold', () => {
      const r = inferLimiter({
        ...baseInputs(),
        streamSummary: stream({ hrDriftBpm: 8 }),
      })
      expect(r).toBeNull()
    })
  })

  describe('muscular', () => {
    it('fires when pace fades with HR holding flat', () => {
      const r = inferLimiter({
        ...baseInputs(),
        paceFadeSummary: paceFade({ paceFadeSecPerKm: 25 }),
        streamSummary:   stream({ hrDriftBpm: 4 }),  // HR effectively flat
      })
      expect(r?.category).toBe('muscular')
      expect(r?.confidence).toBe('high')
      expect(r?.reasoning).toMatch(/pace faded/)
    })

    it('does NOT fire when HR also drifted significantly', () => {
      const r = inferLimiter({
        ...baseInputs(),
        paceFadeSummary: paceFade({ paceFadeSecPerKm: 25 }),
        streamSummary:   stream({ hrDriftBpm: 14 }),
      })
      // Both fire → aerobic wins (engine led the breakdown)
      expect(r?.category).toBe('aerobic')
    })

    it('a session planned to get harder is not read by its heart rate, rising or flat, with or without a pace fade (§60 Am. 1)', () => {
      for (const paceFadeSummary of [null, paceFade({ paceFadeSecPerKm: 25 })]) for (const hrDriftBpm of [4, 9, 33])
        expect(inferLimiter({ ...baseInputs(), sessionType: 'quality', riseIsPlanned: true, paceFadeSummary, streamSummary: stream({ hrDriftBpm }) })).toBeNull()
    })

    it('says heart rate held only when it was measured', () => {
      const pace = { ...baseInputs(), paceFadeSummary: paceFade({ paceFadeSecPerKm: 25 }) }
      expect(inferLimiter({ ...pace, streamSummary: stream({ hrDriftBpm: 4 }) })?.reasoning).toContain('with HR holding')
      expect(inferLimiter(pace)?.reasoning).not.toContain('HR')
      expect(inferLimiter(pace)?.confidence).toBe('medium')
    })

    it('fires with no HR stream available', () => {
      const r = inferLimiter({
        ...baseInputs(),
        paceFadeSummary: paceFade({ paceFadeSecPerKm: 25 }),
        streamSummary:   null,
      })
      expect(r?.category).toBe('muscular')
    })

    it('drops to medium confidence on sparse splits', () => {
      const r = inferLimiter({
        ...baseInputs(),
        paceFadeSummary: paceFade({ paceFadeSecPerKm: 25, sparse: true }),
      })
      expect(r?.confidence).toBe('medium')
    })
  })

  describe('pacing', () => {
    it('fires on sustained HR above ceiling on easy day', () => {
      const r = inferLimiter({
        ...baseInputs(),
        sessionType:       'easy',
        hrAboveCeilingPct: 65,
      })
      expect(r?.category).toBe('pacing')
      expect(r?.confidence).toBe('medium')
    })

    it('does not fire on hard sessions — being above ceiling is the point', () => {
      const r = inferLimiter({
        ...baseInputs(),
        sessionType:       'intervals',
        hrAboveCeilingPct: 65,
      })
      expect(r?.category).not.toBe('pacing')
    })
  })

  describe('execution', () => {
    it('fires when a hard session drifts below the band', () => {
      const r = inferLimiter({
        ...baseInputs(),
        sessionType:      'tempo',
        hrBelowFloorPct:  60,
      })
      expect(r?.category).toBe('execution')
    })

    it('does not fire on easy sessions — below floor is fine there', () => {
      const r = inferLimiter({
        ...baseInputs(),
        sessionType:      'easy',
        hrBelowFloorPct:  60,
      })
      expect(r?.category).not.toBe('execution')
    })
  })

  describe('fueling', () => {
    it('fires on a long run cut short with high RPE', () => {
      const r = inferLimiter({
        ...baseInputs(),
        sessionType:    'long',
        rpe:            8,
        plannedDistKm:  22,
        actualDistKm:   18,
      })
      expect(r?.category).toBe('fueling')
      expect(r?.confidence).toBe('low')
      // ⚠️ ASSERTED AGAINST THE OWNER, NOT A HAND-ROLLED SPELLING. This read
      // `/4.0km short/` and went red when the string moved to `formatDistance`,
      // which renders `4km` — the same figure a card shows. The old expectation
      // was pinned to `toFixed(1)`, an arithmetic detail of the producer, and
      // that is the "never match by its MESSAGE" class this repo has recorded.
      expect(r?.reasoning).toContain(`${formatDistance(4, 'km', { exact: true })} short`)

      // UNITS-DURATION-01 — the same hypothesis in miles. `reasoning` is fed
      // verbatim to the AI prompt, so it is a display surface.
      const mi = inferLimiter({
        ...baseInputs(), units: 'mi', sessionType: 'long', rpe: 8,
        plannedDistKm: 22, actualDistKm: 18,
      })
      expect(mi?.reasoning, 'the reasoning still names kilometres to a miles reader').toContain('mi short')
      expect(mi?.reasoning).not.toMatch(/\dkm\b/)
    })

    // 🔴 EVERY FUELING CASE USED `rpe: 8` AND THE THRESHOLD IS `>= 7`, so mutating the
    // source to `>= 8` changed nothing any test could see (test-liveness, 2026-09-30:
    // `perturb first numeric literal` SURVIVED). A branch guarded by a threshold needs
    // a case AT the threshold, or the threshold itself is untested — the value could be
    // anything from 2 to 8 and this block would stay green.
    it('fires AT the RPE threshold, and not one below it', () => {
      const cutShort = { ...baseInputs(), sessionType: 'long' as const,
        plannedDistKm: 22, actualDistKm: 18 }
      expect(inferLimiter({ ...cutShort, rpe: 7 })?.category,
        'RPE 7 is the documented floor for a fuelling read').toBe('fueling')
      expect(inferLimiter({ ...cutShort, rpe: 6 })?.category,
        'RPE 6 on a short-cut long run is not a fuelling finding').not.toBe('fueling')
    })

    it('does not fire when the long run was completed', () => {
      const r = inferLimiter({
        ...baseInputs(),
        sessionType:    'long',
        rpe:            8,
        plannedDistKm:  22,
        actualDistKm:   21.5,
      })
      expect(r?.category).not.toBe('fueling')
    })
  })

  describe('fatigue_tag fallback', () => {
    it('catches manual-only loggers who report Heavy', () => {
      const r = inferLimiter({
        ...baseInputs(),
        fatigueTag: 'Heavy',
      })
      expect(r?.category).toBe('fatigue_tag')
      expect(r?.confidence).toBe('low')
    })

    it('returns null for Fine/Fresh', () => {
      const r = inferLimiter({
        ...baseInputs(),
        fatigueTag: 'Fine',
      })
      expect(r).toBeNull()
    })
  })

  describe('priority', () => {
    it('prefers heat over pacing when both fire', () => {
      const r = inferLimiter({
        ...baseInputs(),
        tempC:               28,
        actualAvgHr:         162,
        prescribedHrCeiling: 148,
        hrAboveCeilingPct:   80,
      })
      expect(r?.category).toBe('heat')
    })

    it('prefers recovery over aerobic when both fire on an easy run', () => {
      const r = inferLimiter({
        ...baseInputs(),
        sessionType:            'easy',
        rpe:                    8,
        recentHighFatigueCount: 3,
        streamSummary:          stream({ hrDriftBpm: 14 }),
      })
      expect(r?.category).toBe('recovery')
    })
  })
})
