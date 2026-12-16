/**
 * The coding agents Flechita can be added to as an MCP server: where each keeps its MCP
 * configuration, whether Flechita is in it, and adding or removing it there.
 */
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, dirname, isAbsolute, join } from 'node:path'

const HOME = homedir()
const CLI = join(import.meta.dir, 'cli.ts')
const SERVER_NAME = 'flechita'

type Format = 'claude-code' | 'mcpServers' | 'vscode' | 'opencode' | 'codex'

interface AgentDef {
  id: string
  name: string
  kind: 'CLI' | 'App' | 'Editor'
  config: string
  format: Format
  /** Any of these existing means the agent is installed. */
  detect: string[]
  bin?: string
}

const support = process.platform === 'win32' ? process.env.APPDATA || join(HOME, 'AppData', 'Roaming') : join(HOME, 'Library', 'Application Support')
const lib = (...p: string[]) => join(support, ...p)

export const AGENTS: AgentDef[] = [
  { id: 'claude-code', name: 'Claude Code', kind: 'CLI', config: join(HOME, '.claude.json'), format: 'claude-code', detect: [join(HOME, '.claude')], bin: 'claude' },
  { id: 'codex', name: 'Codex', kind: 'CLI', config: join(HOME, '.codex', 'config.toml'), format: 'codex', detect: [join(HOME, '.codex')], bin: 'codex' },
  { id: 'opencode', name: 'OpenCode', kind: 'CLI', config: join(HOME, '.config', 'opencode', 'opencode.json'), format: 'opencode', detect: [join(HOME, '.config', 'opencode')], bin: 'opencode' },
  { id: 'gemini', name: 'Gemini CLI', kind: 'CLI', config: join(HOME, '.gemini', 'settings.json'), format: 'mcpServers', detect: [join(HOME, '.gemini', 'settings.json')], bin: 'gemini' },
  { id: 'cursor', name: 'Cursor', kind: 'Editor', config: join(HOME, '.cursor', 'mcp.json'), format: 'mcpServers', detect: [join(HOME, '.cursor'), '/Applications/Cursor.app'] },
  { id: 'claude-desktop', name: 'Claude Desktop', kind: 'App', config: lib('Claude', 'claude_desktop_config.json'), format: 'mcpServers', detect: ['/Applications/Claude.app', lib('Claude')] },
  { id: 'antigravity', name: 'Antigravity', kind: 'Editor', config: join(HOME, '.gemini', 'antigravity', 'mcp_config.json'), format: 'mcpServers', detect: [join(HOME, '.gemini', 'antigravity'), '/Applications/Antigravity.app'] },
  { id: 'windsurf', name: 'Windsurf', kind: 'Editor', config: join(HOME, '.codeium', 'windsurf', 'mcp_config.json'), format: 'mcpServers', detect: [join(HOME, '.codeium', 'windsurf'), '/Applications/Windsurf.app'] },
  { id: 'vscode', name: 'VS Code', kind: 'Editor', config: lib('Code', 'User', 'mcp.json'), format: 'vscode', detect: ['/Applications/Visual Studio Code.app', lib('Code', 'User')] },
  { id: 'kiro', name: 'Kiro', kind: 'Editor', config: join(HOME, '.kiro', 'settings', 'mcp.json'), format: 'mcpServers', detect: [join(HOME, '.kiro'), '/Applications/Kiro.app'] }
]

/** The command that runs Flechita's MCP server, tagged with the agent so usage knows who called. */
export function mcpCommand(agent?: string): { command: string; args: string[] } {
  const args = ['mcp', ...(agent ? ['--agent', agent] : [])]
  // Point agents at the portable executable, not a version-specific extraction folder.
  const exe = process.platform === 'win32' && (process.env.FLECHITA_WINDOWS_APP || process.env.EASEL_WINDOWS_APP)
  return exe ? { command: exe, args } : { command: process.execPath, args: [CLI, ...args] }
}

