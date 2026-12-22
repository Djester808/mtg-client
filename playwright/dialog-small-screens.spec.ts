import type { BrowserContext, Locator, Page } from '@playwright/test';
import {
  capture,
  ctlHeight,
  expect,
  fonts,
  noClippedControls,
  noCutText,
  noHorizontalScroll,
  openDialog,
  openScreen,
  resize,
  settle,
  settleLayout,
  sweep,
  test,
  textScale,
  WORST_CASE,
} from './support/kit';
import { answerWithLongList } from './support/long-list';

// Every centred dialog with a title bar, on the smallest screens and at 200% text (MtgEngine#709).
// New Collection's panel was narrower than its content at 320 px: Close sat off the screen, the
// title was cut to "COLLECTIO" and Cancel to "NCEL". And Close was 44 px with a mouse in every
// dialog that took the drawers' close button. Each claim is a measurement or a hit test in the
// face CI draws (DejaVu Sans), so it fails for the reason a reader sees. Touch is read from the
// project's `hasTouch`, never from its name.

type Open = (page: Page, context: BrowserContext) => Promise<Locator>;

interface Host {
  name: string;
  open: Open;
  /** The buttons the reader came for, last one last: what a small screen must never lose. */
  actions: string[];
}

/** The first binder tile's menu, then one of its dialogs. */
const fromBinderMenu =
  (item: string, dialog: string): Open =>
  async (page, context) => {
    await openScreen(page, context, 'binders', { worstCase: true });
    await page.locator('[aria-label^="Options for "]').first().click();
    await page.getByRole('menuitem', { name: item }).click();
    return page.getByRole('dialog', { name: dialog });
  };

const COVERS = Array.from({ length: 12 }, (_, i) => ({
  oracleId: `cover-${i}`,
  scryfallId: `cover-${i}`,
  name: i ? `Goblin ${i}` : 'Asmoranomardicadaistinaculdacar',
  imageUriNormal: `https://cards.scryfall.io/normal/front/${i}.jpg`,
  imageUriArtCrop: `https://cards.scryfall.io/art_crop/front/${i}.jpg`,
}));

const openCovers = fromBinderMenu('Set Cover Image', 'Set Cover Image');

/** The cover picker with a page of results, which is when its footer shows. */
const coversFound: Open = async (page, context) => {
  await page.route('**/api/cards/search*', (r) => r.fulfill({ json: COVERS }));
  const dialog = await openCovers(page, context);
  await dialog.getByRole('textbox').fill('goblin');
  // The page's clock is fixed: move it past the search's 350 ms debounce.
  await page.clock.setFixedTime((await page.evaluate(() => Date.now())) + 1000);
  await expect(dialog.getByRole('radio')).toHaveCount(COVERS.length);
  await dialog.getByRole('radio').first().click();
  return dialog;
};

const HOSTS: Host[] = [
  {
    name: 'New Collection',
    open: async (page, context) => {
      await openScreen(page, context, 'binders');
      return openDialog(page, 'New Collection');
    },
    actions: ['Cancel', 'Create'],
  },
  { name: 'Set Cover Image', open: openCovers, actions: [] },
  { name: 'Set Cover Image, results', open: coversFound, actions: ['Cancel', 'Set cover'] },
  {
    name: 'Merge Collection',
    open: fromBinderMenu('Merge Into…', 'Merge Collection'),
    actions: ['Cancel', 'Merge'],
  },
  {
    name: 'New Deck',
    open: async (page, context) => {
      await openScreen(page, context, 'decks');
      return openDialog(page, 'New Deck');
    },
    actions: ['Cancel', 'Create'],
  },
  {
    name: 'Import Deck',
    open: async (page, context) => {
      await openScreen(page, context, 'decks');
      return openDialog(page, 'Import Deck');
    },
    actions: ['Cancel', 'Import'],
  },
  {
    name: 'Import Deck, from a URL',
    open: async (page, context) => {
      await openScreen(page, context, 'decks');
      const dialog = await openDialog(page, 'Import Deck');
      await dialog.getByRole('tab', { name: 'From URL' }).click();
      return dialog;
    },
    actions: ['Cancel', 'Import'],
  },
  {
    name: 'Import Deck, failed',
    open: async (page, context) => {
      await page.route('**/api/decks/import*', (r) =>
        r.fulfill({
          status: 400,
          json: { title: 'Bad request', detail: 'No cards were found in that list.' },
        }),
      );
      await openScreen(page, context, 'decks');
      const dialog = await openDialog(page, 'Import Deck');
      await dialog.locator('textarea').fill('1 Sol Ring');
      await dialog.getByRole('button', { name: 'Import', exact: true }).click();
      await expect(dialog.getByRole('alert')).toBeVisible();
      return dialog;
    },
    actions: ['← Back', 'Close'],
  },
  {
    name: 'Set Format',
    open: async (page, context) => {
      await openScreen(page, context, 'decks');
      await page.locator('.menu-btn').first().click();
      await page.getByRole('menuitem', { name: 'Set Format' }).click();
      return page.getByRole('dialog', { name: 'Set Format' });
    },
    actions: ['Cancel', 'Save'],
  },
  {
    name: 'Export collection',
    open: async (page, context) => {
      await openScreen(page, context, 'binder');
      return openDialog(page, 'Export collection');
    },
    actions: [],
  },
  {
    name: 'Import cards',
    open: async (page, context) => {
      await openScreen(page, context, 'binder');
      return openDialog(page, 'Import cards');
    },
    actions: ['Cancel', 'Preview import'],
  },
  {
    name: 'Bulk edit',
    open: async (page, context) => {
      await openScreen(page, context, 'binder');
      await page.getByRole('button', { name: 'Select', exact: true }).click();
      await page.locator('.tile-select').first().click();
      await page.getByRole('button', { name: 'Edit…' }).click();
      return page.locator('.bulk-panel');
    },
    actions: ['Cancel', 'Add tag', 'Remove 1 card'],
  },
];

