import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync, unlinkSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'

/** Reuse an existing profile in place. Moving it would invalidate the sample's path-based history. */
export function profileDir(home: string): string {
  const current = join(home, '.flechita')
  const previous = join(home, '.easel')
  if (existsSync(current)) return current
  const files = ['recents.json', 'usage.db', 'settings.json', 'background.json', 'examples/field-notes.easel/manifest.json']
  return files.some((file) => existsSync(join(previous, file))) ? previous : current
}

export const FLECHITA_HOME = process.env.FLECHITA_HOME ?? process.env.EASEL_HOME ?? profileDir(homedir())
// Older agent sessions share a running server with new code after a checkout updates in place.
// Keep their internal health-check identifier for that profile until the user moves to a fresh one.
export const SERVER_ID = FLECHITA_HOME === join(homedir(), '.easel') ? 'easel' : 'flechita'
export const DEFAULT_PORT = Number(process.env.FLECHITA_PORT ?? process.env.EASEL_PORT ?? 4777)

/** Changes whenever Flechita's own code does, so a server left running from older code is replaced. */
export function codeVersion(): string {
  const hash = createHash('sha1')
  const walk = (dir: string, rel: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const path = join(dir, entry.name)
      if (entry.isDirectory()) walk(path, `${rel}/${entry.name}`)
      else hash.update(`${rel}/${entry.name}:${statSync(path).mtimeMs}`)
    }
  }
  walk(import.meta.dir, 'src')
  for (const file of ['GUIDE.md', 'package.json']) hash.update(String(statSync(join(import.meta.dir, '..', file)).mtimeMs))
  return hash.digest('hex').slice(0, 12)
}

/** The code this process was started with. */
export const CODE_VERSION = codeVersion()

export interface PageInfo {
  /** Folder under screens/ ('' for screens directly in it). */
  dir: string
  name: string
  /** Token sets (tokens/<name>.css) its screens get on top of tokens.css. */
  tokens?: string[]
}

export interface ProjectConfig {
  name: string
  /** Theme axes and their values; the first value of each axis is the default. */
  themes?: Record<string, string[]>
  /** Font families screens use; the server loads them from Google Fonts. */
  fonts?: string[]
  /** Page order and names; folders under screens/ that are not listed come after, by name. */
  pages?: PageInfo[]
  /** Click-through prototypes: named starting points; screens link on with data-goto. */
  flows?: Flow[]
  imported?: { from: string; at: string }
}

/** A named way through screens: where it starts. The links themselves live in the screens (`data-goto`). */
export interface Flow {
  name: string
  /** The id of the screen it starts at. */
  start: string
  description?: string
}

export interface ScreenMeta {
  id: string
  name: string
  x: number
  y: number
  /** A number, or null when the screen sizes to its content. */
  width: number | null
  height: number | null
  /** Token sets this screen gets on top of tokens.css, instead of its page's ([] for none). Absent: its page's. */
  tokens?: string[]
  /** The phone it is designed for (devices.ts): its safe areas and system chrome. Absent: none. */
  device?: string
}

export interface Screen extends ScreenMeta {
  /** Path under screens/, e.g. `onboarding/step-1.html`. */
  file: string
  /** The page (folder under screens/) it is on; '' for screens directly in screens/. */
  page: string
  mtime: number
}

/** An open design document: a `.flechita` package. */
export interface Project {
  id: string
  /** The package directory, `<name>.flechita`. */
  dir: string
  config: ProjectConfig
}

export const EXTENSION = '.flechita'
const LEGACY_EXTENSION = '.easel'
export const MANIFEST = 'manifest.json'

const HEADER = /^<!--\s*(?:flechita|easel)\s+(\{.*?\})\s*-->\s*\n?/

export function hasDocumentExtension(path: string): boolean {
  return path.endsWith(EXTENSION) || path.endsWith(LEGACY_EXTENSION)
}

export function documentName(path: string): string {
  return basename(path, path.endsWith(LEGACY_EXTENSION) ? LEGACY_EXTENSION : EXTENSION)
}

/** New documents use .flechita. Opening or initializing an existing design never renames or forks it. */
export function documentPath(parent: string, slug: string): string {
  const current = join(parent, slug + EXTENSION)
  const previous = join(parent, slug + LEGACY_EXTENSION)
  return !existsSync(current) && isDocument(previous) ? previous : current
}

