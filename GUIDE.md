# Designing with easel

easel keeps a product's designs in its repository, as a `.easel` document: a folder of plain
files, one HTML file per screen, grouped into pages. The user reviews them in the easel viewer,
an infinite canvas that updates live as you write. You design by writing those files and
checking them with screenshots. There is no hidden state: what is in the files is the design.

```
design/app.easel/
  manifest.json        name, fonts, theme axes, page order
  tokens.css           design tokens (CSS custom properties), with theme values
  tokens/campo.css     optional token sets: other design systems pages opt into
  screens/
    onboarding/        a page
      welcome-402.html one screen
    checkout/
      …
```

## The loop

1. **Orient.** Read this guide once per session. Call `get_tokens`, `list_screens` and
   `list_components` before designing, and reuse what exists: tokens for every colour, size and
   font; components for every repeated piece.
2. **Write.** `create_screen` for a new screen (on a `page`; a new page name creates it), or
   `duplicate_screen` for a variant or a state of an existing one, placed `near` it. Edit
   existing screens directly in their files (`<document>.easel/screens/<page>/*.html`) with your
   normal file tools. The user sees every edit in the viewer's Changes list, and can compare it
   with the version before.
3. **Look.** Call `screenshot` after every change and actually look at the image. It also reports
   problems (things overflowing the screen, cut-off text, text below WCAG AA contrast on a solid
   background, unknown icons, missing images): fix every one, then screenshot again. If the
   project has themes, check each of them. Text that is cut off on purpose (a marquee, a teaser
   that fades out) goes in an element with `data-clip`, which the report skips. Contrast over a
   photo or a gradient is not checked: judge it from the image. To measure anything else, the
   reply gives the rendered page's URL, which any browser tool can open.
4. **Show.** `open_viewer` with the screen to bring it up for the user, and say which file it is.
   Keep pages coherent: one flow or area per page (Onboarding, Checkout, Settings), so a big
   document stays easy to navigate.
5. **"This" and "the selected one".** When the user points at something, call `get_selection`:
   it returns the screen and the element they clicked in the viewer, with its markup and a
   selector.

## Organising a document

A document the user can navigate is part of the job:

- **One area or flow per page**: Onboarding, Checkout, Settings, Emails. `list_pages`,
  `create_page`, `update_page` (rename, reorder) and `delete_page` (only when asked; it moves the
  screens to another page first). Pages live in manifest.json; a page's folder appears with its
  first screen, so an empty page is saved (and committed) through the manifest alone. Put new screens on the right page (`create_screen({ page })`),
  and move misplaced ones with `move_screens`.
- **Names that sort into sections**: `Area — State · width` ("Checkout — Payment failed · 402").
  The viewer groups a page's screens by the part before " — ".
- **Tidy layout**: states and breakpoints of a screen next to each other (`near`). After adding
  many screens, `arrange_page` lays a page out in rows, one per section.

## What changed

The user reviews your work in the viewer's Changes list. You can see the same:

- `list_changes`: screens edited, newest first (uncommitted git edits, and every edit the easel
  server saw), with the versions each can be compared with.
- `compare_screen`: the earlier version next to the current one with the changed areas boxed. Use
  it to check that an edit changed only what was intended.
- `restore_version`: put a screen back to an earlier version, only when the user asks. The
  replaced version is kept, so it can be undone.

When you finish a piece of work, summarise it from `list_changes`: which screens you added or
changed, on which pages.

## Screen files

```html
<!-- easel {"id":"k3f9a2","name":"Checkout · 402","x":1200,"y":0,"width":402,"height":874} -->
<div data-name="Checkout" class="flex flex-col bg-background text-foreground font-sans" style="height:874px">
  ...
</div>
```

- The first line is the screen's header (id, name, canvas position, frame size). The tools write it;
  change it with `update_screen` rather than by hand.
- The `id` is how the user points you at a screen: they copy it from the viewer and paste it, e.g.
  "make `k3f9a2` denser". Every tool's `screen` accepts it, and `"id":"k3f9a2"` finds the file
  with grep. A copied file gets a new id, so ids stay unique.
- Screens imported from pen.dev keep each element's pen id as `data-id`, so ids cited in specs still
  resolve: `list_screens({ query: "mWYJ8" })` names the screen holding it, `screenshot({ screen:
  "mWYJ8" })` captures just that element, and `[data-id="mWYJ8"]` finds it in the file. Keep
  `data-id` when you edit those elements.
- An element id belongs to one screen: `duplicate_screen`, `create_screen` and a copied file give
  ids another screen already holds new ones, and the original keeps its own. A root element with
  the screen's id or name in `data-id` and `data-name` follows the copy's, and a rename. Cite the copy's ids
  as they are in its file; don't remove them to tell the copies apart.
- The body is **one root element: the frame**. It gets the frame's width; give it the screen's
  background. `height` in the header fixes the frame height (app screens). `null` lets it grow
  with its content (long web pages, documentation boards).
- No `<script>`, no external stylesheets. Everything else HTML and CSS can do is fine.
- Put `data-name="..."` on meaningful parts (header, a card, a list row). Names show in the
  viewer's breadcrumbs and in what `get_selection` returns, so the user and you share
  vocabulary.

## Styling

- **Tailwind v4** utility classes work in every screen. The project's tokens are mapped onto
  Tailwind's theme: colour tokens become colour utilities (`--primary` → `bg-primary`,
  `text-primary`, `border-primary`), `--font-x` → `font-x`, `--radius-x` → `rounded-x`,
  `--type-x`/`--text-x` → `text-x`, `--space-x` → `p-x`, `gap-x`, … (`get_tokens` lists them).
