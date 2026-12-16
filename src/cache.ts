/**
 * Flechita's cache (~/.flechita/cache): one folder per document, named by its id, plus shared folders
 * (fonts, SF Symbols, the compiled helper). A document's folder holds
 *   thumbs/       screen thumbnails: regenerated on demand, safe to clear
 *   sizes.json    measured sizes of screens that fit their content: cheap to rebuild
 *   history/      the local version history (restore_version, list_changes, compare): user data,
 *                 never part of a "clear cache" action, only removed on its own explicit request
 *                 or with a document that no longer exists
 *   document.json which document the folder belongs to, so it can be named and checked later
 *
 * Everything that deletes goes through `removeTree`, which stays inside the cache (real paths),
 * never follows a symlink, skips what the caller says is in use, and reports failures per file.
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, statfsSync, statSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { lstat, readdir, readlink, rmdir, unlink } from 'node:fs/promises'
import { basename, dirname, join, resolve, sep } from 'node:path'

import { documentName, FLECHITA_HOME, isDocument, loadProject, projectId, recentEntries, type Project } from './project'
import { documentActivity } from './usage'

export const CACHE_DIR = join(FLECHITA_HOME, 'cache')
const DOC_FOLDER = /^[0-9a-f]{10}$/
const DOC_INFO = 'document.json'
const SETTINGS = join(FLECHITA_HOME, 'settings.json')
const DAY = 86_400_000

export const DEFAULT_LIMIT = 2_000_000_000

// ---------------------------------------------------------------------------
// Which document a folder belongs to

const recorded = new Set<string>()

/** Notes in a document's cache folder which document it is (once per process). */
export function recordDocument(project: Project) {
  if (recorded.has(project.id)) return
  recorded.add(project.id)
  try {
    const dir = join(CACHE_DIR, project.id)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, DOC_INFO), JSON.stringify({ path: project.dir, name: project.config.name, seen: Date.now() }))
  } catch {}
}

/** A short stamp of the token files' state, for thumbnail keys (one segment however many sets). */
export function shortStamp(stamp: string): string {
  return createHash('sha1').update(stamp).digest('hex').slice(0, 8)
}

// ---------------------------------------------------------------------------
// Settings: the size limit

export function cacheLimit(): number | null {
  try {
    const value = (JSON.parse(readFileSync(SETTINGS, 'utf8')) as { cacheLimit?: number | null }).cacheLimit
    if (value === null) return null
    if (typeof value === 'number' && value > 0) return value
  } catch {}
  return DEFAULT_LIMIT
}

export function setCacheLimit(bytes: number | null) {
  let settings: Record<string, unknown> = {}
  try {
    settings = JSON.parse(readFileSync(SETTINGS, 'utf8'))
  } catch {}
  settings.cacheLimit = bytes && bytes > 0 ? Math.round(bytes) : null
  mkdirSync(FLECHITA_HOME, { recursive: true })
  writeFileSync(SETTINGS, JSON.stringify(settings, null, 2) + '\n')
}

// ---------------------------------------------------------------------------
// Thumbnail names: `<encoded screen file>.<screen mtime>.<token stamp>.<theme>.<size>.jpg`, or
// `v-<hash>.<size>.jpg` for a screen at an earlier version.

/** What every current thumbnail of a screen starts with, whatever its theme or size. */
export function thumbPrefix(file: string, mtime: number, stamp: string): string {
  return `${encodeURIComponent(file)}.${Math.round(mtime)}.${stamp}.`
}

/** The encoded screen file a thumbnail is of; null for a version thumbnail or anything else. */
export function thumbScreen(name: string): string | null {
  if (name.startsWith('v-') || !name.endsWith('.jpg')) return null
  // Greedy: `a.html.5.html` is its own screen, not `a.html`. Token stamps never contain ".html".
  return /^(.+\.html)\.\d+\./.exec(name)?.[1] ?? null
}

/** Thumbnails in `names` of the screen `file` that are not its current ones (`keep`). */
export function staleThumbs(names: string[], file: string, keep: string): string[] {
  const encoded = encodeURIComponent(file)
  return names.filter((n) => thumbScreen(n) === encoded && !n.startsWith(keep))
}

