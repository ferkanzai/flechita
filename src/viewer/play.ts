// Play mode: a flow (a click-through prototype) full screen. Screens link on with
// data-goto="<screen id or name>" (or "back"); the screen runtime reports those clicks here, and a
// click anywhere else flashes the elements that link. ← goes back, R restarts, Esc leaves.
import { escapeHtml, renderUrl, toast, type DocDetail, type Flow, type ScreenInfo } from './api'

type Transition = 'none' | 'dissolve' | 'push' | 'slide' | 'slide-up'
const TRANSITIONS = new Set<Transition>(['none', 'dissolve', 'push', 'slide', 'slide-up'])

interface Step {
  file: string
  /** How this screen came in; going back plays it in reverse. */
  transition: Transition
}

let root: HTMLElement | null = null
let doc = ''
type PlayDocument = Pick<DocDetail, 'id' | 'screens' | 'flows'>
let detail: PlayDocument | null = null
let theme: Record<string, string> = {}
let flow: Flow | null = null
/** Where a play started without a flow: that screen. */
let startFile = ''
let steps: Step[] = []
let layer: HTMLElement | null = null
let onClose: (() => void) | undefined
let srcdoc: ((file: string) => string) | undefined

export const playing = () => root !== null

/** Play the selection, otherwise prefer a flow starting on this page. */
export function playTarget({ flows, screens }: PlayDocument, page: string, selected?: string) {
  const startOf = (start: string) => screens.find((s) => s.id === start || s.file === start)
  const startingHere = selected && flows.find((f) => startOf(f.start)?.file === selected)
  if (selected && !startingHere) return { file: selected }
  const flow = startingHere || flows.find((f) => startOf(f.start)?.page === page) || flows[0]
  if (flow) return { flow: flow.name }
}

/** Opens Play mode at a flow, or at a screen. */
export function openPlay(o: {
  doc: string
  detail: PlayDocument
  theme: Record<string, string>
  flow?: string
  file?: string
  onClose?: () => void
  /** The standalone sample supplies its own HTML in place of a local server. */
  srcdoc?: (file: string) => string
}) {
  doc = o.doc
  detail = o.detail
  theme = o.theme
  onClose = o.onClose
  srcdoc = o.srcdoc
  const found = o.flow ? detail.flows.find((f) => f.name.toLowerCase() === o.flow!.toLowerCase()) : undefined
  if (o.flow && !found) toast(`No flow "${o.flow}"`)
  const fromFile = !found && o.file ? o.file : undefined
  flow = found ?? (fromFile ? null : (detail.flows[0] ?? null))
  startFile = fromFile ?? (flow ? (resolve(flow.start)?.file ?? '') : '')
  if (!startFile) {
    toast('Nothing to play: select a screen, or ask your agent for a flow')
    return
  }
  if (!root) build()
  restart()
}

export function closePlay() {
  if (!root) return
  root.remove()
  root = null
  layer = null
  steps = []
  window.removeEventListener('message', onMessage)
  window.removeEventListener('keydown', onKey, true)
  window.removeEventListener('resize', fit)
  onClose?.()
}

/** The document changed: keep playing with the new screens, reloading the one shown if it changed. */
export function updatePlay(next: DocDetail, files: string[]) {
  if (!root || next.id !== doc) return
  detail = next
  if (flow) flow = next.flows.find((f) => f.name === flow!.name) ?? flow
  const now = steps.at(-1)
  if (!now) return
  if (!next.screens.some((s) => s.file === now.file)) {
    toast('This screen was deleted')
    closePlay()
    return
  }
  if (files.includes(`screens/${now.file}`) || files.some((f) => !f.startsWith('screens/'))) show(now.file, 'none')
  renderBar()
}

// ---------------------------------------------------------------------------

