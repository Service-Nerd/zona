# Design Board: `WIZARD-ANSWERS-READBACK-01` (2026-12-07)

**Input:** backlog item `WIZARD-ANSWERS-READBACK-01` (Runna setup review; founder: *"Yes I love this"*, then *"Yes do that. Any ui must run front end design skill"*). Mockups built under `frontend-design` (A new last step; B readback on the plan preview, closed and open; C one-step edit).

**Settled ground scanned.** `WIZARD-WEEKDAY-CONFIRM-01 (a)`: a confirmation step, **DON'T SHIP, PERMANENT** (*"do not re-propose a prompt, a modal or a step"*; a prompt that is usually right teaches dismissal). `WIZARD-WEEKDAY-CONFIRM-01 (b)`: per-field readback (`FieldReadback`). D6: preview "Adjust inputs" returns to the FIRST step. S3: one CTA vocabulary. `ui-patterns.md` § 20 Action List Card / `ActionRow`, § Disclosure vs density, § Metric Pair (value leads).

**Measured from the code.** The paid/trial sequence is 17 question steps plus 2 teaching screens (`getStepSequence`); fixing one answer from the preview today means paging from step 1 to the end. Every answer already exists as wizard state, and the per-step readbacks already format some of them.

| Seat | Position |
|---|---|
| 🧭 Zhuo (chair) | The problem is real: the commit moment is the preview, not the generate button, and a wrong answer found there costs the whole walk. A is Runna's answer to Runna's flow, where the paywall sits between the summary and the plan. Ours shows the plan first. |
| ✋ Silvanto | On the preview the plan is the subject; the answers are one optional thing, so a **disclosure** is right (§ Disclosure vs density). Opened, it is density: value first at 15/600, label 12 `--mute`, grouped nearest-first. No new colour, no new type size. |
| 🎓 Sierra | Seeing *"Recent race: Skipped, paces from typical runners"* next to the plan teaches the runner what their answers do. That is the transfer. Keep the consequence line only where an answer was skipped or defaulted. |
| 📱 Wroblewski | A is the killed confirm step at a 100% fire rate: one more screen for every runner, mostly to be told they were right. B + C turn a ~17-step re-walk into one tap, one change, one rebuild. Rows ≥ 44px, whole row is the button. |
| 🎪 Collins | Wanted A for theatre (*"show them the plan is theirs"*). **Lost**: the preview already shows a plan named for their race; the readback earns its place by fixing things, not by ceremony. |

**Ruling: 🟢 SHIP WITH AMENDMENT (B + C), A 🔴 DON'T SHIP.**
1. The readback lives on the **plan preview**, as one closed `ActionRow`-style disclosure below the plan arc, summarising race · weekly volume · days. No new wizard step.
2. Opened: grouped rows (the race, you now, your week), value leads, every row a button to its own step. Rows render only for steps in the runner's sequence; a skipped optional step shows *"Skipped"* with its consequence line, never a blank.
3. **One-step edit (C):** a row opens that step alone; its CTA reads the rebuild label and regenerates straight back to the preview; back returns to the preview with nothing changed. "Adjust inputs" keeps its current behaviour.
4. Values come from the existing format owners (`lib/format.ts`, the wizard's own copy tables). No second formatter.
5. Words are 👤 the founder's: title, closed summary line, the edit CTA, the edit note, "Skipped" lines.

**Check owed (build):** a markup test that every step in the sequence has a row and every row targets its own step, at free and paid; falsified by dropping a row. ⛔ Veto: none. ⚠️ Not seen on a device. Success condition stated before build: a runner can fix any one answer from the preview without passing through another step; not measured in production (no event exists for it).
