import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { execSync } from 'child_process'
import DEBT from './__fixtures__/hardcodedUnitsDebt.json'

// PREF-SWEEP-01 — the mechanical half of "a unit preference must be honoured
// EVERYWHERE".
//
// ADR-015 makes `lib/format.ts` the sole owner of every distance and duration
// string a runner reads, and INV-PREF-001 says the runner's own km/miles choice
// reaches all of them. Both were doctrine with no check, and the drift they
// permit is invisible by construction: a `km` welded to an interpolated value
// renders perfectly, passes tsc, and is only wrong for the subset of users who
// chose miles — who are exactly the users least likely to be the one testing.
//
// ⚠️ WHAT THIS DETECTS, AND WHY IT IS THE SHAPE IT IS. It fires on a unit glyph
// written immediately after a template interpolation — `${km}km`, `${v} min`.
// That is deliberately narrow. It is the shape of every live site the
// PREF-SWEEP-01 inventory actually found, and a broader rule ("any string
// containing km") drowns in `distance_km` field names, config keys and prose —
// and a check that cries wolf gets deleted, which this repo has already
// recorded as equal to having no check at all.
//
// ⚠️ WHAT IT CANNOT SEE, stated because green here is not "no hardcoded units":
//   - a fixed label with no interpolation: `<span>km</span>`, 'Distance (km)'
//   - a unit chosen by a ternary the preference never reaches
//   - a unit inside a string the SERVER builds and the client only renders
//   - anything outside app/ components/ lib/plan/ lib/coaching/
// Those are found by reading, not by this regex. This gate stops the class it
// names from GROWING; it does not certify the class is empty.

// ⚠️ THE OPTIONAL SLASH IS PACE-UNITS-01, AND IT IS WHY THIS GATE MISSED A
// FIVE-MONTH DEFECT WHILE REPORTING CLEAN.
//
// A DISTANCE unit is written `${x}km`. A PACE unit is always written `${x}/km`,
// and the original pattern had no `/`, so it matched the first and could not
// see the second. Verified: it CAUGHT `${raceDistanceKm}km race` and MISSED
// `${formatPace(eFast)}–${formatPace(eSlow)} /km` — the actual line that baked
// km into 674 of 888 stored sessions.
//
// PREF-SWEEP-01 scanned `lib/plan/**`, which contains that line, and passed.
// **A census is only as wide as its pattern** — the same shape as the
// svg-bounded back-arrow scan that could not see `← Back` as a literal.
const UNIT_AFTER_INTERPOLATION = /\}\s*\/?\s*(km|mi|miles|mins?|hrs?|hours?|minutes?)\b/

/**
 * Known sites, each with the reason it is not a defect. Same debt-register
 * pattern as SWEEP-BASELINE-01: visible, non-growing, and a stale entry fails
 * just as loudly as a new violation.
 *
 * ⚠️ A REASON IS NOT A FIX. Two of these are unreachable code rather than
 * correct code, and nothing here schedules their removal.
 */
