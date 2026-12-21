import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { openSerraAngel } from './support/serra-angel';
import { settle } from './support/settle';
import { resize } from './support/sweep';

const ORACLE = '4b7ac066-e5c7-43e6-9e7e-2739b24a905d';

/**
 * Opens Serra Angel with data on every tab: a ruling, a history entry, community usage (or a
 * failed first fetch of it) and a price history chart.
 */
async function openFilled(page: Page, context: BrowserContext, community = 'loaded') {
  await page.route('**/api/cards/*/rulings', (r) =>
    r.fulfill({
      json: [
        {
          source: 'wotc',
          publishedAt: '2024-11-08',
          comment: 'Vigilance means attacking does not cause it to tap.',
        },
      ],
    }),
  );
  await page.route('**/api/cards/*/history*', (r) =>
    r.fulfill({
      json: [
        {
          id: 'h1',
          eventType: 'Added',
          collectionId: 'c1',
          collectionName: 'Binder',
          isDeck: false,
          board: 'main',
          scryfallId: null,
          setCode: 'fdn',
          quantityDelta: 1,
          quantityFoilDelta: 0,
          quantityAfter: 1,
          quantityFoilAfter: 0,
          counterpartCollectionId: null,
          counterpartCollectionName: null,
          priceUsd: 0.25,
          createdAt: '2026-11-02T15:04:00Z',
        },
      ],
    }),
  );
  let fail = community === 'failed';
  await page.route('**/api/explore/cards/*', (r) => {
    if (fail) {
      fail = false;
      return r.fulfill({ status: 503, json: {} });
    }
    const commander = { oracleId: 'c0ffee00-0000-4000-8000-000000000001', name: 'Lathiel' };
    return r.fulfill({
      json: {
        charts: [],
        hasPage: true,
        source: 'EDHREC',
        fetchedAt: '2026-12-01T00:00:00Z',
        kind: 'card',
        subject: { oracleId: ORACLE, name: 'Serra Angel' },
        variant: '',
        deckCount: 41234,
        potentialDecks: 900000,
        rank: null,
        salt: null,
        sections: [],
        variants: [],
        similar: [],
        commanders: [
          {
            kind: 'commander',
            name: commander.name,
            card: commander,
            synergy: null,
            decks: 1520,
            potential: null,
            inclusion: null,
            trend: null,
            quantity: 1,
          },
        ],
      },
    });
  });
  await openSerraAngel(page, context);
  // After the helper's own empty answer, so this one wins; it is asked for on the Prices tab.
  await page.route('**/api/cards/printings/*/price-history*', (r) =>
    r.fulfill({
      json: ['2026-11-01', '2026-11-15', '2026-12-01'].map((date, i) => ({
        date,
        usd: 0.2 + i * 0.01,
        usdFoil: null,
        usdEtched: null,
        eur: 0.25,
        eurFoil: null,
        tix: null,
      })),
    }),
  );
}

/** Every visible text in the modal under the 12 px floor, named by its element. */
function textUnderFloor(modal: Locator): Promise<string[]> {
  return modal.evaluate((root) => {
    const found: string[] = [];
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const text = n.textContent!.trim();
      const el = n.parentElement!;
      const s = getComputedStyle(el);
      if (!text || !el.getClientRects().length || s.visibility === 'hidden') continue;
      const size = parseFloat(s.fontSize);
      const name = el.getAttribute('class')?.split(' ')[0] || el.localName;
      if (size < 11.99) found.push(`${name} "${text.slice(0, 24)}" ${size}px`);
    }
    return found;
  });
}

/** The control height token where the element sits: 36 px with a mouse, 44 px on touch. */
const ctlH = (target: Locator) =>
  target.evaluate((e) => parseFloat(getComputedStyle(e).getPropertyValue('--ctl-h')));

async function setTextScale(page: Page, scale: number) {
  await page.evaluate(
    (s) => document.documentElement.style.setProperty('--text-scale', String(s)),
    scale,
  );
}

