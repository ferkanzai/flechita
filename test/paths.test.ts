import { expect, test } from 'bun:test'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

process.env.FLECHITA_HOME = mkdtempSync(join(tmpdir(), 'flechita-home-'))
process.env.FLECHITA_WARM = '0'
const { findScreen, initProject, loadProject, writeScreen } = await import('../src/project')
const { listChanges, readVersion } = await import('../src/history')
const { familyKey, gitRepo, mainCopy, worktreeChanges, worktreeCopies, worktreeLabel } = await import('../src/worktrees')

const meta = { id: 'bbb222', name: 'Home', x: 0, y: 0, width: 320, height: 200 }
const file = 'start/home.html'

test('screen references and Git comparisons use the same file across path conventions', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'flechita git-'))
  const git = (...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()
  git('init', '-q')
  const project = initProject(join(cwd, 'design'), 'Test')
  writeScreen(project, file, meta, '<div>Before</div>')
  git('add', '.')
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'Initial')
  writeScreen(project, file, meta, '<div>After</div>')
  expect(findScreen(project, 'start\\home.html')?.file).toBe(file)
  expect(listChanges(project)[0]?.status).toBe('modified')
  expect(readVersion(project, file, 'git:HEAD')?.body).toContain('Before')
  const [copy] = worktreeCopies(project)
  expect((await worktreeChanges(copy!, git('rev-parse', 'HEAD'))).changes[0]?.file).toBe(file)
})

test('parallel worktree reviews keep new, deleted and shared files with their own branch', async () => {
  const root = mkdtempSync(join(tmpdir(), 'flechita reviews-'))
  const cwd = join(root, 'main checkout')
  const git = (...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()
  try {
    const project = initProject(join(cwd, 'design'), 'Test')
    writeScreen(project, file, meta, '<div>Original</div>')
    git('init', '-q')
    git('add', 'design')
    git('-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'Initial')
    const head = git('rev-parse', 'HEAD')
    const other = join(root, 'edited copy')
    git('worktree', 'add', '-q', '-b', 'edited', other)
    const dir = join(other, 'design', 'test.flechita')
    const branch = loadProject(dir)
    expect(gitRepo(branch.dir)?.common).toBe(gitRepo(project.dir)?.common)
    expect(familyKey(branch)).toBe(familyKey(project))
    const primary = mainCopy(branch)
    expect(primary?.dir).toBe(project.dir)
    expect(primary?.id).toBe(project.id)
    const alias = join(root, 'same checkout')
    symlinkSync(cwd, alias, process.platform === 'win32' ? 'junction' : 'dir')
    expect(loadProject(join(alias, 'design', 'test.flechita')).id).toBe(project.id)
    expect(worktreeLabel(project)).toBeNull()
    expect(worktreeLabel(branch)).toBe('edited')
    rmSync(join(dir, 'screens', file))
    writeFileSync(join(dir, 'screens', 'new.html'), '<div>New</div>')
    writeFileSync(join(dir, 'tokens.css'), ':root{--accent:red}')
    const [main, linked] = worktreeCopies(project)
    expect(main?.id).toBe(project.id)
    expect(linked?.id).toBe(branch.id)
    const copies = [main!, linked!, main!, linked!, main!, linked!]
    const results = await Promise.all(copies.map((copy) => worktreeChanges(copy, head)))
    for (const [i, result] of results.entries()) {
      expect(result.id).toBe(copies[i]!.id)
      expect(result.base).toBe(head)
      if (result.main) {
        expect(result.changes).toEqual([])
        expect(result.other).toEqual([])
      } else {
        expect(result.changes.map((c) => [c.status, c.file])).toEqual([['new', 'new.html'], ['deleted', file]])
        expect(result.other).toEqual(['tokens.css'])
      }
    }
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('open a repository, serve an asset and receive nested screen edits with URL separators', async () => {
  const { startServer } = await import('../src/server')
  const repo = mkdtempSync(join(tmpdir(), 'flechita files-'))
  const project = initProject(join(repo, 'design'), 'Test')
  writeScreen(project, file, meta, '<div>Before</div>')
  writeFileSync(join(repo, 'design', 'example.txt'), 'asset')
  const server = startServer(0)
  const origin = `http://127.0.0.1:${server.port}`
  const base = `${origin}/p/${project.id}`
  try {
    const opened = await fetch(origin + '/api/open', { method: 'POST', body: JSON.stringify({ path: repo }) })
    expect(await opened.json()).toMatchObject({ id: project.id })
    expect(await (await fetch(base + '/files/example.txt')).text()).toBe('asset')
    const events = await fetch(base + '/events', { signal: AbortSignal.timeout(4000) })
    const reader = events.body!.getReader()
    async function waitForFile(path: string) {
      let messages = ''
      while (!messages.includes(path)) {
        const { done, value } = await reader.read()
        if (done) break
        messages += new TextDecoder().decode(value)
      }
      expect(messages).toContain(path)
    }
    // The SSE hello can arrive before macOS starts delivering filesystem events.
    // Establish readiness with the fixture asset, then make the screen edit once.
    const probe = () => writeFileSync(join(project.dir, 'example.txt'), String(Date.now()))
    const retry = setInterval(probe, 500)
    try {
      probe()
      await waitForFile('example.txt')
    } finally {
      clearInterval(retry)
    }
    writeScreen(project, file, meta, '<div>After</div>')
    await waitForFile('screens/start/home.html')
    await reader.cancel()
  } finally {
    server.stop(true)
  }
})
