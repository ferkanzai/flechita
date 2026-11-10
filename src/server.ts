/**
 * The easel server: the viewer, screens rendered as pages, thumbnails kept ready in the
 * background, live updates, change history, and the selection the MCP tools read.
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, watch, writeFileSync, type FSWatcher } from 'node:fs'
import { dirname, join, normalize, resolve } from 'node:path'

import viewer from './viewer/index.html'
import phone from './viewer/phone.html'
import { AGENTS, agentStatuses, genericConfig, mcpCommand, setAgent } from './agents'
import { backgroundState, exitWhenIdle, isServiceProcess, markBackgroundAsked, serviceInstalled, setBackground } from './service'
import { agentActivity, liveSessions, USAGE_DB, usageReport } from './usage'
import { captureScreen } from './browser'
import { listChanges, readVersion, snapshot } from './history'
import { convertPen, packageFor } from './pen/convert'
import {
  canonical,
  CODE_VERSION,
  DEFAULT_PORT,
  EASEL_HOME,
  findDocuments,
  elementIn,
  findScreen,
  forgetProject,
  initProject,
  ensureScreenIds,
  invalidateScreens,
  tokensStamp,
  isDocument,
  listPages,
  listScreens,
  projectById,
  readScreen,
  registerProject,
  registeredProjects,
  screensDir,
  setScreenCacheTtl,
  writeScreen,
  type Project
} from './project'
import { parseTokens, projectFontsCss, renderHtml, renderScreenHtml, RUNTIME_JS, TAILWIND_JS } from './render'
import { familyKey, mainCopy, worktreeChanges, worktreeCopies, worktreeLabel } from './worktrees'

export interface Selection {
  project: string
  projectDir: string
  screen: string
  screenId: string
  screenName: string
  element?: Record<string, unknown> | null
  at: string
}

let selection: Selection | null = null

let lastRequest = Date.now()

const json = (data: unknown, status = 200) => {
  lastRequest = Date.now()
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } })
}

function withProject(pid: string): Project | Response {
  return projectById(pid) ?? json({ error: `Unknown document ${pid}` }, 404)
}

function parseTheme(value: string | null): Record<string, string> {
  const theme: Record<string, string> = {}
  for (const part of (value ?? '').split(',')) {
    const [axis, v] = part.split(':')
    if (axis && v) theme[axis] = v
  }
  return theme
}

function defaultTheme(project: Project): string {
  return Object.entries(project.config.themes ?? {})
    .map(([axis, values]) => `${axis}:${values[0]}`)
    .join(',')
}

function cacheDir(project: Project) {
  const dir = join(EASEL_HOME, 'cache', project.id)
  mkdirSync(join(dir, 'thumbs'), { recursive: true })
  return dir
}

// ---------------------------------------------------------------------------
// Sizes of screens that fit their content, measured while rendering.

type Sizes = Record<string, { width: number; height: number; mtime: number }>
const sizeCache = new Map<string, Sizes>()
const saveTimers = new Map<string, Timer>()

function sizes(project: Project): Sizes {
  if (!sizeCache.has(project.id)) {
    const file = join(cacheDir(project), 'sizes.json')
    sizeCache.set(project.id, existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {})
  }
  return sizeCache.get(project.id)!
}

function recordSize(project: Project, file: string, width: number, height: number, mtime: number) {
  const all = sizes(project)
  const prev = all[file]
  if (prev && prev.width === width && prev.height === height && prev.mtime === mtime) return
  all[file] = { width, height, mtime }
  clearTimeout(saveTimers.get(project.id))
  saveTimers.set(project.id, setTimeout(() => writeFileSync(join(cacheDir(project), 'sizes.json'), JSON.stringify(all)), 500))
}

// ---------------------------------------------------------------------------
// Thumbnails: two sizes from one render. Requests the viewer is waiting for go first, newest
// first; the rest of every recent document is rendered in the background so browsing is instant.
// A sharp one (up to 2×) is rendered only when asked for, to zoom into a comparison.

const THUMB_WIDTHS = { s: 240, l: 720, x: 2880 } as const
type ThumbSize = keyof typeof THUMB_WIDTHS

interface ThumbJob {
  key: string
  run: () => Promise<void>
  waiters: number
  started: boolean
  done: Promise<void>
}

const thumbJobs = new Map<string, ThumbJob>()
const thumbQueue: ThumbJob[] = []
const warmQueue: (() => void)[] = []
let thumbsRunning = 0
const THUMB_CONCURRENCY = 4
const NEVER = new AbortController().signal

function pumpThumbs() {
  while (thumbQueue.length === 0 && thumbsRunning < 3 && warmQueue.length) warmQueue.shift()!()
  while (thumbsRunning < THUMB_CONCURRENCY) {
    const job = thumbQueue.pop()
    if (!job) return
    if (job.waiters <= 0) continue
    job.started = true
    thumbsRunning++
    void job.run().finally(() => {
      thumbsRunning--
      pumpThumbs()
    })
  }
}

interface ThumbTarget {
  project: Project
  /** Cache key: what the image shows. */
  key: string
  url: string
  /** Called with the rendered size, to remember it. */
  measured?: (width: number, height: number) => void
}

