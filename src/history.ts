/**
 * What changed in a document: git (uncommitted edits and recent commits) plus a local history the
 * server keeps of every screen it sees change, so an agent's edits can be compared before anything
 * is committed.
 */
import { gitRelative } from './git-path'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { recordDocument } from './cache'
import { EASEL_HOME, listScreens, parseScreen, screensDir, writeScreen, type Project, type Screen } from './project'

export interface Version {
  /** `local:<ms>` (a snapshot), `git:<rev>` (a revision, e.g. `HEAD` or `<sha>^`). */
  id: string
  label: string
  /** When that version was current, in ms. */
  at: number
  kind: 'local' | 'git'
}

export interface Change {
  file: string
  name: string
  page: string
  mtime: number
  /** From git: not committed yet. */
  status: 'new' | 'modified' | null
  versions: Version[]
  /** The version to compare with by default, if any. */
  base: string | null
  /** The last commit that changed it, e.g. a merged pull request. */
  commit: { sha: string; subject: string; at: number; added: boolean; screens: number } | null
}

const KEEP = 30

// ---------------------------------------------------------------------------
// git

const roots = new Map<string, string | null>()

function git(cwd: string, args: string[]): string | null {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  return result.status === 0 ? result.stdout : null
}

export function gitRoot(project: Project): string | null {
  if (!roots.has(project.dir)) roots.set(project.dir, git(project.dir, ['rev-parse', '--show-toplevel'])?.trim() || null)
  return roots.get(project.dir)!
}

/** Screens with uncommitted changes, by path under screens/. */
function gitStatus(project: Project, root: string): Map<string, 'new' | 'modified'> {
  const out = git(root, ['status', '--porcelain=v1', '-z', '--untracked-files=all', '--', screensDir(project)])
  const status = new Map<string, 'new' | 'modified'>()
  if (!out) return status
  const prefix = gitRelative(root, screensDir(project)) + '/'
  for (const entry of out.split('\0')) {
    if (entry.length < 4) continue
    const code = entry.slice(0, 2)
    const path = entry.slice(3)
    if (!path.startsWith(prefix)) continue
    status.set(path.slice(prefix.length), code.includes('?') || code.includes('A') ? 'new' : 'modified')
  }
  return status
}

interface Commit {
  sha: string
  at: number
  subject: string
  /** Screens it changed, and those it added (no earlier version to compare with). */
  files: string[]
  added: Set<string>
}

/** Recent commits that touched the document's screens. */
function gitLog(project: Project, root: string, count = 40): Commit[] {
  const out = git(root, ['log', `-n${count}`, '--format=%x00%H%x09%ct%x09%s', '--name-status', '--no-renames', '--', screensDir(project)])
  if (!out) return []
  const prefix = gitRelative(root, screensDir(project)) + '/'
  return out
    .split('\0')
    .filter((chunk) => chunk.trim())
    .map((chunk) => {
      const [head, ...lines] = chunk.trim().split('\n')
      const [sha, at, ...subject] = head!.split('\t')
      const files: string[] = []
      const added = new Set<string>()
      for (const line of lines) {
        const [status, path] = line.split('\t')
        if (!path?.startsWith(prefix)) continue
        const file = path.slice(prefix.length)
        files.push(file)
        if (status === 'A') added.add(file)
      }
      return { sha: sha!, at: Number(at) * 1000, subject: subject.join('\t'), files, added }
    })
}

// ---------------------------------------------------------------------------
// Local history

function historyDir(project: Project, file: string) {
  return join(EASEL_HOME, 'cache', project.id, 'history', encodeURIComponent(file))
}

/** Keeps `content` as the version of `file` that was current until now. */
export function snapshot(project: Project, file: string, content: string, at = Date.now()) {
  const dir = historyDir(project, file)
  mkdirSync(dir, { recursive: true })
  recordDocument(project)
  writeFileSync(join(dir, `${at}.html`), content)
  const all = readdirSync(dir).sort()
  for (const old of all.slice(0, Math.max(0, all.length - KEEP))) rmSync(join(dir, old), { force: true })
}

