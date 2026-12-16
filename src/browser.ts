/**
 * Headless Chromium for screenshots, thumbnails and layout checks. One browser per process,
 * started on first use.
 */
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { chromium, type Browser, type Page } from 'playwright-core'

import { brandIcons } from './render'

const bundled = process.platform === 'darwin'
  ? join(import.meta.dir, '..', `chrome-headless-shell-mac-${process.arch}`, 'chrome-headless-shell')
  : join(import.meta.dir, '..', 'chrome-headless-shell-win64', 'chrome-headless-shell.exe')
const executablePath = existsSync(bundled) ? bundled : undefined

let browser: Promise<Browser> | undefined
let idleTimer: Timer | undefined
let busy = 0
const IDLE_MS = 60_000

/** Chromium uses a few hundred MB; it goes away after a minute without captures. */
function scheduleIdleClose() {
  clearTimeout(idleTimer)
  if (busy === 0) idleTimer = setTimeout(() => void closeBrowser(), IDLE_MS)
}

function launch(): Promise<Browser> {
  clearTimeout(idleTimer)
  // Default GPU settings: software rendering (swiftshader) is twice as slow, and WebGL works anyway.
  browser ??= chromium.launch({ headless: true, executablePath }).catch((error) => {
    browser = undefined
    if (executablePath) throw new Error(`Could not start the bundled Chromium: ${error.message}`)
    throw new Error(
      `Could not start Chromium (${error.message}). Run: bunx playwright-core install chromium-headless-shell`
    )
  })
  return browser
}

export async function closeBrowser() {
  clearTimeout(idleTimer)
  if (!browser) return
  const b = await browser.catch(() => undefined)
  browser = undefined
  await b?.close()
}

export interface Capture {
  png: Buffer
  /** One image per requested width, when `widths` was given. */
  images?: Buffer[]
  width: number
  height: number
  issues: string[]
}

export interface CaptureOptions {
  /** JPEG at this quality instead of PNG (thumbnails). */
  jpeg?: number
  /** Scale the image so it is this wide (capped at 2× and by maxSide). */
  width?: number
  /** Several images from one render, scaled to each width (thumbnails at two sizes). */
  widths?: number[]
  /** Device pixel ratio of the image. */
  scale?: number
  /** Capture only this element (a CSS selector inside the screen). */
  selector?: string
  /** Measure layout problems (overflow, clipped text, missing images). */
  check?: boolean
  /** Longest side of the image, in device pixels; larger screens are scaled down. */
  maxSide?: number
}

const PAGE_WIDTH = 4000

/** Renders `url` (a screen served by the Flechita server) and captures its root element. */
export async function captureScreen(url: string, options: CaptureOptions = {}): Promise<Capture> {
  busy++
  try {
    return await capture(url, options)
  } finally {
    busy--
    scheduleIdleClose()
  }
}

