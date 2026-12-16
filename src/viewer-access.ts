import { realpathSync, statSync } from 'node:fs'
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path'

/** Only the viewer should make browser writes. Local CLI, MCP and native clients send no Origin. */
export function viewerWrite<R extends Request>(handle: (req: R) => Response | Promise<Response>) {
  return (req: R) => {
    const site = req.headers.get('sec-fetch-site')
    const origin = req.headers.get('origin')
    if ((site && site !== 'same-origin') || (origin !== null && origin !== new URL(req.url).origin)) {
      return new Response('Open Flechita directly to make changes.', { status: 403 })
    }
    return handle(req)
  }
}

/** Pen imports can reference neighboring assets. Resolve links before checking the boundary. */
export function assetPath(document: string, encoded: string): string | undefined {
  const parent = dirname(document)
  try {
    const target = realpathSync(resolve(parent, decodeURIComponent(encoded)))
    const local = relative(parent, target)
    if (isAbsolute(local) || local.split(sep).some((part) => part.startsWith('.'))) return
    if (statSync(target).isFile()) return target
  } catch {
    // Invalid URLs and unavailable files both give a normal missing asset response.
  }
}
