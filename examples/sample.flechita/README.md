# Field notes

Field notes is a six-screen wildlife journal. Try the same edit as the [walkthrough](https://flechita.dev/#films).
Does **Share sighting** send the location immediately, or let you choose first?

- **Without an agent**, [open the canvas](https://flechita.dev/demo/) or
  [download the standalone HTML](../../docs/index.html?raw=true). Click **Play prototype**
  to try both paths. Choose **Done → Changes → share-copy** and play the revised version.
- **With an agent**, run `bun run demo` from the repository root or choose **Play sample**
  in Flechita. Choose **Done** to return to the canvas. The app keeps a writable copy at
  `~/.flechita/examples/field-notes.flechita`.

The sighting and Acacia Ridge are fictional. The map appears only when you choose
**Include location**. Nothing is sent.

Flechita keeps your edits to any existing sample. If you have an older copy,
[start an isolated viewer](../../CONTRIBUTING.md#get-running) and choose **Play sample**
to try the new story.

| Screen | Click | Where it goes |
| --- | --- | --- |
| [Website](screens/web/home-1440.html) | Read the journal | Field notes |
| [Field notes](screens/app/notes-402.html) | Cheetah | Journal entry |
| [Journal entry](screens/app/note-detail-402.html) | Share sighting | Location choice |
| [Location choice](screens/app/share-402.html) | Hide location | [Preview with no map](screens/previews/hidden-402.html) |
| [Location choice](screens/app/share-402.html) | Include location | [Preview with a map](screens/previews/included-402.html) |
| Either preview | Change choice | The previous screen |

## Make the edit from the film

On the canvas, select **Share sighting** on the cheetah entry. Ask your agent to
read `get_selection`, change only the label to **Preview sharing options** and show
the comparison. Check the document path first if you have multiple copies open.

1. The [entry](screens/app/note-detail-402.html) has screen ID `ntd402`. Its button has
   `data-id="share-note"` and links to `shr402` with `data-goto`.
2. The [comparison](../../docs/compare.png) should show one changed area. Both the old
   and new labels open the [location choice](screens/app/share-402.html).
3. Use `screenshot` to check both [themes](tokens.css) in the [iPhone frame](../../docs/reference.md#check-a-phone-layout).
   The HTML supplies the navigation bar. Flechita draws the system areas.

The [manifest](manifest.json) names two starting points. Both previews use
`data-goto="back"` so you can change your choice.

Try asking your agent to add a third choice that shows the region without a precise pin.
Ask it to run `list_flows`, check both starting points and play the result.

## Artwork

The [cheetah illustration](assets/cheetah.webp) was generated for this example with
OpenAI's image generation tool. [Acacia Ridge](assets/ridge.svg) is a fictional map drawn in SVG.
Both assets are local. This sample makes no external font or image requests.
