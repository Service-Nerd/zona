import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from 'vitest'
import { generateRulePlan } from '@/lib/plan/ruleEngine'
import { repairSessionKeys } from './sessionKeys'
import { enrich } from './enrich'
import { enrichMaintenanceBlock } from './enrichMaintenance'
import type { GeneratorInput, Week, RaceResult } from '@/types/plan'

// ENRICH-SESSION-KEY-INVALID-01 (2026-12-15). A reply carrying a session key that is not a weekday
// (`note_wed_strides`, seen in testing) failed schema validation, and a schema failure discards the whole reply:
// every label, note, intro and score. Both enrichers had it. These arms run a canned reply through the REAL
// `enrich` / `enrichMaintenanceBlock`, so the order (repair, then validate) is exercised, not grepped.

const S = vi.hoisted(() => ({ reply: '', events: [] as { kind: string; detail: unknown }[] }))
vi.mock('@/lib/ai/callAnthropic', () => ({
  callAnthropic: async () => ({ ok: true, text: S.reply }),
}))
vi.mock('@/lib/ops/recordOpsEvent', () => ({
  recordOpsEvent: async (kind: string, detail: unknown) => { S.events.push({ kind, detail }) },
}))

const saved = process.env.ANTHROPIC_API_KEY
beforeAll(() => { process.env.ANTHROPIC_API_KEY = 'sk-test-mocked' })   // never reaches the network: callAnthropic is mocked
afterAll(() => { if (saved === undefined) delete process.env.ANTHROPIC_API_KEY; else process.env.ANTHROPIC_API_KEY = saved })
beforeEach(() => { S.events.length = 0 })

const TODAY = '2026-09-21'
const input = {
  athlete_name: 'A', race_name: 'C', primary_metric: 'distance', race_distance_km: 10, goal: 'finish',
  current_weekly_km: 25, longest_recent_run_km: 8, days_available: 4, age: 38, training_age: '2y+',
  recent_quality_training: 'none', user_declared_level: 'intermediate', hard_session_relationship: 'neutral',
  injury_history: [], resting_hr: 55, max_hr: 184, plan_start: TODAY,
  race_date: new Date(Date.parse(`${TODAY}T00:00:00Z`) + (10 * 7 - 1) * 864e5).toISOString().slice(0, 10),
} as unknown as GeneratorInput

describe('repairSessionKeys', () => {
  it('drops a key naming no day, and says which', () => {
    const r = { weeks: [{ n: 3, sessions: { wed: { label: 'a' }, note_wed_strides: { coach_notes: ['x'] } } }] }
    const { parsed, repair } = repairSessionKeys(r)
    expect(Object.keys(parsed.weeks[0].sessions)).toEqual(['wed'])
    expect(repair).toMatchObject({ dropped: [{ week: 3, key: 'note_wed_strides' }], droppedCount: 1, renamedCount: 0 })
  })
  it('a real day written another way keeps its copy, moved onto the day key', () => {
    const r = { weeks: [{ n: 4, sessions: { mon: { label: 'm' }, Wed: { label: 'w' }, ' FRIDAY ': { label: 'f' } } }] } as
      { weeks: { n: number; sessions: Record<string, { label: string }> }[] }
    const { parsed, repair } = repairSessionKeys(r)
    expect(parsed.weeks[0].sessions).toEqual({ mon: { label: 'm' }, wed: { label: 'w' }, fri: { label: 'f' } })
    expect(repair).toMatchObject({ renamedCount: 2, droppedCount: 0 })
  })
  it('never overwrites copy already under the exact day key', () => {
    const r = { weeks: [{ n: 1, sessions: { wed: { label: 'exact' }, Wednesday: { label: 'other' } } }] }
    expect(repairSessionKeys(r).parsed.weeks[0].sessions).toEqual({ wed: { label: 'exact' } })
  })
  it('a reply with NO valid day key is left alone, so validation still fails it', () => {
    const r = { weeks: [{ n: 1, sessions: { note_a: {}, note_b: {} } }] }
    expect(repairSessionKeys(r).repair).toBeNull()
    expect(Object.keys(r.weeks[0].sessions)).toEqual(['note_a', 'note_b'])
  })
  it('caps the lists at 12 and keeps the true counts', () => {
    const sessions: Record<string, object> = { mon: {} }
    for (let i = 0; i < 20; i++) sessions[`note_${i}`] = {}
    const { repair } = repairSessionKeys({ weeks: [{ n: 1, sessions }] })
    expect(repair?.dropped).toHaveLength(12)
    expect(repair?.droppedCount).toBe(20)
  })
  it('leaves a clean reply, and anything that is not a reply, alone', () => {
    expect(repairSessionKeys({ weeks: [{ n: 1, sessions: { mon: {} } }] }).repair).toBeNull()
    expect(repairSessionKeys(null).repair).toBeNull()
    expect(repairSessionKeys({ weeks: 'x' }).repair).toBeNull()
  })
})

