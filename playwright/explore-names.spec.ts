import { type Locator, type Page } from '@playwright/test';
import {
  test,
  expect,
  openRoute,
  fonts,
  sweep,
  capture,
  ctlHeight,
  settleLayout,
  noHorizontalScroll,
  resize,
  textScale,
  type Face,
} from './support/kit';
import decks from './fixtures/decks.json';
import commanders from './fixtures/commanders.json';

// MtgEngine#1196: at large text a name in an Explore list broke letter by letter beside its
// "Sign in to add" button, and the Add dialog's buttons were 44 px under 36 px fields.
const subject = commanders[0];
const NAMES = [
  'Opt',
  'Sol Ring',
  'Enchanted Evening',
  'Okina, Temple to the Grandfathers',
  'Asmoranomardicadaistinaculdacar',
  'Our Market Research Shows That Players Like Really Long Card Names So We Made ' +
    'this Card to Have the Absolute Longest Card Name Ever Elemental',
];
const art = (name: string) => `https://cards.scryfall.io/normal/front/${encodeURI(name)}.jpg`;

const entry = (name: string, index: number) => ({
  name,
  kind: 'card',
  quantity: 1,
  decks: 12345,
  potential: 20000,
  inclusion: 0.9 - index / 20,
  synergy: 0.4 - index / 20,
  trend: null,
  card: {
    ...subject,
    name,
    // One id each: the chart values list keeps one row per card.
    cardId: `${subject.oracleId}-${index}`,
    oracleId: `${subject.oracleId}-${index}`,
    imageUriNormal: art(name),
  },
});
const entries = NAMES.map(entry);

async function explore(page: Page) {
  await page.route('**/api/explore/**', (r) => {
    const { pathname } = new URL(r.request().url());
    const kind = pathname.endsWith('/average')
      ? 'average'
      : pathname.includes('/cards/')
        ? 'card'
        : 'commander';
    return r.fulfill({
      json: {
        subject,
        kind,
        variant: '',
        hasPage: true,
        fetchedAt: '2026-06-12T00:00:00Z',
        source: 'edhrec',
        sections: [{ tag: 'artifact', title: 'Artifacts', cards: entries }],
        similar: [entries[3], entries[4]],
        charts: [],
        commanders: [],
        variants: kind === 'card' ? [] : [{ key: '', label: 'All decks', decks: null }],
        rank: 1,
        salt: null,
        deckCount: 12345,
        potentialDecks: null,
      },
    });
  });
}

const PAGES = {
  commander: `/explore/commanders/${subject.oracleId}`,
  average: `/explore/commanders/${subject.oracleId}/average`,
  card: `/explore/cards/${subject.oracleId}`,
};

