# `ActionStrip` — contract

**Component:** `components/shared/ActionStrip.tsx` · ICON-ACTION-ROUTE-01 (Design Board 2026-12-10), ICON-RULE-01 route 3.

## Props

```typescript
interface ActionStripProps {
  actions: StripAction[]   // 2–4; outside ACTION_STRIP_MIN–ACTION_STRIP_MAX it throws
  status?: string | null   // rendered in an aria-live line under the strip (share progress)
}
```

`StripAction` is `{ key: string; label: string; glyph: GlyphName; onClick: () => void; disabled?: boolean }`.

Each action is a plain `<button data-action={key}>`, glyph above label, `--ink-2`, untinted, ≥52px tall.
**What each action does is not decided here:** `lib/ui/sessionActions.ts` maps state → actions, tested as wiring in
`sessionActions.test.ts`. Allowed surfaces are held by `iconRule.test.ts`.
