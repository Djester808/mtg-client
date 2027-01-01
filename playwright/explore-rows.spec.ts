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

async function open(page: Page, context: Parameters<typeof openRoute>[1], signedIn: boolean) {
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
        charts: [
          {
            title: 'Mana curve',
            points: [
              { label: '1', value: 12 },
              { label: '2', value: 20 },
            ],
          },
        ],
        commanders: [],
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
  await page.locator('.scatter summary').click();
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
        const found = await page.locator('.scatter details').evaluate((root) => {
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
        const inks = await readInk(page, '.scatter details');
        expect.soft(inks.unread, at).toEqual([]);
        expect.soft(faintInks(inks.inks), at).toEqual([]);
        await noHorizontalScroll(page, at, true);
        expect
          .soft(await findTextLayout(page, '.scatter details'), at)
          .toEqual({ cut: [], overlap: [] });
        await capture(page, `values-${at.replace(/\W+/g, '-')}`, page.locator('.scatter details'));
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
