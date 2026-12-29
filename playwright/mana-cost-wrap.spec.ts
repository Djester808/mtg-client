import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserContext, Page } from '@playwright/test';
import {
  expect,
  fonts,
  noCutText,
  noHorizontalScroll,
  noOverlappingText,
  openRoute,
  routeFixtures,
  sweep,
  test,
} from './support/kit';
import { openFirstCard } from './support/open-card-modal';
import { openAddCardsPanel } from './support/add-cards-panel';
import { FORUM_POST, forumPost } from './support/forum-post';

// A long mana cost stays inside its row at every zoom and text size (MtgEngine#657).
// `app-mana-cost` draws its symbols in `em` on a row that did not wrap, and the forum list row's
// type grows with both the reader's text size and the view's zoom slider (MtgEngine#640): at
// zoom 2 and 200% text on a 320 px phone Progenitus' cost was 421 px wide in a 230 px row, and
// the last four symbols were clipped. The cost now wraps onto another line inside the row, and
// where the cost sits at the end of its row, every wrapped line ends at the right.

const PROGENITUS: [string, string] = ['Progenitus', '{W}{W}{U}{U}{B}{B}{R}{R}{G}{G}'];
const CARDS: [string, string][] = [PROGENITUS, ['Asmoranomardicadaistinaculdacar', '{B}{B}']];

const ROW = '.card-list-section .card-row';

/** The view's zoom slider, set on the page component. */
const setZoom = (page: Page, zoom: number) =>
  page.evaluate((z) => {
    const host = document.querySelector('app-forum-detail')!;
    const ng = (window as unknown as { ng: Record<string, (el: Element) => unknown> }).ng;
    (ng['getComponent'](host) as { zoomLevel: number }).zoomLevel = z;
    ng['applyChanges'](host);
  }, zoom);

async function openForumList(page: Page, context: BrowserContext) {
  await routeFixtures(page);
  const body = JSON.parse(forumPost()) as { cards: { cardDetails: Record<string, unknown> }[] };
  const [first] = body.cards;
  body.cards = CARDS.map(([name, manaCost], i) => ({
    ...first,
    id: `f0000000-0000-4000-8000-00000000065${i}`,
    oracleId: `0000aaaa-0000-4000-8000-00000000065${i}`,
    board: 'main',
    quantity: 1,
    cardDetails: { ...first.cardDetails, name, manaCost },
  }));
  await page.route(`**/api/forum/${FORUM_POST}*`, (r) => r.fulfill({ json: body }));
  // CI draws both font tokens in DejaVu Sans, about 18% wider than Segoe UI.
  await fonts(page, 'dejavu');
  await openRoute(page, context, {
    id: 'forum-post',
    path: `/forum/${FORUM_POST}`,
    ready: ROW,
    signedIn: true,
  });
}

/** Search results with no art, so home draws its text face: the real Progenitus first. */
function searchResults() {
  const detail = JSON.parse(
    readFileSync(join(__dirname, 'fixtures', 'collection-detail.json'), 'utf8'),
  ) as { cards: { cardDetails: Record<string, unknown> }[] };
  return CARDS.map(([name, manaCost], i) => ({
    ...detail.cards[0].cardDetails,
    cardId: `a0000000-0000-4000-8000-00000000066${i}`,
    oracleId: `0000cccc-0000-4000-8000-00000000066${i}`,
    name,
    manaCost,
    cardTypes: ['Creature'],
    imageUriNormal: null,
    imageUriLarge: null,
    imageUriSmall: null,
    imageUriArtCrop: null,
  }));
}

/** The search waits out a 350 ms debounce measured on Date.now, which openRoute fixed. */
async function passDebounce(page: Page) {
  const now = await page.evaluate(() => Date.now());
  await page.clock.setFixedTime(now + 5000);
}

/**
 * Every mana symbol not drawn, or drawn outside its container's box or off the screen, each
 * measured by its own box. The container is `inner` inside each item, or the item itself.
 */
