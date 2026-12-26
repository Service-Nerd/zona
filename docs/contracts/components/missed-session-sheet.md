# Contract — MissedSessionSheet

**Component:** `components/dashboard/MissedSessionSheet.tsx`

**Written 2026-12-26 (`PAST-DAY-HERO-TENSE-01`).** Why a past session was not done. Raised by the dashboard on opening the app, for the first open
past day of the week, and by *I didn't run* on Today.

```typescript
interface MissedSessionSheetProps {
  day: string
  session: any
  asked?: boolean
  onSkip: (reason: SkipReason) => void
  onDidIt: () => void
  onDismiss: () => void
}
```

- `asked`: the runner opened it, so it asks only *"What got in the way?"* and does not offer *I actually ran it*.
- `onSkip`: the parent closes the sheet at once and saves after. A failure is said on Today (`skipNotSaved`), never by raising the sheet again.
- It claims nothing about the plan having changed (`FIRSTRUN-MARATHON-01`): `/api/adjust-plan` fires only after the skip is saved, and never for *Too tired*.

Gates: `components/shared/missedSessionSheet.test.ts`, `components/dashboard/pastDayHero.markup.test.ts`.
