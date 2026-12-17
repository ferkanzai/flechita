# Working on flechita.dev

[The homepage](https://flechita.dev/), its MCP response panel and the [interactive demo](https://flechita.dev/demo/)
start as three screens in [website.flechita](../website.flechita/). You can select the
same text and buttons that ship to visitors. The demo uses Flechita’s canvas and
comparison tools with a built-in design and sample worktree edits. To use your own Git
repository and a live MCP connection, [connect your agent](../README.md#try-it-with-your-agent).

## Design in Flechita

Open `website.flechita` in Flechita, or run these commands from the repository root
with [Bun installed](build.md). Use the command for the screen you want to open.

```sh
bun install --frozen-lockfile
bun src/cli.ts open 2vv62w -d website.flechita
bun src/cli.ts open xmb1th -d website.flechita
bun src/cli.ts open 56yowf -d website.flechita
```

Click the **GitHub** link on the home screen. Its element ID is `site-github`. Ask a connected agent
to read the selection, or choose **Copy reference** and paste the result into your prompt.

> Read my Flechita selection. Change just the text to “View on GitHub”. Keep the
> destination and element ID. Show me the change on the canvas before publishing.

The [home screen](../website.flechita/screens/site/website-home-1440.html) supplies the page
body, including `site-pronunciation`, `site-agents` and the [video section](https://flechita.dev/#films).
The [MCP response panel](../website.flechita/screens/site/website-mcp-response-740.html)
opens from `site-mcp`. The **Explore Flechita** flow links it to the homepage and demo.
The [demo screen](../website.flechita/screens/site/website-interactive-demo-1440.html)
supplies the controls and a preview of the opening state. The [demo build](../scripts/build-demo.ts)
replaces that preview with selectable HTML and loads the comparison images. Keep the
document in the repository so it can resolve the shared artwork and fonts.

## Run it locally

After a demo change, [refresh the offline file](releasing.md#refresh-the-demo) first.
Build and check the site from the repository root.

```sh
bun run build:site
bun run check:site
```

Open `build/site/index.html` in a browser. The build clears `build/site/` and
copies only the files listed in [build-site.ts](../scripts/build-site.ts). The
[interactive check](../scripts/check-site.ts) serves a separate copy on a temporary
loopback port, blocks external requests and removes the copy when it finishes.
It covers six widths, both outcomes, keyboard controls, all three comparison views,
the pronunciation, repository links and the path from an MCP response to the
corresponding edit in the demo. It follows all five phone video links in both
orientations and checks Back. For the desktop player it blocks the video stream
to check automatic recovery, then blocks the whole file to test the retry controls.

## Change the page

- Edit the screens and their [styles](../website.flechita/tokens/) in Flechita.
  The [page shell](../site/index.html) adds metadata. [page.js](../site/page.js)
  handles interactions on the published home page. Keep the first screen and button IDs consistent
  with [the agent example](reference.md#what-the-agent-sees).
- After changing the sample, run `bun scripts/capture-site.ts` to capture the five
  phone screens, their button coordinates and the three edits in [frames](../site/frames/).
  Review the images, refresh the demo, then build and check the site again.
- The [video folder](tour/) supplies all three films and their captions. The viewer supplies
  [the icon](../src/viewer/flechita.svg). The pronunciation is a short synthesized
  Spanish reading. DM Sans and Newsreader are served locally with their
  [DM Sans](../site/fonts/dm-sans-OFL.txt) and [Newsreader](../site/fonts/newsreader-OFL.txt) licenses.
- The public output contains no account settings, desktop builds or server credentials.
  Keep projects, access tokens, private keys and customer data out of every site asset.

## Choose the links

The header (`site-github`) and **Get Flechita** (`site-download`) both link directly
to the repository. The desktop header (`site-header-download`), **Get Flechita**
(`site-download-mac`) and footer (`site-footer-download`) use the same direct GitHub
download. Keep `Flechita-macos-arm64.dmg` and its matching `.sha256` asset in the
latest release. **Try Flechita** opens the canvas. The demo and films work
without a GitHub account.

The player offers two choices. The first is a 64-second walkthrough on desktop
or a 27-second overview on portrait screens up to 560 CSS pixels wide. Both
use `site-film-walkthrough`. The second is the same 32-second worktree review
on every device.

On touch phones, **Watch Flechita**, **Watch the review**, the poster
(`site-player-native`) and both video titles link straight to their MP4s.
The phone opens its own player. Close it or use Back to return to the page.
The controls stay direct links in landscape. The videos have captions in the
picture so they remain readable without sound.

On desktop, videos play inline after a click. Some networks reject the
browser’s first request for a few bytes of the file. If playback fails, the
player fetches the selected MP4 once from the same origin and plays it from
memory. If that fails too, **Try again** starts a fresh request and **Open
video** opens the MP4 directly.

To override both repository buttons and add a repository link in the demo, set
`FLECHITA_PUBLIC_REPO` to the public `https://github.com/owner/repository` URL
when building. Verify the links as a signed-out visitor before sharing.

`FLECHITA_SITE_URL` sets the HTTPS origin used for canonical and social links.
The default is `https://flechita.dev`. The site build gives `/` and `/demo/` their
own titles, descriptions and canonical URLs for Open Graph and X cards. Both use
[the same 1280 × 640 image](../site/social.png). The standalone demo stays offline.

For a fork, also replace the domain and
Worker name in [the deployment config](../site/wrangler.jsonc) before deploying.
Changing the metadata alone does not change the deployment target.

## Maintainer deployment

CI only builds and tests. A maintainer can deploy the reviewed output with
[Wrangler](https://developers.cloudflare.com/workers/wrangler/) from the repository root.
Verify the account and [custom domain](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/)
before deploying. No GitHub integration or public repository is needed.

```sh
bun run build:site
bun run check:site
wrangler deploy --config site/wrangler.jsonc --dry-run
```

Inspect `build/site/`. The only upload directory is that folder. The small
[media Worker](../site/media.ts) handles byte ranges for the films and pronunciation
so a player can seek. The build writes exact file sizes in `_headers` for that purpose.
There is no application backend, agent or customer storage on this domain.

To publish the reviewed build, run `wrangler deploy --config site/wrangler.jsonc`.
The config disables both `workers.dev` and version preview URLs. Check the home page,
both demo paths, playback and seeking in all three films, captions and a missing page. The following
request should return `206` and just two bytes.

```sh
curl -sS -D - -o /dev/null --range 0-1 https://flechita.dev/films/Flechita-walkthrough.mp4
```

Keep the previous deployment version available for rollback. Publish desktop
installers separately after [signing and testing](signing.md).