// MtgEngine#556: every text in the card modal, on every tab, is at the 12 px type floor or
// above, with every tab holding data, the price history as a chart and as a table, the
// Finish menu open, and the Community section loaded.
for (const scale of [1, 2]) {
  test(`no text in the card modal is under 12 px at ${scale * 100}% text`, async ({
    page,
    context,
  }) => {
    await openFilled(page, context);
    await setTextScale(page, scale);
    const modal = page.locator('.card-modal');
    await expect(modal.locator('app-card-community small').first()).toBeVisible();
    const under: string[] = [];
    for (const name of (await modal.getByRole('tab').allInnerTexts()).map((t) => t.trim())) {
      await modal.getByRole('tab', { name, exact: true }).click();
      if (name === 'Rulings') await expect(modal.locator('.modal-ruling')).toHaveCount(1);
      if (name === 'History') await expect(modal.locator('.history-row')).toHaveCount(1);
      if (name === 'Prices')
        await expect(modal.locator('.chart-axis-text text').first()).toBeVisible();
      under.push(...(await textUnderFloor(modal)));
    }
    expect.soft([...new Set(under)], 'every tab').toEqual([]);
    // The Prices tab's other states: the history as a table, and the Finish menu open.
    await modal.getByRole('tab', { name: 'Prices', exact: true }).click();
    await modal.getByRole('button', { name: 'Show as table' }).click();
    await expect(modal.locator('.chart-table td').first()).toBeVisible();
    await modal.getByRole('combobox', { name: /Price finish/ }).click();
    // The menu is lifted to <body> while open, out of the modal's stacking context.
    const menu = page.getByRole('listbox');
    await expect(menu).toBeVisible();
    expect(
      [...(await textUnderFloor(modal)), ...(await textUnderFloor(menu))],
      'table and Finish menu',
    ).toEqual([]);
  });
}

// MtgEngine#556: the range choice is the app's segmented control, not five framed pills.
test('the price range is a segmented control with a full-height option each', async ({
  page,
  context,
}) => {
  await openFilled(page, context);
  const modal = page.locator('.card-modal');
  await modal.getByRole('tab', { name: 'Prices', exact: true }).click();
  const range = modal.getByRole('radiogroup', { name: 'Price history range' });
  const options = range.getByRole('radio');
  await expect(options).toHaveText(['7D', '30D', '90D', '1Y', 'All']);
  await expect(range.getByRole('radio', { checked: true })).toHaveText('90D');
  const thumb = range.locator('.ctl-seg-thumb');
  for (const label of ['30D', 'All']) {
    await options.filter({ hasText: label }).click();
    const pressed = range.getByRole('radio', { checked: true });
    await expect(pressed).toHaveText(label);
    await settle(page);
    // The accent thumb sits under the chosen option.
    const [t, p] = [(await thumb.boundingBox())!, (await pressed.boundingBox())!];
    expect(Math.abs(t.x - p.x), label + ' thumb x').toBeLessThan(1);
    expect(Math.abs(t.width - p.width), label + ' thumb width').toBeLessThan(1);
  }
  const h = await ctlH(range);
  for (const box of await options.evaluateAll((all) =>
    all.map((b) => b.getBoundingClientRect().height),
  ))
    expect(box).toBeGreaterThanOrEqual(h - 0.5);
});