const BASELINE: ReadonlyArray<{ file: string; snippet: string; reason: string }> = [
  // ✅ `components/dashboard/QuitTab.tsx` CAME OFF THIS BASELINE on 2026-10-01
  //    (`QUIT-TAB-DEAD-01`): the component was deleted, so the debt was not paid down,
  //    it was removed along with the code that owed it. Its own reason said the exit
  //    condition — *"deleting the screen is its own decision"* — and the decision was
  //    taken. 🔴 The entry had already been corrected once for a pure RELOCATION, by the
  //    stale-entry arm; this is the second time that arm has forced this line to move.
  // ✅ UNITS-PROSE-01 DEBT PAID, NOT MOVED (2026-11-09, `NOTE-SURFACE-INERT-01`). The
  //    register held `ruleEngine.ts`'s old `Fresh-from-layoff start: …70% of your stated
  //    current weekly volume (${…} km vs ${…} km stated)…` verbatim. That copy was REWRITTEN
  //    (the Design Board refused its ratios under §18 rule 2), so the registered string no
  //    longer exists and the stale-entry arm caught it. **Register 55 → 54.**
  //    ⚠️ The replacement is baselined rather than re-registered, because the guard's own
  //    message says this register is closed to new entries — *"a debt that can grow is not a
  //    debt, it is a habit."*
  {
    file: 'lib/engine/planner/tendonOnset.ts',
    snippet: 'came back from the deload at ${before} km, above the ${pre.weekly_km} km week',
    reason:
      'DEVELOPER-FACING: a `meta.rule_adjustments` record (§89 Am. 2, ACHILLES-QUALITY-ONSET-01). Measured 2026-12-13: ' +
      'the field has two readers, `lib/plan/schema.ts` and the verifier, and no file under `app/` or `components/` ' +
      'names it. EXIT CONDITION: if a screen or a prompt ever renders `rule_adjustments`, these go through ' +
      '`formatDistance`, together with the V1 strings beside them in the UNITS-PROSE-01 register.',
  },
  {
    file: 'lib/engine/planner/tendonOnset.ts',
    snippet: 'Long run cut back to ${target} km',
    reason:
      'DEVELOPER-FACING: a `meta.rule_adjustments` record (§89 Am. 2, ACHILLES-QUALITY-ONSET-01). Measured 2026-12-13: ' +
      'the field has two readers, `lib/plan/schema.ts` and the verifier, and no file under `app/` or `components/` ' +
      'names it. EXIT CONDITION: if a screen or a prompt ever renders `rule_adjustments`, these go through ' +
      '`formatDistance`, together with the V1 strings beside them in the UNITS-PROSE-01 register.',
  },
  {
    file: 'lib/engine/planner/volumeQualitySplit.ts',
    snippet: 'held its long run for the first quality week (§89 Am. 2) and came back from the deload at ${before} km',
    reason:
      'DEVELOPER-FACING: a `meta.rule_adjustments` record (§89 Am. 2, ACHILLES-QUALITY-ONSET-01). Measured 2026-12-13: ' +
      'the field has two readers, `lib/plan/schema.ts` and the verifier, and no file under `app/` or `components/` ' +
      'names it. EXIT CONDITION: if a screen or a prompt ever renders `rule_adjustments`, these go through ' +
      '`formatDistance`, together with the V1 strings beside them in the UNITS-PROSE-01 register.',
  },
  {
    file: 'lib/engine/planner/volumeQualitySplit.ts',
    snippet: 'Trimmed its easy runs to ${r.after} km; long run and quality unchanged.',
    reason:
      'DEVELOPER-FACING: a `meta.rule_adjustments` record (§89 Am. 2, ACHILLES-QUALITY-ONSET-01). Measured 2026-12-13: ' +
      'the field has two readers, `lib/plan/schema.ts` and the verifier, and no file under `app/` or `components/` ' +
      'names it. EXIT CONDITION: if a screen or a prompt ever renders `rule_adjustments`, these go through ' +
      '`formatDistance`, together with the V1 strings beside them in the UNITS-PROSE-01 register.',
  },
  {
    file: 'lib/engine/planner/volumeQualitySplit.ts',
    snippet: 'delivered after §89 Am. 2 held its long run.',
    reason:
      'DEVELOPER-FACING: a `meta.rule_adjustments` record (§89 Am. 2, ACHILLES-QUALITY-ONSET-01). Measured 2026-12-13: ' +
      'the field has two readers, `lib/plan/schema.ts` and the verifier, and no file under `app/` or `components/` ' +
      'names it. EXIT CONDITION: if a screen or a prompt ever renders `rule_adjustments`, these go through ' +
      '`formatDistance`, together with the V1 strings beside them in the UNITS-PROSE-01 register.',
  },
  {
    file: 'lib/engine/planner/volumeQualitySplit.ts',
    snippet: 'to delivered volume (now ${deliveredKm} km), no rise past the last loading week',
    reason:
      'DEVELOPER-FACING: a `meta.rule_adjustments` record (§89 Am. 2, ACHILLES-QUALITY-ONSET-01). Measured 2026-12-13: ' +
      'the field has two readers, `lib/plan/schema.ts` and the verifier, and no file under `app/` or `components/` ' +
      'names it. EXIT CONDITION: if a screen or a prompt ever renders `rule_adjustments`, these go through ' +
      '`formatDistance`, together with the V1 strings beside them in the UNITS-PROSE-01 register.',
  },
  // ↪ RE-PATHED, not fixed (ADR027-B4Y-BUILD-PLAN, 2026-12-04): moved with `buildRulePlanOnce`'s body.
  {
    file: 'lib/engine/planner/buildPlan.ts',
    snippet: 'km rather than the ${input.current_weekly_km} km you are running now',
    reason:
      'CONVERTED AT RENDER, DEMONSTRATED IN BOTH SYSTEMS. `returning_runner_note` has exactly ' +
      'one render site — `planRationaleNotes`, wired 2026-11-09 — and that function runs ' +
      '`convertDistanceString(text, units)` on every note. Measured end to end: a km reader ' +
      'gets "Week 1 starts at 12 km rather than the 15 km you are running now"; a miles reader ' +
      'gets "7 mi rather than the 9 mi". ⚠️ So the weld is the INPUT to the converter, not ' +
      'copy that reaches a runner — which is why `formatDistance` at the producer would be ' +
      'wrong here: the engine has no reader and no units at generation time. ' +
      'EXIT CONDITION: if this note ever gains a second render site, that site must convert ' +
      'too, or this entry is false. ' +
      '⚠️ This snippet has already been corrected once by the stale-entry arm below, when the ' +
      'note was repointed from the volume CURVE to the delivered week — which is the arm doing ' +
      'its job, and the reason a baseline entry names a stable fragment rather than a whole line.',
  },
  {
    file: 'lib/engine/explain/planNoteTruth.ts',
    snippet: 'so this plan peaks at ${below(peakKm(plan), current)}km, ',
    reason:
      'CONVERTED AT RENDER, DEMONSTRATED IN BOTH SYSTEMS (B5-NOTE-TRUTH-WORDING-01, 2026-12-05). ' +
      '`volume_constraint_note` is in `META_NOTE_FIELDS` and reaches a runner only through ' +
      '`renderPlanProse(…, t => convertDistanceString(t, units))` (DashboardClient, GeneratePlanScreen). ' +
      'Measured: a miles reader gets "this plan peaks at 27 mi, below the 34 mi you run now". ' +
      'The engine has no reader and no units at generation time, so the weld is the converter INPUT. ' +
      '⚠️ Rounding to whole miles can make the two figures equal (38.9 km vs 39 km both read 24 mi); ' +
      'measured 0 of 287 corrected notes on the golden corpus, so the case is latent, not absent.',
  },
  {
    file: 'lib/engine/explain/planNoteTruth.ts',
    snippet: 'below the ${current}km you run now, rather than adding to it. ',
    reason:
      'CONVERTED AT RENDER, DEMONSTRATED IN BOTH SYSTEMS (B5-NOTE-TRUTH-WORDING-01, 2026-12-05). ' +
      '`volume_constraint_note` is in `META_NOTE_FIELDS` and reaches a runner only through ' +
      '`renderPlanProse(…, t => convertDistanceString(t, units))` (DashboardClient, GeneratePlanScreen). ' +
      'Measured: a miles reader gets "this plan peaks at 27 mi, below the 34 mi you run now". ' +
      'The engine has no reader and no units at generation time, so the weld is the converter INPUT. ' +
      '⚠️ Rounding to whole miles can make the two figures equal (38.9 km vs 39 km both read 24 mi); ' +
      'measured 0 of 287 corrected notes on the golden corpus, so the case is latent, not absent.',
  },
  {
    file: 'lib/engine/explain/planNoteTruth.ts',
    snippet: 'This plan peaks at ${below(peakKm(plan), current)}km, below the ${current}km you run now.',
    reason:
      'CONVERTED AT RENDER, DEMONSTRATED IN BOTH SYSTEMS (B5-NOTE-TRUTH-WORDING-01, 2026-12-05). ' +
      '`volume_constraint_note` is in `META_NOTE_FIELDS` and reaches a runner only through ' +
      '`renderPlanProse(…, t => convertDistanceString(t, units))` (DashboardClient, GeneratePlanScreen). ' +
      'Measured: a miles reader gets "this plan peaks at 27 mi, below the 34 mi you run now". ' +
      'The engine has no reader and no units at generation time, so the weld is the converter INPUT. ' +
      '⚠️ Rounding to whole miles can make the two figures equal (38.9 km vs 39 km both read 24 mi); ' +
      'measured 0 of 287 corrected notes on the golden corpus, so the case is latent, not absent.',
  },
  {
    file: 'lib/engine/explain/planNoteTruth.ts',
    snippet: 'Week 1 starts at ${Math.round(week1Km(plan))} km rather than the ${ret[2]} km you are running now, ',
    reason:
      'CONVERTED AT RENDER, DEMONSTRATED IN BOTH SYSTEMS (B5-NOTE-TRUTH-BOARD-01, 2026-12-05). ' +
      '`returning_runner_note` renders only through `planRationaleNotes`, which runs `convertDistanceString(text, units)` ' +
      '(the entry for buildPlan\'s fresh-return sentence above). Measured: a miles reader gets "Week 1 starts at 3 mi ' +
      'rather than the 9 mi you are running now, because your longest recent run is 1 mi". The weld is the converter INPUT.',
  },
  {
    file: 'lib/engine/explain/planNoteTruth.ts',
    snippet: 'because your longest recent run is ${lrRecent} km and the other runs stay shorter than the long run.',
    reason:
      'CONVERTED AT RENDER, DEMONSTRATED IN BOTH SYSTEMS (B5-NOTE-TRUTH-BOARD-01, 2026-12-05). ' +
      '`returning_runner_note` renders only through `planRationaleNotes`, which runs `convertDistanceString(text, units)` ' +
      '(the entry for buildPlan\'s fresh-return sentence above). Measured: a miles reader gets "Week 1 starts at 3 mi ' +
      'rather than the 9 mi you are running now, because your longest recent run is 1 mi". The weld is the converter INPUT.',
  },
  {
    file: 'components/training/PlanChart.tsx',
    snippet: '${w.long_run_hrs}hr',
    reason:
      'UNREACHABLE — PlanChart is imported by DashboardClient and never rendered. That import is ' +
      'the only reference to it in the whole tree.',
  },
  {
    file: 'components/marketing/PlanPage.tsx',
    snippet: '${s.distance_km} km',
    reason:
      'NO VIEWER — a public marketing page has no signed-in user and therefore no unit ' +
      'preference to honour. The sample plan is authored in km deliberately.',
  },
  {
    file: 'app/charity-runners/page.tsx',
    snippet: '${START.k5.weeklyKm}km',
    reason:
      'NO VIEWER — the same reason as PlanPage: a public marketing page about the published plans, which are ' +
      'authored in km (CHARITY-PLAN-PREREQ-01, Coaching Board 2026-10-29).',
  },
  {
    file: 'components/strava/StravaPanel.tsx',
    snippet: '${raceDistanceKm}km',
    reason:
      'ADMIN-ONLY — the Strava screen has no nav entry and is reachable by URL only (CLAUDE.md ' +
      'Active scope). Not a runner-facing surface.',
  },
  {
    file: 'components/strava/StravaPanel.tsx',
    snippet: '${(run.distance/1000).toFixed(2)}km',
    reason:
      'ADMIN-ONLY, and the value is raw Strava API metres shown as metres. Converting it would ' +
      "hide what the API actually returned, which is that screen's whole job.",
  },
  {
    file: 'lib/coaching/diff/validateAiSummary.ts',
    snippet: '${km}km session is stable',
    reason:
      'DEVELOPER-FACING — a validator rejection reason, read in logs and never rendered. Same ' +
      'class as the 58 invariants.ts violation messages the PREF-SWEEP-01 inventory separated out.',
  },
]

