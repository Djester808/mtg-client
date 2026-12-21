import type { BrowserContext, Page } from '@playwright/test';
import { PRINTINGS, servePrintings, signetRow } from './support/arcane-signet';
import {
  capture,
  expect,
  fonts,
  resize,
  routeFixtures,
  settle,
  settleLayout,
  test,
  textScale,
} from './support/kit';
import { openFirstCard } from './support/open-card-modal';

// The card window's magnifier (MtgEngine#740). The lens hung inside the art column, which
// scrolls when its controls do not fit, so near the art's edge the column cut the lens and grew
// a sideways scrollbar. It is drawn over the window now: whole, wherever the pointer is on the
// art, and no box in the window changes its scroll size for it.
//
// The card is Arcane Signet held in all three finishes: the tallest controls the column has.

/** Every box that could cut the lens or scroll for it, outermost last. */
const BOXES = ['.modal-art-col', '.modal-body', '.card-modal', 'html'];

async function openSignet(page: Page, context: BrowserContext) {
  // CI's face, the wider one: it gives the tallest controls.
  await fonts(page, 'dejavu');
  await routeFixtures(page);
  // A picture the size of Scryfall's: on the sheet the art's box follows the picture's own
  // width, and the suite's stand-in is a few pixels wide. The real art when CAPTURE_DIR is set.
  await page.route('https://cards.scryfall.io/**', (r) =>
    r.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="672" height="936"><rect width="672" height="936" fill="#555"/></svg>',
    }),
  );
  await servePrintings(page);
  await openFirstCard(
    page,
    context,
    'collection',
    () => PRINTINGS,
    (row) => ({
      ...row,
      ...signetRow({ quantity: 1, quantityFoil: 1, quantityEtched: 1 }),
    }),
  );
  await expect(page.locator('app-card-modal .fc-row')).toHaveCount(3);
  // Its box is measured below; on the sheet it has no height until the picture is in.
  await page.locator('.modal-card-img').evaluate((img: HTMLImageElement) => img.decode());
  await settle(page);
}

const lens = (page: Page) => page.locator('.img-magnifier-lens');

/** The part of the art on screen, in whole pixels. */
async function artBox(page: Page) {
  return page.locator('.modal-card-img').evaluate((img) => {
    const a = img.getBoundingClientRect();
    const col = img.closest('.modal-art-col')!.getBoundingClientRect();
    const body = img.closest('.modal-body')!.getBoundingClientRect();
    return {
      left: Math.ceil(a.left),
      right: Math.floor(a.right),
      top: Math.ceil(Math.max(a.top, col.top, body.top)),
      bottom: Math.floor(Math.min(a.bottom, col.bottom, body.bottom, innerHeight)),
    };
  });
}

/** The centre, the corners and the middle of each edge. 8 px in: the corners are rounded. */
async function places(page: Page): Promise<[string, number, number][]> {
  const { left, right, top, bottom } = await artBox(page);
  const [l, r, t, b] = [left + 8, right - 8, top + 8, bottom - 8];
  const [cx, cy] = [Math.round((l + r) / 2), Math.round((t + b) / 2)];
  return [
    ['centre', cx, cy],
    ['top left', l, t],
    ['top right', r, t],
    ['bottom left', l, b],
    ['bottom right', r, b],
    ['left edge', l, cy],
    ['right edge', r, cy],
    ['top edge', cx, t],
    ['bottom edge', cx, b],
  ];
}

/** What each box scrolls and shows; a scrollbar takes its width off the client size. */
const scrollSizes = (page: Page) =>
  page.evaluate(
    (boxes) =>
      boxes.map((s) => {
        const e = document.querySelector(s)!;
        return `${s} scroll ${e.scrollWidth}x${e.scrollHeight} client ${e.clientWidth}x${e.clientHeight}`;
      }),
    BOXES,
  );

/**
 * The lens as drawn. `cut` lists the points round its rim where something else is on top or
 * the lens is clipped away: a hit test follows every clip and layer. The lens lets the pointer
 * through, so it takes it for the length of this one synchronous call only.
 */
