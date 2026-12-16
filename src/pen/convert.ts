/**
 * Converts a pen.dev `.pen` document into a Flechita project: one HTML file per top-level frame,
 * the variables as CSS custom properties, and the fonts it uses.
 *
 * The `.pen` layout model is flexbox (frames lay out horizontally or vertically with gap,
 * padding and alignment; children size fixed, fit their content or fill their parent), so each
 * node becomes one element with inline styles. Component instances are expanded in place, with
 * their overrides applied, and keep `data-component` naming the component they came from.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'

import { EXTENSION, MANIFEST, registerProject, slugify, serializeScreen, type ProjectConfig } from '../project'

type PenValue = string | number | boolean | null | undefined | PenObject | PenValue[]
interface PenObject {
  [key: string]: any
}
interface PenNode extends PenObject {
  type: string
  id: string
  children?: PenNode[]
}
interface PenVariable {
  type: 'color' | 'number' | 'string' | 'boolean'
  value: PenValue | { value: PenValue; theme?: Record<string, string> }[]
}
interface PenDocument {
  version: string
  children: PenNode[]
  themes?: Record<string, string[]>
  variables?: Record<string, PenVariable>
}

type ParentLayout = 'row' | 'column' | 'none' | 'root'

export interface ConvertResult {
  screens: number
  pages: number
  nodes: number
  instances: number
  warnings: string[]
}

// ---------------------------------------------------------------------------
// Variables

const cssName = (name: string) => name.replace(/[^a-zA-Z0-9_-]/g, '-')

/** The unit a number variable is written with in CSS, guessed from its name. */
function numberUnit(name: string): string {
  if (/(motion|duration|delay)/i.test(name)) return 'ms'
  if (/(weight|opacity|ratio|scale|line-height|leading|z-index|^z-)/i.test(name)) return ''
  return 'px'
}

function isThemed(value: PenVariable['value']): value is { value: PenValue; theme?: Record<string, string> }[] {
  return Array.isArray(value) && value.every((v) => v && typeof v === 'object' && 'value' in (v as object))
}

class Variables {
  constructor(
    private vars: Record<string, PenVariable>,
    private themes: Record<string, string[]>
  ) {}

  has(ref: unknown): ref is string {
    return typeof ref === 'string' && ref.startsWith('$') && ref.slice(1) in this.vars
  }

  /** The value a `$variable` has in the default theme; anything else as it is. */
  resolve(value: unknown): any {
    if (!this.has(value)) return value
    const variable = this.vars[value.slice(1)]!
    if (!isThemed(variable.value)) return variable.value
    const defaults = Object.fromEntries(Object.entries(this.themes).map(([axis, values]) => [axis, values[0]]))
    let found: PenValue = undefined
    for (const entry of variable.value) {
      const matches = !entry.theme || Object.entries(entry.theme).every(([axis, v]) => defaults[axis] === v)
      if (matches) found = entry.value
    }
    return found ?? variable.value[0]?.value
  }

  css(value: unknown): string | undefined {
    if (this.has(value)) return `var(--${cssName(value.slice(1))})`
    return undefined
  }

  /** tokens.css: every variable on :root, and each themed value under its theme's selector. */
  stylesheet(): string {
    const root: string[] = []
    const themed = new Map<string, string[]>()
    const literal = (name: string, type: string, value: PenValue) => {
      if (type === 'number' && typeof value === 'number') return `${value}${numberUnit(name)}`
      if (type === 'string' && /font/i.test(name)) return JSON.stringify(String(value))
      return String(value)
    }
    for (const [name, variable] of Object.entries(this.vars)) {
      const prop = `--${cssName(name)}`
      if (!isThemed(variable.value)) {
        root.push(`  ${prop}: ${literal(name, variable.type, variable.value)};`)
        continue
      }
      root.push(`  ${prop}: ${literal(name, variable.type, this.resolve(`$${name}`))};`)
      for (const entry of variable.value) {
        if (!entry.theme) continue
        const selector = themeSelector(entry.theme)
        if (!themed.has(selector)) themed.set(selector, [])
        themed.get(selector)!.push(`  ${prop}: ${literal(name, variable.type, entry.value)};`)
      }
    }
    let css = `/* Design tokens, imported from pen.dev variables. Theme values override :root. */\n:root {\n${root.join('\n')}\n}\n`
    for (const [selector, lines] of themed) css += `\n${selector} {\n${lines.join('\n')}\n}\n`
    return css
  }
}

