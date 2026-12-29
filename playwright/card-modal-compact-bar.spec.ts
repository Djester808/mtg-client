import { capture } from './support/kit';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { openFirstCard } from './support/open-card-modal';
import { setLook } from './support/look';
import { settle as settleAnimations } from './support/settle';

// The card modal's compact title bar (MtgEngine#490). On the full-screen sheet at large text the
// three-row title bar scrolls away with the art, and once the art has left the sheet a one-row
// bar with the card's name and the Added chip slides in at the top. At 100 % text and in the
// desktop window nothing changes. Both font tokens are DejaVu Sans, CI's face.

type Box = { top: number; bottom: number; left: number; right: number; height: number };

/** The fixture's first card and when its copy was added (2026-06-01T12:00Z, in Chicago). */
const NAME = 'Acorn Stash';
const ADDED = 'Jun 1, 2026';

/** Puts DejaVu and a text size on the root, and the large-text flag the settings set at 125 %. */
async function look(page: Page, scale: number) {
  await setLook(page, { font: "'DejaVu Sans'", scale });
  await page.evaluate(
    (s) => document.documentElement.toggleAttribute('data-large-text', s >= 1.25),
    scale,
  );
}

async function open(page: Page, context: Parameters<typeof openFirstCard>[1], scale: number) {
  await openFirstCard(page, context, 'collection');
  await look(page, scale);
}

const sheet = (page: Page) => page.locator('.card-modal');
const bar = (page: Page) => page.locator('.modal-compact-bar');

function box(locator: Locator): Promise<Box> {
  return locator.evaluate((e) => {
    const r = e.getBoundingClientRect();
    return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, height: r.height };
  });
}

/** A pseudo-element's box, which the page itself cannot ask for. */
async function pseudoBox(page: Page, selector: string, type: 'after' | 'before') {
  const cdp = await page.context().newCDPSession(page);
  const { root } = await cdp.send('DOM.getDocument', { depth: 0 });
  const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector });
  const { node } = await cdp.send('DOM.describeNode', { nodeId });
  const pseudo = node.pseudoElements!.find((p) => p.pseudoType === type)!;
  const { model } = await cdp.send('DOM.getBoxModel', { backendNodeId: pseudo.backendNodeId });
  return { left: model.border[0], right: model.border[2] };
}

/** Three frames: room for the intersection observer to report and the view to update. */
const settle = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        let n = 3;
        const step = () => (--n ? requestAnimationFrame(step) : resolve());
        requestAnimationFrame(step);
      }),
  );

/** Waits for the bar to show and its slide to end, so it is measured where it comes to rest. */
async function barIn(page: Page) {
  await expect(bar(page)).toBeVisible();
  await settleAnimations(bar(page));
  await settle(page);
}

/** Scrolls to the end whichever of the sheet and its body is the one that scrolls. */
async function scrollToEnd(page: Page) {
  await sheet(page).evaluate((modal) => {
    for (const el of [modal, modal.querySelector('.modal-body')!]) el.scrollTop = el.scrollHeight;
  });
  await settle(page);
}

/** Scrolls the sheet so that `shown` px of the art column's bottom stay in view (negative: past it). */
async function scrollArtTo(page: Page, shown: number) {
  await sheet(page).evaluate((modal, keep) => {
    const art = modal.querySelector('.modal-art-col')!.getBoundingClientRect();
    const top = modal.getBoundingClientRect().top;
    modal.scrollTop += art.bottom - top - keep;
  }, shown);
  await settle(page);
}

