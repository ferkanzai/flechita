// The canvas: one page of a document, every screen at its position. Screens are thumbnails
// (small or large, by how big they are on screen) and become live pages when looked at closely,
// so big documents stay fast.
import { clamp, renderUrl, thumbUrl, type ElementInfo, type ScreenInfo } from './api'

type Mode = 'none' | 'thumb' | 'live'

interface Card {
  s: ScreenInfo
  el: HTMLDivElement
  label: HTMLDivElement
  mode: Mode
  iframe?: HTMLIFrameElement
  img?: HTMLImageElement
  w: number
  h: number
  version: number
  thumbKey?: string
  thumbBlob?: string
}

export interface CanvasHost {
  /** A small, self-contained document. Render directly and keep the view and edits in memory. */
  srcdoc?(file: string): string
  /** The user clicked a screen (and maybe an element in it), or empty canvas (null). */
  onSelect(file: string | null, element: ElementInfo | null): void
  /** A live reload changed or removed the selected element. This is not a new click. */
  onSelectionRefresh(file: string, element: ElementInfo | null): void
  /** The user clicked a screen's id in its label. */
  onCopyId(file: string): void
  onZoom(z: number): void
}

const MAX_LIVE = 6
const LIVE_MIN_PX = 560
const THUMB_MIN_PX = 4
/** Screens drawn smaller than this use the small thumbnail. */
const SMALL_THUMB_PX = 220
const THUMB_CONCURRENCY = 4

let host: CanvasHost
let canvas: HTMLDivElement
let world: HTMLDivElement
let doc = ''
let viewKey = ''
let theme: Record<string, string> = {}
let globalVersion = 0
const cards = new Map<string, Card>()
let view = { x: 0, y: 0, z: 1 }
let selectedFile: string | null = null
let selectedElement: ElementInfo | null = null
let pendingPick: { file: string; x: number; y: number } | null = null

export function initCanvas(el: HTMLDivElement, h: CanvasHost) {
  canvas = el
  host = h
  world = document.createElement('div')
  world.className = 'world'
  canvas.append(world)
  bindPointer()
  window.addEventListener('resize', () => scheduleModes())
  window.addEventListener('message', (e) => {
    if (e.data?.type !== 'flechita:size') return
    for (const card of cards.values()) {
      if (card.iframe?.contentWindow === e.source) {
        if (card.s.width === null || card.s.height === null) resize(card, e.data.width, e.data.height)
        break
      }
    }
  })
}

// ---------------------------------------------------------------------------
// Screens

/** Shows these screens (one page of a document), restoring the view saved under `key`. */
export function setScreens(docId: string, key: string, screens: ScreenInfo[], t: Record<string, string>, focus?: string) {
  for (const card of cards.values()) dropCard(card)
  cards.clear()
  doc = docId
  viewKey = key
  theme = t
  selectedFile = null
  selectedElement = null
  for (const s of screens) addCard(s)
  const saved = !host.srcdoc && localStorage.getItem(`flechita:view:${viewKey}`)
  if (focus && cards.has(focus)) focusCard(focus, false)
  else if (saved) {
    view = JSON.parse(saved)
    applyView()
  } else fitAll(false)
}

/** Applies a new list of the page's screens; returns screens that are new. */
export function updateScreens(screens: ScreenInfo[]): string[] {
  const seen = new Set<string>()
  const added: string[] = []
  for (const s of screens) {
    seen.add(s.file)
    const card = cards.get(s.file)
    if (!card) {
      addCard(s)
      added.push(s.file)
      continue
    }
    const changed = Math.round(card.s.mtime) !== Math.round(s.mtime)
    const fits = card.s.width === null || card.s.height === null
    card.s = s
    setLabel(card.label, s)
    const size = cardSize(s, fits ? { width: card.w, height: card.h } : undefined)
    card.w = size.w
    card.h = size.h
    place(card)
    if (changed) {
      card.version++
      flash(card)
    }
  }
  for (const [file, card] of cards) {
    if (!seen.has(file)) {
      dropCard(card)
      cards.delete(file)
      if (selectedFile === file) host.onSelect(null, null)
    }
  }
  layoutLabels()
  for (const file of added) {
    const card = cards.get(file)!
    if (!isOnScreen(card)) focusCard(file)
    flash(card)
  }
  updateModes()
  return added
}

export function setTheme(t: Record<string, string>) {
  theme = t
  reloadAll()
}

export function reloadAll() {
  globalVersion++
  updateModes()
}

