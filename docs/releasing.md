# Building and checking previews

A standalone build contains the viewer, MCP server, Bun, production dependencies, headless
Chrome for rendering and a writable-on-first-use sample. The Mac app uses the system WebKit.
The Windows executable includes .NET and uses the installed WebView2 Runtime.

The [Desktop workflow](../.github/workflows/desktop.yml) builds and tests each platform.
A manual run also keeps the files under **Artifacts** for five days. To try the exact
package tested on a different OS before merging, include `[preview windows]` or
`[preview macos]` in the last commit message of a push. That platform’s artifacts
will be available for one day. Pull request jobs skip uploads. The workflow has
read-only repository permissions and never publishes a release.

## Build from a clean checkout

Use Bun 1.4.4, Python 3.10 or newer and Git. Run these commands at the repository root.

```sh
bun install --frozen-lockfile
bun run typecheck
bun test
bun run check:demo
```

The last command builds and tests `build/release/Easel-demo.html`. Use `bun run build:demo`
if you only need the portable HTML. It contains the six checked-in screens, their assets
and Easel's Play mode. It is specific to Field notes.

### macOS on Apple silicon and Intel

On a Mac with Xcode Command Line Tools installed, run the following.

```sh
python3 scripts/desktop-release.py macos
python3 scripts/check-desktop.py
```

The default target matches the Mac doing the build. The output is
`build/release/Easel-macos-arm64.zip` on Apple silicon or `build/release/Easel-macos-x64.zip`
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

The build produces `build/release/Easel-windows-x64.exe`. The output is unsigned.
A cross-build still needs a Windows machine for the WebView2 test. If a release is
code-signed, regenerate the checksum after signing and test that exact file.

### What the checks cover

The packager makes a production-only install in a staging folder. It checks SHA-256 digests
for the bundled Bun and Chrome archives. When updating Bun or Playwright, verify both
platform downloads and update the pins in [the packager](../scripts/desktop-release.py)
alongside the lockfile. Preserve third-party license files.

[The smoke test](../scripts/check-desktop.py) verifies the hash, puts the client in a
temporary location with spaces and an apostrophe in its name, starts the native viewer
with a fresh Easel home, opens the sample and uses the advertised MCP command to list
flows and render a screenshot. macOS also checks the signature after running the app.
The Windows CI job separately verifies the checkout-backed app and login shortcuts.

## Verify the downloads

The build places a `.sha256` file next to each artifact. Compare hashes against the ones
published for the release you trust. A checksum verifies file contents. A publisher
signature is a separate check.

On macOS, run these commands next to the files. Substitute `x64` for `arm64` on Intel.

```sh
shasum -a 256 -c Easel-macos-arm64.zip.sha256
shasum -a 256 -c Easel-demo.html.sha256
```

On Windows, use PowerShell in the download directory.

```powershell
$expected = (Get-Content .\Easel-windows-x64.exe.sha256 -Raw).Split(' ')[0]
$actual = (Get-FileHash .\Easel-windows-x64.exe -Algorithm SHA256).Hash
if ($actual -ne $expected) { throw 'Easel checksum mismatch' }
```

## Refresh the demo

Use the checked-in sample and a clean home. The capture script supplies a temporary
one. It changes the button text only in that copy, through MCP.

```sh
bun run check:demo --capture
bun scripts/demo/record.ts
```

The optional recording command needs FFmpeg with H.264 and GIF support. It drives the
offline player and records real clicks. Inspect both paths, the screenshot and the
comparison. If the demo changed, copy these reviewed files into the repo.

| Generated file | Repository copy |
| --- | --- |
| `build/release/Easel-demo.html` | [docs/index.html](index.html) |
| `build/demo/canvas.png` | [docs/screenshot.png](screenshot.png) |
| `build/demo/compare.png` | [docs/compare.png](compare.png) |
| `build/launch/Easel-flow.gif` | [docs/flow.gif](flow.gif) |

Keep the MP4 in `build/launch` for sharing. Review visible paths, account names and
metadata before uploading any images. The example uses an original generated kingfisher
illustration and a schematic pond map. Its CSS uses local typefaces.

## Release checklist

- [ ] Verify the chosen commit from a fresh clone. Check CI on both systems, dependency
  notices, license, privacy of Git history and sample assets.
- [ ] Test a fresh install and an upgrade. Check **Play sample**, both location choices,
  **Changes**, an agent connection, reopening a document and quitting.
- [ ] Verify filenames, final hashes, supported architectures, signing status, known
  limitations and migration notes. Keep the version in the app and MCP server consistent.
- [ ] Attach the three packages, the demo HTML and their four checksum files to a preview
  release. Open each download from the draft and repeat verification before publication.
- [ ] Update the [README](../README.md) with the actual release links. Remove stale
  preview notes once a newer package exists.
- [ ] Confirm the issue forms and private security channel work for outside contributors.
  If a hosted demo is wanted, [configure GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)
  to serve the `docs` folder from the default branch. Check it from a signed-out browser
  before adding the live link to the README.
