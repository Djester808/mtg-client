// MtgEngine#1210. Two written rules of CLAUDE.md § "Text fields, dropdowns and lists", on every
// screen and window that draws an app-select-menu or a suggestion list: a closed dropdown is
// at most 240 px wide, and a list scrolls after 8 and a half rows and says loading, empty and
// failed in one line each. The first test reads the templates in src/app, so a new host or list
// fails until a screen here opens it.
//
// It sets a menu's own loading and failed inputs: whether the host passes them is not seen here.
// Menus in NOT_OPENED are not measured. Suggestion lists are read at 1280, and every one breaks
// the rules on master: the tests hold today's rows and today's missing lines, no more.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserContext, Locator, Page, Route, TestInfo } from '@playwright/test';
import deck from './fixtures/deck-detail.json';
import collection from './fixtures/collection-detail.json';
import { ORACLE, PRINTINGS, servePrintings, signetCard } from './support/arcane-signet';
import { ROUTES } from './routes';
import { openAddCards, openDeckFormat, pickMore, DECK_READY } from './support/deck-page';
import { openDeckView } from './support/deck-view';
import { exploreApi } from './support/explore-api';
import { openFirstCard } from './support/open-card-modal';
import { forumPost, FORUM_POST } from './support/forum-post';
import {
  ctlHeight,
  expect,
  fonts,
  openDialog,
  openRoute,
  openScreen,
  resize,
  routeFixtures,
  settle,
  sweepFixtures,
  test,
  textScale,
} from './support/kit';

const PROJECTS = ['se-375', 'desktop-1280'];
const LONG = 'Commander staples and trade wants in the long box under the desk';

type Open = (page: Page, context: BrowserContext) => Promise<unknown>;

const route = (id: string) => ROUTES.find((r) => r.id === id)!;

const binder =
  (...dialog: Parameters<typeof openDialog> extends [Page, infer N] ? [N?] : never): Open =>
  async (page, context) => {
    await openScreen(page, context, 'binder');
    if (dialog[0]) await openDialog(page, dialog[0]);
  };

const deckPage: Open = async (page, context) => {
  await routeFixtures(page);
  await sweepFixtures(page, 'deck-detail');
  await servePrintings(page);
  await openRoute(page, context, {
    id: 'deck-detail',
    path: '/deck/' + deck.id,
    ready: DECK_READY,
    signedIn: true,
  });
};

const plain =
  (path: string, ready: string, more?: (page: Page) => Promise<unknown>): Open =>
  async (page, context) => {
    await routeFixtures(page);
    await more?.(page);
    await openRoute(page, context, { id: path, path, ready, signedIn: true });
  };

/** Add cards with one search result, a card of several printings. */
async function addResult(page: Page, context: BrowserContext) {
  await deckPage(page, context);
  await openAddCards(page);
  await page.locator('app-card-search-panel.is-open').evaluate(
    (el, { card, id, printings }) => {
      const ng = (window as unknown as { ng: Record<string, (x: unknown) => unknown> }).ng;
      const panel = ng['getComponent'](el) as {
        searched: boolean;
        results: unknown[];
        printings: { cache: Map<string, unknown[]> };
      };
      panel.searched = true;
      panel.results = [card];
      panel.printings.cache.set(id, printings);
      ng['applyChanges'](panel);
    },
    { card: { ...signetCard(), cardId: ORACLE }, id: ORACLE, printings: PRINTINGS },
  );
}

interface Screen {
  /**
   * The menus this screen shows, each as "<component that draws it>: <accessible name>".
   * Exactly these must be measured: one that did not open fails, and so does a new one.
   */
  menus: string[];
  /** Those drawn only on a phone, and only on a desktop. */
  phone?: string[];
  desktop?: string[];
  open: Open;
  /** Where to look: the whole page unless a window lies over it. */
  scope?: string;
}

const of = (host: string, ...names: string[]) => names.map((name) => `${host}: ${name}`);
const EXPLORE_FILTERS = [
  'Direction',
  'View',
  'Group by',
  'Color identity',
  'Rarity',
  'Type',
] as const;

