# mtg-client — engineering standards

Angular 17 (standalone components, NgRx) client for the MTG deck builder. The API
lives in the sibling `MtgEngine` repo. These rules keep new code from
re-introducing the debt we deliberately cleaned up. When a rule below and the
surrounding code disagree, the rule wins — fix the code, don't copy it.

## Build / run gotchas (read first)

- Dev server `http://localhost:4200` (`ng serve`), API `https://localhost:7001`.
- Unit tests: `ng test --watch=false --browsers=ChromeHeadless` (701+ specs).
- **Stale Karma/node processes** cause "Found 1 load error" / port 9876 conflicts.
  Kill node processes older than ~2 min under this repo before re-running.
- **Dependabot** (`.github/dependabot.yml`) opens weekly grouped npm PRs but never
  an Angular major: those go through `ng update`. TypeScript and zone.js stay inside
  the ranges Angular 17 accepts (`>=5.2 <5.5`, `~0.14`); move them with the upgrade.
- The e2e/characterization scripts run through Selenium with
  `NODE_PATH=c:/Users/John/Documents/Projects/mtg-client/e2e/node_modules`.

## Mobile is the baseline, not a pass at the end

Every surface in this app is expected to work on a phone, and it is headed for a packaged
build (PWA/Capacitor). "We'll do mobile later" is not a plan, it is a second build of the
same screen. **Design the narrow layout first and let it grow.** A 375 × 667 iPhone SE is
the floor every screen is judged against.

This covers the **whole gamut** — new pages, panels, modals, filter bars, menus, tables,
drag interactions, empty and error states. A feature that works at 1440px is not done.

### The rules

- **Use the vocabulary, never a raw media query.** `styles/_breakpoints.scss`:
  `$bp-phone: 640px`, `$bp-nav: 900px`, `$bp-wide: 1200px`, `$tap-min: 44px`, and
  `@include upto() / from() / touch`.
- **Include the shared treatments; do not re-implement them.** Each of these exists
  because one idea had already drifted into three different-looking copies:
  - `styles/_filter-bar.scss` — top row, collapse pill, active dot, panel, chip grid,
    segmented control
  - `styles/_detail-page.scss` — detail header, back button, and the drawer
    header/title/close that every side panel wears
  - `app-filter-facets` — the facet arrangement (colours + rarities, types, CMC)
  - `filter-chips.component.scss` — chip geometry, the single authority
  - `app-search-input` — the search field
  - `ScrollEdgesDirective` — `can-scroll-left/right` on anything that pans
- **Nothing may overflow the document.** `document.scrollWidth === innerWidth` at 375px.
  A layout wider than the screen is a defect even when it scrolls.
- **Derived layouts reflow; authored layouts pan.** A grid the app computed (visual view's
  CMC columns) reflows to fit — panning it is the wrong idiom, nothing about it is the
  user's. A layout the user arranged and saved (free view) keeps its geometry and pans,
  with a faded edge so it reads as more board rather than a clipped one.
- **Fill the width.** A container that stops short of the edge reads as broken. Watch for
  a column layout's `max-width` cap surviving into its stacked variant, and prefer
  `repeat(auto-fit, minmax(<size>, 1fr))` over fixed widths + wrap.
- **Text that will not fit shrinks, then pans.** Ellipsis is the last resort — "Kodama of
  the…" on every row is not a list. Give the text the width first (move the badge, drop
  the caption), then a smaller size, then a horizontal pan.
- **A caption whose control already says the word goes** (Format, Tags).
- **Side panels are full-screen sheets below `$bp-phone`**, inset under the navbar so nav
  stays reachable, and raised over the page header — a sheet's own `z-index` is spent
  inside its parent's stacking context, so raise the parent (`.detail-body:has(> .is-open)`).
- **Tap targets ≥ `$tap-min`** for anything primary. Density exceptions are deliberate and
  counted by the audit, never accidental.
- **Touch, not hover.** Anything reachable only through `:hover` does not exist in the
  app. Pointer events over mouse events — the deck's drag was mousedown-based and dead on
  touch.

### Verify with captures, not with reasoning

`mtg-client/e2e` drives Chrome mobile emulation and is the evidence for any claim about a
phone layout. Measure the element (`getBoundingClientRect`), then look at the picture.

