// TYPESCALE-APP-GATE-01 (2026-10-05) — the APP's type scale, which nothing held.
//
// 🔴 WHY THIS EXISTS. `lib/marketing/typeScale.test.ts` is `describe('marketing
// type scale')` over a `SURFACES` list of marketing pages. `ui-patterns.md`
// § Typography Scale governs the APP too, and nothing held that half. Found by
// `UI-PATTERNS-ENFORCEMENT-01`'s measurement; the website precedent is why it
// matters — that audit found NO type scale at all, 170 hand-typed sizes and an
// H1:H2 step of 1.02x, neither visible by looking.
//
// 📐 MEASURED FIRST, and the headline is not what the item expected:
//   649 inline `fontSize` uses across 123 app files, 22 distinct sizes.
//   The doc declares TEN: 10 11 12 14 15 17 20 26 44 56.
//   So TWELVE sizes are undeclared — 246 uses, **37.9% of all app type**.
//
// 🔴 AND THE BIGGEST IS THE DOC'S FAULT, NOT THE CODE'S: **13px has 169 uses,
// the single most-used size in the app, and it is not in the scale.** A scale
// that omits the most common size in the product is not being violated by the
// code; it is failing to describe it. That is a doctrine fix, not a sweep, and
// it is deliberately NOT made here — changing the published scale is the Design
// Board's, and this gate's job is to stop the set growing while that is decided.
//
// ⚠️ THE MARKETING APPROACH DOES NOT TRANSFER, which the item predicted. That
// gate asserts every size is a `--fs-*` token in `globals.css`. The app is
// inline-style-heavy and uses raw px, so an identical check would fail 649 times
// on day one and be deleted rather than satisfied.
import { describe, it, expect } from 'vitest'
import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

// ⚠️ `Array.from(...)`, never a spread. `CLAUDE.md` § TypeScript records that a
// spread over a Set/Map/iterator fails this project's target, and tsc caught it
// here on the first run of this file.

// Marketing has its own gate; preview harnesses are not product surfaces.
const FILES = execSync("git ls-files 'app/**/*.tsx' 'components/**/*.tsx'", { encoding: 'utf8' })
  .trim().split('\n')
  .filter(f => f && !f.includes('.test.') && !f.startsWith('components/marketing/') && !f.includes('-preview/'))

const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '')

/**
 * 🔴 THE PATTERN WAS `(\d+)px` AND IT COULD SEE NEITHER A DECIMAL NOR A `rem`
 * (TYPESCALE-DECIMAL-GATE-01, 2026-11-09).
 *
 * The item named the decimal half — `13.5px` is invisible to `(\d+)px`, found by the
 * 2026-10-31 independent audit. 📐 Measured: **3 such sites** (`9.5px`, `11.5px`, `13.5px`).
 *
 * 🔑 AND IT UNDERSTATED THE HOLE. 150 `fontSize` literals in this population are not `Npx`
 * at all. Most are `var(--fs-*)`, which is the CORRECT form and must keep passing — but
 * **23 are hardcoded `rem` values**, every bit as hardcoded as a px and equally invisible to
 * the old pattern: **17 in `UpgradeScreen.tsx`** (one of the four files `CLAUDE.md` records as
 * reverted to legacy aliases post-Phase 3), 3 in `PullToRefresh`, 2 in `EmptyState`, and
 * `PlanChart`'s **0.46rem = 7.36px**, the smallest type in the app.
 *
 * 🔴 I FIRST WROTE "NINE", WHICH WAS THE OFF-SCALE SUBSET REPORTED AS THE POPULATION (code
 * review, 2026-11-09). 📐 Re-measured with this file's own glob and pattern: **23 total, of
 * which 9 normalise OFF the declared scale and 14 normalise ONTO it** — `0.75rem` is 12px,
 * `0.9375rem` is 15px, `0.6875rem` is 11px, and all three px values are DECLARED.
 *
 * 🔻 SO THOSE 14 PASS, AND THAT IS A LIMIT RATHER THAN A FIX. The ratchets here count
 * **undeclared SIZES**, not **hardcoded-versus-token**; a hardcoded `0.75rem` is on the scale
 * by value and off the convention by form. **Closing that is a different debt and a different
 * number** (every `var(--fs-*)` conversion, ~160 sites), and claiming this gate covers it
 * would be the overclaim the item's own history is made of. Stated, not absorbed.
 *
 * So the pattern takes both units and NORMALISES to px (`rem × 16`), which is what the
 * declared scale is written in. `MATCH THE EFFECT, NOT THE SPELLING.`
 */
