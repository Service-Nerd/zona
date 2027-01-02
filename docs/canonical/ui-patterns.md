# UI Patterns — Zonna Visual Language

> ⚖️ **This document is Design Board doctrine (ADR-023).** Editing it is a design
> ruling, not a note-taking exercise, and `.claude/hooks/design-guard.py` fires on
> every edit to it — including through Bash. Convene `/design-board`, or state the
> exemption in one line.
>
> **Read `docs/canonical/design-rulings.md` first.** It records what has already
> been decided and what may not be re-proposed. Two design decisions were
> re-litigated from scratch on 2026-09-21 because the rule and the token lived in
> different files and never met.
>
> Every Design Board SHIP ruling lands three artifacts in one commit: a **pattern**
> here, a **token or named constant**, and a **mechanical check that has been made
> to go red** — plus a row in the ruling register.


**Reference aesthetic**: Runna · Planzy  
**Authority**: This document defines layout patterns, component anatomy, spacing, and typography rules for all Zonna screens. Read before building any new screen or component.

**Design system**: Warm Slate (ADR-007). Single light theme. No dark mode (ADR-008). All tokens from `globals.css`.

---


## A surface may not state a value it does not govern

**Design Board, `MODIFY-WEEKDAY-INERT-01`, 2026-11-13 — SHIP WITH AMENDMENT.**

An offered control carries two claims: that pressing it changes something, and that the value
it displays is the one in force. The board had already ruled the first
(`BASEBUILD-ADJUST-DOOR-01`: *"a control with a measured 0% success rate is not a capability"*).
This adds the second, because it failed separately and more quietly.

📐 Measured on production: 5 of 43 live plans carry per-day weekday limits. For all five the
"Weekday time limit" row rendered, accepted an edit and changed nothing, because
`weekdayBudgetFor` reads the day's own limit first. **On three of the five it also displayed a
limit the engine does not use** — one showing `45 min` against a Friday the engine allows 90.

**The rule.** Where a more specific setting overrides the one a row edits, the row does not
present a current value. It presents the REPLACEMENT, and names what is being replaced with the
real values. It is not withheld (that is a capability loss — 🎓 Sierra's recorded dissent from
the door sitting, which binds), and it does not become a per-day grid
(`SHEET-DAY-QUESTION-01` killed that for breaking one-row-per-setting).

| | |
|---|---|
| **Where the precedence lives** | One owner. `weekdayBudgetFor` / `perDayBudgetDays` in `lib/plan/weekdayOverrunNote.ts` — a caller asking *"does this runner have per-day limits?"* is asking what the precedence rule already answers |
| **Where the copy lives** | The rows' owner (`modifyPlan.ts → consequenceFor`), never the component. A subtitle assembled at the render site is how two surfaces start disagreeing |
| **Units** | `formatDuration`, never `${n} min`. ADR-015 locks the ≥60 rule to hours, and this row's own control was caught hand-writing it once (PREF-SWEEP-01) |
| **Check** | `lib/plan/modifyWeekdayInert.test.ts`, falsified four ways: the spread-only revert, clearing on every edit, dropping the disclosure, and hand-writing the unit |

### Extended from controls to DISPLAYS — Design Board 2026-11-14

The rule above was written for a control. The same sitting's follow-up cluster found it holds for
anything a screen asserts, and three instances of it in one pass:

| Instance | What the surface claimed | Measured |
|---|---|---|
| `HERO-WALKRUN-TOTAL-01` | *"N weeks · X km in total"* where X omitted seven weeks | A §116 walk-run week carries **no** `weekly_km` by doctrine; the hero summed `weekly_km ?? 0`. **Latent, 0 runners** |
| `CALENDAR-DONE-DOT-SOURCE-01` | A Strava-orange ● on runs that did not come from Strava | **~98% of logged runs are Apple Health**, and the line renders for every one |
| `EFFORT-GOVERNED-HR-DISPLAY-01` | One HR band on a session prescribed in three | 9 files derive a band from `session.type`; `zoneForSessionType` collapses every quality session to a flat Z3 |

**Two corollaries, both bought with a measurement:**

🔴 **Withhold, never estimate.** Where a value cannot be stated truthfully the surface omits it
(*"empty means calm, not broken"*). The hero prints two metrics rather than a total that is
wrong — inventing a distance for a walk-run week is the one thing §116 forbids.

🔴 **Key on the ABSENCE OF THE VALUE, not on the plan kind that usually lacks it.** This is how the
2026-10-25 (S2) ruling came to be narrower than its own intent: it keyed on `stagedRaceOf(plan)`,
so a §118 walk-run plan — no `staged_race` — fell straight through to the hero the ruling existed
to prevent. A third kind with unstated weeks would have fallen through too.

⚠️ **The seam, because this cluster sat on it.** Design owns the ENCODING: that the display agrees
with whatever computes the prescription, and that it states nothing it cannot. **Coaching owns the
MEANING** — a header reading *"Zone 2–4 · 120–175 bpm"* is a prescription, not a label, so which
band a multi-band session shows is §84's and was routed down, not ruled here.

⚠️ **The replacement must be a real clear, not a cosmetic one.** `applyEdits` deletes
`day_budgets` when the weekday limit is edited; without that the subtitle would promise a
replacement the engine never performs, which is the original defect wearing an honest sentence.


## The semantic colour pair — moss = held the zone, amber = cooked it (P-01)

**SLT-approved 2026-09-20, resolution A.** Owner: `lib/analysis/zoneVerdict.ts`.

| Verdict | Token | Means |
|---|---|---|
| `held` | `--zone-held` (→ `--moss`) | Completed, and the intensity was right |
| `drifted` | `--zone-drifted` (→ `--warn`) | Completed, but more than the ratified share sat above the Z2 ceiling |
| `unknown` | `--zone-unknown` (→ `--mute`) | We cannot say — **the honest majority case** |

**Why.** Moss meaning "done" and amber meaning "warning" is category-generic — and measured
against a competitor's shipped app, so is the palette they sit in (their ground `#FAF8F5` against
our `#F3F0EB`, their accent `#617C62` against our `#6B8E6B`: the same *strategy*, arrived at
independently). A colour that tells you you went too hard is costly to ship — it loses the
beginner market — and that cost is what makes it credible. It is structurally unavailable to any
app whose proposition is encouragement.

**Rules.**
1. **Resolve every completion colour through `zoneVerdict()`.** Never compute the verdict in a
   component. One predicate (D-16).
2. **Scope is COMPLETION STATES ONLY** (resolution A). `--s-race` and `--warn` keep today's
   meanings. ⚠️ A race week drawn in amber must not read as a reprimand for racing.
3. **`unknown` is never styled as a soft `held`.** No HR, or a free-tier runner without
   `activity_intelligence`, means we say nothing — `zoneVerdictLabel('unknown')` returns `null`
   and the surface falls back to a neutral word.
4. 🔴 **Bind to `ZONE_DRIFT_ABOVE_CEILING_PCT` (20).** The obvious alternative was an 85/70/50
   band table whose only reader had no call sites; it was **deleted 2026-11-08**
   (`ZONE-DISCIPLINE-BANDS-DEAD-01`). ⚠️ The condition stays because its reason outlives the
   constant: **a ratified numeric is not the same thing as a live one.**
5. **Compliance COPY is not this pattern.** The sentence ("3 of 4 runs held the zone") belongs to
   P-04 and is pattern-setting under §4A.

⚠️ **The consequence, accepted knowingly:** amber is only ever *visible* to runners with run
analysis, which is PAID. A free runner sees the ceiling (P-03) and never learns whether they held
it. The SLT reads scoring as richness and the ceiling as access; it is flagged for founder
confirmation rather than settled.


## Core Aesthetic

Warm, grounded, athletic. No decoration for decoration's sake. Every element earns its place.

- **Warm Slate is primary** — `--bg: #F3F0EB` off-white background, `--card: #FFFFFF` card surfaces
- **Bold metrics, quiet context** — large numbers, small muted labels underneath; value always dominates
- **Type accent, not flood** — session colours appear as left borders, dots, or small chips; never as full card backgrounds
- **Density with breathing room** — tight within a card, clear gaps between cards, generous padding inside
- **No chrome** — no box shadows **stacked on** box shadows, no gradients, no decorative dividers

> ⚠️ **WHAT "NO CHROME" DOES NOT SAY** *(Design Board 2026-09-25, UI-PATTERNS-REVIEW-01)*.
> It is not a ban on shadow. It forbids **stacking** them. § Card Elevation below
> **mandates** `--shadow-card` on primary cards — *"you feel it, you don't see it"* — and
> `design-rulings.md` carries the standing rule **"Elevation is `--shadow-card` /
> `--shadow-lifted`. Do not design a new elevation system."**
>
> 🔴 **This was being read as "everything must be flat", and that reading blocked work
> for a month.** Measured at the sitting: `--shadow-card` has **20 consumers**;
> **`--shadow-lifted` has ZERO** — a token authored for the raised state that never
> reached a screen. The doctrine had already authorised the tool nobody was using.
>
> Likewise **motion is not banned.** Sheets animate enter and exit, `AIMark` pulses in
> place of the banned spinner, and `globals.css` carries a `prefers-reduced-motion` block.
> The one *"no motion"* is scoped to the **marketing sticky header** (Wood: *a sticky
> header is structural, an animated one is decorative*) and does not generalise.
- **Moss is the primary accent** — `--moss: #6B8E6B` for CTA, active states, completion signals
- **Warn is coaching only** — `--warn: #B8853A` for coach voice blocks and adjustment banners exclusively

---

## Typography Scale

> ✅ **THE APP HALF IS GATED — AND IT HAS BEEN SINCE 2026-10-05, WHICH THIS NOTE DENIED FOR NINE
> DAYS.** `lib/ui/appTypeScale.test.ts` (`TYPESCALE-APP-GATE-01`) has held it all along.
> 🔴 **The previous text here said the app half was unguarded, and `design-rulings.md` repeated
> it, and both were wrong.** Acting on that during `ADJUST-JOURNEY-TYPE-01` a second gate was
> built, with the **same filename in a different directory**, before the suite surfaced the
> original. The search that missed it was `find -name 'typeScale*.test.ts'`; the file is
> `appTypeScale.test.ts`. **A negative search is not proof of absence**, and a doc asserting
> absence is how a duplicate gets built on purpose. The duplicate was deleted and its two genuinely
> new arms folded into the owner. `lib/marketing/typeScale.test.ts` remains **marketing only** — it is
> literally `describe('marketing type scale')` — and the two populations do not overlap:
> `components/marketing/**` is pure `--fs-*` with zero px literals, measured.
>
> 📐 **Measured by the owner: 717 inline `fontSize` uses across the app, 22 distinct sizes, of
> which the scale declares ten.** `13px` was the single most-used size in the product when that
> gate was written (169 uses). A documented scale honoured by a minority of
> the code is a scale in name only. The journey the board ruled on was migrated to **zero**; the
> rest is a **declared debt register** that cannot grow, and nothing schedules its repayment.
>
> ⚠️ **The owner now reads BOTH paths in.** A size arrives as a px literal **or** through a `--fs-*`
> var, so it resolves the var to px and checks that too. Today the app uses only `--fs-body` 14,
> `--fs-caption` 12 and `--fs-micro` 10, all on-scale; `--fs-sm` 13 is one import away.
>
> ⚠️ **A size inside a COMMENT is prose** — the owner already stripped them; the duplicate did not, and counted one on its first run:
> `ModifyPlanSheet.tsx` carries a comment *recording* a fixed 13px defect, and the check read it
> as the defect. Comments are blanked, line numbers preserved, exactly as `HOOK-RGBA-COMMENTS-01`
> settled it for the pre-commit hook. Both directions are asserted, including the two traps: code
> before a trailing comment still counts, and a URL's `//` is not a comment.

### ⛔ 13px is NOT a level, and neither is 11px

**Ruled `ADJUST-JOURNEY-TYPE-01` (2026-10-14).** Prose and control labels converge to
**Body 14/400**; genuinely secondary text to **Card secondary 12/400**.

🔴 **The argument is arithmetic, not taste.** 12 → 13 is **1.083×** and 13 → 14 is **1.077×**.
Silvanto has objected to exactly this twice in the register — **1.02×** on the website H1:H2, and
16-versus-15 on a screen title, where a screen's own name rendered one pixel above the name of a
card inside it. **Three levels inside two pixels is not a scale**, and the board declined to
author the thing it had twice refused.

⚠️ **The marketing scale names `--fs-sm: 13px /* dense supporting text */`, and that is not an
argument.** `SITE-HEADER-EDGE-01` rules the two surfaces diverge deliberately; a level on one is
not a level on the other.

**11px was already settled** by `MICRO-LABEL-DRIFT-01` (2026-09-29) — *"11px is not a level"*,
with three micro roles instead: section label 12/600/0.1em, eyebrow 10/700/0.08em, data label
9/700/0.1em, owned by `MICRO_LABELS`. Four more uppercase micro-labels at **three different
trackings** (0.12em / 0.08em / 0.04em) were found on `TodayScreen` during this migration and
collapsed onto `MICRO_LABELS.eyebrow`. **Take the type from the owner; keep layout local.**

### ⛔ 18px is NOT a level either — and it was a ROLE, not a stray

**Ruled `FOUNDER-TYPE-18PX-01` (2026-10-14), permanent.** Refused on this board's own
arithmetic: **17 → 18 is 1.059×**, below the 1.077× that killed 13px the day before. ✋ Silvanto,
who objected at 1.02× on the website and at 16-versus-15 on a screen title, declined to argue
for 1.059×.

📐 **But the measurement found something the question did not ask for. 18px is not one thing —
it is three.** Twenty uses, sorted by bounding each style object rather than grepping:

| | Count | What it is |
|---|---|---|
| **A headline species** | **9** | `--font-brand`, 18px, weight 500 or 600, negative tracking. Auth ×4, `CoachTeaser` ×2, `FounderNoteScreen`, `ManualRunModal`, `StravaPanel` |
| Glyph sizing on `IconButton` | 5 | `+` / `−` boxes |
| Miscellaneous | 6 | incl. two tabular-nums metrics |

🔴 **Nine sites, one shape, two weights, three trackings — nobody made a headline decision, they
made it nine times from whatever was nearby.** That is `BUTTON-COMPONENT-01` verbatim, in type.
🎪 **Collins' dissent that the scale is thin at the TOP is therefore SUPPORTED by this evidence
and still did not win a new level** — his own words: *"three levels inside two pixels was my
objection to other people's work; I am not going to run it in reverse because the role happens
to be mine."* The role gets **its own row and its own class** — *Section headline / pull-line*,
20px/700, `.section-headline` — at a size the scale already declares.

⚠️ **A glyph's `fontSize` is a BOX DIMENSION, not a type level.** The five `IconButton` uses are
outside this scale's scope, and counting them inflated the submission from 15 to 20 before
anyone looked (Wroblewski). An 18px `→` on `TodayScreen` was already baselined on the same
reasoning.

🔻 **Eight of the nine keep 18px as declared debt.** Only the founder-note pull-line converged;
sweeping six more surfaces nobody has looked at was not what was asked. Nothing schedules it.

**Declared residue, baselined rather than converged** — eight declarations on `TodayScreen`, all
of them a **visible delta on the home screen that nobody has seen**: the `copy.headline` pair
(22px/500), one 40px metric, 17px ×3, and two glyphs (an 18px `→` and an 11px `▴▾`). 🎪 Collins'
dissent is recorded: he holds that 17/800 and 22/500 are **heading-shaped**, so the scale may be
thin at the **top** rather than the bottom. The chair declined to author levels on single
instances. **That question is open, not answered.**


All type uses **Inter** only. `var(--font-ui)` and `var(--font-brand)` both resolve to Inter. Never hardcode font family strings. Space Grotesk is retired (ADR-007).

| Role | Token | Weight | Size | Usage |
|---|---|---|---|---|
| Hero display | `--font-ui` | 800 | 56px | Today screen hero ("10km, slowly.") |
| Screen title | `--font-ui` | 800 | 26px | Page headings ("Your plan", "Today") |
| Screen title, compact | `--font-ui` | 800 | 20px, `-0.3px` | A screen title that **shares its line with chrome** — a back arrow to its left, sometimes a chip to its right (session detail, post-run) |
| **Section headline / pull-line** | `--font-ui` | **700** | 20px, `-0.3px` | A **short declarative line above body copy** that is not a screen's name: the founder-note thesis, a Coach card headline, an auth screen's lead. Class `.section-headline`. 🎪 **Collins' condition on `FOUNDER-TYPE-18PX-01` — its own ROW and its own CLASS, not an extra job bolted to the compact title**, because *"a row describing two jobs under one job's name is how somebody types 19 in six months"*. 🔑 **It adds no SIZE to the scale**: 20px already exists, and 700-versus-800 is a weight distinction. ⚠️ **The proof that the condition was right is mechanical:** the first cut DID merge the two jobs into the compact row, and `appScreenTitle.test.ts` went red twice — it pins that row's text and owns 20px as the title role. **One class cannot hold two jobs; the gate says so out loud.** |
| Screen subtitle | `--font-ui` | 400 | 12px, `0.04em`, `--mute` | The line under a screen title ("Heart rate and pace targets") |
| Section label | `--font-ui` | 700 | 10px uppercase 0.08em | Eyebrows, category labels |
| Card primary | `--font-ui` | 600 | 15px | Session name, main label |
| Card secondary | `--font-ui` | 400 | 12px | Zone, type, supporting detail — `--mute` |
| Body / description | `--font-ui` | 400 | 14px | Session description, coach note |
| **Control label** | `--font-ui` | **600** | **14px** | A button's own label. ⛔ **Silvanto's condition on `CTA-COMPACT-SCOPE-01`:** he declined the veto because the scale was **silent** on control labels rather than violated — the `--surface-moss-wash` shape, where the rule and the token had never met — and required the row instead. `.btn--regular` is 14px; `.btn--compact` is 12px and is a **row** class (above), so 12px is reachable only inside a side-by-side row |

> 🔴 **THE SCREEN-SUBTITLE ROW WAS MISSING UNTIL 2026-09-29, AND IT SHIPPED ON EIGHT SCREENS
> THE WHOLE TIME.** `.screen-header__sub` has existed in `globals.css` and rendered on every
> `ScreenHeader` since that component was written; it was simply never written into this
> table. **This row documents what already ships — it authors nothing.**
>
> ⚠️ **That gap is not cosmetic: it is how the divergence happened.** `SUBPAGE-TYPE-SCALE-01`
> found nine screens hand-rolling a title against a row that WAS documented. A role that is
> documented can at least be pointed at; a role that lives only in a stylesheet cannot be
> cited in review, and two screens duly hand-rolled a 13px and a 14px subtitle beside it.
>
> 🔴 **THE COMPACT ROW IS DEFINED BY SHAPE, NOT BY SCREEN** (`BACK-HEADER-OWNER-01`, Design
> Board 2026-10-01). Collins' condition on the ruling, in his words: *"three named levels is a
> system"* — hero 56 / screen title 26 / compact 20 — *"forty-one is a habit"*, and a row written
> as *"the session-detail and post-run headers"* would be the second thing. **A fourth header
> level needs this board**, exactly as a fourth micro-label does.
>
> ⚠️ **It replaced 16/700, and 16 was the regression.** *Card primary* is 15px/600: a screen's own
> name rendering one pixel and one weight-step above the name of a card inside it is the 1.02x step
> `MICRO-LABEL-DRIFT-01` was taken over. The post-run header already rendered 20/800, so the row
> adopts the value that survives the row rather than inventing a third. ⚠️ **The cost is about
> three characters** before the ellipsis on the one screen carrying a chip (title column ~195px at
> 375pt) — weighed against two sizes for one shape, with the eyebrow carrying day and week and the
> chip carrying the session type. ⚠️ **Nothing measured on a device.**

> ⚠️ **A LEAD PARAGRAPH IS NOT A SUBTITLE, and the distinction is load-bearing.** `Redeem`
> and `Upgrade` carry **15px `--ink-2`** copy under their titles. That is *Body / description*
> doing its job on a celebration screen, and pushing it to 12px `--mute` in the name of
> consistency would be a regression. **Consistency stops where the role changes.**
| Metric large | `--font-ui` | 800 | 44px | RestraintCard percent, big stats |
| Metric medium | `--font-ui` | 700 | 17px | Session card distance |
| Metric small | `--font-ui` | 400 | 11px | Session card duration — `--mute` (6t-j: `--mute-2` is never text) |
| Muted / hint | `--font-ui` | 400 | 12px | `--mute` — timestamps, metadata |
| Wordmark | `--font-ui` | 800 | 14px | ZONNA nav wordmark |

### Metric Pair Pattern (Runna-style)

Use consistently wherever a stat is displayed:

```
42.3          ← Inter 800, 44px, tabular-nums, --ink
km this week  ← Inter 400, 13px, --mute
```

Never put label above value. Value always dominates.

---

## Spacing Rhythm

Canonical spacing values. No others.

```
4px   — icon gaps, inline tight
8px   — within a component (label + value pair)
12px  — between elements inside a card; between session cards in a list
14px  — card vertical padding (inner)
16px  — section header margin, coach block padding
20px  — card padding (outer standard)
24px  — between cards in a list (section-level)
28px  — between sections
32px  — major section breaks
40px  — screen-level top breathing
48px  — large screen padding
56px  — hero section spacing
```

### Marketing section rhythm (W-07, 2026-09-21)

The scale above is written for a 375-wide screen read at arm's length under a thumb, and it tops out at 56px. A marketing section is read at 1280 and needs more air, so the site extends it with **three tokens and no others**:

| Token | Value | Use |
|---|---|---|
| `--sect-y` | `clamp(56px, 6vw, 80px)` | every content section, top and bottom |
| `--sect-y-hero` | `clamp(32px, 4vw, 48px)` | hero only — the header sits above it |
| `--sect-y-close` | `clamp(72px, 9vw, 112px)` | the one dark band, deliberately heavier |
| `--beat-y` | `calc(var(--sect-y) * 0.7)` | **the gap between two beats INSIDE one section** (SITE-BEAT-01) |

**Responsive by construction:** at 375px `--sect-y` resolves to **56px, which IS the canonical value**, so the phone never pays for the desktop's air.

#### The beat — SITE-BEAT-01, 2026-09-22

**A section separated from a section. Nothing separated a beat from a beat, so three of them rendered at exactly 0px.** Found by the founder on a phone, measured live on all three: the trio of product stills under the wizard card, `How it goes` under the trio, and `Honestly` under the refusal grid. `0 · 0 · 0`.

🔴 **Design Board sitting two CREATED this defect, and that is the finding.** It merged four sections into two, correctly. A `<Section>` boundary is what was carrying the space, so deleting the boundary deleted the space, and the merged sections were the only ones affected. **Every other marketing page measured clean.** When you merge two containers, the gap between them was a property of the container, not of the content: re-express it or it is gone.

🔴 **`SITE-WAVE-4`'s scale could not have caught it, and this is its stated negative space.** That sweep measured **448 gaps that existed**. A gap of zero is not a gap, it is an absent decision, and a scale test can only tokenise a value somebody already typed. **A spacing audit finds wrong values; it is blind to missing ones.**

**Derived, never a fourth independent clamp.** `--beat-y` is `--sect-y × 0.7` so a beat is subordinate to a section boundary at every viewport by construction rather than by two clamps happening to agree. 39px at 375, 43px at 1024, 56px at 1440, against a section's 56/61/80 **per side**. A beat spaced like a section would make the merge cosmetic: the reader would still meet two equal announcements, which is the thing sitting two set out to remove.

**Use:** `<Eyebrow beat>` for a beat that opens with an eyebrow, `marginTop: 'var(--beat-y)'` for one that opens with a block. `Eyebrow` applies it as **`paddingTop`, not `marginTop`** — an eyebrow is frequently the first child of its wrapper and a first child's top margin collapses out through a padding-less, border-less parent. It renders identically today, which is exactly why the next wrapper to gain a border would move the gap silently.

Guarded by `lib/marketing/beatRhythm.test.ts`.

**And two measures, not eight:** `--measure-page` (1100px, matching the site frame so the content edge stops moving as you scroll) and `--measure-read` (720px, a reading column of roughly 70 characters at 17px).

### App review wave 1 — Design Board sitting three, 2026-09-22

#### One CTA vocabulary (S3)

**A CTA in a fixed position doing a fixed job does not announce direction.** `Continue` throughout; `Got it` only on a teaching interstitial; no arrows.

Measured on the walked wizard: **four labels for one button** — `Continue`, `Continue →`, `Got it →`, `Skip this →` — arrow on some and not others.

#### Dismiss is never `--moss` (S2)

`--moss` is the **CTA colour**: the action the runner came to take. A control whose label is *Close / Cancel / Dismiss* is painted `--bg-soft` with a `--line` border.

The founder named it: *"I don't think one of our key calls to action should be Close in big green moss."* It shipped as a full-width moss `Close` in `ModifyPlanSheet`. ⛔ **Silvanto did not veto this sitting and stated that a `--moss` dismiss shipping after it would be one.**

#### An optional step's affordance does not lie (S4)

🔴 `skipStep()` was **a one-line alias for `goNext()`** — no branch, no clearing, no record. So on each of the **six** optional steps two buttons called the identical function, and **answering the step then tapping "Skip this →" kept the answer.** The label was false.

**The affordance stays** (Wroblewski's binding amendment: five of the six have no `FieldLabel` to hang *optional* on, so removing it would strand a runner who does not know the step is optional) **and reads `Not sure, continue`.** Never *Skip* — nothing is skipped.

⚠️ **Not an em dash.** `brand.md` § Punctuation bans them in copy **site-wide**; the "app-side exception" CLAUDE.md refers to **does not exist in that section**.

#### The safe area is background, not padding (A4)

`padding: 'Npx 0 calc(Npx + env(safe-area-inset-bottom))'` — **the same N top and bottom**, with the inset added on top as the strip it is.

It shipped as `'6px 0 max(12px, env(safe-area-inset-bottom))'`: **6px above the icons, 34px below** on any iPhone with a home indicator, **asymmetric by 28px**. ⚠️ The founder said *"move the menu down"*; **that is not the fix** — moving the bar pushes it under the home indicator. The content moves down inside a bar that stays put.

Guarded by `lib/marketing/appReviewWave1.test.ts`, all four falsified.

---

#### ONE LEFT EDGE — SITE-MEASURE-EDGE, Design Board 2026-09-22

**A narrower measure narrows the box. It does not move it.** `--measure-read` is nested inside the page frame and left-aligned to it; only the right edge moves.

> ⚠️ **AMENDED 2026-11-05 — `SITE-MEASURE-THIRD-02`. THE RULE ABOVE WAS SHIPPED ON ONE FILE OF EIGHT.** It is recorded 🟢 SHIPPED and it was true only of `app/page.tsx`. Every other marketing surface hand-rolled `maxWidth: SECTION_MAX, margin: '0 auto'` with `const SECTION_MAX = 760` — **the retired third measure AND the centring, in one declaration, at 34 call sites across seven files** (`/about`, `/charity-runners`, `/plans`, `/pricing`, `ArticlePage`, `ArticleHub`, `PlanPage`, and therefore every article and every plan page). `SiteHeader` and `SiteFooter` are `SITE_WIDTH = 1100` centred, so the chrome's content edge and the page's differed by roughly 170px on everything except the homepage.
>
> **The mechanism is the fix: use `Section width="read"`.** It nests — outer box at `--measure-page` and centred, inner box at `--measure-read` and *not* centred. A page that reaches for `width="full"` plus its own `innerStyle` maxWidth is re-implementing that and will get it wrong in the same direction.
>
> **The one ratified exception is the dark close**, which is centred on purpose (W-09) and declares itself with `textAlign: 'center'`. A box centred for centred text is the exception; a box centred while its text is left-aligned is the defect.
>
> Gate: `lib/marketing/contentMeasure.test.ts` — the population is derived (the article catalogue, a glob over `components/marketing`), four arms falsified independently. 🔴 **The centring arm found the dark close on its first run**, which is why the exception is encoded rather than the layout "corrected": an unrecognised ruled exception is how a correct page gets broken by a check.

🔴 **The sentence above was the rule and the page was breaking it.** Found by the founder on desktop: *"those are using the full span of the page, and then everything after that has gone really centralised, it's a bit of a mess."* Measured at 1440px, the content's left edge top to bottom:

```
168 · 168 · 168 · 168 · 168 · 168 · 358 · 358 · 168 · 358 · 338
```

**Three distinct left edges, moving four times**, while the header and the footer both sat at **168**. The cause was one property: `margin: '0 auto'` on a 720px box inside an 1100px frame centres it, pushing every prose band **190px inboard** of everything else.

**The measure was never the defect.** 720px for prose is right; a 1100px line of body text is unreadable. The centring was.

**The one exception, and it is deliberate:** the dark close is centred. W-09 makes it the page's punctuation mark and it goes last, so one break at the end reads as a full stop rather than a fifth wobble mid-page. Result: **3 left edges → 2, edge moves 4 → 1.**

⚠️ **760px is retired** (`SITE-MEASURE-THIRD-01`, filed 2026-09-22 and closed by this ruling). It was a third measure that matched no rule and existed because somebody typed a number.

⚠️ **INVISIBLE AT 375px**, where both measures collapse to the gutter. Two founder device passes missed it and a third, on desktop, did not. **A viewport is part of a design check's scope, not a detail of how it was run.**

**A `width="full"` Section re-wraps its content in the page column.** `full` opts out of the frame so a band can manage its own width (the white spotlight, the proof); anything placed inside it that is not re-wrapped in `--measure-page` renders **full-bleed**. The ProductStill trio did exactly that after sitting two moved it — **24-1412 on a 1440 viewport** against every other band at 168.

⚠️ **It survived a measurement aimed straight at it.** The edge audit collected elements carrying a `max-width`; this grid has none, so the band reported its neighbour's 168. **A measurement that only looks at elements WITH the property cannot find the one MISSING it.**

Guarded by `components/marketing/section.markup.test.ts` and `lib/marketing/sectionSurfaces.test.ts`.

⚠️ **Why this is a rule and not a suggestion.** Before it, the homepage alone carried **eleven different padding pairs** (48/56, 0/56, 72/72, 80/80 ×3, 72/72, 80/80, 112/112, 56/48, 40/0) and **eight different content widths** (1100, 900, 640, 760, 780…), none of 72/80/112 being on the canonical scale at all. Each was reasonable where it was written. Together they meant the left edge of the content moved as you scrolled. **Slickness is mostly alignment.**

---

Card inner padding: `20px` horizontal, `14–20px` vertical depending on content density.  
List gap between session cards: `12px`.  
Section gap (week → week): `28–32px`.

---


### The spacing scale — SITE-WAVE-4, 2026-09-22

**`--space-1…7` = `4 · 8 · 12 · 16 · 24 · 32 · 48`. 4px base. Never hand-type a gap above 5px.**

🟢 **APPLIED TO THE APP 2026-09-23 (`APP-SPACE-01`), a day after the site.** Wave 4 swept the
marketing site; measured the next day, `var(--space-*)` appeared **17 times in
`components/marketing` and ZERO times in `app/dashboard` or `components/shared`** against **578
hand-typed gaps** and **25 distinct values, 13 off-scale above 5px**. The site had **24 / 19** when
it was ruled — **the app was in the state the site was in before the fix**, and Wave 4's own row had
warned that *"a token family nobody applies is the `surface=` failure repeated."* Swept: **295
tokenised with no visual change, 277 shifted, none by more than 4px (260 looser, 17 tighter).**

⚠️ **THE TIE BREAKS UPWARD.** 6px is equidistant from 4 and 8, and the first cut of the sweep
rounded DOWN — tightening the app's commonest off-scale gap, **74 of them**, on the day the
complaint was that things are too close. Whitespace is a documented feature (*"restraint =
progress"*), so a tie resolves in favour of more of it.

⚠️ **BOTTOM CLEARANCE IS NOT A GAP.** Three `paddingBottom` values (120/120/80px) on
`minHeight:100% / overflowY:auto` scroll containers are the room the fixed tab bar needs; snapping
them to 48px would put content **under the nav**. They are declared exclusions in
`lib/appSpacingScale.test.ts`, the mirror of Wave 4 excluding ≤5px as line-box artefacts: one end of
the range is noise, the other is safe area, and **neither is spacing**.

🔴 **AND THE SWEEP COULD NOT HAVE FIXED THE REPORTED CASE.** § 332 already said why: *"a gap of zero
is not a gap, it is an **absent decision**."* The arc-to-tile gap read as 6px because the tile
declared **no top margin at all** — `PlanArc`'s own trailing margin was the only thing there. That
value is now declared (`--space-4`), not swept.

**Found by the founder on a phone:** *"the space between sections or tiles then next text is
inconsistent. e.g. the zone image then the next text is very close."* His exact case measured
**18px** from the stills grid to the next heading, against **50px** for a comparable break in the
same section. Nothing decided which.

**Measured before ruling:** 448 gaps across six pages at 375px, **24 distinct values, 19 of them
real spacing decisions.**

🔴 **Nineteen is the same number `SITE-TYPE-01` found for font sizes.** Type was tokenised into
16 values and **nobody looked at spacing.** Assume any repo with a type problem has a spacing
problem that has not been measured.

| | |
|---|---|
| Swept | **69 occurrences.** 32 already exact, 37 shifted by ≤4px |
| Page height impact | **largest 26px on 11,773 (0.2%)**; two pages unchanged |
| Applies to | `marginTop/Bottom`, `gap`, `rowGap`, `columnGap`, `paddingTop/Bottom` |

⚠️ **GAPS OF 5px AND UNDER ARE EXEMPT, deliberately** *(Wroblewski)*. They are line-box artefacts
between inline elements — typography, not spacing — and **193 of the 448 measured gaps were in
that band.** Tokenising them produces hundreds of meaningless diffs and buries the real ones. The
guard asserts the exempt band has not *shrunk*, so the exemption cannot be quietly swept away.

⚠️ **A value needing more than a 4px shift is not swept — it returns to the board.** One exists
(`56px`) and is listed in the test's `ALLOWED` register with its reason, rather than hidden.

**Guarded by `lib/marketing/spacingScale.test.ts`**, which reads `components/marketing` from disk
rather than from a list, and strips comments before scanning — this rule's own explanation quotes
pixel values, and a naive scan flags the paragraph describing the rule as a breach of it.
## Design Token Reference

Always use these CSS custom property names. Never hardcode hex values.

| Token | Semantic role |
|---|---|
| `--bg` | Primary background (`#F3F0EB`) |
| `--bg-soft` | Input fields, inset areas |
| `--card` | Card surfaces (`#FFFFFF`) |
| `--ink` | Primary text (`#1A1A1A`) |
| `--ink-2` | Secondary text (`#3D3A36`) |
| `--mute` | Muted / supporting text (`#8A857D`) |
| `--mute-2` | Placeholder, disabled and decorative marks only (1.90:1 on `--bg`): **never text**, so durations and meta are `--mute` (6t-j) |
| `--moss` | Primary accent — CTA, active, completion (`#6B8E6B`) |
| `--moss-soft` | Moss tint — completion dot background |
| `--moss-mid` | Moss mid — active borders |
| `--warn` | Coaching, warnings — amber (`#B8853A`) |
| `--warn-bg` | Warm amber tint — coach block background |
| `--coach-ink` | Warm dark brown — text on `--warn-bg` only (`#3D2600`) |
| `--danger` | Errors (`#B84545`) — never in training UI |
| `--line` | Standard border (`rgba(26,26,26,0.08)`) |
| `--line-strong` | Stronger border for current/active states, **and for any bordered element sitting on its own fill** — see below |

> **Which line token: does the FILL already separate them?**
>
> `--line` is 8% alpha. On a white card against the warm `--bg`, that is plenty
> — the fill has already done the separating and the border is only a definition
> edge. **When a bordered element has the SAME fill as its parent** (a `--card`
> button on a `--card` surface, or `background: 'none'` over one), the border is
> not decoration: it is the only thing saying a control is there. 8% at 0.5px is
> not enough to say it. Use **`1px solid var(--line-strong)`**.
>
> Reported from a device, 2026-09-11: *"the continue with google has lost its
> outline and blends into background."* It was `--card` on `--card` with an
> 0.5px `--line` hairline. The redeem-code input (`RedeemCodeScreen.tsx`) is
> white-on-white for the same reason and already used `--line-strong`; the rule
> is now written down rather than rediscovered.
>
> Applies to the auth screens' Google button and secondary "Back to sign in"
> button. Cards on `--bg` keep `--line`.

### v2 modernisation tokens (design_handoff_v2, 2026-09-10)

| Token | Semantic role |
|---|---|
| `--radius-sm/md/lg/xl` | Corner radii — **raised one step** to `10 / 14 / 18 / 22`px (was `8/12/16/20`). 12px reads 2019; 14–18 is the current premium default. |
| `--shadow-card` | **Card elevation** — two-layer (`0 1px 2px/.04` contact + `0 10px 28px -10px/.10` lift). See § Card Elevation. |
| `--shadow-lifted` | Heavier variant for a raised/dragged surface. Same two-layer shape, deeper. |
| `--section-gap` | `36px` (was 28) — primary section rhythm. Applied at call sites; screens set gaps inline. |
| `--ground` / `--ground-soft` / `--ground-line` | Warm near-black surface for the ONE marketing dark band. See § Dark Ground. |
| `--on-ground` / `--on-ground-2` / `--on-ground-mute` | Text on `--ground`. |
| `--moss-on-ground` | `#8FB08F` — moss lifted for dark grounds (the brand moss goes muddy below ~20% luminance). Use for **any** moss on `--ground`; never `--moss` there. |

---

## Card Elevation (design_handoff_v2)

Primary white cards carry `box-shadow: var(--shadow-card)` — a 1px contact shadow that seats the card on the warm ground plus a wide, heavily-offset soft layer that lifts it. Both sit below the threshold where a shadow reads as decoration: **you feel it, you don't see it.** Before this, cards were effectively flat and the app read as a document, not an interface.

**Scope — apply to primary `--card` surfaces only:**
- **Yes** — standalone white cards: `SessionCard` (not the transparent skipped state), `DoneSessionCard`, `PlanIntroCard`, `NotificationRow`, `ZoneRings`, `TrendCard`, and marketing content cards.
- **No** — contextual surfaces on `--warn-bg` (`CoachNoteBlock`, `PendingAdjustmentBanner`) and data surfaces on `--bg-soft` (`PreRunBandCard`, locked/empty states). These stay `box-shadow: none`.
- **No** — chrome (bottom nav): a top hairline, not a floating card.
- **Never nest.** A shadowed card inside a shadowed card doubles the effect and looks cheap — the parent carries the elevation, the children don't.

> Live-app follow-up (device-verified): the inline `StatCell`/`StatRow`/`ActionListCard` primaries inside `DashboardClient.tsx` were left for an on-device pass — they sit inside other containers on the Coach/Me screens where nesting must be checked visually.

## Proof-by-contrast block — `SameWeekTwice` (W-04, 2026-09-21)

Two outcomes of one real prescription, side by side, on a marketing page.

- **The prescription is generated, not transcribed.** `generateRulePlan` at render time, out of a named published plan, with a link to it. The block cannot drift from the plan it cites.
- **The verdict is the product's own function.** `zoneWeekStatement()` writes those sentences inside the app; the page runs it rather than paraphrasing it. Change the product's wording and the page changes with it.
- Outcome dots: `--warn` for drifted, `--moss` for held. This is P-01's semantic pair, and a marketing page is where it has to mean the same thing it means in the app.
- Two columns on `repeat(auto-fit, minmax(min(100%, 280px), 1fr))`; stacks at 375.
- **A labelled illustration line is mandatory** where any value is not measured.

⚠️ **The rule that makes this honest, and it is Hutchinson's:** *"use real generated plans, or do not build it. The outcome half is where you will be tempted to invent numbers."* The prescription and the verdict are real. The executed heart rates are an illustration and the page says so, because with roughly three users there is no honest aggregate to quote.

⚠️ **IT MAKES NO OUTCOME CLAIM, ON PURPOSE.** It does not say the held week produces adaptation or the grey week wastes it. That is physiology, it belongs to W-03, and W-03 is with the Coaching Board. What it shows is that the app can tell the difference — a claim about the product, and demonstrably true. **Do not "strengthen" this block with a result.**

---

## Numbered journey steps — marketing (W-02, 2026-09-21)

A sequence of short steps on a marketing page. Deliberately the PLAINEST block on the page: no cards, no borders, no component stills.

- `<ol>` on `repeat(auto-fit, minmax(min(100%, 240px), 1fr))`, 4-across at 1280 and one column at 375.
- Each step: a **moss two-digit numeral** (`01`, 13px/700, `tabular-nums`, `aria-hidden`) beside an `<h3>` (16px/600) and one sentence (14.5px, `--ink-2`).
- The numeral is decorative — it is `aria-hidden` because an ordered list already announces order to a screen reader, and "01 One session one screen" read aloud twice is noise.

**Why plain, and why this is a rule rather than a preference.** The sections either side of it on the homepage already carry the page's proof: "Three things" pairs each claim with a REAL component (§ ProductStill), and "Personalised, not generic" shows the wizard answers generating a session card. A third showcase block makes the page repetitive and the eye stops reading any of them. ⚠️ **Do not "upgrade" this to cards.** Its restraint is the design, and it is the register the SLT's recorded dissent argued for: *"a site that is a touch too plain is congruent with 'you're trying hard, that's the problem'."*

---


### ⛔ The step numeral must be PERCEIVABLE — reversed 2026-09-22

**`fill="var(--mute)"` (#6D6963, 4.80:1 on `--bg`). Never a ground token.**

🔴 **This reverses a `DESIGN-V3` decision, and the reason it was made is the reason it
was reversed.** The numerals were `fill="var(--bg-soft)"` — **1.07:1** — and the source
comment said so explicitly, adding that they were *drawn as SVG because "axe does not
evaluate SVG as text"*.

**That is not an accessibility decision. It is a decision not to be told about one.** And
it failed on its own terms: the founder, the target reader, could not see the numbers, so
the page paid up to 88px of vertical space four times for marks nobody perceived.

**Sierra's framing decided it: 01/02/03/04 is WAYFINDING.** It tells the reader this is a
sequence, there are four, and where they are in it. Either it is perceivable and does that
job, or it is deleted and the space is reclaimed. **Invisible-but-present is the worst of
both.**

| | |
|---|---|
| Threshold | **3:1** — the AA bar for graphics and large text, not 4.5:1. These are 72px glyphs |
| Chosen | `--mute`, the muted supporting-text token |
| ⚠️ Rejected | `--moss` (3.24:1) technically qualifies but carries the *"held the zone"* semantic (P-01); spending it on furniture dilutes it. `--mute-2` fails at **1.90:1** |
| ⚠️ Never | `--bg`, `--bg-soft`, `--card`, `--line` as a fill. **A ground token can never clear 3:1 on its own ground** |

**It stays SVG.** The glyph is drawn into a 120×70 viewBox and scaled to `--fs-step`, which
is a legitimate presentation choice and always was. What changed is that it is no longer a
way around the checker.

**Guarded by `lib/a11yContrast.test.ts`.** ⚠️ **That file could not previously see this
defect** — every other check in it reads TOKENS pairwise and never looks at where a token
is USED, so a ground token used as a fill passed everything. Same shape as
`--surface-moss-wash`: legal in `globals.css`, forbidden by a rule here, and the two never
met.
## Section grounds — three, and each one means something (W-08, 2026-09-21)

**The marketing site does not alternate band colours.** It has exactly three grounds and each is spent on purpose:

| Ground | Where | Why |
|---|---|---|
| `--bg` | every content section | the page. Cards in `--card` do the structural work on top of it |
| `--card` (white) | **one** section per page | a spotlight, not a rhythm |
| `--ground` (near-black) | **one** section per page, last | the close. See the receipt band below |

**What this replaced:** `--bg` alternating with `--bg-soft`, two warm tones **eight points apart**, propped up by hairline borders top and bottom. At that distance banding reads as a smudge rather than a rhythm, and the hairlines holding it together are the decorative dividers this document bans. `--bg-soft` returns to its documented job: inset areas and input fields.

**Where the white band is spent on the homepage:** *"One week, run two ways"* — the proof section.

> ⚠️ **AMENDED 2026-09-22 (Design Board, SITE-WAVE-1b-iii). This line previously read:**
> *"Probably not for you if…. Anti-qualification is the most distinctive thing on the site
> and the one thing a funded competitor will not copy."*
>
> **That was true of a page whose proof sat at 52%, and sitting two moved the proof to
> 24%. We changed the premise ourselves, two hours earlier.** Sierra's finding decided it:
> the refusal sections are the brand enjoying itself — good writing, zero transfer — while
> the proof is the only section that makes the reader better at running, and the one a
> competitor whose whole proposition is encouragement **structurally cannot print**.
>
> **The arithmetic mattered as much as the argument.** The page has exactly ONE movable
> ground change: W-09 binds the close to last, and this table permits one white spotlight.
> Spent at 63% of a 14.6-screen page it left the first two thirds one uninterrupted ground,
> which is the founder's measured complaint. **First ground change: screen 9.2 → 3.4.**
>
> The refusal keeps its content and its position; it loses the emphasis.
> Guarded by `sectionSurfaces.test.ts`.

⚠️ **A competitor teardown proposed cream/white alternation across every section, and it was rejected.** Alternation makes a ground change mean nothing; two of them mean something. Recorded so the same proposal is not re-imported from the next teardown.

---

## Dark Ground — "The receipt" band (design_handoff_v2)

> ✅ **Gated by `lib/marketing/sectionSurfaces.test.ts`**, which holds *"exactly one near-black section per marketing page"* (ADR-008) across **every** `page.tsx`, not just the homepage — `/about` once carried a full-bleed `inset` band for weeks because the population was one file.

**Exactly one** near-black section per marketing page. It is a **punctuation mark, not a theme** — ADR-008 (single light theme, no dark mode, no toggle) stands. A second dark section would make it a dark theme; don't.

- Surface `--ground`, text `--on-ground`, padding `112px 24px`, inner `max-width 760`, centred.
- Eyebrow (`--moss-on-ground`) → statement (italic 500, `clamp(32px,5vw,48px)`, `--on-ground`) → body (`--on-ground-2`) → light-on-dark CTA (`color:--ground` on `background:--on-ground`) → **wordmark-only sign-off** (`<Wordmark size="sm" variant="light" />`).
- **Never pair a second locked brand line** (tagline/statement) on this surface — one voice moment only (brand.md; DIV-021).
- **No device frame on `--ground`** — a `PhoneFrame` renders its screen ground dark on a dark section (undiagnosed). Keep frames on light sections.
- Home: `app/page.tsx` closing band. Reference implementation.

## Marketing device frame — `PhoneFrame` (design_handoff_v2)

`components/marketing/PhoneFrame.tsx` — a still (not a live demo) of the Today screen in a phone shell, for the marketing hero. A faithful **static** composition of the real Today anatomy (§1 SessionCard, § Session Card Layout) in Warm Slate tokens — the live screen can't mount on a public page (auth + data + client bundle). Fixed composition: 30px status bar + **700px content** + 60px nav = **790px screen** (810 outer, including the 10px frame padding). *(Corrected 2026-09-11: this doc said 654/744, which had been stale since the content box grew.)*

**The crop is STRUCTURAL, not measured.** The content box is `overflow: hidden`, so a composition that outgrows it is clipped at the fade — which is the "screen scrolls" illusion the fade already implies. This replaced a hand-measured crop that broke silently: the content div is `position: relative` and the nav is `static`, so when cards pushed content ~32px past `CONTENT_H` it painted straight OVER the nav and **the nav disappeared**. A measurement maintained by memory is not a measurement.

**`.phone-fit` is required at every mount site** (`globals.css`). The frame is a fixed 340px wide with `flexShrink: 0`, so on a 375px phone a section with the standard 24px gutter left 327px and the frame forced the whole DOCUMENT to ~388px: every page scrolled sideways and hero headlines clipped mid-word. Below 430px the wrapper takes the post-scale box (292 x 697) and the child scales from its top-left. **Note `transform` alone does not fix this** — it changes painting, not layout, so the first attempt scaled the frame and the page overflowed by exactly as much as before.

Presentational, no hooks — renders inside the server-component page. **Light sections only** (the frame renders its screen ground dark inside a `--ground` section; cause undiagnosed).

### Mockup text owes AA — the exemption is about SCALE, not contrast (A11Y-MOCKUP-CONTRAST-01, Design Board 2026-10-02)

**The device mockups are exempt from the site's TYPE SCALE and are NOT exempt from contrast.**
Those are two different exemptions, and conflating them is how nine AA failures sat on the
homepage being described as decoration.

🔴 **THE HOMEPAGE MOCKUP IS OPERABLE, SO IT IS NOT DECORATION.** `PhoneShell` sets
`aria-hidden={interactive ? undefined : 'true'}` and `TabbedPhone` **passes `onTab`** — so the
primary mockup is deliberately **not** hidden, because a tappable nav must be exposed. Its text
is in the tab order and reachable by assistive tech. `ProductStill` and the `/charity-runners`
frame pass no `onTab` and *are* hidden. ⚠️ **The filing asserted the opposite** — *"the root
already carries it, so a screen reader skips the mockup correctly"*. **Check the prop, not the prose.**

**The rule: inside a mockup, text below 24px may not use `--moss`, `--warn` or `--mute-2`.**

| Don't, below 24px | Use instead | Ratio on `--card` |
|---|---|---|
| `--moss` (3.68) | **`--moss-strong`** | 5.48 |
| `--warn` (3.25) | **`--warn-strong`** | 5.48 |
| `--mute-2` (2.16) | **`--mute`** | 5.45 |

⚠️ **The filing also claimed "no colour in the palette can reach 4.5:1 at that size." Measured:
false.** Every offender had an existing counterpart, so **no token was added** and there was no
palette change.

✅ **AT OR ABOVE 24px, `--moss` IS CORRECT AND MUST NOT BE DARKENED.** WCAG large text owes
**3:1** and `--moss` is 3.68, so the 56px hero word stays. Converting it would change the drawing
for zero accessibility gain. **The carve-out is bounded:** if that word drops below 24px, `--moss`
stops being acceptable on it, and the check asserts that boundary.

✅ **Fills and borders keep `--moss`** — `globals.css` already records that it "was left alone for
fills and borders, where 3:1 is the correct bar". Backgrounds, dots, accent bars, SVG strokes: unchanged.

🥇 **ONE CONVERSION WAS A FIDELITY FIX, WHICH INVERTS THE USUAL OBJECTION.** The mockup drew its
primary CTA as `background: var(--moss)` while `.btn--primary` is `var(--moss-strong)` — **the
drawing was drawing the button wrong.** So *"forcing a mockup onto a governed scale would make the
drawing wrong to make a grep clean"* does not apply here: this made it more faithful.

🔴 **THE CHECK IS AN ALLOW-LIST, NOT A COMPUTED RATIO, AND THE REASON IS WORTH KEEPING.** The
ratio version was written first and discarded after **seven confident wrong findings**: it paired
each `color:` with the nearest preceding `background:` inside a 400-character window, which crosses
JSX object boundaries, so text was measured against a **6px dot's** fill and a session **accent
bar**. Every ratio was right; every ground was wrong. **A rendered ground is a property of the DOM
tree, not of text proximity**, so it is not statically decidable and a static check must not
pretend otherwise. The authoritative measure stays axe / Lighthouse on the live page.

Guarded by `lib/a11yContrast.test.ts` § A11Y-MOCKUP-CONTRAST-01, falsified four ways including a
**negative** case (`--moss` at 56px stays green) and a **boundary** case (shrink it to 20px → red).

## Real app components on marketing pages — `ProductStill` (GTM-SITE-02, 2026-09-11)

> ⚠️ **AMENDED 2026-11-05 — `SITE-EFFORT-RECORD-01`.** The trio's third still is `EffortRecord`, not `ZoneRings`, on a **founder overrule** of the REVERSED `Dropping ZoneRings` row. ZoneRings is **retained on the site** in `TabbedPhone`'s Coach tab and `realComponents.test.ts` asserts it. ⚠️ **A still carries a CLAIM, so changing the still changes the words above it:** the pillar's body moved from *"no noise, no dashboards"* (proved by four rings) to one picture where every other app puts a dashboard. Leaving the old words under the new evidence is the three-card proof band's error in a new coat.

> 🔑 **AMENDED 2026-11-16 — `SITE-FRAME-TAXONOMY-01`. THE SITE HAS FOUR FRAMING DEVICES AND EACH IS AN OWNER, SO DO NOT ADD A FIFTH AND DO NOT MERGE THESE FOUR.** A filing counted six exported names as *"six ways to frame a product visual"*; measured, they are **one device chrome** (`PhoneShell` — geometry declared once, extracted 2026-09-21 *"so there is ONE phone on this site"*), **one Today still** (`TodayStill`, exported by `PhoneFrame` and **imported** by `TabbedPhone`, never redrawn), **one trace geometry** (`HrTrace` owns `TRACE_VIEWBOX`/`KEEN_PATH`/`HELD_PATH`; `HeroTrace` animates them), and **this inset**. 📱 **The two device presentations are a measured decision, not drift:** `PhoneFrame` is a SERVER component so `/charity-runners` takes no client boundary, where `TabbedPhone` carries 8 hooks — `clientBundleBoundary.test.ts` exists because this site silently went **110 kB → 251 kB twice**. ⛔ **And this inset may not be collapsed into any of them:** `design-rulings.md` killed `--surface-moss-wash` on 2026-09-21 with *"if a card needs emphasis, it is an inset — `--bg-soft` + one hairline, ProductStill's pattern"*, so removing it reverses a kill. Held by `lib/marketing/siteFrameOwners.test.ts`.

**The rule: a marketing page renders the REAL component. It does not draw a picture of one.**

The homepage used to hand-write CSS imitations of app surfaces (`MockSessionCard`, `MockReflectCard`, `MockCoachNoteCard`) beside text cards describing the product. They drifted, exactly as `PhoneFrame`'s wordmark did: the coach mock painted its rail `--moss` while the real `CoachNoteBlock` uses `--warn`, so the site showed a coach note in the colour that does not mean "coach".

**Most shared components mount directly in a server-rendered marketing page.** This was wrongly believed to be impossible, and an entire backlog item sat parked on the belief. Check before assuming: of the 33 files in `components/shared/`, **16 carry no `'use client'` directive at all**, including `SessionCard`, `CoachNoteBlock`, `ZoneRings`, `ZoneBar`, `RestraintCard`, `PlanArc` and `SessionSteps`. A component only needs a wrapper if it is genuinely `'use client'` **and** takes a required function prop. (Count it with `grep -l "^'use client'"`, not `head -1`: three of the client components carry the directive below a comment block, so a first-line check undercounts them.) `SessionCard`'s `onClick` is optional; passing nothing renders the static card.

**`components/marketing/ProductStill.tsx`** is the frame they sit in: an **inset**, not a card. `--bg-soft`, one hairline, **no shadow of its own** — because `SessionCard` and `ZoneRings` bring their own white card and shadow, and wrapping those in another card is card-in-card with two stacked shadows (banned, § What Not to Build). The inset reproduces the ground the surface has in the app. Its caption names **the screen the surface actually lives on**, so check before writing one: `ZoneRings` is on **Coach**, not Today.

**Skip the frame when the section ground is already `--bg-soft`** — that IS the app's ground, and an eyebrow above the component is already the caption. Two labels on one object is a label too many.

**Sample data lives in `lib/marketing/demoSurfaces.ts`, never inline.** Markup is the thing that must not be duplicated; the data is what is left over. Keep it to ONE coherent runner: `PhoneFrame` and the homepage `SessionCard` are presented as the same person's session, so a change to one is a change to both.

**Distance strings come from `lib/format.ts`, including in hand-built stills.** ADR-015 makes it the sole owner. `formatDistance()` emits `8km`, never `8 km`. `PhoneFrame` had drifted to `8 km` in two places and it only became visible when the real card was put beside it.

**Grid gotcha.** A `subgrid` child with no `grid-template-columns` gets an implicit `auto` column that sizes to **max-content**. `SessionCard`'s detail line is `white-space: nowrap`, so the track grew to 321px inside a 272px box and the page scrolled sideways at 320px. Set `gridTemplateColumns: 'minmax(0, 1fr)'` — the grid equivalent of `min-width: 0` on a flex child.

Guarded by `lib/marketing/realComponents.test.ts`: fails if an import goes away, if an import stops being rendered, if a `function Mock*` reappears, or if either file hand-writes a distance `formatDistance()` would not emit.

## Marketing feature row (GTM-SITE-02, 2026-09-11)

A 3px rail, a name, and **one sentence on what it does for the runner**. Used on `/pricing` (both tiers), `/charity-runners` and `/about`.

```
│ Every run read back to you
│ Whether you actually held the zone, what your heart rate did, and
│ the weekly score for how disciplined the week was.
```

- Rail `3px`, `border-radius: 2px`, `align-self: stretch`. **Moss for paid/positive rows, `--line-strong` for neutral ones.**
- Name: 15-16px / 700 / `--ink`. Detail: 14-14.5px / 1.55 / `--ink-2`.
- **The sentence is not optional.** A bare list of feature nouns tells a first-timer nothing, and this audience is often a first-timer. It is the one thing competitor pricing pages do better than most.
- Deliberately NOT a card grid. Four boxed cards in a row was more card soup on pages that already had ~20 rounded rectangles; this is the same visual language as session cards (accent, not flood).

## Section title accent line (GTM-SITE-02, 2026-09-11)

`SectionTitle` takes an optional `accent`, rendering a **second line in `--moss`**.

> Every run ends up in
> **the same grey zone.**

- Borrowed from a competitor that gradients the second half of every headline. **Gradients are banned here** (CLAUDE.md), and the useful part was never the gradient, it was the RHYTHM: a coloured second line tells the eye which half of the sentence carries the argument.
- **Split on the clause that IS the argument**, never an arbitrary midpoint. A single-clause headline gets no accent rather than being forced into two.
- One moss line. Not a gradient, not a third colour.

## Two-column marketing hero (GTM-SITE-02, 2026-09-11)

Copy left, product right, at the site width; collapses to one column below ~420px where copy leads and the device follows.

- `repeat(auto-fit, minmax(min(100%, 420px), 1fr))`. The `min(100%, …)` is load-bearing: without it the column floors at 420px and overflows a phone.
- **Left-aligned**, per "left-aligned content with a consistent horizontal margin, never centred-only layouts". The homepage's previous centring was never a reviewed decision.
- Hero type drops to `clamp(34px, 3.6vw, 52px)`. `design_handoff_v2` raised it to 68px for a FULL-WIDTH hero; in a half-width column that reads cramped rather than confident.
- **The H1 is the runner's symptom, the paragraph is the diagnosis** (HERO-SYMPTOM-H1-01). Two lines at 375 and 1440, one at 768, with no forced break. A new headline is measured at those three widths before it ships.
- **Why it exists:** the device shot sat two sections down, so a first-time visitor read a headline, a paragraph, a price and a hardware caveat before seeing evidence the software exists.

## FAQ disclosure (design_handoff_v2)

Native `<details>`/`<summary>` — zero-JS, server-rendered, keyboard-accessible; no new interaction model. Marker reset lives in `globals.css` (`summary::-webkit-details-marker`); the `+` affordance rotates to `×` on open. Dry brand voice, prices from `PRICING`.

**FAQ-01 (2026-09-29): the same markup now runs in the app, and the CONTENT has one owner.**
`lib/faq.ts` is the single source of every question-and-answer pair; `FaqScreen` and
`/support` render it and never declare one. Two exclusions are declared in the gate:
`charity-runners` (code-specific entries, and the source the cleared claims were lifted
from) and `plans.ts`'s `extraFaqs` (bound to one plan's landing page).

⚠️ **The `+` → `×` rotation lives in `globals.css`**
(`details[open] > summary > span[aria-hidden]`), so the marker must be a **direct
`aria-hidden` span child of `summary`**. No class, no local rule.
🔴 **And it is measured over a frame, not at `t=0`** — reading the computed transform
immediately after setting `open` returns the identity matrix mid-transition, which reads
as a broken marker. Nearly filed as a defect against working code.

⚠️ **NO `FAQPage` JSON-LD on new surfaces.** Google retired FAQPage rich results in
**May 2026**; we already ship the dead schema in two places (`SEO-SCHEMA-STALE-01`).
Adding more is surface area that reads to the next person as an SEO win.

---

## Component Patterns

### The staged block page — a published BLOCK is not a published PLAN *(SITE-STAGED-PLAN-01, Design Board 2026-11-06)*

A `/plans` page whose engine output is a `base_build` block rather than a race plan. One exists: `/plans/never-run-before`.

**It is a SIBLING of `PlanPage`, not a branch inside it.** 🧭 Zhuo: *"the nine are 'pick your race, here is the plan'. A reader arrives knowing their distance. This page's reader does not have a distance; they have a doubt. Dropping it into the same template means inheriting an H1 that names a race we may not claim, a stat row whose numbers are wrong, and a hub that files it next to Sub-4 marathon."*

| Rule | Why |
|---|---|
| **No race H1, no race day, no countdown, no breadcrumb naming a distance** | 🏃 §116 Am.10. ⚠️ `target_found` is **TRUE** on this plan — a real race block sits past the checkpoint — which makes the rule bind **harder**: a page that can see a race is more tempted to claim it |
| **The hero is the ENGINE's first-week instruction, verbatim, read off the plan** | ✋ Silvanto: *"that sentence is the page. It is the engine speaking to someone who is frightened, and it tells them to walk before they need to."* Reading it rather than quoting it is also what stops it drifting |
| **The stat row carries the block's own measured numbers, or there is none** | The nine's row (weeks / days / distance) is wrong here in every cell |
| **The volume column CHANGES UNIT, and its header changes with it** | ✋ *"A footnote explains an absence; a changed unit shows a progression."* 📱 At 375px a header that does not change makes a reader read `30` as kilometres. ⚠️ **The boundary is DERIVED** — the first week carrying a `distance_km` — never a typed week number |
| **The checkpoint is a DOOR, in the runner's favour** | ⚕️ *"where the plan gets built from what you actually ran, which may be less."* 🎓 Sierra: *"this reader has spent a lifetime not clearing hurdles"* — never a target to clear |
| **It states it is ONE runner's plan, inputs named, in the body** | 🩹 Willy: a 55-year-old with a knee history is otherwise reading somebody else's plan |
| **No "couch"; no race distance in the slug or h1** | 🎓 the category's word, and contemptuous about the person it names. 🎪 the moment a distance appears the reader anchors on it |
| **Hub: one lead item ABOVE the groups. Not in the nav** | 📱 it belongs to neither "by distance" nor "by goal time", and a third group for one page is a taxonomy error |

Check: `lib/marketing/stagedPagePromise.test.ts` (8 arms, falsified four ways). ⚠️ **Not an engine invariant:** `validatePlan()` takes a `Plan` and cannot see a page.


### 1. SessionCard

Four states: `future` (default), `current`, `done`, `skipped`.

**Visual anatomy:**

```
┌─────────────────────────────────────────────┐
│ ▌  Easy Run                         10.0km  │
│    Zone 2 · ≤145bpm                  60min  │
└─────────────────────────────────────────────┘
```

**Structure:**
- **Left accent**: 3px solid vertical bar, `getSessionColor(session)` from `lib/session-types.ts` — sole owner. **Pass the SESSION, not a bare type** (PLAN-LONGRUN-COLOUR-01, 2026-09-12): the engine models a long run as `type: 'easy'`, so a type alone cannot pick the accent and `--s-long` was unreachable for every engine-generated plan. The owner resolves it through `isLongRun`, which reads the stamped `role` — never the display label, which the AI enricher rewrites (D-17). A bare string is still accepted for call sites that genuinely hold only a type; those cannot detect a long run, by construction. This doc named `getSessionColor` the sole owner while `PlanCalendar` indexed `SESSION_COLORS` directly — a documented claim with no mechanism behind it, now true.
- **Name**: 15px 600 `--ink` (future/current), `--mute` (done)
- **Detail**: 12px 400 `--mute`, hidden when skipped
- **Right distance**: 17px 700 tabular-nums `--ink` (future), 14px 600 `--mute` (done)
- **Right duration**: 11px 400 `--mute-2` below distance
- **Tap target**: full card width, min-height `64px`
- **Radius**: `var(--radius-md)`

**State rules:**

| State | Background | Border | Accent | Name colour |
|---|---|---|---|---|
| `future` | `--card` | `1px solid --line` | Full opacity | `--ink` |
| `current` | `--card` | `1px solid --line-strong` | Full opacity | `--ink` |
| `done` | `transparent` | none | 0.3 opacity | `--mute` + moss check circle |
| `skipped` | `transparent` | `1px dashed --line-strong` | 0.2 opacity | `--mute`, no strikethrough |

Done state: 16px moss check circle (--moss-soft bg, --moss stroke), name in `--mute`, "● via Strava · {activityName}" in 11px `--mute` with the ● alone in `--strava` (6t-j: the orange is a mark, never words; `--strava` text is 2.99:1 on `--bg`).

Skipped state: "Skipped" label 11px 500 `--mute` right side. It was red and struck through until `TODAY-SKIPPED-TENSE-01`: red is for errors.

Reference: `components/shared/SessionCard.tsx`

---

### 2. Session Card (Expanded / Session Detail)

Full screen. Back arrow top-left. Session opens into a dedicated screen — not an in-place expand.

```
[←]

[Day · Week eyebrow]       ← 10px 600 --mute uppercase
[Session title]            ← 16px 700 --ink
[Type chip right]          ← 10px 700, coloured bg at 15% opacity

┌─────────────────────────────┐
│ ▌  [HR target] · [Zone]    │  ← metric row
│    [Distance] · [Duration]  │
│ ─────────────────────────── │
│  [Session description]      │  ← 14px 400 --ink-2
└─────────────────────────────┘

[RPEScale]                 ← if session complete
[CoachNoteBlock]           ← label "HOW TO RUN IT"  (only when session.run_walk_strategy)
[CoachNoteBlock]           ← variant="why", label "WHY THIS SESSION"
```

Zone order (canonical, INV-UI-005):
1. Run type · Zone · HR target · Pace bracket · Distance + duration
2. Session description
3. **How to run it** — the §117 run-walk interval, when the session carries one
4. Why / coach notes

**"HOW TO RUN IT" — the run-walk prescription (RUNWALK-VISIBLE-01, 2026-09-23).** Renders
`session.run_walk_strategy` through the existing `CoachNoteBlock` (default variant, the `--warn-bg`
contextual surface). **No new pattern and no new component** — which is why this shipped without a
Design Board sitting.

- **Above "WHY THIS SESSION", deliberately.** It is an INSTRUCTION, not a rationale, and the zone
  order above puts the prescription before the why. The block below it makes exactly that argument
  about its own placement.
- **No `<AIMark />`.** `runWalkStrategy()` is rule-engine copy from §117, not model output.
- 🔴 **WHY IT EXISTS: the field was written for three days and rendered NOWHERE.** `applyRunWalk`
  stamped `run_walk_strategy` onto every running session of a finish-goal plan from 2026-09-20;
  **zero files under `app/` or `components/` read it, and `git log -S` found zero commits ever.**
  `INV-PLAN-RUNWALK-PRESCRIBED` was green throughout, because it asserts the stamp is in the plan
  JSON and **cannot see a screen**. §117 Am.3's entire safety argument is that the walk break is
  PRESCRIBED — McMillan: *"'run 40 minutes, walk if you need to' is a **dare**. '6 minutes running,
  1 minute walking, ten times' is a **session**."* **We were shipping the dare.**
- **Gated by `lib/plan/prescribedFieldsRendered.test.ts`**: every engine-written session field must
  have a UI reader, and every RESERVED field must still have NO producer. ⚠️ Comments are stripped
  before scanning, because the first cut of that gate was satisfied by **this block's own comment**.

Reference: `DashboardClient.tsx` → `SessionPopupInner`

---

### 3. Week Strip (Planzy-style)

Horizontal day selector. Compact. Always visible above session list.

```
  Mo  Tu  We  Th  Fr  Sa  Su
  ●   ○   ─   ●   ○   ○   ─
```

- Day label: 3-letter abbreviation, `0.6875rem`, `--mute`
- Indicator dot:
  - `●` filled `--moss` — today with session
  - `●` filled `--mute` — has session, not today
  - `○` outlined — has session, future
  - `─` dash — rest/empty
  - `✓` checkmark (`--moss`) — completed
- Active day: moss dot + day label in `--moss`
- Scroll horizontally if multi-week view needed
- Min tap target per day: `44px` wide (iOS HIG)

---

### 4. Stat Row

3–4 metric pairs in a horizontal row. Used in weekly summary, plan overview.

```
┌──────────┬──────────┬──────────┬──────────┐
│  42.3    │  5h 20m  │   84%    │   8/12   │
│  km      │  total   │  zone 2  │  done    │
└──────────┴──────────┴──────────┴──────────┘
```

- Equal-width columns, `flex: 1`
- Value: Inter 700, `1.5rem`, tabular-nums
- Label: Inter 400, `0.75rem`, `--mute`
- Dividers: `1px solid --line` between columns (not around)
- Background: `--card`

---

### 5. Section Header

```
Week 14  ·  Apr 14–20          62km planned
```

- Left: Inter 700, 13px, week number + date range — `--ink`
- Right: planned volume, `--mute` weight
- No background, no box
- Margin above: `32px`, margin below: `8px`

---

### 6. Session Type Chip

Small pill label. Used in session detail eyebrow.

```
[ EASY ]  [ LONG ]  [ TEMPO ]
```

- Font: Inter 700, `10px`, uppercase, `letter-spacing: 0.08em`
- Padding: `3px 8px`
- Background: session colour at `15% opacity`
- Text: session colour
- Radius: `4px`
- Never use full solid background

---

### 6b. Marketing Site Chrome — `SiteHeader` / `SiteFooter` (GTM-SITE-01, 2026-09-10)

> **Amended 2026-09-11 (GTM-SITE-02) — three nav items, and the header MUST wrap on a phone.**
>
> Nav is now **Plans · Pricing · Comparisons**. The third item was added on the original two-item ruling's own reasoning rather than against it: the menu exists for sections people cannot otherwise find, and there was no pricing page at all, which the SLT called a commercial defect.
>
> **It does not fit a phone on one row, and that is a measured fact, not a worry.** At 375px the row came to 433px (wordmark 60 + Plans 37 + Pricing 47 + Comparisons 90 + the 104px CTA pill, plus gaps), so the whole DOCUMENT was 433 wide and every page scrolled sideways. It was already within a few pixels of overflowing with TWO items.
>
> Below 430px the links therefore wrap to their own row under the wordmark, and that row wraps again so the CTA drops to a third line on a 320px SE. Rules live in `globals.css` (`.site-nav-row`, `.site-nav`). **Nothing is hidden and no hamburger is introduced** — chrome the design system rejects — so every destination stays one tap away at any width.
>
> **The CTA is INSIDE `.site-nav`, not a sibling of it.** Assuming otherwise cost a wrong fix: the group carries four items, so it needs `flex-wrap` too.
>
> **If a fourth nav item is ever proposed, measure first.** `/about` was deliberately put in the footer only for this reason.

> **Amended 2026-09-21 (W-01b) — the fourth item was proposed, measured and TAKEN. Nav is now Plans · Pricing · Comparisons · Guides.**
>
> Measured on the live site at both widths, which is what this rule demanded:
>
> | | header height | overflow |
> |---|---|---|
> | 1280px, 3 items | 64px | none |
> | 1280px, **4 items** | **64px — free** | none |
> | 375px, 3 items | 100px (2 rows) | none |
> | 375px, **4 items** | **141px (3 rows), +41px** | none |
>
> ⚠️ **Shortening "Comparisons" to "Compare" was measured too and saves NOTHING** — still 141px. The row is the cost and there is no clever way around it.
>
> **Taken on this section's own test:** *"the menu exists for sections people cannot otherwise find."* Guides was reachable only from the footer while Comparisons, the same class of section with two articles, sat in the nav. That was an inconsistency rather than a decision, and it surfaced because the founder asked how anyone was supposed to find the guides.
>
> ⚠️ **A FIFTH costs a FOURTH ROW, not a wrap.** Measure again, and treat 375px as the binding width.
>
> **Also added: the two content hubs cross-link.** Each was a dead end — a reader finishing the guides had no route to the comparisons and vice versa, with only the footer joining them.

**Scope: the public marketing site only** (`/`, `/plans`, plan spokes, `/comparisons`, comparison articles, `/support`, `/privacy`, `/terms`). The authenticated app keeps its own chrome (§7 bottom nav); these two never appear inside the app.

**One component each. No page hand-writes site chrome.** Before this there were five hand-written headers and four footers, plus three pages with neither:

| page | wordmark | linked to `/` | width | right side |
|---|---|---|---|---|
| `/` | 20px | **no** | 1100 | Free plans, Comparisons |
| `/plans` | **32px** | yes | 760 | Get the app |
| `/compare` | **32px** | yes | 760 | Get the app |
| plan spokes | **32px** | yes | 760 | Plans, Get the app |
| articles | **32px** | yes | 760 | Get the app |
| support / privacy / terms | 20px | yes | — | "← Back", **no nav, no footer** |

The wordmark changed size as you navigated (20 → 32 → 20), the homepage wordmark was not a link, and the legal pages were dead ends with no route back into the site.

**Header anatomy**
- Wordmark `sm` (**20px**) everywhere. That is the documented header step in `Wordmark.tsx`. One size, no callsite override.
- Always linked to `/`, always left. Nav + CTA always right.
- Nav is exactly **two** items — Plans, Comparisons. It exists because there are two content sections users cannot otherwise find, not because sites have menus.
- Current section marked with `--moss` + weight 700 and `aria-current="page"`. Never a box or pill.
- One button in the chrome: the App Store CTA, a compact `--moss` pill. It is the only colour in the header.
- `position: sticky` + a single hairline `--line` bottom border.

**"Pop" means presence, not decoration.** The header is sticky so it never leaves, carries one point of moss, and marks where you are. **No shadow, no gradient, no motion, no scroll listener, no client JS** — the header is a server component and active state is a prop, not `usePathname`. (SLT review, Wood: *a sticky header is structural, an animated one is decorative*.)

**ONE width everywhere — `SITE_WIDTH`, a constant, not a prop.**

The first version took a `width` prop so the header matched its page's CONTENT width (1100 homepage, 760 elsewhere), on the reasoning that a narrow header over wide content looks wrong. **That reasoning did not survive contact with the actual site.** Walking from `/` to `/plans`, the whole bar snapped narrower — consistent layout with an inconsistent span still reads as broken, and it was the first thing the founder noticed after the rebuild.

The header frame is now constant; the CONTENT column stays whatever each page needs (760 for reading measure on articles, 1100 on the homepage). That is the ordinary site-frame pattern: chrome is site-level, the text column is content-level, and they are allowed to differ. It is a **constant rather than a defaulted prop** specifically so no call site can reintroduce the drift.

**Footer anatomy** *(amended W-10, 2026-09-21 — GROUPED)*
- **Four columns: Train · Read · Company · Get {BRAND.name}**, on `repeat(auto-fit, minmax(min(100%, 150px), 1fr))`, which gives 4 across at 1280 and a 2×2 on a 375 phone. Column headings are the canonical section label (11px, 700, uppercase, **0.08em**, `--mute`).
- **The App Store badge has a home** in the fourth column. It renders nothing until the App Store URL exists, so that column is simply absent pre-approval rather than a gap.
- Copyright sits last, under its own hairline.
- ⚠️ **The link set, the labels and the order are UNCHANGED** — only the arrangement is. Nine links in one undifferentiated 13px row gave the last thing every visitor sees no structure, and "Charity runners" sat between "Comparisons" and "Support" as though a peer of both.
- 🔴 **It is NOT a dark footer, and that is a rule rather than a preference.** See § Dark Ground: exactly one near-black section per page (ADR-008). The competitor this work came from closes on **two** dark bands; we close on one, and the footer's job is to be quiet underneath it. **Weight comes from structure, not darkness.**
- **No brand statement.** The footer is navigation and legal only. Putting `BRAND.brandStatement` in SHARED chrome rendered it on all 8 pages and duplicated it on two of them (the homepage already ends on a designed 48px closing moment; `/privacy` already carries its own quiet 10px line). That is DIV-020's "over-use degrades the asset" at site scale. The voice moment is a deliberate page-level placement, never chrome.
- **One link set, one order, one label per destination**: Home · Plans · Comparisons · Support · Privacy · Terms. The current page stays in the list — omitting the self-link is what made every footer subtly different.
- Copyright line last.

**Never** re-declare a header or footer inside a marketing page. If a page needs something extra (the homepage founder note), it goes in a section **above** `SiteFooter`, not inside a bespoke copy of it.

---

### 7. Navigation Bar (Bottom)

Minimal. 4–5 tabs max. **`components/ui/NavTab.tsx` + `.nav-bar` / `.nav-tab` are the
single owner**; `NAV_ITEMS` in `DashboardClient` is the single list.

- Background: `--card` with `border-top: 1px solid --line`
- Active icon + label: `--moss` · Inactive: `--mute`
- Label: `0.6875rem` (11px), always visible (no icon-only nav)
- Height: **`--nav-h: 60px`** + safe area inset
- **The bar contributes NO vertical padding. The tab is the full 60px.**
- **It is a FLOATING PILL** (`.nav-bar--floating`): inset `--nav-pill-inset` each side, lifted
  `--nav-pill-lift` off the bottom edge, `--nav-pill-radius` (999px), **opaque**,
  `--shadow-lifted`, edge **`--chrome-edge`** (ink at 14%, NOT `--line`).

> 🟢 **NAV-FLOAT-01 — ruled SHIP twice, and recorded as a preference the board is honouring
> rather than a finding** (Sierra's distinction). Measured, it gives back no vertical space and
> makes the runner no better at running. It ships because a full-width slab welded to the bottom
> is the most category-generic element in the product, and a nav that visibly floats is costly
> signalling a competitor built on encouragement cannot copy (Collins).
>
> 🔴 **OPAQUE, AND THAT IS MEASURED.** `NAV-TRANSLUCENT-01` was killed **on the palette, not on
> the idea**: Warm Slate is a near-white ground, so white at 0.75 is **5 levels** over `--bg`, 6
> over a session card, 9 over the hero — and only **15** over amber, **19** over the moss CTA.
> Below perception on three of five backdrops, and it needed an A/B mode before it could be seen
> at all. `backdrop-filter` over a flat colour returns that colour unchanged. **Re-open only if
> the ground changes materially, or a device shows the per-frame cost is negligible.**
> `NAV-COLLAPSE-01` is **killed permanently** — the founder rejected it and its own mock
> falsified its rationale.
>
> 🔴 **THE EDGE IS THE ONLY LEVER THIS PALETTE HAS, AND FOUR ROUNDS WENT INTO THE OTHER ONE**
> (`NAV-EDGE-01`, 2026-09-26). `--bg` sits BETWEEN white and any AA-safe darker tint, so a fill
> lighter than the ground vanishes on cards and a darker one vanishes on the ground: the best any
> single fill manages is **10 levels vs the ground and 8 vs a card**, and the founder, shown an
> A/B of two materials, said *"I don't see any difference."* The **border** does **17 and 18 at
> 8%** — against both, roughly double. It is now **14%** (30 / 32 levels), picked off the
> `/nav-preview` slider. **The pill never read as an object because of its fill.**
>
> ⚠️ **It is NOT `--line-strong`, which is already 15% and two levels away.** That token means
> "stronger divider" and the scrollbar thumb reads it; sharing it would move the nav's edge
> whenever someone tunes a divider. Guarded by `navTab.markup.test.ts`, which asserts the
> **relation** (same ink, stronger alpha than `--line`) rather than the number — a literal `0.14`
> would survive the actual failure mode, which is a silent revert to the hairline.
>
> 🔴 **THE FLOAT GAP IS NOT PADDING, AND THAT BREAKS AN ASSUMPTION.** For a flush bar, the
> element's height WAS the band it occluded, and `bottomNavH` read
> `getBoundingClientRect().height`. The pill is **62px tall and occludes 74px**. Every consumer —
> `Sheet`'s `maxHeight` and the scroll container's reserve — would have under-reserved by 12px,
> and **the `+16` slack in the reserve would have hidden it**: the app would have looked right by
> accident while every sheet was 12px too tall. `bottomNavH` now measures **from the viewport
> bottom**, which is true for a flush bar and a floating one alike.
>
> ⚠️ **Sheets over the pill: unchanged, and verified rather than assumed.** § 6i ruled sheets
> cover the nav, and the measured finding there was that a nav icon under a sheet **dismissed
> instead of navigating**. Re-checked in a browser with the pill: scrim `inset: 0` at z **4000**
> spans the pill at z **3000**, the opaque panel paints over it, and a tap at the pill's centre
> lands on the scrim. **The seam did not move.**
>
> Gated by `navTab.markup.test.ts` — **11 arms**, six falsified for this change alone, including
> one that compares the nav's render guard against `NAV_ITEMS` so the two hand-maintained lists
> cannot drift.

> 🔴 **THIS SPEC WAS ALREADY HERE AND THE CODE IGNORED IT** (NAV-SLIM-01, Design Board
> 2026-09-25). The bar shipped at **64px** with a **12px** label and a **0.5px** border —
> against this section's 60px and `0.6875rem`, and against § 20's *"Always `1px` borders
> not `0.5px`"*. The founder asked for a slimmer nav **repeatedly**; the answer was written
> down before he first asked. Sixth instance in one day of *the thing already exists and is
> not being read*.
>
> 🔴 **WHY 64 AND NOT 60.** The tabs were `<Button variant="ghost">`, so `.btn--regular`'s
> `min-height: 44px` set the row height. The content only wants **43.4px**. `size="compact"`
> carries the same floor, so **neither Button size can express chrome** — which is why
> `NavTab` is its own primitive. **44px is a CTA's tap floor (§ The 44px tap floor — what it
> is FOR); a nav tab is not a
> call to action.** Same property, same day, as the `Switch` defect.
>
> ⚠️ **THE PADDING LIVES IN THE TAB, AND THAT IS THE POINT** (Silvanto). The bar used to pad
> 10px above and below a 44px button: 64px of bar, **44 of it tappable — 69%**. Measured in
> the DOM after the change: bar **61px** (60 + border), tab **60×94**, **98% tappable**.
> **The bar came DOWN 4px and the tap target went UP 16px.** Shaving the padding instead
> would have passed a height check and made the nav worse.
>
> ⚠️ **TWO RENDERERS, ONE LIST.** `GuideSheet` mirrors the nav to show a runner where a
> screen lives, and had drifted to **`strava`** — a tab removed in Phase 1 — while omitting
> **`me`**, so it taught a nav that had not existed for months and highlighted nothing when
> it fired for Me. Both now map `NAV_ITEMS`. A mirror renders `NavTab` **without `onClick`**:
> inert and `aria-hidden`, because a picture of the nav is not four dead buttons.
>
> 🥇 **THE WEBSITE WAS RIGHT AND THE APP HAD DRIFTED.** `PhoneShell.NAV_H = 60` and
> `PhoneFrame` already carried the correct tabs. Slimming **closed** a divergence rather
> than creating one — the opposite of the assumption the build started from, and the
> consumer check is what caught it.
>
> 📐 iOS HIG tab bar: 49 + 34 safe = 83px. This was **98**.
> Gated by `components/ui/navTab.markup.test.ts` — six arms, each falsified.

---

### 7b. Screen header (tab roots) — `components/ui/ScreenHeader.tsx`

Title, optional subtitle, **no back arrow**. ⚠️ **NOT the pushed-screen header**, which is a
back arrow and a title in a row — conflating them is a **retracted finding**
(`design-rulings.md:858`), and `BackButton.tsx` carries the same warning.

- Padding `16px 16px 8px` · title **`26px 800 var(--font-ui) var(--ink)`, `-0.5px`** ·
  sub `12px var(--mute)`, `margin-top 3px`, `0.04em`
- Classes `.screen-header` / `__title` / `__sub` own every pixel; the component owns the
  contract. **The only inline style is `zIndex` from `Z_LAYERS.screenHeader`** — the same
  split the nav uses
- **Consumed by the app AND by `TabbedPhone` on the website.** One definition, both surfaces

> 🔴 **IT WAS WRITTEN TWICE AND THE GUARD FOR THAT COULD NOT FIRE** (`SCREEN-HEADER-01`,
> 2026-09-26). It was a **private** function in `DashboardClient`, so the website hand-copied
> it with a comment reading *"Same sizes, same tokens"* — **already false**: the app pinned
> `var(--font-ui)` on both lines, the copy pinned neither. `realComponents.test.ts` exists for
> exactly this class and its whole remedy is *"import the real component"*. **The real
> component was not importable, so the only available method was the one the guard forbids** —
> the same shape as § Toggle describing a control with nothing implementing it.

#### Sticky — which headers pin, and why

> **A header persists when the content below it keeps referring to something the header names.**
> Reference qualifies a header; position does not.

| Screen | Pinned | Why |
|---|---|---|
| **Coach** | ✅ | The sub names the **week** every card below reports on |
| **Plan** | ✅ | The title names the thing the week cards below belong to |
| Me | ❌ | *"Your profile"* is a label; the settings never refer back to it |
| Notifications | ❌ | A list. The title labels it and nothing below cites it |
| Strava | ❌ | As above |
| Today | — | Has no `ScreenHeader`; it leads with the hero |

🔴 **OPAQUE, AND THE EDGE IS WHAT ARRIVES.** The brief was *"translucent when scrolling"* and
**both halves had to change**:

1. **No fill works on this palette** — `--bg` sits between white and any AA-safe darker tint,
   so the best any fill manages is ~10 levels against one ground and 8 against the other. Four
   sittings proved it on the nav and the founder, shown an A/B, could not see it. The **edge**
   does 30 / 32, which is why this reuses **`--chrome-edge`**: one answer to *"this chrome has
   lifted off the page"*, so the header and the nav agree.
2. **"While scrolling" is motion; the state is SCROLLED.** Keyed to motion, a header goes bare
   at a scroll-stop mid-page and collides with the content under it. Keyed to `scrollTop > 0`.

⚠️ The border is **always present and starts transparent**, so the header's height cannot jump
1px on the first scroll event — a flinch on the two screens this is meant to calm.

Guarded by `components/ui/screenHeader.markup.test.ts`, which asserts the **ruling** (the pinned
set is exactly Plan and Coach) rather than a count, and derives its population by walking the
tree rather than listing files.

#### ⚖️ The two surfaces pin DIFFERENTLY, on purpose *(`SITE-HEADER-EDGE-01`, Design Board 2026-10-01)*

| | App — `.pinned-chrome` | Website — `SiteHeader` |
|---|---|---|
| Edge | **Arrives at `scrollTop > 0`**, `--chrome-edge` | **Permanent**, `--line` |
| Mechanism | `useScrolledContainer` — a scroll listener | None. Server component |

🔴 **THIS IS NOT DRIFT AND THE REASON WAS ALREADY RULED, one section away from each
implementation and written beside neither.** § Marketing Site Chrome: *"No shadow, no gradient,
no motion, no scroll listener, no client JS: the header is a server component and active state is
a prop, not `usePathname`"* (SLT review, Wood: *a sticky header is structural, an animated one is
decorative*). **A scroll-revealed edge requires exactly the two things that ruling forbids.** The
website's header therefore cannot adopt the app's behaviour without overturning it.

⚠️ **AND THE TOKENS DIVERGE FOR A SECOND, SEPARATE REASON.** `--chrome-edge` (0.14) is the app's
answer to *"this chrome has lifted off the page"*; the website uses `--line` (0.08) on **17 of its
19 edges, the footer's top edge among them.** Moving the header alone to `--chrome-edge` would put
two weights on the two pieces of chrome bracketing every page in order to match a different
surface: a worse inconsistency arrived at by tidying (Silvanto, declining a veto he was offered).

**The board ruled DON'T SHIP on the convergence and SHIP on the record.** The deliverable here is
this table and the gate under it, because the item was filed as a disagreement between two
surfaces and was in fact one ruling with no local record, which is how the next person comes to
"fix" it. Guarded by `components/ui/screenHeaderPinned.test.ts`.

#### 🔴 `position: sticky` is not enough, and this is the trap *(`STICKY-SCROLLER-01`)*

A sticky element pins to its nearest ancestor with `overflow` other than `visible` — **including
one that can never scroll.** This app had four boxes declaring `overflow-y: auto` with
`min-height: 100%` and no height, inside the real scroller (`PullToRefresh`). **The session
screen's header pinned to one of them and was never sticky at all**: measured in a browser,
**-800px after an 800px scroll.**

⚠️ **The idiom was copied minus the declaration that made it work.** The deliberate
own-scroll-context screens use **`height: 100dvh`**; these used `min-height: 100%`. Nothing in
the name distinguished them.

**So the shared owner of the behaviour is `lib/ui/useScrolledContainer.ts`**, and its walk
requires `scrollHeight > clientHeight` — declaring `auto` is not scrolling. Both header families
consume it plus `.pinned-chrome`; they differ in **type**, not in what pinning does. Guarded by
`lib/ui/stickyScroller.test.ts`.

⚠️ **And the nav reserve is owned once.** `PullToRefresh` is handed `bottomNavH + 16`. Three
screens added their own `120px`/`80px` for the same nav — **210px of dead ground**, reported by
the founder as *"a lot of empty space."* Same class as the 46pt nav gap. The spacing gate had
those paddings as **declared exclusions with a false reason** (*"scroll-container bottom
clearance"* — they were not scroll containers), which is why nobody looked.

### 7a. 🔴 Today's primary action does NOT dock — reverted, and why

**`TODAY-CTA-CLEARANCE-01` shipped a `position: sticky` dock on Today's CTA and it was
reverted within the hour.** The record stays because the next person will have the same
idea for the same reason.

**The problem was real and is still open.** Measured on the founder's device capture
(1206×2622 at 3.216× = a true 375×815pt viewport): *"Log this session"* had its top edge
at **692.5pt**, is 48pt tall, and the nav's top edge is at **721.1pt** — **19.4pt, 40% of
the screen's primary action, behind the nav at rest.**

🔴 **The dock cleared it and broke something worse.** A sticky element keeps its flow slot
but paints at the pin position, so with Today's real content height the CTA pinned at
**685–736** while the session card sat at **760–852** — *entirely below the fold*. The
button floated over empty ground **167px above the card it refers to**. Founder: *"we've
moved the log session button too close to the session with spacing. It looks awful."*

> ⚠️ **THE RULE THAT CAME OUT OF IT: only a GLOBAL action may dock.** A form's submit, a
> sheet's apply — buttons that mean *"finish this screen"* — can leave the flow, because
> they refer to the screen. *"Log this session"* refers to **that card**, so it is part of a
> sentence with the thing above it. **Detaching an action from its subject breaks the
> sentence, and no amount of clearance is worth that.**
>
> ⚠️ And the `bottom` value is a trap worth keeping written down even though the rule is
> gone: a sticky offset resolves against the scroll container's **padding box**, and ours
> reserves `navHeight + 16`, so the obvious `calc(var(--nav-h) + env(...) + 8px)` **double-
> counts the nav** — measured at **83px of float** in a browser, ~118px on device. `0` was
> the correct value. Neither fact rescues the approach.

**Still owed:** clearance for the primary action at rest. The remaining levers are reducing
what sits above it (the hierarchy-of-horizon question) or accepting the scroll — not
docking.

### 8. Empty State

```
        ○

   Nothing here yet.
   Your plan sessions will
   appear once loaded.
```

- Centered vertically in available space
- Heading: Inter 600, `1rem`, `--ink`
- Body: Inter 400, `0.875rem`, `--mute`
- No button unless there's a specific action available

**Implementation: `components/shared/EmptyState.tsx`** *(Design Board 2026-10-16, `EMPTY-STATE-OWNER-01`)* —
`title`, optional `body`, optional single `action` (an existing `Button`, full-width), `fill` for a whole-screen
state. **Centred on both axes**, text included: two hand-written copies had already split on alignment, and a
single message with one action reads as a pause, not a page (Silvanto). The general "never centred-only layouts"
rule is about content screens and does not apply to this one-message state. Callers: Me → Plan history (no prior
plans, **and its load error, with a Try again action that re-runs the load** — `ME-HISTORY-ERROR-DEADEND-01`:
an error that tells the runner to retry must give them the control to do it), the dashboard's plan-load failure (`PlanLoadFailed`). **Check:** `components/shared/emptyState.markup.test.ts`
renders it, and fails on any hand-written § 8 heading + body outside it.

---

### 9. CoachNoteBlock

Warm amber block for all coach voice content. Used in TodayScreen and Session Detail.

```
┌─────────────────────────────────────────────┐
│  COACH          [timestamp optional]        │
│                                             │
│  Keep it easy. Nose breathing the whole     │
│  way. If you can't talk, slow down.         │
└─────────────────────────────────────────────┘
```

**Structure:**
- Background: `--warn-bg`
- Radius: `14px`, padding: `16px 18px` (extra `8px` left padding when `aiGenerated`, to clear the rail)
- Eyebrow row:
  - When `aiGenerated`: a `<CoachByline color="warn" />` (Pattern 16b) — the byline carries authorship
  - Otherwise: `10px 700 --warn uppercase 0.14em tracking` label, optional timestamp suffix (`10px 400 --warn 0.65 opacity`)
- AI-provenance rail: a 3px `--warn` left rail at `left: 8px` when `aiGenerated` (matches the AI-card pattern)
- Body: `14px 400 --coach-ink` (default) or `13px 400 --coach-ink` (why variant)

**Props:**
```tsx
label?: string          // default "COACH" (only used when !aiGenerated)
timestamp?: string      // optional "6:12am"
children: React.ReactNode
variant?: 'default' | 'why'
aiGenerated?: boolean   // shows CoachByline + 3px warn rail when true
onChipClick?: () => void // when aiGenerated, makes the byline tap → Coach
```

**Variant rules:**
- `default` — used for plan-level coaching notes in TodayScreen, slightly larger body
- `why` — used in Session Detail "WHY THIS SESSION" section, slightly smaller body text

Reference: `components/shared/CoachNoteBlock.tsx`

---

### 10. PendingAdjustmentBanner

Inline banner for plan adjustments awaiting user confirmation. Appears above coach note on TodayScreen.

```
┌─────────────────────────────────────────────┐
│  [byline] PLAN ADJUSTED                     │
│                                             │
│  Pulled this week's long run back to        │
│  match where you're actually finishing.     │
│  ─────────────────────────────────────────  │
│  TUE  rest      →  long 24km                │
│  SUN  long 24km →  rest                     │
│                                             │
│  [  Confirm  ]  [Revert]                    │
└─────────────────────────────────────────────┘
```

**Layering doctrine (RESHAPE-FIX-WAVE2A, 2026-06-26):**
- Prose (the **WHY**) is AI-generated and carries the CoachByline + AIMark provenance signal at the top.
- Diff strip (the **WHAT**) is rule-engine output — deterministic per-day before/after — and **never** carries AIMark. Mixing provenance on the same card would teach users to ignore the mark.
- The 2026-06-26 incident root cause was a runner unable to see what Confirm would do — only an AI summary that lied ("the 24km run stays intact" while it moved). The diff strip is the safety net: even if the prose drifts, the user sees the structural truth.

**Structure:**
- Background: `--warn-bg`
- Radius: `14px`, padding: `14px 16px`
- Eyebrow: `CoachByline color="warn"` (replaces the pre-AI-VIS-01 "!" alert circle)
- **Save failure (`error` prop, PLAN-CHANGE-FAIL-VISIBLE-01, 2026-10-16):** one `InlineError` under the
  actions (§ *Inline error* below), from `PLAN_CHANGE_SAVE_FAILED` (`lib/ui/planChangeCopy.ts`).
  An ERROR, so the error colour: `--danger` is "errors only" and *no red in training UI* carves out
  exactly this. **Strong, because the ground is `--warn-bg`:** `--danger` measures **4.46:1** there and
  fails AA at 14px; `--danger-strong` **5.38:1** (`DANGER-TEXT-CONTRAST-01`). Before this every caller
  caught the failure and kept the card on screen with nothing said. The readiness card and the Adjust
  sheet use the same line, so all four surfaces that save a plan change fail the same way.
- Body prose: `13px 400 --coach-ink`, line-height 1.55
- Diff strip (new, optional):
  - Separator: `1px solid rgba(61,38,0,0.12)` top border, `12px` padding-top
  - Day label: `10px 600 --coach-ink uppercase 0.04em`, min-width `32px`
  - Before label: `12px 400 --mute`, `line-through` (rgba(61,38,0,0.35) decoration)
  - Arrow: `→` `--mute`
  - After label: `12px 600 --warn`
- Button row: flex gap `8px`, margin-top `14px`
  - Confirm: `--warn` background, `--card` text, `100px` radius pill, `36px` height, `13px 600`
  - Revert: transparent bg, `rgba(61,38,0,0.2)` border, `--coach-ink` text

**Props:**
```tsx
title?: string                                      // default "Plan adjusted"
children: React.ReactNode                           // AI prose (WHY)
onConfirm?: () => void                              // omit for informational adjustments
onRevert: () => void
loading?: boolean
sessionsBefore?: ReadonlyArray<SessionLike | null>  // RESHAPE-FIX-WAVE2A — diff strip
sessionsAfter?:  ReadonlyArray<SessionLike | null>  //   omit to keep prose-only behaviour
```

**Hidden when empty:** `<AdjustmentDiff />` returns `null` when there are no non-unchanged days. Coaching-note-only adjustments (e.g. zone reminders) render prose without the strip — appropriate; there's nothing structural to show.

**AI prompt contract (linked):** the prompt builder in `lib/ai/prompts/planAdjustment.ts` now feeds the model the explicit diff and forbids enumerating it — the model writes the WHY, never the WHAT. The runtime validator `lib/coaching/diff/validateAiSummary.ts` rejects AI output that contradicts the diff (stability claims about changed sessions, invented moves) and falls back to the rule-engine summary. Two layers of defence against the 2026-06-26 failure mode.

Reference: `components/shared/PendingAdjustmentBanner.tsx`, `components/shared/AdjustmentDiff.tsx`  
Integration: `DashboardClient.tsx` → `AdjustmentBanner` wrapper (owns API calls)  
Diff utility: `lib/coaching/diff/sessionDiff.ts` (pure)  
Summary validator: `lib/coaching/diff/validateAiSummary.ts` (pure)

#### Changes to later weeks *(Design Board 2026-12-26, built the same day: `EASE-TRIMS-HOLD-BACK-01`)*

Under this week's rows and a `--coach-line` rule: `Later long run(s)` (eyebrow), then one dated row per run changed (`3 JAN  22km → 20km`), date in a
fixed column. Every changed run is listed, the change always asks, and undo restores them all. Why: the runner agrees only to what they can see.
Component: `LaterLongRuns`, passed to `PendingAdjustmentBanner` as `laterLongRuns`. A row that would read the same on both sides shows the exact distance.
Plan adjustments' *Changed this week* lists only what was applied without asking, plus recovery eases, so these changes do not appear there.
Check: `components/shared/laterLongRuns.markup.test.ts`.

#### 10a. The band-change notice — a `PendingAdjustmentBanner` variant (`THRESHOLD-BAND-ANCHOR-01`, Design Board 2026-11-16)

🟡 **RULED, NOT BUILT.** The pattern is settled; the build is gated on the Coaching Board's three conditions
and on `COMPLETION-ACTIVITY-JOIN-01`. Recorded now so the ruling is not prose — see `design-rulings.md` and ADR-026.

**When a prescription changes for every runner at once** — not because their plan was reshaped, but because the
engine's own rule was corrected — the notice is **this component, not a new screen**.

| Rule | Why |
|---|---|
| **Reuse `PendingAdjustmentBanner`** | 📱 Wroblewski: it already carries *"the plan changed, here is what and why"* with a confirm/decline shape. A bespoke screen is a second back path to get wrong |
| **It must not block the session** | A runner opening the app at 6am sees **the session first**. The notice sits under it. Never an interstitial, never a modal (modals are destructive-only) |
| **Once per runner, not once per card** | 164 sessions across 23 plans is **one decision each**. A per-session notice is 164 notices |
| **Lead with the new number** | ✋ Silvanto: what matters now is Tuesday's target. The reason is the second line, not the first |
| **Inset, no new ground** | `--bg-soft` + one hairline, per the `--surface-moss-wash` kill. No tint, no fourth ground |
| **Old and new side by side** | 🔬 Wood: *"an unexplained cue change does not produce a new habit, it produces abandonment of the old one."* The runner has a habit built on a number; show both |
| **No celebration** | No streak, no badge, no *"you hit your new zone"*. The number needs to be right, not rewarded |

⚠️ **Declining must leave the plan as it is.** The migration follows ADR-014's precedent (prompted and confirmed,
never silent), **not** ADR-012's magnitude test — which has no intensity term and would have applied this silently.

🔴 **The education copy is part of this pattern, not downstream of it.** `ZONE_COPY` is keyed
`Z1 / Z2 / Z3 / Z4-5 / Z5`, and `zoneCopyByNumber(4)` returns the **`Z4-5`** entry. A tempo session labelled `Zone 4`
therefore resolves to *"Hard. Genuinely hard. Intervals, hill reps, fast finishes. You can't talk."* 👥 Sierra:
**that is not their session, and teaching the wrong distinction is worse than teaching none.** A `Z4` entry
describing sustained threshold work ships in the same release, held by `zoneCopyReach.test.ts`.

🔻 **Unmeasured, and stated rather than assumed:** `Zone 3–4` is four characters longer than `Zone 3` in a Today
eyebrow that already carries the week and the date, and **nothing has run on a device.** Measure at 375pt before
release (Silvanto, advisory).

---

#### ✅/🔻 STATUS 2026-11-17 — the band shipped FORWARD-ONLY and this notice is NOT built

`ANCHOR-BAND-FLIP-01` shipped the engine change. **The notice above is not built, and the reason is that it turned
out not to be the blocker.**

The release needed *"prompted, never silent"*, and the cheaper half of that is **not applying the change to an
existing plan at all**. `plan.meta.hr_band_source = 'anchor'` is stamped at generation and `applyHrToPlan` derives a
band only for a plan that carries it — so a pre-release plan keeps the band it has always had, including through an
unrelated HR correction, which is the one path that would otherwise have migrated it in silence. INV-CLASS applied to
a migration: a structural signal the producer stamps, never a date comparison. Held by `anchorBandFlip.test.ts`'s
forward-only arm, which strips the stamp and asserts nothing moves.

🔻 **SO THE RESIDUAL IS REAL AND IT IS NOT THE ONE THE ADR EXPECTED: those live plans now keep an incoherent band
indefinitely**, rather than receiving a coherent one without being asked. That is the safer of the two, and it is
still a runner whose threshold floor is their easy ceiling. **`ANCHOR-BAND-MIGRATION-NOTICE-01` is NOT being built
(founder decision 2026-12-07; 5 active plans, 35 upcoming sessions re-measured)**; those plans keep their band until
regenerated. The pattern below stands for any future band change.

⚠️ **The 164-sessions-across-23-plans figure in the "once per runner" row above is from 2026-11-16 and was measured
on live data then.** Re-measure before building the notice: the same session's zone depends on the runner's VDOT and
HR reserve, and **56 of 159 live threshold sessions (35.2%) cannot take the new band at all**, so the population the
notice addresses is smaller than the population that carries threshold work.

---

### 10b. Move-confirmation row (PlanCalendar)

Inline row appended to a `WeekCard` after the user taps the move icon on a session and then taps a destination day. Stages the move; the actual `session_overrides` insert + `/api/adjust-plan` call only fire on **Confirm**. **Cancel** aborts with no DB side-effect.

```
┌─────────────────────────────────────────────┐
│  Move Long run from Sun to Thu?             │
│  Easy 8km swaps to Sun.                     │
│                                             │
│  [ Cancel ]  [   Move it   ]                │
└─────────────────────────────────────────────┘
```

**Why this pattern:** the 2026-06-26 reshape incident root cause was a runner who didn't realise the tap-to-move UI had structural consequences. The override + AI summary fell on his taper before he could see what had happened. This row makes the move legible before it writes. Inline (not popup, not modal — per § "No popups" rule in CLAUDE.md).

**Structure:**
- Container: padding `12px 14px 14px`, background `--warn-soft` (with `--moss-soft` fallback), border-top `1px solid --line`
- Body: `12px 400 --ink`, line-height 1.4. Source label + source day + target day are bolded. Swap call-out below in `--ink-2` at `11px`.
- Button row: flex gap `8px`
  - Cancel: `flex: 1`, transparent bg, `1px solid --line`, `--mute` text, `11px 400` uppercase `0.06em`
  - Confirm: `flex: 2`, `--moss` bg, `--card` text, `11px 600` uppercase `0.06em`. Label: "Move it" or "Swap them" depending on `isSwap`
  - **"Do both"** (SESSION-SLOTS-01, Design Board 2026-10-17): a `secondary` compact button between the two, shown only when `moveChoices().both` (§126 allows the pair). It moves with the PM slot. When it is the only offer (the source is half of a double, so it cannot swap) it becomes the primary label instead. Body gains one `11px --ink-2` line: *"Or do both on Wed, AM and PM."* / *"Both run on Wed, AM and PM."*

**Voice rule:** copy describes the move in concrete terms — *what* moves, *from* where, *to* where. Never abstract ("apply change"). Never invents structure not in the diff. Aligns with brand voice — *honest, slightly sarcastic, self-aware, encouraging without cringe*.

### 10g. Week guidance line + heavier-week mark (PlanCalendar, Today)

Built 2026-12-07 from the Design Board's 2026-11-20 rulings (`PLAN-NOTE-HEAVIER-WEEK-PLACEMENT-01`, `PLAN-NOTE-MULTIWEEK-RAMP-01`, `TUNE-UP-CALLOUT-INERT-01`).

**The line.** At most one line under a `WeekCard`'s label (Now, Next, expanded Later), never on a strip: Card secondary **12/400, line-height 1.45, `--ink-2`**, `marginTop 6px` (`WEEK_LINE`). Not amber: `--warn` is `--s-quality`'s hex and a quality session sits on most of these weeks. It says what no session on the card says, or it does not exist.

**Precedence: heavier › tune-up.** A stamped week shows its heavier line in **that week's scope** (`HEAVIER_WEEK_LINE.week` / `.non_long`) and never the tune-up offer. Since §32 Am. 1 the engine does not put the tune-up on a warned week; the precedence stays for plans stored before it.

**The mark.** Every stamped week carries a muted ` · heavier` suffix on both renderings (the `· deload` suffix pattern), replacing `· peak`. On Today the identity is `weekIdentity(week, heavier)`, ranked race › deload › taper › **heavier** › phase, in ink with no new hue. The paid coach line (`HEAVIER_WEEK_COACH_LINE[scope]`) carries the action; free gets the identity only.

**One accessor.** `loadResidualWeekScope(meta, n)` answers "is week n stamped, with what scope" for every surface. Nothing marks a week from `load_residual_week` or reads scope off a note string; a plan stored with only the single field marks no week.

**How many marks is the engine's, never this pattern's** (`RAMP-SILENT-BAND-01`, Design Board 2026-12-10). The Coaching Board ruled every warned week declared, no cap; this pattern owns only the encoding. Consecutive stamped weeks render as consecutive suffixes, each in its own scope, and are **never bracketed into a stretch** (Collins proposed it and lost: a bracket merges scopes, 63 mixed-scope plans). Measured when the tolerance tightened (§94 Am. 6, as built): marked plans 16.8% → 20.4%, a plan's marked share median 8.3% (unchanged), p95 16.7% → 18.8%, max 25.0% → 27.8%. Three marked weeks in a row occur on 30 of 15,303 plans, all no-lever injury plans (cohort row 21760, Achilles, is pinned in the check). Knee and shin plans take the same allowance since 2027-01-01 (§94 Am. 9): marked plans 1,881 → 1,949 of 6,165 injury plans, encoding unchanged.

**Copy** lives in `lib/engine/explain/weekLines.ts` and is rendered verbatim: no `%`, no em dash, no "in week N". Held by `components/training/heavierWeek.markup.test.ts`.

### FatigueChips — the Fresh / Fine / Heavy / Wrecked row (`FATIGUE-CHIP-DUPLICATE-01`)

`components/shared/FatigueChips.tsx`. One control, four surfaces (`SessionPopupInner` ×2, `DashboardClient`, `ManualRunModal`), and `FATIGUE_HUE` is the single owner of the scale — read also by `SessionCompleteCard` and mirrored, under test, by its OG route.

| | |
|---|---|
| **Scale** | Fresh `--s-recov` · Fine `--s-easy` · Heavy `--warn` · Wrecked `--s-inter` |
| **Pill** | 12px, `8px 16px`, radius 20, `minHeight: TAP_TARGET_MIN_PX` |
| **Off** | 1px `--line` border, transparent fill, `--mute` text, weight 400 |
| **Active** | 1px hue border, `color-mix(in srgb, <hue> 12%, transparent)` fill, `hueText(hue)` text, weight 500 |
| **Caption** | `MICRO_LABELS.eyebrow`, `--mute`, default **"Body state"** — the control owns it, as `RPEScale` owns *"Effort (RPE)"* |

⛔ **Not a `Chip`, and this may not be re-proposed.** The board refused `Chip` a colour axis on 2026-10-05, unanimously and explicitly not by veto: `Chip` is a selection chip and selection is binary, while here **the hue is the content**.

⚠️ **Three rules bind the scale, each with the number behind it.** (1) **Never `--danger`** — red is for form and error states, and `--s-inter` exists as *"a coral, distinct from `--danger`"*. (2) **Every adjacent step must be perceptibly distinct**: measured as CIE Lab ΔE76, the four scales that were live scored a smallest step of **43.2 / 9.8 / 0.0 / 30.4**, and one of them rendered Fresh and Fine in the *same* token. ✋ *"A scale rendered in one colour is a list."* (3) **One line at 375pt**: the four pills need **294.3px** plus 24px of gaps, so 18px side padding overflows a 311px container and wraps **three and one** — the orphan `DayGridSelector` was fixed for. 16px needs **302.3px** and fits.

⚠️ **All four of the old scales passed AA**, so contrast was never the defect. Held by `lib/ui/fatigueScale.test.ts`.

**The race session is the single producer of race-day pacing (`RACE-NOTES-INERT-01`, Design Board 2026-11-16).** Race-day instruction lives in the race session's `coach_notes` and its `race_opening_pace`, and nowhere else. The week-level `week.race_notes` field is **retired**: it was stamped on 39 of 43 live plans, had no render site anywhere, repeated the session's own opening sentence on 5 of 5 short-race plans, and contradicted it on the rest. ⚠️ **A second week-level race line must not come back without saying something the session does not** — and if one is ever added it must pass `quotesGoalPace`, because §80 Am. 2 forbids citing goal pace on a plan where it was withheld and the week field sat outside that check's population. Held by `lib/plan/raceNotesRetired.test.ts`.

**A published plan page states an easy pace as a CEILING (`MKT-STEP-CEILING-BAND-01`, Design Board 2026-11-16).** Both website renderers go through the app's owner: a session row via `planRowPace` → `easyPaceAsCeiling(pace, session.type)`, a step via `stepParts` → `easyPaceAsCeiling(pace, 'easy')` when `pace_mode === 'ceiling'` (and `paceAsFloor` for a floor). The words are CD-11/§12's ratified **"6:30 /km or slower"**, identical to the app.

⛔ **Never write a pace qualifier here.** `no faster than`/`no slower than` was this surface's own second phrasing, and applied to a band it named two numbers where the ceiling is one: **87 of 205 steps** and **462 of 593 session rows**, measured over all ten published pages. ⚠️ **The slow end is not a limit** — §12 caps an easy run at the top of Z2, so slower is still correct and a range invents a boundary the plan does not set. ✅ **A quality band stays a band** (58 of them): it is a genuine two-ended target, which is why the row passes the session's **real type**. Zone text goes through `formatZone`; that branch is latent (0 of 205 steps reach it). Held by `lib/marketing/siteCeilingPace.test.ts`.

**A band's vertical rhythm comes from the token family (`SITE-BAND-RHYTHM-01`, Design Board 2026-11-16).** `Section`'s `rhythm` prop is the owner: `hero` → `--sect-y-hero` (32–48), `normal` → `--sect-y` (56–80), `close` → `--sect-y-close` (72–112, *"the ONE dark band, deliberately heavier"*), `none` → 0. ⛔ **A free-standing band may not type its own number** — and typing a token's clamp **maximum** is the worst form, because it keeps the value and discards the relationship: the homepage's dark band typed `112px` and so padded 112 at every width, where the token gives **72 at 375px**. A clamp is a relationship; a frozen number is not.

✅ **`rhythm="none"` with its own padding is legitimate and must not be swept** — 20 of 21 uses are correct. It is right for a **sub-band pad** (4–28px, below `--sect-y`'s 56px floor), for the inside of a **hairline-ruled block or a card** (padding, not rhythm), and — because the prop only offers a **symmetric** top/bottom — for any band wanting token-top and zero-bottom, which must spell it: `padding: 'var(--sect-y) 24px 0'`. Held by `lib/marketing/bandRhythm.test.ts`.

**The week card's two lines say different things (`WALKRUN-WEEK-LEGIBILITY-01`, Design Board 2026-11-16).** The eyebrow is **position** — `W3 · 16 NOV – 22 NOV`, plus a `--mute` suffix for an exceptional week (`· deload`, `· taper`, `· peak`). The line under it is `week.label`, and it is **what this week is**, never its number again. ⚠️ A label that restates the ordinal spends the card's only varying line on something already on screen: seven walk-run weeks read `Walk-run 1..7` while §117's ladder progressed underneath, invisible.

⚠️ **`week.theme` IS NOT A RENDER TARGET.** Its only reader is Today's maintenance-transition card. `renderGuidance.ts` has recorded *"no reachable render today"* since 2026-10-09, and §117's ladder was ratified into that field sixteen days later. **Copy a runner must see goes in `label` or on the session, never in `theme`.**

⚠️ **An exceptional week is marked on BOTH renderings or neither.** `WeekCard` (expanded, Now/Next) and `WeekStripCard` (collapsed, Later) render the same week; they carried different marks until 2026-11-16, when only the strip said `· deload`. It matters most where a deload **repeats** the previous level — a walk-run deload does, so the two weeks are otherwise byte-identical.

**Move-mode day states (`MOVE-ANY-FREE-DAY-01`, Design Board 2026-11-30; supersedes `REORDER-BLOCKED-DAY-01`).** While a move is staged, every day row is exactly one of **three** roles, decided by `moveDayRole()` in `components/training/PlanCalendar.logic.ts` and never by inline booleans in the JSX. **A free day is a target whichever day of the week it is:**

| Role | Rail | Outline | Background | Line | Tap |
|---|---|---|---|---|---|
| **move** — empty, offerable | 3px `--moss-mid`, 34px | 1px dashed `--moss-mid` | `--moss-soft` | `Move here`, `--moss-strong` | stages the move |
| **swap** — occupied, offerable | 3px `--moss` | 1px solid `--moss-mid` | `--moss-soft` | hint inline on the label (`tap to swap` / `tap to double up`) | stages the swap |
| **none** — the source's own day, or a day already holding two (§126) | the day's own | none | none | none | cancels the move |

The `Move here` line takes its type from one local `MOVE_MODE_LINE` const (**12px / 400, untracked**, sentence case); the caller passes only the colour, which is the channel carrying the meaning. 🔴 **THIS SENTENCE SAID "Both standalone lines" AND "11px / 0.04em" UNTIL 2026-11-30, AND THE SECOND HALF WAS WRONG THE DAY IT WAS WRITTEN.** `REORDER-BLOCKED-DAY-01`'s own amendment converged the pair onto the documented **12/400** level precisely so neither sat in the undeclared-size debt, and the pattern kept the pre-amendment figure. Found while editing the same sentence to say "both" no longer applies. **The register recorded the amendment; the pattern recorded the proposal.** It is **not** a `MICRO_LABELS` role and must not become one: all three roles are uppercase and tracked, and `MICRO-LABEL-FIELDHINT-01` already ruled that a sentence-case untracked line is not a caption above a section.

⚠️ **TWO RULES BIND THIS, AND THE THIRD STATE IS GONE.** (1) **A free day is offerable whichever day it is.** `REORDER-BLOCKED-DAY-01` made an empty day inert when it appeared in `days_cannot_train`; that field is **the complement of the days the runner tapped as running days** — both producers derive it that way (`GeneratePlanScreen:1166`, `modifyPlan.ts:386`) and the wizard asks only *"Which days do you run?"*. 📐 Measured 2026-11-30: **35 of 37 live plans carrying the field have `cannot.length + days_available === 7`** — no independent information, and whether a runner meant *"can't"* rather than *"don't"* **was never collected**. A day you do not usually run is a good day to move a run to. (2) **An OCCUPIED day keeps its swap**, which is how §77's race carve-out survives: a runner who does not run Wednesdays can still race on one, and all 9 live occupied instances are races. 🔻 **No visual state replaces `blocked`** — `DESIGN-DAYDOT-CHANNEL-01` already carries three meanings on the opacity channel, and a day with no session and no label already reads as available (Silvanto, Collins). ⚠️ **The `Move here` line keeps its `MOVE_MODE_LINE` const at one caller**: the const is what took it out of `microLabel.test.ts`'s population, so re-inlining it would put this line back in that register (which logs 18 → 17 for it; baseline 16) while the real debt is unchanged.

**Why it was reversed (`MOVE-ANY-FREE-DAY-01`, 2026-11-30):** the 2026-11-16 ruling read a HABIT as a prohibition. Its own measurement — *“7 of 14 live overrides took it”* — is **runners moving a session onto a free day, which is what the control is for**, and for the median runner **three of seven rows** were dead in move mode. ⚠️ The move was never refused anyway: `handleMove` writes `session_overrides` directly and `INV-PLAN-NO-SESSIONS-ON-BLOCKED-DAYS` runs on generated plans and never sees an override — **the state was enforcing nothing while looking as though it did.** 🔻 **The engine still uses the field for PLACEMENT (§18), which is correct and untouched.**

**Move-icon affordance:** the trigger button on each `DayRow` is a moss-soft pill containing `↕ Move`, not a hamburger. The pre-fix 3-line hamburger at 0.45 opacity read as "more options"; the explicit glyph + label removes the ambiguity that caused the incident.

Reference: `components/training/PlanCalendar.tsx → WeekCard`  
Integration: `PlanScreen` → `PlanCalendar` (owns the `onMove` / `onSwap` callbacks that write `session_overrides`)

**Future:** when RESHAPE-FIX-WAVE2A ships, the `<AdjustmentDiff />` component will replace the prose body above — same Confirm/Cancel mechanism, richer per-day before/after view. The button row stays. See backlog → RESHAPE-FIX-WAVE2A.

---

### 10d. Same-day double (Plan + Today) — SESSION-SLOTS-01

A double is two easy runs on one day, made only by the runner choosing **"Do both"** in § 10b (§126; the engine
never prescribes one). Ruling: `design-rulings.md` 2026-10-17, sitting `docs/decisions/same-day-doubles-design-2026-10-17.md`.

```
WED  │ Easy run — Zone 2              ›  ↕
 21  │ AM 10km
     │ Easy run — Zone 2              ›  ↕
     │ PM 10km
```

- **Plan:** two `DayRow`s; the second is a `continuation` (date column blank, no divider between the two). Each keeps its own rail colour (`getSessionColor`). The slot (`SLOT_LABEL`) **leads the metric line** at `12px 600 --ink-2`: a label, never a colour (WCAG 1.4.1). Either half has its own move handle.
- **Move targets** come from `moveChoices()` only: a day holding two is never a target; from a double a session may move to an empty day or join another easy run, never swap (target hint *"tap to double up"*).
- **Today:** the hero is the day's first session not yet done. The other is the compact `SessionCard` row (the STRENGTH-APP-01 second-session precedent) under a `MICRO_LABELS.eyebrow` AM / PM, and `doubleAdvice()` once beneath it at `12px --mute`. One CTA (the hero's). DateStrip: one dot, the hero's.
- **Never:** a "×2" mark, a run glyph, an AM/PM question, a modal.

Reference: `components/training/PlanCalendar.tsx → WeekCard / DayRow`, `components/dashboard/TodayScreen.tsx`
Checks: `components/training/planCalendarDouble.markup.test.ts`, `components/dashboard/todayDouble.markup.test.ts`

---

### 10e. "Eased for recovery" mark — READINESS-SURFACE-01 item 3

The record that recovery eased a session (Design Board 2026-10-17: a TEXT mark on the session card, the Plan row
and the finished session; Collins lost the amber tile). Placement agreed at build time as architect, because the
ruling set direction only: **it sits in the 12px metric register beside "Done" and the AM / PM token**, as
`12px 600 --ink-2`. Not `--warn` (amber text fails contrast at 12px, and a warning colour reads as a fault), not
`--moss` (moss on a finished row already means the zone was held). A label, never a colour.

- **Owner:** `components/shared/EasedMark.tsx` renders it; `lib/ui/easedMark.ts` owns the words
  (`EASED_FOR_RECOVERY_LABEL`) and the question (`isEasedForRecovery(session)`).
- **Data:** `session.eased_for === 'recovery'`, stamped by the readiness producer on the one session it changes.
  It reaches the plan only when the runner confirms, and a revert removes it.
- **Surfaces:** Plan `DayRow` metric line · `SessionCard` (`eased` prop, a line under the detail) · the session
  screen's date row. "Changed this week" lists confirmed recovery eases beside silent changes (`RECENT_CHANGES_FILTER`).
- **Never:** a count, a streak, a tile, an icon.

Check: `components/shared/easedMark.markup.test.ts`, `lib/ui/easedMark.test.ts`.

---

### 10f. Strength lift log — STRENGTH-PROGRESSION-01 (Phase 4)

What to lift, before the set; the log, one tap deep. Design Board 2026-10-18
(`docs/decisions/strength-progression-design-2026-10-18.md`), rule from S14.

```
1  Weighted rear-foot-elevated split squat      3 × 5
   each side · 2 reps in reserve · rest 2:30 min
   Last time 40 kg, easy. Try 42.5 kg.          ← 12px 400 --ink-2, main lifts only
   ── opened ──
   cues
   [ 42.5                              kg ]     ← TextField, decimal keypad
   ( Easy ) ( About right ) ( Hard )            ← Chip ×3; the tap saves
   Logged                                       ← 12px --mute
```

- **Main lifts only.** Accessories, core, warm-up and mobility keep done/skipped (STRENGTH-APP-01 E).
- The dose stays the loudest thing on the row (Collins lost making the weight the headline).
- Plain words, never "RIR" (Sierra). kg or lb through `formatWeight` / `weightUnit` (ADR-015).
- The row is a container whose header is the toggle: a field cannot sit inside a button.
- Not optimistic: *Logged* only once saved; a failed save is one `InlineError`.
- Never: a PR badge, a streak, a chart, a celebration, a required field. Mark complete never waits.

Reference: `components/dashboard/StrengthSessionScreen.tsx → ExerciseRow / LiftLogPanel`. Copy: `lib/strength-bridge/display.ts`
(`LIFT_FEEL_LABEL`, `liftSuggestionLine`). Check: `components/dashboard/strengthLiftLog.markup.test.ts`.

---

### 10c. Applied-change audit row (Me screen)

Read-only variant of the adjustment card, in the Me → **Plan adjustments** card under a **"Changed this week"** sub-label. Lists sub-threshold changes the engine auto-applied *without asking* (§69) over the last 14 days — Wood's honest-absorption surface. No Confirm/Reject (it already happened); a single dry **"Got it"** dismiss per row, persisted in `localStorage` (`zonna_dismissed_changes`, keyed by adjustment id — the MAINT-01 dismissable-card precedent, no migration).

```
CHANGED THIS WEEK
Eased Thursday's tempo — your last two ran hot.
  Thu   Tempo 8km  →  Easy 6km
  Got it
```

**Structure:**
- Sub-label: `11px 700 --mute`, uppercase, `0.06em` — mirrors the "Last checked" label in the same card.
- Summary prose: `13px 400 --ink`, line-height 1.45. Factual record line — **no `<AIMark />`** (same provenance stance as the "Plan tweaked" line above it; the deterministic WHAT is the diff below).
- `<AdjustmentDiff />` (Pattern 10a) for the per-day before→after — rule-engine, no AIMark.
- Dismiss: `12px 600 --mute` text button, no chrome.

**Provenance:** never mix the AIMark onto the diff. The whole row reads as a factual audit record, not a coaching moment. **Tier: PAID** (lives in the paid-gated Plan-adjustments section). Empty state: the block is simply absent when there are no undismissed recent changes.

**Pairs with** the NOTIF quietness rule (RESHAPE-FIX-WAVE3-PHASE2): auto-applies no longer push, so this passive surface + the inbox row are how a silent change stays discoverable.

---

### 11. RestraintCard

The brand's counter-intuitive moment — showing restraint as progress. **Status (ZONE-VIS-02 — May 2026):** the discipline NUMBER moved off Today and now lives on Coach. Today retains the discipline RHETORIC as a single-line moss voice anchor ("Hold the zone.") — see § Voice Anchor Strip below — while the full retrospective metric belongs where retrospection happens. The RestraintCard component itself is not currently rendered; the LedgerCard (LEDGER-01) borrows its visual anatomy, and the share OG card (`app/api/og/weekly-zone-card/route.tsx`) borrows its hierarchy. The component is preserved for those echoes and for any future surface that wants the full card form.

The original "permanent slot on Today / never silently hidden" doctrine is **superseded**. The Coach screen's 2×2 stat grid already includes a Zone Discipline tile (`%` + verdict sub) plus the ZoneRings component (Pattern 22) for the per-zone breakdown — the metric is now MORE visible on Coach than it was on Today, just gated to the right screen for its job.

**Live (paid/trial + ≥1 analysed run):**

```
┌─────────────────────────────────────────────┐
│  ZONE DISCIPLINE            across 3 runs   │
│                                             │
│  84%                                        │
│                                             │
│  of your time was spent in Zone 2.          │
│  Easy was easy. That's the work.            │
└─────────────────────────────────────────────┘
```

**Pending (paid/trial pre-data):**

```
┌─────────────────────────────────────────────┐
│  ZONE DISCIPLINE                            │
│                                             │
│  —%                       (muted)           │
│                                             │
│  Your first score lands after a couple of   │
│  analysed runs. Kit's watching.             │
└─────────────────────────────────────────────┘
```

**Locked (free user):**

```
┌─────────────────────────────────────────────┐
│  ZONE DISCIPLINE             (--bg-soft)    │
│                                             │
│  —%                       (muted, 0.4 op)   │
│                                             │
│  The score that names the medium-hard       │
│  middle. Connect Strava and upgrade to      │
│  start scoring.                             │
│                                             │
│  Unlock score →           (moss text link)  │
└─────────────────────────────────────────────┘
```

**Structure (live + pending):**
- Background: `--card`, border: `1px solid --line`, radius: `var(--radius-lg)`, padding: `20px`
- Eyebrow row: `10px 700 --mute uppercase 0.08em tracking` left, meta `10px 400 --mute-2` right (live only)
- Percent: `44px 800 tabular-nums -1.5px tracking` — `--ink` (live) or `--mute` 0.5 opacity (pending)
- Pct sign: `22px 600` — `--moss` (live) or `--mute` 0.5 opacity (pending)
- Body: `13px 400 --ink-2`, line-height 1.45 — supports `<strong>` for `--ink 600` emphasis

**Structure (locked):**
- Background: `--bg-soft` (signals locked), border + radius + padding as above
- Eyebrow row: same as live (no meta)
- Percent + pct sign: muted `—%` at 0.4 opacity (matches `RestraintCardSkeleton`)
- Body: `13px 400 --mute`, line-height 1.55
- CTA: `12px 600 --moss` text button "Unlock score →" — no background, no border, single tap target

**Data source:**
- Live percent is **HR-derived** from `run_analysis.hr_in_zone_pct` across the week's completed analysed runs — paid feature (requires Strava + run analysis pipeline).
- Pending state is reached when the paid feature is on but the user has no analysed runs yet (early trial, no Strava connected, or zero completions).
- Locked state is reached when the user is on the free tier.

**Props (discriminated union):**
```tsx
// Live (default — state omitted ⇒ live)
{ state?: 'live'; label?: string; percent: number; meta?: string; body: React.ReactNode }
// Pending
{ state: 'pending'; label?: string }
// Locked
{ state: 'locked'; label?: string; onUpgrade?: () => void }
```

`label` defaults to `'Zone discipline'` across all states.

**Tier-divergent rules:** The Today-screen wrapper picks state from `hasPaidAccess` and `zoneDisciplinePercent`:
- `!hasPaidAccess` → `locked`
- `!runAnalysisReady && completedThisWeek.length > 0 && zoneDisciplinePercent === null` → `RestraintCardSkeleton` (existing loading shell)
- `zoneDisciplinePercent === null` → `pending`
- otherwise → `live`

Tier prop travels from `DashboardClient` → `TodayScreen` → the wrapper around `RestraintCard`. RestraintCard itself is data-driven by `state` — no tier logic inside the component.

⚠️ **THE COMPONENT IS DELETED (P-10, 2026-09-20). THE PATTERN IS NOT.**
The component file had **zero render sites** — ZONE-VIS-02 superseded its
"permanent slot on Today" doctrine in May 2026 and the Coach 2×2 took over the number, so the file
sat unreachable for months while this section still pointed at it. Deleted rather than revived: a
documented component nobody renders is a pattern reference that silently becomes a lie, and the
cold-start defect it carried (`0 of N sessions complete · 0%`) was a bug in code no runner could
reach.

**The anatomy is still canonical and still in use** — the live / pending / locked triad is reused
by the Coach 2×2 and by `ZoneWeekBlock` (P-04), whose locked state follows this section's locked
copy shape deliberately rather than inventing one.

Reference: the pattern lives here; implementations are `DashboardClient.tsx` → Coach 2×2 stat grid
and `components/shared/ZoneWeekBlock.tsx` (ZONE-VIS-01 block).

---

### 12. PlanArc

The plan's **shape**, one bar per week. Height is the week's training volume; colour is when that week falls; a rail beneath names the phases at the widths they actually occupy.

```
WK 6 OF 16
      ▄▆█▄█▇█▅███▇▆▄▂▁          ← height = trainingKm; notches are deloads
────────────────────────        ← 1px axis
          ▀                     ← 2px moss tick = you are here
▬▬▬▬▬ ▬▬▬▬▬▬ ▬▬▬ ▬▬▬            ← phase rail, flexed by week count
BASE  BUILD  PEAK TAPER
```

> 🔴 **IT USED TO DRAW A STRAIGHT LINE, AND THIS DOC DOCUMENTED THE CONTRADICTION (PLAN-ARC-V2, 2026-09-21).** Every bar rendered at `height: 100%`, so week 1, peak week and the deload were identical rectangles. The strip set `align-items: flex-end` — a property that can only matter if something is SHORTER than full height — and **this section listed both halves**, "bars `align-items: flex-end`" and "each bar: `100%` height", without noticing they cannot both be doing anything. The shape was intended and never wired: the same declared-but-inert class as `--s-long`, D9's `flexShrink` and the decorative-config family. Sixteen identical blocks is a picture of sixteen identical weeks of effort, which is the grey middle drawn in moss.

> 🔴 **THE DOWN-WEEKS ARE THE MESSAGE** (SLT 2026-09-21, Sutherland). Nobody reads a sawtooth as a trend line; they read the teeth. Deload notches and the taper are the app visibly making the runner do less on a schedule they did not choose. **Any change that smooths, averages, or de-emphasises the dips is working against the reason the component exists.**

> 🔴 **SHAPE, NEVER COMPLETION** (SLT 2026-09-21, Wood — binding, and she holds the kill mandate). **No cumulative total. No "N% through your plan". No emphasis on the peak week.** The moment a number aggregates this becomes a progress bar, which is the illusion-of-progress class. It was allowed on the strength of ANTICIPATION — a deload notch visible three weeks out is an advance commitment device, so taking the easy week costs no willpower on the day — and that mechanism dies the moment the object becomes a score. Enforced by `lib/plan/planArc.test.ts`, falsified against a full-height bar, a `reduce`, an `isPeak` branch and a hardcoded hex.

**Structure:**
- Label row: one left-aligned `10px 700 --mute uppercase 0.08em` line, `Wk N of M`. ⚠️ It used to be a two-up row with the phase chain on the left; removing the chain left `16 weeks` facing `Wk 6 of 16`, **the same number twice**, so the row collapsed to one label. Only removing the chain made the duplication visible.
- Ridge: `36px`, flex, `2px` gap, `align-items: flex-end` (which now means something).
- Each bar: `flex: 1`, `height = max(6px, km / peak × 36px)`, radius `2px 2px 0 0` — **top corners only**, because a ridge stands on its axis and rounding the bottom makes the bars float off it.
- Axis: continuous `1px --line`.
- Current-week tick: a `2px` row below the axis, `--moss` under the current week only, transparent elsewhere.
- Phase rail: `3px` bars, radius `2px`, `2px` gap, `6px` above; each segment `flex: <week count>` so it lines up with the ridge. Labels `10px 700 uppercase 0.06em`, `4px` below, **wrapping to two lines before they ellipsise** (Design Board 2026-10-25, S1: measured at 375px, "Walk-run start" needed 102px in 93 and "Base building" 87 in 66; shortening the names amendment 10 chose was ruled out).

**Why the floor is 6px and ABSOLUTE, not a percentage:** at a 2px radius a bar needs roughly that much height to read as a bar rather than a dash, and the strip doubles as a week counter — a bar that vanishes breaks the reader's ability to count along to "where am I".

**Why race week is not special-cased:** it draws at its true TRAINING height in `--s-race`. A full-height "finish post" is Wood's prohibited peak-celebration in a different costume, and the honest fact is that you barely train that week.

> **Presentation — PlanArc is a full-width component; the SCREEN owns the margin (2026-09-13).** It carries no horizontal padding of its own, so the caller must inset it to the screen's content margin (`padding: '0 16px'` on PlanScreen). Rendered flush it runs edge-to-edge and reads as "the progress runs off the page." Do not render PlanArc without the 16px wrap.

> **Not tappable (2026-09-12, UX-COACH-01).** Race Projections moved to Coach. Do not re-attach a sheet to it.

**Bar colour:**

| State | Colour | Opacity |
|---|---|---|
| Done | `--moss` | 0.55 |
| Current | `--moss` | 1.0 |
| Race week | `--s-race` | 1.0 |
| Future | `--mute-2` | 1.0 |

⚠️ **There is no deload colour, and its absence is the design.** Height already says "less", which is what a deload IS; a second opacity encoding would make the notch fainter exactly where it matters most. `deloadWeeks` was **removed** rather than restyled, and `deloadWeekNumbers` in DashboardClient went with it rather than sitting unread. The explanation lives on the week card in `PlanCalendar`, which already renders the deload theme text. One job per component.

⚠️ **Future bars are `--mute-2` at FULL opacity** (≈2.16:1 on white), up from 0.35 (≈1.3:1). They have to be visible: the shape of what is *coming* is the anticipation mechanism the component was approved on. The information is carried by height and position, not by colour alone, so this is not a 1.4.11 case — but do not dim them further.

**Phase rail colour:**

| Segment | Rail | Label |
|---|---|---|
| Past | `--moss` @ 0.45 | `--mute` |
| Current | `--moss` | `--moss` |
| Future | `--line-strong` | `--mute` |

The rail hides entirely when no week carries a phase — an empty rail with blank labels is worse than no rail.

**Props:**
```tsx
totalWeeks: number
currentWeek: number          // 1-indexed
doneWeeks: number            // weeks before currentWeek that are done
weekKm: number[]             // REQUIRED. lib/plan/weekVolume.ts -> planArcSeries()
weekPhase: (string | null)[] // REQUIRED. display labels, via phaseDisplayLabel()
raceWeek?: number            // 1-indexed
```

⚠️ **`weekKm` is required, and the bars map over IT rather than over `totalWeeks`.** With two callers an optional prop is a dead branch, and a silent flat fallback is how the component came to lie about its own name. Mapping over the array means a length mismatch is visible rather than padded away with `?? 0` — which would assert "this week covered no ground", the documented wrong answer for a duration-anchored session.

⚠️ **`trainingKm`, not `weekly_km`.** `weekly_km` includes the race, so a height-encoded race week would draw as the tallest bar of the taper. `lib/plan/weekVolume.ts` exists for exactly this distinction.

**Known limit:** a one-week phase inside a long plan gives its rail segment ~15px, and the label ellipsises to something like `P…`. It degrades without breaking; measuring text to hide the label instead was judged not worth a client-side measurement loop for a rare case. See the `/plan-arc-preview` fixture.

**Fixture:** `/plan-arc-preview` renders every state — four real generated plans (12/14/16/18 weeks) plus week 1, race week, no phases, ADR-013 maintenance keys, a one-week phase and a flat plan. Production-gated with `notFound()`. It began as the four-candidate comparison the SLT judged; **phase-track-only (no per-week marks) was killed permanently** as reassurance furniture that restates the label row and discards the deloads, the taper and the shape.

Reference: `components/shared/PlanArc.tsx`

---

### 13. RPEScale

10-square filling effort selector. Used in post-session logging flow.

```
Effort (RPE)                      4 / 10
┌──┬──┬──┬──┬──┬──┬──┬──┬──┬──┐
│1 │2 │3 │4 │5 │6 │7 │8 │9 │10│
└──┴──┴──┴──┴──┴──┴──┴──┴──┴──┘
  ████ selected
```

**Structure:**
- Label row: `13px 600 --ink` "Effort (RPE)" + value display flex-between
  - Value set: `18px 800 --ink` number + `13px 500 --mute-2` "/ 10"
  - Value unset: `13px 400 --mute-2` "— / 10"
- Optional hint: `12px 400 --mute`, line-height 1.4, margin-bottom 10px
- Square row: 10 buttons, `flex: 1` each, `aspect-ratio: 1`, `6px` radius, `3px` gap

**Square state rules:**

| State | Background | Text | Border |
|---|---|---|---|
| Default (n > value) | `--bg-soft` | `--mute` | none |
| Filled (n < value) | `--ink` | `--bg` | none |
| Selected (n === value) | `--moss` | `--card` | `2px solid --moss-mid` |

**Props:**
```tsx
value: number | null
onChange: (value: number) => void
hint?: React.ReactNode
```

Reference: `components/shared/RPEScale.tsx`

---

### 13a. A pushed screen pins its header

**BACK-ARROW-TITLE-COLLIDE-01 (Design Board, 2026-09-29).** `ScreenHeader`'s `sticky`
defaults to **true**. Opting out is by name, with a reason, and `screenHeaderPinned.test.ts`
holds the register.

| Rule | Why |
|---|---|
| **A screen with a back control pins its header** | The arrow floats; if the title does not pin, the title travels under the arrow |
| **The default is pinned, and the opt-out is declared** | 🔴 The default was `false` and the prop was passed on exactly **two** surfaces, **both tab roots with no back arrow**. Every screen that *could* collide had never pinned. A default that only the safe screens override is not a default, it is an accident |
| **Marketing phone mockups opt out** | A header pinned inside a fake phone pins to the **page**, not the mockup, and slides out of the device frame |

🔴 **THE POINT IS NOT THAT THEY OVERLAP, IT IS WHERE.** Measured: `FloatingBackButton` is a
44px opaque disc at **x 16–60**; `.screen-header` has `padding: 16px 16px 8px`, so the
**26px/800** title's text box also starts at **x 16**. Same column. *"Your zones"* rendered as
*"ur zones"*.

⚠️ **A disc over a card edge is what `--shadow-card` was added for. A disc stopping on the
second character of a word reads as a rendering fault** (Silvanto). `.pinned-chrome` is `--bg`
with an edge that appears on scroll, so content arriving underneath disappears **at a line**
rather than **at a curve, mid-word**. That is the whole difference, and it is not taste.

⚠️ **The cost, recorded rather than buried:** inside a pinned band the arrow stops being a
hovering circle. The founder overturned this board once to get that hover — and has since
asked for the pinned group three times (the wizard, in his own words; session detail; the two
beside-title screens). These screens are where that decision had never been applied.

⚠️ **Screens with a hand-rolled title rather than `ScreenHeader`** (`Upgrade`, `FounderNote`,
`Redeem`, `Faq`, `BenchmarkUpdate`) are in the same class and are handled separately, because
each needs its own layout change rather than a shared default.

### 13d. A screen's primary CONTROL pins with the header group

**ZONES-TAB-PIN-01 (Design Board, 2026-10-01 — SHIP WITH AMENDMENT).**

🔴 **This is settled ground reached a second time, not a new pattern.**
`BACK-ARROW-FLOAT-03` already ruled that **a header GROUP pins and carries its cue**, after
floating the arrow alone let the wizard's progress cue scroll away. The founder's words were
*"float the group so progress stays too"*. A screen's primary control is the same case.

**The measured defect.** The zones screen pinned "Your zones" and its sub-line, and let the
**Heart rate / Pace** control scroll away below them. So a runner three zones down the list
could not switch unit without scrolling back to the top, **losing the position they were
comparing from** — three actions and a lost place, against one tap.

| Rule | Why |
|---|---|
| **The control a screen exists to OPERATE pins with the header group**, via `ScreenHeader`'s `children` slot | Silvanto: the title is a *label*; the segmented control is the *instrument*. A band that pins the lesser of the two has made the runner do the sorting |
| **Content never goes in the slot.** Not a secondary action, not a value, not a card | The slot is for the instrument. Anything else makes the band tall enough to be a screen of its own, which is what `88vh` exists to prevent elsewhere |
| **The host owns the state**, because the host owns the group | The screen stays *uncontrolled* when no `tab` is passed, so `/zones-preview` still renders the real component across every state rather than a variant that only exists in a harness |
| **Whatever pins must clear the 44px floor** | It is now permanently on screen, so a thumb will find it more often, not less |

⚠️ **AMENDMENT, and it is the recorded disagreement.** Silvanto would drop the sub-line —
*"Heart rate and pace targets"* describes the tabs, so it is redundant once the tabs are
visible beside it, and that is the height back. **The chair kept it until the band is measured
on a device**, and named it as the height lever. Removing runner-facing copy on an unmeasured
impression is this board's own recorded trap.

⚠️ **Nothing has run on a device.** How tall the group now reads in the hand is **not
measured**, and it is the one question that decides whether the amendment gets spent.

**Checks:** `trainingZones.markup.test.ts` — the tabs are *not* in the screen body, `ZonesTabs`
*is* inside the zones `ScreenHeader`, the floor constant is `>= 44`, and a two-option control
with one option renders nothing. All four falsified.

---

### 13e. 375pt is the supported minimum width

**ACTION-ROW-320-01 (Design Board, 2026-10-01 — SHIP).**

Wroblewski's standing lens asks whether a pattern *"holds at the small end: 320px"*. **It is
being retired as a bar, by ruling, because we do not support 320pt and asserting a bar we have
chosen not to meet manufactures a finding every time someone measures.**

📐 **Measured (`LINK-HIERARCHY-01`):** both action rows render **44px on one line at 375pt**,
and **62px on two lines at 320pt** — all four buttons wrap.

| Rule | Why |
|---|---|
| **Patterns must hold at 375pt and wider** | 375pt is the narrowest currently supported iPhone. The type scale is already written for it (§ *"written for a 375-wide screen read at arm's length under a thumb"*) |
| **320pt is a documented NON-target** | The original SE and iPhone 5. A pattern that wraps there is recorded, not fixed |
| **If 320pt ever comes back into support, it is an SLT question first** | It is a device-support cost, not a layout preference, and it would reopen every measurement taken at 375 |

⚠️ **This does not license ignoring narrow screens.** It fixes the *number the lens asserts*.
A pattern that breaks at **375** is still a defect, and the two-measure gutter finding
(`:237`) is the standing reminder that 375 hides things a wider viewport exposes — the
measurement that *missed* was taken at one width only.

---

### 13b. Input sheet — a form the runner summons, not a screen they travel to

**ZONES-HR-SHEET-01 (Design Board, 2026-09-29).** A short form belongs in a `Sheet` opened
from the surface its values govern, rather than behind its own door.

| Rule | Why |
|---|---|
| **`Sheet` only.** Never a hand-rolled panel | Seventh-copy prevention: `SHEET-PRESENT-01` exists because seven hand-rolled sheets each invented their own z-index, animation and nav clearance, and five of seven sat below the nav |
| **It must fit well inside 88vh** | Silvanto's binding test, inverted: *"a sheet whose content cannot fit at 88vh is evidence the content belongs on a screen."* The HR form measures **240px, 33.6%** of the ceiling. **A form that fills the sheet is a screen** |
| **R-5 applies: a sheet you ACT IN keeps the bottom bar** | No top-right dismiss on a form. The action is the form's OWN save; a second Apply would be two owners of one verb |
| **It closes on save** | The runner is handed the UPDATED surface with nothing over it. ⚠️ The residual, stated: they see it changed, they do not watch it change |
| **One mount** | The form renders in the sheet and nowhere else. Two mounts is a duplicate owner of one input |
| **It takes its title from the door-label owner** | `meDoors.ts`. A hardcoded title beside a constant is how two surfaces drift, and two of three `ME-DOORS-01` doors shipped saying their own name twice |

🔴 **WHY A SHEET AND NOT A DOOR, IN ONE NUMBER.** The door cost **one tap out and two back**,
and took the runner off the table they were reading. The sheet costs one tap and keeps it.
Behind `--scrim` the zone bpm ranges still measure **5.44:1**, so the values that change stay
readable — which is what makes *"one wrong value makes the whole table wrong"* teachable
rather than merely true.

⚠️ **This is a third category the no-popups rule did not name.** See `ux-principles.md`
§ the input-sheet clause. It does **not** retro-permit the five information sheets.

⚠️ **Unverified on a device:** which rows sit above the panel, and whether Save is reachable
with the keyboard up.

### 14. Post-Log Reflect Sheet

Used after any session is logged or skipped. Highest-emotion moment — treat it as such.

```
┌─────────────────────────────────────────────┐
│ [✓]  Hard session logged.                   │
│      Don't follow it with more effort.      │
│ ─────────────────────────────────────────── │
│  How did that land?                         │
│  Effort and body state. That's all I need.  │
│                                             │
│  [RPEScale]                                 │
│                                             │
│  Body state                                 │
│  [Fresh] [Fine] [Heavy] [Wrecked]           │
│                                             │
│  ┌──────────────────────────────────────┐   │
│  │ Hard session in the bank. Earn rest. │   │  ← fades in
│  └──────────────────────────────────────┘   │
│                                             │
│  [           DONE           ]               │  ← moss when response shown
└─────────────────────────────────────────────┘
```

Rules:
- Completion confirmation always shown at top
- RPEScale component used for effort input
- Zonna voice response fades in (`opacity 0→1`, `translateY(6px)→0`, 350ms) after any selection
- CTA shifts ghost → solid `--moss` once response appears
- Skip always available — run is already saved
- Never auto-dismiss

Zonna voice rules:
- One sentence only
- Session-type-aware: RPE 8 on easy = flag it; RPE 8 on intervals = endorse it
- Canonical response matrix: `getReflectResponse()` in `DashboardClient.tsx`

---

### 15. Loading State

Skeleton shimmer only. No spinners. No progress percentages.

- Match exact shape of content being replaced
- Shimmer: CSS animation `--bg-soft → slightly lighter → back`
- Session card skeleton: same height as collapsed card, left accent bar included
- Never show partial data — skeleton or nothing

**The Generating Ceremony (canonical — `GeneratingCeremony.tsx`)**

Phases:
1. **Loading**: skeleton shimmer of 3 phase card placeholders. Copy cycles every 1.8s. Min duration: 1.8s (free) / 3.6s (paid).
2. **Revealing**: skeleton unmounts, phase cards draw in with 80ms stagger. Payoff line: *"There it is. Don't ruin it."* in `--moss`.
3. **Done**: calls `onRevealComplete` after 500ms.

No spinner. No percentage. The reveal is the payoff — not the wait.

---

### 16. AIMark

The canonical "this came from AI" glyph. Marks model-generated content; pulses while AI is in flight.

```
✦  THIS WEEK
   ↑
   AIMark — 4-point sparkle + small accent dot, top-right
```

**Visual anatomy:**
- 4-point sparkle (main element) + smaller secondary sparkle top-right
- Default size: `12px` inline; `10px` next to small eyebrow labels; `16px` on its own
- Default colour: `--moss`; pass `--warn` on coach-amber surfaces; pass the verdict colour for run feedback
- Working state: `ai-mark-pulse` keyframe — opacity `0.55 → 1` + scale `0.92 → 1.05`, 1.6s loop. Replaces the spinner pattern banned elsewhere.

**Props:**
```tsx
size?: number       // default 12
color?: string      // default 'var(--moss)'
working?: boolean   // default false — animate when AI is generating
label?: string      // aria-label override
```

**Where it lives in the product:** Almost every in-product use of AIMark now sits inside a `<CoachByline>` (Pattern 16b) — anchored to the Kit avatar's bottom-right corner in a small `--card`-coloured circle. Rendering AIMark standalone is reserved for non-byline contexts:
- Generating-state CTAs (`Generate report` button while in flight)
- GeneratingCeremony header during the loading phase
- Inline metric placeholders (skeleton row pulse on the analysis loading state)

For new AI-content cards, prefer `<CoachByline>` over a bare AIMark — the avatar anchors the glyph and reads as authorship rather than decoration.

**When NOT to use (provenance honesty):**
- Rule-engine output (plan structure, session distances, HR zone calcs)
- Hand-authored copy (zone education sheet, brand strings, voice copy)
- DB-resident content (session-catalogue guidance fallback)
- Strava-recorded data (HR, distance, pace, elapsed time)
- The plan-coach note on Today screen (rule-derived from `getPlanCoachNote()`)

The mark is a claim about provenance, not aesthetics. Mark only what came from a model.

### 🔴 The empty state belongs to `CoachByline`, not to its callers (`COACHBYLINE-EMPTY-VARIANT-01`, 2026-10-05)

**`<CoachByline empty />`** — Kit's identity with **no AIMark badge at all**, dimmed as one unit.
Use it wherever a coach surface has nothing generated to show yet.

⚠️ **The rule above creates this state, and for a while there was no way to express it.**
"Mark only what came from a model" plus "the byline always stamps the mark" leaves a caller with an
empty coach line only one correct move: **hand-roll the byline without the glyph.** `DashboardClient`
did exactly that — **17 lines reproducing the 22px avatar, the name and the eyebrow.** The reason was
right; the hand-roll was the symptom of a **missing state**, which is why the fix is a variant and
not a rule telling people not to do it.

| | |
|---|---|
| **The whole badge goes, not just the glyph** | The white circle anchoring the sparkle is *itself* the provenance marker. A circle with nothing in it reads as a rendering fault rather than as an absence |
| **The dim lands on the WHOLE unit** | `opacity: 0.45` on the wrapper. Applied per child it compounds where they nest, and the avatar and the name end up at different opacities — which is what reads as a bug rather than as a quiet state |
| **`empty` beats `working`** | An empty line cannot be being generated. If a caller passes both, `empty` wins, so a caller mistake degrades to the **honest** state and never to a false claim of authorship |

> 🥇 **A component that does not cover its own empty state will be hand-rolled again.** It is the
> SLC rule applied to a primitive: a surface without its empty state is not complete. Held by
> `components/shared/coachBylineOwner.test.ts`, which fails if anything outside the owner draws
> Kit's avatar initial. ⚠️ `components/marketing/PhoneFrame.tsx` is **exempt by name** — its
> `KitByline` is a declared copy and whether a marketing still tracks the live component is a board
> question, filed as `MKT-KITBYLINE-COPY-01`. **The exemption names its item, so it cannot be
> quietly forgotten.**

Reference: `components/shared/AIMark.tsx`. Single source of truth — never reimplement the glyph.

---

### 16b. CoachByline

The canonical AI-coach authorship signal. A 22px Kit avatar with the AIMark sparkle anchored to its bottom-right, paired with a name + role line. Replaces the older `AICoachChip` pill — the chip read as a category tag, not as authorship. The byline gives provenance a face (same trick Granola, Notion AI, and Superhuman use).

```
[K✦] Kit                 ← 22px avatar (moss/warn gradient) + name 13px 700
     YOUR COACH          ← role line 10px 600 uppercase (default "YOUR COACH")
```

The AIMark sits in a small `--card`-coloured circle anchored to the avatar's bottom-right corner so it's identifiable at a glance, even pulsing during generation.

**Use** on every AI-generated content surface:
- Daily coach note (Today)
- Weekly report (Coach)
- Race readiness, Phase summary (Coach)
- Run feedback LLM card (Session detail)
- Plan adjustment (PendingAdjustmentBanner)
- `CoachNoteBlock` when `aiGenerated={true}` — replaces the eyebrow label
- Any new AI surface

**Colour variants:**

| Prop | Surface | Avatar gradient | Role-line colour |
|---|---|---|---|
| `color="moss"` (default) | `--card`, `--bg-soft` | `--moss` → `#5A7C5A` | `var(--moss)` |
| `color="warn"` | `--warn-bg` | `--warn` → `#9A6F2A` | `var(--warn)` |

**Rules:**
- Always moss on standard card surfaces — consistent Kit identity regardless of card accent colour
- Warn variant only on `--warn-bg` surfaces to avoid colour clash
- Working state pulses the avatar's sparkle and adds " · thinking" to the role line — replaces the spinner pattern banned by ui-patterns.md
- Use the `role` prop to convey the topic of the surface (e.g. `role="Race readiness"`, `role="Read of your run"`, `role="This week"`). Default is "YOUR COACH"
- Do NOT use on rule-engine output, race projections, hand-authored copy, or Strava data (same rule as AIMark)
- Provide `onClick={() => setScreen('coach')}` on every surface that isn't the Coach screen itself — the byline is the user's tap-target back to Kit's home

**Props:**
```tsx
working?: boolean          // default false — "· thinking" + pulsing sparkle
color?:   'moss' | 'warn'  // default 'moss'
role?:    string           // default 'YOUR COACH' — short topic label, auto-uppercased
onClick?: () => void       // when set, byline becomes a tappable button
title?:   string           // tooltip on hover/long-press
```

**Companion: AI-card left rail.** Cards that contain LLM output should pair the byline with a 3px left rail in the matching accent colour (moss on `--card`, warn on `--warn-bg`). The rail is an absolutely-positioned span at `left: 8px, top: paddingY, bottom: paddingY, width: 3px`. Linear/Arc-style accent — cheapest scalable "this card is coached" signal. Already baked into `CoachNoteBlock` and `PendingAdjustmentBanner`; replicate inline on bespoke AI cards (e.g. the run-feedback split).

Reference: `components/shared/CoachByline.tsx`

---

### 17. SectionLabel

Eyebrow label above a group of related rows. Used to name a category section in list-based screens (MeScreen, settings).

```
CAREFUL NOW                     ← uppercase, muted, 10px, 0.08em tracking
──────────────────────────────  ← optional top divider
[row]
[row]
```

**Rules:**
- Text: `10px 700 --mute uppercase 0.08em tracking`
- Padding: `0 16px`, margin-bottom `8px`
- No border on the label itself — the section content provides its own borders
- Use before groups of destructive or irreversible actions (account deletion, sign-out)
- Use before any grouping where the category isn't obvious from the rows alone

**Anatomy in MeScreen:**
```
[SectionLabel: Careful now]
  Sign out
  Delete account
```

Reference: `DashboardClient.tsx` → `SectionLabel` (defined inline; there is no `components/shared` file, and this line said there was) (if extracted) or inline in `DashboardClient.tsx`

---

### 17c. ME-ATHLETE — "What Kit knows about you"

Read-only synthesis card at the top of Me, above existing editors. Surfaces the inputs the engine actually runs on — zones, benchmark freshness, recovery signals — so configuration reads as identity, not as chores. Existing editor rows below remain untouched; this card is the *read*, not a replacement.

**Anatomy:**
- `--card` bg, `1px --line`, `--radius-lg`, no left rail (not a coaching surface)
- Eyebrow: `10px 700 --mute uppercase, letterSpacing 0.12em` — "What Kit knows about you"
- Three stacked rows, each: label (left) + state-dot + value (right) + optional sub-line
- Benchmark row is tappable → routes to `BenchmarkUpdateScreen` (`onOpenBenchmark`)

**State-dot colour rule:**
- `--moss` solid = healthy / set
- `--warn` = stale (benchmark > `GENERATION_CONFIG.VDOT_STALENESS_FRESH_WEEKS`)
- `--mute` = unset / not configured
- `--moss` 0.4 opacity = source available but not connected

**Honest staleness — the brand-defining detail:**
A benchmark four weeks old silently softens pace targets via VDOT's staleness discount. The card *names* it with a sub-line: "Targets may be soft — re-benchmark when you can." Same threshold sourced from `GENERATION_CONFIG.VDOT_STALENESS_FRESH_WEEKS` so the user-facing "stale" matches what the engine actually treats as stale (D-08, INV-CFG-001).

**Tier:** FREE. Read-only synthesis of inputs the user already owns — paywalling it makes no sense.

**Rules:**
- No new data model — every field is already computed elsewhere
- Stale state must be rendered (silent staleness is the bug the card exists to fix)
- Existing edit affordances below remain visible — the card surfaces, doesn't bury

Reference: inline render in `MeScreen` above the existing Identity card.

#### Amendment — HONEST STALENESS EXTENDS TO CONNECTION ROWS (`HEALTH-SYNC-STALENESS-01`, Design Board 2026-10-07)

**A connection row reports ARRIVAL, not AUTHORISATION.** The state scale and the
optional sub-line above now govern `AppleHealthConnectionRow` and
`StravaConnectionRow`, not only the ME-ATHLETE card.

🔴 **Both rows read "Connected" off `user_settings.healthkit_connected_at`, which is the
timestamp of the moment the runner TAPPED CONNECT.** It is a record of an intent and
nothing on the screen read whether a single run had ever arrived. **Measured in
production, 2026-10-07: of 28 users with that column set, THIRTEEN (46.4%) had never had
one `strava_activities` row with `source='apple_health'`. Twelve were real accounts, and
FIVE had tapped Connect 93, 102, 117, 118 and 123 DAYS earlier.** Only 8 of 28 (28.6%)
had anything from the last three days. The row told those five "Connected", in a
positive accent, for three to four months.

🔴 **AND §17c's OWN RECOVERY-SIGNALS ROW WAS AN UNCONDITIONAL LITERAL.** A 0.4-opacity
moss dot — which this section defines as *"source available but not connected"* — above
the words *"Connect below to feed readiness checks"*, rendered to **everyone**: to the
runner syncing fine every morning and to the five whose pipe had never worked. It read
no state at all, while **`healthkitConnectedAt` was already a prop of `MeScreen` and is
used 200 lines below for the Connections door subtitle.** The state was in scope and the
row did not look at it. So the standing rule in this section — *"Stale state must be
rendered (silent staleness is the bug the card exists to fix)"* — **was violated by the
card it was written for.** Three surfaces on one screen reported this connection and two
of them contradicted each other.

| | |
|---|---|
| **Owner** | `lib/ui/connectionFreshness.ts` — `connectionFreshness`, `connectionStaleCopy`, `connectionToneVar` |
| **Constant** | `CONNECTION_STALE_DAYS = 14`. ⚠️ **Not in `GENERATION_CONFIG`**, deliberately: it governs a display state, not what the engine prescribes. §17c's benchmark threshold *is* a coaching numeric because VDOT's staleness discount actually softens pace targets; this one changes a sentence. A fortnight absorbs a holiday, a taper or flu without nagging a runner who is fine |
| **Source of truth** | the activity list already in memory in `DashboardClient` (`lastArrivalBySource`). ⚠️ **NOT `getLastSyncIso()`** — localStorage answers *"this device"* where the question is *"this runner"*, so on a new phone it reads null for a four-month-happy user and the row lies in the opposite direction. The filed item said it was inert and should therefore be wired; **it is inert because it is the wrong source** |
| **Gate** | `lib/ui/connectionFreshness.test.ts`, 15 arms, **five falsified** |

**⛔ Silvanto, binding — SILENCE WHEN FRESH.** No sub-line, no second colour, no
confirmation that we are doing our job. `ux-principles.md`: *empty means calm, not
broken*. A row that **always** carries a status line has taught the runner to stop
reading it. `connectionStaleCopy` returns `null` for `fresh`, and if it ever returns a
string the ruling has been reversed.

**🎓 Sierra, binding — STATE THE FACT, NEVER THE CAUSE.** `@capgo/capacitor-health`
resolves a DENIED read as an EMPTY RESULT rather than an error, so **no code on the
device can tell "permission off" from "has not run"**. *"Last run synced 17 days ago."*
is a fact; *"your permissions are off"* would be a guess, and being wrongly accused of a
settings error is worse than being told nothing.

**`--warn` is correct here and is not the coaching-only use `StatusBadge`'s header warns
about** — that constraint is scoped to a TIER badge, where any styled-up state becomes
celebration. This section rules `--warn` for staleness explicitly, one document away.
✋ Silvanto declined to veto on exactly that ground and asked it be recorded: **had he
read only the component header he would have blocked this on a rule that does not reach
the surface. Check the token layer and the pattern layer in the same pass.**

⚠️ **At 14 days this fires for 18 of 28 connected users (64.3%).** That is not a noisy
threshold. It is the feature being broken for two thirds of the people who switched it
on, and the check firing is the product reporting it.

---

### 18. Plan Rationale — "Why this plan" (PLAN-NOTE-SURFACE-01)

> ⚠️ **REVISED BY SLT 2026-09-17 after the founder read a real plan on device.**
> Measured across 563 plans: **91.1% of runners saw a note, 74% saw two or three,
> the mean was 130 words and the worst case 254** — a page of shortfall read
> before the runner had seen a single session. The MAINTENANCE and VOLUME tiles
> appeared together on 200 plans and **157 of those (78.5%) blamed the same cause**
> (the weekday time cap), with 68 prescribing the identical lever. The runner read
> the same advice twice with different numbers.
>
> Three rules now govern this section:
>
> 1. **One cause, one tile.** The volume-shortfall note is not shown beside the
>    maintenance note; the maintenance note is the larger statement and wins.
>    Applied inside a note too — two readings of "your mileage does not climb"
>    collapse to the one that names an actionable gap.
> 2. **Consequence, then cause, then the one lever.** No thresholds, no ratios, no
>    "% of race distance". *"Peak-phase volume 52 km is 104% of week 1, below the
>    110% overload threshold"* became *"Your weekly mileage holds steady across
>    this plan rather than climbing into the final weeks."* Same fact, actionable.
>    **Where a gap exists, both figures stay** — Hutchinson: a note that reports a
>    constraint without naming what it costs is a disclaimer, not coaching.
> 3. **Length is capped, not just count.** Wood's original guardrail capped COUNT
>    at 3 and the wall arrived anyway, three items tall.
>
> **Result: mean 130 → 67 words, worst 254 → 117, and 510 of 513 plans now carry
> exactly one tile.**
>
> ⚠️ **The runtime word budget is NOT what keeps these short.** It drops whole
> notes and always keeps the first, and after the de-dupe almost every plan has
> one note — so it decides nearly nothing at runtime. The guard that binds is the
> per-note ratchet in `planRationale.test.ts`. Do not mistake the constant for
> the control.
>
> **Still open (deliberately NOT bundled):** Wood argued the rationale does not
> belong at the top of the plan at all — a runner asks "why is my long run short"
> in week 3, not on day one. Held until the shortened version has been seen on
> device, since the 254-word version is what made that argument feel obvious.
> Filed as `PLAN-NOTE-PLACEMENT-01`.
>
> ---
>
> 🔴 **AMENDED 2026-11-09 — `NOTE-SURFACE-INERT-01`. Two labels added, one note refused.**
> Measured on 41 stored plans: **3 of 16 `meta.*_note` keys had no reader anywhere** — stamped
> by the engine, rendered by nothing, on 8 plan-instances. ⚠️ **A first measurement said 12 of
> 16 and was wrong**, because it read `app/` + `components/` only and *this* function collects
> ten of them. Two directories checked is not "nowhere".
>
> 🔴 **AND THE FIRST RULING WAS VACATED THE SAME DAY, BECAUSE IT RAN ON THE STORED CORPUS.**
> 41 plans, 2 and 3 carriers. On the engine — **39,744 generated plans** — the declared costs were
> wrong by three orders of magnitude: `Your peak` displaced **324** plans (Coming back **308**),
> `Your days` displaced **1,216** (Coming back 480, Your level 424, **Long run 152**), and **760
> plans showed BOTH new tiles — one cause, two labels, the defect rule 1 exists for.**
> ⚠️ **The argument the first sitting turned on — *"ranked last it shows on 0 of 2"* — was a
> stored-corpus artefact: a low rank shows it on 2,876 of 4,776 carriers (60%) with ZERO
> displacement.** ✋ **Silvanto's dissent was right; he was told the `Coming back` loss was one
> plan and it was 788.**
>
> | Label | Note | Rank | Measured on 39,744 generated plans |
> |---|---|---|---|
> | **Your peak** | `peak_shortfall_note` | **above `Shaped for you` only**, gated on neither volume note | shown **2,468 of 4,776 carriers (51.7%)** |
> | **Your days** | `frequency_constraint_note` | the same, **also gated on `peak_shortfall_note`** | shown **600 of 3,312 (18.1%)** — rule 1 gives the slot to the larger statement, as this section says it must |
> | **Coming back** (the EXISTING label) | `returning_runner_note` | the same, **yielding to `intensity_reentry_omission_note`** | ✅ **copy REWRITTEN to rule 2 and placed the same day.** The refusal was of the prose — *"weeks 1–3 grow at 15% per week (vs the standard 10%)"* is a ratio and a threshold — not of the fact. Now: *"Week 1 starts at 22 km rather than the 30 km you are running now, because you are coming back from a break."* **6,624 carriers, shown on 996 (15.0%), ZERO displacement, and no thirteenth label** |
>
> **Together: rule-1 breaks 760 → 0, displacement 1,684 → 8 plans, and the only loss is the brag
> line** — the one trade Wood's own ranking sanctions. 🔑 **The trade is 1:1 and that is not a
> coincidence: a plan only sees a promoted note by pushing another out.** A new note does not
> outrank a constraint this board has already ranked.
>
> **Both labels obey rule 1 mechanically, not by convention, and each is gated on EVERY note
> that shares its cause** — including each other. The first cut gated them on the two OLDER
> volume notes and not on the one shipped in the same commit, which is the 760 plans above.
> **The runner must not read "your volume is low" twice under two labels** — the defect rule 1
> was written for, 157 of 200 plans.
>
> ⚠️ **The cap was NOT widened and may not be.** §6ae declined 4 tiles / 240 words on
> 2026-10-28 for want of readability evidence, and nothing here supplies any. These two notes
> compete inside 3.
>
> ✅ **THE REFUSAL'S COST WAS PAID THE SAME DAY.** `9feb0406` showed ZERO notes with three free
> slots while carrying a substantive returning-runner note; the copy was rewritten at the producer
> and the stored string repaired through `SUPERSEDED_META_PHRASES`, **verified byte-for-byte**.
> ⚠️ Without that repair the note would have started rendering **for the first time** carrying
> exactly the prose the board refused — worse than the nothing it showed before.
> 🔑 **It reuses `Coming back` and adds no thirteenth label**, which answers Collins inside the
> ruling rather than deferring him.
>
> 🎪 **Collins lost, recorded as lost:** he would collapse the twelve labels to four — *volume,
> days, intensity, shape* — before adding a thirteenth, on the grounds that **twelve claimants
> for three seats is a queue, not a taxonomy.** The measurement does not disprove him; filed as
> its own item.
>
> ---
>
> **Voice stays the RULE ENGINE'S, never Kit's.** Traynor's block: the enricher
> never runs for free users, so "route these through the model for a friendlier
> voice" would leave the free tier permanently with the cold copy. The registry's
> old optional follow-up to do exactly that is **rejected on tier grounds**. These
> notes also carry no byline and no rail (`AI-PROVENANCE-01`) because no model
> wrote them.


The engine's honest, rule-engine explanation of **why the plan is shaped this way**, surfaced on the Plan screen. Closes a systemic gap: a family of plan-level `meta` notes (`volume_constraint_note`, `volume_shortfall_note`, `long_run_shortfall_note`, `fitness_signal_note`, `terrain_effort_note`, `hard_pref_note`, plus a derived level-fit line) that were stamped but rendered nowhere.

```
[SectionLabel: Why this plan]
┌─────────────────────────────────────────────┐
│  MAINTENANCE                                │   ← CoachNoteBlock, variant="why"
│  Built to get you round, not build you   │     rule-engine → NO AIMark/rail
│  week is below what a build needs…          │
└─────────────────────────────────────────────┘
┌─────────────────────────────────────────────┐
│  OFF-ROAD                                   │
│  Off-road, let effort and HR lead: the     │
│  pace targets are a road reference…         │
└─────────────────────────────────────────────┘
```

**Structure:**
- Placement: `PlanScreen`, below `PlanArc` and the AI `plan_intro`, above the this-week voice card — the plan-level orientation zone.
- `SectionLabel` **"Why this plan"** (only when ≥1 note).
- A vertical stack (8px gap) of `CoachNoteBlock` (§9), `variant="why"`, `aiGenerated={false}` → **no CoachByline, no rail** (provenance honesty: these are deterministic rule-engine output, not AI — contrast the `plan_intro` card directly above, which IS AI and carries a byline).
- Each card's eyebrow is the note's **topic label** (MAINTENANCE / VOLUME / HEAVIER WEEK / LONG RUN / YOUR LEVEL / HARD SESSIONS / OFF-ROAD / SHAPED FOR YOU).
- **`HEAVIER WEEK` ranks ahead of `LONG RUN`** (Design Board 2026-10-28, PLAN-NOTE-HEAVIER-WEEK-SLOT-01): the Coaching Board ruled a plan the ramp checks warn must tell the runner, and ranked after `LONG RUN` only 84% would see it. The cost is measured and accepted: `LONG RUN` is dropped on 469 of the 844 plans carrying both. **Interim:** the note's home is week N (`PLAN-NOTE-HEAVIER-WEEK-PLACEMENT-01`); the budget (180 / 3) was not reopened.

**Rules (SLT 2026-09-09, Wood's guardrail — surface once, honest, never a "personalised!" brag):**
- **Single owner:** `lib/plan/planRationale.ts → planRationaleNotes(meta)` decides which notes, in what order, under what label — the UI renders from it, never greps meta itself.
- **Ordering:** honest *constraints* first (they explain a surprising shape and are behaviour-relevant); the brag-risky "Shaped for you" line ranks **last**.
- **Cap:** `PLAN_RATIONALE_MAX_NOTES` (3) — a plan never becomes a wall of notes.
- **Word budget:** `PLAN_RATIONALE_MAX_WORDS` — **180** (Design Board, 2026-10-07, `PLAN-NOTE-BUDGET-INERT-01`), raised from the SLT's original 70.
  - 🔴 **70 WAS ALSO THE MEAN NOTE LENGTH, SO THE BUDGET ADMITTED EXACTLY ONE NOTE AND THE 3-TILE CAP WAS DECORATION.** Not a policy choice — what two separately-correct numbers do when they meet. Measured: **1.01 of 2.27 stamped notes rendered per plan**, with three note types rendering on **zero** plans.
  - ⚠️ **The rule's own stated justification had expired.** It read *"the one-cause-one-tile rule left 510 of 513 plans carrying a single note, so this budget now decides almost nothing."* True in September; measured 2026-10-07 at **171 of 709 carrying one, 538 (75.9%) carrying two or more.** More honesty notes had shipped underneath it.
  - 📐 **180 over 220** (Wroblewski): 90% of plans see every note, for a worst case that can be defended. 220 buys 7pp for a 40-word looser ceiling. After: **1.88 rendered per plan.**
  - ✋ **Silvanto carried the ruling:** length is held by the per-note RATCHET in `planRationale.test.ts`, which reaches the copy. A runtime budget cannot reach copy — **it can only hide it.** Two guards for one job, and the runtime one was the only one able to delete coaching silently.
  - 🎓 **What the runner was losing** (Sierra): 63% of plans dropped at least one honest note, and the survivor was almost always `Maintenance` — what the plan WILL do. The dropped ones were what it could NOT do. **The runner systematically received the reassurance and not the constraint.**
- **Delivery is measured, not assumed** — `PLAN-NOTE-DELIVERY-01`. A note the engine stamps must render on at least one plan. ⚠️ **An average cannot see one note type going dark**: un-wiring `short_opening_block_note` left delivery at 1.78 against a 1.70 floor and the coarse arm stayed green. The per-type arm is the real guard.
- **ONE CAUSE, ONE TILE stands** (SLT 2026-09-17) — the volume-shortfall tile is still suppressed beside Maintenance. It is not what made notes inert.
- **Empty state:** zero notes → render nothing (no empty card).
- **Provenance:** all rule-engine → no AIMark. If a note ever became AI-derived it would move to `aiGenerated`.

Reference: `lib/plan/planRationale.ts` (logic + tests) · inline render in `PlanScreen` (`DashboardClient.tsx`).

---

### 17e. The run still to do (Today)

*TODAY-SESSION-HOW-WHY-01, Design Board 2026-12-23. Supersedes, for a run not done and not skipped, the zone eyebrow, the day label, the small
zone and the zone bar around the card.*

One card, `TodayRunCard`: **name and distance · time · the drawing · target and chevron.** The whole card opens the session.

- **The drawing** is `sessionSilhouette` through `runCardShape`: time across, zone up, five faint zone lines, the zone named once above the
  tallest bar. The part that is the session is solid, on easy days too. Walk breaks stay pale.
- **40px on the day, 96px on any other.** On the day the room belongs to the coach note and Log: measured at 375px with the note showing,
  Log sits at 678–724, exactly where it did before.
- **Time is an estimate, never a limit:** `~`, a range where one easy pace governs the run, one figure otherwise. None on a race or time trial.
- **Run-walk:** the card says when to walk.
- **Why and how are the session's screen.** No steps, no reason, no second link here.

Constants: `TODAY_SHAPE_TALL_PX`, `SILHOUETTE_HEIGHT_PX`, `SILHOUETTE_TOP_LEVEL`. Check: `components/dashboard/todayRunCard.markup.test.ts`.

### 17a. TD-CLOSE (the day's close)

> **Amended 2026-12-23 (`TODAY-DONE-STATE-01`): the Done row below is superseded.** A finished session, run or strength, today or any
> past day:
> - **Hero:** what they did, then *done.* in moss: *"6km, done."*, *"Strength, done."*
> - **Close line**, under the hero, only when nothing on today is left to log. A run with the lift still to come is not "the day".
> - **`DoneSessionCard`:** white card, full type rail, solid tick, *Done today / Done Tuesday*, then time · pace · heart rate, then effort.
>   A number that was not measured is labelled *planned*.
> - **No instructions:** no zone eyebrow, zone bar, section label or voice anchor, and no coach note. Kit's daily note is about today, so
>   it does not show over another day either.
> - **Up next** when the day is closed: a line, not a control.
> - A compact done row (`SessionCard`) keeps its card too. **Done never fades.** Only skipped is transparent.
> - Anything above the week strip that comes and goes does so in `Reveal`: the strip is under the finger.
>
> **Amended 2026-12-25 (`TODAY-SKIPPED-TENSE-01`): a skipped session is settled too**, run or strength, any day. Hero: *"Skipped. Move on."*, or
> *"Skipped. Rest up."* when the reason is *Injury / illness* (`SKIPPED-HURT-WORDS-01`).
> The same card with no ground, tick or shadow: *Skipped today*, the planned number, the reason if one was given. *Up next* when nothing else
> on today is left; never the close line. The *Benched* card is gone.
> **A day with one session done and one skipped is a done day:** the finished one takes the hero and the close line.
>
> **Amended 2026-12-26 (`REST-DAY-RUN-UNSEEN-01`): a run on a day with no planned run is shown**, today or past. On a rest day the hero
> says *"10.8km, done."* (*"2 runs, done."*) and `DoneSessionCard extra` replaces the rest message: *Today · 09:20*, *Extra run*, *"Not on
> your plan. Counts toward your week."*, time, pace, heart rate. **No tick, no session hue, nothing on the week strip:** a tick means a
> planned session was done. The button reads *Log another run*. When a hand log that day is of similar distance the card asks *"Same
> run?"*, two equal buttons, once. Dashed stays for a run waiting to be linked. Words: `lib/ui/extraRuns.ts`. Check: `restDayRun.markup.test.ts`.
>
> **Amended 2026-12-26 (`PAST-DAY-RUN-UNSEEN-01`, `EXTRA-RUN-PLANNED-DAY-01`): a run on a planned day.** While the planned run is open, today or
> past, one *Not linked yet* card sits under it and *Log this run* opens with that run. A run a session holds is never offered; one from another
> day names it (*Not linked yet · Tuesday 18:42*) and waits until that day's own planned runs are settled. Once every planned run is skipped or
> holds its recording, any other run that day is the *Extra run* card below. Check: `plannedDayRun.markup.test.ts`, `linkedRunMatch.test.ts`.
>
> **Amended 2026-12-27 (`MISSED-SHEET-HAS-RUN-01`): the sheet that opens with the app says what we know.** It never says "missed". A run held from that
> day: *"Monday. You ran."*, the run's card, *Log this run*, a quiet *Not this one*. None held: *"Did you run?"*, *Log this run* first, then the four
> reasons. It waits for the runs, the log and the phone's sync, and does not open after a tap. A reason, which saves at one tap, never appears by itself
> where another button was. Strings: `OPEN_DAY`. Which day and which run: `lib/ui/openDayAsk.ts`. Check: `openDayAsk.markup.test.ts`.
>
> **Amended 2026-12-26 (`PAST-DAY-HERO-TENSE-01`): a past day never answered asks.** The hero is the day, then *"Did you run?"*; *"You ran."* only over
> a run from that day; strength, or the other half of an answered double, *"Did you do it?"*. *I didn't run* sits quiet under *Log this run* and opens
> `MissedSessionSheet`; nothing is saved before a reason. Until the runs and the log are read, no question and no quiet button. *"Hold the zone."*
> goes. Under 360px the day name shortens; the hero does not shrink. Constants: `PAST_HERO`, `DID_NOT_RUN`, `DID_NOT_DO`. Check: `pastDayHero.markup.test.ts`.
>
> Constants: `DAY_CLOSE_LINE`, `DONE_HERO_WORD`, `SKIPPED_HERO` (`lib/ui/doneDay.ts`). Check: `components/dashboard/todayDone.markup.test.ts`.

When today's session is complete, or is a rest day, Today renders a small **calm closing read** above the session card. The brand's anti-cheerleading thesis is most visible here: restraint as reward, no confetti, no streak burn, no celebration.

**Voice lines (locked):**

| State | Eyebrow | Headline | Metric |
|---|---|---|---|
| Done (complete) | `Today's done` | "That's the day. Nothing to prove now." | distance done (km / mi) |
| Rest day | `Rest day` | "Do nothing. It helps." | — |

**Anatomy:**
- `--card` bg, `1px --line`, `--radius-lg`, **3px `--moss` left rail** at `left: 8px` (completion accent, not warn)
- Eyebrow: `10px 700 --moss uppercase, letterSpacing 0.12em`
- Headline: `17px 600 --ink, lineHeight 1.3`
- Metric (done only): `13px 500 --ink-2, tabular-nums` — distance done in the user's preferred units
- Sits above the session card, replacing PreRunBandCard which self-hides when today is done

**Tier:** FREE. The closing read is brand infrastructure — habit-loop reward cue — and can't be paywalled credibly.

**What this does NOT do:**
- No confetti, no streak burn, no celebration (anti-gamification line — Wood)
- No motivation copy ("Great job today!" — forbidden by `CLAUDE.md` voice table)
- No re-showing the prescription post-log — the session card already flips to its done state; this read is the one-line acknowledgement above it

Reference: inline render in `TodayScreen` selectedSession render block.

---

### 17d. TD-READY steady chip (the calm half of fresh/steady/cooked)

Companion to Pattern 17b (TD-READY hero). When the readiness route returns `all_clear` or `no_trigger` with an established baseline, a small chip renders above the session card: **"READINESS · STEADY"** with a tap-to-expand affordance. Expanded body shows the underlying numbers — RHR (today vs baseline), HRV (today vs baseline), Sleep hours.

**Why it exists:** the SLT TD-READY spec called for fresh/steady/cooked. v1 shipped cooked only. Without the steady chip the runner only ever hears from readiness when something is *wrong* — app-as-pessimist. The chip lets Kit confirm the daily check happened without shouting about it. Wood's habit-loop reward cue, made calm enough to survive Sutherland's permission > score rule.

**Anatomy:**
- Tappable button row, full width
- `--card` bg, `1px --line`, `--radius-md`, **3px `--moss` left rail** at `left:8px` (coaching-surface rail)
- Eyebrow: `11px 700 --moss uppercase, letterSpacing 0.12em` — "Readiness · steady"
- Disclosure chevron: `▾` (collapsed) / `▴` (expanded)
- Expanded body: `12px --ink-2`, tabular-nums, one line — "RHR 52 (baseline 50) · HRV 65 (baseline 58) · Sleep 7.2h"

**Eligibility (must satisfy all):**
- Paid tier
- Today's session selected
- Session type ∈ {quality, long, intervals, tempo} (route returns detail only for these)
- No `readiness_signal` pending adjustment (TdReadyHero handles cooked)
- Today not done
- `readinessData.reason === 'all_clear' | 'no_trigger'`
- `readinessData.detail` present (baseline exists)

**Stacking:** sits above PreRunBandCard (if it would render). Both can coexist — different questions, different scales.

**Tier:** PAID. Underlying signal is HK-derived; free users never reach this state.

**Rule-derived — no AIMark** (Pattern 16 provenance).

Reference: `function ReadinessSteadyChip` in `app/dashboard/DashboardClient.tsx`.

---

### 17b. TD-READY hero (readiness-led permission)

When recovery signals (RHR / HRV / sleep) fire on a quality / long / intervals / tempo day, the engine writes a `plan_adjustments` row with `trigger_type = 'readiness_signal'`. Instead of the generic `AdjustmentBanner` Confirm/Revert pattern, that row renders as a **TD-READY permission pill** above today's session card. Permission > score. "Ease the session" gives the runner permission to back off; "Run it anyway →" stays equally visible (never a coercive gate).

**Anatomy:**
- `--card` bg, `1px --line`, `--radius-lg`, **3px `--warn` left rail** at `left: 8px` (coaching-caution rail, never red — INV-DS-005)
- Eyebrow `Readiness · easing today` + reason chips: `RHR up · HRV down · Short sleep`
- **A — the reading** (amended 2026-10-18): `20px 600 --ink`, tabular, against the runner's own normal: *"HRV 38. Your normal is 52."* Absent numbers say nothing (never invented)
- **B — the run line / C — the lift line**: `15px 400 --ink`, one per session that changes (`lib/ui/recoveryCardCopy.ts`; B falls back to the adjustment's `summary`)
- **Two EQUAL buttons**, stacked full-width: primary "Ease the session", secondary override. The override is *"Run it anyway →"* when the run changes, *"Lift as planned"* when only strength does. (Was: a full-width primary beside a small ghost link, which broke "equally visible".)
- **One card, one answer** (STRENGTH-RECOVERY-01): the run's answer covers the lift; a strength-only day (no run row) shows the same card from the route's `strength_only` reading. Answered → the card goes; Ease marks what changed (§ 10e)
- **No AIMark** — rule-derived (CoachingPrinciples §59), not model output (Pattern 16 provenance honesty)

**Stacking against PreRunBandCard (Decision 2026-06-19):**
PreRunBandCard self-hides when a readiness-signal pending adjustment exists. Same hero space, different jobs — readiness wins on a cooked morning because permission > confirmation. PreRunBandCard returns to normal once the user eases or runs anyway.

**Tier:** PAID (the underlying `/api/pre-session-readiness` route is gated; free users never see a pending readiness row).

**Eligibility:** today's session type ∈ `{quality, long, intervals, tempo}`. Easy / recovery / rest never trigger — an easy day doesn't need easing. **Strength (2026-10-18):** any lift except mobility, not done, not yet answered, on a day the route says recovery is off (`warranted`).

Reference: `function TdReadyHero` in `components/dashboard/TodayScreen.tsx` (this line said DashboardClient, a stale path). Engine: `lib/coaching/planAdjustment.ts → buildReadinessAdjustment`. Thresholds: `GENERATION_CONFIG.READINESS`.

---

### 18a. Coach screen composition (CO-ONE)

The Coach screen carries **exactly one Kit voice** — a single authored read at the top, single `CoachByline` + `AIMark`. Everything below is **unvoiced evidence**: rings, stats, trends, ledger.

**The one read — priority assembly (top of Coach):**

| Priority | Signal | Source | Folds in as |
|---|---|---|---|
| 1 | Race window (`daysToRace ∈ [0, 14]`) | `/api/race-readiness` | Leads: "Race in {n} days." + race-readiness content |
| 2 | Phase change (suppressed by race) | `/api/phase-summary` | Leads if no race: "You've crossed into a new phase." + phase content |
| 3 | Zone drift (suppressed by race) | `zoneDriftPattern` | Body sentence: "{count} of your last {total} easy runs crept above Zone 2." |
| 4 | Trend signal | `/api/coaching/trend` with `hrIsTrending` | Body sentence: "Easy is easier than it was — {earlierHr} down to {nowHr} since {earlierMonth}." |
| 5 | Base synthesis | `/api/weekly-report` | Default headline + body + italic cta (action line) |

**Anatomy:**
- `--card` bg, `1px --line`, `--radius-lg`, `3px --moss` left rail at `left: 8px`, padding `18px 20px 18px 22px`
- ONE `<CoachByline color="moss" role="This week" working={isLoading} />` at top
- W{n}/{total} counter right-aligned in eyebrow
- Headline (17px 600), body (13px 400 line-height 1.7), italic action line
- "Generate / Refresh report" button + `ShareWeekButton` attached
- Loading: 3 shimmer lines at 85% / 100% / 70%, `rgba(107,142,107,0.12)`

**Empty state — X-FIRSTRUN state-aware (no analysed runs):**
- Dimmed Kit identity (avatar + name + eyebrow, opacity ~0.45)
- **NO AIMark** — empty-state line is hand-authored, not model output (Pattern 16 provenance honesty)
- The body line + CTA branch on which signal is actually missing — the empty state teaches the ONE next action instead of a generic "log a run":

| State | Detected when | Headline | Body | CTA button |
|---|---|---|---|---|
| **no-source** | no Strava token AND no Apple Health connection | "Nothing to coach from yet." | "Connect Apple Health or Strava so I can see your runs. I keep quiet until I have something honest to say." | "Connect a source →" → Profile |
| **no-runs** | source connected but `runs.length === 0` | "Waiting on your first run." | "Go log a session — even an easy one. Once I see a run with heart rate, I can say something useful." | none (action is real-world) |
| **no-hr** | runs exist but RHR or MaxHR missing | "One more thing." | "Set your resting and max heart rate. Without those, the zone targets are guesses." | "Set heart rate →" → Benchmark |
| **last-week** | weekly report exists for previous week | "Last week's report is below." | "This week’s read appears here on its own." | none (`COACH-READ-BUTTON-01`: the read writes and updates itself) |

**There is no "Generate report" or "Refresh" button** (`COACH-READ-BUTTON-01`, founder Option A, 2026-10-30): the read writes itself when the week has none and updates itself once a run lands after it (`coachReadAction`, at most once a day). The CTA slot holds only the pre-data next step — no generating from no data. Auto-resolves as data lands (the read re-evaluates on every render against the current user state).

**Evidence below — unvoiced, fixed order:**
1. ZoneRings (Pattern 22) — unchanged
2. Stats 2×2 (Pattern 19) — Zone discipline · Load ratio · Sessions · Weeks left, with info sheets preserved
3. LedgerCard (Pattern 11) — Weeks within the lines, unchanged
4. TrendCards (Pattern 29, `glossless`) — numbers only, AI gloss + byline stripped on Coach

**Dismissal:** v1 has no dismissal surface (one Kit read, repetition is signal). The "Manage what Kit watches" sheet is a Phase 2 backlog item gated on real user mute requests. `zone_drift_dismissed_at` / `benchmark_recal_dismissed_at` columns remain in schema, currently unread.

**Replaces:** Kit identity card + first-open coach intro + standalone weekly report card + Pattern 18 SpecialCoachCard (Race Readiness, Phase Summary) + standalone zone-drift card. All those surfaces' Kit bylines collapsed into the one read.

---

### 34. SpecialCoachCard

> **SUPERSEDED by CO-ONE (2026-06-19).** Phase Summary and Race Readiness content is no longer rendered as standalone cards on Coach. Both fold into the **one consolidated Kit read** at the top of CoachScreen — race-readiness content leads the read when in race window, phase-summary content leads when a phase just changed. The generation flow, idempotent storage, and API routes are unchanged; only the rendering surface is consolidated. The variant table below documents the legacy two-card layout for historical reference.

Timed AI coaching moments that appear on the Coach screen in specific windows. Two variants share the same anatomy but carry different visual language to distinguish them from the persistent weekly report card.

**Variants:**

| Variant | Trigger | Surface | Left accent | Eyebrow colour |
|---|---|---|---|---|
| Phase Summary (R28) | First week of a new plan phase | `--bg-soft` | `3px var(--moss)` | `--moss` |
| Race Readiness (R29) | `daysToRace ∈ [0, 14]` | `--card` | `3px var(--s-race)` | `--s-race` |

**Mutual exclusion:** R29 always suppresses R28. Both can never appear simultaneously.

**Anatomy (both variants):**
```
[3px left accent border]
  [<CoachByline role="Phase complete" /> or <CoachByline role="Race readiness" /> · counter right-aligned (days to go on Race Readiness only)]
  ─────────────────────────────────────
  [2–3 sentence AI coaching text · 15px 400 --ink · 1.65 line-height]
```

**Loading state:** Skeleton shimmer — three lines at 85% / 100% / 70% width, background `rgba(accent, 0.12)`. `<CoachByline working />` pulses the avatar's sparkle in the eyebrow row.

**Positioning on Coach screen:** Inserted directly above the weekly report amber card, below the 2×2 stats grid. No vertical gap beyond the parent `gap: 12px`.

**Generation flow:**
1. CoachScreen mounts → `useEffect` fires once
2. If condition is met and no cached content passed from DashboardClient → calls `/api/race-readiness` or `/api/phase-summary`
3. API routes are idempotent (PK on `user_id + race_date` / `user_id + phase_ended + transition_week_n`)
4. Content stored in `race_readiness_notes` / `phase_summaries` tables
5. Subsequent screen opens return cached content instantly (no AI call)

**Gating:** PAID / TRIAL (activity_intelligence gate). Free users: card is not shown and no API call is made (CoachTeaser component shown instead).

**CoachByline on these cards:**
- Both variants use `<CoachByline color="moss" role="…" />` — byline always stays moss on `--card` / `--bg-soft` surfaces (Pattern 16b)
- The *card-level left accent* (not the byline) carries the variant theme: `--moss` for Phase Summary, `--s-race` for Race Readiness
- The byline's `role` prop names the topic (`"Phase complete"` / `"Race readiness"`) — replaces the older eyebrow label

**Rules:**
- Never show both variants simultaneously
- Neither variant shows a "locked" shell for free users — timed moments with no user-accessible retry
- `CoachByline` is always present (provenance honesty — model output)
- No refresh button — the note is generated once per phase transition / race date and cached

---

### 19. Stats 2×2 Grid

Four metric cells in a 2-column grid. Used on the Coach screen for Zone discipline, Load ratio, Sessions, and Weeks left.

```
┌─────────────────┬─────────────────┐
│  ZONE DISC. ⓘ  │  LOAD RATIO ⓘ  │
│  84%            │  1.12x          │
│  Good week      │  Steady build   │
├─────────────────┼─────────────────┤
│  SESSIONS       │  WEEKS LEFT     │
│  3/5            │  8              │
│  On track       │  Build phase    │
└─────────────────┴─────────────────┘
```

**Structure:**
- Grid: `display: grid`, `gridTemplateColumns: '1fr 1fr'`, `gap: 8px`
- Each cell: `--card` background, `1px solid --line` border, `var(--radius-lg)`, `16px` padding
- Eyebrow: `10px 700 --mute uppercase 0.08em tracking`
- Interactive cells (have a drill-down sheet): rendered as `<button>`, eyebrow includes `ⓘ` marker at `11px` in `--moss`
- Static cells: rendered as `<div>`, no `ⓘ` marker
- Value: `28px 800 tabular-nums --ink` — distinct from Pattern 4 (Stat Row 24px) because the 2×2 grid has square cells not horizontal strips
- Sub-label: `11px 500`, colour reflects verdict: `--moss` (good), `--ink-2` (neutral), `--warn` (caution)

**Interactive cells tap to a slide-up sheet** with:
- Drag indicator: `36×4px` pill, `--line`, `margin: 6px auto 18px`
- Sheet header: eyebrow + 24px/600 title + current value in verdict colour
- Body: 3 paragraphs explaining the metric, `15px 400 --ink-2`, `1.55` line-height
- Sticky footer: full-width close button, `--bg-soft` background, `--ink` text

**Keyframes:** `zonna-fade-in` (backdrop) and `zonna-slide-up` (panel) remain defined once in `globals.css` for any ad-hoc reveal (e.g. RaceResultSheet's advanced-fields section). The sheet primitive itself now animates with CSS transitions so it can play an EXIT as well as an enter (see below).

> ### Slide-up Sheet — the presentation contract (SHEET-PRESENT-01, shipped 2026-09-13)
>
> #### ✅ `SHEET-ORIGIN-01` — S1 Amendment 1, the sheet comes out of the pill (Design Board 2026-10-24) · LIVE
>
> **This is what the app does since 2026-10-24**: the founder looked at `/sheet-preview` on his phone and approved it.
> `SHEET_FROM_PILL = true` in `Sheet.tsx`; setting it false is the one-line rollback to the contract above, which
> remains the fallback when no nav is mounted. The founder's decision of 2026-10-02 (option b) answered the block below.
>
> | | |
> |---|---|
> | **The foot** | While a sheet is open the pill is its **foot**: tabs fade to **nothing** (`.nav-bar--sheet-foot`, not grey), and the real nav is `inert` + `aria-hidden`, so the dialog stays modal (S1's principle, kept) |
> | **Drawn, not raised** | 🔴 The foot is an empty pill the `Sheet` draws **in its own layer** over the real nav's measured box. Raising the nav's z-index was built first and measured dimmed: the nav's ancestor is `position: fixed`, a stacking context, so its z only counted inside it |
> | **Rest** | Panel at the pill's width and x; its bottom `PILL_OVERLAP_PX` (26) below the pill's top, squared and unbordered there |
> | **Motion** | A clip whose bottom edge is the pill's mouth; the panel **slides** (`translateY`), never scales; enter `cubic-bezier(0.65, 0, 0.35, 1.55)` 420ms, exit without overshoot |
> | **Fallback** | No measured nav (onboarding, redeem, first frame) → the S1 bottom sheet. The nav registers from its **ref callback** (`registerNavNode`), not an effect: an effect missed a nav that mounted after the dashboard and kept a detached one after a remount |
>
> Checks: `components/shared/sheetFromPill.test.ts`. Sitting: `docs/decisions/design-2026-10-24-sheet-origin-s1-amendment.md`.
>
> #### 🔴 SHEET-ORIGIN-01 — REVERTED, NOT CURRENT BEHAVIOUR (2026-09-26)
>
> ⚠️ **EVERYTHING IN THIS SUB-SECTION IS DESCRIBED FOR THE NEXT ATTEMPT. IT IS NOT WHAT THE APP
> DOES.** Sheets today are **full width, slide up from the bottom, and cover the nav** — exactly as
> the contract above describes. Reverted at `aa0dbb9d` after the founder saw it: *“No that looks
> bad.”*
>
> 🔴 **WHY IT FAILED, AND S1 HAD ALREADY SAID SO.** Resting the sheet ON the pill means it no
> longer COVERS the nav — so a **dimmed, visible nav pill sat below a floating panel**, which is the
> arrangement S1 killed as *“VISIBLE, DIMMED, AND LYING”*. The conflict was flagged and then **the
> half that creates the problem shipped without the half that resolves it.**
>
> 🔜 **The blocking decision, unchanged:** for a sheet to come out of the pill, the pill must be
> **above the scrim** — and then it is a nav that does not navigate. Either the tabs stay live, or
> **the pill visibly stops being tabs for the duration**. Nothing should be built here until that is
> answered.
>
> #### What was built, for whoever picks it up
>
> Founder, over six rounds: *"pop-ups should come out of the nav pill, be the width of the pill, and
> go back into it, with a wobble."* Two corrections came out of the preview and **both are
> load-bearing**:
>
> | | |
> |---|---|
> | **Width** | `calc(100% - 32px)`, max **448** — the pill's. 📐 At pill width the entry transform's **horizontal scale is exactly 1**, so the panel stops squashing its own text and needs no counter-fade. **Full-width is why rounds 1–3 read as "a squashed panel un-squashing."** |
> | **Foot** | `margin-bottom: -26px` — tucked **behind** the pill, squared, no bottom border, so no seam draws through what should be one object |
> | **Origin** | the **last control the runner pressed** (`lib/ui/lastPressed.ts`), falling back to the pill's top edge. ⚠️ **The runner never taps the pill** — growing from it attributes the sheet to a control they did not touch |
> | **Curve** | `cubic-bezier(0.65, 0, 0.35, 1.55)` at **420ms** |
>
> 🔴 **THE CURVE IS THE ROUND-6 LESSON AND IT GENERALISES.** The first spring reached **90% in 16%
> of its duration** — at 360ms the journey was over in **57ms** and the rest was oscillation in
> place. The founder reported *"it still comes from the bottom"* about a sheet that **provably grew
> from his own tap**: the origin was real and **imperceptible**, which is the same thing as absent.
>
> > **On an origin-anchored transition, the number to optimise is TIME SPENT TRAVELLING, not time to
> > arrival.** This curve is 90% at **56%** of duration — 235ms of journey, 185ms of settle.
>
> ⚠️ **Reduced motion still skips all of it**, and the release carries a timeout fallback because
> `rAF` does not fire while the document is hidden.
>
> 🔜 **NOT SHIPPED, AND IT IS THE FOUNDER'S CALL:** for the sheet to look *fused* with the pill, the
> pill must be lifted **above the scrim** — and **S1 covered the nav precisely because a visible
> dimmed nav was "VISIBLE, DIMMED, AND LYING."** Either the tabs work while a sheet is open, or the
> pill visibly stops being tabs. Until then the foot tucks behind a pill that stays under the scrim.

>
> **Every secondary surface arrives through one primitive: `components/shared/Sheet.tsx`. Never hand-roll a bottom sheet again.** Before this, seven copies each invented their own `zIndex`; five sat **below** the bottom nav (`zIndex: 3000`) — `ZoneInfoSheet`, both Coach stat sheets, `TrendCard`'s explainer, `MissedSessionSheet`, `ManualRunModal` (and, uncounted at filing, `GeneratePlanScreen`'s Foundation modal). Each was `position: fixed; inset: 0; alignItems: flex-end`, so the panel bottom and its own sticky close bar landed exactly where the nav paints. The sheet opened; the runner could not see the part that mattered. Founder-reported on device.
>
> **What the primitive owns, so no caller re-invents it:**
> - **Portal to `document.body`** — the sheet escapes the app's scrolling content container entirely. The shell locks `<body>` and scrolls an inner div, and WKWebView mispositions `position: fixed` descendants of a scrolling container; rendered at the body, the sheet is truly viewport-anchored.
> - **One z-index, above the nav by construction** — `Z_LAYERS.sheet` from `lib/ui/zLayers.ts` (the single owner of stacking: `guide > sheet > nav > content`, asserted by `zLayers.test.ts`). No component hardcodes a sheet z-index.
> - **Covers the nav** — the panel's bottom edge is the viewport's. 🔴 **REVERSED 2026-09-22 (S1, Design Board), explicitly and by name.** This read *"rests on the nav's top edge"*, encoding the founder's own earlier rule, *"come up from the nav bar but not overlay it"*.
>
>   ⚠️ **The reversal is NOT about room.** Measured: covering the nav buys **0px on an iPhone SE and 5px — 0.6% — on a 13/15.** When a change buys nothing measurable, the argument was never about the measurement.
>
>   **What was actually wrong:** the backdrop is `position: fixed; inset: 0` at `Z_LAYERS.sheet` (4000) against the nav's 3000, filled with `--scrim` at 40% ink and carrying `onClick={close}`. So the nav was **visible, dimmed, and lying** — it offered four destinations and delivered one behaviour, and tapping *Plan* dismissed the sheet instead of navigating. The fattest, most reachable strip on the phone, the thumb's home, wired to the wrong verb, on all six sheet instances. **A modal dialog covers the application**; the one exit is the panel's own bottom bar, which the standing rule already puts there.
>
>   ⚠️ **Wroblewski, recorded so it does not return:** the alternative — leaving the nav LIVE and un-scrimmed — is worse. The panel carries `role="dialog"`, `aria-modal="true"` and a focus trap, and a live nav outside an `aria-modal` dialog is a contradiction a screen reader cannot resolve, with two competing exit gestures inside 80px.
>
>   The measured nav height is **still published and still consumed** — by `maxHeight`, so a tall sheet cannot grow into the home-indicator strip — and the panel now carries `paddingBottom: env(safe-area-inset-bottom)` itself, because the nav used to absorb that for it. Same doctrine as A4: **the inset is a reserved strip, added, never spent as content padding.**
> - **⛔ A sheet covers the nav; it does NOT become a screen.** `maxHeightVh = 88` is **load-bearing, not a default** (Silvanto, binding). A sheet whose content cannot fit at 88vh is evidence the content belongs on a screen — and this product has retired two screens for less.
> - **Enter + exit animation, backdrop + Escape dismissal, body-scroll lock, focus capture/trap/restore, and the drag pill.**
>
> **How to use it:**
> ```tsx
> {open && (
>   <Sheet onClose={() => setOpen(false)} ariaLabel="…">
>     {(close) => (
>       <>
>         {/* header + body — own your horizontal padding (e.g. '0 20px') */}
>         <div style={{ position: 'sticky', bottom: 0, /* … */ }}>
>           <button onClick={close}>Close</button>   {/* animates out, then onClose */}
>         </div>
>       </>
>     )}
>   </Sheet>
> )}
> ```
> `onClose` = "fully closed, unmount me" (the primitive calls it *after* the exit animation). The `close` passed to children triggers that animated dismissal from any affordance (bottom Close, a ✕, "Decide later"). The primitive draws the drag pill; do not add your own. Reintroducing a below-nav sheet overlay fails `components/shared/sheetPresentation.test.ts`. ⚠️ **That test asserted the OLD rule and could not enforce it**: it read `expect(src).toContain('paddingBottom')`, which `paddingBottom: 0` satisfies exactly as well as `paddingBottom: navH`. The rule had a green tick with nothing behind it, and it was found while reversing the rule it guarded.
>
> **Exception:** `ScreenGuide` (first-load coach-mark) is deliberately NOT a `Sheet` — it teaches nav position by drawing a mirrored nav of its own — but it takes its layer from `Z_LAYERS.guide`, so it too stacks correctly.

**Rule:** Only Zone discipline and Load ratio are interactive. Sessions and Weeks left are static — same card style, no button, no ⓘ.

---

### 20. Action List Card

A grouped list of tappable rows inside a single card. Used in MeScreen for plan actions, display prefs, race prep, training intelligence, and the Careful Now section.

```
┌─────────────────────────────────────────┐
│  Row label                          [›] │  ← 13px 500 --ink
│  Supporting detail                      │  ← 12px 400 --mute
├─────────────────────────────────────────┤
│  Row label                          [›] │
│  Supporting detail                      │
└─────────────────────────────────────────┘
```

**Structure:**
- Container: `--card` background, `var(--radius-lg)` radius, `1px solid --line` border, `overflow: hidden`
- Row padding: `14px 16px`
- Row divider: `1px solid --line` — never `0.5px`
- Primary label: `13px 500 --ink`, `var(--font-ui)`
- Supporting detail: `12px 400 --mute`, `var(--font-ui)`
- Chevron: `--mute` colour, `marginLeft: 12px`, right-aligned

🟢 **NOW A COMPONENT — `components/shared/ActionRow.tsx` (ACTION-ROW-01, 2026-09-23).**

🔴 **THIS PATTERN WAS ALREADY DOCUMENTED, IN THIS SECTION, INCLUDING THE CHEVRON — AND THE PLAN
SCREEN SHIPPED WITHOUT ONE.** The founder: *"that is an action tile. It's not clear you can click
on it. We have them under Me profile so we should have a standard pattern for these."* He was
right, and the pattern he was pointing at is this one.

**The cause was structural, not an oversight: the chevron existed only as a local `const` inside
the Me screen's component.** Seven rows there used it; the Plan screen could not reach it, so its
tile was re-implemented from the same prose you are reading and lost the part that makes it legible
as a control.

🥇 **A DOCUMENTED PATTERN WITH NO COMPONENT IS A PATTERN THAT GETS RE-IMPLEMENTED FROM MEMORY.**
The prose said *"chevron, `marginLeft: 12px`, right-aligned"* and was correct the whole time. Prose
cannot be imported.

- `ActionRow` renders ONE row: title, optional subtitle, always the chevron, real `<button>`,
  `min-height: 44px`.
- **The CONTAINER stays with the caller.** Me stacks several rows in one card (`divider`); Plan has
  a single standalone card. Both are this pattern — a one-row Action List Card.
- Gated by `components/shared/actionRow.markup.test.ts`, falsified by removing the chevron.

**Toggle variant** (for boolean settings like Auto-adjust):
- Row has no chevron — replaced by a **`<Switch>`** (`components/ui/Switch.tsx`)
- The **row stays with the caller**, exactly as it does for `ActionRow`. `ActionRow` cannot
  host a switch: its whole row is a `<button>`, and a button cannot nest a button.

> 🔴 **THESE FOUR BULLETS USED TO BE THE WHOLE SPEC, AND NOTHING IMPLEMENTED THEM**
> (SWITCH-PRIMITIVE-01, Design Board 2026-09-25). They described a control — 44×26 pill,
> `--moss` on / `--line` off, 20px white thumb at a 3px inset — while § Input Primitives
> one thousand lines below said *"Never build a one-off input, toggle, chip, or time entry
> inline."* **The document told you not to build it inline and gave you no other way to
> build it**, so three call sites transcribed it by hand and a fourth (dead) copy drifted
> onto `--teal-bg`/`--border-col` with a coloured thumb. Collins: *"the document
> contradicted itself and we called it drift."*
>
> **The rule that came out of it, and it binds this whole file: a section that names a
> control must name the component that implements it, or it is a sketch.**
>
> 🔴 What forced it: `BUTTON-ARCH-01` put two of these on `<Button>`, where
> `.btn--regular`'s `min-height: 44px` **beats an inline `height: 26px`** — different
> properties, so the inline style never competes. Measured 26px vs **47px**. The founder
> saw it as *"run notification toggles look mis shaped"*. Silvanto named it a regression
> against this section and declined to veto, because the component is the remedy.

### The interstitial ask — an APPLICATION of Screen title, not a fourth level (INTERSTITIAL-TITLE-ROLE-01, Design Board 2026-10-02)

A **full-screen centred ask** — connect your runs, allow notifications — is a ceremony, not a
pushed screen. It has a `Wordmark` above it, **no back arrow and no title row**, and the runner is
being asked a favour rather than shown a destination.

**The shape: 24px, weight 600, centred, under a Wordmark.** That is the **Screen title size band
with a lighter weight**, and it is deliberately *not* a fourth heading level.

| | |
|---|---|
| Hero display | 56px / 800 |
| **Screen title** | **26px / 800** |
| ↳ *applied as the interstitial ask* | **24px / 600**, centred, no chrome |
| Screen title, compact | 20px / 800 |

🎪 **WHY NOT A FOURTH ROLE.** Collins' binding condition from `BACK-HEADER-OWNER-01` one day
earlier: *"hero / screen title / compact is three. That is a system."* Same cap logic as
`MICRO-LABEL-DRIFT-01`'s three micro-labels — *"Three named levels is a system. Forty-one is a
habit."* An application of a role is not a new role.

✋ **WHY WEIGHT 600 STAYS AND WAS NOT NORMALISED TO 800.** Silvanto declined to veto and named the
condition under which he would have: **normalising this to 800 is a tonal regression with no
legibility gain.** 600 at 24px on a centred screen with a wordmark above it is a softer voice for a
request; 800 would shout at someone we are asking a favour of. ⚠️ **This is a decision, not an
accident** — unlike `SectionLabel`, which set no weight at all and inherited 400, which Silvanto
ruled *"an accident, not a decision"*. The precedent that governs it is this file's own:
**consistency stops where the role changes.**

🔴 **THE FILING SAID THREE ASKS SHARED AN UNDOCUMENTED SHAPE. MEASURED, IT WAS TWO AND A CORPSE.**
The two live asks agree **exactly** with each other at 24/600; only the **retired welcome screen**
differed, at 22/500. **That is not three-way drift — it is one consistent role plus dead code**, and
those get opposite treatments. The welcome screen was **41 unreachable lines** (`showWelcome` was
`useState(false)` and its only `setShowWelcome(true)` had been commented out since the v2 brand
migration) and was deleted. ⚠️ **The filing also noted the asks use `--font-brand` where headings
use `--font-ui` — both resolve to Inter (CLAUDE.md), so that difference has no rendered effect.**

⚠️ **NOT MECHANICALLY CHECKED, and the reason is stated rather than hidden.** The two asks are
declared by name in `appScreenTitle.test.ts`'s `NOT_TITLES` with this ruling as their reason, so the
title gate is honest about not governing them — but **nothing asserts they stay at 24/600**. A
derived check would need to bound "a centred full-screen ask", which is a layout property this
codebase cannot currently express statically. The stale-declaration arm does hold one thing shut: if
either ask is deleted, its declaration fails as a lie.

### The button size scale — it already exists, and it is the two size classes (BUTTON-SIZE-SCALE-01, Design Board 2026-10-02)

🎪 Collins asked whether a button size scale *should exist at all*. **It does. Measured, not designed:**

| | |
|---|---|
| `.btn--compact` | `12px` padding + `12px` text = 38 → **floored to 44** |
| `.btn--regular` | `15px` padding + `14px` text = **47**, above its floor, so content decides |

📐 **Of 155 controls, 99 override nothing and land on exactly those two heights — 44 and 47.
132 of 155 sit on the two steps.** The bimodality is not sediment and not taste: **it is one
floor and two paddings.**

🔴 **THE "13 DISTINCT HEIGHTS" THAT FILED THIS ITEM IS NOW 8, ALL ≥ 44.** The split that
produced it — Collins: *"thirteen distinct heights is not a design, it's sediment"*;
Wroblewski: *"one of those thirteen was 29px and deliberate, and you cannot tell which from a
histogram"* — **was settled by the floor without either seat winning.** The sub-floor cases
are gone and the remainder is explained.

⚠️ **NO NEW REGISTER, AND THAT IS THE RULING'S MAIN CONTENT.** All **23** off-step controls
carry an inline override, and `buttonInlineOverride.test.ts` **already** registers those by
file and only lets them fall. Building a second register over the same objects is the
two-registers-one-population failure this repo keeps paying for. The arm in
`buttonGeometry.test.ts` asserts the **relationship** — every off-step height is explained by
an override — and defers the debt to its existing owner.

⚠️ **Honest limit:** for the two controls at 52px the recorded override is `radius`, which
cannot itself change a height, so the harness is under-recording their overrides rather than
those two being unexplained.

---

### Danger as TEXT — `--danger-strong`, and why the base token is not it (DANGER-TEXT-CONTRAST-01, Design Board 2026-10-02)

**`--danger` #B84545 may not be text on `--bg-soft`.** It measures **4.65 on `--bg`, 5.28 on
`--card`, 4.36 on `--bg-soft`** — it fails AA **only on the ground it actually sits on**, which
is why it survived every other check. Use **`--danger-strong` #A33D3D** (5.27 / 5.61 / 6.38).

🔴 **THE ITEM SAID "ONE BUTTON". THERE WERE THREE SITES, AND TWO WERE ERROR MESSAGES.** The
finding came from `BUTTON-MIGRATION-02`'s contrast arm, which scans **buttons** — so two `<div>`
error banners were never in its population. ✋ Silvanto and 🎓 Sierra both inverted the priority:
**an error message is the worst text in the product to render below AA**, because it is already
the moment the product is failing the person.

**The value was derived, not picked.** `--moss-strong` and `--warn-strong` are each −10…−12
lightness from their base **and both land at 5.48 on `--card`**, so the family is defined by
*achieved contrast*, not by an HSL step. Red carries 0.2126 of the luminance weight against
green's 0.7152, so the same drop overshoots: −11 would have given 6.40 on `--bg-soft`, darker
than any peer. `--danger-strong` **holds hue and saturation exactly** (h0, s45.5) and moves
lightness 49.6 → 44, so it reads as the same red rather than a second one.

⚠️ **`--danger` was never in `a11yContrast.test.ts`'s `TEXT_TOKENS`**, so the token layer had
never claimed it was safe for text. The gap was real and simply never asserted.

Guarded by `lib/a11yContrast.test.ts` — the scanner **bounds the style object** rather than
using a proximity window, because a 400-character window produced seven confident wrong
findings earlier the same day.

---

### The destructive variant goes to the ACT, never to the door (DESTRUCTIVE-WIRING-01, Design Board 2026-10-02)

**A row that opens a destructive screen is a DOOR and takes `ghost`. The confirm inside it is
the ACT and takes `destructive`.**

🔴 **The board ruled the opposite and building it showed why that was wrong.** The ruling was
*"delete-account's raw button → destructive"*; that control is a row in an Action List Card
paired with `Sign out`, and `.btn--destructive` is `--card` + a `--danger` border — a
**standalone-button** treatment. Dropping it into a row would have put a bordered box inside a
bordered card and broken the pair.

🔴 **AND THE ACT WAS PAINTED WITH A SESSION COLOUR.** The delete confirm was a raw `<button>`
with 13 inline styles filled with `var(--session-intervals)` → `--s-inter` → **#B84545**, the
**intervals session colour**, which merely happens to share a hex with `--danger`. **It looked
correct by coincidence: re-colour intervals and account deletion changes with it.** Two meanings
sharing one value — pixels right, semantics wrong.

⚠️ It also violated § `BUTTON-SYSTEM-01` in writing — destructive is *"never a filled red
rectangle at rest"* — so correcting it is a **defect fix restoring a documented pattern**.
Verified by computed CSS: `rgb(255,255,255)` ground, `1px solid rgb(184,69,69)`, matching text.

**The gate is general, not about `destructive`:** a declared `.btn--*` variant with **zero call
sites** fails. Naming one variant would leave the next unguarded.

---

### A field hint is body text, not a fourth micro-label (MICRO-LABEL-FIELDHINT-01, Design Board 2026-10-02)

**`optional`, lowercase, beside an input, is not a caption above a section.** It takes the
documented **Muted / hint** values — `--font-ui` 400 12px `--mute` — through `FIELD_HINT`.
**The micro-label set stays closed at three** (🎪 Collins: *"Three named levels is a system.
Forty-one is a habit."*).

🔴 **MEASURED: three instances, not the two filed, and the same word rendered THREE WAYS** —
lowercase 10px/400 twice, and **UPPERCASE 10px/700** once, because `ManualRunModal` spread
`MICRO_LABELS.eyebrow` and overrode only `letterSpacing`, leaving `textTransform: 'uppercase'`
and `fontWeight: 700` alive. **A role borrowed and partly overridden is worse than one copied:**
it reads as governed, and the register cannot see it because the values it checks are canonical.

⚠️ `FIELD_HINT` lives beside `MICRO_LABELS` and **deliberately not inside it** — putting it there
would reopen a set the board closed and make the count four, which is exactly what was declined.

---

### The 44px tap floor — what it is FOR (TAP-TARGET-DECISIONS-01, Design Board 2026-10-02)

**44px is the floor for a CTA, or for any control that is ITSELF the target. Where the ROW is the
target, or the element is a display row rather than a control, the floor does not apply — and the
reason is recorded in the register rather than decided again.**

🔴 **THIS WAS ALREADY TRUE AND LIVED IN A NOTE, WHICH IS WHY IT GOT DECIDED ELEVEN TIMES.**
`NAV-SLIM-01` wrote *"44px is a CTA's tap floor; a nav tab is not a call to action"* into a quoted
aside under the nav spec. The register of sub-floor controls sat in a test file. **The rule's SCOPE
and the register of its exceptions were in different documents and never met** — the
`--surface-moss-wash` shape, at the geometry layer. ⚠️ **And that aside cited `ui-patterns.md:262`,
which is now a horizontal rule.** A line number is not a reference; it rots silently. Cite the
section.

**The question "is the floor really 44, or is it 40?" is rejected on measurement.** Across all 18
sub-floor controls the heights are `{18, 24, 27, 29, 30×3, 32×2, 36, 37×2, 38, 39, 41×2, 43×2}` —
**nothing sits at 40.** A 40px floor would clear 4 of 18 and invent a number to accommodate the two
43s. And 43 is not "44 minus one": this file already records that the content box **"only wants
43.4px"**, so 43 is what padding plus line-height produces when no floor is applied.

**The two 43s got opposite answers, and that pair IS the rule:**

| Control | What it is | Ruling |
|---|---|---|
| `app/page.tsx` App Store CTA | the most important tap on the marketing site | 🔴 **genuine miss → fixed.** It hand-rolled seven properties `.btn` already owns, so it never inherited `.btn--regular`'s `min-height: 44px`. Now `className="btn btn--regular"` — 47px, from global CSS |
| `TrainingZonesScreen` zone row | a display **grid row**, `alignItems: baseline` | ✅ **out of scope → left, recorded.** Not a control, so not a CTA. Nothing is aimed at it |

⚠️ **`/charity-runners` had used `className="btn btn--primary btn--compact"` all along while
`app/page.tsx` used ZERO btn classes.** The floor was never missing from the system; it was missing
from one page that re-typed the primitive. **A hand-rolled CTA is how a floor goes absent without
anyone removing it.**

🔻 **NO `.btn--invert` VARIANT EXISTS**, so the homepage CTA keeps two inline token overrides
(`--on-ground` on `--ground`) for its light-on-dark band. Filed as `SITE-BTN-INVERT-01` rather than
invented mid-build — the same framing as the charity page's `lineHeight` note: the one property
`.btn` cannot own.

⚠️ **The other 12 sub-floor controls remain registered and unruled** (Design Board, 2026-10-01,
INSUFFICIENT EVIDENCE: growing fourteen controls on live screens with nothing run on a device is
the impression-not-measurement trap). **The 18px `SessionPopupInner` control is the one Wroblewski
named as the one he would act on, and it was explicitly out of this sitting's scope.**

Guarded by `components/ui/buttonGeometry.test.ts` — exact equality both ways, so a new sub-floor
control fails and a fixed one fails until it comes off the list. Falsified by reverting the CTA to
its hand-rolled styles, which reintroduces `app/page.tsx = 43px`.

### 20a. Switch

The boolean on/off control. `components/ui/Switch.tsx` is the **single owner**; every
value lives in `.switch` in `globals.css` and none in a component.

| | |
|---|---|
| Box | `44×26px`, `13px` radius. ⚠️ **No `min-height`, ever** — that is the original defect |
| On / off | `--moss` / `--line` |
| Thumb | `20×20px` white circle, `3px` inset, `left` on `--motion-ui` |
| Tap target | **`::after`, 44px, invisible** — same mechanism as `.btn--inline-target`. A filled control cannot grow its target with padding, because padding paints |
| State | `role="switch"` + `aria-checked`. **`checked` is a REQUIRED prop** |

**`checked` is required because the state is announced.** None of the three live switches
carried either attribute: a VoiceOver user heard *"Toggle run notifications, button"* and
could not tell whether notifications were on — on the control deciding whether the product
may speak to them at all. Same move as `IconButton.ariaLabel`: the compiler stops the next
one, not a reviewer.

**The caller passes the effective state; `Switch` never derives one.** `DailyPushToggleRow`
is gated on push being enabled and renders OFF when it is not, even if the stored preference
says on — deliberately, so nobody is promised a push that cannot arrive. A primitive that
computed `checked && !disabled` would look identical and quietly own a product decision.

**Two disabled grammars, kept apart.** The **control** dims for its own blocked state
(permission denied, request in flight). The **container** dims when the whole row does not
apply yet. Same seam `ActionRow` already draws.

Gated by `components/ui/switch.markup.test.ts` — five arms, each falsified by a mutation
verified to have landed.

**Segmented selector variant** (for km/mi, distance/duration):
- Small pill buttons, `10px` radius, `5px 12px` padding
- Active: `1px solid --moss`, `--moss-soft` background, `--moss` text
- Inactive: `1px solid --line`, transparent background, `--mute` text

**Warning card variant** (e.g. HR not configured):
- `--warn-bg` background, `1px solid --line` border, `10px` radius
- Dot: `6px` circle, `--warn` fill
- Text: `12px 400 --coach-ink` — warm dark brown on amber, never `--warn` colour on `--warn-bg`

**Rules:**
- Always `var(--card)` not `var(--card-bg)` — banned alias
- Always `1px` borders not `0.5px`
- Always `var(--radius-lg)` not hardcoded `12px`
- Nested toggle or selector buttons may use `10px` radius (pill shape) — distinct from card container

---

### 21. ZoneBar

The canonical visual for "which zone is this session in." 5 segments in a row, one filled in zone colour. Highest information-per-pixel of any chart on the session surfaces — at a glance, the user sees both the zone they're in AND its position in the 5-zone arc. Anchors the "Hold the zone" brand promise visually.

```
[─][▓▓▓][─][─][─]        ← Today session card (compact, no labels)
 1   2   3   4   5

[─][▓▓▓][─][─][─]        ← Session Detail prescription card (labelled)
 1   2   3   4   5       ← active label in zone colour, others --mute
```

**Structure:**
- Container: optional outer wrapper styled by caller
- Bar row: `display: flex`, `gap: 3px`
- Segments: `flex: 1` each, `borderRadius: 2px`
- Active segment: filled with zone colour
- Inactive segments: `var(--bg-soft)`
- Optional labels row: `flex: 1` cells, `9px 600`, `0.06em letter-spacing`, centred, active label in zone colour

**Variants:**

| Surface | Height | Labels | Notes |
|---|---|---|---|
| Today session card | `4px` | off | Unmigrated types only since § 17e: a run still to do draws its own zone scale |
| Session Detail prescription | `5px` | on | Prescription is the focal point; labels earn their space |
| Post-plan zone intro | covered by 5-zone list (Pattern 21 not used) | — | Intro uses the full zone-row pattern with HR ranges |

**Zone → colour mapping** (ui-patterns.md § HR Zone → Session Colour Coherence):

| Zone | Token | Session types |
|---|---|---|
| 1 | `--s-recov` | recovery |
| 2 | `--s-easy` | easy, run, long |
| 3 | `--s-quality` | quality, tempo |
| 4 | `--s-race` | race |
| 5 | `--s-inter` (`#D4705A`, a coral, never `--danger`; 6t-f) | intervals and VO2 work (by catalogue row) |

**Helpers** (from `components/shared/ZoneBar.tsx`):
- `zoneNumberForType(type): Zone | null` — maps session.type → 1–5. Returns null for rest / strength / cross-train. Distinct from `zoneForSessionType` in `lib/coaching/zoneRules.ts` which returns a `ZoneBand` object grouping 4+5 — the visual bar wants 5 distinct segments.
- `zoneShortName(zone): string` — short label for prescription card ("aerobic", "tempo", "threshold", "VO₂ max").

**Props:**
```tsx
activeZone?: 1 | 2 | 3 | 4 | 5     // single zone
activeZones?: Zone[]               // a RANGE — every zone lights in its own colour
height?: number                    // default 4 (Today); 5 on Session Detail
showLabels?: boolean               // default false; true on Session Detail
style?: React.CSSProperties
```

**Range support (§84).** A mixed-intensity quality session is prescribed across a zone *range* ("Zone 4–5"), so `activeZones={[4,5]}` lights both segments, each in its own zone colour. This is what the session-detail header and the Today ZoneBar now pass, sourced from `session.zone` via `displayZonesForSession()` — never from `session.type`, which collapses every quality session to a flat Z3. `activeZones` wins over `activeZone`; a lone `activeZone` still works for single-zone callers.

**Rules:**
- Never render when session has no zone (rest / strength / cross-train) — caller checks `displayZonesForSession()` (or `zoneNumberForType()`) first
- Active label colour MUST match the segment colour — single token per zone
- Don't add a 6th segment, a duration overlay, or any other decoration — the value is in the constraint
- The bar is a *visual aid*, not a measurement. For HR ranges, use the prescription card's HR display line.

Reference: `components/shared/ZoneBar.tsx`. Single source of truth.

---

### 21b. Session steps

> ⚠️ **AMENDED 2026-11-05 — `SITE-ENGINE-EMDASH-01`: A STEP NOTE IS A SENTENCE, so it carries no em dash.** Founder ruling. The substitution set is his: a colon, comma, semicolon or full stop. ⚠️ **A session LABEL is not** — `Easy run — Zone 2` keeps its dash, and not only because it is not prose: ADR-018's legacy fallback matches a catalogue row's `name` against `session.label`, so renaming one can silently break the join that tells a session which row it came from. Gates: `noEmDashApp.test.ts` (now covering `lib/plan`, which was in neither copy gate) and `engineCopyOnSite.test.ts` for the marketing surface.

> ⚠️ **AMENDED 2026-11-05 — `SITE-SESSION-STEPS-01`: THIS PATTERN IS THE WEBSITE'S TOO, AND IT RENDERS ONCE THERE.** `/plans/[slug]` mounts the real `SessionSteps` for **one exemplar session**, in a band titled *"What a session looks like"*, placed before the week-by-week table. The week table keeps a compact row treatment. **The quantity is the ruling**, measured: under every quality session the page went from 15.7 to **26.0 phone screens**, with a 629px structure card hanging off a 44px day row. One exemplar costs **+1.0 screen**. Progressive disclosure, not density.
>
> ⚠️ **Two jobs, not two definitions.** The compact row and the full structure answer different questions (*what is this session* / *how do I read a session*), which is why the website keeps both and why `realComponents.test.ts` asserts the full one appears **exactly once** rather than merely appearing.
>
> ⚠️ **Engine copy on a public page is a new surface for the copy rules.** `noEmDash.test.ts` reads file source and cannot see a string that comes from the session catalogue. `engineCopyOnSite.test.ts` guards that boundary with a registered baseline (8 today: 2 labels, 6 step notes) so the count cannot grow; the strings themselves are coaching doctrine (`SITE-ENGINE-EMDASH-01`).

The session-detail structure block. Rebuilt 2026-09-04 (SESSION-STRUCTURE-REDESIGN) from a dense run-on sentence — *"4 × (5 min at 4:25–4:35 /km + 1:30 at no faster than 5:53–7:02 /km jog)"* — into scannable, per-phase cards you can read mid-run. Runna-informed (chunked cards, numbered steps, plain-language cues) but on Zonna terms: zones over pace-only targets, block totals, Warm Slate restraint.

```
SESSION STRUCTURE
┌ WARM-UP ─────────────── ~3km · Z1→Z2 ┐   ← tinted header (moss), not flooded
│ Conversational · 6:45/km              │
│ 1 ● Easy run              ~3km        │   ← numbered step + connector line
│                           Final third in Z2
│ 2 ● Strides               4 × 20s     │
└───────────────────────────────────────┘
┌ MAIN SET ⓘ ──────────── ~7km · Zone 4–5 ┐  ← header zone = session.zone (§84)
│   6× ROUNDS OF                        │   ← repeat bar, prominent multiplier
│ 3 ● Hard        ~0.65km  3 min · 4:30–4:42 /km
│   ○ Jog         ~0.3km   2 min · ≤ 5:53–7:02 /km
└───────────────────────────────────────┘
┌ COOL-DOWN ───────────── ~1km · Z1 ────┐
│ 4 ○ Easy jog / walk       ~1km        │
└───────────────────────────────────────┘
```

**Structure:**
- **Per-phase card** — `--card`, `1px --line`, `12px` radius. One card per phase (warm-up / main set / cool-down). Chunking is the readability win.
- **Tinted header** — `color-mix(in srgb, <accent> N%, var(--card))` background, accent-coloured label. **Never a solid colour bar** (ADR-007 "type accent, not flood"). Accent: warm-up `--moss`; main set `--s-inter` when peak zone ≥ 5 else `--s-quality`; cool-down `--s-strength`. Header right shows `~total · zone`.
- **Numbered steps + connector** — an italic step number in a 20px gutter with a `1.5px --line` connector running behind it. The first row of a repeat block carries the number; later rows in that block are blank (they are one step). Gives the runner a "step N of M" sequence.
- **Step row** — a work/recovery dot (work = the main accent, recovery = hollow `--mute-2` ring), a plain-language **role** (Hard / Jog / Uphill / Stand / Jog down / Run to base), then a right-stacked metric: primary **amount** (bold, the chosen metric) over a secondary **detail** (`duration · pace`, `RPE 8`, or `≤ band`).
- **Repeat bar** — `--bg-soft`, a bold italic `N×` in the accent + the label (`ROUNDS OF` / `HILL REPS`).
- **Per-section pace** — warm-up / cool-down show `Conversational · <easy band>` when a Strava-derived easy pace exists; omitted otherwise (never invent a pace — zone-rules.md).

**Metric follows the toggle (§ ADR-015).** Distance leads when the user's toggle is on km; a duration-native rep (an interval) shows an estimated distance derived from its pace with the duration kept in the detail. A rep with no pace (a hill rep at RPE) keeps *time* as its primary — there is no honest distance to show. Flip the toggle and primary/secondary swap.

**MP long-run variant.** A long run with a race-pace finish (§25) renders a second row *inside* the main set — the easy body, then a **Race pace** row carrying its own km/min plus `duration · pace` in the detail. The main-set header total covers both rows.

```
┌ MAIN SET ────────────── ~18km · Zone 2–3 ┐   ← easy body + segment
│ 2 ● Easy                  ~9km            │
│   ● Race pace             ~9km            │
│                           60 min · 5:41 /km
└───────────────────────────────────────────┘
```

**The figures reconcile (SESSION-RECONCILE-01).** Warm-up + main-set + cool-down always sum to the session total the runner sees at the top of the card, and on a long run with race-pace parts the easy + race-pace rows (two on §24b's 5K/10K run) sum to the main-set total — by distance under the km toggle, by duration under time. Before this the race-pace segment rendered as a bare `40%` with no km/min (so the visible parts summed to *total − segment*), and each part rounded independently (2 + 9 + 2 against a 22 km header). The single owner is `resolveDisplayFigures()` in `lib/plan/sessionSteps.ts` (whole-unit distances apportioned to the total via `apportionRoundedDistance`); the guarantee is corpus-tested in `sessionReconcile.test.ts`. **Any new session shape must keep it: its parts must sum to its total on the card.**

**Sub-unit parts fall back to minutes (UNITS-SUBUNIT-01, Design Board 2026-09-23).** A part that apportions to **zero whole units** shows its **duration** instead of a distance. A 0.71 km cool-down is 0.44 of a mile; rounded to a whole unit it printed `~0mi`, which tells the runner they cover no ground. Measured across 48,547 sessions before the fix: **39.7% of sessions in miles and 3.7% in km** carried a `~0` part, cool-down in every one of them, real distances 0.25–1.27 km. Minutes rather than a decimal or a `<1mi`, for three reasons: the bookends are **prescribed** in minutes and the distance is derived, so minutes is the source of truth; a decimal asserts a precision the derivation has not got on a card where every other figure is a whole unit behind a `~`; and minutes is a notation this card already uses, where `<` would be a third one.

> ⚠️ **This makes a card MIXED-KIND, and that is not new.** The time-trial variant below already ships `WARM-UP 10 min` beside a distance main set, and the metric rule above already mixes kinds at row level ("a hill rep at RPE keeps *time* as its primary"). What was new is that `sessionReconcile.test.ts` asserted **every section figure shares a unit** — a rule that **was never written here**, that this document's own time-trial diagram contradicts, and whose single counter-example was carved out of the assertion (`NON_PARTITIONED_SHAPES`) rather than examined. **The rule and the pattern lived in different documents and had never met**, which is the `--surface-moss-wash` shape. The assertion now tests the GUARANTEE — distance-kind parts sum to the header, and **a minutes part must have apportioned to exactly zero**, so the fallback cannot hide real ground. That is strictly stronger than the kind check it replaced.

**Time-trial variant — the one shape whose parts do NOT partition the total.** The §78 benchmark’s `distance_km` IS the measurement; `ruleEngine` puts the warm-up and cool-down *outside* it deliberately, because the trial alone is what the plan counts (`sumWeeklyKm`, §1, §52). So the main set shows the trial **exactly, with no `~`** — every other figure on this card is an estimate and this one is the prescription — while the bookends stay in **minutes**. There is no honest distance to put on them: *“cool down easy”* carries no number, and inventing one breaks `zone-rules.md`’s never-invent rule. That is the same principle the metric rule above already applies to a hill rep at RPE, applied per **part** rather than per session.

```
┌ WARM-UP ────────────── 10 min · Z1→Z2 ┐
│ 1 ● Easy run                  10 min   │
│ 2 ● Strides                  4 × 20s   │
└─────────────────────────────────────┘
┌ MAIN SET ⓘ ─────────── 5km · Zone 4–5 ┐   ← exact, the measurement itself
│ 3 ● Main set                    5km    │
│                        5K time trial    │
└─────────────────────────────────────┘
┌ COOL-DOWN ─────────────── 5 min · Z1 ┐
│ 4 ○ Easy jog / walk            5 min   │
└─────────────────────────────────────┘
```

> ⚠️ **Founder-reported, 2026-09-17 — what this variant exists to stop.** With no branch, the generic path carved the warm-up OUT of the 5 km and the card read **“warm-up ~3km · main set ~2km · cool-down ~0km”**, beside a Kit note saying *“5 km as hard as you can hold”*. The measurement the whole recalibration feature depends on was shown as 2 km. **The warm-up minutes are sourced from `warmup_min_duration_mins` precisely because that is the number the note already promises**, so the prose and the structure now read the same constant instead of drifting apart. Contract: `TT-STRUCTURE-01` in `sessionReconcile.test.ts`, which asserts the main set equals the trial AND that the card agrees with the note.

**Data:** the main set renders from `session.derived_set` (ADR-019) via `buildStepGroups()` in `lib/plan/sessionSteps.ts` (pure, tested). Falls back to the composed one-line `structure.main.description` when a session has no derived set (v1 rows, easy runs). The ⓘ on the main-set header opens the zone-education sheet.

**Provenance:** all rule-engine output — **no `<AIMark />`** (Pattern 16). Zones and pace are computed, not model-authored.

Reference: `components/shared/SessionSteps.tsx` (render) + `lib/plan/sessionSteps.ts` (display model). Integration: `DashboardClient.tsx → SessionPopupInner`.

---

#### Amendment — the step row carries its INSTRUCTION, and the amount always carries a unit (SESSION-STEP-LEGIBILITY-01, Design Board 2026-10-06)

**The row is two lines:**

```
[n]  ● Hard                                                   ~1.4km
     9:20 min · 5:53 /km or slower · Hold back. This is the part that
     makes the last third honest.
```

Line 1 is **role** (left) and **amount** (right). Line 2 is **full width** and reads
`detail · note` — the pace or zone clause, then the step's coaching instruction
verbatim from the catalogue.

🔴 **THE FOUNDER OPENED HIS OWN SESSION AND COULD NOT TELL WHAT TO DO.** Three
mechanisms each hid part of the instruction, measured on 1,974 v2 sessions /
6,014 rendered steps:

| | reach |
|---|---|
| `DerivedStep.note` had a **writer and no reader** | **5,152 steps (85.7%)** |
| a pace ceiling printed `≤` over the whole band, sign inverted | **2,499 (41.6%)** |
| every row in a block sharing one role, all "Hard" | 373 of 2,068 blocks (18.0%) |
| a bare unitless `M:SS` in the amount column | 202 (3.4%) |

His *Progressive tempo* showed **"Hard" three times** while the catalogue authored
*"Hold back. This is the part that makes the last third honest."* / *"Let it rise.
Don't chase it."* / *"Threshold now."* — the three sentences that are the entire
point of the session.

⚠️ **LINE 2 IS NOT NEW. IT MOVED.** `detail` already rendered under the amount,
inside the right-hand column. **Measured on `/copy-preview`: 127px at a 320px
viewport**, which made the cool-down row **82.5px tall** because a 24-character
string wrapped. Full width gives it **192px measured at 320**, so the note costs
**zero lines** and an existing wrap went away — the same fixture's rows went
57.9/57.9/**82.5** → 63.4/63.4/**63.4**.

🔴 **THE BOARD'S FIRST SHAPE COULD NOT BE BUILT, AND ONLY A MEASUREMENT SHOWED IT.**
The ruling said *"the note replaces the role word, zero added lines"*. The role
column measures **53–72px at 320** and the median authored note is **52
characters**, needing ~290px — it would have wrapped to five lines. The ruling's
own *"what this does not settle"* said no rendered geometry had been captured.
**Arithmetic on character counts is not a layout**, and the chair amended on the
measurement.

⚠️ **NOTHING IS TRUNCATED** (Wroblewski, binding). Measured at 320px with the real
strings: median 52 chars → 2 lines / 79.4px; p90 74 → 3 lines / 95.3px; **the
longest authored note, 106 chars → 4 lines / 111.3px, no truncation, no horizontal
overflow.** Truncating a coaching instruction to fit the card is the worst outcome
available.

**A pace qualifier has ONE writer: `lib/plan/easyPaceCeiling.ts`** —
`easyPaceAsCeiling` ("5:53 /km or slower") and `paceAsFloor` ("6:30 /km or
faster"). `design-rulings.md` CD-11/§12 already ruled it: *"never a ≤ symbol,
which reads backwards for pace."* The operator was also **inverted** — ADR-019
defines ceiling as *"no faster than"*, which on a pace NUMBER is `≥` — and applied
to a **band**, which is meaningless. The same card already rendered its Pace
target tile through that owner, so **one screen stated one fact two ways, one of
them backwards.**

**A step duration always carries a unit: `lib/format.ts → formatStepDuration` /
`qualifyStepLength`.** ADR-015 §1 owns it and retired this exact glyph (*"never a
lone 78m... minutes vs miles vs metres"*). ⚠️ **Two renderers broke it the same way
on two surfaces** — the app card, and `stepParts` on the **website** plan pages
(`jog 1:30`), which was found only by opening the page: the consumer check had
named `PlanPage.tsx` and assumed it used the app's renderer. **It does not.**

#### Amendment 2 — the note IS the role, and every row of a block is numbered (Design Board re-sitting, 2026-10-06)

**A work step that carries a note renders NO role word.** A work step with no note keeps
it, and a **recovery step always keeps it** — `Jog`, `Walk`, `Stand`, `Hike`, `Jog down`
are the only **modality** signal on the row, and a runner reading `2 min` with no verb does
not know whether to run it. **A rule, not a list** (`design-rulings.md` S4: *"relabelled,
not removed, and the board said removed"*).

🔴 **MEASURED: of 1,597 multi-row blocks, 373 (23.4%) rendered one role on every row and
every one was the word "Hard" — while 373 of 373 (100.0%) had DISTINCT notes, DISTINCT
targets AND DISTINCT lengths. ZERO were a genuine rep set.** The word was never correct:
it always covered three different things. 🎪 Collins: *"We put the generic word in the bold
13px slot and the irreplaceable one in 11px grey — the hierarchy exactly inverted."*
🎓 Sierra: *"'Hard' teaches nothing."*

**Every row of a multi-step block carries its sequence number**, where previously only the
first did. 📱 Wroblewski's objection — stripping the word leaves a 9px dot with no left-edge
anchor — is answered by ✋ Silvanto's amendment: these steps are parts of **one effort in
sequence**, so the ordinal is the information the runner needs, and the 20px column already
existed and was being blanked. **Zero pixel cost.**

**Verified in the browser, both widths, all five card types.** At 375 the rep block renders
`3 (none) | ~1.5km` for the work step and **`4 Jog | ~0.3km`** for its recovery — the rule
discriminating correctly in the real render, which is the evidence the first sitting
lacked. At 320: no horizontal overflow, rows 63/63/90/58/90/63.

⚠️ **Noteless work steps are 384 of 3,794 (10.1%)** and keep their role. Collins wanted the
word gone from every work step; the chair held it to steps that have a replacement.

#### Amendment 3 — THREE FIXED SLOTS, TARGET FIRST (Design Board, 2026-10-06)

**Every row of every session — warm-up, strides, main set, race-pace segment and
cool-down — renders the same three slots in the same order.**

```
[n] ●  role (if any)                              ~1.4 km   ← the runner's chosen metric
       5:53 /km or slower                                   ← THE TARGET. Always. No exceptions.
       9:20 min · Hold back. This is the part…              ← the other metric, then the instruction
```

🎓 **Sierra's finding carried the ruling.** Mid-run the runner answers one question — *am
I doing the right thing right now?* — and the answer is the target. **Their watch already
shows distance and time; it does not show what we told them to hold.** 📱 Measured at
320px, the card gave **72px of its strongest position** to a number the watch displays and
**192px of grey 11px** to the one only we know.

**The lead slot takes the runner's chosen metric, symmetrically.** A step is prescribed in
one metric and the other is derived from its pace; the lead takes whichever matches the
toggle. 🔴 **The old code was asymmetric and that is why the toggle leaked:** the distance
branch never consulted `opts.metric` at all, so a runner who chose DURATION read `400 m` on
every distance-prescribed rep. Measured: the lead number switched unit mid-block on
**29.2%** of blocks on distance and **33.2%** on duration — **the duration runner was served
worse and nobody had measured it.**

⚠️ **Where the chosen metric cannot be derived, the lead holds the PRESCRIPTION**, marked by
the absence of a `~` rather than silently swapped. A zone-targeted step has no pace, so
there is no distance to derive and the engine will not invent one (zone-rules never-invent).

✋ **The number carries the weight, the unit sits in the lighter one** — `~1.4` + `km` — the
same construction as the distance tile. 🔴 **A word unit takes a thin space, a symbol unit
does not:** the first cut rendered `8min` and `13min`, caught by looking at the card.

🔴 **ONE NOTATION FOR A ZONE, via `lib/format.ts → formatZone`.** The founder was looking at
**three on one card** — `Z2-Z3` on a step, `Zone 2` on the v1 main row, `Z1→Z2` on the
warm-up header. Measured: `session.zone` was already consistent at "Zone N" across **16,384**
strings; the outlier was `step.zone` at **373 `Z2-Z3` (2.2%)**. A defect fix toward the
dominant form, not a new convention.

⚠️ **THE HAND-BUILT ROWS ARE INCLUDED, AND THE TYPE ENFORCES IT.** Founder: *"any changes we
make need to apply to all types of sessions and the warm up and cool down. The look and feel
has to be the same for the user."* Warm-up, strides, the v1 main row, the race-pace segment
and cool-down have no `DerivedStep` behind them and previously carried free text; `StepRow`
now **requires** `target` and `secondary`, so a hand-built row cannot opt out of the layout —
which is how those five drifted from the main set in the first place. Their strings are the
existing ratified copy **re-slotted, not rewritten**: "Final third in Zone 2" and
"Conversational or slower" were always targets wearing a detail's clothes.

**One producer for the rows: `lib/plan/sessionSteps.ts → buildSessionRows`.** The
component maps over what it returns and composes nothing itself, so the gate can
assert over the card's real shape rather than a second copy of it.

**Gate:** `lib/plan/sessionStepLegibility.test.ts` — 7 arms over **33,838 sessions
/ 114,386 rows**, every session type (easy incl. long runs, quality, the 5K time
trial, race week), every section, **both unit systems**, each arm falsified by
reverting its own fix and running it.

🔴 **ITS FIRST VERSION COVERED 11.7%** — it asserted over `buildStepGroups`, the v2
main set alone, and could see no easy run, no long run, no time trial, no race
week and no warm-up or cool-down row of anything. ⚠️ **And one arm was HOLLOW:**
"every session renders a warm-up" was written as an AGGREGATE (`warmup rows >
1000`), so deleting the warm-up run from the producer left it green, because
`strides` also pushes warm-up rows. **A count across a corpus cannot see a section
missing from a session.** It asserts per session now, and both mutations go red.

#### Amendment 4 — A WITHHELD NUMBER MUST NOT LOOK LIKE A MISSING ONE (Design Board re-sitting, 2026-10-06 evening)

**A work step with no pace target says so, in the target slot, after whatever IS
prescribed.**

```
[3] ●                                            ~1.4 km
      5:53 /km or slower
      9:20 min · Hold back. This is the part…

[4] ●                                            9:20 min
      Zone 2–3 · effort, not pace          ← the absence is stated, not inferred
      Let it rise. Don't chase it.
```

🔴 **The founder opened his own Progressive tempo and read step 4 as a bug.** Steps 3,
4 and 5 are all 9:20; two lead with a distance and the middle one with minutes,
because its target is the zone band `Z2-Z3` and it carries no pace. **The number was
correct and ratified** — `sessionCatalogueData.ts` authors that step (Coaching Board,
2026-09-03) as *"no single pace anchor describes a moving target, so its target is the
zone band rather than a false-precision pace"*, Amendment 3 above already says the
lead holds the prescription where nothing can be derived, and `CoachingPrinciples`
§40b says an effort-governed step *"does not invent a number the runner cannot act on.
What is absent is the pace, and only the pace."*

⚠️ **So the defect was never the number. It was that a ruling and a failure render
identically**, and the runner has no way to tell them apart. Amendment 3 made the lead
honest; it did not make the ABSENCE legible.

⚠️ **And the obvious fix is refused by all three of those rows.** `~1.7 km` over `9:20`
**is** `5:29 /km` by division — printing the distance hands back the pace the catalogue
deliberately withheld, on a step whose own note reads *"Don't chase it."* **No
distance, no range, no midpoint on the lead.**

🎪 **Collins carried the wording over the schema language** (*"no pace target"*) on 🎓
Sierra's argument that it teaches: it tells the runner *how* to run it, and a runner who
meets it three weeks running learns that some work is instructed by effort on purpose.
✋ **Silvanto's precision is satisfied by the ORDER, not the words** — `Z2-Z3` is a
heart-rate band and remains holdable on HR, so what is prescribed comes first and the
absence second. Nothing implies the zone is gone.

**It is a RULE, not a list.** Measured: **1,174 of 9,506 v2 work steps (12.4%)** carry no
pace — 941 zone-only (the progressions) and 233 RPE-only (hill reps). Both take it. The
hill reps do not *look* broken today only because their neighbours are also in time, and
a rule conditioned on what the neighbours happen to show is not a rule.

**Recovery steps are excluded, and the exclusion is declared dead.** "Jog", "Walk" and
"Stand" are already instructions by effort. ⚠️ Measured: of **5,536** non-work steps,
5,303 carry a pace and 233 carry neither a zone nor an RPE, so **removing the guard
changes nothing today** — it is a declared defence against a future catalogue row, the
same shape as `paceAsFloor`. Falsifying by deleting it left the corpus arm green, which
is how the hollowness was found; the arm now also asserts `targetClause` directly.

#### Amendment 4 — CORRECTED SAME DAY: it applied one rule to two unlike things

🔴 **The founder saw Am. 4 ship and said it still did not tell him what to do.** He was
right, and the correction is the Coaching Board's (§8 Am., 2026-10-07), not this board's:
**a progression's middle third was never effort-governed — it was UNDER-RESOLVED.**

| | §40b effort-governed | A progression's middle third |
|---|---|---|
| Hill reps, 233 steps | *"The gradient decides it."* There is genuinely no pace | Sits **between two prescribed paces**, on the rows above and below |
| Qualifier | **Keeps** `effort, not pace` | **Withdrawn.** It now names its ramp: `7:30 → 6:30 /km`, and carries a distance like its siblings |

⚠️ **Naming an absence is not the same as removing it.** Am. 4 made the refusal legible,
which was a real improvement and the wrong fix for 941 of the 1,174 steps it covered. The
rule it states survives **exactly** where the absence is real.

**The `→` is the existing glyph** — `Z1→Z2` already renders on the warm-up header — so no new
notation was introduced. The qualifier, the ramp and the zone all occupy the same slot: the
target, line two, first.

#### Amendment 5b — A COPY FIX IS A FIX TO THE GENERATOR TOO

🔴 **A step note is CACHED in `plan_json` at generation**, so rewriting the catalogue
reaches new plans only. Measured against the live table the moment the copy shipped:
**336 notes stamped, 46 stale** — 30 carrying the *"cruise set"* sentence the founder
reported, 11 the circular *"just past threshold"*, 5 the bare *"VO2max effort."*

⚠️ **THIS IS AMENDMENT 4d AGAIN, TWO HOURS LATER, AND I STILL GOT IT WRONG.** 4d says in
as many words: *when a fix lands in the engine, ask what an existing plan will do.* I wrote
that rule, then told the founder these strings "are read at render, so they'll reach your
existing plan." They are not. **Writing a rule down is not the same as applying it.**

`lib/plan/supersededNotes.ts → currentNote` repairs a stored note at read. ⚠️ **An exact
string map, not a re-read of the catalogue:** re-resolving would mean index-matching a
stored step back to a row whose structure may have changed, and a wrong index shows the
wrong instruction — worse than stale copy. ⚠️ **Apostrophe form is normalised**, because
four stored notes read `don't` straight where the source writes it curly, and the first
version of the map missed all four. **Found by running against production, not a fixture.**

#### Amendment 5 — A COACHING TERM MAY NAME A THING; IT MAY NOT BE THE INSTRUCTION

**Founder's constraint, and it decides the whole rule:** *"these runners will probably do a
quick check before the session then glance when doing the sessions, so we cannot have them
flicking between screens to understand."*

| | |
|---|---|
| ✅ A term beside a pace | `Threshold, held.` next to `5:07–5:22 /km` — the slot carries the instruction, the word is a label |
| ✅ A term beside a sensation | *"a notch past comfortably hard"* |
| 🔴 A term explained by **another term** | *"just past threshold"*, *"not a VO2max rep"* |
| 🔴 A glossary, tooltip or term sheet | Pre-refused: *"a glossary entry is what you write when you don't trust the thing you made"* (Sutherland, compliance-statement row), and anything behind a tap fails the founder's constraint |

🔴 **THE FINDING THAT MOVED THE RULING: our glosses were written in terms of each other.**
*"Four minutes at critical velocity — just past **threshold**"*, *"The over — just past
**threshold**"*. They gloss, into a second word the runner may not have. ✋ Silvanto: *"we
have built a vocabulary that is internally consistent and externally closed."*

📐 **Measured across 16,919 cards** before the sitting, asking per CARD whether a term appears
*and* whether anything on that same card explains it: **VO2max 24% · threshold 57% · tempo
61%**, and seven terms at 100% — several of them **circularly**, which the card-level number
could not see.

⚠️ **The engine is mostly good at this and the ruling says so.** Of 11 terms, 7 were already
glossed on every card. This binds the three most central ones, which are the ones most likely
to be assumed.

🎓 **Sierra, carried: do not strip the terms.** A runner who finishes sixteen weeks knowing
what threshold *feels* like has gained something they keep. The term rides **beside** the
sensation; that is how a word gets learned.
🎪 **Collins lost, recorded:** he argued `VO2max` does not belong on a non-elite runner's card
at all — *"a number from a treadmill test we do not administer, used as an adjective."* He
loses on **scope, not merit**: the term is on the session's NAME, which travels to the Plan
screen, the week strip and push, so renaming it is **CD-1's taxonomy question**. Glossed now,
name filed there.

**Gate:** `copyCalibrationReferent.test.ts` — the clause after a gloss marker may not resolve
to another coaching term. ⚠️ **Naming a term is explicitly NOT caught**, because the target
slot beside it is the instruction.

#### Amendment 4d — A FIX TO THE ENGINE REACHES NO EXISTING PLAN

**The ramp is stamped into `plan_json` at generation.** `resolveMainSet` runs when a plan
is BUILT, so §8 Am. changed what new plans contain and changed nothing a runner already
has.

🔴 **The founder asked three times why his own Tuesday session still showed `9:20 min`,
and all three answers were about the generator.** The answer was in his stored row,
written 2026-04-21 and untouched by anything shipped since:

```
step1  9:20  pace="5:53–7:02 /km"
step2  9:20  pace=null  zone="Z2-Z3"     ← nothing would ever fill this
step3  9:20  pace="5:07–5:22 /km"
```

**So the card fills it at READ time.** `backfillLegacyRamp` resolves the middle third from
the bands its own neighbours carry, which are in the stored JSON already. 📐 Measured
across the **whole production `plans` table** (not a sample): **13 of 30 plans, 30 steps,
30 of 30 `progressive_tempo`, 30 of 30 bracketed by paced neighbours.** All 30 now render
a ramp; none needed a production write, and the live-plan policy ("new plans only") is
untouched because no stored data changes.

⚠️ **Scoped to `progressive_tempo`, and the scope IS the board's condition.** Willy's
ruling is that the ramp resolves from the ANCHORS, never the neighbour — on a
`5K-pace progression` the following third is the 5K anchor and ramping to it would roughly
double the session's hard component. On `progressive_tempo` the following third **is** the
T anchor by construction, so the neighbour returns exactly what the anchors would.

**One owner for the string:** `lib/plan/progressionTransition.ts → transitionBand`, called
by the generator and by the read path. Two callers of one rule is how this repo's most
expensive defects start.

⚠️ **The general lesson, because it is not about this row:** whenever a fix lands in the
engine, ask **what an existing plan will do** — the answer is usually *nothing*, and for a
runner mid-block that is the only answer that matters.

#### Amendment 4c — the guarantee is per ROLE, and the gate now reaches the ultra rows

**Every row carries a target. A recovery with nothing prescribed says `rest`.** The
fallback keys on the step's **role**, never on how its length happens to parse.

🔴 **It keyed on the length until the founder asked "did we check all session types are
consistent?"** The answer was no. `cohortGrid` cannot generate a 50K or 100K plan, so
**4 of the 30 catalogue rows — `vert_hike_repeats`, `ultra_race_sim`,
`back_to_back_long`, `time_on_feet` — were outside the gate by construction**, and the
sweep's honest-looking *"84,108 sessions, every shape, both toggles"* read as *"every
session type"* to anyone who did not check which rows it reached.

Reaching them found `vert_hike_repeats`' walk-back-down rendering a **10-minute row with
an empty second line**. Its sibling `stand` step was correct purely because *"until
ready"* parses as text while a mirror length parses as a duration. **A guarantee
conditioned on an accident of parsing is not a guarantee.**

**The gate carries an ultra corpus now**, with an arm that fails if it comes back empty —
an empty corpus passes every other arm in the file.

#### Amendment 4b — a card is measured in the unit the PLAN prescribed, not one it can derive

**A session with no distance of its own never shows a derived distance on a step.**

🔴 On a duration-anchored session the step rows were **the only figure on the card in
kilometres**. The card total, both section headers and both bookends come from
`resolveDisplayFigures` and were minutes; `buildStepGroups` derived km from each step's
own pace. Measured **795 `quality_continuous` sessions**, reading
`15 min | 4 × 20s | ~3.8km | 4 min`. **One fact, two producers.**

⚠️ **This is NOT `UNITS-SUBUNIT-01` option B, which is killed and stays killed.** That
option flipped a whole card to minutes *because one part was short*, overruling a toggle
the runner had set. This is different: the plan never prescribed the session in distance
at all, so there is no distance with which to honour the toggle — and `6t.`'s own
guarantee (*"the fallback cannot hide real ground"*) had a hole, because these parts
apportion to `undefined` rather than to exactly 0.

⚠️ **A step's own prescription is never suppressed.** A `400 m` rep still reads `400 m`:
that is the prescription, not a derivation. Only an estimate is withheld.

🔴 **And it reads in the unit it was PRESCRIBED in, for every runner (REP-UNITS-01, Design Board 2026-10-22).**
The sentence above was written and the code did not honour it: the prescription went through the runner's unit
converter, so a 400 m rep read `0.4km` / `0.2mi`, and 300 m and 400 m both printed `0.2mi` (which is 322 m). A rep is
an instruction, keyed into a watch or run on a track, and the track is metric in every market we sell in. So a
distance prescription reads in metres, or in km when it is a whole kilometre: `400m`, `1600m`, `1km`. The pace beside
it stays in the runner's unit; a derived ESTIMATE on a duration step still converts, because it is a measurement.
Owner: `formatPrescribedDistance` in `lib/format.ts`. Gate: `lib/plan/repUnits.test.ts`, over every distance rep in
the catalogue, both units, both metrics. ⚠️ Wroblewski would convert reps of 2000 m and up for miles runners; the chair
ruled one rule, since `1.2mi` and `2.5mi` are not round road distances either.

#### Amendment 4c — run-walk steps (RUNWALK-STEPS-01, Design Board 2026-10-22) · BUILT 2026-10-22

A §117 run-walk session (§117 Am.6) draws as **one repeat bar** over a Run row and a Walk row. Four rules, from a
prototype of the real `SessionSteps` at 390px:
1. **The run/walk glyph pair, on these steps only.** It replaces the dot on the Run and Walk rows: run in the session
   hue, walk in `--mute`, 16px, drawn in `RowIcon.tsx` (ICON-RULE-01's MEANING test: which part you are in, mid-run).
   Run icons on Plan and Today rows stay out (STRENGTH-PLAN-GLYPH-01 b).
2. **The remainder run is its own row AFTER the repeat block**, under a "then" line; inside the bar it reads as part
   of every round.
3. **The walk row carries an instruction**, never "rest": target *"Brisk walk"*, note *"Take it even if you feel fine."* (founder, 2026-10-22).
4. **A run-walk main set takes the session's hue**, not `--s-quality`: an easy run-walk drawn amber is a claim the
   session does not make. **Widened to every session by SESSION-INTERVALS-HUE-01 step 1 (6t-f):** `getSessionColor` is
   the one owner of a session's hue on every surface, so VO2 and hill main sets now draw amber like their rail. A distinct
   VO2 hue returns with a coral `--s-inter` (6t-f step 3), never with the `--danger` red. Check:
   `components/shared/sessionHueOwner.markup.test.ts`. A walked warm-up's header carries no running pace.
**Check:** `lib/plan/runWalkSteps.test.ts`, the cohort (every drawable run-walk session: walk warm-up, parts sum to the
session, steps to the main set, start on a run), the rows (founder's words, glyphs on run/walk only, "then"), the
render, and a VO2 set that keeps `--s-inter` with no glyph. Owner: `runWalkSet` / `displayDerivedSet` in
`lib/plan/runWalkPlan.ts`, derived at read time so existing plans are reached.

#### Amendment 4e — an unmeasured distance is named, and the runner can fill it (UNMEASURED-DISTANCE-01, Design Board 2026-10-22, 6t-i)

A run whose device recorded no distance reads **"Distance not recorded"** (`--mute`), never `0km`. Under the planned/actual
block, full width, `AddDistanceRow` offers **"Add the distance"**, opening `AddDistanceSheet` (**"How far did you run?"**,
the shared `DistanceStepper` prefilled with the planned distance). After an entry the value reads **"8km · you added
this"** and the row offers **"Change the distance"**. Never offered when the device measured one. The same row sits on the
post-run screen. All distance reads go through `lib/health/runDistance.ts`. Check: `lib/health/reportDistance.test.ts`.

#### Amendment 4d — a section's hue is its tint, never its text (ACCENT-TEXT-CONTRAST-01, Design Board 2026-10-22, 6t-g)

Section names, the total/zone line and the repeat count are `--ink-2` (`SECTION_TEXT`); the hue stays on the tint, the dot,
the silhouette and the glyphs. On its own 15% tint, amber measured 2.80:1 and the coral 2.86 against 4.5 for this 11px label.
App-wide: small `--moss` text takes `--moss-strong`, small session-hue text `--ink-2`; large text (≥ 18.7px bold / 24px)
and icon-like glyphs keep the hue. **Amended by 6t-h:** a hue with a ratified text shade uses it (`--moss-strong`, `--s-race-strong`, `--s-recov-strong`,
`--warn-strong`), else `--ink-2`; a COMPUTED colour goes through `hueText()` (`lib/ui/hueText.ts`). Zone names are ink with a
zone-coloured dot; chips are ink text on the hue's tint. Gate: `lib/ui/accentText.test.ts` (hue set derived from
`globals.css` incl. legacy aliases; literal and computed sites; exception lists that may only shrink).

**The two plan doors (PLAN-DOORS-01, 6t-k).** A runner has two plans, run and strength, and meets each door on more
than one surface: *Adjust your plan* on Plan and Me, *Strength* on Me and inside Adjust. Each door is drawn once, in
`components/shared/PlanDoors.tsx` (`AdjustPlanDoor`, `StrengthDoor`), so its title, subtitle and glyph are identical
wherever it is met: `run` for the run plan, `dumbbell` for strength. **ICON-RULE-01 gains a third qualification,
IDENTITY:** a door met on more than one surface wears its destination's glyph on each, bounded to these two doors, so
Plan's single action row carries one while its other rows stay bare. Leaving a door returns to where it was opened
(Strength from Adjust reopens Adjust; Adjust from Me closes to Me); a save still lands on Plan (SAVE-PATTERN-01). Held by
the IDENTITY arms in `lib/marketing/iconRule.test.ts` and by `lib/ui/planDoorsReturn.test.ts`.

**Text ON a hue fill (6t-j).** White text sits on `--moss-strong` / `--warn-strong`, never on `--moss` / `--warn` (3.68 / 3.25), as `.btn--primary` already does. Where the fill must stay a session or zone hue (a zone badge), the numeral's colour comes from `onHue()` in `lib/ui/hueText.ts`: white or ink, whichever measures higher on that hue (white on Z1–Z2, ink on Z3–Z5). `--s-cross` clears neither, so it carries large text only. Held by `A11Y-APP-TEXT-SWEEP-01` in `lib/a11yContrast.test.ts` and the `onHue` arm in `lib/ui/accentText.test.ts`.

⚠️ **The same-unit rule is still dead and is not being revived.** `UNITS-SUBUNIT-01`
struck it down and the shipped time-trial diagram above renders `WARM-UP 10 min` beside a
distance main set. **A card may mix kinds**; what it may not do is answer the same
question two ways.


### 22. WeekStripCard

Compressed weekly summary used on the Plan screen for past weeks (when expanded) and distant-future weeks (≥2 weeks ahead). 7 status dots in a single row replace the full WeekCard's day list. Lets a 16-week plan read as an arc instead of a wall of rows.

```
┌─────────────────────────────────────────────┐
│ W10 · Apr 28 – May 4 · peak begins   52km  │
│  M    T    W    T    F    S    S            │
│  —    ●    ●    ●    —    ●    ●            │
└─────────────────────────────────────────────┘
```

**Structure:**
- Container: `--card` bg, `1px solid --line` border, `var(--radius-lg)` radius, `14px 16px` padding
- Race-week variant: `borderLeft: 3px solid var(--s-race)` (parallels WeekCard race accent)
- Past variant: `opacity: 0.65` (parallels WeekCard past treatment)
- Header row: week label `12px 600 --ink-2` left, total km `14px 700 --ink-2 tabular-nums` right
- Status dots row: `display: flex, justify-between, gap: 4px`. Each day cell flex-1, column layout with `D` initial above + dot
- Day initial: `9px 600 --mute uppercase 0.06em`

**Dot vocabulary:**

| State | Visual |
|---|---|
| Complete | `8px` filled `--moss` circle |
| Future session | `8px` outlined `--mute-2` circle |
| Skipped | `8px` dashed `--mute` circle, opacity 0.6 |
| Race day | `10px` filled `--s-race` circle (slightly bigger to read as the climax) |
| Rest / empty | `6px × 1.5px` dash `--mute-2`, opacity 0.5 |
| Past + future-not-done | `8px` filled `--mute-2` circle, opacity 0.5 (signals "this slot existed and is now gone") |

**Race-week footer (optional):**
- Renders only when `isRace` is true
- `10px 700 --s-race uppercase 0.08em` — formatted as `weekday, day month` (e.g. "Sun 5 May · Marathon des Sables")
- The actual race date is derived from the last race-typed session in the week (typically Sunday)

**When to use:**
- Past weeks in `Plan` screen's PlanCalendar after the user expands "Load N past weeks"
- "Later" weeks (≥3 weeks ahead) — keeps the current + next week as full WeekCards, compresses the rest
- NOT used for the current or next week — those carry the move/swap interaction and need the full WeekCard

**Later-week tap-to-expand (PLAN-STRIP-EXPAND, shipped 2026-05-30):**
- Later-week strips render a `⌄` chevron in the header when `onTap` is provided and become tappable
- Tapping replaces the strip with a full `WeekCard` (full day rows, move/swap interaction enabled) preceded by a single brand-restraint eyebrow `LATER — STILL FLEXIBLE`
- Single-week expansion at a time — state `expandedLaterWeek: number | null` held in `PlanCalendar`
- Tapping the eyebrow collapses; navigating away resets (state is component-local)
- Past-week strips remain read-only (`onTap` is never passed) — the chevron is the affordance, and read-only past data has no use for it
- Motion: `zonna-fade-in 0.18s ease-out` on the expanded wrapper; no spinner, no height-morph

Reference: `components/training/PlanCalendar.tsx` → `WeekStripCard`.

---

### 23. PlanSectionLabel

Group header between week clusters on the Plan screen (`Past / Now / Next / Later`). Names the user's position in the plan arc explicitly so the calendar reads as a story rather than a flat list.

```
NOW                                    7 weeks    ← right-side count optional
```

**Structure:**
- Wrapper: `display: flex, justify-between, baseline`, `padding: 0 4px`, `margin-top: 18px`
- Label: `11px 700 --mute uppercase 0.12em` (slightly louder than the generic SectionLabel at 10px — these headers carry more weight on the Plan screen)
- Optional right-side count: `10px --mute 0.04em` — shown only on "Later" to signal how many weeks the strip cards cover

**Rules:**
- Only used on the Plan screen — for cross-screen eyebrow / category labels, use Pattern 17 (SectionLabel)
- Always placed *between* week-card groups, never above the first card
- The Past header only renders when past weeks are expanded

Reference: `components/training/PlanCalendar.tsx` → `PlanSectionLabel`.

---

### 24. Plan Voice Card (slim variant of CoachNoteBlock)

Inline this-week coaching surface on the Plan screen. Sibling to `PlanCoachingCard` (Coach screen) — both share the same derivation helpers (`buildWeekVoiceContext`, `getWeekVoiceHeadline`, `getWeekVoiceItems` in `DashboardClient.tsx`) but render differently for their context.

```
┌─────────────────────────────────────────────┐
│ ▌ THIS WEEK                            BUILD │
│   Quality and long run this week. Hard stuff │
│   first, long stuff rested.                 │
│   Run the quality session when fresh — not  │
│   back-to-back with another hard day.       │
│   The long run should be Zone 2 only.       │
└─────────────────────────────────────────────┘
```

**Structure:**
- `--card` bg, `1px solid --line` border, `var(--radius-lg)` radius
- 3px `--moss` left rail (coaching-surface signal) — positioned at `left: 8px`, vertical inset matches padding
- Padding: `14px 16px 14px 19px` (extra left padding to clear the rail)
- Eyebrow row: `10px 700 --mute uppercase 0.08em` "THIS WEEK" left, phase chip `10px 700 --moss uppercase 0.08em` right (e.g. "BUILD")
  > 🔴 **THE PHASE CHIP ON THIS CARD IS NOT IMPLEMENTED, and the line above was asserting a
  > component** (found by `MICRO-LABEL-CHIPS-01`'s sitting, 2026-10-02). `phaseDisplayLabel`
  > reaches `PlanArc`, the marketing mockup and `/plan-arc-preview` — **not this eyebrow row.**
  > ⚠️ **This is `--surface-moss-wash` inverted:** that time the token was legal and a rule in
  > another document forbade it; here the rule describes something nobody built. **A pattern
  > document can be wrong by addition, not only by omission**, and a structure block reads as a
  > description of the shipped card. The values stay as the spec **if** it is built; the only
  > live phase chip is `GeneratingCeremony`'s, which until today inherited **400** against the
  > `700` written here.
- Headline: `15px 600 --ink -0.01em` line-height 1.4
- Items: `12px 400 --ink-2` line-height 1.55, gap 6px between items
- Max 2 items on this surface (Coach screen's `PlanCoachingCard` shows 3)

**Provenance rule (critical) — tier-divergent (PLAN-VOICE-AI, shipped 2026-05-20):**

| Tier | Source | Eyebrow |
|---|---|---|
| Free | Rule-engine (`buildWeekVoiceContext` + `getWeekVoiceHeadline` + `getWeekVoiceItems`) | "THIS WEEK" label — no byline (provenance honesty per §16/§16b) |
| Trial / Paid (ready) | AI via `POST /api/plan-weekly-note` (Haiku, cached per `user_id × week_n`) | `<CoachByline color="moss" role="This week" onClick={→ Coach} />` |
| Trial / Paid (loading) | Skeleton placeholder lines matching final shape (no reflow) | `<CoachByline color="moss" role="This week" working onClick={→ Coach} />` — the pulsing sparkle replaces any spinner |
| Trial / Paid (failure) | Silent fallback to rule-engine (ADR-006) | Same as Free row |

The 3px moss left rail is the **canonical AI-card rail** (Pattern 16b) for paid users, and a coaching-surface accent for free users — same colour token either way, single visual rule across tiers. Continuity per AI-DEPTH-04/10: the most recent prior weekly note feeds the prompt with the "reference at most once when this week tracks against it" rule. Cache is invalidated en bloc on any plan save (`lib/plan.ts → savePlanForUser`) so a regenerated plan never narrates sessions that no longer exist; the next Plan-screen view regenerates against the new session shape.

**Rules:**
- Render only when there's a current week in the plan (skip if `getCurrentWeekIndex` doesn't resolve)
- The headline + items come from the *current* week — not next week, not whichever week is in view via the Plan screen's date strip

Reference: `app/dashboard/DashboardClient.tsx` → `PlanScreen` (inline JSX; not extracted to its own component because it depends on `Plan` + `Week` shapes that other Plan-screen components also derive locally).

---

### 24b. PlanIntroCard — free "why this plan" intro (CA-01)

The free-tier counterpart to the per-week Plan Voice Card (§24). A plan-*level* one-line intro in Kit's voice, generated once on a free user's **first plan** (the "wedge moment" fix — otherwise free users get zero AI voice). Distinct from the paid `coach_intro` (2–3 sentences + confidence); the two never co-exist on a plan.

```
┌─────────────────────────────────────────────┐
│ ▌ [K✦] Kit                                   │  ← 3px moss rail + CoachByline
│        WHY THIS PLAN                         │
│   Twelve weeks to your 10K. The work is in   │
│   holding your easy days easy — that's where │
│   the speed actually comes from.             │
└─────────────────────────────────────────────┘
```

**Structure:** identical shell to §24 — `--card` bg, `1px --line` border, `--radius-lg`, 3px `--moss` left rail at `left: 8px`, padding `14px 16px 14px 19px`. Eyebrow is always `<CoachByline color="moss" role="Why this plan" />` (model output → byline required). Body: `14px 400 --ink-2`, line-height 1.6.

**Provenance:** always genuine model output (`meta.plan_intro`, Haiku). Never render rule-engine or hand-authored copy through this card.

**Where it renders:** the generation preview (`GeneratePlanScreen`) and the top of the saved Plan screen (`DashboardClient → PlanScreen`, above the §24 "This week" card). Single field, two read sites; persists in `meta.plan_intro` across save/reload.

**Source:** the field is set in `app/api/generate-plan/route.ts` (free branch, first-plan only) via `lib/ai/freeIntro.ts` — **not** the enricher. Silent fallback (ADR-006): on any AI failure the field is simply absent and the card doesn't render.

Reference: `components/shared/PlanIntroCard.tsx`

---

### 25. ZoneRings

Brand-mark-as-data-display. The four concentric rings of the Zonna logo each represent one HR zone bucket for the week — Z1 outer through Z4-5 inner — arc-filled to the % time the runner spent in that zone. The moss centre dot is brand-constant; it never reflects data. The logo becomes functional UI on a single screen (Coach), localised on purpose so the brand mark elsewhere (login, OG cards, marketing) stays stable.

**Live (paid/trial + ≥1 analysed run):**

```
┌─────────────────────────────────────────────┐
│  THIS WEEK IN ZONES        across 3 runs    │
│                                             │
│             ╭─── Z1 ───╮                    │
│            ╱ ╭── Z2 ──╮ ╲                   │
│           │ │ ╭─Z3─╮ │ │                    │
│           │ │ │ ● │ │ │   ← --moss centre   │
│            ╲ ╰────╯ ╱                       │
│             ╰──────╯                        │
│                                             │
│   Z1     Z2     Z3     Z4-5                 │
│   8%    62%    22%      8%                  │
└─────────────────────────────────────────────┘
```

**Pending / locked / skeleton:** all three render the same ring geometry with no arc fill — the logo silhouette is preserved at every state. Pending uses `--card` background with the moss dot muted; locked uses `--bg-soft` + an "Unlock view →" moss text link; the skeleton is the loading shell used during the brief window between completion and `run_analysis` row landing.

**Structure:**
- Background: `--card` (live/pending) or `--bg-soft` (locked); border `1px solid --line`; radius `var(--radius-lg)`; padding `20px`
- Eyebrow row: `10px 700 --mute uppercase 0.08em` left, meta `10px 400 --mute` right (live only)
- SVG: 160×160 viewBox, centred. Four rings, stroke width `9`, gap `4` between adjacent rings. Track stroke `--line`. Coloured arc starts at 12 o'clock, grows clockwise, `strokeLinecap: round`
- Centre dot: `r=7`, fill `--moss` (live) or `--mute` 0.4 opacity (pending/locked)
- Numeric strip (live only): 4-up flex, each cell `9px 700 colour uppercase 0.10em` label above `15px 700 --ink tabular-nums` value (small `--mute` "%" trailing)

**Ring → zone → colour mapping** (consistent with Pattern 21 ZoneBar):

| Ring  | Zone  | Colour token |
|-------|-------|--------------|
| Outer | Z1    | `--s-recov`  |
| Next  | Z2    | `--s-easy`   |
| Next  | Z3    | `--s-quality`|
| Inner | Z4-5  | `--s-inter`  |

**Why arc-fill, not stroke-thickness:** thickness-as-percentage distorts the brand mark's silhouette (a low-Z1-time week would have a noticeably "thinner" outer ring). Arc-fill keeps every ring's shape intact and only the *coverage* varies. The mark stays identifiable at any data shape.

**Why Z1 outer, Z4-5 inner:** the majority of a healthy training week should sit in Z1/Z2. Putting easier zones on the outside means the visually-dominant rings reflect the right way to train, and matches the brand mark's natural emphasis on its outer geometry.

**Data source:**
- Live percentages from `run_analysis.hr_pct_z1` / `z2` / `z3` / `z4_5` — load-km weighted across the week's completed analysed runs (same weighting as Pattern 11's discipline score, so the two never disagree about which session weighed what).
- Columns added in migration `20260527_run_analysis_zone_histogram.sql` (mirrors the histogram from `strava_activities` with a backfill from historical rows).
- Coach screen is paid-gated at the screen level — only live/pending/skeleton states render on Coach; no locked state needed there.

**Props (discriminated union):**
```tsx
// Live (default — state omitted ⇒ live)
{ state?: 'live'; label?: string; pctByZone: { z1: number; z2: number; z3: number; z45: number }; meta?: string }
// Pending
{ state: 'pending'; label?: string }
// Locked
{ state: 'locked'; label?: string; onUpgrade?: () => void }
```

`label` defaults to `'This week in zones'` across all states.

**Tradeoff explicitly accepted:** turning the brand mark into a data display means the logo shape-shifts user-to-user on the Coach screen. The mark elsewhere stays static. Two presences for one mark — a brand-consistency cost that's localised to one screen on purpose.

Reference: `components/shared/ZoneRings.tsx`. Integration: `app/dashboard/DashboardClient.tsx` → `CoachScreen` (below the Stats 2×2 grid, Pattern 19).

---

### 29. TrendCard

Multi-month aerobic trend card. Shows how avg HR on same-effort long runs has changed over a window (default 6 months). The metric pair is formula-derived; the gloss sentence is model-written (CoachByline + 3px moss left rail). Two-metric variant of Pattern 11 (RestraintCard).

**Four states:**

```
LIVE:
┌─────────────────────────────────────────────┐
│  AEROBIC TREND     across 14 long runs · 6w  │  ← eyebrow
│                                              │
│  166          →         149                  │  ← 44px 800 tabular-nums
│  Feb avg                now                  │  ← 13px 400 --mute
│                                              │
│ ▌ [K✦] Kit                                   │  ← 3px moss rail + CoachByline
│ ▌      AEROBIC TREND                         │
│ ▌                                            │
│ ▌ Long run at 5:40/km. Easy is easier        │  ← 13px 400 --ink-2 AI gloss
│ ▌ than it was.                               │
└─────────────────────────────────────────────┘

PENDING (no series yet):
  with `progress` (COACH-TREND-PENDING-01, 2026-10-30): "4 of 6" at 44px/800 --ink, a strip of `needRuns` segments
  (--moss filled, --bg-soft empty), and the founder-approved sentence. Without `progress` (a failed readiness read):
  muted —/— metrics, as before, never "0 of 6". Tap opens the explanation sheet.

STEADY (series exists, |HR change| < MIN_HR_DELTA_BPM) — COACH-TREND-PENDING-01, Coaching Board 2026-10-30:
  "142 → 141 bpm" at 44px/800 --ink, arrow and unit --mute. "Steady since August, across 9 easy runs. A change under
  4 bpm is noise, so I am not calling it yet." No colour, no up/down word. A pace change ≥ TREND_PACE_CONFOUND_SEC_PER_KM
  is stated plainly ("You were running X, now Y."): steady HR at a faster pace is progress and must not be hidden.

LOCKED (free tier):
  --bg-soft, muted —/—, "The receipt for your easy days.", moss CTA "Unlock trend →"

SKELETON:
  shimmer placeholders matching live shape, <CoachByline working /> pulsing.
```

**Behavioural design:**
- Count-up animation (ease-out cubic, 600ms) on both HR values at first mount — makes the data feel earned, not loaded
- Gloss fades in (200ms) after count-up completes
- Tap anywhere → slide-up explanation sheet (Pattern 19 keyframes)
- No chart — two numbers, one sentence. The brand constraint is the feature.

**Provenance (critical):**
- Numbers → formula-derived → **no AIMark** on the metric pair
- Gloss sentence → model-written → `<CoachByline color="moss" role="Aerobic trend" />` + 3px moss left rail on the AI section only
- Rail starts at the border dividing the metric pair from the AI section — not over the numbers

**Placement on Coach (CO-ONE):** numbers-only via `glossless` prop. The gloss + CoachByline are stripped so Coach carries exactly one Kit voice (the consolidated read at the top). Trend interpretation folds into that read as a templated sentence ("Easy is easier than it was — 166 down to 149 since Feb.") when the trend engine returns a live gloss. Off-Coach (any future surface), the gloss path remains available — `glossless` is opt-in.

**Tier-divergent header:**
```tsx
// TIER-DIVERGENT — FREE:  locked state, upgrade CTA, hand-authored body
//                  PAID:  live/pending/skeleton states, AI gloss for live
//                  CO-ONE: pass `glossless` on Coach to suppress the AI section
```

**Props (discriminated union):**
```tsx
{ state: 'live';     earlierMonth, earlierHr, nowHr, cohortSize, windowMonths, gloss?, glossless? }
{ state: 'pending'  }
{ state: 'locked';   onUpgrade? }
{ state: 'skeleton' }
```

**Empty-state rule:** pending renders the card body (educates the user); locked renders the locked shell. Neither hides the card entirely — the slot has value even before the signal arrives. The live card silently suppresses when `hrIsTrending === false` (pending instead of live) so noisy non-trends never surface.

Reference: `components/shared/TrendCard.tsx`. Route: `GET /api/coaching/trend?include_gloss=true`. Prompt: `lib/ai/prompts/aerobicTrend.ts`.

### 26. Voice Anchor Strip

Single-line moss anchor — no card chrome, no border, no eyebrow. Used on the Today screen in place of the (now retired) Today RestraintCard slot. Earns presence through typography weight and the moss colour, not surface chrome.

```
   Hold the zone.
```

**Source:** `BRAND.voiceAnchor` (`lib/brand.ts` → `"Hold the zone."`). Never hardcoded.

**Structure:**
- Padding `18px 16px 0` (sits between the wordmark row and the session card; aligns to the same 16px horizontal gutter)
- Typography: `13px 600 --moss`, letter-spacing `-0.005em`, line-height `1.3`
- No background, no border, no card

**Why no card:** Today is about *today*; the brand line is anchor, not metric. Wrapping it in card chrome would imply a measurement. The unboxed moss line reads as voice — Kit speaking, not Kit measuring.

**Rules:**
- Not over a finished or skipped session (TODAY-DONE-STATE-01, TODAY-SKIPPED-TENSE-01): there is no zone left to hold.
- Single screen only (Today). On Coach the metric does the same job through Pattern 25 ZoneRings; doubling the voice line would be noise.
- Never combine with other copy on the same row — the line has to breathe.
- Always uses `BRAND.voiceAnchor`. Don't rephrase. If the anchor string changes, every surface picks up the new value at once.

Reference: `app/dashboard/DashboardClient.tsx` → `TodayScreen` (ZONE-VIS-02 block, replacing the prior RestraintCard wrapper).

---

### 27. NotificationBell

The bell affordance for the notification inbox (NOTIF-01). Lives top-right on the Today screen's wordmark row — home is where users land, and the most frequent push (daily training) already deep-links to Today. A bell icon is justified under "no icons unless they carry unique meaning": it's the universally-understood notifications affordance with no compact text equivalent. ⚠️ **That rule is now ICON-RULE-01** — "unique meaning" was the whole test until 2026-09-22, when the board added a second, narrower gate for FINDING on long lists. The bell still qualifies under the first.

```
ZONNA ●                         🔔 ●     ← moss unread dot, top-right of glyph
```

**Structure:**
- 44×44 tap target (iOS HIG); 22px stroke-bell glyph, `--ink-2` stroke.
- Unread indicator: `8px --moss` dot, `1.5px solid --bg` ring so it reads cleanly over the glyph. **No number badge** — calm over count ("calm guidance, not alerts").
- On the wordmark row, wrap in a `margin: -11px -10px -11px 0` box so the 44px target doesn't balloon the row height.

**Rules:**
- **Paid/trial only.** Free users can't have notifications — render nothing (`hasPaidAccess && onOpenNotifications`).
- Unread count is owned by `DashboardClient` (fetched at load, refreshed on app-resume via `visibilitychange`); opening the inbox optimistically zeroes it.

Reference: `components/shared/NotificationBell.tsx`.

---

### 28. NotificationRow

One row in the notification inbox. Read-only delivery record — the *envelope*, not the AI content surface.

```
┌─────────────────────────────────────────────┐
│ ▌ PLAN ADJUSTED                     2h ago ● │  ← rail-coloured eyebrow · time · unread dot
│   Plan's been shifted.                      │  ← title (bold)
│   Thursday's long run moved to Saturday.    │  ← body (muted, 2-line clamp)
└─────────────────────────────────────────────┘
```

**Structure:**
- Standalone card: `--card`, `1px solid --line`, `var(--radius-lg)`, padding `13px 16px 14px 18px` (extra left clears the rail), min-height 64px. 8px gap between rows; grouped under SectionLabels (`Today` / `Earlier`).
- **3px left rail — two-colour system:** `--warn` for `plan_adjustment` (design system reserves warn for coaching/adjustment surfaces), `--moss` for every other type (Kit's voice).
- Eyebrow: short type label, `10px 700 uppercase 0.08em`, in the rail colour. Map: `daily_training`→"Today's session", `weekly_report`→"Your week", `trial_insight`→"Kit noticed", `run_feedback`→"Run logged", `plan_adjustment`→"Plan adjusted".
- Title: `13px 600` — `--ink` unread, `--mute` read. Body: `12px 400 --mute`, 2-line clamp. Time: `11px --mute-2`. Unread dot: `8px --moss`.

**Provenance rule (deliberate):** rows carry **NO AIMark / CoachByline**. Most copy is rule/hand-authored, and the deep-link target (Coach, Session detail) already carries the proper byline (§16/§16b). Marking rows would violate provenance honesty and add noise.

**NotificationsScreen** (inline in `DashboardClient`): back arrow top-left → Today; `ScreenHeader title="Notifications"`; Today/Earlier `SectionLabel` groups; static skeleton rows while loading (no spinner, matches existing skeletons); Pattern 8 empty state ("Nothing from Kit yet."). Opening marks all rows read (clears the bell); loaded rows keep their unread styling for the current view.

Reference: `components/shared/NotificationRow.tsx`; `DashboardClient.tsx` → `NotificationsScreen`.

---

### 28a. The unmatched-run prompt (`RUN-UNMATCHED-PROMPT-01`, Design Board 2026-12-07)

When a run reaches the matcher and cannot be linked, but a session sat close enough to be the plausible one, the
runner gets **one** prompt that opens that session. The session screen's existing one-tap match does the logging.
No new screen, no new control.

**When:** reason `below_threshold` only, and only when a planned, not-yet-completed session sits on the run's day
or up to `UNMATCHED_PROMPT.days_after` days after it with a match reason of day, distance or duration. Heart rate
alone (*effort match*) never qualifies: every easy or long session earns it under 155 bpm, so it would make every
extra run with a watch plausible. The day is the runner's local day. **Not** for runs before the plan, without a
plan, for a run already logged, for a run older than `UNMATCHED_PROMPT.max_age_hours` (a reinstall reposts 30
days), or for free runners (their runs never reach the matcher). A run that links after it was prompted clears
the prompt and gets no second push.

**Why "same day or after", never before:** the picker's link pool holds runs from up to five days before a past
session and none after it (`isInLinkPool`), so a session earlier than the run could not show it. The prompt opens
only a screen that can finish the job.

**How loud:** push + inbox row (eyebrow *"Run to log"*, `--moss` rail) while the run is fresh (ended within
`UNMATCHED_PROMPT.fresh_hours`); inbox row only after that. At most one per runner per
`UNMATCHED_PROMPT.per_runner_window_hours`, never twice for one run. Freshness, not clock-time quiet hours: a run
that syncs hours later is no longer a moment, and it keeps prompts out of the night without a timezone.

**Never** name what did not match (*"longer than Friday's 6 km"*): it judges the run before the runner has said how
it felt (Collins, LOST; reopens if the link rate does not move).

Reference: `lib/analysis/unmatchedPrompt.ts`; `docs/decisions/design-2026-12-07-run-unmatched-prompt-01.md`.

---

### 30. PullToRefresh

The dashboard's manual refresh gesture (PTR-01). Wraps the single dashboard scroll container so all four primary screens (Today / Plan / Coach / Me) share one implementation. Honest use case: the post-run window — pull to force a HealthKit sync + re-fetch so a just-finished run's verdict appears without backgrounding the app.

```
        ●                              ← neutral moss dot, pulses while refreshing
   ─────────────                       ← revealed gap (content translated down)
   Up to date.                         ← calm, always-true confirmation on success
```

**Structure:**
- A neutral `9px --moss` **dot** in the revealed gap above the content. Opacity + scale track pull progress; past threshold it's full.
- **Refreshing state pulses** (`zonna-ptr-pulse` keyframe in `globals.css`) — never spins. This is the sanctioned substitute for the banned spinner (same rationale as `ai-mark-pulse`), **but deliberately NOT the AIMark sparkle**: a data refresh is not model output, so borrowing the AI-provenance glyph would violate provenance honesty (§16).
- Content is translated down by the (resistance-damped) pull distance; the dot lives in the gap.

**Interaction:**
- Engages only from `scrollTop <= 0`, on a predominantly **vertical, downward** drag. Axis lock releases horizontal intent so the week strip (§22) is unaffected, and releases upward drags.
- Thresholds: arm at 72px, resistance ceiling 104px, damping 0.5. State machine: `idle → pulling → armed → refreshing → done | error → idle`.
- `touchmove` is bound **non-passive** to `preventDefault` while pulling; when not pulling it early-returns and normal scroll is untouched.

**Copy (brand — restraint, not novelty):** the completion state is a **two-line beat** — `"Up to date."` over `"Nothing to chase."` — held long enough to read (1200ms), not a whisper. It points at *release* (nothing left to fetch), **never at the next assignment**: this app treats over-triers, so the caught-up state should let you put the phone down, not hand you the next task (deliberately Rory-over-Wood — release, not re-engagement). The gesture *teaches* restraint rather than manufacturing something-new-every-pull. Error (offline) is `"Couldn't refresh."` in `--mute`, **never red** (§INV-DS-005). The beat lives inside the pull affordance and retracts with the gesture — never a self-dismissing toast (N-004). Respects `prefers-reduced-motion` (static dot).

**States (Complete):** idle · pulling · armed · refreshing (pulse) · done (two-line "Up to date." / "Nothing to chase.", 1200ms) · error ("Couldn't refresh.", 1200ms) · disabled (inert during onboarding / before `appReady` / on non-primary screens).

**Ownership:** the consumer passes its existing scroll ref (so scroll-to-top on screen change keeps working) and owns `onRefresh` (resolve = success, throw = error). `PullToRefresh` is a pure gesture + indicator; it never fetches.

Reference: `components/shared/PullToRefresh.tsx`; contract at `docs/contracts/components/pull-to-refresh.md`; consumer `DashboardClient.tsx` → `handleRefresh`.

---

## Form Fields & Pickers

The canonical user-input controls. **Never build a one-off input, toggle, chip, or time entry inline** — reach for one of these. Before this section existed, the same quantities (a time, a heart rate, an effort) were collected 2–3 different ways across screens; these primitives end that drift. Each lives in `components/shared/` and uses Warm Slate tokens only.

**Match the control to the nature of the quantity** — this is the rule that decides which one to use:

| Quantity | Nature | Control |
|---|---|---|
| Free text, email, password, name, a precise number typed exactly (HR, TT distance) | Objective, typed | **TextField** |
| A bounded number the runner *estimates* (weekly volume, longest run) | Continuous but stepped | **Ruler** |
| A time — finish time, target time, duration | Objective, precise, ranged | **DurationPicker** (wheels) — **always hrs : min : sec**, see below |
| Effort / RPE | Subjective, low-precision | **RPEScale** (Pattern 13) |
| One of 2–4 mutually-exclusive modes (km/mi, sign-in/up, distance/duration) | Toggle | **SegmentedControl** |
| One (or several) of a larger set — injuries, training-age bands, benchmark type | Compact select | **Chip** |
| One of a few rich options, each earning a sentence (goal, terrain, race distance) | Single-select radio cards | **CardSelect** |
| Days of the week — a plain multi/single day pick | Fixed 7-item select | **DayGridSelector** |
| A whole training week — which days run, which is the long run | Per-day Rest/Run/Long grid | **WeekGrid** |

### Chip or CardSelect? — the deciding question (2026-09-07)

Count is not the rule, and treating it as one is what let the wizard drift. Both
controls are single-select from a small set; the table above separates them on
*"each earning a sentence"*, which is the right idea stated too softly to settle an
argument. Three questions, in order — **any one "yes" means CardSelect**:

1. **Can a reasonable runner pick the wrong option because the label alone doesn't
   tell them what it means?** A self-assessment ("Where are you right now?") can.
   An ordinal fact ("< 6 months / 2–5 years") cannot.
2. **Does the answer change the SHAPE of the plan rather than a number in it?**
   Volume moves a number. Readiness moves whether quality starts in week 3 or
   week 5. Shape-changing answers get the space to explain themselves.
3. **Is the option set a judgement rather than a measurement?** Judgements need
   the sentence; measurements read fine as bare labels.

Chip stays correct — and is *preferred* — for ordinal scales with self-evident
labels (training age), multi-select from a longer list (injuries), and binary-ish
picks (benchmark type, Sat/Sun long-run day). **Wrapping those in CardSelect is
padding**, and a screen of four cards saying "< 6 months" with nothing underneath
reads as a template, not a decision.

> **Inconsistent-on-purpose is fine. Inconsistent-by-accident is the defect.**
> The wizard deliberately runs several control idioms because it asks several
> kinds of question. What it may not do is ask two questions of the *same kind*
> two different ways — which is exactly what the inventory below exists to catch.

### Wizard step inventory — control per step, and why

The full sequence, so a new step can be placed by comparison instead of by guess.
Keep this in sync with `getStepSequence` in `GeneratePlanScreen.tsx`.

> **One sequence for every tier** (`WIZARD-PAID-INPUTS-TIER-01`, 2026-11-20). Tier shows only as a locked option, never
> as a missing step or an inline upsell.

> **A follow-up appears only where its answer changes the plan, and the predicate is the engine's**
> (`INJURY-RECENCY-01`, 2026-11-20). The screen holds no list of its own. An unticked parent forgets its answer, and a
> hidden answer is never sent.

> **A step's copy may not re-ask another step's question** (`WIZARD-HARD-SESSION-OVERLAP-01`, 2026-12-15). Three
> steps touch hard sessions and each has one job: `recent-quality` asks what you DID (timing), `your-level` offers
> what the plan will GIVE (allowance), `hard-sessions` asks how you ARE with them (temperament). Copy that drifts
> into a neighbour's job reads as the same question twice, which is what the founder hit on a device.

| Step | Question | Control | Why |
|---|---|---|---|
| `distance` | How far? | **CardSelect** (tile) | Judgement, and each option carries a distance + lock state |
| `race-details` | Race name / date | **TextField** | Objective, typed |
| `goal` | What matters most? | **CardSelect** | Judgement — "finish" vs "time" reframes the whole plan |
| `target-time` | What's the target? | **DurationPicker** | A time |
| `teach-easy` | *(interstitial)* | **Interstitial** | Teaching seam, no input |
| `weekly-volume` | How much are you running now? | **Ruler** | Bounded estimate, stepped |
| `longest-run` | Longest run in six weeks? | **Ruler** | Bounded estimate, stepped |
| `training-age` | How long have you been at this? | **Chip** | Ordinal scale, labels self-evident — Q1/Q2/Q3 all "no" |
| `recent-quality` | Been doing the hard stuff? | **CardSelect** | **Q1 and Q2 both "yes"** — a self-assessment that gates §89/§91 quality onset |
| `your-level` | Where are you right now? | **CardSelect** | Self-assessment, carries a recommendation and an override warning |
| `birth-year` | What year were you born? | **WheelPicker** + **Chip** *I'd rather not say* | A bounded number from a long ordered list; answered or declined, never skipped (`PROFILE-BIRTH-YEAR-REQUIRED-01`) |
| `benchmark` | Recent race result? | **Chip** + **TextField** + **DurationPicker** | Type is a binary pick; the result is typed |
| `teach-easy-day` | *(interstitial)* | **Interstitial** | Teaching seam |
| `your-week` | Which days do you run? | **WeekGrid** | A whole week, not a list |
| `weekday-ceiling` | How long on a weekday? | **Chip** | Ordinal minutes, labels self-evident |
| `hard-sessions` | You and hard sessions | **CardSelect** | Judgement about self |
| `terrain` | Where do you run? | **CardSelect** | Judgement; trail and mixed add one effort-leads note, sessions unchanged |
| `injuries` | Anything to flag? | **Chip** (multi), then **Chip** (single) per follow-up | Multi-select from a longer list. *"Back: when did it last flare up?"* (and plantar fasciitis) sits under its own named label, evaluated per chip as if it were the only chip ticked. Optional; no answer means current |

**`recent-quality` was the one miss**, corrected 2026-09-07. It shipped as three
bare chips — *Mostly easy / Here and there / Most weeks* — while `your-level`, the
very next step and the same kind of question, got the full card treatment. It is
also the highest-stakes answer in the wizard: it is the demonstrated-readiness
signal §89 gates on, so a careless tap moves the runner's first quality session by
two weeks. That is the definition of a Q1+Q2 "yes".

**The labels stay neutral descriptions of past practice** — recognition, never an
unlock. No option may be phrased as a reward, a tier, or a thing to qualify for
(standing SLT framing guardrail; see the `RECENT_QUALITY_CHIPS` note in
`GeneratePlanScreen.tsx`). The sub-lines describe what the runner has *been doing*,
past tense, and nothing describes what they get for it.

### Inline error (`components/shared/InlineError.tsx`) *(Design Board 2026-10-16, `INLINE-ERROR-OWNER-01`)*

**The one-line error message under an action** — *"Could not save that change. Try again."* — on every
surface. `role="alert"`, Inter 14px / 400 / line-height 1.5, **`--danger-strong`**, `align` left by
default (`'center'` only where the action above it is full-width and centred, e.g. the wizard save
bar). `style` takes spacing only; type and colour are the component's.

🔴 **Why one owner.** Six hand-written copies existed (change card, readiness card, Adjust sheet, wizard
save bar, redeem code, Update Paces), three added the same day, and they had split on colour. **Measured
(computed contrast):** plain `--danger` is **4.36:1 on `--bg-soft` and 4.46:1 on `--warn-bg`**, failing
AA at 14px; `--danger-strong` passes on all four grounds (5.61 `--bg` · 5.27 `--bg-soft` · 5.38
`--warn-bg` · 6.38 `--card`). It is the token `DANGER-TEXT-CONTRAST-01` minted for error text.

⚠️ **Not `FieldReadback alert`.** That is a field's VALUE slot showing a refusal, at the readback's weight
(600). This is a message under the actions (400). Same colour, different job. Boxed error pills (an error
in a `--bg-soft` pill: `RaceResultSheet`, `PostRaceReshapeCard`) are a different shape and **not** ruled
here.

**Check:** `components/shared/inlineError.markup.test.ts` renders it, and fails if any tracked `.tsx`
outside the named owners writes its own `role="alert"`.

### TextField (`components/shared/TextField.tsx`)

The single text/number/email/password/date input. Two rules are enforced inside it so they can never regress:
1. **`fontSize` is locked at 16px.** iOS zooms any focused input below 16px and the `maximum-scale=1` viewport then traps the user zoomed in. This is not negotiable per-field — the primitive owns it.
2. **Warm Slate tokens only** — `--bg-soft` fill, `--line` border, `--ink` text, `--radius-md` radius. No legacy System-B aliases.

- Optional `unit` prop renders a right-aligned suffix *inside* the field (e.g. "bpm") — use this instead of an absolutely-positioned span. Unit is a suffix, never a placeholder.
- `readOnly` switches to `--bg`/`--mute` and a default cursor (e.g. the Profile email).
- Wrap with a `labelStyle` eyebrow above; the field carries no label itself.

```tsx
<TextField type="number" inputMode="numeric" unit="bpm" placeholder="188" value={mhr} onChange={setMhr} />
```

There is no separate "NumberStepper" — a numeric value is a `TextField type="number"` with a `unit`. The only +/− stepper is DurationPicker (time).

### A date field reads its value back in full, including the weekday *(Design Board 2026-10-09, `WIZARD-WEEKDAY-CONFIRM-01`)*

**A native date input shows the runner their keystrokes, not their decision.** `type="date"` renders `20/06/2027` and never says *Sunday* — and the weekday is the half of a race date that actually shapes the plan, because every long run is placed backwards from it.

**The pattern.** Immediately under the input, when a value is set:

```
RACE DATE                                ← FieldLabel, 11px uppercase --mute
[ 20/06/2027 ]                           ← TextField type="date"
Race day: Sunday 20 June.                ← the READBACK — 14px / 600 / --ink
Date locks the plan length. Everything   ← the REASON — FIELD_HINT, 12px / 400 / --mute
works backwards from here.
```

| Rule | Why |
|---|---|
| **The readback sits closest to the input, the reason below it** | the thing that changed when you typed is adjacent to where you typed |
| **Hierarchy comes from WEIGHT AND COLOUR, never size** | 14px against 12px is a 1.17× step; the readback is distinguished by `600`/`--ink` against `400`/`--mute`. ⚠️ A 13px-against-12px version was rejected: *"a difference too small to read as hierarchy and too large to be nothing"* is the same 1.02× failure measured twice in this repo |
| **The string comes from `formatDate(iso, 'weekday-long')`** | ADR-015 / INV-FMT-001 — `lib/format.ts` is the sole owner of every date string. **Never `toLocaleDateString` in a component.** The style already existed; no new formatter was written |
| **Empty renders NOTHING** | `formatDate` returns `null` on a missing or unparseable value, which is also the empty state. Rendering an empty element leaves its margin behind and reads as a layout bug. ⚠️ Not hypothetical: the wizard restores `raceDate` from `zona_wizard_draft` in sessionStorage, so a corrupt draft is a real path |
| **It is a readback, NOT a confirmation** | see the kill below |
| **A race date also reads back the plan's length, or refuses early** *(Design Board 2026-12-11, `SHORT-RUNWAY-HANDLING-01`)* | Same element, second sentence: *"Race day: Sunday 25 April. 19 weeks of training from Monday 14 December."* The count comes from `raceDateRunway` (§76's `calcPlanLength`), and, beyond the plan's cap, counts the foundation weeks the engine adds by itself (amended 2026-12-12, `FOUNDATION-AT-DATE-STEP-01`). Below §44's block, or in the past, the slot becomes the `alert` refusal and Continue and submit both stop. The refusal names a **date** (*"Pick a race on or after Monday 22 February"*), never a week count, because §44 counts one week fewer than the plan does. **No verdict between block and ok:** the Coaching Board ruled that band fine for finish goals, and the goal is not yet known here |
| **A long runway asks the foundation question at the race date** *(Design Board 2026-12-12, `FOUNDATION-AT-DATE-STEP-01`)* | When the gap before the plan is the runner's choice (`raceDateRunway` → `long`, gap over 28 days), the readback says *"Training starts Monday D, N weeks from now."* and two `CardSelect` rows follow under *Before it starts*: *Add a Foundation Block* (*"3 weeks of easy runs first. No pressure."*) and *Start the plan as-is*. **Nothing is preselected**: in production a third of runners chose the other way. Continue and submit both wait for an answer, and the answer is sent as `foundation_decision` (`FOUNDATION_DECISIONS`, `add` or `skip`). It replaces the sheet over the plan reveal. Guarded by `lib/plan/raceDateRunway.test.ts` (the counts against the engine for both answers, the wiring, no sheet). |

🔴 **WHAT IS DON'T SHIP, PERMANENTLY: a weekday confirmation.** *"You've picked a Tuesday. Is that right?"* measured a **37.5% fire rate**, and the two most common race weekdays among live plans are **Saturday (12)** and **Sunday (13)** — so a confirm interrupts a third of runners to tell them something that is almost always correct, and one live plan is named *"Parkrun"*, whose runner knows exactly which day it is. **The board ruled on SEEN, not CONFIRMED.** No prompt, no modal (Wood's standing kill-threat), no step. Held mechanically by `lib/ui/raceDateReadback.test.ts`, which asserts the kill as well as the ship.

⚠️ **The reason is NOT traded for the readback** (Silvanto's amendment, verbatim): *"we have traded a reason for a readback. Both, or the readback goes somewhere else."* Both render, in that order, and the order is asserted.

**Implementation:** `FieldReadback` in `components/shared/FieldText.tsx`, beside `FieldNote` and `FieldLabel`. It is body text carrying a value, **not a fourth micro-label role** — no tracking, no uppercase, so `MICRO_LABELS` stays closed at three (MICRO-LABEL-DRIFT-01). ✅ **Generalised 2026-10-16 on its second use** (`BENCHMARK-INPUT-01`, below), exactly as this line said to: the three were moved out of the wizard unchanged.

### Benchmark entry — one component, and every value read back *(Design Board 2026-10-16, `BENCHMARK-INPUT-01`)*

**`components/shared/BenchmarkFields.tsx` is the only benchmark entry**, on the Generate Plan wizard **and** Update Paces (Me → Set benchmark). Both screens used the same three controls as two copies, and they had drifted: chip label, time-trial instruction, label weight, no run date on Update Paces, and **the wizard's TT box opened the NUMERIC keyboard, which on iPhone has no decimal point, so 7.1 km could not be typed.**

| Field | Control | Read back as |
|---|---|---|
| Recent race result / 30-min time trial | `Chip` pair | — |
| Race distance | `Chip` row, from `BENCHMARK_DISTANCES` (`lib/plan/benchmarkCheck.ts`) | — |
| Finish time | `DurationPicker` (hrs : min : sec) | **`5K in 25:20 · 5:04/km`**, then *"Your whole race, start to finish. Not your pace."* |
| Distance in 30 min | `TextField`, **`inputMode="decimal"`**, `unit="km"` | **`5.4 km in 30 min · 5:33/km`**, the runner's own decimals |
| When did you run this? | `TextField type="date"`, **or** the `Chip` *I don't remember* | the consequence line when declared |

- 🔴 **Why the pace half of the readback.** A runner typed 5:04, their pace, as a 5K finish time; nothing on the screen disagreed and the plan was priced at VDOT 253.7. Read back, that entry says `5K in 5:04 · 1:01/km`. **A runner knows their own pace on sight.** Composed by `formatBenchmarkReadback` (`lib/format.ts`, ADR-015).
- **An impossible value replaces the readback in the same slot** — `FieldReadback alert`, `--danger`, `role="alert"` — with the §55 Amendment 1 sentence (*"Bit quick for a human. Enter your finish time."*). **No modal, no confirmation step** (`WIZARD-WEEKDAY-CONFIRM-01 (a)` is a permanent kill). Submit is disabled by `benchmarkProblem`, the **same** function the server runs.
- ⚖️ **Not a Ruler.** Considered at the founder's suggestion and declined: a Ruler snaps to steps, and at 0.1 km over 3–9 km a stop is ~5.7 px wide on a 375 px phone. The founder's own constraint — *7.1 km is not 7 km* — is the reason. A km + tenths **wheel** stays open, pending a device (Collins).
- **A question the engine prices is answered or declared** *(Design Board 2026-11-20, `BENCHMARK-DATE-REQUIRED-01` + `PROFILE-BIRTH-YEAR-REQUIRED-01`, built 2026-12-07)*. The field offers an in-place decline (`Chip`, never a modal), and the decline shows its cost on the step in one quiet line. A typed answer and a decline clear each other. The decline is **recorded** (`benchmark_date_unknown`, `age_declined`), so every blank in a new plan is one the runner chose. Copy lives in `BENCHMARK_DATE_UNKNOWN_COPY` (`benchmarkCheck.ts`) and `BIRTH_YEAR_DECLINE` (`lib/plan/hrSaveResolution.ts`).
  - **Every exit from the step takes the same gate**, not only the field: `Continue`, *Not sure, continue* (it keeps the answer, so it gates too), submit (a restored draft can land past the step), and the native estimate confirm, which posts `estimate` rather than a silent blank.
  - **A wheel records nothing it was not moved to.** An untouched `WheelPicker` shows a year and has recorded none; `Continue` waits for the wheel to move or the decline.
  - **Check:** `lib/ui/wizardAnswerOrDeclare.test.ts` (each exit, bounded to its own function or step) and `lib/plan/wizardShape.ts` rules `AGE_ANSWER` / `BENCHMARK_DATE_ANSWER`, which hold the golden corpus to the same shape.
- **The host builds nothing by hand.** `benchmarkFromFields` is the one builder; the hand-written copies had drifted (the wizard dropped a seconds-only time its own gate accepted).
- **Check:** `lib/plan/benchmarkCheck.test.ts` — both screens render `<BenchmarkFields>` and define no distance list, label or benchmark of their own; the TT field is `decimal`; the readback cases including the live typo. Falsified: `inputMode="numeric"`, removing the Update Paces gate, and a hand-built benchmark each go red.

### DurationPicker (`components/shared/DurationPicker.tsx`)

The canonical time entry — scroll **wheels** (hrs : min : sec), no keyboard, no format-guessing, no zoom. **Always hrs : min : sec** — the `showSeconds` prop was **deleted** (`TIME-INPUT-SECONDS-01`, 2026-09-25): every time field collects seconds, benchmark and target times included. This line said *"Target/benchmark times stay HH:MM"* until 2026-10-16, a year after that stopped being true. `showHours={false}` drops the hours column for a **minutes:seconds** picker and runs the minutes wheel `0..maxMins` (default 90) so a slow 10K past 59 min is still reachable — used by the **5K/10K time-trial result** (RecalibrationEntryScreen). Composes `WheelPicker` columns internally; its public API (`hours`/`mins`/`secs` + `on*Change`, `maxHours`, `showHours`, `maxMins`) means callers never hand-roll a time control. **Every time/duration control in the app goes through it** (FORMS-PRIM-01): wizard target time, benchmark, race finish (RaceResultSheet), manual run log (DashboardClient), and the time-trial result. There is no bespoke hrs/min/sec stepper left.

- Anchor it: pre-fill from a known value (e.g. the plan's goal time) so most users *nudge* rather than spin from zero — the power of defaults applied to the highest-emotion input.

```tsx
<DurationPicker hours={h} mins={m} secs={s} onHoursChange={setH} onMinsChange={setM} onSecsChange={setS} />
```

### WheelPicker (`components/shared/WheelPicker.tsx`)

The atom behind DurationPicker — one scroll-snap wheel column over a list of numbers. iOS-style: drag the strip, the value under the centre band is selected. Controlled (`values`, `value`, `onChange`, optional `format`, `rowHeight`, `visibleRows`). Scroll↔index math is pure in `WheelPicker.logic.ts` (node-tested); the loop between "scroll settles → onChange" and "value changes → scroll to it" is broken by suppressing the settle during a programmatic scroll and only re-scrolling when the strip isn't already there.

- **Reach for `DurationPicker` for time**, not this directly. Use `WheelPicker` alone only for a genuinely one-off single-wheel numeric where a Ruler (drag) or Chip (discrete set) is the wrong feel.
- The centre band is the only affordance; the scroll track is hidden via `.wheel-scroll` in `globals.css`.

### SegmentedControl (`components/shared/SegmentedControl.tsx`)

Contained-track toggle for 2–4 mutually-exclusive options. One idiom for login mode, km/mi, and distance/duration (previously two divergent toggle styles). Full-width by default; wrap in a fixed-width box for compact right-aligned settings rows.

```tsx
<SegmentedControl value={units} onChange={setUnits} options={[{value:'km',label:'KM'},{value:'mi',label:'MI'}]} />
```

### Micro-labels — there are THREE, and exactly three (MICRO-LABEL-DRIFT-01)

A micro-label is small tracked type. **Tracking is what makes it a label rather than body
text**, and it is the definition the gate uses.

| role | job | values | owner |
|---|---|---|---|
| **Section label** | a screen-level heading: `Your training`, `Setup`, `Careful Now` | **12px / 600 / 0.1em / uppercase** | `SectionLabel` |
| **Eyebrow** | a caption inside a card: `Effort (RPE)`, `Goal race` | **10px / 700 / 0.08em / uppercase** | `MICRO_LABELS.eyebrow` |
| **Data label** | names a value in a metric pair: `Planned`, `Actual` | **9px / 700 / 0.1em / uppercase** | `MICRO_LABELS.dataLabel` |

🔴 **MEASURED BEFORE THE RULING: 171 micro-labels, 37 files, 41 distinct combinations**,
against **one** documented value. And the documented value matched **none** of the three
things implementing it — `SectionLabel` was 12px/none/0.1em, `PlanSectionLabel` 11px/700/0.12em.
**The rule and the implementation had never met**, which is the `--surface-moss-wash` trap
at the type layer. Precedent: *"the doc/component ground mismatch is a DEFECT"* (wave 1).

⚠️ **SIX LABEL TEXTS RENDERED AT DIFFERENT VALUES, AND THAT IS WHAT KILLED EVERY ROLE
DEFENCE.** *"After the race"* at 10px and 11px. *"Hold the zone"* at 10px and 11px.
**`optional` FOUR ways.** Same word, same job, four hands.

### The back arrow floats (BACK-ARROW-FLOAT-01)

**A pushed screen's back arrow uses `FloatingBackButton`.** It is the 44px `--bg-soft`
circle from `BackButton`, unchanged, in a `position: sticky` wrapper that holds it 16px
from the scroller's top edge while the screen moves beneath it.

⚠️ **The component exists for the WRAPPER, not the floating.** `BackButton` was already
the one arrow (`UI-BACKARROW-01`) — but its **placement** was hand-written at 25 call sites
in **eight** wrapper shapes, so "make it float" had nowhere single to happen. Floating is a
property of the wrapper. Same class as `SectionLabel`: a pattern that is a local variable
cannot travel.

🥇 **The shadow is load-bearing and here is the number.** The circle's `--bg-soft` fill
against the `--card` white it scrolls over is **1.21:1**; against the screen's `--bg`
ground, **1.07:1**. The fill cannot separate the arrow from what passes beneath it. Without
`--shadow-card` the arrow is not subtle, it is **invisible**. ⚠️ "No chrome" bans *stacked*
shadows, not one documented elevation — and `--shadow-card` is documented.

⚠️ **The rest offset equals the stick offset** (both `--space-4`), so the arrow does not
jump on the first scroll event. ⚠️ **`width: fit-content`**, or a sticky full-width strip
would swallow taps meant for the content behind it.

**A CAPTIONED float is a CHIP, not a circle (BACK-ARROW-FLOAT-02).** Pass `caption` and
the wrapper gains a `--card` ground and a pill radius. 🔴 **That ground is not styling:**
`BackButton`'s captioned form is a **ghost** button — only the 44px circle carries
`--bg-soft` and the label span carries **nothing**. Floated bare, "Adjust inputs" would be
text sitting directly on whatever scrolls beneath it, which is worse than the smudge the
shadow prevents. The circle keeps its own `border: 1px solid var(--chrome-edge)`, which is
what lets it read on a card instead of melting into it at 1.21:1. ⚠️ **The uncaptioned
float stays a bare circle** — it has no label needing a ground, and giving it one would be
inventing a surface for a problem it does not have.

**A header GROUP pins with `.pinned-chrome`, not with a floating arrow
(BACK-ARROW-FLOAT-03).** Where the arrow shares its header with something the runner keeps
needing — the wizard step's `ProgressLine` — **pin the group**, do not float the arrow out
of it. Floating the arrow alone keeps the exit and lets *where am I* scroll away.

⚠️ **AND THAT IS THE PINNED BAR THE BOARD ORIGINALLY RULED, REACHED BY A DIFFERENT
ROUTE.** `ProgressLine` is a full-width 3px bar, so a group containing it is structurally a
bar rather than a hovering chip. The founder's position and the board's converged; recorded
rather than left as a coincidence.

`.pinned-chrome` is reused, never rebuilt: sticky + `--bg` ground + a border that starts
**transparent** so the header's height never changes and the first scroll is not a 1px
flinch. `useScrolledContainer` finds the real scroller.

🔴 **NOT for tiles or confirm surfaces.** `RecalibrationTile` and `ModifyPlanConfirm`
keep plain `BackButton`: they are not pushed screens and own no scroller, so `sticky` would
resolve to the page and the arrow would wander off the thing it belongs to.

🔴 **Residual hazard, named rather than solved:** `position: sticky` resolves against the
nearest ancestor with `overflow` other than `visible` — **even one that can never scroll**.
Four screens here once declared `overflow-y: auto` with no height and a header pinned to one
was never sticky at all. If a caller's scroller is fake the arrow silently stops floating and
**nothing goes red**. `stickyScroller.test.ts` guards the wrappers; it cannot guard intent.

### The brand stamp is an eyebrow (MICRO-LABEL-BRAND-STAMP-01)

**A locked `BRAND` string rendered as small tracked type uses `MICRO_LABELS.eyebrow`.**
The voice anchor under the wordmark, the tagline on login, the brand statement on the
founder note: all the eyebrow. **There is no brand tracking.**

🔴 **The brand's own words were the LEAST governed type in the product** — nine stamps
written nine ways, across **three trackings** (0.12em ×7, 0.14em ×2) and **four weights**
(unset/400 ×3, 500 ×2, 600 ×3, 700 ×2). The splash screen's caption under the wordmark
**inherited 400** because nobody set one.

⚠️ **Two comments asserted conformance the values contradicted** — `FounderNoteScreen`
said *"matches Pattern 10 / Pattern 17 tracking"* at 11px/0.14em, and a splash comment
said `{/* Tagline */}` above `BRAND.voiceAnchor`, which is a different locked string.
**A comment claiming canonicity is not evidence of it.**

🥇 **The ruling was already shipped in code.** `SessionCompleteCard` renders both the
voice anchor and the brand statement through `MICRO_LABELS.eyebrow`. `DOCTRINE-01`'s
registry line calling the stamp *"canonical 10px/0.14em"* predates the 0.08em
standardisation (2026-09-20, 64:17) by four months: **superseded doc, not competing
doctrine.** Corrected in place.

Gated by `microLabel.test.ts` § MICRO-LABEL-BRAND-STAMP-01, whose scanner reads an
element's **own children**, never a character budget — see the note there.

### 🔴 11px is not a level

Every 11px micro-label resolves to one of the three above. Silvanto: *"a difference too
small to read as hierarchy and too large to be nothing"* — the 1.02× step again.

### ⚠️ The doc was COMPLETED, not corrected

The documented value **is** the eyebrow and did not move. It described one level of a
three-level hierarchy, so `SectionLabel`'s 12px was never a regression against it — it was
a level the rule had not named. **That is why the veto was declined**, and the condition
under which it would have been used is on the record: *any proposal that widened the doc
to accommodate the existing 41.*

### The register

`microLabel.test.ts` holds non-conforming micro-labels as a **non-growing register**
(`SWEEP-BASELINE-01` pattern) with an arm that fails when debt is paid and the number is
not lowered. ⚠️ **It makes the debt visible and stops it growing. It does not make it
shrink**, and the ruling shipped *"the vocabulary, not the migration"* — a 37-file sweep
is not reviewable (Wroblewski).

### StatusBadge (`components/shared/StatusBadge.tsx`) — TIER-BADGE-01

**The one micro-label that reports a STATE.** Not a control and not a selection.

| | |
|---|---|
| **A BADGE** reports a state the runner is **in** | `PRO` · `GIFTED` · `PAID` (locked) · `PENDING` |
| **An EYEBROW** labels a **region** | `This week` · `Mon · Week 3` |

⚠️ **`Chip` was the wrong reuse and it is worth saying why:** `Chip` requires `onClick`
and paints a moss fill when `active`. It is for *choosing*. A tier is not chosen.

**Values are the documented Section label and may not be varied: 10px / 700 / uppercase /
0.08em.** They live in `MICRO_LABEL`. ⚠️ That is Silvanto's binding amendment, not a
preference — measured at the sitting, the app carries **36 distinct micro-label
combinations across 171 uses**, and a shared component that codified a 37th would be *"the
version that spreads"*. `MICRO-LABEL-DRIFT-01` carries the rest.

**Tone is BINARY and carries no rank.** `held` = `--moss`, `none` = `--mute`. Size, weight
and tracking are identical for every state and there is no fill (*type accent, not flood*).

> 🔴 **THE MOMENT ANY STATE IS STYLED UP RELATIVE TO ANOTHER IT BECOMES CELEBRATION**
> and the ruling is void (*Celebrating the peak week*, Wood, binding). `Free` is not a
> lesser visual than `Pro`; it is the same label in a different colour, and the colour says
> only whether access is currently **held**.

⚠️ `--warn` is coaching-only and `--danger` errors-only, so neither is available here.

**Tier vocabulary lives in `lib/tierBadge.ts`**, keyed on all five `TierReason` values —
`Record<TierReason, …>`, so a new reason fails the build rather than falling back to
"Free", which would tell someone with access that they have none. **A null reason renders
NOTHING**: defaulting would flash `FREE` at a paying subscriber on every open.

Guarded by `statusBadge.markup.test.ts` (14 arms, 7 falsified).

### Chip (`components/shared/Chip.tsx`)

Stateless select-chip for choosing from a set. Single-select (caller tracks one active value) or multi-select (caller tracks a Set). `--moss` border + `--moss-soft` fill when active. Used for race distances, injuries, benchmark type, training-age bands.

### CardSelect (`components/shared/CardSelect.tsx`)

The canonical single-choice radio card — a large tappable card with a label, optional sub-line, and a moss active state. Two layouts:

- **`row`** (default) — full-width, sub stacked under the label. For a handful of options that each earn a sentence: goal, terrain, hard-session relationship. (This is the extracted wizard-local `OptionCard`.)
- **`tile`** — grid cell, vertical, optional lock badge top-right. For a 2-column picker: race distance.

Rules:
- Stateless; the caller owns selection and wraps the options in its own grid/stack container, then maps (same idiom as `<Chip>`).
- `locked` is **visual only** (dim + `lockLabel` badge). The caller decides what a tap does when locked — e.g. the distance picker routes a locked tap to upgrade. The primitive never swallows the handler.
- **Not for a control that carries validation state** (blocked / warn, like days-per-week) — keep those bespoke. CardSelect is a plain radio card by design.
- For a compact select from a larger set (injuries) use `<Chip>`.

```tsx
<CardSelect label="Just finish." sub="Get to the line in one piece." active={goal === 'finish'} onClick={() => setGoal('finish')} />
<CardSelect layout="tile" label="Marathon" sub="42.2 km" active={dist === 42.2} locked={!paid} lockLabel="PAID" onClick={...} />
```

**Consumers** (single-select label+sub radio cards — use CardSelect, don't rebuild): the wizard goal / terrain / hard-session pickers (`GeneratePlanScreen`), and the post-race sheet's **outcome** (pb / on_target / off_target / dnf) and **maintenance-intent** (rest / tick_over / stay_sharp) pickers (`RaceResultSheet`). The sheet pickers previously carried a bespoke leading radio-dot; that was dropped in favour of CardSelect's canonical moss active state (border + `--moss-soft` fill + moss label) — the dot was redundant chrome and a source of the drift these primitives exist to kill. **The moss active state is the only "selected" affordance; do not re-add a radio dot.**

**Deliberate non-consumer — `NextGoalCard`** (`components/training/NextGoalCard.tsx`): the post-race "what's next" goal ladder looks card-shaped but is **not** a CardSelect. It's an action/nav ladder — tapping a row navigates into the wizard, there is no persistent selected state — and it's race-themed (`--s-race` rail + inline `--s-race` target time + trailing → arrow), the opposite of CardSelect's moss radio language. Folding it in would need a nav-arrow + coloured-inline-value slot used by no other consumer, which is exactly the one-off bloat CardSelect avoids. It stays bespoke.

### Which numeric control? *(Design Board 2026-09-25, `STEPPER-CONTROL-01`)*

**One table, because the routing already existed in prose and was not being read.**

| The runner… | Control |
|---|---|
| **estimates** a bounded quantity (weekly volume, longest recent run) | `Ruler` |
| enters a **time or duration** | `DurationPicker` — every one, no exceptions (`FORMS-PRIM-01`) |
| **knows** a precise number (HR, a TT distance) | **`TextField`** |
| **knows** a precise number — **the manual log's DISTANCE** | ⚠️ **`+`/`−` stepper, by founder decision.** The one documented exception; see below |
| picks from a small discrete set | `Chip` / `SegmentedControl` / `CardSelect` |

🔴 **THERE IS NO `Stepper`, AND THAT IS A RULING, NOT AN OMISSION.** One was proposed for the manual
run log's distance and **declined**: § Ruler already routes *"a precise typed number… that's
`TextField`"*, and authoring a fifth numeric control for one screen's two fields is the mis-scoping
this system has hit repeatedly. ✅ **SETTLED 2026-09-26** — see the exception below.

#### ⚠️ The one exception, recorded so the table does not argue with the product

**The manual run log keeps its `+`/`−` distance stepper.** By the table above it should be a
`TextField`, and it is not. **Founder decision, 2026-09-26** (`MANUAL-LOG-STEPPER-02`), after the
device evidence the board was waiting for arrived and he chose to keep it.

🔴 **This paragraph exists because a rule in one document and different behaviour in the code is the
`--surface-moss-wash` shape** — the next reader consults the routing table, sees a mismatch, and
"fixes" a control the founder deliberately kept. **The exception is written where the rule is.**

📐 **The accepted cost, stated not softened: 22 taps for a 21.1 km run** (`5.2` = 7, `10.5` = 15),
from zero, with no keyboard route.

⚠️ **The board's ORIGINAL reason for keeping it is void and must not be cited.** Wroblewski's bound
was *"I'd rather ship a 22-tap control that talks than a 2-tap control that traps the keyboard"* —
and `FORM-PRIMITIVES-01` found **the 22-tap control trapped the keyboard anyway**, one field below,
at 13px. The steppers survive on **preference**, not on that argument.

⚠️ **What reopens it: nothing measurable.** There is no instrumentation on the manual-log flow, so
*"do people abandon a long-run entry partway?"* cannot be answered, only argued.

⚠️ **The stepper's tap cost is accepted on the record, not overlooked** — see the exception above,
which supersedes the "declined blind, pending a device" wording that stood here until 2026-09-26.
**The device arrived and the answer was keep.** What did ship: the value is now announced (`role="spinbutton"` + `aria-valuenow`
on the readout, not the buttons) and the four legacy aliases are gone.

### Ruler (`components/shared/Ruler.tsx`)

The canonical bounded/stepped numeric input — a horizontal draggable ruler with a large value readout above (metric-pair), tick marks, and a min→max scale. For a self-reported quantity the runner *estimates* rather than knows exactly: weekly volume, longest recent run.

- **Stepped, not per-unit** (Coaching Board 2026-08-30): the value snaps to a sensible increment (weekly 5 km, longest run 1 km) so the input reads as an honest "about 35", never a false-precision 37. Bounds + step come from `GENERATION_CONFIG.WIZARD_VOLUME_RULER` — never hardcode them. Replaced the old coarse `Chip` bands, whose forced midpoints were *worse* estimates (a 25 km runner bucketed to 30). See `CoachingPrinciples §18`.
- **`value` is nullable.** Untouched → muted `–` readout, thumb resting at `restAnchor`; the runner must engage before the field counts as set. This preserves the honest-input stance — a default they blew past is not a self-report.
- **Interaction:** a transparent native `<input type="range">` is the real control (touch-drag, keyboard, screen-reader for free); the ticks/thumb/readout are painted over it. Pure math (`clamp`/`snap`/`thumbPercent`/`ticks`/`scaleLabels`) lives in `Ruler.logic.ts`, node-tested.
- **Not for a precise typed number** (HR, a TT distance you know exactly) — that's `TextField`. The Ruler is for a bounded estimate.
- Units: `unit` is a display suffix only; the Ruler operates in the wire unit (km). Per-user mi display is deferred to the ADR-015 format layer.

```tsx
<Ruler value={weeklyKm} onChange={setWeeklyKm}
  min={CFG.WEEKLY_KM_MIN} max={CFG.WEEKLY_KM_MAX} step={CFG.WEEKLY_KM_STEP}
  restAnchor={CFG.WEEKLY_KM_ANCHOR} unit="km/week" caption="Last four weeks, roughly." />
```

### DayGridSelector (`components/shared/DayGridSelector.tsx`)

The canonical Mon–Sun day-of-week selector — one row of seven 44×44 circular targets. Multi-select (which days you can't train) by default; `multiple={false}` for a single-day choice (tap-again clears). Stateless; the caller owns `value`.

- Speaks the canonical 3-letter `DayKey` (`'mon'…'sun'`, matching `lib/plan/effectiveSessions`). A caller that persists a different wire format maps at its own boundary — the wizard's `days_cannot_train` stays full-word (`'monday'`), so `GeneratePlanScreen` translates `DayKey` ⇄ full word at the call site. The primitive never emits full words.
- Owns the Mon–Sun label + order (`DAY_GRID`). Result is always returned in canonical order regardless of tap order.
- For a **2-option** day choice (Sat/Sun long-run day) use `<Chip>` — a seven-day grid is the wrong weight for two options.
- For a whole **training week** (run days + the long run in one control) use `<WeekGrid>` — the wizard's "days you can't train" was absorbed there. DayGridSelector remains the canonical control for a plain binary day pick.

```tsx
<DayGridSelector value={runDays} onChange={pickRunDays} ariaLabel="Days you run" />
```

#### Day selection — ask which days, never a count and a "can't" list (PINNED-DAYS-01, 2026-10-18)

**Ask the runner which days they CAN do, as one positive pick; the picks are the count.** A count plus a "can't" list
is the engine's shape, not the runner's, and as two controls it can state a contradiction (*"6 declared, 6 blocked"*).
- **Strength setup:** *"Which days can you lift?"*, 1–`MAX_CHOSEN_DAYS` (4). A tap past the bound is ignored and the
  note says so; nothing builds with no day picked. The sessions stay on these days (S1 Am.2).
- **Change your plan:** *"Days you run"*, 2–6, one row writing `days_available` + `days_cannot_train`. A pick with no
  weekend day is refused, because the long run is Sat or Sun; dropping the long-run day moves it to the other weekend
  day as a pending edit the runner can see. A refused tap says why, muted, under the grid.
- **The wizard** already asks this way (`WeekGrid`).
- **A refusal is stated, never silent.** An ignored tap with no line is a control that looks broken.
- **What the days cost is said where the plan is in hand, never guessed** (`STRENGTH-CHOSEN-NO-LEGS-01`, Design Board
  2026-10-19). The client cannot know which days are legal for heavy legs without the run week, so the engine's
  `legs_limited_by_run_week` note is shown on the strength *Here is what changes* screen and beneath the days for an
  existing plan, saying what they get (lighter leg work), not what they lose. Built 2026-10-19.
- **Name the day that would let legs in; never move one** (`STRENGTH-LEGS-DAY-01`, Design Board 2026-10-19). When
  the chosen days leave weeks without heavy legs, one line beneath the days (and on *Here is what changes*) names the
  single unchosen day the engine computed (`legs_day_suggestion`). Never an auto-swap. Built 2026-10-19: *"Lift on
  Tuesday after your quality run and your legs get a proper session."* (`STRENGTH_SETUP.legsDayLine`).
  **A first build says it too** (`STRENGTH-LEGS-DAY-FIRST-BUILD-01`, Design Board 2026-10-21): a first build skips
  *Here is what changes*, so its Plan readback adds the line as a second sentence in the same `FieldReadback`, only
  when the plan carries a suggestion, never on an update. Built 2026-10-21 in `strengthPlanReadback`;
  gate: `lib/ui/planChangeReadback.test.ts`.
- **A strength session is named by what it holds** (`STRENGTH-SESSION-TITLE-01`): `strengthSessionTitle(session)` is the
  one owner (*Lower body* for a full body the clock left without upper work, *Upper body and light legs* for a
  converted day). Never `STRENGTH_KIND_TITLE[kind]` at a call site. **Check:** `lib/strength-bridge/sessionTitle.test.ts`.
**Check:** `strengthSetupDays.markup.test.ts`, `lib/plan/modifyPlanRunDays.test.ts`.

### WeekGrid (`components/shared/WeekGrid.tsx`)

The keystone "your week" control — a row of seven day cells, each tapped to cycle **Rest → Run → Long** (Long weekend-only on first ship; one long across the week). Absorbs the old two scheduling steps (days-per-week + days-you-can't-train) into one tactile grid: *which* days, honestly, not *how many*, aspirationally.

- Stateless; the caller owns a `WeekPlan` (`Record<DayKey, 'rest'|'run'|'long'>`). The grid → `GeneratorInput` mapping (`days_available` = run+long count, `days_cannot_train` = rest days, `preferred_long_run_day` = the long day) is pure and node-tested in `WeekGrid.logic → weekPlanToInputs`. **This is the wizard's one engine touch** — a client-side mapping onto the existing input contract, no engine code changed.
- The long cell carries the `--s-long` accent (ties to the long-run session colour).
- First ship constrains Long to Sat/Sun (matches the current engine); weekday-long-run is a fast-follow behind the `preferred_long_run_day` widening.

### DayBudgetRows (`components/shared/DayBudgetRows.tsx`)

Same family as WeekGrid, one step later. The grid answers *which* days; this answers *how long* on each weekday the runner actually runs (UX-WIZARD-01 Stage C). Rendered on the `weekday-ceiling` substep, directly under the `MAX_WEEKDAY_CHIPS` cap — **progressive disclosure**: the chips set the weekday default in one tap; these rows refine it per day only for the runner with an uneven week.

- **Tap-to-cycle rows, not chips-per-day.** Seven chips × five weekday rows would be thirty-five controls on one calm screen. Each row cycles through the cap options (`{value,label}[]`, reusing `MAX_WEEKDAY_CHIPS` minus "No limit"), mirroring the grid's own idiom the runner learned ten seconds earlier. One line per row, `min-height: 48px` (HIG tap target).
- **Sparse model.** `DayBudgets` = `Partial<Record<DayKey, number>>`; an absent day means "same as the weekday cap", **never a budget of zero**. Cycling past the last option returns to no-override, so clearing is always one more tap.
- ⚠️ **State must live in the label, never colour alone.** An override that equals the cap once differed from "same" by moss-vs-mute only (WCAG 1.4.1) with an identical `aria-label`. `defaultLabel` is therefore a **word** ("Same"), never a duration — a duration collides with a real override of that value. The `aria-label` states which state the row is in.
- Renders nothing when no weekday is a Run day (weekend-only weeks). Caller prunes with `pruneDayBudgets(budgets, plan)` on every grid change so a day switched back to Rest drops its budget.

### RPEScale (`components/shared/RPEScale.tsx`)

See Pattern 13. The **only** effort control — the post-race sheet and the post-run reflect sheet both use it. Never reimplement a 1–10 grid inline.

### Race projections card (`components/shared/RaceTimesCard.tsx`)

Coach's race surface (variant `status`; also `anchor`/`result` in the benchmark flow). Two parts, and the hierarchy between them is the point:

- **The arc is the hero** — `was · now · goal` (`RaceProgressArcRow`), the runner's own trajectory toward *their* race (§109: remember and compare, never predict).
- **The per-distance table is reference, not headline.** When the arc is present it is **collapsed behind a tap** ("Estimated times at other distances", ▾/▴), default closed. This keeps the card reading as a coach rather than a calculator, and removes the duplication where the race-distance row echoes the arc's "now". Without an arc (benchmark/result variants, or no target race) the table is the content and stays open.
- **Ultra framing (UX-COACH-01 polish, 2026-09-13).** VDOT cannot project beyond the marathon, so an ultra's arc drops to the nearest standard distance. The box then must NOT headline a marathon time under "Your race": the eyebrow reads **"Aerobic fitness"**, the sub-line **"Marathon-equivalent"**, and the runner's race name moves into the honest caveat below the arc. Non-ultra is unchanged — the arc genuinely is at the race distance, so the eyebrow stays "Your race".
- **A benchmark is remembered, not re-estimated (`RACE-ESTIMATE-AGE-DRIFT-01`, 2026-12-11).** In the benchmark state the row at the benchmark's own distance (and the arc's "now" when the race is that distance) shows the runner's result itself, and the route's source line says its age: *"From your benchmark, N weeks old"*, plain when undated. The engine's training-pace discount never reaches this card. Owner `lib/analysis/benchmarkRaceTimes.ts`; the label is route copy, like the other states' labels.
- **All copy lives in `raceProjectionsCopy.ts`** — nothing user-facing is hardcoded in the component, which is what lets `raceProjectionHonesty.test.ts` guarantee no forward-looking claim reaches a runner.

### Legacy token migration

The form-control migration (2026-05-30) moved Login, Benchmark, and the Me-screen controls off System-B aliases (`--accent`, `--border-col`, `--input-bg`, `--text-*`, `--card-bg`, `--teal`) onto Warm Slate. `DashboardClient`'s non-control surfaces still carry bridged aliases by design (CLAUDE.md) — migrate them opportunistically when touched, never in a blind sweep of that file.

---

## LoadShape — where this week sits against your normal (A5, 2026-09-22)

**A shape, not a score.** `components/shared/LoadShape.tsx`.

```
        ┌──────────────────────────────────────┐
  track │        ████████████████        │     │   ← --moss-soft = your normal
        └──────────────────────┃───────────────┘   ← marker = this week
              0.8                    1.3
```

| | |
|---|---|
| **Band** | `LOAD_RATIO.under … LOAD_RATIO.watch` — **the same constants the coaching layer flags on.** A band drawn at numbers the engine does not use is a picture of nothing |
| **Marker** | Coloured by `loadRatioContext` (`lib/ui/loadRatioContext.ts`), the single owner of the verdict: `color` for the words, `markerColor` for this mark, so they agree in meaning while 6t-g keeps hue on marks and ink on words. **Amber above the normal, never red** (LOAD-VERDICT-RED-01). **Under normal is not a warning by default** (LOAD-SOURCE-TOTAL-01): moss *"lighter, as planned"* in a planned lighter week, neutral (`--ink-2` words, `--mute` mark) for one unplanned week, amber only after `LOAD_PICTURE_LOW_WEEKS_TO_NAME` unplanned weeks in a row |
| **Source** | `computeLoadPicture` (`lib/analysis/loadPicture.ts`): every run in the activity log over rolling 7-day windows, **not** the weekly report's linked-only trim ratio (§129). No verdict below `LOAD_PICTURE_MIN_PRIOR_WEEKS` of 4 prior weeks with running |
| **No ratio** | **No marker.** An empty track reads as "nothing measured yet"; a marker parked at 1.0 would read as "you are exactly normal", which is a claim we cannot make from no data |
| **Domain** | 0.5–1.7, clamped. A presentation choice, not a coaching threshold — it exists so the band sits centrally and an extreme week lands on the track rather than off the end |

**Why it exists.** The load ratio was rendered `1.15x` at 28px / 800, its meaning demoted
to an 11px sub-line, its explanation behind a tap. Sierra: **a number that has to be tapped
to mean anything has taught nobody anything.** The verdict is the hero now, the shape shows
where the week sits, and the ratio is evidence underneath. **The number is demoted, not
deleted.**

⚠️ **This is a RECORDED REVERSAL of "no dashboards"**, on Zhuo's distinction: the rule was
against a wall of numbers substituting for a decision, not against showing a runner their
own progress. **The limit is the whole point** — a shape answers the question; axes,
gridlines, tick labels and legends pose it. `appReviewWave4.test.ts` fails if any of those
words appears in the component.

⚠️ **Not every number becomes a shape.** The run count keeps its number (`2 of 3 runs`, since
`COACH-WEEK-FACTS-01` the foot of the same card), because it means something without a tap — which is exactly Sierra's test. **One tile changing
and one not is a distinction, and the gate asserts it so nobody "makes them consistent".**

### ✅ The easy share — the rings' headline and weekly record (`COACH-DISCIPLINE-HEADLINE-01`, built 2026-10-30)

`components/shared/EasyShare.tsx`. On Coach, above the rings when at least `COACH_EASY_SHARE_MIN_RUNS` runs this week
carry a zone split (§130); below that the rings stand alone with their own eyebrow.

```
  THIS WEEK IN ZONES                    ACROSS 4 RUNS   ← one heading (rings render `headless`)
  79%  easy                                             ← 56/800 --ink · 17/600 --moss-strong
  of this week's running sat in Zones 1–2.              ← Body 14/400 --ink-2
        ( rings )                                       ← ZoneRings, headless
  ▆ ▅ ▇ ▆ ▄ ▇ ▅ █                                       ← up to EASY_SHARE_BARS (8) weeks, this week solid
  7 weeks ago                          This week        ← 12/400 --mute
```

| | |
|---|---|
| **The number** | Ink, never a colour verdict, no target, no good/bad word (§130, Coaching Board). A quality-heavy week reads lower and that is not failure |
| **The bars** | A record (the `LoadShape` history pattern): no line, no projection, no number per bar, no peak emphasis. Always 8 slots, filled from the right; a thin week is an empty slot, never a zero |
| **Pattern 32** | AMENDED, not reversed: the killed tile restated the rings from outside them; this is the rings' own figure, inside their card, labelled as theirs |

### ✅ This week's facts — runs and strength as the load card's foot (`COACH-WEEK-FACTS-01`, Design Board 2026-10-31, built)

`components/shared/WeekFacts.tsx`. Runs and strength were two cards with two layouts, two number formats (`2/3`, `2 of 2`),
one verdict between them, and **"Sessions" counted runs only**. They are this week's facts, so they are the foot of the
load card, renamed **"This week"**, under a hairline, in one treatment. Founder approved option C from the mockups.

```
  THIS WEEK ⓘ                                       ← the load part is the button that opens the load sheet
  More than usual · bars …
  ───────────────────────────────                   ← --line hairline
  2 of 3 runs on track     2 of 2 strength          ← count 800 --ink · noun --ink-2 · verdict --fs-caption/600 hueText
  Heavier lifts from week 4.                        ← strength's next step, --fs-caption --mute, only when there is one
```

| | |
|---|---|
| **Words** | *runs*, never *sessions* (`run` when one is planned). Strength has no verdict word (none was ruled) |
| **Tap** | The facts sit **outside** the load-sheet button: tapping a count never opens an explanation of something else |
| **Order** | Coach is now read + rings · **this week** · easy run trend · **race times last** (*now before over time*, Silvanto; re-orders UX-COACH-01, priced not reversed) |

Held by `components/shared/weekFacts.markup.test.ts` (one count style for both halves, "runs" not "sessions", facts
outside the button, race times after the trend). Falsified: the old layout restored turns three arms red; one count's
style changed turns the treatment arm red.

### ✅ Every run, by zone — the runner's record of where their time went (`COACH-EFFORT-PICTURE-01`, Design Board 2026-10-31, built)

`components/shared/EffortRecord.tsx`. One column per run over the same 8 plan weeks as the easy-share record, oldest
left, this week right, each filled bottom to top with its time in Z1, Z2, Z3 and Z4–5 (the rings' colours). Founder
picked **option A (date order)** over B (grouped by kind) from `docs/decisions/coach-effort-amended.png`.

```
  EVERY RUN, BY ZONE                       16 RUNS · 8 WEEKS   ← two eyebrows
  6 of your 16 runs spent most of their time in Zone 3.          ← 17/700 --ink: a count, never a verdict hue
  ▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮                                             ← columns, 96px, gap 3px, this week's ringed in --ink
  •  •  •    •      •  •                                         ← a --s-quality dot under each run counted (§132 grey)
  6 Sept                                    This week
  ■ Z1  ■ Z2 easy  ■ Z3  ■ Z4–5
  ───────────────────────────────
  Zone 3 is the grey zone on easy days. A tempo belongs there; an easy run doesn't.
```

| | |
|---|---|
| **What counts** | Only `grey` runs (§132: Zone 3 the largest share). A `split` (interval-shaped) run and a run that completed a planned hard session are drawn but never dotted or counted |
| **Claims** | None about intent. The picture names no pattern; Kit's read may (Pro). The footer teaches the line instead of accusing |
| **Shows** | At ≥`COACH_EFFORT_MIN_RUNS` (6) runs with a split; otherwise nothing (empty means calm). No tap, no sheet |
| **Dense** | At most `EFFORT_RECORD_MAX_COLUMNS` (32) most recent runs, eyebrow *"last 32 runs"*: a column never narrower than its dot (`COACH-SIGNOFF-01`, Design Board 2026-10-31) |
| **Order** | Coach: read + rings · this week · **every run, by zone** · easy run trend · race times |

Held by `components/shared/effortRecord.markup.test.ts` and `lib/analysis/runEffort.test.ts`. Falsified: a dot on split and
planned runs, and counting split runs, each turn the count arm red.

### ✅ What Kit caught — the runner's own receipts (`COACH-KIT-CAUGHT-01`, boards 2026-10-31, built)

`components/shared/KitReceipts.tsx`, fed by `lib/ui/kitReceipts.ts` (§133). One card, two homes: **free Coach** and
the **Upgrade screen** (under the headline, above the feature list; titled *"In your trial, Kit caught"* only while a trial
runs; trial-ended and grant-ended read *"What Kit caught · last 2 weeks"*, Design Board 2026-10-31). Founder-approved mockup `docs/decisions/kit-caught-mockups.png`.

```
  WHAT KIT CAUGHT                         LAST 2 WEEKS   ← two eyebrows
  • 27 Oct, 9.5km: 43% of it in Zone 3 …                 ← 7px mark: --warn drifted / --moss held (P-01); lead 700 --ink,
  • This week: 1.65× your recent normal.                    text --fs-body --ink-2. ≤3 rows, no taps
  • 23 Oct, 6km: 100% of it in Zones 1–2.
  ───────────────────────────────                        ← optional footer (free Coach only)
  Kit's weekly read turns this into one thing to do next. That part is Pro.
  [ Get Kit · £1.84 / week ]                             ← primary Button; hidden for a paid runner
```

| | |
|---|---|
| **Receipts** | Only from owners that already say the same thing: §132 kinds, `loadRatioContext` (amber only), §133, §131. Each carries its number |
| **Zero** | The card is not drawn. Free Coach then shows Kit's free weekly insight if there is one (SLT: fallback, never beside receipts, CO-ONE), else *"Nothing yet. A run with heart rate is all Kit needs to start noticing."* |
| **Always** | The risk warning (rule-engine safety) shows whatever else does. No AIMark: nothing here is the model |
| **Free Coach order** | risk warning · receipts (or fallback) · every run, by zone (free). The locked report, the two upsell buttons and the locked race list are gone |

Held by `components/shared/kitReceipts.markup.test.ts` and `lib/ui/kitReceipts.test.ts`. Falsified: the load receipt
read from the ratio instead of the verdict, a linked tempo counted, and the buy button shown to a paid runner each turn an
arm red; mutation harness 9 of 9 killed.

### ✅ Earned line — one sentence, on its evidence (`COACH-SEEN-MOMENTS-01`, Design Board 2026-10-30)

`components/shared/EarnedLine.tsx`. A rule-based sentence shown only in the week it is earned (§131), placed directly on
the evidence that proves it. Two uses: under the easy-share headline (the bars below are the proof) and as the live trend
card's last line (the numbers above are the proof).

```
  79%  easy
  of this week's running sat in Zones 1–2.
  • Your easiest week in eight weeks.            ← EARNED_DOT_PX (6) --moss dot · Body 15/600 --ink
        ( rings )
  ▃ ▃ ▁ ▄ ▂ ▅ ▄ █                                 ← the record that proves it; "eight" = the weeks drawn
```

| | |
|---|---|
| **Colour** | The sentence is ink (6t-g: a hue is never small text). The dot is the only moss |
| **Motion** | None. No AIMark (rule-based copy, never model output) |
| **Earned, not given** | The caller decides from `lib/analysis/moments.ts`; an ordinary week draws nothing, never a placeholder |
| **Never** | A badge, a streak, a longest-run or pace record, an emphasised bar |

### ✅ The history row (`RUNKED-LOAD-VIEW-01`, Design Board 2026-10-30, built 2026-10-30)

`components/shared/LoadHistory.tsx`, under the load verdict on Coach. Built once the SLT's condition was measured and met
(5 of 6 Coach openers with 3+ weeks of runs saw a verdict). **The founder chose bars over a smooth line**: a line draws
values between weeks that never happened and smooths a planned dip into a slump. The load tile goes **full width** to hold
it, and **Sessions becomes one row** below (17/800 count, 12/600 status; superseded 2026-10-31 by the card's foot, `COACH-WEEK-FACTS-01`). Bars: the verdict's own 7-day windows
(`computeLoadPicture.history`), up to `LOAD_HISTORY_WEEKS` (8), filled from the right, leading pre-running weeks dropped;
the normal band is `normalKm × LOAD_RATIO.under…watch` on `--bg-soft`; only this week takes `lrc.markerColor`, past weeks
`--ink-2` at 0.25; ▲ under a planned lighter week plus a key. Hidden with no verdict and in race week.

```
  above your recent normal                         ← verdict first (now)
  track │      ████████████████    ┃      │        ← this week against your normal
        ▁ ▃ ▅ ▂ ▅ ▆ ▄ █                            ← up to 8 weeks of TOTAL km, normal band behind
                ▲ planned easy week, labelled
```

| | |
|---|---|
| **What a bar is** | One week's **total** distance (linked + off-plan + reported; Coaching Board 2026-10-30), never the linked-only trim ratio |
| **Never** | A line, smoothing, a forward projection, a number per bar, a score, a "fitness" or "fatigue" label, emphasis on the tallest week (PlanArc's rule) |
| **Planned easy week** | Labelled as planned, not drawn twice. **Collins lost** the planned ghost bar |
| **Colour** | Above normal amber · under normal in a planned easy week moss · under normal otherwise **neutral** (`--ink-2` words, `--mute` marker), not amber · two or more unplanned low weeks amber · on normal moss. Text by `hueText` (6t-g) |
| **Too little history** | Fewer than 3 of 4 prior weeks: the existing empty state, no bars |

**Not UX-PROGRESS-01 reopened:** that kill is on a *forward* curve, a promise. Bars of weeks already run are a record.

---

## Icons — when one earns its place (ICON-RULE-01, Design Board 2026-09-22)

> 🔴 **SUPERSEDES S6 and M-2.** S6 bounded icons to *"a label that repeats down a list"* and
> M-2 amended S6 — **but S6 was not the governing rule.** Two older ones were, and neither
> was cited at either sitting: *"Icons everywhere → text labels where space allows"*
> (§ What Not to Build) and *"no icons unless they carry unique meaning"* (quoted as
> existing doctrine in § NotificationBell). **An amendment to the wrong rule is not an
> amendment.**

**An icon must earn its place by carrying what the label cannot. Two ways, and only two.**

| | Earns it | Example |
|---|---|---|
| **1. Meaning** | The glyph says something the label does not | The **notification bell** — universally understood, no compact text equivalent. A glyph that **encodes an ordinal** (a signal-bar mark filling 1→4 for ability tiers) |
| **2. Location** | On a list of **eight or more rows**, where the job is *finding*, not *understanding* | **Me** (20 rows, 10 sections) · the **modify sheet** (8 rows, 3 groups) |

**Everything else remains "text labels where space allows."**

**Qualifies today:** Me. ~~The modify sheet~~ left at **seven rows** when PINNED-DAYS-01 merged the two day rows
(Design Board 2026-10-18): the bound stayed at eight rather than moving to fit, and the sheet's icons came off.
**Does not:** wizard steps, Plan rows, session
cards — all labelled, all short lists.

⛔ **Silvanto, binding.** One glyph per row · one size · one family · one tinted container.
**The container tint may NOT be semantic** — the app already spends **six session hues and
four phase hues**, and a second colour language competing with that is a palette regression
and the veto is live.

**Why the bound moved.** Sierra: *"the runner already knows what 'Distance units' means.
They cannot find it. Understanding and locating are different jobs, and the old rule only
covered the first."* Wroblewski: 20 rows and 10 section headers, and the row already occupies
that height — a glyph is a landmark, not density.

⚠️ **Collins, recorded, and the board agreed:** this is a **utility** ruling, not a wow
ruling. **Icons on settings rows will not make anyone tell a friend about this app.** The
thing in the competitor's screens that stops you is a **handwritten annotation over a bar
chart** (*"easier on purpose"*), which is not an icon. **Do not cite this ruling as progress
against "stand out".**

⚠️ **Icons are NOT the fix for colour-only encoding.** The app breaks its own WCAG 1.4.1
rule (*"state must live in the label, never colour alone"*) at **6 measured sites**, and the
worst of them is a **4px** dot where neither a glyph nor a label fits. That needs shape or
fill: `DESIGN-DAYDOT-CHANNEL-01`, still open.

**Check:** `lib/marketing/iconRule.test.ts` — a row-icon may only appear in a list of ≥8.

### Built — `RowIcon` and `Glyph` (STRENGTH-ENTRY-01, 2026-10-17)

**One owner: `components/shared/RowIcon.tsx`.** Add a glyph to its `GLYPHS`, never inline in a screen.

| | Use | Anatomy |
|---|---|---|
| **`RowIcon`** | LOCATION, on Me's door rows and the modify sheet's rows | 16px line glyph (stroke 1.2, round caps, the nav's family) in a 32px `--bg-soft` box, `--radius-sm`, glyph `--ink-2`. Leads the row via `ActionRow`'s `icon` prop |
| **`Glyph`** | MEANING: the dumbbell on a strength `SessionCard`, on the rest card's strength line, and on Plan's strength rows and run-day "Strength" mark (STRENGTH-PLAN-GLYPH-01) | The bare 16px glyph in `currentColor`, muted |

**Mark the exception, not the rule (STRENGTH-PLAN-GLYPH-01).** A lift carries the dumbbell wherever it appears,
because its title ("Full body") never says strength and the rail colour alone would carry the type. **A run carries
no glyph**: its label already names it, every Plan row is a run unless marked, and the 24px a glyph costs comes out
of the longest labels (UX-PLAN-MOVE-01). Check: `lib/ui/strengthPlanGlyph.test.ts`.

- The modify sheet's glyphs are keyed by row (`ROW_GLYPH: Record<ModifiableKey, GlyphName>`), so a new row cannot ship
  without one. Me's Kit status rows carry none: they are readouts, not doors.
- Never a semantic tint, never `--moss`, on any container (Silvanto, binding).

### Route 3 — ACTION (ICON-ACTION-ROUTE-01, Design Board 2026-12-10)

A labelled control in a set of **two to four** actions on a detail or sheet surface, where the job is *doing*. The
founder challenged the rule after a Runna review; the board agreed for actions and still declines decoration.

- **Glyph above label**, from `RowIcon`'s family, 16px (`GLYPH_PX`), `--ink-2`, **untinted**. The label is always
  present; icon-only remains limited to back, share, bell and sheet dismissal.
- **Owner:** `components/shared/ActionStrip.tsx`. It throws outside `ACTION_STRIP_MIN`–`ACTION_STRIP_MAX` (2–4, in
  `RowIcon.tsx`), so a fifth action is a build error, not a judgement call. Each control is ≥ 52px tall.
- **What each action DOES is a pure list, tested as wiring:** `lib/ui/sessionActions.ts` maps every icon to the
  screen's existing handler and `sessionActions.test.ts` proves each tap calls its own handler and no other.
- **The primary job stays a full-width text button.** The strip is the second tier: on the session screen,
  *Log this run* above *Different run · Enter manually · Skip*, and *Update log · Add a run · Share* (`ADD-EFFORT-LABEL-01`: it adds a second run, never a rating) once logged.
  A one-action state (a skipped session) keeps its button; a strip of one is not a strip.
- **Where:** the session screen only. A new surface is a board decision, held by `iconRule.test.ts`.
- **Still no:** icons on cards, short lists, wizard steps or Plan rows.

### Run stat card (LINK-PICKER-STAT-CARDS-01, Design Board 2026-12-10)

One recorded run, shown as evidence: the runner's own title (or the date, when there is none; never a generic
"Run"), then up to three stats, Distance · Time · Pace, from `runStatParts` in `lib/ui/doneActuals.ts`.
**Owner:** `components/shared/RunStatCard.tsx`. With `onSelect` it is a real `<button aria-pressed>` at the 44px
floor and takes the moss surface when selected (`linkHierarchy.test.ts`); without, it is a plain card.
**Where:** the session screen's match and the link picker's rows. Today's "Not linked yet" card shows the same facts
muted and dashed (TODAY-UNLINKED-RUN-CARD-01) and is not this component: it is evidence beside a session, not a choice.

## Strength entry points (STRENGTH-ENTRY-01, Design Board 2026-10-17)

Strength is offered where the runner decides, never pushed where they execute.

| Surface | Pattern |
|---|---|
| **Wizard** | One optional `CardSelect` step after the weekday cap: Not now · Yes, at home · Yes, at a gym. Saved after the run plan, never awaited |
| **Plan → Change your plan** | A door in its own group ("Around your runs"), never an edit row; hidden while an edit is pending |
| **Today** | One `ActionRow` with the dumbbell `Glyph` inside the rest card, on the week's first rest day only, for a runner without strength |
| **Me** | The door stays |
| **Coach** | One card under the two stats tiles, in their treatment: "N of M this week" + the plan's next step. No streak, no chart |

All three doors open one `strength-setup` screen, whose back returns to the door that opened it. Every one renders
only behind `canUseStrength`. Check: `lib/ui/strengthEntry.test.ts`, `lib/strength-bridge/restInvite.test.ts`,
`lib/strength-bridge/coachEvidence.test.ts`.

---

## PlanArc — reveal scale (DESIGN-REVEAL-SHAPE-01, Design Board 2026-09-22)

**At the moment a plan arrives, `PlanArc` renders at `PLOT_REVEAL` (88px) with one annotation.**
Everywhere else it is `PLOT` (36px).

🔴 **The defect this closes.** `PlanArc` rendered on the Plan screen, in `TabbedPhone` and on its
own preview page — and **not on the reveal.** `GeneratePlanScreen` imported `PlanHeroMetrics` and
never `PlanArc`, so at the one moment the plan arrives the runner met its **numbers** and never
its **shape**; the shape appeared later, on a tab they had to navigate to. That is also why the
second-typeface question could not be answered: there was no chart to annotate.

**One annotation, on the first dip, and the number is measured.** Bar pitch is **14.1–22.2px** at
the 320px content width (worst case the 18-week marathon at 14.1px), and plans carry **2–5 dips,
mean 2.8, scattered** — `4,8` on the twelve-weekers, `2,6,10,13,17` on the sub-4 marathon. An
annotation tied to a 14px target is not a relationship a reader can see (Silvanto); five captions
of one sentence is wallpaper (Sierra).

⚠️ **Set in Inter. The hand is the drawn rule, not the letterforms.** `Inter only` is standing and
Silvanto's veto is live against a handwriting face arriving quietly; **the second typeface is
DEFERRED, not refused**, and returns with this on a device to compare against.

⚠️ **Two binding constraints, both guarded against REAL generated plans:**
- the annotated week must genuinely be **easier than both neighbours** — *"easier on purpose"* over
  a week that is not is a false claim about the plan (DELOAD-OWNER-01);
- it may **never be the peak** — Wood, binding: *"no emphasis, no marker, no colour change at the
  tallest bar."*

🔴 **`firstDipWeek` is EXPORTED so the check asserts the producer, not a copy.** The gate's first
version mirrored the rule in the test file, and falsification caught it: mutating the component to
annotate the **peak** left the suite green. That is the recorded `tierResolution.test.ts` flaw —
*"the test asserted its own copy and could not catch either producer drifting."*

**Check:** `lib/marketing/revealShape.test.ts`.

---

## Time to race — one vocabulary (S5, Design Board 2026-09-22)

**There is exactly one way this product says how far away the race is, and it lives in
`lib/format.ts`.**

```ts
import { daysUntilRace, formatRaceCountdown } from '@/lib/format'

const days = daysUntilRace(plan.meta.race_date)          // whole calendar days, >= 0, null if absent
formatRaceCountdown(days)                                 // "30 weeks, 4 days"
formatRaceCountdown(days, { suffix: 'out' })              // "30 weeks, 4 days out"

weeksUntilRace(plan.meta.race_date)                       // whole weeks, for the surfaces that speak in weeks
```

| | |
|---|---|
| **Unit** | Weeks, because plans are weekly and raw days are harder to scale mentally. The unit flips to days inside the final week, where "5 days" beats "0 weeks, 5 days" |
| **Only permitted variation** | `suffix`. It varies PLACEMENT, never the number or the unit |
| **`≤ 0`** | Returns `''`. The caller decides what race day and the past look like — the formatter does not invent a word for them |
| **Arithmetic** | `daysUntilRace` only, and it defers to `lib/dates.ts` (D-08, the single owner of whole-day arithmetic). Race-eve morning reads "1 day" all day, which is what `Math.ceil` used to approximate |
| **Weeks** | `weeksUntilRace` for the surfaces that speak in weeks: five AI prompts, `weekVoice`, the Strava panel |
| **Past races** | `daysUntilRaceSigned` / `weeksUntilRaceSigned`. 🔴 **The clamped owners return 0 for a finished race, and that made FOUR guards unreachable** — `race-readiness`'s `daysToRace < 0`, `sessionFeedback`'s *" — run N weeks ago"* rung (whose own comment already named the clamp as a bug class), the Coach screen's `isRaceWindow >= 0`, **so the race window never closed and an AI route was POSTed on every mount**, and the Plan header's *" · Race day"* |
| **Parsing** | `parseCalendarDate` (`lib/dates.ts`), never `new Date(str)`. A caller that pre-parses has already lost the calendar day: a Date at UTC midnight is indistinguishable from one legitimately meaning the previous day |

🔴 **FIFTEEN SITES HAND-ROLLED THIS UNTIL 2026-11-15** (`PLAN-COUNTDOWN-SOURCE-01`), in four
spellings of the divisor. **Six found by reading, two by the tree sweep on its first run, five by
the review round, and six more by reviewing THAT** — the set was called complete three times.
Among them: three callers that pre-parsed the date, so **the headline defect was still live on
Today and the Plan screen after the "fix"**; a copy in `scripts/`, outside the sweep's population,
under a comment saying it was copied verbatim; and a hole in the sweep's own excluder that let a
millisecond quotient through by MENTIONING the parser. `DATE-DST-01` consolidated six copies of
this expression in 2026-09 and missed two of these. ⚠️ **And `formatDate` had it too**, which makes
it every date a runner reads: `formatDate('2026-12-12')` rendered **"11 Dec 2026"** in New York and
Los Angeles. ⚠️ **Consolidating is right and it is not free — the owner's edges become everyone's
edges:** two of the six were regressions the consolidation itself opened (`new Date(2026, 12, 1)`
rolls over to January rather than failing, and a delegation removed a `throw` another file's guard
depends on).

🔴 **AND THE ROW ABOVE SAID `Math.ceil` FOR SEVEN WEEKS, WHICH WAS TRUE OF THE MECHANISM AND
WRONG ABOUT THE RESULT.** `Math.ceil` was applied to a millisecond quotient against
`new Date('YYYY-MM-DD')`, which parses as **UTC midnight** — so the countdown measured to
16:00 the previous afternoon in Los Angeles and 11:00 the *next* day in Sydney. Measured over
four zones × five wall-clock probes: **7 of 20 wrong, in both directions.** Los Angeles read
*"Race day"* from **16:00 the day before**; Sydney read *"1 day"* at **08:00 on race day**.
`lib/dates.ts` was written the day BEFORE this owner, is declared the single owner of exactly
this arithmetic, and its header names this exact parsing trap. **The countdown owner did not
call it, and the gate written to protect S5 could not see it:** its population is two string
constants, and its only arithmetic fixture passed a `Date` carrying a TIME — the one input
shape no caller uses. Held now by `lib/raceCountdownFrame.test.ts` (8 cases) and swept
tree-wide by `lib/raceCountdownOwner.test.ts` (4 cases, two patterns, both falsified).

**Why it is a rule.** The board measured **three vocabularies for one fact** on screens a
runner sees in the same session: *"214 days to go"* (Plan), *"30 weeks 4 days out"* (Today),
*"77 days until then"*. Collins: **three vocabularies for one fact is the product not knowing
what it is saying.**

⚠️ **The formatter already existed and three of its four call sites went round it.** That is
the shape of every single-owner defect in this repo — the owner is written, and then not
used. Underneath the wording there were also **four** independent arithmetic sites, three
`Math.ceil` and one `Math.round`, so two surfaces could legitimately disagree by a day
either side of midnight.

⚠️ **This binds the marketing site too.** `PhoneFrame`'s countdown was hand-written with a
comment promising it *"mirrors formatRaceCountdown()"*. A format copied by hand, with a
comment asserting it matches, is drift with a certificate. It calls the owner now.

**Check:** `lib/marketing/appReviewWave3.test.ts` — no hand-built countdown string, no
hand-rolled race arithmetic, and the website imports the owner.

---

## A second session on a day — strength beside the run (STRENGTH-APP-01, STRENGTH-ENGINE-01 Phase 2, Design Board 2026-10-16)

The plan holds one run per day; the strength engine can add a session to the same day. **One rule across every
surface: the run is the day; strength never contradicts it and is never said twice.**

| Surface | Run day + strength | No-run day + strength |
|---|---|---|
| **Today hero** | The run's hero, unchanged | Duration in ink + *"with weights."* in moss (the app's existing strength adverb) |
| **Today session slot** | The run card and its CTA, then ONE compact `SessionCard type="strength"` row (no zone, no CTA). The after-run gap is said once, on that row | The strength card takes the slot; **Mark complete** sits where *Log this run* would. The rest card and every rest line do not render |
| **DateStrip** | The run's dot. Never a second dot | The strength dot (`--s-strength`), filled when done |
| **Plan day row** | The run row plus a quiet 12px `--s-strength` text mark *"Strength"*. No second row, no split rail | A normal row: strength rail, the session title, duration |
| **Morning push / daily note** | The run | Strength, never the rest line (`pushSessionFor`, the note's prompt fact) |

**Why:** the founder's brief, *"gel, not contradict, and not say the same thing twice."* The contradictions were real
before this rule: three surfaces would have said *"Do nothing. It helps."* on a strength day.
**Owner of the strings:** `lib/strength-bridge/display.ts` (`STRENGTH_KIND_TITLE`, `STRENGTH_AFTER_RUN_LINE`,
`STRENGTH_HERO_ADVERB`). **Check:** `strengthToday.markup.test.ts`, `planCalendarStrength.markup.test.ts`,
`serverDay.test.ts`, each with a control arm proving it can fail.

## Strength session screen (STRENGTH-APP-01)

**Since STRENGTH-SESSION-V2-01 (Design Board 2026-12-23), the overview is the run session's frame with a lift in it.** Where
the older text below names tiles, a compact title, the `link` glyph or the actions' order, this wins.

| Slot | A run | A lift |
|---|---|---|
| Header (`SessionHeader`, shared) | session hue, the brand rings | `--s-strength`, a dumbbell |
| Card, 3px rail, `--radius-lg` | *Hold the zone* · Zone 2 · zone bar · km and pace | *Effort* · *Leave 2 in the tank* · one mark per round, grouped by part · time and *4 supersets · 14 rounds* |
| Work | numbered steps on a line; *6× ROUNDS OF* | *4×* then *back to back, then rest 1:30 min*; a superset is a **bracket** down its rows |
| Warm-up, cool-down | cards | folded to one line that says how much (*6 moves · 2 rounds*). A mobility session never folds |
| Foot | *Log this run* · *Skip* | one row, *Start session* · *Log as done*; *Skip this session* ends the page |

A row sets the number at 15/800 and *each side* at 11/600, as a run row sets *7.5* and *km*. Constant: `navReservePx`.

SessionScreen's anatomy, as its own screen (`components/dashboard/StrengthSessionScreen.tsx`): pinned header with
`BackButton`, eyebrow *day · week*, compact title (**Full body · Lower body · Upper body · Mobility**: never
"+ core", it is in nearly every session), the strength chip; the 2-up **Duration · Exercises** tiles; blocks in the
`SessionSteps` section card (`StepSection`): warm-up and cool-down in `--moss`, training blocks in `--s-strength`.
An exercise row is the step row's type: name 14/600, dose 15/800 tabular. **Since STRENGTH-SESSION-PARTS-01 the row
carries the exercise and its dose only** (*"10"*, *"10 each side"*, *"30 s"*); rounds, rest and effort belong to the part
(below). **Cues are one tap deep** (`aria-expanded`). **No media placeholder until
Phase 3.** **Phase 3 media** (`STRENGTH-MEDIA-01`, Design Board 2026-10-21, conditional on the supplier): only inside an
opened row, above the cues; the closed row is unchanged and an exercise without media opens as today; full width, a
named height cap keeping a main lift's log panel on screen at 375 × 667; still pose under reduced motion; loaded on
open; any highlight recoloured to `--s-strength` or removed. Ruled, not built. Actions at the end of content (7a): **Mark complete**, **Skip**; once logged, a status badge and **Undo**.
Done or skipped only: no RPE, no per-set logging, until something reads them. **The weekly note**
(`STRENGTH-NOTE-01`) is a `CoachNoteBlock aiGenerated`, here only (not Today, not Plan); absent, loading or failed renders
nothing. **Since STRENGTH-SESSION-TOP-01 (2026-10-29) it sits at the bottom, after the parts and before the actions**,
where the run session puts its coach note (CLAUDE.md § Session Card Layout): under the tiles it took the screen with
the session's own lines (242 pt, Part 1 behind the nav) and repeated the no-legs line. Its prompt is told the screen
already says why legs are off. A warm-up item that is a training
exercise in lighter form is left out when that exercise is in the session (`S-WARMUP-REPEAT`).
**Check:** `strengthScreens.markup.test.ts`.

**Setup** is a Me door (`STRENGTH_TITLE`), a sub-page in Me's pattern: six questions in weight order (focus
`CardSelect`, **which days can you lift** `DayGridSelector` 1–4 (PINNED-DAYS-01, § Day selection), length
`SegmentedControl`, equipment `Chip` multi, experience `Chip`, bone flag `Switch`), the last two defaulted; injuries read-only from the run plan; honest notes
once, as `FieldNote`s; one CTA.

### Strength session in parts, and the guided session (STRENGTH-SESSION-PARTS-01, STRENGTH-GUIDED-SESSION-01, Design Board 2026-10-28) — BOTH BUILT 2026-10-29

**As built (2026-10-29).** `lib/strength-bridge/sessionParts.ts` is the single owner of the cut, and build 6 reads it too.
A superset part gathers **every item with its tag across blocks** (measured: 14,593 pairs cross a block, accessory with
core). A part's rounds are the most sets any item carries; its rest is the longest of its rests, which is how
`estimateMinutes` counts it. A row whose sets differ from the rounds says *"2 × 10"*. **Tiles: Duration · Parts · Effort**
(*"2 in the tank"*, the most common reps-based RIR, ties to the harder). The effort tile takes its own width (`auto`) and
holds its words on one line at 320 px. A part whose effort differs (37% of sessions mix RIRs) adds its own to its header
(*"· 3 in the tank"*); timed parts carry none. Rest reads through `formatStepDuration` (*"rest 2:30 min"*, ADR-015), not
the canvas's bare *"2:30"*. Part labels: *Superset · Main lift · Accessory · Core · Jumps*. The superset link is the
`link` `Glyph` in the line's `--mute` (a glyph never takes a hue, ICON-RULE-01) plus *"then straight into"*. The no-legs line shows under the tiles on a session that
**lost its heavy legs** (`lostItsHeavyLegs`, the engine's own light-leg mark). It names the hard run beside the day
(`hardRunBeside`, read with the runner's moves) and the plan's `legs_day_suggestion`. **Actions (build 6):** on the day,
**Start session** (primary) · **Mark complete without starting** (secondary) · **Skip** (quiet); on another day or a
mobility session, **Mark complete · Skip** as before.

**Guided, as built (2026-10-29).** `StrengthGuidedSession.tsx` over `lib/strength-bridge/guidedSession.ts`'s pure step
model. A full screen (no nav, as `redeem`). Top: **End session** (ghost) left, elapsed clock right, the progress strip
(one 4 px segment per part, `--s-strength`). Work page: the part eyebrow, *"Round N of M"* 26/800, one line
(`guidedPartLine`: *"Both moves back to back, then rest 2:30 min. Stop with 2 in the tank."*), the moves in one card
(name 15/600, one round's dose 17/800, the 10f suggestion line, the stepper, a *"Start 40 s"* timer as a `soft`
compact button). A move with fewer sets than the rounds leaves the later rounds. Rest page: *"Part N · Rest"*, the
countdown 56/800, *"Round 3 of 3 next: …"*, **+30 s** · **Skip rest**. Bottom bar, pinned: **Back** (secondary) and
the primary (*"Round 2 done, rest"* / *"Start round 3"* / *"Start part 2"*). End page: minutes 26/800, *"N parts, M
rounds. How did the main lifts feel?"*, a `LiftLogPanel` per main lift, the optional note, **Done**. Rest and timers
are end times. Progress kept on this device for the day. The lb stepper moves by the kg step, so its numbers land
unevenly (*88 → 94 lb*): flagged, not ruled. **Check:** `strengthScreens.markup.test.ts` § in parts,
`sessionParts.test.ts`, `hardRunBeside.test.ts`.

**Overview (the ruling).** SessionScreen anatomy kept. Training work is grouped into **parts**:
*Warm-up · Part 1 … Part N · Cool-down*. A part is one lift or a **superset pair** shown as two rows joined by a link glyph
and *"then straight into"*. The part header (eyebrow type, `--s-strength` rail; warm-up `--moss`) says once: rounds, rest
after the round. Rows carry exercise and dose only (*"10"*, *"10 each side"*, *"30 s"*); main lifts keep the 10f
*"Last time … Try …"* line. *"New lifts this block. Start light and build from there."* once, under the tiles. Effort in
plain words, on reps-based work only (*"Stop with 2 in the tank"*), never "reps in reserve" on timed core. A converted
session carries the no-legs line with the plan's swap day. Actions: **Start session** (primary), **Mark complete without
starting**, **Skip**.

**Guided session (new screen).** Full screen, one part per page: a progress strip (one segment per part), the part
eyebrow, *"Round N of M"* as the headline, the part's moves, a **weight stepper** per loaded main lift (− / number / +,
prefilled from the suggestion, steps from `LOAD_STEP_KG_*`, keyboard only on tapping the number), a tap-to-start timer on
timed moves, a **rest countdown** from the prescription's `rest_s` with *+30 s* and *Skip rest*, **Back** and the primary
action at the bottom (reachable one-handed), **End session** always visible, elapsed time top right. Ending shows minutes,
parts and rounds, then the feel chips per main lift (optional) and **Done**. Stored: session start and end, and the existing
lift logs; rounds live for the session only. No streak, badge, chart or celebration (10f).

Mockups: the canvas *Strength session redesign*. Sitting: `docs/decisions/design-2026-10-28-strength-session-screen-sitting.md`.

## Cross-Screen Consistency Rules

Every screen must honour these invariants before shipping. Check against this list when auditing.

| Signal | Canonical value | Common violation |
|--------|----------------|-----------------|
| ScreenHeader font | `26px 800 --font-ui --ink` — **owned by `components/ui/ScreenHeader.tsx`, do not retype it** | 22px/500 or `--font-brand` |
| Content horizontal padding | `0 16px` | `0 12px` in Me/Strava screens |
| Card border | `1px solid var(--line)` | `0.5px solid var(--border-col)` |
| Card radius | `var(--radius-lg)` | Hardcoded `12px` |
| Card background | `var(--card)` | `var(--card-bg)` |
| Primary text | `var(--ink)` | `var(--text-primary)` |
| Secondary text | `var(--ink-2)` | `var(--text-secondary)` |
| Muted text | `var(--mute)` | `var(--text-muted)` |
| Primary accent | `var(--moss)` | `var(--accent)` or `var(--teal)` |
| Active toggle | `var(--moss)` background | `var(--accent)` |
| Inactive toggle | `var(--line)` background | `var(--border-col)` |
| Session type ownership | `lib/session-types.ts` token | Hardcoded hex or `--session-*` alias |
| AI provenance signal | `<CoachByline>` — moss on card/bg-soft, warn on warn-bg, pair with 3px left rail on AI cards | Bare `AIMark` without byline; old `AICoachChip` pill |
| Eyebrow / section label | `10px 700 --mute uppercase 0.08em` | Varies |
| Coach amber surface text | `var(--coach-ink)` | `var(--warn)` or `var(--amber)` |
| Slide-up sheet keyframes | Defined once in `globals.css` | Inline `<style>` in JSX |

**When you change a shared pattern**, update the relevant entry in this table AND the corresponding Pattern section above in the same commit. Patterns are the reference — not a description of what happens to exist.

---

## Screen Templates

### Today Screen

> **Week identity (PHASE-ON-TODAY-01, 2026-10-26).** The context row names the week through `weekIdentity()` (`lib/ui/weekVoice.ts`): race week › deload › taper › the phase via `PHASE_LABELS`. Never a local map. **Only an exceptional week is marked:** a deload's label is `--ink` and its hairline `--s-recov`; every other week keeps `--mute` and `--line`. No phase hue, no tint, no fill (colour on the mark, ink on the words). The coach note leads with the week's job in a deload week, and the strength session says why it is short. Check: `phaseOnToday.markup.test.ts`.

```
[ZONNA wordmark · moss dot]

[Context row: phase · week · Xd out]   ← PHASE-ON-TODAY-01: the name from weekIdentity(); a deload is ink + an --s-recov hairline
[Today, you run]
[56px hero: "10km," ink + "slowly." moss]

[AdjustmentBanner — if pending]
[CoachNoteBlock — plan note]

[DateStrip]

[TodayRunCard — § 17e; DoneSessionCard once done, § 17a]
[→ Log this run — moss CTA]

[RestraintCard — if ≥2 sessions done this week]
[Done this week — SessionCard list]

[Strava nudge text]
```

### Session Detail Screen

- Full screen, back arrow top-left (44px circle, `--bg-soft` bg) — **`components/shared/BackButton.tsx` is the single owner. Never hand-roll one.**

> 🔴 **UI-BACKARROW-01 — this line existed for months and half the app ignored it.** A census
> of every back control across the screen files found **6 of 13** obeying: two at **36px**
> (below the 44px iOS HIG minimum this document states in § What Not to Build), two 8px
> squares on `--accent-soft`, one on `--moss-soft` — the CTA colour on a control that is not
> a CTA — and **two with no container at all**. Extracted from `FounderNoteScreen`, which
> was the conforming version. ⚠️ **Four already-legal arrows gained a 2px glyph** (18→20px):
> a single owner has to pick one, and that is the price of there being one answer.
> ⚠️ **Not `ScreenHeader`** — that is title + subtitle with **no back arrow**, for tab roots;
> conflating the two was a retracted finding in the review that produced this item.
> **Check:** `lib/marketing/backArrowOwner.test.ts`, falsified both ways (a hand-rolled arrow
> re-added; the owner shrunk to 36px).
- **SESSION-SCREEN-V2-01 (Design Board 2026-12-10): a large header over the session colour.** The pinned
  row holds the back arrow, a compact title that appears only once the large one has scrolled under it, and
  the type chip; it is see-through over the wash until the screen scrolls (`.pinned-chrome--over-wash`).
  Below it, scrolling away: eyebrow day + week in **`--ink-2`** (never `--mute`: it fails 4.5:1 over any
  tint), then the title in the `.screen-header__title` role (26/800).
- **Behind the header:** one wash of the session colour fading to `--bg` (`--session-wash-pct`) and the brand
  mark (the OG image's geometry) at `--session-mark-opacity`, fading with it. One wash, never on another
  gradient (No chrome). Check: `lib/ui/sessionScreenV2.test.ts`.
- **POSTRUN-CHROME-01 (Design Board 2026-12-12): the logged post-run screen wears the same wash and mark**,
  from the same owner (`SessionHeaderWash`), because it is the same session's result. Header text over it in
  `--ink-2`. **Single-session screens only** (Sierra's condition): never Today, Plan or Coach, or it becomes
  decoration. On the same screen the share circle sits **8pt** under the card and ends 8pt above whatever
  follows, plus that item's own margin (the logged session screen already used 8pt under the card), and with the zone row hidden the score chip sits **inline at
  the end of the drift line**, its 44pt target kept by negative block margin rather than row height (a 44pt
  row holding 11px of text was half the box). Guarded by `lib/ui/postRunChrome.test.ts`.
- **Zone card:** the "Hold the zone" eyebrow, then the zone and its HR limit on ONE line (17px, limit
  right-aligned), then the zone bar. **`SESSION-SCREEN-V2-02`:** under a hairline, the meta row: distance
  (or duration) · pace at 17px, *or slower* and any finish pace beneath at 12px `--ink-2`, and the
  per-session km/min `SegmentedControl` right. The zone half alone is the button (a button cannot hold a
  control). The old two-tile grid renders only for a session with no zone card.
- **No icon row before a run** (`LOG-ONE-INTENTION-01`): *Log this run* in the bar, *Skip this session* at the end of the page; the route-3 strip appears
  once a run is matched or logged.
- **SESSION-SCREEN-CHROME-01 (Design Board 2026-12-12).** (a) **The pinned bar holds controls, never a card**
  (`PINNED_BAR_FORBIDDEN` in `lib/ui/sessionChrome.ts`): the matched state's run card, confirm and strip sit in the
  body directly under the zone card (measured: pinned, they took 241 pt, and 48% of 375×812 never scrolled).
  (b) **Up next appears only once the session is logged**, in the 2026-10-22 order (card, Kit, Up next, Unlink).
  (c) **The compact title waits for the large one:** it appears when the large title's bottom passes under the
  row. The row's ground still turns solid as soon as content scrolls under it (*amended at build after code
  review: a see-through row over the scrolling eyebrow and title drew them under the back arrow*).
  (d) A date standing in `RunStatCard`'s title slot is sentence case (*This evening*).
- Card: `--card` bg, `--line` border, `--radius-lg`, 3px left accent in session colour
- Metric row: HR target, zone, distance, duration
- Description block: `14px 400 --ink-2`
- RPEScale (if complete)
- CoachNoteBlock variant="why" for "WHY THIS SESSION"
- Action pinned to bottom with `PinnedActions`, in the screen's root and outside the card. ⚠️ No ancestor of the sticky bar may be `overflow: hidden` (use `clip`): `hidden` makes a scroll container that never scrolls, and the bar never pinned until 2026-12-10 (`SESSION-ACTIONBAR-PIN-01`, STICKY-SCROLLER-01's class)

### Plan Overview Screen

```
[Your plan — 26px 800 left]    [Race: Xd out — 16px 700 right]

[PlanArc]

[Week summary bar: phase + done/total + km target]

[PlanCalendar — week list with session cards]
```

- PlanArc shows full training arc at a glance
- PlanCalendar owns the drag-reorder + tap-to-open interaction
- No separate progress bar or chart section

---

## HR Zone → Session Colour Coherence

**Design invariant**: zone colours match session type colours. Warm Slate values apply.

| Zone | Name | Token | Matching session type |
|---|---|---|---|
| 1 | Recovery | `--s-recov` | recovery |
| 2 | Aerobic | `--s-easy` | easy, long |
| 3 | Tempo | `--s-quality` | quality, tempo |
| 4 | Threshold | `--s-race` | race |
| 5 | VO₂ Max | `--s-inter` | intervals |

**Rules:**
- Zone colours must always use session type tokens (`--s-easy`, `--s-inter`, etc.) — never semantic tokens
- `--warn` is reserved for coaching warnings only — never for zones
- Never introduce a standalone zone colour that doesn't map to an existing session type token
- Session colour ownership lives exclusively in `lib/session-types.ts`

---

## Tier-Divergent Components

A component that renders differently for FREE vs PAID/TRIAL users must follow these rules:

1. **Single file, conditional render.** Never split into `FooFree.tsx` + `FooPaid.tsx`. One component, one `tier` prop, internal branching.
2. **Free is the baseline, paid is enrichment.** Free variant must be complete and lovable on its own — not a degraded fallback.
3. **Header comment is mandatory:**
   ```tsx
   // TIER-DIVERGENT — FREE: [brief description]
   //                  PAID: [brief description]
   ```
4. **No tier logic in child components.** Tier prop travels from route to top-level screen. Children receive pre-computed data.
5. **Graceful degradation only.** If paid enrichment fails, component falls back to free variant. Never empty state where a standard plan could show.

Canonical examples: `GeneratingCeremony.tsx`, `GeneratePlanScreen.tsx`

---

### 33. PostRaceReshapeCard + RaceResultSheet

**AI-DEPTH-08 — post-race reshape flow.**

Two components, one flow: (1) log the race result, (2) accept or reject the proposed plan reshape.

### A time field always collects SECONDS *(Design Board 2026-09-25, TIME-INPUT-SECONDS-01)*

**Rule.** `DurationPicker` renders hrs : min : sec. There is no prop to turn seconds
off, and there is no call-site decision to make. `showHours={false}` remains, for a
genuinely mm:ss quantity like a time trial.

🔴 **Why: the drift this section was written to end had survived as a prop.** §Form
Fields & Pickers exists because *"the same quantities were collected 2-3 different ways
across screens; these primitives end that drift."* One component shipped — carrying a
`showSeconds` prop that defaulted to **false**, was set at three call sites and forgotten
at three.

⚠️ **AND THE THREE SCREENS DID NOT OMIT SECONDS — THEY FABRICATED THEM.** They built the
stored value as `` `${h}:${mm}:00` ``. Measured on live production data before the board
ruled: **12 of 12 stored times end `:00`** — 4 of 4 target times, 8 of 8 benchmarks. Not
one runner had ever recorded a real seconds value, because three screens could not accept
one. **The app was asserting a precision it never collected.**

⚠️ **The direction of the error is the finding.** Truncating to the minute always makes the
runner look **faster**:

| distance | worst-case pace error |
|---|---|
| **5K** | **11.8 sec/km** |
| 10K | 5.9 sec/km |
| HM | 2.8 sec/km |
| Marathon | 1.4 sec/km |

Every prescribed pace derives from that benchmark, in a product whose entire thesis is that
people run their easy days too hard. Silvanto's observation carried the sitting: the
benchmark screen **displays** `HM 1:45:28` and, eight hundred pixels below, **refused to
accept** `:28`.

⚠️ **RECORDED DISSENT — Wroblewski, not settled.** A **result** is a fact; a **target** is
an intention, and nobody decides *"I want to run 1:54:37"*. Asking for seconds under
*"what time are you aiming for?"* demands a precision the runner does not have. The chair's
amendment answers it without overruling him: the wheel ships **defaulting to `00`**, so
expressing no view costs nothing. **What would reopen it:** evidence that runners enter
non-round targets — which cannot exist until this ships.

**Exempt, and named so the exemption reads as a decision:** `'30:00'` for the 30-minute
time trial is the **protocol**, not a runner-entered value.

**Check:** `lib/timeInputSeconds.test.ts` — no call site passes `showSeconds`, every caller
passes `secs`/`onSecsChange`, and **no screen builds an `H:MM:00` literal**. Falsified both
ways.

#### RaceResultSheet (`components/training/RaceResultSheet.tsx`)

Slide-up sheet pattern (Pattern 19 keyframes). Fields: outcome picker (pb / on_target / off_target / dnf), finish time (DurationPicker, pre-filled from `plan.meta.target_time`), RPE (shared RPEScale, Pattern 13), notes textarea, optional advanced section (what worked / broke / fueling / strategy). All inputs use the § Form Fields & Pickers primitives. No close button at top — drag indicator only. Mirrored nav footer at bottom.

**Two CTAs:**
- Primary: "Log result" (moss, full-width) → POST `/api/post-race-reshape` → emits `onReshapeReady` with the proposal
- Secondary: text link "Log result only, keep my plan →" → emits `onLogOnly` (logs result, no reshape)

**Rules:**
- Outcome is required before the primary CTA activates
- Submitting state: "Checking plan…" with disabled CTA
- Error shown inline above the footer (no toast)
- Advanced section collapses by default — show/hide toggle with `⌄`/`⌃`

#### PostRaceReshapeCard (`components/training/PostRaceReshapeCard.tsx`)

TIER-DIVERGENT card. Shows the proposed reshape after `RaceResultSheet` resolves:

```
TIER-DIVERGENT — FREE:  locked state — hand-authored copy, upgrade CTA, muted left-rail
                  PAID:  live state — AI summary (Sonnet), CoachByline (moss), 3px left-rail
```

**States (discriminated union):**
- `skeleton` — shimmer placeholders while the reshape API is in flight
- `live` — AI summary + stat chips (N weeks, M sessions) + Accept + Dismiss
- `locked` — non-paid users, upgrade CTA + dismiss
- *(no 'error' state — on API failure the route falls back to rule-engine voice)*

**Live state anatomy:**
```
[3px moss rail]
[CoachByline: "POST-RACE RESHAPE"]
[AI summary — 2-3 sentences, Sonnet voice]
[Stat chips: "N weeks updated · M sessions changed"]
[Accept — update my plan]      ← full-width moss, 46px
[Keep my plan as-is →]         ← text link, muted
```

**Motion:** `zonna-fade-in` on card mount.

**On Accept:** calls POST `/api/post-race-reshape/confirm` with `reshape_id`. Route returns `reshaped_plan_json`. Card calls `onAccepted(reshapedPlan)` so parent can update plan state without re-fetching.

**On Dismiss (both states):** calls `onDismiss()`. Parent sets `reshapeDismissedAt` (session-scoped — prompt doesn't reappear until next app boot).

**Provenance:**
- CoachByline on the AI summary — Sonnet output, provenance honesty required
- No CoachByline on the locked state (hand-authored copy)
- Stats row: formula-derived (weeks_affected.length, sessions_modified from rule engine) — no AIMark

**Where it renders:** TodayScreen, above the PendingAdjustmentBanner, inside the content padding area. Triggered when `currentWeekIndex > raceWeekIndex && !raceWeek.result_embedded && !reshapeDismissedAt`.

Reference: `components/training/PostRaceReshapeCard.tsx`, `components/training/RaceResultSheet.tsx`. Routes: `POST /api/post-race-reshape`, `POST /api/post-race-reshape/confirm`, `POST /api/post-race-reshape/revert`. Prompt: `lib/ai/prompts/postRaceReshape.ts`. Engine: `lib/coaching/postRaceReshape.ts`.

---

### 31. Post-race maintenance card (phase-aware)

**MAINT-01 / MAINT-04 / MAINT-07 — the post-race block's one Today slot.** TIER-DIVERGENT.

One slot, progressing through three beats over the block's life. **Only ever one of them renders at a time** — the slot never stacks.

| Beat | When | Anatomy |
|---|---|---|
| **Announcement** | Maintenance plan live, `meta.maintenance_transition_seen` false | `--s-recov` rail · eyebrow **AFTER THE RACE** · "That's {race} done." · one-sentence why · shape line (`N days/week · N weeks · below your base, on purpose`) · **See the plan** (moss, full-width) · *Got it* |
| **Ongoing** | Transition acknowledged, Phase 1–2 | No rail, no eyebrow. The current week's `theme` (rule-engine, already §75 phase-correct) · *Dismiss* |
| **Re-engagement (Phase 3)** | `isReengagementWeek(currentWeek, weeks)` | `--s-recov` rail + eyebrow **AFTER THE RACE** return · theme is `PHASE3_THEME` ("Still here. When you're ready.") · *Dismiss* · **CA-03 NextGoalCard appears directly below, for the first time in the block** |

**PAID overlay (any beat):** when `week.coach_debrief` is present, the card renders the AI debrief instead — moss rail + `CoachByline role="Maintenance"` (Pattern 16b).

**Rules:**
- **Never two provenance marks on one card.** The AI debrief state owns the card when present: moss rail + CoachByline, and the Phase 3 eyebrow/recov rail are suppressed. Rule-engine copy carries neither.
- **The body line is always the week's own `theme`** — never a hardcoded string. The engine writes phase-correct copy (§75 voice register), so Phase 3's register shift needs no separate string and Phase 1 can't leak forward-goal language. Fallback `'Base running.'` only if `theme` is missing.
- **Phase 3 reuses the announcement's rail and eyebrow deliberately.** Same chapter, same voice returning. Do not invent a new eyebrow — a new label reads as a new feature, which is precisely the register to avoid.
- Phase state follows the **real current week**, not the viewed week — the register is about where the runner actually is. (The PAID debrief follows the viewed week, by its own design.)
- **Never an unlock register.** No "available in week N", no lock glyph, no countdown. The wizard is reachable throughout; only the proposal waits (§67).
- Dismissal is respected permanently for the block (per-race key in `localStorage`). Phase 3 does **not** resurrect a dismissed card — the ladder still arrives on its own.

**Rendering order in TodayScreen:** maintenance card → NextGoalCard (Pattern: CA-03). The announcement beat suppresses both the ongoing beat and the ladder.

Reference: inline in `app/dashboard/DashboardClient.tsx` (`showMaintTransition` / `showMaintCard` / `maintReengagement`). Window reader: `lib/plan/maintenance.ts → isReengagementWeek`. Principles: §75 (block + Phase 3), §67 (ladder timing).

---

## Moment weight — the three mechanisms the product already uses (UI-PATTERNS-MOMENTS-01)

🎪 **Collins filed this as "the document has no vocabulary for weight". Measured, it has three —
and that is the worse finding**, because each was invented privately by whoever built that screen,
nobody compared them, and nothing stops the fourth moment inventing a fourth.

**This section NAMES WHAT EXISTS. It does not authorise a feel.** ⛔ W-11 (paper grain) and the
"wow as ornament" row are standing kills and are not reopened by it.

| Moment | Mechanism | Measurement | Where |
|---|---|---|---|
| **The plan arriving** | **TIME** — the screen is held on purpose | `minDelay = hasPaidAccess ? 3600 : 1800` ms before the reveal. **The product spends up to 3.6 seconds of a runner's time to make this land** | `components/GeneratingCeremony.tsx` |
| **The first run logged** | **VOICE** — the only surface carrying *both* locked brand lines | `BRAND.voiceAnchor` **and** `BRAND.brandStatement` on one card | `components/shared/SessionCompleteCard.tsx` |
| **The coach's verdict** | **PROVENANCE** — authorship made visible | `CoachByline` + a **3px `--warn` left rail**, `aiGenerated` only | `components/shared/CoachNoteBlock.tsx` |

> ⚠️ **SIZE IS NOT A MECHANISM, and it is the obvious wrong answer.** The ordinary `LedgerCard`
> also renders a **44px** numeral. **A moment is not a big number.**

> 🔴 **EVERYTHING ELSE GETS NONE, AND THAT IS THE DEFAULT.** ✋ Silvanto: restraint is the default
> and the document should make the default visible. Three moments have weight. Every other surface
> in this product is deliberately flat, and a fourth claimant needs a ruling, not a precedent.

> ✅ **Gated by `components/shared/momentWeight.test.ts`** — the section is nothing but three
> measurements, so the gate asserts all three (the hold, both brand lines, the rail) plus the
> *size is not a mechanism* comparison. **A doctrine section describing a mechanism the code no
> longer has is worse than no section.**

> 🎓 Sierra's condition, binding on anything added here: **describe MECHANISMS, never prescribe
> FEELINGS.** *"The runner should feel understood"* is unfalsifiable. *"This surface spends 3.6
> seconds"* can be argued with.

## What Not to Build

> ⚖️ **This table is component guidance, not the rule statement.** The restraint rules
> themselves are owned by `docs/canonical/ux-principles.md` § Screen Design Principles
> (Design Board, ADR-023). ⚠️ **"Alert/modal popups" below does NOT mean modals are
> banned** — the owner's rule permits them for destructive confirmations (delete,
> disconnect) and forbids them for information. A previous copy of that rule in
> `CLAUDE.md` lost the exception, which is why ownership was consolidated on 2026-09-22.

| Avoid | Use instead |
|---|---|
| Full card background in session colour | Left accent border + chip |
| Gradient backgrounds | Flat card with `--card` |
| Multiple box-shadows stacked | None or single `--line` border |
| Hardcoded hex in component files | CSS custom properties only |
| Space Grotesk, DM Mono, DM Sans | `var(--font-ui)` only |
| `#D4501A`, `#f5f2ee`, `#0B132B`, `#5BC0BE` | Warm Slate tokens |
| Icons everywhere | Text labels where space allows — **AMENDED by ICON-RULE-01**: an icon earns its place by carrying MEANING the label cannot, or LOCATION on a list of ≥8 rows |
| Spinner loading states | Skeleton placeholders, or `<AIMark working />` for AI-in-flight |
| AIMark on rule-engine / hand-authored copy | Mark only model-generated content — provenance honesty |
| Alert/modal popups | Navigate to full screen |
| Button tap target < 44px | `width/height: 44px` or `minHeight: 44px` — iOS HIG minimum |
| Centred-only layouts | Left-aligned with consistent margin |
| Dark mode anything | Single light theme (ADR-008) |

---

## Prompt Template for UI Requests

```
Screen: [screen or component name]
Change: [what specifically is changing]
SLC:
  Simple — [one sentence: what this does and nothing else]
  Lovable — [what makes it feel good / which ui-patterns.md pattern applies]
  Complete — [states to handle: loading / empty / error / edge cases]
Trigger frontend-design skill.
```

Example:

```
Screen: RestraintCard in TodayScreen
Change: Show Zone 2 discipline percent derived from session types this week
SLC:
  Simple — single stat card, percent + one-sentence interpretation
  Lovable — large 44px number, moss % sign, Zonna voice body copy
  Complete — hidden when <2 sessions completed, 100% edge case handled
Trigger frontend-design skill.
```


### 32. Interpretation-led screen (Coach)

The shape the Coach screen was rebuilt to on 2026-09-12 (UX-COACH-01, Coaching
Board + SLT). Reusable wherever a screen has to answer "what does this mean?"
rather than "what are my numbers?".

**The rule: one subject, stated as a sentence, with its evidence beneath it.**

```
Kit's read          ← the HERO. An interpretation, not a metric.
  + ZoneRings         the same fact PICTURED, directly under the sentence
The arc             ← where I was · where I am · the goal I chose
Supporting facts    ← two, not four
Ledger
One trend card      ← the physiological evidence
One link out        ← replaces tap-to-explain sheets on individual stats
```

**Why interpretation leads.** Wood's condition, and it is binding: *a view of
progress is the illusion-of-progress class unless it changes what the runner does
on Tuesday.* "Your easy days are creeping up again" changes Tuesday. "Aerobic
fitness +3%" does not. The screen's top line must be a reading, not a number.

**Why the word and the picture are one block.** Kit's sentence says "nine per
cent of your week sat in Zone 3" and `ZoneRings` draws that same nine per cent
immediately beneath. They are the same fact in two registers, so they belong in
one eyeful — and they must come from **one owner** (`weeklyZoneAggregate`), or
the sentence and the image can contradict each other on the same screen.

**Counting blocks is not the fix.** Coach had seven and the problem was never
seven; it was seven things answering different questions at the same volume.
Each block must answer a *different* question, in descending order of how much
it changes the runner's next decision.

**What this pattern forbids:**
- A composite "score" invented to make the screen feel decisive (§108 ruled on it).
- A predicted future value — this pattern may remember and compare, never predict (§109).
- A tile that restates a chart sitting next to it. Measured before removing:
  Coach's "Zone discipline" tile was the ZoneRings' Z2 arc, drawn worse.
- A second non-verbal encoding of something the colour and the label already
  carry (UX-SESSION-GLYPH-01, measured and declined).

**The empty state is designed FIRST, not last.** McMillan's condition: a surface
that can only speak when the arrow is up is marketing. In week 1 the hero holds a
read that points at what it will be watching, and every evidence block resolves
to a stated "not yet" rather than a skeleton that shimmers forever.

Reference: `CoachScreen` in `app/dashboard/DashboardClient.tsx`;
`docs/decisions/ux-coach-01-boards-2026-09-12.md`.

---

### 35. Post-run card (Pattern 32 applied to the post-run moment)

Shipped 2026-09-13 (UX-POSTRUN-01, SLT + Coaching Board). **Not a new shape — it
is Pattern 32's rule applied to the second screen that had the same problem.**
Coach was rebuilt to lead with interpretation on 2026-09-12; the post-run card was
still leading with a grade.

```
Kit's read          ← the HERO. Two sentences. An interpretation, not a metric.
Verdict card        ← beneath, and quieter
  headline            Zonna voice, one line
  ONE zone signal     "92% in your prescribed zone" + a single bar
  score toggle        small, top-right, opens the per-axis breakdown
Up next
```

**What it replaced, and why.** A four-column panel (HR / DISTANCE / PACE /
EFFICIENCY), each with a number out of 100, a progress bar and a band label,
above Kit. Two rules said no: **"No dashboards or noise"**, and Zonna
**"deliberately omits gamification"** — four sub-scores with bands is a
scoreboard. Sutherland: handing a runner who overtrains a number to optimise is
the grey-zone pressure the product exists to remove, rebuilt as a leaderboard.

**Why exactly ONE signal survives rather than none.** Wood's carve-out, and it is
the same line she draws on Coach: zone adherence is the single behaviour this
product exists to change, so confirming it reduces cognitive load. Distance, pace
and efficiency are *outcomes* of the run, not the behaviour — they stay behind the
score toggle (progressive disclosure) rather than leading.

**The palette follows the verdict.** Moss (`--moss-soft`) when the zone was held,
amber (`--warn-bg`) when it drifted. Every post-run card previously rendered
amber, so a runner who held the zone perfectly met *"There it is. Don't ruin it."*
on the warning palette. **Restraint cannot feel like progress if success and drift
are the same colour.** `--coach-ink` moves with the background, per its own
"on `--warn-bg` only" declaration in `globals.css`.

**An absent measurement is stated, never defaulted** (§108 Amendment 1). No heart
rate means no score and no verdict — "No heart rate on this run, so it isn't
scored." The previous copy noted the gap *beside a confident number* that had
substituted a passing grade for the missing axis.

> ✅ **THE "KNOWN GAP" HERE WAS NOT A GAP, AND THIS BLOCK OUTLIVED ITS OWN
> CORRECTION BY 56 DAYS.** It said this card bands `hrInZonePct` through
> `scoreBandLabel` (**80 / 60 / 40**) while the Coach screen banded the *same*
> measurement through an 85/70/50 table — so a run at 82% read "On target"
> post-run and "decent" on Coach. **The second vocabulary was never rendered.**
> Measured 2026-09-13: the Coach screen shows `zoneDisciplinePercent` as a bare
> NUMBER, and the classifier had no call sites, which is why **ZONE-BAND-VOCAB-01
> was CLOSED the same day, PREMISE VOID** — and the table itself was deleted on
> 2026-11-08 (`ZONE-DISCIPLINE-BANDS-DEAD-01`). `scoreBandLabel` is the only
> vocabulary the runner meets.
>
> ⚠️ **Kept, as a record, because of how it survived.** Every doc check this repo
> owns asks whether a record EXISTS and cross-references; none reads whether it is
> TRUE. This paragraph referred a reader to a closed item and asserted a live
> second vocabulary, in a doctrine file, under a green audit, for eight weeks.

**Harness:** `/post-run-preview` renders the real `RunFeedbackCard` across five
states (no HR, zone held, zone drifted, manual, scored-without-Kit). 404s in
production. The card is tier-gated and authed, so this is the only way to look at
it — and this repo has shipped a comment describing a change to a component
nobody could see.

Reference: `RunFeedbackCard` in `app/dashboard/DashboardClient.tsx`.

---

### 36. Identity Card (Me screen)

The top card on Me: who is signed in, on what tier, and **the one place the name is both
shown and changed**. Avatar + editable first name + tier.

```
┌───────────────────────────────────────┐
│  (R)    Russell                         │  ← REST: a field with a transparent border
│         Pro                             │
└───────────────────────────────────────┘

┌───────────────────────────────────────┐
│  (R)   [Russell│                      ] │  ← EDITING: --moss-mid border, same size
│         Pro                             │     and position. Nothing reflows.
└───────────────────────────────────────┘

┌───────────────────────────────────────┐
│  (T)    Zonna                           │  ← EMPTY: the same field, placeholder only
│         Trial · Kit will use it.         │
└───────────────────────────────────────┘

┌───────────────────────────────────────┐
│  (R)    Russell                         │  ← FAILED: value REVERTED, sub-line says so
│         Could not save that. Your name…  │     in --danger
└───────────────────────────────────────┘
```

**Structure:**
- Container: `--card`, `var(--radius-lg)`, `1px solid --line`, `var(--shadow-card)`, `16px` padding
- Avatar: `48px` circle, `--moss` fill, **one** initial in `var(--font-brand)` `16px 600`, `--card` text
- Name field: `var(--font-brand)` `17px 500 --ink`, full width, negative margin so the
  padded input sits exactly where the resting text does
- Sub-line: `var(--font-ui)` `12px 400 --mute`; `--danger` in the failed state

🔴 **The name is edited HERE because it is displayed here.** Zhuo, ruling
PROFILE-IDENTITY-01: *"a value shown in one place and changed in another is the thing
worth fixing."* It previously lived in a three-field form further down the same screen,
and the missing-name state was a tappable row whose only job was to scroll you to it.

⚠️ **NO SAVE BUTTON, and that is a ruling rather than a simplification.** Wroblewski:
*"the Save button is the tell — it exists because this is a FORM, and a form is the right
shape for three fields and the wrong shape for one."* Commit on blur or Enter; Escape
cancels.

🔴 **THE FAILED STATE IS DESIGNED, NOT INHERITED**, and it was his blocking condition.
Editing commits to the network. A Save button at least gives the runner something to press
again; an inline field gives them nothing unless we build it. **A failed save REVERTS the
value** rather than leaving a name on screen that is not the name we hold.

🔴 **A PENCIL BESIDE A VALUE, AND NEVER BESIDE THE PROMPT — the open question, now
CLOSED by the evidence it was waiting for.** Silvanto asked for the bare field first
(*"a pencil beside an editable name is decoration explaining what the type should already
say"*) and the chair recorded that it had not been seen. The founder looked: *"the name on
me profile doesn't have a pencil so we don't know you can edit."* **The bare version does
not read as editable.**

⚠️ **It appears only where there IS a name.** `M-2` is Silvanto's own amendment and
licenses an icon on a row carrying a current value — which is exactly this, and exactly
not the empty state, where *"Add your name"* is already an instruction and a pencil would
explain a sentence that explains itself. It also disappears the moment the field is
focused: the caret then says what the pencil was there to say.

**Initials are ONE letter, from every source.** `lib/profileInitials.ts` is the single
owner: saved first name → `plan.meta.athlete` → the account's email → `'?'`. The email tail
is load-bearing, not a nicety (`plan.meta.athlete` is an empty *string*, so a `??` guard
never fires). 🔴 **It used to be up to two, and after the surname was retired that became
measurably inconsistent** — one letter from a saved name, two from the plan fallback, so
the circle changed shape depending on where the name came from.

⚠️ **The surname is retired from the UI and still STORED.** Sign in with Apple hands us a
surname on the very first authorization and never again. We stopped asking for it; a save
that wrote `last_name: ''` would destroy it silently and irrecoverably. Guarded.

**Email is a value, not a field.** It sits under an `Account` section label as a read-only
row — it is the auth identity, owned by the OAuth provider, and nothing in the app writes
`auth.users.email`. Deliberately **not** an `ActionRow`: it is not a control.

🔴 **WHAT WAS NOT TAKEN FROM THE REFERENCE.** The competitor profile this borrowed the
name treatment from carries a **week streak**, three **cumulative totals** and a
**merchandising wall with a price**, all above anything about the person. **M-6** and
**M-7** kill those permanently. Recorded here because the screenshot will be looked at
again and the name treatment is the only part of it worth having.

**Harness:** `/me-preview` renders the real `IdentityCard` across five states plus a live
card **whose save always fails**, because that is the state nobody could otherwise see.
404s in production.

Reference: `components/shared/IdentityCard.tsx`, `components/shared/identityCard.markup.test.ts`.

---

### 37. Patterns added 2026-09-20 (the Miles-teardown build)

Six components shipped that day. **None was added here at the time**, which is the same drift that
left this document pointing at a deleted `RestraintCard` and at a `SectionLabel` file that never
existed (both fixed under P-10, and the `Reference:` lines are now guarded by
`lib/marketing/uiPatternReferences.test.ts`). Recorded together rather than backfilled silently.

**A shared eyebrow convention, measured rather than assumed.** The scale above says section labels
track at `0.08em`, and the codebase agrees **64 times against 17**. The `0.14em` minority belongs
to the `CoachNoteBlock` amber family (pattern 9) and should stay there. Four of the components
below were written by copying their nearest neighbour and picked up `0.14em`; they were corrected
to `0.08em` on the same day. **Copy the scale, not the adjacent component.**

#### 37a. `RefusalView` — a coaching refusal, and the route out of it
A 422 from plan generation is a **deliberate coaching decision**, not a fault, and reads as a calm
"not yet" in the amber `CoachNoteBlock` palette (the one place `0.14em` is correct here). Below it,
on a **separate `--card` surface with a 3px `--moss` left rail**, sits the §118 Base Building
offer: an offer rendered inside the amber block reads as more bad news. Accepting is the primary
CTA and "Adjust my answers" demotes to the muted secondary, never hidden.
Reference: `components/shared/RefusalView.tsx` · fixture `/refusal-preview` (five states).

#### 37b. `ZoneWeekBlock` — the weekly zone statement
The brand thesis as a sentence: *"3 of 4 runs held the zone. One drifted."* Count, never a
percentage. A 3px left rail carries P-01's semantic pair (moss held / amber drifted) and the card
stays `--card`; **accent, never a coloured fill.** The free-tier state follows the locked treatment
in pattern 11. All copy belongs to `lib/analysis/zoneWeekStatement.ts`, never the component.
Reference: `components/shared/ZoneWeekBlock.tsx` · fixture `/zone-block-preview` (eight states).

#### 37c. `MePlanCard` — what you have, then what you lack
The non-manipulative upsell shape. Feature rows are **read from `lib/marketing/pricing.ts`**, the
same gate-linked rows `/pricing` renders, so the card inherits both guards on those rows; a test
fails if any feature name is retyped here. A subscriber sees the card with no upsell.
Reference: `components/shared/MePlanCard.tsx`.

#### 37d. `PlanHeroMetrics` — the three-up metric row
⚠️ **A NEW TYPOGRAPHIC ROLE, declared rather than smuggled.** The scale has Metric large (44px)
and Metric medium (17px). **Three metrics side by side cannot be 44px at 375px wide**, so this
uses **`--font-ui` 800 / 22px** with an 11px `--mute` label beneath. Value still dominates and the
label is still underneath; only the size is new. Use 22px wherever three metrics share a row.
Reference: `components/shared/PlanHeroMetrics.tsx`.

#### 37e. `ModifyPlanSheet` — batched edits, grouped by consequence
Arrives through the `Sheet` primitive (SHEET-PRESENT-01), so nothing here touches z-index or the
nav inset. Rows group by **consequence** ("Your week" / "Your body" / "The race"), each carrying
the SLT-approved consequence subtitle from `lib/plan/modifyPlan.ts`.
- **No Cancel top-right.** The bar is at the bottom, per `ux-principles.md`.
- **Two bar states, and neither is a disabled primary at rest**: `Close` when nothing has changed,
  `Apply N changes` + `Discard changes` when something has.
- **A pending edit reads in `--moss`** (a 6px dot, and the label moves `--ink-2` → `--ink`).
  **Not amber**: amber is coaching-warning voice and an unapplied edit is not a warning.
Reference: `components/shared/ModifyPlanSheet.tsx`.

#### 37f. `ModifyPlanConfirm` — diff before apply
Two scales, because one is not enough: plan-level before → after rows (**only those that moved**),
above the existing `AdjustmentDiff` for the week the runner is actually in. Everything is derived
at render; nothing is stored, because a total written once goes stale at the next reshape.
Reference: `components/shared/ModifyPlanConfirm.tsx`.

### 38. Button — the one control that asks *(Design Board 2026-09-24, built 2026-09-25, `BUTTON-COMPONENT-01`)*

`components/ui/Button.tsx` is the **single owner** of every control that asks a runner to do
something. Styling lives in `globals.css` under `.btn`; the component is the vocabulary.

🔴 **Why it exists.** The founder said the CTAs looked flat. The board measured and found something
larger: **there was no Button component.** 66 `<button>` elements carried `var(--moss)`, 27 of them
the primary-CTA shape, each one a nine-line inline style object written out again from whatever was
nearby. `--shadow-lifted` was authored for a raised state and had **zero** consumers while
`--shadow-card` had 19 — the product elevated its cards and gave its buttons nothing, so a moss
button sat visually *behind* the card it was on.

🔴 **And all 42 text-carrying moss controls failed WCAG AA.** White on `--moss` is **3.68:1**;
`--moss` as a label is **3.24:1** on `--bg` and **3.04:1** on `--bg-soft`. AA wants 4.5:1, and
nothing in this product reaches the 18.66px-bold large-text exemption. `A11Y-CONTRAST-01` had
measured this exact failure and shipped `--moss-strong` / `--moss-deep` for it — then fixed only
the **marketing** button (28 uses on the site, **0** in `app/dashboard`, **0** in `lib/email`).

| Variant | Fill | Label | Use |
|---|---|---|---|
| `primary` | `--moss-strong` | `--card` | **One per screen.** Carries `--shadow-lifted` |
| `secondary` | `--card` + `--line` border | `--ink-2` | The alternative action |
| `quiet` | none | `--moss-strong` | A label, not a surface: an **accent** text action (unlock, upgrade) |
| `ghost` | none | `--mute` | A **de-emphasised** text action: skip, cancel, dismiss, not now |
| `soft` | `--moss-soft` | **`--moss-deep`** | The moss-tinted pill (3 uses) |
| `destructive` | `--card` + `--danger` border | `--danger` | **Modal confirmations only** |

⚠️ **Labels are SENTENCE CASE and the type is 14px, both measured rather than chosen.** The board
quoted `DashboardClient:3171` as the reference button; it is uppercase at 13px with 0.08em tracking,
and the first cut of `.btn` forced both. Counting the population actually being converted, **33 of
40 were not uppercase** and 14px was the modal size. **The cited example was the minority**, and
generalising from it would have restyled 33 controls nobody asked to change.

🔴 **`quiet` and `ghost` are two variants because a standing ruling requires it, not because two
looked nicer.** `design-rulings.md` `:456` — *"dismiss is never `--moss`. `--moss` is the CTA colour;
spending the strongest colour in the system on DISMISS teaches the opposite of what it means."*
**44 de-emphasised text buttons in the app are `--mute`**, and collapsing them into `quiet` would
have turned 44 grey controls green and reversed that ruling while looking like a migration.
⚠️ **The names read backwards and it is not worth fixing:** "quiet" describes the mute one better,
but `quiet` shipped first with 14 consumers and renaming call sites to fix a word is churn with no
user impact. **The distinction that matters is ACCENT vs DE-EMPHASISED.**

🔴 **THE VARIANT FAMILY, AND THE RULE THAT MAKES IT PREDICTABLE** *(Design Board, `BUTTON-SYSTEM-01`, 2026-09-25)*

| Variant | Fill | Label | Edge | Elevation | Hover |
|---|---|---|---|---|---|
| `primary` | `--moss-strong` | `--card` | — | **`--shadow-lifted`** | fill darkens |
| `secondary` | `--card` | `--ink-2` | `1px --line` | — | fill darkens |
| `soft` | `--moss-soft` | `--moss-deep` | `1px --line` | — | fill darkens |
| `quiet` | none | `--moss-strong` | — | — | label darkens |
| `ghost` | none | `--mute` | — | — | label darkens |
| `destructive` | `--card` | `--danger` | `1px --danger` | — | ⚠️ **inverts** |

**THE HOVER RULE: a control with a FILL darkens its fill; a control without one darkens its LABEL.**

🔴 **Why this is written down.** Six variants carried **three different hover grammars** and elevation
existed on exactly one, so **a designer changing `primary` had no rule telling them what to do with
the other five.** That is how *"change it once, not in a thousand places"* fails even when the CSS
genuinely is in one place — **the repetition was never the problem; the unpredictability was.**

⚠️ **`destructive` is the SINGLE named exception and it is deliberate** (Sierra): *"a delete button
that fills red under your finger is telling you something the others do not need to. Consistency is a
means, not the goal."* Wroblewski accepted it as the **only** one, and the check asserts it so a
second cannot be added quietly.

⚠️ **Elevation stays ONE STEP — `:242`, not a ladder.** Exactly one variant lifts: the one you are
meant to press. Recorded so it is not re-proposed.

⚠️ **Every filled variant has an edge — a border or an elevation.** `soft` had neither and was a
coloured patch; it now carries `1px --line`. **Both icon shapes share `--bg-soft`**: an icon button
sits *in* a surface, not on one.

⚠️ **`soft` (3 uses) and `destructive` (0) are effectively unvalidated in the product.** Zero uses is
a gap, not a redundant variant — delete-account and disconnect still render as plain text
(`DESTRUCTIVE-WIRING-01`).

🔴 **WHICH TO USE: COMPONENT OR CLASSES** *(architect ruling, `BUTTON-ARCH-01`, 2026-09-25)*.

| Surface | Use | Why it cannot be the other |
|---|---|---|
| **The app** | **`<Button>` / `<IconButton>`** — always | Nothing prevents it. `Button` carries **no `'use client'`**, so a server component can import it too |
| **The marketing site** | **`.btn` classes** on `<a>` / `<Link>` | Its CTAs **navigate**. `Button` renders a `<button>`, and a `<button>` inside an `<a>` swallows the click |
| **Email** | Hand-mirrored in `lib/email/` | An HTML string builder cannot import a component at all, and Outlook drops `box-shadow` |

🔴 **WHY THIS IS WRITTEN DOWN RATHER THAN ASSUMED.** After a day of conversions the app was **68%
classes / 32% component** — the inverse of what the board had ruled. Nothing forced it: adding a
class to an existing `<button>` was the lowest-risk way to preserve geometry during a migration, so
it happened 99 times and became the de-facto architecture. **Safe beat correct, silently.**

⚠️ **The cost is not the look — it is the compiler.** The design lives in `globals.css` either way, so
a visual change is one edit whichever you use. What classes lose is **type checking**:
`btn--secondry` compiles, renders, and does nothing; `variant="secondry"` fails the build. They also
cannot express behaviour — `busy` is a prop, and a class-based button hit exactly that limit.

**Enforced by `buttonArchitecture.test.ts`:** a `<button>` element carrying `.btn` classes under
`app/dashboard`, `app/auth` or `components/` fails. Use the component there.

🔴 **ACTION-ROW GRAMMAR** *(Design Board, `SESSION-ACTIONS-01`, 2026-09-25)*.
**Secondary on the LEFT, primary on the RIGHT, one size class per row, ratio 2:1.** Every row, no
exceptions. A row that wants three equal buttons is telling you one of them belongs elsewhere.

📐 **Why:** one screen carried four action rows with **four different grammars** — ratios 1:1:1, 2:1,
1:2, 1:2; primary on the left in two rows and the right in the other two; `compact` sitting beside
`regular` at 44px against 47px; and one row whose main action was `secondary`, so it had **no primary
at all**. Wroblewski: *"a runner builds a motor habit for where the confirm button is and we break it
within one screen."*

🔴 **AND A SESSION COLOUR MAY NEVER FILL A CONTROL** — `design-rulings` `:240`, *"type accent, not
flood… never a full card background"*. Three primary CTAs were filled with `config.color`, the
session-TYPE colour, so **the control the runner is learning to find was a different colour every
day** depending on whether today was easy, quality or intervals. Silvanto exercised the veto naming
that row. The session colour stays on the rail; `--moss-strong` is the CTA.

⚠️ **A CONDITIONAL fill is a selected state and `:240` permits it** — *"left border, dot or chip"*. A
segmented toggle painting its active segment with the session colour is a chip, not a flood, and the
check excludes it. Measured before the rule was trusted, because a check that cries wolf gets
switched off.

🔴 **WHICH VARIANT: A POSITIONAL RULE** *(Design Board, `GHOST-AFFORDANCE-01`, 2026-09-25)*.
**A button that is one of the primary actions on its screen takes a SURFACE** (`secondary` where it
is not the single CTA). **`ghost` is reserved for a control inside a sentence or a dense row** —
marked with `.btn--inline-target`.

⚠️ **The rule is POSITIONAL because position is inspectable and importance is not** (Wroblewski).
Sierra's exception stands: a genuinely incidental action may stay surfaceless, but it is **named**,
not discovered.

📐 **Why:** the founder, on a device — *"Log manually does not look like a button. Skip doesn't look
like a button."* Measured, **74 of 131 controls (56%) had no surface at all.** `ghost` had become the
default because it was the safest conversion, not because anyone chose it (Collins: *"absence dressed
as restraint"*). Same class as the site shipping with no hover state, where the SLT ruled *"a missing
affordance, not a fidelity nicety."*

**One label, one treatment — within a context.** `:457` below the wizard. ⚠️ **The two halves of the
ruling conflict as literally phrased**, and that is recorded rather than resolved: the same label
legitimately appears in a sentence and as a button, so the gate compares within a context and
`inline-target` is the marker.

⚠️ **`secondary`, never moss, for a de-emphasised action** — `:456`, *dismiss is never `--moss`*.
That is why "Got it" moved off `primary`: it was wrong on its own terms, not merely inconsistent.

🔴 **A SIZE CLASS CARRIES THE FLOOR, NOT THE BOX** *(Design Board, `BUTTON-GEOMETRY-01`, 2026-09-25)*.
`.btn--regular` / `.btn--compact` declare a **44px minimum** (`:262`) and a default; **every call site
keeps its own padding, font-size, radius, width and height.** A conversion buys hover,
`:focus-visible`, press, disabled and one owner for colour and elevation — **never a size.**

⚠️ **Why this is a rule and not a preference.** These read `min-height: 48px` PLUS fixed padding,
which is a **box wearing a minimum's syntax**: padding and line-height set the height, so the minimum
never binds. Converting therefore replaced geometry — **20 of 32 controls changed height, -19px to
+4px** — and the founder found it by opening the app while four automated gates stayed green. 48 came
from the **modal of a distribution**; an average is exactly what a design system must not encode.

⚠️ **`npm run button:geometry` is the gate**, and a conversion is only done when it reports
`geometry moved: 0`. Same declare-and-re-baseline idiom as `cohort:shape`.

⚠️ **A control that must stay small keeps its visual and gains a 44px HIT AREA** via
`.btn--inline-target` (`::after` overlay) — the Apple Health chip at 29px, four inline text links at
32px. **Padding cannot do it for a FILLED control**, because padding grows the painted box; that is
the difference from the icon inline mark, whose background is `none`.

🔻 Whether a real two-size scale should exist, **derived from the roles buttons play rather than from
a histogram**, is filed as `BUTTON-SIZE-SCALE-01` on a recorded board split.

**Sizes:** `regular` and `compact`, both floored at 44px. Both clear the touch-target floor; compact steps the
radius down with the height so the corner keeps the same curve rather than drifting to a pill.

**States** are all in `.btn`: `:hover`, `:focus-visible`, `:active` (`translateY(1px)`), `:disabled`
(flat, never lifted — an elevated control that does nothing is a lie about affordance), and `busy`,
which disables the button and sets `aria-busy` so a screen reader is told what the dimmed label
says. Transitions ride `--motion-ui` and collapse under `prefers-reduced-motion`.

⚠️ **`soft` takes `--moss-deep`, not `--moss-strong`, and that is measured.** `--moss-soft` resolves
to `#E5E6DE` on `--bg`; `--moss-strong` on that is **4.36:1**, still under AA. The tinted ground eats
more contrast than a flat one, so the gentlest-looking variant needs the strongest ink.

⚠️ **NOT every moss button is this component.** 15 of the 66 use moss as the **selected** affordance
(`WeekGrid`, `DayGridSelector`, `CardSelect`, `RPEScale`, `ZoneRings`). The moss active fill is the
only selected affordance (§ CardSelect) and a fill is graphics at 3:1, not text at 4.5:1. **They are
correct as they are.** Converting them would reverse a standing rule while looking like tidying.

⚠️ **Email is the same button by a different device.** Outlook drops `box-shadow`, so the email CTA
carries a 1px `--moss-deep` border instead of elevation. The fill still owes AA either way.

#### The site uses the CLASSES; the app uses the component *(WEBSITE-BUTTON-UNIFY-01, 2026-09-25)*

**One place to change how a button looks is `globals.css`, and it always was.** `Button.tsx` is a
convenience for the app — thirty lines of prop-spreading — not the home of the design. The marketing
site therefore writes `className="btn btn--primary btn--compact"` on its own `<a>` or `<button>`
rather than importing the component.

🔴 **Two reasons, and the second is not stylistic.** `SiteHeader.tsx` and `app/charity-runners/page.tsx`
are **server** components. Importing a client component into them pushes a client boundary onto a
static page, which is `BUNDLE-BOUNDARY-01` — the class that took the homepage **110 kB → 249 kB** and
**114 kB → 251 kB**, both times silently. `Button.tsx` therefore carries **no `'use client'`**: it
uses no hook, no state and no browser API, so the directive bought nothing and armed that trap.

**`.cta-pill` is deleted.** It was a correct SLT ruling in 2026-09 (the site had *no* hover state at
all; Fried: a missing affordance, not a fidelity nicety) and `.btn` now carries its whole contract.
⚠️ **The second definition had already drifted**, which is the real finding: it supplied only the
three interaction states while each of its 3 call sites hand-typed its own font-size, padding, radius
and label colour — and all three differed, one of them with a literal `'white'`. That is ruling
`:457` (*"one CTA vocabulary"*) one level down. **The site did not have a button; it had three.**

`.btn--pill` exists so the header's fully-round radius is a **declared choice** rather than an
inherited literal (Silvanto: a compact nav pill is a considered shape, and unification must not
flatten a choice into a default).

⚠️ **Two inline properties survive on site CTAs and both are about the NEIGHBOUR, not the button:**
`charity-runners` sets `lineHeight: 18px` to match the App Store badge's icon-driven content box, and
the waitlist button sets `flex`. A property that exists because of what sits *beside* a control is
not the control's own styling.

**Mechanical check:** `components/ui/buttonOwnership.test.ts` reads the **producer** — the buttons
themselves — which is the half `lib/a11yContrast.test.ts` structurally cannot see. That file asserts
`white on --moss-strong >= 4.5`: true, and a fact about a *token*, which is why it stayed green over
all 42 failing controls. Its own header says it checks the tokens and not where they are used.

#### Amendment — ONE ROW, ONE SIZE SYSTEM (`CONNECTIONS-ROW-TWIN-01`, Design Board 2026-10-07)

**Two controls in the same settings row use the same size system.** A settings row is one
line of text with an action at its end, and that action is a **chip**:
`.btn--inline-target`, not `size="compact"`.

🔴 **Measured at 375px on the Connections screen: `Disconnect` 99×44 beside `CONNECT`
88×29** — 52% taller, and every geometry property different (font 12 vs 11, padding 12/16
vs 8/14, radius 10 vs 8, min-height 44 vs 0). After: **109×29 and 88×29**, identical but
for the length of the word.

⚠️ **BOTH PASSED EVERY EXISTING CHECK, AND THAT IS THE GENERAL LESSON.**
`buttonGeometry.test.ts` has arms for the 44px floor, the committed baseline, coverage and
border growth — **all per control.** Disconnect cleared the floor; Connect is a ruled
exception carrying a 44px `::after`. **Each was correct alone. The defect is a
RELATIONSHIP, and no per-control arm can see one.**

🔴 **THE REMEDY ALREADY EXISTED AND HAD BEEN APPLIED TO ONE TWIN.**
`.btn--inline-target` was created on 2026-09-25 *because of the founder's mirror
complaint* — *"still looks fat compared to the strava connect one"* — when Apple Health's
Connect was 44px beside Strava's 29px. The fix reached **both CONNECT buttons and neither
DISCONNECT.**

🔴 **AND THE CHECK FOUND A THIRD BUTTON BY EYE NOBODY HAD SEEN.** Strava's own Disconnect
was `variant="ghost" size="compact"` — missed by **both** rulings its sibling received,
including `DESTRUCTIVE-WIRING-01`. The founder could not have reported it: his Strava is
not connected.

✋ **The chip now carries its own typography.** `.btn--inline-target` set `position` and
`min-height` and nothing else, so the *"11px uppercase"* Silvanto specified lived as an
inline style at **every** call site — which is exactly how one row ended up with
`Disconnect` in sentence case beside `CONNECT` in caps. **A class that cannot carry its
species forces each site to re-invent it.** Three call sites stopped re-declaring
`padding`/`fontSize`/`borderRadius`.

🎪 **`--strava` (#FC4C02) is a NAMED PARTNER-BRAND EXCEPTION, not drift.** Strava's own
guidelines require their colour on a connect affordance. It is the one off-palette value on
the screen and the only property that call site still sets inline.

🎓 **Sierra's recorded caution:** Disconnect is the destructive action and is now smaller,
so marginally easier to hit by accident. The outline treatment does the signalling size was
doing badly — **but if an accidental disconnect is ever reported, this is the row to
revisit.**

**Gate:** `lib/ui/connectionRowSizing.test.ts`. Its population is **derived from MeScreen's
Connections section**, never hand-listed, and resolves a component whether it has its own
file or is declared inline — ⚠️ the two rows do not live in the same place, which is
plausibly how they drifted.

### 38a. Selectable row, and when the primary appears *(Design Board 2026-09-26, `LINK-HIERARCHY-01`)*

A list the runner **picks from** — the activity picker on the link-a-run screen is the first — plus
the rule for what the action row does while nothing is picked.

| State | Ground | Edge |
|---|---|---|
| unselected | `--bg-soft` | `1px var(--chrome-edge)` |
| **selected** | `--moss-soft` | `1px var(--moss-mid)` + a `✓` in `--moss-strong` |

- It is a **`<button type="button">`**, never a `<div onClick>`, and carries **`aria-pressed`** —
  a `✓` glyph announces nothing.
- The ground is **never `--bg`**. 🔴 The first version painted `--bg` on `--bg`: **zero levels of
  separation**, marked only by an 8% hairline, and the founder reported it as *"actually a button,
  it's not clear."* It was not clear because it was not one.
- The edge is **`--chrome-edge` (14%), not `--line` (8%)**, following `ICON-EDGE-01`: `--bg-soft`
  alone is **7.7 levels** against the page ground, which that ruling measured as insufficient for a
  control on the same day.

#### 🔴 The primary EMERGES — it does not sit there waiting

> ⚖️ **AMENDED by `CTA-STANDARD-01` (2026-12-14), see § 38b.** The picker's primary is now *Link this run*,
> shown **disabled** until a run is picked, so the layout never changes under the thumb. What this rule protects
> still holds: before a pick nothing in the row is loud, because a disabled primary is quieter than the secondary.

> **When a screen has a preferred action, the action row carries no primary until the runner takes
> it.** The preferred action *is* the primary.

📐 **Why this rule exists.** The runner tapped a green **MATCH A RUN** and landed on a screen whose
loudest control said **LOG WITHOUT ACTIVITY**, with the run they came to link rendered as
background. **The screen promoted the opposite of the action that reached it.** Now the CTA is
`secondary` until a run is selected and `primary` after — `variant={selected ? 'primary' : 'secondary'}`.

⚠️ **A row with no primary is normally a defect** — `SESSION-ACTIONS-01` flagged one. Here it is
deliberate and the gate asserts it as such, because the primary is the **card above**, not a button
in the row.

⚠️ **Only where the preference is real.** On this screen it is doctrinal: ADR-011 makes HealthKit
the SOR carrying the HR stream, a manual log carries none, and CLAUDE.md states the consequence —
those runners *"get no HR-based coaching"*. **Linking is better coaching, not tidier data.** Do not
apply this to a screen where the two outcomes are genuinely equal; that is just hiding a button.

#### 📐 `compact` is a ROW class, not a size *(CTA-COMPACT-SCOPE-01, Design Board 2026-10-14)*

🔴 **THE NAME SAYS SIZE AND THE REASON IS LAYOUT, AND SEVENTEEN CALL SITES BELIEVED THE NAME.**
The justification below is measured on **a two-button row at `flex: 1` / `flex: 2`**, where
`regular` wraps to 74px. **A stacked full-width button has the whole 295px and cannot wrap** —
measured at `regular`: **49px, one line**. So on a stack the class buys nothing and costs 12px
type and a 14px radius against the primary's 14px and 18px.

| | primary | secondary, `compact` |
|---|---|---|
| height | 47px | 44px |
| font-size | 14px | **12px** |
| border-radius | 18px | **14px** |

**Same width, stacked 8px apart, differing on three properties at once.**

⚠️ **AND THE RULING IS NOT "MAKE THE PAIR MATCH".** 🎓 Sierra: these are not peer actions. Only
one of the adjust journey's five was a form **reset**, and that one became a `ghost` text action.
*"Keep my current plan"* is the **decline on a consent screen** and stays a real button —
**quietening a decline is a dark pattern**, and matching it to the accept says they are peers.
Four became `regular`; one became `ghost`; none became a smaller slab.

🔑 **The precedent this sitting had to clear:** the founder raised *"all our cta buttons are very
flat visually"* on 2026-09-24, the board ruled the answer was a missing Button component with
elevation as a property, **and that shipped** — `--shadow-lifted` went 0 consumers to 3. **The
complaint survived its own fix**, which is why the second sitting looked at structure instead of
polish. If it survives this one too, the buttons are not the problem.

**Gate:** `components/ui/buttonSizeScope.test.ts` — the journey carries zero `fullWidth`+`compact`;
the **12 elsewhere are declared debt that cannot grow**, because the founder declined the
all-nine-screens option and the board shipped only the journey.

#### 📐 Action rows use `compact`, because `regular` wraps

Measured at 375pt in a two-button row at `flex: 1` / `flex: 2`:

| | height |
|---|---|
| `.btn--regular` | **74px, both labels on 2 lines** |
| the same in sentence case, no tracking | **identical 74px** |
| **`.btn--compact`** | **44px, 1 line** |

`regular`'s `padding: 15px 20px` eats the width. **The founder's *"too big/fat"* was wrapping, and
the cause is the size class — not the copy and not the uppercase, both of which were measured and
cleared first.**

⚠️ **This does NOT hold at 320pt** — still 62px and two lines. Reported as `ACTION-ROW-320-01`
rather than claimed fixed; every currently supported iPhone is 375pt or wider.

#### 📐 An inline override on a `Button` is one of four species *(CTA-INLINE-PAINT-02, Design Board 2026-11-20)*

A `<Button>` whose `style={{…}}` sets `background`, `borderRadius`, `fontSize`, `padding`, `minHeight`
or `height` (the gate's `OWNED` list) is counted per call site by `buttonInlineOverride.test.ts`, which
may only fall. ⚠️ `color` and `fontWeight` are not counted. Each site is one of four kinds, and each kind has one answer:

| Species | Answer |
|---|---|
| **A. Named off-palette paint** (Strava orange, Apple's black sign-in) | Stays. Listed in the gate's `NAMED_EXCEPTIONS` by **file + property + value + reason**, so only that paint is exempt. Apple's geometry is still counted |
| **B. State painted inline** | Switch variant (`soft` once saved, `primary` before), never paint the state |
| **C. `ghost`/`quiet` carrying their own geometry** | Variant stays. Off-scale type moves onto the scale, a `background` the class already sets is deleted |
| **D. A filled CTA off the scale** | `regular`, or `compact` only in a side-by-side row. No new size |

📐 **No text-control size exists, on a measurement.** The ruling allowed at most one, only if a majority
of the 30 C sites shared a geometry. They do not: the commonest padding, `6px 0`, is on **6 of 30**. So
a C site's own geometry and type stay inline, as counted debt, until its screen is paid, and paying it means a design
decision about that screen, not a sweep.

**Named exceptions** (the gate fails if one is no longer on a `<Button>` in its file): `MeScreen.tsx`
`background: var(--strava)` · `app/auth/login/page.tsx` `background: var(--ink)` · `BackButton.tsx`
`padding: 0` (the arrow sits on the screen's content edge).

### 38b. Choice vs action *(Design Board 2026-12-14, `CTA-STANDARD-01`; option C by the founder)*

A runner on the link picker could not tell the runs, the manual row, *Back* and *Just mark it done* apart: a card
choice and a secondary button wore the same surface (`--card` + 1px edge). **The cue goes on the CHOICE**; actions
keep their surfaces (`GHOST-AFFORDANCE-01`).

| | Looks like | Owner |
|---|---|---|
| **Choice** (pick one of several cards) | an empty ring (`--mute`, for 3:1 under WCAG 1.4.11; `--chrome-edge` was ~1.4:1) before it is picked; `--moss-strong` fill + tick, `--moss-soft` ground after. The ring is `aria-hidden`: the card's `aria-pressed` carries the state | `ChoiceMark`, on `CardSelect` (row and tile) and interactive `RunStatCard`. A locked card shows its badge instead |
| **A recorded run not linked yet** | Today's unlinked card, on every screen: `UNLINKED_RUN_EDGE` (1px dashed `--line-strong`, so picking moves nothing) + the kicker *Not linked yet · 07:12*. A picked run turns solid moss | `unlinkedRunKicker` (`lib/ui/doneActuals.ts`), shared by Today and `RunStatCard` |
| **Action** | a `Button`, label in **sentence case** (§ 38). Never `textTransform` or a micro-label spread on the button itself; a heading *inside* a compound button is not the button's label | `buttonInlineOverride.test.ts` |
| **Back** | the header's, only. A sub-view (the link picker, the skip confirmation) registers with the screen so the header back steps back to the session first | `subViewBackTarget` (`lib/ui/sessionSubViewBack.ts`) |

**The picker, as built:** runs first → *Not in the list? Enter it manually* (a surfaced row) → *Link this run*
(primary, disabled until picked) → *Mark done without a run* (secondary, → reflect). **Stacked, full width, `regular`**,
a recorded departure from `SESSION-ACTIONS-01`'s 2:1 row: measured at 375, the secondary label needs 175px, so 2:1
wrapped it to a 62px row, and at natural widths the primary came out narrower than the secondary (138 vs 193).

⚠️ The skip confirmation keeps its *Back*: it is the "no" of a yes/no, not navigation. Chips and segments are
unchanged; they already read as choices.

### 39. IconButton — a control whose whole label is a glyph *(Design Board 2026-09-25, `ICON-BUTTON-01`)*

`components/ui/IconButton.tsx` + `.icon-btn` in `globals.css`. `BackButton` is a **thin wrapper**
over it and its contract is unchanged.

🔴 **The finding was a NAMING ERROR, not a missing component.** `BackButton` already *was* this
primitive — 44px, circle, `--bg-soft`, a required label, with its own contract — but it carried the
name of **one of its uses**. Everything else needing that shape could not reuse it, because reusing
it would have meant calling a close button a back button, so 13 controls were hand-rolled instead.
`ModifyPlanSheet`'s close was `44 / 44 / 50% / --bg-soft`: byte-for-byte the documented spec, written
out again. Collins: *"a taxonomy error at the naming layer produced 13 hand-rolled controls."*

🔴 **And 5 of the 12 had no accessible name.** One was truly silent (an SVG); four were the distance
stepper, where a screen-reader user hears *"minus, plus, minus, plus"* with nothing to say which
number each one moves. **`ariaLabel` is a REQUIRED prop** — an icon button that cannot be named
cannot be constructed, so the compiler stops the next one rather than a reviewer. `:860` records
that the 44px rule was standing **and ignored by half its instances**, which is what a rule with no
mechanism looks like.

| Shape | Surface | Edge | Use |
|---|---|---|---|
| `circle` | `--bg-soft` | `1px var(--chrome-edge)` | Back arrow, sheet close. A surface that says "control" |
| `square` | `--bg-soft`, `--radius-sm` | `1px var(--chrome-edge)` | Inside a bordered group (steppers) |
| `bare` | none | **none, deliberately** | A glyph in a dense row (notification bell, move handle) |

⚠️ **This table said `square` was `--card` until 2026-09-26 and the code had said `--bg-soft` since
`BUTTON-SYSTEM-01`** — Silvanto's ruling that *"an icon button sits IN a surface, not on one"*
landed in `globals.css` and not here. Two grounds for one idea, in two documents, is the
`--surface-moss-wash` shape.

#### 🔴 The edge — `ICON-EDGE-01` (Design Board 2026-09-26)

Founder: *"can we bring those inline with our nav bar visual? I.e. opaque, edge, contrast."*

📐 **Measured: `--bg-soft` separates from `--bg` by 7.7 levels and from `--card` by 23.3, and
13 of the 15 circles sit on a header, which is `--bg`.** On the ground that matters the surface was
doing **less than the warm nav tint the founder could not see** (10 levels). The edge does
**29.7 / 32.0**, against both.

⚠️ **It finishes an old ruling.** `:191`: *"If a card needs emphasis, it is an inset: `--bg-soft` +
**one hairline**."* This control shipped the inset and forgot the hairline.

⛔ **NO ELEVATION**, and it is an arm of the gate rather than a sentence here, because Collins —
who argued for the nav's full grammar and lost — predicted someone would add the shadow in six
weeks. `:242` / `:359`: elevation means floating **above** content. The nav floats; an icon button
sits **in** a surface.

⚠️ **Geometry moves 0.** `box-sizing: border-box` is app-wide, so the 1px border paints **inside**
the 44px floor. Verified in a browser at 44×44 on every shape. The floor stays a `min-width` /
`min-height` rather than a fixed size for exactly this reason.

**Every one takes `min-width`/`min-height` 44px** (`:262`, iOS HIG) — a minimum, not a fixed size, so
a larger glyph cannot shrink the target below it.

⚠️ **The inline-mark exception is narrow BY CONSTRUCTION and is the ONLY sanctioned way to be under
44px visually.** `SessionSteps`' 15px ringed "i" sits inside a 12px uppercase label; at 44px it stops
being an inline mark and becomes a button parked in a heading, breaking the line box. Silvanto: *"the
visual is right and the target is wrong, and those are separable."* `inlineMark` keeps the glyph and
grows the **hit area** with padding plus a compensating negative margin — **the runner sees 15px and
taps 44.**

⚠️ **A stepper is NOT an icon button** (Wroblewski). It has bounds, repeat-on-hold and a value it
announces; forcing it through this primitive gives the right pixels and the wrong control. The four
`+`/`−` controls keep their names and are filed as `STEPPER-CONTROL-01`.

**Name what the control DOES**, in the runner's words — "Close", "Increase distance" — never the
glyph, never a description of the icon.

**Mechanical check:** `buttonOwnership.test.ts` (no unnamed icon-only control; `ariaLabel` cannot
become optional) and `iconButton.markup.test.ts` (rendered, including that `BackButton` still draws
the documented arrow through the wrapper).

---

## Inert ask row (OPS-ATTRIB-01, Design Board 2026-09-28)

**A one-question ask that serves US, placed on a screen that serves the runner.**

Use when the product needs an answer the runner gains nothing from giving. The pattern's
whole job is to take as little as possible and to be honest about whose benefit it is.

| Rule | Why |
|---|---|
| **Renders LAST on the screen** | It is admin. Silvanto: *"today's job is the next decision; this is admin."* It sits below the closing voice moment rather than interrupting it |
| **Visually inert** — `--mute` label, `--line` borders, `--card` fill, **never `--moss`** | Moss is the CTA accent. On an ask row it claims a weight the row has not got |
| **No icon, no glyph** | `ICON-RULE-01`: an icon earns its place by meaning or by location on a list of ≥ 8 rows. One row is neither |
| **One tap to answer, one tap to dismiss, zero typing** | Wroblewski: a free-text field is a keyboard outdoors. A long-tail option is a *tap*, never a prompt |
| **44px minimum on every control** | A 13px pill does not reach it on padding alone |
| **Never returns once answered or dismissed** | An ask that reappears is a nag |
| **Behaviour-triggered, never calendar-triggered** | `design-rulings.md:266`, applied beyond upgrade prompts |
| **Displays no number** | Keeps it clear of `:208` (aggregating numbers) by construction rather than by argument |
| **Spacing comes from `var(--space-1…7)`** (4·8·12·16·24·32·48), never a px literal | `APP-SPACE-01`. ⚠️ The first cut of this component shipped `gap: 6px` and `marginTop: 10px` and **CI caught it, not the local suite** — `appSpacingScale.test.ts` enumerates via `git ls-files`, so a brand-new untracked file is invisible to it. A tie breaks **upward**: whitespace is a documented feature |
| **The copy names who benefits** | Sierra: *"this makes the runner no better at running, and I'd rather we admit that than dress it up."* |

⚠️ **It is an inline row, never a modal.** CLAUDE.md § UI Principles: no popups; modals are
for destructive confirmations, never for information.

**Reference implementation:** `components/shared/AttributionRow.tsx`.
**Mechanical check:** `components/shared/attributionRow.markup.test.ts` — asserts every rule
above against rendered markup, because a design decision that lives in a comment while the
markup says otherwise is this repo's recurring failure. Falsified three ways (Moss added, the
44px target removed, a text field introduced).

---

## § 7 Amendment — the bottom nav's selected state (NAV-ACTIVE-LOZENGE-01, 2026-09-28)

> ✅ **Gated by `components/ui/navActiveState.test.ts`**, which names `NAV-ACTIVE-LOZENGE-01` and `NAV-FADE-01` directly. ⚠️ It always was — this line exists because `UI-PATTERNS-ENFORCEMENT-01` measured the document and found the section never said so, which made a guarded rule read as unguarded.

**The selected tab carries a lozenge and a heavier label. Colour is never the sole signal.**

🔴 **The measurement that caused the amendment.** The active label was `--moss-strong`
(#557055) and the inactive `--mute` (#6D6963). Their relative luminance is **0.1418 and
0.1426 — 1.00:1, zero levels of greyscale separation.** The only difference between *"you
are here"* and *"you are not"* was **hue**, so in greyscale, or for a green-weak runner, the
nav did not indicate the current page at all. `aria-current="page"` was present and correct;
**WCAG 1.4.1 governs visual presentation, so aria does not discharge it**, and this document
already ruled *"state must live in the label, never colour alone"*.

| Rule | Why |
|---|---|
| A lozenge behind the active tab, `--nav-active-wash` | The non-colour signal. **A pseudo-element, never padding or a border on the tab** — NAV-SLIM-01 took the tap target from 69% to 98% of the bar and insetting the tab would hand that back |
| **0.08 alpha is a hard ceiling** | Measured: 0.06 → 14 levels, `--moss-strong` at **4.85:1**; 0.08 → 18 levels, **4.68:1**; **0.10 → 4.47:1, below AA.** Past the ceiling the active label fails, which is the opposite of the point |
| The active label is **heavier**, and the pair is declared | Collins: *a lozenge alone is a smudge behind a word that looks the same.* Declaring both weights stops the delta drifting when someone tunes the base |
| The label colours are **NOT** required to differ | They are still 1.00:1 and that is allowed once non-colour signals carry the state. A gate asserting the colours would fail on correct code |

⚠️ **Why a fill works here when the floating bar's own fill provably could not.** That
finding — *"a fill lighter than the ground vanishes on cards, darker vanishes on the ground,
ceiling 10 levels"* — was measured against **two** grounds. The lozenge sits on `--nav-bg` =
`--card` = **#FFFFFF**: one known ground. Different arithmetic, recomputed rather than
assumed, and the reference apps sample 15–18 levels — inside the same window.

## § 7b — the nav recedes while scrolling (NAV-FADE-01, ruled 2026-09-25, built 09-28)

**Translucency plus a backdrop blur. Never an opacity fade of the bar.**

📐 Measured: a whole-bar fade gives **4.47:1 at 0.9** (already below AA), **3.63 at 0.8**,
**2.98 at 0.7** — below even the 3:1 graphics floor. A translucent background *with* a blur
holds **≥5.23:1 worst case**, because the labels never lose opacity; only the surface behind
them does.

- **It stays pressable while receded.** `pointer-events` is untouched — § 6i records a nav
  icon under a sheet that dismissed instead of navigating.
- **`prefers-reduced-motion` disables the recede entirely**, not merely its transition.
- **Returns 150ms after scrolling stops.** Not direction-aware: a direction-aware nav invents
  the second question the board flagged (*"when does it come back?"*); *"when you stop"* needs
  no threshold to argue about.
- The **GuideSheet mirror never recedes** — it is a picture of the nav, not the nav.
- 🔴 **While receded, BOTH labels repaint to `--ink-2`** (NAV-FADE-CONTRAST-01).

### § 7b Amendment — the receded bar's labels darken (2026-09-28, same day)

**The 2026-09-25 amendment's *"blur holds ≥5.23:1 worst case"* was measured against our own
palette, not against content.** The bar is translucent, so its labels sit on whatever
**scrolls beneath it**:

| backdrop | active on lozenge | inactive |
|---|---|---|
| `--card` / `--bg` | 4.86 / 4.69 ✅ | 5.45 / 5.26 ✅ |
| **moss CTA** | **3.58 ❌** | **4.00 ❌** |
| `--ink` worst | 2.67 ❌ | 2.96 ❌ |

The AA boundary is a backdrop of **grey 220 — a light grey** — and it is reachable today:
`TODAY-CTA-CLEARANCE-01` was reverted, so the moss *"Log this session"* button is not docked
and scrolls straight under the bar.

⚠️ **Raising the opacity is not the fix.** AA over a moss CTA needs alpha **0.93**, which is
an opaque bar — it answers *"a bit opaque"* by deleting the effect.

✅ **The labels darken instead.** `--ink-2` clears AA over **every** backdrop — **5.51:1
against the worst possible, 7.40 over a moss CTA** — with no change to blur or translucency.
Under `prefers-reduced-motion` the recede is off, so the labels keep their resting colours; a
colour shift with no visible cause is worse than no effect.

🥇 **It is only available because of NAV-ACTIVE-LOZENGE-01.** The selected state no longer
depends on colour — the lozenge and the weight carry it — so the receded state is free to
repaint both labels without losing which tab you are on. **The two changes need each other.**

⚠️ **The gate now measures the WORST POSSIBLE backdrop, not our grounds.** Scoping a contrast
check to the surfaces we happen to ship is the error that let this through.

**Reference:** `.nav-tab--active` / `.nav-bar--receded` in `globals.css`,
`components/shared/useNavRecede.ts`. **Check:** `components/ui/navActiveState.test.ts`,
falsified four ways (lozenge removed, weights equalised, ceiling breached, whole-bar fade).

---

## Code redemption — `RedeemCodeLink`

**Ruling:** CHARITY-CODE-CONTROL-01 (Design Board, 2026-09-28), SHIP WITH AMENDMENT.

One control, one string, three placements. `components/shared/RedeemCodeLink.tsx` is the
only in-app route to redeeming a code, and it calls **Apple's** redemption sheet.

| | |
|---|---|
| **Label** | `REDEEM_CODE_LABEL` in `lib/subscriptions/redeemCode.ts`. Never a literal |
| **Placements** | `REDEEM_CODE_PLACEMENTS` — the wizard's final CTA, Upgrade, Me |
| **Treatment** | `Button variant="quiet"`, `--fs-caption`. Native only |
| **Check** | `lib/subscriptions/redeemCodeUsage.test.ts` |

### 🔴 The label must not name a programme

It said *"Have a charity code?"*. Apple's sheet is generic — it redeems any offer code
for the app — so the same control will serve ambassador and discount codes, and a label
naming one programme is a label rewritten every time a programme is added.

**Sierra's reason is the stronger one:** on the highest-intent screen in the product, a
prompt that says *other people got this free* is a downsell feeling for the ~all of
runners who have no code. Neutral and incurious is what a code-less runner reads past.

### 🔴 The sheet tells us nothing, so the control is not finished at the sheet

`presentCodeRedemptionSheet(): Promise<void>`. No success, no cancellation, no error.
**Wroblewski's blocking condition:** without a re-check the sheet dismisses, the screen is
unchanged, and the runner taps it again believing it failed.

Every placement therefore passes `onAfterSheet`, which re-runs `__rcIdentify` then
`POST /api/subscriptions/reconcile` — one owner, `runEntitlementRecheck` in
`DashboardClient.tsx`, shared with the mount-time check.

⚠️ **The test proves the prop is PASSED, not that the callback reconciles.** The
callback lives under `app/`, which vitest does not collect.

### ⚠️ Anchor to the final CTA, not to a named step

Every tier walks the same steps (WIZARD-PAID-INPUTS-TIER-01) and `injuries` is the last. **Anchoring to `isLastStep` still holds**: a step
name would move the control the next time the sequence changes.

**Beneath the CTA, not beside it** — Silvanto: the screen before the plan arrives is the
one place in this product where something is about to happen, and a prompt level with the
CTA competes with that moment.

### 🔴 Provenance, not a form (ZONES-INPUTS-01)

The HR tab carries one quiet row: **`From 51 resting · 185 max`**, with a chevron that
navigates to the HR card on Me. The founder asked whether the inputs belong on Me. **They
do** — a set-once value, listed under Me in `screen-architecture.md`, and the card carries
the Apple Health prefill, which is a **connection** action.

⚠️ **What was missing was the two numbers.** The screen claimed its zones were
*"personalised from your HR data"* and never showed that data. Sierra: a runner who can see
them learns **their zones come from two values**, and that one wrong value makes the whole
table wrong. A form would teach nothing.

⚠️ **Never an input here.** A once-ever form on a weekly-read screen is density, not
disclosure (Silvanto), and moving it would relocate taps rather than reduce them
(Wroblewski). Guarded by an arm that fails if an `<input>` appears.

🔴 **The brief that convened that sitting was WRONG and the correction is the lesson.**
It argued the HR inputs were *"the same shape"* as the runner's name (PROFILE-IDENTITY-01).
They are not: the name is ONE object displayed and edited; HR is an INPUT deriving a
DIFFERENT output. Uncorrected, the analogy would have produced a unanimous wrong answer.

### The modal question

Apple's sheet is a modal and not a destructive confirmation, so it hit
`ux-principles.md` § No popups head on. The board **amended that rule by name** to carve
out OS-owned sheets, on the single ground that we control neither their content nor their
dismissal. **A sheet we build is still bound**, and `Sheet.tsx` remains the only route
for one that is ours.

---

## Training Zones screen (ZONES-SURFACE-01)

> ✅ **Gated by `components/shared/trainingZones.markup.test.ts`** — four suites covering `ZONES-SURFACE-01` (the ceiling leads), the toggle, `ZONES-INPUTS-01` (provenance, not a form) and `ZONES-BEGINNER-BANDS-01`. ⚠️ Named here because the section did not say so and therefore read as unguarded.

**Ruled 2026-09-28. ⚠️ SPECIFIED, NOT YET BUILT** — this section is the spec the build
follows, recorded now because a SHIP ruling owes its pattern whether or not the code
lands the same day. Scope caveats: `docs/decisions/zones-surface-2026-09-28.md`.

One screen, entered from the **`Zones` row in "What Kit knows about you"** — the row near
the top of Me that already states the values, given the same tappable treatment as
`Benchmark` directly beneath it.

🔴 **THE FIRST CUT PUT THE DOOR IN THE WRONG PLACE AND NOBODY FOUND IT.** It went beside
the HR inputs, the FIFTH block down, nested under settings, because that is where the old
zone rows lived. The founder looked at the shipped screen and reported *"I seen nothing
done with hr zones and pace."*

⚠️ **And that row is a surface the brief to the board UNDERCOUNTED.** The Design Board was
told fourteen surfaces render zone information; this one was folded into a single
file-level count and never named, so the consolidation argument was never applied to it.
**One entry, on the row that already carries the value.**

```
┌───────────────────────────────────────┐
│  [ Heart rate │ Pace ]                  │  ← only tabs the DATA supports
│                                         │
│  NOT ABOVE                              │  ← the CEILING leads, at display size
│  145 bpm                                │
│                                         │
│  Z1 Recovery            ≤ 124 bpm       │  ← rows, quiet
│  Z2 Easy              125–145 bpm       │
│  Z3 The grey zone     146–160 bpm       │  ← OUR label. Never "Tempo"
│  …                                      │
└───────────────────────────────────────┘
```

### 🔴 The ceiling leads, and it has TWO equal forms

*"Not faster than 13:12 /mi"* and *"Not above 145 bpm"* are **the same sentence in two
units**, and the product's entire proposition is in it. Silvanto: the competitor
reference elevates one number and it is the right one.

⚠️ **THE HR FORM IS NOT A FALLBACK.** Measured across all 21 stored plans: **`meta.vdot`
is present on 10 and absent on 11**, tracking `meta.benchmark` exactly. **52% of runners
have no pace ceiling at all**, so treating HR as the degraded case would degrade the
majority.

### ⚠️ Never render an empty tab

Wroblewski. The toggle offers **only** what the runner's data supports: no benchmark, no
Pace tab; no HR data, no Heart rate tab. A tab full of estimates is worse than no tab.

### 🔴 The labels are ours — Z3 is the GREY ZONE

`INV-COACH-004`. The reference calls Z3 *"Tempo"*: a zone you aim for. Zonna's canonical
five-zone model calls it the band this product exists to keep runners out of. **Importing
their taxonomy would invert what we sell**, and a reference table that says plainly where
*not* to live is the most on-brand object in the app — Collins, and the reason this screen
is worth building rather than a settings page with our colours on it.

### A beginner sees four bands and no apology

`ZONES-BEGINNER-BANDS-01` (Coaching Board). `marathonPaceStr` / `hmPaceStr` are null for
beginners — that null is **§24b's segment gate**, not a claim about what they can be told.
The screen shows the four bands their engine produced and **nothing at all** where the
other two would be: every candidate sentence is either a soft prescription they will act
on, or a judgement. **Four bands that are all real beats six where two are apologies.**

### Not on Coach

`screen-architecture.md` puts *"Profile or settings"* in Coach's **does not belong**
column, and **Coach is paid-only while this content is FREE**. Coach keeps
zones-as-coaching (rings, discipline score, drift); this is zones-as-reference.

**Consolidation, not addition:** fourteen surfaces already render zone information. This
one replaces Me's rows rather than becoming the fifteenth.

---

## Chevron (CHEVRON-OWNER-01)

`components/shared/Chevron.tsx` is the **only** chevron. Import it; never redraw the path.

🔴 **THIS IS `ACTION-ROW-01`'S OWN LESSON, FINISHED — AND IT TOOK THREE GOES.** That
ruling exists because the chevron was a local `const` inside the Me screen, so the Plan
screen could not reach it and its tile shipped with no affordance. Its comment:
*"A PATTERN THAT IS A LOCAL VARIABLE CANNOT TRAVEL."*

⚠️ **The remedy put it in `ActionRow.tsx` — as a local `const` inside `ActionRow.tsx`.**
One level up, same trap, and **the Me screen's original copy was never removed**. Three
copies coexisted. So when `DashboardClient`'s compact `row()` helper gained a tap target it
could reach neither, and rendered a `<button>` styled **identically to the static `<div>`**.
Five rows shipped that way, `Benchmark` among them, and the founder caught it in almost the
same words he used the first time: *"it isn't obvious it's clickable. Don't we have a
pattern for that already?"*

**Two row shapes, one affordance.** `ActionRow` is title + subtitle + chevron; `row()` is
label + value + state dot. Both are legitimate. What has to be shared is the **affordance**,
not the row — which is why the chevron is its own module and not a prop on one of them.

**Check:** `components/shared/chevronOwner.test.ts` — two arms, both falsified. One fails on
a second copy of the path anywhere; the other fails when `row()` renders a tap target
without it, which is the original defect rather than a duplicate of it.

---

## Me is an index (ME-PURPOSE-01)

**Me lists what you can change and opens a screen for each. Nothing lives on Me.**
Every row is a **door**, not a room. Screen job: `screen-architecture.md` § Me.

🔴 **MEASURED AT THE SITTING:** MeScreen was **780 lines**, **8 top-level blocks**,
**11 `onClick` handlers, 6 raw `<button>`s** — and **ZERO `<ActionRow>` usages**.
⚠️ **`ACTION-ROW-01` was created BECAUSE of Me** (*"we have them under Me profile so we
should have a standard pattern for these"*) **and Me did not use it.** Its only call site was
elsewhere. **A pattern extracted from a screen that the screen never adopts is what a drawer
looks like from the inside.**

⚠️ **This board's charter records the Coach screen's failure as "seven blocks, no
subject". Me had EIGHT** — undiagnosed because Me is *supposed* to be a list of things. A
list is only tolerable when each row is a door.

### The refusal is the point

Collins: Me accumulated because it is the only screen with **no refusal** — *"configuration"*
refuses nothing. The rule supplies one: **any control that is not a row does not belong.**
Today, Plan and Coach can each say *"that doesn't belong here."* Now Me can too.

### The measure

**Time to the thing you came for** (Sierra). Nobody reads Me; they arrive having already
decided, and the only question is how fast they can leave.

### ⚠️ The rule binds now; the moves are staged

Sierra's sequencing, taken over Collins' preference to move everything at once. The
immediate effect is that **nothing new may be added inline**. Existing blocks are a
**declared, non-growing baseline** in `meIsAnIndex.test.ts`, whose second arm fails if debt
is paid down and the register is not lowered — because a baseline that only catches growth
rots upward invisibly.

**Precedent, not exception:** the Training Zones screen (2026-09-28) is a row on Me that
opens a focused screen. ⚠️ `ZONES-INPUTS-01` stands: the HR form stays until it gets **its
own door**, which is not the same as relocating it into the zones screen.

### How a door is built (ME-DOORS-01, 2026-09-28)

**Reuse, not invention: `activeSection` ALREADY is the door mechanism.** `MeScreen` has
carried `'main' | 'quit' | 'delete-account' | 'support' | 'plan-history'` with early returns
for as long as those screens have existed. A door extends that union; it does not add
navigation. Three parts, no more:

1. A value in the `activeSection` union.
2. An early return above the index render: `if (activeSection === 'x') return (<><BackButton … /><ScreenHeader … />…</>)`.
3. An `<ActionRow>` on the index whose `onClick` sets it.

**The row's `subtitle` carries STATE, not a restatement.** `Heart rate → 51 / 185 bpm`, or
`Not set, so your zones are estimated`. ⚠️ This is what lets a nudge survive the move: the
amber card it replaced read *"Set your resting and max HR **below**"*, and `below` becomes
false the instant the block is behind a door. A door that strands its own prompt has moved
the control and lost the reason for it.

**Labels are named once** (`meDoors.ts`, or the screen's own export). The row label and the
screen title are the same string by definition — the runner taps a word and expects to
arrive at it. Written twice they drift, and each surface still reads correctly alone.

### ⚠️ THREE doors, not five, and the number is implementation

The ruling owns the principle; the door count is architecture. Measured per BLOCK after the
sitting (the sitting's numbers were per SCREEN, and correct):

| Block | Contents | Door? |
|---|---|---|
| Display | 2 segmented controls | ✅ folded into **Preferences** |
| Notifications | 1 toggle + 1 row | ✅ folded into **Preferences** |
| Heart rate | a form, ~160 lines | ✅ its own door (`ZONES-INPUTS-01` satisfied) |
| Plan adjustments | 111 lines, paid-gated | ✅ its own door |
| Connections | already 2 `ConnectionRow`s | ❌ **already rows**; a door onto two rows is a tap |

**A door onto two segmented controls is one more tap and an emptier screen** — Wroblewski's
lens argues against that as hard as the ruling argues for it. The gate is on the row for a
paid-only door: a free runner sees **no door**, never a door onto a locked room.

### 🔴 A door changes where BACK means — and what an ANCHOR can reach

**Three navigation breaks came from `ME-DOORS-01`, all silent, and none of the broken code
was edited by the move.** Check these three before moving any block behind a door:

1. **Anchor scrolls die.** `ZONES-INPUTS-01`'s provenance chevron did `setScreen('me')` then
   `getElementById(HR_CARD_ANCHOR_ID)?.scrollIntoView(…)`. Behind a door the element does
   not exist, `getElementById` returns **null**, and the optional chain swallows it: **no
   error, no log, a control that does nothing.** Its markup test asserts the chevron
   *renders* and cannot assert it *goes* anywhere.
   > **An anchor scroll is a navigation dependency on layout.** Replace it with opening the
   > door (`openSection`), never with a deeper anchor.
2. **A screen reached only from a door must return TO that door.** `reshape`'s only entry is
   the `plan-adjustments` door; `onBack={() => setScreen('me')}` dropped the runner at the
   index having lost their place.
3. **A screen reached from BOTH a door and the index needs a return-to.** The zones screen
   gained a second entry, and one hardcoded back is correct for one of them and wrong for
   the other. Use the `redeemReturnTo` shape already in `DashboardClient` — it exists for
   exactly this — and pass the origin: `onOpenZones?.('heart-rate')`.

**The mechanism:** `MeScreen` is conditionally rendered, so it **unmounts** between screens
and `activeSection` resets to `'main'`. That is why Back lands on the index by default, and
why `openSection` works — the request is held in `DashboardClient`, applied on mount, and
**cleared immediately**. An uncleared value re-opens that door on the runner's next visit
from anywhere: invisible sticky navigation. Contract: `docs/contracts/components/me-door-navigation.md`.

### ⚠️ A door must say its name ONCE

Two of the three doors shipped with a duplicate title, and **neither was wrong when it was
written**: `Plan adjustments` carried a verbatim `<SectionLabel>Plan adjustments</SectionLabel>`,
and `HRZonesSection`'s card header (`Heart rate zones`) sat under a `ScreenHeader` reading
`Heart rate`. That header's own comment said *"parallels Race benchmark row: title +
sublabel framing"* — **correct while the card sat among other cards on an index, and a second
title once the card became the whole screen.**

> **A relocation makes correct code wrong without touching it.** A move needs its own check;
> a green suite says nothing about it.

⚠️ **Relocate the sublabel, do not delete it.** The HR card's explanatory line became
`HEART_RATE_SUB` on the door's `ScreenHeader`, so the words the runner reads are unchanged.
Dropping it would be a silent copy cut hiding inside a layout fix. Gate:
`meDoorTitles.test.ts`, which derives the doors from the source rather than listing them.

### 🔴 SECTION MEMBERSHIP IS POSITIONAL, AND NOTHING TYPES IT (ME-ORDER-01)

A card on Me belongs to **the last `SectionLabel` above it**. Remove a heading, or insert a
card, and everything after it silently re-parents. **This happened twice in one day**, both
times passing `tsc` and the full suite:

- `Plan adjustments` inherited `Connections` when its duplicated title was removed.
- `Preferences` + `Connections`, built deliberately as an **unlabelled pair**, rendered as
  part of `Your training`.

> ⚠️ **AN UNLABELLED CARD PLACED AFTER A HEADING INHERITS THAT HEADING.** The only
> unlabelled position that reads as its own group is **above the first heading**, which the
> identity region occupies. There is no third option.

**Two rules, both mechanically checked** (`meOrder.test.ts`):

1. **`ME_SECTION_ORDER` is the order.** The screen and the gate read one list.
2. **A heading governs at least two items.** *"A heading that governs one row is not a
   heading"* (Collins) — it is a category pretending to be content. `Account` was a heading
   over one read-only email row; it dissolved into the identity region.

⚠️ **The count moved and the principle did not.** The board ruled seven labels → five; I
argued four, on the grounds that two single doors need no heading. The render disproved it,
and five was right. **The card holds two doors, so `Setup` governs two items and qualifies.**

### ⚠️ A door's subtitle may not assert a negative it cannot know

`Connections` shows live state so that hiding the rows does not hide the status
(Silvanto). Its source state had **three** meanings in two values: `healthkitConnectedAt`
was `string | null`, initialised `null`, and only ever *set* when truthy — so *"not
connected"* and *"not loaded"* were the same value. Harmless while the only reader asked
`!!`, and a **false negative flashed on every open** the moment a row says *"Not
connected"*.

**Unknown returns `null` and the row renders no subtitle.** *Empty means calm, not broken.*

⚠️ **And match the sibling's LENGTH.** The first draft ran to 46 characters and wrapped to
two lines beside `Heart rate`'s 36, which fits one. Caught by rendering it, not by reading
it. Two lines on an index row is density, on a screen whose job is to be left.

### 🔴 The gate measures the INDEX, not the function

`meIsAnIndex.test.ts` first bounded the whole `MeScreen` function — and because doors are
rendered BY `MeScreen`, moving two sections behind one left every number identical. **The
value was right and the population was wrong**, this repo's most-recorded check failure.
The region now starts at the last early return, an arm asserts that anchor sits after every
door, and a second arm proves what left the index is findable in one rather than deleted.

---

## Disclosure vs density — when a chevron is the wrong answer

*(Design Board, 2026-10-08, `RESHAPE-MOMENT-01`. Silvanto's "density, not disclosure",
now a pattern rather than a position stated twice in a register.)*

**A collapsed disclosure is correct when the content is one thing the runner may or may not
want. It is wrong when the content is SEVERAL things of different weight**, because
collapsing them does not reduce the reading, it just hides the structure and makes the
runner reconstruct it.

**The measured case.** Me → Plan adjustments → *"What we watch for"* held **eight distinct
signals** in one 12px run-on sentence behind a chevron. Two taps to read one truncated line.
The founder's words were *"very wordy"*; the defect was **hierarchy**, not length — eight
things flattened to one, with the runner doing the sorting. Un-collapsed and given eight
rows, it is the same scroll with the structure visible, and **one fewer tap**.

| Use a disclosure | Use density |
|---|---|
| One optional thing (a legal note, a rarely-wanted detail) | **Several things of different weight** |
| The runner has already decided they don't need it | The runner cannot tell what is in there without opening it |
| Opening it answers a question they asked | Opening it reveals a list they now have to parse |

⚠️ **Order the rows by HORIZON, nearest first.** Readiness is checked before this morning's
session; an efficiency trend spans six runs. Alphabetical or declaration order puts the
sorting back on the runner, which is the Coach screen's documented failure (seven blocks, no
subject). Encoded as `WATCHED_SIGNAL_ORDER`, not as the object's key order, so it is a
decision rather than an accident of typing.

⚠️ **Set the type size ONCE on a wrapper and let the rows inherit.** `TYPESCALE-APP-GATE-01`
counts *usages*, not distinct sizes, and 13px is the app's most-used size and deliberately
undeclared, tracked on a ratchet. Eight rows each declaring 13px grows that register by
eight. **Two attempts were caught by that gate before this landed** — the second still read
247 vs 246 because the heading and the list each declared it where the Button they replaced
declared it once.

🔴 **A list of what the product watches for is NOT a feature list, and the line is the
framing.** It describes what is **looked at**. It may not promise what is **caught**:
`DETECTED_TRIGGER_TYPES` holds eight signals and **seven have never fired in production**.
Nor may it merchandise — the SLT killed *"a settings screen that merchandises"* unanimously
(Me is the lowest-frequency surface, so the worst place for a conversion moment). No tier
language, no CTA. Enforced by `lib/analysis/watchedSignals.test.ts`.

### Answers readback: both halves of that table on one surface

*(Design Board, 2026-12-07, `WIZARD-ANSWERS-READBACK-01`. Built 2026-12-08.)*

`components/shared/AnswersReadback.tsx`, on the plan preview under the plan arc. **Closed, it is
one optional thing** (most runners trust the plan, so it costs them nothing): title, the
summary line, a chevron that turns down when open, `aria-expanded`. **Opened, it is density**:
every answer, grouped by `lib/ui/wizardReadback.ts` (the race, you now, your week), **value
first and label under it**, which `ActionRow`'s title-first layout cannot express, so the rows
are ActionRow-shaped but not ActionRow. Each row is a 44px button back to **its own** question.

- **Rows come from the runner's step sequence, never a list.** A step neither grouped nor
  declared as having no answer throws. Teaching screens have no row.
- **Skipped reads "Skipped"**, plus its consequence where the founder has written one.
- **An answer the plan was adjusted for carries a third line** (Design Board 2026-12-11, `WIZARD-ADJUSTED-FOR-YOU-01`): what the plan changed, under the label, 12px `--ink-2` (a fact about their plan, not a caption). It comes from the planner's stamp (`meta.adjustments`, §135), **never from the answer**, so *Hip* gets none. The closed summary then gains one clause, *"· adjusted for your knee"*. Not in *Why this plan* (3-note cap) and never a card of its own.
- **The same lines have a second home on Plan** (Design Board 2026-12-11, `PLAN-ADJUSTED-FOR-YOU-01`): under *Why this plan*, after the capped notes, one plain `--ink-2` 12px line per stamp from `adjustmentLines`. **Outside `PLAN_RATIONALE_MAX_NOTES` / `_MAX_WORDS`**, never a `CoachNoteBlock`, so a line can never push a note out. A stamp with no notes still renders the label. Check: `lib/plan/planScreenAdjustments.test.ts`.
- **The preview's difficulty card says the reason, never points at one** (Design Board 2026-12-11, `VOLUME-SHORTFALL-NOTE-SILENT-01`). The preview renders no *Why this plan* notes, so a card sentence that cites one (`DIFFICULTY_SHORTFALL_NOTE`) is shown as `DIFFICULTY_SHORTFALL_LEAD` followed by the cited note itself (`citedShortfallNotes`: the Plan screen's rank, uncapped, the runner's units), in the card's own type. Check: `lib/plan/difficultyShortfallCited.test.ts`.
- **One-question edit:** the step's CTA becomes "Rebuild my plan"; if the new answer makes
  another required step due (a time goal needs a target), it walks there first, and the button
  reads "Continue" until the tap will rebuild. Back restores every answer as it was and returns
  to the plan, with no rebuild.

Check: `components/shared/answersReadback.markup.test.ts`, every sequence at free and paid, with
and without strength, each row clicked for real; falsified by dropping a rendered row, ungrouping
a step, pointing a row at another step, dropping a value from the wizard, and dropping a field
from the back-restore.

---

## Run the engine on the page — the proof pattern

*(Design Board + Coaching Board, 2026-10-08, `RESHAPE-MOMENT-02`. Names the pattern
`SameWeekTwice` (W-04) established and `WhenItNotices` now reuses, so the third instance has
something to conform to instead of a precedent to re-derive.)*

**A marketing section that makes a product claim should RUN the product, not describe it.**

| | |
|---|---|
| **Weakest** | A list of what the product does. Killed twice: the three-card proof band, and W-03's commitments block |
| **Weak** | A screenshot. Evidence about a screenshot |
| **Strongest** | The real function, called at render time, printing its real output |

🎪 Collins, which is the argument: *"a competitor can write 'we adapt your plan' this
afternoon. What they cannot do is run their own engine on the page and print the sentence it
produces."*

### The four rules, each bought with a defect

1. **The PRESCRIPTION comes from the engine.** `generateRulePlan` at render time, out of a
   published plan, so the block cannot drift from the plan it cites.
2. **The VERDICT is the product's own function**, not copy that paraphrases it. If the
   product's wording changes the section changes with it, because it **is** the wording.
3. 🔴 **THE SCENARIO HALF IS LABELLED ON THE SURFACE.** Hutchinson's binding condition:
   *"use real generated plans, or do not build it. The outcome half is where you will be
   tempted to invent numbers."* A runner's inputs have to be constructed; **say so in the
   copy, on the page**, as both instances do.
4. 🔴 **CLAIM ONLY WHAT THE FUNCTION ACTUALLY DID.** `WhenItNotices` had to be told this:
   `computeSessionDiff` returns **no structural change** for `zone_drift`, so the block says
   *"no session was moved"* rather than implying a reshuffle. **Measure the output before
   writing the sentence about it.**

⚠️ **The constructed half must be derived, not typed.** `WhenItNotices` builds its
illustration from `ZONE_DRIFT_ABOVE_CEILING_PCT + 18`, so it cannot drift below the threshold
it exists to cross.

⚠️ **The block returns `null` rather than printing a stale sentence** if the engine stops
producing a trigger for its input. A proof that has quietly stopped being true is worse than
no proof.

⚠️ **A test asserting on a literal must not live inside the population of a guard that counts
that literal.** `whenItNotices.test.ts` sat in `components/marketing/` and its two assertions
naming `surface="card"` were counted by `sectionSurfaces.test.ts` as two extra white
spotlights. The guard was right. Marketing guards live in `lib/marketing/`.

### Amendment — un-collapsing is half the job; the rows still need a VALUE *(RESHAPE-MOMENT-04, 2026-10-08)*

🔴 **The first build of this ruling un-collapsed the eight signals into eight label-plus-
sentence rows, and the founder's verdict was *"boring and just a list of words. It's awful."*
He was right, and this document already said why:**

> § Metric Pair — *"large numbers, small muted labels underneath; value always dominates"*

**A list of eight prose rows has no value in it at all.** Legibility was fixed and craft was
not, and the gap is not a matter of taste: a surface whose documented pattern is metric
hierarchy was given prose.

**What fixed it:** every row leads with its **real threshold** — `+7 bpm`, `20%`, `1.4×` (1.3× since 2026-11-21, WATCHED-SIGNALS-DISCLOSURE-01),
`15%`, `3 in a row`, `−8%`, `3 sessions`, `82%` — at 20px/700 tabular-nums above a 12px label,
grouped under three horizon headings using the documented `MICRO_LABELS.sectionLabel`.

⚠️ **THE NUMBERS WERE ONLY PRINTABLE BECAUSE THEY HAD JUST BEEN RATIFIED.** The Coaching
Board gave every one of these thresholds a principle on the same morning (§2 Am.5, §124,
§109 Am.1). **Before that they were undocumented magic numbers, and putting them on a screen
would have asserted a precision nobody had defended** — the three-card proof band's error.
**A number is not publishable because it is true; it is publishable because it is defended.**

⚠️ **Derive every figure from its constant.** `watchedSignals.ts` builds each one with a
template literal off the live export, so a board ruling that moves a threshold moves the
screen with it. A hand-typed `20%` passes on the day it is written and drifts silently
afterwards; `watchedSignals.test.ts` fails if any figure stops being interpolated.

⚠️ **`−` is U+2212, not a hyphen.** At 20px display weight a hyphen-minus reads as
punctuation.

## Changing a plan, one journey (Design Board `SAVE-PATTERN-01`, 2026-10-18)

**Run or strength, a plan change has one shape:** full-screen edit (back arrow top-left) → *Here is what changes*
(consent, below; strength only when an existing plan changes, since a first build has nothing to compare) → accept →
**land on Plan with one readback line naming the change.** Before this the run edit was a bottom sheet, the save
ended in silence, and strength said its line on the setup screen, away from the change.

- **The readback** names the change in the runner's terms, from the same owner as the diff
  (`lib/ui/planChangeReadback.ts`): *"Plan updated. Tuesday's run is now on Wednesday."*, never a bare "Saved".
  FieldReadback weight, top of Plan, until the runner leaves the screen. No toast, no icon, no auto-dismiss.
- **While saving** the primary button carries the state and nothing else moves. **A failure** is an `InlineError` in
  the same place, naming what was not saved. The progress animation `MODIFY-CONFIRM-DIFF-01` declined stays declined;
  the wait is cured by a faster save, not decorated.
- **The run edit is a screen, not a sheet** (reverses P-02's sheet by name). R-5's logic survives: the Apply bar
  arrives at the bottom when an edit is pending. ZONES-HR-SHEET-01 still governs one-field input sheets.
- **One frame for both consent screens:** `components/shared/ChangeConfirm.tsx` (back arrow, title, Accept / Keep, the
  failure line); `ModifyPlanConfirm` and `StrengthChangeConfirm` own only their bodies. Strength sessions in the diff are
  labelled by KIND, never by length, or two different sessions of the same length read as no change.
- **The save is faster too:** independent writes run together (`lib/planSaveLatency.test.ts` counts the round trips in
  series: 3 on a day swap, 5 on a new calendar; it was 4 and 13).
- **Built 2026-10-18. Check:** `components/shared/planChangeJourney.markup.test.ts`.

## Confirmation diff — consent, not reveal (Design Board `MODIFY-CONFIRM-DIFF-01`, 2026-10-13)

**The pattern.** A screen that asks the runner to accept a change the engine has already
computed is a **consent screen**, not a reveal. 🧭 Zhuo: *"the closest thing to it in the
product is not the generating ceremony, it is a checkout page. A reveal and a consent
screen want opposite things."* It front-loads, it is scannable, and it is boring on
purpose. **The board explicitly declined a chart, an illustration, a ceremony and a
progress animation** — recorded so they are not re-proposed.

**Four rules.**

1. **Name the scale, and name the filter.** Two blocks at different horizons (whole plan
   vs one week) each carry an eyebrow. Where a block renders only *changed* rows, the
   eyebrow says so — *"What changes this week"*, never *"This week"*. 📱 Wroblewski: a bare
   week label *"implies a week and delivers a filter"*. 📐 Live plans carry a mean of
   **3.6 sessions across 7 days**, so showing the whole week would be mostly rest rows.
2. **The accepted value outranks the one it replaces.** The struck-through old value drops
   a step on the type scale. It is context, not a choice. *"On a 375px screen, outdoors,
   that is two numbers of equal weight and a thin line."*
3. **A number that moves a long way says why, factually.** 🎓 Sierra: *"a 41% cut reads as
   loss."* The sentence states arithmetic the runner can verify on the same screen and
   **never claims the result is good, safe, enough, or that it will make them faster** —
   those are Coaching Board sentences (the W-03 precedent). Owned by
   `lib/plan/planDeltaExplain.ts`, which returns `null` when there is nothing honest to
   say. A sentence on every edit is noise.
4. **Label a session by its ROLE.** A long run is `type: 'easy'` with `role: 'long_run'`;
   `sessionRole.ts` is the single owner (INV-CLASS). 📐 Measured: **371 of 371** long runs
   on live plans were labelled *"easy"*.

**Enforced by** `components/shared/modifyConfirmDiff.markup.test.ts` — 7 arms, every one
falsified by breaking the thing it guards.

🔻 **Two proposals were NOT settled and need a device**: the transition into the screen
(Silvanto) and the title's type weight (Collins). Prototypes exist; neither has been felt
in the hand. They are recorded in `design-rulings.md`, not killed.



## Session screens: closed · open · logged (`SESSION-SCREENS-WOW-01`, Design Board 2026-10-21, ruled, not built)

The logged session leads with **the run** (Distance · Time · Avg pace · Avg HR, the verdict, the Zone Trace); the plan
follows under *What was planned*. **Zone Trace:** one band of the planned zones over time in the session colour, one HR
line, off-band segments in `--warn`, one sentence about the runner; no HR stream, the zone bar. **Session silhouette**
(time × zone) on the open screen and the Today card only, never Plan rows (UX-SESSION-GLYPH-01). Step rows: bold
quantity first, one line plus an optional why, a modality glyph at the left (S6). Closing marks *Logged · Linked · Zone
read*. **Colour:** into the trace and silhouette, a 6 px rail, section headers as session-colour text with a 2 px top
rule; never a fill, band, wash or gradient (*Type accent, not flood*, veto sustained). Prototype first.

**Built 2026-10-21 (phase 1a): the Zone Trace.** `components/shared/ZoneTrace.tsx`, drawn inside
`SessionCompleteCard` (in place of its ZoneBar) on both logged paths and in the share image; the read and the sentence
are `lib/ui/zoneTrace.ts` (`buildRunTrace`, one owner). Draws only at `TRACE_MIN_SAMPLES` (100) samples; below
that the card is unchanged. **Check:** `components/shared/sessionCompleteTrace.markup.test.ts` (replaces the bar, free
runs reach it, unchanged without a trace, token colours) and `lib/ui/zoneTrace.test.ts` (the sentence table).
**Built 2026-10-22 (SESSION-LOGGED-HERO-01): one zone signal.** The completion card is the only zone signal on every
logged surface. Post-run: How did it feel → card → Kit. A reopened logged session, every tier: the card first once RPE
exists, else *"How did it feel?"* opening the existing *Session details* fold. `RunFeedbackCard hideZoneSignal` where the
card sits above. Closing marks were not built. **Check:** `lib/ui/loggedHero.test.ts`.
**Built 2026-10-22 (SESSION-PRERUN-DETAIL-01): the session silhouette.** `components/shared/SessionSilhouette.tsx` under the
*Session structure* heading in `SessionSteps` (prop `silhouetteColour`), shape from `lib/ui/sessionSilhouette.ts`;
`SILHOUETTE_HEIGHT_PX` 40, no labels (the section cards name the parts). **Step rows stay Option E** (`SESSION-STEP-SLOTS-01`).
**Check:** `lib/ui/sessionSilhouette.test.ts`.
**Built 2026-10-22 (SESSION-TODAY-CARD-01): the 6 px rail.** `SESSION_CARD_RAIL_PX` in `SessionCard`, app and website.
The Today `ZoneBar` stays (HOLD-THE-ZONE-01). **No time range on the card** (it truncated the pace target, measured).
**Check:** `components/shared/sessionCardRail.markup.test.ts`.
**Build ruling (same day):** five logged states, L1 rich trace · L2 sparse (zone bar) · L3 no HR (reuse HR-SYNC-02's
*"Watch HR hasn't landed yet."* / retry) · L4 hand-logged avg HR (reuse the summary's amber ↑) · L5 hand-logged, no zone element. The
trace is revealed after RPE. Easy, long and recovery draw as a ceiling, not a band. Every change replaces or folds,
never adds height in the common state; each phase checks its screen's must-not-lose list.

---

## Share control — an icon, secondary (`SHARE-ICON-01`, Design Board 2026-10-31)

Every share action is the **iOS share glyph** (box with an up arrow, the bell's 1.6 line family) in an
**`IconButton shape="circle"`**: 44px, `--bg-soft`, the hairline, `ariaLabel` *"Share this week"* / *"Share this run"*.
It sits **right-aligned directly under the object it shares, outside it** (SAVE-IMG-01), on all four surfaces: Coach's
weekly read, session detail, post-run, the log sheet. Qualifies under ICON-RULE-01 by **meaning**, beside the bell.

- **Never a filled or text button.** The Coach share was a 52px full-width primary, the loudest control on the screen.
- **`circle`, not `bare`:** a lone glyph under a card is not a dense row (Silvanto, Wroblewski).
- **Status** moves off the label to a 12px `--mute` line beside the icon, `aria-live="polite"`, two seconds. Busy is
  the icon disabled and dimmed; no spinner.
- **The free "Share your week" row is not a share control** (it opens Upgrade) and keeps no glyph.

**Owner:** `components/shared/ShareControl.tsx`. Callers (`SaveImageButton`, Coach's `ShareWeekButton`) pass only
WHAT is shared; the owner holds the glyph, the circle, busy and the status words.

Held by `components/shared/shareControl.markup.test.ts`: no `<Button>` labelled Share in `app/` or `components/`, both
call sites render the owner, the owner is a named 44px circle with a polite live region. Falsified by restoring the
soft "Share" pill. Sitting: `docs/decisions/share-icon-2026-10-31.md`; mockups approved by the founder 2026-10-31.

## Staged race plan — base building, a checkpoint, then the race (NO-RUNNER-TURNED-AWAY-01)

*(Design Board 2026-10-24, SHIP WITH AMENDMENT (10). 🔲 **Ruled, not built**: the components below are the ones the
build must use; nothing renders this state yet. Coaching meaning: `CoachingPrinciples.md` §116 Am. 9.)*

**When.** A runner asks for a race their weekly volume cannot yet build to (§111). They get the race plan, staged,
never the refusal view (`REFUSAL-SCREEN-01` still serves §44 and §52).

| Element | Pattern |
|---|---|
| **First phase** | The existing `PhaseSummaryCard`, titled **"Base building"** (the SLT's name; "on-ramp", "get-running", "pre-plan" never reach a runner). It names the **checkpoint**: its week and the weekly volume it asks. A 0 km/week runner's first phase is **"Walk-run start"** |
| **The race block before the checkpoint** | An **outline**: an additive `PlanArc` prop for not-yet-built weeks, drawn from `--line`, no fill, no session rows; and a phase card saying it is built after the checkpoint. **Never a second bar row beside `PlanArc`** (`PreviewPhaseStrip` DON'T SHIP). Marketing renders of `PlanArc` are unchanged |
| **Today** | Mentions the checkpoint **only in the last week of base building**, in the existing coach-note slot |
| **The checkpoint** | The **observed** weekly figure, said plainly. **No progress meter** toward the target (Sierra: a filling bar turns a coaching threshold into a game) |
| **Passing** | One line on Today; the plan fills in. **No ceremony** (`MODIFY-CONFIRM-DIFF-01`'s decline stands) |
| **Not passing** | A **consent screen** in `MODIFY-CONFIRM-DIFF-01`'s shape: at most three options, the recommended one first, each saying what it changes, one factual sentence of why with the observed figure, never a training-effect claim |
| **No runs recorded** | Its own state; the first option is to log runs or connect Apple Health. **Never a typed number** (the coaching ruling is observed volume) |
| **Copy** | One owner, created with the screens, in the shape of `lib/plan/baseBuildCopy.ts`. The words are the founder's (approved 2026-10-24) |

**As rendered (Design Board 2026-10-25, `docs/decisions/design-2026-10-25-staged-screens.md`).** The first render of
these screens found four defects, ruled: **S1** rail labels wrap before they ellipsise (§12). **S2** a staged plan's
`PlanHeroMetrics` states the **weeks to the race** (the arc's denominator), the **checkpoint target** and the
**checkpoint date**, never the built weeks' "in total". **S3** the walk-run phase card carries a line
(`WALK_RUN_START_LINE`). **S4** the first-run card names a walk-run session "Walk-run", never "Easy". The base card's
line quotes where the ramp actually reaches (it said "about 8 km" beside "peak 9 km"). Local harness:
`/staged-preview`. Checks: `components/shared/stagedRaceScreens.markup.test.ts`.

**Held by** `INV-PLAN-STAGED-NO-RACE-BLOCK` for the engine half (built 2026-10-24: a staged plan carries no race-block
week and ends at its checkpoint). The screen checks named in the ruling land with the screens.

---

## Guided strength session — the device rules *(STRENGTH-GUIDED-DEVICE-01, Design Board 2026-11-04)*

Three corrections from the **first time this ran on a phone**. Each is a pattern, not a one-off.

### A primary action is STICKY when the page above it has no fixed length

The strength session screen lists one card per part. The founder's own session had **nine**, so
`Start session` sat below nine cards and the week's note and **he scrolled past without seeing it**.

> **The rule: when the content above a primary action is a list whose length the runner's data
> decides, the action pins.** Not "when it is long" — length is not knowable at design time, which
> is the whole failure. Use **`PinnedActions`** (RUN-ACTIONBAR-GROUND-01, 2026-12-23), as a child of the screen's root: it pins at
> `bottom: 0` and paints its ground down over `navReservePx()`. Never inside a card that clips.

🔴 **This rule said `bottom: calc(var(--nav-h) + …)` until 2026-12-23, and it was wrong.** A sticky offset resolves against
the scroller's padding box, and ours already reserves the nav (§ 7a says so). Counted twice, the bar floated 111pt above the
nav on the founder's phone with the session showing beneath it (`STRENGTH-SESSION-V2-01`). Judge a pinned bar inside the
app's scroller, never on a bare page: `/strength-preview` → *session*.

⚠️ **A header tick was asked for and NOT taken.** It puts an uncancellable state change beside the
back arrow (Wroblewski), and it fixes nine cards rather than any number of them.
⚠️ `STICKY-SCROLLER-01` applies: no ancestor between the bar and the root may gain `overflow`.

### Rest is a STATE, never a page

Resting used to be its own `GuidedStep` and therefore its own screen, so the runner left the lift
they were doing to look at a number and came back. **Silvanto: *"rest is not a step; it is the state
between two steps."*** The countdown is now a band inside the round's page; the part heading, the
prescription and the weight stepper stay on screen throughout.

The clock shrank from 56px to 38px in the move, deliberately: alone on a page it was the only thing
there; in place it must not out-shout the prescription above it.

### A sequence the runner cannot always follow needs a contents view

A gym is a **contended-resource environment and the first build modelled it as a queue** — no way to
see what was coming or to move between parts without ending the session. The contents control sits in
the top band and says where the runner is (`4 of 8`); it opens a **slide-up sheet**, never a modal
(CLAUDE.md § UI Principles: a modal is for a destructive confirmation), with its nav mirrored to the
bottom. Rows are real `<button>`s — a div with `onClick` is skipped by Tab, and a sheet that cannot be
reached by keyboard is a sheet that cannot be left.

**Jump lands on a part's FIRST round**: the runner is choosing a machine, not a set. An out-of-range
jump is **ignored, never clamped** — a stale index from a rebuilt session must not land somewhere
plausible, the same reasoning as `resumeGuided` refusing a step the session no longer has.

**Checks:** `components/dashboard/strengthGuided.markup.test.ts` (4 arms, 4 mutations red) ·
`lib/strength-bridge/guidedSession.test.ts` (19 arms, 3 mutations red).

---

### 40. FreeRunReadCard — the measured, unadvised state

`ACT-FREE-TEASE-01` / `ACT-FIRSTRUN-01`, SLT + Design Board 2026-11-12. Sitting:
`docs/decisions/activation-release-3-2026-11-12.md`.

**The job:** tell a runner who is not paying one true thing about the run they just finished, and
withhold what it means. It fills the hole where the paid read sits.

🔴 **It is NOT pattern 11's locked state, and the pattern was corrected rather than the build.**
Pattern 11 draws a locked percent as `—%` at 0.4 opacity, *"because the live percent is HR-derived
from `run_analysis` — paid"*. **That premise is false at ingest**: `hr_in_zone_pct`,
`hr_above_ceiling_pct` and `hr_pct_z1…z4_5` are written by `lib/health/adapter.ts`, the Strava
webhook and `link-activity` for every tier, because `HK-FREE-INGEST-LINE-01` moved the gate down to
the analysis. ✋ Silvanto: *"do not dress a real number in the withheld-number treatment — that
teaches the runner the number is fake."* So this is a **third state: measured, unadvised.**

```
┌─────────────────────────────────────────────┐
│  THIS RUN                                   │
│                                             │
│  64%                                        │
│  of this run was in Zone 3.                 │
│                                             │
│  Kit's read turns this into one thing to do │
│  next. That part is Pro.                    │
│                                             │
│  Unlock the read →                          │
└─────────────────────────────────────────────┘
```

**Structure**
- `--card`, `1px solid --line`, `--radius-lg`, padding `16px 18px`. **No rail** — see below.
- Eyebrow: `MICRO_LABELS.eyebrow`, `--mute`.
- Number: **`--fs-metric` (26px)** / 800 / tabular-nums / `--ink`, with the words beneath it
  (§ Metric Pair: never put the label above the value). ⚠️ **NOT `--fs-metric-lg` (38px)** — the
  first cut reached for it and `appTypeScale.test.ts` refused: 38 is a MARKETING size and the
  app's declared set is 10/11/12/14/15/17/20/26/44/56. 26 against 14px body is a 1.86× step.
  **Reaching outside the scale to get a bigger number is the type regression the veto exists for.**
- Sentence: `--fs-body` / `--ink-2`. Withheld line: `--fs-caption` / `--mute`.
- CTA: pattern 11's locked form — a `--moss-strong` text button, no background, no border, one tap
  target at `minHeight: TAP_TARGET_MIN_PX`. ⚠️ **The bare identifier, never `'44px'` and never a
  template literal**: the inline-44 ratchet refuses the literal and `buttonGeometry.test.ts`'s
  constant resolver reads only an identifier, so a template literal falls through to padding and
  reports 37px on a 44px control.

**⛔ NO RAIL, AND THAT IS THE RULING RATHER THAN THE STYLING.** P-01's pair draws moss for *held*
and amber for *cooked it*, and every other zone surface carries it. Hutchinson's SLT condition
withholds the verdict, and **a moss-or-amber rail IS the verdict, stated in colour** — the one
channel a copy review never checks. ⚠️ A *neutral* rail was the first answer and it was wrong:
`var(--line)` on a card bordered in `var(--line)` renders invisible at 375px, so it was a device
carrying nothing. **The absence of a rail is what reads as "no verdict"**, against the cards above
it that have one.

**⛔ NO EVALUATIVE WORD.** Binding, from the SLT: the split is a measurement, the advice is an
interpretation. `freeRunRead.test.ts` checks every sentence against a word list rather than trusting
a copy review. "Easy" is deliberately **not** on that list: `Zones 1–2` is a band name.

**One number, never four** (🎪 Collins: *"nobody feels a histogram; if we show all four zones on
free we have built a dashboard, and we killed dashboards"*). The band is the one the run spent
itself in, decided by `runEffortKind` — so no new threshold — except that the three structurally
hard kinds quote the **hard** share, because for a run meant to be hard the easy share is a true
number about nothing.

**States (all five ship together).** `measured` · `no_hr` · `absent` (renders nothing) · `loading`
· paid, which is unchanged and is the existing read cluster.
⚠️ **`loading` outranks `absent`**, because `freeRunRead(null)` answers `absent` both for "not
arrived" and "no run"; the caller holds a tri-state and the card honours it.
⚠️ **`no_hr` carries NO buy link.** An iPhone-only runner (ADR-011 §5) cannot buy heart rate from
us, and the type enforces it — `cta` does not exist on that variant.

**`example` — somebody else's run, in onboarding.** `ACT-FIRSTRUN-01`. The declaration replaces the
**eyebrow**, never sitting under the card as small print (✋ Silvanto: *"grey small print is what
every app uses to disclaim something it hopes you read as real"*), and the lock line and paywall
link do not render — a runner in onboarding has full access. Data comes from `DEMO_FIRST_READ` in
`lib/marketing/demoSurfaces.ts`, **by reference**, so the app and the website describe the same
runner on the same day (standing rule: *marketing stills must be the REAL components*).

**Owner:** `lib/analysis/freeRunRead.ts`. **Call sites:** `PostRunScreen`, `OrientationScreen`,
`/post-run-preview`. **Checks:** `lib/analysis/freeRunRead.test.ts` (13 arms) ·
`components/shared/freeRunRead.markup.test.ts` (23 arms); 12 mutations red across both.
⚠️ **Not seen on a device.** Rendered and measured at 375px in `/post-run-preview`.

## A failed SAVE says so under the control, and keeps the value

🧭 `USER-SETTINGS-TELL-THE-RUNNER-01` — Design Board 2026-11-14, SHIP WITH AMENDMENT.

A write the runner **made** — typed a number, moved a toggle — that does not reach their account
renders `<SettingsWriteError message={…} />` **directly beneath the control that failed**, in
`--danger-strong`, at 12px. The value stays exactly where they put it.

| | |
|---|---|
| **Words** | `settingsWriteFailureMessage(what)` owns them. The component never writes copy |
| **Retry** | **None.** The retry is using the control again (Sierra) |
| **Clearing** | The next write to the same field resets it, so a transient failure does not leave a red line on a row that is now correct |
| **Token** | **`--danger-strong`, never `--danger`** — `DANGER-TEXT-CONTRAST-01`: the base token fails AA on `--bg-soft`, and this component is the error message that ruling named as the worst place to carry no margin |
| **Failure test** | **`=== false` only.** A `void`-returning handler resolves `undefined`; truthiness would show an error on a write that succeeded |

⚠️ **This is NOT the failed-LOAD pattern.** `ME-HISTORY-ERROR-DEADEND-01` gives a failed load an
`EmptyState` with a **Try again**. Using it here would replace the screen and destroy the value the
runner just typed. ✋ Silvanto: *"a row that failed to save must not look like a row that did."*

⚠️ **A control that unmounts before the write resolves has nowhere to put this**, and that is a
design constraint, not a detail. `HrCalibrationSheet` used to call `close()` synchronously beside
`onSave`, which is why there was no channel; it awaits the verdict now and holds itself open on a
failure. Where holding is not possible — the wizard's birth-year write is fire-and-forget by
`SAVE-LATENCY-01` — the severity stays `log` **and the reason is written at the call site**, because
a `tell_the_runner` with no `onError` degrades silently to `log`.

Check: `components/shared/settingsWriteError.markup.test.ts` (7 cases, falsified three ways).

## A tile that never arrived says so in its own slot

🧭 `TT-SKIPPED-VISIBILITY-01` — Design Board 2026-11-14, SHIP WITH AMENDMENT.

When a thing the plan **promised** does not exist, the honest place to say so is **the slot where
the runner will look for it**, not a note elsewhere on the screen. ✋ Silvanto: *"a plan note is
where we put things the runner may read; the tile is where they go to look for the thing."*

| | |
|---|---|
| **Surface** | The same slot as the present state. `BenchmarkAbsentTile` renders in Today's `recalTile`, sharing the ternary with `RecalibrationReadyTile` — 📱 Wroblewski: **not a new surface; it is the empty state the tile never had** |
| **Content** | **One sentence**, and it states what the absence COSTS the runner, never that a producer failed. 🎓 Sierra: the fact is *"you will finish the block on the paces you started with"* |
| **Affordance** | **None**, by `BASEBUILD-ADJUST-DOOR-01`: the action (entering a result) cannot succeed without the session, so a CTA would be a button that cannot work |
| **No heading** | A title plus a sentence says the same thing twice |
| **When** | From the week the thing was due, **never earlier** — the tile has always been something that appears AT its week, and an early absence is presence the thing never had |
| **Scope** | Only when the plan DECLARED it and holds none. A plan that promised nothing says nothing, and a PARTIAL absence says nothing either: the runner still gets one |

🎪 Collins: *"say it once, in the one place."* No plan note, no second eyebrow.

Check: `lib/coaching/benchmarkAbsent.test.ts` (13 cases, falsified three ways: dropping the
partial-absence guard, speaking from week 1, and blaming the producer in the copy).

---

## One stack, each fact once — the plan reveal and Orientation *(PLAN-REVEAL-ORIENTATION-01, Design Board 2026-12-15)*

**The rule:** a screen built from cards has **one owner of the gap between them** and states **each fact once**.
The cards sit in one flex column whose `gap` is `CARD_STACK_GAP` (16px); a new section opens with `SECTION_GAP`
(24px); cards use `CARD_RADIUS` (`--radius-lg`). **A card in the stack carries no margin of its own**: a component
also used outside a stack takes an opt-out (`StagedRaceBlockCard inStack`) rather than a second spacing rule.

**Why:** measured on the founder's device, the reveal had card gaps of 3, 16, 20 and 24px because each card owned its
margin, and stated the 35 → 64 km build three times, the total twice with two values, and "how hard is this?" as
three separate cards. Orientation said the voice anchor twice (once hardcoded), the race twice, and the first session
in a third format.

**The reveal, in order:** *The plan* (weeks · biggest week · longest run, the arc, the total in one sentence) →
runway → `FirstRunCard` (FIRSTRUN-MOMENTS-01b: stays here) → *How hard this is* (band and note, the score as `8/10`,
Kit's intro with `<AIMark />`; the risk lines are hidden while the intro is present) → Kit's free intro → charity →
the answers → *Plan shape*. The race date leads the subtitle.

**The total is never estimated** (HERO-WALKRUN-TOTAL-01 carries into the merged card): the total sentence renders only
when every week states a distance, and never on a staged plan, whose built weeks are not the plan. The longest run is
a duration, so it stays honest on a walk-run plan.

**Orientation:** the race and its countdown live in the subtitle; no race card, no first-session card (the reveal and
Today both carry it), the voice anchor once from `BRAND`, and zone descriptions wrap rather than cut off.

**A card states its job** by an eyebrow or by its title; controls are exempt (Collins' dissent, resolved).
**Rails carry meaning only:** amber on *How hard this is* only when the band is a warning.

Check: `components/shared/planRevealOrientation.markup.test.ts` (14 cases, falsified five ways: the walk-run total gate removed, First up moved below
How hard, a second total card, the hardcoded eyebrow restored, the zone descriptions truncated).
