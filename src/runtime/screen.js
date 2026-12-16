// Runs inside every rendered screen. Draws what CSS cannot (shader fills, auto-fitted paths),
// reports the screen's size, and lets the viewer hover and pick elements.
;(() => {
  const root = () => document.body.firstElementChild

  // -- SVG paths without a viewBox fit their drawing to their box, as pen.dev scales them.
  function fitPaths() {
    for (const svg of document.querySelectorAll('svg[data-autobox]')) {
      try {
        const box = svg.getBBox()
        if (box.width || box.height) svg.setAttribute('viewBox', `${box.x} ${box.y} ${box.width || 1} ${box.height || 1}`)
      } catch {}
      svg.removeAttribute('data-autobox')
    }
  }

  // -- Shader fills: WebGL 1 fragment shaders, drawn through one shared context (browsers allow
  // only a handful per page) and copied into each element's canvas.
  const shaderSources = new Map()
  let gl
  const programs = new Map()

  function parseColor(value) {
    const probe = document.createElement('i')
    probe.style.color = value
    document.body.appendChild(probe)
    const rgb = getComputedStyle(probe).color.match(/[\d.]+/g)?.map(Number) ?? [0, 0, 0]
    probe.remove()
    return [rgb[0] / 255, rgb[1] / 255, rgb[2] / 255, rgb[3] ?? 1]
  }

  function uniformDefaults(source) {
    const defaults = {}
    for (const m of source.matchAll(/\/\*\*([\s\S]*?)\*\/\s*uniform\s+(\w+)\s+(\w+)\s*;/g)) {
      const d = /@default\s+([^\n*]+)/.exec(m[1])
      if (d) defaults[m[3]] = d[1].trim()
    }
    return defaults
  }

  function program(url, source) {
    if (programs.has(url)) return programs.get(url)
    const compile = (type, src) => {
      const s = gl.createShader(type)
      gl.shaderSource(s, src)
      gl.compileShader(s)
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s))
      return s
    }
    const p = gl.createProgram()
    gl.attachShader(p, compile(gl.VERTEX_SHADER, 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}'))
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, source))
    gl.linkProgram(p)
    const types = {}
    for (const m of source.matchAll(/uniform\s+(\w+)\s+(\w+)\s*;/g)) types[m[2]] = m[1]
    const entry = { p, types, defaults: uniformDefaults(source) }
    programs.set(url, entry)
    return entry
  }

  async function drawShaders() {
    const canvases = [...document.querySelectorAll('canvas[data-shader]')]
    if (!canvases.length) return
    const glCanvas = document.createElement('canvas')
    gl = glCanvas.getContext('webgl', { preserveDrawingBuffer: true, premultipliedAlpha: false })
    if (!gl) return
    const buffer = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
    for (const canvas of canvases) {
      const url = canvas.getAttribute('data-shader')
      try {
        if (!shaderSources.has(url)) shaderSources.set(url, fetch(url).then((r) => (r.ok ? r.text() : Promise.reject(new Error(`${url}: ${r.status}`)))))
        const source = await shaderSources.get(url)
        const { p, types, defaults } = program(url, source)
        const w = Math.max(1, Math.round(canvas.clientWidth))
        const h = Math.max(1, Math.round(canvas.clientHeight))
        glCanvas.width = canvas.width = w
        glCanvas.height = canvas.height = h
        gl.viewport(0, 0, w, h)
        gl.useProgram(p)
        const loc = gl.getAttribLocation(p, 'a')
        gl.enableVertexAttribArray(loc)
        gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0)
        const given = JSON.parse(canvas.getAttribute('data-uniforms') || '{}')
        for (const [name, type] of Object.entries(types)) {
          const u = gl.getUniformLocation(p, name)
          if (!u) continue
          if (name === 'u_resolution' || /@resolution/.test(name)) {
            gl.uniform2f(u, w, h)
            continue
          }
          const value = given[name] ?? defaults[name]
          if (value === undefined) continue
          if (type === 'float') gl.uniform1f(u, Number(value))
          else if (type === 'int' || type === 'bool') gl.uniform1i(u, Number(value))
          else if (type === 'vec3') {
            const c = typeof value === 'string' ? parseColor(value) : value
            gl.uniform3f(u, c[0], c[1], c[2])
          } else if (type === 'vec4') {
            const c = typeof value === 'string' ? parseColor(value) : value
            gl.uniform4f(u, c[0], c[1], c[2], c[3] ?? 1)
          } else if (type === 'vec2' && Array.isArray(value)) gl.uniform2f(u, value[0], value[1])
        }
        if (types.u_resolution) gl.uniform2f(gl.getUniformLocation(p, 'u_resolution'), w, h)
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
        canvas.getContext('2d').drawImage(glCanvas, 0, 0)
      } catch (error) {
        console.warn('flechita: shader', url, error)
      }
    }
  }

  // -- Size: the viewer sizes its frame to the screen.
  function reportSize() {
    const el = root()
    if (!el || window.parent === window) return
    const r = el.getBoundingClientRect()
    window.parent.postMessage({ type: 'flechita:size', width: Math.ceil(r.width), height: Math.ceil(r.height) }, '*')
  }

  // -- Picking: the viewer asks which element sits under a point, and to outline it.
  function overlay(id, color, fill) {
    let el = document.getElementById(id)
    if (!el) {
      el = document.createElement('div')
      el.id = id
      el.setAttribute('data-flechita-overlay', '')
      el.style.cssText = `position:absolute;pointer-events:none;z-index:2147483647;outline:2px solid ${color};background:${fill};display:none`
      document.documentElement.appendChild(el)
    }
    return el
  }

  function outline(id, color, fill, target) {
    const el = overlay(id, color, fill)
    if (!target) {
      el.style.display = 'none'
      return
    }
    const r = target.getBoundingClientRect()
    Object.assign(el.style, {
      display: 'block',
      left: `${r.left + scrollX}px`,
      top: `${r.top + scrollY}px`,
      width: `${r.width}px`,
      height: `${r.height}px`
    })
  }

  function selector(el) {
    const parts = []
    for (let node = el; node && node !== document.body; node = node.parentElement) {
      const parent = node.parentElement
      const index = parent ? [...parent.children].filter((c) => !c.hasAttribute('data-flechita-overlay')).indexOf(node) + 1 : 1
      parts.unshift(`${node.tagName.toLowerCase()}:nth-child(${index})`)
    }
    return `body > ${parts.join(' > ')}`
  }

  function describe(el) {
    if (!el) return null
    const names = []
    for (let node = el; node && node !== document.body; node = node.parentElement) {
      const n = node.getAttribute('data-name') || node.getAttribute('data-component')
      if (n) names.unshift(n)
    }
    const html = el.outerHTML
    const id = el.getAttribute('data-id')
    return {
      selector: id && document.querySelectorAll(`[data-id="${CSS.escape(id)}"]`).length === 1 ? `[data-id="${id}"]` : selector(el),
      id: el.closest('[data-id]')?.getAttribute('data-id') || undefined,
      tag: el.tagName.toLowerCase(),
      name: el.getAttribute('data-name') || undefined,
      component: el.closest('[data-component]')?.getAttribute('data-component') || undefined,
      path: names.join(' › '),
      text: (el.innerText || '').trim().slice(0, 200),
      html: html.length > 1500 ? html.slice(0, 1500) + '…' : html
    }
  }

  function at(x, y) {
    let el = document.elementFromPoint(x, y)
    if (!el || el === document.documentElement || el === document.body) return null
    // An icon's drawing belongs to the icon.
    const icon = el.closest('i[data-icon]')
    if (icon) el = icon
    if (el.closest('svg') && !el.matches('svg')) el = el.closest('svg')
    return el
  }

  let selected = null
  window.__flechita = {
    hover(x, y) {
      outline('__flechita_hover', '#3b82f6', 'transparent', x == null ? null : at(x, y))
    },
    pick(x, y) {
      selected = x == null ? null : at(x, y)
      outline('__flechita_pick', '#f97316', 'rgba(249,115,22,.08)', selected)
      return describe(selected)
    },
    select(sel) {
      selected = sel ? document.querySelector(sel) : null
      outline('__flechita_pick', '#f97316', 'rgba(249,115,22,.08)', selected)
      return describe(selected)
    },
    describe
  }

  // Images, including CSS backgrounds, so a capture never shows them half loaded.
  function imagesLoaded() {
    const urls = new Set()
    for (const img of document.images) if (!img.complete) urls.add(img.currentSrc || img.src)
    for (const el of document.body.querySelectorAll('[style*="url("]')) {
      for (const m of getComputedStyle(el).backgroundImage.matchAll(/url\("?([^")]+)"?\)/g)) urls.add(m[1])
    }
    const loads = [...urls].map(
      (src) =>
        new Promise((done) => {
          const img = new Image()
          img.onload = img.onerror = done
          img.src = src
        })
    )
    return Promise.race([Promise.all(loads), new Promise((done) => setTimeout(done, 8000))])
  }

  async function ready() {
    fitPaths()
    await Promise.all([drawShaders(), imagesLoaded(), document.fonts.ready.catch(() => {})])
    // Fonts start loading when text is laid out; wait for those too.
    await document.fonts.ready.catch(() => {})
    reportSize()
    document.documentElement.setAttribute('data-flechita-ready', '')
  }

  // -- Play mode (the viewer's click-through prototypes, ?play=1): an element with data-goto
  // takes the viewer to that screen; a click anywhere else flashes the elements that do.
  function flashHotspots() {
    const spots = [...document.querySelectorAll('[data-goto]')]
    for (const spot of spots) {
      const r = spot.getBoundingClientRect()
      if (!r.width || !r.height) continue
      const el = document.createElement('div')
      el.setAttribute('data-flechita-overlay', '')
      el.style.cssText = `position:absolute;left:${r.left + scrollX}px;top:${r.top + scrollY}px;width:${r.width}px;height:${r.height}px;pointer-events:none;z-index:2147483647;border-radius:${getComputedStyle(spot).borderRadius || '6px'};background:rgba(59,130,246,.22);outline:2px solid rgba(59,130,246,.85);transition:opacity .45s ease-out .35s`
      document.documentElement.appendChild(el)
      requestAnimationFrame(() => requestAnimationFrame(() => (el.style.opacity = '0')))
      setTimeout(() => el.remove(), 900)
    }
    return spots.length
  }

  window.__flechita.hotspots = flashHotspots

  const play = new URLSearchParams(location.search).get('play') === '1' || document.documentElement.hasAttribute('data-flechita-play')
  if (play && window.parent !== window) {
    const style = document.createElement('style')
    style.textContent = '[data-goto]{cursor:pointer}'
    document.head.appendChild(style)
    document.addEventListener(
      'click',
      (e) => {
        const link = e.target instanceof Element ? e.target.closest('[data-goto]') : null
        if (!link) {
          window.parent.postMessage({ type: 'flechita:miss', hotspots: flashHotspots() }, '*')
          return
        }
        e.preventDefault()
        e.stopPropagation()
        window.parent.postMessage(
          { type: 'flechita:goto', target: link.getAttribute('data-goto'), transition: link.getAttribute('data-transition') || undefined },
          '*'
        )
      },
      true
    )
    // Arrow keys and Esc belong to the viewer while playing.
    window.addEventListener('keydown', (e) => {
      if (e.target instanceof Element && e.target.matches('input, textarea, select, [contenteditable]')) return
      // Preserve keyboard activation of a button that links to another screen.
      if (e.key === ' ' && e.target instanceof Element && e.target.closest('button[data-goto]')) return
      if (['Escape', 'ArrowLeft', 'ArrowRight', 'Backspace'].includes(e.key) || (e.key.length === 1 && !e.metaKey && !e.ctrlKey)) {
        e.preventDefault()
        window.parent.postMessage({ type: 'flechita:key', key: e.key }, '*')
      }
    })
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready)
  else ready()
  window.addEventListener('load', reportSize)
  if ('ResizeObserver' in window) {
    const watch = () => root() && new ResizeObserver(reportSize).observe(root())
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watch)
    else watch()
  }
})()
