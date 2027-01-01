import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import {
  capture,
  fonts,
  noClippedControls,
  noHorizontalScroll,
  sweep,
  textScale,
  type TextScale,
} from './support/kit';
import { noUnansweredApi, openRoute } from './support/open-route';
import { settle } from './support/settle';
import { resize } from './support/sweep';

// The collection header (MtgEngine#366): one row of labelled actions, Insights, Import,
// Export ▾, Scan and Add cards, every one in the shared control (--ctl-h, the 600 13 px control
// label, 14 px on a phone, sentence case), with the value in the title's meta line. The Karma
// suite cannot see a row, an order or a menu painted over the command bar, so they are
// measured here, in the real page. Desktop claims run on desktop-1280 (a mouse: 36 px
// controls); phone claims on se-375 (a finger: 44 px).

const BINDER = 'c0000000-0000-4000-8000-000000000001';
const route = {
  id: 'collection-detail',
  path: `/collection/${BINDER}`,
  ready: '.card-wrap',
  signedIn: true,
};
const detail = readFileSync(join(__dirname, 'fixtures', 'collection-detail.json'), 'utf8');
const ACTIONS = ['Insights', 'Import', 'Export', 'Scan', 'Add cards'];
const COVER_ART =
  'https://cards.scryfall.io/art_crop/front/e/8/e8fb396f-3ae1-4705-bf94-3e1b0556e910.jpg';

async function answerDetail(page: Page): Promise<void> {
  const json = (body: string) => ({ contentType: 'application/json', body });
  await page.route(`**/api/collections/${BINDER}/query`, (r) => r.fulfill(json(detail)));
  await page.route(`**/api/collections/${BINDER}/export/limits`, (r) => r.fulfill(json('[]')));
  await page.route('**/api/preferences', (r) => r.fulfill(json('{}')));
  await page.route('**/api/cards/sets', (r) => r.fulfill(json('[]')));
}

/** Each header control on screen: its label, box and type, top to bottom, left to right. */
function headerControls(page: Page) {
  return page.evaluate(() =>
    Array.from(
      document.querySelectorAll<HTMLElement>('app-collection-detail .detail-header button'),
    )
      // The cover is drawn at every width, as art or as the dashed "set one" box. The eye is a
      // bare 16 px icon in the line of text (MtgEngine#1022), measured below.
      .filter((b) => b.getClientRects().length > 0 && !b.closest('.tools-meta'))
      .map((b) => {
        const r = b.getBoundingClientRect();
        const s = getComputedStyle(b);
        return {
          label: b.textContent!.replace(/\s+/g, ' ').trim(),
          name: b.getAttribute('aria-label'),
          top: Math.round(r.top),
          left: Math.round(r.left),
          right: Math.round(r.right),
          height: Math.round(r.height),
          font: `${s.fontWeight} ${s.fontSize}`,
          transform: s.textTransform,
        };
      })
      .sort((a, b) => a.top - b.top || a.left - b.left),
  );
}

