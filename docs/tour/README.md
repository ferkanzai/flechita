# Easel video tour

[Full walkthrough · 64 seconds](Easel-walkthrough.mp4?raw=true) · [Vertical cut · 27 seconds](Easel-portrait.mp4?raw=true) · [Try the prototype](../index.html?raw=true)

[![Two phone screens and the prompt “Change this button.” Which one?](cover.webp)](Easel-walkthrough.mp4?raw=true)

On GitHub, choose a video above. If you see a file preview, choose **Download raw file**.
In a checkout, open [docs/tour/index.html](index.html) in a browser for a chapter player,
a synchronized transcript, the MCP response and a link to the working sample. Keep the
`docs` folder together. Playback works offline.

| Time | What to look for |
| --- | --- |
| 0:00 | Which button should the coding agent change? |
| 0:05 | [The selection](../reference.md#what-the-agent-sees) includes screen `ntd402`, button `share-note` and its HTML. |
| 0:11 | [Easel’s 31 MCP tools](../reference.md#agent-tools) include reading theme tokens and creating screens. |
| 0:21 | [The iPhone layout](../reference.md#check-a-phone-layout) shows the navigation bar, bottom inset and a 32-point tap target warning. |
| 0:32 | One link preview hides the location. The other shows North Pond. |
| 0:40 | [The comparison](../compare.png) shows a new label. The button still opens `shr402`. |
| 0:54 | [The HTML in Git](../../examples/sample.easel/screens/app/note-detail-402.html) changes by one line. |

Both films have visible English captions. The [full transcript](Easel-walkthrough.vtt) and
[short transcript](Easel-portrait.vtt) are also available as timed WebVTT text.

The film uses real Easel screens. A local test client called Easel’s MCP server to read the
selection, change the text in a copy of the design and compare the result. The pointer,
lines and shortened code excerpts are annotations. A separate test screen demonstrates
the small button warning. The sample ships with a 56-point button.

Easel was built by [Fernando Carmona](https://github.com/ferkanzai). The narrator is
synthetic. “North Pond” is an original instrumental score for Easel.
[About the sample artwork](../../examples/sample.easel/README.md#artwork)

[Back to Easel](../../README.md)
