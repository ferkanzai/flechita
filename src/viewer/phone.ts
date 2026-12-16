// The viewer for phones: recent documents, a document's screens and changes as lists, and one
// screen at a time, full screen, with pinch zoom and the version before a change to flip to.

import {
  ago,
  api,
  clamp,
  escapeHtml,
  post,
  renderUrl,
  sectionOf,
  shortName,
  thumbUrl,
  toast,
  type Change,
  type DocDetail,
  type DocSummary,
  type ScreenInfo,
  type WorktreeChanges
} from './api'
import { closePlay, openPlay, updatePlay } from './play'
import { changeList, committedScreens, labelChange } from './changes'

const app = document.getElementById('app') as HTMLElement
const viewerEl = document.getElementById('viewer') as HTMLElement

interface Doc {
  detail: DocDetail
  page: string
  theme: Record<string, string>
  tab: 'screens' | 'changes'
  filter: string
  changes: Change[] | null
  /** What the document's copies in other worktrees changed. */
  worktrees: WorktreeChanges[] | null
}

/** One side of a screen in the viewer: as it is now, or an earlier version. */
interface Side {
  doc: string
  file: string
  stamp: string
  version?: string
  label: string
}

/** What the viewer shows: a screen, and the version before its change when there is one. */
interface Shot {
  /** The document (or worktree copy) and file: the address after # that opens it. */
  doc: string
  file: string
  name: string
  sub: string
  /** The screen's short id, to give to an agent. */
  id?: string
  width?: number
  now: Side | null
  before: Side | null
}

let recents: DocSummary[] = []
let doc: Doc | null = null
let docEvents: EventSource | null = null

const icon = {
  back: '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="m15 5-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  next: '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="m9 5 7 7-7 7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  close: '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
  live: '<svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true"><path d="M14 5h5v5M19 5l-8 8M11 6H7a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2v-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>'
}

// ---------------------------------------------------------------------------
// Where we are: # (documents), #<document> and #<document>/<screen file>, as in the desktop viewer.

/** Goes one level in, so the phone's back (and the edge swipe) comes back out. */
function push(hash: string) {
  history.pushState({ depth: ((history.state as { depth?: number } | null)?.depth ?? 0) + 1 }, '', hash)
  void route()
}

/** Goes one level out: back when we came from there, there directly when opened on a link. */
function pop(parent: string) {
  if ((history.state as { depth?: number } | null)?.depth) history.back()
  else {
    history.replaceState(null, '', parent)
    void route()
  }
}

/** The viewer's screens when it is opened from a list (otherwise the screen's page). */
let listed: (() => Shot[]) | null = null

async function route() {
  closePlay()
  const [id, ...rest] = location.hash.slice(1).split('/')
  const file = rest.length ? decodeURIComponent(rest.join('/')) : undefined
  const play = new URLSearchParams(location.search).get('play')
  if (play !== null) history.replaceState(history.state, '', `/m${location.hash}`)
  if (!id) {
    closeDoc()
    viewer.close()
    return showHome()
  }
  // A screen of a worktree's copy, opened from this document's changes.
  const here = doc && file && doc.detail.id !== id && doc.worktrees?.some((w) => w.id === id)
  if (!here && doc?.detail.id !== id) {
    viewer.close()
    if (!(await openDoc(id))) return
  }
  if (play !== null && doc) {
    openPlay({ doc: id, detail: doc.detail, theme: doc.theme, flow: play || undefined, file: play ? undefined : file })
    return
  }
  if (!file) {
    viewer.close()
    listed = null
    return
  }
  const source = listed ?? (here ? changeShots : () => pageShots(file))
  listed = null
  const at = source().findIndex((s) => s.doc === id && s.file === file)
  if (at < 0) {
    toast('That screen is not in this document any more')
    history.replaceState(null, '', `#${doc!.detail.id}`)
    return viewer.close()
  }
  viewer.open(source, at)
}

window.addEventListener('popstate', () => void route())

// ---------------------------------------------------------------------------
// Documents

function defaultTheme(r: { themes: Record<string, string[]> }) {
  return Object.fromEntries(Object.entries(r.themes).map(([axis, values]) => [axis, values[0]!]))
}

/** Says the server cannot be reached (the Mac sleeps, the phone left the network). */
function unreachable(retry: () => void) {
  app.innerHTML = `<div class="blank">
      <h2>Can’t reach easel</h2>
      <p>It runs on your computer: check that it is awake, that easel is open, and that this phone is on the same network.</p>
      <button class="btn" data-act="retry">Try again</button>
    </div>`
  app.querySelector('[data-act="retry"]')!.addEventListener('click', retry)
}

