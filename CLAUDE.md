# Flechita

Start with [AGENTS.md](AGENTS.md) for the commands to build and check this checkout.
[Build Flechita from source](docs/build.md) lists prerequisites, native outputs and
the difference between building, installing and packaging the app.

## Code map

Designs as HTML files on a live canvas, made by agents over MCP. See README.md for use, GUIDE.md for
what agents are told about designing (served by the `guide` tool; keep it accurate when tools change).

- `src/project.ts`: `.flechita` documents (manifest.json, tokens.css, optional token sets in tokens/<name>.css that pages or screens opt into, screens/<page>/*.html with a JSON header line), recents in ~/.flechita.
- `src/pen/convert.ts`: pen.dev `.pen` → a `.flechita` document. `.pen` layout is flexbox; instances are expanded with their overrides; big canvases split into pages.
- `src/history.ts`: change history from git plus local snapshots the server keeps.
- `src/cache.ts`: ~/.flechita/cache per document (thumbs/, sizes.json, history/, document.json): sizes, safe clearing (stays inside the cache, never follows symlinks, skips what's in use, history only on its own request), the size limit. Settings → Storage, and the `cache_status` / `clear_cache` tools.
- `src/worktrees.ts`: one document across git worktrees: copies are grouped on the home screen (the main checkout's stands for them) and what each worktree changed since it branched off is listed under Changes.
- `src/render.ts`: a screen → full page (tokens, fonts, inlined Lucide icons plus the brand logos Lucide dropped, kept in `src/icons/`; Tailwind when classes are used).
- `src/devices.ts`: phones a screen can be for (`device` in its header): size, safe areas, and the system chrome (status bar, Dynamic Island/camera, home indicator/gesture bar) render draws over it. Measured on the iOS simulator and the Pixel 9 emulator. The platform checks in the screenshot report are in `src/browser.ts`.
- `src/symbols.ts`: the platforms' icons: `sf:` SF Symbols, read from the Mac's own CoreGlyphs as SVG by `src/native/sf-symbols.m` (compiled on first use into ~/.flechita/cache/bin; private CoreUI API), and `material:` Material Symbols from `@material-symbols/svg-400`.
- `src/runtime/screen.js`: runs inside screens (shader fills, path fitting, size reports, element picking, and in Play mode `data-goto` clicks).
- `src/server.ts` + `src/viewer/` (main.ts: home, tabs, sidebar, inspector, compare; canvas.ts: the canvas; phone.ts: the viewer phones get at `/m`, lists and one screen at a time; play.ts: Play mode, flows clicked through full screen, for both; changes.ts: what counts as changed, for both): the viewer and its API. `src/mcp.ts`: the agent tools. `src/cli.ts`: the `flechita` command.
- `src/agents.ts`: the agents Flechita can be added to as an MCP server (their config files) and the Settings toggles. `src/usage.ts`: usage stats in ~/.flechita/usage.db (sessions and tool calls, written by the MCP processes). `src/viewer/settings.ts`: Settings (⌘,): Agents, Usage, About.
- `macos/Flechita.swift` + `scripts/build-app.ts`: the macOS app (WKWebView window, document types). `src/service.ts`: the launchd login service (opt-in: asked once, Settings → About), idle shutdown without it, self-replacement on code changes.
- `windows/Program.cs` and `src/windows.ts` build and launch the WebView2 client. `scripts/desktop-release.py` packages both clients. See `docs/releasing.md` before changing installers.
- `src/sample.ts` creates a writable copy of `examples/sample.flechita`. `bun run check:demo` exercises both flows, selection, editing and comparison against a temporary home. `scripts/build-demo.ts` generates the offline player. Never hand-edit `docs/index.html`. The narrated tour lives in `docs/tour/`. Keep its selection example in sync with the sample and follow `docs/releasing.md` for media updates.
- [Design flechita.dev in Flechita](docs/site.md#design-in-flechita). The home, MCP panel and demo screens in `website.flechita` are the source. Read `get_selection` before editing the selected element. The app and demo share the canvas, comparison slider and Play mode.
- The viewer focuses on review. Agents make designs through MCP.
- Verify rendering changes by screenshotting real screens (`flechita screenshot`), and agent-facing changes with `bun scripts/mcp-test.ts`.

## Bun conventions

Use Bun for this project.

- Use `bun <file>` instead of `node <file>` or `ts-node <file>`
- Use `bun test` instead of `jest` or `vitest`
- Use `bun run typecheck` for the project type check
- Use `bun build <file.html|file.ts|file.css>` instead of `webpack` or `esbuild`
- Use `bun install --frozen-lockfile` for setup instead of `npm install` or `yarn install` or `pnpm install`
- Use `bun run <script>` instead of `npm run <script>` or `yarn run <script>` or `pnpm run <script>`
- Use `bunx <package> <command>` instead of `npx <package> <command>`
- Bun automatically loads .env, so don't use dotenv.

## APIs

- `Bun.serve()` supports WebSockets, HTTPS, and routes. Don't use `express`.
- `bun:sqlite` for SQLite. Don't use `better-sqlite3`.
- `Bun.redis` for Redis. Don't use `ioredis`.
- `Bun.sql` for Postgres. Don't use `pg` or `postgres.js`.
- `WebSocket` is built-in. Don't use `ws`.
- Prefer `Bun.file` over `node:fs`'s readFile/writeFile
- Bun.$`ls` instead of execa.

## Viewer development

Use the existing TypeScript viewer and Bun server. For frontend work follow the
[isolated development steps](CONTRIBUTING.md#get-running) and run `bun run dev`.
Use Bun's built-in bundler and HTML imports where appropriate. Keep the existing
Bun test runner, TypeScript checks and viewer structure.

For more information, read the Bun API docs in `node_modules/bun-types/docs/**.mdx`.
