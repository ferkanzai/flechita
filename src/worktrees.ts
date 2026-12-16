/**
 * One document across git worktrees. An agent working in a worktree edits that checkout's copy of
 * the .flechita package, so the copies are grouped as one document, and what each worktree changed
 * since it branched off is listed with the document's own changes.
 */
import { execFile, spawnSync } from 'node:child_process'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'

import { canonical, discoverProject, isDocument, parseScreen, type Project } from './project'

function git(cwd: string, args: string[]): string | null {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  return result.status === 0 ? result.stdout : null
}

// A scan can run several Git commands per checkout. Keep the viewer and MCP responsive
// and share the process limit across simultaneous reviews from different tabs.
const waiting: (() => void)[] = []
let available = 4
async function scanGit(cwd: string, args: string[]): Promise<string | null> {
  if (available) available--
  else await new Promise<void>((ready) => waiting.push(ready))
  try {
    return await new Promise<string | null>((resolve) => {
      execFile('git', args, { cwd, encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1024 * 1024 },
        (error, stdout) => resolve(error ? null : stdout))
    })
  } finally {
    const next = waiting.shift()
    if (next) next()
    else available++
  }
}

interface Repo {
  /** The checkout the document is in. */
  root: string
  /** The git directory every worktree of the repository shares. */
  common: string
  /** The document's path inside a checkout. */
  rel: string
}

const repos = new Map<string, Repo | null>()

export function gitRepo(dir: string): Repo | null {
  if (!repos.has(dir)) {
    // The main checkout normally reports a relative .git path, linked copies an
    // absolute one. Let Git spell both, including Windows short directory names.
    const format = '--path-format=absolute'
    const out = git(dir, ['rev-parse', format, '--show-toplevel', '--git-common-dir', '--show-prefix'])?.trimEnd().split(/\r?\n/)
    if (out?.[0] === format) out.shift() // Older Git echoes unknown rev-parse options.
    if (!out || out.length < 2) repos.set(dir, null)
    else {
      // Git's prefix already has the casing and separators of paths in the index.
      // Windows can spell the same root with a drive letter, an alias or a long path.
      const root = canonical(out[0]!)
      repos.set(dir, { root, common: canonical(resolve(dir, out[1]!)), rel: (out[2] ?? '').replace(/\/$/, '') })
    }
  }
  return repos.get(dir)!
}

/** The same for every worktree's copy of a document. */
export function familyKey(project: Project): string {
  const r = gitRepo(project.dir)
  if (!r) return project.dir
  const common = process.platform === 'win32' ? r.common.toLowerCase() : r.common
  return `${common}|${r.rel}`
}

/** The main checkout's copy of a document, when it is in a worktree of a repository that has one. */
export function mainCopy(project: Project): Project | null {
  const r = gitRepo(project.dir)
  if (!r || basename(r.common) !== '.git') return null
  const dir = join(dirname(r.common), r.rel)
  return isDocument(dir) ? discoverProject(dir) : null
}

export interface Worktree {
  /** The copy's document id. */
  id: string
  dir: string
  root: string
  /** The branch, or the worktree's folder name when it has none checked out. */
  label: string
  branch: string | null
  head: string
  main: boolean
}

/** Every worktree's copy of the document, the main checkout first. */
export function worktreeCopies(project: Project): Worktree[] {
  const r = gitRepo(project.dir)
  if (!r) return []
  const out = git(project.dir, ['worktree', 'list', '--porcelain'])
  if (!out) return []
  const copies: Worktree[] = []
  for (const [i, block] of out.trim().split(/\n\n+/).entries()) {
    const fields = new Map(block.split('\n').map((line) => [line.split(' ')[0]!, line.slice(line.indexOf(' ') + 1)]))
    const path = fields.get('worktree')
    if (!path || fields.has('bare') || fields.has('prunable')) continue
    const dir = join(path, r.rel)
    if (!isDocument(dir)) continue
    const copy = discoverProject(dir)
    const branch = fields.get('branch')?.replace(/^refs\/heads\//, '') ?? null
    copies.push({ id: copy.id, dir: copy.dir, root: canonical(path), label: branch ?? basename(path), branch, head: fields.get('HEAD') ?? '', main: i === 0 })
  }
  return copies
}

/** How a copy is told apart in the viewer: its branch, unless it is the main checkout's. */
export function worktreeLabel(project: Project): string | null {
  const r = gitRepo(project.dir)
  if (!r || (basename(r.common) === '.git' && dirname(r.common) === r.root)) return null
  const branch = git(r.root, ['rev-parse', '--abbrev-ref', 'HEAD'])?.trim()
  return branch && branch !== 'HEAD' ? branch : basename(r.root)
}

export interface WorktreeChange {
  file: string
  name: string
  page: string
  status: 'new' | 'modified' | 'deleted'
  mtime: number
}

export interface WorktreeChanges extends Worktree {
  /** Where the worktree branched off the main checkout; the version its changes are compared with. */
  base: string | null
  changes: WorktreeChange[]
  /** Other files of the document it changed (tokens, the manifest), relative to the package. */
  other: string[]
}

/** What a worktree changed in its copy since it branched off `mainHead`, committed or not. */
export async function worktreeChanges(copy: Worktree, mainHead: string): Promise<WorktreeChanges> {
  const base = (await scanGit(copy.root, ['merge-base', 'HEAD', mainHead]))?.trim() || null
  const result: WorktreeChanges = { ...copy, base, changes: [], other: [] }
  if (!base) return result
  const rel = gitRepo(copy.dir)?.rel
  if (!rel) return result
  const prefix = `${rel}/screens/`
  const entries: [string, string][] = []
  const [tracked, untracked] = await Promise.all([
    scanGit(copy.root, ['diff', '--name-status', '--no-renames', '-z', base, '--', rel]),
    scanGit(copy.root, ['ls-files', '--others', '--exclude-standard', '-z', '--', rel])
  ])
  const diff = tracked?.split('\0') ?? []
  for (let i = 0; i + 1 < diff.length; i += 2) entries.push([diff[i]!, diff[i + 1]!])
  for (const path of untracked?.split('\0') ?? []) {
    if (path) entries.push(['A', path])
  }
  for (const [code, path] of entries) {
    if (!path.startsWith(prefix) || !path.endsWith('.html')) {
      if (path.startsWith(`${rel}/`) && !path.endsWith('.DS_Store')) result.other.push(path.slice(rel.length + 1))
      continue
    }
    const file = path.slice(prefix.length)
    const page = file.includes('/') ? file.slice(0, file.indexOf('/')) : ''
    const status = code.startsWith('D') ? 'deleted' : code.startsWith('A') ? 'new' : 'modified'
    const abs = join(copy.root, path)
    const source = status === 'deleted' ? await scanGit(copy.root, ['show', `${base}:${path}`]) : existsSync(abs) ? readFileSync(abs, 'utf8') : null
    const name = (source && parseScreen(source).meta.name) || basename(file, '.html')
    const mtime = status !== 'deleted' && existsSync(abs) ? statSync(abs).mtimeMs : 0
    result.changes.push({ file, name, page, status, mtime })
  }
  result.changes.sort((a, b) => b.mtime - a.mtime)
  return result
}
