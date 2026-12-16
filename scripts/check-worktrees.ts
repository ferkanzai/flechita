/** Exercise the Changes sidebar in a disposable repository with two linked checkouts. */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Page } from 'playwright-core'

export async function checkWorktrees(page: Page, origin: string, home: string, picture: (page: Page, name: string) => Promise<void>) {
  const main = join(home, 'Field notes')
  const copy = join(home, '01 wording')
  const privacy = join(home, '02 location')
  const doc = join('design', 'field-notes.flechita')
  const file = 'app/note-detail-402.html'
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')))
  // Git for Windows rejects Node's null device path as a config file.
  const config = join(home, 'empty.gitconfig')
  writeFileSync(config, '')
  const git = (cwd: string, ...args: string[]) => execFileSync('git', args, {
    cwd, encoding: 'utf8', env: { ...env, GIT_CONFIG_GLOBAL: config, GIT_CONFIG_NOSYSTEM: '1' }
  }).trim()
  const commit = (cwd: string, message: string) =>
    git(cwd, '-c', 'user.name=Demo', '-c', 'user.email=demo@example.com', '-c', 'commit.gpgsign=false', 'commit', '-qm', message)
  const edit = (cwd: string, screen: string, from: string, to: string) => {
    const path = join(cwd, doc, 'screens', screen)
    const source = readFileSync(path, 'utf8')
    assert(source.includes(from))
    writeFileSync(path, source.replace(from, to))
  }
  mkdirSync(main)
  cpSync(join(import.meta.dir, '../examples/sample.flechita'), join(main, doc), { recursive: true })
  git(main, 'init', '-q', '-b', 'main')
  git(main, 'add', 'design')
  commit(main, 'Start with Field notes')
  const base = git(main, 'rev-parse', 'HEAD')
  git(main, 'worktree', 'add', '-q', '-b', 'share-copy', copy)
  git(main, 'worktree', 'add', '-q', '-b', 'privacy-note', privacy)
  edit(copy, file, '>Share sighting<', '>Preview sharing options<')
  git(copy, 'add', 'design')
  commit(copy, 'Clarify the next step')
  edit(privacy, 'app/share-402.html', 'Share the location?', 'Show Acacia Ridge?')
  edit(main, file, '>Share sighting<', '>Share a link<')

  const open = async (dir: string) => {
    const res = await fetch(origin + '/api/open', { method: 'POST', body: JSON.stringify({ path: join(dir, doc) }) })
    assert(res.ok)
    return (await res.json() as { id: string }).id
  }
  const id = await open(main)
  const other = await open(copy)
  const second = await open(privacy)
  const projects = await (await fetch(origin + '/api/projects')).json() as { id: string; copies: string[] }[]
  const copies = projects.find((p) => p.id === id)?.copies
  if (copies?.length !== 2) {
    // Keep diagnostics scoped to the disposable fixture, including path aliases on Windows.
    const { loadProject } = await import('../src/project')
    const { familyKey, gitRepo } = await import('../src/worktrees')
    for (const root of [main, copy, privacy]) {
      const project = loadProject(join(root, doc))
      console.error('Worktree grouping', project.id, familyKey(project), gitRepo(project.dir))
    }
  }
  assert.deepEqual(copies?.sort(), [other, second].sort())
  assert(!projects.some((p) => p.id === other || p.id === second))

  // The prompt is marked as seen only in this test's temporary Flechita home.
  await fetch(origin + '/api/background', { method: 'POST', body: JSON.stringify({ on: null }) })
  await page.goto(origin + '/#' + id)
  await page.locator('#toggle-panel').click() // Keep the temporary document path out of captures.
  await page.locator('#panel').waitFor({ state: 'hidden' })
  await page.locator('#zoom').click() // Fit all three screens after closing the inspector.
  await page.locator('[data-side="changes"]').click()
  const group = (name: string) => page.locator('.worktree').filter({ has: page.getByText(name, { exact: true }) })
  const share = group('share-copy')
  await share.locator('[data-wt-file="app/note-detail-402.html"]').waitFor()
  await group('privacy-note').locator('[data-wt-file="app/share-402.html"]').waitFor()
  await page.getByText('Changed here', { exact: true }).waitFor()
  const canvasReady = () => page.waitForFunction(() => document.querySelectorAll('.card:not(.placeholder)').length === 3)
  await canvasReady()
  await page.locator('.worktree img').evaluateAll(async imgs => Promise.all(imgs.map(img => (img as HTMLImageElement).decode())))
  await page.mouse.move(0, 0)
  await picture(page, 'worktrees')
  await share.locator('[data-wt-file]').click()
  const version = page.locator('#compare-version')
  const before = page.locator('#cmp-before')
  const after = page.locator('#cmp-after')
  const ready = async () => {
    await page.locator('#compare-summary').filter({ hasText: '1 changed area' }).waitFor()
    await page.locator('#cmp-after[src*="size=x"]').waitFor()
    await page.locator('#compare img').evaluateAll(async imgs => Promise.all(imgs.map(img => (img as HTMLImageElement).decode())))
  }
  const url = async (img: typeof before) => new URL((await img.getAttribute('src'))!, origin)
  await ready()
  assert.equal((await url(before)).searchParams.get('version'), 'git:' + base)
  assert.equal((await url(after)).pathname, '/p/' + other + '/thumb')
  await page.getByRole('button', { name: 'Side by side' }).click()
  await picture(page, 'worktree-side')
  await page.getByRole('button', { name: 'Swipe' }).click()
  const slider = page.getByRole('slider', { name: 'Swipe between versions' })
  await slider.press('Home')
  assert.match(await page.locator('#cmp-swipe').evaluate(el => el.style.clipPath), /100%/)
  await slider.press('End')
  assert.doesNotMatch(await page.locator('#cmp-swipe').evaluate(el => el.style.clipPath), /100%/)
  await slider.fill('45')
  await picture(page, 'worktree-swipe')
  await page.getByRole('button', { name: 'Highlight' }).click()
  await page.locator('#cmp-diff').waitFor()
  await picture(page, 'worktree-highlight')
  await version.selectOption({ label: 'This copy now' })
  await ready()
  assert.equal((await url(before)).pathname, '/p/' + id + '/thumb')
  assert(!(await url(before)).searchParams.has('version'))
  assert.equal((await url(after)).pathname, '/p/' + other + '/thumb')
  await page.getByRole('button', { name: 'Side by side' }).click()
  await picture(page, 'worktree-here')
  await page.keyboard.press('Escape')
  await share.getByRole('button', { name: 'Open' }).click()
  await page.locator('.tab.active .tab-branch').filter({ hasText: 'share-copy' }).waitFor()
  await canvasReady()
  await page.mouse.move(0, 0)
  await picture(page, 'worktree-tab')
  const card = page.locator('.card[data-file="app/note-detail-402.html"]')
  await card.click() // A zoomed-out card becomes live when selected.
  await card.frameLocator('iframe').getByRole('button', { name: 'Preview sharing options' }).waitFor()
  await page.locator('[data-side="changes"]').click()
  await group('privacy-note').locator('[data-wt-file="app/share-402.html"]').click()
  await version.selectOption({ label: 'share-copy now' })
  await page.locator('#cmp-after[src*="size=x"]').waitFor()
  assert.equal((await url(before)).pathname, '/p/' + other + '/thumb')
  assert(!(await url(before)).searchParams.has('version'))
  assert.equal((await url(after)).pathname, '/p/' + second + '/thumb')
  assert.equal(git(main, 'branch', '--show-current'), 'main')
  assert.equal(git(main, 'rev-parse', 'HEAD'), base)
  assert(readFileSync(join(main, doc, 'screens', file), 'utf8').includes('>Share a link<'))
  console.log('Verified worktree grouping, committed and uncommitted edits, both baselines, all three comparison modes and opening a branch tab.')
  return { main: join(main, doc), branch: join(copy, doc) }
}
