// STRENGTH-ENGINE-01 — building one session and fitting it to 30/45/60 min (S10).
//
// 30 minutes must be a real session (McMillan): the packer drops accessories
// before it trims sets, and it never shortens rest, because rest is part of
// the dose for heavy work.

import { CATALOGUE_BY_ID, HEAVY_LEG_PATTERNS, PATTERN_REGION } from './catalogue'
import { STRENGTH_CONFIG as C } from './config'
import { plyoRestoreMinSets, prescribe, type DoseContext } from './prescription'
import { eligible, selectExercise, type SelectionContext } from './select'
import type { Block, BlockRole, Focus, Pattern, Prescription, SessionKind, StrengthNote } from './types'

interface Slot { pattern: Pattern; role: BlockRole; priority: number; light?: true }

/** S3 Am.2 (STRENGTH-CHOSEN-NO-LEGS-01, widened by STRENGTH-GENERAL-LEGS-01) — an upper session that replaces a leg session keeps light leg work, either focus. */
const LIGHT_LOWER: Slot[] = C.LIGHT_LOWER_PATTERNS.map((pattern, i) => ({ pattern, role: 'accessory', priority: 2 + i, light: true }))

const LOWER_RUNNING: Slot[] = [
  { pattern: 'plyometric', role: 'plyo', priority: 4 },
  { pattern: 'single_leg', role: 'main', priority: 1 },
  { pattern: 'hinge', role: 'main', priority: 1 },
  { pattern: 'calf', role: 'accessory', priority: 2 },
  { pattern: 'hip_abduction', role: 'accessory', priority: 3 },
]

/** Running and general share the lower body; general adds upper volume, never leg volume (ADR-024 rule 4). */
export const TEMPLATES: Record<Focus, Record<Exclude<SessionKind, 'mobility'>, Slot[]>> = {
  running: {
    full_body: [
      ...LOWER_RUNNING,
      { pattern: 'upper_pull', role: 'accessory', priority: 3 },
      { pattern: 'anti_rotation', role: 'core', priority: 2 },
      { pattern: 'upper_push', role: 'accessory', priority: 4 },
      { pattern: 'lateral_core', role: 'core', priority: 5 },
    ],
    lower_core: [
      ...LOWER_RUNNING,
      { pattern: 'squat', role: 'accessory', priority: 3 },
      { pattern: 'anti_rotation', role: 'core', priority: 2 },
      { pattern: 'lateral_core', role: 'core', priority: 4 },
    ],
    // No hip work here: a session titled "Upper body" carries what it says (Design Board,
    // STRENGTH-APP-01). Hip abductors are in every full-body and lower session.
    upper_core: [
      { pattern: 'upper_pull', role: 'main', priority: 1 },
      { pattern: 'upper_push', role: 'main', priority: 1 },
      { pattern: 'anti_rotation', role: 'core', priority: 2 },
      { pattern: 'anti_extension', role: 'core', priority: 2 },
      { pattern: 'upper_pull', role: 'accessory', priority: 3 },
      { pattern: 'lateral_core', role: 'core', priority: 4 },
    ],
  },
  general: {
    full_body: [
      ...LOWER_RUNNING.filter(s => s.role !== 'plyo'),
      { pattern: 'upper_push', role: 'main', priority: 1 },
      { pattern: 'upper_pull', role: 'main', priority: 1 },
      { pattern: 'anti_extension', role: 'core', priority: 2 },
      { pattern: 'anti_rotation', role: 'core', priority: 4 },
    ],
    lower_core: [
      ...LOWER_RUNNING.filter(s => s.role !== 'plyo'),
      { pattern: 'squat', role: 'accessory', priority: 3 },
      { pattern: 'anti_extension', role: 'core', priority: 2 },
      { pattern: 'lateral_core', role: 'core', priority: 4 },
    ],
    upper_core: [
      { pattern: 'upper_push', role: 'main', priority: 1 },
      { pattern: 'upper_pull', role: 'main', priority: 1 },
      { pattern: 'upper_pull', role: 'accessory', priority: 2 },
      { pattern: 'upper_push', role: 'accessory', priority: 3 },
      { pattern: 'anti_extension', role: 'core', priority: 2 },
      { pattern: 'anti_rotation', role: 'core', priority: 3 },
      { pattern: 'lateral_core', role: 'core', priority: 4 },
    ],
  },
}