/** An absolute path with symlinks resolved, so one directory always has one id. */
export function canonical(path: string): string {
  const absolute = resolve(path)
  try {
    // On Windows a caller can use an 8.3 alias while Git returns the long
    // directory name. Resolve through the OS before deriving a document ID.
    return process.platform === 'win32' ? realpathSync.native(absolute) : realpathSync(absolute)
  } catch {
    return absolute
  }
}

export function projectId(dir: string): string {
  return createHash('sha1').update(canonical(dir)).digest('hex').slice(0, 10)
}

export function isDocument(dir: string): boolean {
  return hasDocumentExtension(dir) && existsSync(join(dir, MANIFEST))
}

/** `.flechita` packages directly inside `dir`. */
function documentsIn(dir: string): string[] {
  try {
    return readdirSync(dir)
      .filter(hasDocumentExtension)
      .map((name) => join(dir, name))
      .filter(isDocument)
      .sort()
  } catch {
    return []
  }
}

/**
 * The documents for `start`: the package it is (or is inside), or the packages in it or its
 * `design/` folder, looking further up the tree when there are none.
 */
export function findDocuments(start: string): string[] {
  let dir = resolve(start)
  for (let up = dir; ; ) {
    if (isDocument(up)) return [canonical(up)]
    const parent = dirname(up)
    if (parent === up) break
    up = parent
  }
  for (;;) {
    const found = [...documentsIn(dir), ...documentsIn(join(dir, 'design'))]
    if (found.length) return found.map(canonical)
    const parent = dirname(dir)
    if (parent === dir) return []
    dir = parent
  }
}

/** The one document for `start`, or null; several are an error the caller explains. */
export function findDesignDir(start: string): string | null {
  return findDocuments(start)[0] ?? null
}

export function loadProject(dir: string): Project {
  const abs = canonical(dir)
  const config = JSON.parse(readFileSync(join(abs, MANIFEST), 'utf8')) as ProjectConfig
  return { id: projectId(abs), dir: abs, config }
}

/** Creates `<parent>/<name>.flechita` with a starter token set, or returns it if it exists. */
export function initProject(parent: string, name: string): Project {
  const dir = documentPath(parent, slugify(name))
  mkdirSync(join(dir, 'screens'), { recursive: true })
  if (!existsSync(join(dir, MANIFEST))) {
    const config: ProjectConfig = { name, themes: { mode: ['light', 'dark'] }, fonts: ['Inter'] }
    writeFileSync(join(dir, MANIFEST), JSON.stringify(config, null, 2) + '\n')
  }
  if (!existsSync(join(dir, 'tokens.css'))) writeFileSync(join(dir, 'tokens.css'), STARTER_TOKENS)
  return registerProject(dir)
}

export function saveConfig(project: Project, config: ProjectConfig): void {
  writeFileSync(join(project.dir, MANIFEST), JSON.stringify(config, null, 2) + '\n')
  project.config = config
}

const STARTER_TOKENS = `/* Design tokens. Every screen gets these; edit freely. Theme values override :root. */
:root {
  --background: #ffffff;
  --foreground: #0a0a0a;
  --muted: #f4f4f5;
  --muted-foreground: #71717a;
  --primary: #18181b;
  --primary-foreground: #fafafa;
  --border: #e4e4e7;
  --font-sans: "Inter";
  --radius-sm: 6px;
  --radius-md: 8px;
  --radius-lg: 12px;
}

[data-theme-mode="dark"] {
  --background: #0a0a0a;
  --foreground: #fafafa;
  --muted: #18181b;
  --muted-foreground: #a1a1aa;
  --primary: #fafafa;
  --primary-foreground: #18181b;
  --border: #27272a;
}
`

// ---------------------------------------------------------------------------
// Screens and pages

export function screensDir(project: Project): string {
  return join(project.dir, 'screens')
}

export function parseScreen(source: string): { meta: Partial<ScreenMeta>; body: string } {
  const match = HEADER.exec(source)
  if (!match) return { meta: {}, body: source }
  try {
    return { meta: JSON.parse(match[1]!), body: source.slice(match[0].length) }
  } catch {
    return { meta: {}, body: source.slice(match[0].length) }
  }
}

export function serializeScreen(meta: ScreenMeta, body: string, format: 'flechita' | 'easel' = 'flechita'): string {
  const header = JSON.stringify({
    id: meta.id,
    name: meta.name,
    x: meta.x,
    y: meta.y,
    width: meta.width,
    height: meta.height,
    ...(meta.tokens ? { tokens: meta.tokens } : {}),
    ...(meta.device ? { device: meta.device } : {})
  })
  return `<!-- ${format} ${header} -->\n${body.replace(/^\s*\n/, '')}${body.endsWith('\n') ? '' : '\n'}`
}