// MtgEngine#556 review: the range is a derived row, so when its five options do not fit they
// stack, one a line, as the board switch does; they never pan (mtg-client CLAUDE.md, "Derived
// layouts reflow"). Every option shows inside the sheet and the thumb sits under the chosen one.
for (const dejaVu of [false, true]) {
  test(`the price range reflows, never pans, at 320 px with 200% text${dejaVu ? ' in DejaVu Sans' : ''}`, async ({
    page,
    context,
  }, info) => {
    test.skip(info.project.name !== 'se-375');
    if (dejaVu) await useDejaVu(page);
    await resize(page, { width: 320, height: 568 });
    await openFilled(page, context);
    await setTextScale(page, 2);
    const modal = page.locator('.card-modal');
    await modal.getByRole('tab', { name: 'Prices', exact: true }).click();
    const range = modal.getByRole('radiogroup', { name: 'Price history range' });
    await range.getByRole('radio', { name: '1Y' }).click();
    await settle(page);
    const got = await range.evaluate((g) => {
      const panel = g.closest('.modal-info-panel')!.getBoundingClientRect();
      const box = (e: Element) => e.getBoundingClientRect();
      const options = Array.from(g.querySelectorAll('button')).map(box);
      let panned = false;
      for (
        let p = g.parentElement;
        p && !p.classList.contains('modal-info-panel');
        p = p.parentElement
      )
        if (getComputedStyle(p).overflowX !== 'visible') panned = true;
      const pressed = box(g.querySelector('[aria-checked="true"]')!);
      const thumb = box(g.querySelector('.ctl-seg-thumb')!);
      return {
        panned,
        outside: options.filter((o) => o.left < panel.left - 0.5 || o.right > panel.right + 0.5)
          .length,
        thumb: [thumb.top - pressed.top, thumb.height - pressed.height, thumb.left - pressed.left],
      };
    });
    expect(got.panned, 'no scroller around the range').toBe(false);
    expect(got.outside, 'options past the sheet').toBe(0);
    for (const d of got.thumb) expect(Math.abs(d), 'thumb under 1Y').toBeLessThan(1);
  });
}

// MtgEngine#558: Finish is the shared select, at the control height and the control label
// size, growing with the text.
for (const scale of [1, 2]) {
  test(`the Finish choice is the shared select at ${scale * 100}% text`, async ({
    page,
    context,
  }) => {
    await openFilled(page, context);
    await setTextScale(page, scale);
    const modal = page.locator('.card-modal');
    await modal.getByRole('tab', { name: 'Prices', exact: true }).click();
    const finish = modal.getByRole('combobox', { name: 'Price finish: Regular' });
    const tabSize = await modal
      .getByRole('tab', { name: 'Prices', exact: true })
      .evaluate((t) => getComputedStyle(t).fontSize);
    const got = await finish.evaluate((e) => ({
      size: getComputedStyle(e).fontSize,
      height: e.getBoundingClientRect().height,
    }));
    expect(got.size).toBe(tabSize);
    expect(got.height).toBeGreaterThanOrEqual((await ctlH(finish)) - 0.5);
    // Choosing Foil reads the foil price at add, which this copy never had.
    await finish.click();
    await page.getByRole('option', { name: 'Foil', exact: true }).click();
    await expect(modal.getByRole('combobox', { name: 'Price finish: Foil' })).toBeVisible();
    await expect(modal.locator('.owned-note')).toHaveText(
      'No price was recorded when this copy was added.',
    );
  });
}

// MtgEngine#563: Community's Retry is the shared button: sentence case, no tracking, the
// control label size, the control height; and it fetches again.
test('Community Retry is the shared button and loads the usage again', async ({
  page,
  context,
}) => {
  await openFilled(page, context, 'failed');
  const modal = page.locator('.card-modal');
  const retry = modal.locator('app-card-community').getByRole('button', { name: 'Retry' });
  await expect(retry).toBeVisible();
  const tabSize = await modal
    .getByRole('tab', { name: 'Details', exact: true })
    .evaluate((t) => getComputedStyle(t).fontSize);
  const got = await retry.evaluate((e) => {
    const s = getComputedStyle(e);
    return {
      transform: s.textTransform,
      tracking: s.letterSpacing,
      size: s.fontSize,
      height: e.getBoundingClientRect().height,
    };
  });
  expect(got.transform).toBe('none');
  expect(got.tracking).toBe('normal');
  expect(got.size).toBe(tabSize);
  expect(got.height).toBeGreaterThanOrEqual((await ctlH(retry)) - 0.5);
  await retry.click();
  await expect(modal.locator('app-card-community')).toContainText('41,234 decks');
});

