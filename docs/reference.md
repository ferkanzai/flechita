# Using Flechita

[Quick start](../README.md) · [Video tour](tour/) · [Connect an agent](#connect-an-agent) · [Viewer](#review-a-design) · [Files](#document-format) · [Import](#import-from-pendev) · [CLI](#command-line) · [MCP tools](#agent-tools)

## Install and update

### Check your version

Open **Settings → About** to see the desktop app version and the version of the local
server it connected to. In a browser, the server supplies the viewer version.
**Copy version info** copies the versions, client type, server platform, architecture,
Bun version and local code ID. It leaves out paths, document names and the MCP command.
The code ID helps identify when the local files changed. It is separate from the release
number and Git commit. Expand **Technical details** for data paths and the MCP command.

Choose **Check for updates** to look up the latest stable release on GitHub. Flechita
compares versions locally. The check sends no project data or installed version to
GitHub. On Apple silicon, choose **Download for Mac** when an update is available,
then follow the steps below. Checks and installation are manual.

### macOS

[Download the signed and notarized DMG](https://github.com/ferkanzai/flechita/releases/latest/download/Flechita-macos-arm64.dmg) for Apple silicon running macOS 13 or later.
Quit Flechita, open the image and drag **Flechita.app** into **Applications**. Replace the
previous copy if prompted. Launch from Applications before configuring agents.

On Intel Macs, [run the local viewer from source](build.md#set-up-the-checkout).
Keep the checkout in place so the viewer and your agent can find it.
[Development ZIPs](releasing.md#verify-the-downloads) are ad hoc signed and unnotarized.

**File → Open** (⌘O) opens a design or repository. Finder treats a `.flechita` folder as one
document when the app is installed. Use **Show Package Contents** to see its files.

### Windows

Use the x64 preview on Windows 11 with the [WebView2 Runtime](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/distribution).
The standalone executable includes .NET, Bun and headless Chrome. It unpacks its runtime
under `%LOCALAPPDATA%\Flechita\runtime` on first launch. Keep the executable in place. The
preview is unsigned. Verify its checksum when provided or build from source.

**Ctrl+O** opens a document or repository folder. **Ctrl+I** imports a `.pen` file.
**F11** toggles full screen. Choose **Play sample** on the home screen to try Field notes.

### From a checkout

Follow [Build Flechita from source](build.md) for step-by-step commands or
[give the build to a coding agent](build.md#ask-a-coding-agent-to-build-it).

Install [Bun](https://bun.sh) 1.4 or newer and run `bun install --frozen-lockfile` at the
root. This downloads the Chromium headless shell. If installation scripts were disabled,
run `bunx playwright-core install chromium-headless-shell` after installing dependencies.

- `bun run demo` opens a working copy of the bundled example. The example lives in
  `~/.flechita/examples/field-notes.flechita` so updates leave your edits alone.
- `bun run serve` runs the viewer at [127.0.0.1:4777](http://127.0.0.1:4777).
- `bun link` optionally puts `flechita` on your PATH. All CLI examples below also work with
  `bun src/cli.ts` in place of `flechita` from the checkout.
- `bun src/cli.ts app` installs or replaces the app on this machine. On macOS, install
  Xcode Command Line Tools first. On Windows, install the .NET 10 SDK. This app depends
  on the checkout and your Bun installation. For a relocatable app, see [packaging](releasing.md).

To update a checkout, pull the changes and repeat the frozen install. Rebuild the desktop
app if native code changed. To update a standalone app, quit it, stop its background service
if enabled, replace it at the same path and reopen. Check **Settings → Agents** if the
location changed. Remove old registrations before deleting the app or checkout.

### Upgrading an existing installation

Flechita was previously called Easel. Open existing `.easel` folders in place. Flechita
reads their original screen headers and keeps that format when you save. New designs
use `.flechita`. Leave each folder at its original path to keep its local version history.

On a fresh install, the profile lives in `~/.flechita`. If you already have an Easel
profile and no Flechita profile, the app keeps using `~/.easel`, including your writable
sample and settings. Explicit `FLECHITA_HOME` and `FLECHITA_PORT` take priority over the
older `EASEL_HOME` and `EASEL_PORT` variables.

Use the `flechita` command for new setups. Quit the old client before starting the new
one. If the previous standalone app runs at login, switch that off in its settings
first so the two apps don't compete for the same port. For an agent that launches
the previous app, point its existing MCP entry at the new client and restart the agent.

## Connect an agent

**Settings → Agents** can configure Claude Code, Codex, Cursor, OpenCode, Gemini CLI,
Claude Desktop, Antigravity, Windsurf, VS Code and Kiro. Enable the client you use, then
restart it. When Flechita edits an existing settings file directly, it saves the previous
version next to it with a `.flechita-backup` suffix. Claude Code uses its own CLI.

You can also copy the command from Settings into any client that supports MCP over standard
input and output. Use absolute paths if your client starts with a different PATH.
Run the agent in the checkout containing the design. When several documents are available,
specify the desired `.flechita` folder in your prompt.

For a source checkout, a client that accepts `mcpServers` JSON can use this entry.

```json
{
  "mcpServers": {
    "flechita": {
      "command": "bun",
      "args": ["/absolute/path/to/flechita/src/cli.ts", "mcp"]
    }
  }
}
```

For Codex, add this table to `~/.codex/config.toml` if it isn't already present.

```toml
[mcp_servers.flechita]
command = "bun"
args = ["/absolute/path/to/flechita/src/cli.ts", "mcp"]
```

For the Windows standalone client, use the full path to the executable as the command and
`["mcp"]` as its arguments. The Mac app supplies its own Bun and script paths in Settings.
If you're working across machines, run the agent and MCP process on the computer with the
checkout. All paths refer to that computer.

**Check the connection.** Ask “Use Flechita to list my documents and tell me which flows are in
Field notes.” After playing the sample, it should find **Share a sighting** and **From the website**.
**Settings → Usage** shows recent sessions, tool calls, errors and timings.

For a new project, [try the invite flow prompts](prompts.md). They cover choosing a
document, prototyping both paths, changing a selected element and implementing the
approved screens in your app.

## Review a design

Open a repository containing `design/<name>.flechita`, open the package itself, or ask your
agent to call `open_viewer`. Several designs can be open in tabs. Screens on a page are
grouped by the first part of their name, for example “Checkout — Payment”.

| To do this | In the viewer |
| --- | --- |
| Find a screen or element | Press `/` and type a name or ID. Use `[` and `]` to change pages. |
| Move around | Scroll to pan, pinch to zoom, double-click a screen to fit it. Use Shift+1 for everything, Shift+2 for the selection, Shift+0 for actual size. Drag a screen's title to move it. |
| Point out a change | Click an element, open the inspector with `I` and ask the agent to read `get_selection`. You can also copy a screen ID or an element reference. |
| Try a path | Click a flow in the sidebar. Press `P` to play from a selected screen. Use the menu to switch starting points. |
| Check an edit | Open **Changes**. [Compare two versions](#compare-screen-versions) or [review another worktree](#compare-git-worktrees). |
| Find more shortcuts | Press `?`. Use Ctrl in place of ⌘ on Windows. |

In Play mode, click a linked element. **H** or clicking an empty area highlights the
available targets. **←** goes back, **→** follows a single forward destination, **R** restarts,
and **Esc** returns to the canvas. A flow can cross pages and change frame sizes.
The [Field notes manifest](../examples/sample.flechita/manifest.json) names two starting points
that share the same ending screens.

### Compare screen versions

In the desktop app or full browser viewer, open **Changes**, select a modified screen
and choose an earlier version. **Changed here** covers the active checkout. The heading
is **Changed** when there are no other worktree changes. Flechita can compare Git
revisions and up to 30 local versions per screen that the running server saw on disk.
Commit important edits so teammates can see them too.

| View | How to use it |
| --- | --- |
| **Side by side** | Read the earlier screen on the left and the new one on the right. Zoom and pan together to compare wording or line breaks. |
| **Swipe** | Drag the slider left to see the new version, then right to reveal the earlier one. Watch a fixed edge to spot a layout shift. |
| **Highlight** | Orange boxes mark the areas that look different on the new screen. Check for changes outside the part you asked for. |

[Watch one button in all three views](tour/Flechita-worktrees.mp4?raw=true). The
number of changed areas counts visual differences. A changed link can look identical.
Press **Esc**, select the screen and press **P** to follow the link. On the [phone viewer](#review-on-a-phone)
you flip between versions instead. To undo an edit, ask your agent to use
`restore_version` on a specific screen and version. Flechita keeps the version it replaces.

### Compare Git worktrees

Use this when agents work in parallel checkouts of one repository. You need Git on
the computer running Flechita. The [offline sample](index.html?raw=true) plays a fixed
example. For a live review, open a design in your repository.

1. Run `git worktree list`. Check that the main checkout and each linked worktree
   contain the document at the same relative path, such as `design/field-notes.flechita`.
   Branch names without a local worktree and separate clones won't appear.
2. Open the main copy. In **Changes → Other worktrees**, find the branch and choose
   a changed screen. **New**, **Changed** and **Deleted** include committed changes
   and edits on disk, including untracked files that Git doesn't ignore. **Also changed**
   lists other files such as tokens or the manifest.
3. Use **Before, where the worktree started** to review that branch against its common
   ancestor with the main checkout’s current commit. Git calls this the merge base.
   Choose **This copy now** to include your own saved, uncommitted edits on the left.
   This choice needs the same screen file in your copy. When only one version exists,
   Flechita shows it on its own.
4. Choose **Open** by the branch name to try its flow in a separate tab. Your current
   branch and files stay put. You can compare two agents’ alternatives by opening
   `share-copy`, choosing another branch's edit under **Other worktrees** and selecting
   **share-copy now**.

Home groups copies you've opened into one entry. **Other worktrees** lists linked
copies with changes outside the active tab and the main checkout. If a branch is
missing, check its path and whether the document differs from the merge base.
[Give your agent the exact checkout](prompts.md#review-a-worktree) before asking for edits.

### What the agent sees

In the app, choose **Play sample → Done**. Click **Share sighting** on the
[cheetah screen](../examples/sample.flechita/screens/app/note-detail-402.html) and open the
inspector with **I**. In Play mode the same click follows the link. On the canvas it selects
the button. Ask your agent to call `get_selection` and read back the element before editing.

![The Flechita canvas with Share sighting selected and its HTML in the inspector.](screenshot.png)

The response includes the document path, screen, file and selection time. When a button
is selected, it also includes the element’s name path, selector, text and markup. These
are the identifiers from the [recorded example](tour/).

| Value | Meaning | Use it to |
| --- | --- | --- |
| `ntd402` | Screen ID in the HTML header | Find the cheetah entry even after a screen rename. |
| `data-id="share-note"` | Button ID in the markup | Locate the exact element even when other buttons have the same text. |
| `data-goto="shr402"` | Destination screen ID | Verify that the button still opens the [location choice](../examples/sample.flechita/screens/app/share-402.html). |

Ask for “Preview sharing options” as the new label and keep the link. Have the agent
use the document returned by `get_selection`, especially when the checkout and your
editable sample both contain the same IDs. The [comparison](compare.png) should show one
changed area. Check `list_flows` and play the screen to verify the destination too.

An element without a `data-id` can still have a selector. A whole-screen selection has
no element markup. If an edit removes the selected element, select the replacement on
the canvas before asking for another change.

### Check a phone layout

The sample uses the `iphone-17` frame at 402 × 874 points. Flechita draws the status bar,
Dynamic Island and home indicator. The **44-point navigation bar belongs to the HTML**
and sits below the 62-point top inset. The 34-point bottom inset keeps controls clear
of the home indicator. Use `pt-safe-top` and `pb-safe-bottom` or the CSS variables
`--safe-top` and `--safe-bottom` so the layout follows the selected device.

![Flechita’s iPhone 17 frame with the Dynamic Island and the sample’s 44-point navigation bar labeled.](tour/iphone.webp)

Ask for a `screenshot` of `ntd402` in light and dark mode. The report flags controls
and text under the system areas and tap targets smaller than 44 × 44 points on iPhone
or 48 × 48 dp on Pixel 9. In the film, a 32-point test button triggers a warning.
The [sample](../examples/sample.flechita) uses a 56-point button. These are HTML layout
checks in a device frame. To try the prototype on a physical phone, use the web viewer.

### Review on a phone

The phone web viewer lives at `/m`. It lists documents, screens, changes and flows.
Swipe between screens, pinch or double-tap to zoom, and flip between **Before** and **Now**.
For the sample alone, the [offline demo](index.html?raw=true) needs no connection to your computer.
Choose **Changes → share-copy → Play** to try the edited button. **Done** returns to
the comparison. The offline file works without an MCP server and keeps no edits after you close it.

The live server binds to loopback. **Anyone who can reach it can control the viewer and
settings.** Only forward it to devices you trust. Never expose it publicly. For example,
after restricting [Tailscale Serve](https://tailscale.com/docs/reference/tailscale-cli/serve)
to your own devices, run the following command on the computer running Flechita.

```sh
tailscale serve --http=4777 http://127.0.0.1:4777
```

Open the URL Tailscale prints on the phone and append `/m` if needed. Keep that command
running while you review. Stop the foreground forward with Ctrl+C. Your computer must
stay awake and the viewer must be running. See [Security](../SECURITY.md).

## Document format

```text
design/field-notes.flechita/
  manifest.json
  tokens.css
  assets/
    cheetah.webp
    ridge.svg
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

The [example package](../examples/sample.flechita) is an ordinary folder in Git. Its
[manifest](../examples/sample.flechita/manifest.json) gives it a name, theme axes, page order
and named flows. The first value on each theme axis is the default. Unlisted page folders
follow in alphabetical order. An optional `fonts` array requests families from Google Fonts.

Each screen starts with one JSON header in an HTML comment followed by one root element.
Here is a short example linking to the location choice in Field notes.

```html
<!-- flechita {"id":"try402","name":"Journal — Share","x":0,"y":0,"width":402,"height":874,"device":"iphone-17"} -->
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
- Use Tailwind v4 utilities or inline styles. [Shared tokens](../examples/sample.flechita/tokens.css)
  are CSS variables on `:root`. Theme overrides live under selectors such as
  `[data-theme-mode="dark"]`. Pages and screens can opt into additional sets in `tokens/*.css`.
- Set a `device` for phone chrome and safe areas. Available frames include `iphone-17`,
  `iphone-17-pro`, `iphone-17-pro-max`, `iphone-air` and `pixel-9`.
- Use icons such as `<i data-icon="lucide:paw-print"></i>`. Lucide and Material Symbols
  work on both platforms. SF Symbols require macOS and Xcode Command Line Tools.
  The Mac reads those symbols from the local system.

See [the agent guide](../GUIDE.md) for sizing, tokens, components and handoff to code.

## Import from Pen.dev

Choose **Import** in the app or run the CLI.

```sh
flechita import design/app.pen
```

Flechita leaves the source in place and writes `design/app.flechita`. If that name is taken,
it chooses `app-2.flechita`, then `app-3.flechita` and so on. Use `--name` for a different name.
Keep any referenced images or shader files alongside the design.

The converter turns frames into flexbox layouts, expands component instances with overrides,
translates variables and themes to tokens, and handles Lucide icons, image fills and WebGL
shader fills. Large canvases can split into pages. Check the result visually. Image crop
transforms, mesh gradients, blend modes and partial ellipses have limited or missing support.

## Command line

| Command | Effect |
| --- | --- |
| `flechita demo` | Open the editable sample in Play mode. |
| `flechita init --name Checkout` | Create `design/checkout.flechita` in the current repository. |
| `flechita open [path or screen]` | Show a document, folder or specific screen. |
| `flechita list` | List the pages and screens. |
| `flechita import file.pen` | Convert a Pen.dev design next to its source. |
| `flechita screenshot ntd402 -d examples/sample.flechita -o cheetah.png` | Render a PNG and print layout issues. Add `--theme mode:dark`, `--scale 2`, `--element share-note` or `--selector` with a CSS selector. |
| `flechita app` | Build and install the native desktop window from the current checkout. |
| `flechita serve` / `flechita stop` | Start the local viewer in the foreground or stop its server. |
| `flechita service install` / `flechita service uninstall` | Enable or disable the optional login service on macOS or Windows. |
| `flechita mcp` | Run the agent server over standard input and output. |
| `flechita setup` | Register Flechita in Claude Code at user scope. |

`open`, `list` and `screenshot` discover documents in the current repository.
Use `-d` with a package or its parent to select another one. The screenshot command
also accepts a path to an HTML screen or an element ID.

## Agent tools

Flechita exposes **31 MCP tools** over standard input and output. For the edit in the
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

For [worktrees](#compare-git-worktrees), pass the absolute path to the intended
`document`. A missing package or unknown name produces an error. Each `list_changes`
call covers one document. Use `all: true` to include screens with only Git history
and pass an explicit `version` from the result to `compare_screen`.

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
- `FLECHITA_HOME` defaults to `~/.flechita`. It holds the registry, sample copy, cache, history,
  usage database and log. `FLECHITA_PORT` defaults to `4777`. Set both consistently for
  the server and CLI when running an isolated instance.
