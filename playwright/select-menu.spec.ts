import deck from './fixtures/deck-detail.json';
import {
  NONE,
  ORACLE,
  PRINTINGS,
  servePrintings,
  signetCard,
  signetRow,
} from './support/arcane-signet';
import { openFirstCard } from './support/open-card-modal';
import { type BrowserContext, type Page, type Locator } from '@playwright/test';
import {
  test,
  fonts,
  resize,
  noCutText,
  noClippedControls,
  expect,
  openScreen,
  routeFixtures,
  sweepFixtures,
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
async function expectFindHit(page: Page, where: string) {
  const input = page.locator('.asm-menu:not([data-leaving]) .find input');
  await expect(input).toBeVisible();
  await settle(page);
  const hit = await input.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const target = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return target === el ? 'Find' : target?.outerHTML.slice(0, 120);
  });
  expect.soft(hit, where).toBe('Find');
}

test('Favorite format keeps Find clear of the navbar in short windows', async ({
  page,
  context,
}) => {
  await routeFixtures(page);
  await sweepFixtures(page, 'account');
  await openRoute(page, context, {
    id: 'account',
    signedIn: true,
    path: '/account',
    ready: '.pe-select',
  });
  const button = page.locator('.pe-select .asm-btn');
  for (const [width, height] of [
    [1280, 600],
    [667, 375],
    [740, 360],
    [844, 390],
  ]) {
    await resize(page, { width, height });
    await button.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await settle(page);
    await button.click();
    await expectFindHit(page, 'Favorite format ' + width);
    await capture(page, 'favorite-format-' + width);
    await page.keyboard.press('Escape');
    await expect(button).toBeFocused();
  }
});

test('a missing set symbol leaves the button flush and all option names aligned', async ({
  page,
  context,
}) => {
  await openScreen(page, context, 'binder');
  await page.route('https://svgs.scryfall.io/sets/sld.svg', (r) => r.fulfill({ status: 404 }));
  const filters = await openDialog(page, 'Filters');
  const button = filters.locator('.set-filter-menu .asm-btn');
  const options = [
    { value: 'all', label: 'Any set' },
    { value: 'sld', label: 'SLD', iconCode: 'sld' },
    { value: 'm11', label: 'M11', iconCode: 'm11' },
  ];
  await seed(button, { options, value: 'sld' });
  await button.scrollIntoViewIfNeeded();
  await expect(button).toHaveText('SLD');
  await expect(button.locator('app-set-icon img')).toHaveCount(0);
  await settle(page);
  await capture(page, 'missing-symbol-closed');
  const inset = await button.evaluate((el) => {
    const style = getComputedStyle(el);
    return (
      el.querySelector('.asm-label')!.getBoundingClientRect().left -
      el.getBoundingClientRect().left -
      parseFloat(style.paddingLeft) -
      parseFloat(style.borderLeftWidth)
    );
  });
  expect.soft(inset).toBeCloseTo(0, 0);
  await button.click();
  const rows = page.locator('.asm-menu:not([data-leaving]) [role=option]');
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(1).locator('app-set-icon img')).toHaveCount(0);
  await expect(rows.last().locator('img')).toBeVisible();
  await settle(page);
  await capture(page, 'missing-symbol-open');
  const starts = await rows.locator('.name').evaluateAll((names) =>
    names.map((name) => {
      const text = document.createRange();
      text.selectNodeContents(
        Array.from(name.childNodes).find(
          (n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim(),
        )!,
      );
      return text.getBoundingClientRect().left;
    }),
  );
  expect(starts).toEqual([starts[2], starts[2], starts[2]]);
});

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
        8.5 * ctlHeight(!!info.project.use.hasTouch, width),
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

// Seed just the search result and its printing cache.
async function addCards(page: Page, context: BrowserContext) {
  await fonts(page, 'dejavu');
  await routeFixtures(page);
  await sweepFixtures(page, 'deck-violations');
  await servePrintings(page);
  await openRoute(page, context, {
    id: 'deck-detail',
    path: '/deck/' + deck.id,
    ready: '.vbar-add-btn',
    signedIn: true,
  });
  const panel = page.locator('app-card-search-panel.is-open');
  if (!(await panel.isVisible())) await page.locator('.vbar-add-btn').click();
  await panel.evaluate(
    (el, { card, id, printings }) => {
      const ng = (
        window as unknown as {
          ng: {
            getComponent(el: Element): {
              searched: boolean;
              results: unknown[];
              printings: { cache: Map<string, unknown[]> };
              searchSelectedScryfallId: Map<string, string>;
            };
            applyChanges(c: object): void;
          };
        }
      ).ng;
      const panel = ng.getComponent(el);
      panel.searched = true;
      panel.results = [card];
      panel.printings.cache.set(id, printings);
      panel.searchSelectedScryfallId.set(id, printings[0].scryfallId);
      ng.applyChanges(panel);
    },
    { card: { ...signetCard(), cardId: ORACLE }, id: ORACLE, printings: PRINTINGS },
  );
  await settle(page);
  return panel;
}

