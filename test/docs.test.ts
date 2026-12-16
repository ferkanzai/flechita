import { expect, test } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

const root = resolve(import.meta.dir, '..')
const documents = [
  'README.md', 'CONTRIBUTING.md', 'ROADMAP.md', 'SECURITY.md', 'CODE_OF_CONDUCT.md',
  'docs/reference.md', 'docs/releasing.md', 'GUIDE.md', 'examples/sample.easel/README.md'
]
const source = (file: string) => readFileSync(resolve(root, file), 'utf8')

test('reader links resolve to files and headings in this checkout', () => {
  for (const file of documents) {
    const links: string[] = []
    const markdown = source(file)
    Bun.markdown.render(markdown, {
      link(text, { href }) { links.push(href); return text },
      image(text, { src }) { links.push(src); return text }
    })
    for (const match of markdown.matchAll(/<(?:img|source)\b[^>]*\b(?:src|srcset)="([^"]+)"/g)) links.push(match[1]!)
    for (const link of links) {
      if (/^https?:\/\//.test(link)) continue
      const [path, anchor] = link.split('#')
      const target = path ? resolve(root, dirname(file), path.split('?')[0]!) : resolve(root, file)
      expect(existsSync(target), `${file} links to ${link}`).toBe(true)
      if (!anchor) continue
      const headings = [...source(target).matchAll(/^#+ (.*)$/gm)]
        .map(([, heading]) => heading!.toLowerCase().replace(/[^a-z0-9 -]/g, '').replaceAll(' ', '-'))
      expect(headings, `${file} links to ${link}`).toContain(anchor)
    }
  }
})

test('the agent reference covers every registered MCP tool', () => {
  const section = source('docs/reference.md').split('## Agent tools')[1]!.split('\n## ')[0]!
  const tools = [...source('src/mcp.ts').matchAll(/server\.registerTool\(\s*'([^']+)'/g)].map(([, name]) => name)
  expect(tools.length).toBeGreaterThan(0)
  for (const name of tools) expect(section).toContain('`' + name + '`')
})
