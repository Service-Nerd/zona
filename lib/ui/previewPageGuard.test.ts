import { describe, it, expect } from 'vitest'
import { execSync } from 'node:child_process'

/**
 * PREVIEW-PAGE-UNGUARDED-01 — a `/*-preview` page 404s in production, or it is declared.
 *
 * 🎯 The `/*-preview` routes are design harnesses: a route per surface so a pattern can be LOOKED
 * at without a runner, a plan or an auth session. Several of their headers say why in as many
 * words — *"a surface nobody can see does not get reviewed, it gets approved"*. They carry
 * `if (process.env.NODE_ENV === 'production') notFound()`: in a production build the condition is
 * true and the route 404s; in dev it is false and the page renders.
 *
 * ⚠️ **14 of 18 carried it before this brick; 17 of 18 do now.** The first draft of this header said
 * *"the fourteen"* of the present state, which was the pre-brick number (code review).
 *
 * 🔴 EXCEPT FOUR OF EIGHTEEN DID NOT, AND `middleware.ts` DOES NOT GATE `-preview` EITHER — the
 * string does not appear in it, and its matcher runs `updateSession` on everything. So the
 * production deployment served those routes to anyone who typed the path. Found 2026-12-03 while
 * registering client components that reach the plan engine: `app/sheet-preview/page.tsx` is one of
 * them, so it was **a public production route whose page reaches `ruleEngine`, `invariants` and the
 * zod schema.**
 *
 * ⚠️ AND THE GUARD DOES NOT FIX THAT HALF — stated because the first draft of this header implied
 * it did (code review, 2026-12-03). `notFound()` closes the ROUTE. The page is still compiled and
 * its chunk still emitted: after this change the production build still writes
 * `.next/static/chunks/app/sheet-preview/page-*.js`. **404-ing a route does not take its code out
 * of the deployment.** That half is `BUNDLE-BOUNDARY-INERT-01`'s `CLIENT_REACH_BASELINE` and
 * ADR-027 § B7 decision 3's browser door, and `sheet-preview`'s entry there stays.
 *
 * ⚠️ `zones-preview`'s own comment said *"Dev only; 404s in production"* and the page carried no
 * guard at all. **A comment is not the work**, and this file is the difference.
 *
 * 📐 WHY A GATE AND NOT JUST THE THREE GUARDS: 4 of 18 is the rate at which a hand-added guard gets
 * forgotten, and a preview page is added by hand every time somebody needs to see a surface. The
 * guards are one line each; this is the deliverable.
 */

/** The expression the others already use. Matched exactly: a near-miss is not this guard. */
const GUARD = "process.env.NODE_ENV === 'production'"

/**
 * Every tracked page, with COMMENTS BLANKED by `scripts/lib/strip-comments.py` — the repo's single
 * owner of that reader, line numbers preserved.
 *
 * 🔴 THE FIRST CUT GREPPED RAW SOURCE, SO A COMMENTED-OUT GUARD PASSED. Falsified by code review:
 * replacing `nav-preview`'s guard with `// TODO restore: if (process.env.NODE_ENV === 'production')
 * notFound()` left this suite at **4 passed**. That is `HOOK-RGBA-COMMENTS-01`, and it is **the
 * third time in three days I have shipped it** — after `clientBundleBoundary` and `engineIndex` —
 * with the stripper sitting in the repo for exactly this.
 * ⚠️ Its declared blind spot stands: a regex ending in `//` cuts the rest of that line. No page
 * here holds one, and a false BLANK fails this gate loudly rather than passing it quietly.
 */
