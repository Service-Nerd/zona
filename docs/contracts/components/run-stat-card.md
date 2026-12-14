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
  unlinked?: boolean                 // CTA-STANDARD-01: a recorded run not linked yet. Today's look: dashed --line-strong edge + the "Not linked yet" kicker
  timeOfDay?: string | null          // appended to the kicker ("Not linked yet · 07:12") through unlinkedRunKicker, the one owner Today shares
}
```


> 2026-12-12 `RUN-CARD-WHEN-CASE-01`: when `title` is absent, `when` takes the title slot through `asStandaloneLabel` (`lib/format.ts`), so it reads *This evening*, not *this evening*. The secondary `when` beside a real title is unchanged. Props unchanged.

> 2026-12-14 `CTA-STANDARD-01` (Design Board, option C by the founder): `unlinked` + `timeOfDay` added. An interactive card (`onSelect`) now carries a `ChoiceMark`: an empty ring before it is picked, moss tick after, `aria-hidden` because the card's `aria-pressed` carries the state. Selected wins over unlinked: a picked run turns solid moss. A non-interactive card (the matched run on the session screen) carries no ring.
