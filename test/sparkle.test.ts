import { expect, test } from 'bun:test'
import { appcast } from '../scripts/sparkle'

const signature = 'A'.repeat(86) + '=='
test('Mac updater pins each signed download to its stable release', () => {
  const feed = appcast('0.2.0', signature, 123)
  expect(feed).toContain('<sparkle:version>0.2.0</sparkle:version>')
  expect(feed).toContain('/download/v0.2.0/Flechita-macos-arm64.dmg" length="123"')
  expect(feed).toContain(`sparkle:edSignature="${signature}"`)
  expect(feed).toContain('<sparkle:bundleIdentifier>dev.flechita.app</sparkle:bundleIdentifier>')
})

test('Mac updater rejects malformed feed inputs', () => {
  expect(() => appcast('0.2.0-beta', signature, 1)).toThrow()
  expect(() => appcast('0.2.0', '', 1)).toThrow()
  expect(() => appcast('0.2.0', signature, 0)).toThrow()
})
