import { describe, it, expect } from 'vitest'
import { readFileSync, mkdtempSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { groupSteps, chainSteps as runnerChainSteps, GROUP_OF, DEFAULT_GROUP } from '../../scripts/ci-group.mjs'

// CI-CHAIN-OWNER-01 — EVERY STEP IN `verify` RUNS IN CI, OR SAYS WHY NOT.
//
// 🔴 WHAT THIS COST. `.github/workflows/verify.yml` used to enumerate the chain's
// steps by hand. On 2026-09-15 someone noticed three were missing, added them,
// and wrote the cause into the file: "this file was never updated, because it
// enumerates steps individually rather than calling the chain." By 2026-10-02
// FOUR were missing again, and two of them — `review:cohort` and `audit:plans` —
// had never run in CI once, since either script existed.
//
// `review:cohort` is the coaching cohort ratchet. It had been red on main for
// over nine days, against a baseline that was HAND-EDITED instead of regenerated:
// one cell written as 16.9 where the engine produced 16.7, carrying forward a
// drift that was already in the file. Nothing caught it. It was found by a human
// typing the full command — the one act this workflow exists to make unnecessary.
//
// ⚠️ A HAND-COPIED LIST IS THE DEFECT, NOT THE OMISSION. Fixing the list again
// would be the third round of the same repair. So `verify:ci` is now the single
// owner of what must pass, CI calls it, and this test is what stops the two
// drifting: a step added to `verify` alone fails the build.
//
// ⚠️ WHAT IT CANNOT CHECK: whether a step PASSES on a runner. Adding a step to CI
// can fail for environment reasons (no git identity, a slower clock, a missing
// binary) that no local test can see. That is what the first push after this
// commit is for, and the workflow change is one line to revert.

const ROOT = join(__dirname, '..', '..')
const WORKFLOW = join(ROOT, '.github', 'workflows', 'verify.yml')

/**
 * Steps a `npm run a && npm run b` chain runs, in order.
 * Anything that is not an `npm run <script>` link (a bare command, an env
 * assignment) is ignored — those are not chain steps and have no CI equivalent.
 */
function chainSteps(script: string): string[] {
  return script
    .split('&&')
    .map(s => s.trim())
    .map(s => /^npm run ([\w:-]+)$/.exec(s)?.[1])
    .filter((s): s is string => !!s)
}

function scripts(): Record<string, string> {
  return JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).scripts
}

/** Every `npm run <script>` the workflow invokes, from its `run:` lines. */
function ciInvokes(): Set<string> {
  const yml = readFileSync(WORKFLOW, 'utf8')
  const out = new Set<string>()
  for (const m of Array.from(yml.matchAll(/^\s*(?:- )?run: *npm run ([\w:-]+)/gm))) out.add(m[1]!)
  return out
}

/**
 * The `verify` job's matrix, read from a BOUNDED region (its `include:` list up to its `steps:`),
 * never the whole file — the scorecard and build jobs must not be able to satisfy it.
 */
function matrixSlices(): { groups: string[]; shards: string[]; runner: boolean } {
  const yml = readFileSync(WORKFLOW, 'utf8')
  const job = /\n  verify:\n([\s\S]*?)\n  [\w-]+:\n/.exec(yml)?.[1] ?? ''
  const include = /include:\n([\s\S]*?)\n    steps:/.exec(job)?.[1] ?? ''
  return {
    groups: Array.from(include.matchAll(/group: *([\w-]+)/g), m => m[1]!),
    shards: Array.from(include.matchAll(/shard: *(\d+\/\d+)/g), m => m[1]!),
    runner: /run: node scripts\/ci-group\.mjs run \$\{\{ matrix\.group \}\}/.test(job),
  }
}

/**
 * The ONLY steps allowed out of `verify:ci`, each with the reason, because an
 * exemption without a reason is just a shorter list — which is the defect.
 */
const CI_EXEMPT: Record<string, string> = {
  'check:slow':
    'Compares wall-clock test durations against a locally-recorded baseline, so it is '
    + 'machine-dependent by construction. A loaded runner would trip it for reasons that have '
    + 'nothing to do with the code, and a gate that cries wolf gets ignored. Its own header '
    + 'says it cannot measure CI.',
}

