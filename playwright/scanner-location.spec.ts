import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { expectAtLeastPx } from './support/min-size';
import { settle } from './support/settle';
import { noUnansweredApi, openRoute } from './support/open-route';
import { resize } from './support/sweep';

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
      await resize(page, size);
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
      // Sizes are read at rest: the panel enters at scale .97.
      await settle(page);
      expectAtLeastPx((await chip.boundingBox())!.height, desktop ? 36 : 44);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(size.width);
      await shot('1-closed');

      await chip.press('Enter');
      const search = page.getByRole('combobox', { name: 'Find or create a location' });
      const initial =
        size.width < 640 ? page.getByRole('button', { name: 'Close locations' }) : search;
      await expect(initial).toBeFocused();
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
// "Filing into" row. Measured at 320, 375 and 1280 px, with text at 200%.
for (const size of [SIZES[0], SIZES[1], SIZES[3]]) {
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
      await resize(page, size);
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

// MtgEngine#546: at 320 px with 200% text the review's Finish options and its two buttons were
// wider than the dialog ("Etched" read "Etc", "Scan Again" lost its first letters). Every
// control in the review stays inside the dialog, no label is cut or broken inside a word, and
// no type drops under the 12 px floor. DejaVu Sans is CI's system font, about 18% wider than
// Segoe UI. Each state is one capture, looked at by hand.
for (const size of SIZES.slice(0, 3)) {
  for (const scale of [1, 2]) {
    test(`the review keeps every label whole at ${size.width} px${scale > 1 ? ' at 200% text' : ''} in DejaVu Sans`, async ({
      page,
      context,
    }, info) => {
      test.skip(info.project.name !== 'se-375', 'one phone project drives the narrow widths');
      await resize(page, size);
      await page.addInitScript(fakeCamera);
      const shutter = new Shutter();
      await answer(page, [], shutter);
      const api = await openRoute(page, context, route);
      await page.evaluate((s) => {
        document.documentElement.style.setProperty('--text-scale', String(s));
        document.documentElement.style.setProperty('--font-body', "'DejaVu Sans'");
        document.documentElement.style.setProperty('--font-display', "'DejaVu Sans'");
      }, scale);
      await page.getByRole('button', { name: 'Scan', exact: true }).click();
      const scanner = page.getByRole('dialog', { name: 'Scan Card' });
      await scanner.getByRole('button', { name: 'Open Camera' }).click();
      shutter.release();
      const add = scanner.getByRole('button', { name: 'Add to Collection' });
      await expect(add).toBeVisible({ timeout: 15000 });
      await settle(page);

      await expect(scanner.locator('.finish-options > :not(.ctl-seg-thumb)')).toHaveText([
        'Regular',
        'Foil',
        'Etched',
      ]);
      // The modal scrolls as one: the capture is its end, where Finish and the buttons are.
      await scanner.evaluate((dialog) => (dialog.scrollTop = dialog.scrollHeight));
      await page.screenshot({ path: info.outputPath(`546-${size.width}-x${scale}-review.png`) });
      const faults = await scanner.evaluate((dialog) => {
        const edge = dialog.getBoundingClientRect();
        const found: string[] = [];
        const name = (el: Element) => `${el.tagName.toLowerCase()}.${el.className}`.trim();
        for (const el of Array.from(dialog.querySelectorAll('.result-body *'))) {
          const r = el.getBoundingClientRect();
          if (r.width > 0 && (r.left < edge.left - 0.5 || r.right > edge.right + 0.5))
            found.push(`${name(el)} is outside the dialog`);
        }
        const labels = Array.from(
          dialog.querySelectorAll('.finish-options > :not(.ctl-seg-thumb), .result-actions > *'),
        );
        for (const el of labels) {
          const text = (el.textContent ?? '').trim();
          if (el.scrollWidth > el.clientWidth + 1) found.push(`"${text}" is cut off`);
          if (Number.parseFloat(getComputedStyle(el).fontSize) < 12)
            found.push(`"${text}" is under 12 px`);
        }
        // A finish name is one word: it never breaks inside it.
        for (const el of Array.from(
          dialog.querySelectorAll('.finish-options > :not(.ctl-seg-thumb)'),
        )) {
          const word = Array.from<ChildNode>(el.childNodes).find(
            (n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim(),
          );
          if (!word) continue;
          const range = document.createRange();
          range.selectNodeContents(word);
          const lines = new Set(Array.from(range.getClientRects()).map((r) => Math.round(r.top)));
          if (lines.size > 1) found.push(`"${word.textContent?.trim()}" breaks inside the word`);
        }
        return found;
      });
      expect(faults).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(size.width);
      noUnansweredApi(api);
    });
  }
}

// MtgEngine#559: the type floor is 12 px (--type-min), and no step of the scanner goes under it:
// the review's "Select your printing" and "Finish" captions were 11 px and each printing's set
// code 9 px, the scan counter 10 px. Every element in the dialog that holds text of its own is
// measured, at 100% text, on every project, in each step the dialog shows.
const textUnderFloor = (page: Page) =>
  page.getByRole('dialog', { name: 'Scan Card' }).evaluate((dialog) => {
    const found: string[] = [];
    for (const el of [dialog, ...Array.from(dialog.querySelectorAll('*'))]) {
      const own = Array.from(el.childNodes).some(
        (n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim(),
      );
      const px = Number.parseFloat(getComputedStyle(el).fontSize);
      if (own && px < 12) found.push(`${el.className || el.tagName}: ${px}px`);
    }
    return found;
  });

test('no text in the scanner is under the 12 px floor in the idle, camera and review steps', async ({
  page,
  context,
}) => {
  await page.addInitScript(fakeCamera);
  const shutter = new Shutter();
  await answer(page, [], shutter);
  const api = await openRoute(page, context, route);
  await page.getByRole('button', { name: 'Scan', exact: true }).click();
  const scanner = page.getByRole('dialog', { name: 'Scan Card' });
  await scanner.getByRole('button', { name: 'Open Camera' }).waitFor();
  expect(await textUnderFloor(page), 'idle').toEqual([]);

  await scanner.getByRole('button', { name: 'Open Camera' }).click();
  // The scan is held at the shutter: the counter and the "Analyzing" badge are both up.
  await expect(scanner.getByText('Scan #1')).toBeVisible({ timeout: 15000 });
  await expect(scanner.getByText('Analyzing…')).toBeVisible();
  expect(await textUnderFloor(page), 'camera').toEqual([]);

  shutter.release();
  await expect(scanner.getByRole('button', { name: 'Add to Collection' })).toBeVisible({
    timeout: 15000,
  });
  await expect(scanner.getByText('Select your printing:')).toBeVisible();
  await expect(scanner.getByRole('radio', { name: 'M11, Magic 2011 #149' })).toBeVisible();
  expect(await textUnderFloor(page), 'review').toEqual([]);
  noUnansweredApi(api);
});

test('no text in the scanner is under the 12 px floor when the camera is refused', async ({
  page,
  context,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia: () => Promise.reject(new Error('denied')) },
    }),
  );
  await answer(page, []);
  const api = await openRoute(page, context, route);
  await page.getByRole('button', { name: 'Scan', exact: true }).click();
  const scanner = page.getByRole('dialog', { name: 'Scan Card' });
  await scanner.getByRole('button', { name: 'Open Camera' }).click();
  await expect(scanner.getByText('Camera access denied.', { exact: false })).toBeVisible();
  expect(await textUnderFloor(page), 'error').toEqual([]);
  noUnansweredApi(api);
});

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

