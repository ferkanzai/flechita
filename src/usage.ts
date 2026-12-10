/**
 * Usage stats, kept on this machine only: each MCP session (which agent, from where) and each tool
 * call it makes. The MCP processes write; the server reads for the viewer's Usage settings.
 */
import { Database } from 'bun:sqlite'
import { mkdirSync } from 'node:fs'
import { basename, join } from 'node:path'

import { EASEL_HOME, isDocument, loadProject } from './project'

export const USAGE_DB = join(EASEL_HOME, 'usage.db')

let db: Database | undefined

function open(): Database {
  if (db) return db
  mkdirSync(EASEL_HOME, { recursive: true })
  db = new Database(USAGE_DB, { create: true })
  db.exec('PRAGMA journal_mode = WAL')
  db.exec('PRAGMA busy_timeout = 2000')
  db.exec(`
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      pid INTEGER NOT NULL,
      agent TEXT NOT NULL,
      client TEXT,
      client_version TEXT,
      cwd TEXT,
      started INTEGER NOT NULL,
      ended INTEGER
    );
    CREATE TABLE IF NOT EXISTS calls (
      id INTEGER PRIMARY KEY,
      at INTEGER NOT NULL,
      session TEXT,
      agent TEXT NOT NULL,
      tool TEXT NOT NULL,
      project TEXT,
      ms INTEGER NOT NULL,
      ok INTEGER NOT NULL,
      error TEXT
    );
    CREATE INDEX IF NOT EXISTS calls_at ON calls(at);
  `)
  return db
}

/** Stats must never get in an agent's way: failures to record are ignored. */
function quietly(fn: () => void) {
  try {
    fn()
  } catch {}
}

export interface SessionStart {
  id: string
  agent: string
  client?: string
  clientVersion?: string
  cwd: string
}

export function startSession(s: SessionStart) {
  quietly(() =>
    open()
      .query('INSERT OR REPLACE INTO sessions (id, pid, agent, client, client_version, cwd, started) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(s.id, process.pid, s.agent, s.client ?? null, s.clientVersion ?? null, s.cwd, Date.now())
  )
}

export function endSession(id: string) {
  quietly(() => open().query('UPDATE sessions SET ended = ? WHERE id = ? AND ended IS NULL').run(Date.now(), id))
}

export interface CallRecord {
  session: string
  agent: string
  tool: string
  project?: string
  ms: number
  ok: boolean
  error?: string
}

export function recordCall(c: CallRecord) {
  quietly(() =>
    open()
      .query('INSERT INTO calls (at, session, agent, tool, project, ms, ok, error) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(Date.now(), c.session, c.agent, c.tool, c.project ?? null, Math.round(c.ms), c.ok ? 1 : 0, c.error?.slice(0, 300) ?? null)
  )
}

/** The agent an MCP client is, from the name it gives when it connects. */
export function agentFromClient(name: string | undefined): string {
  const n = (name ?? '').toLowerCase()
  const known: [string, string][] = [
    ['claude-code', 'claude-code'],
    ['claude-ai', 'claude-desktop'],
    ['claude', 'claude-code'],
    ['codex', 'codex'],
    ['opencode', 'opencode'],
    ['antigravity', 'antigravity'],
    ['gemini', 'gemini'],
    ['cursor', 'cursor'],
    ['windsurf', 'windsurf'],
    ['visual studio code', 'vscode'],
    ['vscode', 'vscode'],
    ['kiro', 'kiro']
  ]
  return known.find(([needle]) => n.includes(needle))?.[1] ?? (n || 'unknown')
}

function alive(pid: number) {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

export interface LiveSession {
  id: string
  agent: string
  client: string | null
  cwd: string
  started: number
}

/** MCP sessions running now. Sessions whose process is gone are closed on the way. */
export function liveSessions(): LiveSession[] {
  try {
    const rows = open().query('SELECT id, pid, agent, client, cwd, started FROM sessions WHERE ended IS NULL').all() as (LiveSession & { pid: number })[]
    const live: LiveSession[] = []
    for (const r of rows) {
      if (alive(r.pid)) live.push({ id: r.id, agent: r.agent, client: r.client, cwd: r.cwd, started: r.started })
      else endSession(r.id)
    }
    return live
  } catch {
    return []
  }
}

/** When an agent last called a tool on each document, by its folder (for cache cleanup). */
export function documentActivity(): Map<string, number> {
  try {
    const rows = open().query('SELECT project, MAX(at) AS at FROM calls WHERE project IS NOT NULL GROUP BY project').all() as { project: string; at: number }[]
    return new Map(rows.map((r) => [r.project, r.at]))
  } catch {
    return new Map()
  }
}

function projectName(dir: string | null): string {
  if (!dir) return '(no document)'
  try {
    if (isDocument(dir)) return loadProject(dir).config.name
  } catch {}
  return basename(dir).replace(/\.easel$/, '')
}

function percentile(sorted: number[], p: number) {
  if (sorted.length === 0) return 0
  return sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * p))]!
}

