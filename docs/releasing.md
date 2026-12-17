# Building and checking previews

For a first build, see [the build guide](build.md). It includes a [copyable agent prompt](build.md#ask-a-coding-agent-to-build-it)
and a [local desktop build](build.md#build-a-local-desktop-app) that leaves installed apps alone.

A standalone build contains the viewer, MCP server, Bun, production dependencies, headless
Chrome for rendering and a writable-on-first-use sample. The Mac app uses the system WebKit.
The Windows executable includes .NET and uses the installed WebView2 Runtime.

The [Desktop workflow](../.github/workflows/desktop.yml) builds and tests each platform.
A manual run also keeps the files under **Artifacts** for five days. To try the exact
package tested on a different OS before merging, include `[preview windows]` or
`[preview macos]` in the last commit message of a push. That platform’s artifacts
will be available for one day. Pull request jobs skip uploads. The workflow has
read-only repository permissions and never publishes a release.

These are development previews. See [the signing plan](signing.md) for what separates
them from trusted installers, and [the site guide](site.md) for the public demo.

## Build from a clean checkout

Use Bun 1.4.4, Python 3.10 or newer and Git. Run these commands at the repository root.

```sh
bun install --frozen-lockfile
bun run typecheck
bun test
bun run check:demo
```

The last command builds and tests `build/release/Flechita-demo.html`. Use `bun run build:demo`
if you only need the portable HTML. It contains the six checked-in screens, their assets
and Flechita’s canvas, comparisons and Play mode. **Changes → share-copy → Play prototype**
previews the change locally. **Done** restores the comparison.
The live viewer check makes the same edit through MCP in a temporary copy.

### macOS on Apple silicon and Intel

On a Mac with Xcode Command Line Tools installed, run the following.

```sh
python3 scripts/desktop-release.py macos
python3 scripts/check-desktop.py
```

The default target matches the Mac doing the build. The output is
`build/release/Flechita-macos-arm64.zip` on Apple silicon or `build/release/Flechita-macos-x64.zip`
on Intel. Both target macOS 13 or later. Pass `--arch x64` or `--arch arm64` to both commands
to choose an architecture explicitly. Test on a matching runner before release.

The build applies a local ad hoc signature and checks it with `codesign`. It has no Developer ID
signature or notarization. Before labeling a distribution as signed, apply a distribution
signature to its nested executables and app, complete [Apple's notarization process](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution),
recreate the archive, refresh its checksum and retest a downloaded copy.

### Windows x64

Use Windows 11 with the .NET 10 SDK and the
[WebView2 Runtime](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/distribution).

```powershell
python scripts/desktop-release.py windows
python scripts/check-desktop.py
```

The build produces `build/release/Flechita-windows-x64.exe`. The output is unsigned.
A cross-build still needs a Windows machine for the WebView2 test. If a release is
code-signed, regenerate the checksum after signing and test that exact file.

### What the checks cover

The packager makes a production-only install in a staging folder. It checks SHA-256 digests
for the bundled Bun and Chrome archives. When updating Bun or Playwright, verify both
platform downloads and update the pins in [the packager](../scripts/desktop-release.py)
alongside the lockfile. Preserve third-party license files.

[The smoke test](../scripts/check-desktop.py) verifies the hash, puts the client in a
temporary location with spaces and an apostrophe in its name, starts the native viewer
with a fresh Flechita home, opens the sample and uses the advertised MCP command to list
flows and render a screenshot. macOS also checks the signature after running the app.
The Windows CI job separately verifies the checkout-backed app and login shortcuts.

## Verify the downloads

The build places a `.sha256` file next to each artifact. Compare hashes against the ones
published for the release you trust. A checksum verifies file contents. A publisher
signature is a separate check.

On macOS, run these commands next to the files. Substitute `x64` for `arm64` on Intel.

```sh
shasum -a 256 -c Flechita-macos-arm64.zip.sha256
shasum -a 256 -c Flechita-demo.html.sha256
```

On Windows, use PowerShell in the download directory.

```powershell
$expected = (Get-Content .\Flechita-windows-x64.exe.sha256 -Raw).Split(' ')[0]
$actual = (Get-FileHash .\Flechita-windows-x64.exe -Algorithm SHA256).Hash
if ($actual -ne $expected) { throw 'Flechita checksum mismatch' }
```

## Refresh the icon

Edit [the SVG](../src/viewer/flechita.svg), then run `bun scripts/build-icons.ts`.
This regenerates the multi-size Windows icon. The Mac build, browser viewer and
homepage use the SVG directly. Refresh the demo below, rebuild the site and
check the icon at 16 pixels and in the native window.

## Refresh the demo

The offline demo combines the [demo screen](site.md#design-in-flechita), the checked-in
sample and the viewer’s canvas and comparison code. If the sample or example edits
changed, run `bun scripts/capture-site.ts` first. The check uses a temporary home.
It checks the IDs and destination of the share button, measures the iPhone layout,
then exercises ID copying, comparisons, both labels and both endings offline. It also creates a disposable Git
repository with two linked worktrees and checks both baselines, all three comparison
views and opening a branch in its own tab.

```sh
bun run check:demo --capture
bun scripts/demo/record.ts
```

The optional recording command needs FFmpeg with H.264 and GIF support. It drives the
offline player and records real clicks. Inspect both paths, the screenshot and the
comparison. If the demo changed, copy these reviewed files into the repo.

| Generated file | Repository copy |
| --- | --- |
| `build/release/Flechita-demo.html` | [docs/index.html](index.html) |
| `build/demo/canvas.png` | [docs/screenshot.png](screenshot.png) |
| `build/demo/compare.png` | [docs/compare.png](compare.png) |
| `build/demo/worktrees.png` | [docs/worktrees.webp](worktrees.webp) after WebP conversion |
| `build/demo/Flechita-flow.gif` | [docs/flow.gif](flow.gif) |

The recording command also creates a silent `build/demo/Flechita-flow.mp4`. Keep that
capture separate from the narrated films. Review visible paths, account names and
metadata before uploading media. The [example artwork](../examples/sample.flechita/README.md#artwork)
is local, as are the typefaces used in the example.

### Check the films

The [video folder](tour/) contains three compact H.264/AAC cuts, matching WebVTT captions
and stills. The [homepage](site.md) pairs the worktree review with an intro sized for the screen. `bun run build:demo` generates the
portable canvas. The films are edited recordings. Keep project
files, high-resolution masters, audio stems and draft launch notes outside Git.

1. Run `bun run build:site` and open `build/site/index.html`. Check **Watch Flechita**,
   **Watch the review**, playback with sound off and **Try Flechita**. Confirm that the
   27-second overview replaces the 64-second walkthrough on a phone in portrait.
   Check the poster, captions and duration. On a phone, open each MP4 from the
   poster or links, then return to the page. Rotate and check the links again.
   On desktop, confirm both films play in the page.
2. Select the button in the live app. Compare the output of `get_selection` with the
   response under **What MCP returns**. Omit local paths and timestamps from new recordings.
3. If the example, tool list or device frame changes, check the instructions, captions
   and footage together. Update the [tour notes](tour/README.md) and the [README](../README.md)
   when refreshing a film. Keep each MP4 and its matching VTT together.
4. Run `bun test test/docs.test.ts` to check local links, the tool inventory and the sample
   button markup. Confirm all three videos decode and the narration matches the captions.
5. Replay **Worktrees and Changes** against the screenshots from the capture command.
   Check **Side by side**, **Swipe**, **Highlight** and the **This copy now** baseline.

## Release checklist

- [ ] Verify the chosen commit from a fresh clone. Check CI on both systems, dependency
  notices, license, privacy of Git history and sample assets.
- [ ] Test a fresh install and an upgrade. Check **Play sample**, both location choices,
  **Done**, the selected button’s ID and HTML over MCP, **Changes**, reopening a document and quitting.
- [ ] Check the [films](#check-the-films) and the single-file demo. Verify the
  revised button still opens the location choice and **Reset** on the canvas restores the original.
- [ ] Verify filenames, final hashes, supported architectures, signing status, known
  limitations and migration notes. Keep the version in the app and MCP server consistent.
- [ ] Attach the three packages, the demo HTML and their four checksum files to a preview
  release. Open each download from the draft and repeat verification before publication.
- [ ] Update the [README](../README.md) with the actual release links. Remove stale
  preview notes once a newer package exists.
- [ ] Confirm the issue forms and private security channel work for outside contributors.
- [ ] Verify [flechita.dev](https://flechita.dev/), the [demo](https://flechita.dev/demo/)
  and the [videos](https://flechita.dev/#films) without an account. Check that the header
  and **Get Flechita** both link to the repository. Verify that the header, download
  section and footer all serve the tested DMG without a GitHub login. Download both
  assets from the latest release and run `shasum -a 256 -c Flechita-macos-arm64.dmg.sha256`.

## Mac in-app updates

The Apple silicon distribution build uses [Sparkle](https://sparkle-project.org/).
Checkout builds, CI previews and the browser keep the GitHub release links.
Users of 0.1.2 and earlier must install a build with Sparkle once before they can
update in the app. In a distribution build, open **Settings → About**. Automatic checks are on by default. Installation
is opt-in. Turning off checks also turns off automatic installation. You can
always use **Check for updates** manually.

1. On the release Mac, use Sparkle 2.11.0’s `generate_keys --account dev.flechita.app`
   **once** for the first release. Back up this key securely outside the checkout.
   Keep the same Keychain account for every release. Compare the public key with
   the previous release’s `SUPublicEDKey` before signing.
2. Run `python3 scripts/desktop-release.py macos --arch arm64 --sparkle`.
   The build verifies the pinned SDK archive and embeds the public key from `scripts/sparkle.ts`.
   Keep the framework’s relative symlinks intact. Sign both XPC services, Autoupdate,
   Updater.app and Sparkle.framework from the inside out before signing Flechita.
   Preserve the Downloader service’s sandbox entitlements. Follow the
   [signing checks](signing.md) and staple the finished DMG.
3. Put the final stapled file in a release directory as `Flechita-macos-arm64.dmg`.
   Run `bun scripts/appcast.ts <release-directory> <path-to-signed-Flechita.app>`.
   This signs the DMG bytes and the feed separately. Recreate both signatures
   if the DMG changes. Do not edit the signed XML.
4. Upload `appcast.xml`, the DMG and its checksum together to the matching
   stable GitHub release. Check the latest release’s feed URL and exercise
   **Settings → About → Check for updates** from a previous updater-enabled build.
   Verify the installed version after relaunch.
