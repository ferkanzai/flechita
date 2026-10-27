#!/usr/bin/env bun
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

import { DEFAULT_PORT, findDocuments, findScreen, initProject, isDocument, listPages, listScreens, registerProject } from './project'

const HELP = `easel: designs your agents make, as files, on a canvas you review.

Usage:
  easel open [path | screen]    Open a .easel document (or the one in this repository) in the viewer
  easel import <file.pen>       Convert a pen.dev file into <name>.easel next to it (--name <name>)
  easel init                    Create design/<name>.easel here (--name <name>)
  easel list                    List the pages and screens of this repository's document
  easel screenshot <screen>     Save a PNG (-o <file>, --theme mode:dark, --scale 2)
  easel app                     Install Easel.app and the login service (macOS)
  easel service install|uninstall  Run the server at login (macOS)
  easel serve                   Run the server in this terminal
  easel stop                    Stop the server
  easel mcp                     Run the MCP server on stdio (for agents)
  easel setup                   Register the MCP server with Claude Code (user scope)

Viewer: http://127.0.0.1:${DEFAULT_PORT}`

const [command, ...rest] = process.argv.slice(2)

function project() {
  const docs = findDocuments(process.cwd())
  if (docs.length === 0) {
    console.error('No .easel document here. Run `easel init` or `easel import <file.pen>`.')
    process.exit(1)
  }
  if (docs.length > 1) console.warn(`Several documents here; using ${docs[0]}`)
  return registerProject(docs[0]!)
}

