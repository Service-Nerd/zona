# `PinnedActions` — contract

**Component:** `components/shared/PinnedActions.tsx` · RUN-ACTIONBAR-GROUND-01 (Design Board 2026-12-23).

The one pinned action bar of a full screen: the run session, the strength session, *Adjust your plan*.

## Props

```typescript
interface PinnedActionsProps {
  children: React.ReactNode   // controls, never a card (PINNED_BAR_FORBIDDEN)
  gutter?: string             // the page's side padding, default '16px'
}
```

## Rules

- Pins at `bottom: 0`. The app's scroller already pads by `navReservePx()`, so adding the nav's height counts it twice.
- Its ground (`data-under-bar`) covers that reserve, so nothing shows between or below the buttons and the nav.
- Its parent is the screen's **root**: a flex column, `minHeight: usePinnedPageMinHeight()`. Inside a card with `overflow: clip` the
  ground is cut off; that was the run session's defect.
- A screen with no nav (`StrengthGuidedSession`) does not use it: `DashboardClient` reserves nothing there.

Check: `components/shared/pinnedActions.markup.test.ts`. Look at it in the app's scroller: `/strength-preview` (*session*, *sheet*),
`/post-run-preview?frame=todo|logged|skipped|future`.
