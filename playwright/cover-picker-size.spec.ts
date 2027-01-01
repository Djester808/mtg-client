import type { BrowserContext, Locator, Page } from '@playwright/test';
import {
  capture,
  expect,
  fonts,
  noCutText,
  openScreen,
  resize,
  settle,
  sweep,
  test,
  textScale,
  type TextScale,
} from './support/kit';

// MtgEngine#1190: the cover picker's art is bigger (two columns on a phone, four on a desktop
// window), a whole choice fits the results on a phone on its side at large text, and a choice
// keeps its box from loading to loaded or failed.

const NAMES = [
  'Opt',
  'Shock',
  'Goblin Lackey',
  'Asmoranomardicadaistinaculdacar',
  'Okina, Temple to the Grandfathers of the Great Forest',
  'Sol Ring',
];
const COVERS = NAMES.map((name, i) => ({
  oracleId: `cover-${i}`,
  scryfallId: `cover-${i}`,
  name,
  imageUriNormal: `https://cards.scryfall.io/normal/front/${i}.jpg`,
  imageUriArtCrop: `https://cards.scryfall.io/art_crop/front/${i}.jpg`,
}));
/** The art crop's own size, so the box a choice draws it in is its shape. */
const ART =
  '<svg xmlns="http://www.w3.org/2000/svg" width="626" height="457"><rect width="626" height="457" fill="#678"/></svg>';
/** Picture 1 ("Shock") never arrives: it answers 404. */
const FAILS = 1;

/** From the search to the choices: the typed-in search has its clear button between them. */
async function tabToChoices(page: Page, dialog: Locator) {
  await dialog.getByRole('textbox').focus();
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: 'Clear search' })).toBeFocused();
  await page.keyboard.press('Tab');
}

/** The picker with results, whose pictures wait until `release` is called. */
async function openPicker(page: Page, context: BrowserContext, results = COVERS) {
  let release!: () => void;
  const held = new Promise<void>((done) => (release = done));
  await page.route('**/api/cards/search*', (r) => r.fulfill({ json: results }));
  await page.route('https://cards.scryfall.io/art_crop/front/*.jpg', async (r) => {
    await held;
    if (r.request().url().endsWith(`/${FAILS}.jpg`)) return r.fulfill({ status: 404, body: '' });
    return r.fulfill({ contentType: 'image/svg+xml', body: ART });
  });
  await openScreen(page, context, 'binders', { worstCase: true });
  await page.locator('[aria-label^="Options for "]').first().click();
  await page.getByRole('menuitem', { name: 'Set Cover Image' }).click();
  const dialog = page.getByRole('dialog', { name: 'Set Cover Image' });
  await dialog.getByRole('textbox').fill('goblin');
  // The page's clock is fixed: move it past the search's 350 ms debounce.
  await page.clock.setFixedTime((await page.evaluate(() => Date.now())) + 1000);
  await expect(dialog.getByRole('radio')).toHaveCount(results.length);
  return { dialog, release };
}

/** Enough results, with short names, that the arrows scroll the list at every size. */
const MANY = Array.from({ length: 16 }, (_, i) => ({
  ...COVERS[0],
  oracleId: `many-${i}`,
  scryfallId: `many-${i}`,
  name: `Opt ${i}`,
}));

/** How far the focus ring, 4 px round the choice, runs out of the part of the results on screen. */
const ringCut = (choice: Locator) =>
  choice.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const box = (s: string) => document.querySelector(s)!.getBoundingClientRect();
    const body = document.querySelector('.cp-body')!;
    // The results scroll in their own box, or with the whole panel.
    const own = getComputedStyle(body).overflowY !== 'visible';
    const edges = own ? body.getBoundingClientRect() : box('.cp-modal');
    const top = Math.max(edges.top, box('.cp-header').bottom, box('.cp-modal').top);
    const bottom = Math.min(edges.bottom, box('.cp-footer').top, box('.cp-modal').bottom);
    return Math.max(top - (r.top - 4), r.bottom + 4 - bottom);
  });

for (const [width, height] of [
  [375, 667],
  [667, 375],
  [844, 390],
  [1280, 800],
] as const) {
  test(`the arrows keep the whole focus ring in view at ${width}x${height}`, async ({
    page,
    context,
  }) => {
    await resize(page, { width, height });
    const { dialog, release } = await openPicker(page, context, MANY);
    release();
    const radios = dialog.getByRole('radio');
    for (const scale of [1, 2] as const) {
      await textScale(page, scale);
      await tabToChoices(page, dialog);
      // Off the list, so no choice is lifted by hover.
      await page.mouse.move(0, 0);
      const down = MANY.map((_, i) => i).slice(1);
      for (const [key, i] of [
        ...down.map((i) => ['ArrowDown', i] as const),
        ...down.map((i) => ['ArrowUp', MANY.length - 1 - i] as const),
      ]) {
        await page.keyboard.press(key);
        await expect(radios.nth(i)).toBeFocused();
        await settle(page);
        expect
          .soft(await ringCut(radios.nth(i)), `choice ${i} after ${key} at ${scale * 100}% text`)
          .toBeLessThanOrEqual(0.5);
      }
    }
  });
}

