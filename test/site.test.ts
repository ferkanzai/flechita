import { expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildSite } from '../scripts/build-site'
import frames from '../site/frames/targets.json'
import media from '../site/media'

const root = join(import.meta.dir, '..')
const source = (path: string) => readFileSync(join(root, path), 'utf8')
const origin = 'https://flechita.dev'

test('the public upload contains the demo and films without requiring repository access', () => {
  const dir = mkdtempSync(join(tmpdir(), 'flechita-site-'))
  const read = (file: string) => readFileSync(join(dir, file), 'utf8')
  try {
    const files = buildSite(dir, { origin })
    const config = JSON.parse(source('site/wrangler.jsonc'))
    expect(config.workers_dev).toBe(false)
    expect(config.preview_urls).toBe(false)
    expect(config.routes).toEqual([{ pattern: new URL(origin).host, custom_domain: true }])
    expect(config.assets.directory).toBe('../build/site')
    const mediaPaths = files.filter(p => /\.mp[34]$/.test(p))
    expect(config.assets.run_worker_first.sort()).toEqual(mediaPaths.map(p => '/' + p).sort())
    for (const path of mediaPaths) {
      expect(read('_headers')).toContain('/' + path + '\n  X-Asset-Size: ' + statSync(join(dir, path)).size)
    }
    for (const file of files) {
      expect(file).toMatch(/^(?:_headers|[\w/-]+\.(?:html|css|js|mp[34]|vtt|woff2|txt|svg|png|webp))$/)
      if (!/\.(?:html|css|js)$/.test(file)) continue
      expect(read(file)).not.toMatch(/\/Users\/|\/private\/var\/|\.exe\b|\.zip\b/i)
    }
    expect(read('index.html')).toContain('href="' + origin + '/"')
    expect(read('index.html')).not.toContain(' download=')
    expect(files.some(path => path.startsWith('tour/'))).toBe(false)
    const home = read('index.html')
    expect(home).toMatch(/<a [^>]*data-id="site-github"[^>]*href="https:\/\/github\.com\/ferkanzai\/flechita"[^>]*>GitHub /)
    expect(home).toContain('Works with any coding agent that supports MCP.')
    expect(home).toContain('data-id="site-pronunciation"')
    expect(home).toMatch(/little arrow[^<]+fleh-CHEE-tah[^<]+cheetah in the demo/)
    expect(read('demo/index.html')).toContain('data-id="demo-changes-tab"')
    expect(read('index.html')).not.toContain('private repository')
    expect(read('index.html')).not.toContain('#lock')
    expect(read('index.html')).not.toContain('../site/')
    expect(read('index.html')).not.toContain('../src/')
    expect(read('index.html')).not.toContain('../docs/')
    expect(home).toContain('href="demo/index.html#changes"')
    expect(home).toContain('href="#films"')
    expect(home).not.toContain('tour/')
    expect(home).not.toContain('transcript')
    expect(read('demo/index.html')).toContain('href="' + origin + '/#films"')
    expect(read('demo/index.html')).toContain('Watch the videos ↗')
    for (const cut of ['walkthrough', 'worktrees', 'portrait']) {
      expect(read('films/Flechita-' + cut + '.vtt')).toStartWith('WEBVTT')
    }
    const repository = 'https://github.com/example/flechita'
    buildSite(dir, { repository })
    for (const file of ['index.html', 'demo/index.html']) {
      expect(read(file)).toContain('href="' + repository + '"')
      expect(read(file)).not.toContain('rel="canonical"')
      expect(read(file)).not.toContain('property="og:url"')
      expect(read(file)).not.toContain('name="twitter:image"')
    }
    expect(read('index.html').split('href="' + repository + '"')).toHaveLength(3)
    expect(read('index.html')).toContain('data-id="site-author" href="https://fercarmona.dev/"')
    for (const bad of ['http://example.org', 'https://name@example.org', origin + '/other', origin + '?x=y']) {
      expect(() => buildSite(dir, { origin: bad })).toThrow()
    }
    expect(() => buildSite(dir, { repository: 'https://example.org/fake/repo' })).toThrow()
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
  }
})

test('home and demo have distinct static share cards and accurate image dimensions', () => {
  const dir = mkdtempSync(join(tmpdir(), 'flechita-share-'))
  const origin = 'https://example.org'
  try {
    buildSite(dir, { origin })
    const png = readFileSync(join(dir, 'social.png'))
    const descriptions = new Set<string>()
    for (const path of ['/', '/demo/']) {
      const html = readFileSync(join(dir, path, 'index.html'), 'utf8')
      const head = html.split('</head>', 1)[0]!
      const meta: Record<string, string> = {}
      new HTMLRewriter().on('meta', {
        element(el) {
          const key = el.getAttribute('property') ?? el.getAttribute('name')
          if (!key || !/^(og|twitter):/.test(key)) return
          expect(meta[key]).toBeUndefined()
          meta[key] = el.getAttribute('content')!
        }
      }).transform(head)
      expect(head).toContain(`<link rel="canonical" href="${origin}${path}">`)
      expect(meta['og:url']).toBe(origin + path)
      expect(meta['og:site_name']).toBe('Flechita')
      expect(meta['og:type']).toBe('website')
      expect(meta['og:title']).toContain(path === '/' ? 'Point at a button' : 'Interactive demo')
      expect(meta['og:description']).toBeTruthy()
      descriptions.add(meta['og:description']!)
      expect(meta['og:image']).toBe(origin + '/social.png')
      expect(meta['og:image:type']).toBe('image/png')
      // The PNG's IHDR chunk stores width and height in big-endian order.
      expect(meta['og:image:width']).toBe(String(png.readUInt32BE(16)))
      expect(meta['og:image:height']).toBe(String(png.readUInt32BE(20)))
      expect(meta['og:image:alt']).toBeTruthy()
      expect(meta['twitter:card']).toBe('summary_large_image')
      for (const key of ['title', 'description', 'image', 'image:alt']) {
        expect(meta['twitter:' + key]).toBe(meta['og:' + key])
      }
    }
    expect(descriptions.size).toBe(2)
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
  }
})

