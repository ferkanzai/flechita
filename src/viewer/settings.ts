// Settings (⌘,): which agents have Flechita as an MCP server and which are connected now, usage stats
// from the tool calls agents make, the cache on disk (Storage), and about this Flechita.
import { ago, api, escapeHtml, post, preference, toast } from './api'
import { keysHtml, modifier, SHORTCUTS } from './shortcuts'

type Section = 'agents' | 'usage' | 'storage' | 'shortcuts' | 'about'

interface Agent {
  id: string
  name: string
  kind: string
  installed: boolean
  configured: boolean
  broken: boolean
  editable: boolean
  config: string
  problem?: string
  live: number
  calls: number
  sessions: number
  last: number | null
}

interface AgentsReport {
  agents: Agent[]
  others: { id: string; client: string | null; calls: number; sessions: number; last: number | null; live: number }[]
  generic: string
}

interface Stats {
  calls: number
  errors: number
  avgMs: number
  p95Ms: number
  last: number
  sessions: number
}

interface Usage {
  since: number | null
  first: number | null
  totals: {
    calls: number
    sessions: number
    errors: number
    avgMs: number
    p95Ms: number
    screensCreated: number
    screenshots: number
    documents: number
    renderSeconds: number
    streak: number
    busiestDay: { day: string; calls: number } | null
  }
  byDay: { day: string; calls: number; agents: Record<string, number> }[]
  byHour: number[]
  byAgent: ({ agent: string } & Stats)[]
  byProject: ({ dir: string; name: string; agents: string[] } & Stats)[]
  byTool: ({ tool: string } & Stats)[]
  clients: { agent: string; client: string | null; version: string | null; sessions: number; last: number }[]
  recent: { at: number; agent: string; tool: string; project: string | null; ms: number; ok: boolean; error: string | null }[]
  live: { id: string; agent: string; client: string | null; cwd: string; started: number }[]
}

interface Background {
  available: boolean
  on: boolean
  asked: boolean
}

interface About {
  version: string
  fingerprint: string
  platform: string
  arch: string
  pid: number
  uptime: number
  port: string
  bun: string
  home: string
  usageDb: string
  usageBytes: number
  background: Background
  documents: number
  command: { command: string; args: string[] }
}

const COLORS: Record<string, string> = {
  'claude-code': '#c8775a',
  'claude-desktop': '#b5866c',
  codex: '#4f8f7a',
  opencode: '#6b6fd4',
  gemini: '#5a8bd8',
  antigravity: '#8a6fc9',
  cursor: '#52525b',
  windsurf: '#3f9bb8',
  vscode: '#3b7fd4',
  kiro: '#9a6bd1'
}
const color = (agent: string) => COLORS[agent] ?? '#a1a1aa'

const ICONS = {
  agents: '<path d="m4 17 6-6-6-6M12 19h8"/>',
  usage: '<path d="M3 3v18h18"/><path d="M7 16v-4M12 16V8M17 16v-7"/>',
  storage: '<path d="M22 12H2"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/><path d="M6 16h.01M10 16h.01"/>',
  shortcuts: '<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"/>',
  about: '<circle cx="12" cy="12" r="9"/><path d="M12 16v-4M12 8h.01"/>'
}
const icon = (paths: string) =>
  `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`

let root: HTMLDivElement | null = null
let section: Section = 'agents'
let range: '7' | '30' | 'all' = (preference('usage-range') as '7' | '30' | 'all') ?? '30'
let names: Record<string, string> = {}
let timer: number | undefined
let busy = false

export const settingsOpen = () => !!root

export function openSettings(to?: Section) {
  if (to) section = to
  if (!root) {
    root = document.createElement('div')
    root.className = 'settings-backdrop'
    root.innerHTML = `
      <div class="settings" role="dialog" aria-modal="true" aria-label="Settings">
        <nav class="settings-nav">
          <h2>Settings</h2>
          ${(['agents', 'usage', 'storage', 'shortcuts', 'about'] as Section[])
            .map((s) => `<button class="settings-tab" data-section="${s}">${icon(ICONS[s])}<span>${s[0]!.toUpperCase()}${s.slice(1)}</span></button>`)
            .join('')}
          <p class="settings-foot">Settings are stored on this computer.</p>
        </nav>
        <div class="settings-body" tabindex="-1"></div>
        <button class="icon-button settings-close" aria-label="Close settings" title="Close (Esc)">×</button>
      </div>`
    document.body.append(root)
    root.addEventListener('pointerdown', (e) => e.target === root && closeSettings())
    root.querySelector('.settings-close')!.addEventListener('click', closeSettings)
    root.querySelectorAll<HTMLElement>('[data-section]').forEach((b) => b.addEventListener('click', () => show(b.dataset.section as Section)))
    root.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        closeSettings()
      }
    })
    window.addEventListener('keydown', escape, true)
  }
  show(section)
}

function escape(e: KeyboardEvent) {
  if (e.key === 'Escape' && root) {
    e.stopPropagation()
    e.preventDefault()
    closeSettings()
  }
}

export function closeSettings() {
  clearInterval(timer)
  window.removeEventListener('keydown', escape, true)
  root?.remove()
  root = null
}

function body() {
  return root!.querySelector<HTMLElement>('.settings-body')!
}

function show(to: Section) {
  section = to
  root!.querySelectorAll<HTMLElement>('[data-section]').forEach((b) => b.setAttribute('aria-current', String(b.dataset.section === to)))
  body().scrollTop = 0
  body().innerHTML = `<p class="muted settings-loading">${to === 'storage' ? 'Measuring the cache…' : 'Loading…'}</p>`
  if (to !== 'storage') outcomes.clear()
  clearInterval(timer)
  void refresh()
  // Connected agents and new calls show up while the panel is open.
  if (to === 'agents' || to === 'usage') timer = window.setInterval(() => void refresh(), 4000)
}