function localVersions(project: Project, file: string): Version[] {
  const dir = historyDir(project, file)
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((f) => f.endsWith('.html'))
    .map((f) => Number(f.replace(/\.html$/, '')))
    .sort((a, b) => b - a)
    .map((at, i) => ({ id: `local:${at}`, at, kind: 'local' as const, label: i === 0 ? 'Before the last edit' : `Edit from ${ago(at)}` }))
}

function ago(ms: number): string {
  const s = Math.max(1, Math.round((Date.now() - ms) / 1000))
  if (s < 60) return `${s}s ago`
  if (s < 3600) return `${Math.round(s / 60)} min ago`
  if (s < 86400) return `${Math.round(s / 3600)} h ago`
  return `${Math.round(s / 86400)} d ago`
}

// ---------------------------------------------------------------------------

/** Screens by most recent change, with the versions each can be compared with. */
export function listChanges(project: Project, limit = 150): Change[] {
  const screens = listScreens(project).sort((a, b) => b.mtime - a.mtime).slice(0, limit)
  const root = gitRoot(project)
  const status = root ? gitStatus(project, root) : new Map()
  const commits = root ? gitLog(project, root) : []
  return screens.map((s) => change(project, s, status.get(s.file) ?? null, commits))
}

function change(project: Project, s: Screen, status: Change['status'], commits: Commit[]): Change {
  const versions: Version[] = [...localVersions(project, s.file)]
  if (status === 'modified') versions.push({ id: 'git:HEAD', label: 'Last commit', at: commits[0]?.at ?? 0, kind: 'git' })
  for (const c of commits.filter((c) => c.files.includes(s.file) && !c.added.has(s.file)).slice(0, 10)) {
    versions.push({ id: `git:${c.sha}^`, label: `Before “${c.subject.slice(0, 60)}”`, at: c.at, kind: 'git' })
  }
  versions.sort((a, b) => b.at - a.at)
  // Default: what the latest change replaced.
  const base = versions[0]?.id ?? null
  const last = commits.find((c) => c.files.includes(s.file))
  const commit = last ? { sha: last.sha, subject: last.subject, at: last.at, added: last.added.has(s.file), screens: last.files.length } : null
  return { file: s.file, name: s.name, page: s.page, mtime: s.mtime, status, versions, base, commit }
}

/** The markup (and tokens) of a screen at a version. */
export function readVersion(project: Project, file: string, id: string): { body: string; meta: ReturnType<typeof parseScreen>['meta']; tokensCss?: string } | null {
  if (id.startsWith('local:')) {
    const path = join(historyDir(project, file), `${id.slice(6)}.html`)
    if (!existsSync(path)) return null
    return parseScreen(readFileSync(path, 'utf8'))
  }
  if (id.startsWith('git:')) {
    const root = gitRoot(project)
    if (!root) return null
    const rev = id.slice(4)
    if (!/^[\w^~.-]+$/.test(rev)) return null
    const path = gitRelative(root, join(screensDir(project), file))
    const source = git(root, ['show', `${rev}:${path}`])
    if (source === null) return null
    const tokensCss = git(root, ['show', `${rev}:${gitRelative(root, join(project.dir, 'tokens.css'))}`]) ?? undefined
    return { ...parseScreen(source), tokensCss }
  }
  return null
}

/**
 * Puts a screen back to an earlier version. Its place on the canvas stays where it is now unless
 * `withPosition`; what it replaces is kept as a version too, so a restore can be undone.
 */
export function restoreVersion(project: Project, screen: Screen, id: string, withPosition = false): void {
  const old = readVersion(project, screen.file, id)
  if (!old) throw new Error(`No version ${id} of ${screen.file}.`)
  const path = join(screensDir(project), screen.file)
  const current = readFileSync(path, 'utf8')
  snapshot(project, screen.file, current)
  const now = parseScreen(current).meta
  const meta = {
    id: now.id ?? screen.id,
    name: old.meta.name ?? screen.name,
    x: withPosition ? (old.meta.x ?? screen.x) : screen.x,
    y: withPosition ? (old.meta.y ?? screen.y) : screen.y,
    width: old.meta.width ?? null,
    height: old.meta.height ?? null
  }
  writeScreen(project, screen.file, meta, old.body)
}