const drawnLens = (page: Page, x: number, y: number) =>
  lens(page).evaluate(
    (el: HTMLElement, at) => {
      const b = el.getBoundingClientRect();
      const [cx, cy] = [b.left + b.width / 2, b.top + b.height / 2];
      const under = document.elementFromPoint(at.x, at.y)?.className;
      el.style.pointerEvents = 'auto';
      const cut: string[] = [];
      for (let deg = 0; deg < 360; deg += 15) {
        const [dx, dy] = [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)];
        const hit = document.elementFromPoint(
          cx + dx * (b.width / 2 - 2),
          cy + dy * (b.height / 2 - 2),
        );
        if (hit !== el) cut.push(`${deg}deg: ${hit ? hit.className || hit.tagName : 'off screen'}`);
      }
      el.style.pointerEvents = '';

      const s = getComputedStyle(el);
      const [bgX, bgY] = s.backgroundPosition.split(' ').map(parseFloat);
      const [bgW, bgH] = s.backgroundSize.split(' ').map(parseFloat);
      const edge = s.backgroundOrigin === 'border-box' ? 0 : parseFloat(s.borderLeftWidth);
      const img = document.querySelector('.modal-card-img')!.getBoundingClientRect();
      return {
        cut,
        under,
        ground: s.backgroundColor,
        column: getComputedStyle(document.querySelector('.modal-art-col')!).backgroundColor,
        width: b.width,
        height: b.height,
        // How far the lens's centre is from the pointer, in px.
        offPointer: Math.hypot(cx - at.x, cy - at.y),
        zoom: bgW / img.width,
        // How far the art drawn at the lens's centre is from the art under the pointer, in
        // zoomed px.
        offArt: Math.hypot(
          b.width / 2 - edge - bgX - ((at.x - img.left) / img.width) * bgW,
          b.height / 2 - edge - bgY - ((at.y - img.top) / img.height) * bgH,
        ),
      };
    },
    { x, y },
  );

/** Soft, so one run names every way the lens is wrong, at every place. */
async function expectWholeLens(page: Page, where: string, x: number, y: number) {
  const d = await drawnLens(page, x, y);
  expect.soft(d.cut, `${where}: the lens is drawn whole`).toEqual([]);
  expect.soft([d.width, d.height], `${where}: the lens's size`).toEqual([220, 220]);
  expect.soft(d.ground, `${where}: past the card's edge, the column's ground`).toBe(d.column);
  expect.soft(d.offArt, `${where}: shows the art under the pointer`).toBeLessThan(0.5);
  expect.soft(d.zoom, `${where}: zoom`).toBeCloseTo(3, 1);
  expect.soft(d.under, `${where}: the pointer still lands on the art`).toContain('modal-card-img');
  return d;
}

