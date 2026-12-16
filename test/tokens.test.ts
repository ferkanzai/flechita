import { expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

process.env.FLECHITA_HOME = mkdtempSync(join(tmpdir(), 'flechita-home-'))

const { createPage, initProject, listPages, listScreens, loadProject, tokenSetsFor, updatePage, writeScreen, checkTokenSets } = await import('../src/project')
const { renderScreenHtml, tailwindTheme } = await import('../src/render')

test('token sets: pages opt in, screens override, renders link them after tokens.css', () => {
  let project = initProject(mkdtempSync(join(tmpdir(), 'flechita-tokens-')), 'Sets')
  mkdirSync(join(project.dir, 'tokens'))
  writeFileSync(join(project.dir, 'tokens', 'campo.css'), ':root { --primary: #4a6b3a; --campo-sage: #8fa58a; }\n')
  writeFileSync(join(project.dir, 'tokens', 'costa.css'), ':root { --primary: #1e5a7a; }\n')
  expect(() => checkTokenSets(project, ['nope'])).toThrow(/campo, costa/)

  createPage(project, 'Theme — Campo')
  project = loadProject(project.dir)
  updatePage(project, 'Theme — Campo', { tokens: ['campo'] })
  project = loadProject(project.dir)
  createPage(project, 'Other') // rewriting the page list keeps the sets
  project = loadProject(project.dir)
  expect(listPages(project).find((p) => p.name === 'Theme — Campo')?.tokens).toEqual(['campo'])

  writeScreen(project, 'theme-campo/home.html', { id: 'cmp390', name: 'Campo — Home · 390', x: 0, y: 0, width: 390, height: null }, '<div class="bg-campo-sage">hi</div>\n')
  writeScreen(project, 'theme-campo/costa.html', { id: 'cst390', name: 'Costa peek', x: 500, y: 0, width: 390, height: null, tokens: ['costa'] }, '<div>hi</div>\n')
  writeScreen(project, 'theme-campo/plain.html', { id: 'pln390', name: 'Plain board', x: 1000, y: 0, width: 390, height: null, tokens: [] }, '<div>hi</div>\n')
  const [costa, home, plain] = listScreens(project, 'theme-campo')
  expect(tokenSetsFor(project, home!)).toEqual(['campo'])
  expect(tokenSetsFor(project, costa!)).toEqual(['costa'])
  // [] on a screen is tokens.css only, not its page's sets.
  expect(plain!.tokens).toEqual([])
  expect(tokenSetsFor(project, plain!)).toEqual([])
  expect(renderScreenHtml(project, plain!)).not.toContain('tokens/campo.css')

  const html = renderScreenHtml(project, home!)
  expect(html.indexOf('tokens.css')).toBeLessThan(html.indexOf('tokens/campo.css'))
  expect(html).not.toContain('tokens/costa.css')
  expect(tailwindTheme(project, undefined, ['campo'])).toContain('--color-campo-sage')
  expect(tailwindTheme(project)).not.toContain('campo-sage')
})
