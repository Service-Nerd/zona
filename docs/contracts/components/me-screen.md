# Contract — MeScreen

**Authority**: This document is the prop inventory for the Me screen. Any change to
`MeScreen`'s props must update this document in the same commit —
`lib/contracts/componentContracts.test.ts` compares the two **prop for prop, both
directions**, so an undocumented prop and a fictional one both fail the build.

**Component:** `components/dashboard/MeScreen.tsx`

> ⚠️ **2026-11-05 (`HK-NATIVE-BG-INGEST-01`) — the component changed and this inventory did NOT, deliberately.** The account-deletion handler now calls `clearNativeState()` instead of `clearWidgetState()`, so it clears the Keychain ingest credential as well as the widget store. That is an internal call, not a prop, so there is nothing here to change — and `componentContracts.test.ts` compares props both directions, so an actual prop change could not have slipped through silently. Recorded because the doc audit flags a changed component against an untouched contract, and "no change needed" has to be a stated answer rather than an absent one.

> 🔴 **THIS CONTRACT COULD NOT EXIST UNTIL MeScreen BECAME A MODULE, AND THEN NOBODY CAME
> BACK.** `ME-SCREEN-CONTRACT-01` was filed on 2026-09-28 stating the blocker in terms of
> architecture: *"`MeScreen` is a function inside `DashboardClient.tsx`, so
> `componentContracts.test.ts` has no file to parse props from… **Extracting MeScreen is what
> would make it contractable**."* `DASHBOARD-SCREEN-EXTRACT-03` extracted it to
> `components/dashboard/MeScreen.tsx` — and the item kept naming a blocker that had gone.
> **An item is a snapshot of the code on the day it was written** (CLAUDE.md), and this is the
> second recorded form: not an item half-closed by another ship, but an item whose stated
> *impossibility* was lifted by one.
>
> ⚠️ **`me-door-navigation.md` IS NOT SUPERSEDED AND IS NOT A DUPLICATE.** It holds the
> navigation **semantics** — when `openSection` is consumed, where `Back` goes, why connection
> state comes from above — which a prop list cannot express, and it is cited as authority by
> `ui-patterns.md` and `design-rulings.md`. It keeps `**Component:** none` because only one
> contract per component can own the prop gate. **Its stated reason was corrected in the same
> commit as this file**, because it said MeScreen had no module.

---

## Prop Interface

