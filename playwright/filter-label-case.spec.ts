import { ROUTES } from './routes';
import { capture, expect, fonts, openRoute, routeFixtures, settle, test } from './support/kit';

// Phone filter labels read in sentence case, as Home and Add Cards do (mtg-client#303).
for (const { id, bar, prefix, names } of [
  { id: 'commanders', bar: '.cl-filters', prefix: 'clf', names: ['Period', 'All', '3M'] },
  {
    id: 'forum',
    bar: '.forum-filters',
    prefix: 'ff',
    names: ['Sort', 'Commander', 'Newest', 'Most comments'],
  },
]) {
  test(`every phone filter label on ${id} is in sentence case`, async ({ page, context }) => {
    await fonts(page, 'dejavu');
    await page.setViewportSize({ width: 375, height: 667 });
    await routeFixtures(page);
    await openRoute(page, context, ROUTES.find((r) => r.id === id)!);
    const filters = page.locator(bar);
    await filters.locator(`.${prefix}-menu-btn`).click();
    await filters.locator(`.${prefix}-color-btn`).first().click();
    await expect(filters.getByText('Clear', { exact: true })).toBeVisible();
    await settle(page);
    await capture(page, `${id}-phone-case`, filters);

    const labels = await filters.locator('button:visible, span:visible').evaluateAll((els) =>
      els.map((el) => ({
        name: el.textContent!.trim(),
        transform: getComputedStyle(el).textTransform,
      })),
    );
    expect(labels.map((l) => l.name)).toEqual(
      expect.arrayContaining(['Filters', 'Clear', ...names]),
    );
    expect(labels.filter((l) => !['none', 'capitalize'].includes(l.transform))).toEqual([]);
  });
}
