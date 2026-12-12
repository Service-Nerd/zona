import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'

// POSTRUN-CHROME-01 (Design Board 2026-12-12). Bounded regions, never the whole file.
const SRC = readFileSync('app/dashboard/DashboardClient.tsx', 'utf8')
const region = (start: string, end: string) => {
  const a = SRC.indexOf(start); const b = SRC.indexOf(end, a + 1)
  if (a < 0 || b < 0) throw new Error(`region not found: ${start}`)
  return SRC.slice(a, b)
}
const POSTRUN = region('function PostRunScreen({', '{/* ── HOW DID IT FEEL?')
const FEEDBACK = region('export function RunFeedbackCard({', '{/* AI card — LLM-generated read of your run.')

describe('POSTRUN-CHROME-01 — the logged post-run screen', () => {
  it('the header mounts the session wash and mark, from its one owner', () => {
    expect(POSTRUN).toMatch(/<SessionHeaderWash color=\{getSessionColor\(/)
    expect(POSTRUN).toMatch(/className=\{`pinned-chrome pinned-chrome--over-wash/)
    expect(POSTRUN).toContain("isolation: 'isolate'")
  })
  it('no header text over the wash is --mute (it fails over any tint)', () => {
    // The header only: the body's linked-run row has its own opaque --bg-soft, so --mute there is not over the tint.
    const header = POSTRUN.slice(POSTRUN.indexOf('{/* ── HEADER'), POSTRUN.indexOf("padding: '16px 16px 0'"))
    expect(header).toContain('Run logged · W')
    expect(header).not.toContain("'var(--mute)'")
  })
  it('the score chip sits on the drift line when the zone row is hidden', () => {
    expect(FEEDBACK).toMatch(/const chipInline = hideZoneSignal && !!driftContext\?\.show && !isManual && score !== null/)
    expect(FEEDBACK).toMatch(/!isManual && score !== null && !chipInline && \(/)
    expect(FEEDBACK).toContain("margin: chipInline && !hrNotAvailable ? 0 : '10px 0 0'")
    expect(FEEDBACK).toMatch(/\{chipInline && <span style=\{\{ flexShrink: 0, margin: '-12px 0' \}\}>\{scoreChip\}<\/span>\}/)
  })
})

describe('POSTRUN-CHROME-01 — the share row is 8pt from the card and from what follows', () => {
  const SHARE = region('{/* POSTRUN-CHROME-01: the card and its share row are one unit', '{/* ── AI CARD')
  it('the card wrapper adds no margin of its own', () => {
    expect(SHARE).toMatch(/<div style=\{\{ padding: '0 24px' \}\}>\s*<SessionCompleteCard/)
  })
  it('the share row trims the column gap to 8pt above and below, never cancels it', () => {
    expect(SHARE).toContain("marginTop: 'calc(var(--space-2) - var(--space-3))', marginBottom: 'calc(var(--space-2) - var(--space-3))'")
    expect(SHARE).not.toContain('calc(-1 * var(--space-3))')
  })
})
