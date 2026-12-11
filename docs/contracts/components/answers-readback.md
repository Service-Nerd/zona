# `AnswersReadback` — contract

**Component:** `components/shared/AnswersReadback.tsx` (default export, plus `ReadbackRows` and `READBACK_TITLE`)

The plan preview's "Built from your answers" row (`WIZARD-ANSWERS-READBACK-01`, Design Board 2026-12-07). **1 importer** (`app/dashboard/GeneratePlanScreen.tsx`).

## Prop interface

```typescript
interface AnswersReadbackProps {
  groups: ReadbackGroup<S>[]      // from readbackGroups() in lib/ui/wizardReadback.ts
  summary: string                 // closed line, incl. §135's clause via readbackSummary(); " · tap to check" is appended here
  onEdit: (step: S) => void       // open that one question
  initiallyOpen?: boolean         // test seam
}
```

Generic over the step name `S extends string`. `ReadbackRows({ groups, onEdit })` is also exported: the opened rows, stateless.

## Invariants

1. **Closed by default.** A runner who trusts the plan pays nothing for it; the board rejected a confirm step for exactly that reason.
2. **Rows come from `readbackGroups`, never a hand list.** A step neither grouped nor in `READBACK_NO_ROW` throws.
3. **Each row calls `onEdit` with its OWN step.** `ReadbackRows` is hook-free so the test can fire every row's onClick in node.
4. **Value first, label under it.** Not `ActionRow`, whose layout is title first.
5. **The caller owns the edit.** The wizard's `beginEdit` snapshots every answer and restores it on back, so the readback, the draft and the plan agree.
6. **An adjustment line comes from the plan, not the answer** (§135, `WIZARD-ADJUSTED-FOR-YOU-01`). `readbackGroups(sequence, values, adjustNotes)` sets `ReadbackRow.adjustNote` from `adjustmentLinesByStep(plan.meta.adjustments)`; the row renders it as a third line (`data-readback-adjust`) and in its `aria-label`. The caller builds `summary` with `readbackSummary(base, adjustmentSummaryClause(...))`.

## Check

`components/shared/answersReadback.markup.test.ts`.