async function refresh() {
  if (!root || busy) return
  const at = section
  try {
    if (at === 'agents') {
      const report = await api<AgentsReport>('/api/agents')
      if (root && section === at && !busy) renderAgents(report)
    } else if (at === 'usage') {
      const [usage, agents] = await Promise.all([api<Usage>(`/api/usage?days=${range}`), Object.keys(names).length ? null : api<AgentsReport>('/api/agents')])
      if (agents) rememberNames(agents)
      if (root && section === at) renderUsage(usage)
    } else if (at === 'storage') {
      const status = await api<CacheStatus>('/api/cache')
      if (root && section === at && !busy) renderStorage(status)
    } else if (at === 'shortcuts') {
      renderShortcuts()
    } else {
      const about = await api<About>('/api/about')
      if (root && section === at) renderAbout(about)
    }
  } catch (error) {
    if (root && section === at) body().innerHTML = `<p class="muted settings-loading">Could not load: ${escapeHtml(String((error as Error).message))}</p>`
  }
}

function rememberNames(report: AgentsReport) {
  names = Object.fromEntries(report.agents.map((a) => [a.id, a.name]))
}
const nameOf = (id: string) => names[id] ?? id
const tilde = (path: string) => path.replace(/^\/Users\/[^/]+/, '~')
const mark = (id: string, label = nameOf(id)) => `<span class="agent-mark" style="--c:${color(id)}">${escapeHtml(label.replace(/[^A-Za-z]/g, '')[0] ?? '?')}</span>`
const who = (id: string) => `<span class="who">${mark(id)}${escapeHtml(nameOf(id))}</span>`
const n = (v: number) => v.toLocaleString()

// ---------------------------------------------------------------------------
// Agents

function chip(a: Agent): string {
  if (a.live) return `<span class="chip chip-live" title="An MCP session is running now">Connected${a.live > 1 ? ` · ${a.live}` : ''}</span>`
  if (a.problem) return `<span class="chip chip-warn" title="${escapeHtml(a.problem)}">Edit by hand</span>`
  if (!a.installed && !a.configured) return `<span class="chip chip-off">Not installed</span>`
  if (a.configured && a.broken) return `<span class="chip chip-warn" title="Its Flechita command no longer exists; turn it off and on to fix it">Command missing</span>`
  if (a.configured && a.last) return `<span class="chip" title="${n(a.calls)} calls in ${n(a.sessions)} sessions">Used ${ago(a.last)}</span>`
  if (a.configured) return `<span class="chip" title="In its config. Restart the agent if it doesn't list Flechita's tools.">Ready</span>`
  return ''
}

function renderAgents(report: AgentsReport) {
  rememberNames(report)
  const agents = [...report.agents].sort((a, b) => Number(b.installed || b.configured) - Number(a.installed || a.configured))
  const live = report.agents.filter((a) => a.live).concat(report.others.filter((o) => o.live) as never[])
  body().innerHTML = `
    <header class="settings-head">
      <h1>Agents</h1>
      <p class="lede">Connect a client to Flechita’s MCP server so your agent can read the element you select, edit HTML screens and compare versions. Enable your client here, then restart it.</p>
    </header>
    ${
      live.length
        ? `<p class="live-now"><i></i>Connected now: ${live.map((a) => `<b>${escapeHtml(nameOf(a.id))}</b>${a.live > 1 ? ` × ${a.live}` : ''}`).join(', ')}</p>`
        : `<p class="live-now idle"><i></i>No agent is connected right now.</p>`
    }
    <ul class="agent-list">
      ${agents
        .map((a) => {
          const disabled = !a.editable || (!a.installed && !a.configured)
          return `<li class="agent-row${a.installed || a.configured ? '' : ' dim'}">
            ${mark(a.id, a.name)}
            <div class="agent-main">
              <div class="agent-name">${escapeHtml(a.name)}<span class="agent-kind">${a.kind}</span></div>
              <div class="agent-sub mono" title="${escapeHtml(a.config)}">${escapeHtml(tilde(a.config))}</div>
            </div>
            ${chip(a)}
            <label class="switch" title="${disabled ? escapeHtml(a.problem ?? `${a.name} isn't installed`) : a.configured ? `Remove Flechita from ${escapeHtml(a.name)}` : `Add Flechita to ${escapeHtml(a.name)}`}">
              <input type="checkbox" data-agent="${a.id}" ${a.configured ? 'checked' : ''} ${disabled ? 'disabled' : ''} aria-label="Flechita in ${escapeHtml(a.name)}">
              <span></span>
            </label>
          </li>`
        })
        .join('')}
      <li class="agent-row">
        <span class="agent-mark" style="--c:#a1a1aa">+</span>
        <div class="agent-main">
          <div class="agent-name">Other MCP clients</div>
          <div class="agent-sub">A stdio server: paste this into the client's MCP settings.</div>
        </div>
        <button class="btn" data-act="copy-config">Copy MCP config</button>
      </li>
    </ul>
    ${
      report.others.length
        ? `<h3 class="settings-h3">Other clients seen</h3>
      <ul class="plain-list">${report.others
        .map((o) => `<li>${mark(o.id, o.client ?? o.id)}<span>${escapeHtml(o.client ?? o.id)}</span><span class="muted">${n(o.calls)} calls · ${n(o.sessions)} sessions${o.last ? ` · ${ago(o.last)}` : ''}</span></li>`)
        .join('')}</ul>`
        : ''
    }`
  body().querySelector('[data-act="copy-config"]')!.addEventListener('click', () =>
    navigator.clipboard.writeText(report.generic).then(
      () => toast('MCP config copied'),
      () => toast('Could not copy')
    )
  )
  body().querySelectorAll<HTMLInputElement>('input[data-agent]').forEach((input) =>
    input.addEventListener('change', async () => {
      const agent = report.agents.find((a) => a.id === input.dataset.agent)!
      busy = true
      input.disabled = true
      try {
        const next = await post<AgentsReport>(`/api/agents/${agent.id}`, { enabled: input.checked })
        toast(input.checked ? `Added Flechita to ${agent.name}. Restart it to load Flechita.` : `Removed Flechita from ${agent.name}.`)
        busy = false
        if (root && section === 'agents') renderAgents(next)
      } catch (error) {
        busy = false
        input.checked = !input.checked
        input.disabled = false
        toast(`Could not change ${agent.name}: ${(error as Error).message}`)
      }
    })
  )
}

