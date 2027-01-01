import type { Page } from '@playwright/test';
import binder from './fixtures/collection-detail.json';
import { deck100 } from './support/deck-100';
import { DECK } from './support/deck-layout-dialogs';
import { DECK_READY, openMore, moreItem, openDeckDrawer } from './support/deck-page';
import { openDeckView } from './support/deck-view';
import { holdsStill, type PanelAction, type allowedMovements } from './support/holds-still';
import {
  textScale,
  capture,
  expect,
  fonts,
  openRoute,
  openScreen,
  sweepFixtures,
  routeFixtures,
  settleLayout,
  test,
} from './support/kit';
import { ruleDeck } from './support/rule-deck';
import { FIXTURE_USER } from './support/session';

for (const [kind, px, duration] of [
  ['one frame', 2, 1],
  ['rounding', 0.5, 1],
  ['exactly one pixel', 1, 1],
  ['moves and returns', 8, 3],
] as const) {
  test('holdsStill detects movement above one pixel: ' + kind, async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop-1280', 'the helper is the same in every project');
    await fonts(page, 'dejavu');
    await page.setContent(`
      <button>Open</button><div id="box" style="width:40px;height:20px"></div><aside hidden>Panel</aside>
      <script>
        document.querySelector('button').onclick = () => {
          const panel = document.querySelector('aside');
          panel.hidden = false;
          panel.animate([{opacity:0},{opacity:1}], 160);
          let frame = 0;
          function tick() {
            frame++;
            if (frame === 2) box.style.translate = '${px}px';
            if (frame === 2 + ${duration}) box.style.translate = 'none';
            else requestAnimationFrame(tick);
          }
          requestAnimationFrame(tick);
        };
      </script>`);
    const check = holdsStill(page, { press: 'button', visible: 'aside' }, { 'test box': '#box' });
    if (px > 1) await expect(check).rejects.toThrow(/test box.*ms.*40.*20.*40.*20/);
    else await check;
    await expect(page.locator('aside')).toBeVisible();
    await expect(page.locator('#box')).toHaveCSS('translate', 'none');
  });
}

test('holdsStill rejects a vanished box and an ineffective press', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop-1280', 'the helper is the same in every project');
  await fonts(page, 'dejavu');
  await page.setContent(`<button>Open</button><div>Sol Ring</div><aside hidden>Panel</aside>`);
  const check = () =>
    holdsStill(
      page,
      { press: 'button', visible: 'aside' },
      { 'first card, Sol Ring': 'div' },
      { timeout: 500 },
    );
  await expect(check()).rejects.toThrow(/expected visible aside/);
  await page.locator('button').evaluate((el) => {
    el.onclick = () => {
      document.querySelector('aside')!.hidden = false;
      document.querySelector('div')!.remove();
    };
  });
  await expect(check()).rejects.toThrow(/first card, Sol Ring.*ms.*vanished/);
});

// Eight mana-value columns, including lands. Full cards expose the one-frame
// resize even when the drawer finishes where it started.
async function commanderDeck(page: Page) {
  await routeFixtures(page);
  await fonts(page, 'dejavu');
  const deck = deck100();
  deck.cards.forEach(({ cardDetails, oracleId }, i) =>
    Object.assign(cardDetails, {
      cardId: oracleId,
      manaValue: i < 64 ? 1 + (i % 7) : 0,
      legalities: { commander: 'legal' },
    }),
  );
  await page.route('**/api/preferences', (r) =>
    r.fulfill({ json: { deckLayout: 'stacks', deckGroup: 'cmc', deckDisplay: 'full' } }),
  );
  return {
    ...deck,
    name: 'Commander deck',
    format: 'commander',
    legality: { isLegal: false, cardCount: 100, issues: ['NoCommander'], cards: [] },
  };
}

