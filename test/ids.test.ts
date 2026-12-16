import { expect, test } from 'bun:test'
import { copyFileSync, mkdtempSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

process.env.FLECHITA_HOME = mkdtempSync(join(tmpdir(), 'flechita-home-'))

const project = await import('../src/project')
const { elementIn, ensureScreenIds, findScreen, initProject, invalidateScreens, listScreens, ownElementIds, readScreen, writeScreen } = project

test('copied and header-less screens get ids of their own; # prefixes still find screens', () => {
  const project = initProject(mkdtempSync(join(tmpdir(), 'flechita-ids-')), 'Ids')
  writeScreen(project, 'app/a.html', { id: 'abc123', name: 'A', x: 0, y: 0, width: 402, height: 874 }, '<div>a</div>\n')
  const dir = join(project.dir, 'screens', 'app')
  copyFileSync(join(dir, 'a.html'), join(dir, 'a-copy.html'))
  utimesSync(join(dir, 'a.html'), new Date(1000), new Date(1000))
  writeFileSync(join(dir, 'bare.html'), '<div>bare</div>\n')
  invalidateScreens(project)

  const fixed = ensureScreenIds(project).sort()
  expect(fixed).toEqual(['app/a-copy.html', 'app/bare.html'])
  const ids = listScreens(project).map((s) => s.id)
  expect(new Set(ids).size).toBe(3)
  expect(findScreen(project, 'abc123')?.file).toBe('app/a.html')
  expect(findScreen(project, '#abc123')?.file).toBe('app/a.html')
  expect(readScreen(project, findScreen(project, 'bare')!).body).toContain('<div>bare</div>')
  expect(ensureScreenIds(project)).toEqual([])
})

const elementIds = (html: string) => Array.from(html.matchAll(/data-id="([^"]+)"/g), (m) => m[1]!)

test('an element id stays in one screen: copies get their own, and references inside the copy follow', () => {
  const project = initProject(mkdtempSync(join(tmpdir(), 'flechita-ids-')), 'Elements')
  const body = '<style>[data-id="card"] { color: red }</style><div data-id="root" data-other-id="root"><p data-id="card">Root</p></div>\n'
  writeScreen(project, 'app/a.html', { id: 'abc123', name: 'A', x: 0, y: 0, width: 402, height: 874 }, body)

  const { html, renamed } = ownElementIds(project, body)
  expect(renamed).toBe(2)
  const [selector, root, card] = elementIds(html)
  expect(selector).toBe(card)
  expect(new Set([root, card, 'root', 'card']).size).toBe(4)
  expect(html).toContain('data-other-id="root"')
  expect(html).toContain('>Root</p>')

  writeScreen(project, 'app/b.html', { id: 'def456', name: 'B', x: 0, y: 0, width: 402, height: 874 }, html)
  expect(elementIn(project, 'card')?.screen.file).toBe('app/a.html')
  expect(elementIn(project, root!)?.screen.file).toBe('app/b.html')
  // A screen's own ids don't count against it, and ids nobody holds are kept.
  expect(ownElementIds(project, body, 'app/a.html')).toEqual({ html: body, renamed: 0 })
  expect(ownElementIds(project, '<div data-id="new">x</div>')).toEqual({ html: '<div data-id="new">x</div>', renamed: 0 })
})

test('a copied file gets its own element ids; the original keeps its', () => {
  const project = initProject(mkdtempSync(join(tmpdir(), 'flechita-ids-')), 'Copies')
  writeScreen(project, 'app/a.html', { id: 'abc123', name: 'A', x: 0, y: 0, width: 402, height: 874 }, '<div data-id="root">a</div>\n')
  const dir = join(project.dir, 'screens', 'app')
  copyFileSync(join(dir, 'a.html'), join(dir, 'b.html'))
  copyFileSync(join(dir, 'a.html'), join(dir, 'c.html'))
  utimesSync(join(dir, 'a.html'), new Date(1000), new Date(1000))
  invalidateScreens(project)

  ensureScreenIds(project)
  const bodies = listScreens(project).map((s) => readScreen(project, s).body)
  const ids = bodies.flatMap(elementIds)
  expect(ids).toHaveLength(3)
  expect(new Set(ids).size).toBe(3)
  expect(readScreen(project, findScreen(project, 'abc123')!).body).toContain('data-id="root"')
})

test("a screen's root keeps its id and name in step with the header, when it was", () => {
  const { rootFollowsHeader } = project
  const from = { id: 'abc123', name: 'Plans & prices · 1440' }
  const to = { id: 'def456', name: 'Plans & prices · loading' }
  const root = '<div data-id="abc123" data-name="Plans &amp; prices · 1440" style="content:\'>\'"><p data-id="abc123" data-name="Plans &amp; prices · 1440"></p></div>\n'
  expect(rootFollowsHeader(root, from, to)).toBe(
    '<div data-id="def456" data-name="Plans &amp; prices · loading" style="content:\'>\'"><p data-id="abc123" data-name="Plans &amp; prices · 1440"></p></div>\n'
  )
  expect(rootFollowsHeader(root, from, { name: 'Plain' })).toStartWith('<div data-id="abc123" data-name="Plain"')
  const own = '<div data-id="panel" data-name="Panel"></div>\n'
  expect(rootFollowsHeader(own, from, to)).toBe(own)
})

test('a new screen lands at the gap its page uses', () => {
  const doc = project.initProject(mkdtempSync(join(tmpdir(), 'flechita-ids-')), 'Gaps')
  const add = (name: string, x: number, y = 0) => project.writeScreen(doc, `app/${name}.html`, { id: `id${name}`, name, x, y, width: 100, height: 100 }, '<div></div>\n')
  add('a', 0)
  expect(project.placeScreen(doc, 100, 100, project.findScreen(doc, 'a'))).toEqual({ x: 180, y: 0 })
  add('b', 220)
  add('c', 440)
  add('d', 590)
  project.invalidateScreens(doc)
  expect(project.placeScreen(doc, 100, 100, project.findScreen(doc, 'd'))).toEqual({ x: 810, y: 0 })
})
