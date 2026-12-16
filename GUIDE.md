# Designing with Flechita

Flechita keeps a product's designs in its repository, as a `.flechita` document: a folder of plain
files, one HTML file per screen, grouped into pages. The user reviews them in the Flechita viewer,
an infinite canvas that updates live as you write. You design by writing those files and
checking them with screenshots. There is no hidden state: what is in the files is the design.

```
design/app.flechita/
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
   existing screens directly in their files (`<document>.flechita/screens/<page>/*.html`) with your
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
5. **"This" and "the selected one".** When the user points at something, call `get_selection`.
   Check the document, screen ID, element selector and markup. A screen can be selected
   without an element. If the user asked for a label change, preserve the element’s
   `data-id`, its `data-goto` destination and transition. Use `compare_screen` to check the
   visible change. If the screen belongs to a flow, check the path with `list_flows`.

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

## Prototypes (click-through flows)

Only when the user asks for a flow to click through, a prototype, or to compare ways through a
task: the viewer's Play mode shows screens full screen and follows links between them.

- **Links live in the screens.** On the element a person would tap, add
  `data-goto="<screen id>"` (a screen's short id from `list_screens`; a name works too, but an id
  survives renames). `data-goto="back"` returns to the previous screen: use it for Back, Close,
  Cancel, Not now, and a sheet's dimmed background. Put it on the whole tappable element (the
  button, the row), not on its label.
- **Transitions** (optional, on the same element): `data-transition="dissolve"` (default),
  `"push"` (navigation stack), `"slide"` (over, from the right), `"slide-up"` (a modal), `"none"`.
  Going back plays the one that came in, reversed.
- **A flow is a named start.** `save_flow({ name, start, description })` names where it begins;
  everything reachable through links from there is the flow. Name competing options so they read
  as a choice ("Option A — Plan first", "Option B — Try first") and describe what each tries in
  one line. Several flows can share screens.
- **States are screens.** A spinner that finishes, a sheet that opens, a toggle that flips: make
  each state its own screen (`duplicate_screen`) and link them. Something that happens on its own
  (a loading screen) links on from its main area, so a click moves past it.
- **Check it.** `save_flow` and `list_flows` list each screen the flow reaches and where it links,
  broken links and the ends (screens with no way on). `screenshot` reports a `data-goto` that names
  no screen. Then `play_flow({ flow })` opens it for the user; leave links nobody asked for out.

## What changed

**Check the worktree first.** Screen and element IDs repeat across checkouts. Use
`get_selection` to confirm the document path when the user points to something. If
it belongs to a different worktree than the one the user asked for, resolve that
before editing. Pass the intended document's absolute path as `document`. Existing
`.easel` packages work in place. Keep their folder name and header format.

- Use `list_changes` in that document for uncommitted edits and local versions
  Flechita observed. Pass `all: true` to include screens with only Git history.
- Pass a version from that list to `compare_screen`. It returns an image with
  changed areas boxed. Check `data-goto` and transitions separately.
- Use `restore_version` only when asked. It preserves the version it replaces.

The user can compare a branch with the merge base or their own copy under
**Changes → Other worktrees**. The desktop and full browser viewer offer
**Side by side**, **Swipe** and **Highlight**. Name the branch and the version
you checked so the user can reproduce the comparison.

Local versions live in Flechita's cache. When the user asks to free disk space,
use `cache_status` and `clear_cache` (try `dry_run` first) rather than deleting files: clearing
thumbnails or unused documents never removes the version history of a document that exists.

When you finish a piece of work, summarise it from `list_changes`: which screens you added or
changed, on which pages.

## Screen files

```html
<!-- flechita {"id":"k3f9a2","name":"Checkout · 402","x":1200,"y":0,"width":402,"height":874} -->
<div data-name="Checkout" class="flex flex-col bg-background text-foreground font-sans" style="height:874px">
  ...
</div>
```

- The first line is the screen's header (id, name, canvas position, frame size, and `device` for a
  phone app). The tools write it;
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
  from width/height, the colour from `color`. [Lucide](https://lucide.dev) for the web; find
  them with `search_icons`. It also finds the brand logos Lucide dropped in 1.0 (`github`,
  `slack`, `chrome`…), kept for pen.dev files; a logo not among them needs an inline `<svg>`.
  Phone apps use their platform's set instead: `sf:` (SF Symbols) on iOS, `material:` (Material
  Symbols) on Android, see "Phone apps".
- Images: files in the document (`assets/hero.jpg`) or next to it (`../assets/hero.jpg`), or
  `https://` URLs. Paths start at the document's folder wherever the screen's file sits, so
  `../assets/hero.jpg` in `design/x.flechita/screens/app/a.html` is `design/assets/hero.jpg`. Use `<img class="object-cover">` or a `background-image`. Never invent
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
| iPhone | `device: "iphone-17-pro"` (402 × 874); also `iphone-17`, `iphone-17-pro-max` (440 × 956), `iphone-air` (420 × 912) | See "Phone apps". |
| Android | `device: "pixel-9"` (412 × 923) | See "Phone apps". |
| iPad | 820 × 1180 | Split views and sidebars, not stretched phone layouts. |
| Web, desktop | 1440 × 900 (or fit content) | Content max width ~1200, generous whitespace. |
| Web, mobile | 390 × 844 (or fit content) | |

Name screens `<Area> — <State> · <width>` (e.g. `Checkout — Payment failed · 402`) so the canvas
reads like a map. Put a screen's states and breakpoints next to each other (`near`).

## Phone apps (iOS and Android)

Give every screen of a native app a **device**: `create_screen({ device: "iphone-17-pro" })` or
`update_screen({ device })`. It is saved in the header (`"device":"iphone-17-pro"`) and does
three things:

- **Flechita draws the system chrome** over the screen: on iPhone the status bar (9:41, signal,
  Wi-Fi, battery), the Dynamic Island and the home indicator; on Android the status bar, the
  camera punch hole and the gesture bar. Never draw these yourself: your markup is only what the
  app draws. The status bar's content is black on light screens and white in dark mode; set
  `data-status-bar="light"` (white) or `"dark"` on the root when the screen's top says
  otherwise (a dark hero, a photo), or `"hidden"` for full-screen media.
- **Safe areas** are variables and Tailwind spacing: `var(--safe-top)` / `pt-safe-top`,
  `var(--safe-bottom)` / `pb-safe-bottom` (iPhone 62 top, 68 on Air, 34 bottom; Pixel 54 and
  24). Backgrounds run edge to edge, under the bars; text and controls start below the top
  safe area and end above the bottom one. A bar at the bottom (tab bar, navigation bar) pads
  its content with `pb-safe-bottom` so its background fills to the edge.
- **The screenshot report checks the platform's guidelines**: text or controls under the status
  bar or the home indicator, touch targets under 44 × 44 pt (iOS) or 48 × 48 dp (Android),
  text under 11, and Lucide icons where the platform's own belong. Something placed in a safe
  area on purpose (a full-bleed photo's caption) takes `data-ignore-safe-area`.

**Icons.** Use the platform's own set, so the build uses the system's icons:

- iOS: SF Symbols, `<i data-icon="sf:chevron.backward" data-weight="semibold" class="size-5">`.
  Find names with `search_icons({ query, set: "sf" })`; `.fill` names are filled (tab bars use
  filled for the selected tab). Match the weight to the text beside the symbol (`regular` in
  body text, `semibold` in navigation bars). They are read from this Mac's own SF Symbols, so
  only macOS renders them. On Windows use Lucide equivalents such as `lucide:chevron-left`.
- Android: Material Symbols, `<i data-icon="material:arrow_back" class="size-6">`, Outlined (the
  default); `material:home-fill` is filled (the selected navigation item);
  `material-rounded:` and `material-sharp:` are the other styles, one style per app. Find names
  with `search_icons({ query, set: "material" })`. 24 dp is the standard size.

**Type.** `font-system` (`var(--font-system)`) is the platform's font: SF Pro on iOS, Roboto on
Android. Use it unless the product has its own typeface in its tokens.

**iOS (Apple's Human Interface Guidelines).**

- Type: Large Title 34 bold, Title 1 28, Title 2 22, Title 3 20, Headline 17 semibold, Body 17,
  Callout 16, Subheadline 15, Footnote 13, Caption 12 and 11. Body is 17, not 14 or 16.
- Navigation bar: 44 tall below the status bar; back is `sf:chevron.backward` (semibold) with
  the previous screen's title, in the tint colour. Top-level screens use a large title (34
  bold) under the bar that collapses into it on scroll.
- Tab bar: 2 to 5 items, a symbol over a 10 pt label, 49 tall plus the bottom safe area; the
  selected tab in the tint colour with the `.fill` symbol. Hierarchy goes in navigation, not in
  more tabs.
- Lists: inset grouped sections (rounded 10–12, 16 from the edges) on the grouped background;
  rows at least 44 tall, separators inset to the text, `sf:chevron.forward` (tertiary colour)
  on rows that open something.
- Margins 16 (20 on Max-size phones). Sheets come up from the bottom with a grabber and rounded
  top corners; alerts are for decisions only; the primary action of a screen is often in the
  navigation bar (Done, Save) rather than a big button.
- Colours: system backgrounds (white / #F2F2F7 grouped; black / #1C1C1E in dark mode), labels at
  full, 60%, 30% and 18% opacity for primary to quaternary, one tint colour for everything
  tappable. Every screen in light and dark.

**Android (Material 3).**

- Type scale: Display 57/45/36, Headline 32/28/24, Title 22/16/14, Body 16/14/12, Label
  14/12/11. Body is 14–16.
- Top app bar: 64 tall below the status bar (small), or medium (112) and large (152) with the
  title below; navigation icon `material:arrow_back` in a 48 touch target, actions on the right.
- Navigation bar: 3 to 5 destinations, 80 tall plus the gesture bar; each a 24 dp icon over a
  12 label, the selected one in a pill (64 × 32 indicator, secondary container colour) with its
  filled icon.
- Floating action button: 56 × 56 (16 radius) bottom right, 16 from the edges, for the screen's
  primary action; extended FAB with a label when there is room.
- Surfaces from tonal colour roles (surface, surface container, primary container…) rather than
  shadows; corner radii 4/8/12/16/28 by component size; cards 12. Margins 16; list items 56,
  72 or 88 tall.
- Every screen in light and dark (dynamic colour is the user's wallpaper on device, so tokens
  should hold up with any primary).

Design iOS and Android separately when the user wants both: same content and flow, each
platform's own navigation, controls and icons. Put them on separate pages, or side by side
with names ending `· iOS` and `· Android`.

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
- **Platform.** iOS screens look like iOS and Android like Material 3 (see "Phone apps"), with
  a `device` and the platform's icons; web looks like the web. Follow the existing screens of the
  project first.

## Handing off to code

A screen is a precise spec, not production code. When implementing it (SwiftUI, Compose,
React, …), read the screen file for exact values and the screenshot for intent, map tokens
one-to-one to the codebase's theme, and build with the codebase's own components.

For a phone screen (a `device` in its header):

- The status bar, Dynamic Island, camera, home indicator and gesture bar are the system's: do
  not build them. `data-status-bar` on the root is the status bar style to set
  (`light` = light content: `.preferredColorScheme(.dark)` / `.toolbarColorScheme`, or
  `SystemBarStyle.dark` in `enableEdgeToEdge`).
- `var(--safe-top)`, `pt-safe-top`, `pb-safe-bottom` mean the system's safe area insets, not
  fixed numbers: SwiftUI's safe area (`.safeAreaInset`, `.ignoresSafeArea()` for backgrounds
  that run under the bars), Compose's `WindowInsets.safeDrawing` / `Scaffold` padding.
- `sf:NAME` is an SF Symbol: `Image(systemName: "NAME")` with `.fontWeight(...)` from
  `data-weight`; in UIKit `UIImage(systemName:)`. `material:NAME` is a Material Symbol:
  `Icons.Outlined.<Name>` in Compose (`material-rounded:` → `Icons.Rounded`, `-fill` →
  `Icons.Filled`), or the symbol's vector drawable. In React Native / Expo, `expo-symbols`
  (`SymbolView name="NAME"`) on iOS and `@expo/vector-icons` MaterialIcons on Android.
- `font-system` is the platform font: use the system font (`.body`, `MaterialTheme.typography`),
  not a bundled copy. Text sizes map to the platform's text styles (17 → `.body`, 34 bold →
  `.largeTitle`; 16 → `bodyLarge`, 22 → `titleLarge`) so Dynamic Type and font scaling work.
- Navigation bars, tab bars, lists, sheets and top app bars are the platform's components
  (`NavigationStack`, `TabView`, `List`; `TopAppBar`, `NavigationBar`, `ListItem`), not custom
  views drawn to look like them.
