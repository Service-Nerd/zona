# Brand — Zonna

**Authority**: This is Zonna's single prose brand authority — positioning, audience, competitors, tone of voice, and visual principles. These rules apply to all copy, UI decisions, and feature design. When in doubt: honest, calm, useful.

> **This document supersedes `docs/alignment/brand-product-alignment.md` as the positioning master (2026-08-06).** That file is retained as the v1 launch-plan record only.

### Where truth lives — this doc never restates exact values

| Layer | Source of truth |
|---|---|
| Exact brand strings + pricing | `lib/brand.ts → BRAND` / `PRICING` — reference the constant name, never paste the value |
| Visual tokens (colour, type) | `app/globals.css` (ADR-007) |
| AI coaching voice (prompt enforcement) | `lib/ai/prompts/voiceRules.ts` (derives from the voice table below) |
| App Store listing copy | `docs/releases/app-store-listing.md` |
| Copy surface map + divergence log | `docs/canonical/brand-copy-alignment.md` |

If this doc and `lib/brand.ts` ever disagree on a string, `lib/brand.ts` wins — fix this doc.

---

## Brand Positioning

### Ambition: an industry disrupter (founder, 2026-10-21)

> *"I want us to be an industry disrupter."*

Zonna does not set out to be a better version of the running apps that exist. It sets out to change what a running
app is for: from motivating more effort to governing the right effort. In practice:
- **Product:** every surface is judged on whether it shows the runner something only Zonna can honestly say (their
  zone discipline, the opinion on their effort), not on whether it matches the category. Parity is the floor, never the
  goal.
- **Design:** the wow moment comes from that truth, made visible with craft, not from decoration borrowed from a
  competitor.
- **Marketing:** say what the category will not: "You're trying hard. That's the problem."

This is an internal brief, not a locked string: it is never rendered in the product UI.

### The three-line tagline system (locked strings — never rephrase, never mix two on one surface)

| Line | Job | `BRAND` constant | Where it appears |
|---|---|---|---|
| "Training plans that stop you overtraining." *(stored as the 30-char `"Plans to stop you overtraining"` — Apple caps the App Store subtitle at 30; the homepage H1 is the separate `BRAND.marketingH1`, see below)* | **What the app does** — functional, discovery-facing | `BRAND.appStoreSubtitle` — note: the *field value* is trimmed to Apple's 30-char limit (currently `'Plans to stop you overtraining'`); the line above is the full locked concept it stands for | App Store subtitle, homepage social-share titles, paid ads |
| "Slow down. You've got a day job." | **Who it's for** — the demographic hook | `BRAND.tagline` | Login, loading, OG image, meta description |
| "You can't outrun your easy days." | **How the brand sounds** — voice moment | `BRAND.brandStatement` | Privacy footer, App Store description (not login — tagline owns that space) |

When in doubt: discovery = #1, in-app = #2, voice moment = #3. Exact values live in `lib/brand.ts` — reference the constant, never paste the string.

**Homepage headline** (`BRAND.marketingH1`): "Training hard but not getting faster?"  
Leads with the runner's symptom, not our diagnosis (founder, 2026-12-24). The diagnosis, *"Your easy runs are probably too hard"*, is the line under it. Not one of the three locked taglines. The page `<title>` carries the "running plans" search term. Also App Store screenshot 1.

**Tagline** (`BRAND.tagline`): "Slow down. You've got a day job."  
**Brand statement** (`BRAND.brandStatement`, editorial/App Store only): "You can't outrun your easy days."  
**Core truth**: "You're trying hard. That's the problem."  
**Audience**: Non-elite runners who blur their zones. They care deeply — enough to go medium-hard on everything, which means they never truly recover *and* never truly push. That care is the problem.

**The product idea is zone discipline, not just slowing down.** Zonna prescribes the zone for each session and holds the user to it — easy when it's easy, hard when it's hard. Most amateur runners collapse this distinction into a grey middle. Zonna removes that ambiguity. "Slow down. You've got a day job." names the user's dominant failure mode; it doesn't imply the app is only about running easy.

