#!/usr/bin/env bun
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { parseArgs } from 'node:util'

import { DEFAULT_PORT, EXTENSION, findDocuments, findElement, findScreen, initProject, isDocument, listPages, listScreens, registerProject, type Project, type Screen } from './project'

const HELP = `Easel — Review HTML prototypes and show your coding agent exactly what to change.

Usage:
  easel demo                    Play a local copy of Field notes. Choose Done for the canvas
  easel open [path | screen]    Open a .easel document (or the one in this repository) in the viewer
  easel import <file.pen>       Convert a Pen.dev file into <name>.easel next to it (--name <name>)
  easel init                    Create design/<name>.easel here (--name <name>)
  easel list                    List the pages and screens of this repository's document
  easel screenshot <screen>     Save a PNG (-o <file>, --theme mode:dark, --scale 2). <screen> is a file,
                                id or name, a screen file's path, or an element's data-id; --element <id>
                                or --selector <css> captures one element of the screen

  open, list and screenshot use the document in this repository; -d <path to .easel> names another.
  easel app                     Install the desktop app (macOS or Windows)
  easel service install|uninstall  Run the server in the background, from login (macOS or Windows)
  easel serve                   Run the server in this terminal
  easel stop                    Stop the server
  easel mcp                     Run the MCP server on stdio (for agents)
  easel setup                   Register the MCP server with Claude Code (user scope)

Viewer: http://127.0.0.1:${DEFAULT_PORT}`

const [command, ...rest] = process.argv.slice(2)

/** The document `-d` names (a .easel path, or a folder holding one), else the one here. */
function project(doc?: string): Project {
  const start = doc ? resolve(doc) : process.cwd()
  if (doc && !existsSync(start)) {
    console.error(`No such file or folder: ${start}`)
    process.exit(1)
  }
  const docs = findDocuments(start)
  if (docs.length === 0) {
    console.error(`No .easel document ${doc ? `in ${start}` : 'here'}. Run \`easel init\` or \`easel import <file.pen>\`, or pass -d <path to .easel>.`)
    process.exit(1)
  }
  if (docs.length > 1) console.warn(`Several documents here; using ${docs[0]} (pass -d to pick one)`)
  return registerProject(docs[0]!)
}

/** A screen file given as a path (e.g. design/app.easel/screens/home/a.html): its document and screen. */
function screenFromPath(ref: string): { project: Project; screen: Screen } | undefined {
  const path = resolve(ref)
  if (!ref.endsWith('.html') || !existsSync(path)) return undefined
  const marker = `${EXTENSION}${sep}screens${sep}`
  const at = path.lastIndexOf(marker)
  if (at < 0) return undefined
  const p = project(path.slice(0, at + EXTENSION.length))
  const screen = findScreen(p, relative(join(p.dir, 'screens'), path).split(sep).join('/'))
  return screen ? { project: p, screen } : undefined
}

const docOption = { document: { type: 'string', short: 'd' } } as const

