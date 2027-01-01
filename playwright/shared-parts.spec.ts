import type { Page } from '@playwright/test';
import locations from './fixtures/storage-locations.json';
import deck from './fixtures/deck-detail.json';
import binder from './fixtures/collection-detail.json';
import { DECK } from './support/deck-layout-dialogs';
import { openAddCards, openDeckDrawer, DECK_READY } from './support/deck-page';
import { closeDeckView, openDeckView, pickDeckLayout } from './support/deck-view';
import { FORUM_POST, forumPost } from './support/forum-post';
import { FIXTURE_USER } from './support/session';
import {
  capture,
  ctlHeight,
  resize,
  textScale,
  expect,
  fonts,
  openDialog,
  openRoute,
  openScreen,
  routeFixtures,
  settleLayout,
  sweepFixtures,
  test,
  tokenDump,
  COMMANDER_ROUTE,
} from './support/kit';
import { pagesFor, sharedTest } from './support/shared-parts';

const collection = '/collection/' + binder.id;
const forum = '/forum/' + FORUM_POST;
const visit = (page: Page, path: string, ready: string, signedIn = true) =>
  openRoute(page, page.context(), { id: path, path, ready, signedIn });

async function detail(page: Page, host: string) {
  if (host === 'binder') return openScreen(page, page.context(), 'binder');
  await routeFixtures(page);
  if (host === 'forum') {
    await sweepFixtures(page, 'forum-post');
    return visit(page, forum, '.card-row');
  }
  return visit(page, DECK, DECK_READY);
}

async function drawer(page: Page, host: string) {
  await detail(page, host);
  if (host === 'deck') await openAddCards(page);
  else await page.getByRole('button', { name: 'Add cards', exact: true }).click();
}

sharedTest('side panel', async (page, host) => {
  await drawer(page, host);
  return {
    root: 'app-card-search-panel.is-open',
    points: {
      header: ['.panel-header'],
      title: ['.panel-title'],
      close: ['.panel-close', 'right'],
      search: ['.search-input', 'left', 'top', '.search-input-row'],
    },
  };
});

sharedTest('side panel tabs', async (page, host) => {
  await routeFixtures(page);
  await page.route('**/api/decks/' + deck.id, (r) =>
    r.fulfill({
      json: { ...deck, format: 'commander', commanderOracleId: deck.cards[0].oracleId },
    }),
  );
  await visit(page, DECK, DECK_READY);
  await openDeckDrawer(page, host as 'rules' | 'commander' | 'stats');
  await expect(page.locator('.panel-tabs [data-tab=' + host + ']')).toHaveAttribute(
    'aria-selected',
    'true',
  );
  return {
    root: '.side-panel.is-open',
    points: {
      header: ['.side-panel-header'],
      tabs: ['.panel-tabs'],
      close: ['.side-panel-close', 'right'],
      Rules: ['[data-tab=rules]'],
      Commander: ['[data-tab=commander]'],
      Insights: ['[data-tab=stats]'],
    },
  };
});

sharedTest('column and group headings', async (page, host) => {
  const isBinder = host.startsWith('binder');
  await detail(page, isBinder ? 'binder' : host);
  if (host === 'free') await pickDeckLayout(page, 'Free arrange');
  else if (host !== 'forum') {
    const view = await openDeckView(page);
    const layout = host.endsWith(' list') ? 'List' : host === 'stacks' ? 'Stacks' : 'Grid';
    await view.getByRole('radio', { name: layout, exact: true }).click();
    await view.getByRole('combobox', { name: /^Group by/ }).click();
    await page.getByRole('option', { name: 'Type', exact: true }).click();
    await closeDeckView(page);
  }
  return {
    root: isBinder ? '.col-group-header' : host === 'free' ? '.free-col-header' : '.group-header',
    points: {
      name: ['.col-group-label,.group-label'],
      count: ['.col-group-count,.group-count'],
    },
  };
});