**In-product voice anchor** (`BRAND.voiceAnchor`): "Hold the zone."  
Used across push notifications, coach cards, and session prompts. Expresses zone discipline in the moment — the instruction to commit to whatever zone has been prescribed, whether that's easy or hard. Not for marketing; not for the login screen. Product-internal only.

**Secondary brand phrase** (social/content only): "Train within the lines."  
For social posts, content marketing, and editorial use. Reinforces the zone discipline idea in a more approachable register. Not for primary marketing copy and never used in the product UI — `BRAND.tagline` owns that space.

The tagline names a person, not a training philosophy — it speaks directly to the user's identity. The brand statement is the training truth; used in editorial contexts (App Store description, press, privacy footer) only. **Not used on the login screen** — the tagline already owns that space; two punchlines dilute both.

> **Tagline decision (backlog D5):** "Slow down. You've got a day job." wins because it identifies the person. All canonical strings live in `lib/brand.ts`. Never hardcode.

---

## Audience

**Internal positioning sentence** (doesn't ship verbatim; every decision should trace to it):
> Zonna is for runners who always go hard on their easy days — who have a life, a day job, and no business training like professionals.

**Who they are** — adult runners with a day job, training for a 10K / half / marathon / first ultra. Day job, family, or both. Run 2–5×/week. Use or have used Strava. Tried a free plan or generic app that didn't fit their life. **Age is not a target variable** — the psychographic travels from 25 to 65+.

> ### ⚠️ Experience is NOT the qualifier — the behaviour is *(founder decision, 2026-09-11)*
>
> This line used to read **"adult runners, 1+ years' experience"**. That qualifier
> was never in the internal positioning sentence above — which is purely
> behavioural, *"runners who always go hard on their easy days… no business
> training like professionals"* — and a first-time charity marathoner meets that
> description **more** completely than an experienced runner does, not less. They
> hero their sessions early with a fundraising page watching. That is the same
> mechanism the whole product exists to interrupt.
>
> **Why it changed now, and why it would have been dishonest this morning.**
> Make-A-Wish is the first referral channel and sends predominantly first-timers
> at 10K, half and marathon. The roadmap named two things that broke for them,
> and until 2026-09-11 both were live: **the wizard refused an honest zero**
> (a beginner who had never run was rejected in schema language, by a database
> field name), and **89% of beginner marathon plans carried a note reading "you
> will not improve"**. Three more beginner-specific defects were found and fixed
> the same day: §24 told a third of them their peak long run was **0 km**, four
> constitutional invariants were **silently inert** for them because their plans
> are duration-anchored, and ADR-012's structural-change threshold was
> unreachable for them, so a beginner's session could be reshaped **without the
> confirmation an experienced runner's identical change would surface.**
>
> **Widening the stated audience before that work would have been an overclaim.**
> It is not one now.
>
> **What we still do NOT claim.** Zonna is not couch-to-5K: it does not teach
> someone to run, and the product's value still starts at "you are training for a
> race and going too hard at it". Two beginner questions remain open with the
> Coaching Board — whether ~13 km across 3 sessions is the right week 1 for
> someone who has never run, and §47/§52 rules that are still inert on
> duration-anchored plans. **This widens who we say we are for. It does not
> declare the beginner experience finished.**
>
> Cohort detail and the charity-referral framing: `GTM-CHARITY-01/02`,
> `app/charity-runners/page.tsx`.

**What they believe now → what's actually true**

| They believe | The truth |
|---|---|
| "I need to run more / harder" | They need to run *easier*, not more |
| "Pros train hard every day, so should I" | Fitness comes from Zone 2 volume, not threshold efforts |
| "Rest weeks are for beginners" | Consistency beats intensity, always |
| "If I skip a session my fitness disappears" | Missed sessions are a feature of adult life, not a failure |
| "My easy runs feel easy" (HR says 165) | Their body knows more than their watch |

**The gap Zonna lives in:**
> They think they need more training. They actually need more restraint and a plan that bends with their life.

Every product decision, every piece of copy, every visual choice should reinforce this gap and resolve it for the user.

---

## Competitors, positioned honestly

| App | What they do well | Where Zonna wins |
|---|---|---|
| **Runna** | Polished UI, good plan generation, strong brand | Runna assumes you'll follow the plan as written; Zonna assumes you won't, and adapts. Runna has no point of view on effort — Zonna tells you when you're overcooking. Costs less. |
| **A free plan (magazine / PDF)** | Zero cost, simple | No adaptation, no feedback, no conscience. Skip a week and the plan doesn't know. |
| **Nothing (running on feel)** | Freedom, no app | "You've been running on feel for years. Has it worked? If not, maybe it's time to listen to someone else." |
| **Planzy** | Cited as a *design* reference, not a competitor | — |
| **Coopah** | Named by the founder; no internal contrast text exists yet | Needs a researched position statement |

**The edge:** none of them call the user out for overtraining, enforce zone discipline as a product idea, or reshape the plan when life intervenes. Zonna's edge is the *opinion* it has on the user's effort — not just the sessions it prescribes.

---

## Tone of Voice

Honest, slightly sarcastic, self-aware, encouraging without cringe.

**The voice has a name: Kit** (`BRAND.coachName`). Kit is the single AI coach persona — he appears via `<CoachByline />` (avatar + sparkle) on every AI-generated surface, and the voice rules below *are* Kit's voice. All coaching-prompt enforcement of this voice lives in `lib/ai/prompts/voiceRules.ts`. Never hardcode 'Kit' in components — reference `BRAND.coachName`.

- **Not a cheerleader.** Never over-celebrate. Never use exclamation marks to paper over ordinary moments.
- **Not harsh.** Dry ≠ cold. The app cares — it just doesn't perform caring.
- **Not vague.** "Nice work!" means nothing. "Kept it under control." means something.
- **One sentence.** Zonna voice responses are always one sentence. No paragraphs.

### Voice Examples

| Situation | Zonna says |
|-----------|-----------|
| Ran too fast | *"Bit keen. Ease it back."* |
| Perfect execution | *"There it is. Don't ruin it."* |
| Rest day | *"Do nothing. It helps."* |
| Post-run, good execution | *"Kept it under control."* |
| Session skipped | *"It happens. Pick it back up."* |
| First run of the plan | *"First one. Start easy."* |
| Fatigue logged as wrecked | *"Body's talking. Listen to it."* |

### What the voice is NOT

- No emojis in app copy (unless explicitly added by a product decision)
- No "Amazing!", "Great job!", "You crushed it!"
- No passive-aggressive guilt about missed sessions
- No false urgency ("You need to run today!")
- No fitness influencer language ("smash", "beast mode", "gains", "push through")
- No AI-sounding hedging ("It seems like...", "Based on your data...")

The canonical response matrix for session-type-aware coaching lives in `getReflectResponse()` in `DashboardClient.tsx` and must stay consistent with these guidelines.

### Punctuation — no em dashes (founder call, 2026-09-11)

**Do not use the em dash (`—`) in copy.** Extended site-wide from the rule the
comparison pages already carried. Use a colon, a comma, a semicolon or a full
stop. In almost every case the sentence reads better for it, which is the point.

| Instead of | Write |
|---|---|
| `That's not a mistake — it's the plan.` | `That's not a mistake. It's the plan.` |
| `a heart-rate source — an Apple Watch` | `a heart-rate source: an Apple Watch` |
| `the grey middle — medium-hard on everything — is` | `the grey middle, medium-hard on everything, is` |
| `Zonna — Plans to stop you overtraining` | `Zonna: Plans to stop you overtraining` |

**What is NOT banned** (scope settled by the founder 2026-09-22, `BRAND-EMDASH-APP-01`:
*"No em dash in text or spoken word. In descriptions for sessions it's ok. I just don't
want it in sentences."*):
- **En dashes (`–`) in ranges.** `6:30–7:30 /km`, `Zone 4–5`, `RPE 1–10`. These
  are correct typography and the engine emits them everywhere. Never strip them.
- **Code comments.** They are not copy, and mangling them costs legibility for
  no reader benefit.
- **Session descriptions.** The founder's explicit carve-out. The catalogue's
  prose about what a session *is* may use one.
- **A bare `—` as a no-value placeholder** (`{value ?? '—'}`). Typography, not a
  sentence, and replacing it with a word would be worse.
- **Invariant messages, AI prompt text and console logs.** No runner reads them.

⚠️ **This section never contained an "app-side exception", and `CLAUDE.md` claimed
it did for months** — the rule was site-wide, the guard was marketing-only, and the
doctrine, the doc and the check disagreed three ways until 2026-09-22. If you find
yourself citing an exception, cite the line.

**Enforced mechanically** on the app by `lib/marketing/noEmDashApp.test.ts` — every string
literal under `components/` and `app/dashboard/`, with each exemption carrying its reason,
because an exemption without one becomes a place to hide the next. ⚠️ **The raw literal count
was 544 and quoting it would have misled**; the runner-facing subset was **48 sentences
across 13 files**. And on marketing by `lib/marketing/noEmDash.test.ts`, which fails the
build on an em dash in any public marketing surface. A written style rule is not
a rule in this repo — see the canonical-host default, the config/principle sync
and the deload cadence, all of which drifted while a doc said they shouldn't.
When a new marketing page ships, add it to that test's `SURFACES` list.

**Currently out of scope: the app.** Engine session labels (`Easy run — Zone 2`,
`Base — easy start`, 30 of them) and 7 coach notes still use em dashes. Those
render in the product as well as on the plan pages, and the labels have a live
coupling — `catalogueRowFor()` falls back to matching `row.name` against
`session.label` for plans generated before `catalogue_id` was stamped, so
changing label text can break the join on legacy plans. Converting them is a
separate, deliberate change, not a copy edit.

### Correction Voice — "we got something wrong" (added 2026-08-06)

The second sanctioned multi-sentence exception. Zonna voice is one sentence; the post-run reframe is the other exception. This one exists because **the app will sometimes be wrong about the runner's data, and it is going to have to say so.**

Precedent: a user's Zone 2 ceiling was set 28 bpm too low from a bad max-HR reading, and every HR target in their plan was wrong for five days. There was no voice pattern for telling them, and no obvious way to write it without either under-explaining or grovelling.

**Structure — four sentences, in this order:**

| # | Job | Rule |
|---|---|---|
| 1 | **Name it, and say it's fixed** | Both halves in one line. Never lead with an apology; the runner wants to know the state, not the feeling |
| 2 | **Cause, mechanically** | What the app did and why it produced the wrong answer. No passive voice hiding the actor — "we set your ceiling from…", not "your ceiling was set from…" |
| 3 | **What is true now** | The corrected value, stated plainly |
| 4 | **Scope** | What else changed — usually "nothing" |

**Rules:**

- **Never install a memory the runner doesn't have.** Do not describe how the error felt to them ("every easy run has looked like you were pushing") — they may not have noticed, and inviting them to re-examine weeks of runs is a worse outcome than the error. State what was wrong, not what it did to their experience.
- **No apology performance.** "Sorry" once, or not at all. Never "we're really sorry", never an explanation of how seriously it's taken.
- **End on the reassuring clause.** It is the sentence they retain.
- **No compensation reflex.** Do not offer a trial extension or discount to soften a data correction — it signals the problem was commercial when it wasn't.
- **Founder-sent when the affected population is small enough to write to individually.** A system notification for a handful of users reads as evasion.

**Reference (the one that shipped):**

> **Your zones were wrong. They're fixed.**
>
> We set your Zone 2 ceiling from the highest heart rate Apple Health had on record. You'd never worn it for a hard effort, so the number was too low.
>
> Your ceiling is now 146. Your recent runs were in Zone 2 after all.
>
> Nothing else has changed.

Note what sentence 3 does: it reframes the runner's own history correctly ("your recent runs were in Zone 2 after all") without ever having told them it looked otherwise.

---

### Reframe Voice (POST-RUN-REFRAME-01)

The post-run reframe is the **only surface** where Zonna's voice extends beyond one sentence. It is also the only surface where Zonna gets to give the runner **the hug + the truth**, not just the truth. Read the structure carefully — the warmth lives in sentence 1, never the closer.

**Structure:**

| # | Sentence job | Register |
|---|---|---|
| 1 | **Acknowledge** — warmth-as-permission. Never invalidation, never cheerleading. | Warm. *"You're allowed a bad one."* / *"Hard week catching up."* / *"Don't take that to heart."* / *"You're not failing, even though it feels like it."* |
| 2 | **Cause** — name what the data actually says happened. | Specific, named. *"Tuesday was over your zone ceiling for most of the run."* Say how much of the run, in words; never a percentage "above" |
| 3 | **Progress** *(optional — include when evidence exists)* — where the work IS paying off. | Specific evidence. Trend / cohort / completion rate / RPE pattern / consistency claim. |
| 4 | **Anchor** — return to the goal at the right altitude. | Factual, not motivational. Race name + time-to-race when available; next session or rest day otherwise. |

**Length:** three sentences when no progress evidence is available, four when there is. **Never more than four.** The structure is the discipline; the warmth lives in sentence 1.

**Warmth-vs-cringe calibration:**

| Warmth-as-permission (good) | Warmth-as-cheerleading (bad) |
|---|---|
| *"You're allowed a bad one."* | *"You're crushing it!"* |
| *"Don't take that to heart."* | *"Don't give up!"* |
| *"You're not failing, even though it feels like it."* | *"You've got this!"* |
| *"Hard week catching up."* | *"What a workout!"* |

The line: permission grants the runner the right to feel what they feel. Cheerleading tells them how to feel.

**Good reframes:**

| Scenario · Tier | User said | Reframe |
|---|---|---|
| Long run felt awful · Tier A · has race | *"Worst long run in months. I can't do this."* | *"You're allowed a bad one — it isn't the verdict it feels like. Your Z2 HR on this distance has dropped 8 bpm since March, so the engine is getting stronger even when the legs aren't agreeing. The consistency over the last 6 weeks is exactly what you're building on. Twelve weeks to race day."* |
| Easy felt hard after big week · Tier B · has race | *"Why was that so hard? Embarrassing."* | *"Hard week catching up — not embarrassing, just real. You've logged 11 of the last 14 sessions and your easy-day RPE has trended down 3 weeks running — the work is doing its job underneath. The plan's working underneath the feeling. Eight weeks to your half."* |
| Tempo missed target · Tier A · has race | *"Missed by 5 seconds. The plan's wrong for me."* | *"Don't take that to heart — one tempo isn't the story. Five seconds off is execution, and three months ago this same effort would have been 18 seconds slower. The progression is real even when one session doesn't land. Six weeks to race day."* |

**Bad reframes (and why):**

| Reframe | Why it fails |
|---|---|
| *"You're doing amazing! Don't give up — every run counts toward your goal!"* | Cheerleading. Vague. Doesn't acknowledge what was said. Off-brand. |
| *"Based on your data, it seems like you may be experiencing some fatigue. Your average HR was 162 with a drift of 8%."* | AI hedging. Dumps numbers without re-framing. No acknowledgement. No warmth. |
| *"Your trend is great — push through, you've got this!"* (when `acuteChronicRatio` flags overload) | **Reframe-positive against a risk signal is harm.** The warning must surface instead. |
| *"Rough one. Tuesday ran hot. Hold the zone next session."* | Truth without warmth. Reads punitive after a spiral. The opener has to acknowledge before the data lands. |

**Hard rules:**

- **Risk flags trump reframe.** If `acuteChronicRatio` or HR-drift or any rule-engine flag indicates overload or undertraining-with-risk, the reframe is silent. The coaching warning surfaces instead.
- **Specific evidence is mandatory in sentence 2.** No reframe without one named data point — what actually happened on this run. Generic acknowledgement without evidence is the failure mode.
- **Warmth lives in sentence 1, never the closer.** The anchor is factual. No *"You've got this."* No *"Keep going."*
- **Graceful degradation across data tiers.** The reframe must work for users with no Strava and no HealthKit. Evidence sources fall back through a ladder:
  - **Tier A (full history):** numerical trend or cohort claims — *"Z2 HR 8 bpm lower than March"*
  - **Tier B (plan + RPE only):** pattern claims — *"3rd consecutive easy day you logged 'in control'"*
  - **Tier C (minimum data, new user):** structural anchors — *"Week 2 of base — body's still calibrating"*
  - **If no tier supports a positive reframe:** stay silent. Acknowledge only. Don't manufacture evidence.
- **Voice-anchor permitted only when there's no goal.** *"Hold the zone next session."* may stand as the anchor when the user has no race or goal set. It does NOT replace a goal anchor when one exists.
- **AIMark mandatory.** Every reframe carries the AI provenance glyph. This is model output and the runner deserves to know.

The reframe regression suite lives in `docs/canonical/reframe-golden-cases.md`. Prompt changes that break the golden suite are blocked.

---

### Adjustment Voice — Two-Layer Honesty (RESHAPE-FIX-WAVE2A)

When the engine proposes a plan adjustment, two surfaces share the runner's attention: the **prose** ("why we're changing your plan") and the **diff** ("what specifically changes day by day"). They follow different voice rules because they have different jobs.

| Layer | Job | Provenance | Voice rules |
|---|---|---|---|
| **Prose** (above) | Explain the WHY — the coaching reasoning, the trade-off, the context | AI (CoachByline + AIMark) | Honest, slightly sarcastic, self-aware, encouraging without cringe. 1-3 sentences. Numbers only from `trigger_detail`. **Never** describe the structural diff itself ("moved X to Y") — the diff component does that. **Never** make stability claims about anything in the diff. |
| **Diff** (below) | Enumerate the WHAT — per-day before/after, deterministic | Rule engine (no AIMark) | No prose voice — labels only. Day name + before-label + → + after-label. Strikethrough on the before. Highlight on the after. The runner reads it like a calendar, not coaching. |

**Why two layers:** the 2026-06-26 incident shipped an AI summary that said *"the 24km run and hard-easy rhythm stay intact"* while the engine had just moved the long run from Sunday to Tuesday. The runner saw only prose; the diff lived in the database. He confirmed without seeing what would happen. The prose lied. The diff would have caught it.

**Hard rules:**
- **AI prose carries AIMark. Rule-engine diff does not.** Mixing provenance on the same card destroys the signal — runners stop noticing the mark when it appears inconsistently.
- **The model is forbidden from enumerating the diff.** Prompt rule #5: *"If you find yourself writing 'moved X to Y,' delete it: the diff already shows that."*
- **The model is forbidden from making stability claims about anything in the diff.** Prompt rule #6: phrases like *"X stays intact"*, *"Y is preserved"*, *"Z remains"* are forbidden for any session appearing in the diff. Stability prose is reserved for sessions NOT in the diff.
- **A runtime validator backs the prompt rules.** `lib/coaching/diff/validateAiSummary.ts` rejects AI output that contradicts the diff and falls back to the rule-engine summary silently (ADR-006 hybrid generation pattern). False positives (rejecting a good summary) degrade to safe rule-engine prose. False negatives (passing a confabulation) re-create the incident — so the validator skews toward rejecting anything that *might* be lying.
- **A coaching-note-only adjustment renders prose without the diff.** Zone reminders, fatigue flags with no structural change — the strip auto-hides when there are no non-unchanged days. Appropriate; there's nothing structural to surface.

The diff strip lives in `components/shared/AdjustmentDiff.tsx`. The validator lives in `lib/coaching/diff/validateAiSummary.ts`. The pattern is documented in `ui-patterns.md` § PendingAdjustmentBanner.

---

## User-First Principle

**Every feature and every screen must be evaluated from the user's perspective before the technical one.**

Before building anything, ask:
1. What does the user need from this screen?
2. What is the one job this screen does?
3. What would make the user feel the app understands them?

Only then ask the technical question. If the technical approach would compromise the UX, the technical approach changes — not the UX.

This is a design gate, not a guideline.

---

## Visual Principles

### Core rules — TRANSFERRED to the Design Board, 2026-09-22

> ⚖️ **These rules are no longer brand doctrine.** *No popups · one job per screen / no
> dashboards, no noise · calm guidance, not alerts · restraint = progress · back arrow
> top-left · slide-up sheets · no red in the training UI* now live at
> **`docs/canonical/ux-principles.md` § Screen Design Principles**, which is their single
> owner, and are amendable by Design Board ruling (ADR-023).
>
> **They were written here, in `ux-principles.md`, in `CLAUDE.md` and in `ui-patterns.md`
> — four copies — and had already diverged.** `CLAUDE.md` had lost the
> destructive-confirmation exception to "no popups"; two copies had dropped *"empty means
> calm, not broken"*; and *"no red in the training UI"* existed only here. Ownership is
> now one file, and this one references it.
>
> **What brand still owns:** positioning, audience, competitor framing, the three locked
> taglines, `BRAND.voiceAnchor`, voice and tone, and the Correction / Reframe /
> Adjustment voices. See `docs/canonical/ownership-map.md`.

### What this looks like in practice

| Pattern | Zonna does | Zonna does NOT do |
|---------|-----------|------------------|
| Upgrade prompts | Contextual, inline, triggered by action | Banners, countdown timers, forced modals |
| Session feedback | Post-log reflect — calm, invited | Celebratory popups, confetti, toast stacks |
| Errors | Quiet inline text | Red alert boxes, modals |
| Empty states | Simple label explaining the state | Heavy illustration "onboarding" noise |
| Navigation | Persistent bottom nav, predictable | Deep nesting, hamburger menus |

---

## Design System Reference

The visual language is defined in full at:

- `app/globals.css` — the Warm Slate palette + type tokens; the single source of truth for all colour and typography (ADR-007)
- `docs/canonical/ui-patterns.md` — component anatomy, spacing, typography
- `docs/architecture/ADR-007-warm-slate-palette.md` + `ADR-008-single-theme-only.md` — the current design system (single light theme). System B and ADR-001's colour tokens are superseded; the token-as-single-source-of-truth *principle* is retained.

### Tokens added by the v3 design handoff (2026-09-21)

All in `app/globals.css`, which stays the single source of truth for colour and type.

| Token | Value | Job |
|---|---|---|
| ~~`--surface-moss-wash`~~ | ~~`#E7EDE4`~~ | 🔴 **REMOVED 2026-09-21, the day after it was added.** It framed the hero evidence card so the proof would read as evidence rather than another white box. The founder queried it on sight — *"the new graph card with the green shadow: not sure the site looks consistent with that"* — and he was right for a reason already written down: **W-08 had reduced this site to three grounds, each spent once, and this was a fourth**, used in exactly one place, and the only tinted surface anywhere. The frame is now the documented **inset** (`--bg-soft` + one hairline, `ProductStill`'s pattern): no new token, no new ground, same containment. ⚠️ **Do not reintroduce a tinted surface to make one card special.** If a card needs emphasis, it is an inset. |
| `--fs-verdict` | `clamp(52px, 8vw, 72px)` | The hero's minutes-above figure |
| `--fs-numeral` | `clamp(40px, 6vw, 56px)` | Proof figures, zone share |
| `--fs-numeral-lg` | `clamp(48px, 7vw, 64px)` | The price |
| `--fs-step` | `clamp(56px, 9vw, 88px)` | The 01 / 02 / 03 step markers |
| `--motion-draw` | `1.6s cubic-bezier(0.33,0,0.2,1)` | The trace's stroke draw-in |
| `--motion-crossfade` | `0.65s ease` | Trace state A ↔ B |
| `--motion-verdict` | `0.5s ease` | The number and Kit's line |
| `--motion-ui` / `--motion-fill` | `0.15s` / `0.2s ease` | Interactive state, colour fills |

⚠️ **The four numeral tokens are NOT part of the reading scale.** Nothing set at those sizes is read
as prose: they are a verdict, a proof figure, a step marker, a price. Keeping them separate from
`--fs-*` proper is what stops the reading scale drifting back toward nineteen values (`SITE-TYPE-01`).

⚠️ **Every motion token collapses to `0s` under `prefers-reduced-motion`,** in one `@media` block at
the end of `globals.css`, so a component that uses them cannot forget. The JS half is the
component's: the hero never starts its loop and leaves the card in its amber state.

### Three surfaces, and what the v3 handoff was NOT allowed to change

`components/marketing/Section.tsx` takes `surface="page | inset | dark"`. The homepage uses `page`
throughout and `dark` once. ⚠️ **It does not alternate bands, and `inset` is not a page ground** —
see `ui-patterns.md` § Section grounds (W-08). The v3 handoff asked for alternating warm bands, two
ink bands and a paper-grain overlay. All three had already been decided against, two of them the
same day, and all three were confirmed with the founder rather than assumed:

| The design asked for | The rule | Outcome |
|---|---|---|
| Alternating `#F3F0EB` / `#EDE9E1` bands | § Section grounds: *"The marketing site does not alternate band colours"* | **Declined.** One ground, one white spotlight, one dark close |
| Two full-bleed ink bands | § Dark Ground: *"Exactly one near-black section per marketing page"* (ADR-008) | **Declined.** One, at the close |
| A 3% paper-grain overlay | `W-11`, killed by the SLT 2026-09-21, unanimous, *"do not re-propose"* | **Declined** |

Enforced by `lib/marketing/sectionSurfaces.test.ts`.

### The CTA colour, and why it is not the handoff's

The handoff flags one deliberate deviation from the design system: its CTAs use `#5A7C5A` (4.62:1
with white) rather than `--moss` `#6B8E6B` (3.68:1, below AA), and asks that we either adopt it or
raise the label size, but *"don't silently revert to `#6B8E6B`"*.

We do neither, because the problem was already solved: **`--moss-strong` `#557055`** shipped the
same morning as `A11Y-CONTRAST-01` and measures **5.48:1** with white. Adding `#5A7C5A` beside it
would be a second dark moss for one job. The handoff's requirement is met and exceeded; its
specific hex is not adopted.

---

### Quick reference: banned values

| Banned | Reason |
|--------|--------|
| `#D4501A` (ember orange) | Old palette — fully retired |
| `#f5f2ee` (warm beige) | Old palette — fully retired |
| DM Mono | Old font — fully retired |
| DM Sans | Old font — fully retired |
| Any hardcoded hex in a component | Must come from CSS custom property in `globals.css` |
| Red in training UI | Implies danger; use amber or coral instead |

---

## Design Implications (from positioning)

These follow from the positioning above and override earlier preferences:

1. **The Today screen must deliver the "slow down" message in under 3 seconds.** Its hero line is the highest-leverage pixel real estate in the app.
2. **The pending adjustment card is a hero feature, not a utility.** It's the proof point for "the plan adapts to your life."
3. **The restraint stat ("78% in Zone 2") is the most distinctive moment in the weekly summary.** It's the counter-intuitive thing that sells the app. Don't bury it.
4. **The coach voice is the product.** Every instance of Kit's copy is a marketing asset — treat it as such.
5. **Data density should decrease, not increase.** Zonna wins by showing less than Runna or Garmin.
6. **Visual polish never overrides copy clarity.** If a layout pushes coach voice into 12pt muted grey, the layout is wrong.
7. **The free tier must feel honest** — a plan that works, not a crippled experience screaming "upgrade." The pitch is: *"you want the app to know you better."*

---

## Invariants

- Tone of voice must be consistent across app copy, coaching copy, empty states, error messages, and onboarding
- Visual rules are non-negotiable without a product decision logged in this file and in `CLAUDE.md`
- User-first principle is a design gate on every feature build — not a suggestion
- All new copy must be reviewed against the voice examples before shipping
