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
// Serve only this test's files on loopback.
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
  const media: string[] = []
  await page.route('**/*', route => {
    const url = route.request().url()
    if (url.endsWith('.mp4') || url.endsWith('/portrait.webp')) media.push(url)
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
  const mac = page.locator('[data-id="site-header-download"]')
  const downloadURL = 'https://github.com/ferkanzai/flechita/releases/latest/download/Flechita-macos-arm64.dmg'
  for (const id of ['site-header-download', 'site-download-mac', 'site-footer-download']) {
    assert.equal(await page.locator(`[data-id="${id}"]`).getAttribute('href'), downloadURL)
  }
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { async writeText(text: string) { document.body.dataset.copied = text } }
    })
  })
  await button('Copy element ID share-note').click()
  assert.equal(await page.locator('body').getAttribute('data-copied'), 'share-note')
  const video = page.locator('#films video')
  const intro = page.locator('[data-id="site-film-walkthrough"]')
  assert.equal(await page.locator('.playlist a').count(), 2)
  assert.equal(await page.locator('[data-id="site-film-portrait"]').count(), 0)
  assert.equal(await video.getAttribute('preload'), 'none')
  for (const width of [1440, 1024, 851, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 })
    assert(await source.isVisible())
    assert.equal(await mac.isVisible(), width > 720)
    assert(await page.locator('[data-id="site-download-source"]').isVisible())
    if (width > 720) {
      const gh = (await source.boundingBox())!
      const dmg = (await mac.boundingBox())!
      assert(gh.x + gh.width < dmg.x && dmg.x + dmg.width <= width)
      assert(Math.abs(gh.y - dmg.y) < 1 && gh.height === dmg.height)
    }
    const phone = width <= 560
    const cut = phone ? 'portrait' : 'walkthrough'
    await intro.filter({ hasText: phone ? 'Quick overview' : 'Full walkthrough' }).waitFor()
    assert.equal(await intro.getAttribute('href'), 'films/Flechita-' + cut + '.mp4')
    assert.equal(await video.getAttribute('src'), await intro.getAttribute('href'))
    assert.equal(await video.locator('track').getAttribute('src'), 'films/Flechita-' + cut + '.vtt')
    assert.equal(await video.getAttribute('poster'), phone ? 'films/portrait.webp' : 'films/cover.webp')
    assert.equal(await intro.locator('time').textContent(), phone ? '0:27' : '1:04')
    assert.equal(await page.locator('[data-id="site-tour"] span').textContent(), phone ? '27s' : '64s')
    const player = await video.boundingBox()
    assert(player && Math.abs(player.width / player.height - (phone ? 9 / 16 : 16 / 9)) < 0.01)
    if (!phone) assert.deepEqual(media, [], 'Desktop loaded mobile artwork or video before Play')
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
  assert(!media.some(url => url.endsWith('.mp4')), 'A film loaded before Play')
  for (const [selector, name, active] of [
    ['site-tour', 'portrait', 'walkthrough'], ['site-review-film', 'worktrees', 'worktrees'],
    ['site-film-walkthrough', 'portrait', 'walkthrough'], ['site-film-worktrees', 'worktrees', 'worktrees'],
    ['site-tour', 'walkthrough', 'walkthrough']
  ] as const) {
    if (name === 'walkthrough') {
      await page.setViewportSize({ width: 1440, height: 900 })
      await intro.filter({ hasText: 'Full walkthrough' }).waitFor()
      assert.equal(await video.getAttribute('src'), 'films/Flechita-worktrees.mp4')
    }
    await page.locator('[data-id="' + selector + '"]').click()
    assert.equal(page.url(), base)
    assert.equal(await video.getAttribute('src'), 'films/Flechita-' + name + '.mp4')
    assert.equal(await video.locator('track').getAttribute('src'), 'films/Flechita-' + name + '.vtt')
    assert.equal(await page.locator('[data-film][aria-current]').getAttribute('data-film'), active)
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
  // A phone tap should navigate directly to an MP4. Stand in for the OS
  // player with a text response so Back can be tested without a media codec.
  const phonePage = await browser.newPage({
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block'
  })
  phonePage.setDefaultTimeout(5000)
  phonePage.on('pageerror', e => errors.push(e.message))
  const requests: string[] = []
  await phonePage.route('**/*', route => {
    const request = route.request()
    if (!request.url().startsWith(base)) return route.abort()
    if (!request.url().endsWith('.mp4')) return route.continue()
    requests.push(request.resourceType())
    return route.fulfill({ status: 200, contentType: 'text/plain', body: 'Phone player' })
  })
  await phonePage.goto(base + '#films')
  const poster = phonePage.locator('[data-id="site-player-native"]')
  const links = ['site-tour', 'site-player-native', 'site-film-walkthrough', 'site-review-film', 'site-film-worktrees']
  for (const [width, height, introName] of [[390, 844, 'portrait'], [844, 390, 'walkthrough']] as const) {
    await phonePage.setViewportSize({ width, height })
    await poster.waitFor()
    await phonePage.locator('[data-film="walkthrough"][href$="-' + introName + '.mp4"]').waitFor()
    assert(await phonePage.locator('#films video').isHidden())
    assert(await phonePage.locator('.playback-help').isHidden())
    assert.equal(await poster.locator('img').getAttribute('src'), width === 390 ? 'films/portrait.webp' : 'films/cover.webp')
    for (const id of links) {
      const link = phonePage.locator('[data-id="' + id + '"]')
      const file = 'films/Flechita-' + (id.includes('review') || id.includes('worktrees') ? 'worktrees' : introName) + '.mp4'
      assert.equal(await link.getAttribute('href'), file)
      const nav = phonePage.waitForRequest(base + file)
      await link.tap()
      assert((await nav).isNavigationRequest())
      await phonePage.waitForURL(base + file)
      await phonePage.goBack()
      assert.equal(phonePage.url(), base + '#films')
    }
  }
  assert.deepEqual(requests, Array(links.length * 2).fill('document'))
  await phonePage.close()

  // On a narrow mouse-controlled desktop the player stays inline. Exercise a
  // rejected range probe, a second film, and a failed full download.
  const inline = await browser.newPage({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' })
  inline.setDefaultTimeout(7500)
  inline.on('pageerror', e => errors.push(e.message))
  const downloads: string[] = []
  let unavailable = false
  await inline.route('**/*', route => {
    const request = route.request()
    if (!request.url().startsWith(base)) return route.abort()
    const path = new URL(request.url()).pathname
    if (!path.endsWith('.mp4')) return route.continue()
    if (request.resourceType() === 'media' || unavailable) return route.fulfill({ status: 503 })
    assert(!request.headers().range)
    downloads.push(path)
    return route.continue()
  })
  await inline.goto(base)
  const playing = () => inline.waitForFunction(() => {
    const el = document.querySelector('video')!
    return el.currentTime > 0 && !el.paused && el.videoWidth > 0
  })
  await inline.locator('[data-id="site-tour"]').click()
  await playing()
  assert.deepEqual(downloads, ['/films/Flechita-portrait.mp4'])
  unavailable = true
  await inline.locator('[data-film="worktrees"]').click()
  const retry = inline.getByRole('button', { name: 'Try again' })
  await retry.waitFor()
  assert.equal(await inline.getByRole('link', { name: 'Open video' }).getAttribute('href'), 'films/Flechita-worktrees.mp4')
  unavailable = false
  await retry.click()
  await playing()
  assert(await retry.isHidden())
  assert.deepEqual(downloads, ['/films/Flechita-portrait.mp4', '/films/Flechita-worktrees.mp4'])
  await inline.close()
  assert.deepEqual(errors, [])
  console.log(`Checked ${files.length} site files, 6 widths, the pronunciation, both choices, MCP responses, three comparison modes, native phone links, inline films, playback recovery, GitHub links and full-window Play.`)
} finally {
  await browser.close()
  server.stop(true)
  rmSync(temp, { recursive: true, force: true, maxRetries: 3 })
}
