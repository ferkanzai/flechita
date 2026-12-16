import { expect, test } from 'bun:test'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

process.env.FLECHITA_HOME = mkdtempSync(join(tmpdir(), 'flechita-home-'))
process.env.FLECHITA_WARM = '0'

const { CACHE_DIR, cacheStatus, clearCache, pruneScreenThumbs, recordDocument, shortStamp, staleThumbs, thumbPrefix } = await import('../src/cache')
const { findScreen, initProject, invalidateScreens, readScreen, registerProject, tokensStamp, writeScreen } = await import('../src/project')
const { restoreVersion, snapshot } = await import('../src/history')

function doc(name: string) {
  const project = registerProject(initProject(mkdtempSync(join(tmpdir(), 'flechita-cache-')), name).dir)
  recordDocument(project)
  return project
}

function put(path: string, content = 'x'.repeat(5000)) {
  mkdirSync(join(path, '..'), { recursive: true })
  writeFileSync(path, content)
}

/** Every file under a folder with a hash of its bytes, to compare byte for byte. */
function fingerprint(dir: string): Record<string, string> {
  const out: Record<string, string> = {}
  const walk = (d: string, rel: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.isDirectory()) walk(join(d, e.name), `${rel}${e.name}/`)
      else out[`${rel}${e.name}`] = createHash('sha1').update(readFileSync(join(d, e.name))).digest('hex')
    }
  }
  walk(dir, '')
  return out
}

test('one segment for the token files, however many token sets there are', () => {
  const stamp = 'mxi1o072.mxi1o072.mxi1o072.mxi1o072.mxi1o072.mxi1o072.mxi1o072.mxi1o072.mxi1o072'
  expect(shortStamp(stamp)).toMatch(/^[0-9a-f]{8}$/)
  expect(thumbPrefix('page/a.html', 1796922278023.4, shortStamp(stamp))).toBe(`page%2Fa.html.1796922278023.${shortStamp(stamp)}.`)
})

test('writing a new thumbnail for a screen removes its older ones, and nothing else', () => {
  const project = doc('Prune')
  const dir = join(CACHE_DIR, project.id, 'thumbs')
  const stamp = shortStamp('a.b')
  const old1 = `${thumbPrefix('p/a.html', 1000, stamp)}.s.jpg`
  const old2 = `p%2Fa.html.1500.mxht4nkj.mxht4nkj.mxht4nkk..l.jpg` // the old key format
  const oldTokens = `${thumbPrefix('p/a.html', 2000, shortStamp('x.y'))}.s.jpg`
  const keep = thumbPrefix('p/a.html', 2000, stamp)
  const current = [`${keep}.s.jpg`, `${keep}.l.jpg`, `${keep}mode_dark.s.jpg`, `${keep}.x.jpg`]
  const others = [`${thumbPrefix('p/b.html', 1000, stamp)}.s.jpg`, `${thumbPrefix('p/a.html.5.html', 1000, stamp)}.s.jpg`, 'v-0123456789abcdef.s.jpg']
  for (const n of [old1, old2, oldTokens, ...current, ...others]) put(join(dir, n))
  expect(staleThumbs([old1, old2, oldTokens, ...current, ...others], 'p/a.html', keep).sort()).toEqual([old1, old2, oldTokens].sort())
  expect(pruneScreenThumbs(project, 'p/a.html', keep)).toBe(3)
  expect(readdirSync(dir).sort()).toEqual([...current, ...others].sort())
})