// MtgEngine#471: the collection's copy controls wear the control label, like every other
// button in the modal, at either text size. Since MtgEngine#636 they are the finish counter.
for (const scale of [1, 2]) {
  test(`the copy buttons wear the control label at ${scale * 100}% text`, async ({
    page,
    context,
  }) => {
    await openFilled(page, context);
    await setTextScale(page, scale);
    const modal = page.locator('.card-modal');
    const label = await modal
      .getByRole('tab', { name: 'Details', exact: true })
      .evaluate((t) => getComputedStyle(t).fontSize);
    const copies = modal.locator('app-finish-counter .fc-label, app-finish-counter .fc-add');
    await expect(copies.first()).toBeVisible();
    // The buttons transition `all` for 0.15 s, so a busy machine read the size mid-way
    // ("Normal 22.6348px" on the way to 26px).
    await settle(page);
    const sizes = await copies.evaluateAll((all) =>
      all.map((b) => `${b.textContent!.trim()} ${getComputedStyle(b).fontSize}`),
    );
    expect(sizes.length).toBeGreaterThan(1);
    for (const size of sizes) expect.soft(size).toMatch(new RegExp(` ${label}$`));
  });
}

// MtgEngine#484: at 320 px the Price now row stays one line, its label, value and change on
// one baseline, with the change at the type floor.
for (const scale of [1, 1.6]) {
  test(`the price change keeps one line at 320 px with ${scale * 100}% text`, async ({
    page,
    context,
  }, info) => {
    test.skip(info.project.name !== 'se-375');
    await resize(page, { width: 320, height: 568 });
    await openFilled(page, context);
    await setTextScale(page, scale);
    const modal = page.locator('.card-modal');
    await modal.getByRole('tab', { name: 'Prices', exact: true }).click();
    const row = modal.locator('.owned-row--delta');
    await expect(row.locator('.owned-change')).toContainText('-$0.03');
    const parts = await row.evaluate((r) =>
      ['.owned-label', '.owned-now', '.owned-change'].map((s) => {
        const e = r.querySelector(s)!;
        const range = document.createRange();
        range.selectNodeContents(e);
        const rects = Array.from(range.getClientRects()).sort((a, b) => a.top - b.top);
        // A fragment that starts below every one before it opens a line.
        let lines = 0;
        let bottom = -Infinity;
        for (const x of rects) {
          if (x.top >= bottom - 2) lines++;
          bottom = Math.max(bottom, x.bottom);
        }
        return { s, size: parseFloat(getComputedStyle(e).fontSize), bottom, lines };
      }),
    );
    for (const p of parts) expect.soft(p.lines, p.s + ' lines').toBe(1);
    expect.soft(parts[2].size, 'change size').toBeGreaterThanOrEqual(12);
    // Text boxes of one font size share a bottom when their baselines line up.
    expect
      .soft(Math.abs(parts[1].bottom - parts[2].bottom), 'value/change baseline')
      .toBeLessThan(2);
  });
}

// MtgEngine#564: the also-owned state keeps the contrast #176 gave it, from tokens: white on
// the banner over the lightest and darkest art, and the chip's edge on the raised surface.
// Under forced colours the banner keeps readable text on whatever the system draws.
test('the also-owned banner and edge keep their contrast', async ({ page, context }) => {
  await openSerraAngel(page, context);
  const chip = page.locator('.card-modal .is-also-owned');
  await expect(chip).toHaveCount(1);
  // The edge fades in from transparent (150 ms): read it settled, not at its start (#618).
  await settle(chip);
  const ratios = await chip.evaluate((li) => {
    const rgba = (c: string) => {
      const m = c.match(/[\d.]+/g)!.map(Number);
      return [m[0], m[1], m[2], m.length > 3 ? m[3] : 1];
    };
    const over = (top: number[], under: number[]) =>
      [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3]));
    const lum = (c: number[]) =>
      c
        .map((v) => v / 255)
        .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
        .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
    const ratio = (a: number[], b: number[]) => {
      const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
      return (x + 0.05) / (y + 0.05);
    };
    const banner = getComputedStyle(li.querySelector('.chip-owned-banner')!);
    const edge = getComputedStyle(li.querySelector('.chip-select')!);
    const [bg, ink] = [rgba(banner.backgroundColor), rgba(banner.color)];
    // The token resolved to rgb() through a probe: its declared value is a hex literal.
    const probe = document.body.appendChild(document.createElement('i'));
    probe.style.color = 'var(--bg-raised)';
    const raised = rgba(getComputedStyle(probe).color);
    probe.remove();
    return {
      white: ratio(over(ink, over(bg, [255, 255, 255])), over(bg, [255, 255, 255])),
      black: ratio(over(ink, over(bg, [0, 0, 0])), over(bg, [0, 0, 0])),
      edge: ratio(rgba(edge.borderTopColor).slice(0, 3), raised.slice(0, 3)),
    };
  });
  // The figures #176 fixed, to two places: 5.34:1 over white art, 7.19:1 over black.
  const two = (n: number) => Math.round(n * 100) / 100;
  expect(two(ratios.white), 'over white art').toBeGreaterThanOrEqual(5.34);
  expect(two(ratios.black), 'over black art').toBeGreaterThanOrEqual(7.19);
  // Forced colours repaint the edge and the surface in system colours, so a ratio between
  // them measures the browser, not the token: there the edge just has to be drawn.
  if (await page.evaluate(() => matchMedia('(forced-colors: active)').matches)) {
    const edge = await chip
      .locator('.chip-select')
      .evaluate((b) => [getComputedStyle(b).borderTopStyle, getComputedStyle(b).borderTopWidth]);
    expect(edge[0], 'forced-colours edge').not.toBe('none');
    expect(parseFloat(edge[1]), 'forced-colours edge width').toBeGreaterThanOrEqual(1);
  } else expect(ratios.edge, 'chip edge on --bg-raised').toBeGreaterThanOrEqual(3);
});

