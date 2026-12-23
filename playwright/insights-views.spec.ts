import { test, expect, ctlHeight, resize, textScale, settleLayout, capture } from './support/kit';
import { open, scope } from './support/insights';
test('section headings stay anchored and tables preserve chart names', async ({ page }, info) => {
  await open(page);
  const panel = page.locator(scope);
  const more = panel.getByRole('button', { name: /Show all charts/ });
  if (await more.isVisible()) await more.click();
  const buttons = panel.locator('app-view-menu button');
  await expect(buttons).toHaveCount(8);
  await page.addStyleTag({
    content: 'html,body {--font-body:"DejaVu Sans";--font-display:"DejaVu Sans"}',
  });
  const width = page.viewportSize()!.width;
  for (const size of [320, width]) {
    await resize(page, { width: size, height: page.viewportSize()!.height });
    await settleLayout(page);
    if (await more.isVisible()) await more.click();
    await expect(buttons).toHaveCount(8);
    const movers = panel.locator('header').filter({ hasText: 'Movers since added' });
    await capture(page, 'heading-' + size, movers);
    const h = ctlHeight(info.project.use.hasTouch, size);
    for (const heading of await panel.locator('article header').all())
      expect((await heading.boundingBox())!.height, await heading.innerText()).toBe(h);
  }
  for (const button of await buttons.all()) {
    await button.evaluate((el) =>
      el.scrollIntoView({
        block: el.closest('article')?.querySelector('app-pie-chart') ? 'center' : 'end',
      }),
    );
    await settleLayout(page);
    const card = button.locator('xpath=ancestor::article');
    const names = await card
      .locator('[tabindex][aria-label]:not([inert] *):not(button),li[aria-label]')
      .evaluateAll((els) => els.map((el) => el.getAttribute('aria-label')));
    expect(names.length).toBeGreaterThan(0);
    const closed = await button.evaluate((el) => getComputedStyle(el).backgroundColor);
    await button.click();

    await settleLayout(page);
    if (info.project.name !== 'forced-colors')
      expect(await button.evaluate((el) => getComputedStyle(el).backgroundColor)).not.toBe(closed);
    const before = await button.boundingBox();
    const menu = page.getByRole('menu');
    await expect(menu).toBeInViewport({ ratio: 1 });
    if (await card.getByRole('heading', { name: 'Movers since added' }).count()) {
      await expect(menu.getByRole('menuitemradio', { name: 'Gains and losses' })).toBeVisible();
      await capture(page, 'gains-menu');
    }
    const table = menu.getByRole('menuitemradio', { name: 'Table' });
    await expect(table).toBeInViewport({ ratio: 1 });
    if (await card.locator('app-pie-chart').count()) await capture(page, 'colors-menu');
    await table.click();
    await settleLayout(page);
    await expect(button).toBeFocused();
    expect(await button.boundingBox()).toEqual(before);
    expect
      .soft(
        await button.evaluate((el) => {
          const label = Array.from(el.querySelectorAll('span span')).find(
            (span) => getComputedStyle(span).visibility === 'visible',
          )!;
          const range = document.createRange();
          range.selectNodeContents(label);
          return Math.round(
            range.getBoundingClientRect().left -
              el.querySelector('i')!.getBoundingClientRect().right -
              parseFloat(getComputedStyle(el).columnGap),
          );
        }),
      )
      .toBe(0);
    const labels = await card
      .locator('tbody tr')
      .evaluateAll((els) => els.map((el) => el.getAttribute('aria-label')));
    for (const heading of await card.locator('th').all()) {
      expect(
        await heading.evaluate((el) => {
          const range = document.createRange();
          range.selectNodeContents(el);
          return range.getClientRects().length;
        }),
      ).toBe(1);
    }
    expect(new Set(labels)).toEqual(new Set(names));
    if (labels.some((l) => l?.startsWith('Blue,'))) await capture(page, 'colors-table');
  }
  await resize(page, { width: 320, height: 667 });
  if (await more.isVisible()) await more.click();
  await expect(panel.locator('app-insight-table')).toHaveCount(9);
  expect
    .soft((await panel.locator('th:first-child').allTextContents()).map((t) => t.trim()).sort())
    .toEqual(['Card', 'Card', 'Color', 'Finish', 'Mana value', 'Month', 'Rarity', 'Set', 'Type']);
  await textScale(page, 2);
  const colors = panel.getByRole('button', { name: 'Colors view, Table' });
  await colors.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await capture(page, 'large-text');
  const rows = panel.locator('tbody tr');
  expect(await rows.count()).toBeGreaterThan(20);
  expect(
    await rows.evaluateAll((els) =>
      els
        .filter((row) => row.scrollHeight > row.clientHeight + 1)
        .map((row) => row.getAttribute('aria-label')),
    ),
  ).toEqual([]);
  expect(await colors.evaluate((el) => el.getBoundingClientRect().height)).toBeLessThan(70);
  const mana = panel.getByRole('table', { name: 'Mana curve' });
  await capture(page, 'mana-large', mana);
  await capture(page, 'sets-large', panel.getByRole('table', { name: 'Sets' }));
  await capture(page, 'types-large', panel.getByRole('table', { name: 'Types' }));
  expect
    .soft(
      await mana.evaluate((table) => {
        const rows = Array.from(table.querySelectorAll('tbody tr'));
        const right = (cell: Element) => Math.round(cell.getBoundingClientRect().right);
        const headers = table.querySelectorAll('th');
        return (
          rows.length > 0 &&
          rows.every((row) =>
            Array.from(row.children).every(
              (cell, i) =>
                cell.getBoundingClientRect().top === row.children[0].getBoundingClientRect().top &&
                (!i || right(cell) === right(headers[i])),
            ),
          )
        );
      }),
    )
    .toBe(true);
  await colors.click();
  await expect(page.getByRole('menuitemradio', { name: 'Table' })).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Escape');
  await expect(colors).toBeFocused();
  expect(
    await panel
      .locator('article,table,header')
      .evaluateAll((els) =>
        els
          .filter((el) => el.scrollWidth > el.clientWidth + 1)
          .map((el) => el.outerHTML.slice(0, 120)),
      ),
  ).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});
