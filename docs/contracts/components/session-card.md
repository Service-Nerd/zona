# Contract — SessionCard Component

**Authority**: This document defines the prop interface and rendering contract for the session card component (collapsed and expanded states). Any change to props or card hierarchy must update this document in the same commit.

**Component:** `components/shared/SessionCard.tsx`

---

## Prop Interface

```typescript
// Corrected 2026-09-18 against the source. See the warning below.
type Props = {
  type: string
  role?: Session['role']          // PLAN-LONGRUN-COLOUR-01 — a long run is type:'easy',
                                  // so type alone cannot pick the accent
  catalogueId?: string           // SESSION-INTERVALS-HUE-01 — VO2 is typed `quality`; the catalogue row picks --s-inter
  name: string
  detail?: string                 // e.g. "Zone 2 · ≤145bpm"
  segment?: string                // MP-LONGRUN-HEADER-01: "Finish at 5:53–6:14 /km", own line so the detail ellipsis cannot cut it
  distanceKm?: number
  durationMin?: number
  state?: SessionState
  onClick?: () => void
  showDragHandle?: boolean
  units?: DistanceUnits           // INV-PREF-001; plan distances are stored in km
  metric?: SessionMetric          // resolve via resolveSessionMetric UPSTREAM so the
                                  // per-session → plan → global cascade stays consistent
  eased?: boolean                          // READINESS-SURFACE-01 — renders the "Eased for recovery"
                                           // text mark (ui-patterns § 10e); callers pass isEasedForRecovery(s)
}
```

> ⚠️ **This block was fiction until 2026-09-18, and the scale is the point.** It
> documented seven props — `session`, `preferredUnits`, `preferredMetric`,
> `zone2Ceiling`, `restingHR`, `maxHR`, `aerobicPace` — and **not one of them
> existed on the component**, while all fifteen real props went undocumented. It
> described a component that was never built, or was rewritten around, and
> nothing caught it because `docs/contracts/components/` had no mechanical check
> at all. It does now: `lib/contracts/componentContracts.test.ts`.

---

## Card Hierarchy

### Collapsed State

```
[left accent] [EASY]           [Today / Mon · 20 Apr]
              [Session Title]
              [Zone 2 · <145 bpm · 6:30/km · 12km]
              [Strava activity name — if linked]
──────────────────────────────────────────────────────
[View details / Log this session]  [● RPE 5]  [badge]
```

**Metric strip**: compact inline row — Zone · HR · Pace · Distance or Duration (preferred metric, no toggle).
**Toggle**: expanded card only. Collapsed card reads saved preference from localStorage.
**Badge states** (right of footer):
- `coaching_flag === null` → `✓ Done` (teal pill)
- `coaching_flag === 'ok'` → `✓ On target` (teal pill)
- `coaching_flag === 'watch'` or `'flag'` → `— Check this` (amber pill)
- RPE dot + number appears separately to the left of the badge when `completion.rpe != null`
- Skipped cards show skip reason text next to the `Skipped` pill

### Expanded State

```
TOP ──────────────────────────────────────────
  [Zone 2]                      ← zone chip
  [Distance/Duration grid] [HR grid] [Pace grid]
  (per-session toggle in Distance/Duration card)

EXECUTION SUMMARY (when complete + has actuals)
  Planned          │  Actual        [On target / Check this]
  12km             │  13.2km
  Zone 2 · <145bpm │  152 bpm avg ↑
  RPE 4            │  RPE 6

MIDDLE ────────────────────────────────────────
  Session description (coaching copy)
  Week focus (if set)

BOTTOM ────────────────────────────────────────
  Coach notes / guidance
  [Action buttons — sticky]
  How did it feel? (RPE + feel tags — editing only, shown when already complete/skipped)
```

**Execution summary** renders when `isComplete && (strava_activity_km || avg_hr || rpe != null)`.
- Planned column: distance/duration, zone + hr_target, rpe_target (omitted if null)
- Actual column: strava_activity_km, avg_hr (amber + ↑ if Zone 2 breach), RPE (coloured via rpeColour)
- Flag badge: `On target` (teal) or `Check this` (amber) — only shown when coaching_flag is set
- Only shows data that exists — partial data is fine

