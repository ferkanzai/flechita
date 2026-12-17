# Build Flechita from source

On Apple silicon, [download the signed Mac app](https://github.com/ferkanzai/flechita/releases/latest/download/Flechita-macos-arm64.dmg) to skip the build.
On Intel Macs and Windows, [set up the checkout](#set-up-the-checkout) and run the local viewer in your browser.

| I want to… | Start here | What I get |
| --- | --- | --- |
| Try a prototype | [Run the sample](#run-the-sample) | A writable copy of Field notes |
| Send someone the sample | [Build the offline demo](#build-the-offline-demo) | One HTML file that plays without Flechita |
| Work on the Mac or Windows client | [Build a local desktop app](#build-a-local-desktop-app) | A native window that runs this checkout |
| Run on a machine without Bun | [Package a standalone client](#package-a-standalone-client) | A Mac ZIP or Windows executable and checksum |

Already have Flechita? [Start a design in your own repository](prompts.md).

## Ask a coding agent to build it

Open this repository in your coding agent and paste the following. The build itself
doesn't require an MCP connection, a model key or a desktop installation.

```text
Build Flechita from this checkout. Read AGENTS.md and docs/build.md first.
Check the prerequisites, then run the frozen install, type check, tests
and demo check. If a prerequisite is missing, tell me which one.
Report any failures and the absolute path to the offline HTML file.
Leave my installed apps, agent settings and login services alone.
```

For a desktop build, add this request.

```text
Also build the local desktop app for this OS with --no-install.
Tell me how to launch it and which files need to stay in place.
```

## Set up the checkout

Install Git and [Bun](https://bun.sh/) 1.4 or newer. CI uses Bun 1.4.4. Start in
a directory where you keep projects. If you already have this checkout, skip the
first two commands and run the install from its root.

```sh
git clone https://github.com/ferkanzai/flechita.git flechita
cd flechita
bun install --frozen-lockfile
```

The install downloads Chromium for screenshots. If install scripts were disabled,
run `bunx playwright-core install chromium-headless-shell` after the frozen install.
Use Bun to build this repository. The [project-local npm package](../ROADMAP.md#project-local-npm-package)
is still a prototype. To work in another app today, [run the CLI from this checkout](prompts.md#create-the-folder-yourself)
without installing it globally.

To open your own design in the local viewer, run this from the checkout with your document path.

```sh
bun src/cli.ts open "/path/to/project/design/app.flechita"
```

To use the browser even with a desktop client installed, run `bun run serve` and open
the loopback URL printed in your terminal. Keep the terminal open while you work.

## Run the sample

```sh
bun run demo
```

Open **Cheetah → Share sighting**, try both location choices, then choose
**Done** to see the canvas. The sample lives in `~/.flechita/examples/field-notes.flechita`.
It keeps your edits. If you see an older example or already have Flechita running,
[start an isolated viewer](../CONTRIBUTING.md#get-running) and choose **Play sample** there.

## Build the offline demo

```sh
bun run build:demo
```

Open `build/release/Flechita-demo.html` in a browser. Choose **Changes → share-copy**,
then **Play prototype** to test the edited button. **Done** returns to the comparison.
The file bundles the sample, its images, the canvas and example edits.

## Build a local desktop app

| Platform | Additional tools | Output |
| --- | --- | --- |
| macOS 13+, Apple silicon or Intel | Xcode Command Line Tools | `build/Flechita.app` |
| Windows 11 x64 | [.NET 10 SDK](https://dotnet.microsoft.com/download/dotnet/10.0) and [WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/) | `build/windows/Flechita.exe` |

Run the same command on either platform.

```sh
bun scripts/build-app.ts --no-install
```

Double-click the app in its output folder. Keep Bun and the checkout in place.
On Windows keep the whole `build/windows` folder together, including `installation.json`.
Rebuild if you move the checkout. The command above leaves any installed app alone.
The separate `bun src/cli.ts app` command installs or replaces the app on your machine.

## Check the build

```sh
bun run typecheck
bun test
bun run check:demo
```

The demo check rebuilds the HTML, starts a temporary viewer on a free loopback port,
plays both flows and makes a real edit through MCP. It checks that the button still
opens the same screen and tests both labels offline. A successful run ends with
“Verified both flows” and a list of the checks.

## Package a standalone client

Use Python 3.10+ and the native tools above. Run the pair for your OS from the
checkout root. The second command tests the package outside the checkout.

**macOS**

```sh
python3 scripts/desktop-release.py macos
python3 scripts/check-desktop.py
```

**Windows PowerShell**

```powershell
python scripts/desktop-release.py windows
python scripts/check-desktop.py
```

Look in `build/release/` for the ZIP or executable and its `.sha256` file.
These are preview builds. See [signing, checksums and distribution](releasing.md)
before sharing them.

[Back to Flechita](../README.md) · [Contributing](../CONTRIBUTING.md) · [CLI reference](reference.md#command-line)