const symbolsOutside = (page: Page, item: string, inner = '') =>
  page.locator(item).evaluateAll((items, inner) => {
    const out: string[] = [];
    for (const it of items) {
      const cost = it.querySelector('app-mana-cost');
      if (!cost) continue;
      const name = it.querySelector('.card-name, .ctf-name, .info-name')!.textContent!.trim();
      const box = (inner ? it.querySelector(inner)! : it).getBoundingClientRect();
      const right = Math.min(box.right, document.documentElement.clientWidth);
      const pips = Array.from(cost.querySelectorAll('i.ms'));
      pips.forEach((pip, i) => {
        const p = pip.getBoundingClientRect();
        if (p.width < 1 || p.height < 1) out.push(`${name}: symbol ${i + 1} not drawn`);
        else if (
          p.left < box.left - 0.5 ||
          p.right > right + 0.5 ||
          p.top < box.top - 0.5 ||
          p.bottom > box.bottom + 0.5
        )
          out.push(
            `${name}: symbol ${i + 1} at ${Math.round(p.left)}-${Math.round(p.right)} x ` +
              `${Math.round(p.top)}-${Math.round(p.bottom)}, box ${Math.round(box.left)}-` +
              `${Math.round(right)} x ${Math.round(box.top)}-${Math.round(box.bottom)}`,
          );
      });
    }
    return out;
  }, inner);

/**
 * Every wrapped line of a cost that does not end where its first line ends. A cost at the end of
 * its row ends each line at the right; a short last line at the left reads as a stray symbol.
 */
const linesNotAtTheRight = (page: Page, item: string) =>
  page.locator(item).evaluateAll((items) => {
    const out: string[] = [];
    for (const it of items) {
      const lines = new Map<number, number>();
      for (const pip of Array.from(it.querySelectorAll('app-mana-cost i.ms'))) {
        const p = pip.getBoundingClientRect();
        const top = Math.round(p.top);
        lines.set(top, Math.max(lines.get(top) ?? -Infinity, p.right));
      }
      const ends = [...lines.values()];
      const end = Math.max(...ends);
      ends.forEach((e, i) => {
        if (e < end - 0.5)
          out.push(`line ${i + 1} ends at ${Math.round(e)}, not ${Math.round(end)}`);
      });
    }
    return out;
  });

/** How many lines the first item's cost is drawn on. */
const costLines = (page: Page, item: string) =>
  page
    .locator(item)
    .first()
    .evaluate(
      (it) =>
        new Set(
          Array.from(it.querySelectorAll('app-mana-cost i.ms')).map((p) =>
            Math.round(p.getBoundingClientRect().top),
          ),
        ).size,
    );

test('forum list: every symbol of a ten-symbol cost is drawn inside its row, each line ending at the right, at zoom 1 and 2, text 100% and 200%', async ({
  page,
  context,
}) => {
  test.setTimeout(120_000);
  await openForumList(page, context);
  const pips = await page
    .locator(ROW, { hasText: 'Progenitus' })
    .locator('app-mana-cost i.ms')
    .count();
  expect(pips, 'Progenitus draws ten symbols').toBe(10);
  let wrapped = false;
  for (const zoom of [1, 2]) {
    await setZoom(page, zoom);
    await sweep(page, {
      widths: [320, 375, 1280],
      scales: [1, 2],
      each: async ({ where }) => {
        const at = `${where}, zoom ${zoom}`;
        expect(await symbolsOutside(page, ROW), `${at}: symbols outside the row`).toEqual([]);
        expect(await linesNotAtTheRight(page, ROW), `${at}: wrapped lines`).toEqual([]);
        wrapped ||= (await costLines(page, `${ROW}:has-text("Progenitus")`)) > 1;
        await noCutText(page, '.card-groups', { where: at });
        await noOverlappingText(page, '.card-groups', { where: at });
        await noHorizontalScroll(page, at);
      },
    });
  }
  expect(wrapped, 'the cost wraps somewhere in the sweep, so the line check ran').toBe(true);
});

test('home search: every symbol of a ten-symbol cost is drawn inside the text face at 1280 px, text 100% and 200%', async ({
  page,
  context,
}, info) => {
  // Below 1280 the five-column grid leaves the text face too small for any cost: MtgEngine#671.
  test.skip(info.project.name !== 'desktop-1280', 'one project sweeps the sizes itself');
  await routeFixtures(page);
  await page.route('**/api/cards/search*', (r) => r.fulfill({ json: searchResults() }));
  await fonts(page, 'dejavu');
  await openRoute(page, context, {
    id: 'home',
    path: '/',
    ready: 'app-home .search-input',
    signedIn: true,
  });
  await page.locator('app-home .search-input').fill('Progenitus');
  await passDebounce(page);
  await expect(page.locator('.card-text-face')).toHaveCount(CARDS.length);
  await sweep(page, {
    widths: [1280],
    scales: [1, 2],
    each: async ({ where }) => {
      expect(await symbolsOutside(page, '.card-text-face'), `${where}: symbols outside`).toEqual(
        [],
      );
      await noHorizontalScroll(page, where);
    },
  });
});