async function showHome() {
  document.title = 'easel'
  if (!recents.length) app.innerHTML = '<p class="loading">Loading…</p>'
  else renderHome()
  try {
    recents = await api<DocSummary[]>('/api/projects')
  } catch {
    return unreachable(() => void showHome())
  }
  if (!doc && !location.hash.slice(1)) renderHome()
}

function renderHome() {
  const cards = recents
    .map((r) => {
      const preview = r.preview ? thumbUrl(r.id, r.preview, defaultTheme(r), 'l', String(r.modified)) : ''
      return `<li><button class="doc" data-doc="${r.id}">
        <span class="doc-preview">${preview ? `<img src="${preview}" alt="" loading="lazy">` : ''}</span>
        <span class="doc-meta">
          <strong>${escapeHtml(r.name)}</strong>
          <span class="muted">${r.pageCount > 1 ? `${r.pageCount} pages · ` : ''}${r.screenCount} screen${r.screenCount === 1 ? '' : 's'}${r.modified ? ` · edited ${ago(r.modified)}` : ''}</span>
          ${r.copies?.length ? `<span class="muted">Also in ${r.copies.length} worktree${r.copies.length === 1 ? '' : 's'}</span>` : ''}
        </span>
      </button></li>`
    })
    .join('')
  app.innerHTML = `
    <header class="head"><div class="top"><h1 class="brand">easel</h1></div></header>
    ${
      recents.length
        ? `<ul class="docs">${cards}</ul>`
        : `<div class="blank"><h2>Try Field notes</h2><p>Does Share sighting reveal the bird’s location? Open the kingfisher entry and try both choices. Nothing is shared.</p><button class="btn" data-act="sample">Play sample</button></div>`
    }`
}

function closeDoc() {
  doc = null
  docEvents?.close()
  docEvents = null
}

/** Loads a document and shows its lists; false when it could not be loaded. */
async function openDoc(id: string): Promise<boolean> {
  closeDoc()
  app.innerHTML = '<p class="loading">Loading…</p>'
  let detail: DocDetail
  try {
    detail = await api<DocDetail>(`/api/projects/${id}`)
  } catch (error) {
    if ((error as { status?: number }).status === 404) {
      toast('That document is not open in easel any more')
      history.replaceState(null, '', '#')
      void route()
    } else unreachable(() => void route())
    return false
  }
  const page = localStorage.getItem(`easel:page:${id}`)
  doc = {
    detail,
    page: detail.pages.some((p) => p.dir === page) ? page! : (detail.pages[0]?.dir ?? ''),
    theme: { ...defaultTheme(detail), ...JSON.parse(localStorage.getItem(`easel:theme:${id}`) ?? '{}') },
    tab: localStorage.getItem(`easel:tab:${id}`) === 'changes' ? 'changes' : 'screens',
    filter: '',
    changes: null,
    worktrees: null
  }
  document.title = detail.name
  renderDoc()
  connectDoc(id)
  void loadChanges(doc)
  return true
}

function connectDoc(id: string) {
  docEvents?.close()
  docEvents = new EventSource(`/p/${id}/events`)
  const dot = () => app.querySelector('.live')
  docEvents.onopen = () => dot()?.classList.add('on')
  docEvents.onerror = () => dot()?.classList.remove('on')
  docEvents.onmessage = (e) => {
    const msg = JSON.parse(e.data)
    if (msg.type === 'change' || msg.type === 'worktree-change') scheduleRefresh()
    if (msg.type === 'focus' && msg.file && doc?.detail.id === id) push(`#${id}/${encodeURIComponent(msg.file)}`)
  }
}

let refreshTimer: number | undefined
function scheduleRefresh() {
  const dot = app.querySelector('.live')
  dot?.classList.add('flash')
  setTimeout(() => dot?.classList.remove('flash'), 600)
  clearTimeout(refreshTimer)
  refreshTimer = window.setTimeout(() => void refresh(), 250)
}

/** Reloads the open document after its files changed, keeping the place in its lists. */
async function refresh() {
  const state = doc
  if (!state) return
  try {
    const detail = await api<DocDetail>(`/api/projects/${state.detail.id}`)
    if (doc !== state) return
    state.detail = detail
    updatePlay(detail, [])
  } catch {
    return
  }
  if (!state.detail.pages.some((p) => p.dir === state.page)) state.page = state.detail.pages[0]?.dir ?? ''
  await loadChanges(state)
}

