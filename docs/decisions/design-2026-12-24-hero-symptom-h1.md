# Design Board: the homepage headline, fit only (2026-12-24, HERO-SYMPTOM-H1-01)

**Trigger:** founder copy change to `app/page.tsx`. Soft, qualifies: every visitor sees it. **Tier:** n/a (marketing).
**Change:** the H1 becomes *"Training hard but not getting faster?"*. The words are the founder's and were not reviewed. No layout, colour or type change.

## Settled-ground scan

- **GTM-SITE-02** (two-column hero, `--fs-hero`): kept, token and layer both unchanged.
- **DIV-021 / never two locked lines on one surface:** kept. The hero now carries none of the three taglines; the core truth left the paragraph.
- **`ACTION-ROW-320-01`** (375 is the supported minimum, 320 is a non-target): applied below.
- **`FOUNDER-TYPE-18PX-01`, H1:H2 scale:** untouched.
- **Coaching, W-03 and §12 Amendment 2** (a claim about training on a marketing page): checked, no conflict. The copy asserts the problem, which is allowed; it makes no forecast, gives no ratio and does not say *do less*. The easy-runs guide already says *"Your easy runs are probably too fast"*.

## Evidence

Rendered line boxes on the local homepage, `Range.getClientRects()` per character. Browser, not a phone.

| Width | Type | Before | After |
|---|---|---|---|
| 375 | 34px | Running plans to / stop you / overtraining | Training hard but / not getting faster? |
| 768 | 34px | one line | one line |
| 1440 | 51.84px | Running plans to / stop you / overtraining | Training hard but not / getting faster? |

The headline is a line shorter, so at 375 the download button rises 35px (measured with the headline alone changed).
Nineteen other widths from 320 to 1920: two lines or one everywhere except 320 (three lines). At 560 the last word sits alone.

## The seats

🧭 **Zhuo.** Success was: no more lines than today and no stranded word at the three named widths. Met.

✋ **Silvanto.** 375 breaks at the turn of the sentence, which is where I would have put it. Nothing regressed; no veto.

🎓 **Sierra.** No objection on fit.

📱 **Wroblewski.** 390 to 430 is most phones, and it reads *"but not / getting faster?"*: balanced, no orphan. 560 strands *"faster?"*. That is a
large phone on its side, and curing it means changing the type rules, which is out of scope.

🎪 **Collins.** Two lines hit harder than three.

## Ruling

🟢 **SHIP** as measured. No forced line break: it would fix one width and break the rest.

**Artifacts.** Pattern: `ui-patterns.md` § Two-column marketing hero. Constant: `BRAND.marketingH1`, `--fs-hero` (unchanged). Check: the wrap is
**not mechanically checkable**, vitest has no layout engine; `lib/marketing/heroHeadline.test.ts` holds the words, and that the `<title>` still
carries *running plans* now the H1 does not. Both arms made to fail.

**Not settled:** whether the new line brings more downloads or costs search traffic. Not seen on a phone.