export function screenCount() {
  return cards.size
}

function cardSize(s: ScreenInfo, reported?: { width: number; height: number }) {
  const w = s.width ?? reported?.width ?? s.measured?.width ?? 400
  const h = s.height ?? reported?.height ?? s.measured?.height ?? Math.round(w * 1.6)
  return { w, h }
}

function addCard(s: ScreenInfo) {
  const el = document.createElement('div')
  el.className = 'card placeholder'
  el.dataset.file = s.file
  const label = document.createElement('div')
  label.className = 'label'
  setLabel(label, s)
  el.append(label)
  const { w, h } = cardSize(s)
  const card: Card = { s, el, label, mode: 'none', w, h, version: 0 }
  cards.set(s.file, card)
  place(card)
  world.append(el)
}

function setLabel(label: HTMLDivElement, s: ScreenInfo) {
  if (label.dataset.name === s.name && label.dataset.id === s.id) return
  label.dataset.name = s.name
  label.dataset.id = s.id
  const name = document.createElement('span')
  name.className = 'label-name'
  name.textContent = s.name
  name.title = `${s.name}\nDrag to move`
  const id = document.createElement('span')
  id.className = 'label-id'
  id.textContent = s.id
  id.title = 'Copy id, to point an agent at this screen'
  label.replaceChildren(name, id)
}

function dropCard(card: Card) {
  dropThumb(card)
  card.el.remove()
}

function place(card: Card) {
  const { el, s } = card
  el.style.left = `${s.x}px`
  el.style.top = `${s.y}px`
  el.style.width = `${card.w}px`
  el.style.height = `${card.h}px`
  el.style.setProperty('--w', String(card.w))
  if (card.iframe) {
    card.iframe.style.width = `${card.w}px`
    card.iframe.style.height = `${card.h}px`
  }
}

function resize(card: Card, width: number, height: number) {
  const { w, h } = cardSize(card.s, { width, height })
  if (w === card.w && h === card.h) return
  card.w = w
  card.h = h
  place(card)
  if (!host.srcdoc) void fetch(`/api/projects/${doc}/sizes`, { method: 'POST', body: JSON.stringify({ file: card.s.file, width, height }) })
}

function flash(card: Card) {
  card.el.classList.remove('flash')
  void card.el.offsetWidth
  card.el.classList.add('flash')
}

export function flashCard(file: string) {
  const card = cards.get(file)
  if (card) flash(card)
}

export function highlightCard(file: string | null) {
  for (const card of cards.values()) card.el.classList.toggle('hovered', card.s.file === file)
}

// ---------------------------------------------------------------------------
// What each screen shows: nothing, a thumbnail, or the live page.

function versionKey(card: Card, size = '') {
  return `${card.version}.${globalVersion}.${JSON.stringify(theme)}.${Math.round(card.s.mtime)}${size}`
}

function thumbSize(card: Card): 's' | 'l' {
  return card.w * view.z < SMALL_THUMB_PX ? 's' : 'l'
}

