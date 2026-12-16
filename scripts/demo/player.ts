// Use the viewer's Play overlay directly. The workspace stays mounted beneath it
// so Done and Escape restore the same selection, zoom, branch and slider position.
import { openPlay, playing, playTarget } from '../../src/viewer/play'
import { detail, screenByFile, srcdoc } from './sample'
import { startWorkspace } from './workspace'

const lab = document.getElementById('lab')!
const launch = document.getElementById('play-example')!

startWorkspace((file, edit) => {
  const target = playTarget(detail, 'app', file)
  if (!target || playing()) return
  const previous = document.activeElement
  lab.inert = true
  openPlay({
    doc: detail.id, detail, theme: {}, ...target,
    srcdoc: file => srcdoc(screenByFile(file), true, edit),
    onClose() {
      lab.inert = false
      const focus = previous instanceof HTMLElement && lab.contains(previous) ? previous : launch
      focus.focus({ preventScroll: true })
    }
  })
})

window.addEventListener('keydown', event => {
  if (playing() || event.metaKey || event.ctrlKey || event.altKey || event.repeat) return
  if ((event.target as HTMLElement).matches('input, select, textarea, [contenteditable]')) return
  if (event.key.toLowerCase() === 'p') launch.click()
})
