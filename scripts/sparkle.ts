import { $ } from 'bun'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'

const version = '2.11.0'
const sha256 = '34940e60a4f8a0b1c3bcbb8a6ecc15a0708b55d0b667e9a3bfc732df354bb89e'
const cache = join(import.meta.dir, '../build/sparkle-' + version)

// Always verify the archive before extracting tools or linking the framework.
export async function prepareSparkle() {
  mkdirSync(cache, { recursive: true })
  const archive = join(cache, 'Sparkle.tar.xz')
  if (!(await Bun.file(archive).exists())) {
    const url = `https://github.com/sparkle-project/Sparkle/releases/download/${version}/Sparkle-${version}.tar.xz`
    await $`curl -fsSL --retry 3 ${url} -o ${archive}.part`
    await $`mv ${archive}.part ${archive}`
  }
  if (new Bun.CryptoHasher('sha256').update(await Bun.file(archive).arrayBuffer()).digest('hex') !== sha256)
    throw new Error('Sparkle checksum mismatch')
  const dir = mkdtempSync(join(cache, 'sdk-'))
  process.on('exit', () => rmSync(dir, { recursive: true, force: true }))
  await $`tar xf ${archive} -C ${dir} Sparkle.framework LICENSE bin`
  return dir
}

export const sparkleKey = '3GJXgg+1Vvj3IN9ARsjv8NrpL4bLENfVhsM7QA7GcJY='
export const account = 'dev.flechita.app'

// Only the public key belongs in the application. Never generate a new identity
// silently when building on a different Mac.
export async function publicKey(sdk: string) {
  const key = (await $`${sdk}/bin/generate_keys --account ${account} -p`.text()).trim()
  if (!/^[A-Za-z0-9+/]{43}=$/.test(key)) throw new Error('Missing Flechita Sparkle public key')
  return key
}

export function appcast(version: string, signature: string, length: number) {
  if (!/^\d+\.\d+\.\d+$/.test(version) || !/^[A-Za-z0-9+/]{86}==$/.test(signature) || !Number.isSafeInteger(length) || length < 1)
    throw new Error('Invalid Sparkle update')
  const release = 'https://github.com/ferkanzai/flechita/releases'
  return `<?xml version="1.0" encoding="utf-8"?>
<rss version="2.0" xmlns:sparkle="http://www.andymatuschak.org/xml-namespaces/sparkle">
  <channel>
    <title>Flechita</title>
    <sparkle:bundleIdentifier>dev.flechita.app</sparkle:bundleIdentifier>
    <item>
      <title>Flechita ${version}</title>
      <sparkle:version>${version}</sparkle:version>
      <sparkle:shortVersionString>${version}</sparkle:shortVersionString>
      <sparkle:minimumSystemVersion>13.0</sparkle:minimumSystemVersion>
      <enclosure url="${release}/download/v${version}/Flechita-macos-arm64.dmg" length="${length}" type="application/octet-stream" sparkle:edSignature="${signature}" />
    </item>
  </channel>
</rss>
`
}
