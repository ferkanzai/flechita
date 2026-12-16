import { expect, test } from 'bun:test'
import { existsSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

process.env.FLECHITA_HOME = mkdtempSync(join(tmpdir(), 'flechita-home-'))

const { createPage, initProject, listPages, loadProject } = await import('../src/project')

test('an empty page lives in the manifest alone, as it would in a fresh checkout', () => {
  const project = initProject(mkdtempSync(join(tmpdir(), 'flechita-pages-')), 'Pages')
  const page = createPage(project, 'Theme — Campo')
  expect(existsSync(join(project.dir, 'screens', page.dir))).toBe(false)
  expect(listPages(loadProject(project.dir)).map((p) => p.name)).toContain('Theme — Campo')
})
