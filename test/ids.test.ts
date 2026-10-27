import { expect, test } from 'bun:test'
import { copyFileSync, mkdtempSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

process.env.EASEL_HOME = mkdtempSync(join(tmpdir(), 'easel-home-'))

const { ensureScreenIds, findScreen, initProject, invalidateScreens, listScreens, readScreen, writeScreen } = await import('../src/project')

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
