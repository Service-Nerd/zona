# Contract — MissedSessionSheet

**Component:** `components/dashboard/MissedSessionSheet.tsx`

**Written 2026-12-26 (`PAST-DAY-HERO-TENSE-01`).** Why a past session was not done. Raised by the dashboard on opening the app, for the first open
past day of the week, and by *I didn't run* on Today.

```typescript
interface MissedSessionSheetProps {
  day: string
  session: any
  asked?: boolean
  run?: HeldRun | null
  other?: boolean
  units?: DistanceUnits
  onSkip: (reason: SkipReason) => void
  onDidIt: (rejected: boolean) => void
  onDismiss: () => void
}
```

- `asked`: the runner opened it, so it asks only *"What got in the way?"* and does not offer to log.
- `run`: a run from that day no session holds. It is shown with *Log this run* and *Not this one*, and the reasons are not. *Not this one* saves
  nothing: it turns the sheet into the question.
- `onDidIt(true)` after *Not this one*: the session screen offers no match, and its picker lists every run.
- A held run that goes away while it is on screen leaves *I didn't do it* in place of *Not this one*; the reasons wait for that tap.
- `other`: not a run, or the other half of an answered double, so *"Did you do it?"*
- Which day, and whether a run is held: `lib/ui/openDayAsk.ts`, asked once the runs, the log and the phone's sync are in, and not after a tap.
- `onSkip`: the parent closes the sheet at once and saves after. A failure is said on Today (`skipNotSaved`), never by raising the sheet again.
- It claims nothing about the plan having changed (`FIRSTRUN-MARATHON-01`): `/api/adjust-plan` fires only after the skip is saved, and never for *Too tired*.

Gates: `components/shared/missedSessionSheet.test.ts`, `components/dashboard/pastDayHero.markup.test.ts`,
`components/dashboard/openDayAsk.markup.test.ts`.
