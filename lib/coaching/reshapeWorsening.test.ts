// VERIFIER-DETAIL-CARRIES-VALUE-01: a reshape that makes a breach WORSE is refused on the gate's findings alone.
//
// The reshape fingerprint reads a finding's text (`reshapeIntroduced.ts`), so a magnitude finding must carry the
// value it measured: a deload 1 km over the week before and one 5 km over must not read alike. Until this item,
// most verifier findings carried a fixed phrase, and `classifyReshapeAcrossCheckers` asked the old checker instead.
//
// The equivalence arm (the old checker as the oracle: 274 gate-blind worsened pairs before this item, 0 after) went
// with the old checker at ADR-027 B8. What remains:
//   THE PHRASE REGISTER: every fixed-text finding in the verifier is listed here as a presence check (the same
//      text means the same breach). A new fixed phrase fails until someone decides it measures nothing.
//
// ⚠️ What it does not prove: that a value in a finding moves when the breach gets worse; the oracle that measured it is gone.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'


describe('VERIFIER-DETAIL-CARRIES-VALUE-01', () => {
  it('every fixed-text verifier finding is a registered presence check, and the register holds no stale phrase', () => {
    const src = readFileSync(join(process.cwd(), 'lib/engine/verifier/verifyPlan.ts'), 'utf8')
    // A phrase reaches a finding four ways: `detail: '…'`, either branch of `detail: c ? '…' : '…'`, and the first
    // string argument of a predicate's local helper (`f('…')`, `push('…')`, `push(w.n, '…')`). Code review found the
    // first cut read only the first, and three magnitude phrases had gone through `push`.
    const shapes = [
      /detail: '([^']*)'/g,
      /detail: (?!vs\()[^,}\n]*?\? '([^']*)' : '([^']*)'/g,
      /(?<![.\w])(?:f|push)\((?:[\w.!\[\] -]+, )?'([^']*)'/g,
      /(?<![.\w])(?:f|push)\([^'\n]*\? '([^']*)' : '([^']*)'/g,
      /(?<![.\w])(?:f|push)\([^'\n]*\? vs\([^\n]*?\) : '([^']*)'/g,
      /(?<![.\w])(?:f|push)\([^'\n]*\? '([^']*)' : vs\(/g,
      /\bcauses\.push\('([^']*)'\)/g,
    ]
    const fixed = new Set(shapes.flatMap(re => Array.from(src.matchAll(re), m => m.slice(1).filter((x): x is string => x != null))).flat())
    expect(fixed.size, 'read no phrases: unverified is never a pass').toBeGreaterThan(80)
    // Every causes.push call is a plain literal or a value-carrying template, so none escapes the shapes above.
    const causeCalls = Array.from(src.matchAll(/\bcauses\.push\(([^\n]*?)\)(?=;|$|\n)/gm), m => m[1])
    expect(causeCalls.length, 'a causes.push call the guard cannot read').toBe((src.match(/\bcauses\.push\(/g) ?? []).length)
    expect(causeCalls.filter(c => !/^'[^']*'$/.test(c) && !/^`[^`]*\$\{[^`]*`$/.test(c))).toEqual([])
    expect(Array.from(fixed).filter(d => !PRESENCE.has(d)).sort()).toEqual([])
    expect(Array.from(PRESENCE).filter(d => !fixed.has(d)).sort()).toEqual([])
  })
})

/** A finding that states a presence or an absence: two findings with this text in one week are the same breach,
 *  so it carries no value. Anything that compares a measured number with a bound uses `vs()` instead. */
const PRESENCE = new Set([
  'easy cue on a long run with a faster finish', 'easy long run without the cue for an overdo runner',
  'a race-week run beyond the shakeouts on a plan that is not time-targeted (§39 scope)',
  'the race-week easy run falls after a shakeout (§39 Am. 2)',
  'race-pace segment note missing', 'VO2 label, not VO2 work', 'VO2 session inside the re-entry window', 'Zone 2-3 long run with no segment pace',
  'a marked restoration week', 'a race-specific session', 'a zone with no target', 'an HR target',
  'anchored work step with no pace', 'beginner carrier day has no stride note',
  'blames volume for an injury cap', 'coming-back wording for a non-returning cause', 'compressed is not the OR of the split',
  'dateless benchmark discounted', 'dateless benchmark off the base rung', 'deload in build week 2', 'deload opens a phase',
  'distance with no duration', 'early onset for a runner who is not ready', 'early onset for an overdo runner',
  'easy label on a quality zone', 'effort terrain with no note', 'ends on a deload', 'final week does not contain the race date',
  'float not a ceiling', 'float not run', 'fresh return declared against the inputs', 'goal below easy, no note',
  'goal-paced step called threshold', 'hill strides the day after the long run', 'interval on a quality session',
  'listed week does not exist', 'long run with no distance or duration', 'longest long run is in base',
  'lost its minutes or its duration metric', 'meta age differs from the input', 'meta age with no input age',
  'named row, no stamp', 'no age and no assumption note', 'no difficulty_band', 'no float step', 'no hr_zone_method',
  'no interval', 'no pace target', 'no prep_time_status', 'no quality in a build or peak week', 'no quality on a time goal',
  'no quality', 'no rest day', 'no time trial', 'no tune-up callout', 'no zone', 'no §28-eligible stride carrier in the week',
  'note names another zone', 'note with no cause', 'progression step with a flat pace', 'quality with no pace and no effort',
  're-entry with no VO2 session and no note', 'repeats the previous taper quality', 'returning plan with no note',
  'run-walk with a volume-capped injury', 'scheduled after the race', 'second-half quality not at goal pace',
  'segment in a build long run', 'segment in an ultra long run', 'segment long run outside the build window',
  'segment on a finish goal', 'split flags not both stated', 'strides for an injured runner', 'strides the day after quality',
  'strides the day before the long run', 'strides with injury history', 'strides without the readiness gate',
  'three segment long runs in a row', 'threshold label, no threshold zone', 'time trial beside the long run',
  'time trial lost its instruction', 'tune-up beside a time trial', 'tune-up on a ramp-warned week', 'warned without its alternatives',
  'warned without its warning', 'withheld anchor reads comfortable', 'withheld anchor with no note',
  'zero distance and zero duration', 'zone against the pace',
  // Through a predicate's helper or a ternary (code review, 2026-12-06):
  'a decision with no benchmark', 'a goal-pace name', 'a marked week outside the window', 'a pace target',
  'a running week before the walk-run start ends', 'a running week that drops the run-walk pattern',
  'a session without its level or minutes', 'an unmarked window week', 'class disagrees with the shortfall flags',
  'constrained class reads comfortable', 'constrained plan reads comfortable', 'mixed levels',
  'no compression_classification', 'note with no stamp', 'shortfall declared, reads comfortable',
  'stamped short block with no note', 'the gap not named', 'warned plan not very demanding',
  'withheld with no decision record', 'the withholding not explained', 'goal pace still prescribed past the plan CV: race-pace session', 'race day opens at the withheld goal pace',
  'still rehearses goal pace: race-pace session', 'long-run finish off race pace: no segment pace',
  // Race-day causes, joined into one 'race day opening: …' finding:
  'note quotes goal pace', 'no opening pace', 'no race pace',
])
