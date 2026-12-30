import type { Page } from '@playwright/test';
import { OLD_FRAME, openSignetModal } from './support/arcane-signet';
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
import { expectAtLeastPx } from './support/min-size';
import { openFirstCard } from './support/open-card-modal';

// The card modal's window geometry: it re-fits when the browser window changes size
// (MtgEngine#423), its title-bar buttons meet the control height (#424), and a desktop
// window gives the selected tab the height rather than a fixed Printings footer (#462).

test.beforeEach(({ page }) => routeFixtures(page));

type Box = { left: number; right: number; top: number; bottom: number; width: number };

/**
 * Resizes the viewport and waits for the page's own `resize` event and the frame after it.
 * Chromium dispatches the event a frame after `setViewportSize` returns; measured before
 * it, a window that re-fits reads as one a step behind. The size must differ from the
 * current one, or no event comes.
 */
async function resizeTo(page: Page, width: number, height: number) {
  const handled = page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        addEventListener('resize', () => requestAnimationFrame(() => resolve()), { once: true }),
      ),
  );
  await resize(page, { width, height });
  await handled;
}

/**
 * The window and its two title-bar buttons, measured once its motion has settled (the
 * entrance plays again when a drag ends) and the next frame has laid out.
 */
async function titleBar(page: Page) {
  await settle(page.locator('.card-modal'));
  return page.evaluate(
    () =>
      new Promise<{ modal: Box; move: Box; close: Box; vw: number }>((resolve) =>
        requestAnimationFrame(() => {
          const box = (selector: string) => {
            const r = document.querySelector(selector)!.getBoundingClientRect();
            return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width };
          };
          resolve({
            modal: box('.card-modal'),
            move: box('.modal-title-btn'),
            close: box('.modal-close-btn'),
            vw: document.documentElement.clientWidth,
          });
        }),
      ),
  );
}

function expectInside(b: Box, vw: number, what: string) {
  expect(b.left, `${what} left edge`).toBeGreaterThanOrEqual(0);
  expect(b.right, `${what} right edge`).toBeLessThanOrEqual(vw);
}

function expectCentred(b: Box, vw: number) {
  expect(Math.abs(b.left - (vw - b.right)), 'space left vs right of the window').toBeLessThan(2);
}

test('the sheet reserves the art and keeps the counter still while the scan loads', async ({
  page,
  context,
}, info) => {
  test.skip(!['se-375', 'desktop-1280', 'forced-colors'].includes(info.project.name));
  let release!: () => void;
  const held = new Promise<void>((done) => (release = done));
  const requested = page.waitForRequest(OLD_FRAME.imageUriLarge);
  await resize(page, { width: 375, height: 667 });
  await openSignetModal(page, context, held);
  const art = page.locator('.modal-card-img');
  await requested;
  const measure = async (state: string) => {
    const boxes = [];
    for (const width of [375, 320, 414, 880]) {
      await resize(page, { width, height: 667 });
      await settleLayout(page);
      if (width <= 375) await capture(page, `sheet-${width}-${state}`);
      boxes.push({
        width,
        // The slot holds the shape: the image in it is hidden until it arrives.
        art: await page.locator('.modal-scan').boundingBox(),
        counter: await page.locator('.modal-counter').boundingBox(),
      });
    }
    return boxes;
  };
  const loading = await measure('loading');
  expect(await art.evaluate((img: HTMLImageElement) => img.complete)).toBe(false);
  release();
  await art.evaluate((img: HTMLImageElement) => img.decode());
  const loaded = await measure('loaded');
  for (const box of loaded) {
    expect(box.art!.width).toBeCloseTo(box.width * 0.56, 1);
    expect(box.art!.height).toBeCloseTo((box.width * 0.56 * 680) / 488, 1);
    expect(box.counter!.height).toBeGreaterThan(0);
  }
  expect(loading).toEqual(loaded);
});

async function dragCorner(page: Page, delta: number) {
  const handle = (await page.locator('.modal-resize-handle').boundingBox())!;
  await page.mouse.move(handle.x + 10, handle.y + 10);
  await page.mouse.down();
  await page.mouse.move(handle.x + 10 + delta, handle.y + 10 + delta);
  await page.mouse.up();
  await settle(page);
}