// On desktop a Commander deck uses the page drawer. Modern has Build's own Rules sheet.
async function buildDeck(page: Page) {
  const deck = await ruleDeck(page);
  const lands = deck.cards.slice(73, 91).map(({ cardDetails }) => {
    cardDetails['legalities'] = { modern: 'legal' };
    return cardDetails;
  });
  await page.route('**/api/cards/search*', (r) => {
    const params = new URL(r.request().url()).searchParams;
    expect(r.request().method()).toBe('GET');
    expect(Object.fromEntries(params)).toEqual({
      q: 'cmc>=0 f:modern',
      limit: '20',
      offset: '0',
      sortBy: 'popular',
      sortDir: 'asc',
      matchCase: 'false',
      matchWord: 'false',
      useRegex: 'false',
    });
    return r.fulfill({ json: lands });
  });
  return deck;
}

async function arrive(
  page: Page,
  host: 'deck' | 'binder',
  build = false,
  count = 0,
  layout?: 'list' | 'free',
) {
  await sweepFixtures(page, host === 'deck' ? 'deck-detail' : 'binder');
  // Free arrange is kept on the device, not in the account.
  if (layout === 'free')
    await page.addInitScript(
      (id) => localStorage.setItem('deck-layout-free-' + id, '1'),
      DECK.split('/')[2],
    );
  if (host === 'deck') {
    const json = build ? await buildDeck(page) : await commanderDeck(page);
    if (layout)
      await page.route('**/api/preferences', (r) =>
        r.fulfill({ json: { deckLayout: layout, deckGroup: 'cmc', deckDisplay: 'full' } }),
      );
    if (count) {
      for (const i of [0, 1]) {
        const card = json.cards[i];
        card.oracleId = '0000cccc-0000-4000-8000-00000000000' + (i + 1);
        Object.assign(card.cardDetails, { oracleId: card.oracleId, cardId: card.oracleId });
      }
      Object.assign(json, {
        legality: { ...json.legality, isLegal: true, issues: [] },
        commanderOracleId: json.cards[0].oracleId,
        secondaryCommanderOracleId: count === 2 ? json.cards[1].oracleId : null,
        notes: Array.from({ length: 30 }, (_, i) => 'Turn ' + (i + 1)).join('\n'),
      });
      ['Tymna the Weaver', 'Thrasios, Triton Hero'].forEach((name, i) =>
        Object.assign(json.cards[i].cardDetails, {
          name,
          supertypes: ['Legendary'],
          cardTypes: ['Creature'],
          colorIdentity: i ? ['U', 'G'] : ['W', 'B'],
          imageUriArtCrop: String(json.cards[i].cardDetails['imageUriNormal']).replace(
            '/normal/',
            '/art_crop/',
          ),
        }),
      );
    }
    await page.route('**/api/decks/' + json.id, (r) => {
      expect(r.request().method()).toBe('GET');
      return r.fulfill({ json });
    });
    await openRoute(page, page.context(), {
      id: 'deck-detail',
      path: DECK,
      ready: DECK_READY,
      signedIn: true,
    });
  } else {
    await fonts(page, 'dejavu');
    await openScreen(page, page.context(), 'binder', { worstCase: true });
  }
  if (build) {
    await openDeckView(page);
    await page.locator('.view-panel .build-toggle').click();
    // Let the initial search debounce expire on the kit's fixed clock.
    if (host === 'deck')
      await page.clock.setFixedTime(await page.evaluate(() => Date.now() + 5000));
    await expect(
      page
        .locator(host === 'deck' ? '#build-results app-deck-build-row' : '.side-list-row')
        .first(),
    ).toBeVisible();
  }
}

type Movement = keyof typeof allowedMovements;
type Press = PanelAction['press'];
async function step(page: Page, name: string, action: PanelAction, movement?: Movement) {
  const label = test.info().title + '-' + name;
  if (process.env['CAPTURE_DIR']) {
    await settleLayout(page);
    await capture(page, label + '-before');
  }
  try {
    await holdsStill(page, action, undefined, { movement });
  } finally {
    await capture(page, label + '-after');
  }
}

async function pair(page: Page, press: Press, panel: string, close: Press, movement?: Movement) {
  await step(page, 'open', { press, visible: panel }, movement);
  await step(page, 'close', { press: close, gone: panel }, movement);
}