function readScreenFile(project: Project, file: string, page: string): Screen | null {
  const path = join(screensDir(project), file)
  let source: string
  let mtime: number
  try {
    source = readFileSync(path, 'utf8')
    mtime = statSync(path).mtimeMs
  } catch {
    // Deleted (or its worktree removed) between listing the folder and reading it.
    return null
  }
  const { meta } = parseScreen(source)
  const base = basename(file, '.html')
  return {
    file,
    page,
    mtime,
    id: meta.id ?? base,
    name: meta.name ?? base,
    x: meta.x ?? 0,
    y: meta.y ?? 0,
    width: meta.width ?? null,
    height: meta.height ?? null,
    ...(Array.isArray(meta.tokens) ? { tokens: meta.tokens.map(String) } : {}),
    ...(typeof meta.device === 'string' ? { device: meta.device } : {})
  }
}

// ---------------------------------------------------------------------------
// Token sets: tokens/<name>.css next to tokens.css. A page (or a screen) that names sets gets them
// on top of tokens.css, so one document can hold several design systems (an app and the styles
// it offers) while tokens.css stays the product's own.

export const TOKEN_SETS_DIR = 'tokens'

export function listTokenSets(project: Project): string[] {
  const dir = join(project.dir, TOKEN_SETS_DIR)
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((f) => f.endsWith('.css'))
    .map((f) => f.slice(0, -4))
    .sort()
}

export function tokenSetPath(project: Project, set: string): string {
  return join(project.dir, TOKEN_SETS_DIR, `${set}.css`)
}

/** The sets a screen gets: its own, else its page's. */
/** A screen's own sets ([] for none) win over its page's. */
export function tokenSetsFor(project: Project, screen: { tokens?: string[]; page?: string }): string[] {
  if (screen.tokens) return screen.tokens
  return project.config.pages?.find((p) => p.dir === screen.page)?.tokens ?? []
}

/** Changes whenever tokens.css or any token set does. */
export function tokensStamp(project: Project): string {
  const files = [join(project.dir, 'tokens.css'), ...listTokenSets(project).map((s) => tokenSetPath(project, s))]
  return files.map((f) => (existsSync(f) ? Math.round(statSync(f).mtimeMs).toString(36) : '0')).join('.')
}

/** Throws for sets that have no file, naming the ones there are. */
export function checkTokenSets(project: Project, sets: string[]): string[] {
  const known = listTokenSets(project)
  const missing = sets.filter((s) => !known.includes(s))
  if (missing.length) {
    throw new Error(
      `No token set ${missing.map((s) => `"${s}"`).join(', ')}. ${known.length ? `Sets: ${known.join(', ')}.` : 'There are none yet.'} Create ${TOKEN_SETS_DIR}/<name>.css in ${project.dir} first.`
    )
  }
  return sets
}

// Listing reads every screen's header; the server lists often, so it keeps the result until its
// file watcher says something changed (or the cache gets old, for processes without a watcher).
const screenCache = new Map<string, { at: number; screens: Screen[] }>()
let screenCacheTtl = 1000

export function setScreenCacheTtl(ms: number) {
  screenCacheTtl = ms
}

export function invalidateScreens(project: Project) {
  screenCache.delete(project.dir)
}

export function listScreens(project: Project, page?: string): Screen[] {
  const cached = screenCache.get(project.dir)
  const all = cached && Date.now() - cached.at < screenCacheTtl ? cached.screens : readScreens(project)
  if (!cached || all !== cached.screens) screenCache.set(project.dir, { at: Date.now(), screens: all })
  return page === undefined ? [...all] : all.filter((s) => s.page === page)
}

function readScreens(project: Project): Screen[] {
  const dir = screensDir(project)
  if (!existsSync(dir)) return []
  const screens: (Screen | null)[] = []
  const list = (path: string) => {
    try {
      return readdirSync(path, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))
    } catch {
      return []
    }
  }
  for (const entry of list(dir)) {
    if (entry.isFile() && entry.name.endsWith('.html')) {
      screens.push(readScreenFile(project, entry.name, ''))
    } else if (entry.isDirectory() && !entry.name.startsWith('.')) {
      for (const file of list(join(dir, entry.name))) {
        if (file.name.endsWith('.html')) screens.push(readScreenFile(project, `${entry.name}/${file.name}`, entry.name))
      }
    }
  }
  return screens.filter((s): s is Screen => s !== null)
}

