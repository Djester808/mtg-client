# mtg-client — engineering standards

Angular 17 (standalone components, NgRx) client for the MTG deck builder. The API
lives in the sibling `MtgEngine` repo. These rules keep new code from
re-introducing the debt we deliberately cleaned up. When a rule below and the
surrounding code disagree, the rule wins — fix the code, don't copy it.

Agents: also read `docs/agents/ui-lessons.md` before you touch a screen. It lists the mistakes earlier reviews found.

## Build / run gotchas (read first)

- Dev server `http://localhost:4200` (`ng serve`), API `https://localhost:7001`.
- Unit tests: `ng test --watch=false --browsers=ChromeHeadless` (701+ specs).
- **Stale Karma/node processes** cause "Found 1 load error" / port 9876 conflicts.
  Kill node processes older than ~2 min under this repo before re-running.
- **One compile per test phase** (process audit P3, MtgEngine#595). A cold `ng test --include`
  or a cold Playwright `ng serve` costs a full compile every run. Pay it once per phase and
  reuse it. Phase = red, then green, for one change.
  - **Karma:** ONE watch-mode run for your specs, left running while you edit (`ng test`
    watches by default; `--watch=false` is the cold single run). Start it from PowerShell, so
    you hold the real Windows PID (Git Bash's `$!` is not one):
    ```powershell
    $k = Start-Process node -PassThru -WindowStyle Hidden -WorkingDirectory <worktree> `
      -ArgumentList 'node_modules/@angular/cli/bin/ng.js','test','--include','<spec>','--include','<spec>' `
      -RedirectStandardOutput <log> -RedirectStandardError <log>.err
    $k.Id   # record it
    ```
    Each save of a `.ts`, `.html` or `.scss` file rebuilds incrementally and reruns every spec
    in `--include`: measured 4 s for an SCSS edit and 8 s for a template edit, against 40-80 s
    cold. Read a result from the log, never from the screen:
    `node -e "const t=require('fs').readFileSync(process.argv[1],'utf8').replace(/\x1b\[[0-9;]*[A-Za-z]/g,'').split(/[\r\n]+/).filter(l=>l.startsWith('TOTAL:'));console.log(t.length,t.at(-1))" <log>`
    prints how many runs have finished and the last one's `TOTAL:` line (`TOTAL: 146 SUCCESS`
    or `TOTAL: 6 FAILED, 140 SUCCESS`; each failed spec and its `Expected …` line are above it
    in the log). Note the count before you save and wait until it goes up by one, or you read
    the previous run. Stop it when the phase ends with `taskkill /PID <pid> /T /F` from
    PowerShell (`/T` takes its Chrome), the PID you recorded and no other.
    Reporters do not change results: `styledFrame` leaves the HTML reporter's jasmine.css out
    of its frames (its `body { overflow-y: scroll }` took 4 px off every frame, MtgEngine#595).
  - **Playwright:** ONE server per phase, many runs against it. All three steps need the same
    `PW_PORT` (your assigned port, never the 4280 default):
    1. `PW_PORT=<port> npm run serve:pw` starts `ng serve` on the port, waits until it answers
       and prints its PID (on stdout; the log path goes to stderr). It refuses a port anything
       else holds. The PID file is `node_modules/.cache/pw-serve/<port>.json`.
    2. `PW_PORT=<port> npx playwright test <specs>`, as often as you like. A source edit
       rebuilds the running server on its own: wait for the rebuild before the next run, and
       never revert styles under it while a run is going.
    3. `PW_PORT=<port> npm run serve:pw:stop` at the end of the phase. It kills that PID's tree
       only, and only after the same check as below; otherwise it kills nothing, clears the
       stale PID file and exits 1. `PW_PORT=<port> node tools/pw-serve.js status` says whether
       the file still names your server.

    `playwright.config.ts` reuses a server only when `PW_PORT` is set, `CI` is not, and the PID
    file passes three live checks: it was written by this worktree (wt-new.sh hands
    `node_modules` on between worktrees), the PID's command line is this worktree's
    `ng.js serve --port <port>`, and that PID is the one listening on the port. With no PID
    file it starts its own `ng serve`, and Playwright fails with "already used" if anything
    else holds the port. A PID file that fails a check stops the run with the reason. So a
    stranger's server, a stale PID that Windows gave to another process, and another
    worktree's server are never photographed. CI never reuses: each visual shard starts its
    own server.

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
  - `app-search-input` — the search field. Any field that draws a glyph over its padding takes
    both from the `search-glyph` mixin (`styles/_detail-page.scss`), so they scale together
  - `title-box` / `title-fit` (`styles/_detail-page.scss`) — a title the reader typed wraps
    between words and shrinks before it cuts, as `drawer-title` does
  - `ScrollEdgesDirective` — `can-scroll-left/right` on anything that pans
- **A one-of-N choice is a radio group, never a row of pressed buttons.** The host is
  `role="radiogroup"` with a name (`aria-labelledby` its label, or `aria-label`); each option
  is `role="radio"` with `aria-checked`, and only the checked option has `tabindex="0"` (the
  rest `-1`). Put `appTabKeys` on the host for the keys: all four arrows move and choose, and
  wrap (the WAI-ARIA APG radio pattern). `aria-pressed` is only for a button that turns on and
  off by itself (Build, Show as table, match case), and an on/off setting with a visible
  label may also be `role="switch"` with `aria-checked`. `ctl-segmented` draws either state.
  MtgEngine#588 and #648 moved every one-of-N host over; do not add another. When choosing
  must not act at once (the cover picker writes the cover), the radios only check, as focus
  moves, and a button beside them acts; Enter on a radio acts too, as it submits a native
  form. Specs read a group with `src/app/testing/radio-group.ts`.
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
- **A side panel lies over the board and reserves scroll room; nothing moves** when it opens or
  closes. `playwright/holds-still.spec.ts` proves it.
- **Side panels are full-screen sheets below `$bp-phone`**, inset under the navbar so nav
  stays reachable, and raised over the page header — a sheet's own `z-index` is spent
  inside its parent's stacking context, so raise the parent.
- **Limits per page** (`playwright/page-limits.spec.ts`, one row per main page):
  - One purple main button.
  - Header buttons: at most 6 on a desktop and 3 on a phone. No two open the same panel and tab.
  - No gap over 40% of a row between two controls, unless they are its left and right groups.
  - No panel over half empty while its content scrolls, is cut or wraps.
  - A heading is at least 14 px, and larger or bolder than the text under it.
  - A higher limit in the spec has its reason beside it; a known fault has its issue.
- **Tap targets ≥ `$tap-min`** for anything primary. Density exceptions are deliberate and
  counted by the audit, never accidental.
- **Touch, not hover.** Anything reachable only through `:hover` does not exist in the
  app. Pointer events over mouse events — the deck's drag was mousedown-based and dead on
  touch.

### Text fields, dropdowns and lists

The owner approved these on 2026-12-23. The mockups are `docs/prototypes/fields-desktop.png` and
`fields-phone.png`. MtgEngine#885 moves the old controls over: new and changed controls follow
the rules now, and a control still on the old look is not a pattern to copy.

**Every field and dropdown**

- In this section "a phone" means below `$bp-phone`, and "a desktop" is anything wider.
- Height `--ctl-h` (44 px on touch and on a phone, else 36 px), radius `--ctl-radius`, fill
  `--bg-raised`. Text 13 px, 16 px on touch, because iPhones zoom the page in on less;
  `--ctl-font-size` gives 14 px on a phone, so it is not enough there. The shared field style is
  `ctl-field` (`styles/_controls.scss`). Until MtgEngine#886 changes it, it still draws the old
  border and focus ring.
- The Decks sort and folder buttons stay 13 px on touch from 640 px, because iOS zooms only text
  fields.
- At rest the border is 1 px `--border-subtle` (3.2:1 on the fill). Hover is lighter,
  `#9a9aa6` in the mockup: MtgEngine#886 adds it as a token. Do not use `--ctl-border-hover`,
  which is darker than this resting border.
- The label sits above the control and stays. A placeholder is an example, never the label. A
  search field may use its icon and an accessible name. A dropdown whose text already names it
  ("Any set") needs no visible label in a bar ("A caption whose control already says the word
  goes"), but keeps an accessible name.
- An error is a red border, an icon and one sentence below that says what to fix. What was typed
  stays.
- Off is 45% opacity with the reason beside it. A value nobody can edit there is plain text, no box.
- Text is never cut off. The control grows with the text size, and a long choice or list name
  wraps. Here this wins over "Text that will not fit shrinks, then pans".

**Text fields**

- In use: one 2 px `--accent` border on the same fill. No second ring, no tint. Forced colours
  use Highlight.
- The open state (`ctl-open-states`) is for buttons only. A field with a list under it never
  wears it.
- On a desktop the width follows the content: a number 88 px, money 120 px, a name or tag 260 px,
  search 480 px at most. This is the exception to "Fill the width". On a phone, search, name and
  tag fields fill the width.
- A clear button shows in a search field once something is typed. Match case, whole word and
  regex sit inside the field on a desktop and in Filters on a phone.

**Dropdowns**

- One component, `app-select-menu`. No native `<select>` and no `<datalist>`.
- The button fits the chosen text up to 240 px, then wraps. Open, it wears the open state and its
  arrow turns.
- On a phone the list is a bottom sheet with a title and a close button.

**Lists: a dropdown's options and a search field's suggestions**

- As wide as the longest row, and at least as wide as a dropdown's button. Suggestions are 280 to
  420 px, and as wide as the field on a phone. A longer name wraps.
- A list wider than its minimum has at most 24 px between the longest name and its details.
  Details line up on the right.
- A list with a find field is at least as wide as that field, at most 260 px.
- Rows are `--ctl-h` high. After 8 and a half rows it scrolls. More than 10 options get a find field on top.
- Border `--ctl-border`, radius `--ctl-popover-radius`, 6 px from its control, above it when there
  is no room below.
- The current choice has a check mark. The row under the pointer or the arrow keys has a grey
  fill, and from the keyboard the focus ring too.
- Suggestions open after the first letter, never on a click or on focus. Arrow Down may open them.
  Escape closes the list and keeps the text.
- Loading, empty and failed are one short line each. Empty offers the next step.

Check a list with one short row and with many long ones, in the open state, on the whole screen.
A test that proves a style was applied does not prove that it looks right: the binder search
passed its test while solid purple (MtgEngine#807), because the test expected purple.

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

`playwright/tile-menu.spec.ts` photographs the open tile menu on `/collection` and `/deck` at
se-375 and desktop-1280 (the other projects skip it): the first tile scrolled up under the header
(the menu must open below) and the last tile at the foot of the list (it must open above), from a
14-tile list `support/long-list.ts` answers in place of the two-tile fixture. Besides the picture it
asserts every row is on screen and hit-testable, so a menu opening under the header fails with a
reason, not only a pixel count (MtgEngine#325).

#### Capture kit — use it before writing a probe

A spec or a capture run imports what it needs from `playwright/support/kit.ts` (MtgEngine#596)
instead of hand-building a harness. `support/capture-kit.spec.ts` is the kit's own test, and
`landscape-cards.spec.ts` and `title-word-break.spec.ts` show it in use.

| helper | what it does |
|---|---|
| `test` | Playwright's `test` with an `api` fixture: the context is isolated from the start, and any `/api` call nobody answered **fails the test at the end**, named. No `noUnansweredApi` to remember. |
| `fonts(page, 'dejavu' \| 'system')` | CI's face for **both** `--font-body` and `--font-display`, through an init script (it holds across `goto`), checked by computed style and that the face is installed. `'system'` takes the override off again; the last call wins |
| `textScale(page, 1 \| 1.6 \| 2)` | the reader's text size, written as `UiPreferencesService` writes it (`--text-scale` and `data-large-text`), checked and settled. Call it once the page is open |
| `ctlHeight(touch, width)` | the height a `--ctl-h` control should have, worked out apart from the token: 44 on touch (`info.project.use.hasTouch`) or below 640 px, else 36. The kit's own spec checks it against the drawn token on every project. Use it instead of writing `44 : 36` into a spec |
| `sweep(page, { widths, scales, height, each })` | every width inside every text size, settled (`settleLayout`) before `each({ width, height, scale, where })` measures. A width may be a whole size: `{ width: 667, height: 375 }` |
| `resize(page, { width, height })` | `page.setViewportSize`, then a wait for the page's `resize` event, 10 s for both. Chromium reports the new `innerWidth` before it sends the event, so a box sized from it could still be the old one (MtgEngine#1056). Playwright gives the call no timeout, and on CI Chromium once never answered it (MtgEngine#611). A stall fails with `resize to W x H: Chromium did not answer in 10000 ms`, a missing event with `...: no resize event in 10000 ms; the page is W x H`. `sweep` resizes through it; **a spec that resizes in its own loop calls `resize`, never `page.setViewportSize`** |
| `capture(page, name, locator?)` | a PNG at `$CAPTURE_DIR/<project>/<name>.png`, only when `CAPTURE_DIR` is set (never on CI) |
| `tokenDump(locator, name?)` | computed font, line height, letter spacing, case, colour, background, padding, border, radius and box of every match; with a name, also `<name>.json` beside the captures, for the token-deep audit table |
| `readInk(page, scope, { skip, pictures })`, `faintInks(inks)` | the WCAG contrast of every text, `bi` icon, field value and placeholder in `scope`, as drawn: through every opacity, over each fill and the worst stop of a gradient, with its size and face. `faintInks` lists the ones under 4.5:1 (3:1 for large text and icons), worst first. A picture's pixels cannot be read from its style: name the layer in `pictures` with the grey to hold the ink over (255 for the lightest art), or the text comes back in `unread`, which a spec must assert is empty. `commander-detail-contrast.spec.ts` (MtgEngine#739) runs it on every state of a page. Do not write another contrast scanner |
| `noHorizontalScroll(page, where, soft?)` | neither the document nor the shell's `main.app-content` (what actually scrolls a page here) scrolls sideways, each measured against its own `clientWidth` (on a touch project `innerWidth` grows with the content and hides the overflow) |
| `noSmallText(page, scope, { where, skip })`, `findSmallText(page, scope, skip?)` | At 100% text, every visible label, field, placeholder, generated label and scaled SVG text must reach 12 px. A `data-may-be-small` exception needs a `may-be-small: <reason>` comment on its line or the three above it, checked by `tools/check-may-truncate.js`. |
| `findCutText`, `findOverlappingText`, `findTextLayout`, `findClippedControls`, `findHorizontalScroll`, `findContrast` | Return findings without stopping at the first failure. `findTextLayout` measures cut and overlapping text together. Pass a dialog selector to `findHorizontalScroll` to include its scrollers and a third argument to skip intentional rails. `findContrast` takes `readInk` options and reports unread backgrounds too. |
| `findInteractions(page, scope, reopen?)` | Hover and focus enabled controls, compare scrollers and check opened surfaces and toggle styles. Supply `reopen` to return to the screen if a control replaces it. |
| `dialogScreen(name)`, `sweepFixtures(page, screen)` | Look up a dialog's host for `openScreen` and supply the additional mock responses used by the sweep. |
| `noClippedControls(page, scope, { skip })` | no button, link, combobox or select in `scope` is cut (content wider than a clipping box) or leaves the screen. `header-controls-clipping.spec.ts` (MtgEngine#575) runs it on the binder and forum headers |
| `noCutText(page, scope, { where, skip })` | no drawn line of text in `scope` runs past the scope's box or the screen or is clipped by a box between it and the scope (an ellipsis, `overflow: hidden`), and no one-line field is narrower than its value or placeholder; the message names each cut text. Passed: an ellipsis the design allows, marked `data-may-truncate` on the clipping box or a box inside it (a title-box name already wrapped as far as its box allows; the mark passes an ellipsis only, never a bare `overflow: hidden` cut; each mark needs a `may-truncate: <reason>` comment on its line or the three above it, and `tools/check-may-truncate.js` lists every mark with its reason in CI and fails one without), `sr-only` text, textareas and fields that draw no text. A `title` tooltip passes nothing: it cannot be read on touch (MtgEngine#687). A box that pans on purpose (a chip rail) clips what is scrolled away: put it in `skip`. `deck-drawer-bodies.spec.ts` (MtgEngine#604) runs it on two drawers |
| `noOverlappingText(page, scope, { where, skip })` | no two lines of text from different nodes in `scope` are drawn over each other (more than 1 px across and a quarter of the shorter line's height); the message names each pair. Only what is drawn counts: the part of a line a clipping box hides (past an ellipsis, or a line under a `line-clamp`) is left out, measured on the box as drawn; a box does not hide `absolute` or `fixed` text positioned out of it |
| `routeFixtures(page, { worstCase })` | answers what a screen calls once in use (preferences, printings, rulings, owned counts, rows, metadata, filter choices, export limits). `worstCase` swaps in long and non-Latin binder and deck names, counts of 0, 1 and 1234, 22 tags and a real double-faced card (Kuja, with Scryfall's image URLs) — the names are in `WORST_CASE` |
| `seedTable(context, seats, rich?, { hues, art })`, `LIFE_TABLE` | a life counter game in progress, written where the app reads it before the page loads; open it with `openRoute(page, context, LIFE_TABLE)`. Rich: seat 1 signed in with three chips, seat 2 out on life, seat 3 out on poison. Lean: seat 1 signed in, nobody out. `hues` sets the seat colours, `art` gives seats a white backdrop picture |
| `openScreen(page, context, 'binder' \| 'binders' \| 'decks')` | `routeFixtures` + `openRoute` for the signed-in screens the dialogs live on |
| `openDialog(page, name)`, `openEveryDialog(page, context, each)` | the main dialogs and sheets (Import cards, Export collection, Filters, View, Card modal, Delete binder, New Collection, New Deck, Import Deck), opened the way a reader opens them, visible and settled; `openEveryDialog` closes each with Escape and checks it went |

`playwright/sweep.spec.ts` checks each main screen and dialog at 375 and 1280 in DejaVu Sans.
`SWEEP_REPORT=<dir>` writes all findings under `<dir>/<project>/<screen>.json`.
Match stable keys in `playwright/sweep-known.ts` with an issue number. When a fix leaves a
match unused, remove the entry or narrow `sizes` to the width still affected.

`settle(page)` waits for every animation and transition on the page; `settle(locator)` for that
element's subtree only. Both count a cancelled one as ended, wait out the reversal that replaces
it, and skip endless animations (a spinner never finishes). Never hand-roll
`Promise.all(getAnimations().map((a) => a.finished))`: it rejects on the first cancelled
transition (MtgEngine#618). A spec still decides its own
projects: touch is `info.project.use.hasTouch`, never a project name. Add a screen, dialog or
worst-case shape to the kit rather than to one spec, and give it a line in `capture-kit.spec.ts`.
For a live API (the Selenium harness in `e2e/`), `e2e/.env.example` lists the env overrides
that keep a run from hitting the import rate limit.

**The CI job is advisory until `visual` is a required status check** on the master ruleset
(a repository setting). Until then a red `visual` does not block a merge; read it.

- **Changed a screen on purpose?** `npm run test:visual:update`, then look at every PNG
  that changed before you commit it. A baseline is a claim about what the screen should
  look like; an error state or spinner in one is a defect.
- **Baselines are per platform** (`playwright/snapshots/<platform>/<project>/`). Fonts are
  the system stack, so Windows and Linux render differently. Commit the `win32` set from
  your machine; the `linux` set comes from CI — each `visual-shard` job (one per project) uploads
  the snapshot dir and `test-results/` when it fails, so a missing Linux baseline is collected from
  that project's `playwright-results-<project>` artifact and committed (for a split project, both
  parts' `playwright-results-<project>-1of3` to `-3of3`).
- **CI runs one runner per project** (MtgEngine#571), three for a project that outgrew one
  (MtgEngine#737, #1164: desktop-1280 and se-375 run as `--shard=1/3` to `--shard=3/3`): the
  thirteen `visual-shard (<name>)` jobs run in
  parallel and the `visual` job aggregates them, so `visual` is still the one check name. The whole
  suite on one runner took about 51 CPU-minutes (27 minutes with two workers) and hit the 30-minute
  limit. A new project in `playwright.config.ts` also needs a line in the shard matrix in
  `.github/workflows/ci.yml`; `visual` fails until it has one, and fails if a split project is
  missing a part. Split a project the same way when its shard passes about 14 minutes: add an
  `include` entry and renumber that project's parts. The 45-minute limit is headroom for a
  slow install, not room for a slow suite. The HTML report is the `playwright-report`
  artifact, merged from the shards' blobs.
- **A draft pull request runs `build-test` only** (MtgEngine#1044). The shards and the mutation
  gate start when it is marked ready. On a draft no check called `visual` exists, so the required
  check reads "Expected"; `tools/ci-workflows.test.js` holds that. `quality-bar` also runs on
  drafts. A ready pull request that is turned back to a draft keeps its earlier `visual` result
  for that commit; a commit pushed to the draft has none.
- **All pushes to master share one concurrency group** (MtgEngine#1050): a newer merge cancels the
  older master run that is still going, and the newest master gets a full run. An older run that
  finishes before the next merge gets a full run too. Do not re-run an old master run
  while a newer one is going: it joins the group and cancels the newer one. A pull request reads
  only its own caches and master's, so the short `master-cache` job fills the npm and Playwright
  caches on every push to master. A burst of merges can cancel that job too; the last run of the
  burst finishes it. The browser key names the runner image (`ubuntu-24.04`):
  change it in both jobs when you change `runs-on`.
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
| A `var(--x)` with no fallback names a property that is **defined somewhere** | `tools/check-undefined-tokens.js` |
| No `color-mix()` in `src/` (iOS 15.0–16.1 drops the whole declaration): use a token, or a fixed `rgb(r g b / n%)` one beside `--scrim-*` | `tools/check-no-color-mix.js` |
| A shared mixin is **included, not rewritten by hand** | `tools/check-shared-treatments.js` |
| A screen you changed is **registered in the capture harness** | `tools/check-ui-states.js` |
| Overflow, tap targets and cut-off names do not get worse | `tools/check-ui-audit.js` (in `verify:ui`) |
| A **new** file is tested; a **changed** file is tested by *something* | `tools/check-new-coverage.js` |
| Components ≤ 500 lines, complexity ≤ 20 | eslint **warnings** — advisory, and `deck-detail` has been over for a long time |
| No new native `<select>`, `<datalist>` or text input without `ctl-field`; the old ones in `tools/baselines/fields.json` only go down (a moved or renamed one is declared in its `moved`, a newly covered screen in its `screens`) | `tools/check-fields.js` |
| Fields, dropdowns and lists on the main screens keep their height, edge, width and row height, and no list opens on a click (375 and 1280; textareas and screens it does not open are yours) | `playwright/field-rules.spec.ts` (in the `visual` job) |
| No new raw width or height `@media` outside `_breakpoints.scss`, `::ng-deep`, `page.setViewportSize` outside the capture kit, hand-written `44 : 36`, `*ngFor` without `trackBy`, or template-called getter or method that filters, sorts, maps, finds or reduces with no memo; the old ones in `tools/baselines/rules.json` only go down (work done in a service, a called function or a `for` loop is yours) | `tools/check-rules.js` |
| The dropdowns the spec opens (375 and 1280; its `NOT_OPENED` ones are yours) are at most 240 px at 100% and 200% text, scroll after 8.5 rows and say loading, empty and failed in one line (not Tag in Filters or Location in the card window, which find through their host: those three lines are skipped). Suggestion lists break these rules today: the spec only holds their rows and missing lines as they are. Nothing stops a pull request adding to the spec's lists of breaks: that is yours | `playwright/written-rules.spec.ts` (in the `visual` job) |
| A pull request body for product code has a line `Mutation: NN%` and no mutation line that says N/A ("pending" only on a draft), and one for a template or style change has a `Skills:` line and a plan link. It reads the words, not whether they are true | `.github/scripts/pr-quality.sh` (the `quality-bar` check) |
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
  (`stryker.config.json`: Karma runner, Angular CLI project, ChromeHeadless), on the lines CI mutates.
  Report the mutation score of the changed code; kill every surviving mutant with an assertion or explain it.
  This matches the coverage gate above: neither asks you to pay down a whole file for a two-line change.
  Do not run `node tools/mutation/gate.js` itself locally: it runs every spec, for hours on a laptop. Do not
  write the config by hand either; let the gate plan it:
  1. `node tools/mutation/gate.js --plan --base origin/master` prints the spans CI will mutate, writes CI's
     pass 1 config with the specs limited to one glob string (every spec in the changed files' folders;
     `--specs "<glob>"` to change it), and prints the command that runs it.
  2. Run that command (`node node_modules/@stryker-mutator/core/bin/stryker.js run .mutation-gate/…`).
  3. `node tools/mutation/gate.js --score` scores the report with CI's arithmetic. If pass 1 left a mutant
     alive, or skipped a static one, it also prints CI's pass 2 command for those mutants; run it, then
     `--score` again.
  - **CI measures it on every pull request.** The `mutation` workflow splits added and edited
    source lines in `src/**/*.ts` (specs excluded) in path and line order, one shard per 20
    lines, up to three in parallel to leave room for required visual checks. Each shard shares
    `MUTATION_TIMEOUT_MIN` (30 minutes) across both passes. Pass 1 balances the shard into
    at most three batches of at least 40 lines each. A smaller shard runs as one batch.
    On GitHub Actions, 118 changed lines across three shards took 3:52 to 4:29 per shard
    in pass 1. Reruns dominated the time at about 34 seconds per mutant. Pass 2 took
    19:48 for 36 mutants, 12:51 for 17 and 16:21 for 25. These measurements used one
    rerun batch per shard. We have no timing evidence above 118 lines.
    Pass 2 now splits more than 20 distinct survivor or skipped static spans into two
    balanced batches. The extra start costs about two minutes. If time runs out, the gate
    fails, counts finished batches from both passes and lists untouched lines and pending
    reruns. Above `MUTATION_MAX_LINES` (400) it suggests splitting the pull request and
    runs as usual.
  - **One score for the whole change.** The PR comment gives lines fully tested, mutants scored
    out of those known, problems, missing spans, survivors and excuses. It stops at whole
    rows within 60,000 characters and says how many rows it omitted. The `mutation-report`
    artifact includes every row in `full.md`. A line waiting for pass 2 is incomplete even
    though its pass 1 results count. The check fails below `MUTATION_THRESHOLD` (80%), if
    anything is missing or if mutants exist but none scored. A complete run with no mutants
    (for example, an import-only edit) passes with `n/a`. A change with no source lines skips
    mutation. The local plan uses the same changed lines in one run and fewer specs,
    so a spec outside its glob can still kill a survivor in CI.
  - **It runs twice, because per-test coverage under-counts here.** With `perTest` coverage StrykerJS runs
    only the specs it saw cover a mutant, and specs that reach the code through async work or a store
    subscription are missed, so mutants they kill come back Survived. The gate reruns every mutant the first
    pass left alive with `coverageAnalysis: all`, and `--score` plans that pass for you. Pass 2 runs every
    spec against each mutant it is given, about 35 to 60 s each on CI. It names each mutant by its own
    line and column span to avoid rerunning what pass 1 killed beside it. A span still takes
    in every mutant nested inside it (a whole arrow function or block), so the saving is modest, and the
    two passes share the shard's budget (MtgEngine#655). The gate fails if pass 2 does not run a mutant it was given.
  - **Static mutants are measured in pass 2.** Pass 1 sets `ignoreStatic`: a mutant only module loading
    runs (a top-level constant) has no covering spec, so StrykerJS would reload Karma and rerun every spec
    for it in the middle of pass 1. Pass 1 skips it instead, and pass 2 reruns its span with every spec,
    like a survivor's. It is never excused: a top-level constant a function reads is as killable as the
    function.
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
    with its reason in the full report for the reviewer.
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