// MtgEngine#568: the camera frame is drawn on a canvas, so no stylesheet check sees its colour;
// the printing thumbs were read twice by a screen reader; the review's spacing sat off the 4 px
// scale. Measured on every project; the narrow widths and 200% text are photographed below in
// DejaVu Sans, the face CI draws the system font in.
const ART = 'https://cards.scryfall.io/small/front/e/7/e768c957-3a1f-42f5-853a-96942f645df5.jpg';
const longSet = 'Commander Legends: Battle for Baldur’s Gate and the Whole Wide Realms';
const printingsWithArt = [
  { ...printings[0], imageUriSmall: ART },
  {
    scryfallId: 'scry-lea',
    setCode: 'lea',
    setName: 'Limited Edition Alpha',
    collectorNumber: '161',
    imageUriSmall: ART,
  },
  {
    scryfallId: 'scry-clb',
    setCode: 'clb',
    setName: longSet,
    collectorNumber: '1234',
    imageUriSmall: ART,
  },
];

/** From the open camera: every fully opaque pixel the frame drew, and how many are not the accent. */
const framePixels = (page: Page) =>
  page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>('.overlay-canvas')!;
    const swatch = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
    swatch.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--accent');
    swatch.fillRect(0, 0, 1, 1);
    const [r, g, b] = swatch.getImageData(0, 0, 1, 1).data;
    const data = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
    let opaque = 0;
    let wrong = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] !== 255) continue;
      opaque++;
      if (data[i] !== r || data[i + 1] !== g || data[i + 2] !== b) wrong++;
    }
    return { opaque, wrong };
  });