async function expectLevel(controls: Locator, count: number, where: string) {
  await expect(controls).toHaveCount(count);
  const tops = await controls.evaluateAll((items) =>
    items.map((item) => item.getBoundingClientRect().top),
  );
  expect.soft(Math.max(...tops) - Math.min(...tops), where + ' ' + tops).toBeLessThanOrEqual(1);
}

test('binder filter menus that share a row line up at 375px', async ({ page, context }) => {
  await fonts(page, 'dejavu');
  await resize(page, { width: 375, height: 667 });
  await openScreen(page, context, 'binder');
  const filters = await openDialog(page, 'Filters');
  const menus = filters.locator('.owned-filters .asm-btn');
  await menus.last().scrollIntoViewIfNeeded();
  await settle(page);
  await capture(page, 'filter-pairs');
  const boxes = await menus.evaluateAll((items) =>
    items.map((item) => {
      const { top, bottom } = item.getBoundingClientRect();
      return { name: item.getAttribute('aria-label'), top, bottom };
    }),
  );
  const pairs = boxes
    .slice(1)
    .map((next, i) => [boxes[i], next])
    .filter(([a, b]) => b.top < a.bottom);
  expect(pairs.length, JSON.stringify(boxes)).toBeGreaterThan(0);
  for (const [a, b] of pairs)
    expect.soft(Math.abs(a.top - b.top), a.name + ' and ' + b.name).toBeLessThanOrEqual(1);
});

