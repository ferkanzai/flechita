import * as canvas from '../../src/viewer/canvas'
import { elementReference, shortName, type ElementInfo, type ScreenInfo } from '../../src/viewer/api'
import { diff } from '../../src/viewer/diff'
import { bindSwipe } from '../../src/viewer/swipe'
import { edits, type Edit } from './edits'
import { detail, frames, screenByFile, screenById, source, srcdoc } from './sample'

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const on = (id: string, handler: () => void) => $(id).addEventListener('click', handler)
const buttons = (selector: string) => Array.from(document.querySelectorAll<HTMLButtonElement>(selector))
const pressed = (button: HTMLElement, state: boolean) => button.setAttribute('aria-pressed', String(state))
const mobile = matchMedia('(max-width: 780px)')
const smooth = () => !matchMedia('(prefers-reduced-motion: reduce)').matches

let timer: number | undefined
async function copy(text: string, message: string) {
  const box = $('notice')
  clearTimeout(timer)
  box.hidden = false
  try {
    await navigator.clipboard.writeText(text)
    box.textContent = message
  } catch {
    // Some browsers restrict Clipboard on file: URLs. Keep the text selectable.
    const manual = document.createElement('textarea')
    manual.readOnly = true
    manual.setAttribute('aria-label', 'Text to copy')
    manual.value = text
    box.replaceChildren('Copy this selection', manual)
    manual.focus()
    manual.select()
    manual.onblur = () => { box.hidden = true }
    return
  }
  timer = window.setTimeout(() => { box.hidden = true }, 2300)
}

function worktreeReview(open: (edit: Edit) => void) {
  const list = buttons('[data-change]')
  const modes = buttons('button[data-mode]')
  const base = $<HTMLSelectElement>('base')
  const compare = $('comparison')
  const before = $<HTMLImageElement>('image-before')
  const after = $<HTMLImageElement>('image-after')
  const wipe = $<HTMLInputElement>('wipe')
  let edit: Edit = edits[0]
  let version = 0

  const resetSwipe = bindSwipe(wipe)
  for (const button of modes) {
    button.onclick = () => {
      compare.dataset.mode = button.dataset.mode
      modes.forEach(b => pressed(b, b === button))
      if (button.dataset.mode === 'swipe') wipe.focus({ preventScroll: true })
    }
  }

  async function render(change: Edit) {
    const current = ++version
    edit = change
    list.forEach((b, i) => pressed(b, edits[i] === edit))
    const local = edit === edits[2]
    base.disabled = local
    base.options[0]!.text = local ? 'Last commit' : 'Common ancestor'
    if (local) base.value = 'ancestor'
    // The local edit only touches the Cheetah screen. The location screen
    // remains identical to the common ancestor in this checkout.
    const here = base.value === 'here' && edit.screen === edits[2].screen
    const from = here ? edits[2].to : edit.from
    $('from-name').textContent = base.selectedOptions[0]!.text
    $('to-name').textContent = local ? 'Uncommitted' : edit.branch
    $('compare-copy').textContent = '“' + from + '” → “' + edit.to + '”'
    $('compare-summary').textContent = shortName(screenById(edit.screen).name)
    resetSwipe()
    before.alt = 'Original wording: ' + from
    after.alt = 'Updated wording: ' + edit.to
    before.src = $<HTMLImageElement>('image-wipe').src = frames[here ? edits[2].frame : edit.screen]!
    after.src = frames[edit.frame]!
    try {
      await Promise.all([before.decode(), after.decode()])
      if (version !== current) return
      const areas = diff(before, after, $<HTMLCanvasElement>('marks'))
      $('compare-summary').textContent += ' · ' + areas + (areas === 1 ? ' changed area' : ' changed areas')
    } catch {
      if (version === current) $('compare-summary').textContent = 'Could not load comparison'
    }
  }
  list.forEach((b, i) => { b.onclick = () => void render(edits[i]!) })
  base.onchange = () => void render(edit)
  on('open-copy', () => open(edit))
  return { render: () => void render(edit), current: () => edit }
}

