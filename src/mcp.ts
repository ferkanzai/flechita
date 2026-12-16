/**
 * The Flechita MCP server: how agents read, write and look at a project's screens. It runs per
 * agent session with the session's working directory as the project.
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'

import { captureScreen, closeBrowser, compareImages } from './browser'
import { version } from '../package.json'
import { formatBytes } from './cache'
import { ensureServer, serverJson, showInViewer } from './client'
import { componentMarkup, listComponents } from './components'
import { listChanges, restoreVersion } from './history'
import { convertPen, packageFor } from './pen/convert'
import {
  arrangePage,
  brokenLinks,
  createPage,
  deleteFlow,
  deletePage,
  deleteScreen,
  FLECHITA_HOME,
  documentName,
  hasDocumentExtension,
  findPage,
  checkTokenSets,
  findDocuments,
  findElement,
  findScreen,
  freeFileName,
  initProject,
  isDocument,
  listFlows,
  listPages,
  listScreens,
  mapFlow,
  listTokenSets,
  loadProject,
  moveScreen,
  newId,
  ownElementIds,
  placeScreen,
  rootFollowsHeader,
  readScreen,
  registerProject,
  registeredProjects,
  resolvePage,
  saveFlow,
  slugify,
  TOKEN_SETS_DIR,
  tokenSetPath,
  tokenSetsFor,
  updatePage,
  writeScreen,
  type Project,
  type Screen
} from './project'
import { DEVICE_IDS, describeDevices, deviceOrThrow } from './devices'
import { brandIcons, iconExists, parseTokens, tailwindTheme } from './render'
import { materialSymbolNames, sfSymbolIndex, sfUnavailable } from './symbols'
import { agentFromClient, endSession, recordCall, startSession } from './usage'

const ROOT = join(import.meta.dir, '..')
const GUIDE = readFileSync(join(ROOT, 'GUIDE.md'), 'utf8')

const INSTRUCTIONS = `Flechita is the user's design tool: designs are .flechita documents in the repository (usually design/<name>.flechita), one HTML file per screen grouped into pages, shown live on a canvas in the Flechita viewer.
- Before designing, call \`guide\` once per session, then \`get_tokens\`, \`list_screens\` and \`list_components\`; reuse tokens and components.
- Create screens with \`create_screen\` or \`duplicate_screen\`; edit existing screens directly in their files.
- After every change call \`screenshot\`, look at it, and fix the problems it reports.
- When the user refers to "this", "here" or "the selected" element, call \`get_selection\`.
- In a Git worktree, check the selection's document path. Pass the intended checkout's full document path to tools. IDs can repeat across worktrees.
- Every screen has a short id (e.g. \`k3f9a2\`, shown and copyable in the viewer, in the file's header line). When the user gives one, pass it as \`screen\` to any tool; it finds the screen in any of their documents. Elements imported from pen.dev keep their ids as \`data-id\`: \`list_screens({ query: id })\` says which screen holds one, and \`screenshot({ screen: id })\` captures it.
- Phone apps: give each screen a \`device\` (iphone-17-pro, pixel-9, …). Flechita then draws the status bar, Dynamic Island or camera and home indicator, exposes the safe areas, and checks the screen against Apple's HIG or Material 3. ${process.platform === 'darwin' ? 'Use SF Symbols (sf:) on iOS' : 'Use Lucide (lucide:) on iOS here because SF Symbols require macOS'} and Material Symbols (material:) on Android. See "Phone apps" in the guide.
- Keep documents organised: one area or flow per page (\`create_page\`, \`move_screens\`, \`arrange_page\`), screens named "Area — State · width".
- \`list_changes\` and \`compare_screen\` show what changed; \`restore_version\` reverts when asked.
- Show work with \`open_viewer\`. Import pen.dev files with \`import_pen\`.
- Click-through prototypes, only when the user asks for one: link elements to screens with \`data-goto="<screen id>"\`, name where each flow starts with \`save_flow\`, and open it full screen with \`play_flow\` (the guide's "Prototypes" section).`

// ---------------------------------------------------------------------------

/** The document a tool works on: the one `doc` names, or the only one in this repository. */
function cwdProject(doc?: string): Project {
  const path = doc && (/[\\/]/.test(doc) || hasDocumentExtension(doc))
  const start = path ? resolve(doc) : process.cwd()
  // An explicit path from another worktree must never fall back to a sibling document.
  if (path && (!existsSync(start) || (hasDocumentExtension(start) && !isDocument(start)))) {
    throw new Error(`No Flechita document at ${start}.`)
  }
  let docs = findDocuments(start)
  if (doc && !path) {
    docs = docs.filter((d) => documentName(d) === slugify(doc) || loadProject(d).config.name.toLowerCase() === doc.toLowerCase())
  }
  if (docs.length === 0) {
    throw new Error(`No .flechita document in ${start}. Call init_project to create one, or import_pen to convert a pen.dev file.`)
  }
  if (docs.length > 1) {
    throw new Error(`This repository has several documents; pass \`document\` with one of: ${docs.map((d) => basename(d)).join(', ')}`)
  }
  return used(registerProject(docs[0]!, false))
}

// Usage stats: which agent this session is (from `--agent`, which the viewer's Agents settings
// write into each agent's config, else from the client's name), and the document each call used.
const SESSION = randomUUID()
const agentFlag = process.argv.indexOf('--agent')
let agent = agentFlag > 0 ? process.argv[agentFlag + 1]! : 'unknown'
const callContext = new AsyncLocalStorage<{ project?: string }>()

function used(project: Project): Project {
  const call = callContext.getStore()
  if (call) call.project = project.dir
  return project
}

function screenOrThrow(project: Project, ref: string): Screen {
  const screen = findScreen(project, ref)
  if (!screen) {
    const names = listScreens(project)
      .filter((s) => s.name.toLowerCase().includes(ref.toLowerCase().slice(0, 12)))
      .slice(0, 8)
      .map((s) => `${s.file} (${s.name})`)
    throw new Error(`No screen "${ref}".${names.length ? ` Similar: ${names.join(', ')}` : ' Call list_screens.'}`)
  }
  return screen
}

/**
 * The document and screen a tool works on. Without `document`, a screen id the user copied from the
 * viewer is also looked up in this repository's other documents and the recently opened ones. With
 * `elements`, an element id (`data-id`, kept from pen imports) finds the screen that holds it.
 */
