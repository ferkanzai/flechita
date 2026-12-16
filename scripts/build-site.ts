/** A static site from a strict list of reviewed files. No install or app server required. */
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { findScreen, loadProject, readScreen } from '../src/project'

const root = join(import.meta.dir, '..')
const text = (path: string) => readFileSync(join(root, path), 'utf8')
const project = JSON.parse(text('package.json')).repository.replace(/^github:/, 'https://github.com/')
const author = 'https://github.com/ferkanzai'
// Keep the viewer's Swipe behavior in the file://-compatible script.
const script = await Bun.build({ entrypoints: [join(root, 'site/page.js')], target: 'browser', format: 'iife' })
if (!script.success) throw new AggregateError(script.logs, 'Could not bundle site interactions')
const interactions = await script.outputs[0]!.text()

// A preview must be usable before the repository or a domain is public.
function httpsURL(value: string) {
  const url = new URL(value)
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
    throw new Error('Use an HTTPS address without credentials, query or fragment.')
  }
  return url
}

// The page in Flechita and the page that ships share the same selectable HTML.
// Only metadata, asset paths, interactive scripts and release-specific links are added here.
function landing(repo: string) {
  const project = loadProject(join(root, 'website.flechita'))
  function screen(id: string) {
    const found = findScreen(project, id)
    if (!found) throw new Error('Missing flechita.dev screen ' + id)
    return readScreen(project, found).body
  }
  const body = screen('2vv62w') +
    '<dialog class="response-dialog" aria-labelledby="response-title">' + screen('xmb1th') + '</dialog>'
  const page = new HTMLRewriter()
  for (const attr of ['src', 'href', 'poster']) {
    page.on(`[${attr}]`, {
      element(el) {
        const path = el.getAttribute(attr)!
        if (path.startsWith('../site/')) el.setAttribute(attr, path.slice('../site/'.length))
        else if (path === '../src/viewer/flechita.svg') el.setAttribute(attr, 'flechita.svg')
        else if (path === '../docs/worktrees.webp') el.setAttribute(attr, 'worktrees.webp')
        else if (path.startsWith('../docs/tour/')) el.setAttribute(attr, 'films/' + path.slice('../docs/tour/'.length))
      }
    })
  }
  // Flechita checks every image on the canvas. Only the published page can
  // defer the phone poster while the desktop player is visible.
  page.on('[data-id="site-player-native"] img', {
    element(el) {
      el.setAttribute('loading', 'lazy')
    }
  })
  if (repo) {
    page.on('[data-id="site-github"], [data-id="site-download"]', {
      element(el) {
        el.setAttribute('href', repo)
      }
    })
  }
  return page.transform(body)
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
  const html = text('site/index.html')
    .replace('{{share}}', () => share)
    .replace('{{landing}}', () => landing(repo))
    .replace('{{targets}}', () => targets)
  if (/{{[\w-]+}}/.test(html)) throw new Error('Unresolved landing page template variable')
  emit('index.html', html)
  emit('style.css', text('website.flechita/tokens.css') + text('src/viewer/swipe.css') +
    text('website.flechita/tokens/site.css').replaceAll('../../site/fonts/', 'fonts/'))
  emit('page.js', interactions)
  for (const file of ['flechita.mp3', 'social.png', '404.html',
    'fonts/newsreader.woff2', 'fonts/newsreader-italic.woff2', 'fonts/dm-sans.woff2',
    'fonts/newsreader-OFL.txt', 'fonts/dm-sans-OFL.txt']) copy('site/' + file, file)
  for (const name of ['ntd402', 'nts402', 'shr402', 'hid402', 'loc402', 'revised']) {
    copy('site/frames/' + name + '.webp', 'frames/' + name + '.webp')
  }
  copy('src/viewer/flechita.svg', 'flechita.svg')
  copy('docs/worktrees.webp', 'worktrees.webp')
  copy('LICENSE', 'LICENSE.txt')
  // The demo works from disk. Keep optional links to the homepage absolute.
  const demo = text('docs/index.html')
    .replaceAll('href="https://flechita.dev/"', () => 'href="' + (origin ? origin + '/' : repo || author) + '"')
    .replace('href="' + project + '"', () => 'href="' + (repo || (origin ? origin + '/#films' : author)) + '"')
    .replace('View on GitHub ↗', repo ? 'View on GitHub ↗' : origin ? 'Watch the videos ↗' : 'More by Fernando ↗')
  emit('demo/index.html', demo)
  copy('docs/tour/cover.webp', 'films/cover.webp')
  copy('docs/tour/portrait.webp', 'films/portrait.webp')
  for (const film of ['walkthrough', 'worktrees', 'portrait']) {
    for (const ext of ['mp4', 'vtt']) {
      const file = 'Flechita-' + film + '.' + ext
      copy('docs/tour/' + file, 'films/' + file)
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
    'Homepage, films and interactive canvas ready.')
}
