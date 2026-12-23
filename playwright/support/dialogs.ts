import { expect, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { ROUTES, type SnapshotRoute } from '../routes';
import type { ApiLedger } from './mock-api';
import { openRoute } from './open-route';
import { routeFixtures } from './route-fixtures';
import { settle } from './settle';

/** The signed-in screens the main dialogs and sheets open from. */
const SCREENS = {
  binder: {
    id: 'collection-detail',
    path: '/collection/c0000000-0000-4000-8000-000000000001',
    ready: '.card-wrap',
    signedIn: true,
  },
  binders: ROUTES.find((r) => r.id === 'collection')!,
  decks: ROUTES.find((r) => r.id === 'deck')!,
} satisfies Record<string, SnapshotRoute>;
export type Screen = keyof typeof SCREENS;

/**
 * Opens a screen with the kit's answers (`routeFixtures`) and `openRoute`'s arrival: signed
 * in, intro skipped, data on screen, network quiet.
 */
export async function openScreen(
  page: Page,
  context: BrowserContext,
  screen: Screen,
  options: { worstCase?: boolean } = {},
): Promise<ApiLedger> {
  await routeFixtures(page, options);
  return openRoute(page, context, SCREENS[screen]);
}

const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: typeof name === 'string' }).first();

/** How a reader opens each dialog or sheet from its screen, and the dialog it gets. */
const DIALOGS = {
  'Import cards': {
    screen: 'binder',
    open: async (page: Page) => {
      await button(page, 'Import').click();
      return page.getByRole('dialog', { name: 'Import cards' });
    },
  },
  'Export collection': {
    screen: 'binder',
    open: async (page: Page) => {
      await button(page, 'Export').click();
      await page.getByRole('menuitem', { name: 'More formats…' }).click();
      return page.getByRole('dialog', { name: 'Export collection' });
    },
  },
  Filters: {
    screen: 'binder',
    open: async (page: Page) => {
      await button(page, /^Filters/).click();
      return page.getByRole('dialog', { name: 'Filters' });
    },
  },
  View: {
    screen: 'binder',
    open: async (page: Page) => {
      await button(page, /^View:/).click();
      return page.getByRole('dialog', { name: 'View', exact: true });
    },
  },
  'Card modal': {
    screen: 'binder',
    open: async (page: Page) => {
      await page.locator('.ct-art .card-open').first().press('Enter');
      return page.locator('.card-modal');
    },
  },
  'Delete binder': {
    screen: 'binders',
    open: async (page: Page) => {
      await page.locator('[aria-label^="Options for "]').first().click();
      await page.getByRole('menuitem', { name: /Delete/ }).click();
      return page.getByRole('alertdialog');
    },
  },
  'New Collection': {
    screen: 'binders',
    open: async (page: Page) => {
      await button(page, /New Collection/).click();
      return page.getByRole('dialog', { name: 'New Collection' });
    },
  },
  'New Deck': {
    screen: 'decks',
    open: async (page: Page) => {
      await button(page, /New Deck/).click();
      return page.getByRole('dialog', { name: 'New Deck' });
    },
  },
  'Import Deck': {
    screen: 'decks',
    open: async (page: Page) => {
      await button(page, /Import/).click();
      return page.getByRole('dialog', { name: 'Import Deck' });
    },
  },
} satisfies Record<string, { screen: Screen; open: (page: Page) => Promise<Locator> }>;
export type DialogName = keyof typeof DIALOGS;
export const DIALOG_NAMES = Object.keys(DIALOGS) as DialogName[];
export const dialogScreen = (name: DialogName): Screen => DIALOGS[name].screen;

/** Opens one dialog from its screen (already open), on screen and settled. */
export async function openDialog(page: Page, name: DialogName): Promise<Locator> {
  const dialog = await DIALOGS[name].open(page);
  await expect(dialog, `${name} opens`).toBeVisible();
  await settle(page);
  return dialog;
}

/**
 * Opens every dialog and sheet above in turn, each from its own screen and settled, hands it
 * to `each`, then closes it with Escape and checks it went.
 */
export async function openEveryDialog(
  page: Page,
  context: BrowserContext,
  each: (name: DialogName, dialog: Locator) => Promise<void>,
  options: { worstCase?: boolean } = {},
): Promise<void> {
  await routeFixtures(page, options);
  for (const screen of Object.keys(SCREENS) as Screen[]) {
    const names = DIALOG_NAMES.filter((n) => DIALOGS[n].screen === screen);
    await openRoute(page, context, SCREENS[screen]);
    for (const name of names) {
      const dialog = await openDialog(page, name);
      await each(name, dialog);
      await page.keyboard.press('Escape');
      await expect(dialog, `${name} closes on Escape`).toBeHidden();
      await settle(page);
    }
  }
}
