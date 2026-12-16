import type { Change } from './api'

/**
 * What really changed: uncommitted edits, and edits Flechita saw happen since the screen was last
 * committed. "New" says nothing when the whole document is new (never committed), so then only
 * seen edits count.
 */
export function changedScreens(changes: Change[]): Change[] {
  const allNew = changes.length > 0 && changes.every((c) => c.status === 'new')
  return changes.filter((c) => (c.status !== null && !(allNew && c.status === 'new')) || c.versions.some((v) => v.kind === 'local' && v.at > (c.commit?.at ?? 0)))
}

/**
 * Screens the latest commits changed (a merged pull request, a pull), unless listed as changed
 * already. Leaves out commits that made most of the document (an import).
 */
export function committedScreens(changes: Change[], screens: number, count = 3): Change[] {
  const changed = new Set(changedScreens(changes).map((c) => c.file))
  const shas = [...new Map(changes.flatMap((c) => (c.commit ? [[c.commit.sha, c.commit] as const] : []))).values()]
    .filter((c) => c.screens < screens / 2)
    .sort((a, b) => b.at - a.at)
    .slice(0, count)
    .map((c) => c.sha)
  return changes.filter((c) => c.commit && shas.includes(c.commit.sha) && !changed.has(c.file))
}

/** Everything listed under Changed, newest first: edits not committed yet, and the latest commits. */
export function changeList(changes: Change[], screens: number): Change[] {
  return [...changedScreens(changes), ...committedScreens(changes, screens)].sort((a, b) => b.mtime - a.mtime)
}

export interface ChangeLabel {
  /** The badge: what happened to the screen. */
  tag: { text: string; kind: 'new' | 'edited' | '' } | null
  /** The version to compare with ('' when there is none). */
  compare: string
  /** The commit that brought the change in, when it is listed for that. */
  commit: Change['commit']
}

/** How a change is listed: `listed` when under Changed, `committed` when there for a commit. */
export function labelChange(c: Change, listed: boolean, committed: boolean): ChangeLabel {
  const local = c.versions.some((v) => v.kind === 'local')
  // A screen a commit brought in is compared with what that commit replaced.
  const commit = committed ? c.commit : null
  const tag: ChangeLabel['tag'] = commit
    ? commit.added
      ? { text: 'New', kind: 'new' }
      : { text: 'Changed', kind: 'edited' }
    : c.status === 'modified'
      ? { text: 'Uncommitted', kind: 'edited' }
      : c.status === 'new' && listed && !local
        ? { text: 'New', kind: 'new' }
        : local
          ? { text: 'Edited', kind: '' }
          : null
  return { tag, compare: commit ? (commit.added ? '' : `git:${commit.sha}^`) : (c.base ?? ''), commit }
}