test("Add Cards: a result's info header shows the whole name and every symbol of a ten-symbol cost inside it, each line ending at the right, text 100% and 200%", async ({
  page,
  context,
}, info) => {
  // The info overlay is the board-mode tile's click toggle: a mouse screen of $bp-nav and up.
  test.skip(info.project.name !== 'desktop-1280', 'one project sweeps the widths itself');
  await page.route('**/api/cards/search*', (r) => r.fulfill({ json: searchResults() }));
  await routeFixtures(page);
  await fonts(page, 'dejavu');
  const { pane } = await openAddCardsPanel(page, context, { font: null, scale: '1' });
  // The panel's board mode is the swap mode's result tiles.
  await page.evaluate(() => {
    const host = document.querySelector('app-card-search-panel')!;
    const ng = (window as unknown as { ng: Record<string, (el: Element) => unknown> }).ng;
    (ng['getComponent'](host) as { boardMode: boolean }).boardMode = true;
    ng['applyChanges'](host);
  });
  await pane.locator('.search-input').fill('Progenitus');
  await passDebounce(page);
  const tile = pane.locator('.result-tile').first();
  await tile.locator('.tile-art').click();
  await expect(tile.locator('.info-header')).toBeVisible();
  let wrapped = false;
  await sweep(page, {
    widths: [900, 1024, 1280],
    scales: [1, 2],
    each: async ({ where }) => {
      expect(
        await symbolsOutside(page, '.result-tile.has-info', '.info-header'),
        `${where}: symbols outside the header`,
      ).toEqual([]);
      expect(
        await linesNotAtTheRight(page, '.result-tile.has-info'),
        `${where}: wrapped lines`,
      ).toEqual([]);
      wrapped ||= (await costLines(page, '.result-tile.has-info')) > 1;
      // The name keeps its line: the cost moves under it (MtgEngine#672).
      await noCutText(page, '.result-tile.has-info .info-header', { where });
      await noHorizontalScroll(page, where);
    },
  });
  expect(wrapped, 'the cost wraps somewhere in the sweep, so the line check ran').toBe(true);
});

const headers = [
  ['fifteen', 'Emrakul, the Aeons Torn', '{G}'.repeat(15)],
  ['progenitus', ...PROGENITUS],
  ['atraxa', "Atraxa, Praetors' Voice", '{G}{W}{U}{B}'],
  ['split', 'Fire // Ice', '{1}{R} // {1}{U}'],
  ['front', 'Delver of Secrets // Insectile Aberration', '{U}'],
  ['back', 'Delver of Secrets // Insectile Aberration', '{U}'],
  ['long', ...CARDS[1]],
  ['short', 'Opt', '{U}'],
  ['none', 'Island', ''],
];

