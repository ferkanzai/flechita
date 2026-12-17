const stable = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/
const macAsset = 'Flechita-macos-arm64.dmg'

export async function checkRelease(current: string, request: (url: string, init?: RequestInit) => Promise<Response> = fetch) {
  if (!stable.test(current)) throw new Error('Invalid installed version')
  // Only the fixed public URL goes to GitHub. Compare versions locally.
  const response = await request('https://api.github.com/repos/ferkanzai/flechita/releases/latest', {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Flechita' },
    signal: AbortSignal.timeout(8000),
    redirect: 'error'
  })
  if (!response.ok) throw new Error('Release lookup failed')
  const release = await response.json() as {
    tag_name: string; draft: boolean; prerelease: boolean; assets: { name: string; state: string }[]
  }
  const latest = release.tag_name.replace(/^v/, '')
  if (release.draft !== false || release.prerelease !== false || !stable.test(latest)) throw new Error('Invalid release')
  return {
    latest,
    newer: Bun.semver.order(latest, current) > 0,
    mac: release.tag_name.startsWith('v') && release.assets.some(asset => asset.name === macAsset && asset.state === 'uploaded')
  }
}
