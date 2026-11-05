import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'

import { EASEL_HOME, readScreen, TOKEN_SETS_DIR, tokenSetPath, tokenSetsFor, type Project, type Screen } from './project'

const ROOT = join(import.meta.dir, '..')

// ---------------------------------------------------------------------------
// Icons: `<i data-icon="lucide:name" style="...">` gets the icon's SVG inlined.

const iconCache = new Map<string, string | null>()

// Lucide dropped its brand logos in 1.0, and pen.dev files still use them: src/icons keeps those.
const BRAND_ICONS = join(ROOT, 'src', 'icons')

export function brandIcons(): string[] {
  return readdirSync(BRAND_ICONS).map((f) => basename(f, '.svg'))
}

function iconSvg(library: string, name: string): string | null {
  const key = `${library}:${name}`
  if (iconCache.has(key)) return iconCache.get(key)!
  let svg: string | null = null
  if (library === 'lucide') {
    const path = [join(ROOT, 'node_modules', 'lucide-static', 'icons', `${name}.svg`), join(BRAND_ICONS, `${name}.svg`)].find(existsSync)
    if (path) {
      svg = readFileSync(path, 'utf8')
        .replace(/<!--[\s\S]*?-->/g, '')
        .replace(/\s(width|height)="24"/g, '')
        .replace(/\sclass="[^"]*"/, '')
        .replace('<svg', '<svg width="100%" height="100%" aria-hidden="true"')
        .trim()
    }
  }
  iconCache.set(key, svg)
  return svg
}

export function inlineIcons(html: string): string {
  return html.replace(/<i\b([^>]*?)\bdata-icon="([^"]+)"([^>]*)>\s*<\/i>/g, (match, before, ref, after) => {
    const [library, name] = ref.includes(':') ? ref.split(':', 2) : ['lucide', ref]
    const svg = iconSvg(library, name)
    if (!svg) return match
    const attrs = `${before}data-icon="${ref}"${after}`
    const styled = /\bstyle="/.test(attrs) ? attrs.replace(/\bstyle="/, 'style="display:inline-flex;') : `${attrs} style="display:inline-flex"`
    return `<i ${styled.trim()}>${svg}</i>`
  })
}

export function iconExists(ref: string): boolean {
  const [library, name] = ref.includes(':') ? ref.split(':', 2) : ['lucide', ref]
  return iconSvg(library!, name!) !== null
}

// ---------------------------------------------------------------------------
// Fonts: one stylesheet per project, from Google Fonts, cached on disk.

const FONT_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36'

async function fontCss(family: string): Promise<string> {
  const dir = join(EASEL_HOME, 'cache', 'fonts')
  const file = join(dir, `${family.replace(/[^a-z0-9]+/gi, '_')}.css`)
  if (existsSync(file)) return readFileSync(file, 'utf8')
  const enc = encodeURIComponent(family).replace(/%20/g, '+')
  const attempts = [
    `family=${enc}:ital,wght@0,100..900;1,100..900`,
    `family=${enc}:wght@100..900`,
    `family=${enc}:ital,wght@0,300;0,400;0,500;0,600;0,700;1,400`,
    `family=${enc}:wght@300;400;500;600;700`,
    `family=${enc}:ital@0;1`,
    `family=${enc}`
  ]
  for (const query of attempts) {
    try {
      const res = await fetch(`https://fonts.googleapis.com/css2?${query}&display=swap`, { headers: { 'user-agent': FONT_UA } })
      if (!res.ok) continue
      const css = await res.text()
      mkdirSync(dir, { recursive: true })
      writeFileSync(file, css)
      return css
    } catch {
      return `/* ${family}: offline */\n`
    }
  }
  const missing = `/* ${family}: not on Google Fonts; uses the installed font if any */\n`
  mkdirSync(dir, { recursive: true })
  writeFileSync(file, missing)
  return missing
}

export async function projectFontsCss(project: Project): Promise<string> {
  const families = project.config.fonts ?? []
  return (await Promise.all(families.map(fontCss))).join('\n')
}

// ---------------------------------------------------------------------------
// Tailwind: screens that use classes get the browser build, themed with the project tokens.

