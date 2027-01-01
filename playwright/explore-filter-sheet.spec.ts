import { type BrowserContext, type Locator, type Page } from '@playwright/test';
import {
  test,
  expect,
  openRoute,
  fonts,
  sweep,
  capture,
  noHorizontalScroll,
  noCutText,
  settleLayout,
  textScale,
  wideFace,
  resize,
} from './support/kit';
import { exploreApi, PAGES } from './support/explore-api';

// MtgEngine#1195: on a phone Explore stood nine filter controls above the first card. Search,
// Sort and one Filters button stay; the rest is in the collection's sheet, with its chips.

const filters = (page: Page) => page.locator('.filters-trigger');
const sheet = (page: Page) => page.getByRole('dialog', { name: 'Filters' });
const chips = (page: Page) => page.locator('.filter-token');
const params = (page: Page) => Object.fromEntries(new URL(page.url()).searchParams);
const box = async (page: Page, selector: string) =>
  (await page.locator(selector).first().boundingBox())!;

async function open(page: Page, context: BrowserContext, path: string, ready = '.explore-entry') {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const calls = await exploreApi(page);
  await openRoute(page, context, {
    id: 'explore-sheet',
    path,
    ready: path.includes('/community/') ? '.explore-search' : ready,
  });
  return calls;
}

/** The words of a control that are drawn on more than one line. */
const brokenWords = (control: Locator) =>
  control.evaluate((el) => {
    const broken: string[] = [];
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let node = walk.nextNode(); node; node = walk.nextNode()) {
      for (const word of node.textContent!.matchAll(/\S+/g)) {
        const range = document.createRange();
        range.setStart(node, word.index!);
        range.setEnd(node, word.index! + word[0].length);
        const tops = Array.from(range.getClientRects(), (r) => Math.round(r.top));
        if (new Set(tops).size > 1) broken.push(word[0]);
      }
    }
    return broken;
  });

const openDirectory = async (page: Page) => {
  await page.locator('app-explore summary').click();
  return page.locator('app-commander-directory');
};

