// The Flechita viewer: a home with recent documents, a tab per open document, and for each a
// sidebar (pages, screens, changes), the canvas, an inspector, and before/after comparison.
// It only shows: designs are made by agents through the MCP tools.
import {
  ago,
  api,
  escapeHtml,
  post,
  preference,
  renderUrl,
  sectionOf,
  shortName,
  thumbUrl,
  toast,
  type Change,
  type DocDetail,
  type DocSummary,
  type ElementInfo,
  type ScreenInfo,
  type WorktreeChanges
} from './api'
import * as canvas from './canvas'
import * as changes from './changes'
import { closePlay, openPlay, playing, updatePlay } from './play'
import { askBackground, closeSettings, openSettings, settingsOpen } from './settings'
import { essentials, keysHtml, modifier, windows } from './shortcuts'

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const homeEl = $<HTMLElement>('home')
const docview = $<HTMLElement>('docview')
const tabsEl = $<HTMLElement>('tabs')
const homeTab = $<HTMLButtonElement>('home-tab')
const docTools = $<HTMLElement>('doc-tools')
const sidebar = $<HTMLElement>('sidebar')
const panel = $<HTMLElement>('panel')
const compareEl = $<HTMLElement>('compare')
const canvasEl = $<HTMLDivElement>('canvas')
const emptyEl = $<HTMLDivElement>('empty')
const search = $<HTMLInputElement>('search')
const results = $<HTMLUListElement>('results')
const zoomButton = $<HTMLButtonElement>('zoom')
const live = $<HTMLSpanElement>('live')
const themesBox = $<HTMLDivElement>('themes')

// A phone gets the viewer made for it (lists, one screen at a time), on the same address after #.
if (matchMedia('(pointer: coarse) and (max-width: 700px)').matches) location.replace(`/m${location.search}${location.hash}`)

/** The native app passes Open/Import to its own dialogs. */
// A checkout-backed window can outlive an upgrade of the local server.
const handlers = (window as any).webkit?.messageHandlers
const bridge = (handlers?.flechita ?? handlers?.easel) as { postMessage(m: unknown): void } | undefined

const webview = (window as any).chrome?.webview as {
  postMessage(action: string): void
  addEventListener(type: 'message', listener: (event: MessageEvent<string>) => void): void
} | undefined
webview?.addEventListener('message', (event) => void openPath(event.data))

if (windows) {
  $('open-settings').title = 'Settings (Ctrl+,)'
  document.querySelector('.search-alt')!.textContent = 'Ctrl+F'
  document.querySelector<HTMLElement>('kbd[title]')!.title = 'Or Ctrl+F'
}

interface DocState {
  detail: DocDetail
  page: string
  theme: Record<string, string>
  changes: Change[] | null
  /** What the document's copies in other worktrees changed. */
  worktrees: WorktreeChanges[] | null
  /** Changes newer than this are marked unseen. */
  seenAt: number
  /** Changes seen one by one (opened), by key: when each was seen. */
  seen: Record<string, number>
  selected: { file: string; element: ElementInfo | null } | null
  sideTab: 'screens' | 'changes'
  filter: string
  collapsed: Set<string>
}

let recents: DocSummary[] = []
const docs = new Map<string, DocState>()
let tabs: string[] = JSON.parse(preference('tabs') ?? '[]')
let active: string | 'home' = 'home'
let docEvents: EventSource | null = null

const current = () => (active === 'home' ? undefined : docs.get(active))

// ---------------------------------------------------------------------------
// Startup

/** The canvas's zoom, shown in the header unless a comparison (with its own zoom) is open. */
let canvasZoom = '100%'
canvas.initCanvas(canvasEl, {
  onSelect: (file, element) => select(file, element),
  onSelectionRefresh(file, element) {
    const selected = current()?.selected
    if (selected?.file !== file || !selected.element) return
    const refreshSelector = selected.element.selector
    selected.element = element
    renderPanel()
    void post('/api/selection', { project: active, screen: file, refreshSelector, element })
  },
  onCopyId: (file) => copyScreenId(file),
  onZoom: (z) => {
    canvasZoom = `${Math.round(z * 100)}%`
    if (!compareView) zoomButton.textContent = canvasZoom
  }
})

async function start() {
  connectGlobal()
  await loadRecents()
  tabs = tabs.filter(known)
  const [hashDoc, ...rest] = location.hash.slice(1).split('/')
  const hashFile = rest.length ? decodeURIComponent(rest.join('/')) : undefined
  const play = new URLSearchParams(location.search).get('play')
  // Let people try their first document before asking about a login service.
  if (recents.length && play === null) void askBackground()
  if (play !== null) history.replaceState(null, '', `/${location.hash}`)
  if (hashDoc && known(hashDoc)) {
    await openDoc(hashDoc, hashFile)
    if (play !== null) startPlay({ flow: play || undefined, file: play ? undefined : hashFile })
  } else {
    const last = preference('active')
    if (last && tabs.includes(last)) await openDoc(last)
    else showHome()
  }
}

async function loadRecents() {
  recents = await api<DocSummary[]>('/api/projects')
}

/** A recent document, or another worktree's copy of one. */
function known(id: string) {
  return recents.some((r) => r.id === id || r.copies?.includes(id))
}

// App-wide requests: an agent or the app asks to show a document.
function connectGlobal() {
  const events = new EventSource('/api/events')
  events.onmessage = (e) => {
    const msg = JSON.parse(e.data)
    if (msg.type === 'show') {
      webview?.postMessage('focus')
      window.focus()
      void loadRecents()
        .then(() => openDoc(msg.id, msg.file ?? undefined))
        .then(() => msg.play && startPlay({ flow: msg.play.flow ?? undefined, file: msg.play.flow ? undefined : (msg.file ?? undefined) }))
    }
  }
  let version: string | undefined
  events.onopen = async () => {
    // When the server comes back running newer code, load the newer viewer too.
    try {
      const h = await api<{ version: string }>('/api/health')
      if (version && h.version !== version) location.reload()
      version = h.version
    } catch {}
  }
}

;(window as any).flechitaShow = (id: string, file?: string) => void loadRecents().then(() => openDoc(id, file))

// ---------------------------------------------------------------------------
// Tabs

function saveTabs() {
  localStorage.setItem('flechita:tabs', JSON.stringify(tabs))
  localStorage.setItem('flechita:active', active)
}

function renderTabs() {
  homeTab.classList.toggle('active', active === 'home')
  tabsEl.innerHTML = tabs
    .map((id) => {
      const r = recents.find((x) => x.id === id)
      const state = docs.get(id)
      const name = state?.detail.name ?? r?.name ?? id
      const branch = state?.detail.worktree
      const unseen = state ? unseenCount(state) : 0
      return `<div class="tab${id === active ? ' active' : ''}" data-id="${id}" title="${escapeHtml(state?.detail.dir ?? r?.dir ?? '')}">
        <span class="tab-name">${escapeHtml(name)}</span>${branch ? `<span class="tab-branch">${escapeHtml(branch)}</span>` : ''}${unseen ? `<span class="tab-dot" title="${unseen} unseen changes"></span>` : ''}
        <button class="tab-close" data-close="${id}" aria-label="Close ${escapeHtml(name)}">×</button>
      </div>`
    })
    .join('')
}

tabsEl.addEventListener('click', (e) => {
  const close = (e.target as HTMLElement).closest('[data-close]') as HTMLElement | null
  if (close) {
    closeTab(close.dataset.close!)
    return
  }
  const tab = (e.target as HTMLElement).closest('.tab') as HTMLElement | null
  if (tab) void openDoc(tab.dataset.id!)
})
tabsEl.addEventListener('auxclick', (e) => {
  const tab = (e.target as HTMLElement).closest('.tab') as HTMLElement | null
  if (tab && e.button === 1) closeTab(tab.dataset.id!)
})
homeTab.addEventListener('click', () => showHome())

function closeTab(id: string) {
  const i = tabs.indexOf(id)
  if (i < 0) return
  tabs.splice(i, 1)
  docs.delete(id)
  if (active === id) {
    const next = tabs[Math.min(i, tabs.length - 1)]
    if (next) void openDoc(next)
    else showHome()
  } else renderTabs()
  saveTabs()
}

// ---------------------------------------------------------------------------
// Home

function showHome() {
  active = 'home'
  docEvents?.close()
  docEvents = null
  history.replaceState(null, '', '#')
  document.title = 'Flechita'
  homeEl.hidden = false
  docview.hidden = true
  docTools.hidden = true
  renderTabs()
  saveTabs()
  void loadRecents().then(renderHome)
  renderHome()
}