// ---------------------------------------------------------------------------
// Usage

function duration(ms: number) {
  if (ms < 1000) return `${ms} ms`
  if (ms < 60_000) return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s`
  const m = Math.floor(ms / 60_000)
  return m < 60 ? `${m}m ${Math.round((ms % 60_000) / 1000)}s` : `${Math.floor(m / 60)}h ${m % 60}m`
}

const dayKey = (t: Date) => `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`
const dayLabel = (day: string, opts: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' }) => new Date(`${day}T12:00:00`).toLocaleDateString(undefined, opts)

function dayChart(u: Usage) {
  const byDay = new Map(u.byDay.map((d) => [d.day, d]))
  const count = range === 'all' ? Math.min(90, Math.max(7, Math.ceil((Date.now() - (u.first ?? Date.now())) / 86_400_000) + 1)) : Number(range)
  const days: string[] = []
  for (let i = count - 1; i >= 0; i--) days.push(dayKey(new Date(Date.now() - i * 86_400_000)))
  const max = Math.max(1, ...days.map((d) => byDay.get(d)?.calls ?? 0))
  const agents = u.byAgent.map((a) => a.agent)
  const bars = days
    .map((day) => {
      const d = byDay.get(day)
      const parts = d ? agents.filter((a) => d.agents[a]).map((a) => `<i style="height:${(d.agents[a]! / max) * 100}%;background:${color(a)}"></i>`).join('') : ''
      const tip = d ? `${dayLabel(day)}: ${n(d.calls)} calls (${agents.filter((a) => d.agents[a]).map((a) => `${nameOf(a)} ${d.agents[a]}`).join(', ')})` : `${dayLabel(day)}: no calls`
      return `<div class="day-bar${day === dayKey(new Date()) ? ' today' : ''}" title="${escapeHtml(tip)}">${parts}</div>`
    })
    .join('')
  const mid = days[Math.floor(days.length / 2)]!
  return `
    <section class="stat-card">
      <div class="stat-card-head"><h3>Calls per day</h3><span class="muted">peak ${n(max)}</span></div>
      <div class="day-chart" style="--days:${days.length}">${bars}</div>
      <div class="axis"><span>${dayLabel(days[0]!)}</span><span>${dayLabel(mid)}</span><span>Today</span></div>
      <div class="legend">${agents.map((a) => `<span><i style="background:${color(a)}"></i>${escapeHtml(nameOf(a))}</span>`).join('')}</div>
    </section>`
}

function rows<T extends { calls: number }>(title: string, list: T[], label: (r: T) => string, meta: (r: T) => string) {
  const max = Math.max(1, ...list.map((r) => r.calls))
  const total = list.reduce((a, r) => a + r.calls, 0) || 1
  return `
    <section class="stat-card">
      <div class="stat-card-head"><h3>${title}</h3></div>
      <ul class="bar-rows">${list
        .slice(0, 8)
        .map(
          (r) => `<li>
            <div class="bar-row-top"><span class="bar-label">${label(r)}</span><span class="bar-value">${n(r.calls)}<span class="muted"> · ${Math.round((r.calls / total) * 100)}%</span></span></div>
            <div class="bar-track"><i style="width:${(r.calls / max) * 100}%"></i></div>
            <div class="bar-meta muted">${meta(r)}</div>
          </li>`
        )
        .join('')}</ul>
    </section>`
}

function renderUsage(u: Usage) {
  const t = u.totals
  const segmented = `<div class="segmented" role="group" aria-label="Range">${(
    [
      ['7', '7 days'],
      ['30', '30 days'],
      ['all', 'All time']
    ] as const
  )
    .map(([v, label]) => `<button data-range="${v}" aria-pressed="${range === v}">${label}</button>`)
    .join('')}</div>`
  const head = `
    <header class="settings-head row">
      <div>
        <h1>Usage</h1>
        <p class="lede">What your agents do with Flechita, from every tool call${u.first ? `, counted since ${new Date(u.first).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' })}` : ''}.</p>
      </div>
      ${segmented}
    </header>`
  if (t.calls === 0) {
    body().innerHTML = `${head}<div class="empty-usage"><p><b>No tool calls ${range === 'all' ? 'yet' : 'in this range'}.</b></p><p class="muted">Flechita counts from now on: every call an agent makes through its MCP server shows up here.</p></div>`
    bindRange()
    return
  }
  const maxHour = Math.max(1, ...u.byHour)
  const tile = (label: string, value: string, sub = '') => `<div class="tile"><span class="tile-label">${label}</span><b>${value}</b>${sub ? `<span class="tile-sub">${sub}</span>` : ''}</div>`
  body().innerHTML = `
    ${head}
    ${u.live.length ? `<p class="live-now"><i></i>Live: ${u.live.map((s) => `<b>${escapeHtml(nameOf(s.agent))}</b> in <span class="mono">${escapeHtml(tilde(s.cwd))}</span>`).join(', ')}</p>` : ''}
    <div class="tiles">
      ${tile('Tool calls', n(t.calls), `${n(t.sessions)} sessions`)}
      ${tile('Screens created', n(t.screensCreated), `${n(t.documents)} document${t.documents === 1 ? '' : 's'}`)}
      ${tile('Screenshots', n(t.screenshots), `${duration(t.renderSeconds * 1000)} rendering`)}
      ${tile('Response', duration(t.avgMs), `p95 ${duration(t.p95Ms)}`)}
      ${tile('Errors', n(t.errors), `${((t.errors / t.calls) * 100).toFixed(1)}% of calls`)}
      ${tile('Longest streak', `${t.streak} day${t.streak === 1 ? '' : 's'}`, t.busiestDay ? `busiest ${dayLabel(t.busiestDay.day)} · ${n(t.busiestDay.calls)}` : '')}
    </div>
    ${dayChart(u)}
    <div class="two-col">
      ${rows('By agent', u.byAgent, (r) => who(r.agent), (r) => `${n(r.sessions)} sessions · avg ${duration(r.avgMs)} · ${ago(r.last)}`)}
      ${rows('By document', u.byProject, (r) => escapeHtml(r.name), (r) => `${r.agents.map((a) => escapeHtml(nameOf(a))).join(', ')} · ${ago(r.last)}`)}
    </div>
    <section class="stat-card">
      <div class="stat-card-head"><h3>By tool</h3><span class="muted">${u.byTool.length} tool${u.byTool.length === 1 ? '' : 's'} used</span></div>
      <table class="tool-table">
        <thead><tr><th>Tool</th><th>Calls</th><th>Avg</th><th>p95</th><th>Errors</th></tr></thead>
        <tbody>${u.byTool
          .map(
            (r) => `<tr>
              <td class="mono"><span class="tool-bar" style="width:${(r.calls / u.byTool[0]!.calls) * 100}%"></span>${escapeHtml(r.tool)}</td>
              <td>${n(r.calls)}</td><td>${duration(r.avgMs)}</td><td>${duration(r.p95Ms)}</td>
              <td class="${r.errors ? 'err' : 'muted'}">${r.errors ? n(r.errors) : '—'}</td>
            </tr>`
          )
          .join('')}</tbody>
      </table>
    </section>
    <div class="two-col">
      <section class="stat-card">
        <div class="stat-card-head"><h3>When agents work</h3><span class="muted">calls by hour</span></div>
        <div class="hour-chart">${u.byHour.map((v, h) => `<i style="height:${Math.max(v ? 4 : 0, (v / maxHour) * 100)}%" title="${String(h).padStart(2, '0')}:00 · ${n(v)} calls"></i>`).join('')}</div>
        <div class="axis"><span>00</span><span>06</span><span>12</span><span>18</span><span>23</span></div>
      </section>
      <section class="stat-card">
        <div class="stat-card-head"><h3>Clients</h3><span class="muted">as they introduce themselves</span></div>
        <ul class="plain-list">${u.clients
          .map((c) => `<li>${mark(c.agent)}<span class="mono">${escapeHtml(c.client ?? '?')}${c.version ? ` <span class="muted">${escapeHtml(c.version)}</span>` : ''}</span><span class="muted">${n(c.sessions)} session${c.sessions === 1 ? '' : 's'}</span></li>`)
          .join('')}</ul>
      </section>
    </div>
    <section class="stat-card">
      <div class="stat-card-head"><h3>Recent calls</h3></div>
      <table class="log">
        <tbody>${u.recent
          .map(
            (c) => `<tr class="${c.ok ? '' : 'failed'}" title="${escapeHtml(c.error ?? '')}">
              <td class="muted">${new Date(c.at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</td>
              <td>${who(c.agent)}</td>
              <td class="mono">${escapeHtml(c.tool)}</td>
              <td class="muted">${escapeHtml(c.project ?? '')}</td>
              <td class="num">${duration(c.ms)}</td>
              <td class="num">${c.ok ? '<span class="ok">ok</span>' : '<span class="err">error</span>'}</td>
            </tr>`
          )
          .join('')}</tbody>
      </table>
    </section>`
  bindRange()
}

function bindRange() {
  body().querySelectorAll<HTMLElement>('[data-range]').forEach((b) =>
    b.addEventListener('click', () => {
      range = b.dataset.range as typeof range
      localStorage.setItem('flechita:usage-range', range)
      void refresh()
    })
  )
}

// ---------------------------------------------------------------------------
// Storage: Flechita's cache on disk, what each kind of thing in it is, and freeing space safely.

interface CacheDoc {
  id: string
  name: string
  path: string | null
  exists: boolean | null
  open: boolean
  lastUsed: number | null
  thumbs: { bytes: number; files: number }
  sizes: number
  history: { bytes: number; files: number }
  other: number
  bytes: number
  clearable: number
}

interface CacheStatus {
  root: string
  total: number
  limit: number | null
  documents: CacheDoc[]
  shared: { name: string; bytes: number }[]
  disk: { free: number; size: number } | null
}

interface ClearResult {
  dryRun: boolean
  documents: number
  files: number
  bytes: number
  skipped: number
  refused: number
  failed: number
  firstError: string | null
  summary: string
}

type ClearBody = { scope: 'thumbnails'; id?: string } | { scope: 'missing-documents' } | { scope: 'unused-days'; days: number } | { scope: 'history'; id: string }

const DAY = 86_400_000
const LIMITS = [null, 1e9, 2e9, 5e9, 10e9, 20e9]
let unusedDays = Number(preference('unused-days') ?? 30) || 30
let showAllDocs = false
/** What the last action did, shown where it was asked for until the panel is left. */
const outcomes = new Map<string, ClearResult>()

function bytes(v: number): string {
  if (v < 1000) return `${v} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let x = v / 1000
  let i = 0
  while (x >= 1000 && i < units.length - 1) {
    x /= 1000
    i++
  }
  return `${x.toLocaleString(undefined, { maximumFractionDigits: x < 10 ? 2 : x < 100 ? 1 : 0 })} ${units[i]}`
}

