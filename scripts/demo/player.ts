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
  nts402: [1, 'Open the journal entry.', 'Click the kingfisher to see the sighting. You’re trying a real HTML prototype in Flechita.'],
  ntd402: [2, 'Share the sighting.', 'Click “Share sighting” at the bottom of the entry. What should the link reveal?'],
  shr402: [3, 'One choice, two paths.', 'Hide the location or include it. Try both to check what a reader would see.'],
  hid402: [4, 'The map stays private.', 'Choose “Change choice” to include the map, or “Done” to try a clearer label for the share button.'],
  loc402: [4, 'The map is visible.', 'Readers can see North Pond. Choose “Change choice” to hide it, or “Done” to try a clearer button label.']
}
const entry = detail.screens.find((s) => s.id === 'ntd402')!
const revisedNote: [number, string, string] = [
  2, 'New label, same link.', 'Choose “Preview sharing options”. You still get to decide whether to include a map.'
]
const step = document.getElementById('step')!
const title = document.querySelector('h1')!
const guide = document.getElementById('guide')!
const review = document.getElementById('review')!
const start = [step.textContent, title.textContent, guide.textContent] as const

function play(revised = false) {
  review.hidden = true
  document.body.classList.add('running')
  openPlay({
    doc: detail.id, detail, theme: {},
    file: revised ? entry.file : undefined,
    srcdoc(file) {
      const current = detail.screens.find((screen) => screen.file === file)!
      const showEdit = revised && file === entry.file
      const [n, heading, hint] = showEdit ? revisedNote : notes[current.id]!
      step.textContent = `Field notes  /  0${n} of 04`
      title.textContent = heading
      guide.textContent = hint
      document.querySelectorAll('#steps i').forEach((el, i) => el.classList.toggle('filled', i < n))
      // Preview the same one-line edit as the tour. Keep the original available for replay.
      const source = showEdit
        ? html[file]!.replace('>Share sighting</button>', '>Preview sharing options</button>')
        : html[file]!
      return source.replace(/src="([^"]+)"/g, (_, key) => {
        if (!files[key]) throw new Error(`Missing demo asset: ${key}`)
        return `src="${files[key]}"`
      })
    },
    onClose() {
      document.body.classList.remove('running')
      step.textContent = start[0]
      title.textContent = start[1]
      guide.textContent = start[2]
      review.hidden = false
      title.focus()
    }
  })
}
document.getElementById('again')!.addEventListener('click', () => play())
document.getElementById('revised')!.addEventListener('click', () => play(true))
play()
