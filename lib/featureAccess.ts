// ENGINE-TIER-GATE-PLACEMENT-01 (2026-12-03) — WHAT A TIER BUYS, OUT OF THE ENGINE.
//
// 🔴 WHY THIS FILE EXISTS. These four lived in `lib/plan/canUseFeature.ts`, inside the engine, and
// that file's own header said *"Server-side only — call from API routes, not from client
// components... per ADR-003"* — the route boundary saying so, in a module on the wrong side of it.
// 📐 **27 `app/api` routes imported it from there**, which made tier policy count as engine
// surface: it would have become public API the moment the engine extracted, and
// `lib/engine/index.ts` had to exclude it BY NAME with a written reason rather than simply not
// having it to exclude.
//
// 🔑 IT IS THE `peakKmByLevel` SHAPE, REVERSED. That table of 18 peak-volume numerics sat in
// `lib/plan/length.ts` instead of `generationConfig.ts`, so no principle explained it,
// `configPrincipleSync` could not see it and the coaching hook never fired — *every governance
// layer this project has, bypassed by a file being in the wrong place.* Here the direction is the
// other way round: code that is NOT engine sat inside it and was governed as if it were.
//
// 📐 MEASURED BEFORE MOVING: **exactly one engine module referenced `UserTier`, and it was that
// one.** ⚠️ CLAUDE.md § *Auth at the Route Boundary* says `lib/plan/*` modules are *"pure functions
// of inputs and a `tier` parameter"* — a permission **nothing uses**, which is why
// `tierPolicyPlacement.test.ts` gates the POLICY TABLE and not the parameter.
//
// ── THE LINE THE SPLIT WAS MADE ON ────────────────────────────────────────────────────────────
//   takes a `UserTier` and decides what it buys   -> here, the caller's side
//   asks the signature table about a DISTANCE     -> `lib/plan/paidDistance.ts`, still engine
//
// ⚠️ `lib/trial.ts` WAS THE OTHER CANDIDATE AND WAS DECLINED, though 27 of the 28 importers already
// import it (so folding these in would have been the smaller diff). It owns *"what tier is this
// user"* and reaches Supabase to answer. Putting pure policy in a module that does I/O is the same
// mixing this brick exists to undo, and `TIER-OWNER-01` already separated the pure `resolveTier`
// from the fetching `getUserTier` for exactly that reason. Two owners, one question each.
//
// ⚠️ THE DOCBLOCKS BELOW ARE THE ORIGINAL'S, CARRIED OVER VERBATIM. My first cut of this file
// retyped them and silently dropped the Option A semantics — the note that a gate names the FEATURE
// requested and not the KIND of artefact, and that "regenerate" is `new_plan_generation`. A move
// that paraphrases its own documentation is a move that changes it.

import { FEATURE_GATES, type GatedFeature } from '@/lib/featureGates'
import { isPaidDistance } from '@/lib/plan/paidDistance'
import type { UserTier } from '@/lib/trial'

export interface CanUseResult {
  allowed: boolean
  reason:  'free_always' | 'granted_at_trial_retained' | 'trial_active' | 'paid_active' | 'paid_required'
}

/**
 * Resolve whether a user with a given tier can use a feature *right now*.
 *
 * Three buckets:
 * - FREE_ALWAYS:                          allowed for everyone
 * - GRANTED_AT_TRIAL_RETAINED_IN_FREE:    allowed if user EVER had trial/paid access
 *                                          (Option A: retained-in-free for the trial-era artefact)
 * - PAID_ONLY_ONGOING:                    allowed only for trial/paid right now
 *
 * **Note on Option A semantics**: "GRANTED_AT_TRIAL_RETAINED" is about whether the
 * USER may continue interacting with an EXISTING artefact (e.g. their trial-era
 * plan). It does NOT permit creating a *new* such artefact. "Generate a new
 * personalised plan" maps to `new_plan_generation` in PAID_ONLY_ONGOING.
 *
 * Callers must pass the actual feature being requested and not the *kind* of
 * artefact. E.g. when the user opens their existing plan, the gate is
 * `personalised_plan` (granted-retained); when they tap "regenerate", the gate
 * is `new_plan_generation` (paid-required).
 */