switch (command) {
  case 'serve': {
    const { startServer } = await import('./server')
    try {
      const server = startServer()
      console.log(`easel: http://${server.hostname}:${server.port}`)
      const { replaceWhenCodeChanges } = await import('./service')
      replaceWhenCodeChanges(() => server.stop(true))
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
  case 'demo': {
    const { openSample } = await import('./sample')
    const { showInViewer } = await import('./client')
    const sample = openSample()
    await showInViewer(sample.id, undefined, {})
    console.log(`Playing Field notes from ${sample.dir}`)
    process.exit(0)
  }
  case 'open': {
    const { showInViewer } = await import('./client')
    const { values, positionals } = parseArgs({ args: rest, allowPositionals: true, options: docOption })
    const arg = positionals[0]
    const fromPath = arg ? screenFromPath(arg) : undefined
    const asPath = arg && !fromPath && existsSync(resolve(arg)) ? resolve(arg) : undefined
    const docs = asPath ? (isDocument(asPath) ? [asPath] : findDocuments(asPath)) : []
    const p = fromPath?.project ?? (docs[0] ? registerProject(docs[0]) : project(values.document))
    const screen = fromPath?.screen ?? (arg && !asPath ? findScreen(p, arg) : undefined)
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
    const { values } = parseArgs({ args: rest, options: docOption })
    const p = project(values.document)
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
      options: {
        ...docOption,
        out: { type: 'string', short: 'o' },
        theme: { type: 'string' },
        scale: { type: 'string' },
        element: { type: 'string', short: 'e' },
        selector: { type: 'string', short: 's' }
      }
    })
    const ref = positionals[0] ?? ''
    let target = ref ? screenFromPath(ref) : undefined
    let element = values.element?.replace(/^#/, '')
    if (!target && ref) {
      const p = project(values.document)
      const screen = findScreen(p, ref)
      if (screen) target = { project: p, screen }
      else {
        // An element id (data-id) on its own: the screen that holds it.
        const holder = /^#?[\w-]{3,}$/.test(ref.trim()) ? findElement(p, ref) : undefined
        if (holder) {
          target = { project: p, screen: holder }
          element ??= ref.trim().replace(/^#/, '')
        }
      }
    }
    if (!target && !ref && element) {
      const p = project(values.document)
      const holder = findElement(p, element)
      if (holder) target = { project: p, screen: holder }
    }
    if (!target) {
      console.error(ref ? `No screen or element "${ref}"` : 'Usage: easel screenshot <screen> [-d <document>] [--element <data-id>] [-o <file>]')
      process.exit(1)
    }
    const { project: p, screen } = target
    const selector = values.selector ?? (element ? `[data-id="${element}"]` : undefined)
    const { ensureServer } = await import('./client')
    const { captureScreen, closeBrowser } = await import('./browser')
    const origin = await ensureServer()
    const theme = values.theme ? `&theme=${encodeURIComponent(values.theme)}` : ''
    const url = `${origin}/p/${p.id}/render?file=${encodeURIComponent(screen.file)}${theme}`
    const shot = await captureScreen(url, {
      scale: Number(values.scale ?? 2),
      selector,
      check: true
    }).catch(async (error: Error) => {
      console.error(error.message)
      await closeBrowser()
      process.exit(1)
    })
    const out = resolve(values.out ?? `${basename(screen.file, '.html')}${element ? `-${element}` : ''}.png`)
    mkdirSync(dirname(out), { recursive: true })
    writeFileSync(out, shot.png)
    console.log(`${out} (${shot.width}×${shot.height})${selector ? ` ${selector} in ${screen.file}` : ''}`)
    for (const issue of shot.issues) console.log(`  ${issue}`)
    console.log(`Rendered page: ${url}`)
    await closeBrowser()
    process.exit(0)
  }
  case 'start-server': {
    const { ensureServer } = await import('./client')
    console.log(await ensureServer())
    break
  }
  case 'app': {
    if (process.platform === 'win32') {
      const { installWindowsApp } = await import('./windows')
      installWindowsApp({ launch: !rest.includes('--no-launch'), prebuilt: rest.includes('--prebuilt') })
      break
    }
    if (process.platform !== 'darwin') {
      console.error('The desktop app requires macOS or Windows. Use `easel open` in a browser.')
      process.exit(1)
    }
    const build = spawnSync(process.execPath, [join(import.meta.dir, '..', 'scripts', 'build-app.ts')], { stdio: 'inherit' })
    if (build.status !== 0) process.exit(build.status ?? 1)
    if (!rest.includes('--no-launch')) spawnSync('open', ['/Applications/Easel.app'])
    break
  }
  case 'service': {
    const { installService, uninstallService, serviceInstalled, markBackgroundAsked } = await import('./service')
    if (rest[0] === 'install') {
      installService()
      markBackgroundAsked()
      if (process.platform === 'win32') await (await import('./client')).ensureServer()
      console.log('The easel server now starts at login.')
    } else if (rest[0] === 'uninstall') {
      uninstallService()
      markBackgroundAsked()
      console.log('Removed the login service. The server now runs only while the app or an agent uses it.')
    } else {
      console.log(serviceInstalled() ? 'The login service is installed.' : 'No login service. Install it with `easel service install`.')
    }
    break
  }
  case 'stop': {
    const { serviceInstalled } = await import('./service')
    if (process.platform === 'darwin' && DEFAULT_PORT === 4777 && serviceInstalled()) {
      console.log('The server runs as a login service and would come straight back. Use `easel service uninstall` to stop it for good.')
      break
    }
    try {
      const res = await fetch(`http://127.0.0.1:${DEFAULT_PORT}/api/health`, { signal: AbortSignal.timeout(2000) })
      const { app, pid } = (await res.json()) as { app?: string; pid?: number }
      if (!res.ok || app !== 'easel' || !pid || !Number.isInteger(pid) || pid <= 1) {
        console.error(`No Easel server identified on port ${DEFAULT_PORT}.`)
        process.exit(1)
      }
      process.kill(pid)
      console.log('Stopped the easel server.')
    } catch {
      const { killUnresponsiveServer } = await import('./client')
      console.log((await killUnresponsiveServer()) ? 'Stopped the easel server (it was not answering).' : 'The easel server is not running.')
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

