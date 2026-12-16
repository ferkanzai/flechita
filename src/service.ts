/**
 * Opt-in background server. On macOS launchd supervises it. On Windows a Startup shortcut
 * starts it at sign-in and the idle check observes the shortcut being added or removed.
 */
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

import { setWindowsStartup, startupLink, windowsApp } from './windows'
import { CODE_VERSION, codeVersion, FLECHITA_HOME } from './project'

const plist = (name: string) => join(homedir(), 'Library', 'LaunchAgents', `${name}.plist`)
// An existing login service retains its label until the user uninstalls it.
export const SERVICE_LABEL = !existsSync(plist('dev.flechita.server')) && existsSync(plist('dev.easel.server'))
  ? 'dev.easel.server'
  : 'dev.flechita.server'
const PLIST = plist(SERVICE_LABEL)
const domain = () => `gui/${process.getuid?.() ?? 501}`

export function serviceInstalled(): boolean {
  if (process.platform === 'win32') return existsSync(startupLink)
  return process.platform === 'darwin' && existsSync(PLIST)
}

export function installService(): void {
  if (process.platform === 'win32') return setWindowsStartup(true)
  if (process.platform !== 'darwin') throw new Error('Login service requires macOS or Windows.')
  const cli = join(import.meta.dir, 'cli.ts')
  const log = join(FLECHITA_HOME, 'server.log')
  mkdirSync(FLECHITA_HOME, { recursive: true })
  mkdirSync(join(homedir(), 'Library', 'LaunchAgents'), { recursive: true })
  const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')
  writeFileSync(
    PLIST,
    `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${SERVICE_LABEL}</string>
  <key>ProgramArguments</key>
  <array><string>${xml(process.execPath)}</string><string>${xml(cli)}</string><string>serve</string></array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>5</integer>
  <key>ProcessType</key><string>Background</string>
  <key>StandardOutPath</key><string>${xml(log)}</string>
  <key>StandardErrorPath</key><string>${xml(log)}</string>
  <key>EnvironmentVariables</key>
  <dict><key>PATH</key><string>${xml(`${join(homedir(), '.bun', 'bin')}:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin`)}</string></dict>
</dict>
</plist>
`
  )
  spawnSync('launchctl', ['bootout', `${domain()}/${SERVICE_LABEL}`], { stdio: 'ignore' })
  const result = spawnSync('launchctl', ['bootstrap', domain(), PLIST], { encoding: 'utf8' })
  if (result.status !== 0) throw new Error(`launchctl bootstrap failed: ${result.stderr.trim()}`)
}

export function uninstallService(): void {
  if (process.platform === 'win32') return setWindowsStartup(false)
  // The file first: called from the service's own server, bootout ends this process.
  if (existsSync(PLIST)) unlinkSync(PLIST)
  spawnSync('launchctl', ['bootout', `${domain()}/${SERVICE_LABEL}`], { stdio: 'ignore' })
}

/** Whether this process is the login service's server (not one it started, which inherits its environment). */
export function isServiceProcess(): boolean {
  return process.env.XPC_SERVICE_NAME === SERVICE_LABEL && serviceInstalled()
}

/** The environment for a server started from this one: never mistaken for the service's. */
function childEnv() {
  const { XPC_SERVICE_NAME, XPC_FLAGS, ...env } = process.env
  return env
}

/** Starts the service, or restarts it when `restart` (to load new code). */
export function kickService(restart = false): boolean {
  const args = ['kickstart', ...(restart ? ['-k'] : []), `${domain()}/${SERVICE_LABEL}`]
  return spawnSync('launchctl', args, { stdio: 'ignore' }).status === 0
}

/**
 * A running server picks up new code by itself (an update, a pull, an edit): once Flechita's code on
 * disk has changed and stayed the same for a few seconds, the service restarts, and a server
 * started by hand starts its replacement. Open viewers reload when they see the new version.
 */
export function replaceWhenCodeChanges(stop: () => void, every = 3000) {
  let seen = CODE_VERSION
  setInterval(() => {
    const now = codeVersion()
    const settled = now === seen
    seen = now
    if (now === CODE_VERSION || !settled) return
    console.log(`flechita: code changed (${CODE_VERSION} → ${now}), restarting`)
    if (isServiceProcess() && kickService(true)) return
    stop()
    spawn(process.execPath, process.argv.slice(1), { detached: true, windowsHide: true, stdio: 'inherit', env: childEnv() }).unref()
    process.exit(0)
  }, every).unref()
}

const BACKGROUND = join(FLECHITA_HOME, 'background.json')

/** Whether the server runs in the background (the login service), and whether the user was asked. */
export function backgroundState(): { available: boolean; on: boolean; asked: boolean } {
  let asked = false
  try {
    asked = !!JSON.parse(readFileSync(BACKGROUND, 'utf8')).asked
  } catch {}
  return { available: process.platform === 'darwin' || (process.platform === 'win32' && existsSync(windowsApp)), on: serviceInstalled(), asked }
}

/**
 * Turns running in the background on or off, for the server this is called from: it hands over to
 * the service, or to a server of its own that stops when idle. Call after responding.
 */
export function setBackground(on: boolean) {
  mkdirSync(FLECHITA_HOME, { recursive: true })
  writeFileSync(BACKGROUND, JSON.stringify({ asked: true, on }))
  if (process.platform === 'win32') return setWindowsStartup(on)
  const isService = isServiceProcess()
  if (on && !serviceInstalled()) {
    // The service starts a server of its own; this one makes way for it.
    installService()
    process.exit(0)
  }
  if (!on && serviceInstalled()) {
    if (isService) {
      // Removing the service ends this process: start the replacement first, out of its reach.
      const args = ['-c', 'sleep 1; exec "$1" "$2" serve >> "$3" 2>&1', 'flechita', process.execPath, join(import.meta.dir, 'cli.ts'), join(FLECHITA_HOME, 'server.log')]
      spawn('/bin/sh', args, {
        detached: true,
        stdio: 'ignore',
        env: childEnv()
      }).unref()
    }
    uninstallService()
  }
}

/** Remembers the answer without changing anything (the user kept what they had). */
export function markBackgroundAsked() {
  mkdirSync(FLECHITA_HOME, { recursive: true })
  writeFileSync(BACKGROUND, JSON.stringify({ asked: true, on: serviceInstalled() }))
}

/**
 * A server not running in the background stops once nothing uses it: no viewer open (the app or a
 * browser tab) and no request for `idle` ms. Agents start it again when a tool needs it.
 */
export function exitWhenIdle(busy: () => boolean, lastRequest: () => number, idle = 60_000) {
  let lastBusy = Date.now()
  setInterval(() => {
    if ((process.platform === 'win32' && serviceInstalled()) || busy()) lastBusy = Date.now()
    if (Date.now() - Math.max(lastBusy, lastRequest()) < idle) return
    console.log('flechita: nothing uses the server, stopping (it runs in the background only when turned on in Settings)')
    process.exit(0)
  }, 5000).unref()
}