test('printing codes and numbers each stay intact in Add Cards rows', async ({
  page,
  context,
}, info) => {
  test.skip(!['desktop-1280', 'se-375', 'forced-colors'].includes(info.project.name));
  const panel = await addCards(page, context);
  const button = panel.locator('.result-row .asm-btn');
  await expect(button).toHaveText('SLD #589');
  await sweep(page, {
    widths: [{ width: 375, height: 667 }, { width: 667, height: 375 }, 1280],
    height: 800,
    scales: [1, 2],
    each: async ({ width, scale, where }) => {
      for (const number of ['#589', '#1234']) {
        const label = 'SLD ' + number;
        await seed(button, {
          options: [{ value: PRINTINGS[0].scryfallId, label, iconCode: 'sld' }],
        });
        await expect(button).toHaveText(label);
        await settle(page);
        await button.scrollIntoViewIfNeeded();
        await capture(page, 'row-' + width + '-' + scale + '-' + number.slice(1));
        const lines = await panel
          .locator('.result-row')
          .locator('.result-name, .asm-label')
          .evaluateAll((parts) =>
            parts.flatMap((el) => {
              const node = Array.from(el.childNodes).find(
                (n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim(),
              )!;
              return Array.from(node.textContent!.matchAll(/\S+/g), (m) => {
                const range = document.createRange();
                range.setStart(node, m.index!);
                range.setEnd(node, m.index! + m[0].length);
                return [m[0], range.getClientRects().length];
              });
            }),
          );
        expect.soft(lines, where).toEqual([
          ['Arcane', 1],
          ['Signet', 1],
          ['SLD', 1],
          [number, 1],
        ]);
        if (scale === 1 && width >= 667)
          await expectLevel(
            panel.locator(
              '.result-row .asm-btn, .result-row .fit-btn, .result-row .add-result-btn',
            ),
            3,
            where,
          );
        await noCutText(page, '.result-row', { where });
        await noClippedControls(page, '.result-set-menu', { where });
        await noHorizontalScroll(page, where);
      }
    },
  });
});

const controlWidths = [320, { width: 375, height: 667 }, { width: 667, height: 375 }, 1280];

test('card window pairs Language with its choice and the finish with Add', async ({
  page,
  context,
}, info) => {
  test.skip(!['desktop-1280', 'se-375', 'forced-colors'].includes(info.project.name));
  await fonts(page, 'dejavu');
  await routeFixtures(page);
  await servePrintings(page);
  await openFirstCard(
    page,
    context,
    'collection',
    () => PRINTINGS,
    (row) => ({ ...row, ...signetRow({ ...NONE, quantity: 1 }) }),
  );
  const modal = page.locator('.card-modal');
  await expect(modal.locator('.fc-select .asm-btn')).toHaveText('Foil');
  await sweep(page, {
    widths: controlWidths,
    height: 800,
    scales: [1, 2],
    each: async ({ width, scale, where }) => {
      await modal.locator('.fc-add').scrollIntoViewIfNeeded();
      await settle(page);
      await capture(page, 'counter-' + width + '-' + scale);
      const boxes = await modal.evaluate((el) =>
        ['.copy-language-label', '.copy-language .asm-btn', '.fc-select .asm-btn', '.fc-add'].map(
          (s) => el.querySelector(s)!.getBoundingClientRect().toJSON(),
        ),
      );
      const [language, picker, finish, add] = boxes;
      expect.soft(language.left, where).toBeCloseTo(finish.left, 0);
      for (const [first, second] of [
        [language, picker],
        [finish, add],
      ]) {
        if (second.top >= first.bottom) {
          expect.soft(second.left, where).toBeCloseTo(first.left, 0);
          expect.soft(second.top - first.bottom, where).toBeCloseTo(8, 0);
        } else expect.soft(second.left - first.right, where).toBeCloseTo(8, 0);
      }
    },
  });
});

test('Import keeps Skip beside or just under each chosen printing, including a corrected name', async ({
  page,
  context,
}, info) => {
  test.skip(!['desktop-1280', 'se-375', 'forced-colors'].includes(info.project.name));
  await fonts(page, 'dejavu');
  await openScreen(page, context, 'binder');
  const dialog = await openDialog(page, 'Import cards');
  await dialog.evaluate(
    (el, printing) => {
      const ng = (
        window as unknown as {
          ng: {
            getOwningComponent(
              el: Element,
            ): Record<'preview' | 'choices' | 'fixes', { set(v: unknown): void }>;
            applyChanges(c: object): void;
          };
        }
      ).ng;
      const c = ng.getOwningComponent(el);
      const row = {
        name: printing.name,
        board: 'main',
        quantity: 1,
        language: 'en',
        finish: 'nonfoil',
        oracleId: printing.oracleId,
      };
      c.preview.set({
        source: 'moxfield',
        rows: [
          { ...row, line: 2, status: 'ambiguous', candidates: [printing] },
          { ...row, line: 3, status: 'unmatched', candidates: [] },
        ],
      });
      c.choices.set(
        new Map([
          [2, printing],
          [3, printing],
        ]),
      );
      c.fixes.set(new Map([[3, { name: printing.name, candidates: [printing] }]]));
      ng.applyChanges(c);
    },
    { ...PRINTINGS[0], name: 'Arcane Signet', oracleId: ORACLE },
  );
  const rows = dialog.locator('.import-row-actions');
  await expect(rows.locator('.asm-btn')).toHaveText(['SLD #589', 'SLD #589']);
  await sweep(page, {
    widths: controlWidths,
    height: 800,
    scales: [1, 2],
    each: async ({ where, width, scale }) => {
      await rows.first().scrollIntoViewIfNeeded();
      await capture(page, 'import-' + width + '-' + scale);
      const gaps = await rows.evaluateAll((items) =>
        items.map((item) => {
          const skip = item.querySelector('.import-secondary')!.getBoundingClientRect();
          const picker = item.querySelector('.asm-btn')!.getBoundingClientRect();
          return skip.top >= picker.bottom
            ? { under: skip.top - picker.bottom, indent: skip.left - picker.left }
            : { beside: skip.left - picker.right };
        }),
      );
      // Normal text leaves room beside the picker; larger text may move Skip under it.
      for (const gap of gaps)
        expect
          .soft(gap, where)
          .toEqual(scale === 2 && 'under' in gap ? { under: 8, indent: 0 } : { beside: 8 });
      expect.soft(gaps, where).toHaveLength(2);
      if (scale === 1) {
        const offsets = await dialog
          .locator('.import-row-actions, .import-fix')
          .evaluateAll((items) =>
            items.map((item) =>
              Math.abs(
                item.querySelector('.import-secondary')!.getBoundingClientRect().top -
                  item.querySelector('.asm-btn, input')!.getBoundingClientRect().top,
              ),
            ),
          );
        expect.soft(offsets, where).toHaveLength(3);
        expect.soft(Math.max(...offsets), where + ' ' + offsets).toBeLessThanOrEqual(1);
      }
    },
  });
});

test('Price finish and the owned location sit beside or just under their labels', async ({
  page,
  context,
}, info) => {
  test.skip(!['desktop-1280', 'se-375', 'forced-colors'].includes(info.project.name));
  await fonts(page, 'dejavu');
  await openScreen(page, context, 'binder');
  const modal = await openDialog(page, 'Card modal');
  for (const [tab, field, label] of [
    ['Prices', '.owned-row', '.owned-label'],
    ['Owned details', '.cm-field:has(app-location-select)', 'span'],
  ]) {
    await modal.getByRole('tab', { name: tab, exact: true }).click();
    const row = modal.locator(field).first();
    await expect(row.locator('.asm-btn')).toBeVisible();
    await sweep(page, {
      widths: controlWidths,
      height: 800,
      scales: [1, 2],
      each: async ({ where, width, scale }) => {
        await row.scrollIntoViewIfNeeded();
        await capture(page, tab + '-' + width + '-' + scale);
        const gap = await row.evaluate((el, selector) => {
          const text = document.createRange();
          text.selectNodeContents(el.querySelector(selector)!);
          const label = text.getBoundingClientRect();
          const button = el.querySelector('.asm-btn')!.getBoundingClientRect();
          return button.top >= label.bottom ? button.top - label.bottom : button.left - label.right;
        }, label);
        expect.soft(gap, where + ' ' + tab).toBeGreaterThanOrEqual(0);
        expect.soft(gap, where + ' ' + tab).toBeLessThanOrEqual(16);
      },
    });
  }
});

/** The account page's format picker, after a page to go Back to. */
async function openFormatPicker(page: Page, context: BrowserContext) {
  await routeFixtures(page);
  await sweepFixtures(page, 'account');
  await openRoute(page, context, {
    id: 'account',
    signedIn: true,
    path: '/account',
    ready: '.pe-select',
  });
  const button = page.locator('.pe-select .asm-btn');
  const sheet = page.locator('.asm-menu.sheet:not([data-leaving])');
  return { button, sheet, close: sheet.getByRole('button', { name: 'Close' }) };
}
const heldMenu = (page: Page) => page.evaluate(() => history.state?.dropdown);

test('one Back leaves the page after Forward onto a closed dropdown sheet', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'se-375');
  const { button, sheet, close } = await openFormatPicker(page, context);
  await button.click();
  await close.click();
  await expect.poll(() => heldMenu(page)).toBeUndefined();
  await page.goForward();
  await expect.poll(() => heldMenu(page)).toBeUndefined();
  await expect(sheet).toHaveCount(0);
  await page.goBack();
  await expect(page).toHaveURL('about:blank');
});