async function capture(url: string, options: CaptureOptions): Promise<Capture> {
  const b = await launch()
  // Images scaled to a width are taken at 1× and scaled by the capture itself.
  const scale = options.width || options.widths ? 1 : (options.scale ?? 1)
  const page: Page = await b.newPage({ viewport: { width: PAGE_WIDTH, height: 1000 }, deviceScaleFactor: scale })
  const messages: string[] = []
  page.on('console', (m) => {
    if ((m.type() === 'error' || m.type() === 'warning') && !/GL Driver Message|GPU stall/.test(m.text())) {
      messages.push(`console ${m.type()}: ${m.text()}`)
    }
  })
  page.on('pageerror', (e) => messages.push(`page error: ${e.message}`))
  page.on('requestfailed', (r) => messages.push(`failed to load ${r.url()}`))
  page.on('response', (r) => {
    if (r.status() >= 400) messages.push(`${r.status()} for ${decodeURIComponent(new URL(r.url()).pathname)}`)
  })
  try {
    const response = await page.goto(url, { waitUntil: 'load', timeout: 60_000 })
    if (response && response.status() >= 400) throw new Error(`${response.status()}: ${(await response.text()).slice(0, 200)}`)
    // The runtime marks the page ready once fonts, images and shaders are in.
    await page.waitForSelector('html[data-flechita-ready]', { timeout: 30_000 }).catch(() => messages.push('screen runtime did not finish'))
    const target = options.selector ? page.locator(options.selector).first() : page.locator('body > :first-child')
    const box = await target.boundingBox()
    if (!box) throw new Error(options.selector ? `Nothing matches ${options.selector}` : 'The screen is empty')
    if (box.y + box.height > 1000) await page.setViewportSize({ width: PAGE_WIDTH, height: Math.ceil(box.y + box.height) })
    if (options.widths) {
      const images: Buffer[] = []
      for (const w of options.widths) {
        let k = Math.min(2, w / box.width)
        if (options.maxSide) k = Math.min(k, options.maxSide / Math.max(box.width, box.height))
        images.push(await screenshotScaled(page, box, k, options.jpeg))
      }
      return { png: images.at(-1)!, images, width: Math.round(box.width), height: Math.round(box.height), issues: messages }
    }
    let pageScale = options.width ? Math.min(2, options.width / box.width) : scale
    if (options.maxSide) {
      const longest = Math.max(box.width, box.height) * pageScale
      if (longest > options.maxSide) pageScale = (pageScale * options.maxSide) / longest
    }
    const png =
      pageScale === scale && !options.jpeg
        ? await target.screenshot({ type: 'png', animations: 'disabled' })
        : await screenshotScaled(page, box, pageScale, options.jpeg)
    const issues = options.check ? [...(await layoutIssues(page)), ...messages] : messages
    return { png, width: Math.round(box.width), height: Math.round(box.height), issues: [...new Set(issues)] }
  } finally {
    await page.close()
  }
}

async function screenshotScaled(page: Page, box: { x: number; y: number; width: number; height: number }, scale: number, jpeg?: number) {
  const cdp = await page.context().newCDPSession(page)
  const { data } = await cdp.send('Page.captureScreenshot', {
    format: jpeg ? 'jpeg' : 'png',
    ...(jpeg && { quality: jpeg }),
    clip: { x: box.x, y: box.y, width: box.width, height: box.height, scale },
    // The viewport already covers the screen; capturing beyond it re-renders the page.
    captureBeyondViewport: false
  })
  await cdp.detach()
  return Buffer.from(data, 'base64')
}

