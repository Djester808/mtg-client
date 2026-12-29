import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { textScale } from './support/kit';
import { ROUTES } from './routes';
import { openRoute } from './support/open-route';
import { closeDeckView, openDeckView } from './support/deck-view';

for (const id of ['collection', 'deck'] as const) {
  test(`unavailable ${id} art leaves the cover and cards identifiable`, async ({
    page,
    context,
  }, info) => {
    test.skip(!['se-375', 'desktop-1280'].includes(info.project.name));
    const blocked: string[] = [];
    const collection = id === 'collection';
    const longName = 'Jin-Gitaxias, Progress Tyrant';
    if (!collection) {
      const deck = JSON.parse(readFileSync(join(__dirname, 'fixtures/deck-detail.json'), 'utf8'));
      deck.cards[0].cardDetails.name = longName;
      await page.route(/\/api\/decks\/[a-f0-9-]+$/, (route) => route.fulfill({ json: deck }));
    }
    await page.route('https://cards.scryfall.io/**', (route) => {
      blocked.push(route.request().url());
      return route.abort('internetdisconnected');
    });
    const list = ROUTES.find((route) => route.id === id)!;
    await openRoute(page, context, list);
    expect(blocked.some((url) => url.includes('/art_crop/'))).toBe(true);
    await expect(page.locator('.no-cover-icon')).toHaveCount(2);

    await page.getByRole('link', { name: collection ? 'Binder' : 'Pauper Faeries' }).click();
    const names = page.locator('.ct-placeholder');
    await expect(names.first()).toContainText(collection ? 'Acorn Stash' : longName);
    await expect(names.last()).toContainText(collection ? 'Acornelia' : 'Island');
    expect(blocked.some((url) => url.includes('/normal/'))).toBe(true);
    async function expectSeparateNames() {
      if (collection || info.project.name !== 'desktop-1280') return;
      const stack = page.locator('.visual-stack').first().locator('.ct-placeholder');
      const first = (await stack.first().boundingBox())!;
      const next = (await stack.nth(1).boundingBox())!;
      expect(next.y).toBeGreaterThanOrEqual(first.y + first.height - 1);
    }
    await expectSeparateNames();

    if (collection) {
      await page.getByRole('button', { name: /^View: / }).click();
      const view = page.getByRole('dialog', { name: 'View' });
      const name = view.getByRole('radio', { name: 'Name', exact: true });
      await name.click();
      await expect(name).toHaveAttribute('aria-checked', 'true');
      await view.getByRole('button', { name: 'Done' }).click();
      await expect(view).toBeHidden();
    } else {
      const view = await openDeckView(page);
      await view
        .getByRole('radiogroup', { name: 'Show' })
        .getByRole('radio', { name: 'Name', exact: true })
        .click();
      await closeDeckView(page);
    }
    await textScale(page, 1.6);
    await expect
      .poll(() =>
        names.evaluateAll(
          (labels) =>
            labels.length > 0 &&
            labels.every((label) => {
              const box = label.getBoundingClientRect();
              const frame = label.closest('.ct-art')!;
              const art = frame.getBoundingClientRect();
              // The collection's count tab sits on the cell's corner, above the name.
              const quantity = frame
                .closest('.count-tab-cell')
                ?.querySelector('app-count-tab')
                ?.getBoundingClientRect();
              const icon = label.querySelector('span')!.getBoundingClientRect();
              return (
                (!quantity || quantity.bottom <= icon.top + 1) &&
                box.top >= art.top - 1 &&
                box.bottom <= art.bottom + 1 &&
                box.left >= art.left - 1 &&
                box.right <= art.right + 1
              );
            }),
        ),
      )
      .toBe(true);
    await expectSeparateNames();
  });
}
