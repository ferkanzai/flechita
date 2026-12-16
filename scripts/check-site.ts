/** Exercise the assembled site on loopback. Never follow external links. */
import { checkSwipe } from './check-swipe'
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
  const source = page.locator('[data-id="site-github"]')
  assert.equal(await source.getAttribute('href'), 'https://github.com/ferkanzai/flechita')
  assert.equal((await source.innerText()).trim(), 'GitHub')
  assert.equal(await source.locator('use').getAttribute('href'), '#external')
  assert.equal(await page.locator('[data-id="site-agents"]').textContent(), 'Works with any coding agent that supports MCP.')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { async writeText(text: string) { document.body.dataset.copied = text } }
    })
  })
  await button('Copy element ID share-note').click()
  assert.equal(await page.locator('body').getAttribute('data-copied'), 'share-note')
  for (const width of [1440, 1024, 851, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 })
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width)
    // An empty inline block rests on the text baseline. Bounding-box centers
    // can coincide even when the small pronunciation sits several pixels high.
    const [wordmark, pronunciation] = await page.locator('.brand > a > span').evaluateAll(nodes =>
      nodes.map(node => {
        const probe = document.createElement('i')
        probe.style.display = 'inline-block'
        node.append(probe)
        const { y } = probe.getBoundingClientRect()
        const { x } = node.getBoundingClientRect()
        probe.remove()
        return { x, y }
      })
    )
    assert(wordmark && pronunciation)
    if (width > 430) assert(Math.abs(pronunciation.y - wordmark.y) < 1, 'Match the text baselines at ' + width)
    else assert(Math.abs(pronunciation.x - wordmark.x) < 1, 'Align the stacked text at ' + width)
    const selection = await page.locator('.hotspot.active').boundingBox()
    const inspector = await page.locator('.inspector').boundingBox()
    assert(selection && inspector && selection.x + selection.width < inspector.x, 'Selection overlaps the example')
    assert.equal(await page.locator('#element-id').textContent(), 'share-note')
    assert.equal(await page.locator('#target-id').textContent(), 'shr402')
    const trigger = button('What MCP returns')
    const hint = await page.locator('#hint').boundingBox()
    assert(hint && inspector.y + inspector.height < hint.y, 'Inspector overlaps the hint at ' + width)
    await trigger.click()
    const result = page.locator('#response-text')
    assert.match(await result.innerText(), /id ntd402[\s\S]*share-note[\s\S]*data-goto="shr402"/)
    assert(await page.locator('dialog').evaluate(el => el.scrollWidth <= el.clientWidth))
    await button('Copy response').click()
    assert.equal(await page.locator('body').getAttribute('data-copied'), await result.textContent())
    await page.keyboard.press('Escape')
    assert(await trigger.evaluate(el => el === document.activeElement))
    await button('Share sighting').click()
    // A pointer over the previous button may now be over either location choice.
    await page.mouse.move(1, 1)
    await button('Hide location').focus()
    await trigger.press('Enter')
    assert.match(await result.innerText(), /id shr402[\s\S]*hide-location[\s\S]*hid402/)
    assert(await page.locator('.response-edit').isHidden())
    await button('Close MCP response').click()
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
  await checkSwipe(page)
  await button('Highlight').click()
  assert(await page.locator('.before').isHidden())
  assert.match(await page.locator('#difference').textContent() ?? '', /Orange/)
  await button('Changes').click()
  assert(await page.locator('.canvas').isVisible())
  await page.locator('.pronounce').click()
  await page.waitForFunction(() => document.querySelector('audio')!.ended)
  const github = page.locator('[data-id="site-download"]')
  assert.equal(await github.getAttribute('href'), await source.getAttribute('href'))
  assert.equal((await github.innerText()).trim(), 'View on GitHub')
  assert.equal(await page.locator('[download]').count(), 0)
  const video = page.locator('#films video')
  assert.equal(await video.getAttribute('preload'), 'none')
  for (const [selector, name] of [
    ['[data-id="site-tour"]', 'walkthrough'], ['[data-id="site-review-film"]', 'worktrees'],
    ['[data-film="portrait"]', 'portrait'], ['[data-film="walkthrough"]', 'walkthrough']
  ] as const) {
    await page.locator(selector).click()
    assert.equal(page.url(), base)
    assert.equal(await video.getAttribute('src'), 'films/Flechita-' + name + '.mp4')
    assert.equal(await video.locator('track').getAttribute('src'), 'films/Flechita-' + name + '.vtt')
    assert.equal(await page.locator('[data-film][aria-current]').getAttribute('data-film'), name)
    await video.evaluate(el => (el as HTMLVideoElement).pause())
  }
  await page.mouse.move(1, 1)
  await button('Share sighting').focus()
  await button('What MCP returns').press('Enter')
  await page.getByRole('link', { name: 'Compare the edit' }).click()
  await page.locator('#compare-summary').filter({ hasText: '1 changed area' }).waitFor()
  assert.equal(await page.locator('[data-id="demo-branch-share"]').getAttribute('aria-pressed'), 'true')
  await page.goto(base)
  await page.locator('[data-id="site-demo"]').click()
  await page.locator('#copy-element').filter({ hasText: 'share-note' }).waitFor()
  await page.locator('#changes').click()
  await page.locator('#compare-summary').filter({ hasText: '1 changed area' }).waitFor()
  await page.locator('#inspect').click()
  await page.locator('#play-example').click()
  const phone = page.frameLocator('.play-layer:only-child iframe')
  await phone.getByRole('button', { name: 'Share sighting' }).click()
  await phone.getByRole('button', { name: 'Include location' }).click()
  await phone.getByRole('heading', { name: 'Location included' }).waitFor()
  await page.getByRole('button', { name: 'Done' }).click()
  assert(await page.locator('#copy-element').isVisible())
  assert.deepEqual(errors, [])
  console.log(`Checked ${files.length} site files, 6 widths, the pronunciation, both choices, MCP responses, three comparison modes, inline films, GitHub links and full-window Play.`)
} finally {
  await browser.close()
  server.stop(true)
  rmSync(temp, { recursive: true, force: true, maxRetries: 3 })
}
