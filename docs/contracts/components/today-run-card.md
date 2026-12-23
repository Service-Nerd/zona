# `TodayRunCard` contract

**Component:** `components/shared/TodayRunCard.tsx` · TODAY-SESSION-HOW-WHY-01 (Design Board 2026-12-23). Pattern: `ui-patterns.md` § 17e.

```typescript
interface TodayRunCardProps {
  title: string                          // doneTitle(): the zone is drawn, not repeated in the name
  colour: string                         // getSessionColor(session)
  value?: string | null                  // headline number, in the runner's chosen metric
  time?: string | null                   // runCardTime(): "~41–49 min"
  shape?: SilhouetteSegment[] | null     // runCardShape(); without it the zone is said in words
  zone?: string | null                   // displayZonesForSession().rangeLabel
  target?: string | null                 // heart rate and pace; wraps, never cut
  finish?: string | null                 // longRunFinishLine()
  runWalk?: string | null                // runWalkLine()
  eased?: ReactNode
  tall?: boolean                         // any day but today: TODAY_SHAPE_TALL_PX (96), else SILHOUETTE_HEIGHT_PX (40)
  onOpen?: () => void                    // the whole card is one button; absent, a plain block (the website still)
}
```

- **One button.** Log sits outside it, under it. Nothing tappable goes inside.
- **The short drawing is what keeps Log above the menu** with Kit's note showing. Measure before growing anything on the day.
- **A race and a time trial show no time:** it would read as a target.
- **No drawing rather than a false one:** a race, a session with no main part, and a §24b long run whose race-pace finish the composer cannot
  place (`LR-SEGMENT-UNDRAWN-01`) say the zone in words.
- No engine import: the website's phone still renders this component.

Users: `TodayScreen` (a run not done and not skipped), `PhoneFrame`. Check: `components/dashboard/todayRunCard.markup.test.ts`.
