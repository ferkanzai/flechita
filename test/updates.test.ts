import { expect, test } from 'bun:test'
import { checkRelease } from '../src/updates'

const release = {
  tag_name: 'v0.1.10', draft: false, prerelease: false,
  assets: [{ name: 'Flechita-macos-arm64.dmg', state: 'uploaded' }]
}

test('compare stable versions numerically without sending the installed version to GitHub', async () => {
  const request = async (url: string, init?: RequestInit) => {
    expect(url).toBe('https://api.github.com/repos/ferkanzai/flechita/releases/latest')
    expect(init?.body).toBeUndefined()
    expect(JSON.stringify(init?.headers)).not.toContain('0.1.9')
    return Response.json(release)
  }
  expect(await checkRelease('0.1.9', request)).toEqual({ latest: '0.1.10', newer: true, mac: true })
  expect((await checkRelease('0.1.10', request)).newer).toBeFalse()
  expect((await checkRelease('0.2.0', request)).newer).toBeFalse()
  expect((await checkRelease('0.1.0', async () => Response.json({ ...release, assets: [] }))).mac).toBeFalse()
})

test('failed or unexpected responses never report a successful update check', async () => {
  for (const change of [{ draft: true }, { prerelease: true }, { tag_name: 'v1.2.3/other' }]) {
    await expect(checkRelease('0.1.0', async () => Response.json({ ...release, ...change }))).rejects.toThrow()
  }
  await expect(checkRelease('0.1.0', async () => new Response(null, { status: 403 }))).rejects.toThrow()
})
