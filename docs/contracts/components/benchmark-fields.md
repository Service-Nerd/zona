# `<BenchmarkFields>` — contract

**Component:** `components/shared/BenchmarkFields.tsx`

The **only** benchmark entry: the Generate Plan wizard (`benchmark` step) and Update Paces
(`BenchmarkUpdateScreen`, Me → Set benchmark). Pattern: `ui-patterns.md` § *Benchmark entry*.
Ruling: `design-rulings.md` § BENCHMARK-INPUT-01 (2026-10-16).

## Props

```ts
interface BenchmarkFieldsProps {
  values: BenchmarkFieldValues            // lib/plan/benchmarkCheck.ts
  onChange: (patch: Partial<BenchmarkFieldValues>) => void
  units?: DistanceUnits                   // pace in the readback; default 'km'
}
```

| Prop | Required | |
|---|---|---|
| `values` | **yes** | `type`, `distKm`, `hours`/`mins`/`secs`, `ttDistKm` (the runner's **string**, so `7.1` is never rounded), `date` (ISO or `''`), `dateUnknown` (`'declared'` | `'estimate'` | `null`, `BENCHMARK-DATE-REQUIRED-01`). Controlled: the component holds no state. |
| `onChange` | **yes** | Called with a **patch** of only the fields that changed. The wizard maps it onto its separate draft-persisted states; Update Paces merges it into one object. |
| `units` | no | Only the readback's pace follows it. The TT field is km by label. |

## What the HOST must do

- **Build the benchmark with `benchmarkFromFields(values)`**, never by hand. Null = incomplete, and since `BENCHMARK-DATE-REQUIRED-01` (2026-12-07) a benchmark with neither a `date` nor a `dateUnknown` is incomplete.
- **Disable submit on `benchmarkProblem(built) !== null`.** The component shows the refusal; it
  cannot stop the host's button. The server refuses the same thing (§55 Am. 1), so a host that
  forgets gets a 422, not a wrong plan.
- On the wizard, two gates (`BENCHMARK-DATE-REQUIRED-01`): **Continue** takes the strict one (none, or complete, possible and dated or declared). **"Not sure, continue"** and **submit** refuse an impossible or a complete-but-undated benchmark; a half-entered one builds to null and is not sent (BENCHMARK-INPUT-01, unchanged; skipping clears nothing, S4).
- An `'estimate'` stamp is cleared by any hand edit of the fields, so it only ever describes the app's own numbers.
- **Render `<FieldNote>{BENCHMARK_CURRENT_NUDGE}</FieldNote>` directly under the fields** (`BENCHMARK-CURRENT-NUDGE-01`). The constant is exported from this module; every host is found by search and held by `lib/ui/benchmarkCurrentNudge.test.ts`.

## What it renders

Type chips · distance chips (`BENCHMARK_DISTANCES`) · `DurationPicker` or a decimal `TextField` ·
the readback (`FieldReadback`, `formatBenchmarkReadback`) **or** the refusal in the same slot
(`FieldReadback alert`, `role="alert"`) · the reason line (`FieldNote`) · the run date, **or** the `Chip` *I don't remember* (sets `dateUnknown: 'declared'` and clears the date; typing a date clears it), with `BENCHMARK_DATE_UNKNOWN_COPY.consequence` beneath when declared.
Empty readback renders nothing. No modal, no confirmation step.

**Check:** `lib/plan/benchmarkCheck.test.ts`.

**2026-12-05 (`ADR027-B7-DOORS`):** engine imports now come through `@/lib/engine/client`. Props and behaviour unchanged.
