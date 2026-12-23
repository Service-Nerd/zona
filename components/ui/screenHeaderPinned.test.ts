import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { execSync } from 'node:child_process'

// BACK-ARROW-TITLE-COLLIDE-01 — a pushed screen pins its header (Design Board, 2026-09-29).
//
// 🔴 THE DEFECT, AND WHY NO CHECK COULD HAVE FOUND IT. `ScreenHeader`'s `sticky` prop
// defaulted to FALSE and was passed on exactly TWO surfaces — `Your plan` and `Your coach`
// — **both tab roots, which have no back arrow and therefore cannot collide with one.**
// Every screen that COULD collide had never pinned. So a 44px opaque disc at x 16–60 sat
// on top of a 26px/800 title whose text box also starts at x 16, and "Your zones" rendered
// as "ur zones". The founder found it on a device, in a screenshot he took for something
// else entirely.
//
// ⚠️ IT IS NOT THAT THEY OVERLAP, IT IS WHERE. A disc over a card edge is what
// `--shadow-card` exists for. A disc stopping on the second character of a word reads as a
// rendering fault. `.pinned-chrome` is `--bg` with an edge that appears on scroll, so
// content passing beneath disappears AT A LINE rather than AT A CURVE, MID-WORD.

/** 🔴 COMMENTS STRIPPED. This gate's FIRST run flagged `ScreenHeader.tsx` itself, because
 *  the prop's own doc comment contains the words `sticky={false}` while explaining how to
 *  opt out. NINTH time a check in this repo has matched a comment, and the second today.
 *  The owner file is also excluded outright: it DECLARES the prop, it does not use it. */