test.describe('card modal compact title bar on the sheet', () => {
  test.skip(({ viewport }) => (viewport?.width ?? 0) >= 900, 'the desktop window has its own test');

  test('at 200 % text it shows once the title name has left the sheet, and goes when it returns', async ({
    page,
    context,
  }) => {
    await open(page, context, 2);
    await expect(page.locator('.modal-compact-name')).toHaveAttribute('aria-hidden', 'true');
    await expect(bar(page), 'at the top').toBeHidden();

    // The name's lines scrolled by a quarter: more than half is still there to read.
    await sheet(page).evaluate((m) => {
      const name = m.querySelector('.modal-drag-name')!.getBoundingClientRect();
      m.scrollTop = name.top - m.getBoundingClientRect().top + name.height / 4;
    });
    await settle(page);
    await expect(sheet(page)).not.toHaveClass(/is-title-out/);
    await expect(bar(page), 'with most of the name in view').toBeHidden();

    await sheet(page).evaluate((m) => {
      const name = m.querySelector('.modal-drag-name')!.getBoundingClientRect();
      m.scrollTop += name.bottom - m.getBoundingClientRect().top;
    });
    await settle(page);
    await expect(bar(page), 'with the name gone and the scan still there').toBeVisible();
    await expect(page.locator('.modal-compact-name')).toHaveText(NAME);
    await expect(page.locator('.modal-added-chip--compact')).toHaveText(ADDED);
    await barIn(page);
    const [shown, modal] = [await box(bar(page)), await box(sheet(page))];
    expect(Math.abs(shown.top - modal.top), 'pinned at the top of the sheet').toBeLessThan(1);
    expect(shown.left).toBeGreaterThanOrEqual(0);
    expect(shown.right).toBeLessThanOrEqual(page.viewportSize()!.width);

    await sheet(page).evaluate((m) => (m.scrollTop = 0));
    await expect(bar(page), 'back at the top').toBeHidden();
  });

  test('at 100 % text the title bar stays pinned and the compact bar never shows', async ({
    page,
    context,
  }) => {
    await open(page, context, 1);
    await scrollToEnd(page);
    await expect(bar(page)).toBeHidden();
    const [title, modal] = [await box(page.locator('.modal-drag')), await box(sheet(page))];
    expect(Math.abs(title.top - modal.top), 'title bar still at the top').toBeLessThan(1);
  });

  test('at 200 % text a tab brought into view sits below the bar, not under it', async ({
    page,
    context,
  }) => {
    // A short title leaves part of the full-width scan beside the tabs in
    // landscape. Exercise the compact bar with enough content to clear it.
    await openFirstCard(page, context, 'collection', undefined, (row) => ({
      ...row,
      cardDetails: {
        ...row.cardDetails,
        name: 'The Ultimate Nightmare of Wizards of the Coast Customer Service',
      },
    }));
    await look(page, 2);
    await page.locator('.modal-info-tabs').evaluate((e) => e.scrollIntoView({ block: 'start' }));
    await barIn(page);
    const shown = await box(bar(page));
    const strip = await box(page.locator('.modal-info-tabs'));
    expect(strip.top, 'tab strip top vs bar bottom').toBeGreaterThanOrEqual(shown.bottom - 0.5);

    // From the keyboard: the last tab, then back to the first.
    await page.locator('.modal-info-tab').first().focus();
    await page.keyboard.press('End');
    await page.keyboard.press('Home');
    const first = await box(page.locator('.modal-info-tab').first());
    expect(first.top, 'focused tab top vs bar bottom').toBeGreaterThanOrEqual(shown.bottom - 0.5);
  });

  test('its Close is out of the Tab order while hidden, and hands focus back as it goes', async ({
    page,
    context,
  }) => {
    await open(page, context, 2);
    const title = page.locator('.modal-drag-name');
    const sideways = await sheet(page).evaluate((el) => el.classList.contains('is-sideways'));
    expect(await title.evaluate((el) => el.tabIndex)).toBe(sideways ? -1 : 0);
    const close = page.locator('.modal-compact-close');
    const own = page.locator('.modal-close-btn');
    // What a screen reader and the Tab key find.
    const closes = sheet(page).getByRole('button', { name: 'Close', exact: true });
    // Hidden, it takes no focus and so is no Tab stop.
    await close.evaluate((e: HTMLElement) => e.focus());
    await expect(close).not.toBeFocused();
    await expect(closes).toHaveCount(1);

    await own.focus();
    await scrollArtTo(page, -1);
    await barIn(page);
    await expect(close, 'focus follows the button into the bar').toBeFocused();
    await expect(closes).toHaveCount(1);
    await sheet(page).evaluate((m) => (m.scrollTop = 0));
    await expect(bar(page)).toBeHidden();
    await expect(own).toBeFocused();
    await expect(closes).toHaveCount(1);

    await scrollArtTo(page, -1);
    await barIn(page);
    await close.press('Enter');
    await expect(sheet(page)).toHaveCount(0);
  });

  test('a second quick Shift+Tab, while the bar slides away, stays in the window', async ({
    page,
    context,
  }) => {
    await openFirstCard(page, context, 'deck');
    await look(page, 2);
    await scrollArtTo(page, -1);
    await barIn(page);
    const add = page.getByRole('button', { name: 'Add Another' });
    await add.evaluate((e: HTMLElement) => e.focus({ preventScroll: true }));
    await expect(add).toBeFocused();
    await expect(sheet(page)).toHaveClass(/is-title-out/);
    const inside = () => sheet(page).evaluate((m) => m.contains(document.activeElement));

    await page.keyboard.press('Shift+Tab');
    // Inside the bar's 280 ms slide: it is still on the screen.
    await page.waitForTimeout(120);
    await page.keyboard.press('Shift+Tab');
    // Past the slide, when a button that was leaving has gone and taken its focus with it.
    await page.waitForTimeout(400);
    expect(await inside(), 'focus after the second Shift+Tab').toBe(true);
  });

  test('the bar slides in and out, and with reduced motion it comes and goes without the slide', async ({
    page,
    context,
  }) => {
    await open(page, context, 2);
    const reduce = await page.evaluate(
      () => matchMedia('(prefers-reduced-motion: reduce)').matches,
    );
    // Every transition the bar starts, by property, from here on.
    await bar(page).evaluate((el) => {
      (window as unknown as { slid: string[] }).slid = [];
      el.addEventListener('transitionrun', (e) =>
        (window as unknown as { slid: string[] }).slid.push((e as TransitionEvent).propertyName),
      );
    });
    const slides = () =>
      page.evaluate(
        () =>
          (window as unknown as { slid: string[] }).slid.filter((p) => p === 'transform').length,
      );

    await scrollArtTo(page, -1);
    await expect(bar(page)).toHaveCSS('transform', 'none');
    expect(await slides(), 'transform transitions on the way in').toBe(reduce ? 0 : 1);

    await sheet(page).evaluate((m) => (m.scrollTop = 0));
    await expect(bar(page)).toBeHidden();
    expect(await slides(), 'transform transitions in and out').toBe(reduce ? 0 : 2);
  });

  test('a scroll the user makes brings the bar in', async ({ page, context }) => {
    await open(page, context, 2);
    const modal = await box(sheet(page));
    await page.mouse.move(modal.left + 40, modal.top + 200);
    for (let i = 0; i < 12 && !(await bar(page).isVisible()); i++) {
      await page.mouse.wheel(0, 300);
      await settle(page);
    }
    await expect(bar(page)).toBeVisible();
  });

  test('a downward swipe that starts on the name scrolls the sheet back up', async ({
    page,
    context,
  }, info) => {
    test.skip(!info.project.use.hasTouch, 'a touch swipe');
    await open(page, context, 2);
    await scrollArtTo(page, -1);
    await barIn(page);
    const name = await box(page.locator('.modal-compact-name'));
    const before = await sheet(page).evaluate((m) => m.scrollTop);
    // A real touch gesture: Playwright's touchscreen only taps.
    const cdp = await page.context().newCDPSession(page);
    const at = (y: number) => [{ x: name.left + 10, y }];
    const y0 = (name.top + name.bottom) / 2;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(y0) });
    for (let i = 1; i <= 8; i++)
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: at(y0 + i * 20),
      });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect
      .poll(() => sheet(page).evaluate((m) => m.scrollTop), 'the sheet scrolled up')
      .toBeLessThan(before - 100);
  });

  test('in forced colours the bar is opaque Canvas with an edge toward the content', async ({
    page,
    context,
  }) => {
    test.skip(
      !(await page.evaluate(() => matchMedia('(forced-colors: active)').matches)),
      'forced colours only',
    );
    await open(page, context, 2);
    await scrollArtTo(page, -1);
    await expect(bar(page)).toBeVisible();
    const canvas = await page.evaluate(() => {
      const probe = document.body.appendChild(document.createElement('div'));
      probe.style.background = 'Canvas';
      const value = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return value;
    });
    await expect(bar(page)).toHaveCSS('background-color', canvas);
    await expect(bar(page)).toHaveCSS('border-bottom-style', 'solid');
    await expect(bar(page)).toHaveCSS('border-bottom-width', '1px');
  });
});

