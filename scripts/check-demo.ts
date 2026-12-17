/** Exercise the first-run experience on loopback with a temporary home and a real MCP client. */
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, type Page } from 'playwright-core'
import { version } from '../package.json'
import { checkWorktrees } from './check-worktrees'
import { checkWorkspace } from './demo/check-workspace'

// Rebuild the portable sample too, so both versions follow exactly the same paths.
await import('./build-demo')
const home = mkdtempSync(join(tmpdir(), 'flechita-demo-'))
const cli = join(import.meta.dir, '..', 'src', 'cli.ts')
const browser = await chromium.launch()
const server = Bun.spawn([process.execPath, cli, 'serve'], {
  env: { ...process.env, FLECHITA_HOME: home, FLECHITA_PORT: '0', FLECHITA_WARM: '0' },
  stdout: 'pipe',
  stderr: 'inherit'
})
const client = new Client({ name: 'demo-check', version: '1' })
const errors: string[] = []
const capture = process.argv.includes('--capture')
const picture = async (page: Page, name: string) => {
  if (capture) await page.screenshot({ path: join('build', 'demo', name + '.png') })
}

async function call(name: string, args = {}) {
  const result = await client.callTool({ name, arguments: args })
  assert(!result.isError, JSON.stringify(result.content).slice(0, 500))
  return (result.content as { text?: string }[]).map((part) => part.text).join('\n')
}

async function play(page: Page, start: 'journal' | 'website' | 'revised' = 'journal') {
  // A transition keeps the previous frame visible until the next one is ready.
  const current = page.frameLocator('.play-layer:only-child iframe')
  const click = async (button: string) => current.getByRole('button', { name: button }).click()
  if (start === 'website') await click('Read the journal')
  if (start !== 'revised') await click('Cheetah')
  const label = start === 'revised' ? 'Preview sharing options' : 'Share sighting'
  const share = current.getByRole('button', { name: label })
  assert.equal(await share.getAttribute('data-id'), 'share-note')
  assert.equal(await share.getAttribute('data-goto'), 'shr402')
  await share.click()
  await click('Hide location')
  await current.getByRole('heading', { name: 'Location hidden' }).waitFor()
  assert.equal(await current.getByText(/Acacia Ridge/).count(), 0)
  await click('Change choice')
  await click('Include location')
  await current.getByRole('heading', { name: 'Location included' }).waitFor()
  await current.getByText(/Acacia Ridge/).waitFor()
  await page.getByRole('button', { name: 'Restart' }).click()
  if (start === 'website') await current.getByRole('button', { name: 'Read the journal' }).waitFor()
  else if (start === 'revised') await share.waitFor()
  else await current.getByRole('heading', { name: 'Field notes' }).waitFor()
  await page.getByRole('button', { name: 'Done' }).click()
}