const SCREENS: Record<string, Screen> = {
  settings: {
    menus: of('app-settings', 'Startup screen', 'Desktop navigation'),
    open: async (page, context) => {
      await plain('/settings', 'app-account-nav')(page, context);
      await page.getByRole('button', { name: /^Navigation/ }).click();
    },
  },
  account: {
    menus: of('app-profile-edit', 'Favorite format'),
    open: plain('/account', '.pe-input', (page) => sweepFixtures(page, 'account')),
  },
  explore: {
    menus: of('app-explore', 'Search for', 'Sort'),
    desktop: of('app-explore', ...EXPLORE_FILTERS),
    open: plain('/community/explore', 'app-explore .explore-search', exploreApi),
  },
  directory: {
    menus: [...of('app-explore', 'Search for', 'Sort'), ...of('app-commander-directory', 'Sort')],
    desktop: [
      ...of('app-explore', ...EXPLORE_FILTERS),
      ...of('app-commander-directory', 'Color match', 'Direction', 'Page size'),
    ],
    open: async (page, context) => {
      await plain('/community/explore', 'app-explore .explore-search', exploreApi)(page, context);
      await page.getByText('Browse the full commander directory').click();
      await expect(page.locator('app-commander-directory .asm-btn').first()).toBeVisible();
    },
  },
  builder: {
    menus: of('app-ai-deck-builder', 'Bracket'),
    open: async (page, context) => {
      await routeFixtures(page);
      await sweepFixtures(page, 'builder');
      await openRoute(page, context, {
        id: 'builder',
        path: '/deck/build',
        ready: '.ab-color',
        signedIn: true,
      });
    },
  },
  'forum post': {
    menus: of('app-forum-detail', 'Group by'),
    desktop: of('app-card-grid-filters', 'Set'),
    open: async (page, context) => {
      await routeFixtures(page);
      await page.route('**/api/forum/' + FORUM_POST + '*', (r) =>
        r.fulfill({ contentType: 'application/json', body: forumPost('fixture-planeswalker') }),
      );
      await openRoute(page, context, {
        id: 'forum-post',
        path: '/forum/' + FORUM_POST,
        ready: '.post-menu .content-menu-btn',
        signedIn: true,
      });
      await page.getByRole('button', { name: 'Grid controls and filters' }).click();
    },
  },
  decks: {
    menus: of('app-deck-list', 'Sort decks'),
    open: async (page, context) => {
      await routeFixtures(page);
      await openRoute(page, context, { ...route('deck'), signedIn: true });
    },
  },
  'New Deck': {
    menus: of('app-deck-format-picker', 'Format'),
    scope: '[role=dialog]',
    open: async (page, context) => {
      await openScreen(page, context, 'decks');
      await openDialog(page, 'New Deck');
    },
  },
  'View panel': {
    menus: of('app-collection-view', 'Group by', 'Sort by'),
    scope: '[role=dialog]',
    open: binder('View'),
  },
  Filters: {
    menus: of('app-collection-filters', 'Set', 'Location', 'Language', 'Tag'),
    scope: '[role=dialog]',
    open: binder('Filters'),
  },
  'bulk editor': {
    menus: of('app-collection-bulk-tools', 'Condition'),
    scope: '.bulk-panel',
    open: async (page, context) => {
      await binder()(page, context);
      await page.locator('.collection-select').press('Enter');
      await page.locator('.tile-select').first().press('Space');
      await page.locator('.select-edit-btn').press('Enter');
      await page.locator('.bulk-panel').getByRole('tab', { name: 'Set condition' }).click();
    },
  },
  // A narrow window, where the four tabs are one dropdown, on a card that has a tag.
  'bulk editor, narrow': {
    menus: of('app-collection-bulk-tools', 'Edit action', 'Tag'),
    scope: '.bulk-panel',
    open: async (page, context) => {
      await binder()(page, context);
      await page.route('**/api/collections/*/query', (r) =>
        r.fulfill({
          json: { ...collection, cards: collection.cards.map((c) => ({ ...c, tags: ['Ramp'] })) },
        }),
      );
      await page.reload();
      await page.locator('.intro-skip').press('Enter');
      // The reload loads the binder again: Select pressed before its cards are drawn is lost.
      await expect(page.locator('.brand-intro')).toHaveCount(0);
      await expect(page.locator('.card-wrap').first()).toBeVisible();
      await page.waitForLoadState('networkidle');
      await page.locator('.collection-select').press('Enter');
      await expect(page.locator('.collection-select')).toHaveAttribute('aria-pressed', 'true');
      await page.locator('.tile-select').first().press('Space');
      await page.locator('.select-edit-btn').press('Enter');
      // Under 18em the tabs are the dropdown at either text size, so it stays while measured.
      await resize(page, { width: 260, height: 568 });
      await page.locator('.bulk-act button').click();
      await page.getByRole('option', { name: 'Remove tag' }).click();
    },
  },
  'Import cards': {
    menus: of('app-collection-import', 'File format'),
    scope: '[role=dialog]',
    open: binder('Import cards'),
  },
  'card window': {
    menus: [
      ...of('app-collection-metadata', 'Condition', 'Finish', 'Language of these copies'),
      ...of('app-copy-language-picker', 'Language'),
      ...of('app-finish-counter', 'Finish to add'),
      ...of('app-location-select', 'Location'),
    ],
    scope: '.card-modal',
    open: async (page, context) => {
      await binder('Card modal')(page, context);
      await page.locator('.card-modal').getByRole('tab', { name: 'Owned details' }).click();
    },
  },
  'card window prices': {
    menus: [
      ...of('app-card-modal', 'Price finish'),
      ...of('app-copy-language-picker', 'Language'),
      ...of('app-finish-counter', 'Finish to add'),
    ],
    scope: '.card-modal',
    open: async (page, context) => {
      await binder('Card modal')(page, context);
      await page.locator('.card-modal').getByRole('tab', { name: 'Prices' }).click();
    },
  },
  'tile sheet': {
    menus: [
      ...of('app-collection-detail', 'Printing'),
      ...of('app-finish-counter', 'Finish to add'),
    ],
    scope: '.qty-sheet',
    open: async (page, context) => {
      await binder()(page, context);
      // A card with one printing shows a plain label; ask for the dropdown a card with more gets.
      await page.locator('app-collection-detail').evaluate((el, id) => {
        type Detail = { qtySheetId: string; singlePrintingLabel: () => null };
        const ng = (window as unknown as { ng: Record<string, (x: unknown) => unknown> }).ng;
        const component = ng['getComponent'](el) as Detail;
        component.singlePrintingLabel = () => null;
        component.qtySheetId = id;
        ng['applyChanges'](component);
      }, collection.cards[0].id);
      await expect(page.locator('.qty-sheet .set-select-menu')).toBeVisible();
    },
  },
  'commander page': {
    menus: of('app-explore', 'Deck variant', 'Sort'),
    desktop: of(
      'app-explore',
      'Color identity',
      'Direction',
      'Group by',
      'Rarity',
      'Section',
      'Type',
      'View',
    ),
    open: plain('/explore/commanders/' + ORACLE, 'app-explore', exploreApi),
  },
  'Add cards': {
    menus: of('app-card-search-panel', 'Printing'),
    scope: 'app-card-search-panel',
    open: addResult,
  },
  'Add cards card window': {
    menus: of('app-card-actions', 'Board'),
    scope: '.card-modal',
    open: async (page, context) => {
      await addResult(page, context);
      await page.locator('app-card-search-panel .card-open').first().press('Enter');
    },
  },
  Build: {
    menus: [],
    // Build's Board is a template the search panel draws, so the panel owns it.
    phone: of('app-card-search-panel', 'Board'),
    desktop: of('app-build-search-tools', 'Sort'),
    scope: 'app-deck-build',
    open: async (page, context) => {
      await deckPage(page, context);
      await openDeckView(page);
      await page.locator('app-collection-view app-build-toggle button').click();
      await expect(page.locator('app-deck-build')).toBeVisible();
    },
  },
};

