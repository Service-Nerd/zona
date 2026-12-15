'use client'

// Upgrade screen — shown when a user hits a PAID gate post-trial.
// Pattern: upgrade screen (see frontend-design skill for anatomy rules).
// Single job: show what paid access includes, offer subscription.
//
// Three variants:
//   gain  — fresh gate during/before trial
//   loss  — the 14-day trial ended; the user has experienced the product
//   grant — a CHARITY GRANT ended (GTM-CHARITY-04 follow-up)
//
// The third exists because the first two were a boolean, and a comped charity
// runner fell into the trial branch: they were told "14 days done" months
// after a charity gave them the app. Mechanically the access did end, but the
// words were wrong about something that runner would notice, and they are the
// cohort a partner like Make-A-Wish sends us.

import { useEffect, useRef, useState } from 'react'
import { Capacitor } from '@capacitor/core'
import { trackEvent, isUserCancelled, purchaseErrorDetail, hasActiveEntitlement, currentUserId, type UpgradeSource, type PurchaseStage } from '@/lib/analytics'
import { BRAND, PRICING } from '@/lib/brand'
import KitReceipts from '@/components/shared/KitReceipts'
import { COACH_RECEIPT_WINDOW_DAYS } from '@/lib/engine/client'
import type { KitReceipt } from '@/lib/ui/kitReceipts'
import { TRIAL_DAYS } from '@/lib/trial'
import { upgradeFraming, isLossFraming } from '@/lib/subscriptions/upgradeFraming'
import { authedFetch } from '@/lib/supabase/authedFetch'
import { createClient } from '@/lib/supabase/client'
import ExternalLink from '@/components/shared/ExternalLink'
import PinnedBackHeader from '@/components/shared/PinnedBackHeader'
import Button from '@/components/ui/Button'
import { RedeemCodeLink } from '@/components/shared/RedeemCodeLink'
import type { AfterSheet } from '@/lib/subscriptions/redeemCode'

// Ordered by recurring value — Kit's daily read and the weekly zone score are the ongoing
// proof of subscription value. AI plan generation is high at onboarding but low thereafter.
// Kit-led copy: the paid product is a named coach, not a feature list. Names go through
// BRAND.coachName per the parameterisation rule.
const FEATURES = [
  { name: `${BRAND.coachName} reads every run`, detail: 'Tells you what you actually did.' },
  { name: 'Weekly zone score',                  detail: 'How disciplined was your week. Every Sunday.' },
  { name: 'Real paces and HR',                  detail: "What you did vs the zone you should've been in." },
  { name: 'A plan that moves',                  detail: `Miss a week. ${BRAND.coachName} reshapes it.` },
  { name: 'Built for your race',                detail: 'Your race, your week, your easy pace.' },
]

// Loss framing — shown when the user's trial has expired.
// Names specifically what stopped. Kit is the protagonist who's gone quiet.
const LOSSES = [
  { name: `${BRAND.coachName}'s gone quiet`, detail: "He's not reading your runs." },
  { name: 'Zone score paused',               detail: 'No new ones for now.' },
  { name: 'Sundays got quieter',             detail: 'No weekly review.' },
  { name: 'The plan stops moving',           detail: "Miss a week, you're on your own." },
]

