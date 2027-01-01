import { type Page } from '@playwright/test';
import {
  test,
  expect,
  openRoute,
  fonts,
  sweep,
  textScale,
  ctlHeight,
  settleLayout,
  noHorizontalScroll,
  readInk,
  faintInks,
  findTextLayout,
  capture,
  resize,
  type Face,
} from './support/kit';
import decks from './fixtures/decks.json';
import commanders from './fixtures/commanders.json';

// MtgEngine#1199: the chart values stood name-left, figures-right and 12 px apart in height, the
// figures of a card took a line each, one copy read "1 copies", and the Add dialog had no main button.
const subject = commanders[0];
const NAMES = [
  'Sol Ring',
  'Arcane Signet',
  'Swords to Plowshares',
  'Smothering Tithe',
  'Okina, Temple to the Grandfathers',
];
const entry = (name: string, i: number) => ({
  name,
  kind: 'card',
  quantity: i === 0 ? 1 : i + 1,
  decks: i === 0 ? 1 : 12345 - i,
  potential: 20000,
  inclusion: 0.9 - i / 10,
  synergy: 0.4 - i / 12,
  trend: null,
  card: {
    ...subject,
    name,
    cardId: `${subject.oracleId}-${i}`,
    oracleId: `${subject.oracleId}-${i}`,
    prices: { usd: 1234.5 + i },
  },
});

const CHARTS = [
  {
    title: 'Mana curve',
    points: [
      { label: '1', value: 12 },
      { label: '2', value: 20 },
    ],
  },
  {
    title: 'Card types',
    points: [
      { label: 'Creature', value: 30 },
      { label: 'Artifact', value: 10 },
    ],
  },
];
// What a real average deck sends: many charts, not two.
const MANY_CHARTS = Array.from({ length: 7 }, (_, i) => ({
  title: `Chart ${i + 1}`,
  points: CHARTS[i % 2].points,
}));

interface Options {
  charts?: typeof CHARTS;
  commanders?: number;
}

async function open(
  page: Page,
  context: Parameters<typeof openRoute>[1],
  signedIn: boolean,
  { charts = CHARTS, commanders: count = 0 }: Options = {},
) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('**/api/explore/**', (r) =>
    r.fulfill({
      json: {
        subject,
        kind: 'average',
        variant: '',
        hasPage: true,
        fetchedAt: '2026-06-12T00:00:00Z',
        source: 'edhrec',
        sections: [{ tag: 'artifact', title: 'Artifacts', cards: NAMES.map(entry) }],
        similar: [],
        charts,
        commanders: NAMES.slice(0, count).map(entry),
        variants: [{ key: '', label: 'All decks', decks: null }],
        rank: 1,
        salt: null,
        deckCount: 12345,
        potentialDecks: null,
      },
    }),
  );
  await openRoute(page, context, {
    id: 'explore-rows',
    path: `/explore/commanders/${subject.oracleId}/average`,
    ready: '.explore-entry',
    signedIn,
  });
}

async function openValues(page: Page) {
  await page.locator('.community-charts > summary').click();
  await page.locator('.chart-values summary').click();
  await expect(page.locator('.scatter-card')).toHaveCount(NAMES.length);
}

test.beforeEach(async ({}, info) =>
  test.skip(
    !['desktop-1280', 'se-375'].includes(info.project.name),
    'One mouse and one touch project',
  ),
);

