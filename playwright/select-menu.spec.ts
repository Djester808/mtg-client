import deck from './fixtures/deck-detail.json';
import { type Locator } from '@playwright/test';
import {
  test,
  expect,
  openScreen,
  routeFixtures,
  openRoute,
  openDialog,
  capture,
  settle,
  sweep,
  noHorizontalScroll,
  ctlHeight,
} from './support/kit';

// Exercise the standalone control in a real, scrolling dialog. Seed options no fixture has.
async function seed(button: Locator, inputs: Record<string, unknown>) {
  await button.evaluate((el, data) => {
    const ng = (
      window as unknown as {
        ng: { getComponent(e: Element): object; applyChanges(c: object): void };
      }
    ).ng;
    const c = ng.getComponent(el.closest('app-select-menu')!);
    Object.assign(c, data);
    ng.applyChanges(c);
  }, inputs);
}
test('dropdown choices, search and form states in View', async ({ page, context }, info) => {
  test.setTimeout(150000);
  await openScreen(page, context, 'binder');
  const view = await openDialog(page, 'View');
  const btn = view.locator('.asm-btn').first();
  const menu = page.locator('.asm-menu:not([data-leaving])');
  const rows = menu.getByRole('option');
  const input = menu.locator('input');
  const short = [
    { label: 'Near Mint', value: 'a' },
    { label: 'Damaged', value: 'b' },
  ];
  const long = Array.from({ length: 60 }, (_, i) => ({
    value: String(i),
    label: 'The Lost Caverns of Ixalan – Collector Edition ' + i,
    detail: i * 127,
  }));
  const width = page.viewportSize()!.width;
  const widths =
    info.project.name === 'desktop-1280'
      ? [1280, 768, 1920]
      : info.project.name === 'se-375'
        ? [375, 320, { width: 667, height: 375 }]
        : [width];
  await sweep(page, {
    widths,
    height: page.viewportSize()!.height,
    scales: [1, 2],
    each: async ({ width, scale, where }) => {
      const shot = async (name: string) => {
        if (scale === 1 && [375, 1280].includes(width)) await capture(page, name);
      };
      if (!(await view.isVisible())) await openDialog(page, 'View');
      await seed(btn, {
        options: short,
        value: 'a',
        ariaLabel: 'Condition',
        disabled: false,
        error: '',
        loading: false,
      });
      await settle(page);
      await shot('closed');
      const bg = await btn.evaluate((el) => getComputedStyle(el).backgroundColor);
      await btn.click();
      await settle(page);
      await shot('open');
      await expect(rows).toHaveCount(2);
      if (width >= 640) {
        const rect = (await menu.locator('section').boundingBox())!,
          b = (await btn.boundingBox())!;
        expect(Math.max(rect.y - b.y - b.height, b.y - rect.y - rect.height)).toBeCloseTo(6, 0);
      }
      await expect(input).toHaveCount(0);
      await expect(rows.first().locator('.bi-check-lg')).toBeVisible();
      if (info.project.name !== 'forced-colors')
        await expect(btn).not.toHaveCSS('background-color', bg);
      else await expect(btn).toHaveCSS('border-top-style', 'solid');
      expect((await btn.boundingBox())!.width).toBeLessThanOrEqual(240);
      expect((await rows.first().boundingBox())!.height).toBeGreaterThanOrEqual(
        ctlHeight(!!info.project.use.hasTouch, width),
      );
      await page.keyboard.press('Escape');
      await expect(btn).toBeFocused();
      await seed(btn, { options: long, value: '59', ariaLabel: 'Set' });
      await btn.click();
      await settle(page);
      await shot('long');
      await expect(rows).toHaveCount(60);
      // A wrapped choice reads from one left edge, and two-line rows do not run together.
      const lines = await btn.locator('.asm-label').evaluate((el) => {
        const text = document.createRange();
        text.selectNodeContents(el);
        return Array.from(text.getClientRects(), (r) => Math.round(r.left));
      });
      expect(lines.length, where).toBeGreaterThan(1);
      expect([...new Set(lines)], where).toHaveLength(1);
      const room = await rows.first().evaluate((el) => {
        const name = el.querySelector('.name')!;
        return el.getBoundingClientRect().height - name.getBoundingClientRect().height;
      });
      expect(room, where).toBeGreaterThanOrEqual(12);
      if (width < 640) {
        await expect(menu.getByRole('button', { name: 'Close', exact: true })).toBeFocused();
        await expect(menu.getByRole('dialog')).toHaveAccessibleName('Set');
      } else if (info.project.use.hasTouch) await expect(input).not.toBeFocused();
      else await expect(input).toBeFocused();
      const box = (await menu.locator('section').boundingBox())!;
      expect(box.x, where).toBeGreaterThanOrEqual(width < 640 ? 0 : 7.5);
      expect(box.x + box.width, where).toBeLessThanOrEqual(width < 640 ? width : width - 7.5);
      expect(box.width).toBeGreaterThanOrEqual((await btn.boundingBox())!.width - 0.5);
      const list = menu.getByRole('listbox');
      expect(
        await list.evaluate(
          (el) => el.scrollHeight > el.clientHeight && el.scrollWidth === el.clientWidth,
        ),
      ).toBeTruthy();
      const ends = await rows
        .locator('.asm-detail')
        .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().right));
      expect(await list.evaluate((el) => el.clientHeight)).toBeLessThanOrEqual(
        8 * ctlHeight(!!info.project.use.hasTouch, width),
      );
      if (width >= 1280 && scale === 1) {
        const distance = await rows.last().evaluate((el) => {
          const name = document.createRange();
          name.selectNodeContents(el.querySelector('.name')!);
          return (
            el.querySelector('.asm-detail')!.getBoundingClientRect().left -
            name.getBoundingClientRect().right
          );
        });
        expect(distance).toBeGreaterThanOrEqual(0);
        expect(distance).toBeLessThanOrEqual(24);
      }
      expect(ends.length).toBe(60);
      expect(new Set(ends).size).toBe(1);
      await input.fill('edition 57');
      await expect(rows).toHaveCount(1);
      await shot('match');
      if (width < 640)
        expect((await menu.locator('section').boundingBox())!.height).toBeCloseTo(box.height, 0);
      await menu.getByRole('button', { name: 'Clear', exact: true }).click();
      await expect(input).toBeFocused();
      await expect(rows).toHaveCount(60);
      await input.fill('xyz');
      await expect(menu.getByText('No match', { exact: true })).toBeVisible();
      await shot('none');
      await input.fill('Edition 4');
      await input.press('ArrowDown');
      await expect(rows.first()).toHaveClass(/is-key-active/);
      await noHorizontalScroll(page, where);
      await input.press('Escape');
      await expect(btn).toBeFocused();
      await expect(view).toBeVisible();
      if (scale === 1 && [375, 1280].includes(width)) {
        await seed(btn, {
          options: short,
          value: 'a',
          ariaLabel: 'Condition',
          disabled: true,
          disabledReason: 'Select a card first.',
        });
        await settle(page);
        await shot('disabled');
        await expect(btn).toBeDisabled();
        await seed(btn, { disabled: false, error: 'Choose a valid condition.' });
        await settle(page);
        await shot('error');
        await expect(btn).toHaveAttribute('aria-invalid', 'true');
        await seed(btn, { error: '', loading: true });
        await btn.click();
        await settle(page);
        await shot('loading');
        await expect(menu.getByText('Loading…')).toBeVisible();
        if (width < 640) await page.goBack();
        else await page.keyboard.press('Escape');
        await expect(btn).toBeFocused();
        await expect(view).toBeVisible();
      }
    },
  });
});