test('the landing page points at the sample’s real controls and destinations', () => {
  const sample = JSON.parse(source('docs/index.html').split('id="sample">')[1]!.split('</script>')[0]!)
  for (const [id, frame] of Object.entries(frames)) {
    const screen = sample.detail.screens.find((s: { id: string }) => s.id === id)
    expect(screen.name).toBe(frame.name)
    const html = source('examples/sample.flechita/screens/' + screen.file)
    const controls = [...html.matchAll(/<button\b[^>]*\bdata-goto="([^"]+)"[^>]*>/g)]
    expect(controls.map(([tag, to]) => ({ to, id: tag.match(/data-id="([^"]+)"/)?.[1] ?? null })))
      .toEqual(frame.targets.map(({ to, id }) => ({ to, id })))
    for (const target of frame.targets) {
      expect(target.to === 'back' || Object.hasOwn(frames, target.to)).toBe(true)
      expect(target.x + target.width).toBeLessThanOrEqual(screen.width)
      expect(target.y + target.height).toBeLessThanOrEqual(screen.height)
    }
  }
})

test('two playlist entries share three captioned films across desktop and phone', () => {
  const home = source('website.flechita/screens/site/website-home-1440.html')
  expect(home.match(/data-film="[^"]+"/g)).toEqual(['data-film="walkthrough"', 'data-film="worktrees"'])
  expect(home).toContain('data-id="site-player-native" href="../docs/tour/Flechita-portrait.mp4"')
  expect(home).toContain('src="../docs/tour/portrait.webp"')
  for (const [cut, duration] of [['walkthrough', 64], ['portrait', 27], ['worktrees', 32]] as const) {
    const captions = source('docs/tour/Flechita-' + cut + '.vtt').trim().split(/\r?\n\r?\n/).slice(1)
    expect(home).toContain(' href="../docs/tour/Flechita-' + cut + '.mp4"')
    let end = 0
    for (const caption of captions) {
      const [range, ...lines] = caption.split(/\r?\n/)
      const times = range!.split(' --> ').map(time => time.split(':').reduce((n, value) => n * 60 + Number(value), 0))
      expect(times[0]!).toBeGreaterThanOrEqual(end)
      expect(times[1]!).toBeGreaterThan(times[0]!)
      expect(lines.join(' ').trim().length).toBeGreaterThan(0)
      end = times[1]!
    }
    expect(end).toBeGreaterThan(duration - 2)
    expect(end).toBeLessThanOrEqual(duration)
  }
})

test('film and audio requests support probes, playback, seeking and an expired validator', async () => {
  const request = (range: string, validator = '"v1"', method = 'GET') => media.fetch(
    new Request('https://flechita.dev/films/Flechita-portrait.mp4', { method, headers: { range, 'if-range': validator } }),
    { ASSETS: { async fetch() {
      const body = new ReadableStream({
        start(stream) {
          for (const part of ['abc', 'defgh', 'ij']) stream.enqueue(new TextEncoder().encode(part))
          stream.close()
        }
      })
      return new Response(method === 'HEAD' ? null : body, {
        headers: { 'content-type': 'video/mp4', [method === 'HEAD' ? 'content-length' : 'x-asset-size']: '10', etag: '"v1"' }
      })
    } } }
  )
  for (const [range, requested, text] of [
    ['0-1', '0-1', 'ab'], ['0-', '0-9', 'abcdefghij'], ['2-7', '2-7', 'cdefgh'],
    ['6-', '6-9', 'ghij'], ['-3', '7-9', 'hij'], ['9-30', '9-9', 'j']
  ] as const) {
    const response = await request('bytes=' + range)
    expect(response.status).toBe(206)
    expect(response.headers.get('content-range')).toBe('bytes ' + requested + '/10')
    expect(response.headers.get('content-length')).toBe(String(text.length))
    expect(await response.text()).toBe(text)
  }
  for (const range of ['bytes=10-', 'bytes=-0']) {
    const response = await request(range)
    expect(response.status).toBe(416)
    expect(response.headers.get('content-range')).toBe('bytes */10')
  }
  for (const response of [await request('bytes=0-1', '"v0"'), await request('bytes=0-1,4-6'), await request('')]) {
    expect(response.status).toBe(200)
    expect(response.headers.get('accept-ranges')).toBe('bytes')
    expect(await response.text()).toBe('abcdefghij')
  }
  const head = await request('bytes=0-1', '"v1"', 'HEAD')
  expect(head.status).toBe(200)
  expect(head.headers.get('content-length')).toBe('10')
})
