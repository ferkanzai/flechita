import { expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

process.env.FLECHITA_HOME = mkdtempSync(join(tmpdir(), 'flechita-home-'))

const { openSample, SAMPLE } = await import('../src/sample')
const { findScreen, listFlows, listScreens, loadProject, mapFlow, readScreen, writeScreen } = await import('../src/project')
const { snapshot, restoreVersion } = await import('../src/history')

test('each sample flow reaches both location choices without broken links', () => {
  const project = loadProject(SAMPLE)
  const flows = listFlows(project)
  expect(flows.map((f) => f.name)).toEqual(['Share a sighting', 'From the website'])
  const reached = new Set<string>()
  for (const flow of flows) {
    const map = mapFlow(project, findScreen(project, flow.start)!)
    expect(map.broken).toEqual([])
    expect(map.deadEnds.map((s) => s.id).sort()).toEqual(['hid402', 'loc402'])
    for (const screen of map.screens) reached.add(screen.id)
  }
  expect(reached.size).toBe(listScreens(project).length)
})

test('reopening the demo keeps edits separate from the bundled example', () => {
  const project = openSample()
  expect(project.dir).not.toBe(SAMPLE)
  const file = 'screens/app/share-402.html'
  const original = readFileSync(join(SAMPLE, file), 'utf8')
  const edit = original.replace('Share the location?', 'Show the map?')
  writeFileSync(join(project.dir, file), edit)
  expect(readFileSync(join(openSample().dir, file), 'utf8')).toBe(edit)
  expect(readFileSync(join(SAMPLE, file), 'utf8')).toBe(original)
})

test('restoring a phone screen preserves device chrome and token overrides', () => {
  const project = openSample()
  const screen = findScreen(project, 'ntd402')!
  const { meta, body } = readScreen(project, screen)
  writeScreen(project, screen.file, { ...meta, tokens: [] }, body)
  snapshot(project, screen.file, readFileSync(join(project.dir, 'screens', screen.file), 'utf8'), 12345)
  writeScreen(project, screen.file, { ...meta, device: undefined }, '<main>Changed</main>')
  restoreVersion(project, screen, 'local:12345')
  expect(readScreen(project, screen).meta).toMatchObject({ device: 'iphone-17', tokens: [] })
})
