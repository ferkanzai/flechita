# Easel

**Show your coding agent exactly what you mean.**

Easel is a live canvas for HTML prototypes you keep in Git. Select a button and Claude Code,
Codex or Cursor can read its screen ID, element ID and HTML through the Model Context
Protocol (MCP). Ask for a change, try it in an iPhone frame and review the diff.

[Watch the 64-second tour (MP4)](docs/tour/Easel-walkthrough.mp4?raw=true) · [Try the offline demo](docs/index.html?raw=true) · [Get Easel](#get-easel) · [Roadmap](ROADMAP.md) · [Contribute](CONTRIBUTING.md)

[![The selected Share sighting button and the HTML returned by get_selection. Screen ntd402 contains button share-note, which links to shr402.](docs/tour/selection.webp)](docs/tour/Easel-walkthrough.mp4?raw=true)

[27-second vertical cut (MP4)](docs/tour/Easel-portrait.mp4?raw=true) · [Chapters, captions and transcript](docs/tour/)

## Why I built it

I’m [Fernando Carmona](https://github.com/ferkanzai). I wanted something easier than Pen.dev
for the way I work with coding agents. I kept asking, “When I press this button, what happens next?”

I wanted to try the answer, point at the part I’d change and keep the result next to my code.
When I read [Thariq’s post about trying interactive HTML mockups before implementation](https://x.com/trq212/status/2132202069406994826),
I recognized the loop I’d built Easel for.

Already have a `.pen` file? [Import it](docs/reference.md#import-from-pendev) and keep the original.

## Try one edit

In **Field notes**, you’ve spotted a kingfisher. Does **Share sighting** immediately tell
people where it nests? The next screen lets you choose.

1. [Download the demo](docs/index.html?raw=true) and open the HTML file in a browser. If GitHub shows the source, choose **Download raw file**. It works offline without an account or agent.
2. Open **Common kingfisher → Share sighting**. Choose **Hide location**, then **Change choice → Include location**. Only the second preview shows North Pond.
3. Choose **Done** and **Try the new label**. Does **Preview sharing options** make the next step clearer? Both choices still work.

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/screenshot.png">
  <img src="docs/flow.gif" alt="The same Share sighting button leads to two previews. One hides the location. The other shows North Pond and a map.">
</picture>

In the demo, **H** shows clickable areas, **←** goes back and **R** restarts. The second
label is a local preview. To make the edit with your own agent, [open the canvas](#try-it-with-your-agent).

## Try it with your agent

In the [desktop or browser app](#get-easel), open **Settings → Agents**, enable
[your MCP client](docs/reference.md#connect-an-agent) and restart it. Choose **Play sample**,
then **Done**. Select **Share sighting** on the kingfisher screen.

![The live canvas with three journal screens. The inspector shows the selected button’s ID, selector and HTML.](docs/screenshot.png)

Ask your agent for the edit from the tour.

> Read my Easel selection. In that document, change just the button text to
> “Preview sharing options”. Keep the link and show me what changed.

[`get_selection`](docs/reference.md#what-the-agent-sees) identifies screen `ntd402` and
the button `share-note`. The button links to screen `shr402`. Here’s the relevant markup
before the edit.

```html
<button data-id="share-note" data-goto="shr402" data-transition="slide-up">Share sighting</button>
```

Open **Changes** to [compare both versions](docs/compare.png). Check that only the label
changed. Close the comparison and press **P** on the selected screen to test the link again.

### Start a prototype in your own repo

Open your app repository in a connected coding agent and try this prompt.

> Use Easel to prototype inviting a teammate. Reuse this repo’s design if it has one.
> Make the success and expired-link paths clickable. Check each screen in an iPhone
> frame and play the flow for me. Wait for my review before changing the app code.

[Copy the full prompts](docs/prompts.md) to create a design, edit a selection or turn
an approved flow into app code. You can also [start from the terminal](docs/prompts.md#create-the-folder-yourself).

## What else can you check?

- **Phone layouts.** The [iPhone 17 example](docs/reference.md#check-a-phone-layout) places its navigation bar below the Dynamic Island. Easel checks safe areas, text clipping and tap targets. Pixel 9 frames are available too.
- **Agent access.** Easel’s [31 MCP tools](docs/reference.md#agent-tools) let your agent read design tokens, reuse components, create screens, render screenshots, play flows and compare revisions.
- **Changes across branches.** A [`.easel` document](examples/sample.easel) is a folder of HTML screens, CSS tokens, assets and a manifest. Commit it beside the feature. Compare local history, Git commits or worktree copies and restore an earlier screen.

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

Prefer to hand this to a coding agent? [Copy the build prompt](docs/build.md#ask-a-coding-agent-to-build-it).

Install [Bun](https://bun.sh) 1.4 or newer. The install downloads Chromium for screenshots.

```sh
git clone https://github.com/ferkanzai/easel.git
cd easel
bun install --frozen-lockfile
bun run demo
```

This plays a writable copy at `~/.easel/examples/field-notes.easel`. Changes survive reopening.
Choose **Done** to explore the canvas. The [build guide](docs/build.md) covers the offline
HTML file, a local desktop build without installation and standalone Mac and Windows clients.

**Using npm?** [Project-local installation is planned](ROADMAP.md#project-local-npm-package).
The [`easel` package on npm](https://registry.npmjs.org/easel) belongs to a different project.
For now, use a desktop preview or a Bun checkout.

Read the [file format](docs/reference.md#document-format) or the [guide agents receive](GUIDE.md).
Only open designs you trust. Screens can load external assets, and the local server has no
login. [Security and privacy](SECURITY.md)

## Get involved

[Report a bug or propose a change](https://github.com/ferkanzai/easel/issues/new/choose).
A short sequence of clicks and what you expected to see is particularly useful.
See the [contributing guide](CONTRIBUTING.md) and [open roadmap](ROADMAP.md) for ways to help.

[MIT license](LICENSE)