const SHARED_NAMES: Record<string, string> = { fonts: 'Web fonts', sf: 'SF Symbols', bin: 'Helper app' }

/** What each action would free now, by the same rules the server clears with. */
function plans(s: CacheStatus) {
  const closed = s.documents.filter((d) => !d.open)
  const missing = closed.filter((d) => d.exists === false)
  const unused = closed.filter((d) => (d.lastUsed ?? 0) <= Date.now() - unusedDays * DAY)
  const unusedBytes = unused.reduce((a, d) => a + (d.exists === false ? d.bytes : d.clearable), 0)
  return {
    thumbnails: { docs: s.documents.filter((d) => d.clearable > 0).length, bytes: s.documents.reduce((a, d) => a + d.clearable, 0) },
    missing: { docs: missing.length, bytes: missing.reduce((a, d) => a + d.bytes, 0) },
    unused: { docs: unused.filter((d) => (d.exists === false ? d.bytes : d.clearable) > 0).length, bytes: unusedBytes }
  }
}

function outcomeLine(key: string) {
  const r = outcomes.get(key)
  if (!r) return ''
  const problem = r.failed || r.refused
  return `<p class="storage-outcome${problem ? ' warn' : ''}">${escapeHtml(r.summary)}</p>`
}

function renderStorage(s: CacheStatus) {
  const thumbs = s.documents.reduce((a, d) => a + d.thumbs.bytes + d.sizes + d.other, 0)
  const history = s.documents.reduce((a, d) => a + d.history.bytes, 0)
  const shared = s.shared.reduce((a, x) => a + x.bytes, 0)
  const scale = Math.max(s.total, s.limit ?? 0, 1)
  const headroom = s.limit && s.limit > s.total ? s.limit - s.total : 0
  const seg = (v: number, cls: string, label: string) => (v > 0 ? `<i class="${cls}" style="flex-grow:${v / scale}" title="${escapeHtml(label)}: ${bytes(v)}"></i>` : '')
  const p = plans(s)
  const docs = showAllDocs ? s.documents : s.documents.slice(0, 25)
  const largest = Math.max(1, ...s.documents.map((d) => d.bytes))
  const missingCount = s.documents.filter((d) => d.exists === false).length

  const action = (key: string, title: string, sub: string, plan: { docs: number; bytes: number }, button: string, extra = '') => `
    <li class="storage-action">
      <div class="storage-action-main">
        <div class="storage-action-title">${title}${extra}</div>
        <div class="storage-action-sub">${sub}</div>
        ${outcomeLine(key)}
      </div>
      <span class="storage-frees${plan.bytes ? '' : ' none'}">${plan.bytes ? `Frees ${bytes(plan.bytes)}` : 'Nothing to free'}</span>
      <button class="btn" data-clear="${key}" ${plan.bytes ? '' : 'disabled'}>${button}</button>
    </li>`

  body().innerHTML = `
    <header class="settings-head">
      <h1>Storage</h1>
      <p class="lede">Flechita keeps thumbnails of your screens, their measured sizes and a local version history in <span class="mono">${escapeHtml(tilde(s.root))}</span>.</p>
    </header>

    <section class="stat-card storage-usage">
      <div class="storage-usage-head">
        <h3>Disk usage</h3>
        <span class="muted">${bytes(s.total)} used${s.limit ? ` of a ${bytes(s.limit)} limit` : ''}${s.disk ? ` · ${bytes(s.disk.free)} free on disk` : ''}</span>
      </div>
      <div class="storage-bar" role="img" aria-label="${bytes(thumbs)} thumbnails, ${bytes(history)} version history, ${bytes(shared)} shared">
        ${seg(thumbs, 'k-thumbs', 'Thumbnails')}${seg(history, 'k-history', 'Version history')}${seg(shared, 'k-shared', 'Fonts and icons')}${seg(headroom, 'k-free', 'Room under the limit')}
      </div>
      <ul class="storage-legend">
        <li><i class="k-thumbs"></i>Thumbnails<b>${bytes(thumbs)}</b></li>
        <li><i class="k-history"></i>Version history<b>${bytes(history)}</b></li>
        <li><i class="k-shared"></i>Fonts and icons<b>${bytes(shared)}</b></li>
        ${s.limit ? (s.total > s.limit ? `<li class="over"><i class="k-free"></i>Over the limit<b>${bytes(s.total - s.limit)}</b></li>` : `<li><i class="k-free"></i>Under the limit<b>${bytes(headroom)}</b></li>`) : ''}
      </ul>
      <p class="storage-note">Thumbnails are made again when a screen is shown. Version history is kept: undo and restore need it, so clearing the cache never removes it.</p>
    </section>

    <section class="stat-card">
      <div class="stat-card-head"><h3>Free up space</h3></div>
      <ul class="storage-actions">
        ${action('all', 'Clear thumbnails', 'Every document’s thumbnails and measured sizes. What an open document shows stays.', p.thumbnails, 'Clear')}
        ${action('missing', 'Remove cache for missing documents', `${missingCount ? `${missingCount} document${missingCount === 1 ? '' : 's'} no longer exist${missingCount === 1 ? 's' : ''}: their thumbnails and history go.` : 'Every document Flechita knows of still exists.'}`, p.missing, 'Remove')}
        ${action(
          'unused',
          'Clear unused for',
          `${p.unused.docs} document${p.unused.docs === 1 ? '' : 's'} not opened in ${unusedDays} days. Their history stays, unless the document is gone.`,
          p.unused,
          'Clear',
          ` <select class="select storage-days" aria-label="Days unused">${[7, 14, 30, 60, 90, 180]
            .map((d) => `<option value="${d}" ${d === unusedDays ? 'selected' : ''}>${d} days</option>`)
            .join('')}</select>`
        )}
        <li class="storage-action">
          <div class="storage-action-main">
            <div class="storage-action-title">Size limit</div>
            <div class="storage-action-sub">Above it, the least recently used thumbnails go first. Version history is never removed.</div>
          </div>
          <select class="select storage-limit" aria-label="Cache size limit">${LIMITS.map(
            (v) => `<option value="${v ?? ''}" ${v === s.limit ? 'selected' : ''}>${v ? bytes(v) : 'No limit'}</option>`
          ).join('')}</select>
        </li>
      </ul>
    </section>

    <section class="stat-card">
      <div class="stat-card-head"><h3>Documents</h3><span class="muted">${s.documents.length} in the cache</span></div>
      <ul class="storage-docs">
        ${docs
          .map((d) => {
            const badges = [
              d.open ? '<span class="chip chip-live">Open</span>' : '',
              d.exists === false ? '<span class="chip chip-warn" title="Nothing is at this path any more">Missing</span>' : '',
              d.exists === null ? `<span class="chip chip-off" title="${d.path ? 'Its disk is not connected' : 'Flechita has no record of where this document was'}">Unknown</span>` : ''
            ].join('')
            const meta = [
              d.lastUsed ? `used ${ago(d.lastUsed)}` : 'never used',
              `thumbnails ${bytes(d.thumbs.bytes + d.sizes)}`,
              d.history.files ? `history ${bytes(d.history.bytes)} · ${n(d.history.files)} version${d.history.files === 1 ? '' : 's'}` : 'no history'
            ].join(' · ')
            return `<li class="storage-doc">
              <div class="storage-doc-main">
                <div class="storage-doc-name">${escapeHtml(d.name)}${badges}</div>
                <div class="storage-doc-path mono" title="${escapeHtml(d.path ?? d.id)}">${escapeHtml(d.path ? tilde(d.path) : `cache folder ${d.id}`)}</div>
                <div class="storage-doc-meta muted">${meta}</div>
                ${outcomeLine(`doc:${d.id}`)}${outcomeLine(`history:${d.id}`)}
              </div>
              <div class="storage-doc-size">
                <b>${bytes(d.bytes)}</b>
                <div class="bar-track"><i style="width:${(d.bytes / largest) * 100}%"></i></div>
              </div>
              <div class="storage-doc-actions">
                <button class="btn small" data-clear="doc:${d.id}" ${d.clearable ? '' : 'disabled'} title="${d.clearable ? `Frees ${bytes(d.clearable)}` : 'Nothing to clear'}">Clear thumbnails</button>
                ${d.history.files ? `<button class="link danger-link" data-history="${d.id}">Delete version history…</button>` : ''}
              </div>
            </li>`
          })
          .join('')}
      </ul>
      ${!showAllDocs && s.documents.length > docs.length ? `<button class="btn small storage-more" data-act="all-docs">Show all ${s.documents.length}</button>` : ''}
      ${s.shared.length ? `<p class="storage-note">Shared by every document: ${s.shared.map((x) => `${escapeHtml(SHARED_NAMES[x.name] ?? x.name)} ${bytes(x.bytes)}`).join(', ')}. Clearing leaves these alone.</p>` : ''}
    </section>`

  const run = async (key: string, req: ClearBody, button: HTMLButtonElement) => {
    busy = true
    const label = button.textContent
    body().querySelectorAll<HTMLButtonElement>('button[data-clear], button[data-history]').forEach((b) => (b.disabled = true))
    button.textContent = 'Clearing…'
    try {
      const result = await post<ClearResult>('/api/cache/clear', req)
      outcomes.set(key, result)
      toast(result.failed ? `${bytes(result.bytes)} freed; ${result.failed} file${result.failed === 1 ? '' : 's'} could not be removed` : `Freed ${bytes(result.bytes)}`)
    } catch (error) {
      toast(`Could not clear: ${(error as Error).message}`)
      button.textContent = label
    }
    busy = false
    if (root && section === 'storage') {
      body().querySelectorAll<HTMLButtonElement>('button[data-clear]').forEach((b) => (b.textContent = b === button ? 'Measuring…' : b.textContent))
      void refresh()
    }
  }

  body().querySelectorAll<HTMLButtonElement>('button[data-clear]').forEach((b) =>
    b.addEventListener('click', () => {
      const key = b.dataset.clear!
      const req: ClearBody =
        key === 'all'
          ? { scope: 'thumbnails' }
          : key === 'missing'
            ? { scope: 'missing-documents' }
            : key === 'unused'
              ? { scope: 'unused-days', days: unusedDays }
              : { scope: 'thumbnails', id: key.slice(4) }
      void run(key, req, b)
    })
  )
  body().querySelectorAll<HTMLButtonElement>('button[data-history]').forEach((b) =>
    b.addEventListener('click', () => {
      const doc = s.documents.find((d) => d.id === b.dataset.history)!
      confirmHistory(doc, () => void run(`history:${doc.id}`, { scope: 'history', id: doc.id }, b))
    })
  )
  body()
    .querySelector<HTMLSelectElement>('.storage-days')!
    .addEventListener('change', (e) => {
      unusedDays = Number((e.target as HTMLSelectElement).value)
      localStorage.setItem('flechita:unused-days', String(unusedDays))
      renderStorage(s)
    })
  body()
    .querySelector<HTMLSelectElement>('.storage-limit')!
    .addEventListener('change', async (e) => {
      const v = (e.target as HTMLSelectElement).value
      const limit = v ? Number(v) : null
      try {
        await post('/api/cache/limit', { bytes: limit })
        toast(limit ? `Flechita keeps its cache under ${bytes(limit)}` : 'No size limit: the cache grows until you clear it')
        s.limit = limit
        renderStorage(s)
      } catch (error) {
        toast(`Could not change it: ${(error as Error).message}`)
      }
    })
  body()
    .querySelector('[data-act="all-docs"]')
    ?.addEventListener('click', () => {
      showAllDocs = true
      renderStorage(s)
    })
}