const WARMUP_ORDER = ['marching_high_knees', 'leg_swings', 'hip_circles', 'glute_bridge_activation', 'band_walk_warmup', 'worlds_greatest_stretch', 'inchworm', 'ankle_rocks']
const POTENTIATE = ['goblet_squat_ramp', 'a_skip']
const MOBILITY_ORDER = ['hip_flexor_stretch', 'calf_stretch_wall', 'pigeon_stretch', 'thoracic_rotation', 'hamstring_floss', 'ninety_ninety']

function workSeconds(p: Prescription): number {
  const w = p.reps != null ? p.reps * C.SECONDS_PER_REP : p.seconds != null ? p.seconds : (p.contacts ?? 0) * C.SECONDS_PER_CONTACT
  return p.per_side ? w * 2 : w
}

/** Estimated session minutes. Supersets count rest once per round (S10), and once per SESSION wherever their halves
 *  sit (S10 Am. 6): a superset spanning the accessory and core blocks was charged once from each block. */
export function estimateMinutes(blocks: Block[], warmupMinutes: number): number {
  let s = warmupMinutes * 60
  const done = new Set<string>()
  for (const b of blocks) {
    if (b.role === 'warmup') continue
    for (const it of b.items) {
      if (it.superset) {
        if (done.has(it.superset)) continue
        done.add(it.superset)
        const pair = blocks.flatMap(x => x.items).filter(x => x.superset === it.superset)
        const sets = Math.max(...pair.map(x => x.sets))
        s += sets * (pair.reduce((a, x) => a + workSeconds(x), 0) + Math.max(...pair.map(x => x.rest_s))) + pair.length * C.TRANSITION_S
      } else {
        s += it.sets * (workSeconds(it) + it.rest_s) + C.TRANSITION_S
      }
    }
  }
  return Math.round(s / 60)
}

/** S1 Am.3 — what a session trains: its exercises outside the warm-up and cool-down, order ignored. */
export function trainingSignature(blocks: Block[]): string {
  return blocks.filter(b => b.role !== 'warmup' && b.role !== 'mobility').flatMap(b => b.items.map(i => i.exercise_id)).sort().join(',')
}

export interface BuiltSession {
  kind: SessionKind
  heavy_legs: boolean
  blocks: Block[]
  estimated_minutes: number
  notes: StrengthNote[]
}

export function buildMobilitySession(sel: SelectionContext): BuiltSession {
  const items = MOBILITY_ORDER
    .map(id => CATALOGUE_BY_ID.get(id)!)
    .filter(e => eligible(e, sel))
    .map(e => prescribe(e, 'mobility', { profile: sel.profile, phase: 'race_week', weekIndex: sel.weekIndex }))
  const blocks: Block[] = [{ role: 'mobility', items }]
  return { kind: 'mobility', heavy_legs: false, blocks, estimated_minutes: estimateMinutes(blocks, 0), notes: [] }
}

type ChosenSlot = { slot: Slot; item: Prescription }

/** S10 Am.5 — the session's main pairs: the i-th lower main lift with the i-th upper main lift, in slot order. */
function mainPairs<T extends ChosenSlot>(c: T[]): [T, T][] {
  const mains = c.filter(x => x.slot.role === 'main')
  const lower = mains.filter(x => PATTERN_REGION[x.slot.pattern] === 'lower')
  const upper = mains.filter(x => PATTERN_REGION[x.slot.pattern] === 'upper')
  return lower.slice(0, upper.length).map((lo, i) => [lo, upper[i]])
}

function partnerOf<T extends ChosenSlot>(c: T[], x: T): T | undefined {
  const pair = mainPairs(c).find(([a, b]) => a === x || b === x)
  return pair && (pair[0] === x ? pair[1] : pair[0])
}

