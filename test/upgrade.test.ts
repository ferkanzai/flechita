import { afterEach, expect, test } from 'bun:test'
import { AGENTS, agentStatuses, genericConfig, mcpCommand, setAgent } from '../src/agents'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  canonical, documentName, documentPath, findDocuments, findScreen, loadProject,
  parseScreen, profileDir, projectId, readScreen, writeScreen
} from '../src/project'

const scratch: string[] = []
function temporaryDirectory() {
  const dir = mkdtempSync(join(tmpdir(), 'flechita-upgrade-'))
  scratch.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true })
})

test('new profiles use Flechita and an existing profile stays at its original path', () => {
  const home = temporaryDirectory()
  const old = join(home, '.easel')
  const current = join(home, '.flechita')
  expect(profileDir(home)).toBe(current)
  mkdirSync(old)
  expect(profileDir(home)).toBe(current) // An unrelated directory is insufficient.
  writeFileSync(join(old, 'recents.json'), '[]')
  expect(profileDir(home)).toBe(old)
  expect(existsSync(current)).toBe(false)
  mkdirSync(current)
  expect(profileDir(home)).toBe(current)
})

test('both document formats retain their path, screen ID, element ID and link after editing', () => {
  const repo = temporaryDirectory()
  const design = join(repo, 'design')
  const path = (ext: string) => join(design, 'notes.' + ext)
  expect(documentPath(design, 'notes')).toBe(path('flechita'))
  for (const format of ['easel', 'flechita']) {
    const dir = path(format)
    const file = 'app/detail.html'
    const screen = join(dir, 'screens', file)
    mkdirSync(join(dir, 'screens', 'app'), { recursive: true })
    writeFileSync(join(dir, 'manifest.json'), '{"name":"Notes"}\n')
    const body = '<button data-id="share-note" data-goto="shr402">Share</button>\n'
    const header = '{"id":"ntd402","name":"Note","x":0,"y":0,"width":402,"height":874}'
    writeFileSync(screen, '<!-- ' + format + ' ' + header + ' -->\n' + body)
    expect(documentName(dir)).toBe('notes')
    expect(documentPath(design, 'notes')).toBe(dir)
    expect(findDocuments(join(dir, 'screens', 'app'))).toEqual([canonical(dir)])
    const project = loadProject(dir)
    const original = readScreen(project, findScreen(project, 'ntd402')!)
    expect(original.body).toBe(body)
    writeScreen(project, file, original.meta, body.replace('Share', 'Preview'))
    const saved = readFileSync(screen, 'utf8')
    expect(saved).toStartWith('<!-- ' + format + ' ')
    expect(parseScreen(saved).meta.id).toBe('ntd402')
    expect(parseScreen(saved).body).toBe(body.replace('Share', 'Preview'))
    expect(project.id).toBe(projectId(dir))
  }
  expect(findDocuments(repo)).toEqual([canonical(path('easel')), canonical(path('flechita'))])
})

test('old agent registrations work without claiming unrelated servers of the same name', () => {
  const home = temporaryDirectory()
  const fixtures = AGENTS.filter((a) => a.id === 'codex' || a.id === 'cursor')
    .map((a) => ({ ...a, config: join(home, a.id), detect: [home] }))
  const original = AGENTS.splice(0, AGENTS.length, ...fixtures)
  try {
    const codex = join(home, 'codex')
    const cursor = join(home, 'cursor')
    const cmd = mcpCommand('codex')
    const other = { command: 'unrelated', args: ['mcp'] }
    const toml = [
      '[mcp_servers."easel"]', 'command = ' + JSON.stringify(cmd.command), 'args = ' + JSON.stringify(cmd.args),
      '[mcp_servers.easel.env]', 'EXAMPLE = "yes"', '[mcp_servers.keep]', 'command = "keep"', ''
    ].join('\n')
    writeFileSync(codex, toml)
    writeFileSync(cursor, JSON.stringify({ mcpServers: { easel: other } }))
    expect(agentStatuses().map((a) => a.configured)).toEqual([true, false])
    expect(readFileSync(codex, 'utf8')).toBe(toml)
    expect(Object.keys(JSON.parse(genericConfig()).mcpServers)).toEqual(['flechita'])
    setAgent('codex', false)
    expect(readFileSync(codex, 'utf8')).toBe('[mcp_servers.keep]\ncommand = "keep"\n')
    setAgent('codex', true)
    expect(readFileSync(codex, 'utf8')).toContain('[mcp_servers.flechita]')
    setAgent('cursor', true)
    expect(JSON.parse(readFileSync(cursor, 'utf8')).mcpServers.easel).toEqual(other)
    expect(agentStatuses().map((a) => a.configured)).toEqual([true, true])
  } finally {
    AGENTS.splice(0, AGENTS.length, ...original)
  }
})
