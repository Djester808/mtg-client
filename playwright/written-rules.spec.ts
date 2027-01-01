// MtgEngine#1210. Two written rules of CLAUDE.md § "Text fields, dropdowns and lists", on every
// screen and window that draws an app-select-menu or a suggestion list: a closed dropdown is
// at most 240 px wide, and a list scrolls after 8 and a half rows and says loading, empty and
// failed in one line each. The first test reads the templates in src/app, so a new host or list
// fails until a screen here opens it.
//
// It measures the menus a screen shows on arrival (not one behind a further state), and it sets
// the menu's own loading and failed inputs: whether the host passes them is not seen here.
// A suggestion list is measured for its 8 and a half rows only, at 1280: its loading, empty
// and failed lines are not checked.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserContext, Locator, Page, TestInfo } from '@playwright/test';
import deck from './fixtures/deck-detail.json';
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
  /** Component selectors whose menus this screen shows. */
  hosts: string[];
  open: Open;
  /** Where to look: the whole page unless a window lies over it. */
  scope?: string;
}

const SCREENS: Record<string, Screen> = {
  settings: {
    hosts: ['app-settings'],
    open: async (page, context) => {
      await plain('/settings', 'app-account-nav')(page, context);
      await page.getByRole('button', { name: /^Navigation/ }).click();
    },
  },
  account: {
    hosts: ['app-profile-edit'],
    open: plain('/account', '.pe-input', (page) => sweepFixtures(page, 'account')),
  },
  explore: {
    hosts: ['app-explore'],
    open: plain('/community/explore', 'app-explore .explore-search', exploreApi),
  },
  directory: {
    hosts: ['app-commander-directory'],
    open: async (page, context) => {
      await plain('/community/explore', 'app-explore .explore-search', exploreApi)(page, context);
      await page.getByText('Browse the full commander directory').click();
      await expect(page.locator('app-commander-directory .asm-btn').first()).toBeVisible();
    },
  },
  builder: {
    hosts: ['app-ai-deck-builder'],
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
    hosts: ['app-forum-detail'],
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
    hosts: ['app-deck-list'],
    open: async (page, context) => {
      await routeFixtures(page);
      await openRoute(page, context, { ...route('deck'), signedIn: true });
    },
  },
  'New Deck': {
    hosts: ['app-deck-format-picker'],
    scope: '[role=dialog]',
    open: async (page, context) => {
      await openScreen(page, context, 'decks');
      await openDialog(page, 'New Deck');
    },
  },
  'View panel': {
    hosts: ['app-collection-view'],
    scope: '[role=dialog]',
    open: binder('View'),
  },
  Filters: {
    hosts: ['app-collection-filters', 'app-card-grid-filters'],
    scope: '[role=dialog]',
    open: binder('Filters'),
  },
  'Import cards': {
    hosts: ['app-collection-import'],
    scope: '[role=dialog]',
    open: binder('Import cards'),
  },
  'card window': {
    hosts: ['app-card-modal', 'app-collection-metadata', 'app-location-select'],
    scope: '.card-modal',
    open: async (page, context) => {
      await binder('Card modal')(page, context);
      await page.locator('.card-modal').getByRole('tab', { name: 'Owned details' }).click();
    },
  },
  'Add cards': {
    hosts: ['app-card-search-panel'],
    scope: 'app-card-search-panel',
    open: addResult,
  },
  'Add cards card window': {
    hosts: ['app-card-actions'],
    scope: '.card-modal',
    open: async (page, context) => {
      await addResult(page, context);
      await page.locator('app-card-search-panel .card-open').first().press('Enter');
    },
  },
  Build: {
    hosts: ['app-deck-build', 'app-build-search-tools'],
    scope: 'app-deck-build',
    open: async (page, context) => {
      await deckPage(page, context);
      await openDeckView(page);
      await page.locator('app-collection-view app-build-toggle button').click();
      await expect(page.locator('app-deck-build')).toBeVisible();
    },
  },
};