// Layout positions: a hovered choice is lifted 2 px by a transform, which is not a new row.
const columns = (dialog: Locator) =>
  dialog.getByRole('radio').evaluateAll((radios) => {
    const top = (radios[0] as HTMLElement).offsetTop;
    return radios.filter((r) => (r as HTMLElement).offsetTop === top).length;
  });

const boxes = (dialog: Locator) =>
  dialog.getByRole('radio').evaluateAll((radios) =>
    radios.map((r) => {
      const art = r.querySelector('app-tile-art')!.getBoundingClientRect();
      const box = r.getBoundingClientRect();
      return [box.width, box.height, art.width, art.height].map(Math.round);
    }),
  );

/** The choice lies between the title bar and the buttons, and inside the screen. */
const whole = (choice: Locator) =>
  choice.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const header = document.querySelector('.cp-header')!.getBoundingClientRect();
    const footer = document.querySelector('.cp-footer')!.getBoundingClientRect();
    const panel = document.querySelector('.cp-modal')!.getBoundingClientRect();
    const top = Math.max(header.bottom, panel.top);
    const bottom = Math.min(footer.top, panel.bottom, innerHeight);
    return { height: r.height, room: bottom - top, above: top - r.top, below: r.bottom - bottom };
  });

const pressable = (el: Locator) =>
  el.evaluate((n) => {
    const r = n.getBoundingClientRect();
    return n.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
  });

test.beforeEach(async ({ page }, info) => {
  test.skip(
    !['se-375', 'desktop-1280', 'phone-landscape'].includes(info.project.name),
    'the sweep visits every size itself: a touch phone and a mouse',
  );
  await fonts(page, 'dejavu');
});

// Width, height and the columns at 100% text. Only an upright phone shows two.
const SCREENS = [
  [320, 568, 2],
  [375, 667, 2],
  [568, 320, 4],
  [640, 360, 4],
  [667, 375, 4],
  [844, 390, 4],
  [744, 1133, 4],
  [1280, 800, 4],
  [1920, 1080, 4],
] as const;

test('two columns on an upright phone, four on its side and on a desktop window', async ({
  page,
  context,
}) => {
  const { dialog, release } = await openPicker(page, context);
  release();
  await sweep(page, {
    widths: SCREENS.map(([width, height]) => ({ width, height })),
    each: async ({ width, height, where }) => {
      const want = SCREENS.find(([w, h]) => w === width && h === height)![2];
      expect.soft(await columns(dialog), `columns ${where}`).toBe(want);
      await capture(page, `columns-${width}`);
    },
  });
});

// Larger text needs wider columns: three, or two, on a phone on its side.
test('fewer columns as the text grows on a phone on its side', async ({ page, context }) => {
  const { dialog, release } = await openPicker(page, context);
  release();
  for (const [width, height, at130, at160] of [
    [568, 320, 3, 2],
    [667, 375, 3, 3],
  ] as const) {
    await resize(page, { width, height });
    for (const [scale, want] of [
      [1.3, at130],
      [1.6, at160],
    ] as const) {
      await textScale(page, scale as TextScale);
      expect.soft(await columns(dialog), `columns ${width} at ${scale}`).toBe(want);
    }
  }
});

test('from 100 to 160% text the picture takes nearly the whole width of its choice', async ({
  page,
  context,
}) => {
  const { dialog, release } = await openPicker(page, context);
  release();
  await expect(dialog.getByRole('radio').nth(FAILS)).toContainText("Picture didn't load");
  await sweep(page, {
    widths: SCREENS.map(([width, height]) => ({ width, height })),
    scales: [1, 1.3 as TextScale, 1.6],
    each: async ({ where }) => {
      const narrowest = Math.min(...(await boxes(dialog)).map(([box, , art]) => art / box));
      expect.soft(narrowest, `picture's share of its choice ${where}`).toBeGreaterThanOrEqual(0.9);
      await noCutText(page, '.cp-grid', { where });
    },
  });
});