/**
 * Removes a screen's older thumbnails once a new one is written, so the cache holds about one per
 * screen, theme and size. `inUse` paths are left alone.
 */
export function pruneScreenThumbs(project: Project, file: string, keep: string, inUse: (path: string) => boolean = () => false): number {
  const dir = join(CACHE_DIR, project.id, 'thumbs')
  let removed = 0
  let names: string[]
  try {
    names = readdirSync(dir)
  } catch {
    return 0
  }
  for (const name of staleThumbs(names, file, keep)) {
    const path = join(dir, name)
    if (inUse(path)) continue
    try {
      unlinkSync(path)
      removed++
    } catch {}
  }
  return removed
}

/** Marks a thumbnail as just used, so the size limit evicts what nobody looks at first. */
const touched = new Set<string>()
export function touchThumb(path: string) {
  if (touched.has(path)) return
  touched.add(path)
  try {
    const now = new Date()
    utimesSync(path, now, now)
  } catch {}
}

// ---------------------------------------------------------------------------
// Status

export interface DocumentCache {
  id: string
  name: string
  /** The document's folder, when known. */
  path: string | null
  /** Whether the document still exists; null when not known (no path, or its disk isn't mounted). */
  exists: boolean | null
  /** Open in a viewer now. */
  open: boolean
  /** Last opened or used, as far as Flechita knows. */
  lastUsed: number | null
  thumbs: { bytes: number; files: number }
  sizes: number
  history: { bytes: number; files: number }
  other: number
  bytes: number
  /** What clearing its thumbnails would free now (in-use ones are kept). */
  clearable: number
}

export interface CacheStatus {
  root: string
  total: number
  limit: number | null
  documents: DocumentCache[]
  shared: { name: string; bytes: number }[]
  /** Free space on the disk the cache is on. */
  disk: { free: number; size: number } | null
}

/** Decides what may not be deleted right now (a thumbnail an open viewer shows, one being written). */
export type InUse = (path: string) => boolean

export interface CacheContext {
  /** Ids of documents open in a viewer. */
  open: Set<string>
  inUse: InUse
}

const NONE: CacheContext = { open: new Set(), inUse: () => false }

interface Known {
  path: string
  name?: string
  lastUsed: number
}

/** Every document Flechita can name: recents (even gone ones), agents' tool calls, and the folders' own notes. */
function knownDocuments(ids: string[]): Map<string, Known> {
  const known = new Map<string, Known>()
  const note = (path: string, at: number, name?: string) => {
    const id = projectId(path)
    const prev = known.get(id)
    known.set(id, { path: prev?.path ?? path, name: prev?.name ?? name, lastUsed: Math.max(prev?.lastUsed ?? 0, at) })
  }
  for (const r of recentEntries()) note(r.path, Date.parse(r.opened) || 0)
  for (const [dir, at] of documentActivity()) note(dir, at)
  for (const id of ids) {
    try {
      const info = JSON.parse(readFileSync(join(CACHE_DIR, id, DOC_INFO), 'utf8')) as { path?: string; name?: string; seen?: number }
      if (!info.path) continue
      const prev = known.get(id)
      known.set(id, { path: prev?.path ?? info.path, name: info.name ?? prev?.name, lastUsed: Math.max(prev?.lastUsed ?? 0, info.seen ?? 0) })
    } catch {}
  }
  return known
}

/** Whether a document still exists; null when that can't be told (its volume isn't mounted). */
function documentExists(path: string): boolean | null {
  if (isDocument(path)) return true
  const volume = /^\/Volumes\/[^/]+/.exec(path)?.[0]
  if (volume && !existsSync(volume)) return null
  return false
}

const diskBytes = (s: { blocks?: number; size: number }) => (s.blocks !== undefined ? s.blocks * 512 : s.size)

