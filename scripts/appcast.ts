import { $ } from 'bun'
import { join, resolve } from 'node:path'
import { version } from '../package.json'
import { account, appcast, prepareSparkle, publicKey } from './sparkle'

const dir = resolve(process.argv[2] ?? 'build/release')
const filename = 'Flechita-macos-arm64.dmg'
const dmg = join(dir, filename)
const feed = join(dir, 'appcast.xml')
if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error('Expected a stable version')
await $`xcrun stapler validate ${dmg}`
await $`spctl -a -t open --context context:primary-signature ${dmg}`
const sdk = await prepareSparkle()
const tool = join(sdk, 'bin/sign_update')
const app = process.argv[3]
if (!app) throw new Error('Pass the signed app used to build the DMG as the second argument')
const plist = join(app, 'Contents/Info.plist')
await $`codesign --verify --deep --strict ${app}`
const read = async (field: string) => (await $`plutil -extract ${field} raw ${plist}`.text()).trim()
if (await read('CFBundleIdentifier') !== account || await read('CFBundleVersion') !== version)
  throw new Error('The signed app does not match this release')
if (await read('SUPublicEDKey') !== await publicKey(sdk)) throw new Error('Wrong Sparkle signing key')
const signature = (await $`${tool} --account ${account} -p ${dmg}`.text()).trim()
await $`${tool} --account ${account} --verify ${dmg} ${signature}`
await Bun.write(feed, appcast(version, signature, Bun.file(dmg).size))
await $`${tool} --account ${account} ${feed}`
await $`${tool} --account ${account} --verify ${feed}`
console.log(feed)