for (const [id, name, manaCost] of headers) {
  test('card window header fits ' + id, async ({ page, context }, info) => {
    test.skip(!['desktop-1280', 'se-375'].includes(info.project.name));
    const double = id === 'front' || id === 'back';
    await routeFixtures(page);
    await fonts(page, 'dejavu');
    await openFirstCard(page, context, 'collection', undefined, (row) => ({
      ...row,
      cardDetails: {
        ...row.cardDetails,
        name,
        manaCost,
        manaValue: manaCost ? manaCost.split('{').length - 1 : 0,
        imageUriNormalBack: double ? row.cardDetails['imageUriNormal'] : null,
      },
    }));
    if (id === 'back') await page.locator('.modal-flip-btn').press('Enter');
    const header = page.locator('.modal-name-row');
    await sweep(page, {
      widths: [320, 375, { width: 568, height: 320 }, { width: 667, height: 375 }, 800, 1280],
      scales: [1, 1.6, 2],
      each: async ({ width, height, scale, where }) => {
        await header.evaluate((row) => row.scrollIntoView({ block: 'center', inline: 'nearest' }));
        const dir = process.env['CAPTURE_DIR'];
        if (dir) {
          const b = (await header.boundingBox())!;
          await page.screenshot({
            path: join(dir, info.project.name, id + '-' + width + '-' + scale + '.png'),
            clip: { x: b.x - 4, y: b.y - 4, width: b.width + 8, height: b.height + 8 },
          });
        }
        const result = await header.evaluate((row) => {
          const box = (el: Element) => el.getBoundingClientRect();
          const modal = row.closest('.card-modal')!;
          const bar = modal.querySelector('.modal-drag')!;
          const close = box(bar.querySelector('.modal-close-btn')!);
          const titleWidth = box(bar.querySelector('.modal-drag-name')!).width;
          const info = row.closest('.modal-info-col')!;
          const bounds = box(info);
          const title = row.querySelector('.modal-card-name')!;
          const walker = document.createTreeWalker(title, NodeFilter.SHOW_TEXT);
          const text: DOMRect[] = [];
          let label = '';
          while (walker.nextNode()) {
            const node = walker.currentNode;
            if (node.parentElement!.closest('app-count-tab')) continue;
            label += node.textContent;
            const range = document.createRange();
            range.selectNodeContents(node);
            text.push(...Array.from(range.getClientRects()).filter((r) => r.width));
          }
          const symbols = Array.from(row.querySelectorAll('i.ms'), box);
          const cost = Array.from(row.querySelectorAll('i.ms,.modal-mv'), box);
          const intersects = (a: DOMRect, b: DOMRect) => a.top < b.bottom && a.bottom > b.top;
          return {
            label: label.trim(),
            count: symbols.length,
            outside: [...cost, ...text].some(
              (r) =>
                !r.width ||
                !r.height ||
                r.left < Math.max(0, bounds.left) - 0.5 ||
                r.right > Math.min(innerWidth, bounds.right) + 0.5 ||
                r.top < Math.max(0, bounds.top) - 0.5 ||
                r.bottom > Math.min(innerHeight, bounds.bottom) + 0.5,
            ),
            overlap: cost.some((r) =>
              text.some((t) => intersects(r, t) && r.left < t.right && r.right > t.left),
            ),
            closeInside: close.width > 0 && close.right <= Math.min(box(modal).right, innerWidth),
            // Nothing sits past the close button: it keeps the bar's right-hand corner.
            closeInCorner: box(bar).right - close.right <= 20,
            titleWidth,
            scroll: [document.documentElement, modal, bar, info]
              .filter((e) => e.scrollWidth > e.clientWidth)
              .map((e) => e.className),
            below: symbols.every((r) => text.every((t) => r.top >= t.bottom)),
            right: Math.abs(box(row).right - box(row.querySelector('.modal-cost-col')!).right) < 1,
            beside: symbols.every((r) => intersects(r, text[0]) && r.left >= text[0].right),
          };
        });
        if (width === 667 && height === 375 && scale !== 1)
          expect.soft(result.titleWidth, where).toBeGreaterThanOrEqual(120);
        expect.soft(result.closeInside, where).toBe(true);
        expect.soft(result.closeInCorner, where).toBe(true);
        expect.soft(result, where).toMatchObject({
          label: double ? name.split(' // ')[Number(id === 'back')] : name,
          count: manaCost.split('{').length - 1,
          outside: false,
          overlap: false,
          right: true,
          scroll: [],
        });
        if (
          width === 320 &&
          scale === 2 &&
          ['long', 'fifteen', 'progenitus', 'atraxa'].includes(id)
        )
          expect.soft(result.below, where).toBe(true);
        if (id === 'short' || (id === 'progenitus' && scale === 1 && width >= 375))
          expect.soft(result.beside, where).toBe(true);
        expect.soft(await linesNotAtTheRight(page, '.modal-name-row'), where).toEqual([]);
      },
    });
  });
}

// MtgEngine#1026: nothing in the title bar stands to the right of the close button.
for (const name of ['Opt', 'Kozilek, the Broken Realities']) {
  test(`the close button keeps the corner: ${name}`, async ({ page, context }, info) => {
    test.skip(!['desktop-1280', 'se-375'].includes(info.project.name));
    await routeFixtures(page);
    await fonts(page, 'dejavu');
    await openFirstCard(page, context, 'collection', undefined, (row) => ({
      ...row,
      cardDetails: { ...row.cardDetails, name },
    }));
    const bar = page.locator('.modal-drag');
    await sweep(page, {
      widths: [320, 375, 480, 520, 539, 540, 568, 600, 639, 640, 768, 900, 1024, 1366].map(
        (width) => ({
          width,
          height: width < 768 ? 320 : 768,
        }),
      ),
      scales: [1, 2],
      each: async ({ width, scale, where }) => {
        const boxes = await bar.evaluate((el) => {
          const close = el.querySelector('.modal-close-btn')!.getBoundingClientRect();
          const chip = el.querySelector('.modal-added-chip')!.getBoundingClientRect();
          // Room between the chip and whatever shares its row.
          const gaps = Array.from(el.querySelectorAll('.modal-drag-name,.modal-title-btn'))
            .map((other) => other.getBoundingClientRect())
            .filter((r) => r.top < chip.bottom && r.bottom > chip.top)
            .map((r) => Math.max(chip.left - r.right, r.left - chip.right));
          return {
            corner: el.getBoundingClientRect().right - close.right <= 20,
            past: Array.from(el.querySelectorAll('.modal-added-chip,.modal-title-btn'))
              .map((other) => other.getBoundingClientRect())
              .filter((r) => r.left >= close.right && r.top < close.bottom && r.bottom > close.top)
              .length,
            tight: gaps.filter((gap) => gap < 7.5).length,
            rows: el.getBoundingClientRect().height > close.height + 20 ? 2 : 1,
          };
        });
        const { rows, ...rest } = boxes;
        expect.soft(rest, where).toEqual({ corner: true, past: 0, tight: 0 });
        // Adding the first copy brings the chip: from 520 px it must not add a row.
        if (scale === 1 && width >= 520 && width < 640) expect.soft(rows, where).toBe(1);
      },
    });
  });
}