// MtgEngine#427: the charts reflow into a grid the page scrolls past. Nothing in the panel
// scrolls on either axis, and every chart sits inside the screen, on every project.
test('lays insights out as a grid with no scroller of its own', async ({ page, context }) => {
  const binder = JSON.parse(detail);
  binder.pageData.insights = ['Mana curve', 'Colors', 'Types', 'Rarity', 'Sets', 'Finish'].map(
    (title, i) => ({
      title,
      points: [{ label: ['2', 'G', 'Creature', 'Rare', 'UND', 'Foil'][i], value: 1 }],
      max: 1,
    }),
  );
  await answerDetail(page);
  await page.route(`**/api/collections/${BINDER}/query`, (r) => r.fulfill({ json: binder }));
  await page.route('**/value-history*', (r) => r.fulfill({ json: [] }));
  await openRoute(page, context, route);
  await page.getByRole('button', { name: 'Insights' }).click();
  const panel = page.getByRole('region', { name: 'Collection insights' });
  const cards = panel.getByRole('article');
  // A phone starts with three charts (MtgEngine#744).
  const more = panel.getByRole('button', { name: /Show all charts/ });
  if (page.viewportSize()!.width < 640) await more.click();
  await expect(cards).toHaveCount(6);
  const layout = await panel.evaluate((el) => {
    const arts = Array.from(el.querySelectorAll('article'));
    const scrolls = (e: Element) => {
      const s = getComputedStyle(e);
      return (
        (/auto|scroll/.test(s.overflowY) && e.scrollHeight > e.clientHeight) ||
        (/auto|scroll/.test(s.overflowX) && e.scrollWidth > e.clientWidth)
      );
    };
    return {
      width: el.clientWidth,
      wide: el.scrollWidth - el.clientWidth,
      tall: el.scrollHeight - el.clientHeight,
      scrollers: [el, ...Array.from(el.querySelectorAll('*'))].filter(scrolls).length,
      outside: arts.filter((a) => a.getBoundingClientRect().right > innerWidth).length,
      columns: new Set(arts.map((a) => Math.round(a.getBoundingClientRect().left))).size,
      titles: arts.map((a) => a.querySelector('h3')!.textContent!.trim()),
    };
  });
  expect(layout.wide, 'no horizontal scroll').toBeLessThanOrEqual(0);
  expect(layout.tall, 'no vertical scroll').toBeLessThanOrEqual(0);
  expect(layout.scrollers, 'nothing inside scrolls').toBe(0);
  expect(layout.outside, 'every chart inside the screen').toBe(0);
  // Charts sit side by side from a 640 px panel; below that they stack.
  expect(layout.columns > 1, `${layout.width} px panel`).toBe(layout.width >= 640);
  expect(layout.titles).toEqual([
    'Value over time',
    'Colors',
    'Mana curve',
    'Types',
    'Sets',
    'Rarity and finish',
  ]);
  // A colour row is its symbol and its name, once.
  await expect(panel.locator('.ms-g')).toBeVisible();
  await expect(panel.locator('.sc-label').filter({ has: page.locator('.ms-g') })).toHaveText(
    'Green',
  );
  await expect(panel.locator('app-set-icon img')).toHaveAttribute('src', /\/und\.svg$/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
});

test.describe('collection header on a desktop', () => {
  test.beforeEach(({ page }, info) => {
    test.skip(info.project.name !== 'desktop-1280', 'the 36 px mouse controls');
    return answerDetail(page);
  });

  test('puts the five labelled actions in one row, in order, all 36 px in the control label', async ({
    page,
    context,
  }, info) => {
    const api = await openRoute(page, context, route);
    const all = await headerControls(page);
    const actions = all.filter((c) => ACTIONS.includes(c.label));
    expect(actions.map((c) => c.label)).toEqual(ACTIONS);
    expect(new Set(actions.map((c) => c.top)).size, 'one row').toBe(1);
    for (const c of all) {
      // The cover's box is as high as the two lines beside it (MtgEngine#1022).
      expect.soft(c.height, c.label || c.name!).toBe(c.name === 'Set a cover image' ? 48 : 36);
      expect.soft(c.font, c.label || c.name!).toBe('600 13px');
      expect.soft(c.transform, c.label || c.name!).toBe('none');
    }
    // Only the dashed cover box (this binder has no cover) is named off screen.
    const unlabelled = all.filter((c) => !c.label.replace(/[^\p{L}]/gu, ''));
    expect(unlabelled.map((c) => c.name)).toEqual(['Set a cover image']);
    // The dots are drawn by the stylesheet, so the line reads as its three parts.
    await expect(page.locator('app-collection-tools .meta-part')).toHaveText([
      '2 cards',
      '$0.32',
      '1 without a price',
    ]);
    await page
      .locator('.detail-header')
      .screenshot({ path: info.outputPath('header-1280-value-shown.png') });
    noUnansweredApi(api);
  });

  test('keeps long binder names legible at the largest text setting', async ({ page, context }) => {
    const binder = { ...JSON.parse(detail), name: '超長い名前🔥' + 'Trade'.repeat(32) };
    await page.route('**/value-history*', (r) => r.fulfill({ json: [] }));
    await page.route(`**/api/collections/${BINDER}/query`, (r) => r.fulfill({ json: binder }));
    await openRoute(page, context, route);
    await textScale(page, 1.6);
    const line = await page.locator('.detail-header h1').evaluate((el) => {
      const style = getComputedStyle(el);
      return parseFloat(style.lineHeight) / parseFloat(style.fontSize);
    });
    expect(line).toBeGreaterThanOrEqual(1.2);
    await page.getByRole('button', { name: 'Insights' }).click();
    expect(
      (await page.locator('app-collection-detail .detail-body').boundingBox())!.height,
    ).toBeGreaterThanOrEqual(260);
    expect((await page.locator('.detail-header h1').boundingBox())!.height).toBeLessThan(140);
  });

  test('hides the value in the meta line and keeps the toggle pressed', async ({
    page,
    context,
  }, info) => {
    await openRoute(page, context, route);
    const eye = page.getByRole('button', { name: 'Hide collection value' });
    await eye.click();
    const shown = page.getByRole('button', { name: 'Show collection value' });
    await expect(shown).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('app-collection-tools .meta-part')).toHaveText([
      '2 cards',
      'Value hidden',
    ]);
    await page.mouse.move(0, 0);
    await page
      .locator('.detail-header')
      .screenshot({ path: info.outputPath('header-1280-value-hidden.png') });
  });

  test('opens the Export menu over the command bar, by keyboard, and closes it to its button', async ({
    page,
    context,
  }, info) => {
    await openRoute(page, context, route);
    const exportBtn = page.getByRole('button', { name: 'Export' });
    await exportBtn.focus();
    await page.keyboard.press('Enter');
    const menu = page.getByRole('menu', { name: 'Export the whole binder' });
    await expect(menu).toBeVisible();
    await settle(page);
    await expect(menu.getByRole('menuitem')).toHaveText([
      /^Full CSV\s*Every column, for a spreadsheet$/,
      /^Plain text\s*"4 Lightning Bolt \(2XM\)" lines$/,
      'More formats…',
    ]);
    await expect(menu).toContainText('Exports the whole binder, not just the filtered cards.');
    // Arrow keys move between the items; the first is focused on open.
    await expect(menu.getByRole('menuitem').first()).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(menu.getByRole('menuitem').nth(1)).toBeFocused();
    // Nothing paints over any part of it: every item is the top element at its centre, and
    // the menu reaches down past the header over the command bar.
    const geometry = await page.evaluate(() => {
      const m = document.querySelector<HTMLElement>('[role="menu"]')!;
      const header = document.querySelector('.detail-header')!.getBoundingClientRect();
      const items = Array.from(m.querySelectorAll<HTMLElement>('[role="menuitem"], p'));
      return {
        hit: items.every((i) => {
          const r = i.getBoundingClientRect();
          return m.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
        }),
        belowHeader: m.getBoundingClientRect().bottom > header.bottom,
        insideScreen: m.getBoundingClientRect().right <= innerWidth,
      };
    });
    expect(geometry).toEqual({ hit: true, belowHeader: true, insideScreen: true });
    await page.screenshot({
      path: info.outputPath('header-1280-export-menu.png'),
      clip: { x: 0, y: 0, width: 1280, height: 400 },
    });
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(exportBtn).toBeFocused();
  });

  test('reaches the presets dialog through More formats…', async ({ page, context }) => {
    await openRoute(page, context, route);
    await page.getByRole('button', { name: 'Export' }).click();
    await page.getByRole('menuitem', { name: 'More formats…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Export collection' });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('ManaBox');
  });

  test('closes Export and preserves keyboard focus if connectivity drops with the menu open', async ({
    page,
    context,
  }) => {
    await openRoute(page, context, route);
    const trigger = page.getByRole('button', { name: 'Export', exact: true });
    await trigger.click();
    const items = page.getByRole('menuitem');
    await expect(items).toHaveCount(3);
    await expect(items.first()).toBeFocused();
    await page.evaluate(() => window.dispatchEvent(new Event('offline')));
    await expect(trigger).toBeDisabled();
    await expect(items).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Insights' })).toBeFocused();
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect(trigger).toBeEnabled();
    await trigger.press('Enter');
    await expect(items.first()).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(items).toHaveCount(0);
    await expect(trigger).toBeFocused();
  });
});