```typescript
interface MeScreenProps {
  // ── Door navigation (ME-DOORS-01) — semantics in me-door-navigation.md ──
  /** Open Me AT a door instead of at the index. Consumed once on mount, then cleared. */
  openSection?: string | null
  /** Clears `openSection` so a later visit to Me lands on the index as usual. */
  onOpenSectionConsumed?: () => void
  /** 🔴 PTR-SUBPAGE-01 — reports the open door so the hub can switch pull-to-refresh off.
   *  Every door keeps `screen === 'me'`, so without this they inherit the index's gesture. */
  onActiveSectionChange?: (section: string) => void

  // ── Identity ──
  plan: Plan
  initials: string
  athlete: string
  firstName: string
  lastName: string
  profileEmail: string
  /** PROFILE-IDENTITY-01 — resolves false if the write failed; the card reverts. */
  onSaveName: (name: string) => Promise<boolean>

  // ── Tier and access ──
  /** TIER-BADGE-01 — the resolved access REASON, for the identity card's status badge.
   *  ⚠️ NOT `hasPaidAccess`: that collapses five states into three and tells a comped
   *  charity runner they are a subscriber. */
  tierReason?: TierReason | null
  hasPaidAccess?: boolean
  trialDaysLeft?: number | null
  /** GTM-CHARITY-04 — ISO end date of a live charity grant, or null. */
  charityGrantEndsAt?: string | null
  onUpgrade?: () => void
  onRecheckEntitlement?: AfterSheet

  // ── Connections (ME-ORDER-01) ──
  /** ⚠️ Both come from `DashboardClient`, NOT from the connection rows: those live behind
   *  the door and do not mount until it is opened, so they cannot tell the index anything.
   *  `undefined` = not loaded yet, which is a third state the subtitle must render. */
  healthkitConnectedAt?: string | null | undefined
  /** HEALTH-SYNC-STALENESS-01 — start date of the most recent activity PER SOURCE,
   *  server-side. `null` = nothing has ever arrived. Derived in `DashboardClient` from
   *  the activity list already in memory, so it costs no query, and deliberately NOT
   *  from `getLastSyncIso()`: localStorage answers "this device" where the question is
   *  "this runner". Drives the honest-staleness sub-line (ui-patterns.md §17c
   *  amendment) on both connection rows and on the ME-ATHLETE Recovery row. */
  lastAppleHealthArrival?: string | null
  lastStravaArrival?: string | null
  stravaConnected?: boolean
  /* 🔴 ONE ROW, ONE SIZE SYSTEM (`CONNECTIONS-ROW-TWIN-01`, Design Board 2026-10-07).
   * Every Button inside a connection row — Apple Health AND Strava, connect AND
   * disconnect — is `.btn--inline-target`, never `size="compact"`. A settings row is one
   * line of text with an action at its end; the action is a chip (ui-patterns §38).
   * ⚠️ Measured before the fix: Disconnect 99x44 beside Connect 88x29. Both passed every
   * per-control check — the defect was the RELATIONSHIP. Gate:
   * `lib/ui/connectionRowSizing.test.ts`, population derived from this file.
   * ⚠️ `StravaConnectionRow` is declared INSIDE MeScreen while `AppleHealthConnectionRow`
   * has its own file; the gate resolves either, and the asymmetry is plausibly how they
   * drifted. */

  // ── Display preferences (ADR-015) ──
  theme: 'dark' | 'light' | 'auto'
  onThemeChange: (t: 'dark' | 'light' | 'auto') => void
  preferredUnits: 'km' | 'mi'
  onUnitsChange: (u: 'km' | 'mi') => void
  preferredMetric: 'distance' | 'duration'
  onMetricChange: (m: 'distance' | 'duration') => void

  // ── Heart rate (§50 / HR-MAX-01) ──
  restingHR: number | null
  maxHR: number | null
  maxHrSource?: 'observed' | 'user_confirmed' | null
  birthYear?: number | null
  /** Device-sourced HR from a Settings reconnect. Tags 'observed' provenance (a floor),
   *  distinct from a user_confirmed manual save.
   *  ⚠️ `onHRChange` IS DELIBERATELY ABSENT (ZONES-HR-SHEET-01): it fed the removed
   *  `Heart rate` door's form, and its owner is now `handleHrSave` on `DashboardClient`
   *  with one consumer, the HR sheet on the zones screen. */
  onDeviceHRFound?: (rhr: number | null, mhr: number | null) => void

  // ── Doors out ──
  onOpenGenerate?: () => void
  onOpenBenchmark?: () => void
  onOpenReshape?: () => void
  onOpenFounderNote?: () => void
  /** ZONES-SURFACE-01 / ZONES-HR-SHEET-01 — `editHr` opens the HR sheet on arrival,
   *  for the unset row. `returnTo` is the existing return-to state, not a second one. */
  onOpenZones?: (returnTo?: string, editHr?: boolean) => void

  // ── Plan adjustments (paid/trial only) ──
  /** ⚠️ REQUIRED, not optional (SWITCH-PRIMITIVE-01). It was `?: boolean` while the parent
   *  always passed it and the state defaults to TRUE — so an `undefined` would render the
   *  row's copy as "off" against a real default of on, and `Switch` would announce the
   *  wrong state to a screen reader. `Switch.checked` being required is what surfaced it. */
  dynamicAdjustmentsEnabled: boolean
  onDynamicAdjustmentsChange?: (enabled: boolean) => void
  lastAdjustmentCheckAt?: string | null
  lastAdjustmentCheckFoundChange?: boolean | null
  /** A `plan_adjustments` row with status='pending' exists. Distinct from
   *  `lastAdjustmentCheckFoundChange`, which stays true after the engine auto-applies
   *  silently. Drives the tappable "View change" copy. */
  hasPendingAdjustment?: boolean
  /** Recent auto_applied adjustments, last 14 days, newest first. Feeds "Changed this
   *  week" (§69): sub-threshold changes applied without asking need a passive place to be
   *  seen. Rows: { id, week_n, summary, sessions_before, sessions_after, created_at }. */
  recentChanges?: any[]

  // ── Notifications ──
  dailyPushEnabled?: boolean
  onDailyPushEnabledChange?: (enabled: boolean) => void

  // ── Strength (STRENGTH-APP-01 F, 2026-10-16) ──
  // The Strength door: null hides it (not released to this runner).
  // STRENGTH-ENTRY-01 (2026-10-17): the setup MOVED to the dashboard's `strength-setup`
  // screen (Me, the modify sheet and the rest card all open it, and a Me section could only
  // return to Me). The door names its state and calls `onOpen`; it renders no body.
  strength?: { subtitle: string; onOpen: () => void } | null
  onOpenModify?: () => void        // PLAN-DOORS-01: Me's run-plan door; absent when the plan has no stored inputs
  strengthAvailable?: boolean      // PLAN-DOORS-01: names strength in that door's subtitle
}
```

---

## ⚠️ What this contract does NOT settle

**42 props is the finding, not the deliverable.** This documents the interface as it is; it
does not claim the interface is right. `MeScreen` takes four separate HR values, six
preference pairs and seven adjustment fields, and several arrive only so the **index** can
render a subtitle for a door that has not mounted. Whether that is the right boundary is a
design question this file deliberately does not answer — recording it is what makes it
arguable.

🔻 **`recentChanges?: any[]`** is the one genuinely untyped prop. Its row shape is documented
above in prose because nothing enforces it; a real type belongs with the
`plan_adjustments` reader, not here.

## Checks