test('short screens fit the opening, saved and corner-dragged window and both column ends', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'desktop-1280');
  await openSignetModal(page, context);
  const modal = page.locator('.card-modal');
  const sizes = [
    [932, 430],
    [915, 412],
    [667, 375],
    [1280, 480],
    [1280, 800],
  ];
  for (const phase of ['opening', 'saved', 'dragged'] as const) {
    if (phase === 'saved') await dragCorner(page, 40);
    for (const [width, height] of sizes) {
      await resizeTo(page, width, height);
      const sheet = width === 667;
      // A full-screen sheet has no corner to drag.
      if (sheet) await expect(page.locator('.modal-resize-handle')).toBeHidden();
      else if (phase === 'dragged') await dragCorner(page, -250);
      const tall = { opening: 680, saved: 720, dragged: 520 }[phase];
      const expected = sheet ? height : height === 800 ? tall : Math.floor(height * 0.94);
      const expectedWidth = sheet
        ? width
        : {
            opening: Math.min(900, Math.floor(width * 0.92)),
            saved: Math.min(940, Math.floor(width * 0.96)),
            dragged: 680,
          }[phase];
      const box = (await modal.boundingBox())!;
      const where = `${phase} at ${width}x${height}`;
      expect.soft(box.width, where).toBe(expectedWidth);
      expect.soft(box.height, where).toBe(expected);
      expect.soft(box.y, where).toBeGreaterThanOrEqual(0);
      expect.soft(box.y + box.height, where).toBeLessThanOrEqual(height);
      expect.soft(box.x, where).toBeGreaterThanOrEqual(0);
      expect.soft(box.x + box.width, where).toBeLessThanOrEqual(width);
      if (phase !== 'opening') continue;
      for (const scale of [1, 2] as const) {
        await textScale(page, scale);
        const controls = modal.locator(
          '.modal-body :is(button, a[href], input, select, textarea):visible',
        );
        expect(await controls.count()).toBeGreaterThan(6);
        for (const control of await controls.all()) {
          await control.evaluate((b) => b.scrollIntoView({ block: 'center', inline: 'nearest' }));
          await expect(control).toBeInViewport({ ratio: 1, timeout: 1500 });
        }
        await modal
          .locator('.modal-body, .modal-art-col, .modal-info-col')
          .evaluateAll((cols) => cols.forEach((c) => (c.scrollTop = c.scrollHeight)));
        await expect(modal.locator('.chip-select').last()).toBeInViewport({ ratio: 1 });
        if (!sheet) await expect(modal.locator('.fc-row').last()).toBeInViewport({ ratio: 1 });
        if (width === 932) await capture(page, `columns-end-932-${scale * 100}`);
      }
      await textScale(page, 1);
    }
  }
});

test.describe('card modal window geometry (mouse)', () => {
  // desktop-1280 only: the one mouse project at the width the window opens at.
  test.skip(({ isMobile, viewport }) => isMobile || viewport?.width !== 1280);

  test('opened at 1280 and narrowed to 900, the close button stays on screen', async ({
    page,
    context,
  }) => {
    await openFirstCard(page, context, 'collection');
    await resizeTo(page, 900, 800);
    const { modal, move, close, vw } = await titleBar(page);
    expect(close.right).toBeLessThanOrEqual(900);
    expectInside(move, vw, 'Move to…');
    expectInside(modal, vw, 'window');
    expectCentred(modal, vw);
  });

  for (const from of [880, 375]) {
    test(`opened at ${from} and widened to 1024, the window is centred`, async ({
      page,
      context,
    }) => {
      await resize(page, { width: from, height: 800 });
      await openFirstCard(page, context, 'collection');
      await resizeTo(page, 1024, 800);
      const { modal, close, vw } = await titleBar(page);
      expectInside(close, vw, 'close');
      expectCentred(modal, vw);
      // Opened at 1024 it is 900 wide; a narrow open must not leave it at its old size.
      expect(modal.width).toBeCloseTo(900, 0);
    });
  }

  test('a window the user dragged stays put, pulled back inside a narrower viewport', async ({
    page,
    context,
  }) => {
    await openFirstCard(page, context, 'collection');
    const name = (await page.locator('.modal-drag-name').boundingBox())!;
    await page.mouse.move(name.x + 10, name.y + name.height / 2);
    await page.mouse.down();
    // 60 px right of centre: still inside at 1200 (where centred would be 60 px further
    // left), past the right edge at 960.
    await page.mouse.move(name.x + 10 + 60, name.y + name.height / 2 + 40, { steps: 4 });
    await page.mouse.up();
    const dragged = (await titleBar(page)).modal;
    await resizeTo(page, 1200, 800);
    expect((await titleBar(page)).modal.left, 'not re-centred').toBeCloseTo(dragged.left, 0);
    await resizeTo(page, 960, 800);
    const { modal, close, vw } = await titleBar(page);
    expectInside(close, vw, 'close');
    expect(modal.right, 'pushed in against the right edge').toBeCloseTo(vw, 0);
    expect(modal.top, 'kept its height on the page').toBeCloseTo(dragged.top, 0);
  });

  test('a live resize from 1280 to 600 keeps every title-bar control on screen', async ({
    page,
    context,
  }) => {
    await openFirstCard(page, context, 'collection');
    for (let width = 1260; width >= 600; width -= 20) {
      await resizeTo(page, width, 800);
      const { modal, move, close, vw } = await titleBar(page);
      expectInside(move, vw, `Move to… at ${width}`);
      expectInside(close, vw, `close at ${width}`);
      // Above $bp-nav it is a window, centred at every step; below it, the sheet.
      if (width >= 900) expectCentred(modal, vw);
    }
  });
});