/**
 * The selector for a theme combination. Axes may be set on one element or on nested ones in any
 * order (a screen sets the mode, a section inside it the brand), so every arrangement is listed.
 */
function themeSelector(theme: Record<string, string>): string {
  const parts = Object.entries(theme).map(([axis, v]) => `[data-theme-${cssName(axis).toLowerCase()}="${v}"]`)
  if (parts.length <= 1) return parts.join('')
  const orders = permutations(parts)
  const selectors = new Set<string>([parts.join('')])
  for (const order of orders) selectors.add(order.join(' '))
  return [...selectors].join(',\n')
}

function permutations<T>(items: T[]): T[][] {
  if (items.length <= 1) return [items]
  return items.flatMap((item, i) => permutations([...items.slice(0, i), ...items.slice(i + 1)]).map((rest) => [item, ...rest]))
}

// ---------------------------------------------------------------------------
// Components

class Expander {
  instances = 0
  warnings: string[] = []

  constructor(private byId: Map<string, PenNode>) {}

  /** A deep copy of `node` with every instance inside it expanded. */
  expand(node: PenNode, stack: string[] = []): PenNode {
    if (node.type === 'ref') return this.instantiate(node, stack)
    const out: PenNode = { ...node }
    if (node.children) out.children = node.children.map((c) => this.expand(c, stack))
    return out
  }

  private instantiate(ref: PenNode, stack: string[]): PenNode {
    const component = this.byId.get(ref.ref)
    if (!component || stack.includes(ref.ref)) {
      this.warnings.push(`Instance ${ref.id} refers to missing or recursive component ${ref.ref}`)
      return { type: 'frame', id: ref.id, name: ref.name, width: ref.width, height: ref.height }
    }
    this.instances++
    const base = this.expand(component, [...stack, ref.ref])
    for (const child of base.children ?? []) markInherited(child)
    const { type: _t, ref: _r, descendants, id, children, x, y, ...own } = ref
    delete base.x
    delete base.y
    delete base.reusable
    delete base.context
    const instance: PenNode = { ...base, ...own, id, componentName: component.name }
    if (x !== undefined) instance.x = x
    if (y !== undefined) instance.y = y
    if (children) instance.children = (children as PenNode[]).map((c) => this.expand(c, stack))
    if (descendants) this.applyDescendants(instance, descendants, stack)
    return instance
  }

  private applyDescendants(root: PenNode, descendants: Record<string, PenObject>, stack: string[]) {
    for (const [path, override] of Object.entries(descendants)) {
      const found = this.resolvePath(root, path.split('/'))
      if (!found) continue
      const { node, parent, index } = found
      if (override.type) {
        parent.children![index] = this.expand(override as PenNode, stack)
        continue
      }
      const { descendants: nested, children, ...props } = override
      Object.assign(node, props)
      if (children) node.children = (children as PenNode[]).map((c) => this.expand(c, stack))
      if (nested) this.applyDescendants(node, nested, stack)
    }
  }

  /** The node a `/`-separated id path names, each id searched inside the one before it. */
  private resolvePath(root: PenNode, ids: string[]) {
    let scope = root
    let result: { node: PenNode; parent: PenNode; index: number } | undefined
    for (const id of ids) {
      result = findDescendant(scope, id)
      if (!result) return undefined
      scope = result.node
    }
    return result
  }
}

function markInherited(node: PenNode) {
  node.inherited = true
  for (const child of node.children ?? []) markInherited(child)
}

function findDescendant(root: PenNode, id: string): { node: PenNode; parent: PenNode; index: number } | undefined {
  const queue: PenNode[] = [root]
  while (queue.length) {
    const parent = queue.shift()!
    const children = parent.children ?? []
    for (let index = 0; index < children.length; index++) {
      const node = children[index]!
      if (node.id === id) return { node, parent, index }
    }
    queue.push(...children)
  }
  return undefined
}

// ---------------------------------------------------------------------------
// HTML

