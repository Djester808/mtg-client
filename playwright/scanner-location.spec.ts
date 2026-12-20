import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { expectAtLeastPx } from './support/min-size';
import { settle } from './support/settle';
import { noUnansweredApi, openRoute } from './support/open-route';

// MtgEngine#438: a scanner session files every scan into the box chosen in its "Filing into"
// field, from the page's one location picker. The session stays open between cards, and a new
// session starts at No location. The camera is a canvas stream and the vision call a fixture:
// no camera and no model take part.
const binder = JSON.parse(
  readFileSync(join(__dirname, 'fixtures', 'collection-detail.json'), 'utf8'),
);
const route = {
  id: 'collection-detail',
  path: '/collection/' + binder.id,
  ready: '.card-wrap',
  signedIn: true,
};
// The worst case the issue names: a 64-character location name.
const LONG = 'Long box under the desk, second shelf, binder of trade stock R'.padEnd(64, 'x');
const locations = [
  { id: 'loc-a', name: 'Box A' },
  { id: 'loc-long', name: LONG },
];
const bolt = {
  oracleId: 'oracle-bolt',
  name: 'Lightning Bolt',
  manaCost: '{R}',
  manaValue: 1,
  cardTypes: ['Instant'],
  subtypes: [],
  supertypes: [],
  oracleText: 'Lightning Bolt deals 3 damage to any target.',
  colors: ['R'],
  colorIdentity: ['R'],
  keywords: [],
  imageUriNormal: null,
  setCode: 'm11',
};
const identified = {
  cardName: 'Lightning Bolt',
  collectorNumber: '149',
  setName: 'Magic 2011',
  setCode: 'm11',
  oracleId: 'oracle-bolt',
  scryfallId: 'scry-m11',
  verified: true,
  error: null,
};
const printings = [
  { scryfallId: 'scry-m11', setCode: 'm11', setName: 'Magic 2011', collectorNumber: '149' },
];

/** A card-shaped bright rectangle on a dark field, which the scanner's edge detector tracks. */
function fakeCamera() {
  const camera = () => {
    const c = document.createElement('canvas');
    c.width = 640;
    c.height = 360;
    const g = c.getContext('2d')!;
    const draw = () => {
      g.fillStyle = '#101010';
      g.fillRect(0, 0, c.width, c.height);
      g.fillStyle = '#f4f0e6';
      g.fillRect(250, 50, 140, 196);
    };
    draw();
    setInterval(draw, 100);
    return Promise.resolve(c.captureStream(30));
  };
  Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: camera } });
}

const SIZES = [
  { width: 320, height: 568 },
  { width: 375, height: 667 },
  { width: 414, height: 896 },
  { width: 1280, height: 800 },
];

/**
 * Holds each identify answer until the test lets one through. The fake card never leaves the
 * frame, so without it the scanner would rescan it at once and hide each add's message.
 */
class Shutter {
  private waiting: (() => void)[] = [];
  private credits = 0;
  hold(): Promise<void> {
    if (this.credits > 0) {
      this.credits--;
      return Promise.resolve();
    }
    return new Promise((go) => this.waiting.push(go));
  }
  release(): void {
    const go = this.waiting.shift();
    if (go) go();
    else this.credits++;
  }
}

async function answer(
  page: Page,
  adds: Record<string, unknown>[],
  shutter = new Shutter(),
  kind = 'collection',
) {
  // The page's own list, answered here (not from the shared fixture) so it can be a wishlist.
  await page.route('**/api/collections/*/query', (r) => r.fulfill({ json: { ...binder, kind } }));
  for (const [url, json] of [
    ['**/api/preferences', {}],
    ['**/api/collections/owned', []],
    ['**/api/collections/*/filter-choices', { types: [], tags: [] }],
    ['**/api/storage-locations', locations],
    ['**/api/cards/*/printings', printings],
    ['**/api/cards/oracle-bolt', bolt],
  ] as const)
    await page.route(url, (r) => r.fulfill({ json }));
  await page.route('**/api/vision/identify-card', async (r) => {
    await shutter.hold();
    await r.fulfill({ json: identified });
  });
  await page.route('**/api/collections/*/cards', (r) => {
    const body = r.request().postDataJSON();
    adds.push(body);
    return r.fulfill({
      status: 200,
      json: { ...binder.cards[0], storageLocationId: body.storageLocationId ?? null },
    });
  });
}

/** From the camera preview: the scanner scans the steady outline on its own; add the result. */
async function scanAndAdd(
  page: Page,
  shutter: Shutter,
  target: 'Collection' | 'Wishlist' = 'Collection',
  beforeAdd?: () => Promise<unknown>,
) {
  shutter.release();
  const scanner = page.getByRole('dialog', { name: 'Scan Card' });
  const add = scanner.getByRole('button', { name: 'Add to ' + target });
  await expect(add).toBeVisible({ timeout: 15000 });
  // Reachable: the review scrolls inside the modal, which never runs past the screen.
  await add.scrollIntoViewIfNeeded();
  // 0.99: the scroll position lands on a fractional pixel at some widths.
  await expect(add).toBeInViewport({ ratio: 0.99 });
  await beforeAdd?.();
  await add.click();
  await expect(scanner.getByRole('status')).toHaveText(
    `Lightning Bolt added to ${target.toLowerCase()}.`,
  );
}