for (const [width, height] of [
  [568, 320],
  [640, 360],
  [667, 375],
  [844, 390],
] as const) {
  test(`the first row is whole as the results arrive at ${width}x${height}`, async ({
    page,
    context,
  }) => {
    await resize(page, { width, height });
    const { dialog, release } = await openPicker(page, context);
    release();
    await expect(dialog.getByRole('radio').nth(FAILS)).toContainText("Picture didn't load");
    await settle(page);
    // A choice with a one-line name: its picture, its name and its outline above the buttons.
    const over = await dialog
      .getByRole('radio')
      .first()
      .evaluate((el) => {
        const name = el.querySelector('.cp-name')!;
        const footer = document.querySelector('.cp-footer')!.getBoundingClientRect();
        const style = getComputedStyle(name);
        const line = parseFloat(style.lineHeight) + parseFloat(style.paddingBottom);
        return (
          name.getBoundingClientRect().top + parseFloat(style.paddingTop) + line + 2 - footer.top
        );
      });
    expect(over, 'under the buttons').toBeLessThanOrEqual(0.5);
    await capture(page, `first-row-${width}x${height}`);
  });
}

for (const { width, height, scale } of [
  { width: 375, height: 667, scale: 1 },
  { width: 375, height: 667, scale: 2 },
  { width: 320, height: 568, scale: 2 },
  { width: 667, height: 375, scale: 2 },
  { width: 1280, height: 800, scale: 1 },
] as const) {
  test(`a choice keeps its box from loading to loaded and failed at ${width}x${height} and ${scale * 100}% text`, async ({
    page,
    context,
  }) => {
    await resize(page, { width, height });
    const { dialog, release } = await openPicker(page, context);
    await textScale(page, scale);
    const radios = dialog.getByRole('radio');
    // Every waiting picture shows the quiet icon the other tiles draw, once it is slow.
    for (let i = 0; i < COVERS.length; i++)
      await expect(radios.nth(i).locator('app-tile-art .bi-image')).toBeVisible();
    const loading = await boxes(dialog);
    await capture(page, `loading-${width}x${height}-${scale}`);

    release();
    await expect(radios.nth(FAILS)).toContainText("Picture didn't load");
    await expect(radios.locator('app-tile-art img:not(.pending)')).toHaveCount(COVERS.length - 1);
    await settle(page);
    expect(await boxes(dialog)).toEqual(loading);
    // A loaded picture has no icon over it, and a failed one has its words instead.
    await expect(radios.locator('app-tile-art .bi-image:visible')).toHaveCount(0);
    for (const [, , artWidth, artHeight] of loading)
      expect(artWidth / artHeight).toBeCloseTo(626 / 457, 1);
    await noCutText(page, '.cp-grid', { where: `at ${width}x${height}` });
    await capture(page, `loaded-${width}x${height}-${scale}`);
  });
}

test('on a phone on its side at 200% text a whole choice fits between the title and the buttons', async ({
  page,
  context,
}) => {
  await resize(page, { width: 667, height: 375 });
  const { dialog, release } = await openPicker(page, context);
  release();
  await expect(dialog.getByRole('radio').nth(FAILS)).toContainText("Picture didn't load");
  const radios = dialog.getByRole('radio');

  // At 100% the first choice's name can be read as the results arrive, before anything scrolls.
  await settle(page);
  const hidden = await radios.nth(0).evaluate((el) => {
    const text = document.createRange();
    text.selectNodeContents(el.querySelector('.cp-name')!);
    const footer = document.querySelector('.cp-footer')!.getBoundingClientRect();
    return text.getBoundingClientRect().bottom - footer.top;
  });
  expect(hidden, 'the name under the buttons as it opens').toBeLessThanOrEqual(0.5);
  await textScale(page, 2);

  // The keyboard: Tab from the search reaches the first choice and brings it wholly into view.
  await tabToChoices(page, dialog);
  await expect(radios.nth(0)).toBeFocused();
  await settle(page);
  const first = await whole(radios.nth(0));
  expect(first.height, 'the choice is no taller than the room').toBeLessThanOrEqual(first.room);
  expect(first.above, 'under the title bar').toBeLessThanOrEqual(0.5);
  expect(first.below, 'under the buttons').toBeLessThanOrEqual(0.5);
  await capture(page, 'landscape-first');

  // Arrows on to the failed choice and down the list: each one focused is wholly in view.
  for (let i = 1; i < 4; i++) {
    await page.keyboard.press('ArrowRight');
    await expect(radios.nth(i)).toBeFocused();
    await expect(radios.nth(i)).toBeChecked();
    await settle(page);
    const at = await whole(radios.nth(i));
    if (at.height <= at.room) {
      expect(at.above, `choice ${i} under the title bar`).toBeLessThanOrEqual(0.5);
      expect(at.below, `choice ${i} under the buttons`).toBeLessThanOrEqual(0.5);
    }
  }

  // The buttons stay on screen however far the list is scrolled, and Tab reaches them.
  for (const name of ['Cancel', 'Set cover']) {
    const button = dialog.getByRole('button', { name, exact: true });
    expect(await pressable(button), `${name} takes a press`).toBe(true);
    await page.keyboard.press('Tab');
    await expect(button).toBeFocused();
  }
});