test('chart values: a name and its figures on one line, rows as high as a control', async ({
  page,
  context,
}, info) => {
  test.setTimeout(180000);
  await open(page, context, true);
  await openValues(page);
  const touch = !!info.project.use.hasTouch;
  for (const face of ['system', 'dejavu'] as Face[]) {
    await fonts(page, face);
    await sweep(page, {
      widths: [320, 375, 1280],
      scales: [1, 2],
      each: async ({ where, width, scale }) => {
        const at = `${face} ${where}`;
        const found = await page.locator('.chart-values').evaluate((root) => {
          const rows = Array.from(root.querySelectorAll('tbody tr'));
          const name = (el: Element) => {
            const range = document.createRange();
            range.selectNodeContents(el);
            return range.getBoundingClientRect();
          };
          return rows.map((row) => {
            const [first, ...figures] = Array.from(row.children);
            const a = first.getBoundingClientRect();
            return {
              height: row.getBoundingClientRect().height,
              // Figures on the name's line, and how far from the longest name's end.
              sameLine: figures.every((f) => {
                const b = f.getBoundingClientRect();
                return Math.abs((a.top + a.bottom) / 2 - (b.top + b.bottom) / 2) <= 2;
              }),
              gap: figures[0].getBoundingClientRect().left,
              textRight: name(first).right,
              // A figure and its word stay on one line.
              pairs: figures.map((f) => f.getClientRects().length === 1 && lines(f) === 1),
              count: figures.length,
            };
            function lines(el: Element) {
              const range = document.createRange();
              range.selectNodeContents(el);
              return new Set(Array.from(range.getClientRects(), (r) => Math.round(r.top))).size;
            }
          });
        });
        expect(found.length, at).toBe(NAMES.length);
        for (const row of found) {
          expect.soft(row.count, at).toBe(2);
          expect.soft(row.pairs, `${at} figure broken`).toEqual([true, true]);
        }
        if (scale === 1 && width >= 375) {
          const control = ctlHeight(touch, width);
          for (const row of found) {
            expect.soft(row.sameLine, `${at} figures on the name's line`).toBe(true);
            // A collapsed border adds up to 1 px; a name that wraps adds a line.
            expect.soft(row.height, `${at} row height`).toBeGreaterThanOrEqual(control - 0.5);
          }
          const shortest = Math.min(...found.map((r) => r.height));
          expect.soft(shortest, `${at} one-line row`).toBeLessThanOrEqual(control + 1.5);
          const longest = Math.max(...found.map((r) => r.textRight));
          expect
            .soft(found[0].gap - longest, `${at} gap from the longest name to its figures`)
            .toBeLessThanOrEqual(24);
        }
        const inks = await readInk(page, '.chart-values');
        expect.soft(inks.unread, at).toEqual([]);
        expect.soft(faintInks(inks.inks), at).toEqual([]);
        await noHorizontalScroll(page, at, true);
        expect
          .soft(await findTextLayout(page, '.chart-values'), at)
          .toEqual({ cut: [], overlap: [] });
        await capture(page, `values-${at.replace(/\W+/g, '-')}`, page.locator('.chart-values'));
      },
    });
  }
});

test('a chart value name is a link in the link colour', async ({ page, context }) => {
  await open(page, context, true);
  await openValues(page);
  const colors = await page
    .locator('.scatter-card')
    .first()
    .evaluate((el) => {
      const probe = document.createElement('span');
      probe.style.color = 'var(--accent-text)';
      el.append(probe);
      const wanted = getComputedStyle(probe).color;
      probe.remove();
      return {
        color: getComputedStyle(el).color,
        wanted,
        line: getComputedStyle(el).textDecorationLine,
      };
    });
  expect(colors.color).toBe(colors.wanted);
  expect(colors.line).toBe('underline');
});

test('figures of a card wrap two to a line at large text, and one is singular', async ({
  page,
  context,
}) => {
  await open(page, context, true);
  // The list is sorted by deck count, so find a card by its name.
  const figures = (name: string) =>
    page.locator('.explore-entry', { hasText: name }).locator('.entry-metrics span');
  await expect(figures('Sol Ring').nth(0)).toHaveText('1 copy');
  await expect(figures('Sol Ring').nth(1)).toHaveText('1 deck');
  await expect(figures('Arcane Signet').nth(0)).toHaveText('2 copies');
  await expect(figures('Arcane Signet').nth(1)).toHaveText('12,344 decks');
  await resize(page, { width: 375, height: 667 });
  for (const face of ['system', 'dejavu'] as Face[]) {
    await fonts(page, face);
    await textScale(page, 2);
    await settleLayout(page);
    const tops = await page
      .locator('.explore-entry .entry-metrics')
      .evaluateAll((all) =>
        all.map((m) =>
          Array.from(m.children, (c) => Math.round(c.getBoundingClientRect().top)).slice(0, 2),
        ),
      );
    expect(tops.length, face).toBe(NAMES.length);
    for (const [a, b] of tops) expect.soft(b, `${face}: first two figures on one line`).toBe(a);
  }
});