// Menus no screen above opens, so they are NOT measured. MtgEngine#1210 stays open for them.
const NOT_OPENED: Record<string, string> = {
  'app-collection-import: Copy counts shown': 'needs a parsed file with more than one page',
  'app-collection-import: Printing': 'needs a parsed file in preview',
  'app-card-search-panel: Set': 'in the search panel Filters, which the spec did not open',
  'app-collection-filters: Sort': 'drawn only where the filters are given sort choices',
  'app-explore: Destination': 'in the "Add to a deck" window',
};
const SEEN_AS: Record<string, string> = {
  'app-deck-build: Board': 'app-card-search-panel: Board',
};

const slash = (file: string) => file.split('\\').join('/');

/** Each component selector in src/app whose own template matches `pattern`. */
function hostsWith(pattern: RegExp): string[] {
  const app = join(__dirname, '..', 'src', 'app');
  return readdirSync(app, { recursive: true, encoding: 'utf8' })
    .filter((name) => name.endsWith('.ts') && !name.endsWith('.spec.ts'))
    .flatMap((name) => {
      const file = join(app, name);
      const code = readFileSync(file, 'utf8');
      const selector = /\bselector:\s*'([\w-]+)'/.exec(code)?.[1];
      const url = /templateUrl:\s*'([^']+)'/.exec(code)?.[1];
      const html = url ? readFileSync(join(file, '..', url), 'utf8') : code;
      return selector && pattern.test(html) ? [slash(selector)] : [];
    })
    .sort();
}

