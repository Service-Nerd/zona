// BUTTON-INLINE-OVERRIDE-01 — a Button's own properties are not set at the call
// site (Design Board, founder device review 2026-09-27).
//
// **Founder, standing ask: "Lets ensure we are using shared where we can."**
//
// 📐 MEASURED THE DAY THIS SHIPPED: **35 of 143 `<Button>` instances (24.5%)
// overrode the component's own properties inline** — `padding` ×32,
// `borderRadius` ×25, `fontSize` ×23, and **`background` ×16, which is the one
// property the variant exists to own.** The sharpest single case was the
// wizard's Continue, a hybrid nothing in the system produces:
//
//   | | `.btn--regular` | wizard Continue |
//   |---|---|---|
//   | padding | `15px 20px` | `15px` |
//   | radius | `--radius-lg` | **`--radius-md`** — that is `compact`'s |
//   | font-size | `14px` | **`15px`** — exists nowhere in the scale |
//
// That is what "does not have our standardised CTAs" looks like in source.
//
// ── A DEBT REGISTER, NOT A SWEEP ──────────────────────────────────────────
// Converting 35 call sites in one pass would be a large visible change nobody
// has looked at, and several are legitimately load-bearing. So this follows the
// pattern this repo already uses (`SWEEP-BASELINE-01`, the liveness baseline):
// **known debt is recorded and frozen; anything NEW fails the build.**
//
// ⚠️ AND THE HONEST LIMIT, because CLAUDE.md requires it: **a declared reason is
// not a fixed problem.** This register makes the debt visible and stops it
// growing. It does not shrink it, and nothing here schedules that. The count
// below is the number to watch going down.
//
// ⚠️ `letterSpacing` / `textTransform` are NOT flagged. The uppercase-with-
// tracking CTA is a real treatment used deliberately, and `.btn`'s own header
// records that forcing sentence case on every button was measured and wrong.
// Flagging them would fire on correct work, and a gate that cries wolf gets
// switched off — recorded twice in this repo as equal to having no gate.

import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