function renderHome() {
  if (active !== 'home') return
  const cards = recents
    .map((r) => {
      const preview = r.preview ? thumbUrl(r.id, r.preview, defaultTheme(r), 'l', String(r.modified)) : ''
      return `<article class="doc-card" data-id="${r.id}" tabindex="0">
        <div class="doc-preview">${preview ? `<img src="${preview}" alt="" loading="lazy">` : ''}</div>
        <div class="doc-meta">
          <h3>${escapeHtml(r.name)}</h3>
          <p class="muted">${r.pageCount > 1 ? `${r.pageCount} pages · ` : ''}${r.screenCount} screen${r.screenCount === 1 ? '' : 's'}${r.modified ? ` · edited ${ago(r.modified)}` : ''}</p>
          ${r.copies?.length ? `<p class="muted">Also in ${r.copies.length} worktree${r.copies.length === 1 ? '' : 's'}</p>` : ''}
          <p class="path" title="${escapeHtml(r.dir)}">${escapeHtml(r.dir.replace(/^\/Users\/[^/]+/, '~'))}</p>
        </div>
        <button class="doc-remove" data-remove="${r.id}" title="Remove from recents" aria-label="Remove ${escapeHtml(r.name)} from recents">×</button>
      </article>`
    })
    .join('')
  homeEl.innerHTML = `
    <div class="home-inner">
      <div class="home-head">
        <div>
          <h1>${recents.length ? 'Recent' : 'Welcome to Flechita'}</h1>
          <p>Point at a button. Your agent knows which one.</p>
        </div>
        <div class="home-actions">
          ${recents.length ? '<button class="btn" data-act="sample">Play sample</button>' : ''}
          <button class="btn" data-act="import">Import .pen…</button>
          <button class="btn primary" data-act="open">Open…</button>
        </div>
      </div>
      ${
        recents.length
          ? `<div class="doc-grid">${cards}</div>`
          : `<section class="home-empty">
              <img src="/_flechita/kingfisher.webp" alt="Illustration of the kingfisher from Field notes">
              <div>
                <h2>Try Field notes</h2>
                <p>Does <strong>Share sighting</strong> reveal the bird’s location? Play the sample to try both choices.</p>
                <p>On the canvas, select that button to see the ID and HTML your agent can read. Edits stay in your local copy.</p>
                <div class="home-actions">
                  <button class="btn primary" data-act="sample">Play sample</button>
                  <button class="btn" data-act="canvas">Open on canvas</button>
                </div>
              </div>
            </section>
            <p class="home-start">Ready to design your own screens? <button class="link" data-act="agents">Connect an agent</button></p>`
      }
      <div id="open-path" class="open-path" hidden>
        <input id="open-input" type="text" placeholder="/path/to/repo, a .flechita document, or a .pen file" spellcheck="false">
        <button class="btn primary" data-act="open-path">Open</button>
      </div>
    </div>`
}

homeEl.addEventListener('click', async (e) => {
  const target = e.target as HTMLElement
  const remove = target.closest('[data-remove]') as HTMLElement | null
  if (remove) {
    await api(`/api/projects/${remove.dataset.remove}`, { method: 'DELETE' })
    tabs = tabs.filter((t) => t !== remove.dataset.remove)
    saveTabs()
    await loadRecents()
    renderTabs()
    renderHome()
    return
  }
  const act = (target.closest('[data-act]') as HTMLElement | null)?.dataset.act
  if (act === 'agents') return openSettings('agents')
  if (act === 'sample' || act === 'canvas') {
    try {
      const sample = await post<DocSummary>('/api/sample', {})
      await loadRecents()
      await openDoc(sample.id)
      if (act === 'sample' && active === sample.id) startPlay({})
    } catch (error) {
      toast((error as Error).message)
    }
    return
  }
  if (act === 'open' || act === 'import') {
    if (webview) webview.postMessage(act)
    else if (bridge) bridge.postMessage({ action: act })
    else {
      const box = $<HTMLDivElement>('open-path')
      box.hidden = false
      $<HTMLInputElement>('open-input').focus()
    }
    return
  }
  if (act === 'open-path') {
    await openPath($<HTMLInputElement>('open-input').value.trim())
    return
  }
  const card = target.closest('.doc-card') as HTMLElement | null
  if (card) void openDoc(card.dataset.id!)
})
homeEl.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && (e.target as HTMLElement).id === 'open-input') void openPath((e.target as HTMLInputElement).value.trim())
  if (e.key === 'Enter' && (e.target as HTMLElement).classList.contains('doc-card')) void openDoc((e.target as HTMLElement).dataset.id!)
})

/** Opens what a path points at (in the browser, where there is no file dialog). */
async function openPath(path: string) {
  if (!path) return
  try {
    const doc = path.endsWith('.pen')
      ? await post<DocSummary>('/api/import', { path })
      : await post<DocSummary>('/api/open', { path })
    await loadRecents()
    await openDoc(doc.id)
  } catch (error) {
    const err = error as Error & { status?: number }
    if (err.status === 404 && confirm(`${err.message}\n\nCreate a new document there?`)) {
      const doc = await post<DocSummary>('/api/open', { path, init: true })
      await loadRecents()
      await openDoc(doc.id)
    } else if (err.status !== 404) alert(err.message)
  }
}

function defaultTheme(r: { themes: Record<string, string[]> }) {
  return Object.fromEntries(Object.entries(r.themes).map(([axis, values]) => [axis, values[0]!]))
}

// ---------------------------------------------------------------------------
// Documents

async function openDoc(id: string, file?: string) {
  let state = docs.get(id)
  if (!state) {
    let detail: DocDetail
    try {
      detail = await api<DocDetail>(`/api/projects/${id}`)
    } catch {
      showHome()
      return
    }
    const savedTheme = JSON.parse(preference(`theme:${id}`) ?? '{}') as Record<string, string>
    const theme = Object.fromEntries(
      Object.entries(detail.themes).map(([axis, values]) => [axis, savedTheme[axis] && values.includes(savedTheme[axis]) ? savedTheme[axis] : values[0]!])
    )
    const pages = detail.pages.map((p) => p.dir)
    const savedPage = preference(`page:${id}`)
    state = {
      detail,
      page: savedPage !== null && pages.includes(savedPage) ? savedPage : (pages[0] ?? ''),
      theme,
      changes: null,
      worktrees: null,
      seenAt: Number(preference(`seen:${id}`) ?? Date.now()),
      seen: JSON.parse(preference(`seen-each:${id}`) ?? '{}') as Record<string, number>,
      selected: null,
      sideTab: 'screens',
      filter: '',
      collapsed: new Set()
    }
    if (!preference(`seen:${id}`)) localStorage.setItem(`flechita:seen:${id}`, String(state.seenAt))
    docs.set(id, state)
  }
  if (!tabs.includes(id)) tabs.push(id)
  const switching = active !== id
  active = id
  saveTabs()
  homeEl.hidden = true
  docview.hidden = false
  docTools.hidden = false
  document.title = `${state.detail.name} · Flechita`
  if (file) {
    const screen = state.detail.screens.find((s) => s.file === file)
    if (screen) state.page = screen.page
  }
  if (switching || file) showPage(state, file)
  renderTabs()
  renderThemes()
  // Another document's sidebar starts at the top.
  if (switching) sidebar.replaceChildren()
  renderSidebar()
  if (file) select(file, null)
  else renderPanel()
  connectDoc(id)
  void loadChanges(state)
}

function pageScreens(state: DocState) {
  return state.detail.screens.filter((s) => s.page === state.page)
}

function showPage(state: DocState, focus?: string) {
  localStorage.setItem(`flechita:page:${active}`, state.page)
  const screens = pageScreens(state)
  canvas.setScreens(active, `${active}:${state.page}`, screens, state.theme, focus)
  emptyEl.hidden = state.detail.screens.length > 0
  if (!emptyEl.hidden) {
    emptyEl.innerHTML = `<div><h2>${escapeHtml(state.detail.name)} has no screens yet</h2><p>Ask your agent to design one; it appears here as it is written.</p></div>`
  }
  if (state.selected) canvas.selectCard(state.selected.file, state.selected.element)
  history.replaceState(null, '', `#${active}${state.selected ? `/${encodeURIComponent(state.selected.file)}` : ''}`)
}

function setPage(page: string, focus?: string) {
  const state = current()
  if (!state || (state.page === page && !focus)) return
  state.page = page
  showPage(state, focus)
  renderSidebar({ newList: state.sideTab === 'screens' })
}

function renderThemes() {
  const state = current()
  themesBox.innerHTML = ''
  if (!state) return
  for (const [axis, values] of Object.entries(state.detail.themes)) {
    if (values.length < 2) continue
    const sel = document.createElement('select')
    sel.className = 'select'
    sel.title = `Theme: ${axis}`
    sel.innerHTML = values.map((v) => `<option value="${escapeHtml(v)}">${escapeHtml(v)}</option>`).join('')
    sel.value = state.theme[axis] ?? values[0]!
    sel.onchange = () => {
      state.theme[axis] = sel.value
      localStorage.setItem(`flechita:theme:${active}`, JSON.stringify(state.theme))
      canvas.setTheme(state.theme)
    }
    themesBox.append(sel)
  }
}