test('clearing thumbnails leaves history byte for byte, and restore still works', async () => {
  const project = doc('History')
  writeScreen(project, 'home.html', { id: 'aaa111', name: 'Home', x: 0, y: 0, width: 400, height: 300 }, '<div>first</div>\n')
  invalidateScreens(project)
  const before = readFileSync(join(project.dir, 'screens', 'home.html'), 'utf8')
  snapshot(project, 'home.html', before, 1_700_000_000_000)
  writeScreen(project, 'home.html', { id: 'aaa111', name: 'Home', x: 0, y: 0, width: 400, height: 300 }, '<div>second</div>\n')
  invalidateScreens(project)
  const cache = join(CACHE_DIR, project.id)
  put(join(cache, 'thumbs', `${thumbPrefix('home.html', 1, 'abcd1234')}.s.jpg`))
  put(join(cache, 'sizes.json'), '{}')
  const history = fingerprint(join(cache, 'history'))
  expect(Object.keys(history).length).toBe(1)

  const result = await clearCache({ scope: 'thumbnails' })
  expect(result.failed).toBe(0)
  expect(result.files).toBeGreaterThanOrEqual(2)
  expect(existsSync(join(cache, 'sizes.json'))).toBe(false)
  expect(existsSync(join(cache, 'thumbs')) ? readdirSync(join(cache, 'thumbs')).length : 0).toBe(0)
  expect(fingerprint(join(cache, 'history'))).toEqual(history)

  const all = await clearCache({ scope: 'unused-days', days: 0 })
  expect(all.failed).toBe(0)
  expect(fingerprint(join(cache, 'history'))).toEqual(history)

  restoreVersion(project, findScreen(project, 'home.html')!, 'local:1700000000000')
  invalidateScreens(project)
  expect(readScreen(project, findScreen(project, 'home.html')!).body).toContain('first')
})

test('missing-document cleanup removes only folders whose document is gone', async () => {
  const kept = doc('Kept')
  const gone = doc('Gone')
  const unknown = join(CACHE_DIR, 'abcdef0123')
  for (const id of [kept.id, gone.id]) {
    put(join(CACHE_DIR, id, 'thumbs', 'x.html.1.a..s.jpg'))
    put(join(CACHE_DIR, id, 'history', 'x.html', '1.html'))
  }
  put(join(unknown, 'thumbs', 'x.html.1.a..s.jpg'))
  put(join(CACHE_DIR, 'fonts', 'a.css'))
  rmSync(gone.dir, { recursive: true })

  const status = await cacheStatus()
  expect(status.documents.find((d) => d.id === gone.id)!.exists).toBe(false)
  expect(status.documents.find((d) => d.id === kept.id)!.exists).toBe(true)
  expect(status.documents.find((d) => d.id === 'abcdef0123')!.exists).toBe(null)

  const plan = await clearCache({ scope: 'missing-documents' }, undefined, true)
  expect(plan.documents).toBe(1)
  expect(existsSync(join(CACHE_DIR, gone.id))).toBe(true)

  const result = await clearCache({ scope: 'missing-documents' })
  expect(result.documents).toBe(1)
  expect(result.bytes).toBe(plan.bytes)
  expect(existsSync(join(CACHE_DIR, gone.id))).toBe(false)
  expect(existsSync(join(CACHE_DIR, kept.id, 'history', 'x.html', '1.html'))).toBe(true)
  expect(existsSync(join(unknown, 'thumbs', 'x.html.1.a..s.jpg'))).toBe(true)
  expect(existsSync(join(CACHE_DIR, 'fonts', 'a.css'))).toBe(true)
})

