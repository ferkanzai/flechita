# Easel roadmap

Easel lets a reviewer point at an HTML element, show a coding agent exactly what to
change and test the result. The [video tour](docs/tour/) follows one button through an edit.
The next priorities are easier installation and better feedback while reviewing a path.
The order below is a proposal. Dates depend on testing and contributor interest.

## Available in the current source

- [x] Select an element on the canvas and let an agent read its screen ID, selector and HTML through [MCP](docs/reference.md#what-the-agent-sees).
- [x] Play named flows, follow alternate paths, go back, restart and highlight clickable elements.
- [x] Compare revisions from local history, Git and worktrees. Restore an earlier screen.
- [x] Render web, iPhone and Pixel designs with shared tokens, themes and icons. [Check safe areas and tap targets](docs/reference.md#check-a-phone-layout).
- [x] Import a Pen.dev design and keep the original file.
- [x] Build standalone macOS and Windows previews. Review from a phone using the [web viewer](docs/reference.md#review-on-a-phone).
- [x] Try both sharing paths and a revised button label in [one offline HTML file](docs/index.html?raw=true) without an agent.

The [release list](https://github.com/ferkanzai/easel/releases) shows which builds are already packaged for download.

## Next

| Priority | What done looks like | How to help |
| --- | --- | --- |
| Trusted desktop downloads | Notarized Apple silicon and Intel apps plus a signed x64 Windows build, each with a checksum and a tested upgrade path. | Report clean-install experiences, especially after moving or replacing the app. |
| Easier flow review | The canvas shows where each option leads, flags a missing destination and lets a reviewer jump there. | Share a small example where a branch or dead end was hard to follow. |
| Review on small screens | Keyboard, touch and screen-reader users can find the next action, go back and compare an edit without losing their place. | Try the same sample on a phone and laptop. Report the first difference that gets in the way. |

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

[Search open issues](https://github.com/ferkanzai/easel/issues) and react to the ones that
would unblock you. If yours is missing, [propose it](https://github.com/ferkanzai/easel/issues/new/choose)
with the steps you take today and the result you need. A small public sample helps more
than an entire private project. To take on an item, comment on its issue and start with
the [contributing guide](CONTRIBUTING.md). Roadmap changes are welcome as pull requests.
