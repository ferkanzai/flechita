import { expect, test } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

const root = resolve(import.meta.dir, '..')
const documents = [
  'README.md', 'CONTRIBUTING.md', 'ROADMAP.md', 'SECURITY.md', 'CODE_OF_CONDUCT.md',
  'AGENTS.md', 'CLAUDE.md', 'GUIDE.md', 'docs/build.md', 'docs/prompts.md',
  'docs/reference.md', 'docs/releasing.md', 'docs/site.md', 'docs/signing.md',
  'docs/tour/README.md', 'examples/sample.flechita/README.md'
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

test('build instructions point to scripts that ship with this checkout', () => {
  const { scripts } = JSON.parse(source('package.json'))
  for (const file of ['README.md', 'AGENTS.md', 'CONTRIBUTING.md', 'docs/build.md', 'docs/site.md', 'docs/prompts.md']) {
    const markdown = source(file)
    for (const [, name] of markdown.matchAll(/\bbun run ([\w:-]+)/g)) {
      expect(scripts, `${file} references bun run ${name}`).toHaveProperty(name!)
    }
    for (const [, path] of markdown.matchAll(/\b(?:bun|python3?) (?:\.\.\/flechita\/)?((?:src|scripts)\/[\w./-]+\.(?:ts|py))\b/g)) {
      expect(existsSync(resolve(root, path!)), `${file} references ${path}`).toBe(true)
    }
  }
})

test('the MCP tool list and advertised count match the server', () => {
  const section = source('docs/reference.md').split('## Agent tools')[1]!.split('\n## ')[0]!
  const tools = [...source('src/mcp.ts').matchAll(/server\.registerTool\(\s*'([^']+)'/g)].map(([, name]) => name)
  const rows = section.split('\n').filter((line) => line.startsWith('|')).join('\n')
  const documented = [...rows.matchAll(/`(\w+)`/g)].map(([, name]) => name)
  expect(documented.sort()).toEqual(tools.sort())
  for (const file of ['README.md', 'docs/reference.md', 'docs/tour/README.md']) {
    expect(source(file)).toContain(`${tools.length} MCP tools`)
  }
})

test('the homepage links to the local films and the MCP panel shows the actual sample button', () => {
  const home = source('website.flechita/screens/site/website-home-1440.html')
  const response = source('website.flechita/screens/site/website-mcp-response-740.html')
  const button = source('examples/sample.flechita/screens/app/note-detail-402.html')
    .split('\n').find((line) => line.includes('data-id="share-note"'))!.trim()
  const markup = response.match(/<pre[^>]*>[\s\S]*?Markup:\s*<code>(.+?)<\/code>/)![1]!
  expect(markup.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"')).toBe(button)
  for (const cut of ['walkthrough', 'portrait', 'worktrees']) {
    const file = 'docs/tour/Flechita-' + cut
    expect(home).toContain(`href="../docs/tour/Flechita-${cut}.mp4"`)
    expect(source(file + '.vtt')).toStartWith('WEBVTT')
    expect(Bun.file(resolve(root, file + '.mp4')).size).toBeGreaterThan(0)
  }
})
