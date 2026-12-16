/** Read old preferences in place. The offline player shares this module but never uses storage. */
export function preference(key: string) {
  return localStorage.getItem('flechita:' + key) ?? localStorage.getItem('easel:' + key)
}

export interface DocSummary {
  id: string
  name: string
  dir: string
  opened?: string
  themes: Record<string, string[]>
  screenCount: number
  pageCount: number
  modified: number
  preview: string | null
  /** The same document in other worktrees of its repository, listed with this one. */
  copies?: string[]
}

export interface WorktreeChanges {
  id: string
  dir: string
  label: string
  branch: string | null
  base: string | null
  changes: { file: string; name: string; page: string; status: 'new' | 'modified' | 'deleted'; mtime: number }[]
  other: string[]
}

export interface PageInfo {
  dir: string
  name: string
  screens: number
  tokens?: string[]
}

export interface ScreenInfo {
  file: string
  page: string
  id: string
  name: string
  x: number
  y: number
  width: number | null
  height: number | null
  mtime: number
  measured: { width: number; height: number } | null
  tokens?: string[]
  device?: string
}

/** A click-through prototype: where it starts (a screen id); screens link on with data-goto. */
export interface Flow {
  name: string
  start: string
  description?: string
}

export interface DocDetail extends DocSummary {
  /** The branch of the worktree this copy is in; null in the main checkout. */
  worktree: string | null
  pages: PageInfo[]
  flows: Flow[]
  screens: ScreenInfo[]
}

export interface Version {
  id: string
  label: string
  at: number
  kind: 'local' | 'git'
}

export interface Change {
  file: string
  name: string
  page: string
  mtime: number
  status: 'new' | 'modified' | null
  versions: Version[]
  base: string | null
  commit: { sha: string; subject: string; at: number; added: boolean; screens: number } | null
}

export interface ElementInfo {
  selector: string
  tag: string
  /** The element's id, or its nearest ancestor's (from a pen import). */
  id?: string
  name?: string
  component?: string
  path: string
  text: string
  html: string
}

/** The same pasteable reference in the viewer and the portable demo. */
export function elementReference(path: string, screenId: string, el: ElementInfo): string {
  return `${path} (screen ${screenId}${el.id ? `, element ${el.id}` : ''})\n${el.path ? `${el.path} › ` : ''}<${el.tag}>${el.text ? ` "${el.text.slice(0, 80)}"` : ''}\nselector: ${el.selector}`
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, init)
  if (!res.ok) {
    let message = `${res.status}`
    try {
      message = ((await res.json()) as { error?: string }).error ?? message
    } catch {}
    throw Object.assign(new Error(message), { status: res.status })
  }
  return res.json() as Promise<T>
}

export const post = <T>(path: string, body: unknown) => api<T>(path, { method: 'POST', body: JSON.stringify(body) })

export function themeQuery(theme: Record<string, string>) {
  const parts = Object.entries(theme).map(([axis, value]) => `${axis}:${value}`)
  return parts.length ? `&theme=${encodeURIComponent(parts.join(','))}` : ''
}

export function renderUrl(doc: string, file: string, theme: Record<string, string>, extra = '') {
  return `/p/${doc}/render?file=${encodeURIComponent(file)}${themeQuery(theme)}${extra}`
}

export function thumbUrl(doc: string, file: string, theme: Record<string, string>, size: 's' | 'l' | 'x', stamp: string, version?: string) {
  const v = version ? `&version=${encodeURIComponent(version)}` : ''
  return `/p/${doc}/thumb?file=${encodeURIComponent(file)}&size=${size}${themeQuery(theme)}${v}&t=${stamp}`
}

export function escapeHtml(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

export function ago(ms: number): string {
  const s = Math.max(1, Math.round((Date.now() - ms) / 1000))
  if (s < 45) return 'just now'
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min ago`
  if (s < 86400) return `${Math.round(s / 3600)} h ago`
  if (s < 86400 * 30) return `${Math.round(s / 86400)} d ago`
  return new Date(ms).toLocaleDateString()
}

export const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n))

/** The section a screen belongs to in lists: its name before " — " ("Onboarding — Step 1"). */
export function sectionOf(name: string): string {
  const m = /^(.+?)\s+[—–]\s+/.exec(name)
  return m ? m[1]!.trim() : ''
}

export function shortName(name: string): string {
  const m = /^(.+?)\s+[—–]\s+(.+)$/.exec(name)
  return m ? m[2]! : name
}

let toastTimer: number | undefined
export function toast(message: string) {
  document.querySelector('.toast')?.remove()
  const el = document.createElement('div')
  el.className = 'toast'
  el.textContent = message
  document.body.append(el)
  clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => el.remove(), 2200)
}
