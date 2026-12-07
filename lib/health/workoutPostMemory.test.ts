import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import {
  WORKOUT_POST_MEMORY_MS, workoutFingerprint, shouldPostWorkout, rememberPosted, parseWorkoutPostMemory, workoutPostedKey,
} from './workoutPostMemory'

const run = { uuid: 'A', totalDistanceMeters: 5012.4, durationSeconds: 1800, hrSamples: [1, 2, 3] }
const T = 1_700_000_000_000

describe('RUN-UNMATCHED-RESEND-STORM-01 — an unchanged run is not posted on every wake', () => {
  it('posts a run never posted before', () => {
    expect(shouldPostWorkout('A', workoutFingerprint(run), {}, T)).toBe(true)
  })

  it('skips the same run, unchanged, inside the memory window', () => {
    const fp = workoutFingerprint(run)
    const mem = rememberPosted({}, 'A', fp, T)
    expect(shouldPostWorkout('A', fp, mem, T + 60_000)).toBe(false)
  })

  it('posts again when heart rate arrived since (a new fingerprint)', () => {
    const mem = rememberPosted({}, 'A', workoutFingerprint(run), T)
    const withHr = workoutFingerprint({ ...run, hrSamples: [1, 2, 3, 4, 5] })
    expect(shouldPostWorkout('A', withHr, mem, T + 60_000)).toBe(true)
  })

  it('posts again once the memory expires, so a later plan or moved session can still link the run', () => {
    const fp = workoutFingerprint(run)
    const mem = rememberPosted({}, 'A', fp, T)
    expect(shouldPostWorkout('A', fp, mem, T + WORKOUT_POST_MEMORY_MS)).toBe(true)
  })

  it('caps a run at about six posts across the 24-hour re-look, against one per wake', () => {
    // 60 wakes a day, one every 24 minutes, the observed order of magnitude
    let mem = {}; let posts = 0
    const fp = workoutFingerprint(run)
    for (let i = 0; i < 60; i++) {
      const now = T + i * 24 * 60_000
      if (shouldPostWorkout('A', fp, mem, now)) { posts++; mem = rememberPosted(mem, 'A', fp, now) }
    }
    expect(posts).toBe(6)
  })

  it('drops expired entries when remembering, so storage does not grow', () => {
    const mem = rememberPosted({ OLD: { fp: 'x', at: T - WORKOUT_POST_MEMORY_MS } }, 'A', 'y', T)
    expect(Object.keys(mem)).toEqual(['A'])
  })

  it('reads malformed storage as nothing remembered, so a bad value can never suppress a post', () => {
    for (const raw of [null, '', 'not json', '[]', '"s"', '{"A":{"fp":1,"at":"x"}}']) {
      expect(parseWorkoutPostMemory(raw)).toEqual({})
    }
    expect(parseWorkoutPostMemory(JSON.stringify({ A: { fp: 'f', at: 5 } }))).toEqual({ A: { fp: 'f', at: 5 } })
  })

  it('a late value in any field the ingest writes is a new fingerprint (review finding 8)', () => {
    const base = { ...run, startDate: '2026-12-04T10:00:00Z', endDate: '2026-12-04T10:30:00Z', totalEnergyKcal: null, elevationGainMeters: null }
    const fp = workoutFingerprint(base)
    for (const late of [{ totalEnergyKcal: 412 }, { elevationGainMeters: 38 }, { endDate: '2026-12-04T10:31:00Z' }, { startDate: '2026-12-04T09:59:00Z' }]) {
      expect(workoutFingerprint({ ...base, ...late })).not.toBe(fp)
    }
  })

  it('the memory is per signed-in user, and absent without one (review finding 7)', () => {
    expect(workoutPostedKey('u1')).not.toBe(workoutPostedKey('u2'))
    expect(workoutPostedKey(null)).toBeNull()
    expect(workoutPostedKey('')).toBeNull()
    const src = readFileSync('lib/health/clientSync.ts', 'utf8')
    expect(src).toContain('workoutPostedKey(')
    expect(src).not.toMatch(/localStorage\.(get|set)Item\(['"]workout_posted/)
  })

  it('the sweep consults the memory before posting and remembers only a successful post', () => {
    const src = readFileSync('lib/health/clientSync.ts', 'utf8')
    const loop = src.slice(src.indexOf('async function syncRecentWorkouts'), src.indexOf('// ─── HR-SYNC-01'))
    const skip = loop.indexOf('shouldPostWorkout(')
    const post = loop.indexOf('await postWorkout(payload)')
    expect(skip).toBeGreaterThan(-1)
    expect(post).toBeGreaterThan(skip)
    const okBranch = loop.slice(post, loop.indexOf('else {', post))
    expect(okBranch).toContain('rememberPosted(')
  })
})