/** Version history is user data: deleting it asks first and says what stops working. */
function confirmHistory(doc: CacheDoc, go: () => void) {
  const backdrop = document.createElement('div')
  backdrop.className = 'settings-backdrop'
  backdrop.innerHTML = `
    <div class="ask" role="alertdialog" aria-modal="true" aria-labelledby="ask-title" aria-describedby="ask-body">
      <h2 id="ask-title">Delete version history for ${escapeHtml(doc.name)}?</h2>
      <p id="ask-body">The ${n(doc.history.files)} earlier version${doc.history.files === 1 ? '' : 's'} Flechita kept of its screens (${bytes(doc.history.bytes)}) are deleted. <b>Undo and restore stop working for this document</b>, and Changes can only compare with git.</p>
      <p class="muted">This can’t be undone. Commits in git are not affected.</p>
      <div class="ask-actions">
        <button class="btn primary" data-act="cancel">Keep history</button>
        <button class="btn danger" data-act="delete">Delete history</button>
      </div>
    </div>`
  const close = () => {
    backdrop.remove()
    window.removeEventListener('keydown', onKey, true)
  }
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation()
      e.preventDefault()
      close()
    }
  }
  window.addEventListener('keydown', onKey, true)
  document.body.append(backdrop)
  backdrop.addEventListener('pointerdown', (e) => e.target === backdrop && close())
  backdrop.querySelector<HTMLButtonElement>('[data-act="cancel"]')!.focus()
  backdrop.querySelector('[data-act="cancel"]')!.addEventListener('click', close)
  backdrop.querySelector('[data-act="delete"]')!.addEventListener('click', () => {
    close()
    go()
  })
}