const STRIPPED: Map<string, string> = (() => {
  const files = execSync('git ls-files app', { encoding: 'utf8' })
    .trim().split('\n').filter(f => /\/page\.tsx$/.test(f))
  // One call for all of them, not one per file.
  const out = execSync(`python3 -I scripts/lib/strip-comments.py --stream ${files.join(' ')}`,
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  const lines = new Map<string, string[]>()
  for (const line of out.split('\n')) {
    const m = /^([^:]+):(\d+):([\s\S]*)$/.exec(line)
    if (!m) continue
    const f = m[1] as string
    if (!lines.has(f)) lines.set(f, [])
    ;(lines.get(f) as string[]).push(m[3] as string)
  }
  const joined = new Map<string, string>()
  for (const [f, ls] of Array.from(lines)) joined.set(f, ls.join('\n'))
  return joined
})()

/**
 * The population is "a dev harness page", and it took TWO goes to get right.
 *
 * 🔴 KEYING IT ON THE `-preview` NAME ALONE MISSED ONE (code review): `app/sticky-probe/page.tsx`
 * says *"a dev-only WebKit probe, not a product surface"*, carries the identical guard, and
 * removing that guard left this suite green. **A naming convention is not a property.**
 *
 * 🔴 AND MY FIRST FIX FOR THAT WAS CIRCULAR, CAUGHT BY ITS OWN MUTATION. I made membership
 * *"a `-preview/` route **or any page carrying the guard**"* and wrote, in this very comment, that
 * a harness *"cannot leave the population by dropping its guard"*. That is true of a `-preview`
 * route and **false of the only page the clause existed for**: strip `sticky-probe`'s guard and it
 * stops matching either half, drops out, and the gate goes green again. **A population defined by
 * the property it is checking cannot catch that property being removed** — the same shape as a
 * register keyed on a count, one day earlier.
 *
 * 🔑 So a harness that is not named `-preview` is DECLARED, by hand, and its membership does not
 * depend on the guard it is supposed to have.
 */
const HARNESS_PAGES: readonly string[] = [
  // Dev-only, not named `-preview`, and therefore invisible to the name rule.
  'app/sticky-probe/page.tsx',
]
const PREVIEW_PAGES = Array.from(STRIPPED.keys())
  .filter(f => /-preview\//.test(f) || HARNESS_PAGES.includes(f))
  .sort()

/**
 * 🔴 ONE PAGE IS DELIBERATELY REACHABLE IN PRODUCTION, AND FINDING THAT OUT IS WHY THIS FILE HAS AN
 * EXEMPTION LIST RATHER THAN A FLAT RULE.
 *
 * `guide-preview` exists so a guide can be READ BEFORE IT IS PUBLISHED: the SLT ruling is *"Claude
 * drafts, the founder reads every word before it ships"*, and the publish gate holds the guides hub
 * at 404 until there are three — *"both are right and together they made the draft unreadable"*
 * (W-01). Guarding it would 404 it in the only environment where it is needed.
 *
 * ⚠️ It was ALSO one of the four this item filed as unguarded, because the filing grepped for
 * `notFound()` and found its `if (guides.length === 0) notFound()` — a DATA check counted as a
 * production guard. **Two numbers in that item were wrong and both understated: 18 pages not 17,
 * 4 unguarded not 3.** Re-measuring before building is what turned one of them into a DON'T.
 */
const EXEMPT: ReadonlyArray<{ page: string; why: string; proof: string }> = [
  {
    page: 'app/guide-preview/page.tsx',
    why: 'W-01: read a guide before the publish gate opens. Guarding it defeats its only purpose.',
    // The property that makes production reachability SAFE, so the exemption is checkable rather
    // than merely asserted: it must not compete with the real page in search.
    proof: 'robots:',
  },
]

describe('PREVIEW-PAGE-UNGUARDED-01 — a preview route 404s in production, or says why not', () => {
  it('the population is real and includes the nested one', () => {
    // 18 on 2026-12-03. The floor sits just under live, per CLAUDE.md: the item that filed this
    // counted 17 because its glob was `app/*-preview/page.tsx`, which cannot see a nested route.
    expect(PREVIEW_PAGES.length, `only ${PREVIEW_PAGES.length} preview pages found — the glob broke`)
      .toBeGreaterThan(15)
    expect(PREVIEW_PAGES, 'a nested preview route must be in the population')
      .toContain('app/coach-preview/full/page.tsx')
  })

  it('🔴 every preview page 404s in production, unless it is declared with a reason', () => {
    const exempt = new Set(EXEMPT.map(e => e.page))
    const bare = PREVIEW_PAGES.filter(p => {
      if (exempt.has(p)) return false
      const src = STRIPPED.get(p) as string
      return !(src.includes(GUARD) && src.includes('notFound()'))
    })
    expect(bare, bare.length
      ? `A PREVIEW ROUTE IS SERVED IN PRODUCTION.\n${bare.map(p => `  ${p}`).join('\n')}\n\n`
        + `Add to the component body, as the other ${PREVIEW_PAGES.length - EXEMPT.length} do:\n`
        + `    if (${GUARD}) notFound()\n\n`
        + '⚠️ Or, if it is MEANT to be reachable, declare it in EXEMPT with the reason and the\n'
        + 'property that makes it safe. middleware.ts does not gate -preview, so there is no\n'
        + 'second layer catching this.'
      : 'ok').toEqual([])
  })

  it('an EXEMPT entry is still real, and still justified', () => {
    const stale: string[] = []
    for (const e of EXEMPT) {
      if (!PREVIEW_PAGES.includes(e.page)) { stale.push(`${e.page}: not a preview page any more — drop it`); continue }
      const src = STRIPPED.get(e.page) as string
      // A page that has GAINED the guard is no longer an exemption; leaving it listed would let a
      // future removal of that guard pass in silence (the stale-exemption shape `noEmDashApp`
      // records, where an exemption outlived the thing it exempted).
      if (src.includes(GUARD)) stale.push(`${e.page}: now carries the guard — drop it from EXEMPT`)
      // And the stated reason must still hold: reachable in production is only safe while it is
      // noindex, so the exemption is bound to a property rather than to prose.
      if (!src.includes(e.proof)) stale.push(`${e.page}: no longer carries \`${e.proof}\` — its exemption rested on that`)
    }
    expect(stale, stale.length ? `PREVIEW EXEMPTION IS STALE.\n${stale.join('\n')}` : 'ok').toEqual([])
  })

  it('a declared HARNESS_PAGES entry is still a real page', () => {
    // A hand-declared list rots. If the file goes or is renamed, the declaration must go with it,
    // or the population silently shrinks by one and nothing says so.
    const gone = HARNESS_PAGES.filter(f => !STRIPPED.has(f))
    expect(gone, gone.length ? `HARNESS_PAGES names a page that is not there: ${gone.join(', ')}` : 'ok')
      .toEqual([])
  })

  it('the guard it checks for is the one the others actually use', () => {
    /**
     * ⚠️ AN ARM THAT MATCHES NOTHING PASSES VACUOUSLY. If `GUARD` were misspelled, the arm above
     * would report every page as unguarded (loud) — but the EXEMPT arm would report the exemption
     * as "now carries the guard" (quiet, and wrong). So assert the pattern is live against the
     * population it was derived from.
     */
    const guarded = PREVIEW_PAGES.filter(p => (STRIPPED.get(p) as string).includes(GUARD))
    // ⚠️ `- EXEMPT.length`, never a hardcoded `- 3`: at three exemptions the literal failed
    //    `15 > 15` and blamed GUARD drift that had not happened (code review).
    expect(guarded.length, `the GUARD string matches ${guarded.length} pages — it has drifted from the code`)
      .toBe(PREVIEW_PAGES.length - EXEMPT.length)
  })
})