function build() {
  root = document.createElement('div')
  root.className = 'play'
  root.innerHTML = `
    <header class="play-bar">
      <div class="play-title">
        <select class="select play-flow" title="Flow" aria-label="Flow"></select>
        <span class="play-screen" aria-live="polite"></span>
      </div>
      <div class="play-tools">
        <button class="btn" data-act="back" title="Back (←)">← Back</button>
        <button class="btn" data-act="restart" title="Restart (R)">Restart</button>
        <button class="btn" data-act="hotspots" title="Show what is clickable (H)">Hotspots</button>
        <button class="btn primary" data-act="close" title="Leave Play mode (Esc)">Done</button>
      </div>
    </header>
    <div class="play-stage"><div class="play-frame"></div></div>
    <p class="play-hint">Click through the screens · <kbd>←</kbd> back · <kbd>→</kbd> next when there is one way on · <kbd>R</kbd> restart · <kbd>H</kbd> hotspots · <kbd>Esc</kbd> done</p>`
  document.body.append(root)
  const on = (act: string, fn: () => void) => root!.querySelector(`[data-act="${act}"]`)!.addEventListener('click', fn)
  on('back', back)
  on('restart', restart)
  on('hotspots', hotspots)
  on('close', closePlay)
  root.querySelector<HTMLSelectElement>('.play-flow')!.addEventListener('change', (e) => {
    const value = (e.target as HTMLSelectElement).value
    const chosen = detail!.flows.find((f) => f.name === value)
    if (chosen) {
      const start = resolve(chosen.start)
      if (!start) return toast(`The start screen of "${chosen.name}" no longer exists`)
      flow = chosen
      startFile = start.file
    }
    restart()
  })
  window.addEventListener('message', onMessage)
  window.addEventListener('keydown', onKey, true)
  window.addEventListener('resize', fit)
}

function renderBar() {
  if (!root || !detail) return
  const select = root.querySelector<HTMLSelectElement>('.play-flow')!
  const start = detail.screens.find((s) => s.file === startFile)
  const options = detail.flows.map((f) => `<option value="${escapeHtml(f.name)}"${f === flow ? ' selected' : ''}>${escapeHtml(f.name)}</option>`)
  if (!flow) options.unshift(`<option value="" selected>From ${escapeHtml(start?.name ?? startFile)}</option>`)
  select.innerHTML = options.join('')
  select.hidden = options.length === 0
  select.title = flow?.description ?? 'Flow'
  const now = detail.screens.find((s) => s.file === steps.at(-1)?.file)
  root.querySelector('.play-screen')!.textContent = now ? `${now.name} · step ${steps.length}` : ''
  root.querySelector<HTMLButtonElement>('[data-act="back"]')!.disabled = steps.length < 2
}

