# Easel

**Click through a feature before your coding agent builds it.**

Ask Claude Code, Codex or Cursor for a working mockup. Easel shows the screens on a live canvas.
Try both paths, point at the button that feels wrong, then see exactly what your agent changed.

The designs are HTML files in your repo. You can read the diff, switch branches and review a
prototype before anyone touches the app.

[Try the offline demo](docs/index.html) · [Get Easel](#get-easel) · [Roadmap](ROADMAP.md) · [Contribute](CONTRIBUTING.md)

![Easel showing three screens from a birding journal. The Share sighting button is selected and its HTML and ID appear in the inspector.](docs/screenshot.png)

## Why I built it

I’m [Fernando Carmona](https://github.com/ferkanzai). I wanted something easier than Pen.dev
for the way I work with coding agents. I kept asking, “When I press this button, what happens next?”

I wanted to try the answer, point at the part I’d change and keep the result next to my code.
When I read [Thariq’s post about trying interactive HTML mockups before implementation](https://x.com/trq212/status/2132202069406994826),
I recognized the loop I’d built Easel for.

Already have a `.pen` file? [Import it](docs/reference.md#import-from-pendev) and keep the original.

## Try both paths

In **Field notes**, you’ve spotted a kingfisher. Should a shared link reveal where it nests?

1. Open **Common kingfisher** and click **Share sighting**.
2. Choose **Hide location**. Check the preview for a place name or map.
3. Click **Change choice** and **Include location**. Now readers can see North Pond.

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/screenshot.png">
  <img src="docs/flow.gif" alt="The Field notes prototype follows the same Share sighting button to two previews. One hides the location. The other shows North Pond and a map.">
</picture>

Open the [demo file](docs/index.html) on GitHub, choose **Download raw file** and open the
saved HTML in a browser. It works offline, with no account, agent or server.
Press **H** to see clickable areas, **←** to go back and **R** to restart. Try **From the website**
in the flow menu for a different starting point.

## Get Easel

The desktop clients are in preview. Check [Releases](https://github.com/ferkanzai/easel/releases)
for available downloads. To try the latest code before a package is published, [run from source](#run-from-source).

| Platform | How to start |
| --- | --- |
| macOS 13+ | Choose `Easel-macos-arm64.zip` for Apple silicon or `Easel-macos-x64.zip` for Intel. Unzip and move **Easel.app** to Applications. Source builds require Xcode Command Line Tools. |
| Windows 11, x64 | Open `Easel-windows-x64.exe` from a stable folder. Requires WebView2. The [earlier Windows preview](https://github.com/ferkanzai/easel/releases/tag/windows-preview-2) predates **Play sample**. |
| Browser | Run the source steps below. Linux desktop packages and native mobile apps are [on the roadmap](ROADMAP.md). A [phone web viewer](docs/reference.md#review-on-a-phone) is available today. |

Preview builds use an ad hoc signature on macOS and are unsigned on Windows. The Mac builds
aren’t notarized. [Build and verification notes](docs/releasing.md) cover requirements and checksums.

### Run from source

Install [Bun](https://bun.sh) 1.4 or newer. The install downloads Chromium for screenshots.

```sh
git clone https://github.com/ferkanzai/easel.git
cd easel
bun install --frozen-lockfile
bun run demo
```

This plays a writable copy at `~/.easel/examples/field-notes.easel`. Changes survive reopening.
Choose **Done** to explore the canvas. For the desktop window, run `bun src/cli.ts app` from
the checkout. It installs or replaces the local app and uses this checkout. Windows builds
need the .NET 10 SDK. [More install options and CLI commands](docs/reference.md)

## Try it with your agent

Open **Settings → Agents**, enable your client and restart it. Easel uses the Model Context
Protocol (MCP) to share the screens, screenshots and your selection with the agent.
[Manual setup and tool reference](docs/reference.md#connect-an-agent)

In your project, try this prompt.

> Ask me how inviting a teammate should work. Then use Easel to prototype the invite flow
> with our design tokens. Make the success and expired-link paths clickable. Check each
> screen for layout issues and play the flow for me. Wait for my review before implementing it.

On the canvas, select a button and give the agent a precise edit.

> Read my Easel selection. Change just that button to “Send invitation”. Keep its link
> and show me the before and after.

Open **Changes** to [compare both versions](docs/compare.png), highlight the changed area or
restore the previous screen. Easel can compare local edits, Git commits and worktree copies.

## What lives in Git

A [`.easel` document](examples/sample.easel) is a folder with a manifest, shared CSS tokens
and one HTML file per screen. A flow names its first screen. The links live in the markup.

```html
<button data-id="share-note" data-goto="shr402" data-transition="slide-up">Share sighting</button>
```

Read the [file format](docs/reference.md#document-format) or the [guide agents receive](GUIDE.md).
Only open designs you trust. Screens can load external assets, and the local server has no
login. [Security and privacy](SECURITY.md)

## Get involved

[Report a bug or propose a change](https://github.com/ferkanzai/easel/issues/new/choose).
A short sequence of clicks and what you expected to see is particularly useful.
See the [contributing guide](CONTRIBUTING.md) and [open roadmap](ROADMAP.md) for ways to help.

[MIT license](LICENSE)
