/** Talking to the Flechita server from the CLI and the MCP server: start it when it is not running. */
import { spawn, spawnSync } from 'node:child_process'
import { closeSync, existsSync, mkdirSync, openSync } from 'node:fs'
import { join } from 'node:path'

import { codeVersion, DEFAULT_PORT, SERVER_ID, FLECHITA_HOME } from './project'
import { windowsApp } from './windows'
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

async function healthy(version: string): Promise<boolean> {
  const h = await health()
  return h?.app === SERVER_ID && h.version === version
}

async function stopServer(pid: number) {
  try {
    process.kill(pid)
  } catch {}
  for (let i = 0; i < 30 && (await health()); i++) await Bun.sleep(100)
}

/**
 * A Flechita server that holds the port but does not answer (wedged, e.g. after the Mac slept): the
 * pid of its process, so it can be replaced. Never another program that happens to use the port.
 */
function unresponsiveServer(): number | undefined {
  if (process.platform === 'win32') return undefined
  const lsof = spawnSync('lsof', ['-nP', '-t', `-iTCP:${DEFAULT_PORT}`, '-sTCP:LISTEN'], { encoding: 'utf8' })
  for (const pid of (lsof.stdout ?? '').split('\n').map(Number).filter(Boolean)) {
    const command = spawnSync('ps', ['-o', 'command=', '-p', String(pid)], { encoding: 'utf8' }).stdout ?? ''
    if (/\bcli\.ts serve\b/.test(command)) return pid
  }
}

/** Ends a server that does not answer: asked first, then killed, until the port is free. */
export async function killUnresponsiveServer(): Promise<boolean> {
  const pid = unresponsiveServer()
  if (!pid) return false
  try {
    process.kill(pid)
  } catch {}
  for (let i = 0; i < 20 && unresponsiveServer() === pid; i++) await Bun.sleep(100)
  if (unresponsiveServer() === pid) {
    try {
      process.kill(pid, 'SIGKILL')
    } catch {}
    for (let i = 0; i < 20 && unresponsiveServer() === pid; i++) await Bun.sleep(100)
  }
  return true
}

/**
 * Makes sure the server runs Flechita's current code, starting (or replacing) it in the background.
 * "Current" is the code on disk, not the code this process started with: an agent session started
 * before an update keeps working with the updated server instead of restarting it on every call.
 */
export function ensureServer(): Promise<string> {
  // Parallel tool calls share one check (and at most one restart).
  starting ??= startServerIfNeeded().finally(() => (starting = undefined))
  return starting
}

let starting: Promise<string> | undefined

async function startServerIfNeeded(): Promise<string> {
  const running = await health()
  const version = codeVersion()
  if (running?.app === SERVER_ID && running.version === version) return ORIGIN
  // A server that holds the port without answering would keep the new one from listening.
  if (!running && (await killUnresponsiveServer())) console.error(`flechita: the server on port ${DEFAULT_PORT} did not answer; replacing it`)
  if (process.platform === 'darwin' && DEFAULT_PORT === 4777 && serviceInstalled()) {
    // The login service runs the server. A stale server holding the port (the service's own or one
    // started by hand) goes first, or the new one could not listen and launchd would keep retrying.
    if (running?.app === SERVER_ID && running.pid) await stopServer(running.pid)
    if (kickService(true)) {
      for (let i = 0; i < 120; i++) {
        await Bun.sleep(150)
        if (await healthy(version)) return ORIGIN
      }
      const now = await health()
      throw new Error(
        now?.app === SERVER_ID
          ? `The flechita service runs other code (${now.version}, expected ${version}); see ${join(FLECHITA_HOME, 'server.log')}`
          : `The flechita service did not come back; see ${join(FLECHITA_HOME, 'server.log')}`
      )
    }
  }
  if (running?.app === SERVER_ID && running.pid) await stopServer(running.pid)
  mkdirSync(FLECHITA_HOME, { recursive: true })
  const log = openSync(join(FLECHITA_HOME, 'server.log'), 'a')
  function launch() {
    const child = spawn(process.execPath, [join(import.meta.dir, 'cli.ts'), 'serve'], {
      windowsHide: true,
      detached: true,
      stdio: ['ignore', log, log],
      env: process.env
    })
    child.unref()
    return child
  }
  try {
    let child = launch()
    for (let i = 0; i < 50; i++) {
      await Bun.sleep(150)
      const now = await health()
      if (now?.app === SERVER_ID && now.version === version) return ORIGIN
      // The previous process can still own the port while shutting down. Retry
      // only a failed launch, never a slow start or a responding listener.
      if (!now && child.exitCode !== null && [2, 8, 20, 36].includes(i)) child = launch()
    }
  } finally {
    closeSync(log)
  }
  throw new Error(`The Flechita server did not start; see ${join(FLECHITA_HOME, 'server.log')}`)
}

export async function serverJson<T>(path: string, init?: RequestInit): Promise<T> {
  const origin = await ensureServer()
  const res = await fetch(`${origin}${path}`, init)
  if (!res.ok) throw new Error(`${res.status}: ${await res.text()}`)
  return res.json() as Promise<T>
}

// The standalone app can live anywhere, including ~/Applications.
const bundle = join(import.meta.dir, '../../../..')
const APP = bundle.endsWith('.app') ? bundle : '/Applications/Flechita.app'

/**
 * Shows a document (and a screen of it) in the viewer: in an open window when there is one,
 * else in Flechita.app when installed, else in the browser.
 */
export async function showInViewer(projectId: string, file?: string, play?: { flow?: string }): Promise<'focused' | 'opened'> {
  const origin = await ensureServer()
  const show = () => serverJson<{ viewers: number }>('/api/show', { method: 'POST', body: JSON.stringify({ id: projectId, file, play }) })
  if ((await show()).viewers > 0) return 'focused'
  const windows = process.platform === 'win32' && existsSync(windowsApp)
  if (windows || (process.platform === 'darwin' && existsSync(APP))) {
    spawn(windows ? windowsApp : 'open', windows ? [] : [APP], { detached: true, stdio: 'ignore' }).unref()
    for (let i = 0; i < 40; i++) {
      await Bun.sleep(250)
      if ((await show()).viewers > 0) return 'opened'
    }
  }
  const playQuery = play ? `?play=${encodeURIComponent(play.flow ?? '')}` : ''
  const url = `${origin}/${playQuery}#${projectId}${file ? `/${encodeURIComponent(file)}` : ''}`
  const opener = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'explorer' : 'xdg-open'
  spawn(opener, [url], { detached: true, stdio: 'ignore' }).unref()
  return 'opened'
}