async function measure(path: string, inUse: InUse = () => false): Promise<{ bytes: number; files: number; clearable: number; newest: number }> {
  const out = { bytes: 0, files: 0, clearable: 0, newest: 0 }
  let s
  try {
    s = await lstat(path)
  } catch {
    return out
  }
  out.newest = s.mtimeMs
  if (!s.isDirectory()) {
    out.bytes = diskBytes(s)
    out.files = s.isSymbolicLink() ? 0 : 1
    out.clearable = s.isSymbolicLink() || inUse(path) ? 0 : out.bytes
    return out
  }
  let names: string[]
  try {
    names = await readdir(path)
  } catch {
    return out
  }
  const parts = await Promise.all(names.map((n) => measure(join(path, n), inUse)))
  for (const p of parts) {
    out.bytes += p.bytes
    out.files += p.files
    out.clearable += p.clearable
    out.newest = Math.max(out.newest, p.newest)
  }
  return out
}

function documentFolders(): string[] {
  try {
    return readdirSync(CACHE_DIR).filter((n) => DOC_FOLDER.test(n) && statSync(join(CACHE_DIR, n)).isDirectory())
  } catch {
    return []
  }
}

export async function cacheStatus(ctx: CacheContext = NONE): Promise<CacheStatus> {
  const ids = documentFolders()
  const known = knownDocuments(ids)
  const documents = await Promise.all(
    ids.map(async (id): Promise<DocumentCache> => {
      const dir = join(CACHE_DIR, id)
      const [thumbs, sizes, history, all] = await Promise.all([
        measure(join(dir, 'thumbs'), ctx.inUse),
        measure(join(dir, 'sizes.json'), ctx.inUse),
        measure(join(dir, 'history')),
        measure(dir)
      ])
      const k = known.get(id)
      const exists = k ? documentExists(k.path) : null
      let name = k?.name
      if (!name && k && exists) {
        try {
          name = loadProject(k.path).config.name
        } catch {}
      }
      // The folder's own dates count as use: thumbnails are made for documents that are looked at.
      const touchedAt = Math.max(thumbs.newest, sizes.newest, history.newest)
      const lastUsed = Math.max(k?.lastUsed ?? 0, touchedAt) || null
      return {
        id,
        name: name ?? (k ? documentName(k.path) : 'Unknown document'),
        path: k?.path ?? null,
        exists,
        open: ctx.open.has(id),
        lastUsed,
        thumbs: { bytes: thumbs.bytes, files: thumbs.files },
        sizes: sizes.bytes,
        history: { bytes: history.bytes, files: history.files },
        other: Math.max(0, all.bytes - thumbs.bytes - sizes.bytes - history.bytes),
        bytes: all.bytes,
        clearable: thumbs.clearable + sizes.clearable
      }
    })
  )
  documents.sort((a, b) => b.bytes - a.bytes)
  let sharedNames: string[] = []
  try {
    sharedNames = readdirSync(CACHE_DIR).filter((n) => !DOC_FOLDER.test(n) && !n.startsWith('.'))
  } catch {}
  const shared = await Promise.all(sharedNames.map(async (name) => ({ name, bytes: (await measure(join(CACHE_DIR, name))).bytes })))
  let disk: CacheStatus['disk'] = null
  try {
    const s = statfsSync(existsSync(CACHE_DIR) ? CACHE_DIR : FLECHITA_HOME)
    disk = { free: s.bavail * s.bsize, size: s.blocks * s.bsize }
  } catch {}
  return {
    root: CACHE_DIR,
    total: documents.reduce((a, d) => a + d.bytes, 0) + shared.reduce((a, s) => a + s.bytes, 0),
    limit: cacheLimit(),
    documents,
    shared,
    disk
  }
}

// ---------------------------------------------------------------------------
// Clearing

export type ClearScope =
  /** Thumbnails and measured sizes, of one document or all. */
  | { scope: 'thumbnails'; id?: string }
  /** Whole folders of documents that no longer exist. */
  | { scope: 'missing-documents' }
  /** Documents not used for `days`: thumbnails and sizes, or the whole folder when the document is gone. */
  | { scope: 'unused-days'; days: number }
  /** One document's version history: restore and undo stop working for it. Only on its own request. */
  | { scope: 'history'; id: string }