/** Layout problems a reviewer would flag: things spilling out, clipped text, broken images. */
async function layoutIssues(page: Page): Promise<string[]> {
  return page.evaluate((brands) => {
    const issues: string[] = []
    const root = document.body.firstElementChild as HTMLElement | null
    if (!root) return ['The screen is empty']
    const rootBox = root.getBoundingClientRect()
    const label = (el: Element) => {
      const name = el.getAttribute('data-name') || el.closest('[data-name]')?.getAttribute('data-name')
      const text = (el as HTMLElement).innerText?.trim().replace(/\s+/g, ' ').slice(0, 40)
      return `<${el.tagName.toLowerCase()}>${name ? ` in "${name}"` : ''}${text ? ` "${text}"` : ''}`
    }
    // Text against the colour behind it, by WCAG AA (4.5:1, 3:1 for large text). Text over an
    // image, a gradient, a shader or anything else laid over its box has no one background colour,
    // so it is left alone, like disabled and hidden text.
    const contrastIssues = (root: HTMLElement, label: (el: Element) => string): string[] => {
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 1
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!
      // The canvas parses any CSS colour (oklch, color-mix, …) into sRGB.
      const rgba = (color: string): [number, number, number, number] => {
        ctx.clearRect(0, 0, 1, 1)
        ctx.fillStyle = 'transparent'
        ctx.fillStyle = color
        ctx.fillRect(0, 0, 1, 1)
        const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data
        return [r!, g!, b!, a! / 255]
      }
      const over = (top: number[], bottom: number[]) => [0, 1, 2].map((i) => top[i]! * top[3]! + bottom[i]! * (1 - top[3]!)).concat(1)
      const luminance = (c: number[]) => {
        const [r, g, b] = c.slice(0, 3).map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4))
        return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
      }
      const hex = (c: number[]) => `#${c.slice(0, 3).map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`
      const overlaps = (a: DOMRect, b: DOMRect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
      // The text colour (with the fading of plain wrappers) and the solid colour behind it, or null.
      const colours = (el: HTMLElement, box: DOMRect): { text: number[]; back: number[] } | null => {
        const style = getComputedStyle(el)
        const text = rgba(style.webkitTextFillColor || style.color)
        const layers: number[][] = []
        let fade = 1
        for (let a: HTMLElement | null = el; a; a = a.parentElement) {
          const s = getComputedStyle(a)
          if (s.backgroundImage !== 'none' || s.mixBlendMode !== 'normal' || s.filter !== 'none') return null
          // Something positioned over or under the text (a photo, a shader canvas, an overlay).
          for (const child of a.children) {
            if (child.contains(el) || child === el) continue
            const cs = getComputedStyle(child)
            if (cs.position !== 'absolute' && cs.position !== 'fixed' && child.tagName !== 'CANVAS' && child.tagName !== 'VIDEO') continue
            if (cs.display !== 'none' && cs.visibility !== 'hidden' && overlaps(child.getBoundingClientRect(), box)) return null
          }
          const bg = rgba(s.backgroundColor)
          const opacity = Number(s.opacity)
          if (bg[3] > 0) {
            if (opacity < 1) return null
            layers.push(bg)
            if (bg[3] >= 1) break
          } else fade *= opacity
          // Screens render on white.
          if (a === root) {
            layers.push([255, 255, 255, 1])
            break
          }
        }
        const back = layers.reduceRight((below, layer) => over(layer, below))
        return { text: [text[0], text[1], text[2], text[3] * fade], back }
      }
      // One line per colour pair: a palette problem shows up once, with where it is.
      const found = new Map<string, { ratio: number; needed: number; texts: string[] }>()
      for (const el of root.querySelectorAll<HTMLElement>('*')) {
        if (el.closest('svg, [aria-hidden="true"], [disabled], [aria-disabled="true"]')) continue
        if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim())) continue
        const style = getComputedStyle(el)
        const box = el.getBoundingClientRect()
        if (box.width === 0 || box.height === 0 || style.visibility === 'hidden') continue
        const c = colours(el, box)
        if (!c || c.text[3]! < 0.1) continue
        const shown = over(c.text, c.back)
        const [hi, lo] = [luminance(shown), luminance(c.back)].sort((x, y) => y - x)
        const ratio = (hi! + 0.05) / (lo! + 0.05)
        const size = parseFloat(style.fontSize)
        const needed = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700) ? 3 : 4.5
        if (ratio >= needed) continue
        const key = `${hex(shown)} on ${hex(c.back)}`
        const pair = found.get(key) ?? found.set(key, { ratio, needed, texts: [] }).get(key)!
        pair.needed = Math.max(pair.needed, needed)
        pair.texts.push(label(el))
      }
      return [...found]
        .slice(0, 8)
        .map(([key, { ratio, needed, texts }]) => {
          const more = texts.length > 3 ? `, and ${texts.length - 3} more` : ''
          // Rounded down, so 4.49 does not read as passing 4.5.
          return `Low contrast ${Math.floor(ratio * 10) / 10}:1 (needs ${needed}:1), ${key}: ${texts.slice(0, 3).join(', ')}${more}`
        })
    }
    // Phone screens (a `device` in the header): what Apple's and Google's guidelines ask of every
    // screen. Content clear of the status bar and the home indicator, touch targets of 44pt (iOS)
    // or 48dp (Android), text no smaller than 11, and the platform's own icons.
    const platformIssues = (root: HTMLElement, rootBox: DOMRect, label: (el: Element) => string, brands: string[]): string[] => {
      const html = document.documentElement
      const platform = html.dataset.flechitaPlatform
      if (!platform) return []
      const ios = platform === 'ios'
      const top = Number(html.dataset.safeTop)
      const bottom = Number(html.dataset.safeBottom)
      const target = Number(html.dataset.touchTarget)
      const out: string[] = []
      const interactive = 'button, a[href], input:not([type="hidden"]), select, textarea, [role="button"], [role="tab"], [role="switch"], [role="checkbox"], [role="radio"], [role="link"], [role="menuitem"], [data-tap]'
      const underTop: string[] = []
      const underBottom: string[] = []
      const small: string[] = []
      const tiny: string[] = []
      const flagged = new Set<Element>()
      for (const el of root.querySelectorAll<HTMLElement>('*')) {
        if (el.closest('svg') && el.tagName.toLowerCase() !== 'svg') continue
        const style = getComputedStyle(el)
        const r = el.getBoundingClientRect()
        if (r.width === 0 || r.height === 0 || style.visibility === 'hidden') continue
        const hasText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim())
        const isControl = el.matches(interactive)
        const isIcon = el.matches('i[data-icon]')
        if (!hasText && !isControl && !isIcon) continue
        // Inside something already reported (a button's label under the status bar).
        let inFlagged = false
        for (let a = el.parentElement; a && !inFlagged; a = a.parentElement) inFlagged = flagged.has(a)
        const ignoreSafeArea = !!el.closest('[data-ignore-safe-area]')
        const y0 = r.top - rootBox.top
        const y1 = r.bottom - rootBox.top
        if (!inFlagged && !ignoreSafeArea && y0 < top - 1 && y1 > 1) {
          underTop.push(label(el))
          flagged.add(el)
        } else if (!inFlagged && !ignoreSafeArea && rootBox.height > 0 && y1 > rootBox.height - bottom + 1 && y0 < rootBox.height) {
          underBottom.push(label(el))
          flagged.add(el)
        }
        // A link inside running text is sized by its line, as on the platforms.
        const inline = el.tagName === 'A' && [...(el.parentElement?.childNodes ?? [])].some((n) => n.nodeType === 3 && n.textContent!.trim())
        if (isControl && !inline && (r.width < target - 0.5 || r.height < target - 0.5)) small.push(`${Math.round(r.width)}×${Math.round(r.height)} ${label(el)}`)
        if (hasText && parseFloat(style.fontSize) < 11 && !el.closest('[aria-hidden="true"]')) tiny.push(`${parseFloat(style.fontSize)}px ${label(el)}`)
      }
      const list = (items: string[]) => items.slice(0, 3).join(', ') + (items.length > 3 ? `, and ${items.length - 3} more` : '')
      if (underTop.length) out.push(`Under the status bar (top ${top}px are the safe area; start content at var(--safe-top), or pt-safe-top): ${list(underTop)}`)
      if (underBottom.length)
        out.push(`Under the ${ios ? 'home indicator' : 'gesture bar'} (bottom ${bottom}px are the safe area; keep controls and text above var(--safe-bottom), or pb-safe-bottom): ${list(underBottom)}`)
      if (small.length) out.push(`Touch targets smaller than ${target}×${target} (${ios ? "Apple's HIG: 44pt" : "Material: 48dp"}); pad the control, not just its drawing: ${list(small)}`)
      if (tiny.length) out.push(`Text smaller than 11 (${ios ? 'iOS' : 'Material'} minimum): ${list(tiny)}`)
      // The platform's own icons, so the build uses the system's.
      const lucide = [...root.querySelectorAll('i[data-icon]')]
        .map((i) => i.getAttribute('data-icon')!)
        .filter((ref) => (ref.startsWith('lucide:') || !ref.includes(':')) && !brands.includes(ref.replace(/^lucide:/, '')))
      if (lucide.length) {
        const set = ios ? 'SF Symbols: data-icon="sf:NAME", search_icons({ set: "sf" })' : 'Material Symbols: data-icon="material:NAME", search_icons({ set: "material" })'
        out.push(`${lucide.length} Lucide icon${lucide.length === 1 ? '' : 's'} on ${ios ? 'an iOS' : 'an Android'} screen (${[...new Set(lucide)].slice(0, 5).join(', ')}); use ${set}`)
      }
      return out
    }
    let outside = 0
    let clipped = 0
    for (const el of root.querySelectorAll<HTMLElement>('*')) {
      if (el.closest('svg') && el.tagName.toLowerCase() !== 'svg') continue
      const r = el.getBoundingClientRect()
      if (r.width === 0 && r.height === 0) continue
      const style = getComputedStyle(el)
      if (style.position === 'fixed') continue
      if (outside < 8 && (r.right > rootBox.right + 1 || r.left < rootBox.left - 1 || (r.bottom > rootBox.bottom + 1 && rootBox.height > 0))) {
        // Only report the outermost element that leaves the screen.
        const parent = el.parentElement?.getBoundingClientRect()
        const parentInside = !parent || (parent.right <= rootBox.right + 1 && parent.left >= rootBox.left - 1 && parent.bottom <= rootBox.bottom + 1)
        // Inside a box that clips it, nothing shows past the screen edge.
        let clippedInside = false
        for (let a = el.parentElement; a && a !== root && !clippedInside; a = a.parentElement) clippedInside = getComputedStyle(a).overflow !== 'visible'
        if (parentInside && !clippedInside) {
          issues.push(`Overflows the screen by ${Math.round(Math.max(r.right - rootBox.right, rootBox.left - r.left, r.bottom - rootBox.bottom))}px: ${label(el)}`)
          outside++
        }
      }
      const hasText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim())
      if (clipped < 8 && hasText && (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1) && (style.overflow !== 'visible' || style.textOverflow === 'ellipsis')) {
        issues.push(`Text is cut off: ${label(el)}`)
        clipped++
      } else if (clipped < 8 && hasText && style.whiteSpace === 'pre' && el.parentElement && !el.closest('[data-clip]')) {
        const parent = el.parentElement
        const p = parent.getBoundingClientRect()
        const overflow = getComputedStyle(parent).overflow
        // A strip of items running off a clipped edge (a marquee, a carousel, a row of chips) is
        // cut off on purpose; a label running out of its box is not.
        const siblings = [...parent.children]
        const before = siblings.slice(0, siblings.indexOf(el))
        const strip = before.length > 0 && (siblings.length >= 3 || before.some((s) => (s as HTMLElement).innerText === el.innerText))
        // A block's box stops at its parent's edge even when its text goes on.
        const right = Math.max(r.right, r.left + el.scrollWidth)
        if (right > p.right + 1 && overflow !== 'visible' && !/auto|scroll/.test(overflow) && !strip) {
          issues.push(`Text runs past its container: ${label(el)}`)
          clipped++
        }
      }
    }
    issues.push(...contrastIssues(root, label))
    issues.push(...platformIssues(root, rootBox, label, brands))
    for (const img of root.querySelectorAll('img')) if (!img.complete || img.naturalWidth === 0) issues.push(`Image did not load: ${img.getAttribute('src')}`)
    for (const icon of root.querySelectorAll('i[data-icon]')) if (!icon.querySelector('svg')) issues.push(`Unknown icon "${icon.getAttribute('data-icon')}"`)
    return issues
  }, brandIcons())
}

