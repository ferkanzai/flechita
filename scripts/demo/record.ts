/** Record actual clicks in the offline player. Optional maintainer tool, requires ffmpeg. */
import { $ } from 'bun'
import { linkSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import '../build-demo'

// Keep silent captures separate from the scored and narrated launch exports.
const output = join(import.meta.dir, '../../build/demo')
mkdirSync(output, { recursive: true })
const frames = mkdtempSync(join(output, 'frames-'))
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1.2 })
page.setDefaultTimeout(7500)
await page.context().setOffline(true)
await page.setContent(await Bun.file(join(output, '../release/Flechita-demo.html')).text())
await page.locator('#focus-screen').selectOption('nts402')
await page.locator('#play-example').click()

// Show the pointer in the recording and advance the player's real transitions one frame at a time.
await page.evaluate(() => {
  const pointer = document.createElement('div')
  pointer.id = 'pointer'
  pointer.style.cssText = 'pointer-events:none;position:fixed;top:0;left:0;z-index:100;filter:drop-shadow(0 2px 3px #0005)'
  pointer.innerHTML = `<div style="width:60px;height:60px;position:absolute;top:-30px;left:-30px;border-radius:50%;border:5px solid #fc9a4c;box-shadow:0 0 0 2px white;opacity:0"></div>
    <svg width="35" height="42" viewBox="0 0 35 42" style="position:relative;left:-3px;top:-3px"><path d="M3 3L30 21L18 23L25 36L18 39L12 26L3 35Z" fill="#121315" stroke="white" stroke-width="2.5" stroke-linejoin="round"/></svg>`
  document.body.append(pointer)
  const animate = Element.prototype.animate
  Element.prototype.animate = function (...args) {
    const animation = animate.apply(this, args)
    animation.pause()
    return animation
  }
})
let index = 0
const file = (n: number) => join(frames, String(n).padStart(4, '0') + '.png')
async function snapshot(copies = 1) {
  const path = file(index++)
  await page.screenshot({ path })
  for (let i = 1; i < copies; i++) linkSync(path, file(index++))
}

let x = 660, y = 645
async function point(x: number, y: number, pulse = 0) {
  await page.evaluate(({ x, y, pulse }) => {
    const pointer = document.getElementById('pointer')!
    pointer.style.transform = `translate(${x}px,${y}px)`
    const ring = pointer.firstElementChild as HTMLElement
    ring.style.transform = `scale(${.35 + pulse})`
    ring.style.opacity = pulse ? String(1 - pulse * pulse) : '0'
  }, { x, y, pulse })
}

const current = page.frameLocator('.play-layer:only-child iframe')
async function click(name: string, hold = 25) {
  const button = current.getByRole('button', { name })
  const box = (await button.boundingBox())!
  const targetX = box.x + box.width * .76
  const targetY = box.y + box.height * .52
  await snapshot(hold)
  for (let i = 1; i <= 16; i++) {
    const t = .5 - .5 * Math.cos(Math.PI * i / 16)
    await point(x + (targetX - x) * t, y + (targetY - y) * t - 10 * Math.sin(Math.PI * t))
    await snapshot()
  }
  x = targetX
  y = targetY
  for (let i = 1; i <= 6; i++) {
    await point(x, y, i / 7)
    await snapshot()
  }
  await point(x, y)
  await page.mouse.click(x, y)
  await page.waitForFunction(() => document.getAnimations().length > 0)
  await page.frameLocator('.play-layer:last-child iframe').locator('html[data-flechita-ready]').waitFor()
  for (let i = 1; i <= 8; i++) {
    await page.evaluate((i) => {
      for (const anim of document.getAnimations()) {
        if (i === 8) anim.finish()
        else anim.currentTime = Number(anim.effect!.getTiming().duration) * i / 8
      }
    }, i)
    await snapshot()
  }
  await current.locator('html[data-flechita-ready]').waitFor()
}

try {
  await current.locator('html[data-flechita-ready]').waitFor()
  await point(x, y)
  await click('Cheetah', 36)
  await click('Share sighting')
  await click('Hide location', 34)
  await click('Change choice', 48)
  await click('Include location', 18)
  await current.getByRole('heading', { name: 'Location included' }).waitFor()
  await snapshot(60)
  await browser.close()
  const input = join(frames, '%04d.png')
  const gif = join(output, 'Flechita-flow.gif')
  const movie = join(output, 'Flechita-flow.mp4')
  const filter = 'fps=12,scale=960:-1:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=3:diff_mode=rectangle'
  await $`ffmpeg -loglevel error -y -framerate 24 -i ${input} -c:v libx264 -crf 16 -pix_fmt yuv420p -movflags +faststart ${movie}`
  await $`ffmpeg -loglevel error -y -framerate 24 -i ${input} -filter_complex ${filter} -loop 0 ${gif}`
  console.log(`Recorded ${index} frames in ${output}`)
} finally {
  await browser.close()
  rmSync(frames, { recursive: true, force: true })
}
