import { bindSwipe } from '../src/viewer/swipe'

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

let feedback
for (const button of document.querySelectorAll('.copy-id')) {
  button.addEventListener('click', async () => {
    const status = $('#copy-status')
    clearTimeout(feedback)
    try {
      await navigator.clipboard.writeText(button.textContent)
      status.textContent = 'Copied ' + button.textContent
    } catch {
      const selection = window.getSelection()
      selection.selectAllChildren(button)
      status.textContent = 'Use Copy to save it'
    }
    feedback = setTimeout(() => { status.textContent = '' }, 2200)
  })
}

// A small replay of the actual sample, with no live agent or server connection.
// Button positions and destinations come from scripts/capture-site.ts.
const frames = JSON.parse($('#example').textContent)
const stage = $('.stage')
const targets = $('#targets')
const picture = $('#frame')
const wire = $('#wire')
wire.removeAttribute('viewBox')
const start = 'ntd402'
const historyStack = ['nts402']
let active
let selection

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
  selection = target
  active?.classList.remove('active')
  active = button
  active.classList.add('active')
  $('#element-label').textContent = target.id ? 'Button ID' : 'Button'
  $('#element-id').textContent = target.id || target.label
  $('#element-id').title = target.id ? 'Copy element ID' : 'Copy button label'
  $('#target-id').textContent = target.to === 'back' ? historyStack.at(-1) : target.to
  for (const field of document.querySelectorAll('.copy-id')) {
    field.setAttribute('aria-label', field.title + ' ' + field.textContent)
  }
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

// Show the selection captured by the same screen runtime as the desktop viewer.
// The response is local to this example. There is no agent connection on the site.
const sheet = $('.response-dialog')
const response = $('#response-text')
const copy = $('#copy-response')
$('.response-link').addEventListener('click', () => {
  const screen = $('#screen-id').textContent
  const { name, file } = frames[screen]
  const { id, selection: { path, selector, text, html } } = selection
  const code = document.createElement('code')
  code.textContent = html
  response.replaceChildren(
    `Screen: ${name} (id ${screen})\nFile: screens/${file}\n\n` +
    `Element: <button>${id ? ' id ' + id : ''}\nPath: ${path}\nSelector: ${selector}\nText: ${text}\n\nMarkup:\n`,
    code
  )
  $('.response-edit').hidden = id !== 'share-note'
  copy.textContent = 'Copy response'
  sheet.showModal()
  sheet.scrollTop = response.scrollTop = 0
})
copy.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(response.textContent)
    copy.textContent = 'Copied'
  } catch {
    window.getSelection().selectAllChildren(response)
    copy.textContent = 'Use Copy'
  }
})
$('.dismiss').addEventListener('click', () => sheet.close())
sheet.addEventListener('click', event => { if (event.target === sheet) sheet.close() })

// Phones open each MP4 directly. Desktop playback stays on the homepage.
const video = $('.cinema video')
const films = [...document.querySelectorAll('[data-film]')]
const intro = $('[data-film="walkthrough"]')
const introDuration = $('[data-watch="walkthrough"] span')
const portrait = matchMedia('(max-width: 560px) and (orientation: portrait)')
const phone = matchMedia('(any-pointer: coarse) and (max-width: 560px), (any-pointer: coarse) and (max-height: 560px) and (max-width: 1024px)')
const poster = $('.phone-film')
const posterImage = poster.querySelector('img')
const watchLinks = [...document.querySelectorAll('[data-watch]')]
const full = {
  href: intro.getAttribute('href'), poster: video.getAttribute('poster'),
  label: intro.querySelector('span').textContent, seconds: parseInt(introDuration.textContent, 10)
}
const short = {
  href: poster.getAttribute('href'), poster: posterImage.getAttribute('src'),
  label: intro.dataset.mobileLabel, seconds: Number(intro.dataset.mobileSeconds)
}

