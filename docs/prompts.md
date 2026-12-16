# Build a prototype in your own project

Use these prompts with any [agent connected to Flechita](reference.md#connect-an-agent).
Start the agent in the app repository where you want the design to live. For a build
of Flechita itself, use the [source build prompt](build.md#ask-a-coding-agent-to-build-it).

## Find the right design

```text
Use Flechita to list the documents in this repository. Separate them from
recent projects opened elsewhere. Tell me the paths and the flows in each
local document. Don't change files yet.
```

If your agent can't find your project, check its working directory and MCP connection.
When there are several documents, give the agent the path to the one you want.

## Make a clickable first draft

This example starts with an empty app repository. If you already have a design, replace
`design/invites.flechita` with its path and ask the agent to add a page there.

```text
Use Flechita to prototype inviting a teammate. Read the Flechita guide and
check this repo for an existing design first. If there isn't one, create
design/invites.flechita. Reuse the app's typography, colors and components.

Create an iPhone 17 invite screen with an Accept invitation button.
Link it to a welcome screen. Add a second action to preview an expired
link, with a way back. Save a flow called “Accept an invite”.

Render each screen and fix clipped text, unsafe insets or small tap
targets. Check the links and play the flow for me. Only change the
design files. Wait for my review before implementing the feature.
```

Try both branches. Ask for the screen IDs and check the new files under `design/`
with `git status --short`. The [document format](reference.md#document-format)
explains how the manifest, tokens and screen files fit together.

### Create the folder yourself

If you prefer the terminal, [set up the Flechita checkout](build.md#set-up-the-checkout)
next to your app. With sibling folders named `flechita/` and `my-app/`, run these
commands **from inside `my-app/`**. Skip the first command for an existing design.

```sh
bun ../flechita/src/cli.ts init --name invites
bun ../flechita/src/cli.ts list -d design/invites.flechita
bun ../flechita/src/cli.ts open design/invites.flechita
```

The new document starts with a manifest, tokens and an empty screens folder.
Use the draft prompt above to add screens. These commands use the neighboring
checkout without a global CLI or changes to your app's dependencies.

## Make one precise change

Select a button on the canvas. Open the inspector with **I** to see its ID. Describe
the change in your own words, or try this on **Share sighting** in Field notes.

```text
Read my Flechita selection with get_selection. Show me the document,
screen ID, element ID and link target. If I haven't selected the Share
sighting button, stop. In that document, change only its label to
“Preview sharing options”. Keep the IDs, target and transition.
Compare the two versions and tell me exactly what changed.
```

In the [sample](../examples/sample.flechita/README.md), the result should still be
`ntd402` → `share-note` → `shr402`. Choose **Changes** to review the comparison.
The sample's writable copy lives outside the repository. Check the path before
asking an agent to edit a tracked design.

## Review a worktree

Start the agent **in the worktree you want reviewed**. Replace the path and button
ID below with yours. Two copies can have identical screen and element IDs.

```text
Review the design in this Git worktree. Tell me the branch, checkout
path and absolute path to design/field-notes.flechita. If that design
is missing, stop. Pass its full path as document on every Flechita
call that accepts it.

Find share-note with list_screens. Read the screen and tell me what
the button says and where it goes. Use list_changes with all set to
true to find earlier versions. If one is available, compare it with
compare_screen and name the version you used. Check the link target
separately. Leave every file and branch as you found it.
```

In the main checkout, [open Changes → Other worktrees](reference.md#compare-git-worktrees)
to see what each branch changed since the common ancestor. The agent's
`list_changes` call covers one document. Its most recent version may be more
recent than the point where the branches split.

## Turn the approved design into app code

Run this in your app repository once you're happy with the prototype.

```text
Read the “Accept an invite” flow in design/invites.flechita. Map the
screen IDs to this app's existing routes and components. Implement
the approved happy path and expired-link state using the app's real
data and accessibility conventions. Keep the prototype unchanged.
If an API contract is missing, flag it before inventing behavior.
Run the relevant tests and show me the diff and how to try both paths.
```

[Agent tools](reference.md#agent-tools) · [Guide the agent reads](../GUIDE.md) · [Back to Flechita](../README.md)
