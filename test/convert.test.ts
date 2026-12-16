import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

process.env.FLECHITA_HOME = mkdtempSync(join(tmpdir(), 'flechita-home-'))

const { convertPen, packageFor } = await import('../src/pen/convert')
const { elementAt } = await import('../src/components')
const { parseScreen } = await import('../src/project')

const doc = {
  version: '2.21',
  themes: { mode: ['light', 'dark'], brand: ['a', 'b'] },
  variables: {
    bg: { type: 'color', value: [{ value: '#ffffff' }, { value: '#000000', theme: { mode: 'dark' } }] },
    accent: { type: 'color', value: [{ value: '#ff0000' }, { value: '#0000ff', theme: { mode: 'dark', brand: 'b' } }] },
    'space-4': { type: 'number', value: 16 },
    'font-primary': { type: 'string', value: 'Outfit' },
    'motion-fast': { type: 'number', value: 120 }
  },
  children: [
    {
      type: 'frame',
      id: 'btn',
      name: 'Button',
      reusable: true,
      x: 0,
      y: 0,
      gap: 8,
      padding: [10, 16],
      alignItems: 'center',
      fill: '$accent',
      children: [
        { type: 'icon', id: 'ic', name: 'icon', library: 'lucide', icon: 'check', width: 16, height: 16, fill: '#fff' },
        { type: 'text', id: 'lb', name: 'label', content: 'OK', fontFamily: '$font-primary', fontSize: 14, fill: '#fff' }
      ]
    },
    {
      type: 'frame',
      id: 'scr',
      name: 'Screen · 390',
      x: 500,
      y: 0,
      width: 390,
      height: 844,
      layout: 'vertical',
      padding: '$space-4',
      fill: [{ type: 'image', enabled: true, url: 'assets/bg.jpg', mode: 'contain' }],
      children: [
        { type: 'ref', id: 'b1', ref: 'btn', width: 'fill_container', descendants: { lb: { content: 'Save' }, ic: { enabled: false } } },
        {
          type: 'frame',
          id: 'row',
          name: 'Row',
          width: 'fill_container',
          children: [
            { type: 'text', id: 't1', content: 'Left <b>', textGrowth: 'fixed-width', width: 'fill_container', fontFamily: 'Inter', fontSize: 12, fill: '$bg' },
            { type: 'rectangle', id: 'r1', width: 20, height: 20, fill: '#00ff00', cornerRadius: [4, 4, 0, 0] }
          ]
        },
        { type: 'frame', id: 'abs', layoutPosition: 'absolute', x: 10, y: 20, width: 5, height: 5, theme: { mode: 'dark' } }
      ]
    }
  ]
}

let dir: string
let screen: string

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'flechita-test-'))
  writeFileSync(join(dir, 'test.pen'), JSON.stringify(doc))
  const result = convertPen(join(dir, 'test.pen'), dir, { name: 'test' })
  expect(result.screens).toBe(2)
  expect(result.instances).toBe(1)
  screen = readFileSync(join(dir, 'screens', 'screen-390.html'), 'utf8')
})

afterAll(() => rmSync(dir, { recursive: true, force: true }))