const ROOT = path.resolve(__dirname, '../..')
const blank = (m: string) => m.replace(/[^\n]/g, '')
const strip = (src: string) => src
  .replace(/\/\*[\s\S]*?\*\//g, blank)
  .replace(/\{\/\*[\s\S]*?\*\/\}/g, blank)
  .replace(/^[ \t]*\/\/.*$/gm, '')

/** The properties `Button` + `globals.css` own. */
const OWNED = ['background', 'borderRadius', 'fontSize', 'padding', 'minHeight', 'height'] as const

/**
 * 🔴 FROZEN 2026-09-27. Lower a number when you convert a call site; never
 * raise one. A new entry here needs a reason in the commit message.
 *
 * 🔴 RESTATED 2026-10-14 — TEN NUMBERS WENT UP AND NOT ONE OF THEM IS A
 * REGRESSION. The reader above used to stop at the first `>`, which lives inside
 * `=>`, so every call site whose `style` followed an inline arrow handler counted
 * zero. Fixing it made **25 pre-existing overrides visible at once**: five files
 * understated, five with no entry at all.
 *
 * ⚠️ RAISING TEN NUMBERS IS EXACTLY WHAT LAUNDERING LOOKS LIKE, so it was
 * checked rather than asserted. The corrected reader run against the tree at the
 * FREEZE COMMIT (`4d405bc9`, 2026-09-27) totals **60**; this tree totalled **57**
 * before the Apply CTA below was paid and totals **56** after.
 * The debt is DOWN four over the period the register thought it was flat. Had
 * that comparison come back above 60, one of these numbers would be a real
 * regression hiding inside a reader fix, and the honest move would have been to
 * find it before touching a single figure here.
 *
 * ⚠️ WHAT THIS STILL DOES NOT PROVE: the register is keyed by FILE and counts
 * CALL SITES, so it cannot tell which site inside a file is which. The freeze
 * comparison is a total, not a per-site identity. A swap — one override paid and
 * a different one added in the same file — is invisible to both numbers.
 */
const BASELINE: Record<string, number> = {
  // ⚠️ ADDED 2026-09-27, hours after this register was frozen, and the reason is
  // required by the rule above. `BackButton`'s captioned form is ONE button
  // containing the shared circle span plus its label, so it must zero
  // `.btn--compact`'s `padding: 12px 16px` — that padding around a 44px circle
  // renders a 68px control where every other back arrow in the app is 44px.
  // 🥇 The gate caught its own author within hours of shipping, which is the
  // most useful thing it has done so far.
  // CTA-INLINE-PAINT-02: 1 → 0, NAMED, not paid: its zero padding is in NAMED_EXCEPTIONS.
  'components/shared/BackButton.tsx': 0,
  // 1 -> 3 (reader fix). Apple's black sign-in button plus two padding/font-size sites.
  'app/auth/login/page.tsx': 3,
  'app/dashboard/BenchmarkUpdateScreen.tsx': 1,
  // 🔴 21 → 15 + 6, AND THE TOTAL IS CONSERVED (DASHBOARD-SCREEN-EXTRACT-02).
  // Six screens left DashboardClient carrying their inline overrides with them:
  // AppleHealthConnectionRow 1 + CoachTeaser 2 + HRZonesSection 1 + ManualRunModal 2
  // = 6, and the hub falls 21 → 15. 15 + 6 = 21.
  //
  // ⚠️ THE ARITHMETIC IS THE POINT. A register keyed by FILE cannot tell a
  // relocation from new debt, so the only honest way to re-baseline it after a move
  // is to show the total is unchanged. If these numbers had summed to 22, one of
  // them would be a real regression hiding inside a refactor.
  // DASHBOARD-SCREEN-EXTRACT-03: 15 → 12 + 3 (MeScreen), and 12 + 3 = 15.
  // Second conserved redistribution in two phases. The arithmetic is the only thing
  // that distinguishes a relocation from new debt in a file-keyed register.
  // DASHBOARD-SCREEN-EXTRACT-04: 12 → 5 + 4 (SessionPopupInner) + 3 (TodayScreen),
  // and 5 + 7 = 12. THIRD conserved redistribution in three phases. Across the whole
  // extraction the hub went 21 → 5 and not one override was created or removed.
  // 5 -> 10 (reader fix). The hub's remaining five were all arrow-handler sites.
  'app/dashboard/DashboardClient.tsx': 9,
  // ZONE-RINGS-HEADING-01 (2026-10-31): the rings' tap wrapper MOVED here from DashboardClient (10 → 9), not a new override.
  'components/shared/RingsTapArea.tsx': 1,
  // 4 -> 12 (reader fix). THE LARGEST SINGLE BLIND SPOT: two thirds of this file's
  // overrides were invisible, every one of them behind an inline arrow handler.
  'components/dashboard/SessionPopupInner.tsx': 5,  // 8 → 5 RUN-ACTIONBAR-GROUND-01: the bar's buttons carry no overrides. ICON-ACTION-ROUTE-01 (2026-12-10): the inline escape links became ActionStrip buttons
  // 3 -> 4 (reader fix).
  'components/dashboard/TodayScreen.tsx': 3,   // 4 → 3: the recovery card's override is a plain secondary now (2026-10-18)
  // ME-BENCHMARK-DUP-01 (2026-09-29): 3 → 2. DEBT PAID, not a re-key — the duplicate
  // `Race benchmark` ghost Button was one of the three, so removing the door removed an
  // inline override with it. The stale arm is what demanded this number come down.
  // 🥇 1 → 0 on AppleHealthConnectionRow (CONNECTIONS-ROW-TWIN-01, 2026-10-07):
  // the chip's box and type moved INTO `.btn--inline-target`, where the
  // 2026-09-25 ruling put them, so the call site stopped re-declaring
  // `padding`/`fontSize`/`borderRadius` and its style prop is gone entirely.
  //
  // ⚠️ MeScreen HOLDS AT 2, AND I FIRST LOWERED IT TO 1 ON AN ASSUMPTION. Three
  // of the same properties came off the Strava Connect, but it still carries
  // `background: var(--strava)` — a NAMED partner-brand exception, not drift —
  // and the register counts a call site once however many properties it sets.
  // **Removing three of four overrides on a button moves this number by zero.**
  // The check caught the wrong figure immediately, which is the register working.
  // 2 -> 4 (reader fix). The two new ones are ghosts restating `background: none`.
  // CTA-INLINE-PAINT-02: 4 → 3, NAMED, not paid: the Strava paint is in NAMED_EXCEPTIONS.
  'components/dashboard/MeScreen.tsx': 3,
  'components/dashboard/AppleHealthConnectionRow.tsx': 0,
  'components/dashboard/CoachTeaser.tsx': 0,  // 2 → 0 COACH-KIT-CAUGHT-01: both upsell buttons went with the stale teaser (2026-10-31)
  'components/dashboard/HRZonesSection.tsx': 0,  // CTA-INLINE-PAINT-02 (B, paid): state by variant, not inline fill
  'components/dashboard/ManualRunModal.tsx': 2,
  // CHARITY-CODE-CONTROL-01 (2026-09-28): 4 -> 3. The step-one redeem door was deleted
  // and its replacement is `RedeemCodeLink`, which carries its own treatment, so one
  // hand-styled inline Button left this file for good.
  // CTA-INLINE-PAINT-02 (D, paid): 3 → 1. Continue and Use this plan are plain `regular` now; the free
  // teaser link keeps an inline `padding: 0` and `fontSize: '14px'` (species C: the 30 share no geometry,
  // so no text-control SIZE CLASS was authored, and the site stays counted).
  'app/dashboard/GeneratePlanScreen.tsx': 1,
  'components/shared/NotificationBell.tsx': 1,
  'components/shared/PendingAdjustmentBanner.tsx': 1,
  'components/training/PostRaceReshapeCard.tsx': 1,
  'components/training/RaceResultSheet.tsx': 1,
  'components/training/ReflectionInput.tsx': 1,
  // 🔴 FIVE FILES THAT HAD NO ENTRY AT ALL — allowed 0, carrying 6 between them,
  // and silent for the register's entire life. Not newly written: all five are
  // present at the freeze commit with the same counts.
  'components/shared/DayBudgetRows.tsx': 1,
  'components/shared/HrPendingStatusRow.tsx': 1,
  'components/shared/RaceTimesCard.tsx': 1,
  'components/shared/RedeemCodeLink.tsx': 1,
  'components/training/PlanCalendar.tsx': 2,
  // ✅ `components/shared/ModifyPlanSheet.tsx` is DELIBERATELY ABSENT. It was 1 at
  // the freeze and 1 until today, invisible the whole time; the founder saw it on a
  // device before this gate ever could. Paid in the same commit as the reader fix,
  // so it enters the register at 0 and must stay there.
}

/**
 * CTA-INLINE-PAINT-02 (Design Board 2026-11-20) — NAMED EXCEPTIONS, not debt.
 *
 * An override listed here is a decision with a reason, so it leaves the debt count. Matched by
 * FILE + PROPERTY + VALUE (the value as written in source), so the same property with any other
 * value is still debt. A call site counts as debt if ANY of its owned overrides is unnamed: the
 * Apple button's paint is named, its radius / type / padding are not, so it still counts.
 *
 * Asserted both ways: every entry must still be found in its file (a deleted call site leaves a
 * stale exception, which fails), and an unnamed override counts as debt as before.
 */
export const NAMED_EXCEPTIONS: { file: string; property: (typeof OWNED)[number]; value: string; reason: string }[] = [
  { file: 'components/dashboard/MeScreen.tsx', property: 'background', value: "'var(--strava)'",
    reason: "Strava's own orange on its connect button: a partner's door, recorded in design-rulings.md (Connections sitting)" },
  { file: 'app/auth/login/page.tsx', property: 'background', value: "'var(--ink)'",
    reason: "Sign in with Apple is black by Apple's guidelines; only the paint is exempt, the geometry is debt" },
  { file: 'components/shared/BackButton.tsx', property: 'padding', value: "'0'",
    reason: "the captioned back button is one button holding the 44px circle; .btn--compact's padding would make it 68px" },
]

/**
 * `prop: value` pairs for the owned properties in one style object's source. Values stop at a
 * depth-0 comma. A property name inside a string (`transition: 'x, padding: 0'`) is not a key, so
 * one scan tracks quotes, honouring `\\` escapes, and only reads keys outside them.
 */
export function ownedEntries(style: string): { property: string; value: string }[] {
  const out: { property: string; value: string }[] = []
  const keyRe = new RegExp(`^(${OWNED.join('|')})\\s*:`)
  let quote = ''
  for (let k = 0; k < style.length; k++) {
    const c = style[k]
    if (quote) {
      if (c === '\\') k++
      else if (c === quote) quote = ''
      continue
    }
    if (c === '"' || c === "'" || c === '`') { quote = c; continue }
    if (k > 0 && !/[\s,{]/.test(style[k - 1])) continue
    const m = style.slice(k).match(keyRe)
    if (!m) continue
    let i = k + m[0].length
    const start = i
    let depth = 0
    let q = ''
    while (i < style.length) {
      const ch = style[i]
      if (q) { if (ch === '\\') i++; else if (ch === q) q = '' }
      else if (ch === '"' || ch === "'" || ch === '`') q = ch
      else if (ch === '(' || ch === '{' || ch === '[') depth++
      else if (ch === ')' || ch === '}' || ch === ']') { if (depth === 0) break; depth-- }
      else if (ch === ',' && depth === 0) break
      i++
    }
    out.push({ property: m[1], value: style.slice(start, i).trim() })
    k = i - 1
  }
  return out
}

function tsxFiles(): string[] {
  const out: string[] = []
  const walk = (d: string) => {
    for (const e of fs.readdirSync(path.join(ROOT, d), { withFileTypes: true })) {
      const rel = `${d}/${e.name}`
      if (e.isDirectory()) { if (e.name !== 'node_modules') walk(rel) }
      else if (/\.tsx$/.test(e.name) && !e.name.includes('.test.')) out.push(rel)
    }
  }
  walk('app'); walk('components')
  return out.filter(f => !f.includes('preview'))
}

/**
 * 🔴 THE TAG IS BOUNDED BY BRACE DEPTH, NOT BY THE FIRST `>` — AND IT WAS NOT
 * UNTIL 2026-10-14 (founder device review: *"buttons still don't look right in
 * terms of style and colour"*).
 *
 * The first cut matched `/<Button\b(?:(?!<Button)[\s\S])*?>/`, which stops at the
 * first `>` in the tag. **`onClick={busy ? undefined : () => …}` contains one, in
 * the arrow**, so the match ended before `style` and every such call site counted
 * ZERO. Proven by holding the markup fixed and changing only the handler: the
 * arrow form scored 0 and the identical plain-handler form scored 1.
 *
 * 📐 MEASURED: the broken reader saw **32** overrides. This one sees **57**.
 * **25 invisible, 44% of the real population** — six files with no baseline entry
 * at all, five baselined files understated.
 *
 * ⚠️ AND THE DEBT HAD NOT GROWN BEHIND IT, which is the only thing that makes
 * re-baselining honest rather than laundering. Running THIS reader against the
 * tree at the freeze commit (`4d405bc9`, 2026-09-27) totals **60** where the
 * register recorded 35; today it totals 57. The numbers below went UP because the
 * reader got better, not because the code got worse.
 *
 * ⚠️ SECOND INSTANCE OF A RECORDED CLASS. `CLAUDE.md` already carries *"a prop
 * reader stopping at the `>` in `=>`"* from 2026-10-01, in the design-guard. A
 * fixed class recurs in the next reader somebody writes: **bound the region, never
 * stop at a character that appears inside it.**
 */
/** The inline `style={{…}}` source of every `<Button>` in `src`, one entry per Button carrying one. */
export function buttonStyles(src: string): string[] {
  const out: string[] = []
  for (const m of Array.from(src.matchAll(/<Button\b/g))) {
    let i = m.index! + '<Button'.length
    let depth = 0
    let quote = ''
    while (i < src.length) {
      const c = src[i]
      // ⚠️ STRINGS ARE SKIPPED, AND THAT ARRIVED SECOND. The brace counter alone
      // still ended the tag on the `>` in `aria-label="next >"` — found by the
      // regression arm written for the ARROW case, which is the argument for
      // writing the sibling case rather than only the one that bit you.
      if (quote) { if (c === quote) quote = '' }
      else if (c === '"' || c === "'" || c === '`') quote = c
      else if (c === '{') depth++
      else if (c === '}') depth--
      else if (c === '>' && depth === 0) break
      i++
    }
    const style = src.slice(m.index!, i).match(/(?:^|\s)style=\{\{([\s\S]*)$/)?.[1]
    if (style) out.push(style)
  }
  return out
}

export function countOverrides(src: string, file?: string): number {
  const named = NAMED_EXCEPTIONS.filter(e => e.file === file)
  return buttonStyles(src).filter(style => ownedEntries(style)
    .some(e => !named.some(x => x.property === e.property && x.value === e.value))).length
}

describe('BUTTON-INLINE-OVERRIDE-01', () => {
  it('🔴 no file gains a NEW inline override of a Button-owned property', () => {
    const grew: string[] = []
    for (const rel of tsxFiles()) {
      const n = countOverrides(strip(fs.readFileSync(path.join(ROOT, rel), 'utf8')), rel)
      const allowed = BASELINE[rel] ?? 0
      if (n > allowed) {
        grew.push(`${rel}: ${n} inline overrides, baseline ${allowed}. ` +
          `A Button's padding/radius/font-size/background belong to its variant and size ` +
          `(globals.css .btn--*). Add a variant or size rather than overriding at the call site.`)
      }
    }
    expect(grew, grew.join('\n')).toEqual([])
  })

  it('🔴 the register SHRINKS or holds — a converted file must lower its number', () => {
    // Without this arm the baseline rots upward invisibly: someone converts a
    // call site, the count drops, and the slot silently becomes headroom for a
    // future violation. Same failure as a stale debt register anywhere else.
    const stale: string[] = []
    for (const [rel, allowed] of Object.entries(BASELINE)) {
      const full = path.join(ROOT, rel)
      if (!fs.existsSync(full)) { stale.push(`${rel}: baselined but gone — drop the entry`); continue }
      const n = countOverrides(strip(fs.readFileSync(full, 'utf8')), rel)
      if (n < allowed) stale.push(`${rel}: now ${n}, baseline still ${allowed} — lower it to ${n}`)
    }
    expect(stale, stale.join('\n')).toEqual([])
  })

  it('🔴 every named exception is still at its call site (a stale exception fails)', () => {
    const stale = NAMED_EXCEPTIONS.filter(e => {
      const full = path.join(ROOT, e.file)
      if (!fs.existsSync(full)) return true
      const src = strip(fs.readFileSync(full, 'utf8'))
      // Read through the same <Button> reader the count uses: MeScreen also paints a status dot
      // `var(--strava)`, so a file-wide style scan would keep this arm green after the button went.
      return !buttonStyles(src).some(st => ownedEntries(st).some(o => o.property === e.property && o.value === e.value))
    })
    expect(stale.map(e => `${e.file} ${e.property}: ${e.value}`)).toEqual([])
  })

  it('🔴 a named exception covers only its own file, property and value', () => {
    const strava = `<Button variant="primary" style={{ background: 'var(--strava)' }}>Connect</Button>`
    expect(countOverrides(strava, 'components/dashboard/MeScreen.tsx')).toBe(0)
    expect(countOverrides(strava, 'components/dashboard/TodayScreen.tsx')).toBe(1)
    expect(countOverrides(`<Button style={{ background: 'var(--moss)' }}>X</Button>`, 'components/dashboard/MeScreen.tsx')).toBe(1)
    // Apple: named paint plus unnamed geometry is still debt.
    expect(countOverrides(`<Button style={{ background: 'var(--ink)', borderRadius: '10px' }}>Apple</Button>`, 'app/auth/login/page.tsx')).toBe(1)
    expect(countOverrides(`<Button style={{ background: 'var(--ink)' }}>Apple</Button>`, 'app/auth/login/page.tsx')).toBe(0)
  })

  it('reads a value up to its depth-0 comma, ternaries and template strings included', () => {
    expect(ownedEntries(`padding: '11px', background: saved ? 'a' : f('b', 'c'), fontSize: '12px'`)).toEqual([
      { property: 'padding', value: "'11px'" },
      { property: 'background', value: "saved ? 'a' : f('b', 'c')" },
      { property: 'fontSize', value: "'12px'" },
    ])
  })

  it('a property name inside a string is not a key, and an escaped quote does not end the value', () => {
    expect(ownedEntries(`transition: 'x, padding: 0'`)).toEqual([])
    expect(ownedEntries(`background: 'it\\'s', padding: '0'`)).toEqual([
      { property: 'background', value: "'it\\'s'" },
      { property: 'padding', value: "'0'" },
    ])
  })

  it('🔴 the stale-exception arm reads Buttons only: a div with the same paint is not the exception', () => {
    // MeScreen paints a status dot `var(--strava)`. A file-wide scan let the exception outlive its button.
    expect(buttonStyles(`<div style={{ background: 'var(--strava)' }} />`)).toEqual([])
    expect(buttonStyles(`<Button style={{ background: 'var(--strava)' }}>Connect</Button>`)).toEqual([" background: 'var(--strava)' }}"])
  })

  it('🔴 the detector actually fires on the wizard-Continue shape', () => {
    // Falsified against the real case, not an invented one.
    expect(countOverrides(
      `<Button onClick={goNext} fullWidth style={{ padding: '15px', borderRadius: 'var(--radius-md)', fontSize: '15px' }}>Continue</Button>`
    )).toBe(1)
  })

  it('does NOT fire on layout-only style, which call sites legitimately own', () => {
    expect(countOverrides(
      `<Button variant="primary" fullWidth style={{ marginTop: 'var(--space-3)', flex: 1 }}>Log this session</Button>`
    )).toBe(0)
  })

  it('🔴 fires through an inline ARROW HANDLER — the `>` in `=>` is not the tag end', () => {
    // THE REGRESSION ARM. Hold the markup fixed and change only the handler. The
    // old reader scored the first of these 0 and the second 1, which is how
    // ModifyPlanSheet's Apply shipped `background: var(--moss)` (3.68:1, below AA)
    // past a gate whose baseline for that file was zero.
    const withArrow = `<Button variant="primary" fullWidth onClick={busy ? undefined : () => onApply(x)} style={{ padding: '14px', background: 'var(--moss)' }}>Apply</Button>`
    const withHandler = `<Button variant="primary" fullWidth onClick={handleApply} style={{ padding: '14px', background: 'var(--moss)' }}>Apply</Button>`
    expect(countOverrides(withArrow)).toBe(1)
    expect(countOverrides(withHandler)).toBe(1)
    expect(countOverrides(withArrow)).toBe(countOverrides(withHandler))
  })

  it('⚠️ a `>` inside a STRING prop does not end the tag either', () => {
    // The sibling of the arrow case, and the one a fix aimed only at `=>` misses.
    expect(countOverrides(
      `<Button aria-label="next >" style={{ padding: '10px' }}>Go</Button>`
    )).toBe(1)
  })

  it('two adjacent Buttons are counted separately, not swallowed as one tag', () => {
    // A depth-aware scan that ran past the first tag's close would count 1, and a
    // register that under-counts is the failure this whole file exists to stop.
    expect(countOverrides(
      `<Button style={{ padding: '4px' }}>A</Button><Button style={{ padding: '4px' }}>B</Button>`
    )).toBe(2)
  })

  it('the uppercase treatment is not a PADDING/RADIUS override (it is its own arm below)', () => {
    expect(countOverrides(
      `<Button variant="primary" style={{ letterSpacing: '0.06em', textTransform: 'uppercase' }}>Match a run</Button>`
    )).toBe(0)
  })

  // 🔴 CTA-STANDARD-01 (Design Board 2026-12-14). This file used to say the uppercase-with-tracking CTA was "a real
  // treatment used deliberately". No ruling ever named it, and on a device it made one button in a row look like a
  // section heading. §38 says labels are sentence case; this arm makes that true. A HEADING inside a compound button
  // (an eyebrow span, a disclosure title) is not the button's style object, so it is not read here.
  it('🔴 no Button styles its own label uppercase (CTA-STANDARD-01)', () => {
    const found: string[] = []
    for (const rel of tsxFiles()) {
      for (const style of buttonStyles(strip(fs.readFileSync(path.join(ROOT, rel), 'utf8'))))
        if (uppercaseLabel(style)) found.push(`${rel}: ${style.replace(/\s+/g, ' ').slice(0, 90)}`)
    }
    expect(found, `Button labels are sentence case (ui-patterns § 38):\n${found.join('\n')}`).toEqual([])
  })

  it('🔴 the uppercase arm fires on every spelling it refuses, and not on a lowercase one', () => {
    for (const st of [
      `<Button style={{ textTransform: 'uppercase' }}>x</Button>`,
      `<Button onClick={() => go()} style={{ flex: 2, textTransform: isOn ? 'uppercase' : 'none' }}>x</Button>`,
      `<Button style={{ ...MICRO_LABELS.sectionLabel, flex: 2 }}>x</Button>`,
      `<Button style={{ ...MICRO_LABELS.eyebrow }}>x</Button>`,
      `<Button style={{ textTransform: "uppercase" }}>x</Button>`,
      '<Button style={{ textTransform: `uppercase` }}>x</Button>',
    ]) expect(buttonStyles(st).some(uppercaseLabel), st).toBe(true)
    for (const st of [
      `<Button style={{ textTransform: 'none', flex: 1 }}>x</Button>`,
      `<Button style={{ flex: 1 }}><span style={{ ...MICRO_LABELS.eyebrow }}>heading</span></Button>`,
    ]) expect(buttonStyles(st).some(uppercaseLabel), st).toBe(false)
  })
})

/** The Button's OWN style forces an uppercase label: a `textTransform` that can be 'uppercase', or a micro-label
 *  spread (eyebrow / sectionLabel), which is uppercase tracked type by definition. */
function uppercaseLabel(style: string): boolean {
  return /textTransform:[^,}]*['"`]uppercase['"`]/.test(style) || /\.\.\.MICRO_LABELS\.(eyebrow|sectionLabel)\b/.test(style)
}