/** Every <app-select-menu> written in src/app, as "<host>: <name>" ("*" for a bound name). */
function writtenMenus(): string[] {
  const app = join(__dirname, '..', 'src', 'app');
  return readdirSync(app, { recursive: true, encoding: 'utf8' })
    .filter((name) => name.endsWith('.ts') && !name.endsWith('.spec.ts'))
    .flatMap((name) => {
      const file = join(app, name);
      const code = readFileSync(file, 'utf8');
      const selector = /\bselector:\s*'([\w-]+)'/.exec(code)?.[1];
      const url = /templateUrl:\s*'([^']+)'/.exec(code)?.[1];
      const html = url ? readFileSync(join(file, '..', url), 'utf8') : code;
      const tags = html.match(/<app-select-menu\b(?:"[^"]*"|'[^']*'|[^"'>])*>/g) ?? [];
      return tags.map((tag) => `${selector}: ${/\sariaLabel="([^"]*)"/.exec(tag)?.[1] ?? '*'}`);
    });
}

test('every dropdown written in the app is opened here, or named as not opened', ({}, info) => {
  test.skip(info.project.name !== 'desktop-1280', 'reads the source, once');
  const opened = Object.values(SCREENS).flatMap((s) => [
    ...s.menus,
    ...(s.phone ?? []),
    ...(s.desktop ?? []),
  ]);
  const host = (menu: string) => menu.split(':')[0];
  const written = [...new Set(writtenMenus().map((menu) => SEEN_AS[menu] ?? menu))];
  const missing = written.filter((menu) =>
    menu.endsWith(': *')
      ? !opened.some((o) => host(o) === host(menu))
      : !opened.includes(menu) && !(menu in NOT_OPENED),
  );
  expect(missing, 'written and not opened').toEqual([]);
  const stale = Object.keys(NOT_OPENED).filter((m) => opened.includes(m) || !written.includes(m));
  expect(stale, 'named as not opened, but opened or gone').toEqual([]);
  const bare = written.map(host).filter((h) => !opened.some((o) => host(o) === h));
  expect(
    bare.filter((h) => !Object.values(SEEN_AS).some((s) => host(s) === h)),
    'components with no dropdown opened',
  ).toEqual(['app-deck-build'].filter((h) => bare.includes(h)));
});

