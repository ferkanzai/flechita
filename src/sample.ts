import { cpSync, existsSync, mkdirSync, mkdtempSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { documentPath, FLECHITA_HOME, isDocument, registerProject } from './project'

export const SAMPLE = join(import.meta.dir, '..', 'examples', 'sample.flechita')

/** Give the user a writable copy. Never edit the checkout or a signed application bundle. */
export function openSample() {
  const parent = join(FLECHITA_HOME, 'examples')
  const dir = documentPath(parent, 'field-notes')
  if (!existsSync(dir)) {
    mkdirSync(parent, { recursive: true })
    const staging = mkdtempSync(join(parent, '.sample-'))
    try {
      cpSync(SAMPLE, staging, { recursive: true })
      renameSync(staging, dir)
    } catch (error) {
      // Another launch may have just finished installing the same example.
      if (!isDocument(dir)) throw error
    } finally {
      rmSync(staging, { recursive: true, force: true })
    }
  }
  if (!isDocument(dir)) throw new Error(`The sample folder already exists without a manifest. Check ${dir}.`)
  return registerProject(dir)
}
