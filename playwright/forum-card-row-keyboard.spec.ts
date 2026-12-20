import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserContext, Locator, Page } from '@playwright/test';
import { capture, expect, fonts, openRoute, routeFixtures, sweep, test } from './support/kit';
import { FORUM_POST, forumPost } from './support/forum-post';

// A forum post's card rows open the card modal from the keyboard (MtgEngine#587), through the
// same keyboard stop the deck's text rows use: an empty `appCardOpen` button stretched over the
// row and named by the card. They were click-only divs, so Tab never reached a card.

const NAMES = (
  JSON.parse(readFileSync(join(__dirname, 'fixtures', 'deck-detail.json'), 'utf8')) as {
    cards: { cardDetails: { name: string } }[];
  }
).cards
  .slice(0, 3)
  .map((c) => c.cardDetails.name);

async function openPost(page: Page, context: BrowserContext) {
  await routeFixtures(page);
  await page.route(`**/api/forum/${FORUM_POST}*`, (r) =>
    r.fulfill({ contentType: 'application/json', body: forumPost() }),
  );
  await fonts(page, 'dejavu');
  await openRoute(page, context, {
    id: 'forum-post',
    path: `/forum/${FORUM_POST}`,
    ready: '.card-list-section .card-row',
    signedIn: true,
  });
}

/** More Tabs than the post header, the board tabs and the filter bar take before the list. */
const MAX_TABS = 40;

/**
 * Tabs to `stop` the way a reader does: from the post's first control (Back), one Tab at a
 * time in the page's own order. Fails with the trail of what took focus when Tab never gets
 * there (a click-only row is never in the order).
 */
async function tabTo(page: Page, stop: Locator, where = '') {
  await page.locator('.back-btn').focus();
  const trail: string[] = [];
  for (let i = 0; i < MAX_TABS; i++) {
    await page.keyboard.press('Tab');
    // evaluateAll does not wait for the stop to exist: on a click-only row it never does.
    if (await stop.evaluateAll((els) => els.some((el) => el === document.activeElement))) return;
    trail.push(
      await page.evaluate(() => {
        const a = document.activeElement;
        return `${a?.tagName.toLowerCase()}.${a?.className} "${a?.getAttribute('aria-label') ?? a?.textContent?.trim().slice(0, 20)}"`;
      }),
    );
  }
  throw new Error(`${where}Tab never reached the card row; focus went: ${trail.join(' > ')}`);
}

const modal = (page: Page) => page.locator('.card-modal');
const focusedName = (page: Page) =>
  page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? null);

test.describe('forum post card rows from the keyboard', () => {
  test('Tab reaches a list row, Enter opens its card and Escape puts focus back on the row', async ({
    page,
    context,
  }) => {
    await openPost(page, context);
    const rows = page.locator('.card-list-section .card-row');
    const stop = rows.first().getByRole('button', { name: NAMES[0], exact: true });
    await tabTo(page, stop);
    await expect(stop, 'Tab lands on the first row').toBeFocused();

    await page.keyboard.press('Enter');
    await expect(modal(page), 'Enter opens the card modal').toBeVisible();
    await expect(modal(page)).toContainText(NAMES[0]);

    await page.keyboard.press('Escape');
    await expect(modal(page)).toHaveCount(0);
    await expect(stop, 'focus is back on the row that opened it').toBeFocused();
  });

  test('Space opens the next row and the Close button puts focus back on it', async ({
    page,
    context,
  }) => {
    await openPost(page, context);
    await tabTo(page, page.locator('.card-list-section .card-row').first().locator('button'));
    await page.keyboard.press('Tab');
    expect(await focusedName(page), 'the second Tab moves to the next card').toBe(NAMES[1]);

    await page.keyboard.press('Space');
    await expect(modal(page), 'Space opens the card modal').toBeVisible();
    await expect(modal(page)).toContainText(NAMES[1]);

    await modal(page).getByRole('button', { name: 'Close', exact: true }).press('Enter');
    await expect(modal(page)).toHaveCount(0);
    const stop = page
      .locator('.card-list-section .card-row')
      .getByRole('button', { name: NAMES[1], exact: true });
    await expect(stop, 'focus is back on the row that opened it').toBeFocused();
  });

  test('a text-view row opens its card with Enter too', async ({ page, context }) => {
    await openPost(page, context);
    // The Layout buttons are named only by their title (#93), so pick the view as they do.
    await page.evaluate(() => {
      const host = document.querySelector('app-forum-detail')!;
      const ng = (window as unknown as { ng: Record<string, (el: Element) => unknown> }).ng;
      (ng['getComponent'](host) as { setViewMode(v: string): void }).setViewMode('text');
      ng['applyChanges'](host);
    });
    const stop = page
      .locator('.text-row')
      .first()
      .getByRole('button', { name: NAMES[0], exact: true });
    await tabTo(page, stop);
    await expect(stop, 'Tab lands on the first text row').toBeFocused();
    await page.keyboard.press('Enter');
    await expect(modal(page)).toContainText(NAMES[0]);
    await page.keyboard.press('Escape');
    await expect(stop).toBeFocused();
  });

  test('each row is one button named by its card, which opens a dialog', async ({
    page,
    context,
  }) => {
    await openPost(page, context);
    const row = page.locator('.card-list-section .card-row').first();
    await expect(row.locator('button')).toMatchAriaSnapshot(`- button "${NAMES[0]}"`);
    await expect(row.locator('button')).toHaveAttribute('aria-haspopup', 'dialog');
    await expect(row.locator('button')).toHaveCount(1);
  });

  test('the focused row wears the ring over its whole box at every width and text size', async ({
    page,
    context,
  }) => {
    await openPost(page, context);
    const row = page.locator('.card-list-section .card-row').first();
    const stop = row.locator('button.card-open');
    await sweep(page, {
      widths: [320, 375, 1280],
      scales: [1, 2],
      each: async ({ where, width, scale }) => {
        await tabTo(page, stop, `${where}: `);
        await expect(stop, `${where}: the row has focus`).toBeFocused();
        const look = await stop.evaluate((button) => {
          const s = getComputedStyle(button);
          const b = button.getBoundingClientRect();
          const r = button.parentElement!.getBoundingClientRect();
          return {
            outline: s.outlineStyle,
            outlineWidth: parseFloat(s.outlineWidth),
            covers: [b.left - r.left, b.top - r.top, r.right - b.right, r.bottom - b.bottom].map(
              (d) => Math.abs(d) < 0.5,
            ),
          };
        });
        expect(look.outline, `${where}: a focus ring is drawn`).not.toBe('none');
        expect(look.outlineWidth, `${where}: the ring is 2 px`).toBeGreaterThanOrEqual(2);
        expect(look.covers, `${where}: the stop covers the whole row`).toEqual([
          true,
          true,
          true,
          true,
        ]);
        await capture(page, `forum-row-focus-${width}-${scale! * 100}`, row);
        await page.keyboard.press('Enter');
        await expect(modal(page), `${where}: Enter opens the card`).toBeVisible();
        await modal(page).evaluate((m) =>
          Promise.all(m.getAnimations().map((animation) => animation.finished)),
        );
        await capture(page, `forum-row-modal-${width}-${scale! * 100}`);
        await page.keyboard.press('Escape');
        await expect(stop, `${where}: focus returns on close`).toBeFocused();
      },
    });
  });
});
