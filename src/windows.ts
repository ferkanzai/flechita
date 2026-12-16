import { spawn, spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

const local = process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local')
const roaming = process.env.APPDATA || join(homedir(), 'AppData', 'Roaming')
const programs = join(roaming, 'Microsoft', 'Windows', 'Start Menu', 'Programs')
export const windowsApp = process.env.EASEL_WINDOWS_APP || join(local, 'Programs', 'Easel', 'Easel.exe')
export const startupLink = join(programs, 'Startup', 'Easel Server.lnk')

function shortcut(path: string, args = '') {
  mkdirSync(dirname(path), { recursive: true })
  // Keep paths out of the PowerShell source, including spaces and apostrophes.
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `
    $ErrorActionPreference = 'Stop'
    $link = (New-Object -ComObject WScript.Shell).CreateShortcut($env:EASEL_LINK)
    $link.TargetPath = $env:EASEL_EXE
    $link.Arguments = $env:EASEL_ARGS
    $link.Save()
  `], { windowsHide: true, encoding: 'utf8', env: { ...process.env, EASEL_LINK: path, EASEL_EXE: windowsApp, EASEL_ARGS: args } })
  if (result.status !== 0) throw result.error ?? new Error(result.stderr)
}

export function setWindowsStartup(on: boolean) {
  if (on) {
    if (!existsSync(windowsApp)) throw new Error('Install the Windows client with easel app first.')
    shortcut(startupLink, '--background')
  } else if (existsSync(startupLink)) unlinkSync(startupLink)
}

function writeInstallation(output: string) {
  // The checkout-backed viewer needs both paths even when run directly from build/windows.
  writeFileSync(join(output, 'installation.json'), JSON.stringify({ Bun: process.execPath, Cli: join(import.meta.dir, 'cli.ts') }))
}

export function buildWindowsApp(output: string) {
  const project = join(import.meta.dir, '..', 'windows', 'Easel.csproj')
  const target = process.arch === 'arm64' ? 'win-arm64' : 'win-x64'
  const result = spawnSync('dotnet', ['publish', project, '-c', 'Release', '-r', target, '--self-contained', '-o', output], { stdio: 'inherit' })
  if (result.error) throw new Error('Install the .NET 10 SDK to build Easel for Windows.')
  if (result.status !== 0) throw new Error('Could not publish Easel. Close any running Easel window before reinstalling.')
  writeInstallation(output)
}

export function installWindowsApp(options: { launch: boolean; prebuilt: boolean }) {
  const output = dirname(windowsApp)
  if (options.prebuilt) {
    const source = join(import.meta.dir, '..', 'build', 'windows')
    if (!existsSync(join(source, 'Easel.exe'))) throw new Error('No bundled Windows build. Run easel app without --prebuilt to compile it.')
    cpSync(source, output, { recursive: true })
    writeInstallation(output)
  } else buildWindowsApp(output)
  shortcut(join(programs, 'Easel.lnk'))
  if (options.launch) spawn(windowsApp, [], { detached: true, stdio: 'ignore' }).unref()
}
