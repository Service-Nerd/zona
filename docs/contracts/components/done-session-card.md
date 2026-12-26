# `DoneSessionCard` contract

**Component:** `components/shared/DoneSessionCard.tsx` · TODAY-DONE-STATE-01 (Design Board 2026-12-23). Pattern: `ui-patterns.md` § 17a.

```typescript
interface DoneSessionCardProps {
  kicker: string            // doneKicker(): "Done today", "Done Tuesday", "Skipped today"
  title: string             // through doneTitle(): the zone instruction is dropped
  colour: string            // getSessionColor(session)
  strength?: boolean        // the dumbbell (ICON-RULE-01, meaning)
  value?: string | null     // the headline number
  note?: string | null      // said when value was not measured: "planned", or DISTANCE_REPORTED_LABEL
  sub?: ReactNode
  stats?: DoneStat[]        // measured facts only; an unknown one is left out
  effort?: string | null    // doneEffortLine(): "3 / 10 · Fine"
  eased?: ReactNode
  skipped?: boolean         // TODAY-SKIPPED-TENSE-01: no ground, tick or shadow
  extra?: boolean           // REST-DAY-RUN-UNSEEN-01: a run the plan did not ask for. No tick, quiet kicker; caller passes --mute, never a session hue
  reason?: string | null    // the skip reason, in the runner's own pick; absent, no row
  onOpen?: () => void       // the facts are one button; absent, nothing looks tappable
  children?: ReactNode      // controls (effort scale, heart-rate retry), outside that button
}
```

- **A number that was not measured is never shown as if it had been.** Caller sets `note`; no pace is worked out from a typed distance (§128).
- Controls go in `children`: a button inside a button is invalid and swallows the tap.
- Words and facts come from `lib/ui/doneDay.ts`, never JSX.

Checks: `components/dashboard/todayDone.markup.test.ts`, `lib/ui/doneDay.test.ts`.