/** The phone floor, the SE, the SE on its side and a desktop; then the first three with the
 *  on-screen keyboard's height taken off, as a packaged app's web view shrinks. */
const SIZES = [
  { width: 320, height: 568 },
  { width: 375, height: 667 },
  { width: 667, height: 375 },
  { width: 1280, height: 800 },
  { width: 320, height: 308 },
  { width: 375, height: 407 },
  { width: 667, height: 213 },
];

/** Whether a press at the element's centre lands on it: on screen, uncut and not covered. */
const pressable = (el: Locator) =>
  el.evaluate((n) => {
    const r = n.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return !!hit && n.contains(hit);
  });

/** Words of the heading drawn on more than one line, broken inside the word. */
const brokenWords = (heading: Locator) =>
  heading.evaluate((h) => {
    const text = h.firstChild!;
    const broken: string[] = [];
    for (const m of (text.textContent ?? '').matchAll(/\S+/g)) {
      const range = document.createRange();
      range.setStart(text, m.index);
      range.setEnd(text, m.index + m[0].length);
      const lines = new Set(Array.from(range.getClientRects()).map((r) => Math.round(r.top)));
      if (lines.size > 1) broken.push(m[0]);
    }
    return broken;
  });

test.beforeEach(async ({ page }, info) => {
  test.skip(
    !['se-375', 'desktop-1280', 'forced-colors'].includes(info.project.name),
    'the sweep visits every size itself: a touch phone, a mouse and forced colours',
  );
  await fonts(page, 'dejavu');
});

for (const { screen, name, width, height, scale, action } of [
  {
    screen: 'binders',
    name: 'New Collection',
    width: 320,
    height: 568,
    scale: 2,
    action: 'Create',
  },
  { screen: 'decks', name: 'Import Deck', width: 375, height: 667, scale: 1, action: 'Import' },
] as const) {
  test(`${name}: ${action} is in reach without scrolling at ${width}x${height} and ${scale * 100}% text`, async ({
    page,
    context,
  }) => {
    await resize(page, { width, height });
    await openScreen(page, context, screen);
    await textScale(page, scale);
    const dialog = await openDialog(page, name);
    const body = dialog.locator('.modal-body');
    const { scrollHeight, clientHeight } = await body.evaluate((el) => ({
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
    }));
    expect(scrollHeight).toBeLessThanOrEqual(clientHeight);

    // Enable the action without scrolling it into view as a locator click would.
    if (name === 'New Collection') await dialog.getByLabel('Name').fill('Modern');
    else await dialog.getByLabel('Deck List').fill('1 Sol Ring');
    const button = body.getByRole('button', { name: action, exact: true });
    await expect(button).toBeEnabled();
    expect(await body.evaluate((el) => el.scrollTop)).toBe(0);
    expect(await pressable(button)).toBe(true);
  });
}

