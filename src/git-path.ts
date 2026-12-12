import { relative, sep } from 'node:path'

// Git returns slash-separated names and expects them in revision:path on every OS.
export function gitRelative(root: string, file: string) {
  return relative(root, file).split(sep).join('/')
}
