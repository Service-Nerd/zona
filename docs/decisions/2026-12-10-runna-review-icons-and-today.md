# Design Board — 2026-12-10 — Runna review: the icon challenge, and six placements

**Input:** founder instruction after reviewing four Runna screenshots (Today, session detail, Latest Activities).
Founder: *"I want a slick interface and minimalist… I want a very professional looking interface and I like icons.
Overruled on that one if its the right thing to do."*
**Trigger:** `design-rulings.md` (hard) · new and changed Today / session surfaces (soft, qualifies).
**Tier:** FREE (every item is display of the runner's own plan and runs).

## Settled-ground scan

| Row | Touched how |
|---|---|
| `ICON-RULE-01` (2026-09-22): an icon earns its place by MEANING or by LOCATION on a list of ≥8 rows | **Challenged.** Neither route covers an *action* control |
| `ICON-RULE-01` build declined (founder, 2026-09-22): *"may not return as a wow item; only as a measured findability problem on Me"* | **Respected.** This is not a wow item and not Me. It is a new route, argued on use |
| `ICON-RULE-01 × PINNED-DAYS-01` (2026-10-18): the bound stays at eight; sheet icons came off | Untouched. Settings rows are not action controls |
| `STRENGTH-PLAN-GLYPH-01`: mark the exception, not the rule; a run carries no glyph on Plan | Untouched. Applies to Plan rows |
| Silvanto, binding: one glyph per row · one size · one family · no semantic container tint | **Carried into the amendment unchanged** |
| W-11 "Wow delivered as ornament" (kill) | **Checked against the watermark.** Not settled here; see INSUFFICIENT EVIDENCE |
| `LINK-PICKER-ALREADY-LINKED-01` (2026-10-08): a linked session shows what it has; the list hides behind "Wrong one?" | **Respected.** The stat-card picker applies to the UNLINKED state only |
| `SESSION-TODAY-CARD-01` (2026-10-22): rail, duration range, silhouette | Duration range already shipped. Not re-proposed |
| `TREADMILL-TOGGLE-01` (2026-10-22): permanent DON'T SHIP | Not re-proposed |
| Sheets: mirrored nav at the bottom, never a close control at the top | Runna's top-right X is **not** copied |

## Evidence (measured, repo, 2026-12-10)

- **The icon family already exists.** `components/shared/RowIcon.tsx` holds 19 line glyphs on one 16×16 grid
  (run, walk, dumbbell, plus, history, adjust, settings, link, question, mail, calendar, blocked, route, clock,
  care, bolt, terrain, star, flag). Used in 10 files.
- **The session screen's actions** (`SessionPopupInner.tsx`, sticky bar from line ~1577) are text `Button`s plus
  three **underlined inline links** (*Log it*, *Log manually*, *Skip*) at `fontSize: inherit`. The secondary
  actions read as prose, not as controls.
- **Not measured:** nothing here has been seen on a device. Runna's screens are screenshots, evidence about
  screenshots.

## The icon challenge

**🧭 Zhuo (chair).** The founder's ask is a preference until it names a job. It names one: *"click on things for
further info"*, i.e. the runner should see at a glance what they can DO on this screen. That is a real problem,
and our evidence confirms it: our secondary actions are underlined words inside a sentence. The 09-22 rule asked
two questions (what does it mean, where is it) and never asked the third: **what can I do here?**

**✋ Silvanto.** Professional does not mean bare. It means every mark is deliberate. Runna's clutter is not its
icons; it is four circular buttons, a music button, a coach persona and a Record CTA on one screen. An icon above a
label, from one family, at one size, on a set of three or four actions is the opposite of clutter: it turns prose
into a control strip. **No veto**: no palette or type rule regresses, provided the glyph stays in `--ink-2`, the
container stays untinted, and the label never goes.

**🎓 Sierra.** I opposed icons on settings because the runner already understands "Distance units". An action is
different: the runner does this every day, and an icon is how a repeated action becomes muscle memory. That makes
the runner faster at logging the run, and logging the run is what feeds the coaching. I support it, on one
condition: **never icon-only**, except the four universal ones (back, share, bell, close-a-sheet).

**📱 Wroblewski.** Counted: the session screen today has a primary button plus three inline text links that are
roughly 20px tall with an underline as their only affordance. An icon-over-label control in a 4-up strip gives
each action a 44pt target. That is a usability gain, not a style one. Cap the strip at four; a fifth is a menu.

**🎪 Collins.** I lost the 09-22 argument that icons are not the wow, and I still hold it: icons will not make
anyone tell a friend. But the founder is not asking for wow here, he is asking for **professional**, and a
disciplined action strip is how professional software looks. I side with the founder. My challenge goes the other
way: **do not let this become icons on every card**. Runna's running-man on each activity card says nothing,
because every card is a run.

**⚖️ Ruling on icons: SHIP WITH AMENDMENT.** `ICON-RULE-01` gains a **third route, ACTION**:

> **3. Action.** A labelled control in a set of **two to four** actions on a detail or sheet surface, where the job
> is *doing*. Glyph above the label, from `RowIcon`'s family, 16px, `--ink-2`, untinted, label always present.
> Never icon-only except back, share, bell and sheet dismissal.

Meaning and Location are unchanged. Icons on cards, list rows under eight, wizard steps and Plan rows remain
"text labels where space allows". An activity-type glyph on a picker card qualifies under **MEANING** only when the
list mixes types (run, walk, strength); a list of runs carries none.

The founder's overrule was not needed: the board agrees on action controls and disagrees on decoration. **Recorded
so it is not read as the founder overruling the board.**

## The six placements

| Item | Ruling | Shape |
|---|---|---|
| **"Week N of M"** on the Today eyebrow | **SHIP** | `Base · Week 1 of 20`. One string; `PlanArc` already says "Wk N of M" on Plan |
| **Done card shows the actual run** | **SHIP** | Under the voice line, one muted row: distance · time · pace, via `lib/format.ts`. Today shows distance only |
| **A run not yet linked, under the planned card** | **SHIP WITH AMENDMENT** | Reuse the auto-match offer, drawn as a muted card in the done-card shell directly under the planned session: run name, distance · time · pace, one **Link** action. On link it becomes the done card. **Never two cards for one run.** Eligibility is `RUN-UNMATCHED-PROMPT-01`'s predicate (2026-12-07, `lib/analysis/unmatchedPrompt.ts`), not a second one |
| **One-tap effort on the Today card** | **SHIP WITH AMENDMENT** | Offered on the done card after a run, a compact `RPEScale`, writing the SAME `session_completions` field the session view writes. **Never a toll**: nothing is unlocked by answering (Sierra). One effort record, two doors |
| **Link picker as stat cards + Log manually in the same sheet** | **SHIP for the unlinked state** | Each candidate run a card (date, distance · time · pace); *Log manually* as the first row opening `ManualRunModal`. Linked state keeps "Wrong one?" (2026-10-08). Mirrored bottom bar; no top X |
| **Faint `ZoneRings` watermark in the session colour, session header** | **INSUFFICIENT EVIDENCE** | Needs a mockup at 375px for **all eight session hues**, with the title's contrast over the rings measured (`a11yContrast`), and a ruling on W-11 (ornament vs identity). Collins for: the rings are the brand mark, not decoration. Silvanto: an accent becomes a flood at the wrong opacity; show me the number |

## Recorded disagreements

- **Collins vs Silvanto on the watermark.** Collins: identity, not ornament, and the one place the brand mark could
  live in the app. Silvanto: will rule on a measured opacity and contrast, not on the idea. Moves him: a mockup where
  the title clears 4.5:1 on every hue.
- **Sierra on one-tap effort.** Wants it to stay a single record. If a second effort store appears, she withdraws.

## Artifacts (land with each build, one commit each)

1. **Pattern:** `ui-patterns.md` § Icons gains route 3 (Action); § Today done card gains the actuals row and the
   unlinked-run card; § Link picker gains the unlinked stat-card shape.
2. **Constant:** `ACTION_STRIP_MAX = 4` beside `GLYPH_PX` in `RowIcon.tsx`.
3. **Check:** `lib/marketing/iconRule.test.ts` gains the ACTION route (a strip of 2–4, label present, glyph from
   `GLYPHS`); falsify with a fifth action and with an icon-only control.
4. **Register row:** `design-rulings.md`, this date.

## What this does not settle

- How the action strip looks on a device. Nothing here has been held in a hand.
- Which actions go in the strip. That is read from the session screen's states at build, not decided here.
- The watermark, until the mockup exists.
