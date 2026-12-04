// The copy-claim reader: does a week's label/theme PROMISE intensity? A natural-language parser of the
// plan's own copy, extracted from `lib/plan/invariants.ts` (HELD-RULE-DERIVE-02, 2026-12-04) so the
// independent verifier can read the same claims without importing `validatePlan`. Three readers, one
// owner: the old checker, ruleEngine's §90 yield, and `lib/engine/verifier` (allowed by name).
// ⚠️ It reads COPY, never a plan decision — the same class as `quotesGoalPace`.

/**
 * The copy patterns that CLAIM a week contains intensity.
 *
 * SINGLE OWNER (D-08), exported because `ruleEngine`'s §90 Amendment 1 yield has
 * to rewrite a week's copy when it converts that week's last quality session to
 * easy — and it had its OWN regex, which drifted. The producer matched
 * `quality|threshold|tempo|interval|vo2|sharpen|intensity stays` and missed
 * `feels? hard`, so a peak week whose theme reads "This is where the fitness is
 * built. It will feel hard." kept promising a hard session it no longer had:
 * 84 plans on the 15,973-plan sweep, all invisible until the yield's reach was
 * widened (COMPLIANCE-FIX-3, 2026-09-16).
 *
 * Producer and checker now read the same patterns, so they cannot diverge again.
 * `benchmark|time trial` is deliberately NOT here: it is satisfied by
 * `hasBenchmark`, which the quality yield does not touch.
 */
export const COPY_CLAIMS_INTENSITY_NAMED = /quality|threshold|tempo|interval|vo2/
export const COPY_CLAIMS_INTENSITY_IMPLIED = /sharpen|raising the ceiling|intensity stays/
export const COPY_CLAIMS_HARD = /feels? hard/

/**
 * 🔴 A CLAIM IS NOT A MENTION, AND THIS COULD NOT TELL THEM APART.
 *
 * The patterns above are bare keyword tests, so *"No quality work this week."*
 * matched `quality` and was read as a PROMISE of quality. On a deload week with no
 * quality the check then fired, `error` severity — and because this runs
 * post-enrich, **the whole enriched plan was discarded and the runner silently got
 * the rule-engine copy instead** (ADR-006 makes that fallback silent by design).
 *
 * ⚠️ MEASURED ON LIVE TRAFFIC, 2026-10-02: 3 of the day's 9 enrichments, across 2
 * runners from the Make-A-Wish cohort, were thrown away for this. The model's copy
 * was CORRECT and more honest than the check that rejected it:
 *   · "Pull back to 21 km. No quality work this week. The Sunday run drops to 8.5 km."
 *   · "Drop to 22 km. No quality work. Both the long run and Wednesday ease back."
 *   · "33 km week. No quality work. Just four easy days and a slightly shorter long run."
 * 26 violations of this code in the stored window, so it is the second-largest cause
 * of lost AI voice in the product.
 *
 * A negated clause is stripped before the claim test. Scoped deliberately tight:
 *   · it splits on CLAUSE boundaries (`. ; :` and ` — `), so a negation cannot
 *     reach across a sentence and silence a real claim in the next one;
 *   · only a clause whose negator appears BEFORE the keyword is dropped, because
 *     "no quality work" negates and "quality work, no excuses" does not;
 *   · the negator list is closed and short. "Without" is in; "less" and "lighter"
 *     are NOT — a lighter quality session is still a quality session.
 *
 * ⚠️ IT MUST NOT SWALLOW THE REGRESSION THIS CHECK EXISTS FOR. The four-literal
 * denylist it replaced let *"One quality session. Everything else stays easy."* and
 * *"Build — first quality session"* through for FOURTEEN WEEKS (analysis F4/N4).
 * Neither contains a negator before the keyword, so both still fire. Asserted.
 */
const CLAUSE_SPLIT = /[.;:]|\s—\s/
const NEGATOR = /\b(no|not|none|never|without|zero|removed?|drops? out|comes? out)\b/