// Menus the screens above never draw on arrival: each is measured by the screen it needs.
const NOT_OPENED: Record<string, string> = {
  'app-collection-detail': 'the touch tile sheet: a printing dropdown when a card has several',
  'app-copy-language-picker': 'drawn for a card with printings in more than one language',
  'app-finish-counter': 'drawn when two or more finishes can still be added',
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

test('every component that draws a dropdown has a screen here', ({}, info) => {
  test.skip(info.project.name !== 'desktop-1280', 'reads the source, once');
  const listed = [...Object.values(SCREENS).flatMap((s) => s.hosts), ...Object.keys(NOT_OPENED)];
  expect([...new Set(listed)].sort()).toEqual(hostsWith(/<app-select-menu\b/));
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

/** Every rule a screen's menus break, as "<menu>: <rule>". */
async function faults(page: Page, info: TestInfo, scope?: string): Promise<string[]> {
  const found: string[] = [];
  const touch = !!info.project.use.hasTouch;
  const all = await menus(page, scope);
  expect(all.length, 'dropdowns on this screen').toBeGreaterThan(0);
  for (const [name, button] of all) {
    await fill(button, { selected: ROWS[0], options: ROWS });
    for (const scale of [1, 2] as const) {
      await textScale(page, scale);
      const width = (await button.boundingBox())!.width;
      if (width > 240.5) found.push(`${name}: wider than 240 px at ${scale * 100}% text`);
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
    // 2 px for the list's own edge lines.
    if (Math.abs(cap - 8.5 * row - 2) > 2 || drawn > cap + 1)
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

// Broken on master on 2027-01-01, and repaired by no open pull request: these buttons are
// wider than 240 px at 200% text. Several hosts let the limit grow with the text on purpose,
// which the written rule does not say. A new name here fails, and so does a repaired one that
// is still listed: the list only gets shorter.
const WIDE_AT_200: Record<string, string[]> = {
  'se-375 Filters': ['Set', 'Location', 'Language', 'Tag'],
  'desktop-1280 Filters': ['Set', 'Location', 'Language', 'Tag'],
  'se-375 New Deck': ['Format'],
  'desktop-1280 New Deck': ['Format'],
  'se-375 explore': ['Search for', 'Sort'],
  'desktop-1280 explore': [
    'Search for',
    'Sort',
    'Direction',
    'View',
    'Group by',
    'Color identity',
    'Rarity',
    'Type',
  ],
  'se-375 directory': ['Search for', 'Sort'],
  'desktop-1280 directory': [
    'Search for',
    'Color match',
    'Sort',
    'Direction',
    'Page size',
    'View',
    'Group by',
    'Color identity',
    'Rarity',
    'Type',
  ],
  'desktop-1280 Build': ['Sort'],
};

test.beforeEach(async ({ page }, info) => {
  test.skip(!PROJECTS.includes(info.project.name), 'measured at 375 and 1280 only');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await fonts(page, 'dejavu');
});

for (const [id, screen] of Object.entries(SCREENS)) {
  test('dropdowns keep the written rules on ' + id, async ({ page, context }, info) => {
    await screen.open(page, context);
    await settle(page);
    for (const host of screen.hosts)
      await expect(
        page.locator(`${host} app-select-menu`).first(),
        host + ' shows a dropdown',
      ).toBeAttached();
    const known = (WIDE_AT_200[`${info.project.name} ${id}`] ?? []).map(
      (name) => `${name}: wider than 240 px at 200% text`,
    );
    const found = [...new Set(await faults(page, info, screen.scope))];
    expect(found.sort()).toEqual(known.sort());
  });
}

interface Suggestions {
  /** The component whose template draws the list. */
  host: string;
  list: string;
  open: Open;
  /** Why the list breaks 8 and a half rows on master. */
  broken?: string;
}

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
  'binder search': {
    host: 'app-binder-search',
    list: 'app-binder-search .suggestions',
    broken: '#455 replaces the list style; 8 rows and a border are drawn today',
    open: async (page, context) => {
      await binder()(page, context);
      await page.locator('app-binder-search input').fill('a');
    },
  },
  'commander search': {
    host: 'app-explore',
    list: 'app-explore nav.suggestions',
    broken: 'no pull request yet: its rows are shorter than a control, so more than 8.5 show',
    open: async (page, context) => {
      await SCREENS['explore'].open(page, context);
      await page.route('**/api/explore/search*', (r) =>
        r.fulfill({ json: [{ name: 'Atraxa', oracleId: ORACLE }] }),
      );
      await page.getByRole('textbox', { name: 'Card name' }).fill('at');
    },
  },
  'search history': {
    host: 'app-card-search-panel',
    list: '.search-hist-menu',
    broken: 'no pull request yet: .app-menu caps at 300 px',
    open: async (page, context) => {
      await deckPage(page, context);
      await openAddCards(page);
      await set(page, 'app-card-search-panel', { histOpen: true, searchHistory: NAMES });
    },
  },
  'deck tags': {
    host: 'app-deck-detail',
    list: '.tag-sugg-menu',
    broken: 'no pull request yet: .app-menu caps at 300 px',
    open: async (page, context) => {
      await deckPage(page, context);
      await page.getByRole('button', { name: '+ tag' }).click();
      await set(page, 'app-deck-detail', { tagSuggOpen: true, tagHistory: NAMES });
    },
  },
  'card name filter': {
    host: 'app-card-grid-filters',
    list: '.filter-sugg-menu',
    broken: 'no pull request yet: .app-menu caps at 300 px',
    open: async (page, context) => {
      await SCREENS['forum post'].open(page, context);
      await page.getByRole('textbox', { name: 'Filter cards in this deck' }).fill('sp');
    },
  },
};

test('every component that draws a suggestion list has a test here', ({}, info) => {
  test.skip(info.project.name !== 'desktop-1280', 'reads the source, once');
  const listed = [
    ...Object.values(SUGGESTIONS).map((s) => s.host),
    'app-collection-bulk-tools',
    'app-select-menu',
  ];
  expect(listed.sort()).toEqual(
    hostsWith(/<datalist\b|role="listbox"|class="([^"]* )?(suggestions|[\w-]+-(sugg|hist)-menu)"/),
  );
});

test('no list is a datalist', ({}, info) => {
  test.skip(info.project.name !== 'desktop-1280', 'reads the source, once');
  const found = hostsWith(/<datalist\b/);
  test.fail(true, '#455 replaces the bulk tag datalist with the suggestion field');
  expect(found).toEqual([]);
});

for (const [id, suggestion] of Object.entries(SUGGESTIONS)) {
  test(id + ' scrolls after 8 and a half rows', async ({ page, context }, info) => {
    test.skip(
      info.project.name !== 'desktop-1280',
      'a phone list also keeps clear of the keyboard',
    );
    await suggestion.open(page, context);
    const list = page.locator(suggestion.list).first();
    await expect(list).toBeVisible();
    await settle(page);
    // Thirty copies of the first row: the limit is a matter of style, not of this data.
    const rows = await list.evaluate((el) => {
      const first = el.querySelector('button, a, [role=option]')!;
      for (let i = 0; i < 30; i++) el.append(first.cloneNode(true));
      const top = el.clientTop + parseFloat(getComputedStyle(el).paddingTop);
      const step =
        el.lastElementChild!.getBoundingClientRect().top -
        el.lastElementChild!.previousElementSibling!.getBoundingClientRect().top;
      return (el.clientHeight + el.clientTop - top) / step;
    });
    // Marked only after the list is open and measured, so a screen that did not open fails.
    if (suggestion.broken) test.fail(true, suggestion.broken);
    expect(rows).toBeGreaterThan(8.3);
    expect(rows).toBeLessThan(8.7);
  });
}
