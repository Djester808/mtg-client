import type { Page } from '@playwright/test';
import {
  capture,
  expect,
  fonts,
  noCutText,
  noHorizontalScroll,
  resize,
  routeFixtures,
  settleLayout,
  test,
  textScale,
} from './support/kit';
import { openSerraAngel } from './support/serra-angel';
import { openFirstCard } from './support/open-card-modal';
import {
  BINDER,
  ROW,
  NONE,
  serve,
  signetRow,
  OLD_FRAME,
  type Server,
} from './support/arcane-signet';

// MtgEngine#939. A narrow mouse window still uses the desktop geometry tests.
const sizes = [
  { width: 667, height: 375 },
  { width: 740, height: 360 },
  { width: 844, height: 390 },
  { width: 932, height: 430 },
];
const portrait = { width: 375, height: 667 };

test.beforeEach(async ({ page, hasTouch }, info) => {
  // Each test supplies its own viewports. Repeat the touch sweep with forced colours.
  test.skip(!hasTouch || !['phone-landscape', 'forced-colors'].includes(info.project.name));
  await fonts(page, 'dejavu');
  await routeFixtures(page);
});

async function beside(page: Page) {
  const art = (await page.locator('.modal-card-img').boundingBox())!;
  const header = (await page.locator('.modal-drag').boundingBox())!;
  const name = (await page.locator('.modal-card-name').boundingBox())!;
  expect(art.width).toBeGreaterThan(100);
  expect(art.height).toBeCloseTo((art.width * 680) / 488, 1);
  expect(art.y).toBeGreaterThanOrEqual(header.y + header.height);
  expect(art.y + art.height).toBeLessThanOrEqual(page.viewportSize()!.height);
  expect(art.x + art.width).toBeLessThanOrEqual(name.x);
  await expect(page.locator('.modal-card-img')).toBeInViewport({ ratio: 1 });
  return art;
}

for (const scale of [1, 2] as const) {
  test(
    'the scan fits and copy controls are reachable at ' + scale * 100 + '% text',
    async ({ page, context }) => {
      await resize(page, sizes[0]);
      await openSerraAngel(page, context);
      await textScale(page, scale);
      const modal = page.locator('.card-modal');
      for (const size of sizes) {
        await resize(page, size);
        await settleLayout(page);
        await modal.evaluate((m) => {
          m.scrollTop = 0;
          m.querySelectorAll('.modal-info-col,.modal-body').forEach((el) => (el.scrollTop = 0));
        });
        const where = size.width + 'x' + size.height + '-' + scale * 100;
        await capture(page, 'card-landscape-' + where);
        await noHorizontalScroll(page, where);
        await noCutText(page, '.card-modal', { where });
        expect(
          await modal.evaluate((m) =>
            [m, ...Array.from(m.querySelectorAll('.modal-body,.modal-info-col'))]
              .filter((el) => el.scrollWidth > el.clientWidth)
              .map((el) => el.className),
          ),
        ).toEqual([]);
        const img = modal.locator('.modal-card-img');
        if (scale === 1) {
          const art = await beside(page);
          await img.tap();
          await expect(page.locator('.img-magnifier-lens')).toHaveCount(0);
          for (const selector of [
            '.modal-price',
            '.modal-drag-name',
            '.modal-card-name',
            '.fc-num',
            '.modal-title-btn',
            '.modal-close-btn',
            '.fc-inc',
            '.fc-dec',
            '.fc-add',
          ]) {
            await expect(modal.locator(selector)).toBeInViewport({ ratio: 1 });
          }
          await modal.locator('.chip-select').last().scrollIntoViewIfNeeded();
          await expect(modal.locator('.chip-select').last()).toBeInViewport({ ratio: 1 });
          expect(await img.boundingBox()).toEqual(art);
          expect((await modal.locator('.modal-info-tabs').boundingBox())!.y).toBeLessThan(0);
        } else {
          expect((await img.boundingBox())!.height).toBeLessThan(size.height / 2);
        }
        await expect(modal.locator('.modal-price')).toHaveText('$0.22');
        const controls = modal.locator('button:visible, input:visible, a[href]:visible');
        expect(await controls.count()).toBeGreaterThan(10);
        for (const control of await controls.all()) {
          await control.evaluate((el) => el.scrollIntoView({ block: 'center' }));
          await expect(control).toBeInViewport({ ratio: 1, timeout: 1500 });
        }
        const targets = modal.locator(
          '.modal-title-btn,.modal-close-btn,.fc-btn,.fc-add,.modal-info-tab',
        );
        expect(await targets.count()).toBe(10);
        expect(
          await targets.evaluateAll((els) =>
            els
              .filter((el) => {
                const b = el.getBoundingClientRect();
                return b.width < 44 || b.height < 44;
              })
              .map((el) => el.className),
          ),
        ).toEqual([]);
      }
    },
  );
}

