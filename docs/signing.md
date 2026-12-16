# From preview builds to signed installers

The [preview workflow](releasing.md) produces Mac ZIPs with a local ad hoc signature and
an unsigned portable Windows EXE. The checksums identify the files. They cannot establish
the publisher's identity. None of these previews is a signed public installer.

## Mac

For the first direct download, package each architecture in its own disk image.
Label the links **Apple silicon** and **Intel**. A user can open the DMG and drag
Flechita into Applications. For a managed installation, consider a PKG later.

1. Enroll the publisher in the [Apple Developer Program](https://developer.apple.com/programs/whats-included/).
   Create a [Developer ID Application](https://developer.apple.com/support/developer-id/)
   identity. A signed installer PKG also needs **Developer ID Installer**.
2. Build each architecture on a matching runner. Inventory the final bundle, including
   the Swift launcher, Bun, Chromium headless shell and its dynamic libraries.
   Check the bundle layout against [Apple's nested code guidance](https://developer.apple.com/library/archive/technotes/tn2206/_index.html).
   The preview currently places the runtime under `Contents/Resources/runtime`.
   Move executable components to appropriate code locations and update their lookup
   paths as needed before signing.
3. [Sign the nested code and then the app](https://developer.apple.com/documentation/xcode/creating-distribution-signed-code-for-the-mac).
   Check third-party signatures, enable the hardened runtime and use a secure timestamp.
   Exercise Bun and Chromium under the hardened runtime. Grant only the entitlements each
   process requires. Avoid recursive `--deep` signing. Verify the finished app with
   `codesign --verify --deep --strict --verbose=2 Flechita.app`.
4. [Create and sign the disk image](https://developer.apple.com/documentation/xcode/packaging-mac-software-for-distribution).
   [Submit it to Apple](https://developer.apple.com/documentation/security/customizing-the-notarization-workflow)
   with `xcrun notarytool submit` using a protected credential profile. Wait for
   acceptance, review the log, then run `xcrun stapler staple` and `xcrun stapler validate`
   on the DMG.
5. Download the exact DMG on a clean Mac. Check Gatekeeper, open the app without a
   security override and test a second launch offline. On Apple silicon verify that
   the launcher, Bun and browser run natively. Repeat on Intel using the Intel download.

## Windows

Choose a channel before implementing the installer.

- **Direct download.** Keep the portable EXE available or wrap it in a per-user installer
  that registers a Start menu entry and an uninstaller. Obtain a public code-signing
  certificate from a trusted issuer or use [Microsoft Artifact Signing](https://learn.microsoft.com/en-us/azure/artifact-signing/quickstart)
  if the publisher qualifies. Check eligibility for the actual country and account type.
  Sign the final EXE first, then build and sign the installer. Use
  [SignTool](https://learn.microsoft.com/en-us/windows/win32/seccrypto/signtool) with
  SHA-256 file and timestamp digests and an RFC 3161 timestamp. Verify both files with
  `signtool verify /pa /v <file>`. A valid signature can still trigger a
  [SmartScreen reputation warning](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation).
- **Microsoft Store.** Evaluate MSIX packaging if the publisher wants Store-managed
  signing and updates. Validate process startup, the MCP command, the writable profile
  and WebView2 under package identity. The [Store signs an MSIX submission](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/code-signing-options).
  A Store listing for a conventional EXE or MSI still needs publisher signing.

Check clean install, upgrade, app launch, the WebView2 prerequisite and uninstall on a
fresh Windows machine. Verify the Start menu entry, opt-in login behavior and removal
of shortcuts. Existing designs and profiles must survive.

## Publish the tested bytes

Keep signing separate from the read-only preview jobs. Restrict signing to reviewed
release commits with protected credentials. Never give a pull request access to the
signing identity. Keep keys out of Git, build logs, website assets and download archives.

Repeat the [desktop checks](releasing.md#what-the-checks-cover) on the final installed
apps. Test a real MCP edit, screenshot capture, worktrees, quitting and reopening.
Generate SHA-256 files **after** signing, stapling and packaging. Verify the downloaded
bytes and signatures before linking the release from the README and website.