// ---------------------------------------------------------------------------
// Shortcuts

function renderShortcuts() {
  body().innerHTML = `
    <header class="settings-head">
      <h1>Shortcuts</h1>
      <p class="lede">Keys and gestures in the viewer. Press <kbd>?</kbd> or <kbd>${modifier}</kbd><kbd>/</kbd> anywhere to come back here.</p>
    </header>
    <div class="shortcut-groups">
      ${SHORTCUTS.map(
        (g) => `<section class="shortcut-group">
          <h3 class="settings-h3">${escapeHtml(g.group)}${g.note ? `<span>${escapeHtml(g.note)}</span>` : ''}</h3>
          <dl class="shortcuts">${g.items.map((s) => `<dt>${escapeHtml(s.label)}</dt><dd>${keysHtml(s)}</dd>`).join('')}</dl>
        </section>`
      ).join('')}
    </div>`
}

// ---------------------------------------------------------------------------
// About

function renderAbout(a: About) {
  const command = [a.command.command, ...a.command.args].join(' ')
  type UpdatePreferences = { checks: boolean; install: boolean; allowed: boolean }
  const host = window as Window & {
    flechitaAppVersion?: string
    webkit?: { messageHandlers?: { flechita?: unknown; flechitaUpdates?: { postMessage(action: string): Promise<UpdatePreferences> } } }
    chrome?: { webview?: unknown }
  }
  const updater = host.webkit?.messageHandlers?.flechitaUpdates
  const client = host.webkit?.messageHandlers?.flechita ? 'Mac app' : host.chrome?.webview ? 'Windows app' : 'Browser'
  const native = host.flechitaAppVersion
  const system = ({ darwin: 'macOS', win32: 'Windows', linux: 'Linux' } as Record<string, string>)[a.platform] ?? a.platform
  const machine = `${system} (${a.arch})`
  const up = a.uptime < 60 ? 'less than a minute' : a.uptime < 3600 ? `${Math.floor(a.uptime / 60)} min` : a.uptime < 86400 ? `${Math.floor(a.uptime / 3600)} h` : `${Math.floor(a.uptime / 86400)} d`
  // Only include fields safe to paste in a public issue. Never copy a path or MCP command here.
  const info = [
    `Flechita ${native ?? a.version} (${client})`,
    `Server ${a.version}`, machine, `Bun ${a.bun}`, `Code ID ${a.fingerprint}`
  ].join(' · ')
  const icon = document.querySelector<HTMLImageElement>('#home-tab img')!.src
  body().innerHTML = `
    <header class="settings-head about-head">
      <img src="${escapeHtml(icon)}" width="52" height="52" alt="">
      <div>
        <h1>Flechita</h1>
        <p class="lede">${native ? 'Version' : 'Server version'} ${escapeHtml(native ?? a.version)} · ${client}</p>
      </div>
      <div class="about-check">
        <button class="btn" data-act="check-update">Check for updates</button>
        <p class="about-update" role="status"></p>
      </div>
    </header>
    ${native && native !== a.version ? '<p class="about-warning">The app and local server are running different versions. Quit and reopen Flechita to reconnect.</p>' : ''}
    ${updater ? `<div class="update-preferences">
      <label><input type="checkbox" data-act="auto-check" disabled>Automatically check for updates</label>
      <label><input type="checkbox" data-act="auto-install" disabled>Install updates automatically</label>
    </div>` : ''}
    <div class="about-links">
      <button class="link" data-act="copy-version">Copy version info</button>
      <a href="https://github.com/ferkanzai/flechita/releases" target="_blank" rel="noopener noreferrer">Release notes ↗</a>
      <a href="https://github.com/ferkanzai/flechita/issues/new/choose" target="_blank" rel="noopener noreferrer">Report an issue ↗</a>
    </div>
    <h2 class="settings-h3">Local server</h2>
    <dl class="about">
      <dt>Version</dt><dd>${escapeHtml(a.version)} · ${escapeHtml(machine)} · Bun ${escapeHtml(a.bun)}</dd>
      <dt>Server</dt><dd>127.0.0.1:${escapeHtml(a.port)} · PID ${a.pid} · up ${up}</dd>
      ${
        a.background.available
          ? `<dt>In the background</dt><dd class="background-row"><label class="switch" title="Run Flechita in the background"><input type="checkbox" data-act="background" ${a.background.on ? 'checked' : ''} aria-label="Run Flechita in the background"><span></span></label><span class="muted">${BACKGROUND_HINT[a.background.on ? 'on' : 'off']}</span></dd>`
          : ''
      }
      <dt>Documents</dt><dd>${n(a.documents)} recent</dd>
    </dl>
    <details class="about-details">
      <summary>Technical details</summary>
      <dl class="about">
        <dt>Code ID</dt><dd class="mono">${escapeHtml(a.fingerprint)}</dd>
        <dt>Data</dt><dd class="mono">${escapeHtml(tilde(a.home))}</dd>
        <dt>Usage stats</dt><dd><span class="mono">${escapeHtml(tilde(a.usageDb))}</span> · ${bytes(a.usageBytes)}</dd>
        <dt>MCP command</dt><dd><pre class="snippet">${escapeHtml(command)}</pre><button class="btn small" data-act="copy-command">Copy</button></dd>
      </dl>
    </details>`
  const check = body().querySelector<HTMLButtonElement>('[data-act="check-update"]')!
  const status = body().querySelector<HTMLElement>('.about-update')!
  if (updater) {
    const checks = body().querySelector<HTMLInputElement>('[data-act="auto-check"]')!
    const install = body().querySelector<HTMLInputElement>('[data-act="auto-install"]')!
    const sync = async (action: string) => {
      checks.disabled = install.disabled = true
      try {
        const prefs = await updater.postMessage(action)
        checks.checked = prefs.checks
        install.checked = prefs.checks && prefs.install
        install.disabled = !prefs.checks || !prefs.allowed
        checks.disabled = false
        status.textContent = ''
      } catch {
        status.textContent = 'Could not load update preferences. Reopen About to try again.'
      }
    }
    checks.onchange = () => void sync(checks.checked ? 'enableChecks' : 'disableChecks')
    install.onchange = () => void sync(install.checked ? 'enableInstall' : 'disableInstall')
    void sync('get')
  }
  check.addEventListener('click', async () => {
    if (updater) {
      try { await updater.postMessage('check') }
      catch { status.textContent = 'Could not open the updater. Try again later.' }
      return
    }
    check.disabled = true
    status.textContent = 'Checking GitHub for updates…'
    try {
      const current = native ?? a.version
      const { latest, newer, mac } = await post<{ latest: string; newer: boolean; mac: boolean }>('/api/check-update', { current })
      if (!newer) {
        status.textContent = latest === current ? 'Flechita is up to date.' : `This version is ahead of the latest release (${latest}).`
        return
      }
      status.textContent = `Flechita ${latest} is available. `
      const link = document.createElement('a')
      const dmg = client === 'Mac app' && a.arch === 'arm64' && mac
      link.href = 'https://github.com/ferkanzai/flechita/releases' + (dmg ? `/download/v${latest}/Flechita-macos-arm64.dmg` : '')
      link.textContent = dmg ? 'Download for Mac ↗' : 'View releases ↗'
      link.target = '_blank'
      link.rel = 'noopener noreferrer'
      status.append(link)
    } catch {
      status.textContent = 'Could not reach GitHub. Try again later or open Release notes.'
    } finally {
      check.disabled = false
    }
  })
  body().querySelector('[data-act="copy-version"]')!.addEventListener('click', () =>
    navigator.clipboard.writeText(info).then(
      () => toast('Version info copied'),
      () => toast('Could not copy')
    )
  )
  body()
    .querySelector<HTMLInputElement>('[data-act="background"]')
    ?.addEventListener('change', (e) => void setBackground((e.target as HTMLInputElement).checked))
  body().querySelector('[data-act="copy-command"]')!.addEventListener('click', () =>
    navigator.clipboard.writeText(command).then(
      () => toast('Command copied'),
      () => toast('Could not copy')
    )
  )
}

