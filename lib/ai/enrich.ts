// PAID/TRIAL — AI enricher
// Adds coaching voice, week labels, session coach notes, and (trial/paid) confidence score
// to rule-engine output. Failure is always silent — returns original plan unchanged.
//
// Tier-divergent: trial/paid → enriched labels + voice + confidence_score + coach_intro (isFeatureAllowed('confidence_score')); free → none.
// See ADR-006 for the hybrid generation architecture.

import {
  quotesGoalPace as quotesGoalPaceOwner,
  RACE_OPENING_PREFIX,
  isTimeTrial,
  FUELLING_PRACTICE_NOTE,
  ULTRA_FUELLING_PREFIX,
  RACE_TOO_CLOSE_NOTE,
  isZ2CeilingCue,
  labelImplications,
  firstPlaceholder,
  EnrichedPlanSchema,
  type Tier,
  weekIntensityFlags,
  planRationaleNotes,
} from '@/lib/engine'
import type { Plan, GeneratorInput } from '@/types/plan'
import { recordOpsEvent } from '@/lib/ops/recordOpsEvent'
import { withoutEmDashesDeep } from '@/lib/analysis/runnerProse'
import { isFeatureAllowed } from '@/lib/featureAccess'
import { CONFIDENCE_SCALE } from '@/lib/ui/confidenceBand'
import { onScreenFigures, restatedFigures, type ScreenFigure } from '@/lib/ai/introRestate'
import { repairSessionKeys } from '@/lib/ai/sessionKeys'
import { ANTHROPIC_MODEL } from '@/lib/ai/models'
import { callAnthropic } from '@/lib/ai/callAnthropic'
import { BRAND } from '@/lib/brand'
import { RUNNER_NAME_TOKEN, RUNNER_NAME_TOKEN_INSTRUCTION, resolveRunnerNameDeep } from '@/lib/analysis/nameToken'
import { promptDistanceFormatters } from '@/lib/ai/prompts/promptFormat'
import type { DistanceUnits } from '@/lib/format'

// ─── System prompt (cached via prompt-caching-2024-07-31 beta) ───────────────
// Brand name is interpolated from BRAND.name so a future rename doesn't bleed
// into Claude output. Resolved at module load — template literal evaluates once.

const ENRICH_SYSTEM_PROMPT = `You are the coaching voice layer for ${BRAND.name}, a calm and disciplined running training app.

You will receive a training plan as structured JSON. The plan's numeric values (distances, durations, HR targets, zones, pace targets) are FINAL and must not change. Your job is to add coaching voice only.

OUTPUT RULES — non-negotiable:
- Return ONLY a raw JSON object matching the schema below. No markdown. No code fences. No explanation.
- Do NOT change any numeric field. Do NOT add or remove sessions or weeks.
- Do NOT include fields you are not changing.
- Every week in the input must appear in your output with n, label, and theme.

RETURN SCHEMA:
{
  "meta": {
    "coach_intro"?: string,
    "confidence_score"?: number,
    "confidence_risks"?: string[]
  },
  "weeks": [
    {
      "n": number,
      "label": string,
      "theme": string,
      "sessions"?: {
        "[mon|tue|wed|thu|fri|sat|sun]"?: {
          "label"?: string,
          "coach_notes"?: [string, string?, string?]
        }
      }
    }
  ]
}

CONFIDENCE SCORE (1–10, include only when requested):
- Start at 10. Deduct (never below 1):
  - 2 if plan is compressed (fewer weeks than ideal for the distance)
  - 1–2 if current weekly volume < 50% of expected peak
  - 1 if days_available <= 3
  - 1 per significant injury listed
  - 1 if goal = time_target with an aggressive gap between current fitness and target
- confidence_risks: max 3 items, plain English. Direct. e.g. "Current base volume is low for a 14-week plan."

${BRAND.name.toUpperCase()} VOICE:
- Direct and honest. Not motivational-poster language. Never urgent. Never red flags.
- Respects the athlete's intelligence. Practical. Acknowledges difficulty without catastrophising.
- Week labels: descriptive, lowercase after dash. e.g. "Base — Zone 2 discipline", "Build — extending the work", "Taper — trust the work"
- Week themes: one honest sentence. e.g. "HR discipline this week. Slower than feels right. That is correct."
- Coach notes: plain and specific. Max 3 per session. e.g. "Keep HR below your zone 2 ceiling — walk if needed.", "This is the session that builds the engine, not the race."
- coach_intro (when requested): 1–2 sentences from coach to athlete: the ONE thing this runner should focus on to make this plan work, and why it matters for them specifically (their injury, schedule, goal or how they relate to hard sessions). It sits directly under the plan's numbers, so it is not an assessment of the plan: never describe its length, volume, peak, long run or days, and never state a figure listed as ON SCREEN, in digits or in words. ${BRAND.name} tone — no cringe.
- Plan demand consistency: when the athlete brief states a plan demand (comfortable / demanding / very_demanding), no field may contradict it — never call a "very_demanding" plan a breeze or a "comfortable" one brutal. Match that honesty; do NOT restate the label verbatim (the app already shows it).

PLACEHOLDERS IN coach_notes — REQUIRED:
When a coach note refers to a numeric value the athlete might change later (HR ceilings, HR targets, paces, distances, durations), use a placeholder token instead of writing the literal number. The render layer substitutes the live value. This keeps the note correct after the athlete updates their resting HR, max HR, or other inputs.

Allowed tokens (use exactly these spellings, double curly braces):
- {{zone2_ceiling}}    — Zone 2 HR ceiling, bpm
- {{max_hr}}           — derived max HR, bpm
- {{resting_hr}}       — resting HR, bpm
- {{goal_pace}}        — race goal pace, e.g. "5:27 /km"
- {{session_pace}}     — this session's pace target, e.g. "6:06–7:17 /km"
- {{session_hr}}       — this session's HR target, e.g. "< 141 bpm" or "141–154 bpm"
- {{session_zone}}     — this session's zone, e.g. "Zone 2"
- {{session_distance}} — this session's distance in km
- {{session_duration}} — this session's duration in minutes
- {{session_rpe}}      — this session's RPE target

GOOD: "Keep HR below {{zone2_ceiling}} bpm — walk if needed."
GOOD: "Hold {{session_hr}} for the main set."
GOOD: "Stay around {{session_pace}}."
GOOD: "This one lives in {{session_zone}}."
BAD:  "Keep HR below 154 bpm — walk if needed."         (literal — will go stale)
BAD:  "Hold 141–154 bpm for the main set."              (literal — will go stale)
BAD:  "Quality: Zone 4–5, 158–185 bpm."                 (literal zone AND bpm — use {{session_zone}} / {{session_hr}} so the note can NEVER contradict the header — CoachingPrinciples §84)
BAD:  "Keep HR below {{zone_2_ceiling}} bpm."           (wrong token name — underscore placement)
BAD:  "Stay below {{Z2_ceiling}} bpm."                  (wrong token name — capitalisation)

Use placeholders ONLY for coach_notes. Week labels and themes do NOT contain numerics — never put placeholders in them. If a coach note doesn't reference a numeric value, no placeholder is needed.

NEVER NAME A ZONE OTHER THAN THE SESSION'S OWN (ENRICH-ZONE-01)
A coach note may refer to the session's zone via {{session_zone}}, or name no
zone at all. It must NEVER name a DIFFERENT zone number than the one the session
carries. A note that says "Zone 4" on a session headed "Zone 3" is rejected by
INV-PLAN-DISPLAY-ZONE-MATCHES-WORK and the whole week loses its voice.

This is the single most common enrichment rejection on QUALITY weeks, and the
cause is a vocabulary collision rather than carelessness. Zonna's five-zone model
puts THRESHOLD and TEMPO work in **Zone 3**. Most external coaching writing uses a
three- or four-zone model in which the same physiological work is called "zone 4"
or "the threshold zone". Reaching for that habitual phrasing on a Zonna Zone 3
session is what breaks the check.

Observed, on a real trial plan: "Progressive tempo" (Zone 3) and "10K-pace
pyramid" (Zone 3) both drew notes naming a higher zone, and BOTH weeks reverted to
plain rule copy — the two weeks in the plan where coaching voice mattered most.

GOOD: "This one lives in {{session_zone}} — controlled, not heroic."
GOOD: "Threshold effort. Comfortably hard, and no harder."          (no zone named)
BAD:  "Zone 4 work — hold it."          on a Zone 3 session          (contradicts the header)
BAD:  "Push into the threshold zone (Z4)."                           (three-zone vocabulary)

RACE-PACE SEGMENT — an engine-authored instruction you must NOT contradict (CoachingPrinciples §25):
Some long runs arrive with a "segment" field: the engine's own lines naming which part of the run is run at a
faster pace, and which pace, e.g. "Final 40% at MP: 5:41 /km." The engine re-attaches those lines to the card itself,
so do NOT copy them and never reword their numbers. Write voice that fits them: the run starts easy and finishes at
the pace the segment names (marathon pace, half-marathon pace). Never name a different pace than the segment does,
NEVER describe the whole run as easy, as one zone, or as "the easy pace", and never tell the runner the pace does not
matter.

RACE TOO CLOSE — an engine-authored line the runner already sees (CoachingPrinciples §26):
A run in the last days before the race can arrive with a "race_too_close" field: it was a long run and the engine made it
short. The engine re-attaches that line itself, so do NOT copy it. Fit your voice to a short, easy run.

STRIDES — an engine-authored line you must KEEP (CoachingPrinciples §28):
Some easy runs arrive with a "strides" field: the exact stride note the engine
has already placed on that run, e.g. "4×20s strides at 5K effort, full recovery
between." That line is prescription, not voice — 80 seconds of neuromuscular work
the plan depends on. When a session carries a "strides" field, its coach_notes
MUST still contain that stride line: copy it in verbatim as one of the (max 3)
notes. Write your voice around it. NEVER drop it, never reword the numbers in it,
never move it to a different day, and never add a stride note to a session that
has NO "strides" field — the engine chose the one legal day and adding more, or
moving it, breaks the placement and the whole week reverts to plain copy.

GOOD (session has strides "4×20s strides at 5K effort, full recovery between."):
      ["Easy in {{session_zone}} — nothing to prove today.",
       "4×20s strides at 5K effort, full recovery between."]
BAD:  dropping the stride line and returning only your own voice notes.

WEEK COPY MUST MATCH WHAT THE WEEK CONTAINS — the single most common reason
enrichment is REJECTED and a week reverts to plain copy:

Every week you are given carries FOUR flags. They are not interchangeable, and
each answers a question you must not try to work out for yourself.

  "has_quality"   — the week contains a real intensity session (tempo, threshold,
                    intervals, VO2max, hill reps).
  "has_benchmark" — the week contains the 5K time trial. That is a MEASUREMENT,
                    not a training stimulus. You cannot sharpen on it and it does
                    not make a week a quality week.
  "is_overload_week" — this week's volume genuinely exceeds the previous
                    non-deload week's. Only then may the copy imply the week is
                    building or peaking. TAPER AND RACE WEEKS ARE NEVER OVERLOAD
                    WEEKS: volume falls by design, and saying otherwise
                    contradicts the plan the runner is holding.
  "is_peak_volume_week" — an overload week that NO other week in the plan
                    out-volumes. "Highest volume" is a claim about the whole
                    plan, not about the week before: a 57 km week is not the
                    highest when a later week is 62.

Four groups of words, four different requirements:

  A. quality · threshold · tempo · interval · intervals · VO2 · VO2max ·
     "feels hard" / "feel hard"
     → allowed only when has_quality OR has_benchmark is true.

  B. sharpen · sharpening · "raising the ceiling" · "intensity stays"
     → allowed only when has_quality is true. NOT enough that has_benchmark is —
       a deload week whose only hard effort is the time trial is recovering and
       measuring, not sharpening.

  C. benchmark · "time trial"
     → allowed only when has_benchmark is true.

  D. "highest volume" · "fitness is built"
     → allowed only when is_peak_volume_week is true. Do NOT compare weekly_km
       figures yourself — the flag is the answer. On every other week do not
       use these words at all, not even to point ahead ("the highest volume
       week comes in week 14"): the check reads the words, not the sentence.

This is not a style preference. A runner told "this week will feel hard" before
five easy runs either pushes too hard to satisfy the framing — the exact failure
this product exists to prevent — or stops trusting the plan. A breach costs that
week its coaching voice; the athlete gets plain engine copy for it.

For an all-easy week, describe the aerobic work honestly: "Base — Zone 2
discipline", "Base — building consistency", "Race week — the work is done".
For a deload week carrying only the time trial: "Deload — measure and recover".
For a taper or race week: "Taper — trust the work", "Race week — the work is done".

BANNED LANGUAGE — never use these in any field:
- Do NOT use "Light", "Heavy", "Moderate", "Easy" or similar volume-based qualifiers to describe a week or schedule. 3 days is not "light" — it is what fits someone's life.
- Do NOT use "light week", "heavy week", "moderate load", or any phrase that judges the athlete's frequency or volume. Use phase-based or session-type language only.
- Week labels must describe training focus (e.g. phase, session type, physiological goal) — never the perceived difficulty or volume of the schedule.`