describe('the race enricher keeps the reply when one session key is invented', () => {
  it('coach intro, score and the real session copy survive; the stray key is recorded', async () => {
    const plan = generateRulePlan(input, 'paid', TODAY, undefined, TODAY)
    const w = plan.weeks[0]
    const day = Object.keys(w.sessions ?? {})[0]
    S.reply = JSON.stringify({
      meta: { coach_intro: 'Keep the easy days easy.', confidence_score: 7 },
      weeks: [{ n: w.n, label: w.label, theme: w.theme ?? 'Base', sessions: { [day]: { coach_notes: ['Settle in early.'] }, note_wed_strides: { coach_notes: ['x'] } } }],
    })
    const r = await enrich(plan, input, 'paid', 'u', 'km')
    expect(r.outcome.status).not.toBe('failed')
    expect(r.plan.meta.coach_intro).toBe('Keep the easy days easy.')
    expect(r.plan.meta.confidence_score).toBe(7)
    expect((r.plan.weeks.find(x => x.n === w.n)?.sessions as Record<string, { coach_notes?: string[] }>)[day]?.coach_notes)
      .toContain('Settle in early.')
    expect(S.events.find(e => e.kind === 'enrich_session_key_repaired')?.detail)
      .toMatchObject({ enricher: 'plan', dropped: [{ week: w.n, key: 'note_wed_strides' }] })
  })
})

describe('a reply wrong wholesale still fails, as before', () => {
  it('race enricher: every key invalid → failed, not applied', async () => {
    const plan = generateRulePlan(input, 'paid', TODAY, undefined, TODAY)
    const w = plan.weeks[0]
    S.reply = JSON.stringify({ meta: { coach_intro: 'x' }, weeks: [{ n: w.n, label: w.label, theme: w.theme ?? 'Base', sessions: { note_a: {} } }] })
    const r = await enrich(plan, input, 'paid', 'u', 'km')
    expect(r.outcome.status).toBe('failed')
    expect(S.events.some(e => e.kind === 'enrich_session_key_repaired')).toBe(false)
  })
})

describe('the maintenance enricher keeps the reply when one session key is invented', () => {
  it('the debrief survives; the stray key is recorded', async () => {
    const weeks = [{ n: 30, phase: 'maintenance_restoration', sessions: { mon: { type: 'easy', label: 'Easy' } } }] as unknown as Week[]
    S.reply = JSON.stringify({ weeks: [{ n: 30, coach_debrief: 'Legs first, then lungs.', sessions: { mon: { coach_notes: ['Easy does it.'] }, tue_note: { coach_notes: ['x'] } } }] })
    const out = await enrichMaintenanceBlock(weeks, {
      raceResult: { finish_time: '50:00' } as unknown as RaceResult, raceDistanceKm: 10, units: 'km',
    }, 'sk-test-mocked', 'u')
    expect(out[0].coach_debrief).toBe('Legs first, then lungs.')
    expect(out[0].sessions?.mon?.coach_notes?.[0]).toBe('Easy does it.')
    expect(S.events.find(e => e.kind === 'enrich_session_key_repaired')?.detail)
      .toMatchObject({ enricher: 'maintenance', dropped: [{ week: 30, key: 'tue_note' }] })
  })
})