test('Import Deck: wheeling over the title or backdrop leaves the deck list still', async ({
  page,
  context,
}, info) => {
  test.skip(!!info.project.use.hasTouch, 'mouse wheel only');
  await answerWithLongList(page, '/api/decks', 'decks.json', 14);
  await openScreen(page, context, 'decks');
  const dialog = await openDialog(page, 'Import Deck');
  const list = page.locator('.list-content');
  expect(await list.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeGreaterThan(0);

  const wheel = async (where: string) => {
    await page.mouse.wheel(0, 200);
    await settleLayout(page);
    // Wheel scrolling is asynchronous. Watch several more frames for a late scroll.
    const top = await list.evaluate(async (el) => {
      for (let i = 0; i < 6 && el.scrollTop === 0; i++) {
        await new Promise(requestAnimationFrame);
      }
      return el.scrollTop;
    });
    expect(top, where).toBe(0);
  };
  await dialog.locator('.modal-header').hover();
  await wheel('title bar');
  await page.mouse.move(8, page.viewportSize()!.height - 8);
  await wheel('dimmed corner');
});

for (const host of HOSTS) {
  test(`${host.name}: the title, Close and the actions stay whole and in reach`, async ({
    page,
    context,
  }, info) => {
    const dialog = await host.open(page, context);
    await expect(dialog).toBeVisible();
    await settle(page);
    await dialog.evaluate((d) => d.setAttribute('data-under-test', ''));
    const close = dialog.getByRole('button', { name: /^Close/ }).first();
    const heading = dialog.getByRole('heading').first();

    await sweep(page, {
      widths: SIZES,
      scales: [1, 2],
      each: async ({ width, height, scale, where }) => {
        const shot = `${host.name.replace(/\W+/g, '-').toLowerCase()}-${width}x${height}-${scale}`;
        await capture(page, shot);
        await noHorizontalScroll(page, where, true);
        await noClippedControls(page, '[data-under-test]', { where });
        await noCutText(page, '[data-under-test]', { where });
        expect.soft(await brokenWords(heading), `title words cut in two ${where}`).toEqual([]);

        const box = (await close.boundingBox())!;
        const want = ctlHeight(info.project.use.hasTouch, width);
        expect.soft(box.width, `Close is ${want} px wide ${where}`).toBeCloseTo(want, 0);
        expect.soft(box.height, `Close is ${want} px tall ${where}`).toBeCloseTo(want, 0);
        expect.soft(await pressable(close), `Close takes a press ${where}`).toBe(true);

        // The first field, where the dialog has one: pinned actions must not squeeze it out.
        const field = dialog.locator('input[type="text"], input:not([type]), textarea').first();
        if (await field.count()) {
          await field.scrollIntoViewIfNeeded();
          expect.soft(await pressable(field), `the field takes a press ${where}`).toBe(true);
        }

        for (const name of host.actions) {
          const action = dialog.getByRole('button', { name, exact: true }).last();
          await action.scrollIntoViewIfNeeded();
          expect.soft(await pressable(action), `${name} takes a press ${where}`).toBe(true);
        }
        // Reaching the actions never costs the way out: the title bar does not scroll away.
        expect.soft(await pressable(close), `Close, scrolled to the end ${where}`).toBe(true);
        if (host.actions.length) await capture(page, `${shot}-foot`);
        await dialog.evaluate((d) => {
          for (const n of [d, ...Array.from(d.querySelectorAll('*'))]) n.scrollTop = 0;
        });
      },
    });
  });
}

// The empty text's padding also sat on the live region round it: an 80 px blank band over the
// results, a quarter of a small phone's panel (MtgEngine#679).
test('Set Cover Image: the results start right under the search', async ({ page, context }) => {
  const dialog = await coversFound(page, context);
  await sweep(page, {
    widths: [320, 375, 1280],
    each: async ({ where }) => {
      const search = (await dialog.locator('.cp-search-wrap').boundingBox())!;
      const results = (await dialog.getByRole('radiogroup').boundingBox())!;
      const gap = results.y - (search.y + search.height);
      expect(gap, `results below the search ${where}`).toBeGreaterThanOrEqual(0);
      expect(gap, `results close to the search ${where}`).toBeLessThanOrEqual(8);
    },
  });
});

test('New Collection keeps Create in reach with a long name and a long description', async ({
  page,
  context,
}) => {
  await openScreen(page, context, 'binders');
  const dialog = await openDialog(page, 'New Collection');
  await dialog.getByLabel('Name').fill(WORST_CASE.binderName);
  await dialog.getByLabel(/^Description/).fill(`${WORST_CASE.binderName}\n`.repeat(8));
  await sweep(page, {
    widths: [
      { width: 320, height: 308 },
      { width: 667, height: 213 },
    ],
    scales: [2],
    each: async ({ width, height, where }) => {
      const create = dialog.getByRole('button', { name: 'Create' });
      await create.scrollIntoViewIfNeeded();
      expect(await pressable(create), `Create takes a press ${where}`).toBe(true);
      await noHorizontalScroll(page, where);
      await capture(page, `new-collection-long-${width}x${height}-2`);
    },
  });
});