export interface ClearResult {
  dryRun: boolean
  documents: number
  files: number
  bytes: number
  /** In use, left alone. */
  skipped: number
  /** Symlinks that point outside the cache: never followed, left alone. */
  refused: number
  failed: number
  firstError: string | null
}

function emptyResult(dryRun: boolean): ClearResult {
  return { dryRun, documents: 0, files: 0, bytes: 0, skipped: 0, refused: 0, failed: 0, firstError: null }
}

function realRoot(): string {
  return realpathSync(CACHE_DIR)
}

const inside = (root: string, path: string) => path.startsWith(root + sep)

/** The real path of `path`'s parent folder plus its own name: where it actually is, without following it. */
function realLocation(path: string): string {
  return join(realpathSync(dirname(path)), basename(path))
}

/**
 * Deletes `path` (a file or a folder's contents and then the folder), only inside the cache.
 * Symlinks are never followed: one pointing inside the cache is removed as a link, one pointing
 * out of it is left alone and counted as refused.
 */
async function removeTree(path: string, root: string, result: ClearResult, inUse: InUse): Promise<void> {
  let real: string
  let s
  try {
    real = realLocation(path)
    s = await lstat(path)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return
    fail(result, path, error)
    return
  }
  if (!inside(root, real)) {
    fail(result, path, new Error('outside the cache; not deleted'))
    return
  }
  if (s.isSymbolicLink()) {
    let target = ''
    try {
      target = resolve(dirname(real), await readlink(path))
      target = realpathSync(target)
    } catch {}
    if (!target || !inside(root, target)) {
      result.refused++
      result.firstError ??= `${path}: a symlink out of the cache, left alone`
      return
    }
    await unlinkOne(path, s, result)
    return
  }
  if (s.isDirectory()) {
    let names: string[] = []
    try {
      names = await readdir(path)
    } catch (error) {
      fail(result, path, error)
      return
    }
    for (const n of names) await removeTree(join(path, n), root, result, inUse)
    if (!result.dryRun) {
      try {
        await rmdir(path)
      } catch (error) {
        // Not empty because something in it was in use or failed: already counted.
        if (!['ENOTEMPTY', 'EEXIST', 'ENOENT'].includes((error as NodeJS.ErrnoException).code ?? '')) fail(result, path, error)
      }
    }
    return
  }
  if (inUse(path)) {
    result.skipped++
    return
  }
  await unlinkOne(path, s, result)
}

async function unlinkOne(path: string, s: { blocks?: number; size: number }, result: ClearResult) {
  if (result.dryRun) {
    result.files++
    result.bytes += diskBytes(s)
    return
  }
  try {
    await unlink(path)
    result.files++
    result.bytes += diskBytes(s)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') fail(result, path, error)
  }
}

function fail(result: ClearResult, path: string, error: unknown) {
  result.failed++
  result.firstError ??= `${path}: ${(error as Error).message}`
}

/** Removes one document folder's thumbnails and sizes (never its history). */
async function clearThumbnails(id: string, root: string, result: ClearResult, ctx: CacheContext) {
  const dir = join(CACHE_DIR, id)
  await removeTree(join(dir, 'thumbs'), root, result, ctx.inUse)
  await removeTree(join(dir, 'sizes.json'), root, result, ctx.inUse)
}

/**
 * Frees space. With `dryRun`, says what it would free without deleting anything. Called by the
 * server (Settings and the MCP tools go through it), which knows what is in use.
 */