/** S1 Am.3 — which slots a B varies. All of them first; fewer when the full swap will not fit the clock. */
export type VariantScope = 'all' | 'main' | 'support'

export function buildSession(kind: Exclude<SessionKind, 'mobility'>, sel: SelectionContext, dose: DoseContext, plyoAllowed: boolean, opts: { lightLower?: boolean; variantScope?: VariantScope } = {}): BuiltSession {
  const minutes = sel.profile.session_minutes
  const warmupMinutes = C.WARMUP_MINUTES[minutes]
  const notes: StrengthNote[] = []
  const used = new Set<string>()

  type Chosen = { slot: Slot; item: Prescription }
  let chosen: Chosen[] = []
  const template = TEMPLATES[sel.profile.focus][kind]
  // STRENGTH-GENERAL-LEGS-01 (Coaching Board 2026-10-19): both foci. General is "the same leg work, with more upper body".
  const slots = opts.lightLower && kind === 'upper_core' ? [...template, ...LIGHT_LOWER] : template
  for (const slot of slots) {
    if (slot.role === 'plyo' && !plyoAllowed) continue
    const lowerSlot = PATTERN_REGION[slot.pattern] === 'lower'
    // STRENGTH-KNEE-DOMINANT-01 — the single-leg slot carries the unilateral work; the hinge slot
    // is where the heaviest bilateral load lives (S6), so it does not prefer single-leg variants.
    const scope = opts.variantScope ?? 'all'
    const varies = scope === 'all' || (scope === 'main') === (slot.role === 'main')
    const ex = selectExercise(slot.pattern, { ...sel, variant: varies ? sel.variant : 0, preferUnilateral: sel.preferUnilateral && lowerSlot && slot.pattern !== 'hinge' }, used, slot.role === 'main')
    if (!ex) {
      if (slot.role === 'main') notes.push('pattern_unavailable')
      continue
    }
    used.add(ex.id)
    const item = prescribe(ex, slot.role, dose)
    chosen.push({ slot, item: slot.light ? { ...item, rir: Math.max(item.rir ?? 0, C.LIGHT_LOWER_RIR), light: true } : item })
  }

  // Light leg work is not heavy legs (S3 Am.2): a calf raise at RIR 3 beside a long run is what the board allowed.
  const isHeavy = (c: Chosen[]) => c.some(x => !x.slot.light && HEAVY_LEG_PATTERNS.includes(x.slot.pattern))
  // S10 Am.3 (STRENGTH-FULLBODY-NO-UPPER-01) — a full-body session's first upper movement is protected: it rides in
  // the core item's rest as a superset, trims to 2 sets after the main lifts do, and is the last accessory dropped.
  const protectedUpper = kind === 'full_body'
    ? chosen.find(c => c.slot.role !== 'main' && PATTERN_REGION[c.slot.pattern] === 'upper')?.slot ?? null
    : null
  // S3 Am.2 — likewise the first light leg item of a converted session: it is the week's only leg work on a
  // weekend pick beside a Sunday long run, so it is the last accessory dropped (S-LEGS-EVERY-WEEK).
  const protectedLight = chosen.find(c => c.slot.light)?.slot ?? null
  const isProtected = (s: Slot) => s === protectedUpper || s === protectedLight
  // S10 Am.5 — a shorter list done in rounds; the ramp set below stays a single set.
  const warmItems: Prescription[] = []
  const inSession = new Set(chosen.map(c => c.item.exercise_id))
  for (const id of WARMUP_ORDER) {
    if (warmItems.length >= C.WARMUP_ITEMS_PER_ROUND[minutes]) break
    const e = CATALOGUE_BY_ID.get(id)!
    if (e.same_as && inSession.has(e.same_as)) continue
    if (eligible(e, sel)) warmItems.push({ ...prescribe(e, 'warmup', dose), sets: C.WARMUP_ROUNDS[minutes] })
  }
  if (isHeavy(chosen)) {
    for (const id of POTENTIATE) {
      const e = CATALOGUE_BY_ID.get(id)!
      if (eligible(e, sel)) { warmItems.push(prescribe(e, 'warmup', dose)); break }
    }
  }

  const assemble = (c: Chosen[]): Block[] => {
    const order: BlockRole[] = ['plyo', 'main', 'accessory', 'core']
    const blocks: Block[] = [{ role: 'warmup', items: warmItems }]
    let tag = 0
    for (const role of order) {
      let items = c.filter(x => x.slot.role === role).map(x => ({ ...x.item }))
      if (role === 'main') {
        // S10 Am.5 — a lower main and an upper main go back to back, resting the longer of their two rests. Never two
        // lower lifts, and jumps are their own block, so never a heavy lift with a plyometric.
        const pairs = mainPairs(c)
        if (pairs.length) {
          const byId = new Map(items.map(i => [i.exercise_id, i]))
          const ordered: Prescription[] = []
          for (const [lo, up] of pairs) {
            const a = byId.get(lo.item.exercise_id)!, b = byId.get(up.item.exercise_id)!
            const t = String.fromCharCode(65 + tag++)
            a.superset = t; b.superset = t
            a.rest_s = b.rest_s = Math.max(a.rest_s, b.rest_s)
            ordered.push(a, b)
          }
          items = [...ordered, ...items.filter(i => !ordered.includes(i))]
        }
      }
      if (items.length) blocks.push({ role, items })
    }
    // Pair accessory and core work into non-competing supersets (S10 Am. 6): each unpaired item, in session order,
    // takes the FIRST later unpaired item of a different region, so a same-region neighbour never strands both.
    const pairable = blocks.filter(b => b.role === 'accessory' || b.role === 'core').flatMap(b => b.items)
    const region = (x: Prescription) => PATTERN_REGION[CATALOGUE_BY_ID.get(x.exercise_id)!.pattern]
    for (let i = 0; i < pairable.length; i++) {
      if (pairable[i].superset) continue
      const j = pairable.findIndex((x, k) => k > i && !x.superset && region(x) !== region(pairable[i]))
      if (j < 0) continue
      const t = String.fromCharCode(65 + tag++)
      pairable[i].superset = t; pairable[j].superset = t
    }
    return blocks
  }

  let blocks = assemble(chosen)
  let est = estimateMinutes(blocks, warmupMinutes)
  // Over budget, in S10's order: drop the lowest-priority accessory (always keeping one core
  // item), then trim main sets to 2. 🔴 STRENGTH-PLYO-BUDGET-01: jumps are NOT an accessory and
  // used to sit at priority 4, so every build week dropped them and only a deload (cut sets)
  // left room: one week of jumps in sixteen, and that one the lightest. They go LAST now.
  let droppedPlyo: Chosen | null = null
  while (est > minutes) {
    const coreCount = chosen.filter(c => c.slot.role === 'core').length
    const droppable = chosen
      .map((c, i) => ({ c, i }))
      .filter(({ c }) => c.slot.priority > 1 && c.slot.role !== 'plyo' && !isProtected(c.slot) && !(c.slot.role === 'core' && coreCount <= 1))
      .sort((a, b) => b.c.slot.priority - a.c.slot.priority || b.i - a.i)
    // A paired main counts only while its partner can also lose a set: a pair trims as one (S10 Am.5).
    const main = chosen.filter(c => c.slot.role === 'main' && c.item.sets > 2 && (partnerOf(chosen, c)?.item.sets ?? 3) > 2)
    const plyo = chosen.findIndex(c => c.slot.role === 'plyo')
    const upper = chosen.find(c => isProtected(c.slot) && c.item.sets > 2)
    if (droppable.length) {
      chosen = chosen.filter((_, i) => i !== droppable[0].i)
    } else if (main.length) {
      // A paired main trims with its partner: a superset runs as many rounds as its longer half (S10 Am.5).
      for (const c of [main[main.length - 1], partnerOf(chosen, main[main.length - 1])]) if (c) c.item = { ...c.item, sets: c.item.sets - 1 }
    } else if (upper) {
      upper.item = { ...upper.item, sets: upper.item.sets - 1 }
    } else if (chosen.some(c => c.slot === protectedUpper)) {
      // (the light leg item is never dropped this way: an upper session has no jumps to protect, and it is the leg work)
      // Re-sat 2026-10-19: last accessory out, but BEFORE the jumps. Measured at 30 min: keeping it cost the jumps in
      // 326 of 376 sessions and ran 277 sessions over the clock. The title then says what the session holds.
      chosen = chosen.filter(c => c.slot !== protectedUpper)
    } else if (plyo >= 0) {
      droppedPlyo = chosen[plyo]
      chosen = chosen.filter((_, i) => i !== plyo)
    } else {
      break
    }
    blocks = assemble(chosen)
    est = estimateMinutes(blocks, warmupMinutes)
  }
  // Under budget (a 60-minute session from a short template): add sets, then a
  // cooldown. Never in a taper or deload week, which are short on purpose, and
  // never on main lifts inside the technique block.
  if (dose.phase !== 'taper' && dose.phase !== 'deload') {
    const novice = dose.weekIndex < C.NOVICE_BLOCK_WEEKS[sel.profile.experience]  // strength weeks, not run weeks
    // STRENGTH-PEAK-FILL-01 — peak is "heavy and low volume" (S6): the fill step must not add
    // back the main set the peak cut removed. Accessories and core may still fill.
    const mainCap = novice ? 0 : dose.phase === 'peak' ? C.MAIN_SETS - C.PEAK_MAIN_SET_REDUCTION : C.MAIN_SETS_MAX
    const caps: Partial<Record<BlockRole, number>> = { main: mainCap, accessory: C.ACCESSORY_SETS_MAX, core: C.CORE_SETS_MAX }
    // Jumps dropped to fit come back FIRST if they now fit: otherwise the fill step spends the
    // room on another main set and the session ends under budget with no jumps (measured: 30-min
    // peak weeks, 26 of 30 minutes used).
    // A short session takes fewer sets of jumps rather than none, never below the S8 start dose.
    if (droppedPlyo) {
      const minSets = plyoRestoreMinSets(droppedPlyo.item)
      for (let sets = droppedPlyo.item.sets; sets >= minSets; sets--) {
        const trial = [...chosen, { ...droppedPlyo, item: { ...droppedPlyo.item, sets } }]
        const t = estimateMinutes(assemble(trial), warmupMinutes)
        if (t <= minutes) { chosen = trial; blocks = assemble(chosen); est = t; break }
      }
    }
    let grew = true
    while (est < minutes * C.FILL_TARGET && grew) {
      grew = false
      for (const role of C.FILL_ORDER as readonly BlockRole[]) {
        const c = chosen.find(x => x.slot.role === role && x.item.sets < (caps[role] ?? 0))
        if (!c) continue
        // A pair grows as one, or not at all: its halves keep the same sets (S10 Am.5). The first candidate per role, as
        // before pairing, so a session with no pair fills exactly as it did.
        const partner = partnerOf(chosen, c)
        if (partner && partner.item.sets !== c.item.sets) continue
        const grow = new Set([c, ...(partner ? [partner] : [])])
        const trial = chosen.map(x => (grow.has(x) ? { ...x, item: { ...x.item, sets: x.item.sets + 1 } } : x))
        const t = estimateMinutes(assemble(trial), warmupMinutes)
        if (t > minutes) continue
        chosen = trial; blocks = assemble(chosen); est = t; grew = true
        break
      }
    }
    if (est < minutes * C.FILL_TARGET) {
      const cool: Prescription[] = []
      for (const id of MOBILITY_ORDER) {
        const e = CATALOGUE_BY_ID.get(id)!
        if (!eligible(e, sel)) continue
        const next = [...blocks, { role: 'mobility' as BlockRole, items: [...cool, prescribe(e, 'mobility', dose)] }]
        const t = estimateMinutes(next, warmupMinutes)
        if (t > minutes) break
        cool.push(prescribe(e, 'mobility', dose)); est = t
        if (est >= minutes * C.FILL_TARGET) break
      }
      if (cool.length) blocks = [...blocks, { role: 'mobility', items: cool }]
    }
  }
  return { kind, heavy_legs: isHeavy(chosen), blocks, estimated_minutes: est, notes }
}
