# Field notes

A six-screen birding journal for trying Easel. Run `bun run demo` from the repository root
to play an editable copy. You can also [download the standalone HTML](../../docs/index.html)
and open it in your browser.

Try sharing the same entry twice. A reader should see the pond only when you explicitly
include the location. The entire interaction is a prototype. No link is sent.

| Screen | Click | Where it goes |
| --- | --- | --- |
| [Website](screens/web/home-1440.html) | Read the journal | Field notes |
| [Field notes](screens/app/notes-402.html) | Common kingfisher | Journal entry |
| [Journal entry](screens/app/note-detail-402.html) | Share sighting | Location choice |
| [Location choice](screens/app/share-402.html) | Hide location | [Preview with no map](screens/previews/hidden-402.html) |
| [Location choice](screens/app/share-402.html) | Include location | [Preview with a map](screens/previews/included-402.html) |
| Either preview | Change choice | The previous screen |

## How to change it

The [manifest](manifest.json) names the starting points and the [tokens](tokens.css) define
the light and dark themes. Search for `data-id="share-note"` to find the journal's share
button. Its `data-goto="shr402"` links to the ID in the header of the choice screen.
Both previews use `data-goto="back"`, so the reader can try the other path.

Try asking your agent to add a third choice that shows the region without a precise pin.
Ask it to run `list_flows`, check both starting points and play the result.

The [kingfisher illustration](assets/kingfisher.webp) was generated for this example with
OpenAI's image generation tool. [North Pond](assets/pond.svg) is a fictional map drawn in SVG.
Both assets are local. This sample makes no external font or image requests.