/**
 * DEVELOPER-FACING BY WHOLE FILE, not by line.
 *
 * Every string in these files is a violation message, an audit objection or a
 * harness label. They are read in logs, ops rows and test output and are never
 * rendered to a runner, so a unit preference has nothing to honour in them.
 * The PREF-SWEEP-01 inventory already separated 58 of `invariants.ts`'s out for
 * exactly this reason, and BASELINE carries an entry citing that ruling.
 *
 * ⚠️ VERIFIED BY READING, NOT BY FILENAME. Each was opened and its hits read
 * on 2026-09-23 — 25 of them, all of the form `message:` / `actual:` /
 * `expected:` / `detail:` on an objection record, plus one grid label. Listing
 * them individually would bury the entries that matter.
 *
 * ⚠️ THE COST IS NAMED: if a violation message ever becomes runner-facing, this
 * gate will not see it. That is a real hole, and it is preferred to a baseline
 * nobody can read.
 */
const DEVELOPER_FACING_FILES: ReadonlySet<string> = new Set([
  'lib/plan/invariants.ts',          // ~90 validatePlan() violation messages
  'lib/plan/planShapeInvariants.ts', // 11 — plan-arc invariant messages
  'lib/plan/baseBuildValidate.ts',   //  7 — §116 base-build validator messages
  'lib/plan/planQuality.ts',         //  6 — audit objection `detail` strings
  'lib/plan/useCaseEnvelope.ts',     //  1 — the measurement grid's case label
  // 🔴 ADR-027's L5, added 2026-11-28 WITH the population that first made them visible. These are
  // the ports of the three files already exempt above, for the identical reason: a verifier emits
  // `detail` strings read in logs and ops rows, never rendered to a runner.
  'lib/engine/verifier/verifyPlan.ts',     // 23 — rule_id `detail` strings; invariants.ts's port
  'lib/engine/verifier/verifyStrength.ts', //  3 — the same, for the strength verifier
  // ⚠️ `formulas.ts` is NOT violation messages and is exempt for a DIFFERENT, narrower reason: its
  // two band strings exist to be COMPARED against the producer's own band strings, which carry the
  // baked `/km` and are registered UNITS-PROSE-01 debt in `paceBands.ts`. A unit-converted copy
  // would stop matching — reason (3) of the register's own entry, from the checker's side. Its only
  // consumers are `verifyPlan.ts` and its own test; nothing renders them.
  'lib/engine/verifier/formulas.ts',       //  2 — comparison keys, not copy
])