### Post-Log Reflect View

Shown immediately after any session is logged (Strava or non-run completion) or skipped.
Replaces the old instant-dismiss success flash. Not shown when editing an existing log via "Update log."

```
[✓ tick] [Completion headline]
         [Completion body copy]
──────────────────────────────
How did that land?
Effort and body state. That's all I need.

[RPE 1–10 row]
[Body state: Fresh / Fine / Heavy / Wrecked]

[Zonna voice response — fades in after selection]

[Skip for now / Done CTA]
```

Skip-reflect variant (after skipping):
```
Skipped.
What got in the way?

[Injury / illness] [Too tired]
[Life got busy]    [Bad weather]

[Zonna voice response — fades in after selection]

[Close without answering / Close CTA]
```

---

## Display Rules

- **STRENGTH-ENTRY-01 (2026-10-17):** `type: 'strength'` leads the name with the dumbbell
  `Glyph` (`components/shared/RowIcon.tsx`), muted. It carries MEANING (ICON-RULE-01): a lift
  read from a run without relying on the rail hue. No other type carries a glyph.

| Field | Source | Fallback |
|---|---|---|
| HR target | `session.hr_target` → Karvonen → `plan.meta.zone2_ceiling` | Show nothing |
| Pace bracket | `aerobicPace` (Strava-derived) | Show nothing |
| Duration | `session.duration` → `fmtDurationMins(session.duration_mins)` | Show nothing |
| Distance | `session.distance_km` (or converted to mi) | Show nothing |
| Zone | `session.zone` | Derived from session type |
| avg_hr | `completion.avg_hr` — set at Strava link time | Omit from execution summary |
| coaching_flag | `completion.coaching_flag` — computed by `getCoachingFlag()` at RPE save | Badge not shown |

---

## Duration Formatting Rule

Duration > 60 minutes must display as `Xh` or `XhYY` — never as raw minutes.

```
45 → "45min"
60 → "1h"
90 → "1h30"
120 → "2h"
```

---

## Toggle Behaviour

- **Global toggle** (Me screen): sets `preferredMetric` in `user_settings`. All collapsed cards respect this.
- **Per-session toggle** (expanded card only): overrides the global for that session. Persists in localStorage keyed `rts_metric_${weekN}_${sessionKey}`. Updates the collapsed card for that session only.
- **Resolution precedence** on every collapsed card (`SessionCard`, `PlanCalendar` DayRow): `resolveSessionMetric(weekN, sessionKey, session.primary_metric, sessionMetricOverrides, preferredMetric)` from `lib/format.ts`:
  1. Per-session override (user toggled it in SessionScreen)
  2. Plan-baked `primary_metric` (engine chose, e.g. duration for long runs)
  3. Global `preferredMetric` from MeScreen
  4. `'distance'` fallback
- The resolved metric is the *only* one rendered on the collapsed card. If the chosen metric's value is missing on the session, the card falls back to the other so it never goes blank.
- The override map is hydrated into `DashboardClient` state on mount by scanning localStorage for `rts_metric_*` keys, and kept in sync via an `onSessionMetricChange` callback fired from `SessionPopupInner.updateSessionMetric`.

---

## Coaching Flag Logic — `getCoachingFlag()`

Pure function. Location: `lib/analysis/coachingFlag.ts`. Imported by `DashboardClient.tsx`. Inputs: `sessionType`, `rpe`, `avgHr`, `zone2Ceiling`.

| Session type | Condition | Flag |
|---|---|---|
| easy / run / long / recovery | `avgHr > zone2Ceiling` | `flag` |
| easy / run / long / recovery | `rpe >= 7` | `flag` |
| easy / run / long / recovery | `rpe >= 5` | `watch` |
| easy / run / long / recovery | `rpe < 5`, HR in zone | `ok` |
| quality / intervals / tempo / hard | `rpe <= 3` | `watch` |
| quality / intervals / tempo / hard | `rpe > 3` | `ok` |
| race | `rpe <= 4` | `watch` |
| race | `rpe > 4` | `ok` |
| strength / cross / rest | any | `null` (not applicable) |

