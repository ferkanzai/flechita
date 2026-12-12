import { expect, test } from 'bun:test'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

process.env.EASEL_HOME = mkdtempSync(join(tmpdir(), 'easel-home-'))
process.env.EASEL_WARM = '0'
const { findScreen, initProject, writeScreen } = await import('../src/project')
const { listChanges, readVersion } = await import('../src/history')
const { worktreeChanges, worktreeCopies } = await import('../src/worktrees')

const meta = { id: 'bbb222', name: 'Home', x: 0, y: 0, width: 320, height: 200 }
const file = 'start/home.html'

test('screen references and Git comparisons use the same file across path conventions', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'easel git-'))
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
  expect(worktreeChanges(copy!, git('rev-parse', 'HEAD')).changes[0]?.file).toBe(file)
})

test('open a repository, serve an asset and receive nested screen edits with URL separators', async () => {
  const { startServer } = await import('../src/server')
  const repo = mkdtempSync(join(tmpdir(), 'easel files-'))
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
    await reader.read()
    writeScreen(project, file, meta, '<div>After</div>')
    let messages = ''
    while (!messages.includes('screens/start/home.html')) {
      const { done, value } = await reader.read()
      if (done) break
      messages += new TextDecoder().decode(value)
    }
    expect(messages).toContain('screens/start/home.html')
    await reader.cancel()
  } finally {
    server.stop(true)
  }
})