function thumbPath(project: Project, key: string, size: ThumbSize) {
  return join(cacheDir(project), 'thumbs', `${key}.${size}.jpg`)
}

function thumbnail(target: ThumbTarget, size: ThumbSize, signal: AbortSignal): Promise<string> {
  const path = thumbPath(target.project, target.key, size)
  if (existsSync(path)) return Promise.resolve(path)
  const sharp = size === 'x'
  const jobKey = sharp ? `${target.key}.x` : target.key
  let job = thumbJobs.get(jobKey)
  if (!job) {
    let resolveDone!: () => void
    let rejectDone!: (e: unknown) => void
    const done = new Promise<void>((res, rej) => ((resolveDone = res), (rejectDone = rej)))
    const created: ThumbJob = {
      key: jobKey,
      waiters: 0,
      started: false,
      done,
      run: async () => {
        try {
          if (sharp) {
            const capture = await captureScreen(target.url, { widths: [THUMB_WIDTHS.x], maxSide: 8000, jpeg: 85 })
            writeFileSync(path, capture.images![0]!)
            resolveDone()
            return
          }
          const capture = await captureScreen(target.url, { widths: [THUMB_WIDTHS.s, THUMB_WIDTHS.l], maxSide: 5000, jpeg: 82 })
          writeFileSync(thumbPath(target.project, target.key, 's'), capture.images![0]!)
          writeFileSync(thumbPath(target.project, target.key, 'l'), capture.images![1]!)
          target.measured?.(capture.width, capture.height)
          resolveDone()
        } catch (error) {
          rejectDone(error)
        } finally {
          thumbJobs.delete(jobKey)
        }
      }
    }
    job = created
    thumbJobs.set(jobKey, job)
  } else {
    const at = thumbQueue.indexOf(job)
    if (at >= 0) thumbQueue.splice(at, 1)
  }
  const current = job
  current.waiters++
  if (!current.started) thumbQueue.push(current)
  signal.addEventListener('abort', () => {
    current.waiters--
    if (current.waiters <= 0 && !current.started) {
      const at = thumbQueue.indexOf(current)
      if (at >= 0) thumbQueue.splice(at, 1)
      thumbJobs.delete(current.key)
    }
  })
  pumpThumbs()
  return current.done.then(() => path)
}


/** The thumbnail of a screen as it is now (or at a version), in a theme. */
function screenTarget(project: Project, file: string, origin: string, theme: string, version?: string): ThumbTarget | null {
  const themeQuery = theme ? `&theme=${encodeURIComponent(theme)}` : ''
  if (version) {
    const key = createHash('sha1').update(`${file}|${version}|${theme}`).digest('hex').slice(0, 16)
    return {
      project,
      key: `v-${key}`,
      url: `${origin}/p/${project.id}/render?file=${encodeURIComponent(file)}&version=${encodeURIComponent(version)}${themeQuery}`
    }
  }
  const screen = findScreen(project, file)
  if (!screen) return null
  const key = `${encodeURIComponent(screen.file)}.${Math.round(screen.mtime)}.${tokensStamp(project)}.${theme.replace(/[^a-z0-9]+/gi, '_')}`
  return {
    project,
    key,
    url: `${origin}/p/${project.id}/render?file=${encodeURIComponent(screen.file)}${themeQuery}`,
    measured: (w, h) => recordSize(project, screen.file, w, h, screen.mtime)
  }
}