/** Give a menu a long value and many long rows, through its own component. */
async function fill(button: Locator, state: Record<string, unknown>) {
  await button.evaluate(
    (el, state) => {
      const ng = (window as unknown as { ng: Record<string, (x: unknown) => unknown> }).ng;
      const menu = ng['getComponent'](el.closest('app-select-menu')) as Record<string, unknown>;
      // A host that binds again must not take these back.
      for (const [key, value] of Object.entries(state))
        Object.defineProperty(menu, key, { configurable: true, get: () => value, set() {} });
      ng['applyChanges'](menu);
    },
    state as Record<string, unknown>,
  );
}

const ROWS = Array.from({ length: 30 }, (_, i) => ({ value: 'o' + i, label: LONG + ' ' + i }));

/** The menus on screen in `scope`, each as its accessible name and its button. */
async function menus(page: Page, scope = 'body') {
  const buttons = page.locator(scope).locator('app-select-menu button.asm-btn:visible');
  await expect(buttons.first(), 'dropdowns on this screen').toBeVisible();
  const count = await buttons.count();
  const found: [string, Locator][] = [];
  for (let i = 0; i < count; i++) {
    const button = buttons.nth(i);
    const name = await button.evaluate(
      (el) =>
        el.getAttribute('aria-label')?.split(':')[0] ??
        el.closest('app-select-menu')!.parentElement!.tagName.toLowerCase(),
    );
    found.push([name, button]);
  }
  return found;
}

/** "<component that draws it>: <name>". A menu inside another component is that one's. */
async function ownedName(button: Locator, name: string): Promise<string> {
  const owner = await button.evaluate((el) => {
    const ng = (window as unknown as { ng: Record<string, (x: unknown) => unknown> }).ng;
    const component = ng['getOwningComponent'](el.closest('app-select-menu'));
    return (ng['getHostElement'](component) as Element).tagName.toLowerCase();
  });
  return `${owner}: ${name}`;
}

// OWNER 2027-01-01 (MtgEngine#1207, the approved sheet-new.png): in the bulk edit window alone a
// dropdown is as wide as the tabs, not at most 240 px. Width only: every other rule holds there.
const OWNER_WIDE = [
  'app-collection-bulk-tools: Edit action',
  'app-collection-bulk-tools: Tag',
  'app-collection-bulk-tools: Condition',
];

/** Every rule a screen's menus break, as "<menu>: <rule>". */
async function faults(
  page: Page,
  info: TestInfo,
  scope?: string,
  measured = new Set<string>(),
): Promise<string[]> {
  const found: string[] = [];
  const touch = !!info.project.use.hasTouch;
  const all = await menus(page, scope);
  expect(all.length, 'dropdowns on this screen').toBeGreaterThan(0);
  for (const [name, button] of all) {
    const owned = await ownedName(button, name);
    measured.add(owned);
    await fill(button, { selected: ROWS[0], options: ROWS });
    // A renamed input would leave the short value in place, and the width would pass.
    await expect(button).toContainText(LONG);
    for (const scale of [1, 2] as const) {
      await textScale(page, scale);
      const width = (await button.boundingBox())!.width;
      if (OWNER_WIDE.includes(owned)) {
        const tabs = (await page.locator('.bulk-panel .bulk-chooser').boundingBox())!.width;
        if (Math.abs(width - tabs) > 0.5)
          found.push(`${name}: not as wide as the tabs at ${scale * 100}% text`);
      } else if (width > 240.5) found.push(`${name}: wider than 240 px at ${scale * 100}% text`);
    }
    await textScale(page, 1);
    if (await button.isDisabled()) continue;
    const row = ctlHeight(touch, page.viewportSize()!.width);
    await button.click();
    const list = page.locator('.asm-menu .choices');
    await expect(list.getByRole('option')).toHaveCount(ROWS.length);
    await settle(page);
    const cap = await list.evaluate((el) => parseFloat(getComputedStyle(el).maxHeight));
    const drawn = (await list.boundingBox())!.height;
    // 2 px for the list's own edge lines. Written so that no limit at all (NaN) fails.
    const want = 8.5 * row + 2;
    // A list may be drawn shorter, where the window leaves it less room.
    if (!(Math.abs(cap - want) <= 2 && drawn <= cap + 1))
      found.push(`${name}: the list does not scroll after 8.5 rows (cap ${cap} px)`);
    await page.keyboard.press('Escape');
    await expect(list).toHaveCount(0);
    // A menu that finds through its host (the location field) draws no line of its own.
    const ownFind = await button.evaluate((el) => {
      const ng = (window as unknown as { ng: Record<string, (x: unknown) => unknown> }).ng;
      return !!(ng['getComponent'](el.closest('app-select-menu')) as { customFind: string })
        .customFind;
    });
    if (ownFind) continue;
    for (const [state, inputs] of Object.entries({
      loading: { options: [], loading: true, failed: '' },
      empty: { options: [], loading: false, failed: '' },
      failed: { options: [], loading: false, failed: "Sets didn't load" },
    })) {
      await fill(button, inputs);
      await button.click();
      const line = page.locator('.asm-menu .app-menu-empty');
      const lines = await line.evaluate((el) => {
        const range = document.createRange();
        range.selectNodeContents(el.firstChild!);
        const text = el.firstChild!.textContent!.trim();
        return text
          ? new Set(Array.from(range.getClientRects(), (r) => Math.round(r.top))).size
          : 0;
      });
      if (lines !== 1) found.push(`${name}: the ${state} line is ${lines} lines, not 1`);
      await page.keyboard.press('Escape');
      await expect(page.locator('.asm-menu')).toHaveCount(0);
    }
  }
  return found;
}

