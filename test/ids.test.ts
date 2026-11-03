import { expect, test } from 'bun:test'
import { copyFileSync, mkdtempSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

process.env.EASEL_HOME = mkdtempSync(join(tmpdir(), 'easel-home-'))

const { elementIn, ensureScreenIds, findScreen, initProject, invalidateScreens, listScreens, ownElementIds, readScreen, writeScreen } = await import('../src/project')

test('copied and header-less screens get ids of their own; # prefixes still find screens', () => {
  const project = initProject(mkdtempSync(join(tmpdir(), 'easel-ids-')), 'Ids')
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
  const project = initProject(mkdtempSync(join(tmpdir(), 'easel-ids-')), 'Elements')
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
  const project = initProject(mkdtempSync(join(tmpdir(), 'easel-ids-')), 'Copies')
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