test.describe('collection header on a phone', () => {
  test.beforeEach(({ page }, info) => {
    test.skip(info.project.name !== 'se-375', 'one phone project drives every width');
    return answerDetail(page);
  });

  for (const width of [375, 320]) {
    for (const name of ['Travel binder', 'A library of very long names '.repeat(6)]) {
      test(`can reach charts and cards at 160% text, ${width}px, ${name.length}-character title`, async ({
        page,
        context,
      }) => {
        const height = width === 320 ? 568 : 667;
        await resize(page, { width, height });
        const binder = {
          ...JSON.parse(detail),
          name,
          description: 'Trade night • rare and foil cards',
        };
        await page.route(`**/api/collections/${BINDER}/query`, (r) => r.fulfill({ json: binder }));
        await page.route('**/value-history*', (r) => r.fulfill({ json: [] }));
        await openRoute(page, context, route);
        await textScale(page, 1.6);
        const shell = page.locator('app-collection-detail .detail-shell');
        const grid = page.locator('app-collection-detail .detail-body');
        const title = page.locator('.detail-header h1');
        expect((await title.boundingBox())!.height).toBeLessThan(110);
        const toggle = page.getByRole('button', { name: 'Insights' });
        await toggle.tap();
        await expect(page.getByRole('region', { name: 'Collection insights' })).toBeVisible();
        expect((await grid.boundingBox())!.height).toBeGreaterThanOrEqual(260);
        // Start in the header margin, clear of every control.
        await page.mouse.move(8, 105);
        await page.mouse.wheel(0, 1500);
        await expect(page.locator('.card-wrap').first()).toBeInViewport();
        await page.mouse.wheel(0, -1500);
        await expect(toggle).toBeInViewport();
        await toggle.tap();
        await expect(shell.locator('.collection-insights')).toHaveCount(0);
      });
    }
    test(`keeps every action labelled, 44 px and on screen at ${width} px`, async ({
      page,
      context,
    }, info) => {
      await resize(page, { width, height: 667 });
      const api = await openRoute(page, context, route);
      const all = await headerControls(page);
      const back = all.find((c) => c.label.includes('Collections'))!;
      const lead = await page.locator('.detail-header .tools-lead').boundingBox();
      expect(lead!.y + lead!.height / 2).toBeCloseTo(back.top + back.height / 2, 0);
      expect(all.filter((c) => ACTIONS.includes(c.label)).map((c) => c.label)).toEqual(ACTIONS);
      for (const c of all) {
        expect.soft(c.height, c.label || c.name!).toBe(44);
        expect.soft(c.font, c.label || c.name!).toBe('600 14px');
        expect.soft(c.left, `${c.label} left edge`).toBeGreaterThanOrEqual(0);
        expect.soft(c.right, `${c.label} right edge`).toBeLessThanOrEqual(width);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
      await page
        .locator('.detail-header')
        .screenshot({ path: info.outputPath(`header-${width}.png`) });
      noUnansweredApi(api);
    });
  }
});

/** Each header control's box and horizontal padding, plus the title's box. */
function headerGeometry(page: Page) {
  return page.evaluate(() => {
    const box = (e: Element) => {
      const r = e.getBoundingClientRect();
      return {
        top: Math.round(r.top),
        left: Math.round(r.left),
        right: Math.round(r.right),
        bottom: Math.round(r.bottom),
        height: Math.round(r.height),
        mid: Math.round(r.top + r.height / 2),
      };
    };
    const buttons = Array.from(
      document.querySelectorAll<HTMLElement>('app-collection-detail .detail-header button'),
    )
      .filter((b) => b.getClientRects().length > 0 && !b.closest('.tools-meta'))
      .filter((b) => !b.classList.contains('header-cover') && !b.closest('app-name-clamp-toggle'))
      .map((b) => {
        const s = getComputedStyle(b);
        return {
          label: b.textContent!.replace(/\s+/g, ' ').trim(),
          ...box(b),
          pad: [s.paddingLeft, s.paddingRight],
        };
      });
    const header = document.querySelector('app-collection-detail .detail-header')!;
    return {
      buttons,
      // The name and the line under it, one block (MtgEngine#1022).
      title: box(document.querySelector('.detail-header .tools-lead')!),
      header: box(header),
      docOverflow: document.documentElement.scrollWidth - innerWidth,
    };
  });
}

/** The header's controls grouped into rows by their top edge. */
const rowsOf = (buttons: { label: string; top: number }[]) =>
  Object.values(
    buttons.reduce<Record<number, string[]>>((rows, b) => {
      (rows[b.top] ??= []).push(b.label);
      return rows;
    }, {}),
  );

const WIDTHS = (from: number, to: number) =>
  Array.from({ length: Math.floor((to - from) / 20) + 1 }, (_, i) => from + i * 20);

test.describe('collection header across widths (MtgEngine#429)', () => {
  test.beforeEach(({ page }) => answerDetail(page));

  test('with a mouse from 640 to 1280: 36 px controls, 12 px padding, the actions in one row from 900, the way back beside the title', async ({
    page,
    context,
  }, info) => {
    test.skip(info.project.name !== 'desktop-1280', 'a mouse: 36 px controls');
    await openRoute(page, context, route);
    for (const width of [...WIDTHS(640, 1280), 660, 960]) {
      await resize(page, { width, height: 800 });
      const g = await headerGeometry(page);
      const at = `${width}px`;
      expect(g.docOverflow, at).toBe(0);
      for (const b of g.buttons) {
        expect.soft(b.height, `${b.label} height at ${at}`).toBe(36);
        // Below 900 px the way back is its arrow in a square, with no padding, and the other
        // controls but Insights have the deck header's 8 px sides up to 800 px (MtgEngine#1113).
        const eight = width < 800 && b.label !== 'Insights';
        const pad = b.label === 'Collections' && width < 900 ? '0px' : eight ? '8px' : '12px';
        expect.soft(b.pad, `${b.label} padding at ${at}`).toEqual([pad, pad]);
      }
      const back = g.buttons.find((b) => b.label === 'Collections')!;
      const actions = g.buttons.filter((b) => ACTIONS.includes(b.label));
      // The back button's row holds the title beside it (checked below), not a control.
      for (const row of rowsOf(actions))
        expect.soft(row.length, `${row.join(', ')} alone at ${at}`).toBeGreaterThan(1);
      // Five in a row or three over two. Where the switch falls depends on the platform's
      // system-ui face, so the test holds every face to the shape, not to one width.
      expect.soft(rowsOf(actions).length, `action rows at ${at}`).toBeLessThanOrEqual(2);
      if (width < 900) {
        // Back shares the title's row; the actions are one row below, at their own widths,
        // ending as far from the right edge as Back starts from the left (MtgEngine#1113).
        expect
          .soft(Math.abs(back.mid - g.title.mid), `back beside title at ${at}`)
          .toBeLessThanOrEqual(1);
        expect.soft(rowsOf(actions).length, `actions in one row at ${at}`).toBe(1);
        expect
          .soft(actions[4].right, `one right edge at ${at}`)
          .toBe(g.header.right - (back.left - g.header.left));
      } else {
        // One row: back, cover, title and the five actions; or, where a wide face cannot fit
        // them, the five together on a row of their own: below 1200 at their own widths on the
        // right (MtgEngine#1113), from there from the back button's edge.
        expect.soft(rowsOf(actions).length, `actions in one row at ${at}`).toBe(1);
        if (actions[0].top !== back.top) {
          if (width < 1200)
            expect
              .soft(actions[4].right, `one right edge at ${at}`)
              .toBe(g.header.right - (back.left - g.header.left));
          else expect.soft(actions[0].left, `one left edge at ${at}`).toBe(back.left);
        }
        expect.soft(back.left).toBeLessThan(g.title.left);
      }
    }
    await resize(page, { width: 660, height: 800 });
    await page
      .locator('.detail-header')
      .screenshot({ path: info.outputPath('header-660-mouse.png') });
    await resize(page, { width: 960, height: 800 });
    await page
      .locator('.detail-header')
      .screenshot({ path: info.outputPath('header-960-mouse.png') });
  });

  test('on a phone from 320 to 899: 44 px controls, no control alone but a full-width Add cards', async ({
    page,
    context,
  }) => {
    test.skip(test.info().project.name !== 'se-375', 'a finger: 44 px controls');
    await openRoute(page, context, route);
    for (const width of WIDTHS(320, 880)) {
      await resize(page, { width, height: 800 });
      const g = await headerGeometry(page);
      const at = `${width}px`;
      expect(g.docOverflow, at).toBe(0);
      const back = g.buttons.find((b) => b.label === 'Collections')!;
      for (const b of g.buttons) {
        expect.soft(b.height, `${b.label} at ${at}`).toBe(44);
        expect.soft(b.left, `${b.label} inside at ${at}`).toBeGreaterThanOrEqual(back.left);
        expect.soft(b.right, `${b.label} inside at ${at}`).toBeLessThanOrEqual(width - back.left);
      }
      const actions = g.buttons.filter((b) => ACTIONS.includes(b.label));
      // No control alone, except where a wide system face cannot fit three buttons across
      // even without icons (320 px in CI's Linux face; Segoe UI and Roboto fit): then the
      // layout is two by two and Add cards spans the whole last row.
      for (const row of rowsOf(actions)) {
        if (row.length > 1) continue;
        expect.soft(row, `${row.join(', ')} alone at ${at}`).toEqual(['Add cards']);
        const add = actions.find((a) => a.label === 'Add cards')!;
        expect
          .soft([add.left, add.right], `Add cards spans at ${at}`)
          .toEqual([back.left, Math.max(...actions.map((a) => a.right))]);
      }
      expect
        .soft(Math.abs(back.mid - g.title.mid), `back beside title at ${at}`)
        .toBeLessThanOrEqual(1);
    }
  });

  test('at the largest text on a phone, only Add cards may take a row, and only across all of it', async ({
    page,
    context,
  }) => {
    test.skip(test.info().project.name !== 'se-375', 'the phone floor');
    await openRoute(page, context, route);
    await textScale(page, 1.6);
    for (const width of WIDTHS(320, 880)) {
      await resize(page, { width, height: 800 });
      const g = await headerGeometry(page);
      expect(g.docOverflow).toBe(0);
      const actions = g.buttons.filter((b) => ACTIONS.includes(b.label));
      const first = actions[0];
      for (const row of rowsOf(actions)) {
        if (row.length > 1) continue;
        expect.soft(row, `alone at ${width}px`).toEqual(['Add cards']);
        const add = actions.find((a) => a.label === 'Add cards')!;
        const widest = Math.max(...actions.map((a) => a.right));
        expect
          .soft([add.left, add.right], `Add cards spans at ${width}px`)
          .toEqual([first.left, widest]);
      }
    }
  });
});

// MtgEngine#487: from 900 px the actions share the title's row only while the title column
// keeps 20rem at the current text size; until then they take a row of their own, as below
// 900. The row is top-aligned, so the way back sits on the title's first line, not beside the
// middle of a tall column. Swept in DejaVu Sans, the face CI draws, at 100, 160 and 200% text.
test.describe('binder header from 900 to 1280 (MtgEngine#487)', () => {
  test.beforeEach(({ page }, info) => {
    test.skip(info.project.name !== 'desktop-1280', 'widths are set per step');
    return answerDetail(page);
  });

  const dejaVu = async (page: Page, scale: TextScale) => {
    await fonts(page, 'dejavu');
    await textScale(page, scale);
    return page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize));
  };

  /** The title row's parts, unrounded: the controls' boxes and the name's first line box. */
  const titleRow = (page: Page) =>
    page.evaluate(() => {
      const box = (sel: string) => {
        const r = document.querySelector(`app-collection-detail .detail-header ${sel}`)!;
        const b = r.getBoundingClientRect();
        return { top: b.top, left: b.left, right: b.right, bottom: b.bottom, width: b.width };
      };
      const name = document.querySelector('app-collection-detail .detail-header h1')!;
      const line = parseFloat(getComputedStyle(name).lineHeight);
      const meta = document.querySelector('app-collection-detail .tools-meta')!;
      const lines = line + parseFloat(getComputedStyle(meta).lineHeight);
      const actions = box('.header-actions');
      const cover = box('.header-cover');
      // The token, not the back button: at 200% text its label makes it 1.2 px taller.
      const ctl = parseFloat(
        getComputedStyle(document.documentElement).getPropertyValue('--ctl-h'),
      );
      return {
        back: box('.back-btn'),
        cover,
        column: box('.header-center'),
        actions,
        // The middle of the block: the name's first line and the line under it (MtgEngine#1022).
        lineMid: name.getBoundingClientRect().top + lines / 2,
        // How far the controls step down to reach it.
        step: (Math.max(cover.bottom - cover.top, lines) - ctl) / 2,
        gap: parseFloat(getComputedStyle(name.closest('.detail-header')!).columnGap),
      };
    });

  // The cap on the title column (`--title-lead`, styles/_workspace-responsive) is the room the
  // back button and the cover take on the row. It counts the back button's label as 6.5rem
  // and everything else from the controls' own tokens, so the rest of the room must match
  // what the page draws exactly: a cover or back button that changes size fails here, not
  // later as a title pushed under them.
  test('counts the back button and the cover into the title column cap at every text size', async ({
    page,
    context,
  }) => {
    await page.route(`**/api/collections/${BINDER}/query`, (r) =>
      r.fulfill({ json: { ...JSON.parse(detail), coverUri: COVER_ART } }),
    );
    await openRoute(page, context, route);
    await resize(page, { width: 1000, height: 800 });
    for (const scale of [1, 1.6, 2] as const) {
      const remPx = await dejaVu(page, scale);
      const at = `${scale * 100}% text`;
      const row = await titleRow(page);
      const m = await page.evaluate(() => {
        const back = document.querySelector('app-collection-detail .back-btn')!;
        const label = document.createRange();
        label.selectNodeContents(back);
        const probe = document.createElement('div');
        probe.style.width = 'var(--title-lead)';
        document.querySelector('app-collection-detail .header-center')!.append(probe);
        const lead = probe.getBoundingClientRect().width;
        probe.remove();
        return { label: label.getBoundingClientRect().width, lead };
      });
      const drawn = row.column.left - row.back.left;
      expect(m.label, `the back label inside its 6.5rem at ${at}`).toBeLessThanOrEqual(6.5 * remPx);
      expect(m.lead - 6.5 * remPx, `the room but the label at ${at}`).toBeCloseTo(
        drawn - m.label,
        0,
      );
    }
  });

  const NAMES = {
    short: 'Travel binder',
    '60-character': 'Trade-night-rares-and-foils-from-the-blue-box-second-shelf-x',
  };
  for (const [kind, name] of Object.entries(NAMES)) {
    test(`gives the title column 20rem before the actions join its row, ${kind} name`, async ({
      page,
      context,
    }) => {
      const binder = {
        ...JSON.parse(detail),
        name,
        description: 'Trade night • rare and foil cards only',
        coverUri: COVER_ART,
        pageData: {
          ...JSON.parse(detail).pageData,
          valuation: { value: 245.84, priced: 9998, copies: 9999 },
        },
      };
      await page.route(`**/api/collections/${BINDER}/query`, (r) => r.fulfill({ json: binder }));
      await openRoute(page, context, route);
      for (const scale of [1, 1.6, 2] as const) {
        const remPx = await dejaVu(page, scale);
        let previous = 0;
        for (const width of WIDTHS(900, 1280)) {
          await resize(page, { width, height: 800 });
          const g = await headerGeometry(page);
          const row = await titleRow(page);
          const at = `${width}px at ${scale * 100}% text`;
          expect.soft(g.docOverflow, at).toBe(0);
          const back = g.buttons.find((b) => b.label === 'Collections')!;
          const actions = g.buttons.filter((b) => ACTIONS.includes(b.label));
          // One row, or (MtgEngine#603) where the five are wider than the header, three over
          // two, as below 900 px.
          const rows = rowsOf(actions);
          if (rows.length > 1)
            expect
              .soft(rows, `actions in one row, or three over two at ${at}`)
              .toEqual([ACTIONS.slice(0, 3), ACTIONS.slice(3)]);
          // The title stays beside the cover, never under it (leaving back and cover alone
          // on a row).
          expect
            .soft(row.column.left, `title beside the cover at ${at}`)
            .toBeGreaterThan(row.cover.right);
          // Back, cover and (on the title's row) the actions share the middle of the name's
          // first line, at small text, where the controls are taller, and at large text,
          // where the line is. Within 1 px: at 200% text the back label's own line box makes
          // the button 1.2 px taller than --ctl-h, so its middle sits 0.6 px lower.
          const offLine = (b: { top: number; bottom: number }) =>
            Math.abs((b.top + b.bottom) / 2 - row.lineMid);
          expect.soft(offLine(row.back), `back on the first line at ${at}`).toBeLessThanOrEqual(1);
          expect
            .soft(offLine(row.cover), `cover on the first line at ${at}`)
            .toBeLessThanOrEqual(1);
          if (actions[0].top < back.bottom) {
            expect
              .soft(row.column.right - row.column.left, `title column beside the actions at ${at}`)
              .toBeGreaterThanOrEqual(20 * remPx - 1);
            expect
              .soft(offLine(row.actions), `actions on the first line at ${at}`)
              .toBeLessThanOrEqual(1);
          } else {
            // Below 1200 at normal text the row ends on the right (MtgEngine#1113).
            if (width < 1200 && scale === 1)
              expect
                .soft(actions[4].right, `one right edge at ${at}`)
                .toBeCloseTo(g.header.right - (back.left - g.header.left), 0);
            else expect.soft(actions[0].left, `one left edge at ${at}`).toBe(back.left);
            // A row of their own keeps the header's gap above it, or at large text the step
            // down to the block's middle where that is more.
            expect
              .soft(row.actions.top - row.column.bottom, `gap above the actions at ${at}`)
              .toBeCloseTo(Math.max(row.gap, row.step), 0);
          }
          if (previous)
            expect
              .soft(g.header.height / previous, `header height step at ${at}`)
              .toBeLessThanOrEqual(2);
          previous = g.header.height;
        }
      }
    });
  }
});