// Raise and dismiss the shell's real offer without also deleting a measured card.
function undo(page: Page, id: string, show: boolean) {
  return page.evaluateHandle(
    ({ show, owner, id }) =>
      () => {
        const ng = (window as any).ng;
        const component = ng.getComponent(
          document.querySelector('.app-shell > app-collection-undo'),
        );
        if (show)
          component.undo.show({
            token: '1162',
            owner,
            collections: [id],
            kind: 'remove',
            expires: Date.now() + 5000,
          });
        else component.undo.hide();
        ng.applyChanges(component);
      },
    { show, owner: FIXTURE_USER, id },
  );
}

const drawers = {
  Rules: {
    press: '.deck-status-btn',
    panel: '.side-panel.is-open app-deck-status-panel',
    key: 'rules',
  },
  Commander: { press: '.tool-btn--cmdr', panel: '.side-panel.is-open .cp-panel', key: 'commander' },
  Insights: {
    press: '.deck-insights-btn',
    panel: '.side-panel.is-open app-deck-insights',
    key: 'stats',
  },
} as const;
const names = Object.keys(drawers) as (keyof typeof drawers)[];

test.describe('panel movement', () => {
  test.beforeEach(({}, info) => {
    const project = info.project.name;
    test.skip(
      !['desktop-1280', 'se-375'].includes(project) &&
        !(
          project === 'desktop-1920' && /^deck (Rules|Commander|Insights|Stats)/.test(info.title)
        ) &&
        !(['forced-colors', 'reduced-motion'].includes(project) && info.title === 'deck Rules'),
    );
  });

  for (const host of ['deck', 'binder'] as const) {
    for (const [panel, press, box, close] of [
      ['Filters', '.filters-trigger', '.binder-panel', '.binder-panel .done'],
      ['View', '.view-trigger', '.view-panel', '.view-panel header button'],
    ]) {
      test(host + ' ' + panel, async ({ page }) => {
        await arrive(page, host);
        await pair(page, press, box, close);
      });
    }
    test(host + ' Undo', async ({ page }) => {
      await arrive(page, host);
      const id = host === 'deck' ? DECK.split('/')[2] : binder.id;
      await pair(
        page,
        await undo(page, id, true),
        '.collection-undo-banner',
        await undo(page, id, false),
      );
    });
    test(host + ' offline', async ({ page }) => {
      await arrive(page, host);
      const event = (name: string) =>
        page.evaluateHandle(
          (n) => () => {
            window.dispatchEvent(new Event(n));
          },
          name,
        );
      await pair(
        page,
        await event('offline'),
        '.status-line.is-up',
        await event('online'),
        'offline',
      );
    });
  }

  for (const name of names) {
    const drawer = drawers[name];
    test('deck ' + name, async ({ page }) => {
      await arrive(page, 'deck');
      await pair(page, drawer.press, drawer.panel, '.side-panel-close');
    });
    for (const to of names) {
      if (to === name) continue;
      test('deck ' + name + ' to ' + to, async ({ page }, info) => {
        await arrive(page, 'deck');
        await openDeckDrawer(page, drawer.key);
        await expect(page.locator(drawer.panel)).toBeVisible();
        await step(page, 'switch', {
          press: info.project.use.hasTouch
            ? '.panel-tabs [data-tab=' + drawers[to].key + ']'
            : drawers[to].press,
          visible: drawers[to].panel,
          gone: drawer.panel,
        });
      });
    }
  }

  test('deck Stats to Mana', async ({ page }) => {
    await arrive(page, 'deck');
    await openDeckDrawer(page, 'stats');
    const stats = drawers.Insights.panel;
    const mana = '.mana-panel-wrap.is-open .mana-body';
    await step(page, 'switch', {
      press: page.getByRole('radio', { name: 'Mana', exact: true }),
      visible: mana,
      gone: stats,
    });
    await step(page, 'back', {
      press: page.getByRole('radio', { name: 'Stats', exact: true }),
      visible: stats,
      gone: mana,
    });
  });

  test('deck More', async ({ page }) => {
    await arrive(page, 'deck');
    await pair(page, '.deck-more-btn', '#deck-more-menu', '.deck-more-btn');
  });

  test('deck format', async ({ page }) => {
    await arrive(page, 'deck');
    await openDeckDrawer(page, 'rules');
    await pair(page, '.format-btn', '#format-menu', '.format-btn');
  });

  test('deck rename', async ({ page }, info) => {
    await arrive(page, 'deck');
    const press = info.project.use.hasTouch
      ? moreItem(await openMore(page), 'Rename')
      : '.rename-btn';
    await step(page, 'open', { press, visible: '.rename-input' });
    await step(page, 'cancel', { press: '.rename-input', input: 'Escape', gone: '.rename-input' });
  });

  test('binder Insights', async ({ page }) => {
    await arrive(page, 'binder');
    await pair(page, '.insights-btn', 'app-collection-insights', '.insights-btn', 'insights');
  });

  for (const opening of [true, false]) {
    test('binder count ' + (opening ? 'open' : 'close'), async ({ page }) => {
      await arrive(page, 'binder');
      const press = page.locator('.card-tile .ct-art').first();
      if (opening) await step(page, 'tap', { press, input: 'touch', visible: '.qty-sheet' });
      else {
        await press.evaluate((el) =>
          el.dispatchEvent(new PointerEvent('click', { pointerType: 'touch', bubbles: true })),
        );
        await expect(page.locator('.qty-sheet')).toBeVisible();
        await step(page, 'close', { press: '.qty-sheet-close', gone: '.qty-sheet' });
      }
    });
  }

  test('deck Build', async ({ page }, info) => {
    await arrive(page, 'deck', true);
    await pair(
      page,
      '.workspace .rules',
      '.workspace .sheet[aria-label="Rules"]',
      '.workspace .sheet .done',
    );
    await step(page, 'filters', { press: '.workspace .filters', visible: '.filter-sheet' });
    await step(page, 'sets', { press: '.set-choice .asm-btn', visible: '.asm-menu' });
    await step(page, 'close sets', {
      press: info.project.use.hasTouch ? '.asm-menu header button' : '.set-choice .asm-btn',
      gone: '.asm-menu',
    });
    await step(page, 'close filters', { press: '.filter-sheet .done', gone: '.filter-sheet' });
  });

  test('binder Build', async ({ page }, info) => {
    await arrive(page, 'binder', true);
    // No Rules in a binder. Its desktop filters are always expanded.
    if (info.project.use.hasTouch)
      await step(page, 'filters', { press: '.fx-toggle', visible: '.fx-color-group' });
    await pair(
      page,
      'app-set-picker .asm-btn',
      '.asm-menu',
      info.project.use.hasTouch ? '.asm-menu header button' : 'app-set-picker .asm-btn',
    );
    if (info.project.use.hasTouch)
      await step(page, 'close filters', { press: '.fx-toggle', gone: '.fx-color-group' });
  });
});

