// Workers Static Assets can return the full file for Safari's two-byte probe.
// Only the three MP4s and the pronunciation need this path. No outside fetches.
type Assets = { fetch(request: Request): Promise<Response> }

export default {
  async fetch(request: Request, { ASSETS }: { ASSETS: Assets }) {
    const range = /^bytes=(\d*)-(\d*)$/i.exec(request.headers.get('range') ?? '')
    const validator = request.headers.get('if-range')
    const file = await ASSETS.fetch(request)
    if (file.status !== 200 || !/^(?:video|audio)\//.test(file.headers.get('content-type') ?? '')) return file

    const headers = new Headers(file.headers)
    headers.set('accept-ranges', 'bytes')
    // The binding can omit Content-Length even when the edge sends it to the browser.
    const size = Number(headers.get('content-length') ?? headers.get('x-asset-size'))
    headers.delete('x-asset-size')
    // A server can ignore malformed and multipart ranges and send the full file.
    if (request.method !== 'GET' || !range || !(range[1] || range[2]) || !size ||
        (validator && validator !== headers.get('etag'))) return new Response(file.body, { headers })

    const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]))
    const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1
    if (start > end) {
      await file.body?.cancel()
      headers.delete('content-length')
      headers.set('content-range', 'bytes */' + size)
      return new Response(null, { status: 416, headers })
    }
    const length = end - start + 1
    headers.set('content-range', 'bytes ' + start + '-' + end + '/' + size)
    headers.set('content-length', String(length))
    if (length === size) return new Response(file.body, { status: 206, headers })

    // Read only as far as requested. The largest film is under 10 MB.
    const bytes = new Uint8Array(length)
    let offset = 0
    for await (const chunk of file.body!) {
      const next = offset + chunk.length
      if (next > start) bytes.set(chunk.subarray(Math.max(0, start - offset), end - offset + 1), Math.max(0, offset - start))
      offset = next
      if (offset > end) break
    }
    return new Response(bytes, { status: 206, headers })
  }
}