// Safari disables its controls after a rejected range probe. A plain GET lets
// the same player seek locally, even when partial responses are unavailable.
const help = $('.playback-help')
const retry = $('.playback-help button')
const direct = $('.playback-help a')
let source = video.getAttribute('src')
let download
let localVideo
function playbackStatus(message, failed = false) {
  help.hidden = !message
  video.inert = !!message
  retry.hidden = !failed
  help.querySelector('p').textContent = message
  direct.setAttribute('href', source)
}
function playVideo() {
  const requested = video.src
  video.play().catch(error => {
    // Pausing, changing films and a browser requiring a direct tap aren't network errors.
    if (video.src !== requested || error.name === 'AbortError' || error.name === 'NotAllowedError') return
    recoverVideo()
  })
}
async function recoverVideo() {
  if (video.hidden || download || !help.hidden) return
  const fail = () => playbackStatus('Couldn’t load the video.', true)
  if (localVideo || location.protocol === 'file:') return fail()
  const request = new AbortController()
  download = request
  const timeout = setTimeout(() => request.abort(), 20000)
  const position = video.currentTime
  playbackStatus('Loading video…')
  try {
    const response = await fetch(source, { mode: 'same-origin', cache: 'reload', signal: request.signal })
    if (download !== request) return
    if (response.status !== 200 || !response.headers.get('content-type')?.startsWith('video/')) return fail()
    const file = await response.blob()
    if (download !== request) return
    localVideo = URL.createObjectURL(file)
    video.src = localVideo
    if (position > 0) video.currentTime = position
    playbackStatus('')
    playVideo()
  } catch {
    if (download === request) fail()
  } finally {
    clearTimeout(timeout)
    if (download === request) download = null
  }
}
video.addEventListener('error', () => {
  if (video.error && video.error.code !== MediaError.MEDIA_ERR_ABORTED) recoverVideo()
})
retry.addEventListener('click', () => watch($('[data-film][aria-current]')))

function resetPlayer() {
  download?.abort()
  download = null
  if (localVideo) URL.revokeObjectURL(localVideo)
  localVideo = null
  for (const film of films) film.removeAttribute('aria-current')
  playbackStatus('')
}
function selectFilm(link) {
  if (source === link.getAttribute('href') && !video.error && help.hidden) return
  resetPlayer()
  link.setAttribute('aria-current', 'true')
  source = link.getAttribute('href')
  $('.cinema').classList.toggle('portrait', source === short.href)
  if (link === intro) video.poster = source === short.href ? short.poster : full.poster
  else video.removeAttribute('poster')
  video.setAttribute('aria-label', link.textContent.replace(link.querySelector('time').textContent, '').trim())
  video.querySelector('track').src = source.replace(/\.mp4$/, '.vtt')
  video.src = source
}

function filmFor(link) {
  return link.dataset.film ? link : films.find(item => item.dataset.film === link.dataset.watch)
}
function adaptIntro() {
  const current = intro.hasAttribute('aria-current')
  // Keep the position of an inline video on resize, even when paused.
  if (!phone.matches && current && (download || (!video.ended && (!video.paused || video.currentTime > 0)))) return
  const cut = portrait.matches ? short : full
  intro.setAttribute('href', cut.href)
  intro.querySelector('span').textContent = cut.label
  const time = intro.querySelector('time')
  time.dateTime = 'PT' + cut.seconds + 'S'
  time.textContent = Math.floor(cut.seconds / 60) + ':' + String(cut.seconds % 60).padStart(2, '0')
  introDuration.textContent = cut.seconds + 's'
  // Use real MP4 links for every phone entry point. Back returns to the
  // original page and the embedded player never tries to load the movie.
  for (const link of watchLinks) {
    link.setAttribute('href', phone.matches ? filmFor(link).getAttribute('href') : '#films')
  }
  poster.hidden = !phone.matches
  if (phone.matches) {
    if (!video.hidden) {
      resetPlayer()
      video.hidden = true
      source = ''
      video.removeAttribute('src')
      video.load()
    }
    $('.cinema').classList.toggle('portrait', cut === short)
    poster.setAttribute('href', cut.href)
    poster.setAttribute('aria-label', 'Play ' + cut.label + ', ' + cut.seconds + ' seconds')
    posterImage.setAttribute('src', cut.poster)
  } else if (video.hidden || current) {
    video.hidden = false
    selectFilm(intro)
  }
}
adaptIntro()
portrait.addEventListener('change', adaptIntro)
phone.addEventListener('change', adaptIntro)
video.addEventListener('ended', adaptIntro)

function watch(link) {
  if (download && link.hasAttribute('aria-current')) return
  selectFilm(link)
  if (link !== intro) adaptIntro()
  playVideo()
  video.focus({ preventScroll: true })
  const target = portrait.matches ? $('#films') : video
  target.scrollIntoView({ block: 'center' })
}
for (const link of [...watchLinks, ...films]) {
  link.addEventListener('click', event => {
    if (phone.matches || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    watch(filmFor(link))
  })
}

const explanations = {
  changes: 'Two linked worktrees and one local edit. Try the three comparison views.',
  side: 'Compare the original “Share sighting” with “Preview sharing options” on the share-copy branch.',
  swipe: 'Drag the slider or use the arrow keys. The label gets longer. The button stays put.',
  highlight: 'Orange marks the only visible change. The button still opens the same screen.'
}
const modeButtons = document.querySelectorAll('.switch button')
bindSwipe($('.cmp-range'))
for (const button of modeButtons) {
  button.addEventListener('click', () => {
    const mode = button.dataset.view
    $('.comparison').dataset.view = mode
    $('#difference').textContent = explanations[mode]
    for (const other of modeButtons) other.setAttribute('aria-pressed', String(other === button))
  })
}