// -- live updates for the open document

function connectDoc(id: string) {
  docEvents?.close()
  docEvents = new EventSource(`/p/${id}/events`)
  docEvents.onopen = () => live.classList.add('on')
  docEvents.onerror = () => live.classList.remove('on')
  docEvents.onmessage = (e) => {
    const msg = JSON.parse(e.data)
    if (msg.type === 'change') scheduleRefresh(msg.files as string[])
    if (msg.type === 'worktree-change') scheduleWorktrees()
    if (msg.type === 'focus' && msg.file) void openDoc(id, msg.file)
  }
}

let refreshTimer: number | undefined
let refreshFiles = new Set<string>()
function scheduleRefresh(files: string[]) {
  for (const f of files) refreshFiles.add(f)
  live.classList.add('flash')
  setTimeout(() => live.classList.remove('flash'), 600)
  clearTimeout(refreshTimer)
  refreshTimer = window.setTimeout(() => void refresh(), 200)
}

async function refresh() {
  const id = active
  const state = current()
  if (!state) return
  const files = [...refreshFiles]
  refreshFiles = new Set()
  const detail = await api<DocDetail>(`/api/projects/${id}`)
  if (active !== id) return
  state.detail = detail
  updatePlay(detail, files)
  if (files.some((f) => !f.startsWith('screens/'))) {
    if (files.includes('manifest.json')) renderThemes()
    canvas.reloadAll()
  }
  if (!detail.pages.some((p) => p.dir === state.page)) state.page = detail.pages[0]?.dir ?? ''
  const added = canvas.updateScreens(pageScreens(state))
  // A screen added on another page: say where it is.
  const elsewhere = files
    .filter((f) => f.startsWith('screens/') && f.endsWith('.html'))
    .map((f) => f.slice(8))
    .filter((f) => !added.includes(f) && detail.screens.find((s) => s.file === f && s.page !== state.page))
  if (elsewhere.length) toast(`${elsewhere.length} screen${elsewhere.length === 1 ? '' : 's'} changed on other pages: see Changes`)
  emptyEl.hidden = detail.screens.length > 0
  await loadChanges(state)
  renderSidebar()
  renderTabs()
  if (state.selected) renderPanel()
}

async function loadChanges(state: DocState) {
  void loadWorktrees(state)
  try {
    state.changes = await api<Change[]>(`/api/projects/${state.detail.id}/changes`)
  } catch {
    state.changes = []
  }
  if (current() === state) {
    renderSidebar()
    renderTabs()
    if (state.selected) renderPanel()
  }
}

async function loadWorktrees(state: DocState) {
  try {
    state.worktrees = await api<WorktreeChanges[]>(`/api/projects/${state.detail.id}/worktrees`)
  } catch {
    state.worktrees = []
  }
  if (current() === state) {
    renderSidebar()
    renderTabs()
  }
}

let worktreeTimer: number | undefined
function scheduleWorktrees() {
  clearTimeout(worktreeTimer)
  worktreeTimer = window.setTimeout(() => {
    const state = current()
    if (state) void loadWorktrees(state)
  }, 400)
}

/** A change made after everything was marked seen, and after it was opened. `key` is its file, or `<copy id>:<file>` in another worktree. */
function isUnseen(state: DocState, key: string, mtime: number) {
  return mtime > Math.max(state.seenAt, state.seen[key] ?? 0)
}

function unseenCount(state: DocState) {
  const elsewhere = (state.worktrees ?? []).flatMap((w) => w.changes.filter((c) => isUnseen(state, `${w.id}:${c.file}`, c.mtime))).length
  return changeList(state).filter((c) => isUnseen(state, c.file, c.mtime)).length + elsewhere
}

function markSeen(state: DocState) {
  state.seenAt = Date.now()
  state.seen = {}
  localStorage.setItem(`flechita:seen:${state.detail.id}`, String(state.seenAt))
  localStorage.setItem(`flechita:seen-each:${state.detail.id}`, '{}')
  renderSidebar()
  renderTabs()
}

/** Marks one change seen: opening it is seeing it. */
function markOneSeen(state: DocState, key: string) {
  const change = key.includes(':')
    ? state.worktrees?.flatMap((w) => w.changes.map((c) => ({ key: `${w.id}:${c.file}`, mtime: c.mtime }))).find((c) => c.key === key)
    : state.changes?.find((c) => c.file === key)
  if (!change || !isUnseen(state, key, change.mtime)) return
  state.seen[key] = Date.now()
  localStorage.setItem(`flechita:seen-each:${state.detail.id}`, JSON.stringify(state.seen))
  renderSidebar()
  renderTabs()
}

// ---------------------------------------------------------------------------
// Sidebar: pages, then screens (grouped by section) or changes (newest first).

/** Redraws the sidebar where it was scrolled to; `newList` when the list below shows something else now. */
function renderSidebar({ newList = false } = {}) {
  const state = current()
  if (!state) return
  const pagesTop = sidebar.querySelector('.pages')?.scrollTop ?? 0
  const listTop = newList ? 0 : (sidebar.querySelector('.side-scroll')?.scrollTop ?? 0)
  const { detail } = state
  const unseen = unseenCount(state)
  const pages =
    detail.pages.length > 1
      ? `<div class="side-section">
          <h3>Pages</h3>
          <ul class="pages">${detail.pages
            .map(
              (p) =>
                `<li class="${p.dir === state.page ? 'active' : ''}" data-page="${escapeHtml(p.dir)}"><span>${escapeHtml(p.name)}</span><span class="count">${p.screens}</span></li>`
            )
            .join('')}</ul>
        </div>`
      : ''
  const flows = detail.flows.length
    ? `<div class="side-section">
          <h3>Flows</h3>
          <ul class="flows">${detail.flows
            .map(
              (f) =>
                `<li><button data-flow="${escapeHtml(f.name)}" title="${escapeHtml(f.description ? `${f.description} · ` : '')}Play this flow"><span>${escapeHtml(f.name)}</span><span class="play-icon" aria-hidden="true">▶</span></button></li>`
            )
            .join('')}</ul>
        </div>`
    : ''
  const tabsHtml = `<div class="seg" role="tablist">
      <button role="tab" data-side="screens" aria-selected="${state.sideTab === 'screens'}">Screens</button>
      <button role="tab" data-side="changes" aria-selected="${state.sideTab === 'changes'}">Changes${unseen ? ` <span class="badge">${unseen}</span>` : ''}</button>
    </div>`
  sidebar.innerHTML = `${pages}${flows}<div class="side-section grow">${tabsHtml}${state.sideTab === 'screens' ? screensList(state) : changesList(state)}</div>`
  const pagesEl = sidebar.querySelector('.pages')
  if (pagesEl) pagesEl.scrollTop = pagesTop
  const listEl = sidebar.querySelector('.side-scroll')
  if (listEl) listEl.scrollTop = listTop
  const filter = sidebar.querySelector<HTMLInputElement>('#side-filter')
  if (filter && document.activeElement?.id !== 'side-filter' && filterFocus) {
    filter.focus()
    filter.setSelectionRange(filter.value.length, filter.value.length)
  }
}

let filterFocus = false

function screensList(state: DocState) {
  const screens = pageScreens(state)
  const terms = state.filter.toLowerCase().split(/\s+/).filter(Boolean)
  const shown = screens
    .filter((s) => terms.every((t) => `${s.name} ${s.file}`.toLowerCase().includes(t)))
    .sort((a, b) => a.y - b.y || a.x - b.x)
  // Sections of two or more screens become groups; the rest stay single rows. Both in canvas order.
  const bySection = new Map<string, ScreenInfo[]>()
  for (const s of shown) {
    const section = screens.length > 12 ? sectionOf(s.name) : ''
    if (!bySection.has(section)) bySection.set(section, [])
    bySection.get(section)!.push(s)
  }
  type Entry = { section: string; items: ScreenInfo[] } | { screen: ScreenInfo }
  const entries: Entry[] = []
  const placed = new Set<string>()
  for (const s of shown) {
    const section = screens.length > 12 ? sectionOf(s.name) : ''
    const items = bySection.get(section)!
    if (section && items.length > 1) {
      if (!placed.has(section)) entries.push({ section, items })
      placed.add(section)
    } else entries.push({ screen: s })
  }
  const selected = state.selected?.file
  const item = (s: ScreenInfo, grouped: boolean) =>
    `<li class="${s.file === selected ? 'active' : ''}" data-file="${escapeHtml(s.file)}" title="${escapeHtml(s.name)} · ${escapeHtml(s.id)}"><span>${escapeHtml(grouped ? shortName(s.name) : s.name)}</span>${s.width ? `<span class="count">${s.width}</span>` : ''}</li>`
  let list = ''
  let loose: string[] = []
  const flush = () => {
    if (loose.length) list += `<ul class="screens">${loose.join('')}</ul>`
    loose = []
  }
  for (const entry of entries) {
    if ('screen' in entry) {
      loose.push(item(entry.screen, false))
      continue
    }
    flush()
    const collapsed = state.collapsed.has(entry.section) && !terms.length
    list += `<div class="group${collapsed ? ' collapsed' : ''}">
        <button class="group-head" data-group="${escapeHtml(entry.section)}"><span class="chev"></span>${escapeHtml(entry.section)}<span class="count">${entry.items.length}</span></button>
        ${collapsed ? '' : `<ul class="screens">${entry.items.map((s) => item(s, true)).join('')}</ul>`}
      </div>`
  }
  flush()
  return `<input id="side-filter" class="side-filter" type="search" placeholder="Filter ${screens.length} screens" value="${escapeHtml(state.filter)}" spellcheck="false">
    <div class="side-scroll">${list || '<p class="hint">No screens match.</p>'}</div>`
}

