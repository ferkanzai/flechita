# Flechita roadmap

Flechita lets a reviewer point at an HTML element, show a coding agent exactly what to
change and test the result. [Watch the walkthrough](https://flechita.dev/#films) or
[try the comparison](https://flechita.dev/demo/#changes).

Our first priority is a [project-local npm package](#project-local-npm-package),
followed by a [signed Windows installer](docs/signing.md) and upgrade testing. Dates depend on testing
and contributor interest.

## Available in the current source

- [x] Select an element on the canvas and let an agent read its screen ID, selector and HTML through [MCP](docs/reference.md#what-the-agent-sees).
- [x] Play named flows, follow alternate paths, go back, restart and highlight clickable elements.
- [x] Review committed and uncommitted designs [across Git worktrees](docs/reference.md#compare-git-worktrees) without switching branches.
- [x] Compare local history and Git revisions with [Side by side, Swipe and Highlight](docs/reference.md#compare-screen-versions). Restore an earlier screen.
- [x] Render web, iPhone and Pixel designs with shared tokens, themes and icons. [Check safe areas and tap targets](docs/reference.md#check-a-phone-layout).
- [x] Import a Pen.dev design and keep the original file.
- [x] Publish a signed, notarized Apple silicon DMG with a SHA-256 checksum. [Download the latest release](https://github.com/ferkanzai/flechita/releases/latest).
- [x] [Build macOS and Windows previews](docs/build.md#build-a-local-desktop-app). Review from a phone using the [web viewer](docs/reference.md#review-on-a-phone).
- [x] Select an element, copy its reference and compare sample worktrees [online](https://flechita.dev/demo/) or in [one offline HTML file](docs/index.html?raw=true).
- [x] [Design flechita.dev in Flechita](docs/site.md#design-in-flechita) and build the site from the same HTML.

## Next

### Project-local npm package

**Working prototype on Apple silicon. No official npm release yet.** Today you can
[use a neighboring checkout](docs/prompts.md#create-the-folder-yourself) or
[build the desktop app](docs/build.md#build-a-local-desktop-app).

The goal is for a teammate to clone your app, run `npm ci` and open its designs in
the browser. The project lockfile would pin the CLI, viewer and MCP server together.
With Bun installed as a project dependency, teammates could skip installing Bun
globally, building a desktop app or cloning Flechita separately.

#### Proposed workflow

| Who | What they do |
| --- | --- |
| Project maintainer | Add Flechita with `npm install -D <package-name>`. Run `npx flechita init` once for a new design. Commit `package.json`, the lockfile and `design/*.flechita`. |
| Contributor | Run `npm ci`, then `npx flechita open` from the app or workspace. Select a button in the browser canvas. |
| Coding agent | Launch `npx flechita mcp` from the same directory. Read the selection with [`get_selection`](docs/reference.md#what-the-agent-sees) and edit the selected element in that checkout. |

#### What worked in the prototype

We tested a local tarball in a standalone app and an npm workspace on macOS.
Both passed a clean `npm ci` without a global Bun install. A local `design` script
opened the canvas and `npm run --silent design -- mcp` exposed all 31 MCP tools.
After we selected **Share sighting**, `get_selection` returned `ntd402 → share-note → shr402`.
The agent’s edit appeared on the canvas. The CLI saved a screenshot, and uninstalling
the package preserved the edited design.

#### Before publishing

- [ ] Confirm the registry name and package the CLI, browser viewer, MCP server and
  local Bun runtime. Keep desktop binaries, the marketing site and films out of the tarball.
- [ ] Verify that `npx` and npm scripts resolve the version pinned in the app or
  workspace. Document how to launch MCP without writing npm banners to its output.
- [ ] Make Chromium an optional download for screenshots. Document what works without
  it and how to set up Bun and Chromium when a team disables install scripts.
  Chromium and FFmpeg added about 212 MiB on the test Mac.
- [ ] Run two projects pinned to different versions alongside the desktop app.
  Opening or stopping one viewer must leave the others running. Keep agent setup
  opt-in and leave login services and user-wide settings alone.
- [ ] Open the same design in two [Git worktrees](docs/reference.md#compare-git-worktrees).
  Compare the branches, then verify that an MCP edit changes only the selected checkout.
- [ ] Repeat the clean install, selection, edit, screenshot and uninstall tests on
  macOS and Windows for both standalone apps and workspaces. Verify that upgrading
  also preserves designs.

To help, [share a small workspace layout](https://github.com/ferkanzai/flechita/issues/new/choose)
or an install policy your team needs to support, especially on Windows.

## After the npm release

| Priority | What done looks like | How to help |
| --- | --- | --- |
| [Windows signing and upgrades](docs/signing.md) | Publish a signed x64 Windows build with a checksum. Test upgrades on Mac and Windows with existing designs and agent settings. | Report clean installs and upgrades, especially after moving or replacing the app. |
| [Choose which MCP tools to enable](#choose-which-mcp-tools-to-enable) | Turn individual tools on or off in **Settings → Agents** while keeping the agent connected. | Tell us which tools you’d keep for a design review. |
| Easier flow review | The canvas shows where each option leads, flags a missing destination and lets a reviewer jump there. | Share a small example where a branch or dead end was hard to follow. |
| Review on small screens | Keyboard, touch and screen-reader users can find the next action, go back and compare an edit without losing their place. | Try the same sample on a phone and laptop. Report the first difference that gets in the way. |

### Choose which MCP tools to enable

For example, a reviewer could keep `get_selection` and `compare_screen` available
while disabling `update_screen` and `delete_screen`.

- [ ] Show each [MCP tool](docs/reference.md#agent-tools) with a short description and a toggle.
- [ ] Keep all tools enabled by default, remember choices across restarts and offer **Restore defaults**.
- [ ] Remove disabled tools from the list agents see. Reject calls to them even if an agent cached an earlier list.

## After that

- [ ] **Linux desktop.** Test the current browser and CLI on supported Linux distributions,
  then ship a packaged desktop client. Include system file dialogs, agent setup and screenshots in CI.
- [ ] **Share a prototype.** Extend the offline sample player to export a user's own flow.
  Include reachable screens and local assets, flag external dependencies and leave private
  paths, history and agent settings out.
- [ ] **Import fidelity.** Add small, licensed examples of Pen.dev crop transforms,
  gradients and blend modes. Document the result of each conversion.

## Deferred

**Intel Mac installer.** [Run the local viewer from source](docs/build.md#set-up-the-checkout)
on an Intel Mac today. We’ll test the [project-local npm package](#project-local-npm-package)
on Intel before recommending it there. We’ll revisit a dedicated DMG if users need native
integration that the browser can’t provide.

## Exploring

- [ ] **Native mobile review on iOS and Android.** Open a prototype, test a path on the
  device and send feedback tied to a screen or element. The existing `/m` viewer is a
  useful place to test what needs a native app.
- [ ] **Review notes in Git.** Let a reviewer attach a decision to a stable ID and let the
  agent resolve it without losing the reason for the change.

## Help choose the order

[Search open issues](https://github.com/ferkanzai/flechita/issues) and react to the ones that
would unblock you. If yours is missing, [propose it](https://github.com/ferkanzai/flechita/issues/new/choose)
with the steps you take today and the result you need. A small public sample helps more
than an entire private project. To take on an item, comment on its issue and start with
the [contributing guide](CONTRIBUTING.md). Roadmap changes are welcome as pull requests.