sharedTest('filter panel', async (page, host) => {
  await detail(page, host);
  await openDialog(page, 'Filters');
  return {
    root: '.binder-panel',
    points: {
      heading: ['header strong'],
      Done: ['.done', 'right'],
      Creature: ['[data-chips=types] button:has-text("Creature")', 'left', 'top', '.chip-row'],
    },
  };
});

sharedTest('search filter panel', async (page, host) => {
  await routeFixtures(page);
  await sweepFixtures(page, 'deck-detail');
  if (host === 'commander search')
    await page.route('**/api/decks/' + deck.id, (r) => {
      expect(r.request().method()).toBe('GET');
      return r.fulfill({ json: { ...deck, format: 'commander' } });
    });
  await visit(page, DECK, DECK_READY);
  if (host === 'build') {
    await openDeckView(page);
    await page.locator('app-collection-view app-build-toggle button').click();
  } else {
    await openDeckDrawer(page, 'commander');
    await page.locator('.cp-portrait.no-art').click();
  }
  await page.locator('app-build-search-tools .filters').click();
  return {
    root: '.filter-sheet',
    points: {
      heading: ['header b'],
      Done: ['.done', 'right'],
      Creature: ['[data-chips=types] button:has-text("Creature")', 'left', 'top', '.chip-row'],
    },
  };
});

sharedTest('filter facets', async (page, host) => {
  if (host === 'home') await visit(page, '/', 'app-home', false);
  else if (host === 'forum') await detail(page, host);
  else await drawer(page, host);
  const scope = page.locator('app-filter-facets');
  await scope.waitFor({ state: 'attached' });
  const menu = page.locator('.cgf-menu-btn');
  if (await menu.isVisible()) await menu.click();
  const toggle = scope.locator('.fx-toggle.is-collapsed');
  if (await toggle.isVisible()) await toggle.click();
  return {
    root: 'app-filter-facets .fx-types .chip-row',
    points: {
      Creature: ['button:has-text("Creature")'],
      Land: ['button:has-text("Land")'],
    },
  };
});

sharedTest('view menu', async (page, host) => {
  await detail(page, host);
  const view = await openDeckView(page);
  const grid = view.getByRole('radio', { name: 'Grid', exact: true });
  if ((await grid.getAttribute('aria-checked')) === 'false') await grid.click();
  return {
    root: '.view-panel',
    points: {
      heading: ['header'],
      Done: ['header button', 'right'],
      List: ['.layout-line button:has-text("List")'],
      Grid: ['.layout-line button:has-text("Grid")'],
      Build: ['app-build-toggle button', 'right'],
      group: ['.sort-select-menu .asm-btn'],
      sort: ['.sort-line .asm-btn'],
      direction: ['.direction', 'right'],
      full: ['.show-toggle button:has-text("Full card")'],
      half: ['.show-toggle button:has-text("Half")'],
      name: ['.show-toggle button:has-text("Name")'],
      text: ['.show-toggle button:has-text("Text")'],
      smaller: ['.size-line .zoom-btn:first-child'],
      size: ['input[type=range]'],
      larger: ['.size-line .zoom-btn:last-child', 'right'],
      reset: ['footer button', 'left', 'top', 'footer'],
    },
  };
});

async function openEmpty(page: Page, host: string) {
  await routeFixtures(page);
  const path = { collections: '/collection', decks: '/deck', binder: collection, deck: DECK }[
    host
  ]!;
  const url =
    '/api' +
    (host === 'binder'
      ? '/collections/' + binder.id + '/query'
      : host === 'deck'
        ? '/decks/' + deck.id
        : path + 's');
  await page.route('**' + url, (r) => {
    expect(r.request().method()).toBe(host === 'binder' ? 'POST' : 'GET');
    const json =
      host === 'binder'
        ? {
            ...binder,
            cards: [],
            pageData: {
              ...binder.pageData,
              total: 0,
              totalRows: 0,
              valuation: { value: 0, priced: 0, copies: 0 },
            },
          }
        : host === 'deck'
          ? { ...deck, cards: [] }
          : [];
    return r.fulfill({ json });
  });
  await visit(page, path, '.empty-state');
}