function changedScreens(state: DocState): Change[] {
  return changes.changedScreens(state.changes ?? [])
}

function committedScreens(state: DocState): Change[] {
  return changes.committedScreens(state.changes ?? [], state.detail.screens.length)
}

/** Everything listed under Changed, newest first: edits not committed yet, and the latest commits. */
function changeList(state: DocState): Change[] {
  return changes.changeList(state.changes ?? [], state.detail.screens.length)
}

function changesList(state: DocState) {
  if (!state.changes) return '<p class="hint">Loading…</p>'
  if (state.changes.length === 0) return '<p class="hint">No screens yet.</p>'
  const pages = new Map(state.detail.pages.map((p) => [p.dir, p.name]))
  const changed = changeList(state)
  const changedFiles = new Set(changed.map((c) => c.file))
  const committedFiles = new Set(committedScreens(state).map((c) => c.file))
  const recent = state.changes.filter((c) => !changedFiles.has(c.file)).slice(0, 40)
  const row = (c: Change) => {
    const unseen = changedFiles.has(c.file) && isUnseen(state, c.file, c.mtime)
    const { tag, compare, commit } = changes.labelChange(c, changedFiles.has(c.file), committedFiles.has(c.file))
    const badge = tag ? `<span class="tag${tag.kind ? ` ${tag.kind}` : ''}">${tag.text}</span>` : ''
    const title = commit ? ` title="${escapeHtml(`In “${commit.subject}” · ${ago(commit.at)}`)}"` : ''
    return `<li class="change${unseen ? ' unseen' : ''}${c.file === state.selected?.file ? ' active' : ''}" data-file="${escapeHtml(c.file)}" data-compare="${escapeHtml(compare)}"${title}>
      <img src="${thumbUrl(state.detail.id, c.file, state.theme, 's', String(Math.round(c.mtime)))}" alt="" loading="lazy">
      <div><p class="change-name">${escapeHtml(c.name)}</p><p class="muted">${pages.size > 1 ? `${escapeHtml(pages.get(c.page) ?? c.page)} · ` : ''}${ago(c.mtime)} ${badge}</p></div>
    </li>`
  }
  const unseen = unseenCount(state)
  const worktrees = worktreeLists(state, pages)
  return `<div class="side-scroll">
      ${worktrees}
      <div class="changes-head${worktrees ? ' worktree-head' : ''}"><strong>Changed${worktrees ? ' here' : ''}</strong>${unseen ? `<button class="link" data-act="seen">Mark ${unseen} seen</button>` : `<span class="muted">${changed.length}</span>`}</div>
      ${changed.length ? `<ul class="changes">${changed.map(row).join('')}</ul>` : '<p class="hint changes-empty">Nothing yet. Edits show up here as an agent makes them, with the version before each one to compare with.</p>'}
      ${recent.length ? `<div class="changes-head"><strong>Recently edited</strong></div><ul class="changes">${recent.map(row).join('')}</ul>` : ''}
    </div>`
}

/** What agents changed in this document's copies in other worktrees, since each branched off. */
function worktreeLists(state: DocState, pages: Map<string, string>) {
  const tag = { new: '<span class="tag new">New</span>', modified: '<span class="tag edited">Changed</span>', deleted: '<span class="tag deleted">Deleted</span>' }
  const lists = (state.worktrees ?? [])
    .map((w) => {
      const rows = w.changes
        .map((c) => {
          const thumb =
            c.status === 'deleted' && w.base
              ? thumbUrl(w.id, c.file, state.theme, 's', w.base, `git:${w.base}`)
              : thumbUrl(w.id, c.file, state.theme, 's', String(Math.round(c.mtime)))
          return `<li class="change${isUnseen(state, `${w.id}:${c.file}`, c.mtime) ? ' unseen' : ''}" data-wt="${w.id}" data-wt-file="${escapeHtml(c.file)}">
            <img src="${thumb}" alt="" loading="lazy">
            <div><p class="change-name">${escapeHtml(c.name)}</p><p class="muted">${pages.size > 1 && pages.has(c.page) ? `${escapeHtml(pages.get(c.page)!)} · ` : ''}${c.mtime ? `${ago(c.mtime)} ` : ''}${tag[c.status]}</p></div>
          </li>`
        })
        .join('')
      const other = w.other.length ? `<p class="hint worktree-other">Also changed: ${w.other.map((f) => `<code>${escapeHtml(f)}</code>`).join(', ')}</p>` : ''
      const collapsed = state.collapsed.has(`wt:${w.id}`)
      return `<div class="group worktree${collapsed ? ' collapsed' : ''}">
          <div class="worktree-bar" title="${escapeHtml(w.dir)}">
            <button class="group-head" data-group="wt:${w.id}"><span class="chev"></span><span class="branch">${escapeHtml(w.label)}</span><span class="count">${w.changes.length || ''}</span></button>
            <button class="link" data-wt-open="${w.id}" title="Open this worktree's copy in a tab">Open</button>
          </div>
          ${collapsed ? '' : `${rows ? `<ul class="changes">${rows}</ul>` : ''}${other}`}
        </div>`
    })
    .join('')
  return lists ? `<div class="changes-head" title="What agents changed in this document's copy in each worktree, since it branched off"><strong>Other worktrees</strong></div>${lists}` : ''
}

sidebar.addEventListener('click', (e) => {
  const state = current()
  if (!state) return
  const target = e.target as HTMLElement
  const wtOpen = target.closest('[data-wt-open]') as HTMLElement | null
  if (wtOpen) return void openDoc(wtOpen.dataset.wtOpen!)
  const wt = target.closest('[data-wt-file]') as HTMLElement | null
  if (wt) {
    const file = wt.dataset.wtFile!
    markOneSeen(state, `${wt.dataset.wt}:${file}`)
    if (state.detail.screens.some((s) => s.file === file)) goTo(file)
    return void openWorktreeCompare(wt.dataset.wt!, file)
  }
  const flow = target.closest('[data-flow]') as HTMLElement | null
  if (flow) return startPlay({ flow: flow.dataset.flow! })
  const page = target.closest('[data-page]') as HTMLElement | null
  if (page) return setPage(page.dataset.page!)
  const side = target.closest('[data-side]') as HTMLElement | null
  if (side) {
    state.sideTab = side.dataset.side as DocState['sideTab']
    renderSidebar({ newList: true })
    return
  }
  const group = target.closest('[data-group]') as HTMLElement | null
  if (group) {
    const name = group.dataset.group!
    if (state.collapsed.has(name)) state.collapsed.delete(name)
    else state.collapsed.add(name)
    renderSidebar()
    return
  }
  if (target.closest('[data-act="seen"]')) return markSeen(state)
  const item = target.closest('[data-file]') as HTMLElement | null
  if (item) {
    const file = item.dataset.file!
    goTo(file)
    if (item.classList.contains('change') && item.dataset.compare) void openCompare(file, item.dataset.compare)
  }
})
sidebar.addEventListener('input', (e) => {
  const state = current()
  if (!state || (e.target as HTMLElement).id !== 'side-filter') return
  state.filter = (e.target as HTMLInputElement).value
  filterFocus = true
  renderSidebar()
})
sidebar.addEventListener('focusout', (e) => {
  if ((e.target as HTMLElement).id === 'side-filter') filterFocus = false
})
sidebar.addEventListener('pointerover', (e) => {
  const item = (e.target as HTMLElement).closest('[data-file]') as HTMLElement | null
  canvas.highlightCard(item?.dataset.file ?? null)
})
sidebar.addEventListener('pointerleave', () => canvas.highlightCard(null))

/** Shows a screen: on its page, zoomed to, selected. */
function goTo(file: string) {
  const state = current()
  if (!state) return
  const screen = state.detail.screens.find((s) => s.file === file)
  if (!screen) return
  if (screen.page !== state.page) setPage(screen.page, file)
  else canvas.focusCard(file)
  select(file, null)
  canvas.flashCard(file)
}

