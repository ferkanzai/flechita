import { expect, test } from 'bun:test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

process.env.FLECHITA_HOME = mkdtempSync(join(tmpdir(), 'flechita-home-'))

const { deleteFlow, gotoTargets, initProject, invalidateScreens, listFlows, loadProject, mapFlow, saveFlow, findScreen, writeScreen } = await import('../src/project')

function screen(project: ReturnType<typeof initProject>, id: string, name: string, body: string) {
  writeScreen(project, `${id}.html`, { id, name, x: 0, y: 0, width: 402, height: 874 }, body)
}

test('data-goto targets are read once each, in order', () => {
  expect(gotoTargets(`<div data-goto="b1"><a data-goto='back'></a><i data-goto="b1"></i><p data-goto=""></p></div>`)).toEqual(['b1', 'back'])
})

test('a flow reaches what its links reach, and says what is broken and where it ends', () => {
  const project = initProject(mkdtempSync(join(tmpdir(), 'flechita-flows-')), 'Flows')
  screen(project, 'aaa111', 'Welcome', `<div><button data-goto="bbb222">Start</button></div>`)
  screen(project, 'bbb222', 'Question', `<div><button data-goto="back">Back</button><button data-goto="Done">Yes</button><button data-goto="nope">No</button></div>`)
  screen(project, 'ccc333', 'Done', `<div><button data-goto="back">Close</button></div>`)
  screen(project, 'ddd444', 'Elsewhere', `<div></div>`)
  invalidateScreens(project)
  const map = mapFlow(project, findScreen(project, 'aaa111')!)
  expect(map.screens.map((s) => s.id)).toEqual(['aaa111', 'bbb222', 'ccc333'])
  expect(map.broken.map((b) => b.target)).toEqual(['nope'])
  expect(map.deadEnds.map((s) => s.id)).toEqual(['ccc333'])
})

test('flows are saved in the manifest, renamed, and removed', () => {
  const project = initProject(mkdtempSync(join(tmpdir(), 'flechita-flows-')), 'Flows')
  saveFlow(project, { name: 'Option A', start: 'aaa111' })
  saveFlow(project, { name: 'Option B', start: 'bbb222', description: 'Try first' })
  expect(() => saveFlow(project, { name: 'option b', start: 'x' }, 'Option A')).toThrow()
  saveFlow(project, { name: 'Option A — Plan first', start: 'aaa111' }, 'Option A')
  expect(listFlows(loadProject(project.dir)).map((f) => f.name)).toEqual(['Option A — Plan first', 'Option B'])
  deleteFlow(project, 'option b')
  deleteFlow(project, 'Option A — Plan first')
  expect(loadProject(project.dir).config.flows).toBeUndefined()
})