- Or inline styles with the tokens: `style="color: var(--foreground)"`. Imported designs are
  written this way. Mix freely.
- **Use tokens, not literals.** A raw hex colour or a one-off font size is a design-system
  question: use the closest token, or add the token to `tokens.css` (and its theme
  variants) when a new one is really needed.
- Layout with flexbox and grid. Avoid absolute positioning except for overlays, badges and
  decoration.

## Icons, images, fonts

- Icons: `<i data-icon="lucide:shopping-bag" class="size-5 text-foreground"></i>`. The size comes
  from width/height, the colour from `color`. Only [Lucide](https://lucide.dev) names exist; find
  them with `search_icons`. It also finds the brand logos Lucide dropped in 1.0 (`github`, `slack`,
  `chrome`…), kept for pen.dev files; a logo not among them needs an inline `<svg>`.
- Images: files in the document (`assets/hero.jpg`) or next to it (`../assets/hero.jpg`), or
  `https://` URLs. Paths start at the document's folder wherever the screen's file sits, so
  `../assets/hero.jpg` in `design/x.easel/screens/app/a.html` is `design/assets/hero.jpg`. Use `<img class="object-cover">` or a `background-image`. Never invent
  image URLs you have not seen work; a missing image shows up in the screenshot report. When no
  real image is available, use a tasteful neutral block with an icon, not a broken image.
- Fonts: families listed in `manifest.json` under `fonts` load from Google Fonts in every
  screen. To use a new family, add it there (and a `--font-*` token).

## Themes

`tokens.css` sets every token on `:root`, and theme values under selectors like
`[data-theme-mode="dark"]`. The theme axes are in `manifest.json` (`themes`, first value is
the default). Screenshot a theme with `screenshot({ theme: { mode: "dark" } })`. A part of a
screen can force a theme with the attribute, e.g. a dark hero inside a light page:
`<section data-theme-mode="dark" class="bg-background">`.

## Token sets

`tokens.css` is the product's own design system (often what the app's code is generated
from), so keep other design systems out of it. When a page needs its own, e.g. each visual style
a product offers its users, give it a **token set**: `tokens/<name>.css`, written like
`tokens.css`. Every screen of a page that names the set gets it after `tokens.css`, so its values
override matching names and add new ones, as variables and as Tailwind utilities
(`--campo-sage` → `bg-campo-sage`).

- Create the file, then `create_page({ name, tokens: ["campo"] })` or
  `update_page({ page, tokens: ["campo"] })`. One screen can use other sets with
  `create_screen`/`update_screen({ tokens })`: `[]` gives it tokens.css only (e.g. a board that
  documents a set in the product's own chrome), and `update_screen({ tokens: null })` returns it
  to its page's.
- `get_tokens` lists the sets and where they are used; `get_tokens({ set: "campo" })` shows one.
- Inside a set's pages, use its tokens like any others: no raw colour codes.

## Components

There is no component runtime: a component is markup with a name.

- Where it is defined: `data-component-def="Button/Primary"`, usually on a "Components" screen
  that shows every variant.
- Where it is used: the same markup with `data-component="Button/Primary"` on its root.
- `list_components` lists them with where they are defined and how often they are used;
  `get_component` returns the markup to copy.
- Changing a component means changing its definition **and** every use: search the screens for
  `data-component="Button/Primary"`.

## Frames for each platform

| Target | Frame | Notes |
| --- | --- | --- |
| iPhone | 402 × 874 (16/17 Pro), 393 × 852 | Status bar 62 tall (time 9:41), home indicator area 34 at the bottom. Large title 34, body 17, tab bar 83 including the safe area. Touch targets ≥ 44. |
| Android | 412 × 917 | Status bar 32, gesture bar 24. Material 3: top app bar 64, body 14–16, touch targets ≥ 48. |
| iPad | 820 × 1180 | Split views and sidebars, not stretched phone layouts. |
| Web, desktop | 1440 × 900 (or fit content) | Content max width ~1200, generous whitespace. |
| Web, mobile | 390 × 844 (or fit content) | |

Name screens `<Area> — <State> · <width>` (e.g. `Checkout — Payment failed · 402`) so the canvas
reads like a map. Put a screen's states and breakpoints next to each other (`near`).

## Quality bar

Before you call a screen done:

- **Real content.** Realistic names, numbers, dates and copy in the product's language. No lorem
  ipsum, no "Item 1".
- **Hierarchy.** One clear primary action per screen; type scale steps that are visibly
  different; secondary information visibly secondary.
- **Spacing.** On the token scale (multiples of 4); related things closer than unrelated ones;
  consistent padding inside similar containers.
- **Alignment.** Shared left edges; numbers right-aligned in tables; icons optically centred
  with their labels.
- **Contrast.** Body text ≥ 4.5:1 against its background, in every theme.
- **States.** Empty, loading, error and long-content versions of screens that have them, as
  separate screens next to the main one.
- **Edges.** Long names, large numbers and translations must not break the layout; the
  screenshot report must be clean.
- **Platform.** iOS screens look like iOS (navigation bars, sheets, SF-like type), Android like
  Material, web like the web. Follow the existing screens of the project first.

## Handing off to code

A screen is a precise spec, not production code. When implementing it (SwiftUI, Compose,
React, …), read the screen file for exact values and the screenshot for intent, map tokens
one-to-one to the codebase's theme, and build with the codebase's own components.