sharedTest('empty state', async (page, host) => {
  await openEmpty(page, host);
  return {
    root: '.empty-state',
    points: {
      icon: ['.empty-icon', 'center'],
      title: ['.empty-title', 'center'],
      hint: ['.empty-sub', 'center'],
      action: ['button', 'center'],
    },
  };
});

test('empty pages show the whole primary action without scrolling', async ({ context }, info) => {
  test.skip(!['se-375', 'desktop-1280', 'forced-colors'].includes(info.project.name));
  for (const host of pagesFor('empty state')) {
    const page = await context.newPage();
    await fonts(page, 'dejavu');
    await openEmpty(page, host);
    await settleLayout(page);
    const action = page.locator('.empty-state button');
    await capture(page, 'primary-' + host);
    await expect.soft(action, host).toBeInViewport({ ratio: 1, timeout: 1500 });
    const [style] = await tokenDump(action);
    expect
      .soft(style.box.height, host)
      .toBe(ctlHeight(info.project.use.hasTouch, page.viewportSize()!.width));
    expect.soft(style.fontSize, host).toBe(info.project.use.hasTouch ? '14px' : '13px');
    if (info.project.use.forcedColors !== 'active') {
      const duplicate = page.locator(
        'header .create-btn, .detail-header .add-btn, .header-add-btn',
      );
      const [header] = await tokenDump(duplicate);
      expect.soft(style.background, host).toBe('rgb(184, 0, 224)');
      expect.soft(header.background, host).toBe('rgb(27, 27, 31)');
    }
    if (host === 'deck') {
      await context.setOffline(true);
      await expect(action).toBeDisabled();
      const look = () =>
        action.evaluate((el) => {
          const { backgroundColor, borderColor, transform } = getComputedStyle(el);
          return { backgroundColor, borderColor, transform };
        });
      await page.mouse.move(0, 0);
      await settleLayout(page);
      const resting = await look();
      await action.hover({ force: true });
      await settleLayout(page);
      expect.soft(await look(), 'a disabled button under the pointer').toEqual(resting);
      // The pointer must reach the button itself, or its reason is never shown.
      expect
        .soft(
          await action.evaluate((el) => {
            const { x, y, width, height } = el.getBoundingClientRect();
            const hit = document.elementFromPoint(x + width / 2, y + height / 2);
            return hit?.closest('[title]')?.getAttribute('title') ?? null;
          }),
        )
        .toBe('Needs a connection');
      await context.setOffline(false);
      await expect(action).toBeEnabled();
    }
    if (info.project.use.hasTouch) {
      await resize(page, { width: 667, height: 375 });
      // As the page opens: the checks above may have scrolled it towards the button.
      await page.evaluate(() => {
        for (const el of Array.from(document.querySelectorAll('*'))) el.scrollTop = 0;
      });
      await settleLayout(page);
      await expect.soft(action, host + ' at 667 x 375').toBeInViewport({ ratio: 1, timeout: 1500 });
      await capture(page, 'primary-667-' + host);
    }
    if (info.project.use.hasTouch && (host === 'collections' || host === 'decks')) {
      await resize(page, { width: 320, height: 568 });
      await textScale(page, 2);
      await expect.soft(action, host).toBeInViewport({ ratio: 1, timeout: 1500 });
    }
    await page.close();
  }
});

