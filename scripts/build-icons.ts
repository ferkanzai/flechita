/** Render the viewer's vector mark offline. macOS leaves a margin around the tile. */
import { join } from 'node:path'
import { chromium } from 'playwright-core'

const root = join(import.meta.dir, '..')
const source = Bun.file(join(root, 'src/viewer/flechita.svg'))

export async function renderIcons(sizes: number[], inset = false): Promise<Buffer[]> {
  const svg = await source.text()
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage()
    await page.context().setOffline(true)
    await page.setContent(`<body style="margin:${inset ? '9.375%' : '0'}">${svg}</body>`)
    const icons = []
    for (const size of sizes) {
      await page.setViewportSize({ width: size, height: size })
      icons.push(await page.screenshot({ omitBackground: true }))
    }
    return icons
  } finally {
    await browser.close()
  }
}

if (import.meta.main) {
  // ICONDIR, one 16-byte directory entry per PNG, then the image bytes.
  const sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256]
  const icons = await renderIcons(sizes)
  const header = Buffer.alloc(6 + sizes.length * 16)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(icons.length, 4)
  let offset = header.length
  for (const [i, png] of icons.entries()) {
    const at = 6 + 16 * i
    header[at] = header[at + 1] = sizes[i]! % 256 // 0 encodes 256
    header.writeUInt16LE(1, at + 4)
    header.writeUInt16LE(32, at + 6)
    header.writeUInt32LE(png.length, at + 8)
    header.writeUInt32LE(offset, at + 12)
    offset += png.length
  }
  await Bun.write(join(root, 'windows/Flechita.ico'), Buffer.concat([header, ...icons]))
  const tour = Bun.file(join(root, 'docs/tour/index.html'))
  const icon = 'data:image/svg+xml;base64,' + Buffer.from((await source.text()).replaceAll('\r\n', '\n')).toString('base64')
  await Bun.write(tour, (await tour.text()).replace(/data:image\/svg\+xml[^"]+/g, icon))
}
