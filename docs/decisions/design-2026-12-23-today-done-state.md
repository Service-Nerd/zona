# Design Board: a finished session on Today (2026-12-23, TODAY-DONE-STATE-01)

**Trigger:** founder, two screenshots: *"These are 2 completed sessions. I don't like how it looks."* Saw now-and-proposed pictures and
said *yes*. Hard: a new shared component. **Tier:** unchanged (FREE).

## Settled-ground scan

- **TD-CLOSE (§ 17a):** locked line kept, moved under the hero. Its card is superseded.
- **TODAY-DONE-ACTUALS-01, TODAY-ONE-TAP-EFFORT-01:** kept, and extended to past days (facts) and to one card.
- **ZONE-VIS-02, HOLD-THE-ZONE-01:** kept before a session, off after it.
- **P-01 (verdict is a colour, never a word):** no verdict added; heart rate is shown as a number.
- **UP-NEXT-AFTER-LOG-01:** same rule, on Today. **SESSION-TODAY-CARD-01:** 6px rail kept.
- **"No total on Today" (Wood, permanent):** untouched, nothing aggregates.
- Token layer: no new token.

## Evidence

Founder's device screenshots, the source, and the founder's own rows (read-only).

| | |
|---|---|
| Tuesday's run | ran 6.02km, 45:20, 7:32/km, 112 bpm, effort 3. The card showed the target: *< 144 bpm · 6:19 /km or slower* |
| TD-CLOSE | gated on `selectedSession.today` inside the run branch: gone the next day, never reached by strength |
| The done card | transparent, rail at 30%, name and number in `--mute` |
| Strength times | 0 of 11 finished sessions carry one |

After, the real screens at 402 × 874 and 320 × 700: no overflow at 320. Not a phone.

## The seats

🧭 **Zhuo.** The problem is tense, not styling. Success: nothing on a finished day tells you to do it. And do not print 57 min as if it was timed.

✋ **Silvanto.** Fading is what you do to things that do not count. Full rail, white card, solid tick.

🎓 **Sierra.** Seeing your own pace and pulse next to how it felt is how someone learns what easy is. The target taught them nothing here.

📱 **Wroblewski.** The note's height is above the strip. Tap Tuesday and the strip jumps from under your thumb. Move it smoothly or not at all.

🎪 **Collins.** The headline is ours and I like it. I would put Kit's read of that run right there.

## Recorded disagreement

**Collins lost:** Kit's read is one tap away, and saying it twice makes it cheaper. He would reopen it if runners rarely open a finished session.

## Ruling: SHIP

⛔ **Veto:** none. **Routing:** none.

## Artifacts

Pattern: `ui-patterns.md` § 17a. Constants: `lib/ui/doneDay.ts`. Checks: `todayDone.markup.test.ts`, `doneDay.test.ts`; each check broken on purpose and seen to fail.

## Not settled

Not seen on a device. A skipped session still wears *"6km, slowly."*: the same tense problem, and its words are the founder's (`TODAY-SKIPPED-TENSE-01`).