test('rotation keeps the selected tab, printing and pending count', async ({ page, context }) => {
  await resize(page, portrait);
  const counts = { ...NONE, quantity: 1 };
  const server: Server = { rows: [signetRow(counts)], writes: [] };
  await openFirstCard(
    page,
    context,
    'collection',
    () => [OLD_FRAME],
    (row) => ({ ...row, ...signetRow(counts) }),
  );
  // Replace the opener's static rows before editing so a refetch sees the saved count.
  await serve(page, server);
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  const url = '**/api/collections/' + BINDER + '/cards/' + ROW;
  await page.route(url, async (route) => {
    await held;
    await route.fallback();
  });
  const request = page.waitForRequest(url);
  const modal = page.locator('.card-modal');
  await modal.locator('.fc-inc').tap();
  const put = await request;
  expect(put.method()).toBe('PUT');
  expect(put.postDataJSON()).toEqual({ quantity: 2, quantityFoil: 0 });
  const tab = modal.getByRole('tab', { name: 'Rulings' });
  await tab.tap();
  try {
    for (const size of [sizes[0], sizes[3], portrait]) {
      await resize(page, size);
      await settleLayout(page);
      await expect(tab).toHaveAttribute('aria-selected', 'true');
      await expect(modal.locator('.modal-rulings-empty')).toHaveText('No rulings for this card.');
      await expect(modal.locator('.modal-card-img')).toHaveAttribute(
        'src',
        OLD_FRAME.imageUriLarge,
      );
      await expect(modal.locator('.fc-num')).toHaveText('2');
      if (size !== portrait) await beside(page);
    }
  } finally {
    release();
  }
  await expect.poll(() => server.writes.length).toBe(1);
  await expect(modal.locator('.fc-num')).toHaveText('2');
});

for (const [front, back] of [
  ['Who // What // When // Where // Why', ''],
  ['Asmoranomardicadaistinaculdacar', ''],
  ['Kuja, Genome Sorcerer', 'Trance Kuja, Fate Defied'],
]) {
  test(front + ' fits between safe edges', async ({ page, context }) => {
    await resize(page, sizes[0]);
    const name = back ? front + ' // ' + back : front;
    await openFirstCard(
      page,
      context,
      'collection',
      (own) => [own],
      (row) => ({
        ...row,
        cardDetails: {
          ...row.cardDetails,
          name,
          imageUriNormalBack: back
            ? String(row.cardDetails['imageUriNormal']).replace('/front/', '/back/')
            : null,
        },
      }),
    );
    await page.evaluate(() => {
      const s = document.documentElement.style;
      s.setProperty('--safe-left', '44px');
      s.setProperty('--safe-right', '44px');
    });
    await settleLayout(page);
    await beside(page);
    await expect(page.locator('.modal-drag-name')).toHaveText(front);
    const flip = page.locator('.modal-flip-btn');
    await expect(flip).toHaveCount(back ? 1 : 0);
    if (back) {
      await flip.tap();
      await expect(page.locator('.modal-drag-name')).toHaveText(back);
      await expect(page.locator('.modal-card-img')).toHaveAttribute('src', /\/back\//);
    }
    for (const size of [sizes[0], sizes[3]]) {
      await resize(page, size);
      await settleLayout(page);
      await noCutText(page, '.modal-drag');
      const art = await beside(page);
      expect(art.x).toBeGreaterThanOrEqual(44);
      const close = (await page.locator('.modal-close-btn').boundingBox())!;
      expect(close.x + close.width).toBeLessThanOrEqual(size.width - 44);
      await textScale(page, 2);
      await noCutText(page, '.card-modal');
      await noHorizontalScroll(page, front);
      await textScale(page, 1);
    }
  });
}

test('the deck puts both copy actions beside the scan', async ({ page, context }) => {
  await resize(page, sizes[0]);
  await openFirstCard(page, context, 'deck');
  await beside(page);
  const buttons = page.locator('.card-modal .modal-action-btn');
  await expect(buttons).toHaveCount(2);
  for (const button of await buttons.all()) {
    await expect(button).toBeInViewport({ ratio: 1 });
    expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
  await textScale(page, 2);
  await noCutText(page, '.card-modal');
});