function resolve(target: string): ScreenInfo | undefined {
  const screens = detail?.screens ?? []
  const ref = target.trim().replace(/^#/, '')
  const lower = ref.toLowerCase().replace(/\.html$/, '')
  return (
    screens.find((s) => s.id === ref || s.file === ref || s.file === `${ref}.html`) ??
    screens.find((s) => s.name.toLowerCase() === lower) ??
    screens.find((s) => s.file.replace(/\.html$/, '').split('/').pop() === lower)
  )
}

function restart() {
  steps = []
  go(startFile, 'none')
}

function go(file: string, transition: Transition) {
  steps.push({ file, transition })
  show(file, transition)
  renderBar()
}

function back() {
  if (steps.length < 2) return
  const left = steps.pop()!
  show(steps.at(-1)!.file, left.transition, true)
  renderBar()
}

function hotspots() {
  const frame = layer?.querySelector('iframe')
  const flechita = (frame?.contentWindow as any)?.__flechita
  if (!flechita?.hotspots?.()) toast('Nothing on this screen links anywhere yet')
}

/** → : the one way on, when a screen has exactly one. */
function next() {
  const frame = layer?.querySelector('iframe')
  const targets = [...new Set([...(frame?.contentDocument?.querySelectorAll('[data-goto]') ?? [])].map((el) => el.getAttribute('data-goto')!))].filter(
    (t) => t !== 'back'
  )
  if (targets.length === 1) follow(targets[0]!, undefined)
  else hotspots()
}

function follow(target: string, transition: string | undefined) {
  if (target === 'back') return back()
  const screen = resolve(target)
  if (!screen) return toast(`data-goto="${target}" names no screen`)
  go(screen.file, TRANSITIONS.has(transition as Transition) ? (transition as Transition) : 'dissolve')
}

function onMessage(e: MessageEvent) {
  if (!layer || e.source !== layer.querySelector('iframe')?.contentWindow) return
  const msg = e.data as { type?: string; target?: string; transition?: string; key?: string; hotspots?: number }
  if (msg.type === 'flechita:goto' && msg.target) follow(msg.target, msg.transition)
  else if (msg.type === 'flechita:miss' && msg.hotspots === 0) toast('Nothing on this screen links anywhere yet')
  else if (msg.type === 'flechita:key' && msg.key) handleKey(msg.key)
}

function onKey(e: KeyboardEvent) {
  if ((e.target as HTMLElement).matches?.('select') || e.metaKey || e.ctrlKey) return
  if (handleKey(e.key)) {
    e.preventDefault()
    e.stopImmediatePropagation()
  }
}

function handleKey(key: string): boolean {
  if (key === 'Escape') closePlay()
  else if (key === 'ArrowLeft' || key === 'Backspace') back()
  else if (key === 'ArrowRight') next()
  else if (key === 'r' || key === 'R') restart()
  else if (key === 'h' || key === 'H') hotspots()
  else return false
  return true
}

// ---------------------------------------------------------------------------
// Showing a screen

function size(screen: ScreenInfo) {
  const w = screen.width ?? screen.measured?.width ?? 1280
  const h = screen.height ?? screen.measured?.height ?? null
  return { w, h, fixed: screen.height !== null }
}

function fit() {
  if (!root || !layer) return
  const screen = detail?.screens.find((s) => s.file === layer!.dataset.file)
  if (!screen) return
  const stage = root.querySelector<HTMLElement>('.play-stage')!
  const frame = root.querySelector<HTMLElement>('.play-frame')!
  const { w, h, fixed } = size(screen)
  const pad = innerWidth <= 700 ? 16 : 48
  const availW = stage.clientWidth - pad
  const availH = stage.clientHeight - pad
  const height = h ?? Math.round(availH)
  const scale = Math.min(1, availW / w, fixed ? availH / height : Infinity)
  frame.style.width = `${Math.round(w * scale)}px`
  frame.style.height = `${Math.round(height * scale)}px`
  frame.classList.toggle('device', Boolean(screen.device))
  frame.style.setProperty('--play-scale', String(scale))
  for (const f of frame.querySelectorAll<HTMLIFrameElement>('iframe')) {
    f.style.width = `${w}px`
    f.style.height = `${height}px`
    f.style.transform = `scale(${scale})`
  }
}

function show(file: string, transition: Transition, reverse = false) {
  if (!root || !detail) return
  const frame = root.querySelector<HTMLElement>('.play-frame')!
  // A second Back, Restart or flow switch can arrive while a frame loads or slides in.
  // Keep the most recent visible screen and discard superseded loads and transitions.
  const layers = [...frame.querySelectorAll<HTMLElement>('.play-layer')]
  const old = layers.findLast((el) => el.style.visibility !== 'hidden') ?? null
  for (const el of layers) {
    for (const animation of el.getAnimations()) animation.cancel()
    if (el !== old) el.remove()
    else {
      el.style.zIndex = ''
      el.style.pointerEvents = 'none'
    }
  }
  const next = document.createElement('div')
  next.className = 'play-layer'
  next.dataset.file = file
  const iframe = document.createElement('iframe')
  iframe.title = file
  if (srcdoc) iframe.srcdoc = srcdoc(file)
  else iframe.src = renderUrl(doc, file, theme, `&play=1&t=${Date.now()}`)
  next.append(iframe)
  if (old) next.style.visibility = 'hidden'
  frame.append(next)
  layer = next
  fit()
  iframe.addEventListener(
    'load',
    () => {
      if (layer !== next) return
      next.style.visibility = ''
      iframe.contentWindow?.focus()
      animate(old, next, matchMedia('(prefers-reduced-motion: reduce)').matches && transition !== 'none' ? 'dissolve' : transition, reverse)
    },
    { once: true }
  )
}

function animate(old: HTMLElement | null, next: HTMLElement, transition: Transition, reverse: boolean) {
  const done = () => old?.remove()
  if (!old || transition === 'none') return done()
  const timing = { duration: transition === 'dissolve' ? 180 : 320, easing: 'cubic-bezier(.2, .8, .2, 1)' }
  const dir = reverse ? -1 : 1
  let run: Animation
  if (transition === 'dissolve') run = next.animate([{ opacity: 0 }, { opacity: 1 }], timing)
  else if (transition === 'push') {
    old.animate([{ transform: 'translateX(0)' }, { transform: `translateX(${-30 * dir}%)` }], timing)
    run = next.animate([{ transform: `translateX(${100 * dir}%)` }, { transform: 'translateX(0)' }], timing)
  } else if (transition === 'slide' || transition === 'slide-up') {
    const axis = transition === 'slide' ? 'X' : 'Y'
    if (reverse) {
      // The screen that slid in slides back out over the one under it.
      next.style.zIndex = '0'
      old.style.zIndex = '1'
      run = old.animate([{ transform: `translate${axis}(0)` }, { transform: `translate${axis}(100%)` }], timing)
    } else run = next.animate([{ transform: `translate${axis}(100%)` }, { transform: `translate${axis}(0)` }], timing)
  } else return done()
  run.onfinish = () => {
    next.style.zIndex = ''
    done()
  }
}
