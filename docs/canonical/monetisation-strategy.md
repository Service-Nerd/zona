# Monetisation Strategy — Zonna

**Authority**: This document defines the monetisation model, tier definitions, and product principles governing how Zonna is sold. All feature build decisions must be evaluated against the FREE/PAID split defined here. Cross-reference `docs/canonical/feature-registry.md` for the full feature list and tier assignments.

---

## Model: Hybrid Reverse Trial (Option A)

Zonna uses a **Hybrid Reverse Trial** model with **Option A** downgrade semantics.

1. **Day 0 — Full access**: Every new user gets full access to all features (including PAID tier) for 14 days. No paywall, no friction, no credit card required.
2. **Day 14 — Graceful downgrade**: After 14 days the account downgrades to the free tier automatically. The user retains all their data **and the plan they built during the trial**. PAID *ongoing intelligence* features become gated.
3. **Upgrade — behaviour-triggered**: Upgrade prompts appear when the user tries to use a PAID feature, not on a timer and not at midnight on day 14.

### Why this model

- Users need to experience the product's value before they can justify paying for it.
- Asking for payment before delivering value is the most common conversion killer.
- A 14-day window gives the product a chance to earn the upgrade, not demand it.
- Behaviour-triggered prompts respect the user's intent and avoid dark patterns.
- Option A respects the brand position: free users are never abandoned. The plan they generated is theirs to keep.

### Option A — what stays, what gates, what is always free

Three categories, formalised in `lib/featureGates.ts` (moved out of `lib/plan/` on 2026-12-03, `ENGINE-TIER-GATE-PLACEMENT-01` — it is not engine config):

#### Granted at trial, retained in free
Earned during the 14-day trial; remain available after downgrade *for the plan that was generated during the trial*.

