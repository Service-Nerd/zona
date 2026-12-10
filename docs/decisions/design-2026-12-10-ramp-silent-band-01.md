# Design Board, 2026-12-10: RAMP-SILENT-BAND-01, the volume of "Heavier week" marks

**Ruling: SHIP WITH AMENDMENT.** Chair: Zhuo. Seats: Silvanto, Sierra, Wroblewski, Collins.

**Change.** The Coaching Board (2026-12-07, proposal D) replaced `INV-PLAN-DELIVERED-RAMP`'s 10-point slack with the
rounding the engine does (§94 Am. 6). More weeks are warned, so more weeks carry the existing mark. This board rules on
the encoding of that volume only; the volume itself is coaching's (`PLAN-NOTE-MULTIWEEK-RAMP-01`: every warned week
declared, no cap).

**Evidence** (cohortGrid + targetedGrid, every 3rd row, 15,303 plans, engine output, not rendered). Sat on a first build
whose figures were: marked weeks 3,479 → 4,992, plans marked 17.7% → 22.2%, more than one mark 637 → 1,260, three in a
row 0 → 30. **As built** (after §90-governed runners kept §90's allowance): 3,479 → 4,604 weeks, 17.7% → 21.4%,
637 → 1,044, three in a row 0 in the sample (row 21760 still produces it). Marked share of a plan: median 8.3%
unchanged, p95 18.8%, max 27.8%. Tune-ups: 303 plans move, 29 lose theirs. The as-built figures are inside what was
ruled, so the ruling stands. Not seen on a device.

**Seats.** Silvanto: three suffixes in a row is the week's identity told three times, no regression, no veto. Sierra:
Enoch's +19% week was silent one week after a warned one; the marks make the runner better at reading the plan; the 29
lost tune-ups are optional races, accepted. Wroblewski: a per-row suffix, so stacking changes no row at 320pt; the check's
population had never held three marked weeks in a row. Collins: bracket a stretch as "Heavier stretch, weeks 10 to 12".

**Collins LOST.** Grouping is settled ("no grouping") and each week carries its own rise and scope; a bracket merges
scopes. Reopens on a device test where stacked suffixes are misread.

**Amendment.** The markup check's population pins a three-in-a-row plan (cohort row 21760, Achilles), falsified by
loosening the allowance back (red).

**Artifacts.** Pattern: `ui-patterns.md` § 10g. Token: none new. Check: `components/training/heavierWeek.markup.test.ts`.