function setMode(card: Card, mode: Mode) {
  const size = mode === 'thumb' ? thumbSize(card) : ''
  const key = versionKey(card, size)
  if (card.mode === mode && card.el.dataset.v === key) return
  card.el.dataset.v = key
  card.mode = mode
  if (mode !== 'live' && card.iframe) {
    card.iframe.remove()
    card.iframe = undefined
  }
  if (mode === 'none') {
    dropThumb(card)
    card.el.classList.add('placeholder')
    return
  }
  if (mode === 'thumb') {
    // A large thumbnail already shown is fine for a small one.
    if (card.thumbKey !== key && !(size === 's' && card.thumbKey === versionKey(card, 'l'))) wantThumb(card)
    return
  }
  thumbWanted.delete(card)
  const iframe = card.iframe ?? document.createElement('iframe')
  iframe.setAttribute('tabindex', '-1')
  iframe.style.width = `${card.w}px`
  iframe.style.height = `${card.h}px`
  iframe.onload = () => {
    // Wheel events targeted at a live preview stay in its document. Keep
    // them on the canvas too, without intercepting scroll in Play mode.
    iframe.contentDocument?.addEventListener('wheel', (e) => wheel(e, iframe), { capture: true, passive: false })
    card.el.classList.remove('placeholder')
    setTimeout(() => card.mode === 'live' && dropThumb(card), 200)
    if (pendingPick?.file === card.s.file) {
      const { x, y } = pendingPick
      pendingPick = null
      setTimeout(() => {
        const element = callIframe(card, 'pick', x, y) ?? null
        if (selectedFile === card.s.file) host.onSelect(card.s.file, element)
      }, 60)
    } else if (pendingSelect?.file === card.s.file) {
      const { selector } = pendingSelect
      pendingSelect = null
      setTimeout(() => {
        const element = callIframe(card, 'select', selector, null)
        if (element && selectedFile === card.s.file) host.onSelect(card.s.file, element)
      }, 60)
    } else if (selectedFile === card.s.file && selectedElement) {
      const previous = selectedElement
      setTimeout(() => {
        if (cards.get(card.s.file) !== card || card.iframe !== iframe || card.el.dataset.v !== key) return
        if (selectedFile !== card.s.file || selectedElement !== previous) return
        const element = callIframe(card, 'select', previous.selector, null) as ElementInfo | null | undefined
        // An unavailable frame returns undefined. A missing element returns null.
        if (element === undefined || JSON.stringify(element) === JSON.stringify(previous)) return
        selectedElement = element
        host.onSelectionRefresh(card.s.file, element)
      }, 60)
    }
  }
  if (host.srcdoc) iframe.srcdoc = host.srcdoc(card.s.file)
  else {
    const src = renderUrl(doc, card.s.file, theme, `&v=${card.version}.${globalVersion}`)
    if (iframe.getAttribute('src') !== src) iframe.src = src
  }
  if (!card.iframe) {
    card.iframe = iframe
    card.el.append(iframe)
    card.el.append(card.label)
  }
}

const thumbWanted = new Set<Card>()
const thumbLoading = new Map<Card, AbortController>()

function wantThumb(card: Card) {
  thumbWanted.add(card)
  pumpThumbs()
}

function dropThumb(card: Card) {
  thumbWanted.delete(card)
  thumbLoading.get(card)?.abort()
  thumbLoading.delete(card)
  card.img?.remove()
  card.img = undefined
  if (card.thumbBlob) URL.revokeObjectURL(card.thumbBlob)
  card.thumbBlob = card.thumbKey = undefined
}

function pumpThumbs() {
  if (thumbLoading.size >= THUMB_CONCURRENCY || thumbWanted.size === 0) return
  const { cx, cy } = viewCenter()
  const next = [...thumbWanted]
    .filter((c) => !thumbLoading.has(c))
    .sort((a, b) => dist(a, cx, cy) - dist(b, cx, cy))
    .slice(0, THUMB_CONCURRENCY - thumbLoading.size)
  for (const card of next) void loadThumb(card)
}

async function loadThumb(card: Card) {
  const size = thumbSize(card)
  const key = versionKey(card, size)
  const controller = new AbortController()
  thumbLoading.set(card, controller)
  try {
    const stamp = `${Math.round(card.s.mtime)}.${card.version}.${globalVersion}`
    const res = await fetch(thumbUrl(doc, card.s.file, theme, size, stamp), { signal: controller.signal })
    if (!res.ok) throw new Error(String(res.status))
    const blob = URL.createObjectURL(await res.blob())
    if (card.mode === 'none' || !cards.has(card.s.file)) {
      URL.revokeObjectURL(blob)
      return
    }
    const img = card.img ?? document.createElement('img')
    img.decoding = 'async'
    img.alt = ''
    img.onload = () => {
      card.el.classList.remove('placeholder')
      const ratio = img.naturalHeight / img.naturalWidth
      if (card.s.height === null && Number.isFinite(ratio)) resize(card, card.w, Math.round(card.w * ratio))
    }
    if (card.thumbBlob) URL.revokeObjectURL(card.thumbBlob)
    card.thumbBlob = blob
    card.thumbKey = key
    img.src = blob
    if (!card.img) {
      card.img = img
      card.el.prepend(img)
    }
  } catch {
    // Aborted or failed: asked for again when it comes back into view.
  } finally {
    if (thumbLoading.get(card) === controller) thumbLoading.delete(card)
    if (card.thumbKey === key) thumbWanted.delete(card)
    pumpThumbs()
  }
}

let modesTimer: number | undefined
function scheduleModes(delay = 90) {
  clearTimeout(modesTimer)
  modesTimer = window.setTimeout(updateModes, delay)
}

function viewBounds(marginPx = 200) {
  const rect = canvas.getBoundingClientRect()
  const margin = marginPx / view.z
  return {
    left: -view.x / view.z - margin,
    top: -view.y / view.z - margin,
    right: (rect.width - view.x) / view.z + margin,
    bottom: (rect.height - view.y) / view.z + margin
  }
}

