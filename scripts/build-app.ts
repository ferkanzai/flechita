/**
 * Builds Easel.app (macos/Easel.swift + an icon + Info.plist) and installs it in /Applications.
 * Usage: bun scripts/build-app.ts [--no-install]
 * scripts/desktop-release.py uses --portable to supply the runtime before signing.
 */
import { $ } from 'bun'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'

const ROOT = join(import.meta.dir, '..')
const portable = process.argv.includes('--portable')
const targetArch = (portable && process.argv.find((arg) => arg.startsWith('--arch='))?.split('=')[1]) || process.arch
if (targetArch !== 'arm64' && targetArch !== 'x64') throw new Error('Expected arm64 or x64')
const BUILD = join(ROOT, 'build', portable ? `macos-${targetArch}` : '')
const APP = join(BUILD, 'Easel.app')
const CONTENTS = join(APP, 'Contents')
const install = !portable && !process.argv.includes('--no-install')
const version = (await Bun.file(join(ROOT, 'package.json')).json()).version ?? '0.1.0'

if (process.platform === 'win32') {
  const { buildWindowsApp, installWindowsApp } = await import('../src/windows')
  if (install) installWindowsApp({ launch: false, prebuilt: false })
  else buildWindowsApp(join(BUILD, 'windows'))
  process.exit(0)
}

rmSync(APP, { recursive: true, force: true })
mkdirSync(join(CONTENTS, 'MacOS'), { recursive: true })
mkdirSync(join(CONTENTS, 'Resources'), { recursive: true })

console.log('Compiling…')
const arch = targetArch === 'arm64' ? 'arm64' : 'x86_64'
await $`swiftc -O -swift-version 5 -target ${arch}-apple-macos13.0 -framework Cocoa -framework WebKit ${join(ROOT, 'macos', 'Easel.swift')} -o ${join(CONTENTS, 'MacOS', 'Easel')}`

console.log('Drawing the icon…')
await icon(join(CONTENTS, 'Resources', 'Easel.icns'))

const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')
writeFileSync(
  join(CONTENTS, 'Info.plist'),
  `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>Easel</string>
  <key>CFBundleDisplayName</key><string>Easel</string>
  <key>CFBundleIdentifier</key><string>dev.easel.app</string>
  <key>CFBundleExecutable</key><string>Easel</string>
  <key>CFBundleIconFile</key><string>Easel</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>${version}</string>
  <key>CFBundleVersion</key><string>${version}</string>
  <key>LSMinimumSystemVersion</key><string>13.0</string>
  <key>LSApplicationCategoryType</key><string>public.app-category.graphics-design</string>
  <key>NSPrincipalClass</key><string>NSApplication</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSSupportsAutomaticGraphicsSwitching</key><true/>
  <key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
  <key>UTExportedTypeDeclarations</key>
  <array><dict>
    <key>UTTypeIdentifier</key><string>dev.easel.document</string>
    <key>UTTypeDescription</key><string>Easel document</string>
    <key>UTTypeConformsTo</key><array><string>com.apple.package</string><string>public.composite-content</string></array>
    <key>UTTypeIconFile</key><string>Easel</string>
    <key>UTTypeTagSpecification</key><dict><key>public.filename-extension</key><array><string>easel</string></array></dict>
  </dict></array>
  <key>CFBundleDocumentTypes</key>
  <array>
    <dict>
      <key>CFBundleTypeName</key><string>Easel document</string>
      <key>CFBundleTypeRole</key><string>Viewer</string>
      <key>LSHandlerRank</key><string>Owner</string>
      <key>LSTypeIsPackage</key><true/>
      <key>CFBundleTypeIconFile</key><string>Easel</string>
      <key>LSItemContentTypes</key><array><string>dev.easel.document</string></array>
    </dict>
    <dict>
      <key>CFBundleTypeName</key><string>pen.dev file</string>
      <key>CFBundleTypeRole</key><string>Viewer</string>
      <key>LSHandlerRank</key><string>Alternate</string>
      <key>CFBundleTypeExtensions</key><array><string>pen</string></array>
    </dict>
  </array>
  ${portable ? '' : `<key>EaselPort</key><string>${Number(process.env.EASEL_PORT ?? 4777)}</string>
  <key>EaselBun</key><string>${xml(process.execPath)}</string>
  <key>EaselCLI</key><string>${xml(join(ROOT, 'src', 'cli.ts'))}</string>`}
</dict>
</plist>
`
)