const code = (src: string): string =>
  src.replace(/\/\*[\s\S]*?\*\//g, '').split('\n')
     .filter(l => !l.trim().startsWith('//') && !l.trim().startsWith('*')).join('\n')

const OWNER = 'components/ui/ScreenHeader.tsx'

const UI = (): string[] =>
  execSync("git ls-files 'app/**/*.tsx' 'app/*.tsx' 'components/**/*.tsx' 'components/*.tsx'",
    { encoding: 'utf8' })
    .trim().split('\n').filter(f => f && !f.includes('.test.') && f !== OWNER)

/** ⚠️ EVERY OPT-OUT, NAMED, WITH ITS REASON. An unexplained `sticky={false}` is how the
 *  default got stuck pointing the wrong way in the first place. */
const NOT_PINNED: Record<string, string> = {
  'components/marketing/TabbedPhone.tsx':
    'phone MOCKUPS on the marketing homepage. A sticky header inside a fake phone pins to ' +
    'the PAGE, not to the mockup, and would slide out of the device frame as the page scrolls.',
}

describe('BACK-ARROW-TITLE-COLLIDE-01 — pushed screens pin their header', () => {
  it('scans a real corpus (an empty sweep is not a pass)', () => {
    expect(UI().length, 'ui files').toBeGreaterThan(50)
  })

  it('🔴 the default is PINNED, because the screens that can collide never passed the prop', () => {
    const src = readFileSync('components/ui/ScreenHeader.tsx', 'utf8')
    expect(src, 'the sticky default flipped back to false').toMatch(/sticky\s*=\s*true/)
    expect(src, 'the default must not be false').not.toMatch(/sticky\s*=\s*false\s*,/)
  })

  it('🔴 EXHAUSTIVE: every sticky={false} is declared, and every declaration is used', () => {
    // Both directions, so neither a silent new opt-out nor a stale name survives.
    const optedOut = UI().filter(f => /sticky=\{false\}/.test(code(readFileSync(f, 'utf8'))))
    const declared = Object.keys(NOT_PINNED)
    const undeclared = optedOut.filter(f => !declared.includes(f))
    expect(undeclared,
      'a screen opted out of a pinned header with no reason on the page:\n' + undeclared.join('\n'))
      .toEqual([])
    const stale = declared.filter(f => !optedOut.includes(f))
    expect(stale, 'declared as not-pinned but no longer opts out — delete the row:\n' + stale.join('\n'))
      .toEqual([])
    for (const [f, why] of Object.entries(NOT_PINNED)) {
      expect(why.length, `${f}'s reason is too thin to be a reason`).toBeGreaterThan(40)
    }
  })

  it('🔴 no screen pairs a back control with a header that scrolls', () => {
    // THE ARM FOR THE ACTUAL COLLISION. A file that renders both a back control and a
    // ScreenHeader must not opt that header out — that pairing IS the defect.
    const offenders: string[] = []
    for (const f of UI()) {
      const src = readFileSync(f, 'utf8')
      if (!/<(Floating)?BackButton\b/.test(src)) continue
      if (!/<ScreenHeader\b/.test(src)) continue
      if (/sticky=\{false\}/.test(code(src))) offenders.push(f)
    }
    expect(offenders,
      'a floating 44px disc will pass over this screen\'s title:\n' + offenders.join('\n'))
      .toEqual([])
  })

  it('🔴 the five hand-rolled-title screens pin too, via ONE owner not five copies', () => {
    // Amendment 3 (Wroblewski): *"or we will find them in a screenshot in a week."* These
    // could not be reached by the `ScreenHeader` default because their title is hand-rolled
    // inside the scrolling content block. Doing them as five bespoke edits would have made
    // five copies of one pattern — this repo's single most-recorded defect.
    // ⚠️ FOUR, NOT FIVE: `RedeemCodeScreen.tsx` was the fifth and was DELETED 2026-11-14
      // (REDEEM-SCREEN-UNREACHABLE-01 — unreachable since CHARITY-CODE-CONTROL-01 retired the
      // Supabase code field for Apple's redemption sheet). The ruling it encodes is unchanged.
    const HAND_ROLLED = [
      'app/dashboard/UpgradeScreen.tsx',
      'app/dashboard/FounderNoteScreen.tsx',
      'app/dashboard/BenchmarkUpdateScreen.tsx',
      'components/shared/FaqScreen.tsx',
    ]
    for (const f of HAND_ROLLED) {
      const src = code(readFileSync(f, 'utf8'))
      expect(src, `${f} must pin its arrow`).toContain('<PinnedBackHeader')
      expect(src, `${f} still floats its arrow over its own title`)
        .not.toContain('<FloatingBackButton')
    }
    // ONE owner. A hand-rolled band on any of them is the copy this arm exists to stop.
    for (const f of HAND_ROLLED) {
      const src = code(readFileSync(f, 'utf8'))
      expect(src, `${f} hand-rolled a pinned band instead of using the owner`)
        .not.toContain('pinned-chrome')
    }
  })

  it('🔴 the owner is the only place the band is built', () => {
    // `.pinned-chrome` legitimately appears on the two group-pinned screens and the wizard,
    // which predate this owner. What must not grow is a SIXTH hand-rolled band.
    const builders = UI().filter(f => /pinned-chrome/.test(code(readFileSync(f, 'utf8'))))
    const ALLOWED = [
      'components/shared/PinnedBackHeader.tsx',
      'components/ui/ScreenHeader.tsx',
      'app/dashboard/DashboardClient.tsx',      // post-run group
      'components/shared/SessionHeader.tsx',    // run and strength session group (STRENGTH-SESSION-V2-01)
      'app/dashboard/GeneratePlanScreen.tsx',   // wizard step group
      'components/dashboard/MeScreen.tsx',      // DeleteAccountScreen group
      'components/dashboard/SupportScreen.tsx',
      // STRENGTH-GUIDED-SESSION-01 (Design Board 2026-10-28 F): no back arrow by ruling (Back at the bottom, End session
      // at the top), so the owner, which always draws one, cannot build this band.
      'components/dashboard/StrengthGuidedSession.tsx',
    ]
    const extra = builders.filter(f => !ALLOWED.includes(f))
    expect(extra, 'a new hand-rolled pinned band — use PinnedBackHeader:\n' + extra.join('\n'))
      .toEqual([])
  })

  it('⚖️ the two surfaces pin DIFFERENTLY, and the divergence is RULED not drifted', () => {
    // SITE-HEADER-EDGE-01 (Design Board, 2026-10-01). The item was filed as a disagreement
    // between two surfaces — the website's header carries its edge permanently, the app's
    // reveals one on scroll. It is not a disagreement: `ui-patterns.md` § Marketing Site
    // Chrome forbids the marketing header a scroll listener and client JS (SLT, Wood), and
    // a scroll-revealed edge needs both. The board ruled DON'T SHIP on converging them.
    //
    // 🔴 SO THIS ARM HOLDS A DIVERGENCE OPEN, which is the opposite of what a consistency
    // check usually does, and it is the point: without it the next person tidies the two
    // together and silently overturns a ruling. A convergence now has to delete this test.
    const site = readFileSync('components/marketing/SiteHeader.tsx', 'utf8')
    expect(site, 'the site header lost its permanent edge')
      .toMatch(/borderBottom:\s*'1px solid var\(--line\)'/)
    expect(code(site), 'the site header must stay a server component: no client JS')
      .not.toMatch(/'use client'|useState|useEffect|useScrolledContainer|usePathname/)

    const css = readFileSync('app/globals.css', 'utf8')
    const base = /\.pinned-chrome\s*\{([^}]*)\}/.exec(css)?.[1] ?? ''
    expect(base, "the app's edge must start transparent, or the header jumps 1px on first scroll")
      .toMatch(/border-bottom:\s*1px solid transparent/)
    expect(css, "the app's edge must arrive on SCROLLED, with the chrome token")
      .toMatch(/\.pinned-chrome--scrolled\s*\{[^}]*var\(--chrome-edge\)/)

    // The record itself. A divergence nobody can cite is the thing that got "fixed".
    const doc = readFileSync('docs/canonical/ui-patterns.md', 'utf8')
    expect(doc, 'the ruled divergence is not in the pattern doc')
      .toMatch(/The two surfaces pin DIFFERENTLY, on purpose/)
    expect(site, 'SiteHeader does not say why it differs — which is how this item happened')
      .toMatch(/SITE-HEADER-EDGE-01/)
    expect(css, 'globals.css does not say why the website differs')
      .toMatch(/SITE-HEADER-EDGE-01/)
  })

  it('the marketing mockups are genuinely still opted out (the website must not move)', () => {
    // Consumer check, app AND website. Flipping a shared default changes the homepage, and
    // that is the one surface where pinning is actively wrong.
    const src = readFileSync('components/marketing/TabbedPhone.tsx', 'utf8')
    expect((src.match(/sticky=\{false\}/g) ?? []).length, 'both mockup headers stay unpinned')
      .toBe(2)
  })
})

