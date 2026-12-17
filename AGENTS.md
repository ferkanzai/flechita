# Working on Flechita

Use [the build guide](docs/build.md) for prerequisites, output paths and native packages.
Use [the contributor guide](CONTRIBUTING.md) for the code map and development workflow.
For designing an app with Flechita, read [the design guide](GUIDE.md).

## Branches and releases

- Keep `main` at the latest stable release. Use `next` for routine features, fixes and polish.
- Review `next` weekly. Batch small changes until there's enough user-facing value to
  justify a release. Consider a monthly cadence as Flechita matures.
- When a release is requested, verify the batch, merge it into `main` and follow
  [the release guide](docs/releasing.md). A push to `next` alone doesn't trigger a release.
- For a critical bug, prepare a hotfix from `main` immediately and merge the fix
  back into `next` after release.

## Build and verify this checkout

Work from the repository root with Bun 1.4 or newer. CI uses 1.4.4.

```sh
bun install --frozen-lockfile
bun run typecheck
bun test
bun run check:demo
bun run check:site
```

- The demo check tests an MCP edit and two linked Git worktrees in a disposable viewer. It writes
  `build/release/Flechita-demo.html`. Use `bun run build:demo` for the HTML alone.
- The [site check](docs/site.md) uses a temporary loopback server. Use `bun run build:site`
  for `build/site/`. Builds and tests never deploy.
- For a local Mac or Windows build, run `bun scripts/build-app.ts --no-install`.
  Run the [packaging checks](docs/releasing.md) for a standalone client.
- For manual testing, use [an isolated home and port](CONTRIBUTING.md#get-running).
  Leave the user's installed app, login service and agent settings alone unless requested.
- Check the diff and report the output paths, checks run and anything you couldn't verify.

## Editing the project

Keep screen and element IDs and click destinations stable across edits. Update the
[tool reference](docs/reference.md#agent-tools) and the [MCP guide](GUIDE.md) when
agent behavior changes. Edit the sample or player sources, then follow the
[demo refresh steps](docs/releasing.md#refresh-the-demo) to regenerate `docs/index.html`.
Keep existing `.easel` packages readable. New documents use `.flechita`.

## Editing flechita.dev

The [website design](docs/site.md#design-in-flechita) is the source. Open
`website.flechita` and use `get_selection` when the user points at something.
Home is `2vv62w`, the MCP panel is `xmb1th` and the demo is `56yowf`. Preserve
`site-github`, `site-download`, `site-pronunciation` and `site-agents`. Edit the selected screen
and its styles in the document. Refresh `docs/index.html` after demo changes,
then run `bun run build:site` and `bun run check:site`. Keep `build/site/` generated.