// Buttons wider than 240 px at 200% text, by "<project> <screen>". None is left: a new one fails.
const WIDE_AT_200: Record<string, string[]> = {};

test.beforeEach(async ({ page }, info) => {
  test.skip(!PROJECTS.includes(info.project.name), 'measured at 375 and 1280 only');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await fonts(page, 'dejavu');
});

for (const [id, screen] of Object.entries(SCREENS)) {
  test('dropdowns keep the written rules on ' + id, async ({ page, context }, info) => {
    await screen.open(page, context);
    await settle(page);
    const known = (WIDE_AT_200[`${info.project.name} ${id}`] ?? []).map(
      (name) => `${name}: wider than 240 px at 200% text`,
    );
    const measured = new Set<string>();
    const found = [...new Set(await faults(page, info, screen.scope, measured))];
    const drawn = (info.project.use.hasTouch ? screen.phone : screen.desktop) ?? [];
    expect([...measured].sort(), 'the dropdowns measured').toEqual(
      [...screen.menus, ...drawn].sort(),
    );
    expect(found.sort()).toEqual(known.sort());
  });
}

test('the dropdown check fails a list with no limit and a line that wraps', async ({
  page,
  context,
}, info) => {
  await SCREENS['settings'].open(page, context);
  await page.addStyleTag({
    content:
      '.asm-menu .choices { max-height: none !important }' +
      '.asm-menu .app-menu-empty { max-width: 24px !important }',
  });
  const found = await faults(page, info);
  expect(found.join('\n')).toContain('the list does not scroll after 8.5 rows');
  expect(found.join('\n')).toMatch(/the failed line is \d+ lines/);
});

interface Suggestions {
  /** The component whose template draws the list. */
  host: string;
  list: string;
  open: Open;
  /** The rows master shows where the rule says 8.5, measured on 2027-01-01. */
  today: number;
  /** Leaves the list with nothing to show, after `open`. */
  empty: (page: Page) => Promise<unknown>;
  /** Where the list puts its one line for having nothing to show, if it has one. */
  line?: string;
}

/** The lines of text a list shows: 0 when it is not on screen. */
async function linesShown(list: Locator): Promise<number> {
  // One call: a list that leaves between two would be waited for until the test times out.
  return list.evaluateAll(([el]) => {
    if (!el?.checkVisibility({ checkVisibilityCSS: true })) return 0;
    const range = document.createRange();
    range.selectNodeContents(el);
    const text = el.textContent!.trim();
    return text ? new Set(Array.from(range.getClientRects(), (r) => Math.round(r.top))).size : 0;
  });
}