const REM_PX = 16
function sizes() {
  const counts = new Map<string, number>()
  for (const f of FILES) {
    for (const m of Array.from(strip(readFileSync(f, 'utf8')).matchAll(/fontSize:\s*'(\d+(?:\.\d+)?)(px|rem)'/g))) {
      const px = Number(m[1]) * (m[2] === 'rem' ? REM_PX : 1)
      // 🔴 THIS READ `Number.isInteger(px) ? String(px) : String(px)` — IDENTICAL BRANCHES,
      // under a comment describing a normalisation it did not perform (code review,
      // 2026-11-09). `String()` already gives `12` for 12 and `9.5` for 9.5, so the integer
      // half was never in doubt; what the ternary hid was the FLOAT half. `0.07rem` is
      // 1.1200000000000001 in IEEE 754, and that string would enter the key space as its own
      // "distinct size" and move `DISTINCT_BASELINE` for a rounding artefact.
      //
      // Two decimal places, which is finer than any real type size and exact for every
      // sixteenth: `rem` steps of 1/16 are 0.0625 apart, so 2dp separates them cleanly.
      const key = Number.isInteger(px) ? String(px) : String(Math.round(px * 100) / 100)
      counts.set(key, (counts.get(key) ?? 0) + 1)
    }
  }
  return counts
}

