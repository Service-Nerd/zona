// ui-patterns § 10, *Changes to later weeks* (Design Board 2026-12-26).
import { describe, it, expect } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { createElement } from 'react'
import { readFileSync } from 'node:fs'
import PendingAdjustmentBanner from './PendingAdjustmentBanner'
import type { LaterLongRun } from '@/lib/engine/client'

const run = (km: number) => ({ type: 'easy', role: 'long_run', distance_km: km }) as LaterLongRun['before']
const row = (weekN: number, date: string, a: number, b: number): LaterLongRun => ({ weekN, day: 'sun', date, before: run(a), after: run(b) })
const card = (laterLongRuns?: LaterLongRun[]) => renderToStaticMarkup(createElement(PendingAdjustmentBanner, {
  onConfirm: () => {}, onRevert: () => {}, laterLongRuns, children: 'Words.',
  sessionsBefore: [null, null, null, null, null, null, run(17)], sessionsAfter: [null, null, null, null, null, null, run(13)],
}))
const text = (html: string) => html.replace(/<[^>]+>/g, '|').replace(/\|+/g, '|')

describe('the later long runs on the change card', () => {
  it('🔴 lists every one with its date, under its own heading, after this week', () => {
    const many = [row(9, '2027-01-03', 22, 19), row(11, '2027-01-17', 22, 21.5), row(12, '2027-01-24', 27, 25), row(13, '2027-01-31', 30, 29), row(14, '2027-02-07', 31, 30)]
    const t = text(card(many))
    for (const s of ['|3 Jan|22km|→|19km|', '|17 Jan|22km|→|21.5km|', '|24 Jan|27km|→|25km|', '|31 Jan|30km|→|29km|', '|7 Feb|31km|→|30km|']) expect(t).toContain(s)
    expect(t.indexOf('long run 13km')).toBeLessThan(t.indexOf('Later long runs'))
    expect(card(many)).not.toMatch(/and \d+ more|<details/)
  })
  it('one run is singular, and a change to this week alone has no heading', () => {
    expect(text(card([row(9, '2027-01-03', 22, 19)]))).toContain('|Later long run|')
    expect(card()).not.toContain('Later long run')
    expect(card([])).not.toContain('Later long run')
  })
  it('🔴 both screens that ask pass the later runs in', () => {
    for (const f of ['components/dashboard/TodayScreen.tsx', 'app/dashboard/DashboardClient.tsx'])
      expect(readFileSync(f, 'utf8').match(/laterLongRuns=\{laterLongRunsOf\(adjustment\.trigger_detail\)\}/g), f).toHaveLength(1)
  })
})
