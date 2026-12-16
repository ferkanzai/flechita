/** A static site from a strict list of reviewed files. No install or app server required. */
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'

const root = join(import.meta.dir, '..')
const text = (path: string) => readFileSync(join(root, path), 'utf8')
const project = JSON.parse(text('package.json')).repository.replace(/^github:/, 'https://github.com/')
const author = 'https://github.com/ferkanzai'

// A preview must be usable before the repository or a domain is public.
function httpsURL(value: string) {
  const url = new URL(value)
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
    throw new Error('Use an HTTPS address without credentials, query or fragment.')
  }
  return url
}

export function buildSite(out: string, options: { repository?: string; origin?: string } = {}) {
  const repo = options.repository ? httpsURL(options.repository).href.replace(/\/$/, '') : ''
  if (repo && !/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+$/.test(repo)) {
    throw new Error('FLECHITA_PUBLIC_REPO must be a public https://github.com/owner/repo URL.')
  }
  const url = options.origin ? httpsURL(options.origin) : undefined
  if (url && url.pathname !== '/') throw new Error('FLECHITA_SITE_URL must be an origin.')
  const origin = url?.origin
  const base = resolve(out)
  const files: string[] = []
  function emit(file: string, data: string | Buffer) {
    const dest = join(base, file)
    mkdirSync(dirname(dest), { recursive: true })
    writeFileSync(dest, data)
    files.push(file)
  }
  const copy = (source: string, path: string) => emit(path, readFileSync(join(root, source)))
  const targets = text('site/frames/targets.json').trim().replaceAll('<', '\\u003c')
  const share = origin ? `<link rel="canonical" href="${origin}/">
    <meta property="og:url" content="${origin}/">
    <meta property="og:image" content="${origin}/social.png">
    <meta name="twitter:image" content="${origin}/social.png">` : ''
  const source = repo
    ? `<a class="source" href="${repo}">GitHub <svg aria-hidden="true"><use href="#external"/></svg></a>`
    : '<a class="source" href="demo/index.html" download="Flechita-demo.html">Offline demo <svg aria-hidden="true"><use href="#download"/></svg></a>'
  const get = repo
    ? `<p>Build the Mac or Windows client, or run the viewer from source with Bun.</p>
         <a class="primary" href="${repo}#get-flechita">Get Flechita <svg aria-hidden="true"><use href="#external"/></svg></a>
         <a class="text-link" href="${repo}/blob/HEAD/docs/prompts.md">Try a prompt</a>`
    : `<p>Open the demo in a browser. Try both paths, then change the label and play again.</p>
         <a class="primary" href="demo/index.html" download="Flechita-demo.html">Download demo <svg aria-hidden="true"><use href="#download"/></svg></a>`
  const html = text('site/index.html')
    .replace('{{share}}', () => share)
    .replace('{{source}}', () => source)
    .replace('{{get-title}}', repo ? 'Build it locally.' : 'Take it offline.')
    .replace('{{get}}', () => get)
    .replace('{{targets}}', () => targets)
  if (/{{[\w-]+}}/.test(html)) throw new Error('Unresolved landing page template variable')
  emit('index.html', html)
  for (const file of ['style.css', 'page.js', 'flechita.mp3', 'social.png', '404.html',
    'fonts/newsreader.woff2', 'fonts/newsreader-italic.woff2', 'fonts/dm-sans.woff2',
    'fonts/newsreader-OFL.txt', 'fonts/dm-sans-OFL.txt']) copy('site/' + file, file)
  for (const name of ['ntd402', 'nts402', 'shr402', 'hid402', 'loc402', 'revised']) {
    copy('site/frames/' + name + '.webp', 'frames/' + name + '.webp')
  }
  copy('src/viewer/flechita.svg', 'flechita.svg')
  copy('docs/worktrees.webp', 'worktrees.webp')
  copy('LICENSE', 'LICENSE.txt')
  // The downloaded demo must also work from disk. Use absolute links only for
  // optional navigation to the landing page and the full product tour.
  const demo = text('docs/index.html')
    .replace('href="' + project + '"', () => 'href="' + (origin ? origin + '/' : repo || author) + '"')
    .replace('href="' + project + '"', () => 'href="' + (repo || (origin ? origin + '/tour/' : author)) + '"')
    .replace('View on GitHub ↗', repo ? 'View on GitHub ↗' : origin ? 'Watch the tour ↗' : 'More by Fernando ↗')
  emit('demo/index.html', demo)
  const tour = text('docs/tour/index.html')
    .replaceAll('href="../index.html"', 'href="../demo/index.html"')
    .replace('href="' + project + '"', () => 'href="' + (repo || '../index.html') + '"')
    .replace('Flechita on GitHub ↗', repo ? 'Flechita on GitHub ↗' : 'Back to Flechita ↗')
  emit('tour/index.html', tour)
  copy('docs/tour/cover.webp', 'tour/cover.webp')
  for (const film of ['walkthrough', 'worktrees', 'portrait']) {
    for (const ext of ['mp4', 'vtt']) {
      const file = 'tour/Flechita-' + film + '.' + ext
      copy('docs/' + file, file)
    }
  }
  // Give the media Worker lengths for range requests without buffering the films.
  const sizes = files.filter(path => /\.mp[34]$/.test(path)).map(path =>
    '/' + path + '\n  X-Asset-Size: ' + statSync(join(base, path)).size + '\n')
  emit('_headers', text('site/_headers') + '\n' + sizes.join('\n'))
  return files
}

if (import.meta.main) {
  const output = join(root, 'build/site')
  rmSync(output, { recursive: true, force: true })
  const paths = buildSite(output, {
    repository: process.env.FLECHITA_PUBLIC_REPO, origin: process.env.FLECHITA_SITE_URL ?? 'https://flechita.dev'
  })
  console.log('Built', relative(root, output), 'with', paths.length, 'files.',
    process.env.FLECHITA_PUBLIC_REPO ? 'Public repository links enabled.' : 'Preview without repository links.')
}
