// DATA-CONTRACT-RUNS-01 — the source files the run-record contract is derived from. Walked, never listed.
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs'
import { join } from 'node:path'

export const SOURCE_ROOTS = ['app', 'lib', 'components', 'packages']

export function loadSources(root = process.cwd()): Record<string, string> {
  const out: Record<string, string> = {}
  const walk = (rel: string) => {
    for (const name of readdirSync(join(root, rel))) {
      if (name === 'node_modules' || name === '__fixtures__' || name.startsWith('.')) continue
      const p = `${rel}/${name}`
      if (statSync(join(root, p)).isDirectory()) walk(p)
      else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) && !name.endsWith('.d.ts')) out[p] = readFileSync(join(root, p), 'utf8')
    }
  }
  for (const r of SOURCE_ROOTS) if (existsSync(join(root, r))) walk(r)
  return out
}