function scan(): Array<{ file: string; line: number; code: string }> {
  // 🔴 `**/` DOES NOT MATCH A FILE DIRECTLY INSIDE THE DIRECTORY, and this gate
  // spent its whole life reporting clean on files it had never opened.
  //
  // MEASURED 2026-09-23: `git ls-files 'lib/plan/**/*.ts'` returns **ZERO**
  // files — `lib/plan` is flat, so every one of its **271** files, including
  // `ruleEngine.ts` where the `/km` bake lives, was outside the scan.
  // `lib/coaching/**/*.ts` returned 24 (its subdirectories) while missing
  // **122** at the top level. **393 files the header claimed to cover.**
  //
  // The flat and nested forms are BOTH listed now. `git ls-files` de-duplicates
  // across pathspecs, so the overlap costs nothing.
  //
  // ⚠️ This is the same class as the regex fix above and they compounded: the
  // pattern could not see a pace unit, AND the file list could not see the file
  // that wrote one. Either alone would have hidden PACE-UNITS-01.
  //
  // 🔴 AND IT HAPPENED AGAIN FOR A DIFFERENT REASON: `lib/engine/` WAS NEVER IN
  // THE POPULATION, SO THE ADR-027 STRANGLER HAD BEEN MOVING CODE OUT OF THIS
  // GATE, BRICK BY BRICK (2026-11-28, found by B4i).
  //
  // Every L3 brick deletes from `lib/plan/ruleEngine.ts` and writes to
  // `lib/engine/planner/`, which this scan did not glob — so ~1,500 moved lines
  // left the sweep silently, and the only reason anyone noticed is that ONE of
  // them was a registered debt site: §4's `${incrementKm} km` adjustment string
  // went with the pass, and the "every registered site still exists" arm fired.
  // ⚠️ **A fix would have fired the same arm, and a move is not a fix.** That arm
  // is the only thing standing between this gate and silent shrinkage, and it can
  // only see the moves that happen to carry registered debt.
  //
  // 📐 MEASURED on widening: **28 hits in `lib/engine/`** — 23 in
  // `verifier/verifyPlan.ts`, 3 in `verifier/verifyStrength.ts`, 2 in
  // `verifier/formulas.ts`. All three are exempt by whole file above, for the
  // reasons stated there; none was new debt. **The population was the defect, not
  // the tree.** Falsified: a bake planted in `lib/engine/planner/taperDepth.ts`
  // goes red, the same bake in a comment stays green, and reverting this glob
  // turns the re-pathed register entry red.
  // 🔴 AND IT HAPPENED AGAIN, EXACTLY AS THE PARAGRAPH ABOVE PREDICTED
  // (`ADR027-B7-PRESENTATION-OUT`, 2026-12-01). B7 step 1 moved six presentation and
  // copy modules out of `lib/plan`/`lib/coaching` into **`lib/ui/`**, which this scan
  // did not glob either — and one of them, `ceremonyLines.ts`, carries a REGISTERED
  // debt site, so the "every registered site still exists" arm fired for the second
  // time on the same cause. ⚠️ **That arm remains the only thing standing between this
  // gate and silent shrinkage, and it still only sees the moves that happen to carry
  // registered debt.** The five modules that moved WITHOUT a registered site left the
  // population in silence and nothing says so.
  //
  // 🔑 `lib/ui/` is where runner-facing COPY lives — `handoverCopy`, `planChangeCopy`,
  // `recoveryCardCopy`, `linkPickerCopy`, and now `weekVoice`, `ceremonyLines`,
  // `zoneTrace`, `kitReceipts`. A units sweep that cannot see the copy directory is
  // pointed at the wrong tree. 📐 MEASURED on widening: **1 hit, the re-pathed
  // `ceremonyLines.ts` entry already in the register** — no new debt.
  const files = execSync(
    "git ls-files 'app/*.ts' 'app/*.tsx' 'app/**/*.ts' 'app/**/*.tsx' " +
      "'components/*.ts' 'components/*.tsx' 'components/**/*.ts' 'components/**/*.tsx' " +
      "'lib/plan/*.ts' 'lib/plan/**/*.ts' 'lib/coaching/*.ts' 'lib/coaching/**/*.ts' " +
      "'lib/engine/*.ts' 'lib/engine/**/*.ts' 'lib/ui/*.ts' 'lib/ui/**/*.ts' " +
      // ADR027-B7-ANALYSIS-OUT (2026-12-05): the post-run read modules left lib/coaching for lib/analysis.
      "'lib/analysis/*.ts' 'lib/analysis/**/*.ts'",
    { encoding: 'utf8', cwd: process.cwd() },
  )
    .trim()
    .split('\n')
    .filter(f => f && !/\.test\.tsx?$/.test(f))
    // ⚠️ DEVELOPER-FACING BY WHOLE FILE, not by line. `invariants.ts` is 100%
    // violation messages read in logs and ops rows and never rendered to a
    // runner — the PREF-SWEEP-01 inventory already separated 58 of them out for
    // exactly this reason, and BASELINE carries one entry citing that ruling.
    // Listing ~90 of them individually would bury the entries that matter.
    //
    // ⚠️ THE COST IS NAMED: if a violation message ever becomes runner-facing,
    // this gate will not see it. That is a real hole and it is preferred to a
    // baseline nobody can read.
    .filter(f => !DEVELOPER_FACING_FILES.has(f))

  const hits: Array<{ file: string; line: number; code: string }> = []
  for (const file of files) {
    // ⚠️ Block-comment state, added 2026-09-21. The line check below skips
    // `//`, `*` and `/*` openers, which covers JSDoc and single-line comments
    // but NOT the CONTINUATION lines of a JSX `{/* ... */}` block, whose
    // middle lines start with ordinary prose.
    //
    // It caught a comment in `SameWeekTwice.tsx` that was explaining THIS RULE,
    // quoting the banned pattern in order to describe it. A guard that fires on
    // its own documentation is the same comment-read-as-code class this repo
    // hit four times in one day from the other direction, and the cost is
    // worse than a false negative: it teaches you to write around the guard.
    let inBlockComment = false
    readFileSync(file, 'utf8').split('\n').forEach((raw, i) => {
      const trimmed = raw.trim()
      const opens = /\{?\/\*/.test(raw) && !/\*\/\}?/.test(raw.slice(raw.search(/\{?\/\*/) + 2))
      if (inBlockComment) {
        if (/\*\/\}?/.test(raw)) inBlockComment = false
        return
      }
      if (opens) { inBlockComment = true; return }
      // A comment EXPLAINING the rule is not a second copy of it.
      if (trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*')) return
      const m = raw.match(UNIT_AFTER_INTERPOLATION)
      if (!m) return
      // `hours={h} mins={m}` is a JSX attribute list, not a unit glyph.
      const after = raw.slice((m.index ?? 0) + m[0].length)
      if (/^\s*=\{/.test(after)) return
      hits.push({ file, line: i + 1, code: trimmed })
    })
  }
  return hits
}

describe('PREF-SWEEP-01 — a unit glyph may not be welded to an interpolated value', () => {
  const hits = scan()

  it('🔴 no NEW hardcoded unit reaches a runner-facing surface', () => {
    const unexplained = hits.filter(
      h => !BASELINE.some(b => b.file === h.file && h.code.includes(b.snippet))
        && !DEBT.entries.some(d => d.file === h.file && d.code === h.code),
    )
    expect(
      unexplained.map(h => `${h.file}:${h.line}  ${h.code}`),
      "Render this through lib/format.ts (formatDistance / formatDuration) with the reader's " +
        'units, or — if it genuinely cannot reach a runner — add it to BASELINE with the reason. ' +
        'Do NOT add it to the UNITS-PROSE-01 debt register: that register is closed to new ' +
        'entries by design, and a debt that can grow is not a debt, it is a habit.',
    ).toEqual([])
  })

  // ── UNITS-PROSE-01, the debt register ────────────────────────────────────
  //
  // 62 producer-side sites that bake a unit into a string at GENERATION or
  // ANALYSIS time, where the reader's preference is not in scope. This is the
  // same architectural fact that made PACE-UNITS-01 unfixable at its producer:
  // by the time the app renders, there is no number left to convert.
  //
  // 🔴 THE MEASUREMENT IN THIS BLOCK WAS WRONG AND IS CORRECTED. It read:
  // "19 stored plans carry ZERO prose km... the class is REAL and currently
  // UNREALISED in production." The production query used `\d\s*km\b`, and in
  // **Postgres POSIX regex `\b` is a BACKSPACE CHARACTER, not a word boundary**
  // (`\y` is). It matched nothing and returned a clean zero.
  //
  // Re-measured with `\y`: **ALL 19 of 19 stored plans carry prose km** — 101 of
  // 888 sessions in runner-facing `coach_notes`, 16 of 19 plans in `meta.notes`.
  // A generated corpus agrees at **100% of 1,167 plans**.
  //
  // ⚠️ **A clean zero from a broken pattern is indistinguishable from a clean
  // zero from clean data**, and the wrong one was reported to the founder and
  // written into this register. Same class as the empty-file regression
  // comparison that reported success (2026-09-04).
  //
  // ⚠️ A DECLARED REASON IS NOT A FIXED PROBLEM. This register makes the debt
  // visible and stops it growing. Nothing here schedules its removal, and the
  // entry date is in the fixture so the age is always one line away.
  describe('UNITS-PROSE-01 debt register', () => {
    it('is CLOSED — it may shrink by fixing, never grow', () => {
      expect(DEBT.entries.length).toBeLessThanOrEqual(DEBT.count)
    })

    it('every registered site still exists — a stale reason is its own defect', () => {
      const gone = DEBT.entries.filter(d => !hits.some(h => h.file === d.file && h.code === d.code))
      expect(
        gone.map(d => `${d.file}  ${d.code}`),
        'This site no longer matches. If it was fixed, delete the entry from ' +
          'lib/__fixtures__/hardcodedUnitsDebt.json and lower `count` in the same commit.',
      ).toEqual([])
    })
  })

  it('every baselined entry still exists — a stale reason is its own defect', () => {
    // The register must shrink by FIXING, never by drifting out of date.
    const missing = BASELINE.filter(
      b => !hits.some(h => h.file === b.file && h.code.includes(b.snippet)),
    )
    expect(
      missing.map(b => `${b.file}  ${b.snippet}`),
      'This site no longer matches. If it was fixed, delete the BASELINE entry in the same commit.',
    ).toEqual([])
  })

  it('the scanner actually reaches the tree it claims to', () => {
    // Guards the failure mode where a bad glob returns nothing and the gate
    // reports a clean zero from an EMPTY scan (2026-09-04: a regression
    // comparison ran on two empty files and reported success).
    expect(hits.length).toBeGreaterThanOrEqual(BASELINE.length)
  })
})