// ---------------------------------------------------------------------------
// Selection and inspector

function select(file: string | null, element: ElementInfo | null) {
  const state = current()
  if (!state) return
  state.selected = file ? { file, element } : null
  canvas.selectCard(file, element)
  if (file) markOneSeen(state, file)
  history.replaceState(null, '', `#${active}${file ? `/${encodeURIComponent(file)}` : ''}`)
  const screen = file ? state.detail.screens.find((s) => s.file === file) : undefined
  void post('/api/selection', screen ? { project: active, screen: screen.file, screenName: screen.name, element } : null)
  renderPanel()
  if (state.sideTab === 'screens') {
    sidebar.querySelectorAll('[data-file]').forEach((li) => li.classList.toggle('active', (li as HTMLElement).dataset.file === file))
    sidebar.querySelector('[data-file].active')?.scrollIntoView({ block: 'nearest' })
  }
}

function renderPanel() {
  const state = current()
  if (!state) return
  const screen = state.selected ? state.detail.screens.find((s) => s.file === state.selected!.file) : undefined
  if (!screen) {
    panel.innerHTML = `
      <div class="section">
        <h3>Document</h3>
        <p class="title">${escapeHtml(state.detail.name)}</p>
        <p class="mono muted">${escapeHtml(state.detail.dir.replace(/^\/Users\/[^/]+/, '~'))}</p>
        <p class="muted" style="margin-top:8px">${state.detail.pages.length > 1 ? `${state.detail.pages.length} pages · ` : ''}${state.detail.screens.length} screens</p>
      </div>
      <div class="section">
        <h3>Review</h3>
        <p class="hint">Click a screen, and the element under the pointer, then ask your agent to change “the selected element”: it reads the selection through the Flechita MCP tools. The Changes tab shows what was edited, newest first.</p>
      </div>
      <div class="section">
        <h3>Keys</h3>
        <dl class="keys">
          ${essentials()
            .map((s) => `<dt>${keysHtml({ ...s, keys: s.keys.slice(0, 1) })}</dt><dd>${escapeHtml(s.label)}</dd>`)
            .join('')}
        </dl>
        <button class="link all-keys" data-act="all-keys">All shortcuts <kbd>?</kbd></button>
      </div>`
    panel.querySelector('[data-act="all-keys"]')!.addEventListener('click', () => openSettings('shortcuts'))
    return
  }
  const el = state.selected!.element
  const change = state.changes?.find((c) => c.file === screen.file)
  const path = `${state.detail.dir}/screens/${screen.file}`
  const page = state.detail.pages.find((p) => p.dir === screen.page)
  panel.innerHTML = `
    <div class="section">
      <h3>Screen</h3>
      <p class="title">${escapeHtml(screen.name)}</p>
      <p class="mono muted">screens/${escapeHtml(screen.file)}</p>
      <dl class="props" style="margin-top:12px">
        <dt>ID</dt><dd><button class="screen-id" data-act="copy-id" title="Copy id (${modifier}C), to point an agent at this screen">${escapeHtml(screen.id)}</button></dd>
        ${state.detail.pages.length > 1 ? `<dt>Page</dt><dd>${escapeHtml(page?.name ?? screen.page)}</dd>` : ''}
        <dt>Size</dt><dd>${screen.width ?? 'fits'} × ${screen.height ?? 'fits'}</dd>
        ${(() => {
          const sets = screen.tokens ?? page?.tokens ?? []
          if (screen.tokens && !sets.length && page?.tokens?.length) return `<dt>Tokens</dt><dd title="Set on this screen instead of its page's sets">tokens.css only</dd>`
          return sets.length
            ? `<dt>Tokens</dt><dd title="tokens.css, then these sets from tokens/${screen.tokens ? ' (set on this screen)' : ' (from its page)'}">${sets.map((s) => `<code>${escapeHtml(s)}</code>`).join(' ')}</dd>`
            : ''
        })()}
        <dt>Edited</dt><dd>${ago(screen.mtime)}${change?.status === 'new' ? ' · not committed' : change?.status === 'modified' ? ' · uncommitted changes' : ''}</dd>
      </dl>
      <div class="actions">
        <button class="btn" data-act="play" title="Click through from this screen (P)">Play</button>
        <button class="btn" data-act="zoom">Zoom to</button>
        <button class="btn" data-act="open">Open</button>
        <button class="btn" data-act="copy-path">Copy path</button>
      </div>
    </div>
    <div class="section">
      <h3>History</h3>
      ${
        change?.versions.length
          ? `<ul class="versions">${change.versions
              .slice(0, 6)
              .map((v) => `<li><span>${escapeHtml(v.label)}<br><span class="muted">${v.at ? ago(v.at) : ''}</span></span><button class="btn small" data-compare-version="${escapeHtml(v.id)}">Compare</button></li>`)
              .join('')}</ul>`
          : '<p class="hint">No earlier versions yet. Flechita keeps the previous version each time a screen changes, and reads git history.</p>'
      }
    </div>
    ${
      el
        ? `<div class="section">
      <h3>Element</h3>
      ${el.path ? `<div class="crumbs">${el.path.split(' › ').map((p) => `<span>${escapeHtml(p)}</span>`).join('')}</div>` : ''}
      <dl class="props">
        ${el.id ? `<dt>ID</dt><dd><button class="screen-id" data-act="copy-element-id" title="Copy the element's id">${escapeHtml(el.id)}</button></dd>` : ''}
        <dt>Tag</dt><dd class="mono">&lt;${escapeHtml(el.tag)}&gt;</dd>
        ${el.component ? `<dt>Component</dt><dd>${escapeHtml(el.component)}</dd>` : ''}
        ${el.text ? `<dt>Text</dt><dd>${escapeHtml(el.text)}</dd>` : ''}
        <dt>Selector</dt><dd class="mono">${escapeHtml(el.selector)}</dd>
      </dl>
      <pre class="snippet">${escapeHtml(el.html)}</pre>
      <div class="actions"><button class="btn primary" data-act="copy-ref">Copy reference</button></div>
    </div>`
        : `<div class="section"><p class="hint">Click inside the screen to select an element.</p></div>`
    }`
  const on = (act: string, fn: () => void) => panel.querySelector(`[data-act="${act}"]`)?.addEventListener('click', fn)
  on('play', () => startPlay({ file: screen.file }))
  on('zoom', () => canvas.focusCard(screen.file))
  on('open', () => window.open(renderUrl(active, screen.file, state.theme), '_blank'))
  on('copy-path', () => copy(path, 'Path copied'))
  on('copy-id', () => copyScreenId(screen.file))
  on('copy-element-id', () => copy(el!.id!, `Copied ${el!.id}: give it to your agent to find this element`))
  on('copy-ref', () => {
    const ref = `${path} (screen ${screen.id}${el!.id ? `, element ${el!.id}` : ''})\n${el!.path ? `${el!.path} › ` : ''}<${el!.tag}>${el!.text ? ` "${el!.text.slice(0, 80)}"` : ''}\nselector: ${el!.selector}`
    copy(ref, 'Reference copied')
  })
  panel.querySelectorAll<HTMLElement>('[data-compare-version]').forEach((b) =>
    b.addEventListener('click', () => void openCompare(screen.file, b.dataset.compareVersion))
  )
}

function copyScreenId(file: string) {
  const screen = current()?.detail.screens.find((s) => s.file === file)
  if (screen) copy(screen.id, `Copied ${screen.id}: give it to your agent to find this screen`)
}

function copy(text: string, message: string) {
  void navigator.clipboard.writeText(text).then(
    () => toast(message),
    () => toast('Could not copy')
  )
}

// ---------------------------------------------------------------------------
// Compare: a screen next to an earlier version, with the changed areas marked.

type CompareMode = 'side' | 'swipe' | 'diff'
let compareMode: CompareMode = (preference('compare') as CompareMode) ?? 'side'

async function openCompare(file: string, version?: string) {
  const state = current()
  if (!state) return
  if (!state.changes) await loadChanges(state)
  const change = state.changes?.find((c) => c.file === file)
  const base = version ?? change?.base
  if (!change || !base) {
    toast('No earlier version of this screen to compare with')
    return
  }
  const stamp = String(Math.round(change.mtime))
  await showCompare({
    title: change.name,
    choices: change.versions.map((v) => ({ value: v.id, label: `${v.label}${v.at ? ` · ${ago(v.at)}` : ''}` })),
    chosen: base,
    onChoose: (v) => void openCompare(file, v),
    before: { src: thumbUrl(active, file, state.theme, 'l', stamp, base), label: change.versions.find((v) => v.id === base)?.label ?? 'Earlier' },
    after: { src: thumbUrl(active, file, state.theme, 'l', stamp), label: 'Now' },
    screen: state.detail.screens.find((s) => s.file === file)
  })
}