test('Find keeps its opening room above the trigger or the phone keyboard', async ({
  page,
  context,
}) => {
  await openScreen(page, context, 'binder');
  const view = await openDialog(page, 'View');
  const btn = view.locator('.asm-btn').first();
  const menu = page.locator('.asm-menu:not([data-leaving]) section');
  const input = menu.locator('input');
  const rows = menu.getByRole('option');
  const phone = page.viewportSize()!.width < 640;
  const options = Array.from({ length: 15 }, (_, i) => ({
    label: i ? 'A long printing name for a set ' + i : 'SLD #589',
    value: String(i),
    title: i ? undefined : 'Secret Lair',
  }));
  await seed(btn, { options, loading: !phone, value: '0', ariaLabel: 'Printing' });
  if (!phone) {
    // Leave room for Loading below, but not for the full list.
    await btn.evaluate((el) => {
      const box = el.getBoundingClientRect();
      (el as HTMLElement).style.transform = 'translateY(' + (innerHeight - 80 - box.bottom) + 'px)';
    });
  }
  await btn.evaluate((el) => (el as HTMLElement).click());
  await settle(page);
  if (!phone) {
    await expect(menu.getByText('Loading…')).toBeVisible();
    await seed(btn, { loading: false });
    await settle(page);
    await expect(rows).toHaveCount(15);
    await capture(page, 'loaded-printings');
  }
  const opening = (await menu.boundingBox())!;
  const anchor = (await btn.boundingBox())!;
  if (!phone) expect(opening.y + opening.height).toBeCloseTo(anchor.y - 6, 0);
  else
    expect(opening.height).toBeGreaterThanOrEqual(
      Math.min(460, page.viewportSize()!.height * 0.88) - 1,
    );
  await input.fill('589');
  await expect(rows).toHaveCount(1);
  await settle(page);
  await capture(page, 'one-printing');
  const one = (await menu.boundingBox())!;
  expect.soft(one.width).toBeCloseTo(opening.width, 0);
  expect.soft(one.y + one.height).toBeCloseTo(opening.y + opening.height, 0);
  if (phone) {
    expect.soft(one.height).toBeCloseTo(opening.height, 0);
    await page.evaluate(() => {
      const viewport = window.visualViewport!;
      Object.defineProperty(viewport, 'height', { configurable: true, value: innerHeight - 260 });
      viewport.dispatchEvent(new Event('resize'));
    });
    await settle(page);
    await capture(page, 'keyboard-260');
    const edge = page.viewportSize()!.height - 260;
    const lifted = (await menu.boundingBox())!;
    expect.soft(lifted.y + lifted.height).toBeCloseTo(edge, 0);
    for (const el of [input, rows.first()]) {
      const box = (await el.boundingBox())!;
      expect.soft(box.y).toBeGreaterThanOrEqual(0);
      expect.soft(box.y + box.height).toBeLessThanOrEqual(edge);
    }
    await page.evaluate(() => {
      Reflect.deleteProperty(window.visualViewport!, 'height');
      window.visualViewport!.dispatchEvent(new Event('resize'));
    });
  }
  await menu.getByRole('button', { name: 'Clear', exact: true }).click();
  await expect(rows).toHaveCount(15);
  await settle(page);
  await capture(page, 'cleared-printings');
  expect.soft((await menu.boundingBox())!.height).toBeCloseTo(opening.height, 0);
  await input.fill('Secret Lair');
  await expect(rows).toHaveText(['SLD #589']);
  await input.press('Enter');
  await expect(menu).toHaveCount(0);
});