export function canUseFeature(feature: GatedFeature, tier: UserTier): CanUseResult {
  if ((FEATURE_GATES.FREE_ALWAYS as readonly string[]).includes(feature)) {
    return { allowed: true, reason: 'free_always' }
  }

  if ((FEATURE_GATES.GRANTED_AT_TRIAL_RETAINED_IN_FREE as readonly string[]).includes(feature)) {
    // Option A: retained-in-free. We treat this as allowed for everyone,
    // because the gate at the *creation* of the artefact (e.g. plan generation)
    // already enforced paid-or-trial. Once the artefact exists, viewing or
    // interacting with it is unconditionally allowed.
    return { allowed: true, reason: 'granted_at_trial_retained' }
  }

  if ((FEATURE_GATES.PAID_ONLY_ONGOING as readonly string[]).includes(feature)) {
    if (tier === 'paid')   return { allowed: true,  reason: 'paid_active' }
    if (tier === 'trial')  return { allowed: true,  reason: 'trial_active' }
    return { allowed: false, reason: 'paid_required' }
  }

  // Unknown feature — fail closed.
  return { allowed: false, reason: 'paid_required' }
}

/**
 * Convenience: returns true/false directly. Use canUseFeature() when you need
 * the reason for telemetry or copy selection.
 */
export function isFeatureAllowed(feature: GatedFeature, tier: UserTier): boolean {
  return canUseFeature(feature, tier).allowed
}

// ── The distance paywall (TIER-ENFORCE-01) ──────────────────────────────────
//
// THE SINGLE OWNER of "may this tier build a plan for this distance?".
//
// It lived in exactly one place before: a private `isPaidDistance` inside
// `GeneratePlanScreen.tsx`, a CLIENT component. So the commercial boundary was
// enforced only in the browser, while ADR-003 names the API route as the auth
// boundary and ten other routes honour that. `/api/generate-plan` read neither
// this nor `free_tier_available`.
//
// Putting it here rather than duplicating the check server-side is the point:
// the wizard's locked tile and the route's 403 must agree by construction, or a
// runner meets a lock the server would have allowed (or worse, the reverse).
// Same lesson as the tier resolution earlier today — a rule written twice is a
// rule that drifts.
//
// `PLAN_SIGNATURES[d].free_tier_available` stays the DATA. This is the
// predicate over it, so the per-distance answer still has exactly one source.

// ⚠️ `isPaidDistance` is NOT here: it takes no tier and reads `PLAN_SIGNATURES`, so it stayed in
// the engine as `lib/plan/paidDistance.ts` and is imported at the top of this file. The comment
// above is the original's, and its last line is now the reason for the SPLIT rather than for the
// placement: the per-distance answer still has exactly one source, and that source is engine data.

/**
 * May a runner on `tier` GENERATE a plan for this distance?
 *
 * Trial counts as allowed — the reverse trial grants full access for 14 days,
 * and a charity grant resolves to `paid` via `resolveTier`, so a comped runner
 * never meets this gate.
 *
 * NOTE what this does NOT govern: reading a plan you already built. Option A
 * retains the artefact (`plan_view`, `personalised_plan`), and nothing here is
 * consulted on that path. A runner who built a marathon plan on trial keeps it
 * after downgrading; they simply cannot build a NEW one. That is the intended
 * conversion moment, per feature-registry "Distance tier gating".
 */

export function canGenerateDistance(raceDistanceKm: number, tier: UserTier): boolean {
  if (!isPaidDistance(raceDistanceKm)) return true
  // ALLOWLIST, not `tier !== 'free'`. The negative form fails OPEN: any value
  // outside the union — a future tier, a typo, an empty string off a bad read —
  // would have been granted a paid distance. `canUseFeature` above already ends
  // "Unknown feature — fail closed" for the same reason. Caught by
  // distancePaywall.test.ts before this shipped, which is why that test asserts
  // on junk tiers rather than only on the three real ones.
  return tier === 'paid' || tier === 'trial'
}