test('a sheet reopened before the last Back has landed stays open', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'se-375');
  const { button, sheet, close } = await openFormatPicker(page, context);
  // A stalled phone: the Back that closing asks for lands only when the test says so.
  await page.evaluate(() => {
    const w = window as unknown as { land: () => void };
    const back = history.back.bind(history);
    history.back = () => {
      w.land = () => {
        history.back = back;
        back();
      };
    };
  });
  await button.click();
  await close.click();
  await button.click();
  await expect(sheet).toBeVisible();
  await page.evaluate(
    () =>
      new Promise<void>((done) => {
        addEventListener('popstate', () => setTimeout(done), { once: true });
        (window as unknown as { land: () => void }).land();
      }),
  );
  await expect(sheet).toBeVisible();
  await expect(button).toHaveAttribute('aria-expanded', 'true');
  // It holds an entry again: one Back closes it, the next leaves the page.
  await expect.poll(() => heldMenu(page)).toBeDefined();
  await page.goBack();
  await expect(sheet).toHaveCount(0);
  await expect(page).not.toHaveURL('about:blank');
  await page.goBack();
  await expect(page).toHaveURL('about:blank');
});

test("a sheet reopened in the same task as its closing stays open on Chromium's own history", async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'se-375');
  const { button, sheet } = await openFormatPicker(page, context);
  await button.click();
  await page.evaluate(
    () =>
      new Promise<void>((done) => {
        addEventListener('popstate', () => setTimeout(done), { once: true });
        document.querySelector<HTMLElement>('.asm-menu.sheet [aria-label="Close"]')!.click();
        document.querySelector<HTMLElement>('.pe-select .asm-btn')!.click();
      }),
  );
  await expect(sheet).toBeVisible();
  await expect.poll(() => heldMenu(page)).toBeDefined();
  await page.goBack();
  await expect(sheet).toHaveCount(0);
  await expect(page).not.toHaveURL('about:blank');
});
