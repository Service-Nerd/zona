# Contract — SessionSilhouette

**Authority**: This document defines the session silhouette's props. Any change must update this document in the same
commit; `lib/contracts/componentContracts.test.ts` compares the two prop-for-prop, both directions.

**Component:** `components/shared/SessionSilhouette.tsx`

```typescript
interface SessionSilhouetteProps {
  /** `sessionSilhouette(structure, derivedSet)`: minutes and zone level per segment. */
  segments: SilhouetteSegment[]
  /** `getSessionColor(session)`: a `var(--s-…)` token. */
  colour: string
  height?: number
  /** One faint line per zone, for a surface where no zone scale sits beside it (Today). */
  zoneLines?: boolean
}
```

## Rules

- **One owner of the shape:** `lib/ui/sessionSilhouette.ts → sessionSilhouette()`. Width is minutes, height is the
  prescribed zone, read from the session MODEL (`composeSession` parts plus the derived steps), never from display text.
  Null (draw nothing) with fewer than two segments.
- **Where it appears:** under "Session structure" in `SessionSteps`, when the caller passes `silhouetteColour`
  (SESSION-PRERUN-DETAIL-01). And in `TodayRunCard`, 40px on the day
  and 96px on other days (TODAY-SESSION-HOW-WHY-01, 2026-12-23, reversing the 10-22 withdrawal). **Not on Plan rows.**
- **A race-pace segment is added to the easy body, never taken from it:** the composer's `main` already excludes it.
- **§24b's 5K/10K long run** (LR-SEGMENT-UNDRAWN-01) draws `lead_in_segment` (marathon pace) a level above the easy body and the finish half a
  level above that. A stamped finish with no catalogue row and no `catalogue_id` is that run.
- **No labels, no axis** (Silvanto; Today adds `zoneLines` and one zone label of its own): the section cards below name the parts. Work steps in the session colour; warm-up,
  cool-down and recovery at low opacity.
- **A run-walk run step** (`transition` run carrying a zone) draws at its zone so the run/walk alternation shows
  (RUNWALK-STEPS-01).
- `SILHOUETTE_HEIGHT_PX` (40) is the default height.