async function loadChanges(state: Doc) {
  const id = state.detail.id
  const [changes, worktrees] = await Promise.all([
    api<Change[]>(`/api/projects/${id}/changes`).catch(() => [] as Change[]),
    api<WorktreeChanges[]>(`/api/projects/${id}/worktrees`).catch(() => [] as WorktreeChanges[])
  ])
  if (doc !== state) return
  state.changes = changes
  state.worktrees = worktrees
  renderTools()
  renderBody()
  viewer.sync()
}

// ---------------------------------------------------------------------------
// A document: Screens (a page's, in sections) or Changes (newest first)

function renderDoc() {
  if (!doc) return
  const { detail } = doc
  app.innerHTML = `
    <header class="head">
      <div class="top">
        <button class="icon" data-act="home" aria-label="Documents">${icon.back}</button>
        <div class="title"><h1>${escapeHtml(detail.name)}</h1>${detail.worktree ? `<p class="muted">${escapeHtml(detail.worktree)}</p>` : ''}</div>
        <span class="live${docEvents?.readyState === 1 ? ' on' : ''}" title="Live: updates as files change"><i></i></span>
      </div>
      <div id="tools" class="tools"></div>
      <nav id="pages" class="pages" aria-label="Pages"></nav>
    </header>
    <div id="body" class="body"></div>`
  renderTools()
  renderBody()
}

function changedCount(state: Doc) {
  const elsewhere = (state.worktrees ?? []).reduce((n, w) => n + w.changes.length, 0)
  return changeList(state.changes ?? [], state.detail.screens.length).length + elsewhere
}

function renderTools() {
  const tools = document.getElementById('tools')
  if (!doc || !tools) return
  const count = changedCount(doc)
  const themes = Object.entries(doc.detail.themes)
    .filter(([, values]) => values.length > 1)
    .map(
      ([axis, values]) =>
        `<select class="theme" data-axis="${escapeHtml(axis)}" aria-label="${escapeHtml(axis)}">${values.map((v) => `<option${doc!.theme[axis] === v ? ' selected' : ''}>${escapeHtml(v)}</option>`).join('')}</select>`
    )
    .join('')
  setHtml(
    tools,
    `<div class="seg" role="tablist">
      <button role="tab" data-tab="screens" aria-selected="${doc.tab === 'screens'}">Screens</button>
      <button role="tab" data-tab="changes" aria-selected="${doc.tab === 'changes'}">Changes${count ? ` <span class="count">${count}</span>` : ''}</button>
    </div>${themes}`
  )
  const pages = document.getElementById('pages')!
  pages.hidden = doc.tab !== 'screens' || doc.filter.trim() !== '' || doc.detail.pages.length < 2
  setHtml(
    pages,
    doc.detail.pages
      .map((p) => `<button data-page="${escapeHtml(p.dir)}" aria-current="${p.dir === doc!.page}">${escapeHtml(p.name)} <span class="count">${p.screens}</span></button>`)
      .join('')
  )
  pages.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}

function matches(s: ScreenInfo, terms: string[]) {
  const text = `${s.name} ${s.file} ${s.id}`.toLowerCase()
  return terms.every((t) => text.includes(t))
}

/** The screens the Screens tab lists, in order: the page's, or what the search finds anywhere. */
function shownScreens(state: Doc): ScreenInfo[] {
  const terms = state.filter.toLowerCase().split(/\s+/).filter(Boolean)
  if (terms.length) return state.detail.screens.filter((s) => matches(s, terms)).slice(0, 80)
  return state.detail.screens.filter((s) => s.page === state.page).sort((a, b) => a.y - b.y || a.x - b.x)
}

function shotOf(state: Doc, s: ScreenInfo): Shot {
  const id = state.detail.id
  const stamp = String(Math.round(s.mtime))
  const change = state.changes?.find((c) => c.file === s.file)
  const base = change?.versions.find((v) => v.id === change.base)
  const width = s.measured?.width ?? s.width ?? undefined
  return {
    doc: id,
    file: s.file,
    name: s.name,
    sub: [state.detail.pages.length > 1 ? state.detail.pages.find((p) => p.dir === s.page)?.name : '', width ? `${width}` : ''].filter(Boolean).join(' · '),
    id: s.id,
    width,
    now: { doc: id, file: s.file, stamp, label: 'Now' },
    before: base ? { doc: id, file: s.file, stamp, version: base.id, label: 'Before' } : null
  }
}

