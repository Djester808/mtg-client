import {
  capture,
  expect,
  fonts,
  openDialog,
  openScreen,
  resize,
  settleLayout,
  sweep,
  test,
  tokenDump,
} from './support/kit';
import binder from './fixtures/collection-detail.json';

const row = binder.cards[0];

// Enough printings to page at every size.
const PRINTINGS = Array.from({ length: 14 }, (_, i) => ({
  ...row.cardDetails,
  scryfallId: i === 0 ? row.scryfallId : `printing-${i}`,
  oracleId: row.oracleId,
  setCode: 'cmm',
  setName: 'Commander Masters',
  collectorNumber: String(280 + i),
  imageUriNormalBack: null,
}));

// The inset on the title row must not cost the chips a place.
for (const [project, chips] of [
  ['phone-landscape', 4],
  ['fold-344', 3],
] as const) {
  test(`card window keeps ${chips} printings to a page on ${project}`, async ({
    page,
    context,
  }, info) => {
    test.skip(info.project.name !== project);
    await openScreen(page, context, 'binder');
    await page.route(`**/api/cards/${row.oracleId}/printings`, (route) =>
      route.fulfill({ json: PRINTINGS }),
    );
    // CI's face, set before the window opens: it leaves the row about 4px less than the system
    // font does, which is what decides the fourth place.
    await fonts(page, 'dejavu');
    const modal = await openDialog(page, 'Card modal');
    await expect(modal.locator('.modal-printing-chip').first()).toBeVisible();
    // Turn and turn back: the page is then fitted to the settled window.
    const size = page.viewportSize()!;
    await resize(page, { width: size.width + 40, height: size.height });
    await settleLayout(page);
    await resize(page, size);
    await settleLayout(page);
    await expect(modal.locator('.modal-printing-chip')).toHaveCount(chips);
    await expect(modal.locator('.carousel-page-label')).toHaveText(`1–${chips} of 14`);
  });
}

// MtgEngine#1140. Below the window's width the strip leaves the information column.
const CASES = [
  {
    name: 'lines up both load errors and their retries with the tabs',
    failed: ['Rulings', 'Printings'],
  },
  {
    name: 'keeps the loaded printings header on the same edges as a failed rulings read',
    failed: ['Rulings'],
  },
];

for (const { name, failed } of CASES) {
  test(`card window ${name}`, async ({ page, context }, info) => {
    test.skip(!['se-375', 'desktop-1280'].includes(info.project.name));
    await openScreen(page, context, 'binder');
    const id = row.oracleId;
    await page.route(`**/api/cards/${id}/printings`, (route) => route.fulfill({ json: PRINTINGS }));
    // Registered later, so a failed list wins over the answer above.
    for (const list of failed) {
      await page.route(`**/api/cards/${id}/${list.toLowerCase()}`, (route) =>
        route.fulfill({
          status: 502,
          // Not the heading's words, so the explanation line is drawn and measured too.
          json: { status: 502, detail: 'The card service did not answer.' },
        }),
      );
    }
    const modal = await openDialog(page, 'Card modal');
    await modal.getByRole('tab', { name: 'Rulings' }).press('Enter');
    const errors = modal.locator('app-load-error');
    await expect(errors.locator('.empty-title')).toHaveText(failed.map((s) => s + " didn't load"));
    const retries = errors.getByRole('button', { name: 'Try again' });
    await expect(retries).toHaveCount(failed.length);
    const header = modal.locator('.modal-printings-header');
    if (!failed.includes('Printings')) await expect(header).toBeVisible();
    await sweep(page, {
      widths:
        info.project.name === 'se-375'
          ? [
              { width: 320, height: 568 },
              375,
              { width: 414, height: 896 },
              { width: 744, height: 1024 },
            ]
          : [page.viewportSize()!.width],
      scales: [1, 2],
      async each({ width, scale, where }) {
        const shot = `${failed.join('-')}-${width}-${scale}x`;
        await retries.last().scrollIntoViewIfNeeded();
        await capture(page, shot);
        await tokenDump(
          modal.locator('.modal-info-tabs, app-load-error, app-load-error *:visible'),
          shot,
        );
        const tabs = (await modal.getByRole('tablist').boundingBox())!;
        if (!failed.includes('Printings')) {
          const title = (await header.locator('.modal-printings-title').boundingBox())!;
          const next = (await header
            .getByRole('button', { name: 'Next printings' })
            .boundingBox())!;
          expect.soft(title.x, `${where}: title left`).toBeCloseTo(tabs.x, 0);
          expect
            .soft(next.x + next.width, `${where}: Next right`)
            .toBeCloseTo(tabs.x + tabs.width, 0);
        }
        for (const el of await errors.locator('.empty-title, .empty-sub, button').all()) {
          const x = await el.evaluate((node) => {
            if (node.matches('button')) return node.getBoundingClientRect().left;
            const range = document.createRange();
            range.selectNodeContents(node);
            return range.getBoundingClientRect().left;
          });
          expect.soft(x, where).toBeCloseTo(tabs.x, 0);
        }
        for (const button of await retries.all()) {
          // scrollIntoViewIfNeeded leaves a button cut by a fraction of a pixel where it is.
          await button.evaluate((node) => node.scrollIntoView({ block: 'center' }));
          await expect(button).toBeInViewport({ ratio: 0.99 });
        }
      },
    });
  });
}