/** The document's pages in order: the manifest's, then other folders, then loose screens. */
export function listPages(project: Project): (PageInfo & { screens: number })[] {
  const counts = new Map<string, number>()
  for (const s of listScreens(project)) counts.set(s.page, (counts.get(s.page) ?? 0) + 1)
  const pages: (PageInfo & { screens: number })[] = []
  const seen = new Set<string>()
  for (const p of project.config.pages ?? []) {
    if (seen.has(p.dir)) continue
    seen.add(p.dir)
    pages.push({ ...p, screens: counts.get(p.dir) ?? 0 })
  }
  for (const dir of [...counts.keys()].sort()) {
    if (seen.has(dir)) continue
    seen.add(dir)
    pages.push({ dir, name: dir ? humanize(dir) : 'Screens', screens: counts.get(dir)! })
  }
  return pages
}

function humanize(dir: string): string {
  const words = dir.replace(/[-_]+/g, ' ').trim()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/** A screen by path, file name, id or (case-insensitive) name, optionally within a page. */
export function findScreen(project: Project, ref: string, page?: string): Screen | undefined {
  const screens = listScreens(project, page)
  ref = ref.trim().replace(/^#/, '').replaceAll('\\', '/')
  const lower = ref.toLowerCase().replace(/\.html$/, '')
  return (
    screens.find((s) => s.file === ref || s.file === `${ref}.html` || s.id === ref) ??
    screens.find((s) => basename(s.file) === ref || basename(s.file) === `${ref}.html`) ??
    screens.find((s) => s.name.toLowerCase() === lower) ??
    screens.find((s) => s.file.replace(/\.html$/, '') === lower)
  )
}

/** The screen holding the element with this id (`data-id`, which pen imports keep). */
export function findElement(project: Project, id: string): Screen | undefined {
  return elementIn(project, id)?.screen
}

/** The screen holding an element id (`data-id`), and the id as written there; case is a fallback. */
export function elementIn(project: Project, id: string): { screen: Screen; id: string } | undefined {
  const wanted = id.trim().replace(/^#/, '')
  if (!/^[\w-]+$/.test(wanted)) return undefined
  const needle = `data-id="${wanted}"`
  const loose = new RegExp(`data-id="(${wanted})"`, 'i')
  const files = listScreens(project).map((screen) => {
    try {
      return { screen, html: readFileSync(join(screensDir(project), screen.file), 'utf8') }
    } catch {
      return { screen, html: '' }
    }
  })
  const exact = files.find((f) => f.html.includes(needle))
  if (exact) return { screen: exact.screen, id: wanted }
  for (const f of files) {
    const m = f.html.match(loose)
    if (m) return { screen: f.screen, id: m[1]! }
  }
}

export function readScreen(project: Project, screen: Screen): { meta: ScreenMeta; body: string } {
  const { meta, body } = parseScreen(readFileSync(join(screensDir(project), screen.file), 'utf8'))
  return { meta: { ...screen, ...meta } as ScreenMeta, body }
}

export function writeScreen(project: Project, file: string, meta: ScreenMeta, body: string): void {
  mkdirSync(dirname(join(screensDir(project), file)), { recursive: true })
  const format = project.dir.endsWith(LEGACY_EXTENSION) ? 'easel' : 'flechita'
  writeFileSync(join(screensDir(project), file), serializeScreen(meta, body, format))
  invalidateScreens(project)
}

export function deleteScreen(project: Project, screen: Screen): void {
  unlinkSync(join(screensDir(project), screen.file))
  invalidateScreens(project)
}

export function slugify(name: string): string {
  return (
    name
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 64)
      .replace(/-+$/g, '') || 'screen'
  )
}

/** A path under screens/ for a new screen called `name` on `page`. */
export function freeFileName(project: Project, name: string, page = ''): string {
  const taken = new Set(listScreens(project).map((s) => s.file))
  const prefix = page ? `${page}/` : ''
  const base = slugify(name)
  if (!taken.has(`${prefix}${base}.html`)) return `${prefix}${base}.html`
  for (let i = 2; ; i++) if (!taken.has(`${prefix}${base}-${i}.html`)) return `${prefix}${base}-${i}.html`
}

/** The page folder for a page given by folder or name, creating it in the manifest if new. */
export function resolvePage(project: Project, page: string | undefined): string {
  if (!page) return ''
  const pages = listPages(project)
  const found = pages.find((p) => p.dir === page) ?? pages.find((p) => p.name.toLowerCase() === page.toLowerCase())
  if (found) return found.dir
  const dir = slugify(page)
  const config = { ...project.config, pages: [...(project.config.pages ?? []), { dir, name: page }] }
  saveConfig(project, config)
  return dir
}

export function newId(taken?: Set<string>): string {
  for (;;) {
    const id = Math.random().toString(36).slice(2, 8)
    if (id.length === 6 && !taken?.has(id)) return id
  }
}

const ELEMENT_ID = /(?<![\w-])data-id=(["'])([^"'\s]+)\1/g

/**
 * A screen's html with new ids for the elements (`data-id`) whose id another screen holds, so an id
 * finds one screen. `file` is the screen's own file when it already has one.
 */
export function ownElementIds(project: Project, html: string, file?: string): { html: string; renamed: number } {
  const ids = new Set(Array.from(html.matchAll(ELEMENT_ID), (m) => m[2]!))
  if (ids.size === 0) return { html, renamed: 0 }
  const screens = listScreens(project)
  const taken = new Set(screens.map((s) => s.id))
  for (const s of screens) {
    if (s.file === file) continue
    for (const m of readFileSync(join(screensDir(project), s.file), 'utf8').matchAll(ELEMENT_ID)) taken.add(m[2]!)
  }
  const renames = new Map<string, string>()
  for (const id of ids) {
    if (!taken.has(id)) continue
    const fresh = newId(new Set([...taken, ...ids]))
    taken.add(fresh)
    renames.set(id, fresh)
  }
  return {
    html: html.replace(ELEMENT_ID, (attr, quote, id) => (renames.has(id) ? `data-id=${quote}${renames.get(id)}${quote}` : attr)),
    renamed: renames.size
  }
}

const escapeAttr = (value: string) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;')

/**
 * A screen's html with its root element's `data-id` and `data-name` following the header's when they
 * matched the header before. A root named something else ("Panel") is left alone.
 */
export function rootFollowsHeader(html: string, from: { id?: string; name?: string }, to: { id?: string; name?: string }): string {
  return html.replace(/^\s*<[a-zA-Z][\w-]*(?:[^>"']|"[^"]*"|'[^']*')*>/, (tag) =>
    tag.replace(/(?<![\w-])data-(id|name)=(["'])(.*?)\2/g, (attr, key: 'id' | 'name', quote, value) => {
      const next = to[key]
      const old = from[key]
      if (next === undefined || old === undefined || (value !== old && value !== escapeAttr(old))) return attr
      return `data-${key}=${quote}${escapeAttr(next)}${quote}`
    })
  )
}

/**
 * Gives every screen an id of its own, so the user can point an agent at one: screens without an
 * id in their header, and copies of a screen file (the newer copy gets a new id, and new ids for
 * the elements it copied). Returns the files it rewrote.
 */
export function ensureScreenIds(project: Project): string[] {
  const screens = listScreens(project)
  const files = new Set<string>()
  const seen = new Map<string, Screen>()
  for (const s of [...screens].sort((a, b) => a.mtime - b.mtime)) {
    const { meta } = parseScreen(readFileSync(join(screensDir(project), s.file), 'utf8'))
    if (!meta.id || seen.has(meta.id)) files.add(s.file)
    else seen.set(meta.id, s)
  }
  if (files.size === 0) return []
  const taken = new Set(screens.map((s) => s.id))
  for (const file of files) {
    const screen = screens.find((s) => s.file === file)!
    const { meta, body } = readScreen(project, screen)
    const id = newId(taken)
    taken.add(id)
    writeScreen(project, file, { ...meta, id }, ownElementIds(project, rootFollowsHeader(body, meta, { id }), file).html)
  }
  return [...files]
}

/** The gap screens keep from their neighbour in a row, so a new one lands in the page's columns. */
function usualGap(screens: Screen[]): number {
  const rows = [...screens].sort((a, b) => a.y - b.y || a.x - b.x)
  const counts = new Map<number, number>()
  rows.forEach((s, i) => {
    const next = rows[i + 1]
    if (next?.y !== s.y) return
    const gap = next.x - s.x - (s.width ?? 400)
    if (gap > 0) counts.set(gap, (counts.get(gap) ?? 0) + 1)
  })
  return [...counts].reduce((best, c) => (c[1] > best[1] ? c : best), [80, 0])[0]
}

/**
 * A free spot for a new screen on its page: right of `near` when given, else right of the screen
 * edited last, moved further right while it would overlap another screen.
 */
export function placeScreen(project: Project, width: number, height: number, near?: Screen, page = ''): { x: number; y: number } {
  const screens = listScreens(project, near?.page ?? page)
  if (screens.length === 0) return { x: 0, y: 0 }
  const anchor = near ?? screens.reduce((a, b) => (b.mtime > a.mtime ? b : a))
  const gap = usualGap(screens)
  let x = anchor.x + (anchor.width ?? 400) + gap
  const y = anchor.y
  const overlaps = (cx: number) =>
    screens.some(
      (s) =>
        cx < s.x + (s.width ?? 400) + gap &&
        cx + width + gap > s.x &&
        y < s.y + (s.height ?? 900) &&
        y + height > s.y
    )
  for (let i = 0; i < 500 && overlaps(x); i++) x += 40
  return { x, y }
}

// ---------------------------------------------------------------------------
// Recent documents: what the home screen lists and the server keeps an eye on.

const RECENTS = join(FLECHITA_HOME, 'recents.json')

interface Recent {
  path: string
  opened: string
}

function readRecents(): Recent[] {
  if (!existsSync(RECENTS)) return []
  try {
    return JSON.parse(readFileSync(RECENTS, 'utf8')) as Recent[]
  } catch {
    return []
  }
}

function writeRecents(recents: Recent[]) {
  mkdirSync(FLECHITA_HOME, { recursive: true })
  writeFileSync(RECENTS, JSON.stringify(recents.slice(0, 50), null, 2) + '\n')
}

/** Every recent entry as recorded, including documents that no longer exist (for cache cleanup). */
export function recentEntries(): { path: string; opened: string }[] {
  return readRecents()
}

export function registeredProjects(): (Project & { opened: string })[] {
  return readRecents()
    .filter((r) => isDocument(r.path))
    .map((r) => ({ ...loadProject(r.path), opened: r.opened }))
}

/** Remembers a document as recently used (opened, imported, or touched by an agent). */
export function registerProject(dir: string, touch = true): Project {
  const abs = canonical(dir)
  const recents = readRecents().filter((r) => canonical(r.path) !== abs)
  const previous = readRecents().find((r) => canonical(r.path) === abs)
  writeRecents([{ path: abs, opened: touch || !previous ? new Date().toISOString() : previous.opened }, ...recents])
  return loadProject(abs)
}

export function forgetProject(id: string): void {
  writeRecents(readRecents().filter((r) => projectId(r.path) !== id))
}

/** Documents found without being opened (another worktree's copy), so they can be shown by id. */
const discovered = new Map<string, string>()

export function discoverProject(dir: string): Project {
  const project = loadProject(dir)
  discovered.set(project.id, project.dir)
  return project
}

export function projectById(id: string): Project | undefined {
  const found = readRecents().find((r) => projectId(r.path) === id && isDocument(r.path))?.path ?? discovered.get(id)
  return found && isDocument(found) ? loadProject(found) : undefined
}

// ---------------------------------------------------------------------------
// Organizing: pages, and where screens sit

/** The section a screen belongs to: its name before " — " ("Onboarding — Step 1" → Onboarding). */
export function sectionOf(name: string): string {
  const m = /^(.+?)\s+[—–]\s+/.exec(name)
  return m ? m[1]!.trim() : ''
}

/** A page by folder or (case-insensitive) name. */
export function findPage(project: Project, page: string) {
  const pages = listPages(project)
  return pages.find((p) => p.dir === page) ?? pages.find((p) => p.name.toLowerCase() === page.toLowerCase())
}

function pageOrThrow(project: Project, page: string) {
  const found = findPage(project, page)
  if (!found) throw new Error(`No page "${page}". Pages: ${listPages(project).map((p) => p.name).join(', ')}`)
  return found
}

/** The manifest's page list, with every existing page in it, in the order shown. */
function pageList(project: Project): PageInfo[] {
  return listPages(project).map(({ dir, name, tokens }) => ({ dir, name, ...(tokens?.length ? { tokens } : {}) }))
}

/** Adds a page; `after` is a page to put it after (default: last). */
export function createPage(project: Project, name: string, after?: string): PageInfo {
  if (findPage(project, name)) throw new Error(`There is already a page "${name}".`)
  const taken = new Set(listPages(project).map((p) => p.dir))
  let dir = slugify(name)
  for (let n = 2; taken.has(dir) || dir === ''; n++) dir = `${slugify(name)}-${n}`
  // No folder yet: git does not keep empty ones, so the manifest alone holds an empty page, here
  // as in every checkout. The folder comes with the first screen.
  const pages = pageList(project)
  const at = after ? pages.findIndex((p) => p.dir === pageOrThrow(project, after).dir) + 1 : pages.length
  pages.splice(at, 0, { dir, name })
  saveConfig(project, { ...project.config, pages })
  return { dir, name }
}

/** Renames a page (its name; the folder stays, so file paths and git history do too) and/or moves it. */
export function updatePage(project: Project, page: string, changes: { name?: string; position?: number; tokens?: string[] }): PageInfo {
  const target = pageOrThrow(project, page)
  const pages = pageList(project)
  const i = pages.findIndex((p) => p.dir === target.dir)
  const tokens = changes.tokens ?? pages[i]?.tokens
  const entry: PageInfo = { dir: target.dir, name: changes.name ?? target.name, ...(tokens?.length ? { tokens } : {}) }
  pages.splice(i, 1)
  const at = changes.position === undefined ? i : Math.max(0, Math.min(pages.length, changes.position - 1))
  pages.splice(at, 0, entry)
  saveConfig(project, { ...project.config, pages })
  return entry
}

/** Moves a screen to another page, placed next to `near` or after the page's last screen. */
export function moveScreen(project: Project, screen: Screen, page: string, near?: Screen): Screen {
  const dir = page === '' ? '' : pageOrThrow(project, page).dir
  if (dir === screen.page && !near) return screen
  const { meta, body } = readScreen(project, screen)
  const file = dir === screen.page ? screen.file : freeFileName(project, basename(screen.file, '.html'), dir)
  const spot = placeScreen(project, meta.width ?? 400, meta.height ?? 900, near, dir)
  writeScreen(project, file, { ...meta, x: spot.x, y: spot.y }, body)
  if (file !== screen.file) deleteScreen(project, screen)
  return findScreen(project, file)!
}

/** Deletes a page; its screens move to `moveTo` first, or the page must be empty. */
export function deletePage(project: Project, page: string, moveTo?: string): number {
  const target = pageOrThrow(project, page)
  const screens = listScreens(project, target.dir)
  if (screens.length && moveTo === undefined) {
    throw new Error(`"${target.name}" has ${screens.length} screen${screens.length === 1 ? '' : 's'}. Pass move_to (a page) to move them first, or delete them.`)
  }
  const destination = moveTo === undefined ? '' : moveTo === '' ? '' : pageOrThrow(project, moveTo).dir
  if (screens.length && destination === target.dir) throw new Error('move_to must be another page.')
  for (const s of screens) moveScreen(project, s, destination)
  if (target.dir) rmSync(join(screensDir(project), target.dir), { recursive: true, force: true })
  const pages = pageList(project).filter((p) => p.dir !== target.dir)
  saveConfig(project, { ...project.config, pages })
  invalidateScreens(project)
  return screens.length
}

export interface ArrangeOptions {
  /** 'section': a row per section (name before " — "); 'name': one flow sorted by name; 'grid': keep order, wrap rows. */
  by?: 'section' | 'name' | 'grid'
  gap?: number
  /** Wrap a row after this many screens. */
  columns?: number
  /** Measured sizes of screens that fit their content, by file. */
  measured?: Record<string, { width: number; height: number }>
}

/** Lays a page out tidily: rows of screens, left to right, from the top left. */
export function arrangePage(project: Project, page: string, options: ArrangeOptions = {}): number {
  const dir = page === '' ? '' : pageOrThrow(project, page).dir
  const gap = options.gap ?? 80
  const rowGap = gap * 2
  const columns = options.columns ?? Infinity
  const screens = listScreens(project, dir).sort((a, b) => a.y - b.y || a.x - b.x)
  const size = (s: Screen) => {
    const m = options.measured?.[s.file]
    const w = s.width ?? m?.width ?? 400
    return { w, h: s.height ?? m?.height ?? Math.round(w * 1.6) }
  }
  let rows: Screen[][]
  if ((options.by ?? 'section') === 'section') {
    const groups = new Map<string, Screen[]>()
    for (const s of screens) {
      const key = sectionOf(s.name)
      if (!groups.has(key)) groups.set(key, [])
      groups.get(key)!.push(s)
    }
    rows = [...groups.values()]
  } else if (options.by === 'name') {
    rows = [[...screens].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))]
  } else rows = [screens]
  // Wrap long rows.
  rows = rows.flatMap((row) => {
    if (!Number.isFinite(columns)) return [row]
    const out: Screen[][] = []
    for (let i = 0; i < row.length; i += columns) out.push(row.slice(i, i + columns))
    return out
  })
  let y = 0
  for (const row of rows) {
    let x = 0
    let tallest = 0
    for (const s of row) {
      const { w, h } = size(s)
      if (s.x !== x || s.y !== y) {
        const { meta, body } = readScreen(project, s)
        writeScreen(project, s.file, { ...meta, x, y }, body)
      }
      x += w + gap
      tallest = Math.max(tallest, h)
    }
    y += tallest + rowGap
  }
  return screens.length
}

// ---------------------------------------------------------------------------
// Flows: click-through prototypes. An element with data-goto="<screen id or name>" (or "back")
// takes the viewer's Play mode to that screen; a flow names the screen to start at.

/** Every data-goto target written in a screen body, in order, once each. */
export function gotoTargets(html: string): string[] {
  const out = new Set<string>()
  for (const m of html.matchAll(/\sdata-goto\s*=\s*("([^"]*)"|'([^']*)')/g)) {
    const target = (m[2] ?? m[3] ?? '').trim()
    if (target) out.add(target)
  }
  return [...out]
}

/** The screen a data-goto target names; 'back' and empty targets name none. */
export function gotoScreen(project: Project, target: string): Screen | undefined {
  if (!target || target === 'back') return undefined
  return findScreen(project, target)
}

/** data-goto targets in a screen that name no screen. */
export function brokenLinks(project: Project, html: string): string[] {
  return gotoTargets(html).filter((t) => t !== 'back' && !gotoScreen(project, t))
}

export interface FlowMap {
  /** Screens the flow reaches, in the order a walk from the start finds them. */
  screens: Screen[]
  links: { from: Screen; to: Screen }[]
  broken: { from: Screen; target: string }[]
  /** Reached screens with no way on (no data-goto other than back). */
  deadEnds: Screen[]
}

/** Walks the links from a screen: what a flow starting there reaches. */
export function mapFlow(project: Project, start: Screen): FlowMap {
  const map: FlowMap = { screens: [], links: [], broken: [], deadEnds: [] }
  const seen = new Set<string>([start.file])
  const queue = [start]
  while (queue.length) {
    const from = queue.shift()!
    map.screens.push(from)
    let targets: string[] = []
    try {
      targets = gotoTargets(readFileSync(join(screensDir(project), from.file), 'utf8'))
    } catch {}
    const onward = targets.filter((t) => t !== 'back')
    if (!onward.length) map.deadEnds.push(from)
    for (const target of onward) {
      const to = gotoScreen(project, target)
      if (!to) {
        map.broken.push({ from, target })
        continue
      }
      map.links.push({ from, to })
      if (!seen.has(to.file)) {
        seen.add(to.file)
        queue.push(to)
      }
    }
  }
  return map
}

export function listFlows(project: Project): Flow[] {
  return project.config.flows ?? []
}

/** Adds a flow or replaces the one with the same name (or `rename`'s). */
export function saveFlow(project: Project, flow: Flow, rename?: string): Flow {
  const flows = listFlows(project)
  const key = (rename ?? flow.name).toLowerCase()
  const i = flows.findIndex((f) => f.name.toLowerCase() === key)
  if (rename && i < 0) throw new Error(`No flow "${rename}".`)
  if (flows.some((f, j) => j !== i && f.name.toLowerCase() === flow.name.toLowerCase())) throw new Error(`There is already a flow "${flow.name}".`)
  const entry: Flow = { name: flow.name, start: flow.start, ...(flow.description ? { description: flow.description } : {}) }
  const next = [...flows]
  if (i >= 0) next[i] = entry
  else next.push(entry)
  saveConfig(project, { ...project.config, flows: next })
  return entry
}

export function deleteFlow(project: Project, name: string): void {
  const flows = listFlows(project)
  const next = flows.filter((f) => f.name.toLowerCase() !== name.toLowerCase())
  if (next.length === flows.length) throw new Error(`No flow "${name}".`)
  const { flows: _, ...rest } = project.config
  saveConfig(project, next.length ? { ...rest, flows: next } : rest)
}