export interface Comparison {
  /** The earlier version and the current one side by side, changed areas boxed on the current one. */
  png: Buffer
  areas: { x: number; y: number; width: number; height: number }[]
}

/**
 * Compares two renders of a screen (image URLs at the same scale): marks the areas that differ.
 * `scale` converts image pixels back to screen pixels for the reported areas.
 */
export async function compareImages(beforeUrl: string, afterUrl: string, scale: number): Promise<Comparison> {
  busy++
  try {
    const b = await launch()
    const page = await b.newPage({ viewport: { width: 1600, height: 1200 } })
    try {
      // Read pixels from the local origin without making thumbnails readable by other sites.
      await page.goto(new URL('/api/health', beforeUrl).href)
      const result = await page.evaluate(
        async ({ beforeUrl, afterUrl }) => {
          const load = (src: string) =>
            new Promise<HTMLImageElement>((resolve, reject) => {
              const img = new Image()
              img.onload = () => resolve(img)
              img.onerror = () => reject(new Error(`Could not load ${src}`))
              img.src = src
            })
          const [A, B] = await Promise.all([load(beforeUrl), load(afterUrl)])
          const w = B.naturalWidth
          const h = Math.max(A.naturalHeight, B.naturalHeight)
          const pixels = (img: HTMLImageElement) => {
            const c = document.createElement('canvas')
            c.width = w
            c.height = h
            const ctx = c.getContext('2d')!
            ctx.fillStyle = '#fff'
            ctx.fillRect(0, 0, w, h)
            ctx.drawImage(img, 0, 0)
            return ctx.getImageData(0, 0, w, h).data
          }
          const pa = pixels(A)
          const pb = pixels(B)
          const CELL = 16
          const cols = Math.ceil(w / CELL)
          const rows = Math.ceil(h / CELL)
          const cells = new Uint8Array(cols * rows)
          for (let y = 0; y < h; y++)
            for (let x = 0; x < w; x++) {
              const i = (y * w + x) * 4
              if (Math.abs(pa[i]! - pb[i]!) + Math.abs(pa[i + 1]! - pb[i + 1]!) + Math.abs(pa[i + 2]! - pb[i + 2]!) > 60) cells[Math.floor(y / CELL) * cols + Math.floor(x / CELL)] = 1
            }
          const seen = new Uint8Array(cells.length)
          const areas: { x: number; y: number; width: number; height: number }[] = []
          for (let i = 0; i < cells.length; i++) {
            if (!cells[i] || seen[i]) continue
            let l = cols, t = rows, r = 0, bt = 0
            const stack = [i]
            seen[i] = 1
            while (stack.length) {
              const j = stack.pop()!
              const cx = j % cols
              const cy = Math.floor(j / cols)
              l = Math.min(l, cx); t = Math.min(t, cy); r = Math.max(r, cx); bt = Math.max(bt, cy)
              for (let dy = -2; dy <= 2; dy++)
                for (let dx = -2; dx <= 2; dx++) {
                  const px = cx + dx
                  const py = cy + dy
                  if (px < 0 || py < 0 || px >= cols || py >= rows) continue
                  const n = py * cols + px
                  if (cells[n] && !seen[n]) {
                    seen[n] = 1
                    stack.push(n)
                  }
                }
            }
            areas.push({ x: l * CELL, y: t * CELL, width: (r - l + 1) * CELL, height: (bt - t + 1) * CELL })
          }
          // Before | after, with labels and the changed areas boxed on the after side.
          const pad = 24
          const top = 36
          const out = document.createElement('canvas')
          out.width = A.naturalWidth + w + pad * 3
          out.height = h + top + pad
          const ctx = out.getContext('2d')!
          ctx.fillStyle = '#ececea'
          ctx.fillRect(0, 0, out.width, out.height)
          ctx.fillStyle = '#52525b'
          ctx.font = '600 15px system-ui, sans-serif'
          ctx.fillText('Before', pad, 24)
          ctx.fillText('Now', A.naturalWidth + pad * 2, 24)
          ctx.drawImage(A, pad, top)
          const ox = A.naturalWidth + pad * 2
          ctx.drawImage(B, ox, top)
          ctx.lineWidth = 3
          for (const a of areas) {
            ctx.fillStyle = 'rgba(249,115,22,0.12)'
            ctx.strokeStyle = 'rgb(249,115,22)'
            ctx.fillRect(ox + a.x - 6, top + a.y - 6, a.width + 12, a.height + 12)
            ctx.strokeRect(ox + a.x - 6, top + a.y - 6, a.width + 12, a.height + 12)
          }
          return { data: out.toDataURL('image/png').split(',')[1]!, areas }
        },
        { beforeUrl, afterUrl }
      )
      return {
        png: Buffer.from(result.data, 'base64'),
        areas: result.areas.map((a) => ({
          x: Math.round(a.x / scale),
          y: Math.round(a.y / scale),
          width: Math.round(a.width / scale),
          height: Math.round(a.height / scale)
        }))
      }
    } finally {
      await page.close()
    }
  } finally {
    busy--
    scheduleIdleClose()
  }
}
