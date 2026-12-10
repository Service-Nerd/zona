# `RunStatCard` — contract

**Component:** `components/shared/RunStatCard.tsx` · LINK-PICKER-STAT-CARDS-01 (Design Board 2026-12-10).

## Props
| Prop | Type | |
|---|---|---|
| `title` | `string \| null \| undefined` | the runner's own title. Absent → the `when` text takes the title slot (never a generic "Run") |
| `when` | `string \| null` | date or time line |
| `km` · `secs` | `number \| null` | 0 is treated as unknown (`runStatParts`) |
| `units` | `'km' \| 'mi'` | the reader's units |
| `selected` | `boolean` | moss surface + `aria-pressed` |
| `onSelect` | `() => void` | present → a real `<button data-run-card>` at the 44px floor; absent → a plain card |
| `footer` | `ReactNode` | optional line under the stats |
