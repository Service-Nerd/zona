// npm run contract:run-record — renders docs/contracts/data/run-record.md from the declared contract and the code.
import { writeFileSync } from 'node:fs'
import { loadSources } from '@/lib/contracts/runRecordSources'
import { derive, renderMarkdown } from '@/lib/contracts/runRecordDerive'

export const RUN_RECORD_DOC = 'docs/contracts/data/run-record.md'
writeFileSync(RUN_RECORD_DOC, renderMarkdown(derive(loadSources())))
console.log(`wrote ${RUN_RECORD_DOC}`)
