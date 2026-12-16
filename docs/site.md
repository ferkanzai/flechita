# Working on flechita.dev

[The landing page](https://flechita.dev/), [Field notes](https://flechita.dev/demo/)
and [the films](https://flechita.dev/tour/) live in this repository. Visitors can play
the sample without installing Flechita or connecting an agent. The selection panel
replays real IDs from the sample. To try the live MCP connection, follow
[Try it with your agent](../README.md#try-it-with-your-agent).

## Run it locally

From the repository root with [Bun installed](build.md), run the following.

```sh
bun install --frozen-lockfile
bun run build:site
bun run check:site
```

Open `build/site/index.html` in a browser. The build clears `build/site/` and
copies only the files listed in [build-site.ts](../scripts/build-site.ts). The
[interactive check](../scripts/check-site.ts) serves a separate copy on a temporary
loopback port, blocks external requests and removes the copy when it finishes.
It covers six widths, both outcomes, keyboard controls, all three comparison views,
audio, the offline download and the path from the tour to the playable demo.

## Change the page

- Edit [the template](../site/index.html), [styles](../site/style.css) and
  [interactions](../site/page.js). Keep the first screen and button IDs consistent
  with [the agent example](reference.md#what-the-agent-sees).
- After changing the sample, [refresh the demo](releasing.md#refresh-the-demo) first.
  Then run `bun scripts/capture-site.ts`. It recaptures the five phone screens in
  the example, the revised label and their button coordinates in [frames](../site/frames/).
  Review the results and run the site checks again.
- The [tour](tour/) supplies all three films and transcripts. The viewer supplies
  [the icon](../src/viewer/flechita.svg). The pronunciation is a short synthesized
  Spanish reading. DM Sans and Newsreader are served locally with their
  [DM Sans](../site/fonts/dm-sans-OFL.txt) and [Newsreader](../site/fonts/newsreader-OFL.txt) licenses.
- The public output contains no account settings, desktop builds or server credentials.
  Keep projects, access tokens, private keys and customer data out of every site asset.

## Choose the links

By default, the page offers a downloadable HTML demo and links to the author.
The offline demo links to the public introduction and tour. No repository access is required. Once the source is public, set
`FLECHITA_PUBLIC_REPO` to the public `https://github.com/owner/repository` URL
when building. It switches the calls to action to the source, build guide and
prompts. Verify that a signed-out visitor can actually open those links.

`FLECHITA_SITE_URL` sets the HTTPS origin used for canonical and social links.
The default is `https://flechita.dev`. For a fork, also replace the domain and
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
both demo paths, a chapter jump, captions, and a missing page. The following
request should return `206` and just two bytes.

```sh
curl -sS -D - -o /dev/null --range 0-1 https://flechita.dev/tour/Flechita-walkthrough.mp4
```

Keep the previous deployment version available for rollback. Publish desktop
installers separately after [signing and testing](signing.md).