// The login service starts with a bare PATH, so look where package managers put commands too.
const SEARCH_PATH = [
  ...(process.env.PATH ?? '').split(delimiter),
  '/opt/homebrew/bin',
  '/usr/local/bin',
  join(HOME, '.bun', 'bin'),
  join(HOME, '.local', 'bin'),
  join(HOME, 'Library', 'pnpm'),
  join(HOME, '.npm-global', 'bin'),
  join(HOME, '.volta', 'bin'),
  join(HOME, '.claude', 'local')
].filter((d, i, all) => d && all.indexOf(d) === i)

function which(bin: string): string {
  if (process.platform === 'win32') return Bun.which(bin, { PATH: SEARCH_PATH.join(delimiter) }) ?? ''
  for (const dir of SEARCH_PATH) if (existsSync(join(dir, bin))) return join(dir, bin)
  return ''
}

const childEnv = () => ({ ...process.env, PATH: SEARCH_PATH.join(delimiter) })

export interface AgentStatus {
  id: string
  name: string
  kind: string
  installed: boolean
  /** Flechita is in its configuration. */
  configured: boolean
  /** It is, but the command it runs no longer exists. */
  broken: boolean
  /** Flechita can change this configuration (false for files it can't parse, e.g. JSON with comments). */
  editable: boolean
  config: string
  problem?: string
}

type Entry = { command?: string | string[]; args?: string[] } | undefined

function readJson(path: string): { data: Record<string, any>; ok: boolean } {
  if (!existsSync(path)) return { data: {}, ok: true }
  const source = readFileSync(path, 'utf8')
  if (!source.trim()) return { data: {}, ok: true }
  try {
    return { data: JSON.parse(source), ok: true }
  } catch {
    return { data: {}, ok: false }
  }
}

function configPath(def: AgentDef) {
  if (def.format === 'opencode' && !existsSync(def.config) && existsSync(def.config.replace(/\.json$/, '.jsonc'))) return def.config.replace(/\.json$/, '.jsonc')
  return def.config
}

type ServerKey = 'flechita' | 'easel'

