// BASEBUILD-SHAPE-01 — print or re-baseline what a base-build ramp looks like (§116 Am. 13, condition 1).
//
//   npm run basebuild:shape              # print, against the baseline
//   npm run basebuild:shape -- --write   # re-baseline (ONLY with the reason in the commit)
//
// `measure:fitness` and `cohort:shape` never build a ramp. This does, from the board's two corpora; the gate is
// `lib/plan/baseBuildShape.test.ts`. Never run --write to turn a red test green: say which number moved and why.
import { writeFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { baseBuildShape } from '../lib/plan/baseBuildShape'

const PATH = join(__dirname, '..', 'lib', 'plan', '__fixtures__', 'baseBuildShapeBaseline.json')
const now = baseBuildShape()
if (process.argv.includes('--write')) {
  writeFileSync(PATH, JSON.stringify(now, null, 2) + '\n')
  console.log(`baseline written: ${PATH}`)
}
let base: Record<string, Record<string, number>> | null = null
try { base = JSON.parse(readFileSync(PATH, 'utf8')) } catch { base = null }
for (const corpus of ['cohort', 'design', 'capped'] as const) {
  console.log(`\n${corpus}:`)
  for (const [k, v] of Object.entries(now[corpus])) {
    const b = base?.[corpus]?.[k]
    console.log(`  ${k.padEnd(24)} ${String(b ?? '-').padStart(8)} → ${String(v).padStart(8)}${b != null && b !== v ? '   MOVED' : ''}`)
  }
}
