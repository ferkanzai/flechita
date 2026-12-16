import assert from 'node:assert/strict'
import type { Page } from 'playwright-core'

/** Enforce the same control and reveal direction in Changes, on the homepage and offline. */
export async function checkSwipe(page: Page) {
  const range = page.getByRole('slider', { name: 'Swipe between versions' })
  const overlay = page.locator('.cmp-swipe:visible')
  await range.waitFor()
  const layout = await range.evaluate(el => {
    const slider = el.getBoundingClientRect()
    const area = el.parentElement!.getBoundingClientRect()
    return {
      center: slider.x + slider.width / 2 - (area.x + area.width / 2),
      gap: area.bottom - slider.bottom,
      width: slider.width,
      expected: Math.min(420, area.width * .6),
      visible: getComputedStyle(el).opacity
    }
  })
  assert(Math.abs(layout.center) < 1 && Math.abs(layout.gap - 16) < 1)
  assert(Math.abs(layout.width - layout.expected) < 1 && layout.visible === '1')
  for (const [key, cut] of [['Home', 100], ['ArrowRight', 99], ['End', 0]] as const) {
    await range.press(key)
    const clip = await overlay.evaluate(el => getComputedStyle(el).clipPath)
    assert(clip.startsWith('inset(') && (cut ? clip.includes(cut + '%') : !/[1-9]/.test(clip)), clip)
    assert.equal(await range.getAttribute('aria-valuetext'), (100 - cut) + '% original, ' + cut + '% updated')
  }
  await range.fill('45')
}
