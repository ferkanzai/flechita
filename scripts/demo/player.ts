// The same Play mode as the desktop and phone viewers, with a guide beside it.
import type { DocDetail } from '../../src/viewer/api'
import { openPlay } from '../../src/viewer/play'

const { detail, html, files } = JSON.parse(document.getElementById('sample')!.textContent!) as {
  detail: Pick<DocDetail, 'id' | 'screens' | 'flows'>
  html: Record<string, string>
  files: Record<string, string>
}
const notes: Record<string, [number, string, string]> = {
  web1440: [1, 'Start on the web.', 'Click “Read the journal” to follow a reader from the website into the phone app.'],
  nts402: [1, 'Open the journal entry.', 'Click the kingfisher to see the sighting. You’re trying a real HTML prototype in Easel.'],
  ntd402: [2, 'Share the sighting.', 'Click “Share sighting” at the bottom of the entry. What should the link reveal?'],
  shr402: [3, 'One choice, two paths.', 'Hide the location or include it. Try both to check what a reader would see.'],
  hid402: [4, 'The map stays private.', 'Only the illustration and notes appear in the preview. Click “Change choice” and try including the location.'],
  loc402: [4, 'The map is visible.', 'Readers can see North Pond. Click “Change choice” to see how the private preview differs.']
}
const step = document.getElementById('step')!
const title = document.querySelector('h1')!
const guide = document.getElementById('guide')!
const again = document.getElementById('again')!
const start = [step.textContent, title.textContent, guide.textContent] as const

function play() {
  again.hidden = true
  document.body.classList.add('running')
  openPlay({
    doc: detail.id, detail, theme: {},
    srcdoc(file) {
      const current = detail.screens.find((screen) => screen.file === file)!
      const [n, heading, hint] = notes[current.id]!
      step.textContent = `Field notes  /  0${n} of 04`
      title.textContent = heading
      guide.textContent = hint
      document.querySelectorAll('#steps i').forEach((el, i) => el.classList.toggle('filled', i < n))
      return html[file]!.replace(/src="([^"]+)"/g, (_, key) => {
        if (!files[key]) throw new Error(`Missing demo asset: ${key}`)
        return `src="${files[key]}"`
      })
    },
    onClose() {
      document.body.classList.remove('running')
      step.textContent = start[0]
      title.textContent = start[1]
      guide.textContent = start[2]
      again.hidden = false
      again.focus()
    }
  })
}
again.addEventListener('click', play)
play()