// MtgEngine#603: at 200% text the five actions are wider than the header's content box from
// 900 px, and each is `flex: 1 0 auto`, so the row ran past the right edge (Add cards, last in
// the row, was cut). Swept from 880 to 1280 px in 20 px steps, in DejaVu Sans, at 100, 160 and
// 200% text: every action ends inside the header's content box, nothing is clipped, and the
// five are one row or three over two, as below 900 px, never one alone on a row.
test.describe('binder header actions fit from 880 to 1280 (MtgEngine#603)', () => {
  test.beforeEach(({ page }, info) => {
    test.skip(info.project.name !== 'desktop-1280', 'a mouse: widths are set per step');
    return answerDetail(page);
  });

  test('every action ends inside the header at 100, 160 and 200% text', async ({
    page,
    context,
  }) => {
    await fonts(page, 'dejavu');
    await openRoute(page, context, route);
    await sweep(page, {
      widths: WIDTHS(880, 1280),
      scales: [1, 1.6, 2],
      height: 800,
      each: async ({ where }) => {
        const m = await page.evaluate((labels) => {
          const header = document.querySelector('app-collection-detail .detail-header')!;
          const h = header.getBoundingClientRect();
          const inner = h.right - parseFloat(getComputedStyle(header).paddingRight);
          const actions = Array.from(
            document.querySelectorAll<HTMLElement>(
              'app-collection-detail .detail-header .header-actions > button',
            ),
          )
            .map((b) => ({
              label: b.textContent!.replace(/\s+/g, ' ').trim(),
              ...b.getBoundingClientRect().toJSON(),
            }))
            .filter((b) => labels.includes(b.label));
          return { inner, actions };
        }, ACTIONS);
        expect(
          m.actions.map((a) => a.label),
          `all five actions at ${where}`,
        ).toEqual(ACTIONS);
        for (const a of m.actions)
          expect
            .soft(a.right, `${a.label} ends inside the header's content box at ${where}`)
            .toBeLessThanOrEqual(m.inner + 0.5);
        const rows = rowsOf(m.actions);
        if (rows.length > 1)
          expect
            .soft(rows, `one row, or three over two, never one alone at ${where}`)
            .toEqual([ACTIONS.slice(0, 3), ACTIONS.slice(3)]);
        await noClippedControls(page, 'app-collection-detail .detail-header', {
          where,
          skip: ['.header-cover'],
        });
        await noHorizontalScroll(page, where, true);
        await capture(
          page,
          `header-${where}`,
          page.locator('app-collection-detail .detail-header'),
        );
      },
    });
  });
});

