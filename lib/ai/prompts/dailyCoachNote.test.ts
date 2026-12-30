import { readFileSync } from 'node:fs'
import { describe, it, expect } from 'vitest'
import { buildDailyCoachNotePrompt, nailedStreak, overCeiling, type DailyCoachNoteInput } from './dailyCoachNote'

const base: DailyCoachNoteInput = {
  todayDayName:      'Monday',
  todaySessionType:  null,
  todaySessionLabel: null,
  todayZoneLabel:    null,
  todayDistanceKm:   null,
  lastSession:       null,
  weekPhase:         null,
  weekN:             25,
  totalWeeks:        25,
  weeksToRace:       0,
  raceName:          'Ultra 100',
  raceDistanceKm:    100,
  heavyFatigueTrend: false,
  consecutiveNailed: 0,
  firstName:         'Russ',
}

// ─── Plan-complete branch ──────────────────────────────────────────────────
// Locks the post-race bug where the daily note prescribed the final week's
// stale Monday shakeout days after the plan (and race) had finished.
describe('buildDailyCoachNotePrompt — plan complete', () => {
  it('never prescribes a session once the plan is over', () => {
    const prompt = buildDailyCoachNotePrompt({
      ...base,
      planComplete: true,
      lastSession: {
        daysAgo: 2, dayName: 'Saturday', type: 'race',
        verdict: 'nailed', hrAboveCeilingPct: null, rpe: 7, fatigueTag: null,
      },
    })
    expect(prompt).toMatch(/plan has finished/i)
    expect(prompt).toMatch(/NO session/i)
    expect(prompt).toMatch(/Never prescribe/i)
    // The old phantom-session few-shots must not appear in this branch.
    expect(prompt).not.toMatch(/First quality of the build/)
    // Last race is available for the model to acknowledge.
    expect(prompt).toMatch(/the goal race/i)
  })

  // §71.1–71.2 — a finished goal race is debriefed, not scored. The plan-scoring
  // verdict must never leak into the note, and the note leads with the
  // achievement rather than any shortfall.
  it('suppresses the plan-scoring verdict and leads with the achievement', () => {
    const prompt = buildDailyCoachNotePrompt({
      ...base,
      planComplete: true,
      raceAchievement: '100K done. In the book.',
      lastSession: {
        daysAgo: 3, dayName: 'Saturday', type: 'race',
        verdict: 'off_target', hrAboveCeilingPct: 40, rpe: 9, fatigueTag: 'Wrecked',
      },
    })
    // The off_target verdict must never reach the prompt.
    expect(prompt).not.toMatch(/off_target/)
    // Leads with the deterministic achievement acknowledgement.
    expect(prompt).toMatch(/100K done\. In the book\./)
    // Race-debrief framing is present, and it must forbid shortfall language.
    expect(prompt).toMatch(/GOAL RACE/)
    expect(prompt).toMatch(/finishing the distance IS the achievement/i)
    expect(prompt).toMatch(/didn't land/i) // present only inside the "never say" rule
  })

  it('suppresses a race verdict in the normal (plan-running) branch too', () => {
    const prompt = buildDailyCoachNotePrompt({
      ...base,
      planComplete: false,
      todaySessionType: 'easy', todaySessionLabel: 'Easy 8km',
      todayZoneLabel: 'Zone 2', todayDistanceKm: 8,
      lastSession: {
        daysAgo: 2, dayName: 'Sunday', type: 'race',
        verdict: 'off_target', hrAboveCeilingPct: 55, rpe: 8, fatigueTag: null,
      },
    })
    // The verdict fact line (few-shot examples mention off_target; the facts must not).
    expect(prompt).not.toMatch(/verdict: off_target/)
    expect(prompt).not.toMatch(/last session:.*zone ceiling/i)
  })

  it('falls through to the normal note when the plan is still running', () => {
    const prompt = buildDailyCoachNotePrompt({
      ...base,
      planComplete: false,
      todaySessionType: 'easy',
      todaySessionLabel: 'Easy 10km',
      todayZoneLabel: 'Zone 2',
      todayDistanceKm: 10,
    })
    expect(prompt).not.toMatch(/plan has finished/i)
    expect(prompt).toMatch(/Today \(Monday\): 10km easy/)
  })
})

// COACH-NOTE-LONG-RUN-TYPE-01 — 18 of 37 stored notes written after a long run called it "easy", because the engine
// stores a long run as `type: 'easy'` and the route passed that through.
describe('buildDailyCoachNotePrompt — long runs', () => {
  const facts = (p: string) => p.slice(p.indexOf('Now write the daily coach note for this athlete:'))
  const long = { ...base, planComplete: false, todaySessionType: 'long', todaySessionLabel: 'Long run', todayZoneLabel: 'Zone 2', todayDistanceKm: 13 }
  const last = { daysAgo: 1, dayName: 'Sunday', type: 'long', verdict: 'off_target', hrAboveCeilingPct: 60, rpe: 7, fatigueTag: 'Heavy' }

  it('names an ordinary long run, and keeps its zone', () => {
    expect(facts(buildDailyCoachNotePrompt(long))).toContain('Today (Monday): 13km long run (Zone 2)')
  })
  it('🔴 gives a faster finish no zone, and says the run is built that way', () => {
    const f = facts(buildDailyCoachNotePrompt({ ...long, todaySessionLabel: 'Long run — marathon pace + HM-pace finish', todayFastFinish: true }))
    expect(f).toContain('Today (Monday): long run\n')   // no zone, no distance, no name
    expect(f).not.toContain('Zone 2')
    expect(f).toContain('starts at EASY pace and gets faster later on')
    expect(f).toContain('never name its pace, a distance or a split')
    expect(f).not.toContain('marathon pace')   // the name was read as "open at marathon pace"
    expect(f).not.toContain('race pace')   // a 5K runner's finishes at half-marathon pace
  })
  it('🔴 does not sell the faster part to a runner whose body is asking for less', () => {
    const say = (extra: Partial<DailyCoachNoteInput>) => facts(buildDailyCoachNotePrompt({ ...long, todayFastFinish: true, ...extra }))
    expect(say({ todayEased: true })).toContain('do not mention the faster part at all')
    expect(say({ heavyFatigueTrend: true })).toContain('do not mention the faster part at all')
    expect(say({})).not.toContain('do not mention the faster part at all')
  })
  it('🔴 claims no nailed streak beside a last run it may not judge', () => {
    const say = (fastFinish: boolean) => facts(buildDailyCoachNotePrompt({ ...long, consecutiveNailed: 2, lastSession: { ...last, fastFinish } }))
    expect(say(true)).not.toContain('nailed sessions in a row')
    expect(say(false)).toContain('2 nailed sessions in a row')
  })
  it('names the last long run, with its verdict', () => {
    expect(facts(buildDailyCoachNotePrompt({ ...long, lastSession: last })))
      .toContain('Last session: long run yesterday, verdict: off_target, heart rate over the zone ceiling for most of the run, RPE 7')
  })
  it('🔴 gives a last run with a faster finish no heart-rate verdict, but keeps what the runner said', () => {
    const f = facts(buildDailyCoachNotePrompt({ ...long, lastSession: { ...last, fastFinish: true } }))
    expect(f).toContain('Last session: long run yesterday, planned with a faster finish (whether they hit it is not known')
    expect(f).toContain('RPE 7, tagged Heavy')
    expect(f).not.toMatch(/off_target|zone ceiling/)
  })
  it('gives it no verdict once the plan is over either', () => {
    const p = buildDailyCoachNotePrompt({ ...base, planComplete: true, lastSession: { ...last, fastFinish: true } })
    expect(p).toContain('Last session: long run yesterday')
    expect(p).not.toContain('off_target')
  })
  it('🔴 steps over a faster-finish run when counting nailed runs in a row', () => {
    const run = (verdict: string, fastFinish = false) => ({ verdict, fastFinish })
    expect(nailedStreak([run('nailed'), run('nailed', true), run('off_target')])).toBe(1)
    expect(nailedStreak([run('nailed'), run('off_target', true), run('nailed')])).toBe(2)
    expect(nailedStreak([run('off_target'), run('nailed')])).toBe(0)
    expect(nailedStreak([])).toBe(0)
  })
  it('🔴 the route classifies both sessions through the owner, never the raw type', () => {
    const route = readFileSync('app/api/daily-coach-note/route.ts', 'utf8')
    expect(route).toMatch(/todaySessionType:\s+todaySession \? coachingSessionType\(todaySession\) : null/)
    expect(route).toMatch(/todayFastFinish: hasFastFinish\(todaySession\)/)
    expect(route).toMatch(/type: lcSession \? coachingSessionType\(lcSession\) : 'run'/)
    expect(route).toMatch(/todayEased: todaySession\?\.eased_for === 'recovery'/)
    expect(route).toMatch(/consecutiveNailed = nailedStreak\(/)
    expect(route).toMatch(/fastFinish: hasFastFinish\(lcSession\)/)
    // A long run turned into a recovery run after a race keeps the stamp, so the one read of it asks both.
    expect(route).toContain("import { hasFastFinish } from '@/lib/analysis/sessionWords'")
    expect(route).not.toContain('lr_segment_pace')
  })
})

// COACH-NOTE-ABOVE-CEILING-WORDS-01: "85% above zone ceiling" is a share of the run, and notes said "ran 85% hot".
describe('time over the ceiling reaches the model as words', () => {
  const at = (pct: number) => buildDailyCoachNotePrompt({
    ...base, weeksToRace: 9, todaySessionType: 'easy', todayZoneLabel: 'Zone 2', todayDistanceKm: 8,
    lastSession: { daysAgo: 1, dayName: 'Sunday', type: 'easy', verdict: 'off_target', hrAboveCeilingPct: pct, rpe: null, fatigueTag: null },
  })
  it('🔴 no percentage reaches the prompt, examples included', () => {
    for (const pct of [16, 23, 38, 50, 66, 85, 99, 100]) expect(at(pct), `${pct}`).not.toMatch(/\d\s?(%|percent)/i)
  })
  it('the words match the share, at each edge', () => {
    const word = (n: number) => overCeiling(n).match(/over the zone ceiling for (.+) of the run/)![1]
    expect([20.1, 39.9, 40, 59.9, 60, 89.9, 90, 100].map(word))
      .toEqual(['part', 'part', 'about half', 'about half', 'most', 'most', 'nearly all', 'nearly all'])
  })
  it('🔴 a run inside the drift line is not mentioned, in praise or blame', () => {
    for (const pct of [0, 16, 20]) expect(at(pct)).not.toMatch(/last session:.*ceiling/i)
    expect(at(20.1)).toMatch(/last session:.*over the zone ceiling for part of the run/i)
  })
})
