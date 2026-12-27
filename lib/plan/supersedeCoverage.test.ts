// PLAN-WEEK-COLLISION-01 — the mechanical guard.
//
// `supersede.test.ts` proves the STAMP works. It cannot prove that every READ
// honours it, and a single unfiltered week-keyed read re-opens the defect on
// that surface alone — silently, because a stale completion looks exactly like
// a real one. There were 45 candidate sites across 18 files when this shipped;
// nobody is going to remember the rule on the 46th.
//
// So: a rule that holds only while someone remembers is not a rule. This walks
// the source and fails the build.
//
// ⚠️ FALSIFICATION-TESTED. `npm run verify` is only worth something if this can
// go red — see the final describe block, which builds a deliberately-unfiltered
// chain and asserts the classifier catches it. A guard that cannot fail is the
// decorative-config class this repo has shipped before.

import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { WEEK_KEYED_TABLES } from '../supabase/supersedeWeekKeyedRows'

const ROOT = join(__dirname, '..', '..')
const SCAN_DIRS = ['app', 'lib']

/** Reads/writes that deliberately do NOT filter, each with the argument for it.
 *  An entry here is a DECISION, not a TODO. */
/**
 * 🔴 AN ENTRY IS SCOPED TO ITS TABLE, NOT ITS FILE (ACT-TRIAL-AT-FIRST-READ-01 review, 2026-11-11).
 * Matching per-FILE meant exempting one read exempted every week-keyed chain in that file —
 * **thirteen of them in `DashboardClient.tsx`** — so an entry argued for one table silently
 * covered twelve others. `table` is required on every new entry; the one legacy entry without
 * one is marked.
 */
const ALLOWED: { file: string; table?: string; why: string }[] = [
  {
    file: 'lib/supabase/fetchAnalysedRuns.ts',
    table: 'run_analysis',
    why: 'Joined to runs by RUN id, never by week: a run done on an earlier plan is still one of the runner\'s last '
       + 'similar runs, and its zone share is a discipline field (§71 Am. 1). COHORT-IN-ZONE-WRONG-BAND-01.',
  },
  {
    file: 'lib/supabase/fetchAnalysedRuns.ts',
    table: 'session_completions',
    why: 'Joined to runs by RUN id. A replaced row\'s week is read from the plan archived after it, never the live one '
       + '(typedRuns.ts). PRERUN-BAND-TYPE-UNUSED-01.',
  },
  // app/api/delete-account/route.ts was allowlisted here with the reason
  // "deletes every row for the user regardless of plan". IT DID NOT. It named
  // three tables out of twenty-four and there was no foreign key behind it, so
  // twenty-one tables survived every deletion (DB-USER-PURGE-01, 2026-09-23).
  // The entry is gone rather than reworded because the route now names NO
  // table: deletion is an ON DELETE CASCADE in the schema, so there is no chain
  // here to exempt. Coverage moved to `npm run check:db`, which asks the
  // database instead of trusting a sentence in an allowlist.
  {
    file: 'lib/supabase/detectReframeTier.ts',
    why: 'Counts how much history exists on a runner to choose the reframe data tier. That is a LIFETIME measure — a previous plan\'s logs are still signal about this runner, not noise.',
  },
  // ACT-TRIAL-AT-FIRST-READ-01 (2026-11-11). Two sites, one question, and the filter would be
  // the DEFECT here rather than the fix.
  {
    file: 'lib/trial.ts',
    table: 'run_analysis',
    why: 'Takes the EARLIEST run_analysis row to decide when the trial clock started. A LIFETIME '
       + 'question — "has this runner ever been shown what the product does" — which cannot '
       + 'un-happen. A race change supersedes every row, so filtering would lose their first '
       + 'read, jump the window to the CAP and bring an ALREADY-EXPIRED TRIAL BACK '
       + 'between day 15 and day 30. Only runs while TRIAL_STARTS_AT_FIRST_READ is on.',
  },
  // ACT-TRIAL-AT-FIRST-READ-01 wiring (2026-11-12). The two crons that say what day of the
  // trial it is now ask the owner, and the owner's question is a LIFETIME one. Same argument as
  // `lib/trial.ts` above, at two more sites; ⚠️ both reads are inside
  // `if (TRIAL_STARTS_AT_FIRST_READ)`, so neither runs today.
  {
    file: 'app/api/email/send-trial/route.ts',
    table: 'run_analysis',
    why: 'Takes each candidate\'s EARLIEST run_analysis row to decide when their trial clock '
       + 'started. A race change supersedes every row, so filtering would lose a first read, '
       + 'jump that runner to the 30-day cap and bring an ALREADY-EXPIRED TRIAL BACK — then mail '
       + 'them about it. The emails COUNT reads with the filtered owner (lib/ops/runRead.ts); '
       + 'this read asks a different question and must not share its definition.',
  },
  {
    file: 'app/api/push/send-trial-insight/route.ts',
    table: 'run_analysis',
    why: 'The same first-read question, for the push that fires on a trial day number. ⚠️ Scoped '
       + 'to that ONE read: the insight BODY further down the same file reads run_analysis '
       + 'FILTERED, correctly, because it renders a verdict the runner can still open. Two reads '
       + 'of one table in one file with opposite filters is the reason this allowlist is scoped '
       + 'per TABLE and why that is still not tight enough on its own.',
  },
  {
    file: 'app/dashboard/DashboardClient.tsx',
    table: 'run_analysis',
    why: 'The client mirror of the same first-read query, exempt for the same reason. ⚠️ Scoped '
       + 'to that ONE read: every other week-keyed read in this file is filtered, and this '
       + 'allowlist is per-FILE, so a future unfiltered read here would be silently covered. '
       + 'Checked 2026-11-11 — the file has one unfiltered week-keyed read and this is it.',
  },
]

