# Contract — ChoiceMark

**Authority**: This document defines the prop interface and rendering contract for the choice cue on a card you can
pick. Any change to props must update this document in the same commit.

**Component:** `components/shared/ChoiceMark.tsx` · `CTA-STANDARD-01` (Design Board 2026-12-14, `ui-patterns.md` § 38b).

---

## Prop Interface

```typescript
// also exported: CHOICE_MARK_PX = 22 (the ring's box, px)
interface ChoiceMarkProps {
  selected: boolean   // false: empty ring; true: moss disc + tick
}
```

## Rendering

| `selected` | Renders |
|---|---|
| `false` | an empty ring, `2px solid var(--mute)`. `--mute`, not `--chrome-edge`: 14% black is ~1.4:1 on white, under WCAG 1.4.11's 3:1 for a graphic needed to read the control (code review) |
| `true` | a `--moss-strong` disc with a `--card` tick |

- `aria-hidden="true"` always. The card carrying it owns the state through `aria-pressed`; the ring adds nothing for a screen reader.
- `data-choice-mark="on" | "off"` is the test handle.

## Consumers

| Component | Where |
|---|---|
| `CardSelect` | row layout: right side; tile layout: top-right. A locked card (`lockLabel`) shows its `StatusBadge` instead, never both |
| `RunStatCard` | only when `onSelect` is set. A display-only run card carries no ring |

Do not put it on a chip or a segmented control: those already read as choices (`ui-patterns.md` § 38b).
