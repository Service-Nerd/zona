// BROWSER-PLAN-WRITES-01 (ARCH-ENG-016) — "The browser never writes `plan_json`."
//
// The population is every client module: a file whose first statement is 'use client', plus
// everything under `components/` (rendered in the browser whether or not it says so). In it:
//  1. no call to `savePlanForUser` (the server's writer; the browser goes through `/api/plan/save`),
//  2. no write to the `plans` table through a Supabase client,
//  3. a migrate-on-read fetch (one passing a gist or legacy plan) must hand over `saveMigrated`, or
//     `fetchPlanWithVersion` would persist the migrated plan with the browser's client.
import { describe, expect, it } from 'vitest'
import { execSync } from 'child_process'
import { readFileSync } from 'fs'
import { join } from 'path'

const ROOT = join(__dirname, '..')

function stripComments(t: string): string {
  return t.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').map(l => l.replace(/(^|[^:'"`])\/\/.*$/, '$1')).join('\n')
}

const CLIENT = execSync("git ls-files 'app' 'components' 'lib'", { cwd: ROOT, encoding: 'utf8' })
  .trim().split('\n')
  .filter(f => /\.(ts|tsx)$/.test(f) && !f.includes('.test.'))
  .filter(f => f.startsWith('components/') || /^\s*['"]use client['"]/.test(readFileSync(join(ROOT, f), 'utf8')))

describe('BROWSER-PLAN-WRITES-01 — the browser never writes plan_json', () => {
  it('the population is real, and includes the dashboard', () => {
    expect(CLIENT.length).toBeGreaterThan(50)
    expect(CLIENT).toContain('app/dashboard/DashboardClient.tsx')
  })

  it('no client module calls savePlanForUser', () => {
    const hits = CLIENT.filter(f => /\bsavePlanForUser\s*\(/.test(stripComments(readFileSync(join(ROOT, f), 'utf8'))))
    expect(hits).toEqual([])
  })

  it('no client module writes the plans table', () => {
    const hits = CLIENT.filter(f => /from\(\s*['"]plans['"]\s*\)[\s\S]{0,120}?\.(upsert|update|insert|delete)\s*\(/
      .test(stripComments(readFileSync(join(ROOT, f), 'utf8'))))
    expect(hits).toEqual([])
  })

  it('a migrate-on-read fetch from the browser hands over its saver', () => {
    const bad: string[] = []
    for (const f of CLIENT) {
      const t = stripComments(readFileSync(join(ROOT, f), 'utf8'))
      for (const m of Array.from(t.matchAll(/fetchPlan(?:WithVersion|ForUser)\s*\(/g))) {
        const call = t.slice(m.index!, m.index! + 600)
        if (/gistUrl|legacyPlanJson/.test(call) && !/saveMigrated/.test(call)) bad.push(f)
      }
    }
    expect(bad).toEqual([])
  })
})
