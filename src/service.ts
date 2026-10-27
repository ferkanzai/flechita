/**
 * The server as a macOS login service (a launchd agent): it starts at login, restarts if it
 * stops, and is there for the app and for agents whether or not a window is open.
 */
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

import { CODE_VERSION, codeVersion, EASEL_HOME } from './project'

export const SERVICE_LABEL = 'dev.easel.server'
const PLIST = join(homedir(), 'Library', 'LaunchAgents', `${SERVICE_LABEL}.plist`)
const domain = () => `gui/${process.getuid?.() ?? 501}`

export function serviceInstalled(): boolean {
  return process.platform === 'darwin' && existsSync(PLIST)
}

export function installService(): void {
  const cli = join(import.meta.dir, 'cli.ts')
  const log = join(EASEL_HOME, 'server.log')
  mkdirSync(EASEL_HOME, { recursive: true })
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
  spawnSync('launchctl', ['bootout', `${domain()}/${SERVICE_LABEL}`], { stdio: 'ignore' })
  if (existsSync(PLIST)) unlinkSync(PLIST)
}

/** Starts the service, or restarts it when `restart` (to load new code). */
export function kickService(restart = false): boolean {
  const args = ['kickstart', ...(restart ? ['-k'] : []), `${domain()}/${SERVICE_LABEL}`]
  return spawnSync('launchctl', args, { stdio: 'ignore' }).status === 0
}

/**
 * A running server picks up new code by itself (an update, a pull, an edit): once easel's code on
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
    console.log(`easel: code changed (${CODE_VERSION} → ${now}), restarting`)
    if (process.env.XPC_SERVICE_NAME === SERVICE_LABEL) {
      kickService(true)
      return
    }
    stop()
    spawn(process.execPath, process.argv.slice(1), { detached: true, stdio: 'inherit', env: process.env }).unref()
    process.exit(0)
  }, every).unref()
}