/**
 * A screen as another worktree has it, next to where that worktree started from (or to this
 * document's copy now).
 */
async function openWorktreeCompare(copyId: string, file: string, against: 'base' | 'here' = 'base') {
  const state = current()
  const w = state?.worktrees?.find((x) => x.id === copyId)
  const change = w?.changes.find((c) => c.file === file)
  if (!state || !w || !change) return
  const here = state.detail.screens.find((s) => s.file === file)
  const theirs = change.status === 'deleted' ? null : thumbUrl(w.id, file, state.theme, 'l', String(Math.round(change.mtime)))
  const choices = [
    ...(w.base && change.status !== 'new' ? [{ value: 'base', label: 'Before, where the worktree started' }] : []),
    ...(here ? [{ value: 'here', label: `${state.detail.worktree ?? 'This copy'} now` }] : [])
  ]
  const chosen = choices.some((c) => c.value === against) ? against : (choices[0]?.value ?? 'base')
  const before =
    chosen === 'here' && here
      ? { src: thumbUrl(active, file, state.theme, 'l', String(Math.round(here.mtime))), label: `${state.detail.worktree ?? 'This copy'} now` }
      : { src: change.status === 'new' || !w.base ? null : thumbUrl(w.id, file, state.theme, 'l', w.base, `git:${w.base}`), label: 'Before' }
  await showCompare({
    title: `${change.name} · ${w.label}`,
    choices,
    chosen,
    onChoose: (v) => void openWorktreeCompare(copyId, file, v as 'base' | 'here'),
    before,
    after: { src: theirs, label: `In ${w.label}` },
    screen: here,
    missing: change.status === 'new' ? `New in ${w.label}` : change.status === 'deleted' ? `Deleted in ${w.label}` : undefined
  })
}

interface CompareOptions {
  title: string
  choices: { value: string; label: string }[]
  chosen: string
  onChoose: (value: string) => void
  before: { src: string | null; label: string }
  after: { src: string | null; label: string }
  screen?: ScreenInfo
  /** Said instead of a diff when one side does not exist. */
  missing?: string
}

/** The sharp render of a thumbnail, for zooming in. */
const sharpUrl = (src: string) => src.replace('size=l', 'size=x')

async function showCompare(o: CompareOptions) {
  const single = !o.before.src || !o.after.src
  const bar = `
    <div class="compare-bar">
      <div class="compare-title"><strong>${escapeHtml(o.title)}</strong>
        ${o.choices.length ? `<select id="compare-version" class="select">${o.choices.map((c) => `<option value="${escapeHtml(c.value)}"${c.value === o.chosen ? ' selected' : ''}>${escapeHtml(c.label)}</option>`).join('')}</select>` : ''}
      </div>
      ${single ? '' : `<div class="seg compact">
        ${(['side', 'swipe', 'diff'] as const).map((m) => `<button data-mode="${m}" aria-selected="${m === compareMode}">${{ side: 'Side by side', swipe: 'Swipe', diff: 'Highlight' }[m]}</button>`).join('')}
      </div>`}
      <span id="compare-summary" class="muted"></span>
      <button class="icon-button" data-act="close-compare" aria-label="Close comparison" title="Close (Esc)">×</button>
    </div>`
  compareEl.hidden = false
  const choose = () =>
    compareEl.querySelector<HTMLSelectElement>('#compare-version')?.addEventListener('change', (e) => o.onChoose((e.target as HTMLSelectElement).value))
  if (single) {
    // One side does not exist (a screen added or deleted): show the other on its own.
    const side = o.after.src ? o.after : o.before
    compareEl.innerHTML = `${bar}
      <div class="compare-body mode-side single">
        <figure><figcaption>${escapeHtml(side.label)}</figcaption><div class="cmp-scroll"><div class="cmp-frame"><img src="${side.src}" alt=""></div></div></figure>
      </div>`
    $<HTMLSpanElement>('compare-summary').textContent = o.missing ?? 'Nothing to compare with'
    choose()
    compareView = zoomable(o.screen)
    const img = compareEl.querySelector<HTMLImageElement>('.cmp-frame img')!
    const sharp = new Image()
    sharp.onload = () => (img.src = sharp.src)
    sharp.src = sharpUrl(side.src!)
    return
  }
  compareEl.innerHTML = `${bar}
    <div class="compare-body mode-${compareMode}">
      <figure class="cmp-before"><figcaption>${escapeHtml(o.before.label)}</figcaption><div class="cmp-scroll"><div class="cmp-frame"><img id="cmp-before" crossorigin="anonymous" alt=""></div></div></figure>
      <figure class="cmp-after"><figcaption>${escapeHtml(o.after.label)}</figcaption><div class="cmp-scroll"><div class="cmp-frame"><img id="cmp-after" crossorigin="anonymous" alt=""><canvas id="cmp-diff"></canvas><div id="cmp-swipe" class="cmp-swipe"><img id="cmp-before-2" crossorigin="anonymous" alt=""></div></div></div></figure>
      <input id="cmp-range" class="cmp-range" type="range" min="0" max="100" value="50" aria-label="Swipe between versions">
    </div>`
  choose()
  const view = (compareView = zoomable(o.screen))
  const before = o.before.src!
  const after = o.after.src!
  const imgBefore = $<HTMLImageElement>('cmp-before')
  const imgAfter = $<HTMLImageElement>('cmp-after')
  const imgBefore2 = $<HTMLImageElement>('cmp-before-2')
  const summary = $<HTMLSpanElement>('compare-summary')
  summary.textContent = 'Rendering…'
  const loaded = (img: HTMLImageElement) => new Promise<boolean>((res) => {
    img.onload = () => res(true)
    img.onerror = () => res(false)
  })
  const ok = Promise.all([loaded(imgBefore), loaded(imgAfter)])
  imgBefore.src = before
  imgBefore2.src = before
  imgAfter.src = after
  const [a, b] = await ok
  if (!a || !b) {
    summary.textContent = a ? 'Could not render the current version' : 'That version is not available any more'
    return
  }
  const areas = diff(imgBefore, imgAfter, $<HTMLCanvasElement>('cmp-diff'))
  summary.textContent = areas === 0 ? 'No visible changes' : `${areas} changed area${areas === 1 ? '' : 's'}`
  // Then the sharp renders, for zooming in: swapped in once both are there.
  const sharpBefore = new Image()
  const sharpAfter = new Image()
  sharpBefore.crossOrigin = sharpAfter.crossOrigin = 'anonymous'
  const sharp = Promise.all([loaded(sharpBefore), loaded(sharpAfter)])
  sharpBefore.src = sharpUrl(before)
  sharpAfter.src = sharpUrl(after)
  void sharp.then(([c, d]) => {
    if (!c || !d || compareView !== view) return
    imgBefore.src = imgBefore2.src = sharpBefore.src
    imgAfter.src = sharpAfter.src
    diff(sharpBefore, sharpAfter, $<HTMLCanvasElement>('cmp-diff'))
  })
  const range = $<HTMLInputElement>('cmp-range')
  const swipe = $<HTMLDivElement>('cmp-swipe')
  const setSwipe = () => (swipe.style.clipPath = `inset(0 ${100 - Number(range.value)}% 0 0)`)
  range.addEventListener('input', setSwipe)
  setSwipe()
}

/** Marks the pixels that differ and returns how many separate areas changed. */
function diff(before: HTMLImageElement, after: HTMLImageElement, out: HTMLCanvasElement): number {
  const w = after.naturalWidth
  const h = after.naturalHeight
  out.width = w
  out.height = h
  const read = (img: HTMLImageElement) => {
    const c = document.createElement('canvas')
    c.width = w
    c.height = h
    const ctx = c.getContext('2d', { willReadFrequently: true })!
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, w, h)
    ctx.drawImage(img, 0, 0, img.naturalWidth, img.naturalHeight)
    return ctx.getImageData(0, 0, w, h).data
  }
  const A = read(before)
  const B = read(after)
  const ctx = out.getContext('2d')!
  // Sized for the 720px render, and as large on a sharper one.
  const k = Math.max(1, w / 720)
  const CELL = Math.round(16 * k)
  const cols = Math.ceil(w / CELL)
  const rows = Math.ceil(h / CELL)
  const cells = new Uint8Array(cols * rows)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4
      const d = Math.abs(A[i]! - B[i]!) + Math.abs(A[i + 1]! - B[i + 1]!) + Math.abs(A[i + 2]! - B[i + 2]!)
      // JPEG noise stays below this.
      if (d > 60) cells[Math.floor(y / CELL) * cols + Math.floor(x / CELL)] = 1
    }
  }
  // Group changed cells into areas and mark each with a box, leaving the content readable.
  const seen = new Uint8Array(cells.length)
  let areas = 0
  ctx.strokeStyle = 'rgb(249 115 22)'
  ctx.lineWidth = 3 * k
  for (let i = 0; i < cells.length; i++) {
    if (!cells[i] || seen[i]) continue
    areas++
    let l = cols, t = rows, r = 0, b = 0
    const stack = [i]
    seen[i] = 1
    while (stack.length) {
      const j = stack.pop()!
      const cx = j % cols
      const cy = Math.floor(j / cols)
      l = Math.min(l, cx); t = Math.min(t, cy); r = Math.max(r, cx); b = Math.max(b, cy)
      // Cells up to two apart belong to the same area.
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]] as const) {
        for (let k = 1; k <= 2; k++) {
          const px = cx + dx * k
          const py = cy + dy * k
          if (px < 0 || py < 0 || px >= cols || py >= rows) continue
          const n = py * cols + px
          if (cells[n] && !seen[n]) {
            seen[n] = 1
            stack.push(n)
          }
        }
      }
    }
    const box = [l * CELL - 6 * k, t * CELL - 6 * k, (r - l + 1) * CELL + 12 * k, (b - t + 1) * CELL + 12 * k] as const
    ctx.fillStyle = 'rgb(249 115 22 / 0.1)'
    ctx.fillRect(...box)
    ctx.strokeRect(...box)
  }
  return areas
}

