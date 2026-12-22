// MANUAL-LOG-SAME-DATE-01 — a manual log is written to the session the runner chose (2026-12-22).
//
// Today's "Log this run" shows for today AND past days, and gates on
// `completions[selectedCompletionKey]`. The modal it opens was handed
// `selectedSession.today ? key : null`, written when the button showed on today only.
// For a past day the null key fell back to the modal's `todayKey`, while `sessionDate`
// stayed the selected day's: Monday's run, logged on Friday, completed FRIDAY's session
// and left Monday open. Production, 2026-12-22: 9 manual logs across 4 runners carry
// exactly that signature (key = the day it was logged, date = an earlier day).
//
// Node environment, so these read the call sites, each bounded to its own element.

import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import { execSync } from 'node:child_process'
import path from 'node:path'

const ROOT = path.resolve(__dirname, '../..')
// ONE left-to-right pass, so a `/*` inside a whole-line `//` comment (a path like `lib/plan/*`)
// is consumed with its line and cannot open a block (the two-pass reader blanked 405 lines,
// CLAUDE.md § strip-comments). Line numbers are kept.
const strip = (src: string) => src.replace(
  /\{\/\*[\s\S]*?\*\/\}|^[ \t]*\/\/.*$|\/\*[\s\S]*?\*\//gm,
  m => m.replace(/[^\n]/g, ''),
)

/** Every `<ManualRunModal …/>` in product code, found by grep, never listed. */
const CALLS = execSync("git grep -l '<ManualRunModal' -- app components", { encoding: 'utf8' })
  .trim().split('\n')
  .filter(f => f && !f.includes('.test.') && !f.startsWith('app/copy-preview/'))
  .flatMap(f => {
    const src = strip(fs.readFileSync(path.join(ROOT, f), 'utf8'))
    const out: { file: string; el: string }[] = []
    for (let i = src.indexOf('<ManualRunModal'); i >= 0; i = src.indexOf('<ManualRunModal', i + 1)) {
      out.push({ file: f, el: src.slice(i, src.indexOf('/>', i) + 2) })
    }
    return out
  })
const sessionCalls = CALLS.filter(c => !/\boffPlan\b/.test(c.el))
const keyOf = (el: string) => /sessionKey=\{([^}]*)\}/.exec(el)?.[1].trim() ?? null

describe('MANUAL-LOG-SAME-DATE-01 — a manual log lands on the chosen session', () => {
  it('finds every session-log call site (an empty population passes every arm below)', () => {
    expect(sessionCalls.map(c => c.file).sort()).toEqual([
      'components/dashboard/SessionPopupInner.tsx',
      'components/dashboard/TodayScreen.tsx',
    ])
  })

  it('every call site passes a plain key: no condition decides whether it is the session or nothing', () => {
    for (const c of sessionCalls) {
      const k = keyOf(c.el)
      expect(k, `${c.file}: no sessionKey`).not.toBeNull()
      // a ternary `?` (not `?.` / `??`), `&&`, or anything naming today
      expect(k, c.file).not.toMatch(/\?(?![.?])|&&|today/i)
    }
  })

  it("Today's modal writes to the key its \"Log this run\" button gates on", () => {
    const today = strip(fs.readFileSync(path.join(ROOT, 'components/dashboard/TodayScreen.tsx'), 'utf8'))
    const btn = today.indexOf('Log this run')
    // The gate is the `!completions[KEY]?.status` that decides whether the button renders,
    // the last one before the button's own `<Button`, not the payload inside its onClick.
    const open = today.lastIndexOf('<Button', btn)
    const gate = today.lastIndexOf('!completions[', open)
    expect(gate, 'the button\'s completion gate').toBeGreaterThan(0)
    const gateKey = /^!completions\[([A-Za-z_]+)\]\?\.status/.exec(today.slice(gate, open))![1]
    const call = sessionCalls.find(c => c.file.endsWith('TodayScreen.tsx'))!
    expect(keyOf(call.el)).toMatch(new RegExp(`^${gateKey}\\b`))
  })
})
