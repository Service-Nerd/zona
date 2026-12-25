# Coaching Board: the lift on a day whose run was skipped for injury or illness (2026-12-25, INJURY-SKIP-LIFT-01)

**Trigger:** the founder asked for the board's answer before anything is built. Would amend `StrengthPrinciples.md`: hard.
**Question:** a runner skips today's run as *Injury / illness*. A strength session is still planned for today. What should it do?

## Evidence (read-only, production and source)

- The reason is one choice for two things. The app does not know whether the runner is hurt or ill, or where it hurts.
- Skipping a run this way proposes 15% off the rest of the week's easy and long runs (paid). **It does nothing to strength**, that day or later.
- 5 live skips carry this reason, from 4 runners. **None of the 4 uses strength; 1 runner in the whole product does.** So nobody has met this yet.

## Conflict scan

- **S3 (never skip, convert)** is about a week with too few legal days, not a runner who is unwell. Not contradicted.
- **S9 (injury steers the choice)** needs a tag for the joint. This reason carries none, so S9 cannot choose a kinder lift.
- **S13 (recovery eases, the runner decides)** is the closest rule: propose, never change silently. Followed.
- **S9's *"kinder siblings, never rehab"*:** no option here may be described as treatment.

## The seats

🏃 **Hutchinson.** We do not know what is wrong, so we cannot prescribe around it. What we can defend is that missing one lift costs nothing.

📊 **Seiler.** No objection from this seat.

🎯 **McMillan.** If a runner tells me they are ill, I do not send them to the gym that evening. I say leave it. But I say it, I do not cancel it.

🩹 **Willy.** A lighter version is the wrong instinct: for a sore calf the kept calf work in S13's ease is exactly the load I would drop. Unknown site, so the default is off today.

⚕️ **Sims.** Illness is half of this answer, and training through a fever is the version that goes badly. Rest first.

💪 **Blagrove.** A sore shin is no reason to lose an upper-body day, and that is most injuries I see. I would ask which it is.

## Recorded disagreement

**Blagrove against Willy.** Blagrove would split the reason into *injured* and *ill* and keep upper-body work for the injured. Willy accepts that only
if the app also asks where it hurts. Settled by: enough strength users skipping runs for injury to see what they do with the lift. Today there are none.

## Rulings

| Option | |
|---|---|
| **Suggest leaving the lift too, one tap to skip it, the runner decides** | 🟢 **CORRECT** — today's lift only |
| **Skip it automatically** | 🔴 **INCORRECT** — S13: never silently; a sore shin can still train the upper body |
| **Swap in a lighter version (S13's ease)** | 🔴 **INCORRECT** — it keeps calf work, which may be what hurts |
| **Leave it as it is** | 🔴 **INCORRECT** as the end state — *"Rest up."* above a lift to do contradicts itself |
| **Change strength later in the week** | ⚪ **INSUFFICIENT EVIDENCE** — needs hurt or ill, and where |

## Artifacts owed at build

Principle: S13 amendment. Numeric: none, a yes or no. Check: a markup test on Today (a lift beside an injury skip carries the suggestion and is never
marked skipped by the app); not checkable on the plan, because nothing in the plan changes. Design Board places it. The words are the founder's.

**SLT escalation:** none. **Not settled:** whether to split the reason in two.
