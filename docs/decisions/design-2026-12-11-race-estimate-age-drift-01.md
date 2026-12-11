# RACE-ESTIMATE-AGE-DRIFT-01: the race-times card remembers the benchmark (Design Board, 2026-12-11)

**Trigger.** Soft: the runner sees a different source line and a different time on the benchmark's row. No new element.
**Change.** The benchmark state's source line states the result's age; the benchmark's own row shows the result itself.
**Tier.** PAID (`race_time_estimates`).

**Settled-ground scan.** `ui-patterns.md` § Race projections card (arc is the hero, table is reference, copy centralised for the component): untouched in structure; one bullet added. §109 (remember and compare, never predict): strengthened, since the row now shows a remembered result instead of an estimate of it. `raceProjectionHonesty.test.ts` still green. Token layer: no colour, size or spacing changes.

**Evidence.** Pure functions tested (`lib/analysis/benchmarkRaceTimes.test.ts`, falsified twice). Not seen on a device or in the browser: the card needs an authenticated paid user with a benchmark plan.

🧭 **Zhuo (chair).** The age is part of where the number came from, so it belongs on the line that already says where it came from.
✋ **Silvanto.** Same line, same type. Nothing to veto.
🎓 **Sierra.** "Seven weeks old" teaches him when to retest without us telling him to.
📱 **Wroblewski.** The founder's "retest?" would be a second door to Benchmark Update on this card. Not here.
🎪 **Collins.** Quiet and right.

**Ruling.** SHIP WITH AMENDMENT (no "retest?" prompt). **Artifacts:** pattern bullet in `ui-patterns.md`; constant `SAME_DISTANCE_KM` in `benchmarkRaceTimes.ts` (no token: text-only change); check `benchmarkRaceTimes.test.ts`; register row in `design-rulings.md`.
**Not settled.** Whether a retest prompt belongs on this card at all; how it reads at 320px.
