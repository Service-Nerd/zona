# `RunStatCard` — contract

**Component:** `components/shared/RunStatCard.tsx` · LINK-PICKER-STAT-CARDS-01 (Design Board 2026-12-10).

## Props

```typescript
interface RunStatCardProps {
  title: string | null | undefined   // the runner's own title; absent -> `when` takes the title slot, never "Run"
  when?: string | null               // date or time line
  km: number | null | undefined      // 0 is treated as unknown (runStatParts)
  secs: number | null | undefined
  units: DistanceUnits               // the reader's units
  selected?: boolean                 // moss surface + aria-pressed
  onSelect?: () => void              // present -> a real <button data-run-card> at the 44px floor; absent -> a plain card
  footer?: ReactNode                 // optional line under the stats
}
```


> 2026-12-12 `RUN-CARD-WHEN-CASE-01`: when `title` is absent, `when` takes the title slot through `asStandaloneLabel` (`lib/format.ts`), so it reads *This evening*, not *this evening*. The secondary `when` beside a real title is unchanged. Props unchanged.