compareEl.addEventListener('click', (e) => {
  const target = e.target as HTMLElement
  if (target.closest('[data-act="close-compare"]')) return closeCompare()
  const mode = (target.closest('[data-mode]') as HTMLElement | null)?.dataset.mode as CompareMode | undefined
  if (mode) {
    compareMode = mode
    localStorage.setItem('flechita:compare', mode)
    compareEl.querySelectorAll('[data-mode]').forEach((b) => b.setAttribute('aria-selected', String((b as HTMLElement).dataset.mode === mode)))
    const body = compareEl.querySelector('.compare-body')!
    body.className = `compare-body mode-${mode}`
    compareView?.layout()
  }
})

function closeCompare() {
  compareEl.hidden = true
  compareEl.innerHTML = ''
  compareView = null
  zoomButton.textContent = canvasZoom
  zoomButton.title = 'Fit everything (⇧1)'
}

// Zoom in a comparison: both sides at the same zoom and scrolled together, so the same spot of
// each stays side by side.

interface CompareView {
  set: (z: number) => void
  zoomBy: (factor: number, clientX?: number, clientY?: number) => void
  /** Zooms so the screen shows at its real size. */
  actual: () => void
  /** Sizes the screens again, for a mode or window change. */
  layout: () => void
}

let compareView: CompareView | null = null

function zoomable(screen?: ScreenInfo): CompareView {
  const screenWidth = screen?.width ?? screen?.measured?.width
  const body = compareEl.querySelector<HTMLElement>('.compare-body')!
  zoomButton.title = 'Fit (⇧1)'
  const panes = [...body.querySelectorAll<HTMLElement>('.cmp-scroll')]
  const frames = panes.map((p) => p.querySelector<HTMLElement>('.cmp-frame')!)
  const shown = () => panes.find((p) => p.offsetParent) ?? panes[0]!
  let z = 1
  /** The width that fits: the pane's, up to a comfortable reading size. */
  const fit = () => {
    const pane = shown()
    const style = getComputedStyle(pane)
    const pad = parseFloat(style.paddingLeft) * 2
    const most = body.classList.contains('mode-side') && !body.classList.contains('single') ? 720 : 900
    // Fit the whole phone, including actions at the bottom. Long web pages still fit by width.
    const height = pane.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom)
    const phone = screen?.device && screen.height && screenWidth ? Math.floor(height * screenWidth / screen.height) : Infinity
    return Math.max(80, Math.min(most, pane.clientWidth - pad, phone))
  }
  const apply = () => {
    const width = fit() * z
    for (const f of frames) f.style.width = `${width}px`
    body.classList.toggle('zoomed', z > 1)
    zoomButton.textContent = `${Math.round(screenWidth ? (width / screenWidth) * 100 : z * 100)}%`
  }
  const set = (next: number, clientX?: number, clientY?: number) => {
    next = Math.min(12, Math.max(0.25, next))
    // Snap to fit when passing it.
    if ((z < 1 && next > 1) || (z > 1 && next < 1) || Math.abs(next - 1) < 0.02) next = 1
    const pane = shown()
    const box = pane.getBoundingClientRect()
    const x = clientX ?? box.left + box.width / 2
    const y = clientY ?? box.top + box.height / 2
    // The spot under the pointer stays under it.
    const frame = pane.querySelector<HTMLElement>('.cmp-frame')!
    const before = frame.getBoundingClientRect()
    const fx = (x - before.left) / before.width
    const fy = (y - before.top) / before.height
    z = next
    apply()
    const after = frame.getBoundingClientRect()
    pane.scrollLeft += after.left + fx * after.width - x
    pane.scrollTop += after.top + fy * after.height - y
    sync(pane)
  }
  let syncing = false
  const sync = (from: HTMLElement) => {
    if (syncing) return
    syncing = true
    for (const p of panes) {
      if (p === from) continue
      p.scrollLeft = from.scrollLeft
      p.scrollTop = from.scrollTop
    }
    requestAnimationFrame(() => (syncing = false))
  }
  for (const pane of panes) {
    pane.addEventListener('scroll', () => sync(pane), { passive: true })
    // Drag to move around a zoomed screen.
    pane.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || z <= 1) return
      e.preventDefault()
      pane.setPointerCapture(e.pointerId)
      pane.classList.add('dragging')
      let lx = e.clientX
      let ly = e.clientY
      const move = (m: PointerEvent) => {
        pane.scrollLeft -= m.clientX - lx
        pane.scrollTop -= m.clientY - ly
        lx = m.clientX
        ly = m.clientY
      }
      const up = () => {
        pane.classList.remove('dragging')
        pane.removeEventListener('pointermove', move)
        pane.removeEventListener('pointerup', up)
        pane.removeEventListener('pointercancel', up)
      }
      pane.addEventListener('pointermove', move)
      pane.addEventListener('pointerup', up)
      pane.addEventListener('pointercancel', up)
    })
    // Double-click: in to 2× there, or back to fit.
    pane.addEventListener('dblclick', (e) => set(z === 1 ? 2 : 1, e.clientX, e.clientY))
  }
  apply()
  return {
    set: (next) => set(next),
    zoomBy: (factor, x, y) => set(z * factor, x, y),
    actual: () => set(screenWidth ? screenWidth / fit() : 1),
    layout: apply
  }
}

compareEl.addEventListener(
  'wheel',
  (e) => {
    if (!compareView || !(e.ctrlKey || e.metaKey)) return
    e.preventDefault()
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? window.innerHeight : 1
    compareView.zoomBy(Math.exp(-e.deltaY * unit * 0.0095), e.clientX, e.clientY)
  },
  { passive: false }
)
// WebKit (Safari, the app) reports trackpad pinches as gesture events.
let compareGesture = 1
compareEl.addEventListener('gesturestart', (e) => {
  e.preventDefault()
  compareGesture = 1
})
compareEl.addEventListener('gesturechange', (e) => {
  e.preventDefault()
  const g = e as unknown as { scale: number; clientX: number; clientY: number }
  compareView?.zoomBy(g.scale / compareGesture, g.clientX, g.clientY)
  compareGesture = g.scale
})
compareEl.addEventListener('gestureend', (e) => e.preventDefault())
window.addEventListener('resize', () => compareView?.layout())

// ---------------------------------------------------------------------------
// Search: every screen of the document, on any page.

let resultIndex = 0
/** A screen, or an element (by its `data-id`) in one. */
let results_: { screen: ScreenInfo; element?: string }[] = []
let searchSeq = 0

