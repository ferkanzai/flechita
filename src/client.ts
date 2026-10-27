/** Talking to the easel server from the CLI and the MCP server: start it when it is not running. */
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, openSync } from 'node:fs'
import { join } from 'node:path'

import { CODE_VERSION, DEFAULT_PORT, EASEL_HOME } from './project'
import { kickService, serviceInstalled } from './service'

export const ORIGIN = `http://127.0.0.1:${DEFAULT_PORT}`

async function health(): Promise<{ app?: string; pid?: number; version?: string } | null> {
  try {
    const res = await fetch(`${ORIGIN}/api/health`, { signal: AbortSignal.timeout(800) })
    return res.ok ? ((await res.json()) as { app?: string; pid?: number; version?: string }) : null
  } catch {
    return null
  }
}

async function healthy(): Promise<boolean> {
  const h = await health()
  return h?.app === 'easel' && h.version === CODE_VERSION
}

/** Makes sure the server runs this code, starting (or replacing) it in the background. */
export async function ensureServer(): Promise<string> {
  const running = await health()
  if (running?.app === 'easel' && running.version === CODE_VERSION) return ORIGIN
  if (serviceInstalled() && kickService(running?.app === 'easel')) {
    // The login service runs the server; (re)start it there rather than alongside it.
    for (let i = 0; i < 120; i++) {
      await Bun.sleep(150)
      if (await healthy()) return ORIGIN
    }
    throw new Error(`The easel service did not come back; see ${join(EASEL_HOME, 'server.log')}`)
  }
  if (running?.app === 'easel' && running.pid) {
    // Left running by an older version of easel.
    try {
      process.kill(running.pid)
    } catch {}
    for (let i = 0; i < 20 && (await health()); i++) await Bun.sleep(100)
  }
  mkdirSync(EASEL_HOME, { recursive: true })
  const log = openSync(join(EASEL_HOME, 'server.log'), 'a')
  const child = spawn(process.execPath, [join(import.meta.dir, 'cli.ts'), 'serve'], {
    detached: true,
    stdio: ['ignore', log, log],
    env: process.env
  })
  child.unref()
  for (let i = 0; i < 50; i++) {
    await Bun.sleep(150)
    if (await healthy()) return ORIGIN
  }
  throw new Error(`The easel server did not start; see ${join(EASEL_HOME, 'server.log')}`)
}

export async function serverJson<T>(path: string, init?: RequestInit): Promise<T> {
  const origin = await ensureServer()
  const res = await fetch(`${origin}${path}`, init)
  if (!res.ok) throw new Error(`${res.status}: ${await res.text()}`)
  return res.json() as Promise<T>
}

const APP = '/Applications/Easel.app'

/**
 * Shows a document (and a screen of it) in the viewer: in an open window when there is one,
 * else in Easel.app when installed, else in the browser.
 */
export async function showInViewer(projectId: string, file?: string): Promise<'focused' | 'opened'> {
  const origin = await ensureServer()
  const show = () => serverJson<{ viewers: number }>('/api/show', { method: 'POST', body: JSON.stringify({ id: projectId, file }) })
  if ((await show()).viewers > 0) return 'focused'
  if (process.platform === 'darwin' && existsSync(APP)) {
    spawn('open', [APP], { detached: true, stdio: 'ignore' }).unref()
    for (let i = 0; i < 40; i++) {
      await Bun.sleep(250)
      if ((await show()).viewers > 0) return 'opened'
    }
  }
  const url = `${origin}/#${projectId}${file ? `/${encodeURIComponent(file)}` : ''}`
  const opener = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'explorer' : 'xdg-open'
  spawn(opener, [url], { detached: true, stdio: 'ignore' }).unref()
  return 'opened'
}