const warmed = new Map<string, string>()

/** Queues thumbnails of every screen of a document that has none yet. */
function warm(project: Project, origin: string) {
  if (process.env.EASEL_WARM === '0') return
  const stamp = `${tokensStamp(project)}:${listScreens(project).reduce((a, s) => Math.max(a, s.mtime), 0)}`
  if (warmed.get(project.id) === stamp) return
  warmed.set(project.id, stamp)
  const theme = defaultTheme(project)
  for (const screen of listScreens(project)) {
    warmQueue.push(() => {
      try {
        const target = screenTarget(project, screen.file, origin, theme)
        if (target) void thumbnail(target, 's', NEVER).catch(() => {})
      } catch {
        // The document changed or went away (a removed worktree) since it was queued.
      }
    })
  }
  // A document whose screens are being written gets its thumbnails first.
  pumpThumbs()
}

// ---------------------------------------------------------------------------
// Watching recent documents: live updates for viewers, local history, fresh thumbnails.

interface Watched {
  watcher: FSWatcher
  clients: Set<ReadableStreamDefaultController>
  /** The last content seen of each screen, to keep what an edit replaced. */
  contents: Map<string, string>
}

const watched = new Map<string, Watched>()
/** Viewers listening for app-wide requests (open this document, show that screen). */
const viewers = new Set<ReadableStreamDefaultController>()

function broadcastAll(message: unknown) {
  const data = `data: ${JSON.stringify(message)}\n\n`
  for (const c of viewers) {
    try {
      c.enqueue(data)
    } catch {
      viewers.delete(c)
    }
  }
  return viewers.size
}
/** This server's own address. Captures load screens from it, whatever name a request came in on (a phone's). */
let origin = `http://127.0.0.1:${DEFAULT_PORT}`

function broadcast(project: Project, message: unknown) {
  const entry = watched.get(project.id)
  if (!entry) return 0
  const data = `data: ${JSON.stringify(message)}\n\n`
  for (const c of entry.clients) {
    try {
      c.enqueue(data)
    } catch {
      entry.clients.delete(c)
    }
  }
  return entry.clients.size
}

function watchProject(project: Project): Watched {
  const existing = watched.get(project.id)
  if (existing) return existing
  const contents = new Map<string, string>()
  try {
    ensureScreenIds(project)
  } catch {}
  for (const s of listScreens(project)) {
    try {
      contents.set(s.file, readFileSync(join(screensDir(project), s.file), 'utf8'))
    } catch {}
  }
  let pending = new Set<string>()
  let timer: Timer | undefined
  const watcher = watch(project.dir, { recursive: true }, (_event, name) => {
    if (!name || name.includes('.DS_Store')) return
    pending.add(name.toString())
    clearTimeout(timer)
    timer = setTimeout(() => {
      const files = [...pending]
      pending = new Set()
      invalidateScreens(project)
      let added = false
      for (const f of files) {
        if (!f.startsWith('screens/') || !f.endsWith('.html')) continue
        const file = f.slice('screens/'.length)
        const path = join(screensDir(project), file)
        const before = contents.get(file)
        const now = existsSync(path) ? readFileSync(path, 'utf8') : undefined
        if (before !== undefined && now !== undefined && before !== now) snapshot(project, file, before)
        if (before === undefined && now !== undefined) added = true
        if (now === undefined) contents.delete(file)
        else contents.set(file, now)
      }
      // A screen file copied by hand carries the original's id; give the copy its own.
      if (added) {
        try {
          for (const file of ensureScreenIds(project)) contents.set(file, readFileSync(join(screensDir(project), file), 'utf8'))
        } catch {}
      }
      warm(project, origin)
      broadcast(project, { type: 'change', files })
      // Viewers of the same document in another worktree list this copy's changes too.
      const family = familyKey(project)
      for (const id of watched.keys()) {
        const other = id !== project.id ? projectById(id) : undefined
        if (other && familyKey(other) === family) broadcast(other, { type: 'worktree-change', id: project.id })
      }
    }, 150)
  })
  const entry = { watcher, clients: new Set<ReadableStreamDefaultController>(), contents }
  watched.set(project.id, entry)
  return entry
}