const escapeText = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const escapeAttr = (s: string) => escapeText(s).replace(/"/g, '&quot;')

const GENERIC_NAMES = /^(frame|rectangle|ellipse|text|path|icon|group|vector)(\s*\d+)?$/i

const JUSTIFY: Record<string, string> = {
  start: 'flex-start',
  center: 'center',
  end: 'flex-end',
  space_between: 'space-between',
  space_around: 'space-around'
}
const ALIGN: Record<string, string> = { start: 'flex-start', center: 'center', end: 'flex-end' }

type Style = [string, string][]

class HtmlWriter {
  nodes = 0
  fonts = new Set<string>()

  constructor(private vars: Variables) {}

  // -- values

  private px(value: unknown): string | undefined {
    if (value === undefined || value === null) return undefined
    const v = this.vars.css(value)
    if (v) return v
    const n = Number(value)
    return Number.isFinite(n) ? `${round(n)}px` : undefined
  }

  private num(value: unknown): number | undefined {
    const n = Number(this.vars.resolve(value))
    return Number.isFinite(n) ? n : undefined
  }

  private color(value: unknown): string | undefined {
    if (value === undefined || value === null) return undefined
    const v = this.vars.css(value)
    if (v) return v
    if (typeof value === 'string') return value
    return undefined
  }

  /** The first solid colour of a fill, for places that take one colour (text, icons, strokes). */
  private solid(fill: unknown): string | undefined {
    const fills = (Array.isArray(fill) ? fill : [fill]).filter((f) => f && (f as PenObject).enabled !== false)
    for (const f of fills) {
      if (typeof f === 'string') return this.color(f)
      if (f.type === 'color') return this.color(f.color)
      if (f.type === 'gradient' && f.colors?.[0]) return this.color(f.colors[0].color)
    }
    return undefined
  }

  /**
   * Shader fills of `fill`, drawn by the screen runtime into a canvas behind the element's
   * children (CSS has no way to run them).
   */
  private shaders(fill: unknown): string {
    return asArray(fill)
      .filter((f) => f && typeof f === 'object' && f.type === 'shader' && f.enabled !== false && f.url)
      .map((f) => {
        const uniforms: Record<string, unknown> = {}
        for (const [k, v] of Object.entries(f.uniforms ?? {})) uniforms[k] = this.vars.resolve(v)
        return `<canvas data-shader="${escapeAttr(String(f.url))}" data-uniforms="${escapeAttr(JSON.stringify(uniforms))}" style="position:absolute;inset:0;width:100%;height:100%;border-radius:inherit;z-index:-1;pointer-events:none"></canvas>`
      })
      .join('')
  }

  /** CSS background declarations for a `.pen` fill (a colour, gradient, image, or a stack of them). */
  private background(fill: unknown): Style {
    const fills = (Array.isArray(fill) ? fill : [fill]).filter(
      (f) => f !== undefined && f !== null && (f as PenObject).enabled !== false
    )
    if (fills.length === 0) return []
    if (fills.length === 1) {
      const only = fills[0]
      if (typeof only === 'string') return [['background-color', this.color(only)!]]
      if (only.type === 'color') return [['background-color', this.color(only.color)!]]
    }
    // CSS paints the first layer on top; .pen paints the last.
    const layers: string[] = []
    let baseColor: string | undefined
    fills.forEach((f, i) => {
      const isLast = i === 0
      if (typeof f === 'string' || f.type === 'color') {
        const c = this.color(typeof f === 'string' ? f : f.color)
        if (!c) return
        if (isLast) baseColor = c
        else layers.push(`linear-gradient(${c}, ${c})`)
      } else if (f.type === 'gradient') {
        layers.push(this.gradient(f))
      } else if (f.type === 'shader') {
        // Drawn by the runtime; see shaders().
      } else if (f.type === 'image' && f.url) {
        const url = `url("${String(f.url).replace(/"/g, '%22')}")`
        const mode = f.mode ?? 'cover'
        layers.push(
          mode === 'stretch'
            ? `${url} 0 0 / 100% 100% no-repeat`
            : `${url} center / ${mode === 'contain' ? 'contain' : 'cover'} no-repeat`
        )
      }
    })
    const style: Style = []
    if (layers.length) style.push(['background', layers.reverse().join(', ')])
    if (baseColor) style.push(['background-color', baseColor])
    return style
  }

  private gradient(g: PenObject): string {
    const stops = (g.colors ?? [])
      .map((s: PenObject) => `${this.color(s.color) ?? 'transparent'} ${round((Number(s.position) || 0) * 100)}%`)
      .join(', ')
    if (g.gradientType === 'radial') {
      const cx = round((g.center?.x ?? 0.5) * 100)
      const cy = round((g.center?.y ?? 0.5) * 100)
      return `radial-gradient(ellipse at ${cx}% ${cy}%, ${stops})`
    }
    if (g.gradientType === 'angular') return `conic-gradient(from ${round(g.rotation ?? 0)}deg, ${stops})`
    return `linear-gradient(${round(g.rotation ?? 180)}deg, ${stops})`
  }

  private shadows(node: PenNode): string[] {
    const out: string[] = []
    // Strokes are drawn as inset shadows, so they never change the layout, as in pen.dev.
    if (node.stroke !== undefined && node.type !== 'path' && node.type !== 'text') {
      const color = this.solid(node.stroke)
      const width = node.strokeWidth ?? 1
      const align = node.strokeAlignment ?? 'inner'
      if (color) {
        if (typeof width === 'object' && width !== null && !Array.isArray(width)) {
          const side = (w: unknown) => this.num(w) ?? 0
          const t = side(width.top), r = side(width.right), b = side(width.bottom), l = side(width.left)
          if (t) out.push(`inset 0 ${t}px 0 0 ${color}`)
          if (b) out.push(`inset 0 -${b}px 0 0 ${color}`)
          if (l) out.push(`inset ${l}px 0 0 0 ${color}`)
          if (r) out.push(`inset -${r}px 0 0 0 ${color}`)
        } else {
          const w = this.num(width) ?? 1
          if (w > 0) {
            if (align === 'outer') out.push(`0 0 0 ${w}px ${color}`)
            else if (align === 'center') out.push(`inset 0 0 0 ${w / 2}px ${color}`, `0 0 0 ${w / 2}px ${color}`)
            else out.push(`inset 0 0 0 ${w}px ${color}`)
          }
        }
      }
    }
    for (const effect of asArray(node.effect)) {
      if (!effect || effect.enabled === false || effect.type !== 'shadow') continue
      const inset = effect.shadowType === 'inner' ? 'inset ' : ''
      const spread = effect.spread ? ` ${round(effect.spread)}px` : ''
      out.push(
        `${inset}${round(effect.offset?.x ?? 0)}px ${round(effect.offset?.y ?? 0)}px ${round(effect.blur ?? 0)}px${spread} ${this.color(effect.color) ?? 'rgba(0,0,0,.25)'}`
      )
    }
    return out
  }

  private radius(value: unknown): string | undefined {
    if (value === undefined) return undefined
    if (Array.isArray(value)) return value.map((v) => this.px(v) ?? '0').join(' ')
    return this.px(value)
  }

  private padding(value: unknown): string | undefined {
    if (value === undefined) return undefined
    if (Array.isArray(value)) return value.map((v) => this.px(v) ?? '0').join(' ')
    return this.px(value)
  }

  // -- sizing

  private size(node: PenNode, parent: ParentLayout, absolute: boolean, style: Style, textGrowth?: string) {
    const hasChildren = (node.children?.length ?? 0) > 0
    const axes: ['width' | 'height', unknown][] = [
      ['width', node.width],
      ['height', node.height]
    ]
    let fills = false
    for (const [axis, raw] of axes) {
      // Text sizes only apply once its growth says so.
      if (node.type === 'text') {
        if (!textGrowth || textGrowth === 'auto') continue
        if (axis === 'height' && textGrowth === 'fixed-width') continue
      }
      const spec = typeof raw === 'string' && !raw.startsWith('$') ? raw : undefined
      const fallback = spec ? Number(/\((-?[\d.]+)\)/.exec(spec)?.[1]) : NaN
      const main = (parent === 'row' && axis === 'width') || (parent === 'column' && axis === 'height')
      const minProp = axis === 'width' ? 'min-width' : 'min-height'
      if (spec?.startsWith('fill_container')) {
        if (absolute || parent === 'root' || parent === 'none') {
          if (Number.isFinite(fallback)) style.push([axis, `${fallback}px`])
          else if (parent !== 'root') style.push([axis, '100%'])
        } else if (main) {
          style.push(['flex', '1 1 0'], [minProp, '0'])
          fills = true
        } else {
          style.push(['align-self', 'stretch'])
          if (axis === 'width') style.push([minProp, '0'])
        }
      } else if (spec?.startsWith('fit_content') || raw === undefined) {
        if (!hasChildren && Number.isFinite(fallback)) style.push([axis, `${fallback}px`])
        else if (parent === 'root' && axis === 'width' && node.type !== 'text') style.push(['width', 'max-content'])
      } else {
        const v = this.px(raw)
        if (v) style.push([axis, v])
      }
    }
    if ((parent === 'row' || parent === 'column') && !absolute && !fills) style.push(['flex-shrink', '0'])
  }

  // -- nodes

  screen(frame: PenNode): string {
    return this.node(frame, 'root', 0) + '\n'
  }

  private node(node: PenNode, parent: ParentLayout, depth: number): string {
    const html = this.element(node, parent, depth)
    // The pen node id, so references to elements (specs, notes) still resolve after import. Nodes
    // copied from a component share the component's ids and keep none of their own.
    if (!html || node.inherited) return html
    return html.replace(/^(\s*<[a-zA-Z][\w-]*)/, `$1 data-id="${escapeAttr(node.id)}"`)
  }

  private element(node: PenNode, parent: ParentLayout, depth: number): string {
    if (this.vars.resolve(node.enabled) === false) return ''
    this.nodes++
    const absolute = parent === 'none' || node.layoutPosition === 'absolute'
    const style: Style = []
    if (absolute && parent !== 'root') {
      style.push(['position', 'absolute'], ['left', `${round(this.num(node.x) ?? 0)}px`], ['top', `${round(this.num(node.y) ?? 0)}px`])
    }

    const transforms: string[] = []
    const rotation = this.num(node.rotation)
    if (rotation) transforms.push(`rotate(${round(-rotation)}deg)`)
    if (this.vars.resolve(node.flipX) === true) transforms.push('scaleX(-1)')
    if (this.vars.resolve(node.flipY) === true) transforms.push('scaleY(-1)')
    if (transforms.length) style.push(['transform', transforms.join(' ')], ['transform-origin', rotation ? '0 0' : 'center'])

    const opacity = this.num(node.opacity)
    if (opacity !== undefined && opacity !== 1) style.push(['opacity', String(round(opacity, 3))])

    const blur = asArray(node.effect).find((e) => e?.type === 'blur' && e.enabled !== false)
    if (blur) style.push(['filter', `blur(${round(blur.radius ?? 0)}px)`])
    const backdrop = asArray(node.effect).find((e) => e?.type === 'background_blur' && e.enabled !== false)
    if (backdrop) style.push(['backdrop-filter', `blur(${round(backdrop.radius ?? 0)}px)`])

    const indent = '  '.repeat(depth)
    const name = typeof node.name === 'string' && !GENERIC_NAMES.test(node.name) ? node.name : undefined

    switch (node.type) {
      case 'text':
        return indent + this.text(node, parent, absolute, style)
      case 'icon':
      case 'icon_font':
        return indent + this.icon(node, parent, absolute, style)
      case 'path':
        return indent + this.path(node, parent, absolute, style)
      case 'ellipse':
      case 'rectangle':
      case 'polygon': {
        this.size(node, parent, absolute, style)
        style.push(...this.background(node.fill))
        const r = node.type === 'ellipse' ? '50%' : this.radius(node.cornerRadius)
        if (r && r !== '0px') style.push(['border-radius', r])
        if (node.type === 'polygon') style.push(['clip-path', polygon(this.num(node.polygonCount) ?? 3)])
        const shadows = this.shadows(node)
        if (shadows.length) style.push(['box-shadow', shadows.join(', ')])
        const shaders = this.shaders(node.fill)
        if (shaders && !absolute) style.push(['position', 'relative'])
        if (shaders) style.push(['isolation', 'isolate'])
        return `${indent}<div${attrs({ 'data-name': name })} style="${css(style)}">${shaders}</div>`
      }
      default:
        return this.frame(node, parent, absolute, style, depth, name)
    }
  }

  private frame(node: PenNode, parent: ParentLayout, absolute: boolean, style: Style, depth: number, name?: string): string {
    const layout = node.layout ?? 'horizontal'
    const own: ParentLayout = layout === 'none' ? 'none' : layout === 'vertical' ? 'column' : 'row'
    this.size(node, parent, absolute, style)
    if (own !== 'none') {
      style.push(['display', 'flex'])
      if (own === 'column') style.push(['flex-direction', 'column'])
      style.push(['align-items', ALIGN[node.alignItems ?? 'start'] ?? 'flex-start'])
      if (node.justifyContent && node.justifyContent !== 'start') style.push(['justify-content', JUSTIFY[node.justifyContent] ?? 'flex-start'])
      const gap = this.px(node.gap)
      if (gap && gap !== '0px') style.push(['gap', gap])
    }
    if (!absolute || parent === 'root') style.push(['position', 'relative'])
    const padding = this.padding(node.padding)
    if (padding && padding !== '0px') style.push(['padding', padding])
    style.push(...this.background(node.fill))
    const radius = this.radius(node.cornerRadius)
    if (radius && radius !== '0px') style.push(['border-radius', radius])
    const shadows = this.shadows(node)
    if (shadows.length) style.push(['box-shadow', shadows.join(', ')])
    if (this.vars.resolve(node.clip) === true) style.push(['overflow', 'hidden'])
    const shaders = this.shaders(node.fill)
    if (shaders) style.push(['isolation', 'isolate'])

    const indent = '  '.repeat(depth)
    const themeAttrs: Record<string, string> = {}
    if (node.theme && typeof node.theme === 'object') {
      for (const [axis, value] of Object.entries(node.theme)) themeAttrs[`data-theme-${cssName(axis).toLowerCase()}`] = String(value)
    }
    const open = `<div${attrs({
      'data-name': name,
      'data-component': node.componentName,
      'data-component-def': node.reusable ? (node.name ?? node.id) : undefined,
      ...themeAttrs
    })} style="${css(style)}">`
    const children = (node.children ?? []).map((c) => this.node(c, own, depth + 1)).filter(Boolean)
    if (shaders) children.unshift(`${indent}  ${shaders}`)
    if (children.length === 0) return `${indent}${open}</div>`
    return `${indent}${open}\n${children.join('\n')}\n${indent}</div>`
  }

  private text(node: PenNode, parent: ParentLayout, absolute: boolean, style: Style): string {
    const growth = node.textGrowth ?? 'auto'
    this.size(node, parent, absolute, style, growth)
    style.push(['white-space', growth === 'auto' ? 'pre' : 'pre-wrap'])
    const color = this.solid(node.fill)
    if (color) style.push(['color', color])
    const family = this.vars.css(node.fontFamily) ?? (node.fontFamily ? JSON.stringify(String(node.fontFamily)) : undefined)
    if (node.fontFamily) {
      const resolved = this.vars.resolve(node.fontFamily)
      if (typeof resolved === 'string') this.fonts.add(resolved)
      style.push(['font-family', `${family}, system-ui, sans-serif`])
    }
    const size = this.px(node.fontSize)
    if (size) style.push(['font-size', size])
    if (node.fontWeight !== undefined) {
      const w = node.fontWeight === 'normal' ? 400 : node.fontWeight === 'bold' ? 700 : this.num(node.fontWeight)
      if (w && w !== 400) style.push(['font-weight', String(w)])
    }
    if (node.fontStyle === 'italic') style.push(['font-style', 'italic'])
    const lh = this.num(node.lineHeight)
    if (lh !== undefined) style.push(['line-height', String(round(lh, 3))])
    const ls = this.num(node.letterSpacing)
    if (ls) style.push(['letter-spacing', `${round(ls, 2)}px`])
    if (node.textAlign && node.textAlign !== 'left') style.push(['text-align', node.textAlign])
    const decorations = [node.underline && 'underline', node.strikethrough && 'line-through'].filter(Boolean)
    if (decorations.length) style.push(['text-decoration', decorations.join(' ')])
    if (growth === 'fixed-width-height' && node.textAlignVertical && node.textAlignVertical !== 'top') {
      style.push(['display', 'flex'], ['flex-direction', 'column'], ['justify-content', node.textAlignVertical === 'middle' ? 'center' : 'flex-end'])
    }
    const content = String(this.vars.resolve(node.content) ?? '')
    return `<div style="${css(style)}">${escapeText(content)}</div>`
  }

  private icon(node: PenNode, parent: ParentLayout, absolute: boolean, style: Style): string {
    this.size(node, parent, absolute, style)
    const color = this.solid(node.fill)
    if (color) style.push(['color', color])
    const library = String(this.vars.resolve(node.library ?? node.iconFontFamily ?? 'lucide')).toLowerCase()
    const icon = String(this.vars.resolve(node.icon ?? node.iconFontName ?? ''))
    return `<i data-icon="${escapeAttr(`${library}:${icon}`)}" style="${css(style)}"></i>`
  }

  private path(node: PenNode, parent: ParentLayout, absolute: boolean, style: Style): string {
    this.size(node, parent, absolute, style)
    const fill = this.solid(node.fill) ?? 'none'
    const stroke = node.stroke !== undefined ? this.solid(node.stroke) : undefined
    const strokeWidth = stroke ? (this.num(node.strokeWidth) ?? 1) : undefined
    const box = node.viewBox
      ? ` viewBox="${Array.isArray(node.viewBox) ? node.viewBox.join(' ') : node.viewBox}"`
      : ' data-autobox'
    const pathAttrs = attrs({
      d: String(node.geometry ?? ''),
      'fill-rule': node.fillRule,
      stroke,
      'stroke-width': strokeWidth?.toString(),
      'stroke-linecap': node.strokeLinecap,
      'stroke-linejoin': node.strokeLinejoin
    })
    style.push(['overflow', 'visible'])
    return `<svg${box} preserveAspectRatio="none" style="${css(style)}"><path fill="${escapeAttr(fill)}"${pathAttrs}/></svg>`
  }
}

/** A regular polygon with `count` corners, point up, inscribed in the element's box. */
function polygon(count: number): string {
  const n = Math.max(3, Math.round(count))
  const points = Array.from({ length: n }, (_, i) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / n
    return `${round(50 + 50 * Math.cos(a))}% ${round(50 + 50 * Math.sin(a))}%`
  })
  return `polygon(${points.join(', ')})`
}

