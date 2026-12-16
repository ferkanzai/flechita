/** Refresh the landing page's Field notes frames and click targets from the checked-in demo. */
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { applyEdit, edits } from './demo/edits'
import type { ElementInfo } from '../src/viewer/api'

const root = join(import.meta.dir, '..')
const html = await Bun.file(join(root, 'docs/index.html')).text()
const sample = JSON.parse(html.split('<script type="application/json" id="sample">')[1]!.split('</script>')[0]!) as {
  detail: { screens: { file: string; id: string; name: string; width: number; height: number }[] }
  html: Record<string, string>
  files: Record<string, string>
}
const out = join(root, 'site', 'frames')
const frames: Record<string, unknown> = {}
const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 402, height: 874 }, deviceScaleFactor: 2 })
  await page.context().setOffline(true)
  const cdp = await page.context().newCDPSession(page)
  for (const id of ['ntd402', 'shr402', 'hid402', 'loc402', 'nts402', ...edits.map(edit => edit.frame)]) {
    const edit = edits.find(e => e.frame === id)
    const screen = sample.detail.screens.find(s => s.id === (edit?.screen ?? id))!
    assert(screen.width === 402 && screen.height === 874)
    let doc = sample.html[screen.file]!.replace(/src="([^"]+)"/g, (_, key) => {
      assert(sample.files[key], key)
      return 'src="' + sample.files[key] + '"'
    })
    if (edit) doc = applyEdit(doc, edit)
    await page.goto('about:blank')
    await page.setContent(doc)
    await page.waitForFunction(() => document.querySelector('main')?.getBoundingClientRect().height === 874)
    await page.evaluate(async () => {
      await document.fonts.ready
      await Promise.all([...document.images].map(img => img.decode()))
    })
    const targets = await page.locator('button[data-goto]').evaluateAll((nodes, source) => {
      const original = new DOMParser().parseFromString(source, 'text/html')
      const { describe } = (window as unknown as { __flechita: { describe(node: Element): ElementInfo } }).__flechita
      return nodes.map((node, index) => {
        const { x, y, width, height } = node.getBoundingClientRect()
        const label = node.getAttribute('data-name') ?? node.textContent!.trim().replace('← ', '')
        const { path, selector, text } = describe(node)
        // Keep image paths readable instead of storing inline image bytes in the inspector.
        const html = original.querySelectorAll('button[data-goto]')[index]!.outerHTML
        return { label, id: node.getAttribute('data-id'), to: node.getAttribute('data-goto'), x, y, width, height,
          selection: { path, selector, text, html } }
      })
    }, sample.html[screen.file]!)
    assert(targets.length && targets.every(t => t.width > 0 && t.height >= 44 && t.y >= 62 && t.y + t.height <= 840))
    if (!edit) frames[id] = { name: screen.name, file: screen.file, targets }
    else assert.equal(await page.getByText(edit.to, { exact: true }).count(), 1)
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'webp', quality: 92 })
    const bytes = Buffer.from(data, 'base64')
    await Bun.write(join(out, id + '.webp'), bytes)
    console.log(id, targets.map(t => [t.id, t.to]), bytes.length)
  }
  await Bun.write(join(out, 'targets.json'), JSON.stringify(frames, null, 2) + '\n')
} finally {
  await browser.close()
}