/** Keeps the recent documents watched and their thumbnails ready, a document at a time. */
async function watchRecents() {
  for (const p of registeredProjects().slice(0, 12)) {
    if (watched.has(p.id)) continue
    watchProject(p)
    warm(p, origin)
    // Reading a big document takes a moment; let requests through in between.
    await Bun.sleep(0)
  }
}

// ---------------------------------------------------------------------------

/** .pen files in a folder and the levels below it, for offering an import. */
function findPens(dir: string, depth = 2): string[] {
  const found: string[] = []
  let entries
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch {
    return found
  }
  for (const entry of entries) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') continue
    const path = join(dir, entry.name)
    if (entry.isFile() && entry.name.endsWith('.pen')) found.push(path)
    else if (entry.isDirectory() && !entry.name.endsWith('.easel') && depth > 0) found.push(...findPens(path, depth - 1))
  }
  return found
}

function summary(p: Project & { opened?: string }) {
  const screens = listScreens(p)
  const latest = screens.reduce((a, s) => Math.max(a, s.mtime), 0)
  const preview = screens.find((s) => s.width && s.width >= 1000) ?? screens[0]
  return {
    id: p.id,
    name: p.config.name,
    dir: p.dir,
    opened: p.opened,
    themes: p.config.themes ?? {},
    screenCount: screens.length,
    pageCount: listPages(p).length,
    modified: latest,
    preview: preview?.file ?? null
  }
}

/**
 * The recent documents, each once: copies of one document in several worktrees of a repository
 * become one entry, the main checkout's copy, which lists what the others changed.
 */
function recentDocuments() {
  const groups = new Map<string, (Project & { opened?: string })[]>()
  for (const p of registeredProjects()) {
    const key = familyKey(p)
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(p)
  }
  return [...groups.values()].map((members) => {
    const main = mainCopy(members[0]!)
    const shown = members.find((m) => m.id === main?.id) ?? (main ? { ...main, opened: members[0]!.opened } : members[0]!)
    const others = members.filter((m) => m.id !== shown.id)
    const s = summary(shown)
    return {
      ...s,
      opened: members[0]!.opened,
      modified: Math.max(s.modified, ...others.map((o) => listScreens(o).reduce((a, x) => Math.max(a, x.mtime), 0))),
      copies: others.map((o) => o.id)
    }
  })
}

function agentsReport() {
  const live = liveSessions()
  const activity = agentActivity()
  const known = new Set(AGENTS.map((a) => a.id))
  return {
    agents: agentStatuses().map((a) => ({ ...a, live: live.filter((s) => s.agent === a.id).length, ...(activity[a.id] ?? { calls: 0, sessions: 0, last: null }) })),
    // Clients that connected without being one of the agents above (e.g. a custom setup).
    others: Object.entries(activity)
      .filter(([id]) => !known.has(id))
      .map(([id, a]) => ({ id, ...a, live: live.filter((s) => s.agent === id).length })),
    generic: genericConfig()
  }
}