| script | what it gives |
|---|---|
| `shoot.js` | every route × device, plus the overflow audit |
| `shoot-states.js` | modals, filter panels, tab states |
| `shoot-deck-states.js` | each deck view and each drawer |
| `shoot-flow.js` | the deck/collection build flows, step by step |
| `verify-same.js` | pixel-diffs the shared filter block across all four hosts — stays at 0 |
| `sheet.js` | builds the contact sheet from all of the above |
| `compare-desktop.js` | captures a page at 1280 from whichever port you point it at |
| `pixdiff.js` | pixel-diffs two captures, with the rows the difference is in |
| `crop.js` | trims a tall element capture so it can actually be looked at |

### Visual snapshots

`npm run test:visual` (Playwright, `playwright.config.ts`, tests in `playwright/`) photographs
the top 12 routes — `/`, `/login`, `/register`, `/settings`, `/kb`, the three community tabs,
`/tools`, `/tools/life-counter`, and signed-in `/collection` and `/deck` — on every project:
se-375, fold-344, android-412, ipad-744, phone-landscape, desktop-1280, desktop-1920, plus
reduced-motion and forced-colors at the 375 floor. It starts
its own `ng serve` on `PW_PORT` (default 4280) and needs no API: every `/api` call is
answered from `playwright/fixtures`, and a call with no fixture **fails the test and names
the URL**. Other hosts are blocked; their images become one placeholder PNG. The clock is
fixed, so relative dates do not drift. Comparison is strict: `maxDiffPixels: 0` and a
per-pixel `threshold` of 0.02, so a 1 px shift, a hidden element and a colour or contrast change
of more than about 5/255 all fail. (Playwright's default threshold, 0.2, lets a grey shift of
about 52/255 through. 0 is flaky, because of Chromium's gradient dithering.)

Before the shot, `repaintPage` (`playwright/support/repaint-page.ts`) hides the settled page,
photographs it hidden, and shows it again. Chromium keeps a tile from its first raster until
something on it changes, and on commanders that first raster happens during the intro fade,
the image decodes and the resize, so rounded card corners and mana-pip shadows came out a few
levels different from run to run (MtgEngine#215). A flaky route is a stale tile until proven
otherwise: never fix one with a mask or a looser threshold.

**The CI job is advisory until `visual` is a required status check** on the master ruleset
(a repository setting). Until then a red `visual` does not block a merge; read it.

- **Changed a screen on purpose?** `npm run test:visual:update`, then look at every PNG
  that changed before you commit it. A baseline is a claim about what the screen should
  look like; an error state or spinner in one is a defect.
- **Baselines are per platform** (`playwright/snapshots/<platform>/<project>/`). Fonts are
  the system stack, so Windows and Linux render differently. Commit the `win32` set from
  your machine; the `linux` set comes from CI — the `visual` job uploads the snapshot dir
  and `test-results/` when it fails, so a missing Linux baseline is collected from the
  `playwright-results` artifact and committed.
- **New endpoint on a snapshotted route?** Add its answer to the table in
  `playwright/support/mock-api.ts`, shaped from the DTO in `src/app/models`.

It does not yet replace the Selenium harness above. Retiring `e2e/` needs parity on: the
overflow audit and the tap-target ratchet (`tools/check-ui-audit.js` over `shoot.js`
results), the `verify-same.js` pixel diff of the shared filter block across hosts, the state
captures (`shoot-states.js`, `shoot-deck-states.js` — modals, drawers, panels, deck views),
and the step-by-step flows (`shoot-flow.js`).

**Narrow-first is not narrow-only.** A phone rule that escapes its media query is a desktop
regression, and this repo has shipped several: a filter block pinned to 302px at every
width, a card grid stacked on a 1258px bar. Before claiming a responsive change is done,
diff the desktop against the last commit — `git worktree add ../mtg-client-head HEAD
--detach`, serve it on another port, then `compare-desktop.js` both and `pixdiff.js` the
pair. Zero differing pixels is the bar, and it is reachable.

Chrome emulation is exact for Android and indicative for iPhone: `100dvh`, safe-area
insets, focus auto-zoom and `backdrop-filter` still need a real device before the packaged
build ships.

### Traps this codebase has already paid for

- **No backticks inside the template literal of a component's `styles` array** — one in a CSS comment
  terminates the string, the build fails, and the dev server keeps serving its last good
  bundle, so the app looks unchanged and nothing on screen says why. If an edit "does
  nothing", read the dev server log before theorising.
- A component's inner elements are unreachable from a host stylesheet (view
  encapsulation). Let the component take a size from its host rather than reaching in.
- `min-width` beats `max-width` — a fixed `min-width` ignores `max-width: 96vw`.
- `container-type: size` collapses a stacked child to 0 × 0.
- A `flex: 1` spacer keeps `order: 0`, so it lands first when the row wraps.
- Content projected through `ng-content` keeps the *projecting* page's encapsulation, so
  the receiving component's scoped styles never reach it.
- **`*ngFor` without `trackBy` destroys the child component on every state change.** Stores
  and signal services here hand back a *new* object per change, which is the identity ngFor
  tracks by, so the row is torn down and rebuilt rather than re-bound — and everything the
  child held itself goes with it: timers, animation state, in-progress input. The bindings
  keep working, which is what makes it invisible. The life counter's panels lost their
  gain/loss animation and their hold-to-repeat this way, while the life total updated
  perfectly. If a child "resets itself" whenever its parent's data changes, look here first.
- **A hub call is positional, and the server will not fill in what you leave off.** SignalR does
  not apply a C# default for an argument the client omitted, so a hub method that grew a fifth
  parameter stopped accepting the four the board was sending. Every cast failed with `Failed to
  invoke 'CastSpell' due to an error on the server` — no refusal banner, nothing in the game log,
  the card just stayed in hand. Send every argument the hub declares, `null` included;
  `signalr.service.spec.ts` counts them.
- **A selector that names nothing reads exactly like a page with nothing on it.** `e2e/helpers/
  board-driver.js` spoke a `gb-*` vocabulary — `.gb-root`, `.gb-hand .gb-card-name`,
  `.gb-field-half:last-child` — that the board stopped rendering long ago. Every read came back
  empty, every script that used it timed out on `.gb-root`, and nothing anywhere said the
  selectors were wrong. The board it was pointed at was fine the whole time. When a harness
  reports an empty board, re-find one selector by hand before believing it.
- **The navbar's Tailwind classes are decorative; `navbar.component.scss` is the authority.**
  The template says `gap-8 px-3`, and the stylesheet independently sets `gap: 32px` and
  `padding: 6px 12px` on the same elements. Editing the classes changes nothing on screen
  and the DOM will happily show you the class you just wrote. Check `getComputedStyle`
  before believing a spacing change landed.

## Design direction — the UI skills are part of the standard

The app should feel modern, responsive and native on a phone, and never look like a
template. These skills are how every UI change gets there. They are a standing rule,
not a suggestion: every UI change uses them, and the PR says which ones ran and what
each one found.

**Prototype and plan before you implement.** An issue that changes what a screen looks
like or how it behaves gets, before any production code:

1. **A brief.** `/impeccable shape` runs the discovery questions. Write `design-taste-frontend`'s
   one-line Design Read and its three dials (variance, motion, density) under it.
2. **A prototype** of the changed states at 375 × 667 and 1280 × 800. Build it from the
   real components and tokens, in a throwaway branch or `docs/prototypes/`. Wireframes
   drawn from scratch do not count.
3. **A plan.** Name the components and styles reused from the shared vocabulary (above),
   anything new and why two surfaces need it, the states (empty, loading, error,
   worst-case data), motion, and accessibility. Post the plan and the prototype captures on
   the issue before you implement.

**Which skill at which stage.** `/ui-build` (building) and `/ui-design` (reviewing/fixing)
set the order. Each one loads the skills below at the right stage.

| Stage | Skills |
|---|---|
| Brief and direction | `impeccable` (shape, the craft floor, the anti-slop refusals), `ux-designer` (heuristics, WCAG 2.2 AA, decision trees), `design-taste-frontend` (Design Read, dials, the AI tells), `frontend-design` |
| Stack rules and data | `ui-ux-pro-max`: `py -3 -I scripts/search.py "<one outcome>" --stack angular` and `--domain ux`. It recommends; the rules in this file win. |
| Motion and feel | `emil-design-eng`, `animate`, `apple-design` (sheets, drag, springs), `mobile-native` (100dvh, tap highlight, input zoom, safe areas) |
| Before the PR | `break-ui` (worst-case data), `fixing-accessibility`, `baseline-ui`, `review-animations`, `fixing-motion-performance`, `/impeccable polish` |
| Read-only audits | `improve-ui`, `find-animation-opportunities`, `improve-animations` |

**Conflict order:** the issue's brief, then this file and the mobile rules above, then
impeccable's direction, then ux-designer's numbers, then the other skills. Emil leads on
any motion decision.

**The bar every UI PR states with evidence:** WCAG 2.2 AA (contrast, 44 px targets,
visible focus, keyboard, labels, reduced motion); no overflow at 375 px; captures at both
sizes, inspected; the worst-case data pass; no new one-off component where a shared one
exists.

## Controls, motion and card assets — one system

Set by the collection page redesign (Djester808/MtgEngine#364,
prototype https://claude.ai/artifact/HVVYGusRyqhbDH2xtVceLG, board 4). The collection
page used four button sizes at once: 26 px pills, 36–44 px header buttons, borderless
text links, and 22 px steppers. Every new or changed control follows this section.

### Controls

Use tokens, never literal values. The values marked *new* do not exist yet; the collection
redesign adds them to `global.scss`. Until then, match the value.

| Token | Desktop | Phone (`upto($bp-phone)`) |
|---|---|---|
| `--ctl-h` *new* | 36 px | 44 px (`$tap-min`) |
| `--ctl-radius` *new* | 8 px | 8 px |
| Surface | `--bg-raised` (#1b1b1f), hover #26262c *new* `--ctl-hover` | same |
| Border | 1 px #34343c *new* `--ctl-border`, hover #4a4a54 | same |
| Popover / menu surface | #16161a, radius 12, shadow `0 16px 40px rgba(0,0,0,.55)` | sheet instead |
| Accent | `--accent` (#b800e0), hover #c71ff0, text `--on-accent` | same |
| Label | 600 13 px `--font-body` | 600 14 px |

- **Every button, select, segmented control, switch, input and stepper is `--ctl-h` tall.**
  Density exceptions follow the tap-target rule above and are counted.
- **Button variants:** default, primary (accent fill), danger (`--red-accent`), and quiet
  (text only). Quiet is allowed only inside a popover, sheet or dialog, never as the action
  in a bar. A borderless link was the reason "Move to…" in the select bar read as nothing.
- **Every control draws every state:**
  - hover, for hover-capable pointers only (`@media (hover: hover)`)
  - `:focus-visible`: a 2 px `--focus` outline with a 2 px offset
  - pressed: scale .97
  - on, with `aria-pressed` or `aria-checked`
  - disabled: 40 % opacity, with the reason in a tooltip
  - loading: a spinner replaces the icon and the width is kept
- **Segmented control:** an accent thumb slides under the chosen option.
- **Switch:** 40×24 with a knob that slides 16 px.
- **Select:** a custom caret, at the same height and border as a button.
- **Every action names itself.** No unlabelled "⋯" and no icon-only buttons in a header or
  bar. The one exception is an icon toggle with an accessible name, such as hide value.

### Motion

Emil Kowalski's rules apply:
- UI motion stays under 300 ms.
- Ease-out is `cubic-bezier(.23,1,.32,1)` (*new* `--ease-out`). Sheets use
  `cubic-bezier(.32,.72,0,1)` (*new* `--ease-drawer`).
- Only `transform` and `opacity` animate.
- Nothing scales from 0.
- Popovers grow from their trigger.

| Element | Effect | Duration |
|---|---|---|
| Any press | scale .97 | 100 ms |
| Hover colour | background, border | 150 ms |
| Popover / menu | fade + scale .98→1 from the trigger | 150 ms in, 100 ms out |
| Dialog | fade + rise 8 px + scale .97→1 | 200 ms |
| Bottom sheet | slide up (`--ease-drawer`) | 300 ms |
| Backdrop | fade, linear | 200 ms |
| Segmented thumb / switch knob | translateX | 220 / 200 ms |
| Sort direction arrow | rotate 180° | 220 ms |
| Filter token | pop in | 200 ms |
| Selection checkbox | fade + scale .8→1, tick draws | 150 / 180 ms |
| Selection bar | rise from the bottom | 280 ms |
| Card added | accent ring pulse | 700 ms |
| Tile hover | lift 3 px + shadow | 200 ms |

- **Never animate** typing, filter results re-rendering, paging, or a repeated keyboard
  action.
- **`prefers-reduced-motion: reduce`:** every transform becomes an instant change. Only
  opacity fades of 100 ms or less stay.

### Patterns

- **One command bar over stacked control rows.** The bar holds
  `[search with Aa / ab / .* toggles] [Filters (n)] [View: Grid · Name ↑] [Select]`.
  - Filters and View open a popover on desktop and a sheet on a phone.
  - The View button shows a live summary of the current view.
  - Applied filters appear as removable 28 px tokens in one row, ending in "Clear all".
    The row shows only while a filter is on.
- **Selection must look like it can do something:**
  - visible checkboxes and a 3 px accent ring on each selected card
  - a bottom bar with the count, "Select all N on this page", "Clear", the actions as real
    buttons, and "Done"
  - an undo banner after every bulk action
  - a selection that never includes cards the filters hide
- **Phone:**
  - The header title is a button that opens a sheet with the object's secondary actions
    (value, insights, import, export, cover).
  - The main controls are a row of equal 44 px buttons.
  - A full-height Filters sheet has a sticky footer button, "Show N cards", with the
    plural correct.
  - A tap on a tile opens `app-tile-qty-sheet`.

### A prototype is a layout sketch, never a pixel spec

Design prototypes, such as canvas boards and HTML mockups, draw cards as coloured blocks
and leave icons out. They show **where controls go and how they behave**. An earlier
redesign was built from a prototype as if it were the finished look, and the page lost its
card images and symbols. So:

- **Build the layout and behaviour the prototype shows.** Everything it simplifies keeps the
  shipped component, unchanged:
  - `app-card-tile` with `tileImage()`, the flip button, `is-foil` and the `qty-pill`
    badges
  - `app-mana-cost`
  - `app-set-icon`
  - the mana-font chips in `app-filter-chips`
  - Bootstrap Icons (`bi bi-*`)
- **Before and after captures of the same data show the same card images, mana symbols and
  set symbols.** A coloured block where a card was is a regression, whatever the prototype
  drew.
- An issue built from a prototype says which parts are sketch and which parts are spec.

### Card assets — always the real ones

- **Card images:** every tile and list row shows the card's own image, as `tileImage()`
  does.
- **Mana costs and colour chips:** mana-font, the way `app-mana-cost` uses it:
  `<i class="ms ms-cost ms-shadow ms-g">`. Never coloured dots or letters.
- **Set symbols:** `app-set-icon`, the Scryfall SVG with `invert(88%)` at 1.45em, beside the
  set code.

## Knowledge docs — they live in the API repo, read them there

This file loads automatically every session; the API's knowledge docs do not, and they
are **not duplicated here on purpose** — a second copy drifts and the two halves start
disagreeing. Open the original in the sibling `MtgEngine` repo:

- **`MtgEngine/MtgEngine.Api/Knowledge/commander-doctrine.md`** — the deck-building
  standard every AI pass reasons from. Read it before building or changing any UI that
  displays AI suggestions, synergy scores, or deck advice, so the wording on screen
  matches the doctrine the scores came from.
- **`MtgEngine/CARD_COLLECTION_FEATURE.md`** — collection/deck domain, the DTO shapes
  this client binds to (including `prices`, `priceUsdAtAdd`, and the price-history
  endpoint). Read before changing collection, deck, or price components.
- **`MtgEngine/CLAUDE.md`** — the API's standards, for any cross-repo change.

When a change spans both repos, read the API doc first: the DTO contract is defined
there and mirrored here.

## Which rules here are enforced, and which are on you

The API repo's standards put it exactly right: *an instruction the assistant is asked to
follow is not a control.* This file was read in full, in-session, on the day every rule in
the right-hand column below was broken — three copies of one breakpoint, a second copy of a
scroll-edge listener, six mixins that were never included, and new behaviour with no test.
Everything with a gate held. Everything without one was deferred and then forgotten,
sometimes in the same message that named it.

So: **two commands.** The second needs the app running, which is the only reason it is not
the first.

```bash
npm run verify        # format:check · lint · dead styles · shared treatments · audit
                      # coverage · unit suite · production build
npm run verify:ui     # with 4200 + 7001 up: phone captures, contact sheet, audit ratchet
```

CI (`.github/workflows/ci.yml`) runs every `verify` gate on each pull request and push to
master, scoped to the change, plus `npm audit --omit=dev` at critical. Lint fails on errors and
on any warning past the 14 already on master. The `visual` job runs `npm run test:visual` (below); `verify:ui` needs the API and stays local.

| Rule | What actually stops you |
|---|---|
| Formatting | `prettier/prettier` as a lint **error** |
| No `any`, no unused vars, no negated-async | eslint errors |
| Breakpoints stay in `shared/breakpoints.service.ts` | `no-restricted-syntax` on width `matchMedia` — see below |
| A shared mixin has a caller | `tools/check-dead-styles.js` |
| A shared mixin is **included, not rewritten by hand** | `tools/check-shared-treatments.js` |
| A screen you changed is **registered in the capture harness** | `tools/check-ui-states.js` |
| Overflow, tap targets and cut-off names do not get worse | `tools/check-ui-audit.js` (in `verify:ui`) |
| A **new** file is tested; a **changed** file is tested by *something* | `tools/check-new-coverage.js` |
| Components ≤ 500 lines, complexity ≤ 20 | eslint **warnings** — advisory, and `deck-detail` has been over for a long time |
| Phone layout stays identical across the four hosts | `e2e/verify-same.js` (in `verify:ui`) |
| Desktop does not regress | `compare-desktop.js` + `pixdiff.js` against a HEAD worktree |
| The top 12 routes do not change by accident, at 7 sizes and 2 preferences | `npm run test:visual` (CI job `visual`, advisory until required) |
| **No duplicated logic** | *nothing* — you |
| **Delete unused TypeScript and templates** | *nothing*; the mixin check covers shared SCSS only |

The middle three are new, and they exist because the rules above them were followed and the
rules beside them were not. A whole knowledge base — three list modes, two detail panes, a
full-screen sheet over card text — shipped with zero entries in `shoot-states.js`, so the
phone audit ran and truthfully reported no change. In the same change a centred empty state
and a loading state were written out by hand next to the `empty-state` and `loading-state`
mixins that already existed. Every gate stayed green throughout.

All three ratchet rather than judge. The repo's debt is recorded in `tools/baselines/`
(43 hand-written treatments, 2 unregistered screens) and in `e2e/ui-baseline.json` (100
surfaces, 80 of which carry an undersized tap target; the forum's `a.author-link` is 73×15
and repeats once per post, which is most of the 442 on that route). That is not approval — it is
what was already true, written down, so that only something *new* fails a build. Pay a
line down and re-record with `--update`.

One thing `check-ui-states` deliberately does not accept: an underscore-prefixed script.
`_verify-*.js` and `_diag-*.js` are one-offs — worth keeping, and not coverage, because
they run when someone remembers them. Counting them would let the gate be satisfied by the
exact habit it exists to stop, and on its first test it was.

Note what the coverage gate deliberately does **not** do: it will not demand 60% of a
2,700-line component because you corrected two lines in it. A gate people route around is
worse than no gate. New files meet the floor; changed files only have to be exercised by
something, which still means touching an untested file earns it its first test.

The two rows at the bottom are the ones to be deliberate about, because nothing will tell
you. On duplication in particular, do not expect a tool to help: what shipped twice here
was not a paste but a re-implementation — `el.scrollLeft > 1` in one file and
`el.scrollLeft > 2` in another, different names, different write mechanism, three lines of
overlap. No copy-paste detector sees that.

Two habits that would have caught all of this session's misses:

- **When you write "worth folding in next time" in a report, do it now instead.** That
  sentence was written about the duplicate scroll-edge listener and the copy survived
  another eight commits' worth of work.
- **Before adding a shared vocabulary, count the callers you have today.** Ten mixins were
  written for bars that never arrived; four were used. Write the two you need.

## Change detection — OnPush is the default, and it has a contract

- Components use `ChangeDetectionStrategy.OnPush`. **Every path that mutates
  component state must end in `this.cdr.markForCheck()`** — subscriptions, event
  handlers, timers, pointer callbacks. A view that "doesn't update" is almost
  always a missing `markForCheck()`.
- Pointer/drag listeners registered on `window`/`document` should run outside
  Angular where they fire at rAF frequency, and call `markForCheck()` only when
  state actually changes.

## Template-called getters must be memoized

- Anything a template binds (`getGroups()`, `filteredCards()`, `getDeckStats()`)
  runs on **every** change-detection pass. If it computes, **memoize on the input
  identity** (cache `{deck, board, query, result}` and return `result` when the
  inputs are `===`). Never do sorting/filtering/mapping unmemoized in a getter.

## Logic belongs in services, not components

- Pure/business logic goes in an `@Injectable` service, not the component. See
  `deck/deck-legality.service.ts` and `deck/deck-stats.service.ts` — both are
  pure, memoized by deck identity, and unit-tested independently. Components
  delegate to them.
- **A component over ~600 lines is a smell.** Extract the pure logic to a service
  before adding to it.

## Breakpoints live in one place

- Widths belong to `styles/_breakpoints.scss`. Anything responsive that a stylesheet can
  express, a stylesheet expresses.
- The handful of decisions CSS genuinely cannot make — which of two *parents* a node
  renders under, which array a component is handed, whether a piece of state still means
  anything at this width — read `BreakpointsService` (`shared/breakpoints.service.ts`),
  whose two signals mirror `$bp-phone` and `$bp-nav`. **`window.matchMedia` anywhere else
  is a lint error.**
- Take it by injection rather than reading it statically: that is what lets a spec drive
  the width instead of inheriting whatever the Karma window happens to be.

## Pages that fill the viewport carry `FILLS_VIEWPORT`

Some pages size themselves to the screen instead of scrolling: their host is `height: 100%`
of the shell's scroll area (`main.app-content`), usually with `overflow: hidden`, and they
scroll inside their own panes. Home (card search), the life counter, the collection and
deck lists and workspaces, and sign-in and register are pages like that today.

- **What the flag means.** `data: { fillsViewport: true }` on the route, via the
  `FILLS_VIEWPORT` key in `shared/fills-viewport.ts`, says "this page is exactly one
  viewport tall". `fillsViewport(snapshot)` reads it off the deepest active route.
- **Why it matters.** Anything the shell renders above the router outlet pushes such a page
  down by its own height and puts its bottom edge off screen. The email verification banner
  did this to the life counter's lower seats (176 px on a phone). Shell prompts check the
  flag and stay off flagged pages; the navbar carries the always-visible version of any
  prompt that has to reach every page (the account-control dot and menu entry).
- **When a route needs it.** If the page's host or its outer shell is `height: 100%`, or
  the page centres itself in the full height, flag it. A page that grows with its content
  and lets `main` scroll does not need it.
- **New full-height pages must set it.** `app.routes.spec.ts` pins the flagged set, so
  adding one is a deliberate change to that list too.

## Don't copy-paste — share via a base class or service

- Two components ~90% identical? Extract the shared state/behaviour into an
  abstract base (`components/card-search-base.ts` backs both `HomeComponent` and
  `CardSearchPanelComponent`) or a service, keeping only the genuine differences
  in each. Two near-identical methods in one class → one parameterized helper
  with hooks for the differences (see `startCardReorderDrag` in deck-detail).
- **The second copy is the one to catch, not the third.** Nothing here detects
  duplication, and it does not arrive as an obvious paste: it arrives as the same small
  answer written in three files across three days, each one looking local. Two behaviours
  reached three copies that way — a breakpoint query and a scroll-edge listener — and both
  became `BreakpointsService` and `ScrollEdgesDirective` only after someone went looking.
  Before writing "watch this element and toggle a class", grep for the class name.

## NgRx

- Actions via `createActionGroup`; effects are typed and use the right flattening
  operator on purpose (`concatMap` for ordered writes, `switchMap` for
  latest-wins reads, `mergeMap` only when order truly doesn't matter).
- **Optimistic updates reconcile with a pending counter**, not a boolean: bump a
  per-id counter on dispatch, decrement on success, treat the server value as
  authoritative only when the counter hits 0 (see `deck.reducer` /
  `collection.reducer` `pendingCardUpdates`). This survives overlapping edits.
- Refresh effects that could clobber a newer active selection are guarded with
  `withLatestFrom` + `filter` on the active id.
- The deck and collection stores are **intentionally separate mirrors** — their
  reconcile logic and action sets diverge. Do not fold them behind a generic
  factory; the divergence is real and hiding it costs more than the duplication.

## Server communication

- SSE consumers normalize line endings (`/\r\n?/g` → `\n`), flush the trailing
  frame, and dispatch `AuthActions.logout()` on 401. See
  `services/deck-api.service.ts`.

## Tests must earn their place

A test exists to catch a regression. One that cannot fail, or fails for the wrong reason, is worse than none: it
reports green while the behaviour is broken. A deep review found two of those in MtgEngine#156, recorded in
MtgEngine#172 (they passed on the base because the API's deny-by-default auth returned the same 401).

- **Test real behaviour.** Call the real function, endpoint, service or component through its public surface and
  assert on what a caller or user sees. Fake only the boundary you do not own (network, clock, AI, file system).
  Asserting that a mock returned what it was told, restating the implementation, or only checking that something
  "was called" or "is truthy" does not count.
- **Prove it can fail.** Show every new test red against the base or with the fix reverted, and put the red output
  in the PR. When a test could pass for another reason, assert the specific reason (the error text the user
  sees, the action dispatched, the request that must not be sent).
- **Mutation-resistant.** Changing the code under test must break a test: a flipped condition, a moved boundary,
  a dropped statement, a swapped return value. Run StrykerJS, which is installed and configured here
  (`stryker.config.json`: Karma runner, Angular CLI project, ChromeHeadless). Scope it to the changed lines:
  `npx stryker run --mutate "src/app/x.ts:120-135"`. The range is in lines, one file per range, and cannot be
  combined with a glob; pass several with commas. A bare file path mutates the whole file.
  Report the mutation score of the changed code; kill every surviving mutant with an assertion or explain it.
  This matches the coverage gate above: neither asks you to pay down a whole file for a two-line change.
  - **CI measures it on every pull request.** The `mutation` workflow runs `node tools/mutation/gate.js`
    over the lines the PR adds or edits in `src/**/*.ts` (specs excluded). It fails when that code scores below
    `MUTATION_THRESHOLD` (80%), when the change edits more than `MUTATION_MAX_LINES` source lines, or when
    StrykerJS does not finish in `MUTATION_TIMEOUT_MIN`, and it posts the score and every surviving mutant
    on the PR. Run the same command before you push: `node tools/mutation/gate.js --base origin/master`.
  - **It runs twice, because per-test coverage under-counts here.** With `perTest` coverage StrykerJS runs
    only the specs it saw cover a mutant, and specs that reach the code through async work or a store
    subscription are missed, so mutants they kill come back Survived. The gate reruns the lines of every
    mutant the first pass left alive with `coverageAnalysis: all`. Do the same by hand
    (`--coverageAnalysis all`) before you call a survivor real.
  - **Explain a mutant no test can kill in the code, not in a lower threshold.** For an equivalent mutant
    (it behaves exactly like the original, such as `value < min` → `value <= min` in a clamp), put
    ``// mutation-gate equivalent `value <= min`: <reason>`` on its line or up to three lines above it. Each
    comment excuses one mutant: the nearest one below it whose replacement is that text. Two identical
    mutants need two comments, and every other mutant on the line still runs and counts. Do not reach for
    `// Stryker disable next-line <Mutator>: <reason>` for this: StrykerJS cannot target one mutant, so it
    switches off every mutant of that mutator on the line, killable ones included. Keep it for a line no
    test can reach. On a changed line the comment must open with `Stryker disable next-line` and be the
    only `Stryker disable` on the line; a plain `Stryker disable` runs to the end of the file and fails
    the gate. The gate also fails either comment when it gives no reason,
    fails a change whose every mutant is excused (nothing was measured), and lists every excused mutant
    with its reason on the PR for the reviewer.
  - The threshold is a plain percentage with no floor for small changes: on a six-mutant diff one
    unexplained survivor fails it. That is deliberate. An equivalent mutant costs one comment, and a floor
    would pass exactly the small fix whose test cannot fail, which is what this gate exists to catch.
  - The check is advisory: it is not in the master ruleset's required checks.
- **Worth having around.** One distinct behaviour per test, a name that states it, deterministic and fast, and
  missed if deleted. No duplicate, tautological or framework-only tests (getters, DI wiring, "should create").
  Delete the ones a change makes redundant.

The pre-merge reviewer checks each of these and treats a weak test as a should-fix.

## Before you commit

```bash
npm run verify
```

That is format:check, `ng lint`, the dead-style check, the unit suite and a production
build, in one command so there is nothing to half-remember. Lint **errors** fail it — no
new `any`, unused vars, negated-async or inline `matchMedia`; `*.spec.ts` relaxes `any`.

Then, for what the command cannot see:

- Changed drag/reorder or search behaviour → run the e2e characterization scripts.
- Changed anything responsive → `e2e/verify-same.js`, and diff desktop against a HEAD
  worktree (see the harness table above). A phone rule that escapes its media query is a
  desktop regression and this repo has shipped several.
- Added behaviour → **add a test that fails without your change.** Write it, break the
  code, watch it go red, put the code back. A test that passes both ways is a test of
  nothing, and the suite stays green either way so nothing else will tell you.
- Deleted a caller → grep for what it used. `check-dead-styles.js` covers shared SCSS;
  unused TypeScript and templates are on you.
