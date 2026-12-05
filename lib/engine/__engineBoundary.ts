// FREE — test support. ADR027-B7-PACKAGE-BOUNDARY.
//
// ONE OWNER for "what is the engine, and what does a file import", shared by `doors.test.ts` and
// `packageBoundary.test.ts`. Each had its own copy and the two already disagreed about an unresolvable
// specifier (code review, 2026-12-05). Add an engine directory here and both gates see it.
import ts from 'typescript'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { execSync } from 'node:child_process'

export const ROOT = join(__dirname, '..', '..')
export const ENGINE_DIRS = ['lib/plan/', 'lib/coaching/', 'lib/engine/'] as const
export const inEngine = (f: string) => ENGINE_DIRS.some(d => f.startsWith(d))

/** Tracked files only: a directory listing counts untracked scratch probes. */
export const tracked: readonly string[] = execSync('git ls-files', { cwd: ROOT, encoding: 'utf8' }).trim().split('\n')
const trackedSet = new Set(tracked)
export const isTracked = (f: string) => trackedSet.has(f)
export const source = (f: string) => readFileSync(join(ROOT, f), 'utf8')

/**
 * A specifier → the tracked file it names. `null` for a bare (library) specifier; `'?'` when it is a
 * path that resolves to nothing tracked, which a caller must treat as a finding, never as "no edge".
 */
export function resolveSpecifier(spec: string, from: string): string | null | '?' {
  let p: string
  if (spec.startsWith('@/')) p = spec.slice(2)
  else if (spec.startsWith('.')) {
    const parts = from.split('/').slice(0, -1)
    for (const s of spec.split('/')) { if (s === '.' || !s) continue; if (s === '..') parts.pop(); else parts.push(s) }
    p = parts.join('/')
  } else return null
  p = p.replace(/\.(tsx?|mjs|js)$/, '')
  for (const c of [p + '.ts', p + '.tsx', p + '/index.ts', p + '/index.tsx']) if (trackedSet.has(c)) return c
  return '?'
}

/**
 * Every module specifier a file names: `import`, `import type`, `export … from`, a bare `import 'x'`,
 * `import('x')` and `require('x')`. Read by the TypeScript scanner, so a specifier-shaped phrase inside
 * a string, a template or a comment is never read as an import, and nothing a regex mis-lexes can
 * blank the rest of the file.
 */
export function importSpecifiers(f: string): string[] {
  return ts.preProcessFile(source(f), true, true).importedFiles.map(x => x.fileName)
}