test.describe('binder title (MtgEngine#431)', () => {
  test.beforeEach(({ page }) => answerDetail(page));
  // The longest name the API accepts (CreateCollectionRequest: 200 characters), in capitals so
  // it still needs more than three lines of the 19 px title on a desktop (MtgEngine#1022).
  const LONG = 'A LIBRARY OF VERY LONG BINDER NAMES FOR TRADE NIGHT '.repeat(4).slice(0, 200);

  for (const [project, width, height] of [
    ['se-375', 375, 667],
    ['se-375', 320, 568],
    ['se-375', 414, 896],
    ['desktop-1280', 1280, 800],
  ] as const) {
    for (const scale of [1, 1.6] as const) {
      test(`cuts a long name at three lines with an ellipsis and offers it in full, ${width}px at ${scale}x text`, async ({
        page,
        context,
      }, info) => {
        test.skip(info.project.name !== project, project);
        await resize(page, { width, height });
        const binder = { ...JSON.parse(detail), name: LONG };
        await page.route(`**/api/collections/${BINDER}/query`, (r) => r.fulfill({ json: binder }));
        await openRoute(page, context, route);
        await textScale(page, scale);
        const title = page.locator('.detail-header h1');
        const lines = () =>
          title.evaluate((el) => {
            const s = getComputedStyle(el);
            return {
              shown: Math.round(el.clientHeight / parseFloat(s.lineHeight)),
              cut: el.scrollHeight > el.clientHeight + 1,
              ellipsis: s.webkitLineClamp,
            };
          });
        expect(await lines()).toEqual({ shown: 3, cut: true, ellipsis: '3' });
        const more = page.getByRole('button', { name: 'Show full name' });
        await expect(more).toHaveAttribute('aria-expanded', 'false');
        // It reads like the header's other labels (MtgEngine#366): the control label in
        // sentence case, as tall as the other header controls (#429).
        const look = await more.evaluate((b) => {
          const s = getComputedStyle(b);
          const back = document.querySelector('.back-btn')!.getBoundingClientRect().height;
          return {
            transform: s.textTransform,
            weight: s.fontWeight,
            size: s.fontSize,
            backSize: getComputedStyle(document.querySelector('.back-btn')!).fontSize,
            // At least --ctl-h; two lines in a phone's title column at 160% (MtgEngine#486).
            height: b.getBoundingClientRect().height === back || innerWidth < 640,
            tall: b.getBoundingClientRect().height >= back,
          };
        });
        expect(look).toEqual({
          transform: 'none',
          weight: '600',
          size: look.backSize,
          backSize: look.backSize,
          height: true,
          tall: true,
        });
        await more.click();
        expect((await lines()).cut).toBe(false);
        await expect(page.getByRole('button', { name: 'Show less' })).toHaveAttribute(
          'aria-expanded',
          'true',
        );
        expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(
          0,
        );
        await page
          .locator('.detail-header')
          .screenshot({ path: info.outputPath(`title-${width}-${scale}.png`) });
      });
    }
  }

  test('is not a Tab stop, and a name that fits offers no toggle', async ({
    page,
    context,
  }, info) => {
    test.skip(info.project.name !== 'desktop-1280', 'keyboard');
    await page.route(`**/api/collections/${BINDER}/query`, (r) =>
      r.fulfill({ json: { ...JSON.parse(detail), coverUri: COVER_ART } }),
    );
    await openRoute(page, context, route);
    await expect(page.getByRole('button', { name: 'Show full name' })).toHaveCount(0);
    await page.locator('.back-btn').focus();
    const walk: string[] = [];
    for (let i = 0; i < 4; i++) {
      await page.keyboard.press('Tab');
      walk.push(
        await page.evaluate(() => {
          const e = document.activeElement!;
          const s = getComputedStyle(e);
          return `${e.tagName} ${e.getAttribute('aria-label') ?? e.textContent!.trim()} ${s.outlineStyle} ${s.outlineWidth}`;
        }),
      );
    }
    expect(walk).toEqual([
      'BUTTON Change cover image solid 2px',
      'BUTTON Hide collection value solid 2px',
      'BUTTON Insights solid 2px',
      'BUTTON Import solid 2px',
    ]);
  });

  test('never leaves one word alone on the last line of the description', async ({
    page,
    context,
  }, info) => {
    test.skip(info.project.name !== 'desktop-1280', 'widths are set per step');
    const binder = {
      ...JSON.parse(detail),
      description:
        'Trade night, rare and foil cards kept in the blue box on the second shelf of the cabinet by the door',
    };
    await page.route(`**/api/collections/${BINDER}/query`, (r) => r.fulfill({ json: binder }));
    await openRoute(page, context, route);
    for (const width of WIDTHS(320, 1280)) {
      await resize(page, { width, height: 800 });
      const lastLine = await page.locator('.header-desc').evaluate((el) => {
        const text = el.firstChild!;
        const words: { top: number }[] = [];
        const re = /\S+/g;
        let m: RegExpExecArray | null;
        while ((m = re.exec(text.textContent!))) {
          const r = document.createRange();
          r.setStart(text, m.index);
          r.setEnd(text, m.index + m[0].length);
          words.push({ top: Math.round(r.getBoundingClientRect().top) });
        }
        const tops = [...new Set(words.map((w) => w.top))];
        return { lines: tops.length, last: words.filter((w) => w.top === tops.at(-1)).length };
      });
      if (lastLine.lines > 1)
        expect.soft(lastLine.last, `last line at ${width}px`).toBeGreaterThan(1);
    }
  });
});

