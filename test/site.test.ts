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
      expect(read(file)).not.toMatch(/github\.com\/ferkanzai\/|\/Users\/|\/private\/var\/|\.exe\b|\.zip\b/i)
    }
    expect(read('index.html')).toContain('href="' + origin + '/"')
    expect(read('index.html')).toContain('download="Flechita-demo.html"')
    expect(read('tour/index.html')).toContain('href="../demo/index.html"')
    expect(read('demo/index.html')).toContain('href="' + origin + '/tour/"')
    expect(read('demo/index.html')).toContain('Watch the tour ↗')
    for (const cut of ['walkthrough', 'worktrees', 'portrait']) {
      expect(read('tour/Flechita-' + cut + '.vtt')).toStartWith('WEBVTT')
    }
    const repository = 'https://github.com/example/flechita'
    buildSite(dir, { repository })
    for (const file of ['index.html', 'tour/index.html', 'demo/index.html']) {
      expect(read(file)).toContain('href="' + repository + '"')
    }
    expect(read('index.html')).toContain(repository + '/blob/HEAD/docs/prompts.md')
    expect(read('index.html')).not.toContain('rel="canonical"')
    for (const bad of ['http://example.org', 'https://name@example.org', origin + '/other', origin + '?x=y']) {
      expect(() => buildSite(dir, { origin: bad })).toThrow()
    }
    expect(() => buildSite(dir, { repository: 'https://example.org/fake/repo' })).toThrow()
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

test('the clickable transcript follows the current narration and caption times', () => {
  const tour = source('docs/tour/index.html')
  const lines = [...tour.matchAll(/class="line" href="Flechita-walkthrough\.mp4#t=([\d.]+)" data-seek="\1"\s*><time[^>]*>[^<]*<\/time><span>([^<]+)<\/span>/g)]
  const captions = source('docs/tour/Flechita-walkthrough.vtt').trim().split(/\r?\n\r?\n/).slice(1)
  let cue = 0
  for (const [, start, speech] of lines) {
    const time = captions[cue]!.split(' --> ')[0]!.split(':').reduce((n, value) => n * 60 + Number(value), 0)
    expect(time).toBeCloseTo(Number(start), 2)
    let words = ''
    while (cue < captions.length && words.length < speech!.length) {
      const text = captions[cue++]!.split(/\r?\n/).slice(1).join(' ')
      words = words ? words + ' ' + text : text
    }
    expect(words).toBe(speech!)
  }
  expect(cue).toBe(captions.length)
})

test('film and audio requests support probes, playback, seeking and an expired validator', async () => {
  const request = (range: string, validator = '"v1"', method = 'GET') => media.fetch(
    new Request('https://flechita.dev/tour/Flechita-portrait.mp4', { method, headers: { range, 'if-range': validator } }),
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