// #424: both title-bar buttons are controls, so they take the control height with a mouse
// (36 px; 44 px below $bp-phone) and the tap height on touch.
for (const [project, widths] of [
  ['desktop-1280', [320, 375, 414, 1280]],
  ['se-375', [320, 375, 414]],
] as const) {
  test(`title-bar buttons meet the control height (${project})`, async ({
    page,
    context,
  }, info) => {
    test.skip(info.project.name !== project);
    await openFirstCard(page, context, 'collection');
    for (const width of widths) {
      await resizeTo(page, width, width < 640 ? 667 : 800);
      const floor = project === 'se-375' || width < 640 ? 44 : 36;
      const move = (await page.locator('.modal-title-btn').boundingBox())!;
      const close = (await page.locator('.modal-close-btn').boundingBox())!;
      expectAtLeastPx(move.height, floor, `Move to… height at ${width}`);
      expectAtLeastPx(close.height, floor, `close height at ${width}`);
      expectAtLeastPx(close.width, floor, `close width at ${width}`);
      // The app's face and its icon set, not the browser's Arial button text.
      const face = await page
        .locator('.modal-close-btn')
        .evaluate((b) => [getComputedStyle(b).fontFamily, !!b.querySelector('i.bi.bi-x-lg')]);
      expect(face[0]).not.toMatch(/^Arial/);
      expect(face[1]).toBe(true);
    }
  });
}

// #462: above $bp-nav the printings sit at the foot of the information column, so a card
// with one printing does not spend a fixed footer on it.
test('desktop window gives Owned details at least 60% of its height', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'desktop-1280');
  await openFirstCard(page, context, 'collection');
  for (const scale of [1, 1.6] as const) {
    await textScale(page, scale);
    await page.getByRole('tab', { name: 'Owned details' }).click();
    const share = await page.evaluate(() => {
      const strip = document.querySelector('.modal-info-tabs')!;
      strip.scrollIntoView({ block: 'start' });
      const scroller = document.querySelector('.modal-info-col')!.getBoundingClientRect();
      const panel = document.querySelector('.modal-info-panel')!.getBoundingClientRect();
      const modal = document.querySelector('.card-modal')!.getBoundingClientRect();
      return (
        (Math.min(panel.bottom, scroller.bottom) - Math.max(panel.top, scroller.top)) / modal.height
      );
    });
    expect(share, `panel share at ${scale * 100}% text`).toBeGreaterThanOrEqual(0.6);
    const inInfo = await page
      .locator('.modal-printings-section')
      .evaluate((s) => !!s.closest('.modal-info-col'));
    expect(inInfo, 'printings scroll with the information column').toBe(true);
  }
});

// The title is the first focus stop of a keyboard open on the sheet. Its ring is drawn inside
// its own box, so with no room of its own the ring sat on the first letter.
test('the sheet title keeps its focus ring clear of the letters', async ({
  page,
  context,
}, info) => {
  test.skip(!['se-375', 'desktop-1280', 'forced-colors'].includes(info.project.name));
  await resize(page, { width: 375, height: 667 });
  await openSignetModal(page, context);
  const name = page.locator('.modal-drag-name');
  await expect(name).toBeFocused();
  const drawn = await name.evaluate((el) => {
    const text = document.createRange();
    text.selectNodeContents(el);
    const box = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    const ring = -parseFloat(style.outlineOffset);
    return {
      ring: style.outlineStyle,
      // Clear px between the ring's inner edge and the first letter.
      clear: text.getBoundingClientRect().left - (box.left + ring),
      // Where the name starts: the title bar's own 16 px padding, as before.
      start: text.getBoundingClientRect().left,
    };
  });
  await capture(page, 'title-ring-375');
  expect(drawn.ring).toBe('solid');
  expect(drawn.clear).toBeGreaterThanOrEqual(4);
  expect(drawn.start).toBeCloseTo(16, 0);
});

test('a card without a picture keeps its place beside the deck buttons', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'desktop-1280');
  await resize(page, { width: 932, height: 430 });
  await page.route('https://cards.scryfall.io/**', (r) => r.abort());
  await openFirstCard(page, context, 'deck');
  const placeholder = page.locator('.modal-scan.no-cover');
  await expect(placeholder).toBeVisible();
  await capture(page, 'deck-missing-mouse-932');
  const art = (await placeholder.boundingBox())!;
  const area = (await page.locator('.modal-art').boundingBox())!;
  expect.soft(art.y).toBeGreaterThanOrEqual(area.y);
  expect.soft(art.y + art.height).toBeLessThanOrEqual(area.y + area.height);
  for (const name of ['Add to Main', 'Remove a regular copy']) {
    const button = page.locator('.card-modal').getByRole('button', { name });
    expect
      .soft(
        await button.evaluate((el) => {
          el.scrollIntoView({ block: 'nearest' });
          const r = el.getBoundingClientRect();
          return el.contains(
            document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) as Node,
          );
        }),
        name,
      )
      .toBe(true);
  }
});