test('draws the camera frame in the accent and names each printing once', async ({
  page,
  context,
}) => {
  await page.addInitScript(fakeCamera);
  const shutter = new Shutter();
  await answer(page, [], shutter);
  await page.route('**/api/cards/*/printings', (r) => r.fulfill({ json: printingsWithArt }));
  const api = await openRoute(page, context, route);
  await page.getByRole('button', { name: 'Scan', exact: true }).click();
  const scanner = page.getByRole('dialog', { name: 'Scan Card' });
  await scanner.getByRole('button', { name: 'Open Camera' }).click();

  await expect.poll(async () => (await framePixels(page)).opaque).toBeGreaterThan(0);
  // Forced colours draw the system highlight instead (the next test), so the accent check is for
  // every other project.
  const forced = await page.evaluate(() => matchMedia('(forced-colors: active)').matches);
  if (!forced) expect((await framePixels(page)).wrong, 'frame pixels not in --accent').toBe(0);

  shutter.release();
  // One printing of N, a radio group (MtgEngine#648).
  const strip = scanner.getByRole('radiogroup', { name: 'Select your printing' });
  const chosen = strip.getByRole('radio', { name: 'M11, Magic 2011 #149' });
  await expect(chosen).toHaveAccessibleName('M11, Magic 2011 #149');
  await expect(chosen).toBeChecked();
  await expect(strip.getByRole('radio', { name: `CLB, ${longSet} #1234` })).toBeVisible();
  // WCAG 2.5.3 Label in Name: the set code each thumb shows is the start of its accessible name,
  // so a speech-input user who says "click M11" reaches it. Checked on every thumb.
  const thumbs = await strip.getByRole('radio').all();
  expect(thumbs.length).toBe(printingsWithArt.length);
  for (const thumb of thumbs) {
    const shown = ((await thumb.locator('.printing-set').innerText()) ?? '').trim();
    expect(shown).toMatch(/^[A-Z0-9]+$/);
    const name = await thumb.evaluate((b) => b.getAttribute('aria-label') ?? '');
    expect(name.startsWith(shown), `"${name}" starts with the visible "${shown}"`).toBe(true);
    await expect(thumb).toHaveAccessibleName(new RegExp('^' + shown));
  }
  noUnansweredApi(api);
});