describe('convertPen', () => {
  test('a second import preserves both the source and edits made to the first design', () => {
    const file = join(dir, 'test.pen')
    const original = readFileSync(file, 'utf8')
    const first = packageFor(file)
    convertPen(file, first)
    const edited = join(first, 'screens', 'screen-390.html')
    writeFileSync(edited, 'edited after import')
    expect(() => convertPen(file, first)).toThrow('already exists')
    const next = packageFor(file)
    expect(next).toBe(join(dir, 'test-2.flechita'))
    convertPen(file, next)
    expect(readFileSync(edited, 'utf8')).toBe('edited after import')
    expect(readFileSync(file, 'utf8')).toBe(original)
    expect(packageFor(file)).toBe(join(dir, 'test-3.flechita'))
  })

  test('writes the frame header', () => {
    const { meta } = parseScreen(screen)
    expect(meta).toEqual({ id: 'scr', name: 'Screen · 390', x: 500, y: 0, width: 390, height: 844 })
  })

  test('lays frames out as flexbox', () => {
    expect(screen).toContain('display:flex;flex-direction:column;align-items:flex-start')
    expect(screen).toContain('padding:var(--space-4)')
  })

  test('expands instances with their overrides', () => {
    expect(screen).toContain('data-component="Button"')
    expect(screen).toContain('>Save</div>')
    expect(screen).not.toContain('>OK</div>')
    expect(screen).not.toContain('lucide:check') // disabled by the instance
    // fill_container on the main axis of a column is align-self: stretch on the cross axis
    expect(screen).toMatch(/data-component="Button" style="align-self:stretch;min-width:0/)
  })

  test('keeps element ids, except inside instances where they repeat the component', () => {
    for (const id of ['scr', 'b1', 'row', 't1', 'r1']) expect(screen).toContain(`data-id="${id}"`)
    expect(screen).not.toContain('data-id="lb"')
    expect(screen).not.toContain('data-id="btn"')
  })

  test('fills the main axis with flex and wraps fixed-width text', () => {
    expect(screen).toMatch(/flex:1 1 0;min-width:0;white-space:pre-wrap;color:var\(--bg\)/)
    expect(screen).toContain('Left &lt;b&gt;')
    expect(screen).toContain('border-radius:4px 4px 0px 0px')
  })

  test('positions absolute children and carries themes', () => {
    expect(screen).toContain('position:absolute;left:10px;top:20px')
    expect(screen).toContain('data-theme-mode="dark"')
  })

  test('keeps image fills relative to the design directory', () => {
    expect(screen).toContain('url(&quot;assets/bg.jpg&quot;) center / contain no-repeat')
  })

  test('writes tokens with units and theme selectors', () => {
    const css = readFileSync(join(dir, 'tokens.css'), 'utf8')
    expect(css).toContain('--space-4: 16px;')
    expect(css).toContain('--motion-fast: 120ms;')
    expect(css).toContain('--font-primary: "Outfit";')
    expect(css).toContain('[data-theme-mode="dark"] {\n  --bg: #000000;')
    expect(css).toContain('[data-theme-mode="dark"][data-theme-brand="b"],\n[data-theme-mode="dark"] [data-theme-brand="b"],\n[data-theme-brand="b"] [data-theme-mode="dark"]')
  })

  test('records fonts and themes in the manifest', () => {
    const config = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'))
    expect(config.fonts).toEqual(['Inter', 'Outfit'])
    expect(config.themes).toEqual(doc.themes)
  })
})

describe('pages', () => {
  test('splits big canvases into pages named after their title frames', () => {
    const frame = (id: string, name: string, x: number, y: number) => ({ type: 'frame', id, name, x, y, width: 390, height: 844 })
    const children = [
      frame('t1', 'Title — Onboarding', 0, -200),
      ...Array.from({ length: 35 }, (_, i) => frame(`a${i}`, `Onboarding — Step ${i} · 390`, (i % 7) * 480, Math.floor(i / 7) * 900)),
      frame('t2', 'Checkout — title', 20000, -200),
      ...Array.from({ length: 35 }, (_, i) => frame(`b${i}`, `Checkout — Step ${i} · 390`, 20000 + (i % 7) * 480, Math.floor(i / 7) * 900))
    ]
    const out = mkdtempSync(join(tmpdir(), 'flechita-pages-')) + '/big.flechita'
    const pen = join(out, '..', 'big.pen')
    writeFileSync(pen, JSON.stringify({ version: '2.21', children }))
    const result = convertPen(pen, out)
    expect(result.pages).toBe(2)
    const manifest = JSON.parse(readFileSync(join(out, 'manifest.json'), 'utf8'))
    expect(manifest.pages).toEqual([
      { dir: 'onboarding', name: 'Onboarding' },
      { dir: 'checkout', name: 'Checkout' }
    ])
    // Positions start at the page's own origin.
    const { meta } = parseScreen(readFileSync(join(out, 'screens', 'checkout', 'checkout-step-0-390.html'), 'utf8'))
    expect(meta.x).toBe(0)
    expect(meta.y).toBe(200)
  })
})

describe('findDocuments', () => {
  test('finds design/<name>.flechita from anywhere in the repository', async () => {
    const { findDocuments, initProject } = await import('../src/project')
    const repo = mkdtempSync(join(tmpdir(), 'flechita-repo-'))
    const doc = initProject(join(repo, 'design'), 'My App')
    expect(doc.dir.endsWith(join('design', 'my-app.flechita'))).toBe(true)
    writeFileSync(join(repo, 'README.md'), '')
    expect(findDocuments(repo)).toEqual([doc.dir])
    expect(findDocuments(join(doc.dir, 'screens'))).toEqual([doc.dir])
  })
})

describe('organising', () => {
  test('creates, renames, reorders and deletes pages, moving screens between them', async () => {
    const p = await import('../src/project')
    const doc = p.initProject(mkdtempSync(join(tmpdir(), 'flechita-org-')), 'Org')
    p.createPage(doc, 'Onboarding')
    p.createPage(doc, 'Checkout')
    const meta = (name: string, x = 0) => ({ id: name, name, x, y: 0, width: 402, height: 874 })
    p.writeScreen(doc, 'onboarding/welcome.html', meta('Onboarding — Welcome · 402'), '<div></div>')
    p.writeScreen(doc, 'onboarding/cart.html', meta('Checkout — Cart · 402', 500), '<div></div>')
    p.writeScreen(doc, 'onboarding/pay.html', meta('Checkout — Pay · 402', 1000), '<div></div>')

    p.updatePage(doc, 'Checkout', { name: 'Buying', position: 1 })
    expect(p.listPages(doc).map((x) => x.name)).toEqual(['Buying', 'Onboarding'])

    const cart = p.findScreen(doc, 'Checkout — Cart · 402')!
    const moved = p.moveScreen(doc, cart, 'Buying')
    expect(moved.file).toBe('checkout/cart.html')
    expect(p.listScreens(doc, 'checkout').length).toBe(1)

    // Sections become rows, in the order they already had: Welcome first, then Checkout.
    p.moveScreen(doc, p.findScreen(doc, 'Checkout — Pay · 402')!, 'Onboarding')
    p.arrangePage(doc, 'Onboarding')
    const ys = p.listScreens(doc, 'onboarding').map((s) => [s.name, s.x, s.y])
    expect(ys).toContainEqual(['Onboarding — Welcome · 402', 0, 0])
    expect(ys).toContainEqual(['Checkout — Pay · 402', 0, 874 + 160])

    expect(() => p.deletePage(doc, 'Onboarding')).toThrow('Pass move_to')
    expect(p.deletePage(doc, 'Onboarding', 'Buying')).toBe(2)
    expect(p.listPages(doc).map((x) => x.name)).toEqual(['Buying'])
    expect(p.listScreens(doc, 'checkout').length).toBe(3)
  })
})

describe('elementAt', () => {
  test('returns an element through its matching end tag', () => {
    const html = '<div a><div><img src=x><span>hi</span></div><br></div><p>after</p>'
    expect(elementAt(html, 0)).toBe('<div a><div><img src=x><span>hi</span></div><br></div>')
  })
})
