# Flechita roadmap

Flechita lets a reviewer point at an HTML element, show a coding agent exactly what to
change and test the result. [Watch the walkthrough](https://flechita.dev/#films) or
[try the comparison](https://flechita.dev/demo/#changes).
The next priorities are easier installation and better feedback while reviewing a path.
The order below is a proposal. Dates depend on testing and contributor interest.

## Available in the current source

- [x] Select an element on the canvas and let an agent read its screen ID, selector and HTML through [MCP](docs/reference.md#what-the-agent-sees).
- [x] Play named flows, follow alternate paths, go back, restart and highlight clickable elements.
- [x] Review committed and uncommitted designs [across Git worktrees](docs/reference.md#compare-git-worktrees) without switching branches.
- [x] Compare local history and Git revisions with [Side by side, Swipe and Highlight](docs/reference.md#compare-screen-versions). Restore an earlier screen.
- [x] Render web, iPhone and Pixel designs with shared tokens, themes and icons. [Check safe areas and tap targets](docs/reference.md#check-a-phone-layout).
- [x] Import a Pen.dev design and keep the original file.
- [x] Build standalone macOS and Windows previews. Review from a phone using the [web viewer](docs/reference.md#review-on-a-phone).
- [x] Select an element, copy its reference and compare sample worktrees [online](https://flechita.dev/demo/) or in [one offline HTML file](docs/index.html?raw=true).
- [x] [Design flechita.dev in Flechita](docs/site.md#design-in-flechita) and build the site from the same HTML.

You can [build the macOS and Windows clients](docs/build.md#build-a-local-desktop-app) today.
Signed downloads are on the roadmap below.

## Next

| Priority | What done looks like | How to help |
| --- | --- | --- |
| [Project-local npm package](#project-local-npm-package) | Add Flechita to an existing app as a dev dependency. Everyone uses the same CLI and MCP server from the project's lockfile. | Share how your team starts design tools in a single app or a monorepo. |
| [Trusted desktop downloads](docs/signing.md) | Notarized Apple silicon and Intel apps plus a signed x64 Windows build, each with a checksum and a tested upgrade path. | Report clean-install experiences, especially after moving or replacing the app. |
| Easier flow review | The canvas shows where each option leads, flags a missing destination and lets a reviewer jump there. | Share a small example where a branch or dead end was hard to follow. |
| Review on small screens | Keyboard, touch and screen-reader users can find the next action, go back and compare an edit without losing their place. | Try the same sample on a phone and laptop. Report the first difference that gets in the way. |

### Project-local npm package

**Planned.** Until we publish a package, [use a neighboring checkout](docs/prompts.md#create-the-folder-yourself)
or [connect a desktop client](docs/reference.md#connect-an-agent).

The goal is to clone an app, install its dependencies and open its designs with the
same version the rest of the team uses. A new teammate shouldn't need a global CLI
or a separate checkout of Flechita.

- [ ] Confirm the package name and support [`npm install --save-dev`](https://docs.npmjs.com/cli/v11/commands/npm-install/)
  and commit the dependency and lockfile alongside the app.
- [ ] Expose the local CLI through an [npm script](https://docs.npmjs.com/cli/v11/commands/npm-run/).
  A script called `design` should let a teammate run `npm run design -- init` once,
  then `npm run design -- open` from the app directory. Keep `design/*.flechita` in Git.
- [ ] Let an agent launch that same local version over MCP from the project root.
  Keep setup opt-in and leave user-wide client settings untouched.
- [ ] Document runtime and browser requirements. Test a clean `npm ci` in a sample
  app and a workspace on macOS and Windows. Open a design, render a screenshot and
  read a selection through MCP. Uninstalling the package must preserve the design files.

## After that

- [ ] **Linux desktop.** Test the current browser and CLI on supported Linux distributions,
  then ship a packaged desktop client. Include system file dialogs, agent setup and screenshots in CI.
- [ ] **Share a prototype.** Extend the offline sample player to export a user's own flow.
  Include reachable screens and local assets, flag external dependencies and leave private
  paths, history and agent settings out.
- [ ] **Import fidelity.** Add small, licensed examples of Pen.dev crop transforms,
  gradients and blend modes. Document the result of each conversion.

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