/** A screen opened on its own (a link): the viewer steps through its page. */
function pageShots(file: string): Shot[] {
  if (!doc) return []
  const page = doc.detail.screens.find((s) => s.file === file)?.page
  return doc.detail.screens
    .filter((s) => s.page === page)
    .sort((a, b) => a.y - b.y || a.x - b.x)
    .map((s) => shotOf(doc!, s))
}

const screenShots = () => (doc ? shownScreens(doc).map((s) => shotOf(doc!, s)) : [])

/** A tile's shape: the screen's, cut off when it is very long. */
function tile(s: ScreenInfo, state: Doc, grouped: boolean) {
  const w = s.measured?.width ?? s.width ?? 1440
  const h = s.measured?.height ?? s.height ?? Math.round(w * 0.65)
  const wide = w >= 700
  const ratio = clamp(h / w, 0.4, wide ? 1.3 : 2)
  return `<button class="tile${wide ? ' wide' : ''}" data-file="${escapeHtml(s.file)}">
      <span class="shot" style="aspect-ratio: 1 / ${ratio.toFixed(3)}"><img src="${thumbUrl(state.detail.id, s.file, state.theme, 'l', String(Math.round(s.mtime)))}" alt="" loading="lazy"></span>
      <span class="tile-name">${escapeHtml(grouped ? shortName(s.name) : s.name)}</span>
    </button>`
}

function screensBody(state: Doc) {
  const shown = shownScreens(state)
  const searching = state.filter.trim() !== ''
  let list = ''
  if (!shown.length) {
    list = `<p class="hint">${searching ? 'No screens match.' : state.detail.screens.length ? 'This page has no screens.' : 'No screens yet. Ask your agent to design one; it appears here as it is written.'}</p>`
  } else if (searching) {
    list = `<div class="grid">${shown.map((s) => tile(s, state, false)).join('')}</div>`
  } else {
    // Sections ("Onboarding — Step 1") in canvas order, as in the desktop sidebar.
    const groups: { section: string; items: ScreenInfo[] }[] = []
    for (const s of shown) {
      const section = shown.length > 6 ? sectionOf(s.name) : ''
      const last = groups.find((g) => g.section === section)
      if (last) last.items.push(s)
      else groups.push({ section, items: [s] })
    }
    list = groups
      .map((g) => `${g.section ? `<h2 class="section">${escapeHtml(g.section)} <span class="count">${g.items.length}</span></h2>` : ''}<div class="grid">${g.items.map((s) => tile(s, state, g.section !== '')).join('')}</div>`)
      .join('')
  }
  const flows = searching || !state.detail.flows.length
    ? ''
    : `<h2 class="section">Flows <span class="count">${state.detail.flows.length}</span></h2><div class="flow-list">${state.detail.flows
        .map((f) => `<button class="flow" data-flow="${escapeHtml(f.name)}"><span class="flow-play" aria-hidden="true">▶</span><span><b>${escapeHtml(f.name)}</b>${f.description ? `<span class="muted">${escapeHtml(f.description)}</span>` : ''}</span></button>`)
        .join('')}</div>`
  return flows + list
}

interface Row {
  shot: Shot
  thumb: string
  detail: string
}