describe('CI runs the whole verify chain (CI-CHAIN-OWNER-01)', () => {
  // ⚠️ VACUITY FIRST. An empty population passes every other arm in this file,
  // and this repo has shipped that green tick more than once. Rename `verify`,
  // reshape the chain, or move the workflow and this fails rather than going
  // quiet.
  it('can read both chains and the workflow at all', () => {
    const s = scripts()
    expect(chainSteps(s.verify ?? '').length).toBeGreaterThan(1)
    expect(chainSteps(s['verify:ci'] ?? '').length).toBeGreaterThan(5)
    expect(ciInvokes().size).toBeGreaterThan(0)
  })

  it('leaves no step of `verify` out of `verify:ci` without a written reason', () => {
    const s = scripts()
    const ci = new Set(chainSteps(s['verify:ci'] ?? ''))
    const missing = chainSteps(s.verify ?? '')
      .filter(step => step !== 'verify:ci')
      .filter(step => !ci.has(step) && !(step in CI_EXEMPT))
    expect(missing).toEqual([])
  })

  // The inverse arm, and the one that rots. A step that leaves `verify`
  // entirely leaves a stale exemption behind, which reads as a considered
  // decision about something that no longer exists.
  it('carries no stale exemption', () => {
    const s = scripts()
    const inVerify = new Set([
      ...chainSteps(s.verify ?? ''),
      ...chainSteps(s['verify:ci'] ?? ''),
    ])
    expect(Object.keys(CI_EXEMPT).filter(k => !inVerify.has(k))).toEqual([])
  })

  it('states a real reason for every exemption', () => {
    for (const [step, why] of Object.entries(CI_EXEMPT)) {
      expect(why.length, `${step} needs a reason, not a placeholder`).toBeGreaterThan(40)
    }
  })

  // 🔴 THE ARM THAT WOULD HAVE CAUGHT THE NINE DAYS. Covered either by CI calling `verify:ci`
  // itself, or (since CI-VERIFY-CHAIN-SPLIT-01) by the slice runner covering every step.
  it('actually runs every step of `verify:ci`', () => {
    if (ciInvokes().has('verify:ci')) return
    const chain = chainSteps(scripts()['verify:ci'] ?? '')
    const groups = groupSteps(chain)
    const placed = Object.values(groups).flat()
    expect(placed.slice().sort(), 'every chain step in some slice').toEqual(chain.slice().sort())
    expect(placed.length, 'and in exactly one').toBe(new Set(placed).size)
    const slices = matrixSlices()
    expect(slices.runner, 'the matrix job must invoke the slice runner').toBe(true)
    expect(Array.from(new Set(slices.groups)).sort(), 'the matrix runs every slice the runner defines, and no other')
      .toEqual(Object.keys(groups).sort())
  })

  // CI-VERIFY-CHAIN-SPLIT-01 — the parts of the split that `groupSteps` cannot see.
  describe('the parallel split (CI-VERIFY-CHAIN-SPLIT-01)', () => {
    it('the runner and this test read the chain identically', () => {
      const raw = scripts()['verify:ci'] ?? ''
      expect(runnerChainSteps(raw)).toEqual(chainSteps(raw))
    })

    it('the test shards cover 1..N of N, each once', () => {
      const shards = matrixSlices().shards
      expect(shards.length, 'the suite is sharded').toBeGreaterThan(0)
      const n = Number(shards[0]!.split('/')[1])
      expect(shards.slice().sort()).toEqual(Array.from({ length: n }, (_, i) => `${i + 1}/${n}`))
    })

    it('refuses a stale GROUP_OF name, and puts an unnamed step in the default slice', () => {
      const chain = chainSteps(scripts()['verify:ci'] ?? '')
      expect(() => groupSteps(chain, { ...GROUP_OF, 'no-such-step': 'engine-a' })).toThrow(/not on verify:ci/)
      expect(groupSteps([...chain, 'brand-new-step'])[DEFAULT_GROUP]).toContain('brand-new-step')
      expect(() => groupSteps([])).toThrow(/empty/)
    })

    it('the build still runs, in its own job', () => {
      expect(ciInvokes().has('build')).toBe(true)
    })

    // A slice runs EVERY step and fails if any did — the property `&&` lacked. Behavioural, not
    // a source read: a scratch package.json whose chain is pass · fail · pass.
    it('a slice reports every failure instead of stopping at the first', () => {
      const dir = mkdtempSync(join(tmpdir(), 'ci-group-'))
      const pkg = join(dir, 'package.json')
      writeFileSync(pkg, JSON.stringify({ scripts: {
        a: 'node -e "console.log(\'RAN-A\')"',
        b: 'node -e "process.exit(3)"',
        c: 'node -e "console.log(\'RAN-C\')"',
        'verify:ci': 'npm run a && npm run b && npm run c',
      } }))
      const r = spawnSync('node', [join(ROOT, 'scripts', 'ci-group.mjs'), 'run', DEFAULT_GROUP],
        { cwd: dir, env: { ...process.env, CI_GROUP_PACKAGE: pkg, CI_GROUP_OF: '{}' }, encoding: 'utf8' })
      const out = `${r.stdout}${r.stderr}`
      expect(out).toContain('RAN-A')
      expect(out, 'c must run after b fails').toContain('RAN-C')
      expect(out).toMatch(/failed: b\b/)
      expect(r.status).toBe(1)
    })
  })

  // 🔴 SCORECARD-UNGATED-01 (2026-11-30) — THE SCRIPTS CI MUST RUN THAT ARE NOT ON THE CHAIN.
  //
  // `scorecard` is ARCH-ENG-008's "never worse" ratchet and B5's exit criterion, and it runs as its
  // own parallel job rather than inside `verify:ci`. 📐 Its runner cost is **8m05s, measured on the
  // first run** — the ~170s local figure was never a sound basis for it (wall clock for nine
  // subprocesses under one `Promise.all` on ten cores, so the parallel time rather than the work),
  // and it happening to land near the first guess does not make the guess a measurement. The verify
  // job's last green run was 22m08s against a 35-minute cap, and `verify:ci` is an `&&` chain whose
  // early exit left nine days of main unchecked — either reason is enough to keep it out of that job.
  //
  // ⚠️ THAT PUTS IT OUTSIDE THE "verify:ci IS THE SINGLE OWNER" DOCTRINE, so it needs this arm. The
  // doctrine exists because a hand-listed step went missing FOUR TIMES; a job in a workflow is a
  // hand-listed step. Measured before wiring it: the scorecard had been exiting 1 for eight days
  // with nothing to say so, which is precisely what "not on any chain" buys.
  //
  // ⚠️ It checks INVOCATION, not that the job is correctly configured — a `runs-on` typo or a
  // missing `npm ci` is beyond what reading a YAML string can see. The first push after wiring is
  // what tests that, exactly as this file's header says of every CI change.
  const CI_ONLY: Record<string, string> = {
    scorecard:
      'ARCH-ENG-008\'s never-worse ratchet and B5\'s exit criterion. A separate parallel job, not a '
      + '`verify:ci` step: 8m05s on a runner (measured; the ~170s local figure was parallel wall clock '
      + 'on ten cores, not the work), the verify job already runs 22m08s against a 35-minute cap, and a '
      + 'parallel job still runs when the && chain exits early — the CI-CHAIN-OWNER-01 incident is the '
      + 'argument for that one.',
  }

  it('runs the scripts that are CI-only, and states why each is off the chain', () => {
    const invoked = ciInvokes()
    const absent = Object.keys(CI_ONLY).filter(k => !invoked.has(k))
    expect(absent, 'a CI-only script is in no workflow job — if the job was removed on purpose, '
      + 'remove it from CI_ONLY in the same commit and say why').toEqual([])
    for (const [step, why] of Object.entries(CI_ONLY)) {
      expect(why.length, `${step} needs a reason, not a placeholder`).toBeGreaterThan(40)
    }
    // Both directions: a CI-only entry that has since joined the chain is a stale exemption, the
    // same rot the arm above guards for CI_EXEMPT.
    const onChain = new Set(chainSteps(scripts()['verify:ci'] ?? ''))
    expect(Object.keys(CI_ONLY).filter(k => onChain.has(k)),
      'this script is on `verify:ci` now — drop it from CI_ONLY').toEqual([])
  })

  it('names a real npm script for every CI-only entry', () => {
    // A guard that pins a script name nothing defines would pass forever on a typo.
    const s = scripts()
    expect(Object.keys(CI_ONLY).filter(k => !(k in s))).toEqual([])
  })
})