describe('TYPESCALE-APP-GATE-01 — the app type scale is a closed set', () => {
  it('the population is real', () => {
    // A gate over nothing is not a gate — the marketing sibling's own first arm.
    expect(FILES.length, 'the git glob stopped matching app surfaces').toBeGreaterThan(80)
  })

  // ⚠️ A FALLING REGISTER OF DISTINCT SIZES, not a per-call-site sweep. 649 uses
  // is its own project; what matters is that the SET cannot grow, so the next
  // screen reaches for a size that already exists instead of inventing a 23rd.
  /**
   * 🔴 THE ARM THAT PROVES THE WIDENED PATTERN ACTUALLY SEES THE TWO SHAPES
   * (TYPESCALE-DECIMAL-GATE-01, 2026-11-09). Behavioural, over the real tree: a source
   * assertion on the regex would pass on a comment, and the baselines above only prove a
   * TOTAL — which a pattern that lost one shape and gained another could hold flat.
   */
  it('🔴 the gate sees a DECIMAL px and a hardcoded rem, not only integers', () => {
    const seen = sizes()
    // The three decimal px sites the 2026-10-31 audit named as invisible.
    for (const px of ['9.5', '11.5', '13.5']) {
      expect(seen.has(px), `${px}px is in the tree and the gate must count it`).toBe(true)
    }
    // And a rem, normalised: PlanChart's 0.46rem is 7.36px, the smallest type in the app.
    expect(seen.has('7.36'), 'PlanChart 0.46rem must normalise to 7.36px').toBe(true)
    // ⚠️ `var(--fs-*)` is the CORRECT form and must NOT be counted — it is the token, not a
    // hardcoded size. If it ever is, this number jumps by ~140 and the ratchet is meaningless.
    expect(Array.from(seen.keys()).every(k => /^\d+(?:\.\d+)?$/.test(k)),
      'only numeric px keys; a var(--fs-*) leaking in would wreck every baseline').toBe(true)
  })

  it('🔴 no NEW font size enters the app', () => {
    // 🔴 22 → 26 IS THE SAME DEFINITION CHANGE AS `UNDECLARED_USES_BASELINE` (2026-11-09),
    // not four new sizes. The widened pattern made four values visible that were always in
    // the tree: **7.36 (PlanChart 0.46rem), 9.5, 11.5 and 13.5.** Three are decimal px the
    // old `(\d+)px` could not match; one is a rem. **Nothing was added.**
    const DISTINCT_BASELINE = 26
    const n = sizes().size
    expect(n,
      n > DISTINCT_BASELINE
        ? `a NEW font size landed (${n} distinct vs ${DISTINCT_BASELINE}). Use one of the sizes already in the scale.`
        : `debt PAID: ${n} vs ${DISTINCT_BASELINE} — lower DISTINCT_BASELINE and say which size went.`,
    ).toBe(DISTINCT_BASELINE)
  })

  it('undeclared usage does not grow', () => {
    // 🔴 THE DOC DECLARES TEN SIZES AND THE APP USES TWENTY-TWO. This arm holds
    // the gap where it is rather than pretending it is zero — the debt-register
    // pattern, because a gate demanding 0 here would be deleted on day one.
    const DECLARED = new Set(['10', '11', '12', '14', '15', '17', '20', '26', '44', '56'])
    // 246 -> 242 on 2026-10-09 (WEEK-THEME-DEAD-01). FOUR uses went, and the
    // reason is a DELETION, not a conversion: `PlanCoachingCard` (72 lines, 0
    // render sites), `IconStrava`, `IconMore` and `Card` were removed from
    // `DashboardClient.tsx`. No size was converted to a declared one, so the
    // ratio is unchanged in spirit — the denominator shrank with the numerator.
    // Declared here because a ratchet must never move without a measurement.
    // 242 -> 214 on 2026-10-14 (ADJUST-JOURNEY-TYPE-01). TWENTY-EIGHT uses converted,
    // not deleted: the plan-adjustment journey migrated 13px -> 14px Body and
    // 11px -> MICRO_LABELS.eyebrow after the Design Board ruled 13px is NOT a
    // level. Six of the seven journey files are now fully on-scale.
    // 214 -> 213 on 2026-10-14 (FOUNDER-TYPE-18PX-01). ONE use converted, not deleted:
    // the founder-note pull-line went 18px -> 20px after the board refused 18 as a level
    // (17 -> 18 is 1.059x). The other sites of the same headline species converged on
    // 2026-10-24 (TYPE-18PX-CONVERGE-01); see the 18px arm below for what is left and why.
    // 🔴 195 → 207 IS THE DEFINITION CHANGING, NOT DECAY (TYPESCALE-DECIMAL-GATE-01,
    // 2026-11-09), and it is stated beside the number for the same reason
    // `CONTRACT-BACKFILL-01` states its 11 → 13: a ratchet that moves without saying WHICH
    // of the three moves it was is a ratchet nobody can read. **Not one size was added to
    // the tree.** The pattern widened from `(\d+)px` to `(\d+(?:\.\d+)?)(px|rem)`, so 12
    // sites that were always there became visible: 3 decimal px (9.5, 11.5, 13.5) and 9
    // hardcoded rem (6 × 0.8125rem in UpgradeScreen, EmptyState 1rem, PullToRefresh
    // 0.8125rem, PlanChart 0.46rem = 7.36px).
    const UNDECLARED_USES_BASELINE = 192  // 193 → 192 WIZARD-PAID-INPUTS-TIER-01: the wizard's upsell card deleted, a deletion not a conversion. // 194 → 193 MISSED-SHEET-HAS-RUN-01, the same line. // 197 → 194 CTA-STANDARD-01: hand-typed button label sizes removed; buttons take the §38 14px label (measured by this gate, not itemised).  // 199 → 197 FOUNDATION-AT-DATE-STEP-01: the foundation sheet went (its 18px title and one 13px line), the question moved to the race-date step on CardSelect.  // 200 → 199 SESSION-SCREEN-V2-01: the session zone label went 22px → 17px (a level) when the zone card slimmed. 202 → 200 ICON-ACTION-ROUTE-01: the picker row's two hand-set 13px lines went with the row (it is RunStatCard now, on the scale).  // 203 → 202 CTA-INLINE-PAINT-02: the wizard's free teaser link 13px → 14px (paid, not moved). // 207 → 203 REDEEM-SCREEN-UNREACHABLE-01: `RedeemCodeScreen` deleted (unreachable since CHARITY-CODE-CONTROL-01, 2026-09-28). // 195 → 207 DEFINITION CHANGE, see above; 196 → 195 A DELETION, NOT A PAYMENT (SELECT-DEAD-01, 2026-11-08): `components/shared/Select.tsx` had zero importers and went, taking its one `fontSize: '11px'` chevron with it. **No size was converted**, so this buys nothing — same distinction the two uncontracted registers were built to make visible last week, and the ratchet must never move without saying which it was; 201 → 196 measured STAGED: COACH-KIT-CAUGHT-01 retired the stale free teaser (locked report, two upsell buttons, locked race list, example card), 2026-10-31; 202 → 201 RUNKED-LOAD-VIEW-01: the Coach Sessions tile's 28px numeral went when Sessions became a 17px row (2026-10-30); 209 → 202 TYPE-18PX-CONVERGE-01: seven 18px headline/title sites converged (2026-10-24); 210 → 209 measured STAGED: ME-HISTORY-ERROR-DEADEND-01 moved Plan history's 13px error line onto EmptyState
    let n = 0
    for (const [size, count] of Array.from(sizes())) if (!DECLARED.has(size)) n += count
    expect(n,
      n > UNDECLARED_USES_BASELINE
        ? `undeclared-size usage grew (${n} vs ${UNDECLARED_USES_BASELINE}).`
        : `debt PAID: ${n} vs ${UNDECLARED_USES_BASELINE} — lower the baseline.`,
    ).toBe(UNDECLARED_USES_BASELINE)
  })

  it('⛔ 18px is NOT a level, and the count may only fall', () => {
    // FOUNDER-TYPE-18PX-01 (Design Board, 2026-10-14) — refused permanently on the
    // board's own arithmetic: 17 -> 18 is 1.059x, BELOW the 1.077x that killed 13px the
    // day before.
    //
    // 📐 The measurement found a role, not a stray: NINE of the twenty 18px uses are one
    // species (`--font-brand`, weight 500/600, negative tracking) across six surfaces.
    // 🎪 Collins' standing dissent that the scale is thin at the TOP is SUPPORTED by that
    // and still did not win a new level; the role is named on the 20px row instead.
    //
    // ⚠️ FIVE of the twenty are `IconButton` GLYPH sizing, which is a box dimension and
    // not type at all. They are inside this count because `sizes()` reads every
    // `fontSize`, and that is deliberate: excluding them would need the scanner to know
    // what an element IS, which it cannot. The ratchet is still correct — the number may
    // only fall — but do not read it as "20 type violations".
    //
    // 20 (2026-10-14, before) -> 19 (after the founder-note pull-line converged) -> 12 (2026-10-24,
    // TYPE-18PX-CONVERGE-01: login x2, reset x2, CoachTeaser x2 onto `.section-headline`; ManualRunModal's sheet
    // title onto its siblings' 20/700). ⚠️ StravaPanel:232 stays: the item listed it, but it is a STAT VALUE in a
    // metric grid, not a headline, on an admin-only screen. The 12 left: 5 IconButton glyphs, that stat value, and
    // six odd uses (arrows, dashes, an RPE number, a duration, a wizard heading).
    const EIGHTEEN_BASELINE = 9  // 10 → 9 FOUNDATION-AT-DATE-STEP-01: the foundation sheet's 18px title went with the sheet.  // 12 → 10 COACH-KIT-CAUGHT-01: the teaser's locked-stat dashes and locked race times (both 18px) went with it
    const n = sizes().get('18') ?? 0
    expect(n,
      n > EIGHTEEN_BASELINE
        ? `18px grew (${n} vs ${EIGHTEEN_BASELINE}). It is not a level — a short declarative `
          + `headline above body copy is the 20px row at weight 700.`
        : `debt PAID: ${n} vs ${EIGHTEEN_BASELINE} — lower EIGHTEEN_BASELINE and say which site went.`,
    ).toBe(EIGHTEEN_BASELINE)

    const doc = readFileSync('docs/canonical/ui-patterns.md', 'utf8')
    expect(doc.includes('18px is NOT a level'),
      'ui-patterns.md must carry the ruling that refuses 18px, or this arm enforces nothing',
    ).toBe(true)
    // The role has to have somewhere to GO, or the ratchet is just a prohibition.
    // ⚠️ ASSERT THE ROW, NOT A SUBSTRING. The first cut was
    // `doc.includes('section headline')` and went red on the real doc purely because the
    // row is capitalised — a bare phrase matched against prose is the hollow shape
    // `hollowTestShapes.test.ts` exists to refuse, and it would also have passed on the
    // words appearing in a comment. Match the TABLE ROW, with its weight.
    expect(doc,
      'the type scale must carry a 20px/700 headline row — without it the 18px ratchet is a '
      + 'prohibition with nowhere to send the nine sites',
    ).toMatch(/\|\s*\*\*Section headline \/ pull-line\*\*\s*\|[^|]*\|\s*\*\*700\*\*\s*\|\s*20px/)
    // ...and the class that row names must actually exist, or the doc is describing nothing.
    expect(readFileSync('app/globals.css', 'utf8'),
      '.section-headline is documented but not defined',
    ).toMatch(/\.section-headline\s*\{[^}]*font-size:\s*20px[^}]*\}/)
  })

  it('🔴 13px is CONVERGING, and the count may only fall', () => {
    // 🔑 THIS ARM ASKED A QUESTION AND THE BOARD ANSWERED IT — the other way.
    // It used to read "13px is still the most-used size, and still undeclared —
    // the doc is what is wrong", and it was written to go GREEN the day the
    // Design Board ADDED 13px to the scale. On 2026-10-14 the board declined:
    // 12 -> 13 is 1.083x and 13 -> 14 is 1.077x, and Silvanto has refused that
    // step twice already. Three levels inside two pixels is not a scale, so the
    // answer is convergence, not adoption (ADJUST-JOURNEY-TYPE-01).
    //
    // ⚠️ The arm is kept, inverted, rather than deleted: an accusation that was
    // answered still needs a ratchet, or 13px simply grows back.
    // 169 (2026-10-05) -> 137 (2026-10-14). 12px is now the most-used size.
    // 🔴 131 → 136 IS THE SAME DEFINITION CHANGE (2026-11-09): five `0.8125rem` literals
    // ARE 13px and the old pattern could not see them — four in `UpgradeScreen.tsx`, one in
    // `PullToRefresh.tsx`. ⚠️ **So the convergence this arm tracks was five sites further
    // from done than it reported, for as long as the arm has existed.** The ratchet still
    // only falls from here.
    const THIRTEEN_BASELINE = 126  // 127 → 126 WIZARD-PAID-INPUTS-TIER-01: the same deleted card's 13px line. // 128 → 127 MISSED-SHEET-HAS-RUN-01: the sheet's 13px line takes the 14px body level. // 131 → 128 CTA-STANDARD-01: the three 13px uppercase buttons (SessionPopupInner's two reflect closes, ManualRunModal's) take the §38 label.  // 132 → 131 FOUNDATION-AT-DATE-STEP-01: the foundation sheet's 13px error line.  // 133 → 132 ICON-ACTION-ROUTE-01, the picker row's 13px title.  // 134 → 133 CTA-INLINE-PAINT-02, the same teaser link.  // 136 → 134 REDEEM-SCREEN-UNREACHABLE-01: `RedeemCodeScreen` deleted (unreachable since CHARITY-CODE-CONTROL-01, 2026-09-28). // 131 → 136 DEFINITION CHANGE, see above; 134 → 131 measured STAGED: COACH-KIT-CAUGHT-01 retired three 13px teaser lines; 135 → 134 measured STAGED: Plan history's 13px error line became EmptyState (ME-HISTORY-ERROR-DEADEND-01)
    const n = sizes().get('13') ?? 0
    expect(n,
      n > THIRTEEN_BASELINE
        ? `13px grew (${n} vs ${THIRTEEN_BASELINE}). It is not a level — use Body 14/400 or Card secondary 12/400.`
        : `debt PAID: ${n} vs ${THIRTEEN_BASELINE} — lower THIRTEEN_BASELINE.`,
    ).toBe(THIRTEEN_BASELINE)

    const doc = readFileSync('docs/canonical/ui-patterns.md', 'utf8')
    expect(doc.includes('13px is NOT a level'),
      'ui-patterns.md must carry the ruling that refuses 13px, or this arm is enforcing nothing',
    ).toBe(true)
  })

  it('a WEIGHT off the scale cannot grow either', () => {
    // The scale names four weights; nothing had ever checked them. Measured
    // 2026-10-14: `fontWeight: 500` x85 and one 300, none of them declared.
    // 500 is the big one and it is almost always an un-decided default rather
    // than a choice -- SectionLabel's inherited 400 was ruled "an accident, not
    // a decision" (MICRO-LABEL-DRIFT-01) and this is the same shape.
    const DECLARED_WEIGHTS = new Set([400, 600, 700, 800])
    // 86 -> 84 on 2026-10-14 (FOUNDER-TYPE-18PX-01). TWO uses converted: the founder
    // note's caption and mailto went 12/500 -> 12/400. The table declares 12px at weight
    // 400 only, and no 500 was authored at that size.
    const WEIGHT_BASELINE = 79 // 80 → 79 ICON-ACTION-ROUTE-01: the picker row's 500 title went with the row. // 84 → 80 TYPE-18PX-CONVERGE-01 (the converged sites' 500/600 weights)
    let n = 0
    for (const f of FILES) {
      const re = /fontWeight:\s*'?(\d+)'?/g
      const src = strip(readFileSync(f, 'utf8'))
      let m: RegExpExecArray | null
      while ((m = re.exec(src)) !== null) if (!DECLARED_WEIGHTS.has(Number(m[1]))) n++
    }
    expect(n,
      n > WEIGHT_BASELINE
        ? `an undeclared font weight landed (${n} vs ${WEIGHT_BASELINE}). The scale names 400/600/700/800.`
        : `debt PAID: ${n} vs ${WEIGHT_BASELINE} — lower WEIGHT_BASELINE.`,
    ).toBe(WEIGHT_BASELINE)
  })

  it('a size reached through a --fs-* var is checked too', () => {
    // ⚠️ TWO PATHS IN, AND A GATE THAT READS ONE IS A HOLE WRITTEN ON PURPOSE.
    // Every arm above reads px literals. A size also arrives via `--fs-*`, the
    // MARKETING scale, which names `--fs-sm: 13px` — the exact value the board
    // just refused for the app. Measured today the app side uses only
    // --fs-body 14, --fs-caption 12 and --fs-micro 10, all on-scale.
    const css = readFileSync('app/globals.css', 'utf8')
    const tok: Record<string, number> = {}
    const tre = /--(fs-[a-z0-9-]+):\s*(\d+)px\s*;/g
    let t: RegExpExecArray | null
    while ((t = tre.exec(css)) !== null) tok[t[1]] = Number(t[2])
    expect(Object.keys(tok).length, 'the token map came back empty — the regex stopped matching').toBeGreaterThan(5)
    expect(tok['fs-sm']).toBe(13)

    const DECLARED = new Set([10, 11, 12, 14, 15, 17, 20, 26, 44, 56])
    const offenders: string[] = []
    for (const f of FILES) {
      const isAppSurface = (f.startsWith('components/') && !f.startsWith('components/marketing/'))
        || f.startsWith('app/dashboard/')
      if (!isAppSurface) continue
      const re = /fontSize:\s*'var\(--(fs-[a-z0-9-]+)\)'/g
      const src = strip(readFileSync(f, 'utf8'))
      let m: RegExpExecArray | null
      while ((m = re.exec(src)) !== null) {
        const px = tok[m[1]]
        if (px !== undefined && !DECLARED.has(px)) offenders.push(`${f}: --${m[1]} (${px}px)`)
      }
    }
    expect(offenders, offenders.length ? `an APP surface reached an undeclared size through a token:\n${offenders.join('\n')}` : 'ok').toEqual([])
  })
})
