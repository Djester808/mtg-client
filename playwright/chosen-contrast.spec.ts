// MtgEngine#794. A chosen button must be told from its unchosen neighbour at a glance, not by
// a faint tint: their fills are at least 3:1 apart. A new one-of-several group goes here.
import type { Locator, Page } from '@playwright/test';
import deck from './fixtures/deck-detail.json';
import { ROUTES } from './routes';
import { COMMANDER_ROUTE, routeCommanderPage } from './support/commander-page';
import { FORUM_POST } from './support/forum-post';
import {
  capture,
  expect,
  openRoute,
  routeFixtures,
  settle,
  sweepFixtures,
  test,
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
    for (let el: Element | null = button; el; el = el.parentElement) {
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
  const options = group.locator('[role="radio"], [role="tab"], .format-opt');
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
      ready:
        id === 'forum-post'
          ? 'app-forum-detail h1'
          : 'app-deck-detail .cgf-menu-btn:visible, app-deck-detail .cgf-controls-line:visible',
      signedIn: true,
    };
    await openRoute(page, context, route);
    await menu(page);
    const check = async (...names: string[]) => {
      for (const name of names) await solidChoice(page, radios(page, name), name);
    };
    if (id === 'home') return check('Sort');
    if (id === 'forum') return check('Sort', 'Layout');
    if (id === 'forum-post') return check('Layout');
    for (const [view, ...names] of [
      ['List view', 'Layout', 'List display'],
      ['Visual view', 'Layout', 'Card density', 'Group direction'],
      ['Free arrange', 'Layout', 'Card density'],
    ]) {
      await page.getByRole('radio', { name: view }).click();
      await menu(page);
      await check(...names);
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

test('the chosen format and import source are solid', async ({ page, context }) => {
  await routeFixtures(page);
  await openRoute(page, context, ROUTES.find((r) => r.id === 'deck')!);
  await page
    .getByRole('button', { name: /New Deck/i })
    .first()
    .click();
  await solidChoice(page, page.getByRole('dialog').getByRole('radiogroup').first(), 'format');
  await page.reload();
  await page
    .getByRole('button', { name: /Import/ })
    .first()
    .click();
  await solidChoice(page, page.getByRole('dialog', { name: 'Import Deck' }), 'import source');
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
    ready: '.format-btn',
    signedIn: true,
  });
  await page.locator('.format-btn').click();
  const rows = page.locator('.format-menu-item');
  await checkMarks(page, rows, rows.and(page.locator('[aria-checked="true"]')), 'format');
});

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
        : { id: 'deck-detail', path: `/deck/${deck.id}`, ready: '.format-btn', signedIn: true },
    );
    if (host === 'card-search')
      await page
        .getByRole('button', { name: /Add Cards/ })
        .first()
        .click();
    const scope = page.locator(host === 'home' ? 'app-home' : 'app-card-search-panel.is-open');
    const toggle = scope.locator('.filter-toggle, .fx-toggle').first();
    if (await toggle.isVisible()) await toggle.click();
    // The clock is frozen, so the set list's debounce needs it moved on.
    await page.clock.setFixedTime((await page.evaluate(() => Date.now())) + 5000);
    const rows = scope.locator('.set-option');
    await scope.locator('.set-trigger').click();
    await rows.first().click();
    await scope.locator('.set-trigger').click();
    await checkMarks(page, rows, rows.and(scope.locator('.is-active')), `set-${host}`);
  });
}