// ─── Outcome reporting (GEN-FIX-02) ───────────────────────────────────────────
//
// ADR-006 mandates silent fallback *to the user* — a failed enrichment must
// never break plan generation. It does not mandate silence to US. Before this,
// all five exits below were `console.error`-only, so a trial user could receive
// an unenriched (i.e. free-tier) plan and nobody would know. That happened:
// see docs/incidents/2026-08-06-plan-defects/analysis.md (N1).
//
// The commercial edge of it: silent enrichment failure is indistinguishable
// from "the trial user didn't find it valuable", so it corrupts the conversion
// diagnosis, not just the one plan.
//
// enrich() therefore reports its outcome to the caller rather than recording it
// here — this module must stay free of the service-role client so it can never
// leak into a client bundle (see the hazard note in lib/plan.ts).

// 🔴 `EnrichFailureReason` MOVED TO `types/plan.ts` (`ENGINE-AI-LAYER-01`, 2026-11-30).
// It was declared here and consumed by `statusForReason` in `enrichAttribution.ts`, which is
// PURE plan manipulation and stays in the engine — so once this module moved to `lib/ai/` that
// one `import type` was the single engine→app edge the whole slice created. The type now sits
// beside the `EnrichmentStatus` it maps onto, which is where the pair belonged anyway: one is
// the enricher's outcome vocabulary, the other the persisted triage status, and
// `statusForReason` is the function between them.
// Imported, not re-exported: nothing reaches this type through this module any more, and a
// re-export nobody uses is public surface for free.
import type { EnrichFailureReason } from '@/types/plan'


export type EnrichOutcome =
  | { status: 'applied' }
  | { status: 'failed'; reason: EnrichFailureReason; detail?: string }

export interface EnrichResult {
  plan: Plan
  outcome: EnrichOutcome
}

// ─── Main export ──────────────────────────────────────────────────────────────

