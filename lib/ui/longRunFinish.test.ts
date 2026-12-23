import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { longRunFinishLine } from './longRunFinish'

describe('MP-LONGRUN-HEADER-01', () => {
  it('states the finish pace in the reader\'s units', () => {
    expect(longRunFinishLine('5:53–6:14 /km', 'km')).toBe('Finish at 5:53–6:14 /km')
    expect(longRunFinishLine('5:53–6:14 /km', 'mi')).toBe('Finish at 9:28–10:02 /mi')
  })
  it('no segment, no line', () => {
    expect(longRunFinishLine(undefined, 'km')).toBeNull()
    expect(longRunFinishLine('', 'km')).toBeNull()
  })
  it('every producer of lr_segment_pace runs it at the finish, so "Finish at" is true', () => {
    const src = readFileSync('lib/engine/planner/longRunPlace.ts', 'utf8')
    const producers = (src.match(/lr_segment_pace:/g) ?? []).length
    const finals = (src.match(/`Final \$\{/g) ?? []).length
    expect(producers).toBe(2)
    expect(finals).toBe(producers)
  })
  it('the Today card and the session screen both read it', () => {
    for (const f of ['components/dashboard/TodayScreen.tsx', 'components/dashboard/SessionPopupInner.tsx']) {
      expect(readFileSync(f, 'utf8')).toMatch(/longRunFinishLine\(/)
    }
    // That the field survives the trip to both screens is `todayRunCard.markup.test.ts`'s spread arm.
  })
})
