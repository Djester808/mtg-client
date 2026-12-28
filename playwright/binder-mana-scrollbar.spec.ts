import { test, expect, openScreen, settleLayout, textScale } from './support/kit';

// Chromium normally suppresses the very scrollbar that covered the last pip.
test.use({ launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] } });

test('#886 fractional text sizes leave the full mana cost visible', async ({ page, context }) => {
  await openScreen(page, context, 'binder');
  const input = page.getByRole('combobox', { name: 'Search this collection by name' });
  const cost = page.getByRole('option').locator('app-mana-cost');
  for (const scale of [1, 1.25, 1.6, 2] as const) {
    await textScale(page, scale);
    await input.fill('Acornelia');
    await expect(cost.locator('.ms-cost')).toHaveCount(2);
    await settleLayout(page);
    const metrics = await cost.evaluate((el) => [
      (el as HTMLElement).offsetWidth - el.clientWidth,
      getComputedStyle(el).overflow,
    ]);
    expect.soft(metrics, 'text scale ' + scale).toEqual([0, 'visible']);
    await input.press('Escape');
  }
});