test('the header action is purple except while the page is empty', async ({ context }, info) => {
  test.skip(!['se-375', 'desktop-1280'].includes(info.project.name));
  const purple = 'rgb(184, 0, 224)';
  const header = 'header .create-btn, .detail-header .add-btn, .header-add-btn';
  const cases = [
    ['collections', '/collection', '**/api/collections', '.collection-card'],
    ['decks', '/deck', '**/api/decks', '.deck-card'],
    ['binder', collection, null, '.card-wrap'],
    ['deck', DECK, null, DECK_READY],
  ] as const;
  for (const [host, path, list, filled] of cases) {
    // Only the two lists show a header button before, or without, an answer.
    for (const state of list ? (['filled', 'failed', 'loading'] as const) : (['filled'] as const)) {
      const page = await context.newPage();
      await routeFixtures(page);
      if (list && state !== 'filled')
        await page.route(list, (r) =>
          state === 'failed' ? r.fulfill({ status: 500, json: {} }) : undefined,
        );
      const ready = { filled, failed: 'app-load-error', loading: '.loading-state' }[state];
      // A held read never lets the network go idle, so wait for the loading view alone.
      const opening = visit(page, path, ready);
      if (state === 'loading') opening.catch(() => undefined);
      else await opening;
      await page.locator(ready).first().waitFor();
      await expect
        .soft(page.locator(header), host + ' ' + state)
        .toHaveCSS('background-color', purple);
      await page.close();
    }
  }
});

const failures: Record<string, [string, string]> = {
  collections: ['/collection', 'collections'],
  decks: ['/deck', 'decks'],
  binder: [collection, 'collections/' + binder.id + '/query'],
  deck: [DECK, 'decks/' + deck.id],
  players: ['/community/players', 'users'],
  profile: ['/u/bob', 'users/bob'],
  account: ['/account', 'profile/me'],
  posts: ['/community/forum', 'forum'],
  forum: [forum, 'forum/' + FORUM_POST],
  commanders: ['/community/commanders', 'commanders'],
  commander: [COMMANDER_ROUTE.path, 'commanders/' + COMMANDER_ROUTE.path.split('/').pop()],
  rules: ['/kb', 'rules'],
  security: ['/account/security', 'account'],
  sharing: ['/account/sharing', 'profile/me/collection-visibility'],
  public: ['/u/bob/collection', 'public-collections/bob/summary'],
};

for (const part of ['load error', 'inline load error'] as const)
  sharedTest(part, async (page, host) => {
    await routeFixtures(page);
    if (host === 'commander') await sweepFixtures(page, 'commander-detail');
    if (host === 'account' || host === 'security') await sweepFixtures(page, host);
    const [path, endpoint] = failures[host];
    await page.route(new RegExp('/api/' + endpoint + '(\\?.*)?$'), (r) => {
      expect(r.request().method()).toBe(host === 'binder' ? 'POST' : 'GET');
      return r.fulfill({ status: 500, json: {} });
    });
    await visit(
      page,
      path,
      'app-load-error',
      !['players', 'commanders', 'commander', 'profile', 'rules', 'public'].includes(host),
    );
    return {
      root: 'app-load-error',
      points: {
        title: ['.empty-title', 'center', 'top', '.le-text'],
        retry: ['.le-action', 'center', 'top', '.le-actions'],
      },
    };
  });