for (const method of ['wheel', 'keyboard', 'focus'])
  test('last column clears Rules by ' + method, async ({ page }, info) => {
    test.skip(!info.project.name.startsWith('desktop'));
    await arrive(page, 'deck');
    const area = page.locator('.groups-area');
    const last = page.locator('.cmc-group').last().locator('.visual-card').first();
    await expect(last).toBeVisible();
    await settleLayout(page);
    const original = await last.boundingBox();
    const tools = await page.locator('.cgf-row').boundingBox();
    await openDeckDrawer(page, 'rules');
    await settleLayout(page);
    const edge = (await page.locator('.side-panel').boundingBox())!.x;
    expect(await last.boundingBox()).toEqual(original);
    expect(original!.x).toBeGreaterThan(edge);
    if (method === 'wheel') {
      await page.mouse.move(500, 400);
      await page.mouse.wheel(800, 0);
    } else if (method === 'keyboard') {
      await area.focus();
      await expect(area).toBeFocused();
      for (let i = 0; i < 14; i++) await page.keyboard.press('ArrowRight');
    } else {
      await last.locator('.card-open').focus();
      await expect(last.locator('.card-open')).toBeFocused();
    }
    await expect
      .poll(async () => {
        const r = (await last.boundingBox())!;
        return r.x + r.width;
      })
      .toBeLessThanOrEqual(edge - 4);
    expect(await page.locator('.cgf-row').boundingBox()).toEqual(tools);
    await page.locator('.deck-status-btn').click();
    await expect.poll(() => area.evaluate((a) => a.scrollLeft)).toBe(0);
  });