test('a keyboard that shrinks a wide touch window keeps the list on screen', async ({
  page,
  context,
}, info) => {
  const { width, height } = page.viewportSize()!;
  test.skip(!info.project.use.hasTouch || width < 640 || height < 800, 'Tall wide touch screens');
  await openScreen(page, context, 'binder');
  const view = await openDialog(page, 'View');
  const btn = view.locator('.asm-btn').first();
  const options = Array.from({ length: 15 }, (_, i) => ({ label: 'Set ' + i, value: String(i) }));
  await seed(btn, { options, value: '0', ariaLabel: 'Set' });
  await btn.tap();
  const menu = page.locator('.asm-menu:not([data-leaving]) section');
  await menu.locator('input').tap();
  // Short enough to cover the open list, tall enough to stay out of the short-landscape
  // layout, which moves the header's controls.
  await page.setViewportSize({ width, height: 600 });
  await settle(page);
  await capture(page, 'keyboard-resize');
  await expect(menu.locator('input')).toBeFocused();
  const box = (await menu.boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(600);
  // The View panel moves itself for the new height; the list has to follow its button.
  const anchor = (await btn.boundingBox())!;
  const gap = Math.max(anchor.y - box.y - box.height, box.y - anchor.y - anchor.height);
  expect(gap).toBeCloseTo(6, 0);
});

async function pressBackdrop(overlay: Locator) {
  const page = overlay.page();
  await settle(page);
  const point = await overlay.evaluate((el) => {
    const r = el.getBoundingClientRect();
    for (const [x, y] of [
      [r.left + 4, r.top + 4],
      [r.left + 4, r.top + r.height / 2],
      [r.right - 4, r.bottom - 4],
    ]) {
      if (document.elementFromPoint(x, y) === el) return { x, y };
    }
    throw new Error('No exposed backdrop');
  });
  await page.mouse.click(point.x, point.y);
}

test('page dialog backdrop returns focus to New Collection after a real press', async ({
  page,
  context,
}) => {
  await openScreen(page, context, 'binders');
  const opener = page.getByRole('button', { name: /New Collection/ }).first();
  await opener.focus();
  const dialog = await openDialog(page, 'New Collection');
  await pressBackdrop(page.locator('.modal-overlay'));
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
});

test('phone Back closes the location manager before the sheet and keeps the binder route', async ({
  page,
  context,
}) => {
  test.skip(page.viewportSize()!.width >= 640);
  await openScreen(page, context, 'binder');
  const url = page.url();
  await page.locator('.collection-select').press('Enter');
  await page.locator('.tile-select').first().press('Space');
  await page.locator('.select-edit-btn').press('Enter');
  await page.getByRole('tab', { name: 'Set location' }).click();
  const picker = page.locator('.bulk-panel app-location-select');
  const btn = picker.locator('.asm-btn');
  await btn.click();
  const search = page.getByRole('combobox', { name: 'Find or create a location' });
  await expect(search).toBeVisible();
  // Enter the same manager as the cap refusal without creating 200 locations.
  await picker.evaluate((el) => {
    const ng = (
      window as unknown as {
        ng: { getComponent(e: Element): { manage(): void }; applyChanges(c: object): void };
      }
    ).ng;
    const picker = ng.getComponent(el);
    picker.manage();
    ng.applyChanges(picker);
  });
  const manager = page.getByRole('dialog', { name: 'Manage locations' });
  await expect(manager).toBeVisible();
  await page.goBack();
  await expect(manager).toBeHidden();
  await expect(search).toBeFocused();
  await page.goBack();
  await expect(btn).toBeFocused();
  await expect(search).toBeHidden();
  await expect(page).toHaveURL(url);
});

for (const host of ['Import cards', 'Card modal', 'Scanner'] as const) {
  test(
    host + ' backdrop spends one press on the dropdown and keeps focus inside',
    async ({ page, context }, info) => {
      test.skip(!!info.project.use.hasTouch, 'Mouse backdrop outside a desktop list');
      await openScreen(page, context, 'binder');
      if (host === 'Scanner') await page.getByRole('button', { name: 'Scan', exact: true }).click();
      const dialog =
        host === 'Scanner' ? page.locator('.scanner-modal') : await openDialog(page, host);
      if (host === 'Card modal') await dialog.getByRole('tab', { name: /Prices/ }).click();
      const btn = dialog.locator('.asm-btn:visible').first();
      await btn.click();
      const menu = page.locator('.asm-menu:not([data-leaving])');
      await expect(menu).toBeVisible();
      const backdrop =
        host === 'Scanner'
          ? '.scanner-overlay'
          : host === 'Card modal'
            ? '.modal-overlay'
            : '.import-backdrop';
      await pressBackdrop(page.locator(backdrop));
      await expect(menu).toHaveCount(0);
      await settle(page);
      await expect(dialog).toBeVisible();
      await expect(btn).toBeFocused();
      await page.keyboard.press('Tab');
      expect(await dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
    },
  );
}

test('Group by backdrop leaves the deck controls open', async ({ page, context }) => {
  test.skip(page.viewportSize()!.width >= 640);
  await routeFixtures(page);
  await openRoute(page, context, {
    id: 'deck-detail',
    path: '/deck/' + deck.id,
    ready: '.tool-btn',
    signedIn: true,
  });
  const trigger = page.locator('.cgf-menu-btn');
  await trigger.tap();
  const group = page.locator('.cgf-clusters .asm-btn[aria-label^="Group by:"]');
  await group.tap();
  const sheet = page.locator('.asm-menu.sheet:not([data-leaving])');
  await settle(page);
  await sheet.tap({ position: { x: 8, y: 8 } });
  await expect(sheet).toHaveCount(0);
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  await expect(group).toBeFocused();
});
