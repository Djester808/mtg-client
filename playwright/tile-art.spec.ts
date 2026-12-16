import { expect, test } from '@playwright/test';
import { ROUTES } from './routes';
import { openRoute } from './support/open-route';

for (const id of ['collection', 'deck'] as const) {
  test(`unavailable ${id} art leaves the cover and cards identifiable`, async ({
    page,
    context,
  }, info) => {
    test.skip(!['se-375', 'desktop-1280'].includes(info.project.name));
    const blocked: string[] = [];
    await page.route('https://cards.scryfall.io/**', (route) => {
      blocked.push(route.request().url());
      return route.abort('internetdisconnected');
    });
    const list = ROUTES.find((route) => route.id === id)!;
    await openRoute(page, context, list);
    expect(blocked.some((url) => url.includes('/art_crop/'))).toBe(true);
    await expect(page.locator('.no-cover-icon')).toHaveCount(2);

    const collection = id === 'collection';
    await page.getByRole('link', { name: collection ? 'Binder' : 'Pauper Faeries' }).click();
    const names = page.locator('.ct-placeholder');
    await expect(names.first()).toContainText(collection ? 'Acorn Stash' : 'Spellstutter Sprite');
    await expect(names.last()).toContainText(collection ? 'Acornelia' : 'Island');
    expect(blocked.some((url) => url.includes('/normal/'))).toBe(true);
    if (!collection && info.project.name === 'desktop-1280') {
      const stack = page.locator('.visual-stack').first().locator('.ct-placeholder');
      const first = (await stack.first().boundingBox())!;
      const next = (await stack.nth(1).boundingBox())!;
      expect(next.y).toBeGreaterThanOrEqual(first.y + first.height);
    }
  });
}