function asArray(value: unknown): any[] {
  if (value === undefined || value === null) return []
  return Array.isArray(value) ? value : [value]
}

function round(n: number, digits = 2): number {
  const f = 10 ** digits
  return Math.round(n * f) / f
}

function css(style: Style): string {
  return escapeAttr(style.map(([k, v]) => `${k}:${v}`).join(';'))
}

function attrs(values: Record<string, string | undefined>): string {
  return Object.entries(values)
    .filter(([, v]) => v !== undefined && v !== '')
    .map(([k, v]) => ` ${k}="${escapeAttr(v!)}"`)
    .join('')
}

// ---------------------------------------------------------------------------

/**
 * Keep each import next to its source. Preserve existing designs, including any edits after import.
 */
export function packageFor(penPath: string, name?: string): string {
  const base = name ? slugify(name) : basename(penPath, '.pen')
  const parent = dirname(resolve(penPath))
  let target = join(parent, `${base}${EXTENSION}`)
  for (let n = 2; existsSync(target); n++) target = join(parent, `${base}-${n}${EXTENSION}`)
  return target
}

interface PagePlan {
  dir: string
  name: string
  frames: PenNode[]
  originX: number
  originY: number
}

/**
 * Splits a big canvas into pages: areas separated by empty columns, named after their title
 * frame. Small documents stay one page.
 */
