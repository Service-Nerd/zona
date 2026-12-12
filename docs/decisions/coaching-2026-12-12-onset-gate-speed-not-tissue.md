# Coaching Board — ONSET-GATE-SPEED-NOT-TISSUE-01 (2026-12-12)

**Trigger:** founder's London dry run. Soft trigger that qualifies: it changes when the engine prescribes quality.
**Proposed change:** §89's early quality onset accepts an assessed-intermediate runner, not only an assessed-experienced one, when every other readiness arm holds.

## Conflict scan
- **§89 / ADR-021**: the gate lists *experienced intensity*. §89's own stated signal is *"DEMONSTRATED recent structured hard training, a tissue-readiness proxy, NOT self-image"*. The intensity arm reads VDOT > 50 or ≥ 55 km/wk, which measures speed and volume, not tissue conditioned by quality.
- **§79**: intensity governs timing. Unchanged in principle; this asks what evidence may stand in for it.
- **GATE-INTENSITY-OVERRIDE-01** (2026-12-06, Willy binding): a self-declaration must not unlock §89's veto. `recent_quality_training: 'regular'` is a wizard answer, i.e. a declaration.
- **§96 / §110** brakes (`overdo`, `avoid`): untouched.
- **§87** deload placement and the long-run progression: the prototype moved both (below).

## Evidence (prototype: the `experienced` arm bypassed, everything else kept; reverted)
| Measure | Today | Prototype |
|---|---|---|
| `cohort:shape` early onset | 4.2% | **8.3%** |
| every other `cohort:shape` rate | — | identical (maintenance 56.4, no-quality 17.4, peak 37.1, quality/build week 0.62) |
| `measure:fitness` never-builds (all four buckets) | 0 / 0 / 14.8 / 10 | identical |
| `measure:fitness` personas | — | only M4 moved: peak LR 29.5 → 30.0 km, net build 47% → 43% |
| London (51:40, `regular`, love) first quality | W7 | **W3** (Over-unders) |
| London side effects | — | recovery week moves to **W2**; long run **20 → 25 km (+25%)** W7 → W8; peak week 56 → 54, peak LR 30.5 → 29 |

The cell it opens: `regular` + 2+ yr + injury-free + assessed intermediate, 4,608 of 41,472 `cohortGrid` rows (11%), the same size as the cell already open.

## Seats
**Hutchinson (chair).** The premise holds. §89 says its signal is tissue readiness and then measures it with a race time; a 49-minute 10K runner doing intervals weekly is more conditioned to quality than a 41-minute runner who does none. The evidence for *loosening* is a wizard answer, though, and we have ruled on that twice.

**Seiler.** Six easy weeks for a runner who already tolerates a weekly session is not base building; it removes a stimulus they carry. At four days a week one session is 25% by count, inside §1. Supports.

**McMillan.** A runner who loves sessions and is told to wait seven weeks does them off-plan, unpaced and unrecorded. Supports, and would accept the declaration: assessed-intermediate, 2+ yr and injury-free already bound who can claim it.

**Willy.** My binding condition stands: a declaration does not unlock a veto. The arm may open on a **measured record**: quality sessions actually completed in the recent window, which the app holds. And the prototype's side effects do not ship: a +25% long-run step and a recovery week before the first session are each a known defect class.

**Sims.** He is 44; the masters bucket never-builds is unchanged at 14.8%. No objection, provided the built version is re-measured on the masters cell.

**Blagrove.** No objection from this seat.

## Recorded disagreement
McMillan would accept `recent_quality_training: 'regular'` on its own. Willy refuses: it is the declaration GATE-INTENSITY-OVERRIDE-01 rules out. **The chair sides with Willy.** McMillan moves if outcome data shows declared-`regular` runners complete early sessions at the same rate as recorded ones.

## Ruling: CORRECT WITH AMENDMENT
1. §89's intensity arm may be met by an **assessed-intermediate** runner with a **measured quality record**: at least `ONSET_RECORD_MIN_SESSIONS` (4) quality sessions completed in the last `ONSET_RECORD_WINDOW_WEEKS` (6). Never by the wizard answer alone. Every other arm is unchanged (`regular`, 2+ yr, no injury, not returning, no `overdo`/`avoid`).
2. The record is computed server-side from the runner's own completions and passed as a generator input; the engine stays pure (ADR-003).
3. Before it ships: no long-run step above the existing progression cap and no recovery week before the first quality week on this path. Re-measure `measure:fitness` (masters cell included) and `cohort:shape` on the built version.

## Artifacts at build
1. Principle: §89 amendment (the measured-record arm and why a declaration is not enough).
2. Numerics: `ONSET_RECORD_MIN_SESSIONS: 4`, `ONSET_RECORD_WINDOW_WEEKS: 6` in `GENERATION_CONFIG`.
3. Invariant: `INV-PLAN-EARLY-ONSET-GATED` extended: early onset for an assessed-intermediate runner requires the record ≥ the minimum.

**Not settled:** whether 4 in 6 is the right count (no outcome data); how a runner with no plan history (new to the app) can ever show a record.

## ⚠️ Correction, same day: the ruling's premise about declarations was wrong
Building it, I re-ran London with `user_declared_level: 'experienced'` (what the wizard sends when the runner picks that level) and `regular`: **first quality W3, the same plan as the prototype, recovery week in W2 and all.** GATE-INTENSITY-OVERRIDE-01 vetoes a declaration only over an assessed **beginner** (`levels.assessedIntensity !== 'beginner'`); over an assessed **intermediate**, a declared `experienced` binds intensity upward (§79) and already unlocks §89. So *"never by the wizard answer"* contradicts a live path, and the board ruled without knowing it. The W2 recovery week and the long-run step belong to that live early-onset path, not to the prototype. **Re-sitting needed** on one question: keep the declaration path, or require the measured record for it too.

## ⚠️ Second correction: the two "side effects" are ratified behaviour, not defects
- **Long run 20 → 25 km (W7 → W8):** §45 caps a long-run step at the GREATER of `LONG_RUN_PROGRESSION_CAP_PCT` (20%) and `LONG_RUN_PROGRESSION_CAP_ABS_KM` (5 km). +5 km is inside it. The ordinary plan has the same step (22.5 → 27.5, W11 → W12).
- **Recovery week in W2:** §87/§119 sitting 2 declared this cell infeasible (an early-onset base of two weeks leaves no legal slot), stamped as `short_opening_block_weeks` with the runner-facing `short_opening_block_note` and held by `INV-PLAN-SHORT-OPENING-BLOCK-DECLARED`.

Ruling point 3's "fix before it ships" is withdrawn: changing either is a doctrine change and would need its own sitting. Nothing stands between the founder and a W3 start through the wizard's Experienced level.