/** Everything the Usage settings show, for the last `days` days (all time when null). */
export function usageReport(days: number | null) {
  const d = open()
  const since = days ? Date.now() - days * 86_400_000 : 0
  const calls = d
    .query('SELECT at, session, agent, tool, project, ms, ok, error FROM calls WHERE at >= ? ORDER BY at')
    .all(since) as { at: number; session: string; agent: string; tool: string; project: string | null; ms: number; ok: number; error: string | null }[]
  const first = (d.query('SELECT MIN(at) AS at FROM calls').get() as { at: number | null }).at
  const sessionCount = (d.query('SELECT COUNT(*) AS n FROM sessions WHERE started >= ?').get(since) as { n: number }).n
  const clients = d.query('SELECT agent, client, client_version AS version, COUNT(*) AS sessions, MAX(started) AS last FROM sessions WHERE started >= ? GROUP BY agent, client ORDER BY sessions DESC').all(since)

  const group = <K extends string>(key: (c: (typeof calls)[number]) => K) => {
    const map = new Map<K, typeof calls>()
    for (const c of calls) {
      const k = key(c)
      const list = map.get(k)
      if (list) list.push(c)
      else map.set(k, [c])
    }
    return map
  }
  const stats = (list: typeof calls) => {
    const ms = list.map((c) => c.ms).sort((a, b) => a - b)
    return {
      calls: list.length,
      errors: list.filter((c) => !c.ok).length,
      avgMs: Math.round(ms.reduce((a, b) => a + b, 0) / Math.max(1, ms.length)),
      p95Ms: percentile(ms, 0.95),
      last: list[list.length - 1]!.at,
      sessions: new Set(list.map((c) => c.session)).size
    }
  }

  const localDay = (at: number) => {
    const t = new Date(at)
    return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`
  }
  const byDay = [...group((c) => localDay(c.at)).entries()].map(([day, list]) => ({
    day,
    calls: list.length,
    agents: list.reduce<Record<string, number>>((acc, c) => ((acc[c.agent] = (acc[c.agent] ?? 0) + 1), acc), {})
  }))
  const byHour = Array.from({ length: 24 }, () => 0)
  for (const c of calls) byHour[new Date(c.at).getHours()]!++

  // Longest run of consecutive days with any call.
  let streak = 0
  let run = 0
  let prev = 0
  for (const { day } of byDay) {
    const t = new Date(`${day}T12:00:00`).getTime()
    run = prev && Math.round((t - prev) / 86_400_000) === 1 ? run + 1 : 1
    streak = Math.max(streak, run)
    prev = t
  }

  const sorted = <T extends { calls: number }>(rows: T[]) => rows.sort((a, b) => b.calls - a.calls)
  const ms = calls.map((c) => c.ms).sort((a, b) => a - b)
  return {
    since: since || first,
    first,
    totals: {
      calls: calls.length,
      sessions: sessionCount,
      errors: calls.filter((c) => !c.ok).length,
      avgMs: Math.round(ms.reduce((a, b) => a + b, 0) / Math.max(1, ms.length)),
      p95Ms: percentile(ms, 0.95),
      screensCreated: calls.filter((c) => c.ok && (c.tool === 'create_screen' || c.tool === 'duplicate_screen')).length,
      screenshots: calls.filter((c) => c.tool === 'screenshot' || c.tool === 'compare_screen').length,
      documents: new Set(calls.filter((c) => c.project).map((c) => c.project)).size,
      renderSeconds: Math.round(calls.filter((c) => c.tool === 'screenshot' || c.tool === 'compare_screen').reduce((a, c) => a + c.ms, 0) / 1000),
      streak,
      busiestDay: byDay.reduce<{ day: string; calls: number } | null>((best, d) => (!best || d.calls > best.calls ? { day: d.day, calls: d.calls } : best), null)
    },
    byDay,
    byHour,
    byAgent: sorted([...group((c) => c.agent).entries()].map(([agent, list]) => ({ agent, ...stats(list) }))),
    byProject: sorted(
      [...group((c) => c.project ?? '').entries()].map(([dir, list]) => ({
        dir,
        name: projectName(dir || null),
        agents: [...new Set(list.map((c) => c.agent))],
        ...stats(list)
      }))
    ),
    byTool: sorted([...group((c) => c.tool).entries()].map(([tool, list]) => ({ tool, ...stats(list) }))),
    clients,
    recent: calls
      .slice(-15)
      .reverse()
      .map((c) => ({ at: c.at, agent: c.agent, tool: c.tool, project: c.project ? projectName(c.project) : null, ms: c.ms, ok: !!c.ok, error: c.error }))
  }
}

export type UsageReport = ReturnType<typeof usageReport>

/** Per agent, all time: calls, sessions and when it last called a tool. */
export function agentActivity(): Record<string, { calls: number; sessions: number; last: number | null; client: string | null }> {
  try {
    const d = open()
    const rows = d
      .query(
        `SELECT s.agent AS agent, COUNT(DISTINCT s.id) AS sessions, MAX(s.client) AS client,
           (SELECT COUNT(*) FROM calls c WHERE c.agent = s.agent) AS calls,
           (SELECT MAX(at) FROM calls c WHERE c.agent = s.agent) AS last
         FROM sessions s GROUP BY s.agent`
      )
      .all() as { agent: string; sessions: number; client: string | null; calls: number; last: number | null }[]
    return Object.fromEntries(rows.map(({ agent, ...r }) => [agent, r]))
  } catch {
    return {}
  }
}
