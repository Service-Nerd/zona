# `SessionPopupInner` — contract

**Component:** `components/dashboard/SessionPopupInner.tsx`

The session sheet's whole body: read a prescribed session, log it, skip it, link a run to it,
reflect on it. **The largest component in the tree at ~2,000 lines.** 4 importers.

⚠️ **Written 2026-11-15 (`CONTRACT-COVERAGE-03`, highest reach first).**

## Prop interface

```typescript
interface SessionPopupInnerProps {
  session: any
  weekN: number
  aiNotes: boolean
  preloadedRuns: any[]
  onClose: () => void
  onSaved?: () => void
  onRegisterBack?: (handler: (() => boolean) | null) => void   // CTA-STANDARD-01: the screen's header back asks this first; true = a sub-view stepped back to the session
  actionsSlot?: HTMLElement | null   // RUN-ACTIONBAR-GROUND-01: the screen's root, where the actions render; absent = in place
  preferredUnits: 'km' | 'mi'
  zone2Ceiling: number | null
  preferredMetric?: 'distance' | 'duration'
  onSessionMetricChange?: (weekN: number, sessionKey: string, metric: 'distance' | 'duration' | null) => void
  savedMetricOverride?: 'distance' | 'duration' | null
  restingHR?: number | null
  maxHR?: number | null
  aerobicPace?: string | null
  stravaLoading?: boolean
  hasPaidAccess?: boolean
  onUpgrade?: () => void
  goalPace?: string | null
  guidance?: any | null
  onLinkedComplete?: (data: PostRunData) => void
  autoMatch?: { activity: any; confidence: 'high' | 'medium' } | null
  runAnalysis?: { hr_above_ceiling_pct?: number | null } | null
}
```

⚠️ Declared inline; the name above is the contract's, for the prop-for-prop gate.

🔻 **FOUR PROPS ARE `any` (`session`, `preloadedRuns`, `guidance`, and `autoMatch.activity`), AND
THAT IS DEBT RATHER THAN A DECISION.** `DASHBOARD-SCREEN-EXTRACT-04` lifted this file verbatim
out of `DashboardClient.tsx` — the last of fourteen — so the types came across as they were, and
the file imports `Session` and `StravaActivity` while the two props that most need them are
`any`. 📐 **Writing this contract also found `Plan` and `Week` imported and never used** — their
only other occurrences in the file were inside prose comments — **removed in the same commit.**
Narrowing the four `any`s is behaviour-free but is a separate change; it is recorded here so the
next reader knows it is debt and not a seam that needs the looseness.

## The view machine

`view: 'detail' | 'complete' | 'skip' | 'success' | 'reflect' | 'skip-reflect'`, local state,
starting at `detail`. ⚠️ **`reflect` and `skip-reflect` are different views, not one view with a
flag** — what the runner is asked after a completed session is not what they are asked after a
skipped one.

## Invariants

1. 🔴 **`aiNotes` IS RESOLVED BY THE CALLER AND MUST NEVER BE RE-DERIVED HERE**
   (`AI-PROVENANCE-01`). It answers *"did a MODEL write this session's coach notes?"*, resolved
   by `sessionNotesAreAiAuthored` where the plan is in scope. ⚠️ **And it must never be inferred
   from whether the notes array is non-empty** — the rule engine writes `coach_notes` too, which
   is the exact defect this prop replaced. An `<AIMark />` on rule-engine copy is a false
   provenance claim (CLAUDE.md § UI Principles).
2. 🔴 **`runAnalysis` ABSENT RESOLVES TO `unknown`, NEVER TO `held`** (P-01). `null` is the honest
   majority case — no HR, or a free-tier runner without `activity_intelligence` — and the
   completion pill must say so rather than claim the runner held the zone.
3. **`onLinkedComplete` REPLACES the reflect view, it does not precede it.** When a
   Strava-linked completion is confirmed, the popup closes and routes to `PostRunScreen`, where
   the *"Read of your run"* and the RPE/fatigue collection happen (`POST-RUN-01`). Two reflection
   surfaces exist and `ReflectionInput` is shared between them — **if you change one path, check
   the other** (CLAUDE.md § Post-run Reframe).
4. ⚠️ **`autoMatch` CARRIES TWO CONFIDENCE TIERS AND THE FRAMING IS THE DESIGN**
   (`AUTO-MATCH-02`): `high` (≥70) gets *"Log this run"* as a filled-moss CTA and treats the tap
   as confirmation; `medium` (≥40) gets *"Looks like this one?"* as an outline CTA — same
   handler, but the question framing and softer styling set expectations. `low` candidates are
   deliberately **not passed through**; they are too noisy. `null` when there is no match.