/** `@theme` entries mapping token custom properties to Tailwind's namespaces. */
export function tailwindTheme(project: Project, tokensCss?: string, sets: string[] = []): string {
  const path = join(project.dir, 'tokens.css')
  const sources = [tokensCss ?? (existsSync(path) ? readFileSync(path, 'utf8') : '')]
  for (const set of sets) if (existsSync(tokenSetPath(project, set))) sources.push(readFileSync(tokenSetPath(project, set), 'utf8'))
  if (!sources.some((s) => s.trim())) return ''
  const tokens = parseTokens(sources.join('\n'))
  const theme = new Map<string, string>()
  const add = (key: string, name: string) => {
    // A token already named like the theme key would point at itself; use its value instead.
    theme.set(key, key === `--${name}` ? tokens.root[name]! : `var(--${name})`)
  }
  for (const [name, value] of Object.entries(tokens.root)) {
    if (/^(#|rgb|hsl|oklch|oklab|color-mix|transparent)/i.test(value)) add(`--color-${name.replace(/^color-/, '')}`, name)
    else if (name === 'font' || (name.startsWith('font-') && !/^font-(size|weight)/.test(name))) {
      if (name !== 'font') add(`--font-${name.slice(5)}`, name)
    } else if (name.startsWith('radius-')) add(`--radius-${name.slice(7)}`, name)
    else if (/^(type|text)-/.test(name) && value.endsWith('px')) add(`--text-${name.replace(/^(type|text)-/, '')}`, name)
    else if (/^(space|spacing)-/.test(name) && value.endsWith('px')) add(`--spacing-${name.replace(/^(space|spacing)-/, '')}`, name)
    else if (name.startsWith('shadow-')) add(`--${name}`, name)
  }
  // The project's main family is Tailwind's default (font-sans, and the page's base font).
  const main = ['font-sans', 'font-primary', 'font-body', 'font', 'font-text', 'font-base'].find((n) => n in tokens.root)
  if (main && !theme.has('--font-sans')) add('--font-sans', main)
  return `@theme inline {\n${[...theme].map(([k, v]) => `${k}: ${v};`).join('\n')}\n}`
}

export interface Tokens {
  root: Record<string, string>
  themes: Record<string, Record<string, string>>
}

export function parseTokens(css: string): Tokens {
  const tokens: Tokens = { root: {}, themes: {} }
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '')
  for (const block of clean.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selector = block[1]!.trim()
    const target = selector === ':root' ? tokens.root : (tokens.themes[selector] ??= {})
    for (const decl of block[2]!.matchAll(/--([\w-]+)\s*:\s*([^;]+);?/g)) target[decl[1]!] = decl[2]!.trim()
  }
  return tokens
}

// ---------------------------------------------------------------------------

export interface RenderOptions {
  /** Theme values by axis, e.g. `{ mode: 'dark' }`. */
  theme?: Record<string, string>
  /** Tokens to use instead of the document's tokens.css (an older version of it). */
  tokensCss?: string
  /** For the viewer: show the screen at its own size with no page chrome. */
  embedded?: boolean
}

type RenderMeta = { name: string; width: number | null; height: number | null; tokens?: string[]; page?: string }

// In the lowest cascade layer, so Tailwind's utilities (layered too) and inline styles win.
const RESET = `@layer easel-reset{*,*::before,*::after{box-sizing:border-box;margin:0;padding:0;border:0 solid}
html,body{background:transparent}
body{width:max-content;min-width:0;-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility;font-family:var(--font-sans,system-ui),system-ui,sans-serif}
img,svg{display:block}
i[data-icon]{display:inline-flex;flex-shrink:0;line-height:0}
i[data-icon]>svg{width:100%;height:100%}}`

export function renderScreenHtml(project: Project, screen: Screen, options: RenderOptions = {}): string {
  const { meta, body } = readScreen(project, screen)
  return renderHtml(project, meta, body, options)
}

/** A full page for a screen's markup: tokens, fonts, icons inlined, Tailwind when it uses classes. */
export function renderHtml(project: Project, meta: RenderMeta, body: string, options: RenderOptions = {}): string {
  const usesTailwind = /\bclass="/.test(body)
  const defaults = Object.fromEntries(Object.entries(project.config.themes ?? {}).map(([axis, values]) => [axis, values[0] ?? '']))
  const themeAttrs = Object.entries({ ...defaults, ...options.theme })
    .filter(([, value]) => value)
    .map(([axis, value]) => ` data-theme-${axis.toLowerCase()}="${value.replace(/"/g, '')}"`)
    .join('')
  // Files are served from the folder the package sits in, so `../` (an imported .pen's images)
  // stays inside what the server serves.
  const pkg = encodeURIComponent(basename(project.dir))
  const base = `/p/${project.id}/files/${pkg}/`
  const v = assetVersion()
  // The body too, so a root sized in % (`width:100%`) resolves against the screen's width, not its content's.
  const width = meta.width ? `body{width:${meta.width}px}body>:first-child{width:${meta.width}px}` : ''
  const height = meta.height ? `body>:first-child{min-height:${meta.height}px}` : ''
  const sets = tokenSetsFor(project, meta).filter((set) => existsSync(tokenSetPath(project, set)))
  const tokens =
    (options.tokensCss !== undefined
      ? `<style>${options.tokensCss}</style>`
      : `<link rel="stylesheet" href="${base}tokens.css?v=${fileVersion(join(project.dir, 'tokens.css'))}">`) +
    sets.map((set) => `\n<link rel="stylesheet" href="${base}${TOKEN_SETS_DIR}/${encodeURIComponent(set)}.css?v=${fileVersion(tokenSetPath(project, set))}">`).join('')
  return `<!doctype html>
<html lang="en"${themeAttrs}>
<head>
<meta charset="utf-8">
<title>${escapeHtml(meta.name)}</title>
<base href="${base}">
<link rel="stylesheet" href="/p/${project.id}/fonts.css">
${tokens}
<style>${RESET}${width}${height}</style>
${usesTailwind ? `<script src="/_easel/tailwind.js?v=${v}"></script>\n<style type="text/tailwindcss">${tailwindTheme(project, options.tokensCss, sets)}</style>\n` : ''}<script src="/_easel/runtime.js?v=${v}"></script>
</head>
<body>
${inlineIcons(body)}
</body>
</html>`
}

function escapeHtml(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function fileVersion(path: string): string {
  if (!existsSync(path)) return '0'
  return createHash('sha1').update(readFileSync(path)).digest('hex').slice(0, 8)
}

let cachedAssetVersion: string | undefined
function assetVersion(): string {
  return (cachedAssetVersion ??= Date.now().toString(36))
}

export const TAILWIND_JS = join(ROOT, 'node_modules', '@tailwindcss', 'browser', 'dist', 'index.global.js')
export const RUNTIME_JS = join(ROOT, 'src', 'runtime', 'screen.js')
