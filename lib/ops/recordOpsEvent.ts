import { createClient } from '@supabase/supabase-js'

// OPS-01: internal operational telemetry (owned Supabase, no third-party vendor).
//
// SERVER-ONLY. Uses the service-role key, so never import this into a client
// component / isomorphic module (e.g. lib/plan.ts is imported by DashboardClient
// — do not pull this in there). The daily integrity probe backstops any write
// failure that can't be recorded at its site.

export type OpsEventKind =
  // SAVE-VALIDATE-01 (2026-09-19) — a plan reached the database carrying an
  // error-severity constitutional violation.
  //
  // WHY: NINE mutation routes call `savePlanForUser` and NONE of them called
  // `validatePlan`. Only `generate-plan` (6 calls) and `adjust-plan` validated.
  // `post-race-reshape` (+confirm/revert), `recalibrate-zones`,
  // `recalibrate-taper`, `maintenance-block`, `confirm-adjustment` and
  // `revert-adjustment` all persisted unchecked, and the only net was
  // `ops/plan-audit` — a DAILY cron, so an invalid plan could be live until the
  // next audit before anything noticed. ⚠️ MEASURED 2026-11-08, that window is
  // 21.8-26.9 h and over 24 h on 25 of 53 intervals, not the flat "24 hours" this
  // line claimed (OPS-AUDIT-CADENCE-DOC-01).
  //
  // The check lives in `savePlanForUser` rather than on the nine routes: one
  // owner covers every current writer AND every future one, where nine copies
  // of one rule is a D-08 violation whose tenth copy gets forgotten.
  //
  // ⚠️ IT NEVER BLOCKS A SAVE IN PRODUCTION. A runner's reshape failing to
  // persist is a worse outcome than a plan with a violation in it, and the
  // daily audit still sweeps. This makes the 24-hour window minutes instead.
  | 'plan_save_invalid'
  // ARCH-ENG-016 (2026-11-30, B4b step 1) — a plan save found the stored version was not the one
  // the caller read, so another write landed in between. The classic lost update.
  //
  // ⚠️ OBSERVE-ONLY, AND THE WRITE STILL GOES THROUGH. Refusing a save is a runner-facing error
  // state, which ARCH-ENG-016 does not specify and which the Design Board owns. So this records and
  // proceeds, exactly as `plan_save_invalid` above logs rather than blocks and for the same stated
  // reason: a runner whose change fails to persist is worse off than one whose change raced. The
  // event is the measurement that a refusal decision needs; behaviour is unchanged until it is made.
  //
  // 🔑 Hotfix 7 left this as its named residual: "the PLAN write is still last-writer-wins across
  // two devices -- ARCH-ENG-016's job, not closed here."
  | 'plan_save_conflict'
  /** SAVEPLAN-PARTIAL-THROW-01 — the plan SAVED and a follow-up write (the weekly-notes clear) failed after a retry. */
  | 'plan_save_followup_failed'
  // SCHEMA-LIVE-01 (2026-09-19) — a saved plan did not match the canonical
  // Zod schema `types/plan.ts` and `lib/plan/schema.ts` jointly declare.
  //
  // WHY: `schema.ts`'s own header says it is "shared by the rule engine,
  // enricher, reshaper and multi-race" — FOUR declared consumers. `PlanSchema`
  // had exactly ONE, a test written the same day, and had never been run
  // against live engine output. That is how PHASE-EMPTY-01 hid: the engine
  // emitted a shape its own canonical schema rejected and nothing looked.
  //
  // ⚠️ OBSERVATION ONLY. It never throws, in ANY environment, including test.
  // The schema has already drifted from the engine once, so a throwing check
  // would refuse real runners for DRIFT rather than for defects — the schema is
  // not the constitution, `validatePlan` is. This records and moves on.
  | 'plan_schema_drift'
  // WEEKLY-REPORT-SUPERSEDED-WRITE-01 (2026-11-02) — a live week-keyed write could not
  // be made, and the ONLY alternative was writing a superseded row.
  //
  // WHY: `weekly_reports` was upserted on `(user_id, week_n)`, which is not plan-scoped
  // (ADR-013), so a new plan's week-1 report updated the PREVIOUS plan's week-1 row in
  // place and inherited its tombstone. Invisible to every reader, and it destroyed the
  // archived plan's report at the same time. `writeLiveRow` now targets the live row's
  // primary key instead, and reports when there is no live row to target because the
  // partial index is absent (the migration has not been applied).
  //
  // ⚠️ IT NEVER BLOCKS THE RESPONSE. The runner still receives the report they asked
  // for; what fails is the cache. Recording it is the point: the predecessor defect was
  // silent for weeks, and the measurement that found it was a hand-written probe.
  | 'weekly_report_write_failed'
  // CHECK-DB-LIVE-KEY-CRON-01 (2026-11-02) — the daily schema probe,
  // `/api/ops/live-key-integrity`.
  //
  // `live_key_not_live_scoped`: a week_n-keyed unique on a table carrying `superseded_at`
  // has no `WHERE superseded_at IS NULL`. That key is occupied by the previous plan's row
  // (week_n restarts at 1, ADR-013), so a new plan's write lands on the tombstone or fails
  // — invisible for weeks twice already. Deduped on the SET of offending index names over
  // 20 hours, so a persistent finding does not spam while a NEW one still reports.
  //
  // `live_key_probe_unavailable`: the `week_key_uniqueness()` RPC is missing, so health
  // could not be observed. ⚠️ RECORDED AND 503, NOT a silent pass — a probe that reports
  // healthy because it could not look manufactures confidence, which is worse than having
  // no probe. Same precedent as `strava-webhook-health`.
  | 'live_key_not_live_scoped'
  | 'live_key_probe_unavailable'

  // REFUSAL-TELEMETRY-01 (2026-09-19) — every DESIGNED refusal, with the inputs
  // that caused it.
  //
  // WHY: §111's door sits at 12 km/week and we could not say what share of real
  // runners fall under it. There is no public data — the coaching literature
  // says what a runner SHOULD have before a marathon block (24-40 km/week), not
  // what charity signups ACTUALLY run, and the charity cannot tell us either.
  // So we stopped trying to find the number and started collecting it: every
  // refusal is a data point, and the answer arrives on its own within days of
  // the codes going out.
  //
  // This is also the honest test of a P0. `S111-DENOMINATOR-01` added 456
  // refusals on a GRID; this records how many land on real people.
  //
  // Behavioural only, no PII: the volume, distance and day-count the runner
  // typed, plus which rule fired. Never a name, never free text.
  | 'plan_refused_by_design'
  // NO-RUNNER-TURNED-AWAY-01 (2026-10-24) — a runner §111 would have refused was given a STAGED race plan instead:
  // base building to a checkpoint, the race block built only once observed volume passes. The twin of the refusal
  // event, so "how many would we have turned away" stays answerable after we stop turning them away.
  // No PII: volumes, distance, door, ramp/race weeks, days, goal, training age.
  | 'plan_staged_for_race'
  // NO-RUNNER-TURNED-AWAY-01 — the base-build checkpoint ran on the server: the observed figure (null = no runs
  // recorded), the block's planned figure beside it so the gap is visible, and the door. No PII.
  | 'plan_checkpoint_evaluated'
  // GENERATE-500-NO-TRACE-01 (2026-10-16) — the two generation outcomes that used to
  // leave NOTHING to query, so a Make-A-Wish runner whose generation failed could not
  // be told from one who never tried. `_failed` is the route's outer catch (a genuine
  // crash, answered 500); `_input_refused` is a §55 InputFieldError (answered 422).
  // No PII: the stage, the error's name and first line, the field name, the distance.
  | 'plan_generate_failed'
  | 'plan_input_refused'

  | 'stale_offer_not_retired' // EASE-TRIMS-BEGINNER-HOLD-01: a rest day that can no longer be taken could not be closed
  | 'unsaved_change_not_retired' // adjust-plan: the save was refused and its row could not be taken back
  | 'adjustment_week_not_found' // ADJUST-WEEK-COORD-01: confirm/revert found no week with the row's week_n
  | 'runner_facts_unavailable'  // ADR027-B2B-PROFILE: generate-plan could not read the runner's stored facts; built from the request alone
  | 'plan_save_failed'          // savePlanForUser threw on a server reshape/write path
  // STRENGTH-ENGINE-01 (2026-10-16) — the strength engine failed its own validator
  // (`_generate_failed`, nothing saved) or the strength_plans write threw.
  // No PII: violation codes and an error's first line only.
  | 'strength_generate_failed'
  // READINESS-WRONG-DAY-01 (2026-10-17) — the pre-session readiness check threw. Its only
  // caller swallows failures, which is how it stayed dead for four months unseen.
  | 'readiness_failed'
  | 'strength_save_failed'
  // STRENGTH-ENGINE-REACH-01 (2026-10-21) — a stored strength plan was rebuilt on read because the engine now builds
  // something else from the same inputs. No payload: the user id is the row.
  | 'strength_plan_engine_rebuilt'
  // STRENGTH-ROW-OPEN-01 (2026-10-21) — a runner opened an exercise row on the strength session screen, once per
  // exercise per visit: the SLT's demand measure for demo media. Payload: the catalogue id only.
  | 'strength_exercise_opened'
  // PLAN-SAVE-SILENT-FAIL-01 (2026-10-15) — the runner tapped "Use this plan" on a
  // freshly generated plan and the save threw IN THE BROWSER. Reported by the client
  // via /api/ops/plan-save-report, because `GeneratePlanScreen.handleUsePlan`'s catch
  // used to reset the button and do nothing else: no message to the runner, no
  // record to us. A Make-A-Wish runner built an identical marathon plan twice and
  // saved neither, and "never tapped save" could not be told from "tapped it and it
  // failed". Kept separate from `plan_save_failed` deliberately: that one is a SERVER
  // reshape path, and conflating the two would hide which side broke.
  | 'plan_save_failed_client'
  | 'plan_integrity_mismatch'   // an auto_applied adjustment never landed in plan_json (probe)
  | 'reshape_invalid'           // a reshaped plan failed a constitutional invariant; since 2026-10-25 it is not offered
  // RESHAPE-SCOPE-TO-CHANGE-01 (2026-11-03) — a reshape PROCEEDED over error-severity violations the plan
  // already carried. §134 refuses only on what a reshape INTRODUCED, so these no longer block; this is the
  // Coaching Board's binding condition that they stay VISIBLE. 🩹 Willy: "If 17 plans are carrying load
  // breaches we have decided not to refuse on, I want to be able to list them tomorrow morning." Kept separate
  // from `reshape_invalid` deliberately — that one means we REFUSED, this one means we went ahead, and
  // conflating them would make the refusal rate unreadable. `detail`: `{ route, week_n, trigger, violations }`.
  // Repair is tracked as `STORED-PLAN-DEBT-REPAIR-01`; §93's "declared debt, not an exemption".
  | 'reshape_preexisting_tolerated'
  // ACCOUNT-DELETED-TRACE-01 (2026-10-25) — an account was deleted. Recorded with NO user id, AFTER deleteUser, so it
  // survives; without it the ops digest read a deleted runner's anonymised rows (ops_events SET NULL) as "never signed
  // up". `detail`: `{ account_age_days }`. No PII.
  | 'account_deleted'
  // BOOT-HANG-01 (2026-10-25) — the dashboard's loading screen held for BOOT_STALL_MS, or the boot threw. Posted by the
  // client to /api/ops/boot-report, attributed only when a valid bearer came with it.
  // `detail`: `{ gate, elapsed_ms, native, hidden }` (+ `err_kind`, `stage` where they apply).
  //
  // 🔴 ROWS BEFORE 2026-11-04 CANNOT BE AVERAGED. `elapsed_ms` was handed the CONSTANT `BOOT_STALL_MS`, so
  // 109 of the first 125 read exactly 12000 and the field measured nothing; and with no `hidden` flag a
  // backgrounded iOS launch (the webview is suspended, the boot fetch dies, the timer fires on resume) is
  // the same row as a genuine hang. BOOT-STALL-DIAGNOSE-01 made both into facts.
  //
  // 🔴 AND `native`/`hidden` ARE THREE-STATE, SO DO NOT WRITE `detail->>'hidden' = 'false'`
  // (BOOT-STALL-HIDDEN-ABSENT-01, 2026-11-04). Both were stored as `body.x === true`, which turns "the client
  // said nothing" into "the client said false". Now: KEY ABSENT = the pre-2026-11-04 route (`hidden` only —
  // `native` has been written on every row since 2026-10-25) · `null` = this route, the client sent nothing or
  // a non-boolean · `true`/`false` = measured. Measured over all 130 rows at the time of the fix: `native` is
  // `true` on 130 of 130, so its fabricated `false` has NEVER been written; `hidden` is 126 key-absent, 3 true
  // and 1 false, and THAT ONE `false` is the row the defect made unreadable — it also carries no `stage`, which
  // is the shape of a client still on the pre-fix bundle. A `hidden: false` written by the deploy of `04bbb30f`
  // and before this fix is UNKNOWN, not false; after it, `null` says so in the row itself.
  //
  // Measured distribution of the first 125 rows (`BOOT_GATE_DISTRIBUTION_2026_11_04`): 105 settings,
  // 16 error, 4 auth, 0 run_analysis, 0 strava. ⚠️ A ZERO IS AN OBSERVATION, NOT A PROOF — an earlier
  // draft called those two "unreachable" and `run_analysis` turned out reachable via a PlanReadError bug.
  // ⚠️ And 10 of those 16 error rows are DOUBLE-COUNTED with a settings row from the same runner seconds
  // apart: both reporters fired for one failure until they were latched on 2026-11-04.
  | 'boot_stalled'
  | 'plan_enrich_failed'        // AI enrichment silently fell back to rule-engine output (GEN-FIX-02)
  | 'plan_rule_invalid'         // a GENERATED rule plan violated its own constitution (ENRICH-ATTRIB-01)
  // ADR027-B0-PROD-FINDINGS — one per generation, clean or not: the verifier's codes and counts
  // on the plan the route returned (`lib/ops/planFindings.ts`). Observe-only, written after the response.
  | 'plan_findings'
  // ENRICH-SERVER-SAVE-01 (2026-09-04) — the server's own persist of the enriched
  // plan. `_saved` is the SUCCESS case and is recorded deliberately: it is the
  // only evidence that the backstop caught a runner who closed the app, and a
  // backstop nobody can see firing is one nobody trusts.
  | 'plan_enrich_server_saved'
  // ENRICH-PARSE-RETRY-01 (2026-10-02) — the enricher's response failed to PARSE
  // and a single retry recovered it. Recorded so a retry is measurable rather than
  // looking like a clean success: two live runners lost their voice to
  // `parse_error` and four hypotheses for the cause are dead, so the only evidence
  // that will ever explain it is how often a second attempt works.
  // ⚠️ Retried on parse_error ONLY, never on a 4xx/5xx, transport error or rate
  // limit — doubling spend on a 429 is how a retry becomes an incident.
  | 'plan_enrich_retry_recovered'
  | 'plan_enrich_server_save_failed'
  // WEEK-THEME-TOKEN-ENRICH-01 (2026-10-10) — the enricher handed back a week
  // LABEL or THEME containing a `{{placeholder}}`, which its own prompt forbids
  // in as many words, so the merge kept the engine's copy for that field.
  //
  // WHY IT IS OBSERVABLE AND NOT SILENT: ADR-006 makes enrichment degrade
  // quietly by design, and ENRICH-ATTRIB-01 is the amendment — attribute before
  // you swallow. Measured at the time: 49 placeholders in `week.theme` across
  // 11 of 34 live plans, resolving to NOTHING at week level and leaving gapped
  // sentences. The rate is the only thing that will ever tell us whether the
  // prompt needs changing or the model drifted, and a rule enforced at a
  // boundary with no counter is a rule nobody can tune.
  //
  // ⚠️ Counted and reported, never alerting — the `preSignupRedemptions` /
  // `OPS-SUBS-UNHANDLED-SEEN-01` treatment. A rejection is the system working.
  | 'plan_enrich_week_copy_rejected'
  // ENRICH-CONFIDENCE-FLOOR-01 (2026-12-15) — the model's confidence score was outside the scale (clamped) or not a
  // number (dropped) before validation. Counted so "how often does the floor fire?" has an answer; a clamped 1 is
  // otherwise indistinguishable from a real one. Never alerting.
  | 'plan_enrich_score_clamped'
  // PLAN-REVEAL-COACH-INTRO-RESTATE-01 (2026-12-15) — the coach intro repeated a figure the reveal already shows
  // (weeks, biggest week, total, longest run, days, current weekly volume). Counted, never rejected or alerting.
  | 'plan_enrich_intro_restated'
  // ENRICH-SESSION-KEY-INVALID-01 (2026-12-15) — a model reply put copy under a session key that is not a day key.
  // A real day written another way (`Wed`, `wednesday`) is renamed; a key naming no day (`note_wed_strides`) is
  // dropped; both before validation, so the rest of the reply survives. Lists capped at 12 with uncapped counts.
  // A reply with NO valid day is left to fail validation. Never alerting.
  | 'enrich_session_key_repaired'
  // MAINT-ENRICH-VALIDATE-01 (2026-11-08) — the MAINTENANCE enricher put a `{{placeholder}}`
  // in a week's `coach_debrief`, which its own prompt forbids ("Use ONLY this exact token,
  // only in coach_notes"), so the merge kept the week without one.
  //
  // ⚠️ A SEPARATE KIND FROM THE RACE PATH'S, DELIBERATELY. Two enrichers, two prompts: one
  // counter across both tells you a rule is being broken and not which prompt to change, and
  // the rate is the only thing that will ever answer that.
  //
  // ⚠️ Expected to be silent for a while — there were 0 maintenance plans in production when
  // this shipped, so a FIRST firing is the first evidence this path has run at all.
  | 'maintenance_enrich_copy_rejected'
  // GTM-CHARITY-03 (2026-09-11) — a RevenueCat webhook event the handler has no
  // mapping for. It used to reply "received" and do nothing, which is why a
  // comp grant could fail without a trace: the subscriptions row was never
  // written, getUserTier stayed 'free', and the runner met a paywall we thought
  // we had lifted. Unhandled is still the correct BEHAVIOUR (we must not guess a
  // status), but it must be visible.
  | 'revenuecat_event_unhandled'
  // SUBS-ORDERING-REVENUECAT-01 (2026-09-24) — a RevenueCat event carrying no
  // usable `event_timestamp_ms`, so the ordering guard could not engage and the
  // write behaved exactly as the old plain upsert did.
  //
  // ⚠️ THE POINT IS THAT A DISENGAGED GUARD MUST NOT BE SILENT. Passing null is
  // the correct fallback (stamping `now()` would mark a STALE event as newest and
  // defeat the guard on the exact delivery it exists to suppress), but "correct
  // fallback" and "nobody can tell it happened" is how an inert check survives for
  // months here. If this fires at any volume, the field name is wrong or RevenueCat
  // changed their payload, and the guard is protecting nothing.
  | 'revenuecat_event_no_timestamp'
  // OPS-SUBS-TRACE-01 (2026-09-28) — the subscription webhooks leave a trace on
  // SUCCESS and on a failed write. Decided by `lib/subscriptions/webhookTrace.ts`,
  // which both routes share so they cannot drift.
  //
  // 🔴 WHY: measured in production on 2026-09-28, `ops_events` held 435 rows across
  // 13 kinds and NOT ONE came from either webhook, while `subscriptions` held a
  // single hand-seeded `stripe` row with `last_event_at = NULL`. The only two kinds
  // either route could emit were both FAILURE branches, so a healthy webhook and an
  // unreachable one were indistinguishable — and `resolveTier` reads that table for
  // every tier decision while `v_trial_conversion` feeds the 1 January trial-to-paid
  // gate. A first real purchase failing at the RPC returned 500 with nothing here.
  //
  // `_received` is the HEARTBEAT and is recorded on every delivery deliberately,
  // the same reasoning as `strava_webhook_received` and `plan_enrich_server_saved`:
  // a backstop nobody can see firing is one nobody trusts. `detail.applied = false`
  // is NOT an error — it is the SUBS-ORDERING-REVENUECAT-01 ordering guard
  // suppressing a stale or replayed delivery, which previously only console.log'd.
  | 'revenuecat_event_received'
  | 'revenuecat_event_write_failed'
  | 'revenuecat_event_unusable'
  // The Stripe half. It had the IDENTICAL blindness plus two failure modes
  // RevenueCat does not have — a subscription carrying no `user_id` metadata and one
  // carrying no `current_period_end` were each rejected with a bare console.error,
  // i.e. A REAL PAYMENT DROPPED WITH NO DURABLE RECORD. Stripe is the web purchase
  // path and owns the only `subscriptions` row that exists, so instrumenting only
  // RevenueCat would have been TWIN-SWEEP-01 exactly: a remedy applied to one twin
  // reads as finished, so nobody looks at the other.
  | 'stripe_event_received'
  | 'stripe_event_write_failed'
  | 'stripe_event_unhandled'
  | 'stripe_event_unusable'
  // CHARITY-OFFER-CODE-01 (2026-09-28) — the server-side entitlement re-check.
  //
  // `_reconciled` is the SUCCESS case and is recorded on every grant, because it
  // is the only evidence the offer-code journey worked for a given runner, and
  // 500 Make-A-Wish codes are about to depend on it.
  //
  // `_unconfigured` fires when REVENUECAT_SECRET_API_KEY is absent. The route
  // then refuses rather than granting: a reconcile that cannot verify must never
  // hand out access, and silence there would be indistinguishable from "nobody
  // redeemed".
  | 'revenuecat_reconciled'
  | 'revenuecat_reconcile_unconfigured'
  // SUBS-RECONCILE-RACE-01 (2026-09-28) — reconcile records EVERY outcome now.
  // Before this the route logged only success and a missing API key, so an empty
  // ops trail could not distinguish "never ran" (a client-side race) from "ran and
  // RevenueCat said no" (a timing problem) — the two have different fixes, and the
  // first real offer-code redemption presented as neither.
  | 'revenuecat_reconcile_none'
  | 'revenuecat_reconcile_failed'
  // SEC-08 sweep (2026-09-11) — the daily coach note's CACHE could not be read
  // or written. Found because `daily_coach_notes` did not exist in production
  // at all: the migration was committed AND recorded in the applied-migrations
  // ledger, but never landed. Both call sites discarded their error, so the
  // only symptom was an Anthropic call on every app open instead of one per
  // user per day. A cache that silently never hits is indistinguishable from a
  // cache that works, which is why this needs a trace and not a comment.
  | 'coach_note_cache_unavailable'
  // TIER-ENFORCE-01 (2026-09-11) — the distance paywall now exists server-side.
  // A legitimate client cannot reach it (the wizard locks the tile using the
  // SAME predicate), so every firing is either a hand-crafted request or a bug
  // in tier resolution. The second would be far worse than the first: it would
  // mean a paying or comped runner being refused a plan. Recorded so the
  // difference is visible rather than inferred from a support email.
  | 'plan_distance_gate_blocked'
  // FOUNDATION-ADD-FAIL-01 (2026-09-18) — the deferred "Add Foundation Block"
  // POST failed on the founder's device and the app recorded NOTHING: the client
  // catch set an error state with no code, message, console or ops event, and the
  // route 500'd with only a server console.error (not a durable, queryable row).
  // The cause (a missing bearer token — the client sent no Authorization header)
  // was fixed under AUTH-BEARER-MISSING-01; this is the observability half, so the
  // NEXT failure here is diagnosable rather than another "it just says try again".
  | 'plan_foundation_add_failed'
  // PLAN-WEEK-COLLISION-01 (2026-09-18) — a LIVE week-keyed row that predates the
  // plan it now resolves against. `week_n` restarts at 1 on every new race plan,
  // so a stale row does not merely sit there: it renders as a completed session
  // of the plan the runner is looking at today. Measured once in production — a
  // fresh 12-week 10K arrived 94% pre-completed — and found only because a human
  // opened his own plan and read it. `validatePlan()` cannot see this class by
  // construction: it validates the plan OBJECT, and the collision lives in
  // another table. With 500 charity runners arriving, "someone happens to look"
  // stops being a control.
  | 'plan_week_collision'
  // ONBOARD-OBS-01 (2026-09-13) — the onboarding finalise (has_onboarded flip +
  // HR persist in handlePlanSaved) is a live browser write, so it cannot call
  // this helper (service-role, server-only) and could previously only
  // console.error on failure. Problem A — 9 of 14 users left with a saved plan
  // but has_onboarded=false — stayed invisible for weeks for exactly that reason.
  // `_failed` is reported by the client via /api/ops/onboarding-event when the
  // settings upsert fails; `_incomplete` is the daily probe OBSERVING the broken
  // state (a plans row exists but has_onboarded is still false), independent of
  // where the write failed — the same belt-and-braces as reshape-integrity.
  | 'onboarding_finalise_failed'
  | 'onboarding_incomplete'
  // STRAVA-WEBHOOK-OBS-01 (2026-09-13) — a fully-killed app cannot
  // background-ingest from HealthKit, so the Strava webhook is the ONLY
  // device-independent auto-link for the common case (run ends, phone pocketed,
  // app killed). It depends on a push subscription whose callback_url lives at
  // STRAVA: nothing in this repo can fail, no deploy can break it, no test can
  // see it. The founder's "runs only link when I open the app" is exactly what a
  // dead subscription looks like from outside.
  //
  // `_received` is the HEARTBEAT and is recorded on every hit deliberately — the
  // silence check has nothing to be silent against otherwise, and the same
  // reasoning as plan_enrich_server_saved applies: a backstop nobody can see
  // firing is one nobody trusts.
  | 'strava_webhook_received'
  | 'strava_subscription_missing'   // no subscription, or one pointing at a stale/redirecting URL
  | 'strava_webhook_silent'         // subscription exists but has stopped delivering
  | 'strava_activity_discarded'     // STRAVA-WEBHOOK-SOR-01: no matching Apple Health run, so not stored (ADR-011)
  | 'strava_sor_write_failed'       // STRAVA-SOR-REVIEW-FIX-03: a Strava delete's clean-up query returned an error
  // OPS-AI-OWNER-01 (2026-09-20) — every Anthropic call, through the single
  // owner `lib/ai/callAnthropic.ts`.
  //
  // `ai_call` is the SUCCESS case and carries the token counts. It is recorded
  // on every call deliberately: `OPS-AI-SPEND-01` exists because not one of the
  // fourteen call sites read `response.usage`, so the only cost figure anybody
  // had was derived from prompt-file sizes and `max_tokens` literals. A total
  // assembled from failures alone would be the same guess with extra steps.
  //
  // `ai_call_failed` is `OPS-AI-FAILURE-ALERT-01`. Silent degradation is
  // CORRECT behaviour (ADR-006) and does not change; what changes is that it
  // leaves a trace. A run of these is also the earliest signal that the
  // Anthropic credit balance is gone, which matters more than usual with 500
  // comped runners arriving at once.
  //
  // ⚠️ Behavioural only, no PII: surface, model, token counts, an estimated
  // cost and a truncated error string. Never prompt text, never a name.
  | 'ai_call'
  | 'ai_call_failed'
  // EMAIL-WAVE-0 (2026-09-24) — one row per email the programme attempts,
  // INCLUDING the ones it chooses not to send. `detail.outcome` is
  // sent | suppressed_unsubscribed | no_address | failed.
  //
  // WHY: 35 emails had gone out with no record that they existed, so the SLT
  // sitting that approved the programme had to reconstruct reach from the
  // `*_sent_at` stamp columns — which only two of the five emails have. A
  // suppressed send is recorded deliberately: "we chose not to" and "it failed"
  // are different facts, and a caller that cannot tell them apart will stamp a
  // sent-column for an email nobody received.
  | 'email_sent'
  // HEALTH-SYNC-OBS-01 (2026-10-07) — the HealthKit ingest pipe, which is the
  // SYSTEM OF RECORD (ADR-011) and had no telemetry at all while its SUPPLEMENT,
  // the Strava webhook, has carried three kinds since STRAVA-WEBHOOK-OBS-01.
  // The remedy was applied to one twin.
  //
  // WHY `_swept` AND NOT AN INGEST-SUCCESS EVENT: the founder ran for 17 days
  // with the Apple Health *Workouts* permission off. `queryWorkouts` returned
  // zero, `syncRecentWorkouts` hit its `if (!res.workouts.length) break`, and
  // NOTHING WAS POSTED. There was no request to instrument. A server-side event
  // on `/api/health/ingest` is structurally blind to this failure, which is the
  // only failure that actually happened. So the CLIENT reports the sweep —
  // "I asked HealthKit for runs since X and got N" — and the three states
  // separate: no events at all = the sync is not running; events with
  // `workouts_found: 0` = permission off or genuinely no runs; found > 0 with
  // `posted: 0` = the ingest is rejecting them.
  //
  // ⚠️ IT CANNOT TELL "PERMISSION OFF" FROM "DID NOT RUN". Nothing on the device
  // can: `@capgo/capacitor-health` resolves a denied read as an empty result, not
  // an error. A RUN of zero-found sweeps is the signal, and it is a signal for a
  // human to read, never a claim to put in front of the runner.
  //
  // A success is NOT recorded: a successful ingest already leaves a row in
  // `strava_activities`, which is a better record than an event about it.
  //
  // No PII: counts, a lookback timestamp and a truncated error string.
  | 'health_sync_swept'
  // The ingest upsert failed. Until now this was a `console.error` the client
  // could not see either — `postWorkout` returns false and the caller counts a
  // failure without ever learning why.
  | 'health_ingest_failed'
  // HR-RETRY-SILENT-01 (2026-11-22) — a heart-rate retry for a HealthKit run stored WITHOUT HR found nothing, and why:
  // 'empty' (Apple Health returned no samples for the run's window) or 'error' (the read threw, e.g. a locked phone).
  // The retry swallowed both identically, so two HR-less runs (17 and 20 Nov) could only be INFERRED to have no data.
  // Reported once per (run, outcome) by the client, so it is a handful of rows per HR-less run, not one per wake.
  // No run id, no PII: a result word, an age in hours and a truncated error string.
  | 'health_hr_retry'
  // HK-NATIVE-BG-INGEST-01 — recorded ONLY for the native path. The web sweep
  // is already measured by `health_sync_swept`, so this adds no rows for it.
  | 'health_native_ingest'
  // MANUAL-UUID-PLAN-SCOPE-01 (2026-12-22) — a manual session log named a week the runner's current
  // plan does not have. Stored under a date-unique key (storing it unscoped would overwrite an older
  // plan's run), so it counts but cannot be matched to a session. No detail: the kind is the fact.
  | 'manual_log_week_not_in_plan'
  // HK-INGEST-REASON-01 (2026-10-08) — the ingest route REJECTED a payload before doing
  // any work, naming the field that was missing or zero.
  //
  // 🔴 ITS SIBLING `health_ingest_failed` HAS ZERO ROWS EVER, AND THAT IS WHAT MADE THIS
  // NECESSARY. 14 sweeps on 2026-10-08 reported `failed: 1, error: null`, and one user
  // has 22 sweeps that found workouts and never posted one. `health_ingest_failed` is
  // recorded at the UPSERT, so zero rows eliminates the write entirely: the rejection
  // happens at an early return, and every early return was silent on BOTH sides —
  // `postWorkout` collapsed the status into `false` on the client, and the route
  // recorded nothing on the server.
  //
  // ⚠️ IT CARRIES THE VALUES, NOT ONLY THE FIELD NAMES. `!payload.totalDistanceMeters`
  // rejects ZERO as well as absent, and those are different findings: a 0-distance
  // running workout is an indoor or treadmill run, which is a legitimate run that can
  // never be stored and is re-offered on every sweep. `!x` cannot tell 0 from undefined;
  // this event can.
  | 'health_ingest_rejected'
  // POSTRUN-JOURNEY-01 (2026-10-07) — the AI read came back over its WORD budget.
  //
  // The budget used to be in SENTENCES ("two, three at the absolute most") and the
  // founder's own read was three sentences and SEVENTY-SIX words — fully compliant,
  // and six times the corpus mean of 12. A limit in the wrong unit is not a limit.
  //
  // ⚠️ IT IS RECORDED, NOT REPAIRED. The read is left exactly as written: a sentence
  // sliced at word 40 is worse than a long one, and silently trimming would hide the
  // rate. This event is how we find out whether 40 is the right number — if it fires
  // constantly the budget is wrong, not the model.
  | 'read_over_budget'
  // READ-EM-DASH-01 (2026-10-08) — the model emitted an em dash in a run read and the
  // boundary repaired it.
  //
  // ⚠️ THE SIBLING OF `read_over_budget`, AND THE OPPOSITE CHOICE, FOR A STATED REASON.
  // An over-long read is RECORDED and left alone, because slicing a sentence is worse
  // than a long one. An em dash is RECORDED AND REPAIRED, because swapping one mark for
  // a comma costs the sentence nothing. What the two share is that neither is silent:
  // a repair nobody can see is how you stop finding out that the instruction is being
  // ignored, or that the rate is getting worse.
  //
  // 🔴 AND THE INSTRUCTION WAS ALREADY THERE. `buildVoiceHeader` has carried "Never use
  // an em dash" since BRAND-EMDASH-APP-01 and the model still did it on 18.1% of live
  // reads, which is the baseline this event is measured against. If it fires at a
  // materially different rate, something changed in the prompt or the model.
  | 'read_em_dash_repaired'
  // COMPLETION-CLAIM-UUID-01 (2026-10-07) — the atomic auto-link claim FAILED, as
  // opposed to losing a race.
  //
  // 🔴 WHY THIS EXISTS. `claim_session_completion` declared `inserted_id bigint`
  // while `session_completions.id` is a uuid, so the insert succeeded, the
  // assignment threw, the transaction rolled back, and the function could NEVER
  // return true. **No auto-link wrote a completion for ANY user from 2026-09-24
  // until 2026-10-07.**
  //
  // ⚠️ IT WAS INVISIBLE FOR TWO REASONS AND BOTH ARE FIXED HERE. First, the only
  // signal was a `console.warn` — and the migration it replaced had been swapped in
  // precisely BECAUSE the old implementation logged on every routine auto-link, so
  // the new failure was indistinguishable from the noise it was meant to remove.
  // Second, `claimAutoLink` converts the failure to `'exists'`, which means
  // "someone already linked it" — **the one return value that makes doing nothing
  // look correct.** The degradation stays (never push on uncertainty); what changes
  // is that it leaves a durable trace.
  //
  // `detail`: `{ week_n, session_day, source, message }`. No PII.
  | 'completion_claim_failed'
  // ACT-RUNREAD-REACH-01 (2026-11-11) — A RUN LANDED AND NO READ FOLLOWED, AND NOTHING
  // ANYWHERE SAID WHY.
  //
  // A read requires a matched plan session: `run_analysis` is keyed
  // `(user_id, week_n, session_day, …)`. `autoMatchAndAnalyse` has four early returns and
  // the caller has a fifth (the tier gate), and every one of them was silent on both
  // sides — the runner sees the run appear and never gets the one thing the product is
  // for, and we cannot tell which wall they hit.
  //
  // 📐 MEASURED 2026-11-11 by reconstruction, over 377 run activities from 22 metric
  // users: **12 (3.2%) have an analysis.** Of the rest — judged against the plan version
  // that was LIVE AT THE TIME, not today's — 200 (53.1%) had no plan live then (HealthKit
  // back-fills 30 days before anyone generates a plan), 99 (26.3%) fell outside every plan
  // week, 25 (6.6%) landed on a weekday with no session, and 42 (11.1%) had a session
  // sitting there and still produced nothing.
  //
  // ⚠️ THE SAME QUESTION AGAINST THE `plans` SNAPSHOT GIVES A COMPLETELY DIFFERENT AND
  // WRONG ANSWER — 29 / 301 / 18 / 25 — because it judges a September run against today's
  // plan. This event exists so the answer is RECORDED at the moment rather than
  // reconstructed from a table that does not keep history.
  //
  // `detail`: `{ reason, source, activity_id, activity_date, week_n?, candidates?,
  //            within_week?, message?, tier? }`.
  //
  // ⚠️ IT CARRIES AN ACTIVITY ID, AND THAT IS A DELIBERATE TRADE. One row is recorded per
  // ingest ATTEMPT — `clientSync` re-posts recent workouts on every sweep — so without the id
  // a count reports sweeps rather than runs. The id is a HealthKit workout UUID or a Strava
  // activity id: a join key into `strava_activities`, which CASCADES on account deletion, so
  // after a delete it resolves to nothing and this row's `user_id` is already NULL
  // (DB-USER-PURGE-01 keeps `ops_events` as an anonymised ledger on purpose).
  // ⚠️ `message` is a truncated PostgREST error string on the `plan_read_failed` branch only,
  // and it is what makes that reason actionable — a read failure with no message is
  // indistinguishable from the `no_plan` it was split out of. The DATE is recorded, never the
  // time.
  | 'run_unmatched'
  // ACT-EMAIL-DAY14-01 (2026-11-11) — the day-14 offer of seven more days was accepted, or
  // could not be. `detail`: `{ outcome: 'granted' | 'already', days }` and, on the failure
  // kind, `{ stage, message? }`.
  //
  // ⚠️ `already` is recorded as an OUTCOME rather than ignored. Mail clients pre-fetch links,
  // so a second call is ordinary; what matters is being able to tell "clicked twice" from
  // "granted twice", and only one of those is a defect.
  | 'trial_extended'
  | 'trial_extend_failed'
  // CONFIRM-REVERT-WRITE-ERRORS-01 (2026-11-25) — the plan SAVED and the proposal row did not
  // follow it. `detail`: `{ route, table, proposal_id, answer, outcome, observed_status?,
  // message?, ...caller detail }`.
  //
  // 🔴 WHY THE PLAN STILL COUNTS AS APPLIED, AND WHY THIS IS NOT A 500. The four routes save the
  // plan FIRST (ADJUST-STATUS-WITHOUT-SAVE-01), so by the time this fires the runner's plan has
  // already changed. Answering non-200 would make every client show PLAN_CHANGE_SAVE_FAILED for a
  // change that landed — a worse lie than the card reappearing. So the request succeeds and the
  // divergence is recorded here instead.
  //
  // ⚠️ `outcome: 'conflict'` IS NOT AN ERROR. It means the row no longer held the status the route
  // read, so another answer (a second device, or the readiness sweep closing a stale card) got
  // there first; the conditional predicate declined to overwrite it. A failure is
  // `row_write_failed` / `flag_write_failed`, each after one retry.
  //
  // ⚠️ Nothing can PROBE for this state. `/api/ops/reshape-integrity` is the daily probe for the
  // sibling class and its own header excludes `pending` rows "by construction" — correct when
  // written, and the exact opposite of this defect, which is a pending row whose plan DID change.
  // A content diff cannot stand in either: that probe rejected one because AI enrichment rewrites
  // sessions after apply. The route watching its own write is the only place this is visible.
  | 'proposal_transition_incomplete'
  // STEP4-RUNS-NO-COMPLETIONS-01 (2026-11-25) — the counterpart to `run_unmatched`, so the
  // journey has a DENOMINATOR. `detail`: `{ source, activity_id, activity_date, week_n,
  // session_day, claim }`.
  //
  // 🔴 WHY: `run_unmatched` has recorded only the FAILURES since 2026-11-11, so the auto-link rate
  // could not be computed from events at all — it had to be derived from table counts (27 of 176
  // live completions carry a run link, 15.3%). A one-sided funnel cannot tell a fix from noise.
  //
  // ⚠️ `claim` distinguishes the three real outcomes of `claimAutoLink`: 'won' is a fresh link
  // that also pushed, 'attached' is a link onto a pre-existing stub (no push), and 'exists' is
  // recorded by nobody because it means another concurrent ingest already did the work. The same
  // run is ingested many times (see `run_unmatched`), so count DISTINCT `activity_id` here too.
  | 'run_linked'
  // STEP4-RUNS-NO-COMPLETIONS-01 — whether a push was actually attempted, per call to
  // `notifyUser`. `detail`: `{ tag, outcome, sent?, attempted?, platforms?, message? }` where
  // `outcome` is `sent` | `partial` | `failed` | `no_subscription` | `lookup_failed`.
  //
  // 🔴 THE OUTCOME IS READ FROM EACH SENDER'S RETURN VALUE, NEVER FROM CONTROL FLOW, AND THE
  // FIRST CUT GOT THAT WRONG. `sendApnsPush` returns `{ ok, reason }` and `sendWebPush` returns
  // a boolean; both catch everything internally, so a `try/catch` around them reports every
  // real failure as a success. `lib/webpush.ts` carries the full reasoning.
  //
  // ⚠️ IT COVERS TWO SENDING SURFACES OF FIVE. `notifyUser` has two callers (the run-link push
  // and `adjust-plan`); `send-daily`, `send-weekly-report` and `send-trial-insight` call the
  // senders directly and emit nothing here. `PUSH-SEND-OWNER-01` tracks it. Do not read these
  // rows as "every push".
  //
  // ⚠️ 'sent' means ACCEPTED BY APNs/the web push service, never delivered to a device. Delivery
  // cannot be observed from the server and needs a TestFlight build.
  | 'push_attempted'
  // RUN-UNMATCHED-PROMPT-01 — a runner was prompted to log an unmatched run. `detail`:
  // `{ activity_id, delivery: 'push' | 'inbox', week_n, session_day }`. One row per prompt, so it is the
  // numerator of the board's success condition: of prompted runs, how many end up in `run_linked`
  // (or a completion carrying the run) within 48 hours.
  | 'run_unmatched_prompted'

/**
 * Record an internal ops event. Fire-and-forget by nature but awaitable, so a
 * caller can guarantee the row lands before it rethrows the original error.
 *
 * NEVER throws: telemetry must not break the path it monitors. If the insert
 * itself fails, it degrades to a console.error and returns.
 */
export async function recordOpsEvent(
  kind: OpsEventKind,
  detail: Record<string, unknown> = {},
  userId: string | null = null,
): Promise<void> {
  try {
    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
    )
    const { error } = await supabase.from('ops_events').insert({ kind, user_id: userId, detail })
    if (error) console.error('[ops] failed to record event', kind, error.message)
  } catch (err) {
    console.error('[ops] failed to record event', kind, err)
  }
}