function viewCenter() {
  const { left, top, right, bottom } = viewBounds(0)
  return { cx: (left + right) / 2, cy: (top + bottom) / 2 }
}

function updateModes() {
  const { left, top, right, bottom } = viewBounds()
  const { cx, cy } = viewCenter()
  const visible: Card[] = []
  for (const card of cards.values()) {
    const { x, y } = card.s
    if (x < right && x + card.w > left && y < bottom && y + card.h > top) visible.push(card)
    else setMode(card, 'none')
  }
  const selectedCard = selectedFile ? cards.get(selectedFile) : undefined
  const live = visible
    .filter((c) => c.w * view.z >= LIVE_MIN_PX)
    .sort((a, b) => dist(a, cx, cy) - dist(b, cx, cy))
    .slice(0, MAX_LIVE)
  // The selected screen is live while readable, so its elements can be picked.
  if (selectedCard && visible.includes(selectedCard) && selectedCard.w * view.z >= 120 && !live.includes(selectedCard)) live.unshift(selectedCard)
  const liveSet = new Set(live)
  for (const card of visible) {
    if (host.srcdoc || liveSet.has(card)) setMode(card, 'live')
    else if (card.w * view.z >= THUMB_MIN_PX) setMode(card, 'thumb')
    else setMode(card, 'none')
  }
  pumpThumbs()
}

function dist(card: Card, x: number, y: number) {
  return Math.hypot(card.s.x + card.w / 2 - x, card.s.y + card.h / 2 - y)
}

// ---------------------------------------------------------------------------
// View: the transform follows the pointer every frame; everything else waits until it stops.

let frame = 0
let settleTimer: number | undefined
let labelsZoom = 0

function applyView() {
  if (!frame) frame = requestAnimationFrame(paintView)
}