function planPages(frames: PenNode[]): PagePlan[] {
  const single = (): PagePlan[] => [{ dir: '', name: 'Screens', frames, originX: 0, originY: 0 }]
  if (frames.length < 60) return single()
  const order = new Map(frames.map((f, i) => [f, i]))
  const width = (f: PenNode) => (typeof f.width === 'number' ? f.width : 0)
  const sorted = [...frames].sort((a, b) => (a.x ?? 0) - (b.x ?? 0))
  const groups: PenNode[][] = []
  let end = -Infinity
  for (const f of sorted) {
    const x = f.x ?? 0
    if (groups.length === 0 || x > end + 200) {
      groups.push([f])
      end = x + width(f)
    } else {
      groups.at(-1)!.push(f)
      end = Math.max(end, x + width(f))
    }
  }
  // Slivers of a couple of frames belong with the area before them.
  const merged: PenNode[][] = []
  for (const g of groups) {
    if (g.length < 3 && merged.length) merged.at(-1)!.push(...g)
    else merged.push(g)
  }
  if (merged.length < 2) return single()
  const used = new Set<string>()
  return merged.map((g, i) => {
    const byDoc = [...g].sort((a, b) => order.get(a)! - order.get(b)!)
    const title = byDoc.find((f) => /\btitle\b/i.test(String(f.name ?? '')))
    const name = title ? pageName(String(title.name)) : i === 0 ? 'Main' : pageName(String(byDoc[0]!.name ?? `Page ${i + 1}`))
    let dir = slugify(name)
    for (let n = 2; used.has(dir); n++) dir = `${slugify(name)}-${n}`
    used.add(dir)
    return {
      dir,
      name,
      frames: g,
      originX: Math.min(...g.map((f) => f.x ?? 0)),
      originY: Math.min(...g.map((f) => f.y ?? 0))
    }
  })
}

