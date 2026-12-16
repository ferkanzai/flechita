# Working on Easel

Use [the build guide](docs/build.md) for prerequisites, output paths and native packages.
Use [the contributor guide](CONTRIBUTING.md) for the code map and development workflow.
For designing an app with Easel, read [the design guide](GUIDE.md).

## Build and verify this checkout

Work from the repository root with Bun 1.4 or newer. CI uses 1.4.4.

```sh
bun install --frozen-lockfile
bun run typecheck
bun test
bun run check:demo
```

- The demo check runs a disposable viewer, tests a real MCP edit and writes
  `build/release/Easel-demo.html`. Use `bun run build:demo` for the HTML alone.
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