| Check | Where |
|---|---|
| Props match this contract, both directions | `lib/contracts/componentContracts.test.ts` |
| Me is an index — every row a door | `components/shared/meIsAnIndex.test.ts` ⚠️ (this said `components/dashboard/` until 2026-11-08 — right filename, wrong directory) |
| Door navigation semantics | `docs/contracts/components/me-door-navigation.md` |


## Plan read — PLANS-SINGLE-NOT-MAYBE-01 (2026-10-16)

Plan history reads the live plan through `readPlanJson` (`lib/planRead.ts`) instead of a hand-written query.
No prop or behaviour change.


## Plan history's error state — ME-HISTORY-ERROR-DEADEND-01 (2026-10-16)

The error branch renders `EmptyState` with one **Try again** action that bumps an internal `attempt` counter,
which re-runs the load effect. No prop change.

- **Delete account (SESSION-INTERVALS-HUE-01, 2026-10-22):** the confirmation checkbox and the error message use `--danger` / `--danger-bg`, never a session colour. They used `--coral` and `--session-intervals-soft`, which would have turned coral when the intervals hue moved. Held by `lib/ui/intervalsHue.test.ts`.

**Your training doors (PLAN-DOORS-01, 6t-k, 2026-10-22).** Adds `onOpenModify?` and `strengthAvailable?` props. *Adjust your plan* (`AdjustPlanDoor`, `run` glyph) sits above *Start a new plan* when `onOpenModify` is given (same `canModifyPlan` condition as Plan) and opens the Adjust screen, which closes back to Me. The Strength door is the shared `StrengthDoor`. *Plan adjustments* is now titled **Plan checks** (`PLAN_ADJUSTMENTS_TITLE`), subtitle *What the engine watches*; its toggle keeps the label *Auto-adjust*.

⚠️ **2026-11-13 (BRAND-COACHNAME-HARDCODED-01)** — the coach's name is read from `BRAND.coachName` rather than typed. **No interface change**: same props, same payload, same copy; `BRAND.coachName` is `'Kit'`. Recorded because the file changed and a contract that silently lags its file is the thing this register exists to prevent.

## The write verdict survives the whole chain (USER-SETTINGS-TELL-THE-RUNNER-01, 2026-11-14)

`onUnitsChange` and `onMetricChange` are declared `void | Promise<boolean>` here, not `=> void`.

⚠️ **The widening is the point.** Declared `=> void` in the middle, a producer that stopped
returning its verdict would still compile and `PreferencesScreen` would silently never show an
error again — the same class as the type signature behind `EFFORT-GOVERNED-HR-DISPLAY-01`.
`onSaveName: (name) => Promise<boolean>` was already the precedent in this component.


## "Race in the past" is a CALENDAR comparison (PLAN-COUNTDOWN-SOURCE-01, 2026-11-15)

The plan-history rows read `raceInPast` from `calendarDaysBetween(new Date(), p.race_date) < 0`,
never `new Date(p.race_date).getTime() < Date.now()`. 🔴 **That instant comparison is what it used
to be, and `new Date('2026-12-12')` is 16:00 on the 11th in Los Angeles — so a race read as PAST
from the afternoon before it happened.** Swept tree-wide by `lib/raceCountdownOwner.test.ts`.

## Week ordinal — ADJUST-WEEK-COORD-01 (2026-11-21)

The "W4 of 11" label reads `getCurrentWeekOrdinal` (`lib/plan/weekResolution.ts`), the display position, named apart from the week KEY `week.n`. Same value as before; no prop change.

**Module paths (`ADR027-B7-PURITY-PAID`, 2026-12-01).** `useDisciplineLedger` moved to
`lib/ui/useDisciplineLedger.ts` — a React hook may not sit in a package that is about to be a
service — and this file's import was repointed with no behavioural change.

🔴 **AND THAT IMPORT IS DEAD, which writing this paragraph is how I found out.** MeScreen imports
the hook and never calls it: the only `useDisciplineLedger(` in the file is inside a JSX **comment**
at line 1258 explaining that `LedgerCard` falls back to the hook when no prop is passed — which is
true, and is `LedgerCard`'s own call, not this one. Removed in the same brick. ⚠️ **A dead
declaration leaves no trace here** (`GUARD-UNUSED-DECL-01`: `noUnusedLocals` is off and `tsc` is
silent about it), so it sat inside the 352-entry `check:unused` baseline as one of MeScreen's
declared debt rather than as a finding.

⚠️ **MY FIRST VERSION OF THIS PARAGRAPH ALSO CLAIMED `upsertCompletion` MOVED FOR THIS COMPONENT. It
does not import it** — that is `ManualRunModal` and `SessionPopupInner`. I pasted one contract's
note into another, which is the *remedy applied to one twin* class running backwards: the same text
applied to a file it was not true of. Caught by code review of the brick that wrote it.

**2026-12-05 (`ADR027-B7-DOORS`):** engine imports now come through `@/lib/engine/client`. Props and behaviour unchanged.