const PANELS = ['desktop-1280', 'se-375'];

test('binder Add cards overlays the grid', async ({ page }, info) => {
  test.skip(![...PANELS, 'desktop-1920'].includes(info.project.name));
  await arrive(page, 'binder');
  await pair(
    page,
    '.detail-header .add-btn',
    'app-card-search-panel.is-open',
    info.project.use.hasTouch
      ? 'app-card-search-panel.is-open .panel-close'
      : '.detail-header .add-btn',
  );
});

// The panels beside the tabbed one, with what opens and closes each.
const others = {
  'Add cards': {
    more: null,
    panel: 'app-card-search-panel.is-open',
    close: 'app-card-search-panel.is-open .panel-close',
  },
  'Suggest cards': {
    more: 'Suggest cards',
    panel: '.suggestions-panel-wrap.is-open',
    close: '.sugg-close',
  },
  'Refine with AI': {
    more: 'Refine with AI',
    panel: '.refine-panel-wrap.is-open',
    close: '.rf-close',
  },
  Tags: { more: 'Tags', panel: '.side-panel.is-open .cp-panel--tags', close: '.side-panel-close' },
  Notes: {
    more: 'Notes',
    panel: '.side-panel.is-open .cp-panel--notes',
    close: '.side-panel-close',
  },
} as const;
type Other = keyof typeof others;

/** The control that opens `name`; More is opened first when the panel is one of its items. */
async function opener(page: Page, name: Other): Promise<Press> {
  // With room in the header, its own tag line opens Tags and More leaves them out.
  if (name === 'Tags' && (await page.locator('.deck-tag-summary').isVisible()))
    return '.deck-tag-summary';
  const item = others[name].more;
  return item ? moreItem(await openMore(page), item) : '.header-add-btn';
}

for (const name of Object.keys(others) as Other[])
  test('the deck holds still around ' + name, async ({ page }, info) => {
    test.skip(!PANELS.includes(info.project.name));
    await arrive(page, 'deck');
    await pair(page, await opener(page, name), others[name].panel, others[name].close);
  });

test('the deck holds still switching between every kind of panel', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop-1280');
  await arrive(page, 'deck');
  await openDeckDrawer(page, 'rules');
  let from: string = drawers.Rules.panel;
  for (const name of Object.keys(others) as Other[]) {
    const to = others[name].panel;
    await step(page, name, { press: await opener(page, name), visible: to, gone: from });
    from = to;
  }
  await step(page, 'Rules', {
    press: '.deck-status-btn',
    visible: drawers.Rules.panel,
    gone: from,
  });
});

// Add cards is the wider panel: with the board scrolled to its end, the narrower one that
// follows must not take that room back.
test('a board scrolled to its end holds still when a narrower panel follows', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop-1280');
  await arrive(page, 'deck');
  await openDeckDrawer(page, 'add');
  const area = page.locator('.groups-area');
  await settleLayout(page);
  await area.evaluate((el) => (el.scrollLeft = el.scrollWidth));
  expect(await area.evaluate((el) => el.scrollLeft)).toBeGreaterThan(400);
  await step(page, 'switch', {
    press: '.deck-status-btn',
    visible: drawers.Rules.panel,
    gone: others['Add cards'].panel,
  });
});

for (const layout of ['list', 'free'] as const)
  test('the ' + layout + ' view holds still around Rules', async ({ page }, info) => {
    test.skip(!PANELS.includes(info.project.name));
    await arrive(page, 'deck', false, 0, layout);
    await expect(page.locator('.groups-area.is-' + layout)).toBeVisible();
    await pair(page, drawers.Rules.press, drawers.Rules.panel, '.side-panel-close');
  });

