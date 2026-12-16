/** Build the bundled Field notes example as one portable HTML file. No server or network at playback. */
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { findScreen, listFlows, listScreens, loadProject, readScreen } from '../src/project'
import { renderScreenHtml, RUNTIME_JS, TAILWIND_JS } from '../src/render'
import { SAMPLE } from '../src/sample'
import { edits } from './demo/edits'

const root = join(import.meta.dir, '..')
const text = (path: string) => Bun.file(join(root, path)).text()
const data = async (path: string, type: string) =>
  `data:${type};base64,${Buffer.from(await Bun.file(path).arrayBuffer()).toString('base64')}`

const project = loadProject(SAMPLE)
const tokensCss = await Bun.file(join(SAMPLE, 'tokens.css')).text()
const screens = listScreens(project)
const html: Record<string, string> = {}
// Only the checked-in sample has this deliberately small set of dependencies.
for (const screen of screens) {
  html[screen.file] = renderScreenHtml(project, screen, { tokensCss })
    .replace('<html ', '<html data-flechita-play ')
    .replace(/<base [^>]+>\s*<link [^>]+fonts\.css">/, '')
    .replace(/src="\/_flechita\/(tailwind|runtime)\.js\?v=[^"]+"/g, 'src="$1.js"')
}

const frames: Record<string, string> = {}
for (const key of new Set(edits.flatMap(edit => [edit.screen, edit.frame]))) {
  frames[key] = await data(join(root, 'site/frames', key + '.webp'), 'image/webp')
}
const model = {
  detail: {
    id: 'field-notes',
    flows: listFlows(project),
    screens: screens.map((s) => ({ ...s, mtime: 0, measured: null }))
  },
  html, frames,
  files: {
    'runtime.js': await data(RUNTIME_JS, 'text/javascript'),
    'tailwind.js': await data(TAILWIND_JS, 'text/javascript'),
    'assets/cheetah.webp': await data(join(SAMPLE, 'assets/cheetah.webp'), 'image/webp'),
    'assets/ridge.svg': await data(join(SAMPLE, 'assets/ridge.svg'), 'image/svg+xml')
  }
}
const player = await Bun.build({
  entrypoints: [join(import.meta.dir, 'demo/player.ts')],
  target: 'browser', format: 'iife', minify: true
})
if (!player.success) throw new AggregateError(player.logs, 'Could not bundle the demo')
const notices = await Promise.all(['LICENSE', 'node_modules/@tailwindcss/browser/LICENSE', 'node_modules/lucide-static/LICENSE'].map(text))
const icon = await data(join(root, 'src/viewer/flechita.svg'), 'image/svg+xml')
const website = loadProject(join(root, 'website.flechita'))
const demo = findScreen(website, '56yowf')
if (!demo) throw new Error('Missing Flechita demo workspace')
// The design shows the initial state. The portable viewer renders the actual
// selectable HTML and loads comparisons from the embedded worktree snapshots.
const workspace = new HTMLRewriter()
  .on('.canvas-preview', { element(el) { el.remove() } })
  .on('.diff-images img', { element(el) { el.removeAttribute('src') } })
  .on('.lab-logo img', { element(el) { el.setAttribute('src', icon) } })
  .transform(readScreen(website, demo).body)
const styles = (await Promise.all([
  'website.flechita/tokens.css', 'src/viewer/canvas.css', 'src/viewer/play.css', 'src/viewer/swipe.css',
  'scripts/demo/style.css', 'website.flechita/tokens/demo.css'
].map(text))).join('\n')
const playerCode = (await player.outputs[0]!.text()).replaceAll('</script', '<\\/script')
const source = (await text('scripts/demo/index.html'))
  .replaceAll('{{icon}}', icon)
  .replace('{{workspace}}', () => workspace)
  .replace('{{styles}}', () => styles)
  .replace('{{model}}', () => JSON.stringify(model).replaceAll('<', '\\u003c'))
  .replace('{{player}}', () => playerCode)
  + '\n<!-- Flechita, Tailwind CSS and Lucide licenses\n' + notices.join('\n') + '-->\n'
const dest = join(root, 'build/release/Flechita-demo.html')
await Bun.write(dest, source)
await Bun.write(dest + '.sha256', createHash('sha256').update(source).digest('hex') + '  Flechita-demo.html\n')
console.log(`Built ${dest} (${Math.round(Buffer.byteLength(source) / 1024)} KiB)`)