/** The rows a list shows once it holds thirty copies of its first row. */
const rowsShown = (list: Locator) =>
  list.evaluate((el) => {
    const first = el.querySelector('button, a, [role=option]')!;
    for (let i = 0; i < 30; i++) el.append(first.cloneNode(true));
    const top = el.clientTop + parseFloat(getComputedStyle(el).paddingTop);
    const step =
      el.lastElementChild!.getBoundingClientRect().top -
      el.lastElementChild!.previousElementSibling!.getBoundingClientRect().top;
    return (el.clientHeight + el.clientTop - top) / step;
  });

const searchCommander = (page: Page, text: string) =>
  page.getByRole('textbox', { name: 'Card name' }).fill(text);
const answerSearch = (page: Page, answer: (r: Route) => unknown) =>
  page.route('**/api/explore/search*', async (r) => void (await answer(r)));

/** Give a component state that its own events would set, and draw it. */
async function set(page: Page, selector: string, state: Record<string, unknown>) {
  await page
    .locator(selector)
    .first()
    .evaluate((el, state) => {
      const ng = (window as unknown as { ng: Record<string, (x: unknown) => unknown> }).ng;
      const component = Object.assign(ng['getComponent'](el) as object, state);
      ng['applyChanges'](component);
    }, state);
}

const NAMES = ['Spellstutter Sprite', 'Island'];

const SUGGESTIONS: Record<string, Suggestions> = {
  'bulk tag': {
    host: 'app-suggest-field',
    list: 'app-suggest-field .suggestions',
    today: 8.5,
    line: 'app-suggest-field .line',
    empty: (page) => page.locator('app-suggest-field input').fill('zzzz'),
    open: async (page, context) => {
      await binder()(page, context);
      await page.route('**/api/collections/*/filter-choices', (r) =>
        r.fulfill({ json: { tags: ['Ramp'], sets: [], languages: ['en'] } }),
      );
      await page.locator('.collection-select').press('Enter');
      await page.locator('.tile-select').first().press('Space');
      await page.locator('.select-edit-btn').press('Enter');
      await page.locator('app-suggest-field input').fill('r');
    },
  },
  'binder search': {
    host: 'app-binder-search',
    list: 'app-binder-search .suggestions',
    today: 8.5,
    empty: (page) => page.locator('app-binder-search input').fill('zzzz'),
    open: async (page, context) => {
      await binder()(page, context);
      await page.locator('app-binder-search input').fill('a');
    },
  },
  'commander search': {
    host: 'app-explore',
    list: 'app-explore nav.suggestions',
    today: 11.5,
    empty: async (page) => {
      await answerSearch(page, (r) => r.fulfill({ json: [] }));
      await searchCommander(page, 'zz');
    },
    open: async (page, context) => {
      await SCREENS['explore'].open(page, context);
      await answerSearch(page, (r) => r.fulfill({ json: [{ name: 'Atraxa', oracleId: ORACLE }] }));
      await searchCommander(page, 'at');
    },
  },
  'search history': {
    host: 'app-card-search-panel',
    list: '.search-hist-menu',
    today: 9.9,
    empty: (page) => set(page, 'app-card-search-panel', { searchHistory: [] }),
    open: async (page, context) => {
      await deckPage(page, context);
      await openAddCards(page);
      await set(page, 'app-card-search-panel', { histOpen: true, searchHistory: NAMES });
    },
  },
  'deck tags': {
    host: 'app-deck-detail',
    list: '.tag-sugg-menu',
    today: 9.9,
    empty: (page) => set(page, 'app-deck-detail', { tagHistory: [] }),
    open: async (page, context) => {
      await deckPage(page, context);
      await page.getByRole('button', { name: '+ tag' }).click();
      await set(page, 'app-deck-detail', { tagSuggOpen: true, tagHistory: NAMES });
    },
  },
  'card name filter': {
    host: 'app-card-grid-filters',
    list: '.filter-sugg-menu',
    today: 9.9,
    empty: (page) => page.getByRole('textbox', { name: 'Filter cards in this deck' }).fill('zzzz'),
    open: async (page, context) => {
      await SCREENS['forum post'].open(page, context);
      await page.getByRole('textbox', { name: 'Filter cards in this deck' }).fill('sp');
    },
  },
};