/** The Changes tab's rows, in the order they are listed (and stepped through in the viewer). */
function changeRows(state: Doc): { title: string; rows: Row[] }[] {
  const { detail, theme } = state
  const id = detail.id
  const pages = new Map(detail.pages.map((p) => [p.dir, p.name]))
  const pageOf = (dir: string) => (pages.size > 1 && pages.has(dir) ? `${escapeHtml(pages.get(dir)!)} · ` : '')
  const tagHtml = (text: string, kind: string) => `<span class="tag${kind ? ` ${kind}` : ''}">${text}</span>`
  const groups: { title: string; rows: Row[] }[] = []

  for (const w of state.worktrees ?? []) {
    const rows = w.changes.map((c): Row => {
      const stamp = String(Math.round(c.mtime))
      const before: Side | null = w.base && c.status !== 'new' ? { doc: w.id, file: c.file, stamp: w.base, version: `git:${w.base}`, label: 'Before' } : null
      const now: Side | null = c.status === 'deleted' ? null : { doc: w.id, file: c.file, stamp, label: `In ${w.label}` }
      const kind = { new: ['New', 'new'], modified: ['Changed', 'edited'], deleted: ['Deleted', 'deleted'] }[c.status] as [string, string]
      return {
        shot: { doc: w.id, file: c.file, name: c.name, sub: w.label, width: detail.screens.find((s) => s.file === c.file)?.measured?.width, now, before },
        thumb: thumbUrl(w.id, c.file, theme, 's', (now ?? before)?.stamp ?? stamp, now ? undefined : before?.version),
        detail: `${pageOf(c.page)}${c.mtime ? `${ago(c.mtime)} ` : ''}${tagHtml(kind[0], kind[1])}`
      }
    })
    if (rows.length) groups.push({ title: w.label, rows })
  }

  const all = state.changes ?? []
  const changed = changeList(all, detail.screens.length)
  const changedFiles = new Set(changed.map((c) => c.file))
  const committedFiles = new Set(committedScreens(all, detail.screens.length).map((c) => c.file))
  const row = (c: Change): Row => {
    const { tag, compare } = labelChange(c, changedFiles.has(c.file), committedFiles.has(c.file))
    const screen = detail.screens.find((s) => s.file === c.file)
    const stamp = String(Math.round(c.mtime))
    return {
      shot: {
        doc: id,
        file: c.file,
        name: c.name,
        sub: pages.size > 1 ? (pages.get(c.page) ?? c.page) : '',
        id: screen?.id,
        width: screen?.measured?.width ?? screen?.width ?? undefined,
        now: { doc: id, file: c.file, stamp, label: 'Now' },
        before: compare ? { doc: id, file: c.file, stamp, version: compare, label: 'Before' } : null
      },
      thumb: thumbUrl(id, c.file, theme, 's', stamp),
      detail: `${pageOf(c.page)}${ago(c.mtime)} ${tag ? tagHtml(tag.text, tag.kind) : ''}`
    }
  }
  if (groups.length || changed.length) groups.push({ title: groups.length ? 'Changed here' : 'Changed', rows: changed.map(row) })
  const recent = all.filter((c) => !changedFiles.has(c.file)).slice(0, 40)
  if (recent.length) groups.push({ title: 'Recently edited', rows: recent.map(row) })
  return groups
}

const changeShots = () => (doc ? changeRows(doc).flatMap((g) => g.rows.map((r) => r.shot)) : [])

function changesBody(state: Doc) {
  if (!state.changes) return '<p class="hint">Loading…</p>'
  const groups = changeRows(state)
  if (!groups.length) return '<p class="hint">Nothing yet. Edits show up here as an agent makes them, with the version before each one to compare with.</p>'
  let at = 0
  return groups
    .map(
      (g) => `<h2 class="section">${escapeHtml(g.title)} <span class="count">${g.rows.length || ''}</span></h2>
      ${
        g.rows.length
          ? `<ul class="rows">${g.rows
              .map(
                (r) => `<li><button class="row" data-change="${at++}">
                  <img src="${r.thumb}" alt="" loading="lazy">
                  <span><strong>${escapeHtml(r.shot.name)}</strong><span class="muted">${r.detail}</span></span>
                </button></li>`
              )
              .join('')}</ul>`
          : '<p class="hint">Nothing since the last commit.</p>'
      }`
    )
    .join('')
}

/** Redraws the list under the header. The search box stays as it is while it is typed in. */
function renderBody() {
  const body = document.getElementById('body')
  if (!doc || !body) return
  const find = body.querySelector('#find')
  if (doc.tab === 'changes' ? find || !body.firstElementChild : !find) {
    body.innerHTML =
      doc.tab === 'changes'
        ? '<div class="list"></div>'
        : `<div class="find"><input id="find" type="search" placeholder="Find a screen in any page" autocomplete="off" autocapitalize="off" spellcheck="false" value="${escapeHtml(doc.filter)}"></div><div class="list"></div>`
  }
  setHtml(body.querySelector('.list')!, doc.tab === 'changes' ? changesBody(doc) : screensBody(doc))
}

const drawn = new WeakMap<Element, string>()
/** Sets an element's content unless it shows that already: a refresh leaves an unchanged list (and its images) alone. */
function setHtml(el: Element, html: string) {
  if (drawn.get(el) === html) return
  drawn.set(el, html)
  el.innerHTML = html
}

function toTop() {
  window.scrollTo(0, 0)
}