- Personalised plan (the one generated during trial)
- VDOT pace zones
- HR Karvonen zones
- AI coach notes that already exist on the existing plan's sessions
- Full session catalogue (the user's existing plan retains its catalogue-sourced sessions)
- Initial injury adaptations applied at plan creation

#### Paid only — ongoing
Required to use the PAID feature again *after* the trial ends.

- Dynamic reshape (R20 — auto and user-initiated)
- AI coach notes on *new* sessions (after a reshape OR on regenerated plans)
- ~~Injury adaptations applied to *new* plans or after a reshape~~ **REMOVED 2026-09-11.**
  It was enforced nowhere (the rule engine adapts on `injury_history` with no tier
  check, for every user) and it should not have existed: CLAUDE.md says gate
  richness, never access, and an injury adaptation is the plan not hurting
  someone. SLT ruling, Hutchinson wearing the Coaching Board chair. Deleted from
  `featureGates.ts` rather than annotated, so a future "fix" cannot wire it.
  No behaviour changed.
- Strava intelligence (run analysis, weekly report, plan adjustment triggers)
- Confidence score
- **Distance paywall: Marathon, 50K and 100K plan generation** (locked at the wizard
  distance picker). *Corrected 2026-09-11: this line read "Ultra plan generation
  (50K, 100K)" and omitted the marathon, which the product has locked since R23.
  `feature-registry.md` ("Distance tier gating": 5K/10K/HM = FREE,
  Marathon/50K/100K = PAID) and CLAUDE.md's FREE row are the authorities and both
  say marathon is paid; this doc and the `ultra_plan_generation` constant were the
  two places that disagreed. The gate constant is still NAMED `ultra_` and is read
  by nothing — the real enforcer is `PLAN_SIGNATURES[d].free_tier_available` in
  `GeneratePlanScreen`, and there is no server-side check. See TIER-ENFORCE-01.*
- Tailored strength sessions (R21 — when shipped)

**Note on regeneration (R23-D6 resolution, 2026-04-25):** Free users may regenerate
rule-engine plans freely. The plan they get on regen carries no AI enrichment
(no AI labels, no coach intro, no confidence score). The paid value on regen is
the AI layer, not the act of regenerating itself. Revisit during the planned
free/paid audit if commercial signals warrant tightening.

#### Free always
Available regardless of trial status.

- Generic plan templates (5K/10K/HM, fixed shapes)
- Rule-engine plan regeneration (no AI enrichment) — see R23-D6 above
- Manual session completion
- Plan view
- Basic strength sessions (the placeholder stubs)

---

## Pricing Target

| Plan | Price |
|------|-------|
| Free | £0 / month — permanent after trial |
| Paid (annual) | £7–10 / month billed annually |

> **TODO (product owner)**: Confirm exact pricing point and billing frequency. Monthly pricing also TBD. Confirm payment provider (e.g. Stripe, RevenueCat) before trial infrastructure build begins.

### What we actually receive — FIN-APPLE-COMMISSION-01

⚠️ **Every unit-economics number written before 2026-09-20 is GROSS, and therefore ~15% optimistic.**
`lib/brand.ts → BRAND.PRICING` carries the **gross** price and **must keep carrying it** — that is
what the runner is charged and what the App Store displays. This section is where the business
reasons about what arrives.

| Channel | Gross | Apple's cut | **Net to us** |
|---|---|---|---|
| App Store, monthly | `PRICING.monthly` | 15% (Small Business Program, under $1M/yr) | **£6.79** |
| App Store, annual | `PRICING.annual` | 15% | **£50.99** |
| App Store, monthly, **above $1M/yr** | `PRICING.monthly` | 30% | **£5.59** |
| **Web purchase** | `PRICING.monthly` | **none** | **£7.99** |

⚠️ **The two channels are NOT the same business and nothing in the repo distinguishes them.** Any
blended figure is wrong in both directions at once. When a model needs one number, say which
channel it assumes.

**What the correction moves** (named by Traynor at the 2026-09-20 SLT rather than left as
"does it change anything?"):

1. **The kill threshold.** *"Kill in ~90 days if trial rate is ~0"* was judged against gross.
   Break-even moves out by roughly the same 15%; **the kill date should not move with it.**
2. **`GTM-11`'s £7.99-vs-£9.99 review.** That compared two gross prices against a gross cost base.
   Net it is £6.79 vs £8.49, and the gap that argued for the higher price narrows.
3. **Apple Search Ads.** The roadmap gates paid acquisition on trial→paid economics. A 15% haircut
   on lifetime revenue against an unchanged CAC is the difference between viable and not at a
   given CPI.

⚠️ **This is a modelling correction, not a decision.** What the corrected numbers MEAN — whether
to reprice, whether to push web purchase, whether the kill threshold still holds — is the
founder's, and none of it is decided here.

⚠️ **No revenue exists.** No code has been redeemed and no subscription has been sold. Every figure
above is arithmetic on a list price, not a measurement.

---

## Tier Definitions

### FREE (permanent, post-trial)

| Feature | Detail |
|---------|--------|
| Template training plans | 5K / 10K / HM — 8 & 12-week variants. Rule-based engine, no AI calls. |
| Session display and tracking | Core session cards, completion logging, skip flow |
| Formula-derived pace and HR targets | Karvonen formula using stored HR data; no Strava required |
| Basic profile management | First name, email, HR zones in `user_settings` |
| Theme (light / dark) | |
| Manual session log | Log a run without Strava |
| Session history | Past completions always visible |

**Rule-based engine (free tier)**: Free tier plan generation uses a deterministic rule-based engine — no AI calls. Plans are computed from pre-built templates matched to user inputs (race distance, fitness level, days available). The Anthropic API is never called for free tier plan generation.

### PAID (full access during 14-day trial; subscription thereafter)

| Feature | Detail |
|---------|--------|
| AI plan generation | Claude API via Next.js API routes only — never client-side |
| Dynamic plan reshaping (R20) | Adapts to missed sessions, fatigue signals, race proximity |
| Strava integration | OAuth, run sync, aerobic pace derivation |
| AI coaching (Coach tab) | Session-by-session coaching with plan context |
| Plan confidence score (R18) | Derived from RPE and completion data |
| All personalised or intelligent features | Anything requiring user data + AI |

**Note**: under Option A, the *output* of AI plan generation (the plan itself) is retained after the trial. The *ability to generate again* is the paid feature.

---

## Feature Tagging Requirement

**Every new feature must be tagged FREE or PAID in `docs/canonical/feature-registry.md` before implementation begins.**

An untagged feature is a build blocker. See `docs/architecture/ADR-003-free-paid-gates.md` for gating rules. Both API routes and components must enforce gates — component-only gates are insufficient.

---

## Trial Infrastructure Requirements

The following must be built before the trial model goes live (see backlog for scheduling):

| Item | Location | Notes |
|------|----------|-------|
| `trial_started_at` timestamp | `user_settings` table | Set on account creation; never updated |
| `isTrialActive(user)` helper | `lib/trial.ts` (proposed) | Server-side utility; compares `trial_started_at` + 14 days against `now()` |
| PAID feature gate | API routes + components | Both layers required per ADR-003 |
| Upgrade prompt | Component | Triggered by action, not by date |
| Downgrade flow | Server-side | Graceful; user retains all data |

> **TODO (product owner)**: Confirm whether post-trial users see upgrade prompts as inline sheets or navigate to a dedicated upgrade screen. Confirm copy and CTA language before the infrastructure build begins.

---

## Invariants

- Free tier must never expose paid-tier data or imply its existence without an explicit product decision
- Upgrade prompts must be behaviour-triggered (user attempts a PAID feature), never calendar-triggered
- Trial length is 14 days — changes require a product decision and update to this document
- All AI calls (Claude API) route through Next.js API routes only — never from the client directly
- Rule-based plan engine makes zero Anthropic API calls — verified at route level
