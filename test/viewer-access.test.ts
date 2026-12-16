import { expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assetPath, viewerWrite } from '../src/viewer-access'

test('browser writes must come from the viewer, while native clients can omit browser headers', () => {
  const write = viewerWrite(() => new Response('ok'))
  const origin = 'http://127.0.0.1:4777'
  const response = (headers: Record<string, string>) => write(new Request(origin + '/api/sample', { method: 'POST', headers }))
  expect(response({})).toHaveProperty('status', 200)
  expect(response({ origin, 'sec-fetch-site': 'same-origin' })).toHaveProperty('status', 200)
  expect(response({ origin: 'null' })).toHaveProperty('status', 403)
  expect(response({ origin: 'http://localhost:9000' })).toHaveProperty('status', 403)
  expect(response({ 'sec-fetch-site': 'cross-site' })).toHaveProperty('status', 403)
})

test('asset lookup supports imported images, skips hidden files and stays inside the document parent', () => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'flechita-assets-')))
  try {
    const parent = join(home, 'design')
    const doc = join(parent, 'example.flechita')
    mkdirSync(doc, { recursive: true })
    writeFileSync(join(doc, 'tokens.css'), '')
    writeFileSync(join(parent, 'my image.png'), 'image')
    writeFileSync(join(parent, '.hidden'), '')
    writeFileSync(join(home, 'other.txt'), '')
    expect(assetPath(doc, 'example.flechita/tokens.css')).toBe(join(doc, 'tokens.css'))
    expect(assetPath(doc, 'my%20image.png')).toBe(join(parent, 'my image.png'))
    expect(assetPath(doc, 'example.flechita/')).toBeUndefined()
    expect(assetPath(doc, '.hidden')).toBeUndefined()
    expect(assetPath(doc, 'missing.png')).toBeUndefined()
    expect(assetPath(doc, '%')).toBeUndefined()
    expect(assetPath(doc, '../other.txt')).toBeUndefined()
    symlinkSync(home, join(parent, 'linked'), process.platform === 'win32' ? 'junction' : 'dir')
    expect(assetPath(doc, 'linked/other.txt')).toBeUndefined()
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})
