# Flechita

*fleh-CHEE-tah* · Spanish for “little arrow” · [Hear it](https://flechita.dev/flechita.mp3)

**Point at a button. Your agent knows which one.**

[Flechita](https://flechita.dev/) is a live canvas for HTML prototypes you keep in Git. Select a button and any coding agent
that supports the Model Context Protocol (MCP) can read its screen ID, element ID and HTML. Try the edit in an iPhone frame. If several agents are working in
[Git worktrees](#review-designs-across-git-worktrees), compare their screens without
switching branches or stashing your work.

[Try the demo](https://flechita.dev/demo/) · [Watch Flechita](https://flechita.dev/#films) · [Download for Mac](https://github.com/ferkanzai/flechita/releases/latest/download/Flechita-macos-arm64.dmg) · [Other platforms](#get-flechita) · [Roadmap](ROADMAP.md) · [Contribute](CONTRIBUTING.md)

[![Flechita connects the Share sighting button to its ID, share-note, on screen ntd402. It opens shr402.](docs/tour/button.webp)](https://flechita.dev/demo/)

[Full walkthrough · 64s](docs/tour/Flechita-walkthrough.mp4?raw=true) · [Worktrees and Changes · 32s](docs/tour/Flechita-worktrees.mp4?raw=true) · [Video notes and captions](docs/tour/)

## Why I built it

I’m [Fernando Carmona](https://github.com/ferkanzai). I wanted something easier than Pen.dev
for the way I work with coding agents. I kept asking, “When I press this button, what happens next?”

I wanted to try the answer, point at the part I’d change and keep the result next to my code.
When I read [Thariq’s post about trying interactive HTML mockups before implementation](https://x.com/trq212/status/2132202069406994826),
I recognized the loop I’d built Flechita for.

Already have a `.pen` file? [Import it](docs/reference.md#import-from-pendev) and keep the original.

## Try one edit

[Open the Flechita demo](https://flechita.dev/demo/) or [download the single HTML file](docs/index.html?raw=true).
It opens on a working canvas with **Share sighting** selected. Everything runs in your browser.

1. Click the screen ID `ntd402` or element ID `share-note` to copy it. **Copy reference** adds
   the file, element and selector you can paste into a prompt. Pick another element to see the markup change.
2. Open **Changes → share-copy**. Compare “Share sighting” with “Preview sharing options”
   in **Side by side**, drag **Swipe**, then try **Highlight** to see exactly what moved.
3. Choose **This copy now** to compare that branch with your uncommitted edit. Switch to
   **privacy-note** to inspect another worktree. **Open on canvas** lets you select the new wording.
4. Choose **Play prototype** or press **P** to start from the selected screen. Try sharing
   the cheetah sighting with and without a map. **Done** or **Esc** returns you to the
   same canvas or comparison.

The demo includes sample worktrees. It has no access to your Git checkout or agent.
To make the change in your own repository, [connect an agent](#try-it-with-your-agent).

<details>
<summary>Watch both paths through the sample prototype in 15 seconds</summary>

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/screenshot.png">
  <img src="docs/flow.gif" alt="The same Share sighting button leads to two previews. One hides the location. The other shows Acacia Ridge and a map.">
</picture>

In Play, **H** shows clickable areas, **←** goes back and **R** restarts the flow.

</details>

[The website itself](website.flechita/) is a Flechita document. [Open it on your own canvas](docs/site.md#design-in-flechita)
and ask your agent to change the selected text. The site build uses that HTML directly.

## Try it with your agent

In the [desktop or browser app](#get-flechita), open **Settings → Agents**, enable
[your MCP client](docs/reference.md#connect-an-agent) and restart it. Choose **Play sample**,
then **Done**. Select **Share sighting** on the cheetah screen.

![The live canvas with three journal screens. The inspector shows the selected button’s ID, selector and HTML.](docs/screenshot.png)

Ask your agent for the edit from the walkthrough.

> Read my Flechita selection. In that document, change just the button text to
> “Preview sharing options”. Keep the link and show me what changed.

[`get_selection`](docs/reference.md#what-the-agent-sees) identifies screen `ntd402` and
the button `share-note`. The button links to screen `shr402`. Here’s the relevant markup
before the edit.

```html
<button data-id="share-note" data-goto="shr402" data-transition="slide-up">Share sighting</button>
```

Open **Changes** to [compare both versions](docs/compare.png). Check that only the label
looks different. Close the comparison and press **P** on the selected screen to test the link again.

### Start a prototype in your own repo

Open your app repository in a connected coding agent and try this prompt.

> Use Flechita to prototype inviting a teammate. Reuse this repo’s design if it has one.
> Make the success and expired-link paths clickable. Check each screen in an iPhone
> frame and play the flow for me. Wait for my review before changing the app code.

[Copy the full prompts](docs/prompts.md) to create a design, edit a selection or turn
an approved flow into app code. You can also [start from the terminal](docs/prompts.md#create-the-folder-yourself).

## Review designs across Git worktrees

One agent changes the share button on `share-copy`. Another rewrites the privacy
question on `privacy-note`. You have your own edit in progress. Open **Changes** to
see all three in one place, even before anyone commits.

[![The Changes sidebar groups two branches under Other worktrees and lists my uncommitted button edit under Changed here.](docs/worktrees.webp)](docs/tour/Flechita-worktrees.mp4?raw=true)

Keep the [`.flechita` folder](examples/sample.flechita) at the same path in your main checkout
and its linked worktrees. Open the main copy, then choose **Changes → Other worktrees →
a branch → a screen**. Compare against the common Git ancestor or pick **This copy now**
to see your own edits beside the agent’s. **Open** gives that branch its own tab.

| In Changes | What to look for |
| --- | --- |
| **Side by side** | Read both labels. Did “Share sighting” become “Preview sharing options”? |
| **Swipe** | Drag the slider to reveal one version over the other. Did the longer label move the button? |
| **Highlight** | Look for orange boxes around visible differences. Did anything else change? |

[Watch all three views in 32 seconds](docs/tour/Flechita-worktrees.mp4?raw=true) ·
[Set up worktree review](docs/reference.md#compare-git-worktrees) ·
[Ask an agent to review its copy](docs/prompts.md#review-a-worktree)

## What else can you check?

- **Phone layouts.** The [iPhone 17 example](docs/reference.md#check-a-phone-layout) places its navigation bar below the Dynamic Island. Flechita checks safe areas, text clipping and tap targets. Pixel 9 frames are available too.
- **Agent access.** Flechita’s [31 MCP tools](docs/reference.md#agent-tools) let your agent read design tokens, reuse components, create screens, render screenshots, play flows and compare revisions.
- **Earlier versions.** [Review a screen’s history](docs/reference.md#compare-screen-versions) from Git and local edits. Restore an earlier version if you want to undo the change.

## Get Flechita

[**Download for Mac**](https://github.com/ferkanzai/flechita/releases/latest/download/Flechita-macos-arm64.dmg) · Apple silicon · macOS 13 or later · [Release notes and checksum](https://github.com/ferkanzai/flechita/releases/latest)

Quit any running copy, open the signed and notarized disk image and drag **Flechita** into
**Applications**. Launch it from there before connecting your agent. The Mac app includes
its own runtime. You can also [try the demo](https://flechita.dev/demo/) without installing anything.

| Platform | How to start |
| --- | --- |
| Intel Mac | [Run the local viewer](#run-from-source) in your browser. The DMG requires Apple silicon. |
| Windows 11, x64 | Install the .NET 10 SDK and WebView2 Runtime, [build locally](docs/build.md#build-a-local-desktop-app) and open `build/windows/Flechita.exe`. Keep the folder together. |
| Browser | Run the source steps below. Linux desktop packages and native mobile apps are [on the roadmap](ROADMAP.md). A [phone web viewer](docs/reference.md#review-on-a-phone) is available today. |

The [development previews](docs/releasing.md) are separate from the public DMG.
Mac preview ZIPs use ad hoc signing and Windows previews are unsigned.

### Run from source

Prefer to hand this to a coding agent? [Copy the build prompt](docs/build.md#ask-a-coding-agent-to-build-it).

Install [Bun](https://bun.sh) 1.4 or newer. The install downloads Chromium for screenshots.

```sh
git clone https://github.com/ferkanzai/flechita.git flechita
cd flechita
bun install --frozen-lockfile
bun run demo
```

This plays a writable copy at `~/.flechita/examples/field-notes.flechita` on a fresh install.
Changes survive reopening. [Existing designs and profiles](docs/reference.md#upgrading-an-existing-installation) still work.
Choose **Done** to explore the canvas. The [build guide](docs/build.md) covers the offline
HTML file, a local desktop build without installation and standalone Mac and Windows clients.

**Using npm?** [A project-local package is our next priority](ROADMAP.md#project-local-npm-package).
The prototype works in a standalone app and an npm workspace on macOS. Until we
publish it, [run Flechita from a neighboring checkout](docs/prompts.md#create-the-folder-yourself).

Read the [file format](docs/reference.md#document-format) or the [guide agents receive](GUIDE.md).
Only open designs you trust. Screens can load external assets, and the local server has no
login. [Security and privacy](SECURITY.md)

## Get involved

[Report a bug or propose a change](https://github.com/ferkanzai/flechita/issues/new/choose).
A short sequence of clicks and what you expected to see is particularly useful.
See the [contributing guide](CONTRIBUTING.md) and [open roadmap](ROADMAP.md) for ways to help.

[MIT license](LICENSE)