for (const size of [SIZES[0], SIZES[1], SIZES[2], SIZES[3]]) {
  for (const scale of [1, 2]) {
    test(`the review's printing strip fits and is tappable ${size.width} px${scale > 1 ? ' at 200% text' : ''}`, async ({
      page,
      context,
    }, info) => {
      const desktop = size.width >= 1280;
      test.skip(
        info.project.name !== (desktop ? 'desktop-1280' : 'se-375'),
        'one phone project drives the narrow widths',
      );
      await resize(page, size);
      await page.addInitScript(fakeCamera);
      const shutter = new Shutter();
      await answer(page, [], shutter);
      await page.route('**/api/cards/*/printings', (r) => r.fulfill({ json: printingsWithArt }));
      await openRoute(page, context, route);
      await page.evaluate(
        ([s]) => {
          const root = document.documentElement.style;
          root.setProperty('--text-scale', String(s));
          root.setProperty('--font-body', '"DejaVu Sans"');
          root.setProperty('--font-display', '"DejaVu Sans"');
        },
        [scale],
      );
      const shot = (step: string) =>
        page.screenshot({ path: info.outputPath(`${size.width}-x${scale}-${step}.png`) });

      await page.getByRole('button', { name: 'Scan', exact: true }).click();
      const scanner = page.getByRole('dialog', { name: 'Scan Card' });
      await scanner.getByRole('button', { name: 'Open Camera' }).click();
      await expect.poll(async () => (await framePixels(page)).opaque).toBeGreaterThan(0);
      await page.waitForTimeout(300); // not settle(): the camera badge pulses while it is open
      await shot('camera');

      shutter.release();
      const strip = scanner.getByRole('radiogroup', { name: 'Select your printing' });
      await expect(strip.getByRole('radio')).toHaveCount(3);
      await strip.scrollIntoViewIfNeeded();
      await settle(page);
      await shot('review');

      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(size.width);
      for (const thumb of await strip.getByRole('radio').all()) {
        const box = (await thumb.boundingBox())!;
        expectAtLeastPx(box.width, 44, 'thumb width');
        expectAtLeastPx(box.height, 44, 'thumb height');
      }
      // The chosen printing differs from the others by more than colour: a thicker edge.
      const edge = (name: string) =>
        strip
          .getByRole('radio', { name })
          .evaluate(
            (b) => getComputedStyle(b).boxShadow + '|' + getComputedStyle(b).borderTopWidth,
          );
      expect(await edge('M11, Magic 2011 #149')).not.toBe(
        await edge('LEA, Limited Edition Alpha #161'),
      );
    });
  }
}

// MtgEngine#568: a canvas is not recoloured by forced colours, so the frame asks for the system
// highlight itself; and the chosen thumb's 2 px edge has to stay drawn when the shadow is dropped.
test('in forced colours the camera frame is the system highlight and the chosen thumb keeps its edge', async ({
  page,
  context,
}) => {
  await page.emulateMedia({ forcedColors: 'active' });
  await page.addInitScript(fakeCamera);
  const shutter = new Shutter();
  await answer(page, [], shutter);
  await page.route('**/api/cards/*/printings', (r) => r.fulfill({ json: printingsWithArt }));
  const api = await openRoute(page, context, route);
  await page.getByRole('button', { name: 'Scan', exact: true }).click();
  const scanner = page.getByRole('dialog', { name: 'Scan Card' });
  await scanner.getByRole('button', { name: 'Open Camera' }).click();

  await expect.poll(async () => (await framePixels(page)).opaque).toBeGreaterThan(0);
  // framePixels counts pixels that are not --accent: in forced colours every one of them is the
  // highlight instead, so none is the accent and all of them are one and the same colour.
  const drawn = await page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>('.overlay-canvas')!;
    const swatch = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
    swatch.fillStyle = 'Highlight';
    swatch.fillRect(0, 0, 1, 1);
    const [r, g, b] = swatch.getImageData(0, 0, 1, 1).data;
    const data = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
    let opaque = 0;
    let highlight = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] !== 255) continue;
      opaque++;
      if (data[i] === r && data[i + 1] === g && data[i + 2] === b) highlight++;
    }
    return { opaque, highlight };
  });
  expect(drawn.opaque).toBeGreaterThan(0);
  expect(drawn.highlight, 'opaque frame pixels in the system highlight').toBe(drawn.opaque);

  shutter.release();
  const chosen = scanner
    .getByRole('radiogroup', { name: 'Select your printing' })
    .getByRole('radio', { name: 'M11, Magic 2011 #149' });
  const edge = await chosen.evaluate((b) => {
    const cs = getComputedStyle(b);
    return {
      border: parseFloat(cs.borderTopWidth),
      outline: parseFloat(cs.outlineWidth),
      outlineStyle: cs.outlineStyle,
      borderColor: cs.borderTopColor,
      outlineColor: cs.outlineColor,
    };
  });
  expect(edge.border + (edge.outlineStyle === 'none' ? 0 : edge.outline)).toBeGreaterThanOrEqual(3);
  expect(edge.borderColor).toBe(edge.outlineColor);
  noUnansweredApi(api);
});
