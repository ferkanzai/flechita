import type { DocDetail, ScreenInfo } from '../../src/viewer/api'
import { applyEdit, type Edit } from './edits'

export const { detail, html, files, frames } = JSON.parse(document.getElementById('sample')!.textContent!) as {
  detail: Pick<DocDetail, 'id' | 'screens' | 'flows'>
  html: Record<string, string>
  files: Record<string, string>
  frames: Record<string, string>
}
export const screenById = (id: string) => detail.screens.find(s => s.id === id)!
export const screenByFile = (file: string) => detail.screens.find(s => s.file === file)!

export function source(screen: ScreenInfo, edit?: Edit) {
  const page = html[screen.file]!
  return screen.id === edit?.screen ? applyEdit(page, edit) : page
}

export function srcdoc(screen: ScreenInfo, play: boolean, edit?: Edit) {
  const page = source(screen, edit)
  // Canvas uses the same runtime to pick elements instead of following links.
  return (play ? page : page.replace(' data-flechita-play', '')).replace(/src="([^"]+)"/g, (_, key) => {
    if (!files[key]) throw new Error(`Missing demo asset: ${key}`)
    return `src="${files[key]}"`
  })
}
