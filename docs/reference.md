# Using Easel

[Quick start](../README.md) · [Video tour](tour/) · [Connect an agent](#connect-an-agent) · [Viewer](#review-a-design) · [Files](#document-format) · [Import](#import-from-pendev) · [CLI](#command-line) · [MCP tools](#agent-tools)

## Install and update

Choose the release package for your machine or [run the source checkout](../README.md#run-from-source).
Use a stable location for the app. Your agent needs to find the program again at the same path.

### macOS

The standalone builds target macOS 13 or later on Apple silicon (arm64) and Intel (x64). Compare the ZIP with its
[SHA-256 file](releasing.md#verify-the-downloads), extract it and move **Easel.app** to
Applications before configuring agents. The preview has an ad hoc signature and hasn't been
notarized by Apple. macOS may block a downloaded copy. See [Apple's app safety guidance](https://support.apple.com/en-us/102445)
or build from a checkout you trust.

**File → Open** (⌘O) opens a design or repository. Finder treats a `.easel` folder as one
document when the app is installed. Use **Show Package Contents** to see its files.

### Windows

Use the x64 preview on Windows 11 with the [WebView2 Runtime](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/distribution).
The standalone executable includes .NET, Bun and headless Chrome. It unpacks its runtime
under `%LOCALAPPDATA%\Easel\runtime` on first launch. Keep the executable in place. The
preview is unsigned. Verify its checksum when provided or build from source.

**Ctrl+O** opens a document or repository folder. **Ctrl+I** imports a `.pen` file.
**F11** toggles full screen. In the older [Windows preview](https://github.com/ferkanzai/easel/releases/tag/windows-preview-2),
open [the sample folder](../examples/sample.easel) from a checkout manually.

### From a checkout

Follow [Build Easel from source](build.md) for step-by-step commands or
[give the build to a coding agent](build.md#ask-a-coding-agent-to-build-it).

Install [Bun](https://bun.sh) 1.4 or newer and run `bun install --frozen-lockfile` at the
root. This downloads the Chromium headless shell. If installation scripts were disabled,
run `bunx playwright-core install chromium-headless-shell` after installing dependencies.

- `bun run demo` opens a working copy of the bundled example. The example lives in
  `~/.easel/examples/field-notes.easel` so updates leave your edits alone.
- `bun run serve` runs the viewer at [127.0.0.1:4777](http://127.0.0.1:4777).
- `bun link` optionally puts `easel` on your PATH. All CLI examples below also work with
  `bun src/cli.ts` in place of `easel` from the checkout.
- `bun src/cli.ts app` installs or replaces the app on this machine. On macOS, install
  Xcode Command Line Tools first. On Windows, install the .NET 10 SDK. This app depends
  on the checkout and your Bun installation. For a relocatable app, see [packaging](releasing.md).

To update a checkout, pull the changes and repeat the frozen install. Rebuild the desktop
app if native code changed. To update a standalone app, quit it, stop its background service
if enabled, replace it at the same path and reopen. Check **Settings → Agents** if the
location changed. Remove old registrations before deleting the app or checkout.

## Connect an agent

**Settings → Agents** can configure Claude Code, Codex, Cursor, OpenCode, Gemini CLI,
Claude Desktop, Antigravity, Windsurf, VS Code and Kiro. Enable the client you use, then
restart it. When Easel edits an existing settings file directly, it saves the previous
version next to it with a `.easel-backup` suffix. Claude Code uses its own CLI.

You can also copy the command from Settings into any client that supports MCP over standard
input and output. Use absolute paths if your client starts with a different PATH.
Run the agent in the checkout containing the design. When several documents are available,
specify the desired `.easel` folder in your prompt.

For a source checkout, a client that accepts `mcpServers` JSON can use this entry.

```json
{
  "mcpServers": {
    "easel": {
      "command": "bun",
      "args": ["/absolute/path/to/easel/src/cli.ts", "mcp"]
    }
  }
}
```

For Codex, add this table to `~/.codex/config.toml` if it isn't already present.

```toml
[mcp_servers.easel]
command = "bun"
args = ["/absolute/path/to/easel/src/cli.ts", "mcp"]
```

For the Windows standalone client, use the full path to the executable as the command and
`["mcp"]` as its arguments. The Mac app supplies its own Bun and script paths in Settings.
If you're working across machines, run the agent and MCP process on the computer with the
checkout. All paths refer to that computer.

**Check the connection.** Ask “Use Easel to list my documents and tell me which flows are in
Field notes.” After playing the sample, it should find **Share a sighting** and **From the website**.
**Settings → Usage** shows recent sessions, tool calls, errors and timings.

For a new project, [try the invite flow prompts](prompts.md). They cover choosing a
document, prototyping both paths, changing a selected element and implementing the
approved screens in your app.

## Review a design

Open a repository containing `design/<name>.easel`, open the package itself, or ask your
agent to call `open_viewer`. Several designs can be open in tabs. Screens on a page are
grouped by the first part of their name, for example “Checkout — Payment”.

| To do this | In the viewer |
| --- | --- |
| Find a screen or element | Press `/` and type a name or ID. Use `[` and `]` to change pages. |
| Move around | Scroll to pan, pinch to zoom, double-click a screen to fit it. Use Shift+1 for everything, Shift+2 for the selection, Shift+0 for actual size. Drag a screen's title to move it. |
| Point out a change | Click an element, open the inspector with `I` and ask the agent to read `get_selection`. You can also copy a screen ID or an element reference. |
| Try a path | Click a flow in the sidebar. Press `P` to play from a selected screen. Use the menu to switch starting points. |
| Check an edit | Open **Changes**. Select a version and compare side by side, swipe between versions or highlight changed regions. Review the [example comparison](compare.png). |
| Find more shortcuts | Press `?`. Use Ctrl in place of ⌘ on Windows. |

In Play mode, click a linked element. **H** or clicking an empty area highlights the
available targets. **←** goes back, **→** follows a single forward destination, **R** restarts,
and **Esc** returns to the canvas. A flow can cross pages and change frame sizes.
The [Field notes manifest](../examples/sample.easel/manifest.json) names two starting points
that share the same ending screens.

### What the agent sees

In the app, choose **Play sample → Done**. Click **Share sighting** on the
[kingfisher screen](../examples/sample.easel/screens/app/note-detail-402.html) and open the
inspector with **I**. In Play mode the same click follows the link. On the canvas it selects
the button. Ask your agent to call `get_selection` and read back the element before editing.

![The Easel canvas with Share sighting selected and its HTML in the inspector.](screenshot.png)

The response includes the document path, screen, file and selection time. When a button
is selected, it also includes the element’s name path, selector, text and markup. These
are the identifiers from the [recorded example](tour/).

| Value | Meaning | Use it to |
| --- | --- | --- |
| `ntd402` | Screen ID in the HTML header | Find the kingfisher entry even after a screen rename. |
| `data-id="share-note"` | Button ID in the markup | Locate the exact element even when other buttons have the same text. |
| `data-goto="shr402"` | Destination screen ID | Verify that the button still opens the [location choice](../examples/sample.easel/screens/app/share-402.html). |

Ask for “Preview sharing options” as the new label and keep the link. Have the agent
use the document returned by `get_selection`, especially when the checkout and your
editable sample both contain the same IDs. The [comparison](compare.png) should show one
changed area. Check `list_flows` and play the screen to verify the destination too.

An element without a `data-id` can still have a selector. A whole-screen selection has
no element markup. If an edit removes the selected element, select the replacement on
the canvas before asking for another change.

### Check a phone layout

The sample uses the `iphone-17` frame at 402 × 874 points. Easel draws the status bar,
Dynamic Island and home indicator. The **44-point navigation bar belongs to the HTML**
and sits below the 62-point top inset. The 34-point bottom inset keeps controls clear
of the home indicator. Use `pt-safe-top` and `pb-safe-bottom` or the CSS variables
`--safe-top` and `--safe-bottom` so the layout follows the selected device.

![Easel’s iPhone 17 frame with the Dynamic Island and the sample’s 44-point navigation bar labeled.](tour/iphone.webp)

Ask for a `screenshot` of `ntd402` in light and dark mode. The report flags controls
and text under the system areas and tap targets smaller than 44 × 44 points on iPhone
or 48 × 48 dp on Pixel 9. In the film, a 32-point test button triggers a warning.
The [sample](../examples/sample.easel) uses a 56-point button. These are HTML layout
checks in a device frame. To try the prototype on a physical phone, use the web viewer.

### Review on a phone

The phone web viewer lives at `/m`. It lists documents, screens, changes and flows.
Swipe between screens, pinch or double-tap to zoom, and flip between **Before** and **Now**.
For the sample alone, the [offline demo](index.html?raw=true) needs no connection to your computer.
Choose **Done → Try the new label** to replay the edit locally. The offline file works
without an MCP server and keeps no edits after you close it.

The live server binds to loopback. **Anyone who can reach it can control the viewer and
settings.** Only forward it to devices you trust. Never expose it publicly. For example,
after restricting [Tailscale Serve](https://tailscale.com/docs/reference/tailscale-cli/serve)
to your own devices, run the following command on the computer running Easel.

```sh
tailscale serve --http=4777 http://127.0.0.1:4777
```

Open the URL Tailscale prints on the phone and append `/m` if needed. Keep that command
running while you review. Stop the foreground forward with Ctrl+C. Your computer must
stay awake and the viewer must be running. See [Security](../SECURITY.md).

## Document format

```text
design/field-notes.easel/
  manifest.json
  tokens.css
  assets/
    kingfisher.webp
    pond.svg
  screens/
    app/
      notes-402.html
      note-detail-402.html
      share-402.html
    previews/
      hidden-402.html
      included-402.html
    web/
      home-1440.html
```

The [example package](../examples/sample.easel) is an ordinary folder in Git. Its
[manifest](../examples/sample.easel/manifest.json) gives it a name, theme axes, page order
and named flows. The first value on each theme axis is the default. Unlisted page folders
follow in alphabetical order. An optional `fonts` array requests families from Google Fonts.

Each screen starts with one JSON header in an HTML comment followed by one root element.
Here is a short example linking to the location choice in Field notes.

```html
<!-- easel {"id":"try402","name":"Journal — Share","x":0,"y":0,"width":402,"height":874,"device":"iphone-17"} -->
<main data-name="Share" class="bg-background text-foreground pt-safe-top pb-safe-bottom">
  <button data-id="share-note-demo" data-goto="shr402" data-transition="slide-up">Share sighting</button>
</main>
```

- Give each screen a stable ID. A `null` height lets the frame grow with its content.
- Use `data-goto` with a screen ID or `back`. Transitions include `dissolve` (default),
  `push`, `slide`, `slide-up` and `none`. For a state change, link to another screen.
  Author screens without scripts.
- Set `data-name` on meaningful parts and `data-id` on elements you want to reference.
  Mark a component definition with `data-component-def` and its uses with `data-component`.
- Use Tailwind v4 utilities or inline styles. [Shared tokens](../examples/sample.easel/tokens.css)
  are CSS variables on `:root`. Theme overrides live under selectors such as
  `[data-theme-mode="dark"]`. Pages and screens can opt into additional sets in `tokens/*.css`.
- Set a `device` for phone chrome and safe areas. Available frames include `iphone-17`,
  `iphone-17-pro`, `iphone-17-pro-max`, `iphone-air` and `pixel-9`.
- Use icons such as `<i data-icon="lucide:feather"></i>`. Lucide and Material Symbols
  work on both platforms. SF Symbols require macOS and Xcode Command Line Tools.
  The Mac reads those symbols from the local system.

See [the agent guide](../GUIDE.md) for sizing, tokens, components and handoff to code.

## Import from Pen.dev

Choose **Import** in the app or run the CLI.

```sh
easel import design/app.pen
```

Easel leaves the source in place and writes `design/app.easel`. If that name is taken,
it chooses `app-2.easel`, then `app-3.easel` and so on. Use `--name` for a different name.
Keep any referenced images or shader files alongside the design.

The converter turns frames into flexbox layouts, expands component instances with overrides,
translates variables and themes to tokens, and handles Lucide icons, image fills and WebGL
shader fills. Large canvases can split into pages. Check the result visually. Image crop
transforms, mesh gradients, blend modes and partial ellipses have limited or missing support.

## Command line

| Command | Effect |
| --- | --- |
| `easel demo` | Open the editable sample in Play mode. |
| `easel init --name Checkout` | Create `design/checkout.easel` in the current repository. |
| `easel open [path or screen]` | Show a document, folder or specific screen. |
| `easel list` | List the pages and screens. |
| `easel import file.pen` | Convert a Pen.dev design next to its source. |
| `easel screenshot ntd402 -d examples/sample.easel -o kingfisher.png` | Render a PNG and print layout issues. Add `--theme mode:dark`, `--scale 2`, `--element share-note` or `--selector` with a CSS selector. |
| `easel app` | Build and install the native desktop window from the current checkout. |
| `easel serve` / `easel stop` | Start the local viewer in the foreground or stop its server. |
| `easel service install` / `easel service uninstall` | Enable or disable the optional login service on macOS or Windows. |
| `easel mcp` | Run the agent server over standard input and output. |
| `easel setup` | Register Easel in Claude Code at user scope. |

`open`, `list` and `screenshot` discover documents in the current repository.
Use `-d` with a package or its parent to select another one. The screenshot command
also accepts a path to an HTML screen or an element ID.

## Agent tools

Easel exposes **31 MCP tools** over standard input and output. For the edit in the
[walkthrough](tour/), the client reads `get_selection`, changes the label with
`update_screen` and calls `compare_screen` to check the result.

| Task | Tools |
| --- | --- |
| Read the design brief for agents | `guide` |
| Find, create or import a document | `list_documents`, `init_project`, `import_pen` |
| Manage screens | `list_screens`, `create_screen`, `update_screen`, `duplicate_screen`, `delete_screen` |
| Organize pages | `list_pages`, `create_page`, `update_page`, `delete_page`, `move_screens`, `arrange_page` |
| Link and check paths | `list_flows`, `save_flow`, `delete_flow`, `play_flow` |
| Review and restore edits | `get_selection`, `list_changes`, `compare_screen`, `restore_version` |
| Inspect the design system | `get_tokens`, `list_components`, `get_component`, `search_icons` |
| Render and review | `screenshot`, `open_viewer` |
| Inspect or free space | `cache_status`, `clear_cache` |

`list_flows` and `save_flow` report reachable screens, broken links and endpoints.
`screenshot` checks for overflow, clipped text, low contrast, missing assets and unknown
icons. Phone frames add safe-area, text-size and touch-target checks. Always review the
actual image too.

## How it runs

- Bun serves the viewer and local API on `127.0.0.1:4777`. The app and MCP tools start it
  as needed. An idle server stops after about a minute. **Settings → About** can opt into
  starting at login. macOS uses launchd. Windows adds a per-user Startup shortcut.
- The Mac window uses WebKit. Windows uses WebView2. A separate headless Chromium process
  generates thumbnails and screenshots. Zooming in brings live HTML onto the canvas.
- **Changes** combines Git history with older versions the running server saw on disk.
  The main checkout and its Git worktrees share an entry on Home, with branch changes
  grouped in the viewer. Local snapshots are a convenience. Commit important versions.
- `EASEL_HOME` defaults to `~/.easel`. It holds the registry, sample copy, cache, history,
  usage database and log. `EASEL_PORT` defaults to `4777`. Set both consistently for
  the server and CLI when running an isolated instance.