if (!portable) await $`codesign --force --sign - ${APP}`.quiet()
console.log(`Built ${APP}`)

if (install) {
  const target = '/Applications/Easel.app'
  if (existsSync(target)) {
    // Quit a running copy so the new one replaces it.
    await $`osascript -e 'quit app "Easel"'`.quiet().nothrow()
    rmSync(target, { recursive: true, force: true })
  }
  await $`ditto ${APP} ${target}`
  await $`/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f ${target}`.quiet().nothrow()
  console.log(`Installed ${target}`)
}

/** The app icon: the easel mark on the macOS icon grid, rendered at every size. */
async function icon(out: string) {
  // A brush painting a phone into being: the top is painted, the rest still a sketch.
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#3d4049"/><stop offset=".55" stop-color="#25272d"/><stop offset="1" stop-color="#17181c"/>
    </linearGradient>
    <radialGradient id="spot" cx="0.42" cy="0.34" r="0.6">
      <stop offset="0" stop-color="#fff" stop-opacity=".09"/><stop offset="1" stop-color="#fff" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="rim" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#fff" stop-opacity=".18"/><stop offset=".07" stop-color="#fff" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="screen" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#f6f3ee"/><stop offset="1" stop-color="#ebe6de"/>
    </linearGradient>
    <linearGradient id="clay" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#ddab84"/><stop offset="1" stop-color="#bf7c58"/>
    </linearGradient>
    <linearGradient id="bezel" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#4a4c52"/><stop offset="1" stop-color="#1c1d21"/>
    </linearGradient>
    <linearGradient id="handle" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#f1ebe2"/><stop offset=".5" stop-color="#d9cfc1"/><stop offset="1" stop-color="#a99d8d"/>
    </linearGradient>
    <linearGradient id="ferrule" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#e9ebee"/><stop offset=".45" stop-color="#a9adb4"/><stop offset=".55" stop-color="#8d9199"/><stop offset="1" stop-color="#c9ccd1"/>
    </linearGradient>
    <linearGradient id="bristle" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#8fa597"/><stop offset=".5" stop-color="#b39a7c"/><stop offset="1" stop-color="#7d6450"/>
    </linearGradient>
    <linearGradient id="fade" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#fff" stop-opacity=".45"/><stop offset="1" stop-color="#fff" stop-opacity="0"/>
    </linearGradient>
    <filter id="soften"><feGaussianBlur stdDeviation="3"/></filter>
    <filter id="drop" x="-30%" y="-30%" width="160%" height="170%"><feDropShadow dx="0" dy="18" stdDeviation="20" flood-color="#000" flood-opacity=".45"/></filter>
    <filter id="brushShadow" x="-30%" y="-30%" width="160%" height="170%"><feDropShadow dx="-10" dy="22" stdDeviation="14" flood-color="#000" flood-opacity=".45"/></filter>
    <filter id="tile" x="-10%" y="-10%" width="120%" height="125%"><feDropShadow dx="0" dy="14" stdDeviation="16" flood-color="#000" flood-opacity=".28"/></filter>
    <!-- What has been painted so far: everything above the stroke being laid down, its edge wavy
         like paint, curling round the brush tip, with dry-brush streaks trailing below. -->
    <filter id="soften" x="-5%" y="-5%" width="110%" height="110%"><feGaussianBlur stdDeviation="1.6"/></filter>
    <mask id="painted" maskUnits="userSpaceOnUse" x="0" y="0" width="1024" height="1024">
      <g filter="url(#soften)">
        <path d="M250 150 H650 V546 C622 543 592 548 566 554 C548 572 546 604 560 624 C528 631 486 624 446 631 C404 639 362 627 322 634 C296 638 272 632 250 637 Z" fill="#fff"/>
        <path d="M292 648 C342 640 410 642 470 650 C410 657 342 656 292 648 Z" fill="#fff" fill-opacity=".55"/>
        <path d="M266 668 C304 663 352 664 392 670 C352 674 304 674 266 668 Z" fill="#fff" fill-opacity=".3"/>
      </g>
    </mask>
    <clipPath id="sq"><rect x="100" y="100" width="824" height="824" rx="186"/></clipPath>
  </defs>

  <g filter="url(#tile)"><rect x="100" y="100" width="824" height="824" rx="186" fill="url(#bg)"/></g>
  <g clip-path="url(#sq)"><rect x="100" y="100" width="824" height="824" fill="url(#spot)"/><rect x="100" y="100" width="824" height="824" fill="url(#rim)"/></g>

  <!-- The phone as a sketch: outlines only -->
  <g fill="none" stroke="#fff" stroke-opacity=".22" stroke-width="5">
    <rect x="292" y="178" width="316" height="612" rx="58"/>
  </g>
  <g fill="none" stroke="#fff" stroke-opacity=".14" stroke-width="4" stroke-dasharray="14 12" stroke-linecap="round">
    <rect x="332" y="610" width="236" height="50" rx="25"/>
    <rect x="332" y="682" width="236" height="50" rx="25"/>
  </g>

  <!-- The phone as painted so far -->
  <g mask="url(#painted)">
    <g filter="url(#drop)"><rect x="292" y="178" width="316" height="612" rx="58" fill="url(#bezel)"/></g>
    <rect x="306" y="192" width="288" height="584" rx="46" fill="url(#screen)"/>
    <rect x="410" y="206" width="80" height="20" rx="10" fill="#1c1d21"/>
    <rect x="332" y="252" width="236" height="170" rx="22" fill="url(#clay)"/>
    <circle cx="520" cy="296" r="22" fill="#f4e3cf" opacity=".85"/>
    <rect x="332" y="446" width="160" height="24" rx="12" fill="#2b2a27"/>
    <rect x="332" y="484" width="200" height="14" rx="7" fill="#bdb5aa"/>
    <rect x="332" y="508" width="168" height="14" rx="7" fill="#d2cbc1"/>
    <rect x="332" y="552" width="236" height="50" rx="25" fill="#7f9c90"/>
    <rect x="332" y="616" width="236" height="50" rx="25" fill="#e2dcd3"/>
    <rect x="332" y="688" width="236" height="50" rx="25" fill="#e2dcd3"/>
  </g>

  <!-- The brush, its tip on the end of the stroke it is laying down -->
  <g transform="translate(540 600) rotate(-38)" filter="url(#brushShadow)">
    <path d="M-6 0 C14 -34 56 -40 112 -34 L112 34 C56 40 14 34 -6 0 Z" fill="url(#bristle)"/>
    <path d="M-6 0 C8 -18 28 -22 54 -22 L54 22 C28 22 8 18 -6 0 Z" fill="#7f9c90"/>
    <path d="M12 -10 L104 -22 M14 0 L106 0 M12 10 L104 22" stroke="#5e4a3b" stroke-opacity=".28" stroke-width="2.5"/>
    <rect x="108" y="-37" width="82" height="74" rx="9" fill="url(#ferrule)"/>
    <rect x="122" y="-38" width="6" height="76" fill="#7d8189" opacity=".5"/>
    <rect x="170" y="-38" width="6" height="76" fill="#7d8189" opacity=".5"/>
    <path d="M188 -31 L400 -17 C415 -16 422 -9 422 0 C422 9 415 16 400 17 L188 31 Z" fill="url(#handle)"/>
    <path d="M198 -24 L392 -11" stroke="#fff" stroke-opacity=".6" stroke-width="5" stroke-linecap="round"/>
  </g>
</svg>`
  const iconset = join(BUILD, 'Easel.iconset')
  rmSync(iconset, { recursive: true, force: true })
  mkdirSync(iconset, { recursive: true })
  const browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: 1024, height: 1024 } })
  await page.setContent(`<html><body style="margin:0;background:transparent">${svg}</body></html>`)
  const base = join(BUILD, 'icon-1024.png')
  await page.locator('svg').screenshot({ path: base, omitBackground: true })
  await browser.close()
  for (const size of [16, 32, 128, 256, 512]) {
    await $`sips -z ${size} ${size} ${base} --out ${join(iconset, `icon_${size}x${size}.png`)}`.quiet()
    await $`sips -z ${size * 2} ${size * 2} ${base} --out ${join(iconset, `icon_${size}x${size}@2x.png`)}`.quiet()
  }
  await $`iconutil -c icns ${iconset} -o ${out}`.quiet()
}
