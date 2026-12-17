/**
 * Builds a desktop client that uses this checkout. By default it also installs the app.
 * Usage: bun scripts/build-app.ts [--no-install]
 * scripts/desktop-release.py uses --portable to supply the runtime before signing.
 */
import { $ } from 'bun'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { prepareSparkle, sparkleKey } from './sparkle'
import { renderIcons } from './build-icons'

const ROOT = join(import.meta.dir, '..')
const portable = process.argv.includes('--portable')
const targetArch = (portable && process.argv.find((arg) => arg.startsWith('--arch='))?.split('=')[1]) || process.arch
if (targetArch !== 'arm64' && targetArch !== 'x64') throw new Error('Expected arm64 or x64')
const BUILD = join(ROOT, 'build', portable ? `macos-${targetArch}` : '')
const APP = join(BUILD, 'Flechita.app')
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
const updates = process.argv.includes('--sparkle')
if (updates && (!portable || arch !== 'arm64')) throw new Error('Sparkle requires a standalone Apple silicon build')
const sdk = updates ? await prepareSparkle() : undefined
const flags = sdk ? ['-D', 'FLECHITA_SPARKLE', '-F', sdk, '-framework', 'Sparkle', '-Xlinker', '-rpath', '-Xlinker', '@executable_path/../Frameworks'] : []
if (sdk) {
  await $`ditto ${sdk}/Sparkle.framework ${CONTENTS}/Frameworks/Sparkle.framework`
  await $`cp ${sdk}/LICENSE ${CONTENTS}/Resources/Sparkle-LICENSE.txt`
}
await $`swiftc ${flags} -O -swift-version 5 -target ${arch}-apple-macos13.0 -framework Cocoa -framework WebKit ${join(ROOT, 'macos', 'Flechita.swift')} -o ${join(CONTENTS, 'MacOS', 'Flechita')}`

console.log('Drawing the icon…')
await icon(join(CONTENTS, 'Resources', 'Flechita.icns'))

const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')
writeFileSync(
  join(CONTENTS, 'Info.plist'),
  `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  ${sdk ? `<key>SUFeedURL</key><string>https://github.com/ferkanzai/flechita/releases/latest/download/appcast.xml</string>
  <key>SUPublicEDKey</key><string>${sparkleKey}</string>
  <key>SURequireSignedFeed</key><true/>
  <key>SURequireFeedBundleIdentifier</key><true/>
  <key>SUSignedFeedFailureExpirationInterval</key><integer>0</integer>
  <key>SUVerifyUpdateBeforeExtraction</key><true/>
  <key>SUEnableAutomaticChecks</key><true/>
  <key>SUAutomaticallyUpdate</key><false/>` : ''}
  <key>CFBundleName</key><string>Flechita</string>
  <key>CFBundleDisplayName</key><string>Flechita</string>
  <key>CFBundleIdentifier</key><string>dev.flechita.app</string>
  <key>CFBundleExecutable</key><string>Flechita</string>
  <key>CFBundleIconFile</key><string>Flechita</string>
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
    <key>UTTypeIdentifier</key><string>dev.flechita.document</string>
    <key>UTTypeDescription</key><string>Flechita document</string>
    <key>UTTypeConformsTo</key><array><string>com.apple.package</string><string>public.composite-content</string></array>
    <key>UTTypeIconFile</key><string>Flechita</string>
    <key>UTTypeTagSpecification</key><dict><key>public.filename-extension</key><array><string>flechita</string></array></dict>
  </dict></array>
  <key>UTImportedTypeDeclarations</key>
  <array><dict>
    <key>UTTypeIdentifier</key><string>dev.easel.document</string>
    <key>UTTypeDescription</key><string>Legacy Flechita document</string>
    <key>UTTypeConformsTo</key><array><string>com.apple.package</string></array>
    <key>UTTypeTagSpecification</key><dict><key>public.filename-extension</key><array><string>easel</string></array></dict>
  </dict></array>
  <key>CFBundleDocumentTypes</key>
  <array>
    <dict>
      <key>CFBundleTypeName</key><string>Flechita document</string>
      <key>CFBundleTypeRole</key><string>Viewer</string>
      <key>LSHandlerRank</key><string>Owner</string>
      <key>LSTypeIsPackage</key><true/>
      <key>CFBundleTypeIconFile</key><string>Flechita</string>
      <key>LSItemContentTypes</key><array><string>dev.flechita.document</string></array>
    </dict>
    <dict>
      <key>CFBundleTypeName</key><string>Legacy Flechita document</string>
      <key>CFBundleTypeRole</key><string>Viewer</string>
      <key>LSHandlerRank</key><string>Alternate</string>
      <key>LSTypeIsPackage</key><true/>
      <key>LSItemContentTypes</key><array><string>dev.easel.document</string></array>
    </dict>
    <dict>
      <key>CFBundleTypeName</key><string>pen.dev file</string>
      <key>CFBundleTypeRole</key><string>Viewer</string>
      <key>LSHandlerRank</key><string>Alternate</string>
      <key>CFBundleTypeExtensions</key><array><string>pen</string></array>
    </dict>
  </array>
  ${portable ? '' : `<key>FlechitaPort</key><string>${Number(process.env.FLECHITA_PORT ?? process.env.EASEL_PORT ?? 4777)}</string>
  <key>FlechitaBun</key><string>${xml(process.execPath)}</string>
  <key>FlechitaCLI</key><string>${xml(join(ROOT, 'src', 'cli.ts'))}</string>`}
</dict>
</plist>
`
)

if (!portable) await $`codesign --force --sign - ${APP}`.quiet()
console.log(`Built ${APP}`)

if (install) {
  const target = '/Applications/Flechita.app'
  if (existsSync(target)) {
    // Quit a running copy so the new one replaces it.
    await $`osascript -e 'quit app "Flechita"'`.quiet().nothrow()
    rmSync(target, { recursive: true, force: true })
  }
  await $`ditto ${APP} ${target}`
  await $`/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f ${target}`.quiet().nothrow()
  console.log(`Installed ${target}`)
}

async function icon(out: string) {
  const iconset = join(BUILD, 'Flechita.iconset')
  rmSync(iconset, { recursive: true, force: true })
  mkdirSync(iconset, { recursive: true })
  const base = join(BUILD, 'icon-1024.png')
  const [png] = await renderIcons([1024], true)
  writeFileSync(base, png!)
  for (const size of [16, 32, 128, 256, 512]) {
    await $`sips -z ${size} ${size} ${base} --out ${join(iconset, `icon_${size}x${size}.png`)}`.quiet()
    await $`sips -z ${size * 2} ${size * 2} ${base} --out ${join(iconset, `icon_${size}x${size}@2x.png`)}`.quiet()
  }
  await $`iconutil -c icns ${iconset} -o ${out}`.quiet()
}
