# Flechita videos

[Full walkthrough · 64s](Flechita-walkthrough.mp4?raw=true) · [Worktrees and Changes · 32s](Flechita-worktrees.mp4?raw=true) · [Try Flechita](https://flechita.dev/demo/)

[![The Flechita canvas with three screens and the prompt “Change this button.” Which one?](cover.webp)](Flechita-walkthrough.mp4?raw=true)

[Watch on flechita.dev](https://flechita.dev/#films) or download a video above.
On a phone, tap the video to open the phone’s player. In portrait, the
[27-second overview](Flechita-portrait.mp4?raw=true) uses larger text and close-ups
of the selection. On desktop, both films play on the homepage.
On the homepage, open **What MCP returns** next to the phone to inspect the selected
button. **Compare the edit** takes you to the [worktree comparison](https://flechita.dev/demo/#changes).
You can also [download the offline canvas](../index.html?raw=true).

## Point at a button. Your agent knows which one.

| Time | What to look for |
| --- | --- |
| 0:00 | Point to **Share sighting** on the Flechita canvas. |
| 0:05 | Click the screen or button ID. **Copy reference** adds the file and selector. |
| 0:12 | [Read the selection over MCP](../reference.md#what-the-agent-sees). The agent gets screen `ntd402`, element `share-note` and the HTML. |
| 0:16 | Change the label to “Preview sharing options”. Verify that the link still opens `shr402`. |
| 0:24 | Explore [31 MCP tools](../reference.md#agent-tools). [Check an iPhone layout](../reference.md#check-a-phone-layout) for safe areas and a small tap target. |
| 0:33 | Open **Changes** to [compare Git worktrees](../reference.md#compare-git-worktrees). Read the old and new labels **Side by side**. |
| 0:45 | Drag **Swipe**, try **Highlight**, compare with **This copy now** and open the branch in a tab. |

## Two agents in Git worktrees

[Watch the 32-second review](Flechita-worktrees.mp4?raw=true). The two linked checkouts
and your main one all have the same Field notes design. One agent has committed a
new label. The other is still editing the privacy question.

| Time | What to try |
| --- | --- |
| 0:03 | Open **Changes → Other worktrees**. Select **Journal — Cheetah** on `share-copy`. |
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
and [phone overview](Flechita-portrait.vtt).

The films use real Flechita screens. A local test client called Flechita’s MCP server to read the
selection, change the text in a copy of the design and compare the result. The pointer,
lines and shortened code excerpts are annotations. A separate test screen demonstrates
the small button warning. The sample ships with a 56-point button. Both worktree sequences use an [isolated Git repository](../../scripts/check-worktrees.ts) with scripted
edits. The two agents illustrate how you could split the work.

Flechita was built by [Fernando Carmona](https://github.com/ferkanzai). The narrator is
synthetic. The original score was composed for Flechita.
[About the sample artwork](../../examples/sample.flechita/README.md#artwork)

[Back to Flechita](../../README.md)