Returns `null` when: session type has no effort target, or both `rpe` and `avgHr` are null.

`coaching_flag` is R18-ready: R18 (confidence score) reads per-session flags from `session_completions` to derive weekly and aggregate signals.

---

## Supabase Schema — session_completions additions

```sql
ALTER TABLE session_completions
  ADD COLUMN IF NOT EXISTS avg_hr        INTEGER,           -- from Strava average_heartrate at link time
  ADD COLUMN IF NOT EXISTS coaching_flag TEXT               -- 'ok' | 'watch' | 'flag'
    CHECK (coaching_flag IN ('ok', 'watch', 'flag'));
```

Migration: `supabase/migrations/20260420_coaching_signal.sql`

---

## Invariants

- Session colour dot resolves via `session-types.ts` only — no inline colour logic in the component.
- No popup or modal — expanded state is inline within the card (slide/toggle).
- Strength and rest sessions show no HR target, no zone, no pace bracket, no coaching flag.
- Never show estimated or formula-derived pace — only Strava-derived values.
- RPE badge on collapsed card only appears when `completion.rpe != null`.
- Reflect view is shown after logging; "How did it feel?" section in expanded is for editing existing logs only.
- Zonna voice response in reflect view is session-type-aware — see `getReflectResponse()` in `DashboardClient.tsx`.
- Fatigue vocabulary is canonical: `Fresh / Fine / Heavy / Wrecked`. No other tags.
- Skip reason vocabulary: `Injury / illness / Too tired / Life got busy / Bad weather`. **Owned by `lib/coaching/completionVocab.ts → SKIP_REASONS`** — do not write the list out by hand; it is a **wire format** (`planAdjustment.ts` matches `'Injury / illness'` exactly, and both handlers special-case `'Too tired'` to suppress the adjustment call). **Saves to the `skip_reason` column** (FIRSTRUN-MISSED-01, 2026-09-18). ⚠️ **It used to save to `fatigue_tag`, and that was the defect:** no fatigue consumer can match a reason, and worse, the five-entry fatigue trend accepted any truthy value, so a reason displaced real fatigue data in the window whose last three drive `heavyFatigue`. Measured in production: 13 of 83 tagged rows were reasons, and two users had all three of their last-three slots occupied by them.
- `coaching_flag` is never persisted as a display string — always the raw enum value. Display strings are derived at render time.
- `avg_hr` is captured only at Strava activity link time (`saveCompletion`). Manual logs have `avg_hr = null`.
- Collapsed card badge uses text + colour — never colour alone (cross-train teal collision risk).

## Spacing (APP-SPACE-01, 2026-09-23)

Internal gaps use `var(--space-1…7)` = `4 · 8 · 12 · 16 · 24 · 32 · 48`, swept from hand-typed px on
2026-09-23 when the app was measured at **zero** token uses against the marketing site's 17. Values
shifted by at most 4px. ⚠️ **Horizontal page padding is the SCREEN's, not this component's**, and was
not swept — the shorthand `padding: '0 16px'` is outside the sweep's property list. Gated by
`lib/appSpacingScale.test.ts`.


## Rail (SESSION-TODAY-CARD-01, 2026-10-22)

The left accent rail is `SESSION_CARD_RAIL_PX` (6 px, exported from `SessionCard.tsx`; was 3), in the session's colour from
`getSessionColor`. It applies wherever the card renders: the app's Today card and the website homepage's sample cards. Held by
`components/shared/sessionCardRail.markup.test.ts`. No new prop.


## Done is a card, not a ghost (TODAY-DONE-STATE-01, 2026-12-23)

A `done` row keeps the white ground, the full rail and ink text, with a solid `DoneTick`; `skipped` alone is transparent, its name and label `--mute` (TODAY-SKIPPED-TENSE-01). It is the
COMPACT row (the second session of a day). The day's own finished session is `DoneSessionCard`, so `completion`, `hrPendingState`,
`onHrRetry` and `isHrRetrying` left this component with it.