/** Every fault in the card rows, the related links and the chart values, as text. */
function faults(page: Page) {
  return page.evaluate(() => {
    const found: string[] = [];
    const box = (e: Element) => e.getBoundingClientRect();
    /** Words drawn on two lines although the room they could have had holds them. */
    const broken = (el: Element, room: number | ((word: string) => number)) => {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        for (const match of node.textContent!.matchAll(/[^\s-]+-?/g)) {
          const range = document.createRange();
          range.setStart(node, match.index);
          range.setEnd(node, match.index + match[0].length);
          const lines = new Set(Array.from(range.getClientRects(), (r) => Math.round(r.top)));
          if (lines.size < 2) continue;
          const probe = document.createElement('span');
          probe.textContent = match[0];
          probe.style.cssText = 'position:absolute;white-space:nowrap';
          node.parentElement!.append(probe);
          const width = probe.getBoundingClientRect().width;
          probe.remove();
          const most = typeof room === 'number' ? room : room(match[0]);
          if (width <= most) found.push(`broken word "${match[0]}" (${width.toFixed(0)} px)`);
        }
      }
    };
    for (const row of Array.from(document.querySelectorAll('.explore-entry'))) {
      const info = row.querySelector('.entry-info')!;
      const name = info.querySelector('a, strong')!;
      const style = getComputedStyle(row);
      const content =
        row.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      const preview = row.querySelector('.card-preview');
      const beside =
        preview && box(preview).bottom > box(info).top && box(preview).right <= box(info).left;
      const room = content - (beside ? box(preview).width + parseFloat(style.columnGap) : 0);
      // In the card grid the column is ours to choose: a word of up to twelve letters gets a
      // card wide enough, as far as the list itself is.
      const list = row.closest('.card-grid');
      broken(name, (word) =>
        list && word.length <= 12
          ? list.clientWidth - (row.getBoundingClientRect().width - content)
          : room,
      );
      const button = row.querySelector('.add-card');
      if (!button) continue;
      const a = box(button);
      const b = box(info);
      // The room beside the button is the name's line; the figures may run under the button.
      const line = box(name.parentElement!).width;
      const probe = document.createElement('span');
      probe.style.cssText = 'display:block;width:9ch;height:0';
      name.append(probe);
      const nine = probe.getBoundingClientRect().width;
      probe.remove();
      const sameLine = a.top < b.bottom && a.bottom > b.top;
      if (sameLine && line < Math.min(nine, room) - 0.5)
        found.push(
          `"${name.textContent!.trim().slice(0, 20)}" has ${line.toFixed(0)} px beside ` +
            `its button, under 9ch (${nine.toFixed(0)} px)`,
        );
      // Under the name, the button starts where the name does.
      const grid = row.closest('.card-grid');
      if (!sameLine && !grid && Math.abs(a.left - b.left) > 1)
        found.push(`button left ${a.left.toFixed(0)} is not the name's ${b.left.toFixed(0)}`);
      if (a.right > box(row).right + 0.5) found.push('button leaves its row');
    }
    for (const link of Array.from(document.querySelectorAll('.related a')))
      broken(link, document.querySelector('.related')!.clientWidth);
    for (const term of Array.from(document.querySelectorAll('.values td:first-child'))) {
      broken(term, term.closest('table')!.clientWidth);
    }
    return found;
  });
}

test.beforeEach(async ({}, info) =>
  test.skip(
    !['desktop-1280', 'se-375'].includes(info.project.name),
    'One mouse and one touch project',
  ),
);

for (const [kind, path] of Object.entries(PAGES)) {
  for (const signedIn of [false, true]) {
    test(`${kind} page ${signedIn ? 'signed in' : 'signed out'}: names wrap between words`, async ({
      page,
      context,
    }) => {
      test.setTimeout(120000);
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await explore(page);
      // One picture fails, so that state is in every run; the others are the kit's picture.
      await page.route('https://cards.scryfall.io/**/Sol%20Ring.jpg', (r) =>
        r.fulfill({ status: 404 }),
      );
      await openRoute(page, context, {
        id: 'explore-names',
        path,
        ready: '.explore-entry',
        signedIn,
      });
      await expect(page.locator('.add-card')).toHaveCount(NAMES.length);
      if (await page.locator('.community-charts').count()) {
        await page.locator('.community-charts > summary').click();
        await page.locator('.chart-values summary').click();
        // The chart values are checked below, so there must be some to check.
        await expect(page.locator('.values td:first-child')).toHaveCount(NAMES.length);
      }
      for (const view of ['rows', 'grid']) {
        if (view === 'grid') {
          // A phone keeps View in the Filters sheet (MtgEngine#1195). A size of its own, so the
          // step does not hang on the width the sweep of the rows ended at.
          await resize(page, { width: 375, height: 667 });
          await textScale(page, 1);
          const filters = page.locator('.filters-trigger');
          await filters.click();
          await page.getByRole('combobox', { name: /^View:/ }).click();
          await page.getByRole('option', { name: 'Cards', exact: true }).click();
          await page.getByRole('button', { name: 'Done' }).click();
          await expect(page.getByRole('dialog', { name: 'Filters' })).toBeHidden();
          await expect(page.locator('.card-grid')).toHaveCount(1);
        }
        for (const face of ['system', 'dejavu'] as Face[]) {
          await fonts(page, face);
          await sweep(page, {
            // 660: just above the phone rules, where three cards of the narrowest width fit.
            widths: [320, 375, 660, 1280],
            scales: [1, 2],
            each: async ({ where }) => {
              const at = `${view} ${face} ${where}`;
              expect.soft(await faults(page), at).toEqual([]);
              await noHorizontalScroll(page, at, true);
              if (face === 'dejavu')
                await capture(
                  page,
                  `${kind}-${signedIn ? 'in' : 'out'}-${view}-${where.replace(/\W+/g, '-')}`,
                  page.locator('.explore-section'),
                );
            },
          });
          // A narrow phone at mid text size: the card's own padding is not room for the word.
          if (view === 'grid')
            await sweep(page, {
              widths: [340],
              scales: [1.5],
              each: async ({ where }) => {
                expect.soft(await faults(page), `${view} ${face} ${where}`).toEqual([]);
              },
            });
        }
      }
    });
  }
}