export async function clearCache(scope: ClearScope, ctx: CacheContext = NONE, dryRun = false): Promise<ClearResult> {
  const result = emptyResult(dryRun)
  if (!existsSync(CACHE_DIR)) return result
  const root = realRoot()
  const ids = documentFolders()
  const count = async (id: string, work: () => Promise<void>) => {
    const before = result.files + result.skipped + result.failed
    await work()
    if (result.files + result.skipped + result.failed > before) result.documents++
  }

  if (scope.scope === 'thumbnails') {
    if (scope.id !== undefined && !ids.includes(scope.id)) throw new Error(`No cache for document ${scope.id}.`)
    for (const id of scope.id ? [scope.id] : ids) await count(id, () => clearThumbnails(id, root, result, ctx))
    return result
  }
  if (scope.scope === 'history') {
    if (!DOC_FOLDER.test(scope.id) || !ids.includes(scope.id)) throw new Error(`No cache for document ${scope.id}.`)
    await count(scope.id, () => removeTree(join(CACHE_DIR, scope.id, 'history'), root, result, ctx.inUse))
    return result
  }

  const known = knownDocuments(ids)
  const status = scope.scope === 'unused-days' ? await cacheStatus(ctx) : null
  for (const id of ids) {
    if (ctx.open.has(id)) continue
    const k = known.get(id)
    const gone = k ? documentExists(k.path) === false : false
    if (scope.scope === 'missing-documents') {
      if (gone) await count(id, () => removeTree(join(CACHE_DIR, id), root, result, ctx.inUse))
      continue
    }
    const days = Math.max(0, scope.days)
    const doc = status!.documents.find((d) => d.id === id)
    if (!doc || (doc.lastUsed ?? 0) > Date.now() - days * DAY) continue
    await count(id, () => (gone ? removeTree(join(CACHE_DIR, id), root, result, ctx.inUse) : clearThumbnails(id, root, result, ctx)))
  }
  return result
}

/**
 * Keeps the cache under its size limit: thumbnails least recently used first, never history or
 * the shared folders. Brings it to 90% of the limit so it doesn't run again right away.
 */
export async function enforceLimit(ctx: CacheContext = NONE): Promise<ClearResult | null> {
  const limit = cacheLimit()
  if (!limit || !existsSync(CACHE_DIR)) return null
  const status = await cacheStatus(ctx)
  if (status.total <= limit) return null
  const root = realRoot()
  const thumbs: { path: string; bytes: number; used: number }[] = []
  for (const id of documentFolders()) {
    const dir = join(CACHE_DIR, id, 'thumbs')
    let names: string[]
    try {
      names = await readdir(dir)
    } catch {
      continue
    }
    await Promise.all(
      names.map(async (n) => {
        const path = join(dir, n)
        try {
          const s = await lstat(path)
          if (s.isFile() && !ctx.inUse(path)) thumbs.push({ path, bytes: diskBytes(s), used: Math.max(s.mtimeMs, s.atimeMs) })
        } catch {}
      })
    )
  }
  thumbs.sort((a, b) => a.used - b.used)
  const result = emptyResult(false)
  let over = status.total - limit * 0.9
  const docs = new Set<string>()
  for (const t of thumbs) {
    if (over <= 0) break
    const files = result.files
    await removeTree(t.path, root, result, ctx.inUse)
    if (result.files > files) {
      over -= t.bytes
      docs.add(basename(dirname(dirname(t.path))))
    }
  }
  result.documents = docs.size
  return result
}

/** One line saying what a clear did (or would do), for people and agents. */
export function describeResult(r: ClearResult): string {
  const size = formatBytes(r.bytes)
  const what = r.dryRun
    ? `Would free ${size} (${r.files.toLocaleString()} file${r.files === 1 ? '' : 's'} in ${r.documents} document${r.documents === 1 ? '' : 's'})`
    : `Freed ${size} (${r.files.toLocaleString()} file${r.files === 1 ? '' : 's'} in ${r.documents} document${r.documents === 1 ? '' : 's'})`
  const notes: string[] = []
  if (r.skipped) notes.push(`${r.skipped} in use, kept`)
  if (r.refused) notes.push(`${r.refused} symlink${r.refused === 1 ? '' : 's'} out of the cache left alone`)
  if (r.failed) notes.push(`${r.failed} could not be removed`)
  const first = r.failed || r.refused ? ` First: ${r.firstError}` : ''
  return `${what}.${notes.length ? ` ${notes.join('; ')}.` : ''}${first}`
}

export function formatBytes(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let v = bytes / 1000
  let i = 0
  while (v >= 1000 && i < units.length - 1) {
    v /= 1000
    i++
  }
  return `${v.toFixed(v < 10 ? 2 : v < 100 ? 1 : 0)} ${units[i]}`
}