function runSearch() {
  const state = current()
  const q = search.value.trim().toLowerCase()
  if (!state || !q) {
    results.hidden = true
    return
  }
  const terms = q.split(/\s+/)
  const pages = new Map(state.detail.pages.map((p) => [p.dir, p.name]))
  const screens = state.detail.screens.filter((s) => terms.every((t) => `${s.id} ${s.name} ${s.file}`.toLowerCase().includes(t))).slice(0, 60)
  const show = (found: typeof results_) => {
    results_ = found
    resultIndex = 0
    results.innerHTML = found.length
      ? found
          .map(({ screen: s, element }, i) => {
            const where = pages.size > 1 ? escapeHtml(pages.get(s.page) ?? '') : String(s.width ?? '')
            const label = element ? `<span><span class="mono">${escapeHtml(element)}</span> <span class="muted">in</span> ${escapeHtml(s.name)}</span>` : `<span>${escapeHtml(s.name)}</span>`
            return `<li role="option" data-i="${i}" aria-selected="${i === 0}">${label}<span>${element ? 'Element' : where}</span></li>`
          })
          .join('')
      : `<li class="muted">No screens match</li>`
    results.hidden = false
  }
  const found = screens.map((screen) => ({ screen }))
  // One word that could be an element id: ask which screen holds it.
  const raw = search.value.trim().replace(/^#/, '')
  if (terms.length === 1 && /^[\w-]{3,}$/.test(raw)) {
    const seq = ++searchSeq
    const doc = active
    if (!found.length) results.hidden = true
    void api<{ file: string; id: string } | null>(`/api/projects/${doc}/element?id=${encodeURIComponent(raw)}`)
      .catch(() => null)
      .then((hit) => {
        if (seq !== searchSeq || doc !== active || !search.value.trim()) return
        const screen = hit && state.detail.screens.find((s) => s.file === hit.file)
        show(screen ? [{ screen, element: hit!.id }, ...found] : found)
      })
    if (found.length) show(found)
    return
  }
  searchSeq++
  show(found)
}

function chooseResult(i: number) {
  const result = results_[i]
  if (!result) return
  results.hidden = true
  search.value = ''
  search.blur()
  goTo(result.screen.file)
  if (result.element) canvas.selectElement(result.screen.file, `[data-id="${result.element}"]`)
}

search.addEventListener('input', runSearch)
search.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault()
    resultIndex = Math.max(0, Math.min(results_.length - 1, resultIndex + (e.key === 'ArrowDown' ? 1 : -1)))
    results.querySelectorAll('li').forEach((li, i) => li.setAttribute('aria-selected', String(i === resultIndex)))
    results.querySelector(`[data-i="${resultIndex}"]`)?.scrollIntoView({ block: 'nearest' })
  } else if (e.key === 'Enter') chooseResult(resultIndex)
  else if (e.key === 'Escape') {
    search.value = ''
    results.hidden = true
    search.blur()
  }
})
results.addEventListener('pointerdown', (e) => {
  const li = (e.target as HTMLElement).closest('li[data-i]') as HTMLElement | null
  if (li) chooseResult(Number(li.dataset.i))
})
search.addEventListener('blur', () => setTimeout(() => (results.hidden = true), 120))

// ---------------------------------------------------------------------------
// Keys and chrome

const windowsActions: Record<string, string> = { o: 'open', i: 'import', r: 'reload', w: 'close' }

window.addEventListener('keydown', (e) => {
  const typing = (e.target as HTMLElement).matches('input, select, textarea')
  const mod = e.metaKey || e.ctrlKey
  if (webview && !e.altKey) {
    const key = e.key.toLowerCase()
    const action = key === 'f11' ? 'fullscreen' : e.ctrlKey ? windowsActions[key] : undefined
    if (action) {
      e.preventDefault()
      if (action !== 'close' || e.shiftKey || !(window as any).flechitaClose()) webview.postMessage(action)
      return
    }
  }
  if (mod && e.key === ',') {
    e.preventDefault()
    openSettings()
    return
  }
  // ⌘/ (also ⌘? on layouts that need ⇧ for /) or ? outside a text field: the shortcuts.
  if ((mod && (e.key === '/' || e.key === '?')) || (e.key === '?' && !typing && !mod)) {
    e.preventDefault()
    openSettings('shortcuts')
    return
  }
  if (settingsOpen() || playing()) return
  if (e.key === ' ' && !typing && !(e.target instanceof HTMLButtonElement)) {
    canvas.setSpace(true)
    e.preventDefault()
    return
  }
  if (e.key === 'Escape') {
    if (!compareEl.hidden) return closeCompare()
    if (!typing) select(null, null)
    return
  }
  if (compareView && !(e.target as HTMLElement).matches('input:not([type=range]), select, textarea') && !e.metaKey && !e.ctrlKey) {
    if (e.key === '=' || e.key === '+') compareView.zoomBy(1.25)
    else if (e.key === '-') compareView.zoomBy(0.8)
    else if (e.shiftKey && (e.code === 'Digit1' || e.key === '!')) compareView.set(1)
    else if (e.shiftKey && (e.code === 'Digit0' || e.key === ')')) compareView.actual()
    else return
    e.preventDefault()
    return
  }
  if (typing || active === 'home') return
  const state = current()!
  // ⌘C with a screen selected (and no text) copies its id.
  if ((e.metaKey || e.ctrlKey) && e.key === 'c' && state.selected && compareEl.hidden && !String(window.getSelection() ?? '')) {
    e.preventDefault()
    copyScreenId(state.selected.file)
    return
  }
  if (e.key === '/' || ((e.metaKey || e.ctrlKey) && (e.key === 'f' || e.key === 'k'))) {
    e.preventDefault()
    search.focus()
    search.select()
  } else if (e.shiftKey && (e.code === 'Digit1' || e.key === '!')) canvas.fitAll()
  else if (e.shiftKey && (e.code === 'Digit2' || e.key === '@')) state.selected && canvas.focusCard(state.selected.file)
  else if (e.shiftKey && (e.code === 'Digit0' || e.key === ')')) canvas.zoomActual()
  else if ((e.key === '=' || e.key === '+') && !e.metaKey) canvas.zoomBy(1.25)
  else if (e.key === '-' && !e.metaKey) canvas.zoomBy(0.8)
  else if (e.key === 'i' || e.key === 'I') togglePanel()
  else if (e.key === 'p' || e.key === 'P') playDefault()
  else if (e.key === '[' || e.key === ']') {
    const pages = state.detail.pages
    const i = pages.findIndex((p) => p.dir === state.page)
    const next = pages[(i + (e.key === ']' ? 1 : -1) + pages.length) % pages.length]
    if (next) setPage(next.dir)
  }
})
window.addEventListener('keyup', (e) => e.key === ' ' && canvas.setSpace(false))

// ---------------------------------------------------------------------------
// Play mode

function startPlay(o: { flow?: string; file?: string }) {
  const state = current()
  if (!state) return
  openPlay({ doc: active, detail: state.detail, theme: state.theme, ...o, onClose: () => canvasEl.focus() })
}

/** P / the Play button: the selected screen, else the first flow starting on this page, else the first flow. */
function playDefault() {
  const state = current()
  if (!state) return
  const { flows, screens } = state.detail
  const startOf = (start: string) => screens.find((s) => s.id === start || s.file === start)
  const selected = state.selected?.file
  const startingHere = flows.find((f) => startOf(f.start)?.file === selected)
  if (selected && !startingHere) return startPlay({ file: selected })
  const flow = startingHere ?? flows.find((f) => startOf(f.start)?.page === state.page) ?? flows[0]
  if (flow) return startPlay({ flow: flow.name })
  const first = pageScreens(state).sort((a, b) => a.y - b.y || a.x - b.x)[0]
  if (first) startPlay({ file: first.file })
}

$('play').addEventListener('click', playDefault)

function togglePanel() {
  panel.hidden = !panel.hidden
  $('toggle-panel').setAttribute('aria-pressed', String(!panel.hidden))
  localStorage.setItem('flechita:panel', panel.hidden ? 'hidden' : 'shown')
  window.dispatchEvent(new Event('resize'))
}
$('toggle-panel').addEventListener('click', togglePanel)
$('open-settings').addEventListener('click', () => openSettings())
// The app's Settings… menu item (⌘,) calls this.
;(window as any).flechitaSettings = () => openSettings()
// The app's ⌘W: closes the innermost open thing; false when there is none, so the app closes the window.
;(window as any).flechitaClose = (): boolean => {
  if (playing()) {
    closePlay()
    return true
  }
  if (settingsOpen()) {
    closeSettings()
    return true
  }
  if (!compareEl.hidden) {
    closeCompare()
    return true
  }
  if (active !== 'home') {
    closeTab(active)
    return true
  }
  return false
}
if (handlers?.easel && !handlers.flechita) {
  const view = window as any
  view.easelShow = view.flechitaShow
  view.easelSettings = view.flechitaSettings
  view.easelClose = view.flechitaClose
}

if (preference('panel') === 'hidden') panel.hidden = true
$('toggle-panel').setAttribute('aria-pressed', String(!panel.hidden))
zoomButton.addEventListener('click', () => (compareView ? compareView.set(1) : canvas.fitAll()))

window.addEventListener('hashchange', () => {
  const [id, ...rest] = location.hash.slice(1).split('/')
  const file = rest.length ? decodeURIComponent(rest.join('/')) : undefined
  if (id && (id !== active || (file && file !== current()?.selected?.file))) void openDoc(id, file)
})

void start().then(() => {
  webview?.postMessage('ready')
  bridge?.postMessage({ action: 'ready' })
}).catch((error) => {
  homeEl.hidden = false
  homeEl.innerHTML = `<div class="home-inner"><h1>Could not load</h1><p class="mono">${escapeHtml(String(error))}</p></div>`
})