function paintView() {
  frame = 0
  world.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.z})`
  world.style.willChange = 'transform'
  const grid = 24 * view.z
  const show = grid >= 8
  canvas.style.backgroundImage = show ? '' : 'none'
  if (show) {
    canvas.style.setProperty('--grid', `${grid}px`)
    canvas.style.setProperty('--grid-x', `${view.x}px`)
    canvas.style.setProperty('--grid-y', `${view.y}px`)
  }
  host.onZoom(view.z)
  clearTimeout(settleTimer)
  settleTimer = window.setTimeout(settleView, 140)
}

function settleView() {
  world.style.willChange = 'auto'
  if (labelsZoom !== view.z) {
    labelsZoom = view.z
    world.style.setProperty('--z', String(view.z))
    world.classList.toggle('small', view.z < 0.04)
    layoutLabels()
  }
  if (viewKey && !host.srcdoc) localStorage.setItem(`flechita:view:${viewKey}`, JSON.stringify(view))
  updateModes()
}

/** Hides names that would sit on another screen or another name. */
function layoutLabels() {
  const h = 24 / view.z
  const list = [...cards.values()].sort((a, b) => a.s.y - b.s.y || a.s.x - b.s.x)
  const taken: { l: number; t: number; r: number; b: number }[] = []
  for (const card of list) {
    const width = Math.min(card.w, (card.s.name.length * 7 + 8) / view.z)
    const l = card.s.x
    const t = card.s.y - h
    const r = l + width
    const b = card.s.y
    const blocked =
      list.some((c) => c !== card && l < c.s.x + c.w && r > c.s.x && t < c.s.y + c.h && b > c.s.y) ||
      taken.some((o) => l < o.r && r > o.l && t < o.b && b > o.t)
    card.label.style.visibility = blocked ? 'hidden' : ''
    if (!blocked) taken.push({ l, t, r, b })
  }
}

export function zoomAt(factor: number, sx: number, sy: number) {
  const z = clamp(view.z * factor, 0.002, 8)
  const k = z / view.z
  view = { x: sx - (sx - view.x) * k, y: sy - (sy - view.y) * k, z }
  applyView()
}

export function zoomBy(factor: number) {
  const rect = canvas.getBoundingClientRect()
  zoomAt(factor, rect.width / 2, rect.height / 2)
}

export function zoomActual() {
  zoomBy(1 / view.z)
}

function fitBox(box: { l: number; t: number; r: number; b: number }, pad: number, maxZoom: number, animate: boolean) {
  const rect = canvas.getBoundingClientRect()
  const w = Math.max(1, box.r - box.l)
  const h = Math.max(1, box.b - box.t)
  const z = clamp(Math.min((rect.width - pad * 2) / w, (rect.height - pad * 2) / h), 0.002, maxZoom)
  const target = { x: (rect.width - w * z) / 2 - box.l * z, y: (rect.height - h * z) / 2 - box.t * z, z }
  if (!animate) {
    view = target
    applyView()
    return
  }
  const from = { ...view }
  const start = performance.now()
  const step = (now: number) => {
    const p = Math.min(1, (now - start) / 280)
    const e = 1 - Math.pow(1 - p, 3)
    const z = from.z * Math.pow(target.z / from.z, e)
    view = { x: from.x + (target.x - from.x) * e, y: from.y + (target.y - from.y) * e, z }
    applyView()
    if (p < 1) requestAnimationFrame(step)
  }
  requestAnimationFrame(step)
}

export function fitAll(animate = true) {
  if (cards.size === 0) return
  let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity
  for (const c of cards.values()) {
    l = Math.min(l, c.s.x)
    t = Math.min(t, c.s.y)
    r = Math.max(r, c.s.x + c.w)
    b = Math.max(b, c.s.y + c.h)
  }
  fitBox({ l, t, r, b }, 60, 1, animate)
}

export function focusCard(file: string, animate = true) {
  const card = cards.get(file)
  if (!card) return
  fitBox({ l: card.s.x, t: card.s.y, r: card.s.x + card.w, b: card.s.y + card.h }, 56, 2, animate)
}

function isOnScreen(card: Card) {
  const rect = canvas.getBoundingClientRect()
  const sx = card.s.x * view.z + view.x
  const sy = card.s.y * view.z + view.y
  return sx < rect.width && sx + card.w * view.z > 0 && sy < rect.height && sy + card.h * view.z > 0
}

// ---------------------------------------------------------------------------
// Selection

export function selectCard(file: string | null, element: ElementInfo | null) {
  for (const card of cards.values()) {
    const is = card.s.file === file
    card.el.classList.toggle('selected', is)
    if (!is && selectedFile === card.s.file) callIframe(card, 'pick', null, null)
  }
  selectedFile = file
  selectedElement = element
  updateModes()
}

/** Selects an element of a screen by selector, once the screen is live if it is not yet. */
export function selectElement(file: string, selector: string) {
  const card = cards.get(file)
  const element = card ? callIframe(card, 'select', selector, null) : undefined
  if (element) return host.onSelect(file, element)
  pendingSelect = { file, selector }
}
let pendingSelect: { file: string; selector: string } | null = null

export function cardIsLive(file: string) {
  return !!cards.get(file)?.iframe
}

function local(card: Card, clientX: number, clientY: number) {
  const r = card.el.getBoundingClientRect()
  return { x: (clientX - r.left) / view.z, y: (clientY - r.top) / view.z }
}

function callIframe(card: Card, method: 'hover' | 'pick' | 'select', a: unknown, b: unknown): any {
  try {
    return (card.iframe?.contentWindow as any)?.__flechita?.[method]?.(a, b)
  } catch {
    return undefined
  }
}

// ---------------------------------------------------------------------------
// Pointer

let spaceDown = false
export function setSpace(down: boolean) {
  spaceDown = down
  canvas.classList.toggle('space', down)
}

function wheel(e: WheelEvent, frame?: HTMLIFrameElement) {
  e.preventDefault()
  const rect = canvas.getBoundingClientRect()
  const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? rect.height : 1
  if (e.ctrlKey || e.metaKey) {
    const bounds = frame?.getBoundingClientRect()
    const x = bounds ? bounds.left + e.clientX * view.z : e.clientX
    const y = bounds ? bounds.top + e.clientY * view.z : e.clientY
    zoomAt(Math.exp(-e.deltaY * unit * 0.0095), x - rect.left, y - rect.top)
  } else {
    view = { ...view, x: view.x - e.deltaX * unit, y: view.y - e.deltaY * unit }
    applyView()
  }
}

function bindPointer() {
  let drag:
    | { kind: 'pending' | 'pan' | 'move'; startX: number; startY: number; viewX: number; viewY: number; card?: Card; cardX?: number; cardY?: number; onLabel: boolean; onId: boolean }
    | null = null

  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.button !== 1) return
    if ((e.target as HTMLElement).closest('.overlay')) return
    canvas.focus()
    const label = (e.target as HTMLElement).closest('.label')
    const cardEl = (e.target as HTMLElement).closest('.card') as HTMLElement | null
    const card = cardEl ? cards.get(cardEl.dataset.file!) : undefined
    drag = {
      kind: spaceDown || e.button === 1 ? 'pan' : 'pending',
      startX: e.clientX,
      startY: e.clientY,
      viewX: view.x,
      viewY: view.y,
      card,
      cardX: card?.s.x,
      cardY: card?.s.y,
      onLabel: !!label,
      onId: !!(e.target as HTMLElement).closest('.label-id')
    }
    canvas.setPointerCapture(e.pointerId)
    if (drag.kind === 'pan') canvas.classList.add('panning')
  })

  canvas.addEventListener('pointermove', (e) => {
    if (!drag) {
      hover(e)
      return
    }
    const dx = e.clientX - drag.startX
    const dy = e.clientY - drag.startY
    if (drag.kind === 'pending' && Math.hypot(dx, dy) > 4) {
      drag.kind = drag.onLabel && drag.card ? 'move' : 'pan'
      if (drag.kind === 'pan') canvas.classList.add('panning')
    }
    if (drag.kind === 'pan') {
      view = { ...view, x: drag.viewX + dx, y: drag.viewY + dy }
      applyView()
    } else if (drag.kind === 'move' && drag.card) {
      drag.card.s.x = Math.round(drag.cardX! + dx / view.z)
      drag.card.s.y = Math.round(drag.cardY! + dy / view.z)
      place(drag.card)
    }
  })

  canvas.addEventListener('pointerup', (e) => {
    if (!drag) return
    const d = drag
    drag = null
    canvas.classList.remove('panning')
    if (d.kind === 'move' && d.card) {
      if (!host.srcdoc) void fetch(`/api/projects/${doc}/move`, { method: 'POST', body: JSON.stringify({ file: d.card.s.file, x: d.card.s.x, y: d.card.s.y }) })
      return
    }
    if (d.kind !== 'pending') return
    if (!d.card) {
      host.onSelect(null, null)
      return
    }
    if (d.onId) {
      host.onSelect(d.card.s.file, null)
      host.onCopyId(d.card.s.file)
      return
    }
    if (!d.onLabel && !d.card.iframe) {
      // Not live yet: it becomes live as the selection, and the click applies once it loads.
      pendingPick = { file: d.card.s.file, ...local(d.card, e.clientX, e.clientY) }
      host.onSelect(d.card.s.file, null)
      return
    }
    const at = local(d.card, e.clientX, e.clientY)
    const element = d.onLabel ? null : ((callIframe(d.card, 'pick', at.x, at.y) as ElementInfo) ?? null)
    host.onSelect(d.card.s.file, element)
  })

  canvas.addEventListener('pointerleave', () => hoverCard && callIframe(hoverCard, 'hover', null, null))

  canvas.addEventListener('dblclick', (e) => {
    const cardEl = (e.target as HTMLElement).closest('.card') as HTMLElement | null
    if (cardEl) focusCard(cardEl.dataset.file!)
    else fitAll()
  })

  canvas.addEventListener('wheel', (e) => wheel(e), { passive: false })

  // WebKit (Safari, the app) reports trackpad pinches as gesture events.
  let gestureScale = 1
  canvas.addEventListener('gesturestart', (e) => {
    e.preventDefault()
    gestureScale = 1
  })
  canvas.addEventListener('gesturechange', (e) => {
    e.preventDefault()
    const g = e as unknown as { scale: number; clientX: number; clientY: number }
    const rect = canvas.getBoundingClientRect()
    zoomAt(g.scale / gestureScale, g.clientX - rect.left, g.clientY - rect.top)
    gestureScale = g.scale
  })
  canvas.addEventListener('gestureend', (e) => e.preventDefault())
}

let hoverCard: Card | undefined
let hoverFrame = 0
function hover(e: PointerEvent) {
  cancelAnimationFrame(hoverFrame)
  hoverFrame = requestAnimationFrame(() => {
    const cardEl = (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.closest('.card') as HTMLElement | null
    const card = cardEl ? cards.get(cardEl.dataset.file!) : undefined
    if (hoverCard && hoverCard !== card) callIframe(hoverCard, 'hover', null, null)
    hoverCard = card
    if (!card?.iframe || (e.target as HTMLElement).closest('.label')) return
    const { x, y } = local(card, e.clientX, e.clientY)
    callIframe(card, 'hover', x, y)
  })
}