/**
 * 🔴 THE SECOND WAY A MENTION IS NOT A CLAIM: THE WORK BELONGS TO ANOTHER WEEK.
 *
 * COPY-CLAIM-CROSS-WEEK-01 (2026-10-10). Negation was fixed on 2026-10-02 after it
 * threw away 3 live enrichments. **The identical defect in its other form was left
 * alone for eight days** — "the remedy applied to one twin", which is the
 * most-recorded survival class in `/zona-debug`'s catalogue. Both halves say the
 * same thing: the keyword is in the sentence, and the sentence is not a promise
 * about THIS week.
 *
 * ⚠️ MEASURED ON LIVE TRAFFIC, 2026-10-10. A **paid** runner's brand-new 20-week
 * London plan lost its AI copy on weeks 12 and 20, and the two rejections needed
 * two different signals — which is why a fix for only the first one would have
 * been a third instance of the same mistake:
 *   · w12 "Deload week. No quality work. Long run drops to 15.5 km. Your system
 *     ABSORBS THE THRESHOLD WORK FROM WEEKS 10 AND 11."   → absorption verb
 *   · w20 "London Marathon. The work is done. YOU HAVE RUN 28 km long runs and
 *     HELD THRESHOLD PACE for weeks. Go run your race."    → past-perfect retrospective
 *
 * Scoped by the same three rules the negator states, deliberately:
 *   · clause-bounded, so an attribution cannot reach into the next sentence;
 *   · it disarms only when it appears BEFORE the keyword — both live cases do;
 *   · the list is closed and short. `you have` alone is NOT in it — "You have one
 *     quality session this week" IS a claim — so it requires a completion
 *     participle (`run|built|held|done|completed`).
 *
 * ⚠️ IT MUST NOT SWALLOW THE REGRESSION THIS CHECK EXISTS FOR, exactly as the
 * negator must not. *"One quality session. Everything else stays easy."* and
 * *"Build — first quality session"* carry no prior attribution and still fire.
 * Asserted in `copyClaimNegation.test.ts`, both directions.
 */
const PRIOR_ATTRIBUTION = /\b(absorbs?|absorbing|consolidat(?:e|es|ed|ing)|recover(?:y|s|ing)?\s+from|you\s+have\s+(?:run|built|held|done|completed)|you've\s+(?:run|built|held|done|completed)|from\s+weeks?\s+\d|last\s+week|previous\s+week)/

/** Every token class that makes a clause a MENTION rather than a CLAIM. */
const DISARMERS = [NEGATOR, PRIOR_ATTRIBUTION] as const

const clauseClaims = (s: string): boolean =>
  COPY_CLAIMS_INTENSITY_NAMED.test(s)
  || COPY_CLAIMS_INTENSITY_IMPLIED.test(s)
  || COPY_CLAIMS_HARD.test(s)

/**
 * The copy with non-claim clauses removed, for claim-matching only.
 *
 * ⚠️ RENAMED from `withoutNegatedClauses` in the same commit that gave it a second
 * token class. The old name described ONE of the two reasons a clause is disarmed,
 * and a name that documents half a rule is how the other half goes missing — which
 * is precisely what happened here for eight days.
 */
export function withoutNonClaimClauses(text: string): string {
  return text
    .split(CLAUSE_SPLIT)
    .filter(clause => !DISARMERS.some(re => {
      const m = re.exec(clause)
      // A disarmer only disarms the clause if it precedes the thing being claimed.
      return m ? clauseClaims(clause.slice(m.index + m[0].length)) : false
    }))
    .join(' | ')
}

/** Does this week's copy promise intensity the week must actually contain? */
export function copyClaimsIntensity(label?: string | null, theme?: string | null): boolean {
  // ⚠️ THE SAME STRIPPING AS THE CHECKER, DELIBERATELY. This predicate is read by
  // `ruleEngine`'s §90 yield to decide whether to REWRITE a week's copy, and the
  // recorded cost of producer and checker drifting apart here was 84 plans. If only
  // the checker learned about negation, the engine would go on rewriting a week
  // whose copy already says "no quality work" — correct copy, replaced for nothing.
  const text = withoutNonClaimClauses(`${(label ?? '').toLowerCase()} | ${(theme ?? '').toLowerCase()}`)
  return COPY_CLAIMS_INTENSITY_NAMED.test(text)
    || COPY_CLAIMS_INTENSITY_IMPLIED.test(text)
    || COPY_CLAIMS_HARD.test(text)
}
