# easel

**A design viewer for the age of agents.** Your coding agents design screens over MCP; you review
them on an infinite canvas: browse pages, find screens, point at an element and say "change this",
and see exactly what changed since the last time you looked.

easel has no drawing tools on purpose. Designs are plain HTML files in your repository, written
by agents (Claude Code, Codex, Cursor, …) with your design tokens, versioned with your code, and
reviewed in easel.

![The easel viewer: pages and screens on the left, the canvas, and the inspector with the selected element](docs/screenshot.png)

- **Documents, not a service.** A design is a `.easel` document in the repo, a folder of HTML
  screens, tokens and a manifest. Nothing to sync, no account, no per-seat pricing.
- **Built for agents.** An MCP server gives agents a design guide, screen tools, screenshots with
  layout checks, tokens, components, icon search, and what you selected in the viewer.
- **Made to review.** Pages, a searchable screen list, live updates as agents write, a Changes
  list, and before/after comparison with the changed areas marked.
- **iOS, Android and web.** Screens are frames of any size; the guide covers platform frames
  and conventions, and the HTML is a precise spec for SwiftUI, Compose or React.
- **Imports pen.dev.** `.pen` files convert with tokens, themes, components, icons, images and
  shader fills intact.

## Install

### Windows

**[Download Easel.exe for Windows x64](https://github.com/ferkanzai/easel/releases/download/windows-preview-2/Easel.exe)**
and double-click it. If you cloned the repo with Git LFS, open `windows\Easel.exe` directly.
If the file in your checkout is only a few bytes, use the download link above.

The single executable includes Bun, the server, .NET and headless Chrome for screenshots.
It uses Windows 11's WebView2 runtime. On first launch it unpacks its files under
`%LOCALAPPDATA%\Easel\runtime`. Keep the executable in a stable location if you enable
launch at sign-in or point an agent to it. This preview is unsigned.

**Ctrl+O** picks a `.easel` folder or a repository containing one. **Ctrl+I** imports a `.pen`
file. Use Ctrl in place of ⌘ for the viewer shortcuts, and F11 for full screen. SF Symbols
require macOS. Lucide and Material Symbols work on both platforms.

**From another computer** run the agent and its Easel MCP server on the Windows machine, in
the Windows checkout. In T3 Code, use the Windows environment and configure the MCP command
as the full path to `Easel.exe` with `mcp` as its only argument. To review from your Mac,
enable **Settings → About → In the background** on Windows. This adds a per-user Startup shortcut.
It starts the server at sign-in and keeps it running after the window closes. It does not run
before sign-in or restart after a crash. Opening Easel or using an agent starts it again.
Use the [Tailscale instructions](#on-your-phone) on Windows and open the same URL on your Mac
for the desktop canvas. Paths in the browser refer to files on Windows.

### From source

Install [Bun](https://bun.sh) 1.4 or newer. Building the desktop app requires the .NET 10 SDK
on Windows or Xcode Command Line Tools (`xcode-select --install`) on macOS 13 or later.

```sh
git clone https://github.com/ferkanzai/easel.git
cd easel
bun install        # also downloads headless Chromium, used for screenshots and thumbnails
bun link           # puts `easel` on your PATH
easel setup        # registers the MCP server with Claude Code for all your projects
easel app          # installs and opens the desktop app
```

Without the app, run `easel serve` (or let the MCP server start it) and open
http://127.0.0.1:4777.

### Other agents

The MCP server is a stdio server: `bun /path/to/easel/src/cli.ts mcp`. For example:

```jsonc
// Cursor: ~/.cursor/mcp.json, Claude Desktop: claude_desktop_config.json
{ "mcpServers": { "easel": { "command": "bun", "args": ["/path/to/easel/src/cli.ts", "mcp"] } } }
```

```toml
# Codex: ~/.codex/config.toml
[mcp_servers.easel]
command = "bun"
args = ["/path/to/easel/src/cli.ts", "mcp"]
```

## Use

In a repository, ask your agent for a design ("design the onboarding flow for iOS with easel").
The first time, it creates `design/<name>.easel`. Then open it:

- **Easel.app:** double-click the `.easel` document, or File › Open (⌘O).
- **Terminal:** `easel open` in the repository.
- **Try it:** `easel open examples/sample.easel`.

In the viewer:

| | |
| --- | --- |
| Home | Recent documents. Open several at once in tabs. |
| Pages | One area or flow per page; `[` and `]` switch. |
| Screens | Every screen of the page, grouped by name ("Checkout — Payment" goes under Checkout). Filter it, or `/` (⌘F) to search the whole document, for a screen or an element id. |
| Changes | Screens edited since you last looked, newest first: uncommitted edits, and every edit easel saw while it was running. |
| Compare | A screen next to the version before an edit, or the last commit: side by side, swipe, or with the changed areas highlighted, zoomed in on both together. |
| Play | Click through a flow full screen, like a prototype: buttons an agent linked (`data-goto`) take you to the next screen. Pick a flow under Flows in the sidebar or from the switcher at the top, or press `P` to play from the selected screen. `←` back, `R` restart, `H` (or a click on nothing) shows what is clickable, Esc leaves. Ask your agent for one: "make D-10's two options clickable so I can compare them". |
| Select | Click a screen and the element under the pointer, then tell the agent "make the selected button secondary". It reads the selection over MCP. |
| Screen ids | Every screen has a short id next to its name. Click it (or select the screen and press ⌘C) to copy it, then paste it to an agent: "tighten the spacing on `k3f9a2`". Any tool finds the screen by it, in whichever document it is. |
| Settings | ⌘, (or the gear). **Agents**: add or remove easel in Claude Code, Codex, OpenCode, Gemini CLI, Cursor, Claude Desktop, Antigravity, Windsurf, VS Code and Kiro with a switch, and see which are connected right now. **Usage**: tool calls per day, by agent, document and tool, response times, errors, the hours agents work, and a live log. Stats stay in `~/.easel/usage.db`. |
| Navigate | Scroll to pan, pinch or ⌘-scroll to zoom, double-click to zoom to a screen. ⇧1 fits everything, ⇧2 zooms to the selection, ⇧0 is actual size, `I` toggles the inspector. Drag a screen's name to move it. `?` or ⌘/ lists every shortcut. |

### On your phone

The server only listens on your computer. To see designs on a phone, put both on a private
network such as [Tailscale](https://tailscale.com) and serve easel's port to it:

```sh
tailscale serve --bg --http=4777 http://127.0.0.1:4777
```

Then open `http://<computer>.<tailnet>.ts.net:4777` on the phone. A phone gets its own viewer
(`/m`): recent documents, a document's screens and changes as lists, and one screen at a time,
full screen. Pinch or double-tap to zoom, swipe sideways for the next screen, flip between
Before and Now on a changed one, and tap the screen's id to copy it for your agent. A
document's flows are listed above its screens; tap one to click through it. It updates
live as agents work. Links are the same as on the computer (`#<document>/<screen>`).

There are no accounts: anything that reaches the server can also do what the viewer can (open or
create a document at a path, move screens, change Settings), so keep it on a network of your own
devices and never on a public tunnel.

### Agent tools

| Tool | |
| --- | --- |
| `guide` | How to design here: workflow, files, tokens, icons, components, platform frames, quality bar ([GUIDE.md](GUIDE.md)) |
| `list_screens`, `create_screen`, `update_screen`, `duplicate_screen`, `delete_screen` | Screens |
| `list_pages`, `create_page`, `update_page`, `delete_page`, `move_screens`, `arrange_page` | Pages and layout: create, rename, reorder, move screens between pages, tidy a page into rows |
| `list_changes`, `compare_screen`, `restore_version` | What changed, a before/after image with the changed areas boxed, and reverting a screen |
| `list_documents` | Documents in the repository and recently opened ones |
| `screenshot` | Render a screen (any theme, or one element) and report overflow, cut-off text, low contrast, unknown icons, missing images, and on phone screens the platform's guidelines (safe areas, touch targets, text size, icons) |
| `get_tokens`, `list_components`, `get_component`, `search_icons` | The design system |
| `get_selection` | What the user clicked in the viewer |
| `open_viewer` | Show a document or screen in the viewer |
| `list_flows`, `save_flow`, `delete_flow`, `play_flow` | Click-through prototypes: name where a flow starts (screens link on with `data-goto`), see what it reaches and any broken links, open it in Play mode |
| `init_project`, `import_pen` | Start a document, or convert a pen.dev file |
| `cache_status`, `clear_cache` | Disk used by easel's cache per document, and freeing it: thumbnails, documents that no longer exist, documents unused for N days (version history stays; Settings → Storage does the same) |

## The `.easel` document

```
design/app.easel/
  manifest.json
  tokens.css
  screens/
    onboarding/
      welcome-402.html
      sign-in-402.html
    checkout/
      cart-1440.html
  assets/            (optional) images used by the screens
```

`manifest.json`

```json
{
  "name": "App",
  "themes": { "mode": ["light", "dark"] },
  "fonts": ["Inter", "Fraunces"],
  "pages": [{ "dir": "onboarding", "name": "Onboarding" }, { "dir": "checkout", "name": "Checkout" }]
}
```

- `themes`: theme axes and their values; the first is the default. The viewer has a picker per axis.
- `fonts`: families loaded from Google Fonts in every screen.
- `flows` (optional): click-through prototypes, `[{ "name": "Option A", "start": "<screen id>", "description": "…" }]`. The links are in the screens: `data-goto="<screen id>"` or `"back"` on an element, optionally `data-transition` (`dissolve`, `push`, `slide`, `slide-up`, `none`).
- `pages`: order and names of the folders under `screens/`. Folders not listed come after, by name.

`tokens.css` holds the design tokens as CSS custom properties on `:root`, and theme values under
`[data-theme-<axis>="<value>"]`. Screens use them as `var(--primary)`, or as Tailwind utilities:
colour tokens become `bg-*`/`text-*`/`border-*`, `--font-*` becomes `font-*`, `--radius-*` becomes
`rounded-*`, and so on.

A screen is one HTML file: a header line with its name, position on the page and frame size, then
one root element, the frame.

```html
<!-- easel {"id":"k3f9a2","name":"Onboarding — Welcome · 402","x":0,"y":0,"width":402,"height":874} -->
<div data-name="Welcome" class="flex flex-col bg-background text-foreground font-sans">
  <i data-icon="lucide:sparkles" class="size-6 text-primary"></i>
  …
</div>
```

- Styling: Tailwind v4 classes and/or inline styles. No scripts.
- Icons: `<i data-icon="lucide:name">`, any [Lucide](https://lucide.dev) icon, inlined when rendered. Phone apps use their platform's: `sf:name` (SF Symbols, read from the Mac's own; needs the Xcode command line tools) and `material:name` (Material Symbols).
- Phone apps: a screen with a `device` (`iphone-17-pro`, `iphone-17-pro-max`, `iphone-air`, `iphone-17`, `pixel-9`) gets its size, safe areas (`pt-safe-top`, `pb-safe-bottom`) and the system's status bar, Dynamic Island or camera, and home indicator or gesture bar, drawn by easel over the screen.
- Names: `data-name` on meaningful parts, shown in the viewer and in selections.
- Components: markup marked `data-component-def="Name"` where defined and `data-component="Name"`
  where used.
- `height: null` in the header lets the frame grow with its content.

On macOS, Easel.app registers `.easel` as a document package: Finder shows it as one file and
double-clicking opens it. Everywhere else it is a normal folder.

## Importing from pen.dev

```sh
easel import design/app.pen        # → design/app.easel, next to it; the .pen is left untouched
```

Or File › Import .pen File… in the app. Frames become flexbox; component instances are expanded
with their overrides (and keep `data-component`); variables and themes become tokens; Lucide
icons, image fills and WebGL shader fills carry over. Canvases with many frames are split into
pages by their title frames. Not supported yet: image crop transforms, mesh gradients, blend
modes and partial ellipses.

## How it works

- `easel serve` is a small local server (Bun) at 127.0.0.1:4777. It serves the viewer, renders each
  screen as a page (tokens, fonts, inlined icons, Tailwind), and watches recent documents. It runs
  while the app is open or an agent uses it (the MCP server starts it) and stops a minute after
  nothing does. On macOS and Windows it can run in the background instead, from login, so agents can work
  while the app is closed: the app asks once, and Settings → About switches it.
- When easel's code changes (an update, a pull), the server replaces itself and open viewers
  reload.
- Thumbnails at two sizes are rendered with headless Chromium and kept ready in the background,
  so documents with hundreds of screens open instantly. Screens become live pages only when you
  zoom in, and Chromium shuts down after a minute idle.
- Change history comes from git (uncommitted edits, recent commits) and from local snapshots the
  server keeps of each screen it sees change (`~/.easel/cache`), so edits can be compared before
  anything is committed.
- Agents in git worktrees edit their checkout's copy of the document. The copies show as one
  document (the main checkout's), and its Changes tab lists what each worktree changed since it
  branched off, committed or not, with each screen comparable to where it started.
- Easel.app is a small native macOS window (Swift, system WebKit) around the viewer: no bundled
  browser, a few tens of MB of memory.

## CLI

```
easel open [path | screen]    Open a .easel document (or the one in this repository)
easel import <file.pen>       Convert a pen.dev file into <name>.easel next to it
easel init                    Create design/<name>.easel here
easel list                    Pages and screens of this repository's document
easel screenshot <screen>     Save a PNG (-o file, --theme mode:dark, --scale 2, --element <data-id>)
easel app                     install the desktop app (macOS or Windows)
easel service install|uninstall   run in the background, from login (macOS or Windows)
easel serve | stop | mcp | setup
```

`open`, `list` and `screenshot` use the document of the current repository; `-d <path>` names
another (a `.easel` package or a folder holding one), e.g. a worktree's copy. `screenshot` also
takes a screen file's path, or an element's `data-id` to capture just that element, and prints
the rendered page's URL for measuring in a browser.

`EASEL_HOME` (default `~/.easel`) holds recents, caches and the server log; `EASEL_PORT` (default
4777) moves the server.

## Development

To rebuild the standalone Windows x64 executable, run `python3 scripts/windows-release.py`
with Bun and the .NET 10 SDK on PATH. The script downloads pinned Windows runtimes, checks
their hashes and publishes `windows/Easel.exe`. Use Git LFS when committing a new binary.

```sh
bun test                  # converter and document tests
bun run typecheck
bun run dev               # server with the viewer rebuilt on every request
bun scripts/build-app.ts  # build and install the desktop app
bun scripts/mcp-test.ts <repo> '[["list_screens",{}]]'   # call MCP tools like an agent
```

The server replaces itself when its code changes, so a running viewer picks up your edits after
a reload. See [CLAUDE.md](CLAUDE.md) for a map of the source.

## License

[MIT](LICENSE)