app.addEventListener('click', (e) => {
  const target = e.target as HTMLElement
  if (target.closest('[data-act="sample"]')) {
    void post<DocSummary>('/api/sample', {}).then(async (sample) => {
      if (!(await openDoc(sample.id)) || !doc) return
      history.pushState({ depth: 1 }, '', `#${sample.id}`)
      openPlay({ doc: sample.id, detail: doc.detail, theme: doc.theme })
    }).catch((error) => toast(error.message))
    return
  }
  const open = target.closest('[data-doc]') as HTMLElement | null
  if (open) return push(`#${open.dataset.doc}`)
  if (!doc) return
  if (target.closest('[data-act="home"]')) return pop('#')
  const tab = target.closest('[data-tab]') as HTMLElement | null
  if (tab) {
    doc.tab = tab.dataset.tab as Doc['tab']
    localStorage.setItem(`easel:tab:${doc.detail.id}`, doc.tab)
    renderTools()
    renderBody()
    return toTop()
  }
  const page = target.closest('[data-page]') as HTMLElement | null
  if (page) {
    doc.page = page.dataset.page!
    localStorage.setItem(`easel:page:${doc.detail.id}`, doc.page)
    renderTools()
    renderBody()
    return toTop()
  }
  const flow = target.closest('[data-flow]') as HTMLElement | null
  if (flow) return openPlay({ doc: doc.detail.id, detail: doc.detail, theme: doc.theme, flow: flow.dataset.flow! })
  const screen = target.closest('[data-file]') as HTMLElement | null
  if (screen) {
    listed = screenShots
    return push(`#${doc.detail.id}/${encodeURIComponent(screen.dataset.file!)}`)
  }
  const change = target.closest('[data-change]') as HTMLElement | null
  if (change) {
    const shot = changeShots()[Number(change.dataset.change)]
    if (!shot) return
    listed = changeShots
    return push(`#${shot.doc}/${encodeURIComponent(shot.file)}`)
  }
})
app.addEventListener('input', (e) => {
  if (!doc || (e.target as HTMLElement).id !== 'find') return
  doc.filter = (e.target as HTMLInputElement).value
  document.getElementById('pages')!.hidden = doc.filter.trim() !== '' || doc.detail.pages.length < 2
  renderBody()
})
app.addEventListener('change', (e) => {
  const select = (e.target as HTMLElement).closest('select[data-axis]') as HTMLSelectElement | null
  if (!doc || !select) return
  doc.theme = { ...doc.theme, [select.dataset.axis!]: select.value }
  localStorage.setItem(`easel:theme:${doc.detail.id}`, JSON.stringify(doc.theme))
  renderBody()
})

// ---------------------------------------------------------------------------
// The viewer: one screen, full screen. Pinch or double-tap to zoom, swipe sideways for the next.

