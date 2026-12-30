import { expect, type Locator, type Page } from '@playwright/test';

/**
 * The common steps on the deck page's header (MtgEngine#848), done as a reader does them.
 * The View panel's steps are in `deck-view.ts`.
 */

/** Drawn on every deck once it has loaded, whatever its format: a route's `ready`. */
export const DECK_READY = '.deck-more-btn';

/** The header's Add cards button ("Add commander" while a Commander deck has none). */
export const addCardsButton = (page: Page): Locator => page.locator('.header-add-btn');

export async function openAddCards(page: Page): Promise<void> {
  const button = addCardsButton(page);
  if ((await button.getAttribute('aria-expanded')) !== 'true') await button.click();
}

/** Opens More, if it is shut, and returns its menu. */
export async function openMore(page: Page): Promise<Locator> {
  const button = page.locator('.deck-more-btn');
  if ((await button.getAttribute('aria-expanded')) !== 'true') await button.click();
  const menu = page.locator('#deck-more-menu');
  await expect(menu).toBeVisible();
  return menu;
}

export type MoreItem =
  | 'Publish'
  | 'Rename'
  | 'Tags'
  | 'Notes'
  | 'Suggest cards'
  | 'Refine with AI'
  | 'Export'
  | 'Deck cover';

/** One item of More. Tags carries its count in the name, so the name is matched at its start. */
export const moreItem = (menu: Locator, item: MoreItem): Locator =>
  menu.getByRole('menuitem', { name: new RegExp('^' + item) });

export async function pickMore(page: Page, item: MoreItem): Promise<void> {
  await moreItem(await openMore(page), item).click();
}

export type InsightsTabName = 'Stats' | 'Mana';

/** Insights on one of its tabs: Stats in the side drawer, Mana in the mana drawer. */
export async function openInsights(page: Page, tab: InsightsTabName = 'Stats'): Promise<void> {
  const drawer = tab === 'Stats' ? '.side-panel.is-open' : '.mana-panel-wrap.is-open';
  const radio = page
    .locator('.side-panel.is-open, .mana-panel-wrap.is-open')
    .getByRole('radio', { name: tab, exact: true });
  const insights = page.locator('.deck-insights-btn');
  await expect(insights).toBeVisible();
  if ((await insights.getAttribute('aria-expanded')) !== 'true') await insights.click();
  // Either drawer may be the one that came up: the switch at its top moves to the other.
  await expect(radio).toBeVisible();
  if ((await radio.getAttribute('aria-checked')) !== 'true') await radio.click();
  await expect(page.locator(drawer)).toBeVisible();
}

export async function openDeckFormat(page: Page): Promise<void> {
  const status = page.locator('.deck-status-btn');
  if ((await status.getAttribute('aria-expanded')) !== 'true') await status.click();
  await page.locator('.side-panel.is-open .format-btn').click();
}

/** The Rules drawer: every check, its cards and their fixes. */
export async function openRules(page: Page): Promise<Locator> {
  const button = page.locator('.deck-status-btn');
  if ((await button.getAttribute('aria-expanded')) !== 'true') await button.click();
  const panel = page.locator('.side-panel.is-open app-deck-status-panel');
  await expect(panel).toBeVisible();
  return panel;
}

/** The Commander drawer, from the header's button: an icon on a phone or in the rail. */
export async function openCommander(page: Page): Promise<void> {
  await page.locator('.tool-btn--cmdr').click();
}

export type DeckDrawerName =
  | 'stats'
  | 'mana'
  | 'commander'
  | 'suggest'
  | 'refine'
  | 'add'
  | 'rules';

/** Any of the deck's drawers by name, for a spec that runs over several of them. */
export async function openDeckDrawer(page: Page, drawer: DeckDrawerName): Promise<void> {
  if (drawer === 'stats') await openInsights(page, 'Stats');
  else if (drawer === 'mana') await openInsights(page, 'Mana');
  else if (drawer === 'commander') await openCommander(page);
  else if (drawer === 'suggest') await pickMore(page, 'Suggest cards');
  else if (drawer === 'refine') await pickMore(page, 'Refine with AI');
  else if (drawer === 'add') await openAddCards(page);
  else await openRules(page);
}
