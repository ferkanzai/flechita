/**
 * The platforms' own icon sets, beside Lucide:
 *
 * - `sf:<name>`: SF Symbols, iOS's. Read from this Mac's system catalogue by a small helper
 *   (src/native/sf-symbols.m, compiled on first use), cached as SVG in ~/.flechita/cache/sf.
 *   Weight from `data-weight` on the icon (ultralight … black, default regular).
 * - `material:<name>`: Material Symbols, Android's (Apache 2.0, from @material-symbols/svg-400).
 *   `material:` is the Outlined style, Android's default; `material-rounded:` and
 *   `material-sharp:` the others. `<name>-fill` is the filled version.
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { FLECHITA_HOME } from './project'

const ROOT = join(import.meta.dir, '..')

// ---------------------------------------------------------------------------
// SF Symbols

export const SF_WEIGHTS = ['ultralight', 'thin', 'light', 'regular', 'medium', 'semibold', 'bold', 'heavy', 'black'] as const

const SF_SOURCE = join(ROOT, 'src', 'native', 'sf-symbols.m')
const CORE_GLYPHS = '/System/Library/CoreServices/CoreGlyphs.bundle/Contents/Resources'
const sfMemory = new Map<string, string | null>()
let helper: string | null | undefined
let helperError = ''

/** Why SF Symbols are unavailable, or '' when they work. */
export function sfUnavailable(): string {
  sfHelper()
  return helperError
}

function sfHelper(): string | null {
  if (helper !== undefined) return helper
  if (process.platform !== 'darwin') {
    helperError = 'SF Symbols render only on macOS.'
    return (helper = null)
  }
  const hash = createHash('sha1').update(readFileSync(SF_SOURCE)).digest('hex').slice(0, 8)
  const bin = join(FLECHITA_HOME, 'cache', 'bin', `sf-symbols-${hash}`)
  if (!existsSync(bin)) {
    mkdirSync(join(FLECHITA_HOME, 'cache', 'bin'), { recursive: true })
    const built = Bun.spawnSync(['clang', '-O2', '-fobjc-arc', '-framework', 'Foundation', '-framework', 'CoreGraphics', SF_SOURCE, '-o', bin], { stderr: 'pipe' })
    if (built.exitCode !== 0) {
      helperError = `SF Symbols need the Xcode command line tools (xcode-select --install): ${built.stderr.toString().trim().split('\n')[0]}`
      return (helper = null)
    }
  }
  return (helper = bin)
}

function sfCacheFile(weight: string, name: string) {
  return join(FLECHITA_HOME, 'cache', 'sf', weight, `${name}.svg`)
}

/** Fetches every uncached symbol in one helper run. */
export function loadSfSymbols(refs: { name: string; weight: string }[]): void {
  const byWeight = new Map<string, Set<string>>()
  for (const { name, weight } of refs) {
    const key = `${weight}/${name}`
    if (sfMemory.has(key)) continue
    const file = sfCacheFile(weight, name)
    if (existsSync(file)) {
      sfMemory.set(key, readFileSync(file, 'utf8'))
      continue
    }
    if (!/^[a-z0-9.]+$/.test(name)) {
      sfMemory.set(key, null)
      continue
    }
    ;(byWeight.get(weight) ?? byWeight.set(weight, new Set()).get(weight)!).add(name)
  }
  if (byWeight.size === 0) return
  const bin = sfHelper()
  for (const [weight, names] of byWeight) {
    let found: Record<string, string | null> = {}
    if (bin) {
      const run = Bun.spawnSync([bin, String(SF_WEIGHTS.indexOf(weight as (typeof SF_WEIGHTS)[number]) + 1), ...names], { stderr: 'ignore' })
      try {
        found = JSON.parse(run.stdout.toString())
      } catch {}
    }
    for (const name of names) {
      const svg = found[name] ?? null
      sfMemory.set(`${weight}/${name}`, svg)
      if (svg) {
        mkdirSync(join(FLECHITA_HOME, 'cache', 'sf', weight), { recursive: true })
        writeFileSync(sfCacheFile(weight, name), svg)
      }
    }
  }
}

export function sfSymbol(name: string, weight = 'regular'): string | null {
  if (!(SF_WEIGHTS as readonly string[]).includes(weight)) weight = 'regular'
  loadSfSymbols([{ name, weight }])
  return sfMemory.get(`${weight}/${name}`) ?? null
}

let sfIndex: { name: string; words: string[] }[] | undefined

/** Every SF Symbol on this Mac with its search keywords, from the system catalogue. */
export function sfSymbolIndex(): { name: string; words: string[] }[] {
  if (sfIndex) return sfIndex
  const plist = (file: string) => {
    const path = join(CORE_GLYPHS, file)
    if (!existsSync(path)) return {}
    const run = Bun.spawnSync(['plutil', '-convert', 'json', '-o', '-', path])
    try {
      return JSON.parse(run.stdout.toString())
    } catch {
      return {}
    }
  }
  const names = Object.keys((plist('name_availability.plist') as { symbols?: Record<string, string> }).symbols ?? {})
  const search = plist('symbol_search.plist') as Record<string, string[]>
  return (sfIndex = names.map((name) => ({ name, words: (search[name] ?? []).map((w) => String(w).toLowerCase()) })))
}

// ---------------------------------------------------------------------------
// Material Symbols

const MATERIAL = join(ROOT, 'node_modules', '@material-symbols', 'svg-400')
export const MATERIAL_STYLES: Record<string, string> = { material: 'outlined', 'material-rounded': 'rounded', 'material-sharp': 'sharp' }

export function materialSymbol(library: string, name: string): string | null {
  const style = MATERIAL_STYLES[library]
  if (!style || !/^[a-z0-9_]+(-fill)?$/.test(name)) return null
  const path = join(MATERIAL, style, `${name}.svg`)
  if (!existsSync(path)) return null
  return readFileSync(path, 'utf8').replace(/\s(width|height)="48"/g, '').replace('<svg', '<svg fill="currentColor"')
}

let materialNames: string[] | undefined

export function materialSymbolNames(): string[] {
  return (materialNames ??= existsSync(join(MATERIAL, 'outlined'))
    ? readdirSync(join(MATERIAL, 'outlined'))
        .filter((f) => f.endsWith('.svg') && !f.endsWith('-fill.svg'))
        .map((f) => f.slice(0, -4))
    : [])
}