// 🔴 PLAN-CHANGE-HEADER-01 (Design Board 2026-10-22, 6t-l). BACK-ARROW-FLOAT-03: "a header GROUP pins; only a LONE
// arrow floats". The Adjust screen floated an arrow over a title that scrolled away, and the confirm screen had both in
// the flow; both became pushed screens in SAVE-PATTERN-01, after the header rulings, and nothing stopped it. So a file
// may import FloatingBackButton only when it is declared here as a lone-arrow surface (no screen title of its own).
describe('PLAN-CHANGE-HEADER-01 — a floating arrow is only ever a LONE arrow', () => {
  const LONE_ARROW: Record<string, string> = {
    'app/dashboard/GeneratePlanScreen.tsx': 'the refusal view has no title; its arrow is the only chrome (BACK-ARROW-FLOAT-03)',
  }
  const files = execSync('git ls-files components app', { encoding: 'utf8' }).split('\n')
    .filter(f => /\.tsx$/.test(f) && !/\.test\./.test(f) && !/-preview\//.test(f) && !/FloatingBackButton\.tsx$/.test(f))
  const users = files.filter(f => /<FloatingBackButton\b/.test(code(readFileSync(f, 'utf8'))))
  it('every FloatingBackButton user is a declared lone-arrow surface, and every declaration is still used', () => {
    expect(users.filter(f => !LONE_ARROW[f]), 'a floating arrow beside a title: use ScreenHeader (pinned, arrow inside)').toEqual([])
    expect(Object.keys(LONE_ARROW).filter(f => !users.includes(f)), 'declared but no longer floats: delete the row').toEqual([])
  })
  it('the plan-change journey pins its headers, as Strength setup does', () => {
    for (const f of ['components/shared/ModifyPlanSheet.tsx', 'components/shared/ChangeConfirm.tsx']) {
      expect(code(readFileSync(f, 'utf8')), f).toMatch(/<ScreenHeader\b[^>]*onBack=/)
    }
  })
})
