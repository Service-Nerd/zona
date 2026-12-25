# Coaching Board: which rule gives way when a runner is worn out (2026-12-25, SWAP-TO-EASY-REFUSED-REST-01)

**Trigger:** the founder asked for the board's answer before anything is built. Would amend §112 and §45: hard.
**Question:** after three heavy sessions in a row (§112) the engine offers an easier week: hard session to easy, long run cut 20%. The plan check
refuses many of those offers, and a refusal means the runner does the full week. Which rule gives way?

## Evidence (generated plans, sampled from three grids; not production, where this trigger has never fired)

**Refused today:** 198 of 428 sampled weeks with a hard session, and **287 of 767 without one** (not known when the item was filed).

| Cause | What it is |
|---|---|
| Easy runs too close to the shortened long run (75 + 216 weeks) | The trim leaves them alone. §9 Am. 2 already says hold them at long ÷ 1.25 |
| Fuelling note missing (29 + 7) | The trim overwrites the note, and cuts the distance but not the minutes |
| Long run under its 5 km floor (71) | The trim ignores §9's floor |
| Next week's long run reads as a jump (91 + 58) | A real question: §45 |
| The swap leaves VO2 as the first hard session, or one session repeated too often (43) | A real question: §5, §53, §79 |

**Also found:** a long run set in minutes is never trimmed at all (382 of 1,195 weeks, beginners and ultras). §66 Am. 1 fixed the same gap elsewhere.

With the first three put right, 189 of 1,194 weeks still read as a jump. Two ways to treat them (183 have earlier weeks to compare with):

| | Plan resumes next week | Later long runs held back |
|---|---|---|
| Next long run over the longest of the last four weeks | median +11% (as planned: +9%) | not measured |
| Over +30% | 59 (as planned: 57) | not measured |
| Later weeks changed | 0 | median 1, up to 11 |
| Plan's longest run gets shorter | 0 | 50 of 189, by up to 12% |

## Conflict scan

- **§112** softens *the next long run*, one. Holding later weeks back would widen it. **§124**: a plan that moves often is not a plan.
- **§45** already lets the week after a deload or step-back return to the earlier distance. A softened week is not covered.
- **LR-STEP-SIZE-01**: the direction is growth past the longest recent run. Used here as the yardstick; its number is still not ruled.
- **§9 Am. 2, §66 Am. 1, the §9 floor, §24e's note:** restored, not changed. **§134:** untouched, a reshape still answers for what it introduces.
- **§1:** one fewer hard session, so the easy share only rises.

## The seats

🏃 **Hutchinson.** The check is protecting the shape of a plan from the one runner telling us the plan is too much. Refusing does not avoid next week's long run. It adds this week's full one first.

📊 **Seiler.** No distribution problem. A rule about how the hard sessions are introduced is a rule about building a plan, not about taking one away.

🎯 **McMillan.** You had a rough week, we eased it, back to the plan. I would not redraw your next two months over it.

🩹 **Willy.** Once, yes. Twice running is a runner who is not recovering, and then the plan does not get to carry on as if nothing happened. And I keep the VO2 re-entry rule: a returning runner should not meet VO2 cold.

⚕️ **Sims.** Repeated heavy weeks can be under-fuelling. Beginners getting no trim at all is the worst line in this table. Fix that first.

💪 **Blagrove.** No objection from this seat.

## Recorded disagreement

**Willy against McMillan.** Willy would hold next week's long run back for every worn-out runner; McMillan would never. Settled for now by the table: resuming
adds little over the plan as written, and holding back costs 50 of 189 their longest run. Willy moves to *once only*. What would reopen it: fatigue tags
in the week after a real softening.

## Rulings

| Option | |
|---|---|
| **The easier week is offered, and the plan resumes the next week** (§45 reads the softened week's planned distance, once; not after two softened weeks running) | 🟢 **CORRECT WITH AMENDMENT** (Willy's *once*) |
| **Swapping a hard session to easy is not refused by §5's VO2 timing or §53's variety** | 🟢 **CORRECT** — they govern how a plan is built |
| **§79's re-entry rule still refuses the swap** | 🟢 **CORRECT** — it is a safety rule |
| **When the full offer is refused, offer the part that passes** | 🟢 **CORRECT** — never nothing, if something passes |
| **Hold later long runs back** | 🔴 **INCORRECT** as the default |
| **Drop the long-run cut so the check passes** | 🔴 **INCORRECT** as the default — it is §112's whole remedy |

**Expected (prototype):** 7 of 501 weeks with a hard session still refused before the last fallback, if §79 is waived too; 3 findings came from §79, so slightly
more with it kept. 0 of 693 without one. 84 weeks get no offer because the long run is already at its floor.

## Addendum, at build: strides after an injury skip

Found in code review: with the trims sharing one owner, an injury skip would have put the strides line back beside *"Reduced: injury concern"*. Before, the line was
wiped and §28 then refused the whole cut (446 of 1,195 sampled weeks), so the runner kept the full week, strides included.

🩹 **Willy.** Somebody who has just told us something hurts does no fast running this week. 🎯 **McMillan.** Agreed, and it costs them nothing.
**CORRECT:** the strides go, and §28 does not refuse it. A worn-out runner keeps theirs: the board did not rule them out. No dissent.

## Addendum, at build: a run already done

Also from code review: with two of the week's runs done, 168 of 602 sampled weeks were refused because a finished easy run was too long beside the shortened long run.

🎯 **McMillan.** You cannot un-run Tuesday. Refusing Sunday's cut because of it is backwards. 📊 **Seiler.** The ratio is about what we prescribe next.
**CORRECT:** §9's ratio does not refuse a cut for a day already answered. Runs still to do are held as ruled. No dissent.

## Artifacts owed at build

Principle: §112 Amendment 2, §45 Amendment 4. Numeric: how many softened weeks in a row may resume (1). Check: `INV-PLAN-LR-PROGRESSION-CAP` reads a stamped
softened week; the reshape split skips §5 and §53 for a swap to easy; a test over sampled plans that no eligible worn-out runner is refused outright.
Run `measure:fitness` before it ships; it was not run, because generated plans do not change.

**SLT escalation:** none. **Not settled:** the other long-run trims (load 15%, shortfall, recovery) may share these faults and were not measured; the
stated weekly distance is `RESHAPE-WEEKLY-KM-STALE-01`; whether the fallback passes in each §79 case.