5. ⚠️ **THE MATCH IS COMPUTED BY THE PARENT, NOT HERE.** `rankLinkCandidates` and `isInLinkPool`
   are read for the picker list, but the CTA's match comes in as a prop — the parent already ran
   it, and running it twice is two answers to one question.
6. **The per-session metric override is DB-backed, not localStorage** (ADR-015).
   `savedMetricOverride` seeds the toggle, `onSessionMetricChange` persists it, and `null` means
   *no override* — the plan default or the global preference, which is not the same as `distance`.
7. **`preferredUnits`, `restingHR`, `maxHR`, `zone2Ceiling` and `aerobicPace` are props, not
   hooks** — fetched once at `DashboardClient` level (CLAUDE.md § Global State Pattern). This
   component must not fetch settings.
8. 🔴 **EVERY DISPLAY STRING COMES FROM `lib/format.ts`** — `formatDistance`, `formatDate`,
   `convertDistanceString`, `convertPaceString`, `resolveSessionMetric`. ADR-015 makes that file
   the sole owner, and this file is the largest display surface in the app, so a local
   `.toFixed(1)` here is the highest-reach version of that defect.
9. **Session colour resolves through `getSessionColor(session)`**, passing the whole session —
   never `SESSION_COLORS[session.type]`, which cannot produce `--s-long` for an engine-generated
   plan (`PLAN-LONGRUN-COLOUR-01`).
10. ⚠️ **IT RENDERS `TodayScreen` AND `ManualRunModal`, SO THE IMPORT GRAPH IS CYCLIC-ADJACENT.**
    Both are imported at module scope; `TodayScreen` also reaches this component. Keep any new
    cross-import at module scope rather than dynamic, so the cycle stays visible to the bundler
    rather than resolving differently at runtime.
11. **`hasPaidAccess` gates RICHNESS, never ACCESS** — the session card, the log action and the
    prescription render for everyone; the RPE read and the analysis are the paid additions, and
    `onUpgrade` renders only when `!hasPaidAccess` (CLAUDE.md § Free Users Are Never Abandoned).
12. **No hardcoded colour and no hardcoded font.** `hueText` and the session tokens own every
    accent.

## Pattern

`ui-patterns.md` § session-detail + Sheet. Rulings: `POST-RUN-01`/`-02`, `AUTO-MATCH-02`,
`AI-PROVENANCE-01`, `P-01`, `DASHBOARD-SCREEN-EXTRACT-04`.

## The fatigue row is not this component's (`FATIGUE-CHIP-DUPLICATE-01`, 2026-11-16)

Both reflect views render `<FatigueChips />` (`components/shared/FatigueChips.tsx`); neither holds a
colour scale, a pill geometry or a caption of its own. **This component used to carry TWO hand-rolled
copies of that row, and they disagreed with each other** — one had `Fine → --moss`, the other
rendered **Fresh and Fine in the same token** and painted Wrecked in `--danger`, which the design
system forbids in the training UI. One of them also hand-typed an `11px / uppercase / 0.08em`
caption reading *"Body feeling"* where every other surface said *"Body state"*.

⚠️ **The caller owns the side effects, never the control.** `onChange` emits the tag (or `null` when
the runner clears it); saving, the reflect response and the adjustment call stay here. Contract:
`docs/contracts/components/fatigue-chips.md`.

**Module paths (`ADR027-B7-PURITY-PAID`, 2026-12-01).** This component's engine-directory imports were repointed, with no behavioural change: `useDisciplineLedger` is now `lib/ui/useDisciplineLedger.ts` (a React hook may not sit in a package that will be a service) and `upsertCompletion` is now `lib/supabase/completions.ts`. `enginePurityBaseline.json` had named both files since 2026-10-14 as ones that should leave the engine.

> 2026-12-05 `ADR027-B7-ANALYSIS-OUT`: import paths only (`lib/coaching/*` analysis modules now live in `lib/analysis/` or `lib/ui/`). No prop, state or behaviour change.

> 2026-12-07 `BRAND-HARDCODE-01`: the matched-run label reads `Run matched by ${BRAND.name}` instead of a hardcoded name. No prop, state or behaviour change.

## MP-LONGRUN-HEADER-01 (2026-12-10)

No prop change. When `session.lr_segment_pace` is set (a long run with a race-pace finish), the Est. pace tile adds a third line, `Finish at <pace>`, converted to the runner's units by `lib/ui/longRunFinish.ts`. Today passes the field through `SessionEntry.lr_segment_pace`; a raw plan session carries it already.

## ICON-ACTION-ROUTE-01 + LINK-PICKER-STAT-CARDS-01 (2026-12-10)