sharedTest('confirm window', async (page, host) => {
  if (host === 'collections' || host === 'decks') {
    await openScreen(page, page.context(), host === 'collections' ? 'binders' : 'decks');
    await openDialog(page, 'Delete binder');
  } else if (host === 'column') {
    await detail(page, 'deck');
    await pickDeckLayout(page, 'Free arrange');
    await page.locator('app-binder-search input').first().fill('no matches');
    await page.locator('.col-options').first().click();
    await page.getByRole('menuitem', { name: 'Remove column' }).click();
  } else if (host === 'bulk') {
    await detail(page, 'binder');
    await page.locator('.collection-select').press('Enter');
    await page.locator('.tile-select').first().press('Space');
    await page.locator('.select-edit-btn').press('Enter');
    await page.getByRole('button', { name: /Remove 1 card/ }).click();
  } else if (host === 'location') {
    await detail(page, 'binder');
    await openDialog(page, 'Card modal');
    await page.getByRole('tab', { name: 'Owned details' }).click();
    await page.locator('.cm-manage').click();
    await page.route('**/api/storage-locations/' + locations[0].id + '/usage', (r) => {
      expect(r.request().method()).toBe('GET');
      return r.fulfill({ json: { cards: 0 } });
    });
    await page.locator('.lm-delete').first().click();
  } else {
    await routeFixtures(page);
    if (host === 'profile') {
      await sweepFixtures(page, 'profile');
      await visit(page, '/u/other-player', '.content-menu-btn');
    } else {
      await page.route('**/api/forum/' + FORUM_POST + '*', (r) =>
        r.fulfill({
          contentType: 'application/json',
          body: forumPost(host === 'post' ? FIXTURE_USER : undefined),
        }),
      );
      await visit(page, forum, '.content-menu-btn');
    }
    await page.locator('.content-menu-btn').first().click();
    await page.getByRole('menuitem', { name: host === 'post' ? 'Delete post' : /^Block/ }).click();
  }
  return {
    root: '.confirm-modal',
    points: {
      title: ['h2'],
      body: ['.confirm-body'],
      cancel: ['.confirm-cancel', 'left', 'bottom', '.confirm-actions'],
      confirm: ['.confirm-ok', 'right', 'bottom'],
    },
  };
});

test('deck title keeps its place while loading', async ({ page }, info) => {
  test.skip(!['se-375', 'desktop-1280'].includes(info.project.name));
  await fonts(page, 'dejavu');
  await routeFixtures(page);
  let release!: () => void;
  const hold = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/api/decks/' + deck.id, async (r) => {
    expect(r.request().method()).toBe('GET');
    await hold;
    await r.fallback();
  });
  // openRoute waits for network idle, so release the held read from the loading view.
  const opening = visit(page, DECK, DECK_READY);
  const position = async (state: string) => {
    await settleLayout(page);
    const [frame, arrow, title] = await tokenDump(
      page.locator('.detail-header,.detail-header .back-btn,.detail-header h1'),
    );
    await capture(page, 'deck-title-' + state);
    return {
      left: title.box.x - frame.box.x,
      top: title.box.y - frame.box.y,
      beside: title.box.x >= arrow.box.x + arrow.box.width,
    };
  };
  await page.locator('.header-name.is-loading').waitFor();
  await expect(page.locator('.brand-intro')).toHaveCount(0);
  await expect(page.locator('.header-name.is-loading')).toHaveText('Loading…');
  const before = await position('loading');
  const recording = await page.evaluateHandle(() => {
    const frames: number[][] = [];
    let id: number;
    function record() {
      // Keep sampling even if a whole part goes missing for one frame.
      const box = (selector: string) => document.querySelector(selector)?.getBoundingClientRect();
      const title = box('.detail-header h1');
      const back = box('.detail-header .back-btn');
      const cover = box('.detail-header .header-cover');
      frames.push(
        [
          performance.now(),
          title?.x,
          title?.y,
          title?.height,
          back?.x,
          back?.y,
          cover?.x,
          cover?.y,
          box('.detail-header')?.height,
          box('.detail-body')?.top,
        ].map((value) => value ?? -1),
      );
      id = requestAnimationFrame(record);
    }
    record();
    return () => {
      cancelAnimationFrame(id);
      return frames;
    };
  });
  release();
  await opening;
  await expect(page.locator('.detail-header h1')).toHaveText(deck.name);
  const after = await position('loaded');
  const frames = await recording.evaluate((stop) => stop());
  expect(frames.length).toBeGreaterThan(1);
  const jump = frames.find((frame) =>
    frame.some((value, i) => i > 0 && (value < 0 || Math.abs(value - frames[0][i]) > 1)),
  );
  expect.soft(jump, 'first shifted frame from ' + frames[0]).toBeUndefined();
  expect(before, 'deck title while loading compared with the loaded name').toEqual(after);
});