// At 520 px high the rows scroll with the board, so their place is not where they are now.
for (const host of ['deck', 'binder'] as const)
  test(`a short ${host} page keeps its rows clear after a scroll`, async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop-1280');
    await page.setViewportSize({ width: 1280, height: 520 });
    await arrive(page, host);
    const area = page.locator(host === 'deck' ? '.groups-area' : '.grid-area');
    await area.evaluate((el) => (el.scrollTop = 500));
    if (host === 'deck') await openDeckDrawer(page, 'rules');
    else await page.locator('.detail-header .add-btn').click();
    const panel = page.locator(
      host === 'deck' ? '.side-panel.is-open' : 'app-card-search-panel.is-open',
    );
    await settleLayout(page);
    await area.evaluate((el) => (el.scrollTop = 0));
    await settleLayout(page);
    // The binder's filters are a rail beside the board here; the deck's stand above it.
    if (host === 'deck') {
      const rows = (await page.locator('app-card-grid-filters').boundingBox())!;
      expect((await panel.boundingBox())!.y).toBeGreaterThanOrEqual(rows.y + rows.height - 1);
    }
    await page.locator('.view-trigger').click({ trial: true, timeout: 3000 });
  });

test('large text on a small window leaves the panel 320 px', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop-1280');
  await page.setViewportSize({ width: 900, height: 700 });
  await arrive(page, 'deck');
  await textScale(page, 2);
  await openDeckDrawer(page, 'rules');
  await settleLayout(page);
  await capture(page, 'rules-900x700-large');
  expect((await page.locator('.side-panel').boundingBox())!.height).toBeGreaterThanOrEqual(319);
});
for (const count of [0, 1, 2])
  test('Commander layout with ' + count + ' chosen', async ({ page }, info) => {
    test.skip(
      ![
        'desktop-1280',
        'desktop-1920',
        'se-375',
        'forced-colors',
        'phone-landscape',
        'ipad-744',
      ].includes(info.project.name),
    );
    await arrive(page, 'deck', false, count);
    await openDeckDrawer(page, 'commander');
    const panel = page.locator('.side-panel');
    await settleLayout(page);
    await capture(page, 'chosen-' + count);
    const blocks = panel.locator('app-chosen-commander');
    await expect(blocks).toHaveCount(count);
    if (!count) await expect(panel.getByText('This deck has no commander.')).toHaveCount(1);
    else {
      for (const block of await blocks.all()) {
        const picture = (await block.locator('.picture').boundingBox())!;
        expect(picture.width).toBeGreaterThan(245);
        expect(picture.height).toBeLessThan(picture.width);
        const change = (await block.locator('.change').boundingBox())!;
        const remove = (await block.locator('.remove').boundingBox())!;
        expect(change.width).toBeCloseTo(remove.width, 0);
        expect(change.y).toEqual(remove.y);
      }
      const notes = page.locator('#deck-notes');
      await expect(notes).toHaveValue(
        Array.from({ length: 30 }, (_, i) => 'Turn ' + (i + 1)).join('\n'),
      );
      if (info.project.name === 'desktop-1920' && count === 1)
        expect((await notes.boundingBox())!.height).toBeGreaterThan(240);
    }
    if (info.project.name === 'desktop-1280' || info.project.name === 'forced-colors') {
      await textScale(page, 2);
      await capture(page, 'large-' + count);
      for (const el of await panel.locator('.side-panel-body,.side-panel-header').all())
        expect(await el.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1);
    }
    await expect(panel.locator('.panel-tabs [aria-selected=true]')).toHaveText('Commander');
    await page.keyboard.press('Escape');
    await expect(page.locator('.tool-btn--cmdr')).toBeFocused();
  });

