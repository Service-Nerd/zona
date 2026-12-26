// LOG-OFFPLAN-02 + LOG-ONE-INTENTION-01 — one way to say "I ran" (2026-09-27).
//
// Founder, on his own device: *"We have a Log manually CTA. Do we actually need
// that? … It doesn't make that clear."* Collins had filed the same thing in
// September: *"'Match a run' and 'Log manually' are the same intention — I did
// this run — differing only in whether we can find the data."*
//
// ⚠️ THE ARMS HERE PROTECT TWO DIFFERENT KINDS OF THING and both matter:
//   • a CORRECTNESS property — an off-plan run must never write a completion;
//   • a VOCABULARY property — one intention, one verb, one button.
// The first is silent if it breaks (a phantom completion looks exactly like a
// real one). The second is loud but keeps coming back.

import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import { execSync } from 'node:child_process'
import path from 'node:path'
import { resolveAutoMatch, sessionDateFor } from '@/lib/analysis/sessionAutoMatch'

const ROOT = path.resolve(__dirname, '../..')
const blank = (m: string) => m.replace(/[^\n]/g, '')
const strip = (src: string) => src
  .replace(/\/\*[\s\S]*?\*\//g, blank)
  .replace(/\{\/\*[\s\S]*?\*\/\}/g, blank)
  .replace(/^[ \t]*\/\/.*$/gm, '')
// 🔴 DASHBOARD-SCREEN-EXTRACT-02 — this guard had `DashboardClient.tsx` HARDCODED as
// its whole population, and the code it watches moved into `components/dashboard/`.
// A single-file read would then have gone VACUOUSLY GREEN: no hits, because nothing
// it looks for is in the file any more. Six guards were in this position after the
// extraction, and every one of them was correct until the day the file changed shape.
// The population is now the hub PLUS everything lifted out of it.
const DASH = execSync("git ls-files 'app/dashboard/DashboardClient.tsx' 'components/dashboard/*.tsx'",
  { encoding: 'utf8' }).trim().split('\n').filter(f => f && !f.includes('.test.'))
  .map(f => strip(fs.readFileSync(path.join(ROOT, f), 'utf8'))).join('\n')

const NONE = { linked: new Set<string>(), settledOn: () => true }

describe('LOG-OFFPLAN-02 — an off-plan run writes the activity log and NOTHING else', () => {
  it('🔴 the off-plan branch never writes a completion or a score', () => {
    // 🔴 THE SILENT FAILURE THIS HOLDS SHUT. `session_completions` is keyed
    // `(user_id, week_n, session_day)` and the save path resolves
    // `sessionKey ?? todayKey`, so a completion written from an off-plan log
    // would mark a PRESCRIBED session done because the runner went for an extra
    // run — or invent one on a rest day. A phantom completion is invisible: it
    // looks exactly like a real one to every consumer.
    const i = DASH.indexOf('if (offPlan) {')
    expect(i, 'the off-plan branch is gone').toBeGreaterThan(-1)
    const branch = DASH.slice(i, DASH.indexOf('if (accumulate) {', i))
    expect(branch).toContain('/api/health/ingest')
    expect(branch, 'an off-plan run has no session to complete').not.toContain('upsertCompletion')
    expect(branch, 'an off-plan run has no prescription to be scored against')
      .not.toContain('/api/analyse-run')
  })

  it('🔴 it AWAITS the ingest — here the ingest IS the record', () => {
    // On the session path the completion is durable and the ingest supplements
    // it, so fire-and-forget loses enrichment. Here a dropped call loses the run
    // and looks identical to never having logged it.
    const i = DASH.indexOf('if (offPlan) {')
    const branch = DASH.slice(i, DASH.indexOf('if (accumulate) {', i))
    expect(branch).toMatch(/const res = await authedFetch\('\/api\/health\/ingest'/)
    expect(branch, 'a failed ingest must not report success').toContain('if (!res.ok)')
  })

  it('🔴 its manualUuid is unique per RUN, not deterministic per session', () => {
    // The session path uses `manual-w{n}-{day}` deliberately, so a re-log
    // upserts the same row. Reusing that here would make a second off-plan run
    // on the same day silently overwrite the first.
    const i = DASH.indexOf('if (offPlan) {')
    const branch = DASH.slice(i, DASH.indexOf('if (accumulate) {', i))
    // DATA-DUPLICATE-RUN-01: still unique per run, but minted once per open of the sheet, so a retry of one save
    // reuses its key instead of storing the run twice.
    expect(branch).toMatch(/manualUuid:\s+offPlanKey,/)
    expect(DASH).toMatch(/useState\(\(\) => `manual-offplan-\$\{Date\.now\(\)\}/)
  })

  it('🔴 a rest day has a log control at all — it had none', () => {
    // `showSessionHero = isRunDay || isStrengthDay`, so the whole session block
    // never rendered on a rest day: 4 of 7 days on a 3-day plan.
    expect(DASH).toMatch(/onLogRun=\{\(\) => setShowOffPlanLog\(true\)\}/)
    expect(DASH, 'the modal must be opened in off-plan mode').toMatch(/showOffPlanLog && \(/)
    const modal = DASH.slice(DASH.indexOf('{showOffPlanLog && ('), DASH.indexOf('{showOffPlanLog && (') + 420)
    expect(modal, 'off-plan mode must be on').toMatch(/\boffPlan\b/)
    expect(modal, 'an off-plan run has no session key').toMatch(/sessionKey=\{null\}/)
  })

  it('"a run" on a rest day, never "this run" — there is no session to point at', () => {
    expect(DASH).toContain('Log a run')
  })
})

describe('LOG-ONE-INTENTION-01 — one intention, one verb, one button', () => {
  it('🔴 no live "Log manually" string survives anywhere', () => {
    expect(DASH, '"manually" names OUR plumbing, not the runner\'s act')
      .not.toContain('Log manually')
  })

  it('🔴 "Match a run" is gone — it was the same intention wearing another name', () => {
    expect(DASH).not.toContain('Match a run')
  })

  it('🔴 Today offers ONE log button, and it is "Log this run"', () => {
    expect(DASH).toContain('Log this run')
    expect(DASH, '"session" is the engine\'s noun; the runner ran')
      .not.toContain('Log this session')
  })

  it('🔴 the no-match path goes STRAIGHT to manual entry — the tap count cannot get worse', () => {
    // The condition the whole collapse turned on. A "we could not find a run"
    // screen would tax the runner whose runs never reach HealthKit (ADR-011 §5)
    // for OUR failure to find them.
    const i = DASH.indexOf('if (todayAutoMatch) {')
    expect(i, 'Today stopped branching on the match').toBeGreaterThan(-1)
    const handler = DASH.slice(i, i + 700)
    expect(handler, 'no match must open manual entry directly').toContain('setShowManualLog(true)')
  })

  it('🔴 manual entry is still REACHABLE from the picker — it moved, it was not deleted', () => {
    expect(DASH).toContain('Enter it manually')
  })

  it('🔴 MATCH-LIST-WINDOW-01 — no component rolls its own link-pool window', () => {
    // The gate above counts `findMatchCandidates` and was GREEN throughout the
    // defect it was written to prevent, because the second answer did not use that
    // symbol — it was hand-rolled DATE ARITHMETIC inside SessionPopupInner:
    //   fiveDaysBefore.setDate(fiveDaysBefore.getDate() - 5)
    // asymmetric -5/+0 days, no distance component, parallel to the matcher's
    // +/-2 days + 0.75-1.40 ratio. A second answer to one question, and the arm
    // above could not see it. **A gate that greps one SYMBOL cannot hold an
    // INTENT** — this arm holds the intent.
    // ⚠️ EXEMPT BY NAME, WITH ITS REASON — not a blanket skip, which is a hole one
    // boolean wide. `startOfToday.getDate() - 1` builds the RELATIVE-TIME DISPLAY
    // string ("this morning" / "yesterday" / "3d ago"), which is ADR-015's territory
    // and not a data window: nothing is selected or excluded by it. Written as the
    // EXACT expression, so `getDate() - 2` — or the same shape under any other
    // variable — still fails. The first run of this arm flagged it, which is how the
    // over-broad version was caught before it was trusted green.
    const DISPLAY_RELATIVE_TIME = 'startOfToday.getDate() - 1'
    const pool = (DASH.replace(DISPLAY_RELATIVE_TIME, '').match(/getDate\(\)\s*-\s*\d+/g) ?? [])
    expect(pool,
      'date-window arithmetic in the dashboard tree. The link pool is owned by ' +
      '`isInLinkPool` in lib/analysis/sessionMatch.ts — import it, do not re-derive it.',
    ).toEqual([])
    // ...and the owner is actually reached, so the arm above cannot pass vacuously
    // by the picker having no window at all.
    expect(DASH, 'the picker must use the pool owner').toContain('isInLinkPool')
    expect(DASH, 'the picker must use the ranking owner').toContain('rankLinkCandidates')
  })

  it('🔴 ONE owner answers "which run is this" — no parallel classifier', () => {
    // The twelve lines were about to be copied into TodayScreen. The tier order
    // written three times, the deload cadence in five places, `sumWeeklyKm` by
    // hand in six — this repo's most expensive duplication class.
    const calls = (DASH.match(/findMatchCandidates/g) ?? []).length
    expect(calls, 'findMatchCandidates belongs to sessionAutoMatch.ts alone').toBe(0)
    expect((DASH.match(/resolveAutoMatch\(/g) ?? []).length).toBeGreaterThanOrEqual(2)
  })
})

describe('resolveAutoMatch — the owner', () => {
  it('🔴 returns null for "we do not know", never throws', () => {
    expect(resolveAutoMatch(null, '2026-09-21', 'mon', [], NONE)).toBeNull()
    expect(resolveAutoMatch({}, undefined, 'mon', [{}], NONE)).toBeNull()
    expect(resolveAutoMatch({}, '2026-09-21', undefined, [{}], NONE)).toBeNull()
    expect(resolveAutoMatch({}, '2026-09-21', 'mon', [], NONE)).toBeNull()
  })

  // 🔴 THE ARM THIS DESCRIBE BLOCK WAS MISSING, AND THE REASON IT MATTERED.
  //
  // Every assertion above returns NULL, so all four passed against a function that
  // could not match anything at all — they would pass against `() => null`. And it was
  // not hypothetical: `resolveAutoMatch` lazily did
  // `require('@/lib/coaching/sessionMatch')` inside a try/catch, the aliased require
  // threw under `environment: 'node'`, the catch swallowed it, and **this owner
  // returned null for every input in this harness** while `findMatchCandidates`
  // reported `confidence: 'high'` on the same data. Found 2026-10-08 while gating
  // `LOG-UPDATE-SILENT-RELINK-01`; the require became a static import (no circularity
  // existed, verified) and the catch went with it.
  //
  // ⚠️ Same class as `invariant:liveness`: a rule nothing can WAKE is unproven, not
  // proven. A guard suite that only ever asserts the guards proves the guards.
  it('🥇 CAN ACTUALLY MATCH — the liveness arm, so null never passes vacuously again', () => {
    const run = {
      id: 'run-A', type: 'Run', sport_type: 'Run',
      start_date: '2026-10-07T13:45:00.000Z', distance: 9880, moving_time: 3667,
    }
    // Week starting Monday 2026-10-05, `wed` → 2026-10-07. Same weekday, 8 km planned
    // against 9.88 km actual (ratio 1.235, inside the 0.75–1.40 band).
    const m = resolveAutoMatch({ type: 'easy', distance_km: 8, label: 'Easy run' }, '2026-10-05', 'wed', [run], NONE)
    expect(m).not.toBeNull()
    expect(m!.confidence).toBe('high')
    expect((m!.activity as { id: string }).id).toBe('run-A')
  })

  it('and it declines a run that is nowhere near the session', () => {
    // The other half of liveness: it must still say no. Five days out is outside the
    // ±2 day window `findMatchCandidates` uses.
    const faraway = {
      id: 'run-B', type: 'Run', sport_type: 'Run',
      start_date: '2026-10-12T13:45:00.000Z', distance: 9880, moving_time: 3667,
    }
    expect(resolveAutoMatch({ type: 'easy', distance_km: 8 }, '2026-10-05', 'wed', [faraway], NONE)).toBeNull()
  })

  // 🔴 AUTOMATCH-MOVED-DATE-01 — a session MOVED from Monday to Saturday carries key 'mon' (its
  // completion key) and rawDate = Saturday. It must be matched against Saturday's run.
  it('🔴 a moved session is matched on the day it now sits, not the day it came from', () => {
    const satRun = { id: 'run-S', type: 'Run', sport_type: 'Run', start_date: '2026-10-10T08:30:00.000Z', distance: 9880, moving_time: 3667 }
    const moved = { type: 'easy', distance_km: 8, label: 'Easy run', key: 'mon', rawDate: new Date(2026, 9, 10).toISOString() }
    const m = resolveAutoMatch(moved, '2026-10-05', 'mon', [satRun], NONE)
    expect(m, 'matched against Monday, five days away').not.toBeNull()
    expect((m!.activity as { id: string }).id).toBe('run-S')
    // And the run on the day it LEFT is not offered for it.
    const monRun = { ...satRun, id: 'run-M', start_date: '2026-10-05T08:30:00.000Z' }
    expect(resolveAutoMatch(moved, '2026-10-05', 'mon', [monRun], NONE)).toBeNull()
  })
  it('a path with no rawDate still falls back to the week start + day key', () => {
    const run = { id: 'run-A', type: 'Run', sport_type: 'Run', start_date: '2026-10-07T13:45:00.000Z', distance: 9880, moving_time: 3667 }
    expect(resolveAutoMatch({ type: 'easy', distance_km: 8 }, '2026-10-05', 'wed', [run], NONE)).not.toBeNull()
  })

  it('offsets the session date by its day key', () => {
    expect(sessionDateFor('2026-09-21', 'mon')!.getDate()).toBe(21)
    expect(sessionDateFor('2026-09-21', 'sun')!.getDate()).toBe(27)
    expect(sessionDateFor('', 'mon')).toBeNull()
  })
})
