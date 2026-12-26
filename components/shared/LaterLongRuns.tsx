// ui-patterns § 10, *Changes to later weeks* (Design Board 2026-12-26): the long runs in later weeks a change also holds back.
// Every one is listed, with no expander, because the runner agrees only to what they can see. Rule-engine output: no AIMark.

import { labelChange, type LaterLongRun } from '@/lib/engine/client'
import { formatDate, type DistanceUnits } from '@/lib/format'
import { MICRO_LABELS } from '@/components/shared/microLabels'

export default function LaterLongRuns({ runs, units = 'km' }: { runs?: readonly LaterLongRun[]; units?: DistanceUnits }) {
  if (!runs?.length) return null
  const title = runs.length > 1 ? 'Later long runs' : 'Later long run'
  // The heading already says what they are, so the rows carry the size alone.
  const size = (label: string) => label.replace(/^long run /, '')
  return (
    <div style={{ marginTop: 'var(--space-3)', paddingTop: 'var(--space-3)', borderTop: '1px solid var(--coach-line)' }}>
      <div style={{ ...MICRO_LABELS.eyebrow, fontFamily: 'var(--font-ui)', color: 'var(--coach-ink)', marginBottom: 'var(--space-2)' }}>{title}</div>
      <div role="list" aria-label={title} style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
        {runs.map(r => {
          const [before, after] = labelChange(r.before, r.after, units).map(size)
          return (
            <div key={r.weekN} role="listitem" style={{ display: 'flex', alignItems: 'baseline', gap: 'var(--space-2)', fontFamily: 'var(--font-ui)', fontSize: '12px', lineHeight: 1.45 }}>
              <span style={{ ...MICRO_LABELS.eyebrow, minWidth: '48px', whiteSpace: 'nowrap', color: 'var(--coach-ink)' }}>{formatDate(r.date, 'short')}</span>
              <span style={{ color: 'var(--mute)', textDecoration: 'line-through', textDecorationColor: 'var(--coach-line-faint)' }}>{before}</span>
              <span aria-hidden="true" style={{ color: 'var(--mute)' }}>→</span>
              <span style={{ color: 'var(--warn-strong)', fontWeight: 600 }}>{after}</span>
            </div>
          )
        })}
      </div>
    </div>
  )
}