/**
 * Draws both font tokens in DejaVu Sans, the face CI's Linux runner falls back to, about 18%
 * wider than Segoe UI. A layout that fits in one face can overflow in the other, so the
 * overflow check runs in both.
 */
async function useDejaVu(page: Page) {
  await page.addInitScript(() => {
    const put = () => {
      const s = document.createElement('style');
      s.textContent =
        ':root{--font-body:"DejaVu Sans" !important;--font-display:"DejaVu Sans" !important}';
      document.head.appendChild(s);
    };
    if (document.head) put();
    else document.addEventListener('DOMContentLoaded', put);
  });
}

// MtgEngine#556: at 320 px and 200 % text nothing in the sheet runs past its edge, on any tab,
// in the system face and in DejaVu Sans.
for (const dejaVu of [false, true]) {
  test(`the card modal does not overflow at 320 px with 200% text${dejaVu ? ' in DejaVu Sans' : ''}`, async ({
    page,
    context,
  }, info) => {
    test.skip(info.project.name !== 'se-375');
    if (dejaVu) await useDejaVu(page);
    await resize(page, { width: 320, height: 568 });
    await openFilled(page, context);
    await setTextScale(page, 2);
    const modal = page.locator('.card-modal');
    for (const name of await modal.getByRole('tab').allInnerTexts()) {
      await modal.getByRole('tab', { name: name.trim(), exact: true }).click();
      if (name.trim() === 'Prices')
        await expect(modal.locator('.chart-axis-text text').first()).toBeVisible();
      const wide = await modal.evaluate((m) => {
        const right = m.getBoundingClientRect().right;
        // The sheet's own scrollers must not scroll sideways.
        const sheet = [
          m,
          ...Array.from(m.querySelectorAll('.modal-body, .modal-info-col, .modal-info-panel')),
        ];
        // Content inside a pan of its own (the printings strip) may run past the edge.
        const panned = (e: Element) => {
          for (let p = e.parentElement; p && p !== m; p = p.parentElement)
            if (!sheet.includes(p) && getComputedStyle(p).overflowX !== 'visible') return true;
          return false;
        };
        return [
          ...sheet
            .filter((e) => e.scrollWidth > e.clientWidth + 1)
            .map((e) => e.getAttribute('class')!.split(' ')[0] + ' scrolls sideways'),
          ...Array.from(m.querySelectorAll('*'))
            .filter((e) => {
              const r = e.getBoundingClientRect();
              return r.width && r.right > right + 1 && !panned(e);
            })
            .map((e) => e.getAttribute('class')?.split(' ')[0] || e.localName),
        ];
      });
      expect.soft(wide, name.trim()).toEqual([]);
      expect.soft(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    }
  });
}

// MtgEngine#464: after #418 the card modal's buttons, tabs and section titles were sentence
// case, while its other labels kept the old 8-12 px caps with tracking. One role now: the
// caption (`ctl-caption`, the control label at the 12 px type floor), in sentence case.

/**
 * Each label the caption role covers, the tab it shows on and how many the data draws.
 * `whole`: a key beside its value, kept on one line at any text size.
 * `capped`: over a thumb that keeps its width, so it grows only as far as the thumb holds it.
 */
const LABELS = [
  { tab: 'Details', selector: '.modal-drag-name', count: 1 },
  { tab: 'Details', selector: '.modal-mv-label', count: 1 },
  { tab: 'Details', selector: '.modal-kw-chip', count: 2 },
  { tab: 'Details', selector: '.legal-chip-label', count: 12 },
  { tab: 'Details', selector: '.chip-viewing-banner', count: 1, whole: true, capped: true },
  { tab: 'Details', selector: '.chip-owned-banner', count: 2, whole: true, capped: true },
  { tab: 'Prices', selector: '.owned-label', count: 3, whole: true },
  { tab: 'Prices', selector: '.prices-header', count: 3 },
  { tab: 'Prices', selector: '.price-cell-label', count: 2, whole: true },
];

// The collection draws no cards at a landscape phone's height, so there is none to open
// (MtgEngine#534).
test.skip(({ viewport }) => viewport!.height < 400, 'MtgEngine#534');

for (const scale of [1, 2]) {
  test(`card modal labels share the sentence-case caption at ${scale * 100}% text`, async ({
    page,
    context,
  }) => {
    await openSerraAngel(page, context);
    await page.evaluate(
      (s) => document.documentElement.style.setProperty('--text-scale', String(s)),
      scale,
    );
    const modal = page.locator('.card-modal');
    // The caption is the control label's face; a tab wears the control label.
    const face = await modal
      .getByRole('tab', { name: 'Details', exact: true })
      .evaluate((t) => getComputedStyle(t).fontFamily);
    for (const { tab, selector, count, whole, capped } of LABELS) {
      await modal.getByRole('tab', { name: tab, exact: true }).click();
      const labels = modal.locator(selector);
      await expect(labels, selector).toHaveCount(count);
      const styles = await labels.evaluateAll((all) =>
        all.map((e) => {
          const s = getComputedStyle(e);
          // Lines of text: a fragment that starts below every one before it opens a line.
          const range = document.createRange();
          range.selectNodeContents(e);
          let lines = 0;
          let bottom = -Infinity;
          for (const r of Array.from(range.getClientRects()).sort((a, b) => a.top - b.top)) {
            if (r.top >= bottom - 2) lines++;
            bottom = Math.max(bottom, r.bottom);
          }
          return {
            text: e.textContent!.trim(),
            transform: s.textTransform,
            tracking: s.letterSpacing,
            size: parseFloat(s.fontSize),
            weight: s.fontWeight,
            family: s.fontFamily,
            clipped: e.scrollWidth > e.clientWidth,
            lines,
          };
        }),
      );
      for (const style of styles) {
        const what = `${selector} "${style.text}"`;
        // Soft, so one run names every label that is off, not only the first.
        expect.soft(style.transform, what).toBe('none');
        expect.soft(style.tracking, what).toBe('normal');
        expect.soft(style.weight, what).toBe('600');
        expect.soft(style.family, what).toBe(face);
        if (whole) {
          expect.soft(style.clipped, what + ' clipped').toBe(false);
          expect.soft(style.lines, what + ' lines').toBe(1);
        }
        if (!capped) {
          expect.soft(style.size, what).toBeCloseTo(12 * scale, 1);
          continue;
        }
        // Never under the 12 px floor, and larger with larger text.
        expect.soft(style.size, what).toBeGreaterThanOrEqual(12);
        expect.soft(style.size, what).toBeLessThanOrEqual(12 * scale);
        if (scale > 1) expect.soft(style.size, what + ' grows').toBeGreaterThan(12);
      }
    }
  });
}
