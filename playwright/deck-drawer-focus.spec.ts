import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserContext, Page } from '@playwright/test';
import { expect, fonts, openRoute, routeFixtures, settle, test } from './support/kit';

// MtgEngine#660: closing a deck drawer dropped keyboard focus on <body>, so the person who closed
// Stats with its close button had to Tab in from the top of the page. Focus now goes back to the
// toolbar button that opened the drawer (WCAG 2.4.3). Driven from the keyboard, in the real page,
// for each of the five drawers and each way to close one; every project runs it, the phone and
// the desktop alike, so a button folded away or moved to the rail is covered where it happens.

const DECK = 'd0000000-0000-4000-8000-000000000660';
const json = (body: unknown) => ({ contentType: 'application/json', body: JSON.stringify(body) });

interface Drawer {
  name: string;
  /** The toolbar button that opens it, and the title it carries. */
  opener: string;
  title: string;
  close: string;
}

const DRAWERS: Drawer[] = [
  { name: 'Stats', opener: '.tool-btn[title="Stats"]', title: 'Stats', close: '.side-panel-close' },
  { name: 'Commander', opener: '.tool-btn--cmdr', title: 'Commander', close: '.side-panel-close' },
  { name: 'Mana', opener: '.tool-btn--mana', title: 'Mana analysis', close: '.mana-close' },
  {
    name: 'Suggest',
    opener: '.tool-btn--suggest',
    title: 'Card suggestions',
    close: '.sugg-close',
  },
  { name: 'Refine', opener: '.tool-btn--refine', title: 'Refine deck', close: '.rf-close' },
];

/** A commander deck, so the Commander drawer has a tab to open on. */
function commanderDeck() {
  const base = JSON.parse(readFileSync(join(__dirname, 'fixtures', 'deck-detail.json'), 'utf8'));
  const [first] = base.cards;
  return {
    ...base,
    id: DECK,
    format: 'commander',
    commanderOracleId: first.oracleId,
    cards: [first],
  };
}

async function openDeck(page: Page, context: BrowserContext) {
  await page.route(`**/api/decks/${DECK}`, (r) => r.fulfill(json(commanderDeck())));
  await page.route('**/api/collections/owned-oracle-ids', (r) => r.fulfill(json([])));
  await page.route('**/api/preferences', (r) => r.fulfill(json({})));
  await page.route('**/api/cards/by-name*', (r) => r.fulfill({ status: 404, body: '' }));
  await openRoute(page, context, {
    id: 'deck-drawer-focus',
    path: `/deck/${DECK}`,
    ready: '.tool-btn--cmdr',
    signedIn: true,
  });
  await fonts(page, 'dejavu');
}

/** Where keyboard focus is, as the title of the button or the tag of what holds it. */
const focused = (page: Page) =>
  page.evaluate(() => {
    const el = document.activeElement;
    return el?.getAttribute('title') ?? el?.tagName ?? null;
  });

/** Opens `drawer` the way a keyboard does (Enter on its button) and waits for it to settle. */
async function open(page: Page, drawer: Drawer) {
  const button = page.locator(`${drawer.opener}:visible`).first();
  await button.focus();
  await page.keyboard.press('Enter');
  await expect(button).toHaveClass(/is-active/);
  await expect(page.locator(`${drawer.close}:visible`).first()).toBeVisible();
  await settle(page);
}

for (const drawer of DRAWERS) {
  test.describe(`${drawer.name} drawer`, () => {
    for (const how of ['Enter', 'Space', 'Escape'] as const)
      test(`closed from inside with ${how === 'Escape' ? 'Escape' : `its close button (${how})`}, focus goes back to ${drawer.title}`, async ({
        page,
        context,
      }) => {
        await openDeck(page, context);
        await open(page, drawer);
        await page.locator(`${drawer.close}:visible`).first().focus();
        await page.keyboard.press(how === 'Space' ? ' ' : how);
        await expect(page.locator(`${drawer.opener}:visible`).first()).not.toHaveClass(/is-active/);
        await expect.poll(() => focused(page)).toBe(drawer.title);
      });

    test(`closed with its own toolbar button, focus stays on ${drawer.title}`, async ({
      page,
      context,
    }) => {
      await openDeck(page, context);
      await open(page, drawer);
      await page.locator(`${drawer.opener}:visible`).first().focus();
      await page.keyboard.press('Enter');
      await expect(page.locator(`${drawer.opener}:visible`).first()).not.toHaveClass(/is-active/);
      expect(await focused(page)).toBe(drawer.title);
    });

    test('closed by a route change, focus lands on the new page, not <body>', async ({
      page,
      context,
    }) => {
      await openDeck(page, context);
      await open(page, drawer);
      await page.locator(`${drawer.close}:visible`).first().focus();
      // The brand link, clicked without moving focus: a route change while focus is in the drawer.
      await page.evaluate(() => document.querySelector<HTMLElement>('a[href="/"]')!.click());
      await expect(page.locator('app-deck-detail')).toHaveCount(0);
      await expect.poll(() => focused(page)).not.toBe('BODY');
    });
  });
}

test('Escape in a field inside a drawer leaves the drawer open', async ({ page, context }) => {
  await openDeck(page, context);
  await open(page, DRAWERS[3]);
  const field = page.locator('.sugg-tag-input:visible').first();
  await field.focus();
  await page.keyboard.press('Escape');
  await expect(page.locator('.tool-btn--suggest:visible').first()).toHaveClass(/is-active/);
  expect(await focused(page)).toBe('INPUT');
});

// Escape closes the innermost layer only. Each layer below opens inside or over a drawer and
// closes on Escape itself; the drawer under it stays open.
test.describe('Escape in a layer over a drawer closes that layer, not the drawer', () => {
  const commander = DRAWERS[1];
  const drawerOpen = (page: Page) =>
    expect(page.locator(`${commander.opener}:visible`).first()).toHaveClass(/is-active/);

  test('an open select menu (Second commander)', async ({ page, context }) => {
    await openDeck(page, context);
    await open(page, commander);
    const combo = page.locator('app-secondary-commander [role="combobox"]:visible');
    await combo.focus();
    await page.keyboard.press('ArrowDown');
    // The list is lifted out to <body> while it is open; focus stays on the combobox.
    const list = page.locator('[role="listbox"]');
    await expect(list).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(list).toBeHidden();
    await drawerOpen(page);
    await expect(combo).toBeFocused();
  });

  test('the Remove commander confirm', async ({ page, context }) => {
    await openDeck(page, context);
    await open(page, commander);
    await page.locator('button[title="Remove commander"]:visible').first().click();
    const confirm = page.locator('[role="alertdialog"]');
    await expect(confirm).toBeVisible();
    await expect.poll(() => confirm.evaluate((d) => d.contains(document.activeElement))).toBe(true);
    await page.keyboard.press('Escape');
    await expect(confirm).toHaveCount(0);
    await drawerOpen(page);
  });

  test('the card modal opened from the drawer', async ({ page, context }) => {
    await routeFixtures(page);
    await page.route('**/api/explore/commanders/**', (r) => r.fulfill({ status: 404, body: '' }));
    await openDeck(page, context);
    await open(page, commander);
    await page.locator('.cp-detail-btn-overlay:visible').first().click();
    const modal = page.locator('app-card-modal [role="dialog"]');
    await expect(modal).toBeVisible();
    await expect.poll(() => modal.evaluate((d) => d.contains(document.activeElement))).toBe(true);
    await page.keyboard.press('Escape');
    await expect(modal).toHaveCount(0);
    await drawerOpen(page);
  });
});
