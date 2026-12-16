const $ = selector => document.querySelector(selector)

// Use the same one-second Spanish recording on every platform. The link still
// opens the MP3 directly if the browser cannot play it in place.
const voice = $('#audio')
const pronunciation = $('.pronounce')
pronunciation.addEventListener('click', event => {
  event.preventDefault()
  voice.currentTime = 0
  voice.play().catch(() => { location.href = pronunciation.href })
})
voice.addEventListener('playing', () => pronunciation.classList.add('playing'))
voice.addEventListener('pause', () => pronunciation.classList.remove('playing'))

// A small replay of the actual sample, with no live agent or server connection.
// Button positions and destinations come from scripts/capture-site.ts.
const frames = JSON.parse($('#example').textContent)
const stage = $('.stage')
const targets = $('#targets')
const picture = $('#frame')
const wire = $('#wire')
const start = 'ntd402'
const historyStack = ['nts402']
let active

function connect() {
  if (!active) return
  const area = stage.getBoundingClientRect()
  const button = active.getBoundingClientRect()
  const inspector = $('.inspector').getBoundingClientRect()
  const field = $('#element-id').getBoundingClientRect()
  const x = button.right - area.left + 4
  const y = button.top - area.top + button.height / 2
  const to = inspector.left - area.left
  const end = field.top - area.top + field.height / 2
  const bend = to - (to - x) * .46
  wire.querySelector('path').setAttribute('d', `M${x} ${y} C${bend + 20} ${y} ${bend - 20} ${end} ${to} ${end}`)
  wire.querySelector('circle').setAttribute('cx', x)
  wire.querySelector('circle').setAttribute('cy', y)
  $('#cursor').style.left = (active.offsetLeft + active.offsetWidth * .72) + 'px'
  $('#cursor').style.top = (active.offsetTop + active.offsetHeight * .64) + 'px'
}

function select(button, target) {
  active?.classList.remove('active')
  active = button
  active.classList.add('active')
  $('#element-label').textContent = target.id ? 'Button ID' : 'Button'
  $('#element-id').textContent = target.id || target.label
  $('#target-id').textContent = target.to === 'back' ? historyStack.at(-1) : target.to
  connect()
}

function show(id, focus = false) {
  const frame = frames[id]
  picture.src = 'frames/' + id + '.webp'
  picture.alt = frame.name
  $('#screen-id').textContent = id
  $('#hint').hidden = id !== start
  $('#restart-demo').hidden = id === start
  targets.replaceChildren()
  const primary = frame.targets.find(t => t.id) || frame.targets[0]
  for (const target of frame.targets) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'hotspot'
    button.setAttribute('aria-label', target.label)
    if (target.id) button.dataset.id = target.id
    if (target.width === 354) button.dataset.wide = ''
    Object.assign(button.style, {
      left: target.x / 402 * 100 + '%', top: target.y / 874 * 100 + '%',
      width: target.width / 402 * 100 + '%', height: target.height / 874 * 100 + '%'
    })
    button.addEventListener('pointerenter', () => select(button, target))
    button.addEventListener('focus', () => select(button, target))
    button.addEventListener('click', event => {
      if (target.to === 'back') show(historyStack.pop(), event.detail === 0)
      else {
        historyStack.push(id)
        show(target.to, event.detail === 0)
      }
    })
    targets.append(button)
    if (target === primary) select(button, target)
  }
  if (focus) active.focus({ preventScroll: true })
}
$('#restart-demo').addEventListener('click', event => {
  historyStack.splice(0, historyStack.length, 'nts402')
  show(start, event.detail === 0)
})
$('#hint').addEventListener('click', () => targets.querySelector('[data-id="share-note"]').click())
show(start)
new ResizeObserver(connect).observe(stage)
document.fonts.ready.then(connect)

const explanations = {
  changes: 'Two linked worktrees and one local edit. Try the three comparison views.',
  side: 'Compare the original “Share sighting” with “Preview sharing options” on the share-copy branch.',
  swipe: 'Drag the divider or use the arrow keys. The label gets longer. The button stays put.',
  highlight: 'Orange marks the only visible change. The button still opens the same screen.'
}
const modeButtons = document.querySelectorAll('.switch button')
const range = $('.slider input')
for (const button of modeButtons) {
  button.addEventListener('click', () => {
    const mode = button.dataset.view
    $('.comparison').dataset.view = mode
    $('#difference').textContent = explanations[mode]
    for (const other of modeButtons) other.setAttribute('aria-pressed', String(other === button))
  })
}
range.addEventListener('input', () => $('.diff').style.setProperty('--split', range.value + '%'))
