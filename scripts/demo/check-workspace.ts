import { checkSwipe } from '../check-swipe'
import assert from 'node:assert/strict'
import type { Page } from 'playwright-core'
import { edits } from './edits'

/** The public demo is deliberately usable offline. Exercise real canvas picks
 * and pixel comparisons, keeping the clipboard and any Git checkout untouched. */
export async function checkWorkspace(page: Page, picture: (page: Page, name: string) => Promise<void>) {
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true, value: { async writeText(value: string) { document.body.dataset.copied = value } }
    })
  })
  const click = (id: string) => page.locator('#' + id).click()
  const copied = async (id: string) => {
    await click(id)
    return page.locator('body').getAttribute('data-copied')
  }
  const picked = (text: string) => page.locator('#copy-element').filter({ hasText: text }).waitFor()
  const compared = () => page.locator('#compare-summary').filter({ hasText: '1 changed area' }).waitFor()
  const change = (branch: string) => page.getByRole('button', { name: new RegExp(branch) }).click()
  const card = (file: string) => page.locator('.card:not(.placeholder)[data-file="app/' + file + '.html"]')
  const mode = (name: string) => page.getByRole('button', { name, exact: true }).click()
  await picked('share-note')
  assert.equal(await page.locator('#lab-canvas .card').count(), 3)
  assert.equal(await page.locator('.play-layer').count(), 0)
  assert.equal(await copied('copy-screen'), 'ntd402')
  assert.equal(await copied('copy-element'), 'share-note')
  assert.equal(await copied('copy-target'), 'shr402')
  assert.match((await copied('copy-html'))!, /data-id="share-note" data-goto="shr402"/)
  assert.match((await copied('copy-reference'))!, /note-detail-402\.html \(screen ntd402, element share-note\)/)
  await picture(page, 'demo-canvas')
  const location = card('share-402')
  await location.waitFor()
  const rect = (await location.boundingBox())!
  const target = await location.frameLocator('iframe').locator('[data-id="hide-location"]').evaluate(el => {
    const b = el.getBoundingClientRect()
    return (b.y + b.height / 2) / 874
  })
  await page.mouse.click(rect.x + rect.width / 2, rect.y + rect.height * target)
  await picked('hide-location')
  assert.equal(await copied('copy-screen'), 'shr402')
  assert.equal(await copied('copy-target'), 'hid402')
  await page.locator('#pick').selectOption({ label: 'Include location' })
  await picked('show-location')
  await click('review-worktrees')
  await compared()
  assert.match((await page.locator('#compare-copy').textContent())!, /Share sighting.*Preview sharing options/)
  await picture(page, 'demo-side')
  await mode('Swipe')
  await checkSwipe(page)
  await picture(page, 'demo-swipe')
  await mode('Highlight')
  assert(await page.locator('#marks').isVisible())
  await picture(page, 'demo-highlight')
  await page.locator('#base').selectOption('here')
  await compared()
  assert.match((await page.locator('#compare-copy').textContent())!, /Share a link.*Preview sharing options/)
  await change('privacy-note')
  await compared()
  assert.match((await page.locator('#compare-copy').textContent())!, /Show Acacia Ridge/)
  await change('Uncommitted')
  await compared()
  assert(await page.locator('#base').isDisabled())
  // Playing from Changes must use the same wording as the selected worktree.
  for (const edit of edits) {
    await change(edit.branch)
    await compared()
    await click('play-example')
    const frame = page.frameLocator('.play-layer:only-child iframe')
    await frame.getByText(edit.to, { exact: true }).waitFor()
    assert.equal(await page.locator('.play').evaluate(el => el.getBoundingClientRect().width), page.viewportSize()!.width)
    assert.equal(await page.locator('#guide, #review, #prototype').count(), 0)
    if (edit === edits[0]) await page.keyboard.press('Escape')
    else await page.getByRole('button', { name: 'Done' }).click()
    await page.locator('#change-view').waitFor()
    assert.equal(await page.locator('#comparison').getAttribute('data-mode'), 'diff')
    assert((await page.locator('#compare-copy').textContent())!.includes(edit.to))
  }
  await change('share-copy')
  await compared()
  await click('open-copy')
  await picked('share-note')
  assert.match((await copied('copy-html'))!, /data-goto="shr402".*>Preview sharing options</)
  await click('reset-copy')
  await picked('share-note')
  assert.match((await copied('copy-html'))!, />Share sighting</)
  for (const width of [320, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 840 })
    for (const tab of ['changes', 'inspect']) {
      await click(tab)
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width)
    }
  }
  await page.setViewportSize({ width: 1280, height: 900 })
  await click('play-example')
  const player = page.frameLocator('.play-layer:only-child iframe')
  await player.getByRole('button', { name: 'Share sighting' }).waitFor()
  await page.getByRole('button', { name: 'Done' }).click()
  await picked('share-note')
  await page.locator('#focus-screen').selectOption('nts402')
  await click('play-example')
  await player.getByRole('button', { name: 'Cheetah' }).waitFor()
  console.log('Offline canvas picks, ID and reference copying, three edits, both baselines and three comparison modes passed.')
}