/** "Title — Guest site pages & RSVP" or "Landing (es) — title" → the name itself. */
function pageName(frameName: string): string {
  const cleaned = frameName
    .replace(/^\s*title\s*[—–:-]\s*/i, '')
    .replace(/\s*[—–:-]\s*title\s*$/i, '')
    .replace(/\s*·\s*\d+.*$/, '')
    .trim()
  return cleaned || frameName
}

export function convertPen(penPath: string, outDir: string, options: { name?: string } = {}): ConvertResult {
  const doc = JSON.parse(readFileSync(penPath, 'utf8')) as PenDocument
  const byId = new Map<string, PenNode>()
  const index = (node: PenNode) => {
    byId.set(node.id, node)
    node.children?.forEach(index)
  }
  doc.children.forEach(index)

  const themes = doc.themes ?? {}
  const vars = new Variables(doc.variables ?? {}, themes)
  const expander = new Expander(byId)
  const writer = new HtmlWriter(vars)

  // Reserve the destination before writing. A concurrent import may have claimed this name.
  mkdirSync(outDir, { recursive: true })
  if (existsSync(join(outDir, MANIFEST)) || existsSync(join(outDir, 'tokens.css'))) {
    throw new Error(`A design already exists at ${outDir}. Choose a new name for this import.`)
  }
  mkdirSync(join(outDir, 'screens'))
  // Images are referenced relative to the .pen file; screens resolve URLs against the package.
  const assetPrefix = relative(resolve(outDir), dirname(resolve(penPath)))
  const pages = planPages(doc.children)

  for (const page of pages) {
    const used = new Set<string>()
    if (page.dir) mkdirSync(join(outDir, 'screens', page.dir), { recursive: true })
    for (const frame of page.frames) {
      const expanded = expander.expand(frame)
      if (assetPrefix) rebaseImages(expanded, assetPrefix)
      const body = writer.screen(expanded)
      let file = `${slugify(frame.name ?? frame.id)}.html`
      if (used.has(file)) file = `${slugify(frame.name ?? frame.id)}-${frame.id.toLowerCase()}.html`
      used.add(file)
      const width = typeof frame.width === 'number' ? frame.width : null
      const height = typeof frame.height === 'number' ? frame.height : null
      const meta = {
        id: frame.id,
        name: frame.name ?? frame.id,
        x: Math.round((frame.x ?? 0) - page.originX),
        y: Math.round((frame.y ?? 0) - page.originY),
        width,
        height
      }
      writeFileSync(join(outDir, 'screens', page.dir, file), serializeScreen(meta, body))
    }
  }

  writeFileSync(join(outDir, 'tokens.css'), vars.stylesheet())
  const configPath = join(outDir, MANIFEST)
  const config: ProjectConfig = {
    name: options.name ?? basename(outDir, EXTENSION),
    themes: Object.keys(themes).length ? themes : undefined,
    fonts: [...writer.fonts].sort(),
    pages: pages.length > 1 ? pages.map((p) => ({ dir: p.dir, name: p.name })) : undefined,
    imported: { from: relative(outDir, penPath), at: new Date().toISOString() }
  }
  if (config.themes && Object.values(config.themes).every((v) => v.length <= 1)) delete config.themes
  if (!config.pages) delete config.pages
  writeFileSync(configPath, JSON.stringify(config, null, 2) + '\n')
  registerProject(outDir)

  return {
    screens: doc.children.length,
    pages: pages.length,
    nodes: writer.nodes,
    instances: expander.instances,
    warnings: expander.warnings
  }
}

/** Points relative image and shader URLs at `prefix`, copying fills: expanded instances share them. */
function rebaseImages(node: PenNode, prefix: string) {
  const rebase = (fill: any) =>
    fill && typeof fill === 'object' && (fill.type === 'image' || fill.type === 'shader') && typeof fill.url === 'string' && !/^[a-z]+:/i.test(fill.url)
      ? { ...fill, url: join(prefix, fill.url).split(sep).join('/') }
      : fill
  if (node.fill !== undefined) node.fill = Array.isArray(node.fill) ? node.fill.map(rebase) : rebase(node.fill)
  node.children?.forEach((c) => rebaseImages(c, prefix))
}