test.describe('card window magnifier (mouse)', () => {
  test.skip(({ hasTouch }) => hasTouch);

  for (const scale of [1, 2] as const) {
    test(`the lens is whole over every part of the art and scrolls nothing, text ${scale * 100}%`, async ({
      page,
      context,
    }) => {
      await openSignet(page, context);
      await textScale(page, scale);
      const before = await scrollSizes(page);
      for (const [where, x, y] of await places(page)) {
        await page.mouse.move(x, y);
        await expect(lens(page)).toBeVisible();
        await capture(page, `lens-${scale * 100}-${where.replace(' ', '-')}`);
        expect.soft(await scrollSizes(page), `${where}: scroll sizes`).toEqual(before);
        const { offPointer } = await expectWholeLens(page, where, x, y);
        expect.soft(offPointer, `${where}: centred on the pointer`).toBeLessThan(1);
      }
    });
  }

  test('scrolling the column takes the lens away, and it tracks the art where it went', async ({
    page,
    context,
  }) => {
    // 200 % text in the smallest window: the three finishes do not fit under the art.
    await resize(page, { width: 900, height: 540 });
    await openSignet(page, context);
    await textScale(page, 2);
    const [, x, y] = (await places(page))[0];
    await page.mouse.move(x, y);
    await expect(lens(page)).toBeVisible();

    const col = page.locator('.modal-art-col');
    const room = await col.evaluate((c) => c.scrollHeight - c.clientHeight);
    expect(room, 'the column has more than it shows').toBeGreaterThan(20);
    await page.mouse.wheel(0, 400);
    await expect.poll(() => col.evaluate((c) => c.scrollTop)).toBe(room);
    await expect(lens(page)).toHaveCount(0);
    // The last of the controls is on screen now.
    await expect(page.locator('app-card-modal .fc-row').last()).toBeInViewport({ ratio: 1 });

    for (const [where, px, py] of await places(page)) {
      await page.mouse.move(px, py);
      await expectWholeLens(page, `scrolled, ${where}`, px, py);
    }
    await capture(page, 'lens-after-scroll');
  });

  // The window and the sheet with a mouse, both with the art's top under 110 px from the glass.
  for (const size of [
    { width: 1280, height: 600 },
    { width: 880, height: 600 },
  ]) {
    test(`at ${size.width} x ${size.height} the lens stays on the glass`, async ({
      page,
      context,
    }) => {
      // Sized first: a resize takes the lens away, and Chromium reports it a frame late.
      await resize(page, size);
      await openSignet(page, context);
      for (const [where, x, y] of await places(page)) {
        await page.mouse.move(x, y);
        await expectWholeLens(page, where, x, y);
      }
    });
  }

  test('over a dialog the lens is still above the card window', async ({ page, context }) => {
    await openSignet(page, context);
    // The class Suggestions' Show more puts on a card opened from its dialog.
    await page.locator('app-card-modal').evaluate((m) => m.classList.add('over-dialog'));
    const [where, x, y] = (await places(page))[4];
    await page.mouse.move(x, y);
    await expectWholeLens(page, where, x, y);
  });

  test('the lens goes when the pointer leaves the art, the printing changes, or the window closes', async ({
    page,
    context,
  }) => {
    await openSignet(page, context);
    const [, x, y] = (await places(page))[0];
    const { right } = await artBox(page);

    await page.mouse.move(x, y);
    await expect(lens(page)).toBeVisible();
    // 4 px past the art, still inside its column.
    await page.mouse.move(right + 4, y);
    await expect(lens(page)).toHaveCount(0);

    // By keyboard, so the pointer stays on the art. Focus scrolls the information column, which
    // does not carry the art, so the lens stays however late that scroll is reported.
    await page.mouse.move(x, y);
    await expect(lens(page)).toBeVisible();
    const info = page.locator('.modal-info-col');
    const scrolled = await info.evaluateHandle((col) => ({
      once: new Promise<void>((done) =>
        col.addEventListener('scroll', () => done(), { once: true }),
      ),
    }));
    await page
      .locator('app-card-printings')
      .getByRole('list', { name: 'Printings' })
      .getByRole('button', { name: /^M3C #283,/i })
      .focus();
    await scrolled.evaluate((s) => s.once);
    await settleLayout(page);
    await expect(lens(page)).toBeVisible();
    const art = await page.locator('.modal-card-img').getAttribute('src');
    await page.keyboard.press('Enter');
    await expect(page.locator('.modal-card-img')).not.toHaveAttribute('src', art!);
    await expect(lens(page)).toHaveCount(0);

    await page.mouse.move(x + 1, y);
    await expect(lens(page)).toBeVisible();
    // Gone as the window starts its exit, not with it. Counted in the page, the moment the
    // class lands: the exit lasts 240 ms, less than a slow machine may take to ask.
    // Watching before the key is pressed: the handle resolves once the observer is attached.
    const closing = await page.locator('.card-modal').evaluateHandle((modal) => ({
      lenses: new Promise<number>((resolve) =>
        new MutationObserver(() => {
          if (modal.classList.contains('is-closing'))
            resolve(document.querySelectorAll('.img-magnifier-lens').length);
        }).observe(modal, { attributes: true, attributeFilter: ['class'] }),
      ),
    }));
    await page.keyboard.press('Escape');
    expect(await closing.evaluate((c) => c.lenses)).toBe(0);
  });
});

test('a tap on the art shows no lens', async ({ page, context, hasTouch }) => {
  test.skip(!hasTouch);
  await openSignet(page, context);
  const [, x, y] = (await places(page))[0];
  // The page has heard the tap to its end (its compatibility mouse events come last).
  const heard = page.evaluate(
    () =>
      new Promise<string>((done) =>
        addEventListener('click', (e) => done((e.target as Element).className), {
          once: true,
          capture: true,
        }),
      ),
  );
  await page.touchscreen.tap(x, y);
  expect(await heard).toContain('modal-card-img');
  await expect(lens(page)).toHaveCount(0);
});