test('a symlink in the cache that points out of it is not followed', async () => {
  const project = doc('Links')
  const outside = mkdtempSync(join(tmpdir(), 'flechita-outside-'))
  put(join(outside, 'precious.txt'), 'keep me')
  put(join(outside, 'dir', 'also.txt'), 'keep me too')
  const thumbs = join(CACHE_DIR, project.id, 'thumbs')
  put(join(thumbs, 'a.html.1.a..s.jpg'))
  symlinkSync(join(outside, 'precious.txt'), join(thumbs, 'b.html.1.a..s.jpg'))
  symlinkSync(join(outside, 'dir'), join(thumbs, 'linked-dir'), 'dir')

  const result = await clearCache({ scope: 'thumbnails', id: project.id })
  expect(result.refused).toBe(2)
  expect(result.firstError).toContain('symlink')
  expect(readFileSync(join(outside, 'precious.txt'), 'utf8')).toBe('keep me')
  expect(readFileSync(join(outside, 'dir', 'also.txt'), 'utf8')).toBe('keep me too')
  expect(existsSync(join(thumbs, 'a.html.1.a..s.jpg'))).toBe(false)

  // A whole document folder that is a link out of the cache is left alone too.
  const gone = doc('Linked folder')
  const target = mkdtempSync(join(tmpdir(), 'flechita-outside-'))
  put(join(target, 'thumbs', 'keep.jpg'))
  rmSync(join(CACHE_DIR, gone.id), { recursive: true })
  symlinkSync(target, join(CACHE_DIR, gone.id), 'dir')
  rmSync(gone.dir, { recursive: true })
  const missing = await clearCache({ scope: 'missing-documents' })
  expect(missing.refused).toBe(1)
  expect(existsSync(join(target, 'thumbs', 'keep.jpg'))).toBe(true)
})

test('what is in use is kept and counted', async () => {
  const project = doc('In use')
  const thumbs = join(CACHE_DIR, project.id, 'thumbs')
  put(join(thumbs, 'a.html.1.a..s.jpg'))
  put(join(thumbs, 'b.html.1.a..s.jpg'))
  const busy = join(thumbs, 'a.html.1.a..s.jpg')
  const result = await clearCache({ scope: 'thumbnails', id: project.id }, { open: new Set([project.id]), inUse: (p) => p === busy })
  expect(result.skipped).toBe(1)
  expect(result.files).toBe(1)
  expect(existsSync(busy)).toBe(true)
})

test('after clearing, the next thumbnail request makes it again; an edit replaces the old one', async () => {
  const { startServer } = await import('../src/server')
  const server = startServer(0)
  try {
    const project = doc('Server')
    writeScreen(project, 'home.html', { id: 'bbb222', name: 'Home', x: 0, y: 0, width: 320, height: 200 }, '<div style="background:#3b82f6;height:200px">hi</div>\n')
    invalidateScreens(project)
    const url = `http://127.0.0.1:${server.port}/p/${project.id}/thumb?file=home.html&size=s`
    const thumbs = join(CACHE_DIR, project.id, 'thumbs')
    const jpgs = () => (existsSync(thumbs) ? readdirSync(thumbs).filter((n) => n.endsWith('.jpg')) : [])

    expect((await fetch(url)).status).toBe(200)
    expect(jpgs().length).toBe(2) // s and l from one render
    expect(jpgs()[0]).toContain(`.${shortStamp(tokensStamp(project))}.`)

    const cleared = (await (await fetch(`http://127.0.0.1:${server.port}/api/cache/clear`, { method: 'POST', body: JSON.stringify({ scope: 'thumbnails', id: project.id }) })).json()) as { files: number; failed: number }
    expect(cleared.failed).toBe(0)
    expect(cleared.files).toBeGreaterThanOrEqual(2)
    expect(jpgs().length).toBe(0)

    const again = await fetch(url)
    expect(again.status).toBe(200)
    expect((await again.arrayBuffer()).byteLength).toBeGreaterThan(100)
    expect(jpgs().length).toBe(2)

    // An edit: the new thumbnails replace the old ones instead of piling up.
    await Bun.sleep(20)
    writeScreen(project, 'home.html', { id: 'bbb222', name: 'Home', x: 0, y: 0, width: 320, height: 200 }, '<div style="background:#f97316;height:200px">edited</div>\n')
    invalidateScreens(project)
    const oldNames = jpgs()
    expect((await fetch(url)).status).toBe(200)
    expect(jpgs().length).toBe(2)
    expect(jpgs().some((n) => oldNames.includes(n))).toBe(false)
  } finally {
    server.stop(true)
  }
}, 60_000)
