// 🔻 THIS FILE STAYS IN THE ENGINE, AND THAT IS A DECISION, NOT AN OVERSIGHT
// (`ADR027-B7-PERSISTENCE-OUT`, 2026-12-01).
//
// ADR-027 § B7 step 1 lists it under **"persistence"**, alongside
// `healthkitConsolidate` and `enrichSaveCoordinator`, as app-facing code to be moved out of
// `lib/plan`. Both of those moved. This one did not, because **the label is wrong and the
// filename is why**: it contains "Save", and nothing in here saves anything. There is no
// Supabase client, no fetch, no I/O of any kind — `resolveHrSave` is a pure function of a typed
// max and an age.
//
// 🔑 WHAT IT ACTUALLY IS: **§50 doctrine applied at the save boundary.** It owns *"what max the
// PLAN is built from"*, it reaches that answer through `resolveMaxHr` — §50's single owner — and
// its own docblock below files an open question to the **Coaching Board**
// (`HR-SAVE-UNEDITED-CONFIRMS-01`). Relocating it to `lib/ui/` would put a prescription decision
// in the display layer, which is the inverse of what B7 step 1 is for.
//
// ⚠️ It is outside the import closure of `runEngine` and `runAdjustmentEngine`, which is how the
// step-1 work list was derived — and **"not reachable from the two declared entry points" is not
// the same claim as "not engine"**. The HR-save path is a third way plan content gets decided, and
// whether it should be a declared entry point is B7 step 2's question, not a reason to move §50
// out of the engine first.
//
// 🔑 The criterion `ENGINE-AI-LAYER-01` settled is *builds a prompt, calls the model, or parses
// its response* — **never the filename**. Read the other way round, that is this.

import { resolveMaxHr } from './maxHrGuard'

export type MaxHrProvenance = 'observed' | 'user_confirmed' | undefined

/**
 * PLAN-META-HR-DIVERGENCE-01 (2026-11-08) — THE ONE OWNER OF "WHAT MAX DOES THE PLAN GET".
 *
 * 🔴 THE DEFECT, NARROWED BY CODE REVIEW. `handleHrSave` passed the RAW typed max to
 * `applyHrToPlan`, which rewrote every session's `hr_target` from it and stamped it as
 * `meta.hr_derived_max`, while `effectiveMaxHR` guarded the same value for display. §50's UPPER
 * bound — `MAX_HR_PLAUSIBILITY_DEVIATION_PCT`, above which a rate is a sensor artefact and not
 * an effort — therefore applied to what the runner SEES and not to what the plan is built from.
 * That is the `PLAN-ZONE-VS-HRTARGET-01` shape: a card reading a band the plan does not hold.
 *
 * 🔴 AND THE BIGGER FINDING IS WHAT THIS IS **NOT**. My first cut also made the provenance
 * conditional — a typed-over max confirms, an untouched one keeps `observed` — reasoning that
 * editing only the RESTING HR should not promote a device floor. **`/code-review` found that this
 * breaks a founder-approved affordance, and `git log -S` settled it: the warning copy and the
 * unconditional `user_confirmed` stamp LANDED IN THE SAME COMMIT** (`c44e0e53`, HR-MAX-01,
 * 2026-08-31). The form says, in as many words: *"Zones use {estimate}. If {typed} really is your
 * max, tap Save to confirm it."* **The display and the save are deliberately different, and the
 * copy explains the difference.** Making the provenance conditional turned that sentence into a
 * lie and left a genuine low-max athlete no way to confirm at all.
 *
 * ⚠️ SO THE LOWER BOUND IS NOT GUARDED HERE, ON PURPOSE. A save IS a confirmation (§50), and
 * `resolveMaxHr` with `'user_confirmed'` trusts a below-estimate max while still rejecting an
 * implausibly high one — exactly the asymmetry §50 ratified. Whether an UNEDITED save should also
 * count as a confirmation is a §50 doctrine question, filed as `HR-SAVE-UNEDITED-CONFIRMS-01`
 * (🏃 COACHING BOARD), not mine to settle inside a defect fix.
 *
 * 📐 LIVE, 2026-11-08 (production read): of 53 `user_settings` rows, 37 carry a max, **24 are
 * `observed`** and **3 sit below their Tanaka estimate**; **0 above the 15% tolerance** — so the
 * defect this fixes is latent rather than realised. Stated plainly, because the opposite claim
 * would have been the easier one to write.
 *
 * ⚠️ `user_settings.max_hr` keeps the RAW typed value, deliberately. It is the record of what the
 * runner said; `resolveMaxHr` decides what to trust at every read (§50's single-owner pattern),
 * and storing the guarded value would destroy the evidence the guard reads.
 */
export function resolveHrSave(a: {
  /** What the form holds — what the runner is saving. */
  typedMax: number
  /** The age §50 may guard against, or `null` when there is none. */
  age: number | null
}): {
  /** The provenance to persist. A save IS a confirmation — see the docblock for why this is
   *  not conditional, and what was broken by making it so. */
  maxSource: 'user_confirmed'
  /** The max the PLAN is built from. For a confirmed max that is §50's UPPER bound only. */
  guardedMax: number
  /** True when the guard rejected the typed value. */
  floored: boolean
} {
  const maxSource = 'user_confirmed' as const
  const guardedMax = a.age != null
    ? resolveMaxHr(a.typedMax, a.age, maxSource).effectiveMax
    : a.typedMax
  return { maxSource, guardedMax, floored: guardedMax !== a.typedMax }
}

/**
 * The age §50's guard may be applied with, or `null` when there is none to guard against.
 *
 * The 10-100 bound is a sanity window on a self-reported birth year, not a coaching value:
 * outside it Tanaka is meaningless and the guard is simply not applied. One owner, because this
 * predicate lived in `HRZonesSection` and in `DashboardClient` and was about to exist in a third
 * place — and two copies of a predicate deciding whether a guard applies is how a screen and a
 * plan come to disagree.
 */
export function hrGuardableAge(birthYear: number | null | undefined, now: Date = new Date()): number | null {
  if (!birthYear) return null
  const age = now.getFullYear() - birthYear
  return age >= 10 && age <= 100 ? age : null
}

/** PROFILE-BIRTH-YEAR-REQUIRED-01 — the in-step decline, the only way past the step without a year. Posted as
 *  `age_declined: true`. Words: founder, 2026-11-20, consequence rewritten 2026-12-07 (copy-approvals file). Lives beside
 *  `hrGuardableAge` so the test holding its claims can import it without a client component. */
export const BIRTH_YEAR_DECLINE = {
  option: "I'd rather not say",
  // Shown while neither is chosen: the wheel rests on a year it has NOT recorded, so a disabled Continue
  // needs a reason on screen (whole-wave review, 2026-12-07; words on the founder's copy delegation).
  prompt: 'Scroll to your year to choose it.',
  // Was "Your max heart rate is used as you set it": true only for §50 case 1. With no max as well (case 2),
  // there is NO heart rate number at all, and the max is not known until submit reads HealthKit. This line
  // is true in both cases (noInventedAge.test.ts ties this string to both cases and to §3's masters cadence).
  consequence: 'Fine. Heart rate targets then come only from a max you set or your watch recorded, and recovery weeks come more often.',
} as const