test.describe('card modal at 320 × 568 with large text (MtgEngine#490)', () => {
  // One phone run is enough: the size is set here, and touch decides the title bar's targets.
  test.skip(
    ({ viewport, hasTouch }) => !hasTouch || viewport?.width !== 375 || viewport?.height !== 667,
  );

  /** Owned details selected and the tab strip scrolled to the top, as the issue measured it. */
  async function ownedStripAtTop(page: Page) {
    await page.locator('.modal-info-tab').last().click();
    await page.locator('.modal-info-tabs').evaluate((e) => e.scrollIntoView({ block: 'start' }));
    await barIn(page);
    const panel = await box(page.locator('.modal-info-panel'));
    const modal = await box(sheet(page));
    return {
      panel,
      modal,
      share: (Math.min(panel.bottom, modal.bottom) - Math.max(panel.top, modal.top)) / modal.height,
      overflow: await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
    };
  }

  test('at 100 % the title bar stays pinned and the compact bar never shows', async ({
    page,
    context,
  }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await open(page, context, 1);
    await scrollToEnd(page);
    await expect(bar(page)).toBeHidden();
    await expect(page.locator('.modal-drag')).toBeInViewport();
  });

  test('at 160 % the selected panel gets at least 60 % of the sheet', async ({ page, context }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await open(page, context, 1.6);
    const { share, overflow } = await ownedStripAtTop(page);
    expect(share, 'panel share of the sheet').toBeGreaterThanOrEqual(0.6);
    expect(overflow, 'sideways page scroll').toBe(0);
  });

  test('at 200 % only the compact bar and the tab strip sit above the panel', async ({
    page,
    context,
  }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await open(page, context, 2);
    const { panel, modal, overflow } = await ownedStripAtTop(page);
    const shown = await box(bar(page));
    const strip = await box(page.locator('.modal-info-tabs'));
    expect(shown.height, 'the bar is one row').toBeLessThanOrEqual(16 + 22 * 2 + 0.5);
    expect(strip.top - shown.bottom, 'gap between bar and strip').toBeLessThan(1);
    expect(panel.top - modal.top, 'chrome above the panel').toBeLessThanOrEqual(
      shown.height + strip.height + 12,
    );
    expect(overflow, 'sideways page scroll').toBe(0);
  });

  for (const width of [320, 375]) {
    test(`long compact name keeps words intact and signals more at ${width}`, async ({
      page,
      context,
    }) => {
      await page.setViewportSize({ width, height: 667 });
      const title = 'Okaun, Eye of Chaos, Keeper of the Long Vaults';
      await openFirstCard(page, context, 'collection', undefined, (row) => ({
        ...row,
        cardDetails: { ...row.cardDetails, name: title },
      }));
      await look(page, 2);
      await scrollArtTo(page, -1);
      await barIn(page);
      const name = page.locator('.modal-compact-name');
      await capture(page, `long-compact-${width}`);
      const split = await name.locator('span').evaluate((el) => {
        const range = document.createRange();
        return [...el.textContent!.matchAll(/\S+/g)]
          .filter(([word], i, words) => {
            const start = words[i].index!;
            range.setStart(el.firstChild!, start);
            range.setEnd(el.firstChild!, start + word.length);
            return range.getClientRects().length > 1;
          })
          .map(([word]) => word);
      });
      expect.soft(split, 'split words').toEqual([]);
      const cue = () => bar(page).evaluate((el) => getComputedStyle(el, '::after').content);
      expect(await cue(), 'visible continuation cue').toBe('"›"');
      await expect(bar(page).locator('.modal-added-chip--compact')).toHaveCSS('order', '1');
      await name.evaluate((el) => (el.scrollLeft = el.scrollWidth));
      await expect(name).not.toHaveClass(/can-scroll-right/);
      expect(await cue()).toBe('none');
      await expect(name).toHaveText(title);
    });
  }

  test('at 200 % a name too long for the bar pans, and fades only on the side with more name', async ({
    page,
    context,
  }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await openFirstCard(page, context, 'collection', undefined, (row) => ({
      ...row,
      cardDetails: { ...row.cardDetails, name: 'Asmoranomardicadaistinaculdacar' },
    }));
    await look(page, 2);
    await scrollArtTo(page, -1);
    await barIn(page);
    const name = page.locator('.modal-compact-name');
    const fade = () => name.evaluate((e) => getComputedStyle(e).maskImage);
    expect(
      await name.evaluate((e) => e.scrollWidth - e.clientWidth),
      'the name is wider than its room',
    ).toBeGreaterThan(0);
    await expect(name, 'at the start').toHaveClass(/can-scroll-right/);
    expect(await fade(), 'faded at the right').toMatch(
      /^linear-gradient\(to right, rgb\(0, 0, 0\)/,
    );
    // The "more" mark stands between the name and Close, never past it in the corner.
    const mark = await pseudoBox(page, '.modal-compact-bar', 'after');
    const close = await box(page.locator('.modal-compact-close'));
    expect(mark.right, 'mark ends before Close').toBeLessThanOrEqual(close.left + 0.5);

    await name.evaluate((e) => (e.scrollLeft = e.scrollWidth));
    await expect(name, 'at the end').toHaveClass(/can-scroll-left/);
    await expect(name).not.toHaveClass(/can-scroll-right/);
    expect(await fade(), 'faded at the left').toMatch(
      /^linear-gradient\(to right, rgba\(0, 0, 0, 0\)/,
    );
  });
});

test.describe('card modal compact title bar in the desktop window', () => {
  test.skip(({ viewport }) => (viewport?.width ?? 0) < 900);

  for (const scale of [1, 2])
    test(`at ${scale * 100} % text the window keeps its title bar and never shows the compact one`, async ({
      page,
      context,
    }) => {
      await open(page, context, scale);
      await page.locator('.modal-info-col').evaluate((c) => (c.scrollTop = c.scrollHeight));
      await page.locator('.modal-art-col').evaluate((c) => (c.scrollTop = c.scrollHeight));
      await settle(page);
      await expect(bar(page)).toBeHidden();
      await expect(page.locator('.modal-drag')).toBeInViewport();
    });
});

for (const added of [true, false]) {
  test('bar spacing ' + (added ? 'with' : 'without') + ' chip', async ({ page, context }) => {
    await openFirstCard(page, context, 'collection', undefined, (row) => ({
      ...row,
      addedAt: added ? row['addedAt'] : null,
      cardDetails: { ...row.cardDetails, legalities: { commander: 'legal', modern: 'not_legal' } },
    }));
    const drag = page.locator('.modal-drag');
    const chip = drag.locator('.modal-added-chip');
    await expect(chip).toHaveCount(added ? 1 : 0);
    for (const width of [667, 800])
      for (const scale of [1.6, 2]) {
        await page.setViewportSize({ width, height: width === 667 ? 375 : 600 });
        await look(page, scale);
        await settleAnimations(page);
        const label = [width, scale, added ? 'added' : 'bare'].join('-');
        await capture(page, label);
        const outer = await box(drag);
        // At 200% the name can be taller than the mouse controls.
        const actions = await box(drag.locator('.modal-title-actions'));
        const name = await box(drag.locator('.modal-drag-name'));
        const row = {
          top: Math.min(actions.top, name.top),
          bottom: Math.max(actions.bottom, name.bottom),
        };
        const last = added ? await box(chip) : row;
        expect
          .soft(row.top - outer.top, label)
          .toBeCloseTo(
            outer.bottom -
              last.bottom -
              parseFloat(await drag.evaluate((el) => getComputedStyle(el).borderBottomWidth)),
            0,
          );
        if (added) expect.soft(last.top - row.bottom, label).toBe(8);
      }
    if (added) {
      await look(page, 1);
      await page.setViewportSize({ width: 1280, height: 800 });
      await expect(page.locator('.legal-chip.is-legal')).toHaveCount(1);
      const illegal = page.locator('.legal-chip.is-not-legal').first();
      await illegal.scrollIntoViewIfNeeded();
      expect((await box(illegal)).top).toBe((await box(page.locator('.legal-chip.is-legal'))).top);
      await capture(page, 'legal-pair');
      await page.emulateMedia({ forcedColors: 'active' });
      await capture(page, 'forced-card');
    }
  });
}

test('deck action labels grow with double text outside landscape', async ({
  page,
  context,
  viewport,
}) => {
  test.skip(![375, 1280].includes(viewport!.width));
  await openFirstCard(page, context, 'deck');
  await look(page, 2);
  await settleAnimations(page);
  const label = page.locator('.card-modal .modal-btn-label').first();
  await expect(label).toHaveText('Add Another');
  expect(await label.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
});
