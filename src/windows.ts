import { version } from '../package.json'
import { spawn, spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

const local = process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local')
const roaming = process.env.APPDATA || join(homedir(), 'AppData', 'Roaming')
const programs = join(roaming, 'Microsoft', 'Windows', 'Start Menu', 'Programs')
export const windowsApp = process.env.FLECHITA_WINDOWS_APP || process.env.EASEL_WINDOWS_APP || join(local, 'Programs', 'Flechita', 'Flechita.exe')
const currentLink = join(programs, 'Startup', 'Flechita Server.lnk')
const previousLink = join(programs, 'Startup', 'Easel Server.lnk')
export const startupLink = !existsSync(currentLink) && existsSync(previousLink) ? previousLink : currentLink

function shortcut(path: string, args = '') {
  mkdirSync(dirname(path), { recursive: true })
  // Keep paths out of the PowerShell source, including spaces and apostrophes.
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `
    $ErrorActionPreference = 'Stop'
    $link = (New-Object -ComObject WScript.Shell).CreateShortcut($env:FLECHITA_LINK)
    $link.TargetPath = $env:FLECHITA_EXE
    $link.Arguments = $env:FLECHITA_ARGS
    $link.Save()
  `], { windowsHide: true, encoding: 'utf8', env: { ...process.env, FLECHITA_LINK: path, FLECHITA_EXE: windowsApp, FLECHITA_ARGS: args } })
  if (result.status !== 0) throw result.error ?? new Error(result.stderr)
}

export function setWindowsStartup(on: boolean) {
  if (on) {
    if (!existsSync(windowsApp)) throw new Error('Install the Windows client with flechita app first.')
    shortcut(startupLink, '--background')
  } else if (existsSync(startupLink)) unlinkSync(startupLink)
}

function writeInstallation(output: string) {
  // The checkout-backed viewer needs both paths even when run directly from build/windows.
  writeFileSync(join(output, 'installation.json'), JSON.stringify({ Bun: process.execPath, Cli: join(import.meta.dir, 'cli.ts') }))
}

export function buildWindowsApp(output: string) {
  const project = join(import.meta.dir, '..', 'windows', 'Flechita.csproj')
  const target = process.arch === 'arm64' ? 'win-arm64' : 'win-x64'
  const result = spawnSync('dotnet', ['publish', project, '-c', 'Release', '-r', target, '--self-contained', `-p:Version=${version}`, '-o', output], { stdio: 'inherit' })
  if (result.error) throw new Error('Install the .NET 10 SDK to build Flechita for Windows.')
  if (result.status !== 0) throw new Error('Could not publish Flechita. Close any running Flechita window before reinstalling.')
  writeInstallation(output)
}

export function installWindowsApp(options: { launch: boolean; prebuilt: boolean }) {
  const output = dirname(windowsApp)
  if (options.prebuilt) {
    const source = join(import.meta.dir, '..', 'build', 'windows')
    if (!existsSync(join(source, 'Flechita.exe'))) throw new Error('No bundled Windows build. Run flechita app without --prebuilt to compile it.')
    cpSync(source, output, { recursive: true })
    writeInstallation(output)
  } else buildWindowsApp(output)
  shortcut(join(programs, 'Flechita.lnk'))
  if (options.launch) spawn(windowsApp, [], { detached: true, stdio: 'ignore' }).unref()
}