export function startServer(port = DEFAULT_PORT) {
  // The watchers keep screen lists fresh, so they can be cached for long.
  setScreenCacheTtl(5 * 60_000)
  // A background job failing (a thumbnail of a document that went away) must not take down the
  // server and the captures agents are waiting for.
  process.on('uncaughtException', (error) => console.error('easel: uncaught', error))
  process.on('unhandledRejection', (error) => console.error('easel: unhandled rejection', error))
  const server = Bun.serve({
    port,
    hostname: '127.0.0.1',
    // One server per port: a second one fails to start instead of sharing it.
    reusePort: false,
    idleTimeout: 0,
    development: process.env.EASEL_DEV ? { hmr: false, console: true } : false,
    routes: {
      '/': viewer,
      // The viewer for phones: lists and one screen at a time (the viewer sends phones here).
      '/m': phone,
      // Not a use of the server: checking on it doesn't keep it running.
      '/api/health': () => Response.json({ ok: true, app: 'easel', pid: process.pid, version: CODE_VERSION }),

      '/api/projects': () => json(recentDocuments()),

      // Settings: the agents easel is added to, usage stats, and about.
      '/api/agents': () => json(agentsReport()),
      '/api/agents/:id': {
        POST: async (req) => {
          const { enabled } = (await req.json()) as { enabled: boolean }
          try {
            setAgent(req.params.id, enabled)
          } catch (error) {
            return json({ error: (error as Error).message }, 400)
          }
          return json(agentsReport())
        }
      },
      // Running in the background (the login service): asked once, a switch in Settings.
      '/api/background': {
        GET: () => json(backgroundState()),
        POST: async (req) => {
          const { on } = (await req.json()) as { on: boolean | null }
          // null: keep things as they are, just don't ask again.
          if (on === null) markBackgroundAsked()
          else setTimeout(() => setBackground(on), 100)
          return json({ ...backgroundState(), asked: true, on: on ?? serviceInstalled() })
        }
      },
      '/api/usage': (req) => {
        const days = new URL(req.url).searchParams.get('days')
        return json({ ...usageReport(days && days !== 'all' ? Number(days) : null), live: liveSessions() })
      },
      '/api/about': () =>
        json({
          version: CODE_VERSION,
          pid: process.pid,
          uptime: Math.round(process.uptime()),
          port: new URL(origin).port,
          bun: Bun.version,
          home: EASEL_HOME,
          usageDb: USAGE_DB,
          usageBytes: existsSync(USAGE_DB) ? statSync(USAGE_DB).size : 0,
          background: backgroundState(),
          documents: registeredProjects().length,
          command: mcpCommand()
        }),

      '/api/events': (req) => {
        let controller: ReadableStreamDefaultController | undefined
        const stream = new ReadableStream({
          start(c) {
            controller = c
            c.enqueue(`data: ${JSON.stringify({ type: 'hello' })}\n\n`)
            viewers.add(c)
          },
          cancel() {
            if (controller) viewers.delete(controller)
          }
        })
        req.signal.addEventListener('abort', () => controller && viewers.delete(controller))
        return new Response(stream, { headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-store' } })
      },
      // Asks open viewers to show a document (opening a tab for it) and optionally a screen.
      '/api/show': {
        POST: async (req) => {
          const { id, file, play } = (await req.json()) as { id: string; file?: string; play?: { flow?: string } }
          if (!projectById(id)) return json({ error: 'Unknown document' }, 404)
          return json({ viewers: broadcastAll({ type: 'show', id, file: file ?? null, play: play ?? null }) })
        }
      },

      // Opens a document, or a folder holding one; otherwise says what could be done there.
      '/api/open': {
        POST: async (req) => {
          const { path, init, name } = (await req.json()) as { path: string; init?: boolean; name?: string }
          if (!path || !existsSync(path)) return json({ error: 'Nothing exists at that path.' }, 400)
          const target = canonical(resolve(path))
          if (target.endsWith('.pen')) return json({ error: 'That is a pen.dev file: import it instead.', pens: [target] }, 400)
          const docs = isDocument(target) ? [target] : findDocuments(target).filter((d) => d.startsWith(target + '/'))
          if (docs.length === 1) {
            const p = registerProject(docs[0]!)
            watchProject(p)
            warm(p, origin)
            return json(summary(p))
          }
          if (docs.length > 1) return json({ error: 'That folder has several documents.', choices: docs }, 409)
          if (init) {
            const parent = existsSync(join(target, 'design')) ? join(target, 'design') : target
            const p = initProject(parent, name ?? target.split('/').pop() ?? 'design')
            watchProject(p)
            return json(summary(p))
          }
          return json({ error: 'No easel document there.', pens: findPens(target), canInit: statSync(target).isDirectory() }, 404)
        }
      },

      '/api/import': {
        POST: async (req) => {
          const { path, name } = (await req.json()) as { path: string; name?: string }
          if (!path || !existsSync(path) || !path.endsWith('.pen')) return json({ error: 'Choose a .pen file.' }, 400)
          try {
            const out = packageFor(path, name)
            const result = convertPen(path, out, { name })
            const p = registerProject(out)
            watchProject(p)
            warm(p, origin)
            return json({ ...summary(p), result })
          } catch (error) {
            return json({ error: `Could not import: ${(error as Error).message}` }, 400)
          }
        }
      },

      '/api/projects/:pid': {
        GET: (req) => {
          const project = withProject(req.params.pid)
          if (project instanceof Response) return project
          watchProject(project)
          const measured = sizes(project)
          return json({
            ...summary(project),
            worktree: worktreeLabel(project),
            pages: listPages(project),
            flows: project.config.flows ?? [],
            screens: listScreens(project).map((s) => {
              const m = measured[s.file]
              return { ...s, measured: m ? { width: m.width, height: m.height } : null }
            })
          })
        },
        DELETE: (req) => {
          forgetProject(req.params.pid)
          return json({ ok: true })
        }
      },
      '/api/projects/:pid/element': (req) => {
        const project = withProject(req.params.pid)
        if (project instanceof Response) return project
        const found = elementIn(project, new URL(req.url).searchParams.get('id') ?? '')
        return json(found ? { file: found.screen.file, id: found.id } : null)
      },
      '/api/projects/:pid/changes': (req) => {
        const project = withProject(req.params.pid)
        if (project instanceof Response) return project
        return json(listChanges(project))
      },
      // What the document's copies in other worktrees changed since they branched off.
      '/api/projects/:pid/worktrees': (req) => {
        const project = withProject(req.params.pid)
        if (project instanceof Response) return project
        const copies = worktreeCopies(project)
        const main = copies.find((c) => c.main)
        if (!main) return json([])
        return json(
          copies
            .filter((c) => !c.main && c.id !== project.id)
            .map((c) => {
              const copy = projectById(c.id)
              if (copy) watchProject(copy)
              return worktreeChanges(c, main.head)
            })
            .filter((c) => c.changes.length || c.other.length)
        )
      },
      '/api/projects/:pid/sizes': {
        POST: async (req) => {
          const project = withProject(req.params.pid)
          if (project instanceof Response) return project
          const { file, width, height } = (await req.json()) as { file: string; width: number; height: number }
          const screen = findScreen(project, file)
          if (screen && width > 0 && height > 0) recordSize(project, screen.file, width, height, screen.mtime)
          return json({ ok: true })
        }
      },
      '/api/projects/:pid/move': {
        POST: async (req) => {
          const project = withProject(req.params.pid)
          if (project instanceof Response) return project
          const { file, x, y } = (await req.json()) as { file: string; x: number; y: number }
          const screen = findScreen(project, file)
          if (!screen) return json({ error: 'No such screen' }, 404)
          const { meta, body } = readScreen(project, screen)
          writeScreen(project, screen.file, { ...meta, x: Math.round(x), y: Math.round(y) }, body)
          return json({ ok: true })
        }
      },
      // Shows a screen in viewers already open; says how many there were.
      '/api/projects/:pid/focus': {
        POST: async (req) => {
          const project = withProject(req.params.pid)
          if (project instanceof Response) return project
          const { file } = (await req.json()) as { file?: string }
          return json({ viewers: broadcast(project, { type: 'focus', file: file ?? null }) })
        }
      },
      '/api/projects/:pid/tokens': (req) => {
        const project = withProject(req.params.pid)
        if (project instanceof Response) return project
        const path = join(project.dir, 'tokens.css')
        return json(existsSync(path) ? parseTokens(readFileSync(path, 'utf8')) : { root: {}, themes: {} })
      },

      '/api/selection': {
        GET: () => json(selection),
        POST: async (req) => {
          const body = (await req.json()) as Partial<Selection> | null
          if (!body || !body.project) {
            selection = null
            return json(null)
          }
          const project = projectById(body.project)
          selection = {
            project: body.project,
            projectDir: project?.dir ?? '',
            screen: body.screen ?? '',
            screenId: (project && body.screen && findScreen(project, body.screen)?.id) || '',
            screenName: body.screenName ?? '',
            element: body.element ?? null,
            at: new Date().toISOString()
          }
          return json(selection)
        }
      },

      '/p/:pid/render': (req) => {
        const project = withProject(req.params.pid)
        if (project instanceof Response) return project
        const url = new URL(req.url)
        const file = url.searchParams.get('file') ?? ''
        const theme = parseTheme(url.searchParams.get('theme'))
        const version = url.searchParams.get('version')
        let html: string
        if (version) {
          const old = readVersion(project, file, version)
          if (!old) return new Response('No such version', { status: 404 })
          const page = file.includes('/') ? file.slice(0, file.indexOf('/')) : ''
          const meta = { name: old.meta.name ?? file, width: old.meta.width ?? null, height: old.meta.height ?? null, tokens: old.meta.tokens, page }
          html = renderHtml(project, meta, old.body, { theme, tokensCss: old.tokensCss })
        } else {
          const screen = findScreen(project, file)
          if (!screen) return new Response('No such screen', { status: 404 })
          html = renderScreenHtml(project, screen, { theme })
        }
        return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } })
      },
      '/p/:pid/thumb': async (req) => {
        const project = withProject(req.params.pid)
        if (project instanceof Response) return project
        const url = new URL(req.url)
        const asked = url.searchParams.get('size')
        const size: ThumbSize = asked === 'l' || asked === 'x' ? asked : 's'
        const target = screenTarget(
          project,
          url.searchParams.get('file') ?? '',
          origin,
          url.searchParams.get('theme') ?? '',
          url.searchParams.get('version') ?? undefined
        )
        if (!target) return new Response('No such screen', { status: 404 })
        try {
          const path = await thumbnail(target, size, req.signal)
          return new Response(Bun.file(path), {
            headers: { 'content-type': 'image/jpeg', 'cache-control': 'max-age=31536000, immutable', 'access-control-allow-origin': '*' }
          })
        } catch (error) {
          return new Response(String((error as Error).message), { status: 500 })
        }
      },
      '/p/:pid/fonts.css': async (req) => {
        const project = withProject(req.params.pid)
        if (project instanceof Response) return project
        return new Response(await projectFontsCss(project), { headers: { 'content-type': 'text/css', 'cache-control': 'max-age=3600' } })
      },
      '/p/:pid/events': (req) => {
        const project = withProject(req.params.pid)
        if (project instanceof Response) return project
        const entry = watchProject(project)
        warm(project, origin)
        let controller: ReadableStreamDefaultController | undefined
        const stream = new ReadableStream({
          start(c) {
            controller = c
            c.enqueue(`data: ${JSON.stringify({ type: 'hello' })}\n\n`)
            entry.clients.add(c)
          },
          cancel() {
            if (controller) entry.clients.delete(controller)
          }
        })
        req.signal.addEventListener('abort', () => controller && entry.clients.delete(controller))
        return new Response(stream, {
          headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' }
        })
      },

      '/_easel/tailwind.js': () => new Response(Bun.file(TAILWIND_JS), { headers: { 'cache-control': 'max-age=86400' } }),
      '/_easel/runtime.js': () =>
        new Response(Bun.file(RUNTIME_JS), { headers: { 'content-type': 'text/javascript', 'cache-control': 'no-store' } })
    },
    fetch(req) {
      const url = new URL(req.url)
      const files = /^\/p\/([^/]+)\/files\/(.*)$/.exec(url.pathname)
      if (files) {
        const project = projectById(files[1]!)
        if (!project) return new Response('Unknown document', { status: 404 })
        // Paths are relative to the folder the package sits in (where an imported .pen kept its
        // images); nothing outside it is served.
        const allowed = dirname(project.dir)
        const path = resolve(allowed, normalize(decodeURIComponent(files[2]!)))
        if (!path.startsWith(allowed + '/') || !existsSync(path) || statSync(path).isDirectory()) {
          return new Response('Not found', { status: 404 })
        }
        return new Response(Bun.file(path), { headers: { 'cache-control': 'no-cache' } })
      }
      return new Response('Not found', { status: 404 })
    }
  })
  origin = `http://${server.hostname}:${server.port}`
  // After the server answers, so health checks and the viewer never wait for it.
  setTimeout(() => void watchRecents(), 50)
  // Documents agents create or touch join the recents; start watching them soon after.
  setInterval(() => void watchRecents(), 10_000)
  if (!isServiceProcess()) exitWhenIdle(() => viewers.size > 0 || server.pendingRequests > 0, () => lastRequest)
  return server
}

if (import.meta.main) {
  const server = startServer()
  console.log(`easel: http://${server.hostname}:${server.port}`)
}
