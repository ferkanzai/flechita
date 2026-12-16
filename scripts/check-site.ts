/** Exercise the assembled site on loopback. Never follow external links. */
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { buildSite } from './build-site'

const temp = mkdtempSync(join(tmpdir(), 'flechita-site-'))
const browser = await chromium.launch()
const files = buildSite(temp, { origin: 'https://flechita.dev' })
const csp = (await Bun.file(join(temp, '_headers')).text()).match(/Content-Security-Policy: (.+)/)![1]!
// Downloads need a same-origin HTTP response. Serve only this test's files on loopback.
const server = Bun.serve({
  hostname: '127.0.0.1', port: 0,
  fetch(req) {
    const url = new URL(req.url)
    if (url.pathname.endsWith('/index.html')) {
      return Response.redirect(new URL('./', url), 307)
    }
    const path = url.pathname.slice(1) + (url.pathname.endsWith('/') ? 'index.html' : '')
    if (!files.includes(path)) return new Response('Not found', { status: 404 })
    return new Response(Bun.file(join(temp, path)), {
      headers: path === 'index.html' ? { 'content-security-policy': csp } : {}
    })
  }
})
try {
  const errors: string[] = []
  const page = await browser.newPage({ reducedMotion: 'reduce', serviceWorkers: 'block' })
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
  page.setDefaultTimeout(10000)
  const base = `http://127.0.0.1:${server.port}/`
  await page.route('**/*', route => {
    const url = route.request().url()
    if (url.startsWith(base)) return route.continue()
    errors.push('Unexpected request to ' + new URL(url).origin)
    return route.abort()
  })
  await page.goto(base)
  await page.evaluate(() => document.fonts.ready)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  for (const width of [1440, 1024, 851, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 })
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width)
    const selection = await page.locator('.hotspot.active').boundingBox()
    const inspector = await page.locator('.inspector').boundingBox()
    assert(selection && inspector && selection.x + selection.width < inspector.x, 'Selection overlaps the example')
    assert.equal(await page.locator('#element-id').textContent(), 'share-note')
    assert.equal(await page.locator('#target-id').textContent(), 'shr402')
    await button('Share sighting').click()
    await button('Hide location').click()
    assert.equal(await page.locator('#screen-id').textContent(), 'hid402')
    await button('Change choice').click()
    await button('Include location').focus()
    assert.equal(await page.locator('#element-id').textContent(), 'show-location')
    await page.keyboard.press('Enter')
    assert.equal(await page.locator('#screen-id').textContent(), 'loc402')
    await button('Restart').click()
  }
  await button('Field notes').click()
  await button('Cheetah entry').click()
  await button('Try the Share sighting button').click()
  await button('Cancel').click()
  await button('Side by side').click()
  assert(await page.locator('.before').isVisible() && await page.locator('.after').isVisible())
  await button('Swipe').click()
  const slider = page.getByRole('slider')
  await slider.press('Home')
  assert.match(await page.locator('.before .crop').evaluate(el => getComputedStyle(el).clipPath), /100%/)
  await slider.press('End')
  assert.doesNotMatch(await page.locator('.before .crop').evaluate(el => getComputedStyle(el).clipPath), /100%/)
  await button('Highlight').click()
  assert(await page.locator('.before').isHidden())
  assert.match(await page.locator('#difference').textContent() ?? '', /Orange/)
  await button('Changes').click()
  assert(await page.locator('.canvas').isVisible())
  await page.locator('.pronounce').click()
  await page.waitForFunction(() => document.querySelector('audio')!.ended)
  const saved = page.waitForEvent('download')
  await page.locator('a[download]').first().click()
  const download = await saved
  assert.equal(download.suggestedFilename(), 'Flechita-demo.html')
  assert.equal(await Bun.file(await download.path()).size, Bun.file(join(temp, 'demo/index.html')).size)
  await page.getByRole('link', { name: /Watch Flechita/ }).click()
  await page.locator('#topics').waitFor()
  assert.equal(await page.locator('.chapter').count(), 7)
  await page.locator('a.action').click()
  const phone = page.frameLocator('.play-layer:only-child iframe')
  await phone.getByRole('button', { name: /Cheetah/ }).click()
  await phone.getByRole('button', { name: 'Share sighting' }).click()
  await phone.getByRole('button', { name: 'Include location' }).click()
  await phone.getByRole('heading', { name: 'Location included' }).waitFor()
  assert.deepEqual(errors, [])
  console.log(`Checked ${files.length} site files, 6 widths, the pronunciation, both choices, three comparison modes, download, tour and demo.`)
} finally {
  await browser.close()
  server.stop(true)
  rmSync(temp, { recursive: true, force: true, maxRetries: 3 })
}
