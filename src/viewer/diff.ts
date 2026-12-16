/** Marks the pixels that differ and returns how many separate areas changed. */
export function diff(before: HTMLImageElement, after: HTMLImageElement, out: HTMLCanvasElement): number {
  const w = after.naturalWidth
  const h = after.naturalHeight
  out.width = w
  out.height = h
  const read = (img: HTMLImageElement) => {
    const c = document.createElement('canvas')
    c.width = w
    c.height = h
    const ctx = c.getContext('2d', { willReadFrequently: true })!
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, w, h)
    ctx.drawImage(img, 0, 0, img.naturalWidth, img.naturalHeight)
    return ctx.getImageData(0, 0, w, h).data
  }
  const A = read(before)
  const B = read(after)
  const ctx = out.getContext('2d')!
  // Sized for the 720px render, and as large on a sharper one.
  const k = Math.max(1, w / 720)
  const CELL = Math.round(16 * k)
  const cols = Math.ceil(w / CELL)
  const rows = Math.ceil(h / CELL)
  const cells = new Uint8Array(cols * rows)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4
      const d = Math.abs(A[i]! - B[i]!) + Math.abs(A[i + 1]! - B[i + 1]!) + Math.abs(A[i + 2]! - B[i + 2]!)
      // JPEG noise stays below this.
      if (d > 60) cells[Math.floor(y / CELL) * cols + Math.floor(x / CELL)] = 1
    }
  }
  // Group changed cells into areas and mark each with a box, leaving the content readable.
  const seen = new Uint8Array(cells.length)
  let areas = 0
  ctx.strokeStyle = 'rgb(249 115 22)'
  ctx.lineWidth = 3 * k
  for (let i = 0; i < cells.length; i++) {
    if (!cells[i] || seen[i]) continue
    areas++
    let l = cols, t = rows, r = 0, b = 0
    const stack = [i]
    seen[i] = 1
    while (stack.length) {
      const j = stack.pop()!
      const cx = j % cols
      const cy = Math.floor(j / cols)
      l = Math.min(l, cx); t = Math.min(t, cy); r = Math.max(r, cx); b = Math.max(b, cy)
      // Cells up to two apart belong to the same area.
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]] as const) {
        for (let k = 1; k <= 2; k++) {
          const px = cx + dx * k
          const py = cy + dy * k
          if (px < 0 || py < 0 || px >= cols || py >= rows) continue
          const n = py * cols + px
          if (cells[n] && !seen[n]) {
            seen[n] = 1
            stack.push(n)
          }
        }
      }
    }
    const box = [l * CELL - 6 * k, t * CELL - 6 * k, (r - l + 1) * CELL + 12 * k, (b - t + 1) * CELL + 12 * k] as const
    ctx.fillStyle = 'rgb(249 115 22 / 0.1)'
    ctx.fillRect(...box)
    ctx.strokeRect(...box)
  }
  return areas
}
