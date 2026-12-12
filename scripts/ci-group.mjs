#!/usr/bin/env node
/* CI-VERIFY-CHAIN-SPLIT-01 — run ONE slice of `verify:ci`, so CI can run the slices side by side.
 *
 * `package.json → verify:ci` stays the single owner of WHAT must pass (CI-CHAIN-OWNER-01: a
 * hand-listed copy in the workflow drifted four times). This file owns only WHERE each step runs.
 * A step not named in `GROUP_OF` lands in `static` by default, so a new step on the chain runs
 * in CI with no edit here; a name in `GROUP_OF` that is no longer on the chain is refused.
 *
 * Unlike the `&&` chain, a group runs EVERY step and reports every failure, then exits 1.
 *
 *   node scripts/ci-group.mjs list          → JSON { group: [steps] }
 *   node scripts/ci-group.mjs run <group>   → runs that group's steps
 *   CI_SHARD=2/4 … run test                 → the vitest suite, shard 2 of 4
 *
 * CI_GROUP_PACKAGE and CI_GROUP_OF (JSON) override the package.json path and the slice map —
 * for the falsification suite only.
 */
import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

// Balanced on the per-step times of run 97e8bc73 (32.6 min sequential): the test suite is
// 17.3 min and is sharded; verify:sweep 3.9, check:clock 3.7, verify:strength 1.7,
// audit:plans 0.9, review:cohort 0.6. Everything unnamed is ~3 min in total.
/** @type {Record<string, string>} */
export const GROUP_OF = {
  test: 'test',
  'verify:sweep': 'engine-a',
  'audit:plans': 'engine-a',
  'review:cohort': 'engine-a',
  'verify:invariants': 'engine-a',
  'verify:matrix': 'engine-a',
  'verify:rules': 'engine-a',
  'verify:coaching': 'engine-a',
  'check:clock': 'engine-b',
  'verify:strength': 'engine-b',
  'verify:strength:dose': 'engine-b',
}
export const DEFAULT_GROUP = 'static'

/** @param {string} script @returns {string[]} */
export function chainSteps(script) {
  return script.split('&&').map(s => s.trim())
    .map(s => /^npm run ([\w:-]+)$/.exec(s)?.[1])
    .filter(Boolean)
}

export function readChain(pkgPath = process.env.CI_GROUP_PACKAGE ?? join(ROOT, 'package.json')) {
  const scripts = JSON.parse(readFileSync(pkgPath, 'utf8')).scripts ?? {}
  return chainSteps(scripts['verify:ci'] ?? '')
}

/**
 * Every chain step in exactly one group, in chain order. Throws on a stale `GROUP_OF` name.
 * @param {string[]} chain @param {Record<string, string>} [groupOf] @returns {Record<string, string[]>}
 */
export function groupSteps(chain, groupOf = GROUP_OF) {
  if (chain.length === 0) throw new Error('verify:ci has no `npm run` steps — refusing to report an empty split as a pass')
  const stale = Object.keys(groupOf).filter(s => !chain.includes(s))
  if (stale.length) throw new Error(`GROUP_OF names steps not on verify:ci: ${stale.join(', ')}`)
  /** @type {Record<string, string[]>} */
  const groups = {}
  for (const step of chain) (groups[groupOf[step] ?? DEFAULT_GROUP] ??= []).push(step)
  return groups
}

function run(group) {
  const groupOf = process.env.CI_GROUP_OF ? JSON.parse(process.env.CI_GROUP_OF) : GROUP_OF
  const groups = groupSteps(readChain(), groupOf)
  const steps = groups[group]
  if (!steps) {
    console.error(`✗ unknown group '${group}'. Groups: ${Object.keys(groups).join(', ')}`)
    process.exit(2)
  }
  const shard = process.env.CI_SHARD
  const failed = []
  for (const step of steps) {
    const args = ['run', step]
    if (step === 'test' && shard) args.push('--', `--shard=${shard}`)
    console.log(`\n━━ ${group}: npm ${args.join(' ')}`)
    const t0 = Date.now()
    const r = spawnSync('npm', args, { stdio: 'inherit', cwd: process.cwd() })
    const secs = ((Date.now() - t0) / 1000).toFixed(1)
    const ok = r.status === 0
    console.log(`━━ ${ok ? '✓' : '✗'} ${step} (${secs}s${ok ? '' : `, exit ${r.status ?? r.signal}`})`)
    if (!ok) failed.push(step)
  }
  console.log(`\n${group}: ${steps.length - failed.length}/${steps.length} passed`)
  if (failed.length) {
    console.error(`✗ failed: ${failed.join(', ')}`)
    process.exit(1)
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [cmd, group] = process.argv.slice(2)
  if (cmd === 'list') console.log(JSON.stringify(groupSteps(readChain()), null, 2))
  else if (cmd === 'run' && group) run(group)
  else { console.error('usage: ci-group.mjs list | run <group>'); process.exit(2) }
}