function screenTarget(doc: string | undefined, ref: string, elements = false): { project: Project; screen: Screen; element?: string } {
  let failure: unknown
  let here: Project | undefined
  try {
    here = cwdProject(doc)
    return { project: here, screen: screenOrThrow(here, ref) }
  } catch (error) {
    failure = error
  }
  const id = ref.trim().replace(/^#/, '')
  if (!/^[\w-]{3,}$/.test(id)) throw failure
  if (elements && here) {
    const screen = findElement(here, id)
    if (screen) return { project: here, screen, element: id }
  }
  if (!doc) {
    const projects = [...new Set([...findDocuments(process.cwd()), ...registeredProjects().map((p) => p.dir)])].map((dir) => loadProject(dir))
    const unique = (matches: { project: Project; screen: Screen }[]) =>
      matches.length === 1 ? { project: used(registerProject(matches[0]!.project.dir, false)), screen: matches[0]!.screen } : undefined
    const byScreen = unique(projects.flatMap((project) => listScreens(project).filter((s) => s.id === id).map((screen) => ({ project, screen }))))
    if (byScreen) return byScreen
    if (elements) {
      const byElement = unique(projects.flatMap((project) => {
        const screen = findElement(project, id)
        return screen ? [{ project, screen }] : []
      }))
      if (byElement) return { ...byElement, element: id }
    }
  }
  throw failure
}

const text = (t: string) => ({ content: [{ type: 'text' as const, text: t }] })

function rel(project: Project, file: string) {
  const path = join(project.dir, 'screens', file)
  const fromCwd = relative(process.cwd(), path)
  return fromCwd.startsWith('..') ? path : fromCwd
}

/** The body a tool was given: one root element, header stripped if the agent included one. */
function elementIdsNote(renamed: number): string {
  return renamed ? ` ${renamed} element id${renamed === 1 ? '' : 's'} (data-id) already in another screen got a new id here.` : ''
}

function cleanBody(html: string): string {
  return html.replace(/^\s*<!--\s*(?:flechita|easel)\s+[\s\S]*?-->\s*/, '').trim() + '\n'
}

function themeParam(theme?: Record<string, string>) {
  if (!theme || Object.keys(theme).length === 0) return ''
  return `&theme=${encodeURIComponent(Object.entries(theme).map(([a, v]) => `${a}:${v}`).join(','))}`
}

/** Sizes the server measured for screens that fit their content. */
function measuredSizes(project: Project): Record<string, { width: number; height: number }> {
  try {
    return JSON.parse(readFileSync(join(FLECHITA_HOME, 'cache', project.id, 'sizes.json'), 'utf8'))
  } catch {
    return {}
  }
}

const tokensArg = z
  .array(z.string())
  .optional()
  .describe(`Token sets (${TOKEN_SETS_DIR}/<name>.css) on top of tokens.css, e.g. ["campo"]; [] for none. See get_tokens`)

const projectArg = z.string().optional().describe('Document path or name. For Git worktrees, pass the absolute path in the intended checkout.')

// ---------------------------------------------------------------------------

const server = new McpServer({ name: 'flechita', version }, { instructions: INSTRUCTIONS })

server.server.oninitialized = () => {
  const client = server.server.getClientVersion()
  if (agentFlag < 0) agent = agentFromClient(client?.name)
  startSession({ id: SESSION, agent, client: client?.name, clientVersion: client?.version, cwd: process.cwd() })
}
process.on('exit', () => endSession(SESSION))

// Every tool call is timed and counted.
const registerTool = server.registerTool.bind(server)
server.registerTool = ((name: string, config: any, handler: (...a: any[]) => any) =>
  registerTool(name, config, async (...a: any[]) => {
    const started = performance.now()
    const call: { project?: string } = {}
    try {
      const result = await callContext.run(call, () => handler(...a))
      const error = result?.isError ? result.content?.find((c: { type: string }) => c.type === 'text')?.text : undefined
      recordCall({ session: SESSION, agent, tool: name, project: call.project, ms: performance.now() - started, ok: !result?.isError, error })
      return result
    } catch (error) {
      recordCall({ session: SESSION, agent, tool: name, project: call.project, ms: performance.now() - started, ok: false, error: (error as Error).message })
      throw error
    }
  })) as typeof server.registerTool

server.registerTool(
  'guide',
  {
    description: 'How to design with Flechita: the workflow, screen files, tokens, icons, components, platform frames and the quality bar. Call once per session before designing.',
    inputSchema: { document: projectArg }
  },
  async ({ document: path }) => {
    let summary = ''
    try {
      const project = cwdProject(path)
      const screens = listScreens(project)
      const themes = project.config.themes ?? {}
      const pages = listPages(project)
      summary = `\n\n## This document\n\n- Name: ${project.config.name}\n- Package: ${project.dir}\n- Screens: ${screens.length}\n- Pages: ${pages.map((p) => `${p.name} (${p.screens})`).join(', ')}\n- Fonts: ${(project.config.fonts ?? []).join(', ') || 'none'}\n- Themes: ${Object.entries(themes).map(([a, v]) => `${a} (${v.join(', ')})`).join('; ') || 'none'}\n`
    } catch (error) {
      summary = `\n\n## This document\n\n${(error as Error).message}\n`
    }
    return text(GUIDE + summary)
  }
)

server.registerTool(
  'init_project',
  {
    description: 'Create a Flechita document (design/<name>.flechita with manifest.json, tokens.css and screens/) in the repository. Only when there is none.',
    inputSchema: {
      name: z.string().optional().describe('Document name; defaults to the repository folder name'),
      dir: z.string().optional().describe('Folder to create it in; defaults to ./design')
    }
  },
  async ({ name, dir }) => {
    const existing = findDocuments(process.cwd())
    if (existing.length && !dir) return text(`A document already exists: ${existing.join(', ')}.`)
    const parent = resolve(dir ?? join(process.cwd(), 'design'))
    const project = initProject(parent, name ?? basename(process.cwd()))
    return text(
      `Created ${project.dir} with manifest.json, tokens.css (a neutral starter palette with light and dark themes) and screens/. Replace the starter tokens with the product's own before designing.`
    )
  }
)

server.registerTool(
  'import_pen',
  {
    description: 'Convert a pen.dev .pen file into a Flechita document next to it (<name>.flechita): one screen per top-level frame, split into pages for big canvases, tokens.css from its variables and themes. An existing design is preserved by adding a number to the new folder name.',
    inputSchema: {
      path: z.string().describe('Path to the .pen file'),
      name: z.string().optional()
    }
  },
  async ({ path, name }) => {
    const pen = resolve(path)
    if (!existsSync(pen)) throw new Error(`No file at ${pen}`)
    const target = packageFor(pen, name)
    const result = convertPen(pen, target, { name })
    return text(
      `Imported ${result.screens} screens on ${result.pages} page${result.pages === 1 ? '' : 's'} (${result.nodes} elements, ${result.instances} component instances expanded) into ${target}.` +
        (result.warnings.length ? `\nWarnings:\n- ${result.warnings.slice(0, 20).join('\n- ')}` : '') +
        `\nOpen it with open_viewer.`
    )
  }
)

server.registerTool(
  'list_screens',
  {
    description: 'The pages and screens of the document: id, file (page/name.html), name, frame size and position. Filter with `query` (id, name and file) or `page`.',
    inputSchema: { query: z.string().optional(), page: z.string().optional(), document: projectArg }
  },
  async ({ query, page, document: path }) => {
    const project = cwdProject(path)
    const pages = listPages(project)
    const pageDir = page ? (pages.find((p) => p.dir === page || p.name.toLowerCase() === page.toLowerCase())?.dir ?? page) : undefined
    let screens = listScreens(project, pageDir)
    if (query) {
      const terms = query.toLowerCase().split(/\s+/)
      screens = screens.filter((s) => terms.every((t) => `${s.id} ${s.name} ${s.file}`.toLowerCase().includes(t)))
    }
    const header = `Pages: ${pages.map((p) => `${p.name} [${p.dir || '/'}] (${p.screens})`).join(', ')}`
    if (screens.length === 0 && query && /^#?[\w-]{3,}$/.test(query.trim())) {
      const holder = findElement(project, query)
      if (holder) {
        const id = query.trim().replace(/^#/, '')
        return text(
          `${header}\n\n${id} is an element in ${holder.id} | ${rel(project, holder.file)} | ${holder.name}. In the file it is the element with data-id="${id}"; screenshot({ screen: "${id}" }) shows just it.`
        )
      }
    }
    if (screens.length === 0) return text(`${header}\n\n${query ? `No screens match "${query}".` : 'No screens yet.'}`)
    const rows = screens.map((s) => `${s.id} | ${s.file} | ${s.name} | ${s.width ?? 'fit'}×${s.height ?? 'fit'}${s.device ? ` ${s.device}` : ''} | ${s.x},${s.y}`)
    return text(`${header}\n\n${screens.length} screens in ${project.dir}/screens (id | file | name | size and device | position on its page):\n${rows.join('\n')}`)
  }
)

server.registerTool(
  'list_documents',
  {
    description: 'The .flechita documents in this repository, and the ones recently opened in the viewer.',
    inputSchema: {}
  },
  async () => {
    const here = findDocuments(process.cwd())
    const recent = registeredProjects().filter((p) => !here.includes(p.dir))
    const line = (dir: string) => {
      const p = loadProject(dir)
      const pages = listPages(p).length
      const screens = listScreens(p).length
      return `${p.config.name} | ${dir} | ${pages} page${pages === 1 ? '' : 's'}, ${screens} screen${screens === 1 ? '' : 's'}`
    }
    return text(
      `In this repository:\n${here.length ? here.map(line).join('\n') : '(none: init_project creates one)'}` +
        (recent.length ? `\n\nRecently opened elsewhere:\n${recent.slice(0, 15).map((p) => line(p.dir)).join('\n')}` : '')
    )
  }
)

server.registerTool(
  'list_pages',
  {
    description: 'The pages of the document, in order, with their folder under screens/, screen counts and token sets.',
    inputSchema: { document: projectArg }
  },
  async ({ document: path }) => {
    const project = cwdProject(path)
    const pages = listPages(project)
    return text(
      pages.map((p, i) => `${i + 1}. ${p.name} | folder ${p.dir || '(screens/ itself)'} | ${p.screens} screens${p.tokens?.length ? ` | token sets: ${p.tokens.join(', ')}` : ''}`).join('\n') ||
        'No pages yet.'
    )
  }
)

server.registerTool(
  'create_page',
  {
    description: 'Add a page (one area or flow of the product, e.g. "Onboarding"). Screens go on it with create_screen({ page }) or move_screens.',
    inputSchema: {
      name: z.string(),
      after: z.string().optional().describe('Put it after this page (default: last)'),
      tokens: tokensArg.describe('Token sets every screen on the page gets on top of tokens.css, e.g. ["campo"] for a page of one visual style'),
      document: projectArg
    }
  },
  async ({ name, after, tokens, document: path }) => {
    const project = cwdProject(path)
    if (tokens) checkTokenSets(project, tokens)
    let page = createPage(project, name, after)
    if (tokens?.length) page = updatePage(project, page.dir, { tokens })
    return text(
      `Created page "${page.name}"${page.tokens?.length ? ` with token sets ${page.tokens.join(', ')}` : ''}. It is saved in manifest.json; its folder, screens/${page.dir}/, appears with its first screen.`
    )
  }
)

server.registerTool(
  'update_page',
  {
    description: 'Rename a page, move it in the page order, or set the token sets its screens get. The folder keeps its name, so file paths and git history stay.',
    inputSchema: {
      page: z.string().describe('Page name or folder'),
      name: z.string().optional(),
      position: z.number().int().positive().optional().describe('1 is first'),
      tokens: tokensArg,
      document: projectArg
    }
  },
  async ({ page, name, position, tokens, document: path }) => {
    const project = cwdProject(path)
    if (tokens) checkTokenSets(project, tokens)
    const updated = updatePage(project, page, { name, position, tokens })
    const order = listPages(project).map((p) => p.name)
    const sets = updated.tokens?.length ? `token sets ${updated.tokens.join(', ')}` : 'no token sets (tokens.css only)'
    return text(`Page "${updated.name}" is number ${order.indexOf(updated.name) + 1} (${order.join(', ')}), with ${sets}.`)
  }
)

server.registerTool(
  'delete_page',
  {
    description: 'Delete a page. A page with screens needs `move_to` (another page) to keep them; screens are never deleted by this. Only when the user asked for it.',
    inputSchema: { page: z.string(), move_to: z.string().optional().describe('Page that receives its screens'), document: projectArg }
  },
  async ({ page, move_to, document: path }) => {
    const project = cwdProject(path)
    const moved = deletePage(project, page, move_to)
    return text(`Deleted page "${page}"${moved ? `; moved its ${moved} screens to "${move_to}"` : ''}.`)
  }
)

server.registerTool(
  'move_screens',
  {
    description: 'Move screens to another page (their files move to its folder), placed next to `near` or after the screens already there.',
    inputSchema: {
      screens: z.array(z.string()).min(1).describe('Files, ids or names'),
      page: z.string().describe('Destination page (name or folder)'),
      near: z.string().optional().describe('A screen on that page to place them next to'),
      document: projectArg
    }
  },
  async ({ screens: refs, page, near, document: path }) => {
    const project = cwdProject(path)
    const destination = findPage(project, page)
    if (!destination) throw new Error(`No page "${page}". Create it with create_page.`)
    let anchor = near ? screenOrThrow(project, near) : undefined
    if (anchor && anchor.page !== destination.dir) throw new Error(`"${near}" is not on "${destination.name}".`)
    const moved: string[] = []
    for (const ref of refs) {
      const result = moveScreen(project, screenOrThrow(project, ref), destination.dir, anchor)
      anchor = result
      moved.push(result.file)
    }
    return text(`Moved to "${destination.name}":\n${moved.join('\n')}`)
  }
)

server.registerTool(
  'arrange_page',
  {
    description: 'Tidy a page\'s layout: a row per section ("Checkout — …" screens together, in their current order), or one flow by name, left to right from the top left. Use after adding many screens.',
    inputSchema: {
      page: z.string().describe('Page name or folder'),
      by: z.enum(['section', 'name', 'grid']).optional().describe('section (default), name, or grid (keep order)'),
      columns: z.number().int().positive().optional().describe('Wrap rows after this many screens'),
      gap: z.number().int().positive().optional().describe('Space between screens (default 80)'),
      document: projectArg
    }
  },
  async ({ page, by, columns, gap, document: path }) => {
    const project = cwdProject(path)
    const target = findPage(project, page)
    if (!target) throw new Error(`No page "${page}".`)
    const count = arrangePage(project, target.dir, { by, columns, gap, measured: measuredSizes(project) })
    return text(`Arranged ${count} screens on "${target.name}".`)
  }
)

server.registerTool(
  'list_changes',
  {
    description: 'What changed in the document, newest first: uncommitted edits (git) and every edit the Flechita server saw, with the versions each can be compared with or restored to. Use to summarise work or answer "what did you change".',
    inputSchema: {
      all: z.boolean().optional().describe('Also list screens only recently edited (by file time)'),
      limit: z.number().int().positive().max(200).optional(),
      document: projectArg
    }
  },
  async ({ all, limit, document: path }) => {
    const project = cwdProject(path)
    const changes = listChanges(project)
    const allNew = changes.length > 0 && changes.every((c) => c.status === 'new')
    const changed = changes.filter((c) => (c.status !== null && !(allNew && c.status === 'new')) || c.versions.some((v) => v.kind === 'local'))
    const shown = (all ? changes : changed).slice(0, limit ?? 40)
    if (shown.length === 0) return text('No changes yet: nothing uncommitted, and no edits seen by the Flechita server.')
    const when = (ms: number) => new Date(ms).toISOString().replace('T', ' ').slice(0, 16)
    const rows = shown.map((c) => {
      const versions = c.versions.slice(0, 4).map((v) => `${v.id} (${v.label})`).join('; ')
      return `${c.file} | ${c.name} | edited ${when(c.mtime)}${c.status ? ` | ${c.status === 'new' ? 'not committed' : 'uncommitted changes'}` : ''}${versions ? `\n  versions: ${versions}` : ''}`
    })
    return text(`${shown.length} screen${shown.length === 1 ? '' : 's'}${all ? '' : ' changed'} (newest first):\n${rows.join('\n')}`)
  }
)

server.registerTool(
  'compare_screen',
  {
    description: 'An image of a screen next to an earlier version (default: what the latest change replaced), with the changed areas boxed, plus their positions. Use to check an edit did only what was intended.',
    inputSchema: {
      screen: z.string(),
      version: z.string().optional().describe('A version id from list_changes, e.g. local:1793… or git:HEAD'),
      theme: z.record(z.string(), z.string()).optional(),
      document: projectArg
    }
  },
  async ({ screen: ref, version, theme, document: path }) => {
    const { project, screen } = screenTarget(path, ref)
    const change = listChanges(project, 1000).find((c) => c.file === screen.file)
    const base = version ?? change?.base
    if (!base) throw new Error(`${screen.file} has no earlier version yet (none in git, and no edits seen by the Flechita server).`)
    const origin = await ensureServer()
    const query = (v?: string) =>
      `${origin}/p/${project.id}/thumb?file=${encodeURIComponent(screen.file)}&size=l${themeParam(theme)}${v ? `&version=${encodeURIComponent(v)}` : ''}&t=${Math.round(screen.mtime)}`
    const width = screen.width ?? measuredSizes(project)[screen.file]?.width ?? 720
    const result = await compareImages(query(base), query(), Math.min(2, 720 / width))
    const label = change?.versions.find((v) => v.id === base)?.label ?? base
    const areas = result.areas.map((a) => `x ${a.x}, y ${a.y}, ${a.width}×${a.height}`)
    return {
      content: [
        { type: 'image' as const, data: result.png.toString('base64'), mimeType: 'image/png' },
        {
          type: 'text' as const,
          text: `${screen.name}: ${label} (left) vs now (right). ${areas.length ? `${areas.length} changed area${areas.length === 1 ? '' : 's'} (screen px): ${areas.join('; ')}` : 'No visible differences.'}`
        }
      ]
    }
  }
)

server.registerTool(
  'restore_version',
  {
    description: 'Put a screen back to an earlier version (from list_changes). The current one is kept as a version, so this can be undone. Only when the user asked to revert.',
    inputSchema: {
      screen: z.string(),
      version: z.string().describe('A version id, e.g. local:1793… or git:HEAD'),
      with_position: z.boolean().optional().describe('Also restore its position on the canvas'),
      document: projectArg
    }
  },
  async ({ screen: ref, version, with_position, document: path }) => {
    const { project, screen } = screenTarget(path, ref)
    restoreVersion(project, screen, version, with_position)
    return text(`Restored ${rel(project, screen.file)} to ${version}. The version it replaced is in list_changes, to undo.`)
  }
)

server.registerTool(
  'create_screen',
  {
    description: `Create a screen. \`html\` is the body: one root element, the frame. It is placed right of \`near\` (or of the screen edited last) unless x/y are given. For a phone app pass \`device\` instead of a size: Flechita draws the system chrome (status bar, Dynamic Island or camera, home indicator or gesture bar) over the screen and checks it against the platform's guidelines. Returns the file path; then call screenshot.\n\nDevices:\n${describeDevices()}`,
    inputSchema: {
      name: z.string().describe('e.g. "Checkout — Payment failed · 402"'),
      html: z.string().describe('One root element; Tailwind classes and token variables available'),
      device: z.enum(DEVICE_IDS).optional().describe("A phone: sets the frame to its size, adds its system chrome and safe areas (var(--safe-top), pt-safe-top…)"),
      width: z.number().int().positive().optional().describe("Frame width, e.g. 1440 (desktop), 390 (mobile web); a device's own by default"),
      height: z.number().int().positive().optional().describe("Frame height; a device's own by default, else omit to fit the content"),
      near: z.string().optional().describe('A screen to place it next to (file, id or name); it goes on that screen\'s page'),
      page: z.string().optional().describe('Page (name or folder) when not using `near`; a new name creates the page'),
      x: z.number().optional(),
      y: z.number().optional(),
      tokens: tokensArg.describe("Token sets for this screen instead of its page's, [] for tokens.css only (usually leave it out: the page's)"),
      document: projectArg
    }
  },
  async ({ name, html, device: deviceId, width: givenWidth, height: givenHeight, near, page, x, y, tokens, document: path }) => {
    const project = cwdProject(path)
    if (tokens) checkTokenSets(project, tokens)
    const device = deviceId ? deviceOrThrow(deviceId) : undefined
    const width = givenWidth ?? device?.width
    const height = givenHeight ?? device?.height
    if (!width) throw new Error('Give the screen a `width`, or a `device` for a phone app.')
    const anchor = near ? screenOrThrow(project, near) : undefined
    const pageDir = anchor ? anchor.page : resolvePage(project, page)
    const spot = x !== undefined && y !== undefined ? { x, y } : placeScreen(project, width, height ?? 900, anchor, pageDir)
    const file = freeFileName(project, name, pageDir)
    const own = ownElementIds(project, cleanBody(html))
    writeScreen(project, file, { id: newId(new Set(listScreens(project).map((s) => s.id))), name, x: Math.round(spot.x), y: Math.round(spot.y), width, height: height ?? null, tokens, ...(device && { device: device.id }) }, own.html)
    const sets = tokenSetsFor(project, { tokens, page: pageDir })
    return text(
      `Created ${rel(project, file)} at ${Math.round(spot.x)},${Math.round(spot.y)}${device ? ` as ${device.name}` : ''}${sets.length ? `, with token sets ${sets.join(', ')}` : tokens ? ', with tokens.css only' : ''}.${elementIdsNote(own.renamed)} Call screenshot("${file}") to check it.`
    )
  }
)

server.registerTool(
  'update_screen',
  {
    description: "Change a screen's name, frame size, device or position, or replace its whole body. For partial edits, edit the file directly.",
    inputSchema: {
      screen: z.string().describe('File, id or name'),
      name: z.string().optional(),
      device: z.enum(DEVICE_IDS).nullable().optional().describe("The phone it is for (also sets its frame size), null for none"),
      width: z.number().int().positive().optional(),
      height: z.number().int().positive().nullable().optional().describe('null to fit the content'),
      x: z.number().optional(),
      y: z.number().optional(),
      html: z.string().optional().describe('New body (one root element)'),
      tokens: tokensArg
        .nullable()
        .describe("Token sets for this screen instead of its page's, [] for tokens.css only, null to use the page's again"),
      document: projectArg
    }
  },
  async ({ screen: ref, name, device: deviceId, width, height, x, y, html, tokens, document: path }) => {
    const { project, screen } = screenTarget(path, ref)
    if (tokens) checkTokenSets(project, tokens)
    const { meta, body } = readScreen(project, screen)
    const { tokens: _, ...rest } = meta
    const device = deviceId ? deviceOrThrow(deviceId) : undefined
    const next = {
      ...(tokens === null ? rest : meta),
      ...(tokens && { tokens }),
      ...(deviceId === null && { device: undefined }),
      ...(device && { device: device.id, width: device.width, height: device.height }),
      ...(name !== undefined && { name }),
      ...(width !== undefined && { width }),
      ...(height !== undefined && { height }),
      ...(x !== undefined && { x: Math.round(x) }),
      ...(y !== undefined && { y: Math.round(y) })
    }
    writeScreen(project, screen.file, next, rootFollowsHeader(html !== undefined ? cleanBody(html) : body, meta, { name }))
    const sets = tokenSetsFor(project, { tokens: next.tokens, page: screen.page })
    const setsNote = tokens === undefined ? '' : ` It gets ${sets.length ? `token sets ${sets.join(', ')}` : 'tokens.css only'}${next.tokens ? '' : ", its page's"}.`
    return text(`Updated ${rel(project, screen.file)}.${setsNote}`)
  }
)

server.registerTool(
  'duplicate_screen',
  {
    description: "Copy a screen to start a variant or another state of it, placed next to the original. The copy gets its own element ids (data-id), and a root element carrying the screen's id and name follows the copy's.",
    inputSchema: { screen: z.string(), name: z.string(), document: projectArg }
  },
  async ({ screen: ref, name, document: path }) => {
    const { project, screen } = screenTarget(path, ref)
    const { meta, body } = readScreen(project, screen)
    const spot = placeScreen(project, meta.width ?? 400, meta.height ?? 900, screen)
    const file = freeFileName(project, name, screen.page)
    const id = newId(new Set(listScreens(project).map((s) => s.id)))
    const own = ownElementIds(project, rootFollowsHeader(body, meta, { id, name }))
    writeScreen(project, file, { ...meta, id, name, x: spot.x, y: spot.y }, own.html)
    return text(`Created ${rel(project, file)} from ${screen.file}.${elementIdsNote(own.renamed)} Edit it, then screenshot.`)
  }
)

server.registerTool(
  'delete_screen',
  {
    description: 'Delete a screen file. Only when the user asked for it.',
    inputSchema: { screen: z.string(), document: projectArg }
  },
  async ({ screen: ref, document: path }) => {
    const { project, screen } = screenTarget(path, ref)
    deleteScreen(project, screen)
    return text(`Deleted ${rel(project, screen.file)}.`)
  }
)

server.registerTool(
  'screenshot',
  {
    description: 'Render a screen (or one element of it) and return the image with a report of problems: overflow, cut-off text, low text contrast, unknown icons, missing images, errors. Call after every change. `save_to` also writes the PNG to a file; the reply has the rendered page\'s URL for measuring anything else.',
    inputSchema: {
      screen: z.string().describe('File, id or name of a screen, or an element id (data-id) to capture just that element'),
      selector: z.string().optional().describe('CSS selector of one element to capture'),
      theme: z.record(z.string(), z.string()).optional().describe('e.g. { "mode": "dark" }'),
      scale: z.number().min(0.25).max(3).optional().describe('Pixel ratio; default 1, use 2 for a close look'),
      save_to: z.string().optional().describe('Write the PNG here too'),
      document: projectArg
    }
  },
  async ({ screen: ref, selector, theme, scale, save_to, document: path }) => {
    const { project, screen, element } = screenTarget(path, ref, true)
    const origin = await ensureServer()
    const url = `${origin}/p/${project.id}/render?file=${encodeURIComponent(screen.file)}${themeParam(theme)}`
    if (element && !selector) selector = `[data-id="${element}"]`
    const shot = await captureScreen(url, { scale: scale ?? 1, selector, check: true, maxSide: save_to ? undefined : 1800 })
    if (save_to) {
      const out = isAbsolute(save_to) ? save_to : resolve(save_to)
      mkdirSync(dirname(out), { recursive: true })
      writeFileSync(out, shot.png)
    }
    if (shot.issues.some((i) => i.startsWith('Unknown icon "sf:')) && sfUnavailable()) shot.issues.push(sfUnavailable())
    for (const target of brokenLinks(project, readScreen(project, screen).body)) {
      shot.issues.push(`data-goto="${target}" names no screen: use a screen id from list_screens, or "back".`)
    }
    const report = shot.issues.length ? `Problems:\n- ${shot.issues.join('\n- ')}` : 'No layout problems found.'
    return {
      content: [
        { type: 'image' as const, data: shot.png.toString('base64'), mimeType: 'image/png' },
        {
          type: 'text' as const,
          text: `${element ? `Element ${element} (selector ${selector}) in ` : ''}${screen.name} (${screen.file}), ${shot.width}×${shot.height}${save_to ? `, saved to ${save_to}` : ''}.\n${report}\nRendered page, to measure in a browser while Flechita runs: ${url}`
        }
      ]
    }
  }
)

server.registerTool(
  'get_tokens',
  {
    description:
      "The project's design tokens (CSS custom properties in tokens.css), their theme values, the token sets in tokens/ (extra design systems a page opts into, e.g. one per visual style) and the Tailwind utilities they map to. Pass `set` for one set's tokens.",
    inputSchema: { set: z.string().optional().describe('A token set name, e.g. "campo"'), document: projectArg }
  },
  async ({ set, document: path }) => {
    const project = cwdProject(path)
    const sets = listTokenSets(project)
    const describe = (file: string) => {
      const tokens = parseTokens(readFileSync(file, 'utf8'))
      const lines = Object.entries(tokens.root).map(([k, v]) => `--${k}: ${v}`)
      const themed = Object.entries(tokens.themes).map(
        ([sel, vars]) => `${sel.split(',')[0]!.trim()}: ${Object.entries(vars).map(([k, v]) => `--${k}=${v}`).join(', ')}`
      )
      return lines.join('\n') + (themed.length ? `\n\nTheme values:\n${themed.join('\n')}` : '')
    }
    const used = (name: string) => {
      const pages = listPages(project).filter((p) => p.tokens?.includes(name)).map((p) => p.name)
      const screens = listScreens(project).filter((s) => s.tokens?.includes(name)).length
      return [pages.length ? `pages ${pages.join(', ')}` : '', screens ? `${screens} screen${screens === 1 ? '' : 's'} of their own` : ''].filter(Boolean).join('; ') || 'not used yet'
    }
    const utilities = (names: string[]) =>
      tailwindTheme(project, undefined, names)
        .split('\n')
        .filter((l) => l.startsWith('--'))
        .map((l) => l.replace(/:.*$/, ''))
        .join(' ')
    if (set) {
      checkTokenSets(project, [set])
      const file = tokenSetPath(project, set)
      return text(
        `Token set "${set}" (${file}), on top of tokens.css for ${used(set)}. Its values override tokens.css where names match.\n${describe(file)}` +
          `\n\nTailwind theme keys with this set: ${utilities([set])}`
      )
    }
    const file = join(project.dir, 'tokens.css')
    const base = existsSync(file) ? `Tokens (${file}):\n${describe(file)}` : 'The project has no tokens.css yet.'
    return text(
      base +
        `\n\nToken sets (${TOKEN_SETS_DIR}/<name>.css; a page or screen opts in with update_page/create_screen({ tokens })): ${
          sets.length ? `\n${sets.map((s) => `- ${s}: ${used(s)}`).join('\n')}` : 'none yet. Add one when a page needs its own design system (e.g. a visual style the product offers) without touching tokens.css.'
        }` +
        `\n\nTailwind theme keys (use as utilities, e.g. --color-primary → bg-primary): ${utilities([])}`
    )
  }
)

server.registerTool(
  'list_components',
  {
    description: 'Components in the project (markup marked data-component-def / data-component): where each is defined and how often it is used.',
    inputSchema: { query: z.string().optional(), document: projectArg }
  },
  async ({ query, document: path }) => {
    const project = cwdProject(path)
    let components = listComponents(project)
    if (query) components = components.filter((c) => c.name.toLowerCase().includes(query.toLowerCase()))
    if (components.length === 0) return text('No components found.')
    return text(components.map((c) => `${c.name} | ${c.definedIn ? `defined in ${c.definedIn}` : 'no definition'} | ${c.uses} uses`).join('\n'))
  }
)

server.registerTool(
  'get_component',
  {
    description: "A component's markup to reuse: its definition, or its first use when it has no definition.",
    inputSchema: { name: z.string(), document: projectArg }
  },
  async ({ name, document: path }) => {
    const project = cwdProject(path)
    const found = componentMarkup(project, name)
    if (!found) throw new Error(`No component "${name}". Call list_components.`)
    return text(`${found.isDefinition ? 'Definition' : 'First use'} in ${found.file}:\n\n${found.html}`)
  }
)

server.registerTool(
  'search_icons',
  {
    description:
      'Find icon names by meaning, e.g. "calendar", "share", "trash". `set`: "lucide" (default; <i data-icon="lucide:NAME">), "sf" for iOS screens (SF Symbols; <i data-icon="sf:NAME">), "material" for Android screens (Material Symbols; <i data-icon="material:NAME">).',
    inputSchema: {
      query: z.string(),
      set: z.enum(['lucide', 'sf', 'material']).optional().describe('Icon set: lucide (web), sf (iOS), material (Android)'),
      limit: z.number().int().positive().max(100).optional()
    }
  },
  async ({ query, set, limit }) => {
    const terms = query.toLowerCase().split(/[\s_.-]+/).filter(Boolean)
    if (set === 'sf' || set === 'material') {
      const why = set === 'sf' ? sfUnavailable() : ''
      if (why) return text(why)
      const entries = set === 'sf' ? sfSymbolIndex() : materialSymbolNames().map((name) => ({ name, words: [] as string[] }))
      const sep = set === 'sf' ? '.' : '_'
      const scored = entries
        .map(({ name, words }) => {
          const parts = name.split(sep)
          let score = 0
          for (const t of terms) {
            if (name === t) score += 25
            else if (parts[0] === t) score += 8
            else if (parts.includes(t)) score += 6
            else if (name.includes(t)) score += 3
            if (words.includes(t)) score += 3
            else if (words.some((w) => w.includes(t))) score += 1
          }
          return { name, score }
        })
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score || a.name.length - b.name.length)
        .slice(0, limit ?? 30)
      const how =
        set === 'sf'
          ? 'Use as <i data-icon="sf:NAME" data-weight="regular">; weights ultralight…black, match the text beside it. ".fill" names are the filled versions.'
          : 'Use as <i data-icon="material:NAME">; "material:NAME-fill" is filled, "material-rounded:" and "material-sharp:" the other styles.'
      return text(scored.length ? `${scored.map((x) => x.name).join(', ')}\n\n${how}` : `No icons match "${query}".`)
    }
    const tags = JSON.parse(readFileSync(join(ROOT, 'node_modules', 'lucide-static', 'tags.json'), 'utf8')) as Record<string, string[]>
    for (const name of brandIcons()) tags[name] = ['brand', 'logo']
    const scored = Object.entries(tags)
      .map(([name, words]) => {
        let score = 0
        for (const t of terms) {
          if (name === t) score += 25
          else if (name.split('-').includes(t)) score += 6
          else if (name.includes(t)) score += 4
          if (words.some((w) => w === t)) score += 3
          else if (words.some((w) => w.includes(t))) score += 1
        }
        return { name, score }
      })
      .filter((x) => x.score > 0 && iconExists(`lucide:${x.name}`))
      .sort((a, b) => b.score - a.score || a.name.length - b.name.length)
      .slice(0, limit ?? 30)
    return text(scored.length ? scored.map((x) => x.name).join(', ') : `No icons match "${query}".`)
  }
)

server.registerTool(
  'get_selection',
  {
    description: 'What the user selected in the Flechita viewer: the screen, and the element they clicked with its markup, path of names and CSS selector.',
    inputSchema: {}
  },
  async () => {
    const selection = await serverJson<null | {
      project: string
      projectDir: string
      screen: string
      screenId?: string
      screenName: string
      element?: { selector: string; tag: string; id?: string; path: string; text: string; html: string; component?: string } | null
      at: string
    }>('/api/selection')
    if (!selection?.screen) return text('Nothing is selected in the viewer. Ask the user to click the screen or element in Flechita.')
    const file = join(selection.projectDir, 'screens', selection.screen)
    const fromCwd = relative(process.cwd(), file)
    const el = selection.element
    return text(
      `Screen: ${selection.screenName}${selection.screenId ? ` (id ${selection.screenId})` : ''}\nDocument: ${selection.projectDir}\nFile: ${fromCwd.startsWith('..') ? file : fromCwd}\nSelected at: ${selection.at}` +
        (el
          ? `\n\nElement: <${el.tag}>${el.id ? ` id ${el.id}` : ''}${el.component ? ` (component ${el.component})` : ''}\nPath: ${el.path || '(no names)'}\nSelector: ${el.selector}\nText: ${el.text || '(none)'}\n\nMarkup:\n${el.html}`
          : '\n\nNo element inside the screen is selected; the whole screen is.')
    )
  }
)

server.registerTool(
  'open_viewer',
  {
    description: 'Show the project, or one screen of it, in the Flechita viewer (focuses an open viewer tab, or opens one in the browser).',
    inputSchema: { screen: z.string().optional(), document: projectArg }
  },
  async ({ screen: ref, document: path }) => {
    const { project, screen } = ref ? screenTarget(path, ref, true) : { project: cwdProject(path), screen: undefined }
    const how = await showInViewer(project.id, screen?.file)
    return text(`${how === 'focused' ? 'Showing' : 'Opened'} ${screen ? screen.name : project.config.name} in the Flechita viewer.`)
  }
)

// -- Flows: click-through prototypes

function describeFlow(project: Project, flow: { name: string; start: string; description?: string }): string {
  const start = findScreen(project, flow.start)
  const head = `"${flow.name}"${flow.description ? ` (${flow.description})` : ''}`
  if (!start) return `${head}: its start screen "${flow.start}" no longer exists. save_flow it with another start.`
  const map = mapFlow(project, start)
  const label = (s: Screen) => `${s.name} (${s.id})`
  const lines = map.screens.map((s) => {
    const to = [...new Set(map.links.filter((l) => l.from === s).map((l) => label(l.to)))]
    return `  ${label(s)}${to.length ? ` → ${to.join(', ')}` : ''}`
  })
  const broken = map.broken.map((b) => `  ${label(b.from)}: data-goto="${b.target}" names no screen`)
  return (
    `${head} starts at ${label(start)} and reaches ${map.screens.length} screen${map.screens.length === 1 ? '' : 's'}:\n${lines.join('\n')}` +
    (broken.length ? `\nBroken links:\n${broken.join('\n')}` : '') +
    (map.deadEnds.length ? `\nEnds (no data-goto on): ${map.deadEnds.map(label).join(', ')}` : '')
  )
}

server.registerTool(
  'list_flows',
  {
    description: 'The click-through prototypes (flows) in the document: where each starts, which screens its data-goto links reach, broken links and ends.',
    inputSchema: { document: projectArg }
  },
  async ({ document: path }) => {
    const project = cwdProject(path)
    const flows = listFlows(project)
    if (!flows.length) return text('No flows yet. Link elements with data-goto="<screen id>", then save_flow to name where a flow starts.')
    return text(flows.map((f) => describeFlow(project, f)).join('\n\n'))
  }
)

server.registerTool(
  'save_flow',
  {
    description:
      'Name a click-through prototype and the screen it starts at (adds it, or replaces the flow with that name). The links between screens are in the screens: an element with data-goto="<screen id>" goes there when clicked in Play mode, data-goto="back" goes back. Only when the user asked for a prototype or a flow to click through. Returns the screens the flow reaches and any broken links.',
    inputSchema: {
      name: z.string().describe('e.g. "Option A — Plan first"'),
      start: z.string().describe('The screen it starts at (id, file or name)'),
      description: z.string().optional().describe('One line: what this flow tries, shown in the viewer'),
      rename: z.string().optional().describe('The current name, to rename that flow'),
      document: projectArg
    }
  },
  async ({ name, start, description, rename, document: path }) => {
    const { project, screen } = screenTarget(path, start)
    const flow = saveFlow(project, { name, start: screen.id, description }, rename)
    return text(`Saved flow. ${describeFlow(project, flow)}\n\nOpen it with play_flow({ flow: "${flow.name}" }).`)
  }
)

server.registerTool(
  'delete_flow',
  {
    description: 'Remove a flow (its name and start). The data-goto links in the screens stay. Only when the user asked.',
    inputSchema: { name: z.string(), document: projectArg }
  },
  async ({ name, document: path }) => {
    const project = cwdProject(path)
    deleteFlow(project, name)
    return text(`Deleted flow "${name}".`)
  }
)

server.registerTool(
  'play_flow',
  {
    description: 'Open a flow (or any screen) in the viewer\'s Play mode: full screen, clicking data-goto elements moves through the screens, so the user can try it.',
    inputSchema: {
      flow: z.string().optional().describe('A flow name (list_flows)'),
      screen: z.string().optional().describe('Or a screen to play from'),
      document: projectArg
    }
  },
  async ({ flow: name, screen: ref, document: path }) => {
    let project: Project
    let file: string | undefined
    let flowName: string | undefined
    if (ref) {
      const target = screenTarget(path, ref)
      project = target.project
      file = target.screen.file
    } else {
      project = cwdProject(path)
      const flows = listFlows(project)
      const flow = name ? flows.find((f) => f.name.toLowerCase() === name.toLowerCase()) : flows[0]
      if (!flow) throw new Error(name ? `No flow "${name}". Flows: ${flows.map((f) => f.name).join(', ') || 'none yet (save_flow)'}.` : 'No flows yet: save_flow first, or pass a screen.')
      const start = findScreen(project, flow.start)
      if (!start) throw new Error(`The start screen of "${flow.name}" no longer exists; save_flow it with another start.`)
      file = start.file
      flowName = flow.name
    }
    const how = await showInViewer(project.id, file, { flow: flowName })
    return text(`${how === 'focused' ? 'Playing' : 'Opened'} ${flowName ? `flow "${flowName}"` : file} in the Flechita viewer. The user clicks through it; Esc leaves Play mode.`)
  }
)

// ---------------------------------------------------------------------------
// The cache: thumbnails and measured sizes the server keeps per document (version history lives
// next to them and is never cleared here).

interface CacheDoc {
  id: string
  name: string
  path: string | null
  exists: boolean | null
  open: boolean
  lastUsed: number | null
  thumbs: { bytes: number; files: number }
  sizes: number
  history: { bytes: number; files: number }
  bytes: number
  clearable: number
}

const gb = (bytes: number) => formatBytes(bytes)

server.registerTool(
  'cache_status',
  {
    description:
      "How much disk Flechita's cache uses (~/.flechita/cache), per document: thumbnails and measured sizes (safe to clear, regenerated on demand) and version history (kept; restore_version needs it). Says which documents no longer exist.",
    inputSchema: {}
  },
  async () => {
    const status = await serverJson<{ total: number; limit: number | null; root: string; documents: CacheDoc[]; shared: { name: string; bytes: number }[] }>('/api/cache')
    const day = 86_400_000
    const lines = status.documents.map((d) => {
      const state = d.open ? 'open' : d.exists === false ? 'MISSING' : d.exists === null ? 'unknown path' : 'exists'
      const used = d.lastUsed ? `${Math.round((Date.now() - d.lastUsed) / day)} d ago` : 'never'
      return `${d.id} | ${d.name} | ${d.path ?? '?'} | ${state} | used ${used} | total ${gb(d.bytes)} | thumbnails ${gb(d.thumbs.bytes + d.sizes)} (${d.thumbs.files} files) | history ${gb(d.history.bytes)}`
    })
    const missing = status.documents.filter((d) => d.exists === false)
    const thumbs = status.documents.reduce((a, d) => a + d.clearable, 0)
    return text(
      `Cache ${status.root}: ${gb(status.total)}${status.limit ? ` (limit ${gb(status.limit)}; thumbnails are evicted least recently used first above it)` : ' (no size limit)'}.\n` +
        `Clearable thumbnails: ${gb(thumbs)}. Documents that no longer exist: ${missing.length} (${gb(missing.reduce((a, d) => a + d.bytes, 0))}).\n` +
        `Shared: ${status.shared.map((s) => `${s.name} ${gb(s.bytes)}`).join(', ') || 'none'}.\n\n` +
        `id | name | path | state | last used | total | thumbnails | history\n${lines.join('\n')}`
    )
  }
)

server.registerTool(
  'clear_cache',
  {
    description:
      "Frees disk space in Flechita's cache. thumbnails: a document's thumbnails and measured sizes (or every document's), regenerated when next shown. missing-documents: the whole cache of documents that no longer exist. unused-days: documents not used for `days` (their thumbnails, or everything when the document is gone). Version history is never removed for documents that exist. Thumbnails an open viewer shows are kept. Use dry_run first to see what it frees.",
    inputSchema: {
      scope: z.enum(['thumbnails', 'missing-documents', 'unused-days']),
      document: z.string().optional().describe('thumbnails only: a document (path, name, or cache id from cache_status); all documents when left out'),
      days: z.number().int().min(0).optional().describe('unused-days only: how long unused (default 30)'),
      dry_run: z.boolean().optional().describe('Say what would be freed without deleting')
    }
  },
  async ({ scope, document: doc, days, dry_run }) => {
    let id: string | undefined
    if (scope === 'thumbnails' && doc) id = /^[0-9a-f]{10}$/.test(doc) ? doc : cwdProject(doc).id
    const result = await serverJson<{ summary: string; failed: number }>('/api/cache/clear', {
      method: 'POST',
      body: JSON.stringify({ scope, id, days: days ?? 30, dryRun: dry_run === true })
    })
    return { ...text(result.summary), ...(result.failed ? { isError: true } : {}) }
  }
)

server.server.onclose = () => endSession(SESSION)
// A disconnected stdio client cannot request more screenshots. Don't keep Chromium
// and the MCP process around for the usual idle timeout (the Windows relay waits for exit).
process.stdin.once('end', () => void closeBrowser())
await server.connect(new StdioServerTransport())