test('Add card is the one main button of the dialog', async ({ page, context }) => {
  await open(page, context, true);
  await page.route('**/api/decks', (r) => r.fulfill({ json: decks }));
  await page.getByRole('button', { name: 'Add Sol Ring to a deck' }).click();
  const dialog = page.locator('.explore-dialog');
  await dialog.getByRole('combobox', { name: /^Destination:/ }).click();
  await page.getByRole('option', { name: decks[0].name }).click();
  const accent = await page.evaluate(() => {
    const probe = document.createElement('span');
    probe.style.color = 'var(--accent)';
    document.body.append(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  });
  const fill = (name: string) =>
    dialog.getByRole('button', { name }).evaluate((el) => getComputedStyle(el).backgroundColor);
  await expect.poll(() => fill('Add card')).toBe(accent);
  expect(await fill('Cancel')).not.toBe(accent);
  const inks = await readInk(page, '.explore-dialog');
  expect(faintInks(inks.inks)).toEqual([]);
});

/** Boxes of the card rows of the first group: left, top, and the reach to the button. */
const cardRows = (page: Page) =>
  page.locator('.explore-entry').evaluateAll((rows) =>
    rows.map((row) => {
      const ends = Array.from(row.querySelectorAll('.entry-metrics span'), (s) =>
        s.getBoundingClientRect(),
      );
      const box = row.getBoundingClientRect();
      return {
        left: box.left,
        top: box.top,
        bottom: box.bottom,
        reach:
          row.querySelector('.add-card')!.getBoundingClientRect().left -
          Math.max(...ends.map((e) => e.right)),
        cut: Array.from(row.querySelectorAll('a, strong')).some(
          (n) => n.scrollWidth > n.clientWidth + 1,
        ),
      };
    }),
  );

for (const width of [1280, 1920]) {
  test(`at ${width} the cards stand in two columns, each button near its figures`, async ({
    page,
    context,
  }, info) => {
    test.skip(info.project.name !== 'desktop-1280', 'A wide page');
    await open(page, context, true);
    await resize(page, { width, height: 900 });
    for (const face of ['system', 'dejavu'] as Face[]) {
      await fonts(page, face);
      await settleLayout(page);
      const rows = await cardRows(page);
      expect(rows.length, face).toBe(NAMES.length);
      // Reading order is left to right, and a pair of rows shares its lines.
      expect.soft(rows[1].left, face).toBeGreaterThan(rows[0].left + 400);
      expect.soft(rows[1].top, face).toBeCloseTo(rows[0].top, 0);
      expect.soft(rows[1].bottom, face).toBeCloseTo(rows[0].bottom, 0);
      expect.soft(rows[2].left, face).toBeCloseTo(rows[0].left, 0);
      for (const row of rows) {
        expect.soft(row.reach, `${face} figures to button`).toBeLessThanOrEqual(200);
        expect.soft(row.cut, face).toBe(false);
      }
      await noHorizontalScroll(page, `${face} ${width}`, true);
    }
  });
}

test('a narrower page and large text keep one column of cards', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'desktop-1280', 'A wide page');
  await open(page, context, true);
  for (const [width, scale] of [
    [768, 1],
    [1280, 2],
  ] as const) {
    await resize(page, { width, height: 900 });
    await textScale(page, scale);
    await settleLayout(page);
    const rows = await cardRows(page);
    expect.soft(new Set(rows.map((r) => Math.round(r.left))).size, `${width} x${scale}`).toBe(1);
  }
});

/** The boxes of the parts of the Detailed insights panel. */
const insights = (page: Page) =>
  page.locator('.community-charts').evaluate((root) => {
    const box = (selector: string) => {
      const b = root.querySelector(selector)!.getBoundingClientRect();
      return { left: b.left, top: b.top, right: b.right, bottom: b.bottom, width: b.width };
    };
    return {
      panel: box('.insights'),
      charts: box('.chart-grid'),
      chart: box('.chart-grid section h2'),
      lastChart: box('.chart-grid section:last-child'),
      title: box('.scatter h2'),
      plot: box('.scatter svg'),
      values: box('.chart-values'),
    };
  });

