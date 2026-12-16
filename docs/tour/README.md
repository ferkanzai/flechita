# Flechita video tour

[Full walkthrough · 64s](Flechita-walkthrough.mp4?raw=true) · [Worktrees and Changes · 32s](Flechita-worktrees.mp4?raw=true) · [Vertical cut · 27s](Flechita-portrait.mp4?raw=true) · [Try the prototype](../index.html?raw=true)

[![Two phone screens and the prompt “Change this button.” Which one?](cover.webp)](Flechita-walkthrough.mp4?raw=true)

On GitHub, choose a video above. If you see a file preview, choose **Download raw file**.
In a checkout, open [docs/tour/index.html](index.html) in a browser for a chapter player,
a synchronized transcript, the MCP response and a link to the working sample. Keep the
`docs` folder together. Playback works offline.

## Point at a button. Your agent knows which one.

| Time | What to look for |
| --- | --- |
| 0:00 | Which button should the coding agent change? |
| 0:05 | [The selection](../reference.md#what-the-agent-sees) includes screen `ntd402`, button `share-note` and its HTML. |
| 0:11 | [Flechita’s 31 MCP tools](../reference.md#agent-tools) include reading theme tokens and creating screens. |
| 0:21 | [The iPhone layout](../reference.md#check-a-phone-layout) shows the navigation bar, bottom inset and a 32-point tap target warning. |
| 0:32 | One link preview hides the location. The other shows North Pond. |
| 0:40 | [The comparison](../compare.png) shows a new label. The button still opens `shr402`. |
| 0:54 | [The HTML in Git](../../examples/sample.flechita/screens/app/note-detail-402.html) changes by one line. |

## Two agents in Git worktrees

[Watch the 32-second review](Flechita-worktrees.mp4?raw=true). The two linked checkouts
and your main one all have the same Field notes design. One agent has committed a
new label. The other is still editing the privacy question.

| Time | What to try |
| --- | --- |
| 0:03 | Open **Changes → Other worktrees**. Select **Journal — Kingfisher** on `share-copy`. |
| 0:07 | Read both button labels **Side by side**. |
| 0:13 | Drag the **Swipe** slider. The button edges stay in place. |
| 0:17 | Choose **Highlight**. Only the text sits inside the orange box. |
| 0:20 | Choose **This copy now**. Your uncommitted “Share a link” replaces the original wording on the left. |
| 0:24 | Press **Esc**, then **Open** by the branch name. Try its flow in a new tab. |

[Review your own worktrees](../reference.md#compare-git-worktrees) or
[give your agent a review prompt](../prompts.md#review-a-worktree).

## Captions and production

All three films have visible English captions. Timed transcripts are available for
the [full walkthrough](Flechita-walkthrough.vtt), [worktree review](Flechita-worktrees.vtt)
and [vertical cut](Flechita-portrait.vtt).

The films use real Flechita screens. A local test client called Flechita’s MCP server to read the
selection, change the text in a copy of the design and compare the result. The pointer,
lines and shortened code excerpts are annotations. A separate test screen demonstrates
the small button warning. The sample ships with a 56-point button. The worktree
film uses an [isolated Git repository](../../scripts/check-worktrees.ts) with scripted
edits. The two agents illustrate how you could split the work.

Flechita was built by [Fernando Carmona](https://github.com/ferkanzai). The narrator is
synthetic. “North Pond” is an original instrumental score for Flechita.
[About the sample artwork](../../examples/sample.flechita/README.md#artwork)

[Back to Flechita](../../README.md)