const viewer = (() => {
  let source: (() => Shot[]) | null = null
  let shots: Shot[] = []
  let at = 0
  let side: 'now' | 'before' = 'now'
  let zoom = 1
  /** The image address on show, to leave the image alone when nothing about it changed. */
  let shown = ''
  let stage: HTMLElement
  let img: HTMLImageElement

  const isOpen = () => !viewerEl.hidden
  const shot = () => shots[at]
  const sideOf = (s: Shot) => (side === 'before' ? (s.before ?? s.now) : (s.now ?? s.before))
  const url = (s: Side, size: 's' | 'l' | 'x') => thumbUrl(s.doc, s.file, doc?.theme ?? {}, size, s.stamp, s.version)

  function open(from: () => Shot[], index: number) {
    source = from
    shots = from()
    at = index
    side = 'now'
    if (!isOpen()) {
      viewerEl.hidden = false
      document.documentElement.classList.add('viewing')
      viewerEl.innerHTML = `
        <header class="v-top">
          <button class="icon" data-v="close" aria-label="Close">${icon.close}</button>
          <div class="title"><h2 id="v-name"></h2><p id="v-sub" class="muted"></p></div>
          <button class="chip" data-v="id" hidden></button>
          <a class="icon" data-v="live" target="_blank" rel="noopener" aria-label="Open the live screen" hidden>${icon.live}</a>
        </header>
        <div class="v-stage"><img class="v-img" alt="" draggable="false"><p class="v-note" hidden></p></div>
        <footer class="v-bar">
          <button class="icon" data-v="prev" aria-label="Previous screen">${icon.back}</button>
          <div class="v-mid"><div class="seg" role="tablist" hidden></div><span class="v-count"></span></div>
          <button class="icon" data-v="next" aria-label="Next screen">${icon.next}</button>
        </footer>`
      stage = viewerEl.querySelector('.v-stage')!
      img = viewerEl.querySelector('.v-img')!
      gestures()
    }
    show(true)
  }

  function close() {
    if (!isOpen()) return
    viewerEl.hidden = true
    viewerEl.innerHTML = ''
    document.documentElement.classList.remove('viewing')
    source = null
    shown = ''
  }

  /** After the document changed: the same screen, as it is now. */
  function sync() {
    if (!isOpen() || !source) return
    const current = shot()
    const next = source()
    const index = next.findIndex((s) => s.doc === current?.doc && s.file === current.file)
    if (index < 0) return
    shots = next
    at = index
    show(false)
  }

  function setZoom(z: number) {
    zoom = z
    img.style.width = `${Math.round(stage.clientWidth * zoom)}px`
  }

  function maxZoom() {
    // Up to twice the screen's real size, and never less than 3× what fits.
    return Math.max(3, ((shot()?.width ?? 1440) * 2) / Math.max(1, stage.clientWidth))
  }

  /** Draws the current screen; `fresh` when it is another screen (zoom and scroll start over). */
  function show(fresh: boolean) {
    const s = shot()
    if (!s) return
    if (side === 'before' && !s.before) side = 'now'
    const current = sideOf(s)
    viewerEl.querySelector('#v-name')!.textContent = s.name
    viewerEl.querySelector('#v-sub')!.textContent = s.sub
    const idButton = viewerEl.querySelector('[data-v="id"]') as HTMLElement
    idButton.hidden = !s.id
    idButton.textContent = s.id ?? ''
    const live = viewerEl.querySelector('[data-v="live"]') as HTMLAnchorElement
    live.hidden = !s.now
    if (s.now) live.href = renderUrl(s.now.doc, s.now.file, doc?.theme ?? {})
    viewerEl.querySelector('.v-count')!.textContent = shots.length > 1 ? `${at + 1} of ${shots.length}` : ''
    ;(viewerEl.querySelector('[data-v="prev"]') as HTMLButtonElement).disabled = at === 0
    ;(viewerEl.querySelector('[data-v="next"]') as HTMLButtonElement).disabled = at >= shots.length - 1
    const seg = viewerEl.querySelector('.v-bar .seg') as HTMLElement
    seg.hidden = !(s.before && s.now)
    seg.innerHTML =
      s.before && s.now
        ? `<button role="tab" data-side="before" aria-selected="${side === 'before'}">${escapeHtml(s.before.label)}</button><button role="tab" data-side="now" aria-selected="${side === 'now'}">${escapeHtml(s.now.label)}</button>`
        : ''
    const note = viewerEl.querySelector('.v-note') as HTMLElement
    note.hidden = !!s.now
    note.textContent = s.now ? '' : `Deleted in ${s.sub}. This is how it was.`
    if (fresh) {
      setZoom(1)
      stage.scrollTo(0, 0)
    }
    if (!current) return
    const src = url(current, zoom > 1.4 ? 'x' : 'l')
    if (src === shown) return
    shown = src
    // The list's small thumbnail (or the other side) stays until the new image is in.
    if (fresh) {
      img.removeAttribute('src')
      img.src = url(current, 's')
      img.classList.add('loading')
    }
    const next = new Image()
    next.onload = () => {
      if (shown !== src) return
      img.src = src
      img.classList.remove('loading')
    }
    next.onerror = () => {
      if (shown === src) img.classList.remove('loading')
    }
    next.src = src
  }

  /** Swaps in the sharp render once zoomed far enough for the fitted one to blur. */
  function sharpen() {
    if (zoom > 1.4) show(false)
  }

  function step(by: number) {
    const next = at + by
    if (next < 0 || next >= shots.length) return
    at = next
    side = 'now'
    const s = shot()!
    history.replaceState(history.state, '', `#${s.doc}/${encodeURIComponent(s.file)}`)
    show(true)
  }

  /** Zooms around a point of the viewport, which stays under the fingers. */
  function zoomAt(z: number, x: number, y: number) {
    const before = img.getBoundingClientRect()
    const fx = (x - before.left) / before.width
    const fy = (y - before.top) / before.height
    setZoom(clamp(z, 1, maxZoom()))
    const after = img.getBoundingClientRect()
    stage.scrollLeft += after.left + fx * after.width - x
    stage.scrollTop += after.top + fy * after.height - y
  }

  function gestures() {
    let pinch: { distance: number; zoom: number } | null = null
    let swipe: { x: number; y: number; at: number } | null = null
    let lastTap = { at: 0, x: 0, y: 0 }
    const spread = (t: TouchList) => Math.hypot(t[0]!.clientX - t[1]!.clientX, t[0]!.clientY - t[1]!.clientY)

    stage.addEventListener(
      'touchstart',
      (e) => {
        if (e.touches.length === 2) {
          pinch = { distance: spread(e.touches), zoom }
          swipe = null
        } else if (e.touches.length === 1) {
          swipe = { x: e.touches[0]!.clientX, y: e.touches[0]!.clientY, at: Date.now() }
        }
      },
      { passive: true }
    )
    stage.addEventListener(
      'touchmove',
      (e) => {
        if (!pinch || e.touches.length !== 2) return
        e.preventDefault()
        const [a, b] = [e.touches[0]!, e.touches[1]!]
        zoomAt((pinch.zoom * spread(e.touches)) / pinch.distance, (a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2)
      },
      { passive: false }
    )
    stage.addEventListener('touchend', (e) => {
      if (pinch) {
        if (e.touches.length < 2) {
          pinch = null
          sharpen()
        }
        return
      }
      const touch = e.changedTouches[0]
      if (!swipe || !touch || e.touches.length) return
      const dx = touch.clientX - swipe.x
      const dy = touch.clientY - swipe.y
      const quick = Date.now() - swipe.at < 600
      swipe = null
      // Sideways at fit, where there is nothing to pan to: the next or previous screen.
      if (zoom <= 1.02 && quick && Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 2) return step(dx < 0 ? 1 : -1)
      if (Math.hypot(dx, dy) > 12) return
      const now = Date.now()
      if (now - lastTap.at < 320 && Math.hypot(touch.clientX - lastTap.x, touch.clientY - lastTap.y) < 40) {
        lastTap.at = 0
        zoomAt(zoom > 1.02 ? 1 : Math.min(maxZoom(), 3), touch.clientX, touch.clientY)
        sharpen()
      } else lastTap = { at: now, x: touch.clientX, y: touch.clientY }
    })
    // Safari's own pinch would zoom the whole page.
    viewerEl.addEventListener('gesturestart', (e) => e.preventDefault())
  }

  viewerEl.addEventListener('click', (e) => {
    const target = e.target as HTMLElement
    const act = (target.closest('[data-v]') as HTMLElement | null)?.dataset.v
    if (act === 'close') return pop(`#${doc?.detail.id ?? ''}`)
    if (act === 'prev') return step(-1)
    if (act === 'next') return step(1)
    if (act === 'id') {
      const id = shot()?.id
      if (id) copy(id, `Copied ${id}: give it to your agent to find this screen`)
      return
    }
    const pick = target.closest('[data-side]') as HTMLElement | null
    if (pick) {
      side = pick.dataset.side as typeof side
      show(false)
    }
  })
  window.addEventListener('resize', () => {
    if (isOpen()) setZoom(zoom)
  })

  return { open, close, sync }
})()

/** Copies text; the clipboard API needs https, which a phone on the local network may not have. */
function copy(text: string, message: string) {
  const fallback = () => {
    const area = document.createElement('textarea')
    area.value = text
    area.setAttribute('readonly', '')
    area.style.cssText = 'position:fixed;opacity:0;font-size:16px'
    document.body.append(area)
    area.select()
    area.setSelectionRange(0, text.length)
    const ok = document.execCommand('copy')
    area.remove()
    toast(ok ? message : 'Could not copy')
  }
  if (navigator.clipboard && window.isSecureContext) void navigator.clipboard.writeText(text).then(() => toast(message), fallback)
  else fallback()
}

// ---------------------------------------------------------------------------
// Startup

/** App-wide requests (an agent asks to show a document), and a newer viewer after an update. */
function connectGlobal() {
  const events = new EventSource('/api/events')
  events.onmessage = (e) => {
    const msg = JSON.parse(e.data)
    if (msg.type === 'show' && document.visibilityState === 'visible') push(`#${msg.id}${msg.file ? `/${encodeURIComponent(msg.file)}` : ''}`)
  }
  let version: string | undefined
  events.onopen = async () => {
    try {
      const h = await api<{ version: string }>('/api/health')
      if (version && h.version !== version) location.reload()
      version = h.version
    } catch {}
  }
}

// Back from the background (the phone was locked, another app was open): what changed meanwhile.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return
  if (doc) {
    if (docEvents?.readyState === 2) connectDoc(doc.detail.id)
    void refresh()
  } else if (!location.hash.slice(1)) void showHome()
})

connectGlobal()
void route()
