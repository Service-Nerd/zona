// HERO-SYMPTOM-H1-01: the H1 gave up the "running plans" search term, so the
// homepage <title> is now its only carrier. Aligning the title to the H1 would
// look like tidying and would lose the term silently.
//
// Not checked here: how the headline wraps. vitest has no layout engine; the
// measured widths are in docs/decisions/design-2026-12-24-hero-symptom-h1.md.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { BRAND } from '@/lib/brand'

const PAGE = readFileSync('app/page.tsx', 'utf8')

describe('homepage headline and title', () => {
  it('the H1 is the founder-locked line', () => {
    expect(BRAND.marketingH1).toBe('Training hard but not getting faster?')
  })

  it('the page title carries the search term the H1 does not', () => {
    const title = PAGE.match(/^  title: `([^`]*)`/m)?.[1]
    expect(title, 'homepage title not found').toBeDefined()
    expect(title).toMatch(/running plans/i)
  })
})