No prop change. **Matched state:** the run is a `RunStatCard`; the primary reads `Log {title}` (the runner's own title)
or `Log this run`, and confirms the link (`handleMarkComplete` → `saveCompletion('complete', match)`). The three
underlined escapes are an `ActionStrip` from `lib/ui/sessionActions.ts`: *Different run* → the picker,
*Enter manually* → `ManualRunModal`, *Skip* → the skip view. **Logged state:** *Update log · Add a run · Share*
(add effort only on a run; share calls `shareSessionCompleteCard`). A skipped session keeps one *Update log* button.
**Picker:** for an unlinked session the first row is *Enter it manually*; runs are `RunStatCard`s; the selected
label is *Link this run*. **Effort:** `saveRPEFatigue` writes through `saveSessionEffort` and calls `onSaved` only
on success.

## STICKY-BAR-ZINDEX-01 (2026-12-10)

No prop change. The sticky action bar takes `Z_LAYERS.screenHeader`, so `SessionSteps` rows (`zIndex: 1`) no longer paint over it. The glyph-only "matched" line under the primary button is removed: its text became the run card, and a rule-based match takes no AIMark.

## SESSION-SCREEN-V2-01 (2026-12-10)

The zone card carries the zone and its HR limit on one line (`data-zone-line`, 17px, limit right-aligned) under the
"Hold the zone" eyebrow, then the zone bar. Props unchanged. The sticky action bar pins only if no ancestor is
`overflow: hidden`; the caller (`SessionScreen`) wraps this component in a card that uses `overflow: clip`.

## SESSION-SCREEN-V2-02 (2026-12-10)

The zone card is a `div[data-zone-card]` holding the zone `<button>` (tap → ZoneInfoSheet) and, for run
sessions with a distance or duration, `div[data-session-meta]`: distance or duration · pace, the qualifier,
the long-run finish pace, *Reset to global* when custom, and the km/min `SegmentedControl`. The two-tile
metric grid renders only when no zone card does (`zoneCardCarriesMetrics` false). Props unchanged.

> 2026-12-12 `SESSION-MATCH-BLOCK-PLACEMENT-01` (Design Board `SESSION-SCREEN-CHROME-01`): with `autoMatch` set on an unlogged run session in the detail view, the match block (`RunStatCard`, confirm, `ActionStrip`) renders in the body directly under the zone card (`data-match-block`), and the pinned bar (`data-pinned-action-bar`) is **not rendered**. Every other state keeps its pinned bar. The bar holds controls, never a card (`PINNED_BAR_FORBIDDEN`, `lib/ui/sessionChrome.ts`). Props unchanged. Check: `lib/ui/sessionChrome.test.ts`.

> 2026-12-14 `CTA-STANDARD-01`: `onRegisterBack` added. `SessionScreen` registers it so its header back steps from the link picker or the skip confirmation back to the session (`subViewBackTarget`, `lib/ui/sessionSubViewBack.ts`) before it leaves. The picker lost its bottom Back because of it; its actions are a stack: primary "Link this run" (disabled until a run is picked), secondary "Mark done without a run" (→ reflect). The manual row sits under the runs as "Not in the list? Enter it manually".

> 2026-12-23 `RUN-ACTIONBAR-GROUND-01`: `actionsSlot` added. The session's actions portal into `SessionScreen`'s root (`data-session-actions`, `display: contents`), because this body sits in a card that clips. Unlogged: *Skip this session* ends the page and `PinnedActions` holds *Log this run* (a non-run: *Mark as done*). Logged: the strip, `divider={false}`. Skipped: *Update log*. Not yet loggable: one line at the end of the page and no bar. `data-pinned-action-bar` is gone; the bar is `data-pinned-actions`.

> 2026-12-23 `TODAY-TIME-TRIAL-REST-01`: the match block, *Mark as done* and *Add a run* ask `isRunSessionType` (`lib/plan/sessionRole.ts`), so a 5K time trial can be linked to its run. No prop change.

## LR-VOICE-LINE-01 (2026-12-24)

The line under the zone card is `getSessionVoiceLine(session)`. It takes the whole session, never `session.type`: a long run is
`type: 'easy'` with a role. No prop changed.

**A skip never replaces a completed session (SKIP-OVER-DONE-01, 2026-12-28).** No prop change. Both skip writes go through `saveSkip`; when it answers
`already_done` nothing was written, so the screen calls `onSaved`, then `onClose` if the runner is still on it, and the plan is not adjusted.

**Skipping (TODAY-SKIPPED-TENSE-01, 2026-12-25).** No prop change. `saveCompletion('skipped')` writes `skip_reason: null`, so a new skip starts with no
reason and the next screen asks; Today shows the reason, and an older one on the row would have shown as this skip's.

**2026-12-31 (REFRAME-DRIFT-FAST-FINISH-01):** `ManualRunModal` is given the planned session whole, not its type. Props unchanged.