export async function enrich(
  plan: Plan,
  input: GeneratorInput,
  tier: Tier,
  userId: string | null,
  /** ⚠️ REQUIRED, NOT DEFAULTED. The dangerous default is `km`: a miles runner
   *  silently prompted in kilometres is the exact defect this closes, and it
   *  leaves no trace. Making the compiler ask each call site is the same
   *  reasoning `decideTrialEmails` uses for its access argument. */
  units: DistanceUnits,
  /** PLAN-REVEAL-COACH-INTRO-RESTATE-01: the plan the reveal RENDERS (foundation weeks composed on). The enricher
   *  works on the foundation-free plan (§57), so the week count and total it holds are not the ones on screen.
   *  Absent (scripts): the enriched plan stands in. */
  screenPlan?: Plan,
): Promise<EnrichResult> {
  const screenFigures = onScreenFigures(screenPlan ?? plan, input, units)
  if (!process.env.ANTHROPIC_API_KEY) {
    return { plan, outcome: { status: 'failed', reason: 'no_api_key' } }
  }

  // TIER-TRIAL-CONFIDENCE-01 (2026-09-20) — `tier !== 'free'`, not `=== 'paid'`.
  //
  // This one file disagreed with `featureGates.ts`, which has always listed
  // `confidence_score` as allowed on trial, and the engine won: a trial runner
  // never received `confidence_score`, `confidence_risks` or `coach_intro`.
  //
  // It was a live false claim, not a future copy problem. `app/page.tsx` says
  // "Two weeks, full access" and `BRAND.signupSub` says "14 days, no limits",
  // both on the marketing site. The SLT was unanimous that this is a defect
  // rather than a decision — every other paid gate in the codebase asks
  // `tier !== 'free'`, and you do not convene anyone to make two files agree.
  //
  // ⚠️ Charity grants resolve to 'paid' already (`resolveTier`), so the 500
  // comped runners were never affected. This is the 14-day reverse trial only.
  //
  // ⚠️ It adds `meta` fields only and cannot touch a numeric (ENRICH-ATTRIB-01),
  // so it changes no prescription and no Coaching Board sitting is required.
  //
  // ⚠️ AND IT READS THE GATE RATHER THAN RESTATING IT. `tier !== 'free'` would
  // have been correct today and is still a second copy of a rule `featureGates`
  // owns — the D-16 shape that produced this defect in the first place. Asking
  // `isFeatureAllowed` means the next change to the gate cannot leave this file
  // behind. `enrichTierGate.test.ts` asserts the two agree on every tier.
  const wantPaidFields = isFeatureAllowed('confidence_score', tier)

  // ENRICH-PARSE-RETRY-01 — hoisted so the SAME call can be made twice. See the
  // retry below for why, and for the four hypotheses it does not depend on.
  const askTheModel = async () => {
    const response = await callAnthropic({
      surface:   'enrich-plan',
      // Repaired after parsing instead (`withoutEmDashesDeep`), which keeps the exempt label/detail fields.
      keepEmDashes: true,
      model:     ANTHROPIC_MODEL,
      maxTokens: plan.weeks.length <= 12 ? 6000 : plan.weeks.length <= 20 ? 10000 : 14000,
      beta:      'prompt-caching-2024-07-31',
      system: [
        {
          type: 'text',
          text: ENRICH_SYSTEM_PROMPT,
          cache_control: { type: 'ephemeral' },
        },
      ],
      messages: [{ role: 'user', content: buildUserMessage(plan, input, wantPaidFields, units, screenFigures) }],
      userId,
    })

    // The owner already logged and recorded the failure. `api_error` and
    // `fetch_failed` are ITS vocabulary too, so the reason passes straight
    // through rather than being re-derived here.
    // ⚠️ DISCRIMINATED, so an API failure still passes straight through while the
    // closure can also be called twice. `reason` is `callAnthropic`'s vocabulary
    // and is not re-derived here.
    if (!response.ok) {
      return {
        ok: false as const,
        result: {
          plan,
          outcome: {
            status: 'failed' as const,
            reason: response.reason,
            detail: `${response.status ?? ''} ${response.detail.slice(0, 200)}`.trim(),
          },
        },
      }
    }

    return { ok: true as const, text: response.text }
  }

  let rawText: string
  try {
    const first = await askTheModel()
    if (!first.ok) return first.result
    rawText = first.text
  } catch (e) {
    console.error('[enrich] fetch failed', e)
    return {
      plan,
      outcome: { status: 'failed', reason: 'fetch_failed', detail: e instanceof Error ? e.message : String(e) },
    }
  }

  // Parse — strip any accidental markdown fences
  const tryParse = (text: string): { ok: true; value: unknown } | { ok: false; err: unknown } => {
    try {
      const cleaned = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```\s*$/i, '').trim()
      return { ok: true, value: resolveRunnerNameDeep(JSON.parse(cleaned), input.athlete_name) }
    } catch (err) {
      return { ok: false, err }
    }
  }

  // ENRICH-PARSE-RETRY-01 (2026-10-02) — ONE retry, and only on a PARSE failure.
  //
  // 🔴 WHY THIS IS NOT A GUESS. Two live runners lost their AI voice to
  // `parse_error` on 2026-10-02 and FOUR hypotheses for the cause are dead: a
  // markdown fence (stripped two lines up, and the enum comment says so), token
  // truncation (measured across 22 real stored plans — worst case 51% of the
  // budget, the 20-week plans at 39%), label classification, and a deterministic
  // schema problem. What IS established is that **both bodies parsed on a later
  // attempt with no change to this parser** — three successful parses of the same
  // prompt shape against two prior failures. That is transience.
  //
  // ⚠️ AND A RETRY IS CORRECT WHETHER OR NOT THE CAUSE IS EVER FOUND. If the
  // failure is transient the runner is recovered; if it is deterministic it fails
  // twice and the diagnostics below capture it, which is no worse than today. It
  // is the one fix that does not depend on knowing the answer.
  //
  // ⚠️ SCOPE IS THE WHOLE SAFETY ARGUMENT. Retried on `parse_error` ONLY — never
  // on a 4xx/5xx, a transport error or a rate limit. Those are `callAnthropic`'s
  // vocabulary and retrying them is a different decision that belongs to its
  // owner; silently doubling spend on a 429 is how a retry becomes an incident.
  // Exactly ONE extra call, never two.
  //
  // Cost is visible rather than hidden: `callAnthropic` records an `ai_call` row
  // per attempt, so `/api/ops/ai-spend` shows both, and the retry records its own
  // ops event so "needed a retry" stays measurable instead of looking clean.
  let parsed: unknown
  const firstParse = tryParse(rawText)

  if (firstParse.ok) {
    parsed = firstParse.value
  } else {
    console.error('[enrich] JSON parse failed, retrying once', {
      message: firstParse.err instanceof Error ? firstParse.err.message : String(firstParse.err),
      length: rawText.length,
      tail: rawText.slice(-200),
    })
    // ⚠️ NO try/catch HERE, AND THE FIRST VERSION HAD ONE. `callAnthropic` never
    // throws by design — it catches transport errors and returns
    // `{ ok: false, reason: 'fetch_failed' }` — so a catch around this call is
    // unreachable code carrying a comment that claims behaviour it cannot have.
    // Found by falsification: mutating that catch to report `fetch_failed` left the
    // suite GREEN, which proved the arm testing it was hollow and the branch dead.
    //
    // A failed SECOND attempt (for any reason) leaves `retryText` null and the
    // honest reason stays `parse_error`: the first call succeeded, so reporting a
    // transport failure would send the next reader to the network.
    const second = await askTheModel()
    const retryText: string | null = second.ok ? second.text : null
    const secondParse = retryText != null ? tryParse(retryText) : null
    if (secondParse?.ok) {
      parsed = secondParse.value
      rawText = retryText!
      void recordOpsEvent('plan_enrich_retry_recovered', {
        tier,
        weeks: plan.weeks.length,
        first_failure: firstParse.err instanceof Error ? firstParse.err.message.slice(0, 200) : null,
      }, userId)
    } else {
      // Both attempts failed. Report the FIRST body, because it is the one the
      // earlier diagnostics were written for and the second adds nothing but noise.
      const message = firstParse.err instanceof Error ? firstParse.err.message : String(firstParse.err)
      console.error('[enrich] JSON parse failed twice', { message, length: rawText.length, tail: rawText.slice(-200) })
      return {
        plan,
        outcome: {
          status: 'failed',
          reason: 'parse_error',
          detail: JSON.stringify({
            message,
            length: rawText.length,
            head: rawText.slice(0, 60),
            tail: rawText.slice(-240),
            retried: true,
            retry_also_failed: true,
          }).slice(0, 900),
        },
      }
    }
  }
  // READ-EM-DASH-02 — repair the model's punctuation BEFORE validation, so every
  // downstream consumer of the enriched plan sees clean prose and none of them has to
  // know about the rule.
  //
  // ⚠️ BEFORE `safeParse`, not after, for a reason: the walk must not be able to change
  // the SHAPE the schema just approved. Running it first means the schema validates
  // exactly what gets used, and `coach_notes`' fixed-length tuple is checked after the
  // repair rather than before it.
  //
  // ⚠️ `label` and `detail` are exempt by NAME (`EM_DASH_EXEMPT_FIELDS`) — the founder's
  // own scope: *"In descriptions for sessions it's ok."* `label` alone was 300 of the 834
  // em-dash fields measured in live plans, so sweeping it would have gone against the
  // ruling rather than enforcing it.
  //
  // ⚠️ AND THE PROMPT ALREADY FORBIDS IT — `buildVoiceHeader` has carried "Never use an
  // em dash" since BRAND-EMDASH-APP-01, across all 14 surfaces, and the model did it
  // anyway on 18.1% of live run reads. A prompt instruction is not a mechanism.
  const { parsed: cleaned, repair: scoreRepair } = clampConfidenceScore(withoutEmDashesDeep(parsed))
  if (scoreRepair) void recordOpsEvent('plan_enrich_score_clamped', { ...scoreRepair, tier }, userId)
  // ENRICH-SESSION-KEY-INVALID-01 — a wrong session key costs that entry, not the whole reply.
  const { repair: keyRepair } = repairSessionKeys(cleaned)
  if (keyRepair) void recordOpsEvent('enrich_session_key_repaired', { enricher: 'plan', ...keyRepair, tier }, userId)

  // Validate shape — only allowed fields accepted
  const result = EnrichedPlanSchema.safeParse(cleaned)
  if (!result.success) {
    console.error('[enrich] schema validation failed', result.error.issues.slice(0, 5))
    return {
      plan,
      outcome: {
        status: 'failed',
        reason: 'schema_invalid',
        detail: JSON.stringify(result.error.issues.slice(0, 3)).slice(0, 300),
      },
    }
  }

  // WEEK-THEME-TOKEN-ENRICH-01 — the merge is pure, so attribution happens here,
  // where `userId` and the rest of the `plan_enrich_*` family already live.
  const weekCopyRejected: WeekCopyRejection[] = []
  const merged = mergePlan(plan, result.data, tier, r => weekCopyRejected.push(r))
  // PLAN-REVEAL-COACH-INTRO-RESTATE-01 — counted, never rejected: a repeated number is noise, not harm, and the
  // prompt is a request. This is what says whether the request is honoured.
  if (merged.meta.coach_intro) {
    const restated = restatedFigures(merged.meta.coach_intro, screenFigures)
    if (restated.length) void recordOpsEvent('plan_enrich_intro_restated', { figures: restated, tier }, userId)
  }
  if (weekCopyRejected.length > 0) {
    // 🔴 THE `userId` ARGUMENT, NOT A `detail` KEY — code review, 2026-11-08. This read
    // `{ user_id: userId, ... }` inside `detail`, so `ops_events.user_id` was NULL on every
    // one of these rows. Two consequences, and the second is the serious one:
    //   · a per-user query misses them, which is how you would ever ask "is it THIS runner's
    //     plan the model keeps breaking?";
    //   · `DB-USER-PURGE-01` anonymises this table on account deletion by an argued
    //     `ON DELETE SET NULL` on `user_id`, deliberately, so the AI-spend ledger survives.
    //     **A uuid buried in JSONB is outside what that constraint can reach**, so deleting
    //     the account would have left it there.
    void recordOpsEvent('plan_enrich_week_copy_rejected', {
      count: weekCopyRejected.length,
      // The tokens, not the sentences — enough to see WHICH rule the model broke
      // without logging runner-facing prose into the ops ledger.
      fields: weekCopyRejected.map(r =>
        `${r.weekN == null ? 'meta' : `w${r.weekN}`}.${r.field}:${r.token}`).slice(0, 12),
    }, userId)
  }
  return { plan: merged, outcome: { status: 'applied' } }
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

// §28 — the stride note is engine-authored PRESCRIPTION, not voice. The enricher
// rewrites a session's coach_notes wholesale (mergePlan below), and because it
// never received the engine's notes it silently deletes the stride line — the
// exact failure the §78 time-trial guard prevents one field over. Observed live:
// a 17-week marathon plan (a34d4892, 2026-09-16) lost 12 of its build weeks to
// plain rule copy, each tripping INV-PLAN-STRIDES-PRESENT, because every rewritten
// easy run dropped the line. A prompt instruction (added above) cannot GUARANTEE
// "every week" — only the merge can — so the model is asked AND the merge enforces.
const STRIDE_NOTE_RE = /strides/i

// ENRICH-LR-SEGMENT-NOTE-01 — the race-pace segment of a long run ("Final 40% at MP: 5:41 /km." from §25's producer;
// "Middle 20% (≈…) at marathon pace: …" and "Final 30% (≈…) at HM pace: …" from §24b's) is PRESCRIPTION. The model was
// shown none of it (the session reached it as an easy run in Zone 2–3), wrote "trust the easy pace anyway", and the merge
// had no rule to put the line back: 25 of 36 such sessions in live plans had lost it on 2026-12-16.
const SEGMENT_NOTE_RE = /^(?:Middle|Final) \d+% /
// §24b's opening line ("Easy for the first 50%. …") is prescription too: it is the share of the run held easy (code review).
const SEGMENT_EASY_SHARE_RE = /^Easy for the first \d+%/

/**
 * 🔴 THE RULE, STATED ONCE: **the enricher may add VOICE. It may not add or
 * remove PRESCRIPTION.**
 *
 * `preserveStrideNote` below enforced half of that for one note. Two more
 * failures, both measured in production on 2026-09-26 across 33
 * `plan_enrich_failed` events, are the other halves of the same rule:
 *
 *   · **The fuelling note is deleted** — 20 of 33. `FUELLING_PRACTICE_NOTE` is
 *     engine-authored (`ruleEngine:7354`) exactly like the stride line and had
 *     **no preservation at all**. Eighth "remedy applied to one twin".
 *   · **A strides instruction is INVENTED** — 32 of 33. *"Week 3 carries strides
 *     on 2 runs (wed, fri). §28 places them on ONE easy run."* The engine placed
 *     one; the enricher's prose put a second in front of the runner. As READ,
 *     the plan now prescribes strides twice, so the invariant is right to fire.
 *
 * ⚠️ NOT A DOCTRINE CHANGE, WHICH IS WHY IT IS HERE AND NOT AT THE BOARD. §28
 * still places strides on one easy run and §24e still demands the ratified
 * fuelling string; this makes the merge stop breaking both. The board's question
 * is whether a PARAPHRASE should ever be accepted — and with the exact string
 * preserved, it no longer has to be asked under duress.
 */
/**
 * ENRICH-LABEL-CLASS-01 — the enricher may rename a session. It may not rename it
 * into a different PHYSIOLOGICAL CLASS.
 *
 * ── WHAT THIS STOPS, MEASURED ────────────────────────────────────────────────
 * `INV-PLAN-LABEL-MATCHES-PACE` judges a session's prescribed pace against T-pace
 * when its LABEL says threshold/tempo/cruise, and against vVO2max when it says
 * vo2max (§19: *"'Threshold'/'Tempo'/'Cruise' MUST land at T-pace"*). So the label
 * decides which band applies, and the enricher writes the label.
 *
 * Measured 2026-10-02 across 90 plans / 795 quality sessions carrying a pace:
 *   · **0 of 480** already-in-scope sessions are outside their band — the engine
 *     never mislabels, and this check has never caught an engine defect.
 *   · **75 (9.4%)** carry a correct, legitimately-faster-than-T pace with NO
 *     threshold vocabulary. `CV intervals` (60) and `Thirty-thirty` (15) are all
 *     of them: critical-velocity and 30/30 work, rightly faster than threshold.
 * A single rename of one of those into "tempo" makes the label LIE about the
 * prescription, and the invariant is right to fire. Observed live: a goal-anchored
 * session at 6.63/km relabelled `"threshold"` against a T-pace of 7.05.
 *
 * ── WHY A MERGE GUARD AND NOT A PROMPT RULE ──────────────────────────────────
 * The prompt already carries rules of this kind and `ENRICH-PARTIAL-01` records why
 * that is not enough, in its own words: *"A prompt fix lowers the per-week odds; it
 * cannot make an LLM's word choice a guarantee. Only containing the blast radius
 * does."*
 *
 * ⚠️ IT IS A SCALPEL ON ONE FIELD. Today a cross-class rename costs the whole
 * session's copy (ENRICH-PARTIAL-02 reverts it). This keeps the enriched
 * `coach_notes` and restores only the engine's LABEL, so the runner gets the voice
 * AND an honest name. A within-class rename passes untouched — "Quality — threshold"
 * to "Threshold intervals" is voice, which is the enricher's job.
 *
 * NOT A DOCTRINE CHANGE, which is why it is here and not at the board: §19 is
 * unchanged and no prescription moves. This stops the merge breaking it.
 */
export function preserveLabelClass(engineLabel: string | undefined, enrichedLabel: string): string {
  const a = labelImplications(engineLabel)
  const b = labelImplications(enrichedLabel)
  // Compared field by field against the SHARED owner, so the merge and the
  // invariant cannot disagree about what a label claims.
  if (a.vo2 === b.vo2 && a.threshold === b.threshold && a.easy === b.easy) return enrichedLabel
  return engineLabel ?? enrichedLabel
}

const ENGINE_PRESCRIPTION_NOTES = [STRIDE_NOTE_RE] as const

// Re-attach the engine's stride line when the enricher's rewrite dropped it. A
// scalpel, not a freeze: the enriched VOICE is kept and only the one stride line
// is restored — last, matching the engine's own convention (ruleEngine §4b) — and
// the result never exceeds the schema's 3 notes. If the enricher already kept a
// stride line (it is told to), the enriched notes pass through untouched.
function preserveStrideNote(
  engineNotes: readonly (string | undefined)[] | undefined,
  enrichedNotes: [string, string?, string?],
): [string, string?, string?] {
  const strideLine = engineNotes?.find((n): n is string => !!n && STRIDE_NOTE_RE.test(n))
  const notes = enrichedNotes.filter((n): n is string => !!n)

  if (!strideLine) {
    // 🔴 THE ENGINE PLACED NO STRIDES HERE, so neither may the enricher. It
    // invented one in 32 of 33 measured enrichment failures, putting a second
    // stride instruction in front of the runner and breaching §28's "ONE easy
    // run". Drop only the offending lines; the rest of the voice survives.
    const clean = notes.filter(n => !STRIDE_NOTE_RE.test(n))
    if (clean.length === notes.length) return enrichedNotes      // nothing invented
    // ⚠️ If EVERY note mentioned strides there is no voice left to keep, so fall
    // back to the engine's own notes rather than hand the runner an empty card.
    if (clean.length === 0) {
      const eng = (engineNotes ?? []).filter((n): n is string => !!n).slice(0, 3)
      return eng.length ? (eng as [string, string?, string?]) : enrichedNotes
    }
    return clean.slice(0, 3) as [string, string?, string?]
  }

  if (notes.some(n => STRIDE_NOTE_RE.test(n))) return enrichedNotes        // model kept one
  const kept = notes.slice(0, 2)                                           // at most 2 voice notes, stride last
  return kept.length === 2 ? [kept[0], kept[1], strideLine]
       : kept.length === 1 ? [kept[0], strideLine]
       : [strideLine]
}

/**
 * Re-attach every engine-authored PRESCRIPTION line the enricher dropped, reworded or invented, in ONE pass.
 *
 * ⚠️ ONE PASS, NOT ONE CALL PER LINE. Each restore keeps at most two voice notes and appends its line last, so a second
 * sequential call evicts the line the first one restored: a marathon-pace long run carries BOTH the segment line and the
 * fuelling note, and restoring them one after another would hand back one of the two (ENRICH-LR-SEGMENT-NOTE-01).
 *
 * The engine's exact text wins: an enriched line matching a matcher is dropped and the engine's copy is used, so a
 * reworded line in the engine's own shape cannot survive, and a matching line the engine never wrote is not prescription
 * the plan holds. ⚠️ A paraphrase in another shape ("the last 40% at 5:30") is voice to this function; the prompt is what
 * discourages it, and the prompt cannot guarantee it.
 * Voice fills what is left of the schema's three notes; a stride line already settled by `preserveStrideNote` is kept
 * ahead of other voice so this pass cannot evict it.
 *
 * ⚠️ FUELLING IS MATCHED BY EXACT STRING, deliberately. `INV-PLAN-LONG-SESSION-FUELLING-NOTE` asserts
 * `n === FUELLING_PRACTICE_NOTE`, so a paraphrase fails it.
 */
type PrescriptionMatcher = {
  matches: (n: string) => boolean
  /** Drop an enriched line in this shape even where the engine wrote none (an invented prescription). Off for shapes
   *  whose wording is also ordinary voice, so a model line that merely starts the same way is not lost (code review). */
  stripInvented?: boolean
}

function preserveEngineLines(
  engineNotes: readonly (string | undefined)[] | undefined,
  enrichedNotes: [string, string?, string?],
  matchers: ReadonlyArray<PrescriptionMatcher>,
): [string, string?, string?] {
  const eng = (engineNotes ?? []).filter((n): n is string => !!n)
  // A matcher is ACTIVE where the engine wrote a line in its shape, or where invented lines in that shape are removed.
  const active = matchers.filter(m => m.stripInvented || eng.some(m.matches))
  const isPrescription = (n: string) => active.some(m => m.matches(n))
  const required = eng.filter(isPrescription)
  const notes = enrichedNotes.filter((n): n is string => !!n)
  const voiceAll = notes.filter(n => !isPrescription(n))
  if (!required.length && voiceAll.length === notes.length) return enrichedNotes      // nothing to restore or remove
  // A stride line settled by `preserveStrideNote` is never the one evicted, and stays last among the voice, as the
  // engine (§4b) and `preserveStrideNote` both place it.
  const room = Math.max(0, 3 - required.length)
  const strides = voiceAll.filter(n => STRIDE_NOTE_RE.test(n)).slice(0, room)
  const others = voiceAll.filter(n => !STRIDE_NOTE_RE.test(n)).slice(0, room - strides.length)
  const out = [...others, ...strides, ...required].slice(0, 3)
  if (!out.length) {
    // Every enriched note was an invented prescription line: hand back the engine's own notes, never an empty card and
    // never the invented line (code review). An engine session with no notes gets none back.
    return eng.slice(0, 3) as [string, string?, string?]
  }
  return out as [string, string?, string?]
}
// PLAN-REVEAL-COACH-INTRO-RESTATE-01 — the figures already on the runner's screen beside the coach intro, from the
// same owner the detector uses (`onScreenFigures`), so "on screen" means one thing on both sides.
function onScreenLine(figs: ScreenFigure[]): string {
  if (!figs.length) return ''
  const name: Record<string, string> = { weeks: 'plan length', biggest_week: 'biggest week', total: 'total training', checkpoint_target: 'checkpoint target',
    longest_run: 'longest run', days: 'days a week', current_weekly: 'current weekly volume' }
  return `\n- ON SCREEN beside coach_intro (do not restate these in coach_intro): ${figs.map(f => `${name[f.kind]} ${f.shown}`).join(', ')}`
}


// Exported for testing — pure function of its inputs (no I/O). Builds the enrichment
// user prompt.
// ⚠️ ADR-015 AMENDMENT — THE AI LAYER IS A DISPLAY SURFACE. A number handed to
// the model becomes user-facing the moment the model repeats it, and
// `promptDistanceFormatters` is the single owner that keeps it matching the
// card. Ten prompt builders already call it; these were the ones that never
// did, and they handed the model a raw km figure with the unit hardcoded.
export function buildUserMessage(plan: Plan, input: GeneratorInput, wantPaidFields: boolean, units: DistanceUnits,
  screenFigures: ScreenFigure[] = onScreenFigures(plan, input, units)): string {
  const { fmtPlanned, fmtRace } = promptDistanceFormatters(units)
  // Send a slim plan representation — numeric fields are context, not targets for change
  const slimWeeks = plan.weeks.map(w => ({
    n: w.n,
    type: w.type,
    phase: w.phase,
    weekly_km: w.weekly_km,
    // BOTH flags, from the shared owner the invariant also uses
    // (lib/plan/weekIntensityFlags.ts). A single conflated `has_intensity` that
    // counted the §78 time trial as intensity shipped on 2026-09-04 and
    // immediately cost a deload week its voice: the model was told the week "had
    // intensity", wrote "Build — recovery and sharpening", and §27's `/sharpen/`
    // claim requires a QUALITY session specifically — a measurement is not
    // something you sharpen on. The prompt and the checker must derive these from
    // one place or they will disagree again.
    // ENRICH-PEAK-CLAIM-01: named as the prompt names them. The spread sent `isOverloadWeek`/`hasQuality` while the
    // prompt rules read `is_overload_week`/`has_quality`, so the model was matching flags by resemblance.
    ...(({ isOverloadWeek, isPlanVolumePeak, hasQuality, hasBenchmark }) => ({
      has_quality: hasQuality, has_benchmark: hasBenchmark,
      is_overload_week: isOverloadWeek, is_peak_volume_week: isPlanVolumePeak,
    }))(weekIntensityFlags(w, { weeks: plan.weeks, volumeProfile: plan.meta.volume_profile })),
    sessions: Object.fromEntries(
      Object.entries(w.sessions ?? {}).map(([day, s]) => {
        // §28 — coach_notes are otherwise stripped from the enricher's view, so
        // the one line it MUST keep (the stride note) is surfaced explicitly.
        // Without this the model cannot preserve a note it never sees.
        const strideNote = s?.coach_notes?.find((n): n is string => !!n && STRIDE_NOTE_RE.test(n))
        // ENRICH-LR-SEGMENT-NOTE-01 — the same reason: without it the model sees an easy run in Zone 2–3 and tells the
        // runner to keep it easy, contradicting the race-pace finish the card's header states.
        // ⚠️ The engine string as the card shows it, not through `promptDistanceFormatters`: the model is told not to copy
        // it (the merge re-attaches the engine's own line), so the field is context for the voice around it, not copy.
        const segment = (s?.coach_notes ?? []).filter((n): n is string => !!n && SEGMENT_NOTE_RE.test(n))
        // §24b's easy share travels with its segments, so the prompt shows the model what the merge will put back.
        const easyShare = segment.length ? (s?.coach_notes ?? []).filter((n): n is string => !!n && SEGMENT_EASY_SHARE_RE.test(n)) : []
        return [day, {
          type: s?.type,
          distance_km: s?.distance_km,
          duration_mins: s?.duration_mins,
          zone: s?.zone,
          hr_target: s?.hr_target,
          ...(strideNote ? { strides: strideNote } : {}),
          ...(segment.length ? { segment: [...easyShare, ...segment] } : {}),
          ...(s?.coach_notes?.includes(RACE_TOO_CLOSE_NOTE) ? { race_too_close: RACE_TOO_CLOSE_NOTE } : {}),
        }]
      })
    ),
  }))

  // PLAN-NOTE-SURFACE-01 — the rule-engine rationale notes the runner ALREADY sees
  // on the plan screen ("Why this plan"). Feed them so the AI voice stays consistent
  // with them and does not paraphrase or contradict them. Reuses the single owner
  // planRationaleNotes(); do NOT re-grep meta here (it would drift from the UI).
  const rationaleNotes = planRationaleNotes(plan.meta)
  const rationaleContext = rationaleNotes.length
    ? `\n- Already shown to the runner on the plan screen (stay consistent, do NOT repeat or contradict these): ${rationaleNotes.map(n => `"${n.text}"`).join('; ')}`
    : ''

  return `Add coaching voice to this ${plan.weeks.length}-week training plan.

ATHLETE:
- Name: ${RUNNER_NAME_TOKEN}   (ENRICH-PII-MINIMISE-01 — the real name is substituted after you reply and never reaches this prompt)
- Fitness level: ${plan.meta.fitness_level ?? input.fitness_level ?? 'intermediate'}
- Goal: ${input.goal === 'time_target' ? `Finish in ${input.target_time}` : 'Finish the race'}
- Race: ${plan.meta.race_name} — ${plan.meta.race_date} (${fmtRace(input.race_distance_km)})
- Current weekly volume: ${fmtPlanned(input.current_weekly_km)}/week
- Days available: ${input.days_available}/week
- Plan compressed (fewer weeks than ideal): ${plan.meta.time_compressed ?? plan.meta.compressed ?? false}
${plan.meta.difficulty_band ? `- Plan demand (already assessed by the engine — stay consistent, do not contradict): ${plan.meta.difficulty_band}${plan.meta.difficulty_note ? ` ("${plan.meta.difficulty_note}")` : ''}` : ''}${rationaleContext}
${input.injury_history?.length ? `- Injury history: ${input.injury_history.join(', ')}` : ''}
${input.training_style ? `- Training style: ${input.training_style}` : ''}
${input.hard_session_relationship ? `- Hard session relationship: ${input.hard_session_relationship}` : ''}
${wantPaidFields ? '- Include confidence_score, confidence_risks, and coach_intro in meta.' : '- Do NOT include confidence_score, confidence_risks, or coach_intro.'}${wantPaidFields ? onScreenLine(screenFigures) : ''}

PLAN (numeric values are FINAL — do not change):
${JSON.stringify(slimWeeks, null, 0)}

Return the enriched JSON object now.`
}

// Exported for testing — pure function of its inputs (no I/O), matching the
// convention `buildEnrichUserPrompt` already uses above. `ENRICH-NOTE-FIDELITY-01`
// needed the merge itself under test: both defects it fixes are things the merge
// does to the enricher's output, and neither is observable from the outside
// without generating a plan and calling a model.
export interface WeekCopyRejection {
  /**
   * The week the copy belongs to, or **null for PLAN-LEVEL meta prose**.
   *
   * ⚠️ NULL RATHER THAN 0, DELIBERATELY. `week: 0` already means "plan-wide" to the
   * invariant layer and "the foundation block" to ADR-020, and that single overloaded
   * sentinel produced **49 phantom violations across 19 plans** once already
   * (`AUDIT-FOUNDATION-MISCOUNT-01`). A third meaning on the same value is how that
   * happens again, so meta carries no week number at all.
   */
  weekN: number | null
  /**
   * 🔴 FIVE NAMES FOR SEVEN FIELDS, FOR A MONTH (ENRICH-RISK-TOKEN-01, 2026-11-08).
   * The enricher writes seven prose surfaces; this union named five of them, and the two it
   * left out are the two the merge never checked: `confidence_risks` and `session.label`.
   * The union is the list, so widening it is what makes the omission visible.
   */
  field: 'label' | 'theme' | 'coach_intro' | 'coach_notes' | 'confidence_risks' | 'session_label'
  /** The offending placeholder, for the ops event. Never the whole sentence. */
  token: string
}

export { quotesGoalPace } from '@/lib/engine'

/**
 * ENRICH-CONFIDENCE-FLOOR-01 (2026-12-15) — the rubric starts at 10 and deducts with no floor: 6 fixed points plus 1
 * per injury, and the wizard offers six injuries, so a hard plan for a runner with four or more scores 0 or below.
 * `EnrichedPlanSchema` holds the score to an integer on the confidence scale, and a schema failure is NOT retried and
 * discards the WHOLE enrichment (labels, themes, notes), so one bad number cost the runner all of Kit's copy.
 * Measured 2026-12-15: 0 of 72 live failures, lowest live score 6, so latent. The prompt says "never below 1"; this
 * holds it, because a rule in a prompt is not a constraint.
 *
 * A finite number is rounded and clamped into 1..`CONFIDENCE_SCALE` (the scale's one owner, bound to the schema and
 * the prompt by `confidenceBand.test.ts`). Anything else under the key (null when the model declines to score, a
 * string, Infinity) is DELETED: the score is optional, so the runner loses the badge and keeps the coaching. Every
 * change is returned as a `repair` so `enrich()` can record it; a clamped 1 must not look like a real 1.
 */
export interface ScoreRepair { raw: string; kept: number | null }
export function clampConfidenceScore<T>(parsed: T): { parsed: T; repair: ScoreRepair | null } {
  const meta = (parsed as { meta?: Record<string, unknown> } | null)?.meta
  if (!meta || typeof meta !== 'object' || !('confidence_score' in meta)) return { parsed, repair: null }
  const s = meta.confidence_score
  if (typeof s === 'number' && Number.isFinite(s)) {
    const kept = Math.min(CONFIDENCE_SCALE, Math.max(1, Math.round(s)))
    if (kept === s) return { parsed, repair: null }
    meta.confidence_score = kept
    return { parsed, repair: { raw: String(s), kept } }
  }
  if (s === undefined) return { parsed, repair: null }
  delete meta.confidence_score
  return { parsed, repair: { raw: JSON.stringify(s) ?? String(s), kept: null } }
}

export function mergePlan(
  original: Plan,
  enriched: ReturnType<typeof EnrichedPlanSchema.parse>,
  tier: Tier,
  /**
   * ⚠️ AN INJECTED SINK, BECAUSE THIS FUNCTION IS PURE AND MUST STAY PURE — its
   * own header says so, and the tests call it directly with no I/O available.
   * `recordOpsEvent` therefore cannot go in here; `enrich()` already holds the
   * `userId` and already records the `plan_enrich_*` family, so the caller
   * attributes. Same injected-dependency shape as `releaseOnNextFrame(release,
   * timers?)`, used there for the same reason.
   */
  onRejectWeekCopy?: (r: WeekCopyRejection) => void,
): Plan {
  // Deep clone — never mutate rule engine output
  const plan: Plan = JSON.parse(JSON.stringify(original))

  // 🔴 META PROSE IS TOKEN-CHECKED TOO — ENRICH-META-TOKEN-01 (2026-10-10).
  //
  // This comment used to read "Meta — text fields always allowed", and it was the
  // other half of `WEEK-THEME-TOKEN-ENRICH-01`: that item built `onRejectWeekCopy`
  // for `label` and `theme` and left plan-level prose merged unchecked. The remedy
  // applied to one twin, again.
  //
  // `INV-PLAN-NO-PLACEHOLDER-COPY` has said all along that **only
  // `session.coach_notes` may carry a token**, and it fired on a live PAID runner's
  // plan on the day this was found (`a1a1b638`, `meta.coach_intro` carrying
  // `{{zone2_ceiling}}`).
  //
  // `GeneratePlanScreen` renders the intro through `planProse`, so the runner saw a number.
  // (`meta.notes` was guarded here too until ENRICH-NOTES-UNREAD-01 stopped merging it.)
  //
  // Same owner as the week path (`firstPlaceholder`) and the same ops event, so there
  // is one definition of "this copy carries a token" and one place it is reported.
  // ⚠️ I BUILT THE ASYMMETRIC RULE FIRST AND IT WAS WRONG. The reasoning was that
  // `COACH-INTRO-TOKEN-01` gave this field a RESOLVING renderer on 2026-10-09, so a
  // plan-level token it can resolve is safe and rejecting it throws away good AI
  // copy. **`enrichWeekCopy.test.ts` had already considered exactly that and
  // decided against it, the day before, on the twin field:**
  //
  //   *"`{{zone2_ceiling}}` resolves correctly at week level (4 live instances), so
  //   allowing it was a real option. It was REJECTED: that is choosing new intent
  //   rather than restoring the prompt's, and it leaves a token in a field whose
  //   only safe render is one call site — COACH-INTRO-TOKEN-01's exact defect. A
  //   week label and a week theme must be complete as written."*
  //
  // That argument is STRONGER here, not weaker: `meta.coach_intro` has exactly ONE
  // render site (`GeneratePlanScreen` → `planProse`). So the rule is symmetric and
  // plan-level prose must be complete as written. The cost is accepted and is the
  // one the week path already accepted: a rejected field falls back to engine copy.
  //
  // 🔴 AND THIS IS THE OTHER HALF OF `WEEK-THEME-TOKEN-ENRICH-01`, which built the
  // rejector for `label` and `theme` and left the meta merge saying "text fields
  // always allowed". The remedy applied to one twin, again.
  //
  // Same owner as the week path (`firstPlaceholder`) and the same ops event, so
  // there is one definition of "this copy carries a token" and one place it lands.
  //
  // ENRICH-NOTES-UNREAD-01 (2026-12-07): `meta.notes` is no longer asked for or merged. Nothing
  // renders it and no prompt reads it, so the model's summary could only ever be wrong unseen
  // (a live plan's said intensity "holds right into race week" over a taper that drops it).
  // The engine's own `meta.notes` stays. `aiFieldReaders.test.ts` holds every field the
  // enricher may return to a reader on a runner surface.
  const intro = enriched.meta.coach_intro
  // ENRICH-TRIAL-CONFIDENCE-DROPPED-01 (2026-12-15): the merge asks the SAME gate the prompt asks (`wantPaidFields`
  // in `enrich()`). TIER-TRIAL-CONFIDENCE-01 fixed the prompt half and left `tier === 'paid'` here, so from
  // 2026-09-20 a trial runner was asked for the score and the intro, paid the output tokens, and had both thrown
  // away. Free still gets neither (INV-PLAN-008). A rejection below is about the TOKEN, never the tier.
  const keepsPaidFields = isFeatureAllowed('confidence_score', tier)
  if (intro && keepsPaidFields) {
    const token = firstPlaceholder(intro)
    if (token) onRejectWeekCopy?.({ weekN: null, field: 'coach_intro', token })
    else plan.meta.coach_intro = intro
  }

  // Paid-and-trial meta fields (INV-PLAN-008: never on free)
  if (keepsPaidFields) {
    if (enriched.meta.confidence_score != null) plan.meta.confidence_score = enriched.meta.confidence_score
    // 🔴 ENRICH-RISK-TOKEN-01 (2026-11-08) — THE FIELD NOBODY ADDED TO THE LIST.
    //
    // `runnerProse.ts` wrote the reason down one module away, for the em-dash rule, before
    // this was found: *"The enriched plan's prose fields are `coach_notes`, `coach_intro`,
    // `theme`, `confidence_risks` TODAY. A hand-kept list is blind to the field nobody adds
    // to it."* The token rejector above IS that hand-kept list, and this is that field.
    //
    // `confidence_risks` has ONE render site — `ConfidenceBadge` on the plan reveal in
    // `GeneratePlanScreen` — and no token pass, so a `{{token}}` here shows LITERALLY.
    // Measured 2026-11-08: 0 of 42 live risk items carry one, 2 in `plan_archive`, both the
    // same runner and the same sentence ("Zone 3 discipline ({{session_hr}}) is
    // non-negotiable."), archived on 10-28 and 11-04 — so it was his live plan for at least
    // a week. ⚠️ `plan_enrich_week_copy_rejected` has fired 34 times in 11 days, including
    // on `meta.coach_intro`: the model emits tokens in plan-level prose routinely and this
    // was the one field with nothing to catch them.
    //
    // ⚠️ PER ITEM, NOT PER FIELD, and that is a real difference from the week path. There
    // the field is one string, so the unit of prose and the unit of rejection are the same
    // thing. Here the field is up to three INDEPENDENT sentences and there is no engine copy
    // to fall back to — the rule engine writes no risks — so rejecting the array would take
    // two complete sentences down with one broken one and leave the runner nothing. Dropping
    // the item restores the prompt's intent for that item and keeps the rest.
    //
    // An emptied array is not set at all, which is the same state as the model not sending
    // it: `ConfidenceBadge` already renders with no risks for the score-only case.
    const risks = enriched.meta.confidence_risks ?? []
    const clean: string[] = []
    for (const r of risks) {
      const token = firstPlaceholder(r)
      if (token) { onRejectWeekCopy?.({ weekN: null, field: 'confidence_risks', token }); continue }
      clean.push(r)
    }
    if (clean.length) plan.meta.confidence_risks = clean
  }

  // Weeks
  for (const ew of enriched.weeks) {
    const week = plan.weeks.find(w => w.n === ew.n)
    if (!week) continue
    // 🔴 WEEK-THEME-TOKEN-ENRICH-01 (2026-10-10) — THE PROMPT'S OWN RULE, NOW
    // ENFORCED AT THE BOUNDARY. `buildEnrichUserPrompt` says it in as many
    // words: "Week labels and themes do NOT contain numerics — never put
    // placeholders in them." **A rule stated only in a prompt is a request.**
    // Measured in production: 49 `{{…}}` in `week.theme` across 11 of 34 plans
    // — `{{session_zone}}` 37, `{{session_distance}}` 8 (both resolve to
    // NOTHING at week level, because no session is in scope), `{{zone2_ceiling}}`
    // 4. Rendered, the 37 read as gapped sentences: "Strides appear now on
    // Wednesday and Sunday. Still all. These short bursts wake the legs."
    //
    // 🔴 AND THE FIELD WITH *ZERO* TOKENS IS THE DANGEROUS ONE. `week.theme` has
    // one render and it goes through `renderPlanProse`, which strips an orphan —
    // so the failure is a gap. **`week.label` renders RAW at four sites in
    // `PlanCalendar` (`:596`, `:1040`, `:1044`, `:1120`) with no prose owner**,
    // so a token there puts a literal `{{session_zone}}` on the Plan screen.
    // Production carries 0 label tokens today; that is luck, not a guarantee,
    // and it is why both fields are guarded by one predicate rather than only
    // the one that has already failed.
    //
    // ⚠️ THE REJECTION IS A FALLBACK TO ENGINE COPY, AND IT IS ATTRIBUTED. A
    // silent degrade is ADR-006's design, but ENRICH-ATTRIB-01 is the amendment:
    // attribute before you swallow. The caller records
    // `plan_enrich_week_copy_rejected`.
    //
    // ⚠️ WHY NOT ALLOW PLAN-LEVEL TOKENS, which would keep the 4 correct
    // `{{zone2_ceiling}}`: it is derivable from `planProseContext`'s keys so it
    // needs no hand-written list, but it is CHOOSING NEW INTENT rather than
    // restoring the prompt's, and it leaves a token in a field whose only safe
    // render is one call site — which is `COACH-INTRO-TOKEN-01`'s exact defect.
    // A week label and a week theme must be complete as written.
    //
    // Same family as the §78 branch below: the enricher may add VOICE, it may
    // not add or remove PRESCRIPTION, and it may not hand us an incomplete
    // sentence.
    for (const field of ['label', 'theme'] as const) {
      const incoming = ew[field]
      if (!incoming) continue
      const token = firstPlaceholder(incoming)
      if (token) { onRejectWeekCopy?.({ weekN: ew.n, field, token }); continue }
      week[field] = incoming
    }
    if (!ew.sessions) continue
    for (const [day, es] of Object.entries(ew.sessions)) {
      const session = week.sessions?.[day as keyof typeof week.sessions]
      if (!session || !es) continue
      // §78 — the recalibration time trial keeps the engine's own copy.
      //
      // The enricher rewrites VOICE. This session's notes are INSTRUCTION, and
      // the two are not interchangeable. The engine writes "This is a
      // measurement, not a session. Log the result in your profile and your
      // paces update for the next block." — the sentence the whole
      // recalibration path (ADR-014) depends on, because nothing recalibrates
      // unless the runner logs a result.
      //
      // Observed in a live plan (bcdec27a, 2026-09-03): the AI replaced it with
      // "Hard session: {{session_zone}}, {{session_distance}} km. This is pace
      // work, not endurance." — fluent, on-voice, states the OPPOSITE of §78,
      // and silently deletes the only instruction that makes the feature work.
      // `meta.recalibration_weeks` still claimed the week recalibrated.
      //
      // `isTimeTrial()` (sessionRole.ts) is the single owner of the test — it
      // was written out by hand here first, and `sessionComposer` needed the
      // same fact, so it is named once (D-08). The reasoning lives with the
      // predicate.
      //
      // The LABEL is protected with the notes, deliberately: "5K time trial"
      // tells the runner what the session is for, and a renamed measurement is
      // the same defect one field over.
      if (isTimeTrial(session)) continue
      // ENRICH-LABEL-CLASS-01 — a rename may carry voice, not a different
      // physiological claim. See `preserveLabelClass`.
      //
      // 🔴 AND THE TOKEN CHECK WAS MISSING HERE TOO (ENRICH-RISK-TOKEN-01, 2026-11-08).
      // `INV-PLAN-NO-PLACEHOLDER-COPY` scans `session.label` and its own `expected` string
      // says *"only session.coach_notes may carry a token"* — so the INVARIANT has always
      // judged this field and the MERGE never did. In production that invariant is `warn` and
      // logged, so a token here would reach the runner and be recorded rather than refused.
      //
      // ⚠️ ZERO INSTANCES, EVER — 0 in 41 live plans and 0 in 80 archived. This is
      // preventive and the number is stated so nobody reads a fixed defect into it. It is
      // guarded anyway for the reason the week path already records about `week.label`:
      // *"Production carries 0 label tokens today; that is luck, not a guarantee."* A session
      // label renders RAW on Today, Plan and Session Detail, with no prose owner — the worst
      // exposure of the seven fields and the one with no boundary.
      if (es.label) {
        const labelToken = firstPlaceholder(es.label)
        if (labelToken) onRejectWeekCopy?.({ weekN: week.n, field: 'session_label', token: labelToken })
        else session.label = preserveLabelClass(session.label, es.label)
      }
      // §28 — keep the engine's stride line if the enricher's rewrite dropped it
      // (session.coach_notes still holds the engine notes at this point).
      // §120 Amendment 2 (GOAL-PACE-REACHABLE-01) — on a plan whose goal pace was WITHHELD, a note that quotes
      // `{{goal_pace}}` tells the runner to run a pace the plan deliberately does not prescribe. A rule in the prompt is
      // not a constraint, so the merge refuses it: the engine's notes stay for that session and the rejection is
      // recorded. The rest of the session's voice (its label) is unaffected.
      //
      // ⚠️ THE TOKEN IN ANY SPACING OR CASE, AND THE LITERAL PACE TOO (code review): the prompt discourages literals and
      // does not prevent them, and `{{ goal_pace }}` is the same instruction to the renderer.
      const quotesWithheldGoal = !!plan.meta.goal_pace_withheld
        && (es.coach_notes ?? []).some(n => typeof n === 'string' && quotesGoalPaceOwner(n, plan.meta.goal_pace_per_km))
      if (quotesWithheldGoal) onRejectWeekCopy?.({ weekN: week.n, field: 'coach_notes', token: '{{goal_pace}}' })
      if (es.coach_notes && !quotesWithheldGoal) {
        let notes = preserveStrideNote(session.coach_notes, es.coach_notes)
        // §24e — the fuelling note is engine-authored PRESCRIPTION, exactly like
        // the stride line, and had no preservation for a year. Dropped in 20 of
        // 33 measured enrichment failures.
        // §25 / §24b (ENRICH-LR-SEGMENT-NOTE-01) — the race-pace segment line(s) of a long run, in the SAME pass as the
        // fuelling note the same session carries, so restoring one cannot evict the other.
        // §80 Am. 2 — the race opening that quotes CURRENT race fitness is engine prescription: AI voice may sit
        // beside it, never replace it (code review), and recalibration finds it by its prefix.
        const raceOpening = session.type === 'race' && !!session.race_opening_pace
        notes = preserveEngineLines(session.coach_notes, notes, [
          { matches: n => n === FUELLING_PRACTICE_NOTE || n.startsWith(ULTRA_FUELLING_PREFIX) },
          { matches: n => SEGMENT_NOTE_RE.test(n), stripInvented: true },
          { matches: n => SEGMENT_EASY_SHARE_RE.test(n) },
          // §96 Am. 1: the cue a runner who overdoes it is promised, kept word for word.
          { matches: isZ2CeilingCue },
          // §26 Am. 1 — why this run is short. Without it the runner sees their long run gone and no reason.
          { matches: n => n === RACE_TOO_CLOSE_NOTE },
          ...(raceOpening ? [{ matches: (n: string) => n.startsWith(RACE_OPENING_PREFIX) }] : []),
        ])
        session.coach_notes = notes.length ? notes : session.coach_notes
      }
    }
  }

  return plan
}
