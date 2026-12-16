import { expect, test } from 'bun:test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

process.env.FLECHITA_HOME = mkdtempSync(join(tmpdir(), 'flechita-home-'))

const { initProject, listScreens, readScreen, writeScreen } = await import('../src/project')
const { renderScreenHtml, inlineIcons } = await import('../src/render')
const { statusBarStyle } = await import('../src/devices')

test("a screen's device is kept in its header and renders the chrome and safe areas", () => {
  const project = initProject(mkdtempSync(join(tmpdir(), 'flechita-devices-')), 'Phones')
  writeScreen(project, 'app/home.html', { id: 'ph0ne1', name: 'Home', x: 0, y: 0, width: 402, height: 874, device: 'iphone-17-pro' }, '<div class="pt-safe-top">Hi</div>\n')
  writeScreen(project, 'app/web.html', { id: 'web001', name: 'Web', x: 500, y: 0, width: 1440, height: null }, '<div>Web</div>\n')
  const [home, web] = ['ph0ne1', 'web001'].map((id) => listScreens(project).find((s) => s.id === id)!)
  expect(home!.device).toBe('iphone-17-pro')
  expect(readScreen(project, home!).meta.device).toBe('iphone-17-pro')

  const html = renderScreenHtml(project, home!)
  expect(html).toContain('data-flechita-platform="ios"')
  expect(html).toContain('data-flechita-chrome="iphone-17-pro"')
  expect(html).toContain('--safe-top:62px')
  expect(html).toContain('--spacing-safe-top: 62px')
  expect(html).toContain('9:41')

  const plain = renderScreenHtml(project, web!)
  expect(plain).not.toContain('data-flechita-chrome')
  expect(plain).not.toContain('--safe-top')
})

test('status bar style: the root says, else the theme', () => {
  expect(statusBarStyle('<div class="x">', {})).toBe('dark')
  expect(statusBarStyle('<div>', { mode: 'dark' })).toBe('light')
  expect(statusBarStyle('<div data-status-bar="light">', { mode: 'light' })).toBe('light')
  expect(statusBarStyle('<div data-status-bar="hidden">', {})).toBe('hidden')
  // Only the root counts, not something inside it.
  expect(statusBarStyle('<div>\n<section data-status-bar="light">', {})).toBe('dark')
})

test('Material Symbols render in their three styles, filled or not', () => {
  for (const ref of ['material:home', 'material:home-fill', 'material-rounded:settings', 'material-sharp:arrow_back']) {
    const out = inlineIcons(`<i data-icon="${ref}" class="size-6"></i>`)
    expect(out).toContain('<svg width="100%" height="100%" aria-hidden="true" fill="currentColor"')
  }
  expect(inlineIcons('<i data-icon="material:not_an_icon_name"></i>')).not.toContain('<svg')
})

test.if(process.platform === 'darwin')('SF Symbols come from the system as SVG, by weight', () => {
  const regular = inlineIcons('<i data-icon="sf:heart.fill"></i>')
  const bold = inlineIcons('<i data-icon="sf:heart" data-weight="bold"></i>')
  const light = inlineIcons('<i data-icon="sf:heart" data-weight="light"></i>')
  // No Xcode command line tools: nothing to check.
  if (!regular.includes('<svg')) return
  expect(regular).toContain('fill="currentColor"')
  expect(bold).not.toBe(light)
  expect(inlineIcons('<i data-icon="sf:no.such.symbol"></i>')).not.toContain('<svg')
}, 60_000)
