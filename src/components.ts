/**
 * Components are plain markup marked with `data-component-def="Name"` where they are defined and
 * `data-component="Name"` where they are used. These helpers find them in a project's screens.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { listScreens, screensDir, type Project } from './project'

export interface ComponentInfo {
  name: string
  /** The screen that defines it, if any. */
  definedIn?: string
  uses: number
}

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr'])

export function listComponents(project: Project): ComponentInfo[] {
  const found = new Map<string, ComponentInfo>()
  const get = (name: string) => found.get(name) ?? found.set(name, { name, uses: 0 }).get(name)!
  for (const screen of listScreens(project)) {
    const source = readFileSync(join(screensDir(project), screen.file), 'utf8')
    for (const m of source.matchAll(/data-component-def="([^"]+)"/g)) get(unescape(m[1]!)).definedIn ??= screen.file
    for (const m of source.matchAll(/data-component="([^"]+)"/g)) get(unescape(m[1]!)).uses++
  }
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name))
}

/** The markup of a component's definition, or of its first use when it has none. */
export function componentMarkup(project: Project, wanted: string): { file: string; html: string; isDefinition: boolean } | null {
  const all = listComponents(project)
  const name =
    all.find((c) => c.name === wanted)?.name ??
    all.find((c) => c.name.toLowerCase() === wanted.toLowerCase())?.name ??
    all.find((c) => c.name.toLowerCase().includes(wanted.toLowerCase()))?.name
  if (!name) return null
  const attrs = [
    [`data-component-def="${escapeAttr(name)}"`, true],
    [`data-component="${escapeAttr(name)}"`, false]
  ] as const
  for (const [attr, isDefinition] of attrs) {
    for (const screen of listScreens(project)) {
      const source = readFileSync(join(screensDir(project), screen.file), 'utf8')
      const at = source.indexOf(attr)
      if (at < 0) continue
      const start = source.lastIndexOf('<', at)
      const html = elementAt(source, start)
      if (html) return { file: screen.file, html: dedent(html), isDefinition }
    }
  }
  return null
}

/** The element starting at `start`, through its matching end tag. */
export function elementAt(source: string, start: number): string | null {
  const tag = /<([a-zA-Z][\w-]*)/.exec(source.slice(start, start + 64))?.[1]?.toLowerCase()
  if (!tag) return null
  const re = /<(\/?)([a-zA-Z][\w-]*)\b[^>]*?(\/?)>/g
  re.lastIndex = start
  let depth = 0
  for (let m = re.exec(source); m; m = re.exec(source)) {
    const [, closing, name, selfClosing] = m
    const n = name!.toLowerCase()
    if (VOID.has(n) || selfClosing) {
      if (depth === 0) return source.slice(start, m.index + m[0].length)
      continue
    }
    if (closing) depth--
    else depth++
    if (depth === 0) return source.slice(start, m.index + m[0].length)
  }
  return null
}

function dedent(html: string): string {
  const lines = html.split('\n')
  const indents = lines.slice(1).filter((l) => l.trim()).map((l) => /^ */.exec(l)![0].length)
  const cut = indents.length ? Math.min(...indents) - 2 : 0
  return [lines[0], ...lines.slice(1).map((l) => l.slice(Math.max(0, cut)))].join('\n')
}

const escapeAttr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const unescape = (s: string) => s.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