test('keyboard opens Rules and switches to Insights without moving the panel', async ({
  page,
}, info) => {
  test.skip(!['desktop-1280', 'forced-colors', 'se-375'].includes(info.project.name));
  await arrive(page, 'deck');
  await page.locator('.deck-status-btn').focus();
  await page.keyboard.press('Enter');
  await settleLayout(page);
  await expect(page.locator('.side-panel-close')).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  expect(await page.evaluate(() => document.activeElement?.textContent?.trim())).toBe('Rules');
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('.panel-tabs [data-tab=stats]')).toBeFocused();
  await expect(page.locator('.deck-insights-btn')).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Escape');
  await expect(page.locator('.deck-insights-btn')).toBeFocused();
  if (info.project.name === 'se-375') {
    await expect.poll(() => page.evaluate(() => history.state?.deckCommander)).toBeFalsy();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('ArrowLeft');
    await expect(page.locator('.panel-tabs [data-tab=commander]')).toBeFocused();
    await page.goBack();
    await expect(page.locator('.side-panel.is-open')).toHaveCount(0);
    await expect(page.locator('.tool-btn--cmdr')).toBeFocused();
    await page.goForward();
    await expect(page.locator('.side-panel.is-open .cp-panel')).toBeVisible();
    // The one entry remembers the tab last shown, not the one it was made for.
    await page.locator('.panel-tabs [data-tab=rules]').click();
    await page.goBack();
    await expect(page.locator('.side-panel.is-open')).toHaveCount(0);
    await page.goForward();
    await expect(page.locator('.side-panel.is-open app-deck-status-panel')).toBeVisible();
  }
});

test('Mana bars keep their length and system ink in forced colours', async ({ page }, info) => {
  test.skip(info.project.name !== 'forced-colors');
  await arrive(page, 'deck', false, 1);
  await openDeckDrawer(page, 'mana');
  await settleLayout(page);
  await capture(page, 'deck-mana');
  const bars = page.locator('.mana-color-bar');
  await expect(bars).toHaveCount(5);
  const values = await bars.evaluateAll((items) =>
    items.map((bar) => {
      const track = bar.parentElement!;
      return [
        getComputedStyle(bar).backgroundColor,
        Math.round((100 * bar.getBoundingClientRect().width) / track.getBoundingClientRect().width),
      ];
    }),
  );
  expect(values).toEqual([30, 28, 19, 13, 11].map((pct) => ['rgb(0, 0, 0)', pct]));
});

test('a scrolled deck keeps the drawer just below its pinned tools', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop-1280');
  await arrive(page, 'deck');
  const area = page.locator('.groups-area');
  await area.evaluate((el) => (el.scrollTop = 960));
  await settleLayout(page);
  expect(await area.evaluate((el) => el.scrollTop)).toBe(960);
  await openDeckDrawer(page, 'rules');
  await settleLayout(page);
  const drawer = await page.locator('.side-panel').boundingBox();
  const bar = (await page.locator('.filter-bar').boundingBox())!;
  expect(drawer!.y).toBeCloseTo(bar.y + bar.height, 0);
  expect(drawer!.height).toBeGreaterThan(500);
  expect(await area.evaluate((el) => el.scrollTop)).toBe(960);
});

// MtgEngine#1159: the wide drawer grows over the board, so nothing outside it may move.
test('the deck holds still as Insights goes wide and narrow', async ({ page }, info) => {
  test.skip(!['desktop-1280', 'desktop-1920'].includes(info.project.name));
  await arrive(page, 'deck');
  await openDeckDrawer(page, 'stats');
  await settleLayout(page);
  for (const name of ['wide', 'narrow']) {
    const moved = await page.evaluate(async () => {
      const watched = [
        '.detail-header',
        '.cgf-row',
        '.filters-trigger',
        '.view-trigger',
        '.groups-list .group-header',
        '.groups-list .visual-card',
      ];
      const boxes = () =>
        watched.map((s) => JSON.stringify(document.querySelector(s)!.getBoundingClientRect()));
      const area = document.querySelector('.groups-area')!;
      const before = [...boxes(), String(area.scrollWidth)];
      const moved = new Set<string>();
      document.querySelector<HTMLElement>('app-panel-width-button button')!.click();
      const end = performance.now() + 600;
      while (performance.now() < end) {
        await new Promise(requestAnimationFrame);
        [...boxes(), String(area.scrollWidth)].forEach((box, i) => {
          if (box !== before[i]) moved.add(watched[i] ?? 'the scroll width of the board');
        });
      }
      return [...moved];
    });
    expect(moved, 'going ' + name).toEqual([]);
    await expect(page.locator('.side-panel.is-wide')).toHaveCount(name === 'wide' ? 1 : 0);
  }
});