for (const size of SIZES) {
  for (const scale of [1, 2]) {
    test(`files every scan ${size.width} px${scale > 1 ? ' at 200% text' : ''} into the session's location`, async ({
      page,
      context,
    }, info) => {
      const desktop = size.width >= 1280;
      test.skip(
        info.project.name !== (desktop ? 'desktop-1280' : 'se-375'),
        'one phone project drives the narrow widths',
      );
      await page.setViewportSize(size);
      await page.addInitScript(fakeCamera);
      const adds: Record<string, unknown>[] = [];
      const shutter = new Shutter();
      await answer(page, adds, shutter);
      const api = await openRoute(page, context, route);
      if (scale > 1)
        await page.evaluate(
          (s) => document.documentElement.style.setProperty('--text-scale', String(s)),
          scale,
        );
      const shot = (step: string) =>
        page.screenshot({ path: info.outputPath(`${size.width}-x${scale}-${step}.png`) });
      const open = () => page.getByRole('button', { name: 'Scan', exact: true }).click();

      await open();
      const scanner = page.getByRole('dialog', { name: 'Scan Card' });
      const chip = scanner.getByRole('button', { name: 'Filing into: No location' });
      await expect(chip).toBeVisible();
      expectAtLeastPx((await chip.boundingBox())!.height, desktop ? 36 : 44);
      await settle(page);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(size.width);
      await shot('1-closed');

      await chip.press('Enter');
      const search = page.getByRole('combobox', { name: 'Find or create a location' });
      await expect(search).toBeFocused();
      const long = page.getByRole('option', { name: LONG });
      await expect(long).toBeInViewport({ ratio: 1 });
      // The sheet is over the scanner, not under it: the option is what a tap lands on.
      const hit = await long.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
      });
      expect(hit).toBe(true);
      await settle(page);
      await shot('2-open');
      await long.click();

      const chosen = scanner.getByRole('button', { name: 'Filing into: ' + LONG });
      await expect(chosen).toBeFocused();
      const box = (await scanner.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(size.width);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(size.width);
      // The whole name is on screen: it wraps rather than ending in "…".
      expect(await chosen.evaluate((b) => b.scrollWidth <= b.clientWidth)).toBe(true);
      await expect(chosen).toContainText(LONG);
      await shot('3-chosen');

      await scanner.getByRole('button', { name: 'Open Camera' }).click();
      await scanAndAdd(page, shutter, 'Collection', () => shot('3b-review'));
      // The session goes on, in the same box, and the next card goes there too.
      await expect(chosen).toBeVisible();
      // Not settle(): the camera badge pulses for as long as the preview is open.
      await page.waitForTimeout(300);
      // Nothing in the camera view runs past the modal's edge (Scan Now wraps under its hint).
      const spill = await scanner.evaluate((dialog) => {
        const edge = dialog.getBoundingClientRect().right;
        return Array.from(dialog.querySelectorAll('*'))
          .filter((el) => el.getBoundingClientRect().right > edge + 1)
          .map((el) => el.className);
      });
      expect(spill).toEqual([]);
      await shot('4-added');
      await scanAndAdd(page, shutter);
      expect(adds.map((a) => a['storageLocationId'])).toEqual(['loc-long', 'loc-long']);

      await scanner.getByRole('button', { name: 'Close' }).click();
      await expect(scanner).toHaveCount(0);
      await open();
      await expect(chip).toBeVisible();
      noUnansweredApi(api);
    });
  }
}

// MtgEngine#543: on a wishlist the scanner says wishlist (button and status line), and has no
// "Filing into" row. Measured at the narrowest and widest sizes, with text at 200%.
for (const size of [SIZES[0], SIZES[3]]) {
  for (const scale of [1, 2]) {
    test(`names the wishlist on the add button and status at ${size.width} px${scale > 1 ? ' at 200% text' : ''}`, async ({
      page,
      context,
    }, info) => {
      const desktop = size.width >= 1280;
      test.skip(
        info.project.name !== (desktop ? 'desktop-1280' : 'se-375'),
        'one phone project drives the narrow widths',
      );
      await page.setViewportSize(size);
      await page.addInitScript(fakeCamera);
      const adds: Record<string, unknown>[] = [];
      const shutter = new Shutter();
      await answer(page, adds, shutter, 'wishlist');
      const api = await openRoute(page, context, route);
      if (scale > 1)
        await page.evaluate(
          (s) => document.documentElement.style.setProperty('--text-scale', String(s)),
          scale,
        );
      await page.getByRole('button', { name: 'Scan', exact: true }).click();
      const scanner = page.getByRole('dialog', { name: 'Scan Card' });
      await expect(scanner.getByText('Filing into')).toHaveCount(0);
      await scanner.getByRole('button', { name: 'Open Camera' }).click();
      await scanAndAdd(page, shutter, 'Wishlist', () =>
        page.screenshot({
          path: info.outputPath(`wishlist-${size.width}-x${scale}-review.png`),
        }),
      );
      await expect(scanner.getByRole('button', { name: 'Add to Collection' })).toHaveCount(0);
      expect(adds).toHaveLength(1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(size.width);
      await page.waitForTimeout(300);
      await page.screenshot({
        path: info.outputPath(`wishlist-${size.width}-x${scale}-added.png`),
      });
      noUnansweredApi(api);
    });
  }
}

test('the Filing into field is off while offline, and says why', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'se-375', 'one project is enough for a state');
  await page.addInitScript(fakeCamera);
  await answer(page, []);
  await openRoute(page, context, route);
  await page.getByRole('button', { name: 'Scan', exact: true }).click();
  const chip = page.getByRole('button', { name: 'Filing into: No location' });
  await expect(chip).toBeEnabled();
  await context.setOffline(true);
  await expect(chip).toBeDisabled();
  await expect(chip).toHaveAttribute('title', 'Needs a connection');
  await page.screenshot({ path: info.outputPath('375-offline.png') });
  await context.setOffline(false);
  await expect(chip).toBeEnabled();
});