test.describe('phone', () => {
  test.beforeEach(async ({}, info) => test.skip(info.project.name !== 'se-375', 'Phone layout'));

  for (const [name, path] of Object.entries(PAGES)) {
    const first = name === 'directory' ? '.directory-rows a' : '.explore-entry';
    test(`${name}: the first card is in sight with nothing filtered`, async ({ page, context }) => {
      await open(page, context, path);
      if (name === 'directory') {
        // The directory is a part of the home page that is closed until asked for.
        await page.locator('app-explore summary').click();
        await page.locator('app-explore summary').evaluate((el) => el.scrollIntoView());
      } else if (name === 'home') {
        await expect(page.locator(first).first()).toBeVisible();
      }
      for (const face of ['system', 'dejavu'] as const) {
        await fonts(page, face);
        await settleLayout(page);
        const { y } = await box(page, first);
        test.info().annotations.push({ type: `${name} ${face} first card`, description: `${y}` });
        // At least a line of it, not a sliver at the foot.
        expect.soft(y, `${face} first card top`).toBeLessThan(667 - 44);
        await capture(page, `${name}-${face}-375x667`);
      }
    });
  }

  test('a commander page shows search, Sort and Filters; the sheet holds the rest', async ({
    page,
    context,
  }) => {
    await open(page, context, PAGES.commander);
    await expect(page.getByLabel('Filter cards', { exact: true })).toBeVisible();
    await expect(page.getByRole('combobox', { name: /^Sort:/ })).toBeVisible();
    await expect(filters(page)).toHaveText('Filters');
    await expect(page.getByRole('combobox', { name: /^Rarity:/ })).toHaveCount(0);
    await expect(page.getByLabel('WITH cards', { exact: true })).toBeHidden();
    await filters(page).click();
    const dialog = sheet(page);
    await expect(dialog).toBeVisible();
    for (const name of ['Section', 'Direction', 'View', 'Group by', 'Color identity', 'Rarity'])
      await expect(dialog.getByRole('combobox', { name: new RegExp(`^${name}:`) })).toBeVisible();
    await expect(dialog.getByRole('combobox', { name: /^Type:/ })).toBeVisible();
    await expect(dialog.getByLabel('WITH cards', { exact: true })).toBeVisible();
    await expect(dialog.getByLabel('WITHOUT cards', { exact: true })).toBeVisible();
    await expect(dialog).toContainText('5 cards');
    await capture(page, 'commander-sheet-375x667');
  });

  test('a choice in the sheet filters, stays in the address and outlives the sheet', async ({
    page,
    context,
  }) => {
    await open(page, context, PAGES.commander);
    await filters(page).click();
    await sheet(page).getByLabel('WITHOUT cards', { exact: true }).fill('Sol Ring,Arcane Signet');
    await expect.poll(() => params(page)['without']).toBe('Sol Ring,Arcane Signet');
    await sheet(page)
      .getByRole('combobox', { name: /^Rarity:/ })
      .click();
    await page.getByRole('option', { name: 'Uncommon' }).click();
    await expect.poll(() => params(page)['rarity']).toBe('uncommon');
    await expect(sheet(page)).toContainText('3 of 5 cards');
    await sheet(page).getByRole('button', { name: 'Done' }).click();
    await expect(sheet(page)).toBeHidden();
    await expect(filters(page)).toBeFocused();
    await expect(page.locator('.explore-entry')).toHaveCount(3);
    await expect(filters(page)).toContainText('2');
    await expect(chips(page)).toHaveText(['Rarity: Uncommon', 'Without: Sol Ring,Arcane Signet']);
    // The history entry is given back, and the address keeps what was chosen.
    await expect.poll(() => page.evaluate(() => history.state?.filtersPanel)).toBeUndefined();
    await expect
      .poll(() => params(page))
      .toMatchObject({
        rarity: 'uncommon',
        without: 'Sol Ring,Arcane Signet',
      });
    await capture(page, 'commander-chips-375x667');
  });

  test('Back closes the sheet first and keeps the choice', async ({ page, context }) => {
    await open(page, context, '/community/explore');
    await page.goto(PAGES.commander);
    await expect(page.locator('.explore-entry')).toHaveCount(5);
    await filters(page).click();
    await sheet(page)
      .getByRole('combobox', { name: /^View:/ })
      .click();
    await page.getByRole('option', { name: 'Cards', exact: true }).click();
    await sheet(page).getByLabel('WITH cards', { exact: true }).fill('Sol Ring');
    await expect.poll(() => params(page)['with']).toBe('Sol Ring');
    await page.goBack();
    await expect(sheet(page)).toBeHidden();
    await expect(filters(page)).toBeFocused();
    expect(new URL(page.url()).pathname).toBe(PAGES.commander);
    await expect.poll(() => params(page)).toMatchObject({ view: 'grid', with: 'Sol Ring' });
    await expect(page.locator('.explore-entry')).toHaveCount(1);
  });

  test('an address with filters shows its chips and count, and each chip comes off', async ({
    page,
    context,
  }) => {
    await open(
      page,
      context,
      PAGES.commander +
        '?q=Sol&section=artifact&color=U&rarity=rare&type=Artifact&with=Opt&without=Ponder&sort=name&dir=asc&view=grid&group=mv',
      // Nothing matches all of these: the chips are what says why.
      '.filters-trigger',
    );
    await expect(chips(page))
      .toHaveCount(7)
      .catch(async () => {
        throw new Error('chips: ' + (await chips(page).allTextContents()).join(' / '));
      });
    await expect(chips(page)).toHaveText([
      'Search: Sol',
      'Section: Artifacts',
      'Color: Blue',
      'Rarity: Rare',
      'Type: Artifact',
      'With: Opt',
      'Without: Ponder',
    ]);
    // Sort, direction, view and grouping are not filters.
    await expect(filters(page)).toContainText('7');
    await page.getByRole('button', { name: 'Remove Color: Blue' }).click();
    await expect(chips(page)).toHaveCount(6);
    await expect.poll(() => params(page)['color']).toBeUndefined();
    await expect(page.getByRole('button', { name: 'Remove Rarity: Rare' })).toBeFocused();
    await page.getByRole('button', { name: 'Clear all', exact: true }).click();
    await expect(chips(page)).toHaveCount(0);
    await expect
      .poll(() => params(page))
      .toEqual({
        sort: 'name',
        dir: 'asc',
        view: 'grid',
        group: 'mv',
      });
    await expect(filters(page)).toBeFocused();
  });

  test('the directory filters through the sheet', async ({ page, context }) => {
    await open(page, context, '/community/explore');
    await page.locator('app-explore summary').click();
    const directory = page.locator('app-commander-directory');
    await expect(directory.getByRole('combobox', { name: /^Sort:/ })).toBeVisible();
    await expect(directory.getByRole('combobox', { name: /^Page size:/ })).toHaveCount(0);
    await directory.locator('.filters-trigger').click();
    const dialog = directory.getByRole('dialog', { name: 'Filters' });
    await dialog.getByRole('button', { name: 'Blue', exact: true }).click();
    await expect.poll(() => params(page)['d_identity']).toBe('U');
    await dialog.getByRole('combobox', { name: /^Color match:/ }).click();
    await page.getByRole('option', { name: 'Exactly these colors' }).click();
    await expect.poll(() => params(page)['d_mode']).toBe('exact');
    await dialog.getByRole('button', { name: 'Done' }).click();
    await expect(directory.locator('.filters-trigger')).toBeFocused();
    await expect(directory.locator('.filter-token')).toHaveText([
      'Color: Blue',
      'Exactly these colors',
    ]);
    await expect.poll(() => params(page)).toMatchObject({ d_identity: 'U', d_mode: 'exact' });
    await directory.getByRole('button', { name: 'Remove Color: Blue' }).click();
    await expect.poll(() => params(page)['d_identity']).toBeUndefined();
  });

  for (const [width, height] of [
    [667, 375],
    [744, 900],
    [960, 600],
  ]) {
    test(`a turn to ${width}x${height} with the sheet open keeps what was chosen in it`, async ({
      page,
      context,
    }) => {
      await open(page, context, PAGES.commander);
      await filters(page).click();
      await sheet(page).getByLabel('WITHOUT cards', { exact: true }).fill('Sol Ring');
      await expect.poll(() => params(page)['without']).toBe('Sol Ring');
      await sheet(page)
        .getByRole('combobox', { name: /^Rarity:/ })
        .click();
      await page.getByRole('option', { name: 'Uncommon' }).click();
      await expect.poll(() => params(page)['rarity']).toBe('uncommon');
      await resize(page, { width, height });
      await settleLayout(page);
      await page.waitForTimeout(500);
      expect(params(page)).toMatchObject({ without: 'Sol Ring', rarity: 'uncommon' });
      await expect(page.locator('.explore-entry')).toHaveCount(4);
    });
  }

  test('at 200% text no word of the Sort or search kind controls is broken', async ({
    page,
    context,
  }) => {
    test.setTimeout(120000);
    for (const [path, control] of [
      [PAGES.home, '.kind-field .asm-btn'],
      [PAGES.home, 'app-explore .sheet-sort .asm-btn'],
      [PAGES.commander, '.sheet-sort .asm-btn'],
      [PAGES.directory, 'app-commander-directory .sheet-sort .asm-btn'],
    ]) {
      await open(page, context, path);
      if (control.startsWith('app-commander')) await openDirectory(page);
      for (const width of [320, 375]) {
        await resize(page, { width, height: 667 });
        for (const face of ['system', 'dejavu'] as const) {
          await fonts(page, face);
          await textScale(page, 2);
          await settleLayout(page);
          const words = await brokenWords(page.locator(control));
          // In a wide face "Commanders" at 200% is wider than a 240 px button holds
          // (CLAUDE.md "Dropdowns"), so it breaks there. Every other word stays whole.
          const excused = control.startsWith('.kind-field') && (await wideFace(page));
          const broken = excused ? words.filter((word) => word !== 'Commanders') : words;
          expect.soft(broken, `${control} ${width} ${face}`).toEqual([]);
          const box = await page.locator(control).boundingBox();
          expect.soft(box!.width, `${control} ${width} ${face}`).toBeLessThanOrEqual(240.5);
        }
      }
      await textScale(page, 1);
    }
  });

  test('the search on the home page says that it filters the list', async ({ page, context }) => {
    await open(page, context, PAGES.home);
    const search = page.locator('app-explore .sheet-search input');
    await expect(search).toHaveAttribute('placeholder', 'Filter this list…');
    await expect(search).toHaveAccessibleName('Filter this list');
  });

  test('a reload with the directory sheet open brings the directory back, and Back closes the sheet', async ({
    page,
    context,
  }) => {
    await open(page, context, PAGES.home);
    let directory = await openDirectory(page);
    await directory.locator('.filters-trigger').click();
    await directory.getByRole('button', { name: 'Blue', exact: true }).click();
    await expect.poll(() => params(page)['d_identity']).toBe('U');
    await page.reload();
    directory = page.locator('app-commander-directory');
    const dialog = directory.getByRole('dialog', { name: 'Filters' });
    await expect(dialog).toBeVisible();
    await page.goBack();
    await expect(dialog).toBeHidden();
    await expect.poll(() => params(page)['d_identity']).toBe('U');
  });

  test('Done in the directory asks for nothing it already has', async ({ page, context }) => {
    const calls = await open(page, context, PAGES.home);
    const asked = () => calls.filter((call) => call.startsWith('/api/explore/directory'));
    const directory = await openDirectory(page);
    await directory.locator('.filters-trigger').click();
    await directory.getByRole('button', { name: 'Blue', exact: true }).click();
    await expect.poll(() => asked().at(-1)).toContain('identity=U');
    await expect(directory.locator('.directory-rows a').first()).toBeVisible();
    const before = asked().length;
    await directory.getByRole('button', { name: 'Done' }).click();
    await expect.poll(() => page.evaluate(() => history.state?.filtersPanel)).toBeUndefined();
    await expect.poll(() => params(page)['d_identity']).toBe('U');
    await page.waitForTimeout(500);
    expect(asked().slice(before)).toEqual([]);
    // A later change is still asked for.
    await directory.getByRole('button', { name: 'Remove Color: Blue' }).click();
    await expect.poll(() => asked().length).toBe(before + 1);
  });

  for (const name of ['commander', 'average'] as const) {
    test(`${name}: tabs, variant, insights and tools stand 8 px apart`, async ({
      page,
      context,
    }) => {
      await open(page, context, PAGES[name]);
      const parts = [
        '.view-links',
        '.variant-label',
        '.community-charts',
        ...(name === 'average' ? ['.copy-deck'] : []),
        '.sheet-tools',
      ];
      const boxes: Awaited<ReturnType<typeof box>>[] = [];
      for (const part of parts) boxes.push(await box(page, part));
      const gaps = boxes
        .slice(1)
        .map((next, i) => Math.round(next.y - boxes[i].y - boxes[i].height));
      expect(gaps).toEqual(gaps.map(() => 8));
    });
  }

  for (const [name, path, scope, one, many] of [
    [
      'home',
      PAGES.home,
      'app-explore',
      '?color=U',
      '?q=a&color=U&rarity=rare&type=Artifact&with=b',
    ],
    [
      'directory',
      PAGES.directory,
      'app-commander-directory',
      '&d_identity=U',
      '&d_identity=WUBRG&d_mode=exact&d_q=a',
    ],
  ]) {
    test(`${name}: a count on Filters leaves the Sort and Filters row where it was`, async ({
      page,
      context,
    }) => {
      test.setTimeout(120000);
      const rows: Record<string, unknown> = {};
      for (const [count, query] of [
        ['none', ''],
        ['one', one],
        ['many', many],
      ]) {
        await open(page, context, path + query);
        if (name === 'directory') await openDirectory(page);
        const trigger = page.locator(`${scope} .filters-trigger`).first();
        for (const width of [320, 375]) {
          await resize(page, { width, height: 667 });
          for (const face of ['system', 'dejavu'] as const) {
            await fonts(page, face);
            await settleLayout(page);
            const row = async () => [
              await box(page, `${scope} .sheet-sort .asm-btn`),
              (await trigger.boundingBox())!,
            ];
            const key = `${width} ${face}`;
            if (count === 'none') rows[key] = await row();
            else expect.soft(await row(), `${count} ${key}`).toEqual(rows[key]);
            if (count === 'many') {
              // Explore has fewer than ten filters; the shared badge may still be that wide.
              await trigger.locator('.badge-count').evaluate((el) => (el.textContent = '12'));
              expect.soft(await row(), `two digits ${key}`).toEqual(rows[key]);
              await capture(page, `count-${name}-${width}-${face}`);
            }
          }
        }
      }
    });
  }

  test('nothing is cut or scrolls sideways, narrow and at large text', async ({
    page,
    context,
  }) => {
    test.setTimeout(120000);
    await open(page, context, PAGES.commander + '?rarity=uncommon&without=Arcane%20Signet');
    for (const face of ['system', 'dejavu'] as const) {
      await fonts(page, face);
      await sweep(page, {
        widths: [320, 375],
        scales: [1, 2],
        each: async ({ where }) => {
          await noHorizontalScroll(page, `${face} ${where}`, true);
          await noCutText(page, '.sheet-tools', {
            where: `${face} ${where}`,
            skip: ['.token-rail'],
          });
          await capture(page, `tools-${face}-${where.replace(/\W+/g, '-')}`);
        },
      });
    }
    await textScale(page, 1);
    await resize(page, { width: 667, height: 375 });
    await expect(filters(page)).toBeVisible();
    await capture(page, 'tools-667x375');
    await filters(page).click();
    await expect(sheet(page)).toBeVisible();
    await capture(page, 'sheet-667x375');
  });
});

test('a desktop keeps every control in the row and has no Filters button', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'desktop-1280', 'The desktop row');
  await open(page, context, PAGES.commander);
  await expect(filters(page)).toHaveCount(0);
  await expect(page.locator('.explore-filters .asm-label')).toHaveCount(8);
  await capture(page, 'commander-desktop-1280');
  await page.goto('/community/explore');
  await page.locator('app-explore summary').click();
  await expect(page.locator('app-commander-directory .filters-trigger')).toHaveCount(0);
  await expect(
    page.locator('app-commander-directory').getByRole('combobox', { name: /^Page size:/ }),
  ).toBeVisible();
});