test('the Add dialog buttons are as tall as its fields, before and after a card is added', async ({
  page,
  context,
}, info) => {
  await explore(page);
  await openRoute(page, context, {
    id: 'explore-names-add',
    path: PAGES.average,
    ready: '.add-card',
    signedIn: true,
  });
  await page.route('**/api/decks', (r) => r.fulfill({ json: decks }));
  await page.route('**/api/decks/*/cards', (r) => r.fulfill({ json: {} }));
  await page.getByRole('button', { name: 'Add Opt to a deck' }).click();
  const dialog = page.locator('.explore-dialog');
  const destination = dialog.getByRole('combobox', { name: /^Destination:/ });
  await destination.click();
  await page.getByRole('option', { name: decks[0].name }).click();
  await settleLayout(page);
  const height = ctlHeight(!!info.project.use.hasTouch, page.viewportSize()!.width);
  for (const control of [
    destination,
    dialog.getByRole('spinbutton', { name: 'Copies' }),
    dialog.getByRole('button', { name: 'Cancel' }),
    dialog.getByRole('button', { name: 'Add card' }),
  ])
    expect.soft((await control.boundingBox())!.height, String(control)).toBeCloseTo(height, 0);
  for (const name of ['Cancel', 'Add card'])
    expect
      .soft(
        await edgeContrast(dialog.getByRole('button', { name })),
        `${name}: edge against the button and the dialog`,
      )
      .toBeGreaterThanOrEqual(3);
  await capture(page, 'add-dialog', dialog);
  await dialog.getByRole('button', { name: 'Add card' }).click();
  await expect(page.locator('.notice')).toContainText('Added 1 × Opt.');
  expect(await faults(page), 'rows after the card was added').toEqual([]);

  // The longest single word of any card name, in the narrowest dialog.
  await page.getByRole('button', { name: `Add ${NAMES[4]} to a deck` }).click();
  await sweep(page, {
    widths: [320, 1280],
    scales: [1, 2],
    each: async ({ where }) => {
      expect
        .soft(
          await dialog.evaluate((el) => el.scrollWidth - el.clientWidth),
          `dialog scrolls sideways ${where}`,
        )
        .toBeLessThanOrEqual(0);
      await capture(page, 'add-dialog-long-' + where.replace(/\W+/g, '-'), dialog);
    },
  });
});

/** The weaker of the border's contrasts with the button's fill and with the dialog's. A filled
 * button, whose border is its fill, has its edge against the dialog only. */
function edgeContrast(button: Locator) {
  return button.evaluate((el) => {
    const light = (color: string) => {
      const [r, g, b, a = 1] = color.match(/[\d.]+/g)!.map(Number);
      if (a < 1) throw new Error('translucent colour ' + color);
      const [x, y, z] = [r, g, b].map((v) => {
        const c = v / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * x + 0.7152 * y + 0.0722 * z;
    };
    const ratio = (a: string, b: string) => {
      const [high, low] = [light(a), light(b)].sort((m, n) => n - m);
      return (high + 0.05) / (low + 0.05);
    };
    const style = getComputedStyle(el);
    const outside = ratio(
      style.borderTopColor,
      getComputedStyle(el.closest('.explore-dialog')!).backgroundColor,
    );
    return style.borderTopColor === style.backgroundColor
      ? outside
      : Math.min(ratio(style.borderTopColor, style.backgroundColor), outside);
  });
}
