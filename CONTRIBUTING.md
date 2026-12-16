# Contributing to Flechita

Try the [interactive canvas](https://flechita.dev/demo/) and tell us where the next step felt
unclear. Choose **Changes → share-copy** to compare the wording. The [walkthrough](https://flechita.dev/#films)
shows how to make that edit with an agent. Both work without a development environment.

## Pick a change

- **Found a bug?** [Open an issue](https://github.com/ferkanzai/flechita/issues/new/choose).
  Include your OS, the version or commit, the clicks or MCP calls, and what you expected.
  A small example made from Field notes is especially helpful.
- **Have a feature in mind?** Check the [roadmap](ROADMAP.md) and existing issues. For a new
  file format, public tool, client or dependency, describe the workflow and tradeoffs in
  an issue first. Small fixes and documentation improvements can go straight to a PR.
- **Found a security problem?** Follow [private reporting](SECURITY.md#report-a-problem)
  before posting details or opening a PR.

Use fictional data and assets you can share. Crop private paths, real client work, credentials
and agent configuration out of screenshots and logs.

## Get running

The [build guide](docs/build.md) includes a [prompt for a coding agent](docs/build.md#ask-a-coding-agent-to-build-it),
manual commands and the output path for each build. [AGENTS.md](AGENTS.md) is the
starting point for agents working on this repository.

Fork the repo, clone your fork and create a topic branch. Install [Bun](https://bun.sh)
1.4 or newer. CI uses Bun 1.4.4. The install step downloads the headless Chromium shell.

```sh
bun install --frozen-lockfile
bun run demo
```

Open **Cheetah → Share sighting → Hide location**. Choose **Change choice** and
try **Include location**. Exit with **Done**, select the share button and inspect its
`share-note` ID on screen `ntd402`. After changing the label, confirm the link still opens
`shr402`. The app copies the sample to your Flechita home, so it is safe to experiment there.
Edit [the source example](examples/sample.flechita) only when changing what ships.

For live viewer work, use `bun run dev`. If you already use Flechita, isolate the server,
history and sample copy. In a POSIX shell you can run the following from the repo root.

```sh
export FLECHITA_HOME="$PWD/build/dev-home"
export FLECHITA_PORT=14777
bun run dev
```

In PowerShell use these equivalents.

```powershell
$env:FLECHITA_HOME = "$PWD\build\dev-home"
$env:FLECHITA_PORT = "14777"
bun run dev
```

Visit [the isolated viewer](http://127.0.0.1:14777). Use the same environment variables
in any CLI shell you point at it. Agent and login-service settings still affect your user
account. Leave those switches alone during normal development.

## Where to work

| Area | Start here |
| --- | --- |
| Reading and writing designs | [Project model](src/project.ts), [sample](src/sample.ts), [Pen.dev importer](src/pen/convert.ts) |
| Agent behavior | [MCP tools](src/mcp.ts), [guide](GUIDE.md), [CLI](src/cli.ts) |
| First run and walkthrough | [Sample](examples/sample.flechita), [offline player](scripts/demo/player.ts), [tour](docs/tour/), [demo check](scripts/check-demo.ts) |
| [flechita.dev](https://flechita.dev/) | [Home and demo screens](website.flechita/), [build and test guide](docs/site.md), [asset list](scripts/build-site.ts) |
| Canvas and click paths | [Viewer](src/viewer/main.ts), [canvas](src/viewer/canvas.ts), [player](src/viewer/play.ts), [screen runtime](src/runtime/screen.js) |
| Rendering and checks | [Renderer](src/render.ts), [browser](src/browser.ts), [device frames](src/devices.ts) |
| Local API and versions | [Server](src/server.ts), [history](src/history.ts), [worktrees](src/worktrees.ts) |
| Desktop shells | [Swift](macos/Flechita.swift), [Windows Forms](windows/Program.cs), [package builds](docs/releasing.md) |

## What makes a good change

Keep a PR focused on one user-visible outcome. Follow the surrounding TypeScript and Bun
patterns. Keep existing documents readable, preserve IDs and links across edits, and
explain any changes to the on-disk format. Keep the [agent guide](GUIDE.md) and
[reference](docs/reference.md) in sync with tool behavior.

Use semantic controls with accessible names and visible focus. Exercise keyboard and pointer
input, reduced motion and a narrow viewport when changing interactions. Keep the viewer
useful without an agent connected. A new network dependency, persistent process or change
to user configuration should be explicit and easy to undo.

## Check your work

```sh
bun run typecheck
bun test
bun run check:demo
```

`bun run check:demo` starts an isolated loopback viewer, follows both sample flows, makes a
real MCP edit and compares two linked Git worktrees. It also tests ID copying,
all three comparison views and both labels offline. No model credentials or desktop
installation are needed.

For changes to the site, sample or films, run `bun run check:site`. It builds a temporary
copy and exercises the links and controls locally. See [the site guide](docs/site.md)
to update the example or build a copy you can open offline.

For a rendering or agent change, inspect a real screenshot and call the affected tools.
Run the following examples from the root with an isolated home and port.

```sh
bun src/cli.ts screenshot ntd402 -d examples/sample.flechita -o build/cheetah.png
bun scripts/mcp-test.ts examples/sample.flechita '[["list_flows",{}]]'
```

For a native change, [build a local desktop app](docs/build.md#build-a-local-desktop-app)
without replacing the installed client. See [desktop testing](docs/releasing.md) for standalone packages.
Run the checks relevant to your platform and say what you couldn't test. For a docs-only
change, check the instructions and links you edited.

## Send the PR

Explain the problem and how a reviewer can reproduce the improvement. Add a regression
test for a bug where practical. Include a small screenshot or recording for a visible
change. Check generated files and leave out local caches, dependencies and binaries.
If you change the sample or Play mode, follow the [demo refresh steps](docs/releasing.md#refresh-the-demo).
If you add or rename a tool, update the [MCP table](docs/reference.md#agent-tools) and
recheck the [recorded example](docs/tour/).

You are responsible for code you submit, including agent-assisted changes. Review it and
be ready to explain it. By contributing, you agree to license your contribution under the
project's [MIT license](LICENSE). Please follow our [code of conduct](CODE_OF_CONDUCT.md).