try {
  const output = server.stdout.getReader()
  const line = new TextDecoder().decode((await output.read()).value)
  output.releaseLock()
  const origin = line.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0]
  assert(origin, 'Expected a loopback server')
  const localPage = async () => {
    const page = await browser.newPage({ viewport: { width: 1560, height: 960 } })
    await page.context().route('**/*', (route) => {
      const url = new URL(route.request().url())
      if (url.origin === origin) return route.continue()
      errors.push('Unexpected request to ' + url.origin)
      return route.abort()
    })
    page.on('pageerror', (error) => errors.push(error.message))
    page.setDefaultTimeout(15000)
    return page
  }
  const settings = await localPage()
  await settings.goto(origin)
  await settings.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { async writeText(text: string) { document.body.dataset.copied = text } }
    })
  })
  const openAbout = async () => {
    await settings.locator('#open-settings').click()
    await settings.locator('[data-section="about"]').click()
    await settings.locator('.about-head').waitFor()
  }
  const checks: string[] = []
  await settings.route(origin + '/api/check-update', async route => {
    checks.push(route.request().postDataJSON().current)
    if (checks.length === 1) return route.fulfill({ status: 502, json: { error: 'Offline' } })
    await route.fulfill({ json: { latest: version, newer: checks.length > 2, mac: true } })
  })
  await openAbout()
  const about = await (await settings.request.get(origin + '/api/about')).json()
  const health = await (await settings.request.get(origin + '/api/health')).json()
  assert.equal(about.version, version)
  assert.equal(about.fingerprint, health.version)
  assert.equal(await settings.locator('.about-head .lede').innerText(), `Server version ${version} · Browser`)
  assert.equal(await settings.locator('.about-warning').count(), 0)
  assert.deepEqual(checks, [])
  const check = settings.getByRole('button', { name: 'Check for updates' })
  await check.click()
  await settings.getByText(/Could not reach GitHub/).waitFor()
  await check.click()
  const status = settings.getByText('Flechita is up to date.')
  await status.waitFor()
  const buttonBox = await check.boundingBox()
  const statusBox = await status.boundingBox()
  assert(buttonBox && statusBox)
  assert(statusBox.y >= buttonBox.y + buttonBox.height)
  assert(Math.abs(statusBox.x + statusBox.width - buttonBox.x - buttonBox.width) < 1)
  assert.deepEqual(checks, [version, version])
  await settings.getByRole('button', { name: 'Copy version info' }).click()
  const copied = await settings.locator('body').getAttribute('data-copied')
  assert(copied && copied.includes(version) && copied.includes(health.version) && copied.includes(about.arch))
  for (const value of [home, about.usageDb, about.command.command, cli]) assert(!copied.includes(value))
  await settings.locator('.settings-close').click()
  await settings.evaluate(() => Object.assign(window, { flechitaAppVersion: '0.0.0', webkit: { messageHandlers: { flechita: {} } } }))
  await settings.setViewportSize({ width: 720, height: 480 })
  await openAbout()
  assert.equal(await settings.locator('.about-head .lede').innerText(), 'Version 0.0.0 · Mac app')
  assert(await settings.locator('.about-warning').isVisible())
  await check.click()
  const updateLink = settings.locator('.about-update a')
  await updateLink.waitFor()
  assert.equal(checks.at(-1), '0.0.0')
  const releasePath = about.arch === 'arm64' ? `/download/v${version}/Flechita-macos-arm64.dmg` : ''
  assert.equal(await updateLink.getAttribute('href'), 'https://github.com/ferkanzai/flechita/releases' + releasePath)
  await settings.locator('.about-details summary').click()
  assert(await settings.locator('.settings-body').evaluate(el => el.scrollWidth === el.clientWidth))
  await settings.locator('[data-act="copy-command"]').click()
  assert.equal(await settings.locator('body').getAttribute('data-copied'), [about.command.command, ...about.command.args].join(' '))
  await settings.locator('.settings-close').click()
  await settings.evaluate(() => {
    let checks = true, install = false
    const flechitaUpdates = { async postMessage(action: string) {
      if (action === 'enableInstall') install = true
      if (action === 'disableChecks') checks = install = false
      if (action === 'enableChecks') checks = true
      document.body.dataset.nativeUpdate = action
      return { checks, install, allowed: true }
    } }
    Object.assign(window, { webkit: { messageHandlers: { flechita: {}, flechitaUpdates } } })
  })
  await openAbout()
  const checkCount = checks.length
  const autoCheck = settings.getByLabel('Automatically check for updates')
  const autoInstall = settings.getByLabel('Install updates automatically')
  assert(await autoCheck.isChecked() && !(await autoInstall.isChecked()))
  await autoInstall.check()
  await autoCheck.uncheck()
  assert(await autoInstall.isDisabled() && !(await autoInstall.isChecked()))
  await check.click()
  assert.equal(await settings.locator('body').getAttribute('data-native-update'), 'check')
  assert.equal(checks.length, checkCount)
  await autoCheck.check()
  assert(await autoInstall.isEnabled() && !(await autoInstall.isChecked()))
  await settings.close()
  console.log('Verified release and server versions, mismatched desktop app, and path-free diagnostics.')

  const page = await localPage()
  await page.goto(origin)
  assert.equal(await page.title(), 'Flechita')
  await page.locator('#home-tab img').evaluate((image) => (image as HTMLImageElement).decode())
  await page.getByRole('button', { name: 'Play sample' }).waitFor()
  await picture(page, 'welcome')
  await page.getByRole('button', { name: 'Play sample' }).click()
  await play(page)
  await page.getByRole('button', { name: 'From the website' }).click()
  await play(page, 'website')
  console.log('Both flows reach both previews and restart from the right screen.')

  const dir = join(home, 'examples', 'field-notes.flechita')
  await client.connect(new StdioClientTransport({
    command: process.execPath, args: [cli, 'mcp'], cwd: dir,
    env: { FLECHITA_HOME: home, FLECHITA_PORT: new URL(origin).port }
  }))
  assert.equal(client.getServerVersion()?.name, 'flechita')
  assert.match(await call('list_flows'), /Share a sighting/)
  for (const document of ['missing-design', join(home, 'examples', 'missing.flechita'), join(home, 'examples', 'missing.easel')]) {
    const result = await client.callTool({ name: 'list_screens', arguments: { document } })
    assert(result.isError, 'An explicit document must not fall through to Field notes')
  }
  const card = page.locator('.card[data-file="app/note-detail-402.html"]')
  await page.waitForFunction(() => document.querySelectorAll('.card:not(.placeholder)').length === 3)
  const box = (await card.boundingBox())!
  // Pick the Share sighting button on the zoomed-out canvas, as a reviewer would.
  await page.mouse.click(box.x + box.width / 2, box.y + box.height * 797 / 874)
  await page.locator('[data-act="copy-element-id"]').filter({ hasText: 'share-note' }).waitFor()
  const before = await call('get_selection')
  assert.match(before, /\(id ntd402\)/)
  assert.match(before, /Element: <button> id share-note/)
  assert.match(before, /data-goto="shr402"/)
  // Start over a live screen, then force a gesture into its child document
  // to exercise WebKit's alternate wheel target on every test engine.
  const liveFrame = card.locator('iframe')
  const pan = async (dx: number, dy: number) => {
    const current = (await card.boundingBox())!
    await page.mouse.move(current.x + current.width / 2, current.y + current.height / 2)
    await page.mouse.wheel(dx, dy)
    await page.waitForFunction(({ x, y }) => {
      const rect = document.querySelector('.card.selected')!.getBoundingClientRect()
      return Math.abs(rect.x - x) < 1 && Math.abs(rect.y - y) < 1
    }, { x: current.x - dx, y: current.y - dy }, { timeout: 2500 })
  }
  await pan(13, 27)
  await liveFrame.evaluate((el) => { el.style.pointerEvents = 'auto'; el.style.zIndex = '1' })
  await pan(-13, -27)
  await liveFrame.evaluate((el) => { el.style.removeProperty('pointer-events'); el.style.removeProperty('z-index') })
  await page.mouse.move(0, 0)
  await picture(page, 'canvas')
  const source = await Bun.file(join(dir, 'screens/app/note-detail-402.html')).text()
  const html = source.slice(source.indexOf('\n')).replace('>Share sighting</button>', '>Preview sharing options</button>')
  const selectionPost = () => page.waitForResponse((response) =>
    response.url() === origin + '/api/selection' && response.request().method() === 'POST' && response.ok()
  )
  const refreshed = selectionPost()
  await call('update_screen', { screen: 'ntd402', html })
  await card.frameLocator('iframe').getByRole('button', { name: 'Preview sharing options' }).waitFor()
  await page.locator('.snippet').filter({ hasText: '>Preview sharing options</button>' }).waitFor()
  const selection = await (await refreshed).json()
  const afterEdit = await call('get_selection')
  assert.match(afterEdit, /Text: Preview sharing options\b/)
  assert.equal(afterEdit.split('Markup:\n')[1], before.split('Markup:\n')[1]!.replace('>Share sighting<', '>Preview sharing options<'))
  // A delayed reload from a different selection must not override this one.
  const late = await fetch(origin + '/api/selection', {
    method: 'POST', body: JSON.stringify({ ...selection, refreshSelector: '[data-id="previous"]', element: null })
  })
  assert.deepEqual(await late.json(), selection)
  await page.locator('[data-side="changes"]').click()
  await page.locator('.change[data-file="app/note-detail-402.html"][data-compare^="local:"]').click()
  await page.locator('#compare-summary').filter({ hasText: /changed area/ }).waitFor()
  await page.locator('#cmp-after[src*="size=x"]').waitFor()
  const after = (await page.locator('#cmp-after').boundingBox())!
  assert(after.y + after.height <= page.viewportSize()!.height, 'The edit must be visible at the initial zoom')
  await page.mouse.move(0, 0)
  await picture(page, 'compare')
  await page.getByRole('button', { name: 'Highlight' }).click()
  await picture(page, 'highlight')
  assert.match(await call('compare_screen', { screen: 'ntd402' }), /1 changed area\b/)
  await page.getByRole('button', { name: 'Close comparison' }).click()
  // Replace the selected element. Keep its screen selected without sending stale markup to the agent.
  const zoomed = (await card.boundingBox())!
  const clicked = selectionPost()
  await page.mouse.click(zoomed.x + zoomed.width / 2, zoomed.y + zoomed.height * 797 / 874)
  await clicked
  assert.match(await call('get_selection'), /id share-note/)
  const cleared = selectionPost()
  await call('update_screen', { screen: 'ntd402', html: html.replace('data-id="share-note"', 'data-id="preview-link"') })
  await cleared
  await page.locator('.snippet').waitFor({ state: 'detached' })
  assert.match(await call('get_selection'), /No element inside the screen is selected/)
  await page.getByRole('button', { name: 'Home', exact: true }).click()
  await page.getByRole('button', { name: 'Play sample' }).waitFor()
  // Keep a listener while invoking the CLI, so this test never opens a desktop app.
  const events = (await fetch(origin + '/api/events')).body!.getReader()
  await events.read()
  try {
    const demo = Bun.spawn([process.execPath, cli, 'demo'], {
      env: { ...process.env, FLECHITA_HOME: home, FLECHITA_PORT: new URL(origin).port },
      stdout: 'pipe', stderr: 'inherit'
    })
    assert.equal(await demo.exited, 0)
    assert.match(await new Response(demo.stdout).text(), /Playing Field notes/)
  } finally {
    await events.cancel()
  }
  const current = page.frameLocator('.play-layer:only-child iframe')
  await current.getByRole('button', { name: 'Cheetah' }).click()
  await current.getByRole('button', { name: 'Preview sharing options' }).waitFor()
  await page.getByRole('button', { name: 'Done' }).click()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(origin + '/m')
  await page.getByRole('button', { name: /Field notes/ }).click()
  await page.locator('[data-flow="Share a sighting"]').click()
  await current.getByRole('button', { name: 'Cheetah' }).click()
  await current.getByRole('button', { name: 'Preview sharing options' }).click()
  await current.getByRole('button', { name: 'Hide location' }).click()
  await current.getByRole('heading', { name: 'Location hidden' }).waitFor()
  await page.goBack()
  await page.getByRole('button', { name: /Field notes/ }).waitFor()
  assert.equal(await page.locator('.play').count(), 0)
  const id = (await (await fetch(origin + '/api/projects')).json() as { id: string }[])[0]!.id
  await page.goto(origin + '/m?play=From%20the%20website#' + id)
  await current.getByRole('button', { name: 'Read the journal' }).waitFor()
  await page.close()

  // An agent can request a screenshot before the viewer's file watcher sees a new screen.
  await call('create_screen', { name: 'Invite', near: 'ntd402', device: 'iphone-17', html: '<main>Join the team</main>' })
  const render = await fetch(`${origin}/p/${id}/render?file=app/invite.html`)
  assert.equal(render.status, 200, 'A newly created screen must render immediately')
  assert.match(await render.text(), /Join the team/)

  // The disposable server can idle out during the offline checks on slower
  // runners. Finish every test that needs it before disconnecting.
  const review = await localPage()
  const { main, branch } = await checkWorktrees(review, origin, home, picture)
  const button = (document: string) => call('list_screens', { document, query: 'share-note' })
  assert.match(await button(main), /Field notes.*note-detail-402\.html/)
  assert.match(await button(branch), /01 wording.*note-detail-402\.html/)
  assert.match(await call('list_changes', { document: main }), /note-detail-402\.html.*uncommitted/)
  assert.match(await call('list_changes', { document: branch, all: true }), /note-detail-402\.html/)
  await review.close()

  const offline = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  offline.setDefaultTimeout(7500)
  offline.on('pageerror', (error) => { errors.push(error.message); console.error(error.message.slice(0, 300)) })
  await offline.route('**/*', (route) => {
    errors.push('Offline sample requested ' + route.request().url().slice(0, 100))
    return route.abort()
  })
  await offline.context().setOffline(true)
  await offline.setContent(await Bun.file(join('build', 'release', 'Flechita-demo.html')).text())
  await checkWorkspace(offline, picture)
  const frame = offline.frameLocator('.play-layer:only-child iframe')
  await frame.locator('html[data-flechita-ready]').waitFor()
  await picture(offline, 'standalone')
  await offline.getByRole('button', { name: 'Restart' }).evaluate((el) => {
    for (let n = 0; n < 4; n++) (el as HTMLButtonElement).click()
  })
  await frame.locator('html[data-flechita-ready]').waitFor()
  assert.equal(await offline.locator('.play-layer').count(), 1)
  await offline.getByRole('button', { name: 'Hotspots' }).click()
  await frame.locator('[data-flechita-overlay]').first().waitFor()
  await frame.getByRole('button', { name: 'Cheetah' }).press('Space')
  const share = frame.getByRole('button', { name: 'Share sighting' })
  await frame.locator('html[data-flechita-ready]').waitFor()
  // Measure inside the iframe, before Play mode scales the frame to fit the viewport.
  const layout = await share.evaluate((button) => {
    const nav = document.querySelector('main header')!.getBoundingClientRect()
    const bounds = button.getBoundingClientRect()
    return { top: nav.top, height: nav.height, target: bounds.height, below: innerHeight - bounds.bottom }
  })
  assert.equal(layout.top, 62)
  assert.equal(layout.height, 44)
  assert.equal(layout.target, 56)
  assert(layout.below >= 34, 'Share button overlaps the bottom inset')
  await offline.getByRole('button', { name: /Back/ }).click()
  await frame.getByRole('heading', { name: 'Field notes' }).waitFor()
  assert(await frame.getByRole('img').evaluate((img) => (img as HTMLImageElement).naturalWidth > 0))
  await play(offline)
  const start = () => offline.locator('#play-example').click()
  const openEdit = async () => {
    await offline.locator('#changes').click()
    await offline.locator('[data-id="demo-branch-share"]').click()
    await offline.locator('#open-copy').click()
    await offline.locator('#markup').filter({ hasText: 'Preview sharing options' }).waitFor()
  }
  await openEdit()
  await offline.locator('#lab-canvas').focus()
  await offline.keyboard.press('p')
  await play(offline, 'revised')
  await start()
  await offline.getByRole('combobox', { name: 'Flow' }).selectOption({ label: 'From the website' })
  await offline.locator('.play-layer:only-child iframe').contentFrame().getByRole('button', { name: 'Read the journal' }).waitFor()
  await offline.getByRole('button', { name: 'Done' }).click()
  await offline.locator('#reset-copy').click()
  await start()
  await offline.getByRole('combobox', { name: 'Flow' }).selectOption({ label: 'From the website' })
  await play(offline, 'website')
  await offline.setViewportSize({ width: 375, height: 812 })
  await openEdit()
  await start()
  await picture(offline, 'play-phone')
  await play(offline, 'revised')
  await offline.locator('#reset-copy').click()
  await offline.locator('#focus-screen').selectOption('nts402')
  await start()
  await play(offline)
  await offline.locator('#inspect-view').waitFor()
  assert.equal(await offline.locator('.play').count(), 0)
  await offline.close()

  assert.deepEqual(errors, [])
  console.log('Verified both flows, MCP selection and edit, comparison, iPhone layout and offline replay with both labels.')
} finally {
  await client.close()
  await browser.close()
  server.kill()
  const stop = setTimeout(() => server.kill('SIGKILL'), 3000)
  await server.exited
  clearTimeout(stop)
  rmSync(home, { recursive: true, force: true, maxRetries: 3 })
}