// ---------------------------------------------------------------------------
// Running in the background: only when the user says so, asked once.

const BACKGROUND_HINT = {
  on: 'Starts when you log in, so agents can work on designs while the app is closed.',
  off: 'Runs while the app is open or an agent uses it, and stops a minute after.'
}

async function setBackground(on: boolean) {
  try {
    await post('/api/background', { on })
    toast(on ? 'Flechita now runs in the background, from login' : 'Flechita now runs only while it is in use')
  } catch (error) {
    toast(`Could not change it: ${(error as Error).message}`)
  }
  // The server hands over to one that runs the new way; the viewer reconnects to it.
}

/** Asks once whether Flechita may keep running in the background. */
export async function askBackground() {
  const state = await api<Background>('/api/background').catch(() => null)
  if (!state?.available || state.asked || document.querySelector('.ask')) return
  const backdrop = document.createElement('div')
  backdrop.className = 'settings-backdrop'
  backdrop.innerHTML = `
    <div class="ask" role="dialog" aria-modal="true" aria-labelledby="ask-title">
      <h2 id="ask-title">Keep Flechita running in the background?</h2>
      <p>Flechita can start its local server when you log in and keep it running while the app is closed.</p>
      <p class="muted">Otherwise Flechita runs only while the app is open or an agent uses it, and stops a minute after.${state.on ? ' It runs in the background now.' : ''} You can change this in Settings → About.</p>
      <div class="ask-actions">
        <button class="btn" data-on="1">Keep running</button>
        <button class="btn primary" data-on="0">Only while in use</button>
      </div>
    </div>`
  document.body.append(backdrop)
  backdrop.querySelector<HTMLButtonElement>('.btn.primary')!.focus()
  backdrop.querySelectorAll<HTMLButtonElement>('[data-on]').forEach((b) =>
    b.addEventListener('click', () => {
      backdrop.remove()
      void setBackground(b.dataset.on === '1')
    })
  )
}
