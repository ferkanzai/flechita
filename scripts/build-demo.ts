/** Build the bundled Field notes example as one portable HTML file. No server or network at playback. */
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { listFlows, listScreens, loadProject } from '../src/project'
import { renderScreenHtml, RUNTIME_JS, TAILWIND_JS } from '../src/render'
import { SAMPLE } from '../src/sample'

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
    .replace('<html ', '<html data-easel-play ')
    .replace(/<base [^>]+>\s*<link [^>]+fonts\.css">/, '')
    .replace(/src="\/_easel\/(tailwind|runtime)\.js\?v=[^"]+"/g, 'src="$1.js"')
}

const model = {
  detail: {
    id: 'field-notes',
    flows: listFlows(project),
    screens: screens.map((s) => ({ ...s, mtime: 0, measured: null }))
  },
  html,
  files: {
    'runtime.js': await data(RUNTIME_JS, 'text/javascript'),
    'tailwind.js': await data(TAILWIND_JS, 'text/javascript'),
    'assets/kingfisher.webp': await data(join(SAMPLE, 'assets/kingfisher.webp'), 'image/webp'),
    'assets/pond.svg': await data(join(SAMPLE, 'assets/pond.svg'), 'image/svg+xml')
  }
}
const player = await Bun.build({
  entrypoints: [join(import.meta.dir, 'demo/player.ts')],
  target: 'browser', format: 'iife', minify: true
})
if (!player.success) throw new AggregateError(player.logs, 'Could not bundle Play mode')
const notices = await Promise.all(['LICENSE', 'node_modules/@tailwindcss/browser/LICENSE', 'node_modules/lucide-static/LICENSE'].map(text))
const icon = (await text('src/viewer/index.html')).match(/<link rel="icon" href="([^"]+)"/)![1]!
const styles = await text('src/viewer/play.css') + '\n' + await text('scripts/demo/style.css')
const playerCode = (await player.outputs[0]!.text()).replaceAll('</script', '<\\/script')
const source = (await text('scripts/demo/index.html'))
  .replaceAll('{{icon}}', icon)
  .replace('{{styles}}', () => styles)
  .replace('{{model}}', () => JSON.stringify(model).replaceAll('<', '\\u003c'))
  .replace('{{player}}', () => playerCode)
  + '\n<!-- Easel, Tailwind CSS and Lucide licenses\n' + notices.join('\n') + '-->\n'
const dest = join(root, 'build/release/Easel-demo.html')
await Bun.write(dest, source)
await Bun.write(dest + '.sha256', createHash('sha256').update(source).digest('hex') + '  Easel-demo.html\n')
console.log(`Built ${dest} (${Math.round(Buffer.byteLength(source) / 1024)} KiB)`)
