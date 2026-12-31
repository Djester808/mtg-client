import { Locator } from '@playwright/test';
import { fakeCamera } from './support/fake-camera';
import { expect, fonts, openScreen, resize, test } from './support/kit';

const cards = Array.from({ length: 12 }, (_, i) => {
  const id = `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
  return {
    oracleId: id,
    cardId: id,
    name: `Lightning ${String.fromCharCode(65 + i)}`,
    cardTypes: ['Instant'],
    manaCost: '{R}',
    imageUriSmall: null,
    imageUriNormal: null,
  };
});

const SIZES = [
  { project: 'se-375', width: 375, height: 667 },
  { project: 'se-375', width: 390, height: 844 },
  { project: 'se-375', width: 320, height: 568 },
  { project: 'desktop-1280', width: 1280, height: 800 },
];

for (const size of SIZES) {
  doublePresses(size, 150);
  doublePresses(size, 600);
  doublePresses(size);
}

function doublePresses(size: (typeof SIZES)[number], gap?: number) {
  const name = gap
    ? `a second press on Add after ${gap} ms (${gap === 150 ? '30 px away' : 'same spot'}) at ${size.width}`
    : `a double press that takes a card adds nothing and leaves the scanner on it at ${size.width}`;
  test(name, async ({ page, context }, info) => {
    test.skip(info.project.name !== size.project);
    // A card with no picture holds its box (MtgEngine#1114), so at 667 px Add is below the fold,
    // where no second press reaches it. The timed cases need it in view.
    const height = gap ? Math.max(size.height, 844) : size.height;
    await resize(page, { width: size.width, height });
    // Thirteen scans, each waiting on the camera: 23 s on an idle machine, over 90 s on a full one.
    test.setTimeout(180_000);
    await page.addInitScript(fakeCamera);
    await fonts(page, 'dejavu');
    await page.route('**/api/storage-locations', (r) => r.fulfill({ json: [] }));
    await openScreen(page, context, 'binder');
    await page.route('**/api/vision/identify-card', (r) =>
      r.fulfill({
        json: {
          cardName: 'Lightnig',
          verified: false,
          collectorNumber: null,
          setName: null,
          setCode: null,
          oracleId: null,
          scryfallId: null,
          error: null,
        },
      }),
    );
    let hits = cards;
    await page.route('**/api/cards/search*', (r) => r.fulfill({ json: hits }));
    await page.route('**/api/cards/*/printings*', (r) => r.fulfill({ json: [] }));
    const adds: string[] = [];
    page.on('request', (r) => {
      if (r.method() === 'POST' && /\/api\/collections\/[^/]+\/cards$/.test(r.url()))
        adds.push(r.url());
    });

    await page.getByRole('button', { name: 'Scan', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Scan Card' });
    const button = (name: string) => dialog.getByRole('button', { name });
    await button('Open Camera').click();

    if (gap) {
      // Measure Add on a first review. On the next scan pick the result underneath it.
      const rows = dialog.locator('.guess-options button');
      await rows.first().press('Enter');
      const add = button('Add to Collection');
      await expect(add).toBeEnabled();
      const box = (await add.boundingBox())!;
      const x = Math.floor(box.x + box.width / 2);
      const y = Math.floor(box.y + box.height / 2);
      await button('Scan again').click();
      await expect(rows).toHaveCount(cards.length);
      const start = x - (gap === 150 ? 30 : 0);
      const row = await rows.evaluateAll(
        (items, p) => items.findIndex((item) => item.contains(document.elementFromPoint(p.x, p.y))),
        { x: start, y },
      );
      expect(row).toBeGreaterThanOrEqual(0);
      const pressAt = (left: number) =>
        info.project.use.hasTouch ? page.touchscreen.tap(left, y) : page.mouse.click(left, y);
      // Leave a real gap so Chromium counts the slow tap as a new click. Keep runner
      // overhead out of the guard's elapsed time. The kit freezes Date.now().
      const now = await page.evaluate(() => performance.now());
      const setTime = (at: number) =>
        page.evaluate((t) => {
          performance.now = () => t;
        }, at);
      await setTime(now);
      await pressAt(start);
      await page.waitForTimeout(gap);
      await expect(add).toBeEnabled();
      expect(
        await add.evaluate((b, p) => b.contains(document.elementFromPoint(p.x, p.y)), { x, y }),
      ).toBe(true);
      await setTime(now + gap);
      await pressAt(x);
      expect(await dialog.locator('.result-name').allTextContents()).toEqual([cards[row].name]);
      expect(adds).toEqual([]);
      return;
    }

    const press = async (target: Locator, times: number) => {
      await target.scrollIntoViewIfNeeded();
      const box = (await target.boundingBox())!;
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      for (let clickCount = 1; clickCount <= times; clickCount++) {
        await page.mouse.down({ clickCount });
        await page.mouse.up({ clickCount });
        // The gap a person leaves between the two presses of a double press.
        await page.waitForTimeout(120);
      }
      await page.waitForTimeout(400);
    };
    const doublePress = async (target: Locator, name: string) => {
      await press(target, 2);
      await expect(dialog, name).toBeVisible();
      await expect(dialog.locator('.result-name'), name).toHaveText(name);
      await expect(button('Add to Collection'), name).toBeVisible();
      await expect(dialog.getByRole('status'), name).not.toContainText(/Add(ed|ing)/);
      await button('Scan again').click();
    };

    for (const card of cards)
      await doublePress(dialog.locator('.guess-options button', { hasText: card.name }), card.name);
    hits = cards.slice(0, 1);
    await doublePress(button('Use this card'), cards[0].name);
    expect(adds).toEqual([]);

    // A double press on Add, after a guess and after a certain answer: one copy, the scanner
    // stays, and a later press on the backdrop still closes it.
    await page.route('**/api/collections/*/cards', (r) =>
      r.request().method() === 'POST' ? r.fulfill({ status: 400, json: {} }) : r.fallback(),
    );
    const addTwice = async (name: string) => {
      const sent = adds.length;
      await expect(button('Add to Collection'), name).toBeEnabled();
      // Past the pause that follows taking a card.
      await page.waitForTimeout(500);
      await press(button('Add to Collection'), 2);
      await expect.poll(() => adds.length, { message: name }).toBe(sent + 1);
      await expect(dialog, name).toBeVisible();
    };
    await button('Use this card').click();
    // The answer of the scan that follows this add: a certain one.
    await page.unroute('**/api/vision/identify-card');
    await page.route('**/api/vision/identify-card', (r) =>
      r.fulfill({ json: { cardName: cards[0].name, oracleId: cards[0].oracleId, error: null } }),
    );
    await page.route(`**/api/cards/${cards[0].oracleId}`, (r) => r.fulfill({ json: cards[0] }));
    await addTwice('guess');
    await addTwice('certain');
    // Close, pressed straight after Add, closes.
    await button('Add to Collection').click();
    await button('Close').click();
    await expect(dialog).toBeHidden();
  });
}