export function startWorkspace(play: (file?: string, edit?: Edit) => void) {
  const screens = detail.screens.filter(s => s.page === 'app')
  const focus = $<HTMLSelectElement>('focus-screen')
  const pick = $<HTMLSelectElement>('pick')
  const area = $<HTMLDivElement>('lab-canvas')
  const inspector = $('inspect-view')
  const review = $('change-view')
  let opened: Edit | undefined
  let selected: string | undefined
  let screen = screenById('ntd402')
  let element: ElementInfo | null = null
  let target = ''

  function inspect(file: string | null, el: ElementInfo | null) {
    canvas.selectCard(file, el)
    selected = file ?? undefined
    if (file) screen = screenByFile(file)
    if (file && focus.value) focus.value = screen.id
    const template = document.createElement('template')
    template.innerHTML = source(screen, opened)
    // The standalone file embeds images as data URLs. Show the readable
    // repository markup when a selected image would otherwise be truncated.
    if (el?.html.includes('src="data:')) {
      const original = template.content.querySelector(el.selector.replace(/^body > /, ''))
      if (original) el = { ...el, html: original.outerHTML }
    }
    element = el
    pick.replaceChildren(new Option('Pick element', ''))
    for (const node of template.content.querySelectorAll('button, h1, img, [data-id]')) {
      const label = node.getAttribute('data-name') || node.textContent?.trim() || node.getAttribute('alt')
      if (!label) continue
      const id = node.getAttribute('data-id')
      const tag = node.tagName.toLowerCase()
      const selector = id ? '[data-id="' + id + '"]' : tag + ':not([data-id])'
      if (template.content.querySelectorAll(selector).length === 1) pick.add(new Option(label, selector))
    }
    const path = 'examples/sample.flechita/screens/' + screen.file
    const row = $('selected-row')
    row.hidden = !file
    $('pick-label').textContent = (el?.tag === 'button' && el.text) || el?.name || el?.text?.slice(0, 40) ||
      (file ? shortName(screen.name) : 'Select an element')
    $('copy-screen').textContent = screen.id
    $('element-row').hidden = !el?.id
    $('copy-element').textContent = el?.id ?? ''
    if (el) {
      template.innerHTML = el.html
      target = template.content.firstElementChild?.getAttribute('data-goto') ?? ''
    } else target = ''
    $('link-row').hidden = !target || target === 'back'
    $('copy-target').textContent = target
    $('markup').textContent = el?.html ?? 'Select a button, heading or illustration to see its markup.'
    $('copy-html').hidden = !el
    $('copy-reference').hidden = !file
    $('copy-reference').onclick = () => void copy(el ? elementReference(path, screen.id, el) : path + ' (screen ' + screen.id + ')', 'Reference copied')
  }

  function focusScreen(s: ScreenInfo, animate = smooth()) {
    screen = s
    focus.value = s.id
    canvas.focusCard(s.file, animate)
  }

  function choose(s: ScreenInfo, selector: string) {
    if (!canvas.cardIsLive(s.file)) focusScreen(s, false)
    inspect(s.file, null)
    canvas.selectElement(s.file, selector)
  }

  function fit() {
    if (inspector.hidden || $('lab').hidden) return
    if (mobile.matches) focusScreen(screen, false)
    else {
      focus.value = ''
      canvas.fitAll(false)
    }
  }

  function load(edit?: Edit) {
    opened = edit
    $('reset-copy').hidden = !edit
    screen = screenById(edit?.screen ?? 'ntd402')
    $('branch').textContent = edit ? edit.branch + (edit.branch === 'main' ? ' · working copy' : '') : 'main · HEAD'
    canvas.setScreens(detail.id, '', screens.map(s => ({ ...s })), {}, mobile.matches ? screen.file : undefined)
    fit()
    // The canvas loads the iframe asynchronously. Its pending selection uses
    // exactly the same selector as a search result in the desktop viewer.
    inspect(screen.file, null)
    canvas.selectElement(screen.file, screen.id === 'shr402' ? 'h1' : '[data-id="share-note"]')
  }

  const changes = worktreeReview(edit => {
    show(false)
    load(edit)
  })

  function show(changed: boolean) {
    pressed($('inspect'), !changed)
    pressed($('changes'), changed)
    inspector.hidden = changed
    review.hidden = !changed
    if (changed) changes.render()
    else fit()
    window.scrollTo(0, 0)
  }

  canvas.initCanvas(area, {
    srcdoc(file) { return srcdoc(screenByFile(file), false, opened) },
    onSelect: inspect,
    onSelectionRefresh: inspect,
    onCopyId(file) { void copy(screenByFile(file).id, 'Screen ID copied') },
    onZoom(z) { $('fit').textContent = Math.round(z * 100) + '%' }
  })
  on('inspect', () => show(false))
  on('changes', () => show(true))
  on('review-worktrees', () => show(true))
  on('play-example', () => {
    if (review.hidden) play(selected, opened)
    else {
      const edit = changes.current()
      play(screenById(edit.screen).file, edit)
    }
  })
  on('reset-copy', () => load())
  on('copy-screen', () => void copy(screen.id, 'Screen ID copied'))
  on('copy-element', () => { if (element?.id) void copy(element.id, 'Element ID copied') })
  on('copy-target', () => void copy(target, 'Destination ID copied'))
  on('copy-html', () => { if (element) void copy(element.html, 'HTML copied') })
  on('minus', () => canvas.zoomBy(.8))
  on('plus', () => canvas.zoomBy(1.25))
  on('fit', () => { focus.value = ''; canvas.fitAll(smooth()) })
  focus.onchange = () => {
    if (!focus.value) return canvas.fitAll(smooth())
    const s = screenById(focus.value)
    focusScreen(s)
    inspect(s.file, null)
  }
  pick.onchange = () => { if (pick.value) choose(screen, pick.value) }
  window.addEventListener('resize', fit)
  load()
  if (location.hash === '#changes') show(true)
}