switch (command) {
  case 'serve': {
    const { startServer } = await import('./server')
    try {
      const server = startServer()
      console.log(`easel: http://${server.hostname}:${server.port}`)
    } catch (error) {
      console.error(`easel: could not listen on port ${DEFAULT_PORT} (${(error as Error).message}). Is another server running? \`easel stop\``)
      process.exit(1)
    }
    break
  }
  case 'mcp': {
    await import('./mcp')
    break
  }
  case 'open': {
    const { showInViewer } = await import('./client')
    const arg = rest[0]
    const asPath = arg && existsSync(resolve(arg)) ? resolve(arg) : undefined
    const docs = asPath ? (isDocument(asPath) ? [asPath] : findDocuments(asPath)) : []
    const p = docs[0] ? registerProject(docs[0]) : project()
    const screen = arg && !asPath ? findScreen(p, arg) : undefined
    if (arg && !asPath && !screen) {
      console.error(`No screen or file "${arg}"`)
      process.exit(1)
    }
    const how = await showInViewer(p.id, screen?.file)
    console.log(`${how === 'focused' ? 'Showing' : 'Opened'} ${screen?.name ?? p.config.name}`)
    process.exit(0)
  }
  case 'import': {
    const { values, positionals } = parseArgs({ args: rest, allowPositionals: true, options: { name: { type: 'string' } } })
    const file = positionals[0]
    if (!file || !file.endsWith('.pen')) {
      console.error('Usage: easel import <file.pen> [--name <name>]')
      process.exit(1)
    }
    const { convertPen, packageFor } = await import('./pen/convert')
    const out = packageFor(file, values.name)
    const started = performance.now()
    const result = convertPen(resolve(file), out, { name: values.name })
    console.log(
      `Imported ${result.screens} screens on ${result.pages} page${result.pages === 1 ? '' : 's'} (${result.nodes} elements, ${result.instances} component instances) into ${out} in ${Math.round(performance.now() - started)} ms.`
    )
    for (const w of result.warnings.slice(0, 20)) console.warn(`  warning: ${w}`)
    break
  }
  case 'init': {
    const { values } = parseArgs({ args: rest, options: { name: { type: 'string' }, dir: { type: 'string' } } })
    const parent = resolve(values.dir ?? join(process.cwd(), 'design'))
    const p = initProject(parent, values.name ?? basename(process.cwd()))
    console.log(`Created ${p.dir}`)
    break
  }
  case 'list': {
    const p = project()
    for (const page of listPages(p)) {
      console.log(`\n${page.name} (${page.screens})`)
      for (const s of listScreens(p, page.dir)) console.log(`  ${s.file.padEnd(56)} ${s.name}`)
    }
    break
  }
  case 'screenshot': {
    const { values, positionals } = parseArgs({
      args: rest,
      allowPositionals: true,
      options: { out: { type: 'string', short: 'o' }, theme: { type: 'string' }, scale: { type: 'string' } }
    })
    const p = project()
    const screen = positionals[0] ? findScreen(p, positionals[0]) : undefined
    if (!screen) {
      console.error(`No screen "${positionals[0] ?? ''}"`)
      process.exit(1)
    }
    const { ensureServer } = await import('./client')
    const { captureScreen, closeBrowser } = await import('./browser')
    const origin = await ensureServer()
    const theme = values.theme ? `&theme=${encodeURIComponent(values.theme)}` : ''
    const shot = await captureScreen(`${origin}/p/${p.id}/render?file=${encodeURIComponent(screen.file)}${theme}`, {
      scale: Number(values.scale ?? 2),
      check: true
    })
    const out = resolve(values.out ?? `${basename(screen.file, '.html')}.png`)
    mkdirSync(dirname(out), { recursive: true })
    writeFileSync(out, shot.png)
    console.log(`${out} (${shot.width}×${shot.height})`)
    for (const issue of shot.issues) console.log(`  ${issue}`)
    await closeBrowser()
    process.exit(0)
  }
  case 'app': {
    if (process.platform !== 'darwin') {
      console.error('Easel.app is for macOS. Elsewhere, run `easel service`-less: `easel open`.')
      process.exit(1)
    }
    const { installService } = await import('./service')
    installService()
    console.log('Login service installed: the server runs from login, for the app and for agents.')
    const build = spawnSync(process.execPath, [join(import.meta.dir, '..', 'scripts', 'build-app.ts')], { stdio: 'inherit' })
    if (build.status !== 0) process.exit(build.status ?? 1)
    spawnSync('open', ['/Applications/Easel.app'])
    break
  }
  case 'service': {
    const { installService, uninstallService, serviceInstalled } = await import('./service')
    if (rest[0] === 'install') {
      installService()
      console.log('Installed: the easel server now starts at login and restarts if it stops.')
    } else if (rest[0] === 'uninstall') {
      uninstallService()
      console.log('Removed the login service. The server now starts only when a tool needs it.')
    } else {
      console.log(serviceInstalled() ? 'The login service is installed.' : 'No login service. Install it with `easel service install`.')
    }
    break
  }
  case 'stop': {
    const { serviceInstalled } = await import('./service')
    if (serviceInstalled()) {
      console.log('The server runs as a login service and would come straight back. Use `easel service uninstall` to stop it for good.')
      break
    }
    try {
      const res = await fetch(`http://127.0.0.1:${DEFAULT_PORT}/api/health`)
      const { pid } = (await res.json()) as { pid: number }
      process.kill(pid)
      console.log('Stopped the easel server.')
    } catch {
      console.log('The easel server is not running.')
    }
    break
  }
  case 'setup': {
    const cli = resolve(import.meta.path)
    spawnSync('claude', ['mcp', 'remove', '--scope', 'user', 'easel'], { stdio: 'ignore' })
    const claude = spawnSync('claude', ['mcp', 'add', '--scope', 'user', 'easel', '--', process.execPath, cli, 'mcp', '--agent', 'claude-code'], { stdio: 'inherit' })
    if (claude.status === 0) console.log('Registered the easel MCP server with Claude Code for every project.')
    else console.log(`Could not run \`claude\`. Register it by hand:\n  claude mcp add --scope user easel -- ${process.execPath} ${cli} mcp --agent claude-code`)
    console.log(`\nOther agents (Codex, Cursor, OpenCode, …): turn them on in the viewer's Settings (⌘,), or use an MCP server on stdio with command\n  ${process.execPath} ${cli} mcp`)
    break
  }
  default:
    console.log(HELP)
    if (command && command !== 'help' && command !== '--help' && command !== '-h') process.exit(1)
}

