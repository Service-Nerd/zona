# Contract — SessionHeader

**Component:** `components/shared/SessionHeader.tsx` · STRENGTH-SESSION-V2-01 (Design Board 2026-12-23), lifted out of
`SessionScreen` (SESSION-SCREEN-V2-01). Tier: **FREE** (the strength session that also uses it is PAID).

The open session's header, for a run and a lift alike.

## Props

```ts
interface SessionHeaderProps {
  title: string
  eyebrow: string                  // "Wed · Week 1"
  chip: string                     // "Easy", "Strength"
  color: string                    // a var(--s-…) token
  mark?: 'rings' | 'dumbbell'      // default 'rings'; 'dumbbell' for a strength session
  onBack: () => void
}
```

Also exports `SessionHeaderWash({ color, mark })`, the background alone, for `PostRunScreen`'s own header.

## Rendering contract

- Returns **siblings**, not a wrapper: the pinned row is `position: sticky` and must be a direct child of the screen's
  full-height root (STICKY-SCROLLER-01).
- **The root must be `position: relative; isolation: isolate`**, or the wash (zIndex -1) paints behind the page.
- The compact title appears once the large one has scrolled under the row; the row's ground turns solid on first scroll.
- Text over the wash is `--ink-2` or darker, never `--mute`.

Used by `SessionScreen` and `StrengthSessionScreen`. Gates: `lib/ui/sessionScreenV2.test.ts`, `lib/ui/sessionChrome.test.ts`.