export default function UpgradeScreen({ onBack, trialExpired = false, grantExpired = false, onRecheckEntitlement, source = null, receipts = null, inTrial = false }: {
  /** OPS-FUNNEL-02 — which door sent them here. Null only if a caller forgets,
   *  which `upgradeSourceCoverage.test.ts` exists to prevent. */
  source?: UpgradeSource | null
  onBack: () => void
  trialExpired?: boolean
  /** A charity grant ended. Takes precedence over `trialExpired`: a comped
   *  runner usually has a long-dead trial clock too, and the gift is the thing
   *  they will remember being given. */
  grantExpired?: boolean
  /** GTM-CHARITY-04 — opens the redeem screen. Optional so the component still
   *  renders anywhere it is mounted without the door. */
  /** CHARITY-CODE-CONTROL-01 — re-checks entitlement after Apple's sheet closes. */
  onRecheckEntitlement?: AfterSheet
  /** COACH-KIT-CAUGHT-01 — the runner's own receipts (`kitReceipts`), above what Pro includes. Null or empty: nothing. */
  receipts?: KitReceipt[] | null
  /** In a running trial: the receipts are titled "In your trial, …". */
  inTrial?: boolean
}) {
  const [loading, setLoading]     = useState(false)
  const [error, setError]         = useState<string | null>(null)
  const [success, setSuccess]     = useState(false)
  const [restoring, setRestoring] = useState(false)
  const [restoreMsg, setRestoreMsg] = useState<string | null>(null)

  // OPS-FUNNEL-01 — framing is lifted above the handlers so the funnel records the
  // SAME variant the screen renders, rather than re-deriving it from the booleans.
  // Pure and props-only, so its position carries no behaviour.
  const framing  = upgradeFraming({ trialExpired, grantExpired })
  const ended    = isLossFraming(framing)
  const platform = Capacitor.isNativePlatform() ? 'ios' : 'web'

  const [funnelUserId, setFunnelUserId] = useState<string | null>(null)
  const viewFired = useRef(false)

  /** The client + user id for telemetry. Falls back to a fetch when the mount
   *  effect has not resolved yet, so an early tap is still attributed;
   *  `trackEvent` no-ops on a null id, so the null case is handled too. */
  async function funnelIds() {
    const supabase = createClient()
    if (funnelUserId) return { supabase, userId: funnelUserId }
    // One owner for this resolution — see `currentUserId`. The inline copy that
    // used to live here was the first of what would have been three.
    return { supabase, userId: await currentUserId(supabase) }
  }

  // The paywall was SEEN. Fired from inside this component rather than at the nine
  // `setScreen('upgrade')` call sites: one owner cannot be forgotten by the tenth,
  // which is the duplication class this repo keeps paying for. The trade is that a
  // single mount cannot say WHICH door — that is `props.source`, filed as a
  // follow-up rather than threaded through nine giant JSX call sites in this build.
  useEffect(() => {
    if (viewFired.current) return
    viewFired.current = true
    let cancelled = false
    void (async () => {
      const { supabase, userId } = await funnelIds()
      if (cancelled) return
      if (userId) setFunnelUserId(userId)
      trackEvent(supabase, userId, 'upgrade_view', { reason: framing, platform , source })
    })()
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function handleSubscribe(annual: boolean) {
    setLoading(true)
    setError(null)
    // BEFORE the store sheet, deliberately: an attempt with no matching result is
    // how "the sheet never opened" looks in the data, and that is a real outcome.
    const { supabase, userId } = await funnelIds()
    if (userId) setFunnelUserId(userId)
    trackEvent(supabase, userId, 'upgrade_purchase_attempt', { annual, platform, reason: framing , source })
    // IAP-PURCHASE-FAILED-01: which step threw, recorded with the error so a failure can be told from a cancel.
    let stage: PurchaseStage = 'configure'
    try {
      if (Capacitor.isNativePlatform()) {
        // iOS native — RevenueCat StoreKit 2 purchase sheet.
        // Dynamic import keeps the native SDK out of the web bundle.
        const { Purchases } = await import('@revenuecat/purchases-capacitor')

        // Wait for the boot-time configure to resolve. Without this, users who
        // sign up + onboard fast enough can tap Subscribe before
        // Purchases.configure has completed; getOfferings then rejects with
        // "Purchases not configured" and the whole purchase appears to fail.
        const ready = (window as any).__rcReady as Promise<void> | undefined
        if (ready) { try { await ready } catch {} }

        // Belt-and-braces: ensure the RC identity matches the current Supabase
        // user. If the user signed up between boot and now, the onAuthStateChange
        // listener should have called logIn — but if it hasn't fired yet we'd
        // be purchasing as the anonymous boot user. Re-identify just-in-time.
        try {
          const supabase = createClient()
          const { data: { user } } = await supabase.auth.getUser()
          if (user?.id) await Purchases.logIn({ appUserID: user.id })
        } catch {}

        stage = 'offerings'
        const offerings = await Purchases.getOfferings()
        const offering = offerings.current
        if (!offering) throw new Error('No offering available.')

        // Use RevenueCat's typed accessors — cleaner than searching availablePackages.
        stage = 'package'
        const pkg = annual ? offering.annual : offering.monthly
        if (!pkg) throw new Error(`${annual ? 'Annual' : 'Monthly'} package not found.`)

        stage = 'purchase'
        await Purchases.purchasePackage({ aPackage: pkg })
        // Webhook fires async and updates subscriptions table.
        // Show success state here — tier refreshes on next dashboard load.
        trackEvent(supabase, userId, 'upgrade_purchase_result', { outcome: 'success', annual, platform, source })
        setSuccess(true)
      } else {
        // Web — Stripe Checkout (existing path).
        const res = await authedFetch('/api/checkout', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ annual }),
        })
        const data = await res.json()
        if (data.url) {
          // NOT a sale. The purchase completes on Stripe and only the webhook sees
          // the outcome; calling this success would inflate the conversion number.
          trackEvent(supabase, userId, 'upgrade_purchase_result', { outcome: 'redirected', annual, platform, source })
          window.location.href = data.url
        } else {
          trackEvent(supabase, userId, 'upgrade_purchase_result',
            { outcome: 'failed', annual, platform, source, stage: 'checkout_no_url' })
          setError(data.error ?? 'Something went wrong. Try again.')
        }
      }
    } catch (err: any) {
      // User tapped Cancel on the StoreKit sheet — not an error. Recorded all the
      // same: "they opened the sheet and changed their mind" is a different fact
      // from "it broke", and a funnel that cannot tell them apart sends someone
      // hunting a defect that does not exist.
      if (isUserCancelled(err)) {
        trackEvent(supabase, userId, 'upgrade_purchase_result', { outcome: 'cancelled', annual, platform, source, stage })
        return
      }
      // A runner who already holds the entitlement (a redeemed offer code, an earlier purchase) is in, whatever the
      // store said about buying it again: measured 2026-10-27, a runner tapped Subscribe 2 s after an offer code landed.
      if (Capacitor.isNativePlatform()) {
        try {
          const { Purchases } = await import('@revenuecat/purchases-capacitor')
          const { customerInfo } = await Purchases.getCustomerInfo()
          if (hasActiveEntitlement(customerInfo)) {
            trackEvent(supabase, userId, 'upgrade_purchase_result',
              { outcome: 'already_entitled', annual, platform, source, stage, ...purchaseErrorDetail(err) })
            setSuccess(true)
            return
          }
        } catch {}
      }
      trackEvent(supabase, userId, 'upgrade_purchase_result',
        { outcome: 'failed', annual, platform, source, stage, ...purchaseErrorDetail(err) })
      // eslint-disable-next-line no-console
      console.error('[upgrade] purchase failed', err)
      setError('Something went wrong. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  async function handleRestore() {
    if (!Capacitor.isNativePlatform()) return
    setRestoring(true)
    setRestoreMsg(null)
    try {
      const { Purchases } = await import('@revenuecat/purchases-capacitor')
      const ready = (window as any).__rcReady as Promise<void> | undefined
      if (ready) { try { await ready } catch {} }
      const { customerInfo } = await Purchases.restorePurchases()
      const active = customerInfo.entitlements?.active ?? {}
      if (Object.keys(active).length > 0) {
        // Reload the app so DashboardClient re-fetches the subscription tier.
        // The RevenueCat webhook updates Supabase async — give it 2s then reload.
        setRestoreMsg('Purchases restored. Reloading…')
        setTimeout(() => { window.location.reload() }, 2000)
      } else {
        setRestoreMsg('No active purchases found on this Apple ID.')
      }
    } catch (err: any) {
      // Was `err?.userCancelled` (truthy) while handleSubscribe used `=== true`:
      // one rule, two predicates. Both now go through the single owner.
      if (isUserCancelled(err)) return
      setRestoreMsg('Restore failed. Try again.')
    } finally {
      setRestoring(false)
    }
  }

  // Success state — shown after a successful native StoreKit purchase.
  if (success) {
    return (
      <div style={{
        display: 'flex', flexDirection: 'column', alignItems: 'center',
        justifyContent: 'center', minHeight: '100%',
        background: 'var(--bg)', padding: '40px 24px', textAlign: 'center',
      }}>
        <div style={{
          width: '56px', height: '56px', borderRadius: '50%',
          background: 'var(--moss)', display: 'flex', alignItems: 'center',
          justifyContent: 'center', marginBottom: 'var(--space-5)',
          fontSize: '26px',
        }}>✓</div>
{/* SUBPAGE-TYPE-SCALE-01 — the documented screen-title role, from its owner. */}
        <h1 className="screen-header__title" style={{ margin: 0 }}>You&rsquo;re in.</h1>
        <p style={{
          fontFamily: 'var(--font-ui)', fontSize: '0.9375rem',
          color: 'var(--mute)', margin: '10px 0 0', lineHeight: 1.5,
        }}>
          Welcome to {PRICING.trialDays}-day free access.<br />
          Your plan adapts. Your coaching starts now.
        </p>
        {/* BUTTON-MIGRATION-02 batch 7a. `marginTop` is LAYOUT, not the control's
            box, so it stays: `secondary` owns fill, border, radius, type and colour.
            S2 ("dismiss is never the CTA colour") is now carried by the VARIANT
            rather than by a comment above a hand-rolled fill. */}
        <Button variant="secondary" onClick={onBack} style={{ marginTop: 'var(--space-6)' }}>
          Back to training
        </Button>
      </div>
    )
  }

  // `framing` / `ended` are computed once at the top of the component (the funnel
  // records the same variant the screen renders). Decided by the tested rule
  // rather than by a ternary here.
  const items    = ended ? LOSSES : FEATURES
  // --warn / --moss, not the retired --amber / --teal aliases (ADR-007).
  const accent   = ended ? 'var(--warn)' : 'var(--moss)'
  const headline = ended ? `${BRAND.coachName}'s gone quiet.` : `Keep ${BRAND.coachName} on.`

  // The only line that differs between the two endings. What STOPPED is the
  // same list either way; what ended is not. TRIAL_DAYS rather than a literal
  // "14" so the copy cannot drift from the trial length (CLAUDE.md: brand
  // strings and numerics are parameterised, never typed into a component).
  const sub =
    framing === 'grant-ended' ? "Your charity access has ended. Here's what stopped."
    : framing === 'trial-ended' ? `${TRIAL_DAYS} days done. Here's what stopped.`
    : 'Pick the coach, not the template.'

  return (
    <div style={{
      display: 'flex', flexDirection: 'column',
      minHeight: '100%',
      background: 'var(--bg)',
    }}>
      {/* Back */}
      {/* BACK-ARROW-TITLE-COLLIDE-01 — band only; the h1 is the first thing in the
          scrolling column and scrolls cleanly under the edge. */}
      <PinnedBackHeader onClick={onBack} />

      <div style={{ flex: 1, padding: '28px 20px 32px', display: 'flex', flexDirection: 'column' }}>
        {/* Headline */}
{/* SUBPAGE-TYPE-SCALE-01 — the documented screen-title role, from its owner. */}
        <h1 className="screen-header__title" style={{ margin: 0, lineHeight: 1.15 }}>
          {headline}
        </h1>
        <p style={{
          fontFamily: 'var(--font-ui)',
          fontWeight: 400, fontSize: '0.9375rem',
          color: 'var(--text-muted)', margin: '8px 0 0',
        }}>
          {sub}
        </p>

        {/* COACH-KIT-CAUGHT-01 (Design Board 2026-10-31): what Kit already caught for THIS runner, above what Pro
            includes. Reached only by tapping upgrade, never a dated prompt (SLT). */}
        {receipts && receipts.length > 0 && (
          <div style={{ marginTop: 'var(--space-5)' }}>
            <KitReceipts receipts={receipts} meta={`last ${COACH_RECEIPT_WINDOW_DAYS / 7} weeks`} title={inTrial ? `In your trial, ${BRAND.coachName} caught` : undefined} />
          </div>
        )}

        <div style={{ height: '1px', background: 'var(--border-col)', margin: '24px 0' }} />

        {/* Feature / loss list — left accent, session card visual language */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          {items.map((f) => (
            <div
              key={f.name}
              style={{
                display: 'flex', alignItems: 'flex-start',
                background: 'var(--card-bg)',
                border: '1px solid var(--border-col)',
                borderLeft: `3px solid ${accent}`,
                borderRadius: '10px',
                padding: '13px 16px',
              }}
            >
              <div>
                <div style={{
                  fontFamily: 'var(--font-ui)', fontWeight: 600,
                  fontSize: '0.9375rem', color: 'var(--text-primary)',
                }}>{f.name}</div>
                <div style={{
                  fontFamily: 'var(--font-ui)', fontWeight: 400,
                  fontSize: '0.8125rem', color: 'var(--text-muted)',
                  marginTop: '2px',
                }}>{f.detail}</div>
              </div>
            </div>
          ))}
        </div>

        {/* HR-SYNC-04 — pre-purchase expectation-setter. Zone coaching needs an HR
            stream; state it plainly before the price so wrong-fit buyers self-select
            out (voice-neutral, no shame). Single source: BRAND.hrRecommendation. */}
        <div style={{
          fontFamily: 'var(--font-ui)', fontWeight: 400,
          fontSize: '0.8125rem', color: 'var(--text-muted)',
          lineHeight: 1.5, marginTop: 'var(--space-4)',
        }}>
          {BRAND.hrRecommendation}
        </div>

        <div style={{ height: '1px', background: 'var(--border-col)', margin: '24px 0' }} />

        {/* ── P-09: THE TRIAL TIMELINE ────────────────────────────────────────
            The paywall said nothing about what the trial actually does. Three
            rows, above the prices, because the question "what happens to me
            and when" comes before "how much".

            ⚠️ EVERY ROW IS VERIFIED, NOT WRITTEN. `TIER-TRIAL-CONFIDENCE-01`
            was a live false claim of exactly this kind — the marketing site
            said "Two weeks, full access" while the trial silently did not
            receive `confidence_score`. It was fixed at the prompt on 2026-09-20 and
            at the merge only on 2026-12-15 (ENRICH-TRIAL-CONFIDENCE-DROPPED-01), and the claim
            was re-checked before being written here: 0 of 21 gated features
            are denied to `trial`. Day 11 is not a marketing choice either;
            `trialEmailWindow` sends the nudge three days before expiry.

            ⚠️ NO COUNTDOWN, NO URGENCY, NO STRIKE-THROUGH. The competitor's
            exit price undercuts its own headline by £24, which teaches the
            runner the first two prices were theatre. A timeline states what
            happens. Copy lives in BRAND.PRICING, never here. */}
        <div style={{ marginBottom: 'var(--space-5)' }}>
          {PRICING.trialTimeline.map((row, i) => (
            <div key={row.day} style={{
              display: 'flex', gap: 'var(--space-3)', alignItems: 'baseline',
              marginBottom: i < PRICING.trialTimeline.length - 1 ? '10px' : 0,
            }}>
              <span style={{
                fontFamily: 'var(--font-ui)', fontWeight: 600, fontSize: '0.75rem',
                color: 'var(--moss-strong)', minWidth: '52px', flexShrink: 0,
              }}>{row.label}</span>
              <span style={{
                fontFamily: 'var(--font-ui)', fontWeight: 400, fontSize: '0.8125rem',
                color: 'var(--text-muted)', lineHeight: 1.5,
              }}>{row.detail}</span>
            </div>
          ))}
        </div>

        {/* Pricing — metric pair pattern.
            🔴 ANNUAL LEADS (ACT-PAYWALL-01, Design Board 2026-11-12). It was second, and the
            only thing giving it precedence was the saving badge pinned above it.
            📱 Wroblewski: *"two equal cards in a left-to-right row: the left one is read
            first."* ✋ Silvanto: *"care should be visible in the thing, not applied on top of
            it — put the recommended option first and let the badge confirm the choice rather
            than announce it."* 💰 Fried, advisory on price presentation: no theatre, no
            strike-through, no countdown; ordering the options so the honest one is first is a
            recommendation, not a dark pattern — £1.15 a week against £1.84.
            ⚠️ A REORDER OF TWO ELEMENTS. No copy change, no price change, no new string, and
            the DOM order is what moved, so a screen reader and a thumb agree with the eye. */}
        <div style={{ display: 'flex', gap: 'var(--space-3)' }}>
          <button
            onClick={() => handleSubscribe(true)}
            disabled={loading}
            className="card-primary" style={{ flex: 1, textAlign: 'center', background: 'var(--card-bg)', borderRadius: '10px', padding: '16px 12px', cursor: loading ? 'default' : 'pointer', position: 'relative' }}
          >
            <div style={{
              position: 'absolute', top: '-11px', left: '50%',
              transform: 'translateX(-50%)',
              background: 'var(--teal)',
              borderRadius: '4px', padding: '2px 8px',
              fontFamily: 'var(--font-ui)', fontWeight: 600,
              fontSize: '0.625rem', letterSpacing: '0.08em',
              textTransform: 'uppercase',
              color: 'var(--ink)',
              whiteSpace: 'nowrap',
            }}>{PRICING.annual.savingLabel}</div>
            <div style={{
              fontFamily: 'var(--font-ui)', fontWeight: 700,
              fontSize: '1.5rem', color: 'var(--text-primary)',
            }}>{PRICING.annual.display}</div>
            <div style={{
              fontFamily: 'var(--font-ui)', fontWeight: 400,
              fontSize: '0.75rem', color: 'var(--text-muted)',
              marginTop: '4px',
            }}>per year · {PRICING.annual.perMonthDisplay}</div>
            <div style={{
              fontFamily: 'var(--font-ui)', fontWeight: 400,
              fontSize: '0.6875rem', color: 'var(--text-muted)',
              marginTop: '2px',
            }}>{PRICING.annual.perWeekDisplay}</div>
          </button>

          <button
            onClick={() => handleSubscribe(false)}
            disabled={loading}
            className="card-primary" style={{ flex: 1, textAlign: 'center', background: 'var(--card-bg)', borderRadius: '10px', padding: '16px 12px', cursor: loading ? 'default' : 'pointer' }}
          >
            <div style={{
              fontFamily: 'var(--font-ui)', fontWeight: 700,
              fontSize: '1.5rem', color: 'var(--text-primary)',
            }}>{PRICING.monthly.display}</div>
            <div style={{
              fontFamily: 'var(--font-ui)', fontWeight: 400,
              fontSize: '0.75rem', color: 'var(--text-muted)',
              marginTop: '4px',
            }}>per month</div>
            {/* P-09 — the per-WEEK figure. A subscription to a running app is
                bought against a weekly habit, and neither £7.99 nor £59.99 is
                a number anyone feels. ⚠️ From `BRAND.PRICING`, never computed
                here: a price derived at the render site is a second source of
                truth for a number that has exactly one (ADR-015/INV-CFG-001),
                and `pricing.test.ts` cannot see it in a component. */}
            <div style={{
              fontFamily: 'var(--font-ui)', fontWeight: 400,
              fontSize: '0.6875rem', color: 'var(--text-muted)',
              marginTop: '2px',
            }}>{PRICING.monthly.perWeekDisplay}</div>
          </button>
        </div>

        {/* Legal disclosure — Apple §3.1.2(a) compliant.
            Must cover: per-period prices, trial conversion, Apple-ID charge,
            renewal terms, cancellation path, links to Terms + Privacy.
            Submission-blocking on iOS — copy length is intentional. Brand
            voice is allowed to break here; this is a compliance surface. */}
        <div style={{
          fontFamily: 'var(--font-ui)', fontWeight: 400,
          fontSize: '0.6875rem', color: 'var(--text-muted)',
          margin: '14px 0 0', textAlign: 'center', lineHeight: 1.55,
        }}>
          <p style={{ margin: 0 }}>
            {PRICING.monthly.label} or {PRICING.annual.label} ({PRICING.annual.perMonthDisplay} equivalent).
          </p>
          <p style={{ margin: '8px 0 0' }}>
            Payment is charged to your Apple ID at confirmation of purchase. Subscription auto-renews
            at the end of each period unless turned off at least 24 hours before renewal. Manage or
            cancel any time in your Apple ID account settings.
          </p>
          <div style={{
            marginTop: 'var(--space-3)',
            display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 'var(--space-3)',
          }}>
            <ExternalLink
              href="/terms"
              style={{ color: 'var(--text-muted)', textDecoration: 'underline', textUnderlineOffset: '2px' }}
            >
              Terms of Service
            </ExternalLink>
            <span aria-hidden="true">·</span>
            <ExternalLink
              href="/privacy"
              style={{ color: 'var(--text-muted)', textDecoration: 'underline', textUnderlineOffset: '2px' }}
            >
              Privacy Policy
            </ExternalLink>
          </div>
        </div>

        {/* Error state */}
        {error && (
          <p style={{
            fontFamily: 'var(--font-ui)', fontSize: '0.875rem',
            color: 'var(--warn-strong)', margin: '12px 0 0', textAlign: 'center',
          }}>{error}</p>
        )}

        {/* Primary CTA */}
        {/* 🔴 BUTTON-MIGRATION-02 batch 8b — the screen's primary CTA, hand-rolled
            with eleven properties `Button` already owns. ✋ Silvanto's ruling applies
            verbatim: "the floor is a symptom of OWNERSHIP" — it inherits the 44px
            minimum, the shared disabled state and the focus ring for free.
            ⚠️ AND IT DROPS A RETIRED TOKEN. `--teal` is System B, aliased to moss in
            `globals.css` since ADR-007; the most important tap on the paywall was
            still painted through the compatibility shim. `variant="primary"` is the
            real `--moss`. */}
        <Button
          variant="primary"
          fullWidth
          onClick={() => handleSubscribe(true)}
          disabled={loading}
          style={{ marginTop: 'var(--space-5)' }}
        >
          {loading ? 'Loading…' : 'Start your subscription'}
        </Button>

        {/* Free path — always visible */}
        <Button variant="ghost" size="compact" 
          onClick={onBack} style={{ marginTop: 'var(--space-4)' }}>
          Stay with the free plan →
        </Button>

        {/* GTM-CHARITY-04 — the gate door. This is the moment the comped runner
            who filed their charity's email away actually needs it: Kit has just
            gone quiet and they are being asked to pay. Sits beside Restore
            because it is the same kind of action — "I already have access,
            let me prove it" — not a second purchase option. Web and native
            both, unlike Restore: a code is not an Apple purchase. */}
        {/* CHARITY-CODE-CONTROL-01 — KEPT. The founder named the wizard and Me; he did
            not ask for this one to go, and the board kept it because this is the
            highest-intent surface in the product: the runner is at the paywall, which is
            the moment a code is worth most. Now Apple's sheet, not our text field. */}
        {onRecheckEntitlement && (
          <RedeemCodeLink onAfterSheet={onRecheckEntitlement}
            style={{ marginTop: 'var(--space-2)', alignSelf: 'center' }} />
        )}

        {/* Restore Purchases — iOS only, required by App Store guideline 3.1.1 */}
        {Capacitor.isNativePlatform() && (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
            <Button variant="ghost" size="compact" 
              onClick={handleRestore}
              disabled={restoring} style={{ marginTop: 'var(--space-2)' }}>
              {restoring ? 'Restoring…' : 'Restore Purchases'}
            </Button>
            {restoreMsg && (
              <p style={{
                fontFamily: 'var(--font-ui)', fontSize: '0.8125rem',
                color: restoreMsg.startsWith('Purchases restored')
                  ? 'var(--teal)' : 'var(--amber)',
                margin: '4px 0 0', textAlign: 'center',
              }}>{restoreMsg}</p>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
