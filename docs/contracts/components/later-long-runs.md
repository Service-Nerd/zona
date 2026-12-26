# Contract: LaterLongRuns

**Component:** `components/shared/LaterLongRuns.tsx`

The long runs in later weeks that a plan change also holds back, listed under this week's rows on the change card (ui-patterns § 10, *Changes to later weeks*).

## Prop Interface

```typescript
interface LaterLongRunsProps {
  runs?: readonly LaterLongRun[]
  units?: DistanceUnits
}
```

- `runs` comes from `laterLongRunsOf(adjustment.trigger_detail)`. Empty or absent renders nothing.
- Every run is listed, with no expander: the runner agrees only to what they can see.
- Labels come from `labelChange`, so a row never reads the same on both sides.
- Rendered only by `PendingAdjustmentBanner` (its `laterLongRuns` prop), on Today and the Reshape screen.

Check: `components/shared/laterLongRuns.markup.test.ts`.
