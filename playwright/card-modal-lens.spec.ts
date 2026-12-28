import type { BrowserContext, Page } from '@playwright/test';
import { openSignetModal, PRINTINGS } from './support/arcane-signet';
import {
  capture,
  expect,
  resize,
  routeFixtures,
  settle,
  settleLayout,
  test,
  textScale,
} from './support/kit';

// The card window's magnifier (MtgEngine#740). The lens hung inside the art column, which
// scrolls when its controls do not fit, so near the art's edge the column cut the lens and grew
// a sideways scrollbar. It is drawn over the window now: whole, wherever the pointer is on the
// art, and no box in the window changes its scroll size for it.
//
// The card is Arcane Signet held in all three finishes: the tallest controls the column has.

/** Every box that could cut the lens or scroll for it, outermost last. */
const BOXES = ['.modal-art-col', '.modal-body', '.card-modal', 'html'];

async function openSignet(page: Page, context: BrowserContext) {
  await routeFixtures(page);
  await openSignetModal(page, context);
  // Wait for the scan itself before sampling its pixels.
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
        if (!el.contains(hit))
          cut.push(`${deg}deg: ${hit ? hit.className || hit.tagName : 'off screen'}`);
      }
      el.style.pointerEvents = '';

      const s = getComputedStyle(el);
      const scan = el.querySelector('img')!.getBoundingClientRect();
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
        zoom: scan.width / img.width,
        zoomY: scan.height / img.height,
        // How far the art drawn at the lens's centre is from the art under the pointer, in
        // zoomed px.
        offArt: Math.hypot(
          cx - scan.left - (at.x - img.left) * 3,
          cy - scan.top - (at.y - img.top) * 3,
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
  expect.soft(d.zoom, `${where}: zoom`).toBeCloseTo(3, 3);
  expect.soft(d.zoomY, `${where}: vertical zoom`).toBeCloseTo(3, 3);
  expect.soft(d.under, `${where}: the pointer still lands on the art`).toContain('modal-card-img');
  return d;
}

test.describe('card window magnifier (mouse)', () => {
  test.skip(({ hasTouch }) => hasTouch);

  test('the lens clips the scan corners, keeps its centre and stays off missing art', async ({
    page,
    context,
  }, info) => {
    test.skip(info.project.name !== 'desktop-1280');
    await openSignet(page, context);
    const before = await scrollSizes(page);
    for (const [where, x, y] of (await places(page)).slice(0, 5)) {
      await page.mouse.move(x, y);
      const d = await expectWholeLens(page, where, x, y);
      expect(d.offPointer).toBeLessThan(1);
      await expect(lens(page)).toHaveCSS('border-radius', '50%');
      expect(await scrollSizes(page)).toEqual(before);
      if (where === 'centre') continue;
      // The pointer is 8–9 px inside each edge. At 3x, 20 px towards the corner
      // is inside the square scan but outside the printed arc. 40 px is bare ground.
      const png = (await lens(page).screenshot({ scale: 'css' })).toString('base64');
      const [inside, corner, ground] = await page.evaluate(
        async ({ png, where }) => {
          const image = new Image();
          image.src = 'data:image/png;base64,' + png;
          await image.decode();
          const ctx = new OffscreenCanvas(image.width, image.height).getContext('2d')!;
          ctx.drawImage(image, 0, 0);
          const dx = where.includes('left') ? -1 : 1;
          const dy = where.includes('top') ? -1 : 1;
          return [0, 20, 40].map((r) =>
            Array.from(ctx.getImageData(110 + dx * r, 110 + dy * r, 1, 1).data),
          );
        },
        { png, where },
      );
      expect.soft(inside, where).not.toEqual(ground);
      expect.soft(corner, where).toEqual(ground);
    }
    // A replacement scan that fails leaves only the placeholder under the mouse.
    await page.route(PRINTINGS[1].imageUriLarge, (route) => route.abort());
    await page.locator('.chip-select').nth(1).press('Enter');
    await page.locator('.modal-art-placeholder').hover();
    await expect(lens(page)).toHaveCount(0);
  });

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
