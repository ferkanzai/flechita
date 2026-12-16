# easel

Designs as HTML files on a live canvas, made by agents over MCP. See README.md for use, GUIDE.md for
what agents are told about designing (served by the `guide` tool; keep it accurate when tools change).

- `src/project.ts`: `.easel` documents (manifest.json, tokens.css, optional token sets in tokens/<name>.css that pages or screens opt into, screens/<page>/*.html with a JSON header line), recents in ~/.easel.
- `src/pen/convert.ts`: pen.dev `.pen` → a `.easel` document. `.pen` layout is flexbox; instances are expanded with their overrides; big canvases split into pages.
- `src/history.ts`: change history from git plus local snapshots the server keeps.
- `src/cache.ts`: ~/.easel/cache per document (thumbs/, sizes.json, history/, document.json): sizes, safe clearing (stays inside the cache, never follows symlinks, skips what's in use, history only on its own request), the size limit. Settings → Storage, and the `cache_status` / `clear_cache` tools.
- `src/worktrees.ts`: one document across git worktrees: copies are grouped on the home screen (the main checkout's stands for them) and what each worktree changed since it branched off is listed under Changes.
- `src/render.ts`: a screen → full page (tokens, fonts, inlined Lucide icons plus the brand logos Lucide dropped, kept in `src/icons/`; Tailwind when classes are used).
- `src/devices.ts`: phones a screen can be for (`device` in its header): size, safe areas, and the system chrome (status bar, Dynamic Island/camera, home indicator/gesture bar) render draws over it. Measured on the iOS simulator and the Pixel 9 emulator. The platform checks in the screenshot report are in `src/browser.ts`.
- `src/symbols.ts`: the platforms' icons: `sf:` SF Symbols, read from the Mac's own CoreGlyphs as SVG by `src/native/sf-symbols.m` (compiled on first use into ~/.easel/cache/bin; private CoreUI API), and `material:` Material Symbols from `@material-symbols/svg-400`.
- `src/runtime/screen.js`: runs inside screens (shader fills, path fitting, size reports, element picking, and in Play mode `data-goto` clicks).
- `src/server.ts` + `src/viewer/` (main.ts: home, tabs, sidebar, inspector, compare; canvas.ts: the canvas; phone.ts: the viewer phones get at `/m`, lists and one screen at a time; play.ts: Play mode, flows clicked through full screen, for both; changes.ts: what counts as changed, for both): the viewer and its API. `src/mcp.ts`: the agent tools. `src/cli.ts`: the `easel` command.
- `src/agents.ts`: the agents easel can be added to as an MCP server (their config files) and the Settings toggles. `src/usage.ts`: usage stats in ~/.easel/usage.db (sessions and tool calls, written by the MCP processes). `src/viewer/settings.ts`: Settings (⌘,): Agents, Usage, About.
- `macos/Easel.swift` + `scripts/build-app.ts`: the macOS app (WKWebView window, document types). `src/service.ts`: the launchd login service (opt-in: asked once, Settings → About), idle shutdown without it, self-replacement on code changes.
- `windows/Program.cs` and `src/windows.ts` build and launch the WebView2 client. `scripts/desktop-release.py` packages both clients. See `docs/releasing.md` before changing installers.
- `src/sample.ts` creates a writable copy of `examples/sample.easel`. `bun run check:demo` exercises both flows, selection, editing and comparison against a temporary home. `scripts/build-demo.ts` generates the offline player. Never hand-edit `docs/index.html`. The narrated tour lives in `docs/tour/`. Keep its selection example in sync with the sample and follow `docs/releasing.md` for media updates.
- The viewer focuses on review. Agents make designs through MCP.
- Verify rendering changes by screenshotting real screens (`easel screenshot`), and agent-facing changes with `bun scripts/mcp-test.ts`.

Default to using Bun instead of Node.js.

- Use `bun <file>` instead of `node <file>` or `ts-node <file>`
- Use `bun test` instead of `jest` or `vitest`
- Use `bun run typecheck` for the project type check
- Use `bun build <file.html|file.ts|file.css>` instead of `webpack` or `esbuild`
- Use `bun install` instead of `npm install` or `yarn install` or `pnpm install`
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

## Testing

Use `bun test` to run tests.

```ts#index.test.ts
import { test, expect } from "bun:test";

test("hello world", () => {
  expect(1).toBe(1);
});
```

## Type checking

Run `bun run typecheck` to check the project against `tsconfig.json`.

## Frontend

Use HTML imports with `Bun.serve()`. Don't use `vite`. HTML imports fully support React, CSS, Tailwind.

Server:

```ts#index.ts
import index from "./index.html"

Bun.serve({
  routes: {
    "/": index,
    "/api/users/:id": {
      GET: (req) => {
        return new Response(JSON.stringify({ id: req.params.id }));
      },
    },
  },
  // optional websocket support
  websocket: {
    open: (ws) => {
      ws.send("Hello, world!");
    },
    message: (ws, message) => {
      ws.send(message);
    },
    close: (ws) => {
      // handle close
    }
  },
  development: {
    hmr: true,
    console: true,
  }
})
```

HTML files can import .tsx, .jsx or .js files directly and Bun's bundler will transpile & bundle automatically. `<link>` tags can point to stylesheets and Bun's CSS bundler will bundle.

```html#index.html
<html>
  <body>
    <h1>Hello, world!</h1>
    <script type="module" src="./frontend.tsx"></script>
  </body>
</html>
```

With the following `frontend.tsx`:

```tsx#frontend.tsx
import React from "react";
import { createRoot } from "react-dom/client";

// import .css files directly and it works
import './index.css';

const root = createRoot(document.body);

export default function Frontend() {
  return <h1>Hello, world!</h1>;
}

root.render(<Frontend />);
```

Then, run index.ts

```sh
bun --hot ./index.ts
```

For more information, read the Bun API docs in `node_modules/bun-types/docs/**.mdx`.