test('Export menu and the collection list tile menu share one surface and motion (MtgEngine#433)', async ({
  page,
  context,
}, info) => {
  test.skip(!['desktop-1280', 'se-375'].includes(info.project.name), 'both control sizes');
  await answerDetail(page);
  const look = (selector: string) =>
    page.locator(selector).evaluate((el) => {
      const s = getComputedStyle(el);
      return {
        radius: s.borderTopLeftRadius,
        background: s.backgroundColor,
        border: `${s.borderTopWidth} ${s.borderTopStyle} ${s.borderTopColor}`,
        shadow: s.boxShadow,
        animation: `${s.animationName.replace(/^.*_/, '')} ${s.animationDuration} ${s.animationTimingFunction}`,
        item: (() => {
          const i = getComputedStyle(el.querySelector('[role="menuitem"], .menu-item')!);
          return `${i.paddingLeft} ${i.paddingRight} ${i.fontSize} ${i.minHeight}`;
        })(),
      };
    });
  await openRoute(page, context, route);
  await page.getByRole('button', { name: 'Export' }).click();
  const exportLook = await look('.export-menu');
  expect(exportLook.radius).toBe('8px');
  expect(exportLook.animation).toBe('ctl-popover-in 0.15s cubic-bezier(0.23, 1, 0.32, 1)');
  await page.keyboard.press('Escape');

  const list = { id: 'collection', path: '/collection', ready: '.collection-card', signedIn: true };
  await openRoute(page, context, list);
  await page.locator('.collection-card .menu-btn').first().click();
  expect(await look('.tile-menu')).toEqual(exportLook);
});