test('two small charts stand left of the dot chart, its values under it', async ({
  page,
  context,
}, info) => {
  await open(page, context, true);
  await openValues(page);
  const wide = info.project.name === 'desktop-1280';
  for (const width of wide ? [1280, 1920] : [375]) {
    await resize(page, { width, height: 900 });
    await settleLayout(page);
    const at = await insights(page);
    const where = `${width}`;
    if (wide) {
      expect.soft(at.title.top, where).toBeCloseTo(at.chart.top, 0);
      expect.soft(at.title.left, where).toBeGreaterThanOrEqual(at.charts.right);
      // Each side holds about half: neither half of the panel is empty.
      const middle = at.panel.left + at.panel.width / 2;
      expect.soft(at.lastChart.right, where).toBeGreaterThan(middle - 60);
      expect.soft(at.title.left, where).toBeLessThan(middle + 40);
      // The values follow the small charts, on their side.
      expect.soft(at.values.left, where).toBeCloseTo(at.charts.left, 0);
      expect.soft(at.values.top - at.charts.bottom, where).toBeLessThanOrEqual(24);
      expect.soft(at.values.top, where).toBeGreaterThanOrEqual(at.charts.bottom);
    } else {
      // A phone keeps the parts under one another, full width.
      expect.soft(at.title.top, where).toBeGreaterThanOrEqual(at.charts.bottom);
      expect.soft(at.charts.width, where).toBeCloseTo(at.panel.width, 0);
      expect.soft(at.values.top, where).toBeGreaterThanOrEqual(at.plot.bottom);
    }
  }
});

test('many charts fill the width, with the values beside the dot chart', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'desktop-1280', 'A wide page');
  await open(page, context, true, { charts: MANY_CHARTS });
  await openValues(page);
  const at = await insights(page);
  const ends = await page
    .locator('.chart-grid section')
    .evaluateAll((all) => all.map((s) => s.getBoundingClientRect().right));
  expect.soft(Math.max(...ends)).toBeGreaterThan(at.panel.right - 60);
  expect.soft(at.title.top).toBeGreaterThanOrEqual(at.charts.bottom);
  expect.soft(at.values.left).toBeGreaterThanOrEqual(at.plot.right);
  expect.soft(at.values.top).toBeLessThan(at.plot.bottom);
});

for (const [count, words] of [
  [0, '5 cards'],
  [1, '5 cards + 1 commander'],
  [2, '5 cards + 2 commanders'],
] as const) {
  test(`the header counts ${count} commanders in words that fit`, async ({ page, context }) => {
    await open(page, context, true, { commanders: count });
    const total = NAMES.map((_, i) => entry(NAMES[i], i).quantity).reduce((a, b) => a + b, 0);
    const line = page.locator('.explore-hero .metrics span', { hasText: 'card' });
    await expect(line).toHaveText(words.replace('5 cards', `${total} cards`));
  });
}

test('the commander name keeps its width at large text on a phone', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'se-375', 'A phone');
  await open(page, context, true);
  const parts = () =>
    page.locator('.explore-hero').evaluate((hero) => {
      const art = hero.querySelector('app-tile-art')!.getBoundingClientRect();
      const words = hero.querySelector(':scope > div')!.getBoundingClientRect();
      return { artRight: art.right, artBottom: art.bottom, ...words.toJSON() };
    });
  const small = await parts();
  expect(small.left).toBeGreaterThanOrEqual(small.artRight);
  await textScale(page, 2);
  await settleLayout(page);
  const large = await parts();
  expect(large.top).toBeGreaterThanOrEqual(large.artBottom);
  expect(large.width).toBeGreaterThanOrEqual(300);
});

for (const signedIn of [false, true]) {
  test(`the row button ${signedIn ? '+ Deck' : 'Sign in to add'} is a button of control height`, async ({
    page,
    context,
  }, info) => {
    await open(page, context, signedIn);
    const button = page.locator('.add-card').first();
    const touch = !!info.project.use.hasTouch;
    for (const width of [320, 375, 1280]) {
      await resize(page, { width, height: 667 });
      await settleLayout(page);
      const box = (await button.boundingBox())!;
      expect.soft(box.height, `${width}`).toBeCloseTo(ctlHeight(touch, width), 0);
      expect
        .soft(await button.evaluate((el) => getComputedStyle(el).borderTopWidth), `${width}`)
        .toBe('1px');
      expect
        .soft(await button.evaluate((el) => getComputedStyle(el).textDecorationLine), `${width}`)
        .toBe('none');
    }
  });
}
