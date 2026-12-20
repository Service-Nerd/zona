// DATA-CONTRACT-RUNS-01 — the DERIVED half of the run-record contract: who reads, writes and uses each field,
// computed from the code so it cannot drift. Pure: it takes the source files as a map and returns facts.
//
// ⚠️ TWO RULES FOR "USED BY", AND THE DIFFERENCE IS STATED IN THE DOC IT RENDERS:
//   - a field name that belongs to ONE table in `TABLE_COLUMNS` (e.g. `hr_bpm_histogram`) is traced through the
//     whole app: every file that names it is a user, wherever the row travelled to.
//   - a SHARED name (`avg_hr` is on three tables, `source` on many) is counted only in files that query this
//     table, because a repo-wide grep for `avg_hr` would credit run_analysis's readers to this table.
//   So a shared-name field used in a module that RECEIVES rows from a reader is not listed. That is the limit.

import { TABLE_COLUMNS } from './tableColumns'
import { RUN_RECORD_CONTRACT, RUN_RECORD_TABLES, RPC_WRITERS, type RunRecordTable, type FieldSpec, type Fill } from './runRecordContract'

export type Sources = Record<string, string>

/** Files excluded from "uses": the contract and the schema snapshot name every field by construction. */
export const CONTRACT_SELF = ['lib/contracts/runRecordContract.ts', 'lib/contracts/runRecordDerive.ts', 'lib/contracts/tableColumns.ts', 'lib/contracts/runRecordReality.ts']

const fromRe = (t: string) => new RegExp(`\\.from\\(\\s*['"\`]${t}['"\`]\\s*\\)`, 'g')

/** The text of the query chain that starts at `index`: the rest of that line, plus following lines that continue it with `.`. */
function chainAt(src: string, index: number): string {
  const lines = src.slice(index).split('\n')
  const out = [lines[0]]
  for (const l of lines.slice(1)) { if (/^\s*\./.test(l)) out.push(l); else break }
  return out.join('\n')
}

export function readersOf(files: Sources, table: string): string[] {
  return Object.keys(files).filter(f => !CONTRACT_SELF.includes(f) && fromRe(table).test(files[f])).sort()
}

export function writersOf(files: Sources, table: string): string[] {
  const out = new Set<string>()
  for (const [f, src] of Object.entries(files)) {
    if (CONTRACT_SELF.includes(f)) continue
    for (const m of Array.from(src.matchAll(fromRe(table)))) if (/\.(insert|upsert|update|delete)\(/.test(chainAt(src, m.index!))) out.add(f)
  }
  for (const r of Object.values(RPC_WRITERS)) if (r.table === table) out.add(r.file)
  return Array.from(out).sort()
}

/** A field name that appears in exactly one table of the schema snapshot. */
export function isDistinctive(field: string): boolean {
  return Object.values(TABLE_COLUMNS).filter(cols => (cols as readonly string[]).includes(field)).length === 1
}

export function usersOf(files: Sources, table: RunRecordTable, field: string): string[] {
  const word = new RegExp(`\\b${field}\\b`)
  const pool = isDistinctive(field) ? Object.keys(files).filter(f => !CONTRACT_SELF.includes(f)) : readersOf(files, table)
  return pool.filter(f => word.test(files[f])).sort()
}

export interface DerivedField { users: string[]; distinctive: boolean }
export interface DerivedTable { readers: string[]; writers: string[]; fields: Record<string, DerivedField> }

export function derive(files: Sources): Record<RunRecordTable, DerivedTable> {
  const out = {} as Record<RunRecordTable, DerivedTable>
  for (const t of RUN_RECORD_TABLES) {
    const fields: Record<string, DerivedField> = {}
    for (const f of Object.keys(RUN_RECORD_CONTRACT[t].fields)) fields[f] = { users: usersOf(files, t, f), distinctive: isDistinctive(f) }
    out[t] = { readers: readersOf(files, t), writers: writersOf(files, t), fields }
  }
  return out
}

const fillText = (fill: FieldSpec['fill']): string =>
  typeof fill === 'string' ? fill : Object.entries(fill as Record<string, Fill>).map(([s, v]) => `${s}: ${v}`).join('<br>')
const cell = (s: string) => s.replace(/\|/g, '\\|').replace(/\n/g, ' ')

/** The doc. Deterministic: same code in, same bytes out, so the test can tell when it is stale. */
export function renderMarkdown(d: Record<RunRecordTable, DerivedTable>): string {
  const L: string[] = []
  L.push('# Data contract: the run record')
  L.push('')
  L.push('> **GENERATED, do not edit.** Declared half: `lib/contracts/runRecordContract.ts`. Derived half (readers, writers, users): `lib/contracts/runRecordDerive.ts`, from the code. Regenerate with `npm run contract:run-record`. `lib/contracts/runRecordContract.test.ts` fails the build when this file is stale.')
  L.push('')
  L.push('**Checked against reality** by `npm run check:data-reality` (production, read-only), which the pre-push hook runs whenever a push touches a file listed here. Fill is judged on rows older than 48 hours, because heart rate can legitimately arrive late.')
  L.push('')
  L.push('**Fill:** `always` = a null is a defect · `never` = a value is a defect · `when_available` = depends on the device or an optional source; the rate is reported and the gap checks in `lib/contracts/runRecordReality.ts` say when missing means lost.')
  L.push('')
  L.push('**Used by:** a field whose name belongs to one table only is traced through every file. A name shared with other tables (`avg_hr`, `source`, `id`) is traced only in files that query this table, so a module that receives the row from a reader is not listed for it.')
  for (const t of RUN_RECORD_TABLES) {
    const c = RUN_RECORD_CONTRACT[t]
    L.push('')
    L.push(`## \`${t}\``)
    L.push('')
    L.push(c.meaning)
    L.push('')
    L.push(`**Writers (${d[t].writers.length}):** ${d[t].writers.map(w => `\`${w}\``).join(', ')}`)
    L.push('')
    L.push(`**Readers (${d[t].readers.length}):** ${d[t].readers.map(w => `\`${w}\``).join(', ')}`)
    L.push('')
    L.push('| Field | Format | Meaning | System of record | Transform | Fill | Produced in | Used by |')
    L.push('|---|---|---|---|---|---|---|---|')
    for (const [f, s] of Object.entries(c.fields)) {
      const u = d[t].fields[f]
      const users = u.users.filter(x => !s.producers.includes(x))
      L.push(`| \`${f}\` | ${cell(s.format)} | ${cell(s.meaning)} | ${cell(s.sor)} | ${cell(s.transform)} | ${fillText(s.fill)} | ${s.producers.map(p => `\`${p}\``).join('<br>')} | ${users.length ? users.map(p => `\`${p}\``).join('<br>') : '–'}${u.distinctive ? '' : ' *(readers only)*'} |`)
    }
  }
  L.push('')
  return L.join('\n')
}