function walk(dir: string): string[] {
  const out: string[] = []
  for (const e of readdirSync(dir)) {
    if (e === 'node_modules' || e === '.next' || e.startsWith('.')) continue
    const p = join(dir, e)
    if (statSync(p).isDirectory()) out.push(...walk(p))
    else if (/\.(ts|tsx)$/.test(e) && !/\.test\.tsx?$/.test(e)) out.push(p)
  }
  return out
}

interface Chain { file: string; line: number; table: string; body: string }

/** Pull each `.from('<table>')` chain out of a file, following the leading-dot
 *  continuation lines that Supabase's builder produces. */
export function extractChains(src: string, file: string): Chain[] {
  const lines = src.split('\n')
  const chains: Chain[] = []
  for (let i = 0; i < lines.length; i++) {
    const table = WEEK_KEYED_TABLES.find(t => lines[i].includes(`from('${t}')`))
    if (!table) continue
    const buf = [lines[i]]
    let j = i + 1
    // Follow builder continuations AND the comment lines interleaved between
    // them. The first cut stopped at the first comment, which truncated the
    // chain and made a correctly-filtered read look unfiltered — a guard that
    // reports the right answer for the wrong reason is one nobody trusts.
    while (j < lines.length && /^\s*(\.|\/\/|\/\*|\*)/.test(lines[j])) buf.push(lines[j++])
    chains.push({ file, line: i + 1, table, body: buf.join('\n') })
  }
  return chains
}

export type Verdict = 'write' | 'run-keyed' | 'needs-filter' | 'filtered'

/** THE RULE, in one place so the test and the falsification case share it. */
export function classify(body: string): Verdict {
  if (/\.(upsert|insert|delete|update)\(/.test(body)) return 'write'
  // A read that resolves a RUN, not a WEEK. Must NOT be filtered: `run_analysis`
  // is UNIQUE (user_id, apple_health_uuid), so hiding a superseded row makes the
  // caller believe none exists and the follow-up insert hits the constraint.
  if (/\.eq\('(apple_health_uuid|strava_activity_id|manual_uuid)'/.test(body)) return 'run-keyed'
  if (body.includes('superseded_at')) return 'filtered'
  return 'needs-filter'
}

const files = SCAN_DIRS.flatMap(d => walk(join(ROOT, d)))
const allChains = files.flatMap(f =>
  extractChains(readFileSync(f, 'utf8'), f.slice(ROOT.length + 1)))

describe('every week-keyed read honours superseded_at', () => {
  it('found chains to check (the scanner itself is alive)', () => {
    expect(allChains.length).toBeGreaterThan(20)
  })

  it('every allowlist entry but the one legacy exemption names its TABLE', () => {
    // Per-FILE matching meant exempting one read exempted all 13 week-keyed chains in
    // DashboardClient. `reframeTier.ts` predates the scoping and has a single chain, so it is
    // the one entry allowed to omit it; anything new must say which table it is arguing for.
    const unscoped = ALLOWED.filter(a => a.table == null).map(a => a.file)
    expect(unscoped, 'a new allowlist entry must name its table, or it exempts the whole file')
      .toEqual(['lib/supabase/detectReframeTier.ts'])
  })

  it('no unfiltered week-keyed read outside the argued allowlist', () => {
    const offenders = allChains
      .filter(c => classify(c.body) === 'needs-filter')
      .filter(c => !ALLOWED.some(a => c.file === a.file && (a.table == null || a.table === c.table)))
      .map(c => `${c.file}:${c.line} (${c.table})`)

    expect(
      offenders,
      `Unfiltered read of a week-keyed table. \`week_n\` is a WITHIN-PLAN coordinate, so ` +
      `without \`.is('superseded_at', null)\` this surface shows the PREVIOUS plan's rows ` +
      `(PLAN-WEEK-COLLISION-01). Add the filter, or add an argued entry to ALLOWED in this file.\n` +
      offenders.join('\n'),
    ).toEqual([])
  })

  it('every allowlist entry still exists and still carries a reason', () => {
    for (const a of ALLOWED) {
      expect(a.why.length, `${a.file} needs a reason, not a TODO`).toBeGreaterThan(40)
      expect(files.some(f => f.endsWith(a.file)), `${a.file} is allowlisted but gone`).toBe(true)
    }
  })
})

// ── Falsification. A guard that cannot go red is decoration. ────────────────
describe('the guard can fail', () => {
  it('catches an unfiltered week-keyed read', () => {
    const bad = `.from('session_completions')\n  .select('week_n')\n  .eq('user_id', uid)`
    expect(classify(bad)).toBe('needs-filter')
  })

  it('passes a filtered read', () => {
    const good = `.from('session_completions')\n  .select('week_n')\n  .eq('user_id', uid)\n  .is('superseded_at', null)`
    expect(classify(good)).toBe('filtered')
  })

  it('does not demand a filter on a write', () => {
    expect(classify(`.from('session_completions').upsert({ x: 1 })`)).toBe('write')
  })

  it('does not demand a filter on a run-keyed lookup', () => {
    const run = `.from('run_analysis').select('week_n').eq('user_id', uid).eq('apple_health_uuid', u)`
    expect(classify(run)).toBe('run-keyed')
  })

  it('the extractor follows multi-line builder chains', () => {
    const src = `const x = sb\n  .from('run_analysis')\n  .select('*')\n  .eq('user_id', u)\nconst y = 1`
    const [c] = extractChains(src, 'x.ts')
    expect(c.body).toContain(".eq('user_id', u)")
    expect(c.body).not.toContain('const y')
  })
})