// MtgEngine#1022: the name and the one line under it are a block beside the cover, on the back
// button's centre line, and the eye is a bare 16 px icon with a full-size hit area.
test.describe('binder header block (MtgEngine#1022)', () => {
  test.beforeEach(async ({ page }, info) => {
    test.skip(!['se-375', 'desktop-1280'].includes(info.project.name), 'one of each pointer');
    await answerDetail(page);
    await page.route('**/value-history*', (r) => r.fulfill({ json: [] }));
  });

  const binderWith = (page: Page, over: object) =>
    page.route(`**/api/collections/${BINDER}/query`, (r) =>
      r.fulfill({ json: { ...JSON.parse(detail), name: 'Travel binder', ...over } }),
    );

  /** Unrounded boxes of the header's parts, and how far each is from the block's middle. */
  const block = (page: Page) =>
    page.evaluate(() => {
      const header = document.querySelector('app-collection-detail .detail-header')!;
      const box = (sel: string) => {
        const el = header.querySelector(sel);
        if (!el || !el.getClientRects().length) return null;
        const r = el.getBoundingClientRect();
        return {
          top: r.top,
          bottom: r.bottom,
          left: r.left,
          right: r.right,
          width: r.width,
          height: r.height,
          mid: r.top + r.height / 2,
        };
      };
      const name = box('h1')!;
      const line = box('.tools-meta')!;
      return {
        name,
        line,
        mid: (name.top + line.bottom) / 2,
        back: box('.back-btn')!,
        cover: box('.header-cover'),
        action: box('.header-actions > button')!,
        eye: box('.value-toggle')!,
        header: header.getBoundingClientRect().height,
        nameFont: getComputedStyle(header.querySelector('h1')!).fontSize,
        lineFont: getComputedStyle(header.querySelector('.tools-meta')!).fontSize,
      };
    });

  test('makes the cover as high as the two lines and puts everything on one centre line', async ({
    page,
    context,
  }, info) => {
    const touch = info.project.use.hasTouch === true;
    const pageData = JSON.parse(detail).pageData;
    // The whole line, unpriced count included, is one line at 375 px in a phone's own face. CI
    // draws DejaVu Sans, 18% wider, which needs 412 px; the wrapped line has its own test below.
    if (touch) await resize(page, { width: 412, height: 667 });
    await binderWith(page, {
      coverUri: COVER_ART,
      description: null,
      pageData: { ...pageData, valuation: { value: 63.79, priced: 24, copies: 26 } },
    });
    await openRoute(page, context, route);
    const b = await block(page);
    const size = touch ? 44 : 48;
    expect([b.cover!.width, b.cover!.height]).toEqual([size, size]);
    expect(b.back.height).toBe(touch ? 44 : 36);
    if (touch) expect(b.back.width, 'an arrow alone on a phone').toBe(44);
    await expect(page.getByRole('button', { name: 'Collections' })).toBeVisible();
    const space = touch ? 8 : 12;
    expect(b.cover!.left - b.back.right).toBe(space);
    expect(b.name.left - b.cover!.right).toBe(space);
    expect([b.nameFont, b.lineFont]).toEqual(touch ? ['18px', '12px'] : ['19px', '13px']);
    expect(b.name.height).toBeCloseTo(26, 0);
    expect(b.line.height).toBeCloseTo(20, 0);
    expect(b.line.top - b.name.bottom, 'one block').toBeCloseTo(0, 0);
    expect(Math.abs(b.back.mid - b.mid), 'back on the centre line').toBeLessThanOrEqual(0.5);
    expect(Math.abs(b.cover!.mid - b.mid), 'cover on the centre line').toBeLessThanOrEqual(0.5);
    if (!touch) {
      expect(Math.abs(b.action.mid - b.mid), 'actions on the centre line').toBeLessThanOrEqual(0.5);
      expect(b.header, '16 px, the cover, 16 px and the border').toBeCloseTo(81, 0);
    }
  });

  test('keeps the block centred when the unpriced count wraps under the value', async ({
    page,
    context,
  }) => {
    // A value too long for the line at 375 px.
    await resize(page, { width: 375, height: 667 });
    const pageData = JSON.parse(detail).pageData;
    await binderWith(page, {
      coverUri: COVER_ART,
      description: null,
      pageData: { ...pageData, valuation: { value: 12345.67, priced: 12000, copies: 12480 } },
    });
    await openRoute(page, context, route);
    await expect(page.locator('.tools-meta .meta-part').last()).toHaveText('480 without a price');
    const b = await block(page);
    expect(b.line.height, 'the line wrapped').toBeGreaterThan(30);
    expect(Math.abs(b.back.mid - b.mid), 'back on the centre line').toBeLessThanOrEqual(0.5);
    expect(Math.abs(b.cover!.mid - b.mid), 'cover on the centre line').toBeLessThanOrEqual(1);
  });

  for (const [width, height] of [
    [320, 568],
    [667, 375],
  ] as const) {
    test(`centres back and cover on the block at ${width}x${height}`, async ({
      page,
      context,
    }, info) => {
      test.skip(info.project.use.hasTouch !== true, 'a phone size');
      await binderWith(page, { coverUri: COVER_ART, description: null });
      await resize(page, { width, height });
      await openRoute(page, context, route);
      const b = await block(page);
      expect(Math.abs(b.back.mid - b.mid), 'back on the centre line').toBeLessThanOrEqual(1);
      expect(Math.abs(b.cover!.mid - b.mid), 'cover on the centre line').toBeLessThanOrEqual(1);
    });
  }

  test('keeps back and cover on one centre line at 200% text on a phone', async ({
    page,
    context,
  }, info) => {
    test.skip(info.project.use.hasTouch !== true, 'a phone size');
    await binderWith(page, { coverUri: COVER_ART, description: null });
    await openRoute(page, context, route);
    await textScale(page, 2);
    const b = await block(page);
    // The name and its line take the row under the two buttons (MtgEngine#550).
    expect(Math.abs(b.back.mid - b.cover!.mid)).toBeLessThanOrEqual(0.5);
    expect(b.name.top).toBeGreaterThanOrEqual(b.cover!.bottom);
    expect(b.line.top - b.name.bottom, 'one block').toBeCloseTo(0, 0);
  });

  test('draws a dashed "set one" box where there is no cover, centred like the art', async ({
    page,
    context,
  }, info) => {
    const size = info.project.use.hasTouch ? 44 : 48;
    await binderWith(page, { coverUri: null, description: null });
    await openRoute(page, context, route);
    const set = page.getByRole('button', { name: 'Set a cover image' });
    await expect(set).toHaveCSS('border-top-style', 'dashed');
    await expect(set.locator('.header-cover-placeholder .bi-pencil')).toBeVisible();
    const b = await block(page);
    expect([b.cover!.width, b.cover!.height]).toEqual([size, size]);
    expect(Math.abs(b.back.mid - b.mid)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(b.cover!.mid - b.mid)).toBeLessThanOrEqual(0.5);
    await set.click();
    await expect(page.getByRole('dialog')).toBeVisible();
  });

  test('opens the cover picker from the art', async ({ page, context }) => {
    await binderWith(page, { coverUri: COVER_ART });
    await openRoute(page, context, route);
    await page.getByRole('button', { name: 'Change cover image' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
  });

  test('keeps "Show full name" and the eye apart', async ({ page, context }, info) => {
    const hit = info.project.use.hasTouch ? 44 : 36;
    await binderWith(page, { coverUri: COVER_ART, name: 'A very long binder name '.repeat(8) });
    await openRoute(page, context, route);
    const toggle = page.getByRole('button', { name: 'Show full name' });
    const full = (await toggle.boundingBox())!;
    const b = await block(page);
    expect(full.height).toBeGreaterThanOrEqual(hit);
    // The eye's hit area is `hit` square around the icon.
    expect(b.eye.mid - hit / 2 - (full.y + full.height)).toBeGreaterThanOrEqual(0);
  });

  // The plain binder: no description and every copy priced, opened with nothing known of it.
  // Either one adds a line, so the loading header keeps no room for it. The list answers
  // empty: since MtgEngine#1194 the loading header draws what a list row says.
  test('keeps the binder name and board in place while loading', async ({ page, context }) => {
    const { pageData } = JSON.parse(detail);
    const { valuation } = pageData;
    await page.route('**/api/collections', (r) => r.fulfill({ json: [] }));
    await binderWith(page, {
      description: null,
      pageData: { ...pageData, valuation: { ...valuation, priced: valuation.copies } },
    });
    await openRoute(page, context, route);
    const position = () =>
      page.evaluate(() => {
        const box = (sel: string) =>
          document.querySelector(`app-collection-detail ${sel}`)!.getBoundingClientRect();
        return [
          box('.header-name').x,
          box('.header-name').y,
          box('.back-btn').y,
          box('.detail-body').top,
        ];
      });
    const loaded = await position();
    // Held for good: a reload stays on the loading header.
    await page.route(`**/api/collections/${BINDER}/query`, () => {});
    await page.reload();
    await page.locator('.header-name.is-loading').waitFor();
    await page.evaluate(() => document.fonts.ready);
    expect(await position()).toEqual(loaded);
  });

  for (const hidden of [false, true]) {
    test(`draws the eye bare, with a full-size hit area that covers no other control${
      hidden ? ', with the value hidden' : ''
    }`, async ({ page, context }, info) => {
      await eyeIsBare(page, context, info.project.use.hasTouch === true ? 44 : 36, hidden);
    });
  }

  async function eyeIsBare(page: Page, context: BrowserContext, hit: number, hidden: boolean) {
    await binderWith(page, { coverUri: COVER_ART });
    await openRoute(page, context, route);
    const eye = page.locator('.value-toggle');
    if (hidden) {
      await eye.click();
      await expect(page.locator('.tools-meta')).toContainText('Value hidden');
      await eye.blur();
      await page.mouse.move(1, 1);
    }
    await expect(eye).toHaveAccessibleName(`${hidden ? 'Show' : 'Hide'} collection value`);
    // 2 px of clear space between the words and the ring, which reaches 4 px past the icon.
    const space = await eye.evaluate((el) => {
      const words = el.parentElement!.querySelector('strong')!.getBoundingClientRect();
      return el.getBoundingClientRect().left - words.right;
    });
    expect(space - 4).toBeGreaterThanOrEqual(2);
    const look = () =>
      eye.evaluate((el) => {
        const s = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        return {
          size: [r.width, r.height],
          border: s.borderTopWidth,
          fill: s.backgroundColor,
          outline: `${s.outlineStyle} ${s.outlineWidth}`,
          transform: s.transform,
        };
      });
    expect(await look()).toMatchObject({
      size: [16, 16],
      border: '0px',
      fill: 'rgba(0, 0, 0, 0)',
    });
    const reach = await eye.evaluate((el, size) => {
      const r = el.getBoundingClientRect();
      const x = r.left + r.width / 2;
      const y = r.top + r.height / 2;
      const hits = (dx: number, dy: number) =>
        el.contains(document.elementFromPoint(x + dx, y + dy));
      const far = size / 2 - 1;
      const past = size / 2 + 1;
      const others = Array.from(
        document.querySelectorAll('app-collection-detail .detail-header button'),
      ).filter((b) => b !== el && b.getClientRects().length > 0);
      return {
        inside: [hits(-far, 0), hits(far, 0), hits(0, -far), hits(0, far)],
        outside: [hits(-past, 0), hits(past, 0), hits(0, -past), hits(0, past)],
        over: others
          .filter((b) => {
            const o = b.getBoundingClientRect();
            return (
              o.left < x + size / 2 &&
              o.right > x - size / 2 &&
              o.top < y + size / 2 &&
              o.bottom > y - size / 2
            );
          })
          .map((b) => b.textContent!.trim()),
      };
    }, hit);
    expect(reach).toEqual({
      inside: [true, true, true, true],
      outside: [false, false, false, false],
      over: [],
    });
    // Keyboard: the ring. Mouse: a press shrinks it.
    await page.locator('.header-cover').focus();
    await page.keyboard.press('Tab');
    await expect(eye).toBeFocused();
    expect((await look()).outline).toBe('solid 2px');
    await eye.hover();
    await page.mouse.down();
    await expect.poll(async () => (await look()).transform).not.toBe('none');
    await page.mouse.up();
  }
});