test('every component that draws a suggestion list has a test here', ({}, info) => {
  test.skip(info.project.name !== 'desktop-1280', 'reads the source, once');
  const listed = [...Object.values(SUGGESTIONS).map((s) => s.host), 'app-select-menu'];
  expect(listed.sort()).toEqual(
    hostsWith(/<datalist\b|role="listbox"|class="([^"]* )?(suggestions|[\w-]+-(sugg|hist)-menu)"/),
  );
});

test('no template draws a datalist', ({}, info) => {
  test.skip(info.project.name !== 'desktop-1280', 'reads the source, once');
  expect(hostsWith(/<datalist\b/)).toEqual([]);
});

test('the row and line counts tell a kept rule from a broken one', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'desktop-1280', 'measured with the lists');
  await SUGGESTIONS['search history'].open(page, context);
  const list = page.locator('.search-hist-menu');
  const plant = (css: string) => page.addStyleTag({ content: `.search-hist-menu { ${css} }` });
  await plant(
    'padding: 0 !important; max-height: calc(8.5 * 36px + 2px) !important;' +
      'border-width: 1px !important; box-sizing: border-box !important',
  );
  await page.addStyleTag({
    content:
      '.search-hist-menu > * { height: 36px !important; flex: none !important; margin: 0 !important }',
  });
  expect(Math.abs((await rowsShown(list)) - 8.5)).toBeLessThan(0.2);
  await plant('max-height: none !important');
  expect(await rowsShown(list)).toBeGreaterThan(29);
  await list.evaluate((el) => (el.textContent = 'No saved search'));
  expect(await linesShown(list)).toBe(1);
  await plant('width: 40px !important; min-width: 0 !important');
  expect(await linesShown(list)).toBeGreaterThan(1);
});

// Only the shared suggestion field has a loading, empty or failed line: the other lists are hidden
// when empty. These hold that state, so the day a line appears the test fails and must assert one.
for (const [id, suggestion] of Object.entries(SUGGESTIONS)) {
  test(id + ' shows its empty line, or none today', async ({ page, context }, info) => {
    test.skip(info.project.name !== 'desktop-1280', 'measured with the lists');
    await suggestion.open(page, context);
    const list = page.locator(suggestion.list).first();
    await expect(list).toBeVisible();
    await suggestion.empty(page);
    await expect.poll(() => linesShown(list)).toBe(0);
    if (suggestion.line)
      await expect.poll(() => linesShown(page.locator(suggestion.line!))).toBe(1);
  });
}

// Only commander search asks a server while it is typed in, so only it can load or fail.
for (const [state, answer] of Object.entries({
  loading: () => new Promise(() => {}),
  failed: (r: Route) => r.fulfill({ status: 500 }),
})) {
  test(`commander search shows no ${state} line today`, async ({ page, context }, info) => {
    test.skip(info.project.name !== 'desktop-1280', 'measured with the lists');
    await SCREENS['explore'].open(page, context);
    await answerSearch(page, answer);
    const asked = page.waitForRequest('**/api/explore/search*');
    await searchCommander(page, 'at');
    await asked;
    await settle(page);
    expect(await linesShown(page.locator('app-explore nav.suggestions'))).toBe(0);
  });
}

for (const [id, suggestion] of Object.entries(SUGGESTIONS)) {
  test(id + ' shows the rows it did on 2027-01-01', async ({ page, context }, info) => {
    test.skip(
      info.project.name !== 'desktop-1280',
      'a phone list also keeps clear of the keyboard',
    );
    await suggestion.open(page, context);
    const list = page.locator(suggestion.list).first();
    await expect(list).toBeVisible();
    await settle(page);
    // Thirty copies of the first row: the limit is a matter of style, not of this data.
    const rows = await rowsShown(list);
    // Today's number, which is a break: a repair, or a further slip, fails here.
    expect(Math.abs(rows - suggestion.today), `${rows} rows`).toBeLessThan(0.2);
  });
}