function codexKey(header: string): string | undefined {
  return /^\[mcp_servers\.("?)(flechita|easel)\1(?:\.[^\]]+)?\]$/.exec(header.trim())?.[2]
}

function readEntry(def: AgentDef, key: ServerKey): { entry: Entry; ok: boolean } {
  const path = configPath(def)
  if (def.format === 'codex') {
    if (!existsSync(path)) return { entry: undefined, ok: true }
    const lines = readFileSync(path, 'utf8').split(/\r?\n/)
    const start = lines.findIndex((line) => [`[mcp_servers.${key}]`, `[mcp_servers."${key}"]`].includes(line.trim()))
    if (start < 0) return { entry: undefined, ok: true }
    const entry: { command?: string; args?: string[] } = {}
    for (const line of lines.slice(start + 1)) {
      if (line.startsWith('[')) break
      const m = /^\s*(command|args)\s*=\s*(.+)$/.exec(line)
      if (!m) continue
      try {
        entry[m[1] as 'command'] = JSON.parse(m[2]!.replace(/,\s*\]$/, ']').replace(/'/g, '"'))
      } catch {}
    }
    return { entry, ok: true }
  }
  const { data, ok } = readJson(path)
  const servers = def.format === 'vscode' ? data.servers : def.format === 'opencode' ? data.mcp : data.mcpServers
  return { entry: servers?.[key], ok }
}

function entryCommand(entry: Entry): string | undefined {
  if (!entry) return undefined
  return Array.isArray(entry.command) ? entry.command[0] : entry.command
}

// Only claim an old registration if it actually starts our CLI. Other projects also use that name.
function registration(def: AgentDef) {
  const current = readEntry(def, SERVER_NAME)
  if (current.ok && !current.entry) {
    const { entry } = readEntry(def, 'easel')
    const command = entryCommand(entry)
    const args = Array.isArray(entry?.command) ? entry.command.slice(1) : entry?.args
    if (command && Array.isArray(args) && args.includes('mcp')) {
      const mac = args.some((arg) => typeof arg === 'string' && arg.endsWith('/Easel.app/Contents/Resources/runtime/src/cli.ts'))
      const windows = /[\\/]Easel\.exe$/i.test(command)
      if (args.includes(CLI) || mac || windows) return { key: 'easel', entry, ok: true }
    }
  }
  return { key: SERVER_NAME, ...current }
}

export function agentStatuses(): AgentStatus[] {
  return AGENTS.map((def) => {
    const { entry, ok } = registration(def)
    const command = entryCommand(entry)
    const installed = def.detect.some(existsSync) || existsSync(configPath(def)) || (def.bin ? !!which(def.bin) : false)
    const editable = ok && (def.format !== 'claude-code' || (def.bin ? !!which(def.bin) : false))
    return {
      id: def.id,
      name: def.name,
      kind: def.kind,
      installed,
      configured: !!entry,
      broken: !!command && isAbsolute(command) && !existsSync(command),
      editable,
      config: configPath(def),
      problem: ok ? undefined : `${configPath(def)} isn't plain JSON (comments?), so Flechita won't rewrite it. Add Flechita by hand.`
    }
  })
}

function backup(path: string) {
  if (existsSync(path)) copyFileSync(path, `${path}.flechita-backup`)
}

function writeJson(path: string, data: unknown) {
  mkdirSync(dirname(path), { recursive: true })
  backup(path)
  writeFileSync(path, `${JSON.stringify(data, null, 2)}\n`)
}

/** Adds Flechita to an agent's MCP configuration, or removes it. */
export function setAgent(id: string, enabled: boolean): void {
  const def = AGENTS.find((a) => a.id === id)
  if (!def) throw new Error(`Unknown agent ${id}`)
  const { command, args } = mcpCommand(def.id)
  const previous = registration(def).key
  const path = configPath(def)

  if (def.format === 'claude-code') {
    const claude = which('claude')
    if (!claude) throw new Error('The `claude` command is not installed.')
    // Changing ~/.claude.json directly races a running Claude Code; its CLI does it safely.
    spawnSync(claude, ['mcp', 'remove', '--scope', 'user', previous], { encoding: 'utf8', env: childEnv() })
    if (enabled) {
      const r = spawnSync(claude, ['mcp', 'add', '--scope', 'user', SERVER_NAME, '--', command, ...args], { encoding: 'utf8', env: childEnv() })
      if (r.status !== 0) throw new Error(r.stderr.trim() || 'claude mcp add failed')
    }
    return
  }

  if (def.format === 'codex') {
    const lines = existsSync(path) ? readFileSync(path, 'utf8').split(/\r?\n/) : []
    const kept: string[] = []
    let skipping = false
    for (const line of lines) {
      if (line.trimStart().startsWith('[')) skipping = codexKey(line) === previous
      if (!skipping) kept.push(line)
    }
    while (kept.length && !kept[kept.length - 1]!.trim()) kept.pop()
    if (enabled) kept.push('', `[mcp_servers.${SERVER_NAME}]`, `command = ${JSON.stringify(command)}`, `args = ${JSON.stringify(args)}`)
    mkdirSync(dirname(path), { recursive: true })
    backup(path)
    writeFileSync(path, `${kept.join('\n').replace(/^\n+/, '')}\n`)
    return
  }

  const { data, ok } = readJson(path)
  if (!ok) throw new Error(`${path} isn't plain JSON, so Flechita won't rewrite it.`)
  const key = def.format === 'vscode' ? 'servers' : def.format === 'opencode' ? 'mcp' : 'mcpServers'
  const servers = { ...(data[key] ?? {}) }
  delete servers[previous]
  if (enabled) {
    servers[SERVER_NAME] =
      def.format === 'opencode'
        ? { type: 'local', command: [command, ...args], enabled: true }
        : def.format === 'vscode'
          ? { type: 'stdio', command, args }
          : { command, args }
  }
  writeJson(path, { ...data, [key]: servers })
}

/** The snippet for any other MCP client. */
export function genericConfig(): string {
  return JSON.stringify({ mcpServers: { [SERVER_NAME]: mcpCommand() } }, null, 2)
}
