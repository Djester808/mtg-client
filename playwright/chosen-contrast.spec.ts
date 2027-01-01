// MtgEngine#794. A chosen button must be told from its unchosen neighbour at a glance, not by
// a faint tint: their fills are at least 3:1 apart. A new one-of-several group goes here.
import type { Locator, Page } from '@playwright/test';
import deck from './fixtures/deck-detail.json';
import { ROUTES } from './routes';
import { openAddCardsPanel } from './support/add-cards-panel';
import { COMMANDER_ROUTE, routeCommanderPage } from './support/commander-page';
import { DECK_READY, openAddCards, openDeckFormat } from './support/deck-page';
import { closeDeckView, openDeckView, pickDeckLayout } from './support/deck-view';
import { FORUM_POST } from './support/forum-post';
import {
  capture,
  expect,
  openRoute,
  routeFixtures,
  settle,
  sweepFixtures,
  test,
  textScale,
} from './support/kit';

test.beforeEach(({}, info) => {
  test.skip(!['se-375', 'desktop-1280'].includes(info.project.name), 'one phone, one desktop');
});

async function paint(option: Locator) {
  return option.evaluate((button) => {
    const rgba = (value: string) => {
      const [r, g, b, a = 1] = (value.match(/[\d.]+/g) ?? []).map(Number);
      return { r, g, b, a };
    };
    // What is on screen behind the label: each translucent fill over the ones under it.
    const layers = [];
    // A segmented control fills its choice with a thumb that slides under the label.
    const thumb = button.parentElement!.querySelector(':scope > .ctl-seg-thumb');
    if (thumb && button.getAttribute('aria-checked') === 'true')
      layers.unshift(rgba(getComputedStyle(thumb).backgroundColor));
    for (let el: Element | null = button; el && layers[0]?.a !== 1; el = el.parentElement) {
      const layer = rgba(getComputedStyle(el).backgroundColor);
      if (layer.a > 0) layers.unshift(layer);
      if (layer.a === 1) break;
    }
    const fill = layers.reduce(
      (under, over) => ({
        r: over.r * over.a + under.r * (1 - over.a),
        g: over.g * over.a + under.g * (1 - over.a),
        b: over.b * over.a + under.b * (1 - over.a),
        a: 1,
      }),
      { r: 0, g: 0, b: 0, a: 1 },
    );
    const luminance = (c: { r: number; g: number; b: number }) => {
      const [r, g, b] = [c.r, c.g, c.b].map((v) =>
        v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4,
      );
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const icon = button.querySelector('i') ?? button;
    return {
      chosen: ['aria-checked', 'aria-selected'].some((a) => button.getAttribute(a) === 'true'),
      fill: luminance(fill),
      ink: luminance(rgba(getComputedStyle(icon).color)),
    };
  });
}

const ratio = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

/** `group` holds the options of one choice. Checked at rest and with the pointer on the chosen. */
async function solidChoice(page: Page, group: Locator, name: string) {
  const options = group.locator('[role="radio"], [role="tab"]');
  await expect(options.first(), `${name} is on screen`).toBeVisible();
  await page.mouse.move(0, 0);
  await page
    .locator(':focus')
    .evaluateAll((els) => els.forEach((el) => (el as HTMLElement).blur()));
  await settle(group);
  const all = await options.all();
  const looks = await Promise.all(all.map(paint));
  const at = looks.findIndex((l) => l.chosen);
  expect(at, `${name}: a chosen option`).toBeGreaterThanOrEqual(0);
  expect(looks.length, `${name}: more than one option`).toBeGreaterThan(1);
  const screen = new URL(page.url()).pathname.split('/')[1] || 'home';
  await capture(page, `chosen-${screen}-${name}-${at}`, group);
  for (const off of looks.filter((l) => !l.chosen))
    expect
      .soft(ratio(looks[at].fill, off.fill), `${name}: chosen fill against not chosen`)
      .toBeGreaterThanOrEqual(3);
  expect.soft(ratio(looks[at].ink, looks[at].fill), `${name}: ink on the fill`).toBeGreaterThan(3);

  await all[at].hover();
  await settle(group);
  const hovered = await paint(all[at]);
  expect.soft(ratio(hovered.ink, hovered.fill), `${name}: ink while hovered`).toBeGreaterThan(3);
  await page.mouse.move(0, 0);

  // A keyboard ring sits outside the fill, or differs from it.
  await all[at].focus();
  await page.keyboard.press('Shift');
  await settle(group);
  const ring = await all[at].evaluate((el) => {
    const s = getComputedStyle(el);
    return {
      drawn: s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 1,
      offset: parseFloat(s.outlineOffset),
    };
  });
  expect.soft(ring.drawn, `${name}: focus ring`).toBe(true);
  expect.soft(ring.offset, `${name}: focus ring outside the fill`).toBeGreaterThanOrEqual(0);
  await all[at].blur();
}

/** Narrow screens keep the deck and forum controls behind a menu button. */
async function menu(page: Page) {
  const button = page.locator('.cgf-menu-btn, .ff-menu-btn, .filter-toggle').first();
  if ((await button.isVisible()) && (await button.getAttribute('aria-expanded')) !== 'true')
    await button.click();
}

const radios = (page: Page, name: string) => page.getByRole('radiogroup', { name, exact: true });

for (const id of ['home', 'forum', 'forum-post', 'deck-detail']) {
  test(`the chosen button is solid on ${id}`, async ({ page, context }) => {
    await routeFixtures(page);
    await sweepFixtures(page, id);
    const route = ROUTES.find((r) => r.id === id) ?? {
      id,
      path: id === 'forum-post' ? `/forum/${FORUM_POST}` : `/deck/${deck.id}`,
      ready: id === 'forum-post' ? 'app-forum-detail h1' : DECK_READY,
      signedIn: true,
    };
    await openRoute(page, context, route);
    if (id !== 'deck-detail') await menu(page);
    const check = async (...names: string[]) => {
      for (const name of names) await solidChoice(page, radios(page, name), name);
    };
    if (id === 'home') return check('Sort');
    if (id === 'forum') return check('Sort', 'Layout');
    if (id === 'forum-post') return check('Layout');
    // The deck's board switch, then every layout and what it shows, in the View panel.
    await check('Board');
    for (const layout of ['List', 'Grid', 'Stacks', 'Free arrange'] as const) {
      await pickDeckLayout(page, layout);
      await openDeckView(page);
      await check('Layout', 'Show');
      await closeDeckView(page);
    }
  });
}

test('the chosen commander card type and sort are solid', async ({ page, context }) => {
  await routeFixtures(page);
  await routeCommanderPage(page);
  await openRoute(page, context, COMMANDER_ROUTE);
  await solidChoice(page, page.locator('.cd-type-tabs'), 'commander card type');
  await solidChoice(page, page.locator('.cd-sort-options'), 'commander sort');
});

test('the chosen rules reference list is solid', async ({ page, context }) => {
  await openRoute(page, context, { id: 'rules', path: '/kb', ready: '.kb-tabs' });
  await solidChoice(page, page.locator('.kb-tabs'), 'reference tabs');
});

test('the chosen Build with AI review tab is solid', async ({ page, context }) => {
  const card = {
    oracleId: 'oracle-1',
    name: 'Forest',
    scryfallId: null,
    manaCost: '',
    typeLine: 'Basic Land — Forest',
    imageUriArtCrop: null,
    board: 'main',
    quantity: 1,
  };
  const draft = {
    version: 1,
    brief: 'elves',
    colors: ['G'],
    bracket: 2,
    ownedOnly: false,
    step: 'plan',
    suggestions: [],
    picked: null,
    plan: {
      commanderOracleId: 'oracle-cmd',
      commanderName: 'Ezuri',
      cards: [card, { ...card, oracleId: 'oracle-2', name: 'Elf', typeLine: 'Creature — Elf' }],
      mainTarget: 99,
      mainShortfall: 97,
      cardsSkipped: 0,
      skippedByReason: {},
      assessment: {
        verdict: 'Two cards.',
        findings: [],
        facts: {
          lands: 1,
          ramp: 0,
          draw: 0,
          interaction: 0,
          interactionOnCreatures: 0,
          manaSources: 1,
          averageManaValue: 2,
          creaturePercentOfNonland: 50,
          colorSources: [],
        },
      },
    },
    saveAttemptDeckId: null,
    stageLabel: '',
    stageStep: 0,
  };
  await context.addInitScript((value) => {
    localStorage.setItem(
      'compleat.draft.v1.fixture-planeswalker.builder.current',
      JSON.stringify(value),
    );
  }, draft);
  await openRoute(page, context, {
    id: 'build',
    path: '/deck/build',
    ready: '.ab-review-tabs',
    signedIn: true,
  });
  await solidChoice(page, page.locator('.ab-review-tabs'), 'review tabs');
});

/** A list row marks the chosen one with the shared check mark, as app-select-menu's rows do. */
async function checkMarks(page: Page, rows: Locator, chosen: Locator, name: string) {
  await expect(chosen, `${name}: one chosen row`).toHaveCount(1);
  const mark = chosen.locator('i.bi-check-lg');
  await expect(mark, `${name}: check mark`).toBeVisible();
  await expect(rows.locator('i.bi-check-lg'), `${name}: only on the chosen row`).toHaveCount(1);
  const accent = await mark.evaluate((el) => {
    const probe = el.appendChild(document.createElement('span'));
    probe.style.color = 'var(--accent-text)';
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  });
  await expect(mark).toHaveCSS('color', accent);
  await chosen.scrollIntoViewIfNeeded();
  await capture(page, `list-${name}`);
}

test('the chosen deck format row carries the check mark', async ({ page, context }) => {
  await routeFixtures(page);
  await sweepFixtures(page, 'deck-detail');
  await openRoute(page, context, {
    id: 'deck-detail',
    path: `/deck/${deck.id}`,
    ready: '.deck-status-btn',
    signedIn: true,
  });
  await openDeckFormat(page);
  const rows = page.locator('.format-menu-item');
  await checkMarks(page, rows, rows.and(page.locator('[aria-checked="true"]')), 'format');
});

// A late filter change can restart the debounce after openRoute froze Date.now (#1108).
// Open once, then advance only the clock until the list has something to choose.
async function openSetList(page: Page, scope: Locator) {
  const trigger = scope.locator('app-set-picker .asm-btn');
  await trigger.click();
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  // The list is lifted to the body; its first row is "All sets".
  const rows = page.locator('.asm-menu [role=option]');
  await expect
    .poll(
      async () => {
        await page.clock.setFixedTime((await page.evaluate(() => Date.now())) + 5000);
        return rows.nth(1).isVisible();
      },
      { message: 'the open set list shows a choice' },
    )
    .toBe(true);
  return rows;
}

for (const host of ['home', 'card-search']) {
  test(`the chosen set row carries the check mark on ${host}`, async ({ page, context }) => {
    await routeFixtures(page);
    // A Commander deck has the Add Cards button on its bar.
    if (host === 'card-search') {
      await sweepFixtures(page, 'deck-detail');
      await page.route(`**/api/decks/${deck.id}`, (route) =>
        route.fulfill({ json: { ...deck, format: 'commander' } }),
      );
    }
    await page.route('**/api/cards/sets*', (route) =>
      route.fulfill({
        json: [
          { code: 'BLB', name: 'Bloomburrow', cardCount: 397, releasedAt: '2024-08-02' },
          { code: 'OTJ', name: 'Outlaws of Thunder Junction', cardCount: 374 },
        ],
      }),
    );
    await openRoute(
      page,
      context,
      host === 'home'
        ? ROUTES.find((r) => r.id === 'home')!
        : {
            id: 'deck-detail',
            path: `/deck/${deck.id}`,
            ready: '.deck-status-btn',
            signedIn: true,
          },
    );
    if (host === 'card-search') await openAddCards(page);
    const scope = page.locator(host === 'home' ? 'app-home' : 'app-card-search-panel.is-open');
    const toggle = scope.locator('.filter-toggle, .fx-toggle').first();
    if (await toggle.isVisible()) await toggle.click();
    const rows = await openSetList(page, scope);
    await rows.nth(1).click();
    await scope.locator('app-set-picker .asm-btn').click();
    await checkMarks(page, rows, rows.and(page.locator('.is-active')), `set-${host}`);
  });
}

test('the Add Cards sort is a solid radio group', async ({ page, context }) => {
  await routeFixtures(page);
  const { pane } = await openAddCardsPanel(page, context, { font: null, scale: '1' });
  const toggle = pane.locator('.filter-toggle, .fx-toggle').first();
  if (await toggle.isVisible()) await toggle.click();
  await solidChoice(page, pane.getByRole('radiogroup', { name: 'Sort' }), 'add cards sort');
});

for (const host of ['home', 'add-cards']) {
  test(`the chosen mana value says it is pressed on ${host}`, async ({ page, context }) => {
    await routeFixtures(page);
    let scope: Locator;
    if (host === 'home') {
      await openRoute(page, context, ROUTES.find((r) => r.id === 'home')!);
      scope = page.locator('app-home');
    } else {
      scope = (await openAddCardsPanel(page, context, { font: null, scale: '1' })).pane;
    }
    const toggle = scope.locator('.filter-toggle, .fx-toggle').first();
    if (await toggle.isVisible()) await toggle.click();
    const cmc = scope.locator('.fx-cmc');
    await cmc.getByRole('button', { name: '2', exact: true }).click();
    await expect(cmc.locator('button[aria-pressed="true"]')).toHaveText('2');
    await page.mouse.move(0, 0);
    await page
      .locator(':focus')
      .evaluateAll((els) => els.forEach((el) => (el as HTMLElement).blur()));
    await settle(cmc);
    await capture(page, `cmc-${host}`);
  });
}

for (const host of ['home', 'add-cards']) {
  for (const scale of ['1', '2'] as const) {
    test(`a chosen set row keeps its height and name on ${host} at ${scale}00% text`, async ({
      page,
      context,
    }) => {
      await routeFixtures(page);
      await page.route('**/api/cards/sets*', (route) =>
        route.fulfill({
          json: [{ code: 'BLB', name: 'Bloomburrow', cardCount: 397, releasedAt: '2024-08-02' }],
        }),
      );
      let scope: Locator;
      if (host === 'home') {
        await openRoute(page, context, ROUTES.find((r) => r.id === 'home')!);
        await textScale(page, scale === '2' ? 2 : 1);
        scope = page.locator('app-home');
      } else {
        scope = (await openAddCardsPanel(page, context, { font: null, scale })).pane;
      }
      const toggle = scope.locator('.filter-toggle, .fx-toggle').first();
      if (await toggle.isVisible()) await toggle.click();
      const row = (await openSetList(page, scope)).nth(1);
      const height = async () => {
        await settle(row);
        return (await row.boundingBox())!.height;
      };
      const before = await height();
      await row.click();
      await scope.locator('app-set-picker .asm-btn').click();
      await expect(row).toHaveClass(/is-active/);
      await capture(page, `set-row-${host}-${scale}`);
      // One set needs no find field: the chosen row stands for the open list.
      const onTop = await row.evaluate((el) => {
        el.scrollIntoView({ block: 'nearest' });
        const box = el.getBoundingClientRect();
        const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
        return el.contains(hit);
      });
      expect.soft(onTop, 'nothing painted over the open list').toBe(true);
      expect.soft(Math.abs((await height()) - before), 'row growth').toBeLessThan(0.5);
      const name = await row.locator('.name').evaluate((el) => {
        // The text node beside the set symbol.
        const text = Array.from(el.childNodes).find(
          (node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim(),
        )!;
        const range = document.createRange();
        range.selectNodeContents(text);
        const words = text.textContent!.trim().split(/\s+/);
        return {
          cut: el.scrollWidth - el.clientWidth,
          broken: words.filter((word) => {
            const at = text.textContent!.indexOf(word);
            range.setStart(text, at);
            range.setEnd(text, at + word.length);
            return range.getClientRects().length > 1;
          }),
        };
      });
      expect.soft(name.cut, 'name cut').toBeLessThanOrEqual(0);
      expect.soft(name.broken, 'no word split over lines').toEqual([]);
    });
  }
}

/**
 * Presses every button that is not a link, menu or submit. One whose own paint changes must
 * say so: the source check reads templates and twice missed a group.
 */
async function silentChoices(page: Page, within: string, from: number) {
  return page.evaluate(
    async ({ root, from }) => {
      const frame = () => new Promise((done) => requestAnimationFrame(() => setTimeout(done)));
      const still = document.head.appendChild(document.createElement('style'));
      still.textContent = '*, *::before, *::after { transition: none !important }';
      const paint = (el: Element) => {
        const s = getComputedStyle(el);
        return [s.backgroundColor, s.borderTopColor, s.color, s.boxShadow, s.opacity].join();
      };
      const name = (b: HTMLButtonElement) =>
        b.getAttribute('aria-label') || b.textContent!.trim() || b.title;
      const buttons = Array.from(
        document.querySelectorAll<HTMLButtonElement>(`${root} button`),
      ).filter(
        (b) =>
          b.getClientRects().length > 0 &&
          !b.disabled &&
          !b.hasAttribute('aria-haspopup') &&
          !(b.type === 'submit' && b.form) &&
          // These take the screen away from the buttons after them.
          !/^(close|done|back|cancel|log ?out|sign out)/i.test(name(b)),
      );
      const found = new Set<string>();
      // Where to carry on after a button that left the page.
      let next = 0;
      const path = location.pathname;
      for (let i = from; i < buttons.length; i++) {
        const button = buttons[i];
        if (!button.isConnected || button.disabled) continue;
        const before = paint(button);
        button.click();
        await frame();
        await frame();
        if (location.pathname !== path) {
          next = i + 1;
          break;
        }
        const states = ['pressed', 'checked', 'selected', 'expanded', 'current'];
        if (
          button.isConnected &&
          !button.disabled &&
          paint(button) !== before &&
          !states.some((s) => button.hasAttribute(`aria-${s}`))
        )
          found.add(`${button.className} "${name(button)}"`);
      }
      still.remove();
      return { found: [...found], next };
    },
    { root: within, from },
  );
}

test('no button takes a chosen look without saying so', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'desktop-1280', 'filters are on the page at this width');
  await routeFixtures(page);
  const found: string[] = [];
  // Calls that only a press makes, which the screens' fixtures do not answer.
  for (const url of ['decks/commander-suggestions', 'rules/glossary*', 'rules/groups/*'])
    await page.route(`**/api/${url}`, (route) => route.fulfill({ status: 503, json: {} }));
  const sweep = async (screen: string, open: () => Promise<unknown>, within = 'body') => {
    let from = 0;
    do {
      await open();
      for (const filters of await page
        .locator(`${within} :is(.filter-toggle, .fx-toggle)[aria-expanded="false"]:visible`)
        .all())
        await filters.click();
      await page.mouse.move(0, 0);
      const swept = await silentChoices(page, within, from);
      found.push(...swept.found.map((button) => `${screen}: ${button}`));
      from = swept.next;
    } while (from);
  };
  const at = (id: string) => ROUTES.find((r) => r.id === id)!;
  const screens = [
    at('home'),
    at('collection'),
    at('deck'),
    at('forum'),
    at('commanders'),
    at('players'),
    at('kb'),
    { id: 'build', path: '/deck/build', ready: '.ab-title', signedIn: true },
    { id: 'deck-detail', path: `/deck/${deck.id}`, ready: '.deck-status-btn', signedIn: true },
  ];
  for (const route of screens) {
    await sweepFixtures(page, route.id);
    await sweep(route.id, () => openRoute(page, context, route));
  }
  await sweep(
    'add-cards',
    () => openAddCardsPanel(page, context, { font: null, scale: '1' }),
    'app-card-search-panel.is-open',
  );
  expect([...new Set(found)]).toEqual([]);
});