// The name matters more than the time of day: on a narrow title bar the chip keeps to the date,
// and a name that still does not fit fades and is marked rather than cut through a letter.
for (const face of ['system', 'dejavu'] as const) {
  test(`the title name is whole or marked beside the chip: ${face}`, async ({
    page,
    context,
  }, info) => {
    test.skip(!['phone-landscape', 'se-375'].includes(info.project.name));
    await routeFixtures(page);
    if (face === 'dejavu') await fonts(page, 'dejavu');
    await openFirstCard(page, context, 'collection', undefined, (row) => ({
      ...row,
      cardDetails: { ...row.cardDetails, name: 'Kozilek, the Broken Reality' },
    }));
    const chip = page.locator('.modal-drag .modal-added-chip');
    await sweep(page, {
      widths: [520, 568, 639].map((width) => ({ width, height: 320 })),
      scales: [1],
      each: async ({ where }) => {
        // What a screen reader is given still has the time.
        await expect.soft(chip, where).toContainText(/\d:\d\d [AP]M/);
        expect.soft(await chip.ariaSnapshot(), where).toMatch(/\d:\d\d [AP]M/);
        await expect
          .soft(async () => {
            const name = await page.locator('.modal-drag').evaluate((bar) => {
              const el = bar.querySelector<HTMLElement>('.modal-drag-name')!;
              return {
                width: el.getBoundingClientRect().width,
                over: el.scrollWidth - el.clientWidth,
                fade: getComputedStyle(el).maskImage !== 'none',
                mark: getComputedStyle(bar, '::before').content === '"›"',
              };
            });
            if (name.over > 0) {
              expect(name).toMatchObject({ fade: true, mark: true });
              expect(name.width).toBeGreaterThanOrEqual(150);
            } else expect(name.mark).toBe(false);
          }, where)
          .toPass({ timeout: 1500 });
      },
    });
  });
}

// The same fade and mark at every width the name pans at, with 8 px before what follows it.
test('a long title name is marked and stands clear of the next control', async ({
  page,
  context,
}, info) => {
  test.skip(!['phone-landscape', 'se-375'].includes(info.project.name));
  await routeFixtures(page);
  await fonts(page, 'dejavu');
  const name = 'Asmoranomardicadaistinaculdacar, the Underworld Cookbookery';
  expect(name).toHaveLength(59);
  await openFirstCard(page, context, 'collection', undefined, (row) => ({
    ...row,
    cardDetails: { ...row.cardDetails, name },
  }));
  await sweep(page, {
    widths: [320, 375, 519, 640].map((width) => ({ width, height: 800 })),
    scales: [1],
    each: async ({ where }) => {
      await expect
        .soft(async () => {
          const found = await page.locator('.modal-drag').evaluate((bar) => {
            const el = bar.querySelector<HTMLElement>('.modal-drag-name')!;
            const box = el.getBoundingClientRect();
            const next = Array.from(bar.querySelectorAll('.modal-added-chip,.modal-title-actions'))
              .map((other) => other.getBoundingClientRect())
              .filter((r) => r.top < box.bottom && r.bottom > box.top)
              .map((r) => r.left - box.right);
            return {
              over: el.scrollWidth > el.clientWidth,
              fade: getComputedStyle(el).maskImage !== 'none',
              mark: getComputedStyle(bar, '::before').content === '"›"',
              clear: Math.min(...next) >= 7.5,
            };
          });
          expect(found).toEqual({ over: true, fade: true, mark: true, clear: true });
        }, where)
        .toPass({ timeout: 1500 });
    },
  });
});
