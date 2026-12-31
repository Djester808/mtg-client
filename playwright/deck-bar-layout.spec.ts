import type { BrowserContext, Locator, Page, TestInfo } from '@playwright/test';
import binder from './fixtures/collection-detail.json';
import { deck100 } from './support/deck-100';
import { DECK } from './support/deck-layout-dialogs';
import { pickDeckLayout, viewTrigger } from './support/deck-view';
import {
  expect,
  fonts,
  openRoute,
  openScreen,
  resize,
  routeFixtures,
  settle,
  sweepFixtures,
  test,
  textScale,
} from './support/kit';

const desktopOnly = (info: TestInfo) =>
  test.skip(!['desktop-1280', 'desktop-1920'].includes(info.project.name));

async function open(page: Page, context: BrowserContext, width: number, height: number) {
  const deck = deck100();
  // Green and colourless cards, so a colour filter has something to take away.
  deck.cards.forEach((c, i) => {
    c.cardDetails['colorIdentity'] = i % 2 ? ['G'] : [];
    c.cardDetails['rarity'] = i % 3 ? 'common' : 'rare';
  });
  await resize(page, { width, height });
  await routeFixtures(page);
  await sweepFixtures(page, 'deck-detail');
  // A commander deck wears the validation bar, which leaves the board its real height.
  const json = {
    ...deck,
    format: 'commander',
    commanderOracleId: deck.cards[1].oracleId,
    legality: {
      isLegal: false,
      cardCount: 100,
      issues: [],
      // One card breaks a rule, so the panel offers to show only those.
      cards: [
        {
          name: deck.cards[2].cardDetails['name'],
          oracleId: deck.cards[2].oracleId,
          issues: ['TooManyCopies'],
          outsideColors: [],
        },
      ],
    },
  };
  await page.route('**/api/decks/' + deck.id, (r) => r.fulfill({ json }));
  // Some cards are in a collection and some are not.
  await page.route('**/api/collections/owned-oracle-ids', (r) =>
    r.fulfill({ json: deck.cards.slice(0, 60).map((c) => c.oracleId) }),
  );
  await openRoute(page, context, {
    id: 'deck',
    path: DECK,
    ready: '.view-trigger',
    signedIn: true,
  });
}

const view = viewTrigger;

/** The old bar once drew its controls over the search field on a wide screen. */
for (const width of [1440, 1504, 1600, 1920, 2560])
  for (const scale of [1, 2] as const)
    test(`View holds the deck's controls at ${width}px, ${scale * 100}%`, async ({
      page,
      context,
    }, info) => {
      desktopOnly(info);
      await open(page, context, width, 1080);
      await textScale(page, scale);
      await settle(page);
      const groupBy = page.getByRole('combobox', { name: /^Group by/ });
      await expect(groupBy).toBeHidden();
      const covered = await page
        .getByRole('combobox', { name: 'Search cards in this deck' })
        .evaluate((input) => {
          const r = input.getBoundingClientRect();
          return [0.05, 0.25, 0.5].filter(
            (x) => document.elementFromPoint(r.x + r.width * x, r.y + r.height / 2) !== input,
          );
        });
      expect(covered, 'parts of the search field under something else').toEqual([]);
      await view(page).click();
      await expect(groupBy).toBeVisible();
      await expect(view(page)).toHaveAttribute('aria-expanded', 'true');
    });

for (const [width, height] of [
  [1280, 720],
  [1366, 650],
  [1280, 600],
  [1024, 768],
  [1024, 600],
  [900, 700],
] as const)
  test(`View stays on the screen at ${width}x${height}, 200%`, async ({ page, context }, info) => {
    desktopOnly(info);
    await open(page, context, width, height);
    await textScale(page, 2);
    await settle(page);
    await view(page).click();
    await settle(page);
    const box = (await page.locator('.view-panel').boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(height);
  });

// The token row makes the head taller. Unpinning it then took the bar, and the focus Done
// returns to it, above the window.
for (const [width, height, scale] of [
  [1280, 800, 2],
  [1280, 560, 1],
] as const)
  test(`a filter picked while scrolled keeps the bar at ${width}x${height}, ${scale * 100}%`, async ({
    page,
    context,
  }, info) => {
    desktopOnly(info);
    await open(page, context, width, height);
    await textScale(page, scale);
    await settle(page);
    const board = page.locator('.groups-area');
    await board.evaluate((el) => (el.scrollTop = 600));
    await settle(page);
    const trigger = page.locator('.filters-trigger');
    await expect(trigger).toBeInViewport({ ratio: 1 });
    await trigger.click();
    const panel = page.getByRole('dialog', { name: 'Filters' });
    await panel.locator('[data-chips="colors"]').getByRole('button', { name: 'Green' }).click();
    await settle(page);
    await panel.getByRole('button', { name: 'Done' }).click();
    await settle(page);
    await expect(trigger).toBeFocused();
    await expect(trigger).toBeInViewport({ ratio: 1 });
  });

test("the deck's own filter rows fit the panel at 200% text", async ({ page, context }, info) => {
  test.skip(!['se-375', 'desktop-1280'].includes(info.project.name));
  const phone = info.project.name === 'se-375';
  await open(page, context, phone ? 375 : 1280, phone ? 667 : 800);
  await textScale(page, 2);
  await settle(page);
  await page.locator('.filters-trigger').click();
  const panel = page.getByRole('dialog', { name: 'Filters' });
  const rows = [
    ...(await panel
      .getByRole('radiogroup', { name: 'In your collection' })
      .getByRole('radio')
      .all()),
    panel.getByRole('switch', { name: 'Only cards that break a rule' }),
  ];
  expect(rows).toHaveLength(4);
  for (const row of rows) {
    await row.scrollIntoViewIfNeeded();
    await expect(row).toBeInViewport({ ratio: 1 });
    expect(await row.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
  }
});

test('the first group on a phone starts 12px under the token row', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'se-375');
  await open(page, context, 375, 667);
  await page.locator('.filters-trigger').click();
  const panel = page.getByRole('dialog', { name: 'Filters' });
  await panel.locator('[data-chips="colors"]').getByRole('button', { name: 'Green' }).click();
  await panel.getByRole('button', { name: 'Done' }).click();
  await settle(page);
  const under = () =>
    page.evaluate(() => {
      const above = document.querySelector('.filters-trigger')!.getBoundingClientRect().bottom;
      const tokens = document.querySelector('.filter-tokens')?.getBoundingClientRect().bottom ?? 0;
      const group = document.querySelector('.groups-list')!.firstElementChild!;
      return Math.round(group.getBoundingClientRect().top - Math.max(above, tokens));
    });
  expect(await under()).toBeGreaterThanOrEqual(12);
});

/** Search stops at the binder cap. Filters still opens against its button. */
for (const width of [900, 1280, 1920, 2560])
  for (const scale of [1, 2] as const)
    test(`the search line and the Filters panel line up at ${width}px, ${scale * 100}%`, async ({
      page,
      context,
    }, info) => {
      desktopOnly(info);
      await open(page, context, width, 1080);
      await textScale(page, scale);
      const right = async (l: Locator) => {
        const b = (await l.boundingBox())!;
        return b.x + b.width;
      };
      const trigger = page.locator('.filters-trigger');
      for (const layout of ['Stacks', 'List', 'Free arrange'] as const) {
        await pickDeckLayout(page, layout);
        await settle(page);
        const field = await right(page.locator('.groups-area .filter-wrap'));
        // At 900 px and 200% one line would cut the field's words: the field takes a row.
        if (width === 900 && scale === 2)
          expect
            .soft((await page.locator('.groups-area .filter-wrap').boundingBox())!.width)
            .toBeCloseTo(480, 0);
        else
          expect.soft((await trigger.boundingBox())!.x - field, `${layout}: gap`).toBeCloseTo(8, 0);
        const search = await page.locator('.groups-area .filter-wrap').boundingBox();
        expect.soft(search!.width, layout).toBeLessThanOrEqual(480);
        await trigger.click();
        const panel = page.getByRole('dialog', { name: 'Filters' });
        await settle(page);
        // Left edge to left edge (MtgEngine#1098). Too near the right edge for its 616 px, the
        // panel keeps them and reaches back past the button.
        expect
          .soft((await panel.boundingBox())!.x, `${layout}: panel starts`)
          .toBeCloseTo(Math.min((await trigger.boundingBox())!.x, width - 624), 0);
        expect.soft(await right(panel)).toBeLessThanOrEqual(width);
        await panel.getByRole('button', { name: 'Done' }).click();
      }
    });

test('the Filters panel stays with its button as cards disappear', async ({
  page,
  context,
}, info) => {
  desktopOnly(info);
  await open(page, context, 1280, 800);
  const board = page.locator('.groups-area');
  await board.evaluate((el) => (el.scrollTop = 300));
  await settle(page);
  const trigger = page.locator('.filters-trigger');
  await trigger.click();
  const panel = page.getByRole('dialog', { name: 'Filters' });
  await expect(panel).toBeVisible();
  await settle(page);
  const gap = async () => {
    const b = (await trigger.boundingBox())!;
    const p = (await panel.boundingBox())!;
    // The button stands after the search and takes its count's room on the right, so its left
    // edge holds (MtgEngine#1098).
    return [Math.round(p.y - b.y - b.height), Math.round(p.x - b.x)];
  };
  const before = await gap();
  await panel.locator('[data-chips="colors"]').getByRole('button', { name: 'Green' }).click();
  // Half are green; the commander among them is drawn apart from the groups.
  await expect(page.locator('.visual-card')).toHaveCount(49);
  await settle(page);
  await expect(panel).toBeVisible();
  await expect(trigger).toBeInViewport({ ratio: 1 });
  expect(await gap()).toEqual(before);
});

// A picked colour adds "Includes / Only / Exactly" and Clear all. A panel only as wide as two
// chips then grew to the left, and a second click at the same point picked the next colour
// (MtgEngine#1083).
for (const [where, cards, face] of [
  ['binder', 12345, 'system'],
  ['binder', 300, 'dejavu'],
  ['one-page binder', 2, 'system'],
  ['deck', 100, 'system'],
  // The wider face a Linux runner draws, where the count makes Filters grow (MtgEngine#1098).
  ['deck', 100, 'dejavu'],
] as const)
  for (const width of [744, 900, 1280])
    for (const scale of [1, 2] as const)
      test(`a second click takes a chip off again, ${where} of ${cards} in ${face} at ${width}px, ${scale * 100}%`, async ({
        page,
        context,
      }, info) => {
        test.skip(info.project.name !== 'desktop-1280');
        if (face === 'dejavu') await fonts(page, face);
        if (where === 'deck') await open(page, context, width, 800);
        else await openFewChoices(page, context, width, 800, cards);
        await textScale(page, scale);
        await settle(page);
        await page.locator('.filters-trigger:visible').first().click();
        const panel = page.getByRole('dialog', { name: 'Filters' });
        const chips = panel.locator('[data-chips] button');
        const across = () =>
          chips.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().x));
        for (const row of ['colors', 'rarities']) {
          const chip = panel.locator(`[data-chips="${row}"] button`).first();
          await chip.scrollIntoViewIfNeeded();
          await settle(page);
          const box = (await chip.boundingBox())!;
          const before = await across();
          const top = (await panel.boundingBox())!.y;
          for (const click of ['first', 'second']) {
            await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
            await settle(page);
            expect.soft(await across(), `${row}: chips after the ${click} click`).toEqual(before);
            expect.soft((await panel.boundingBox())!.y, `${row}: panel top`).toBeCloseTo(top, 0);
            // The colour mode switch stands a little taller than the chips on its line.
            expect
              .soft(
                Math.abs((await chip.boundingBox())!.y - box.y),
                `${row}: down after the ${click} click`,
              )
              .toBeLessThanOrEqual(3);
          }
          await expect
            .soft(panel.locator('[data-chips] button[aria-pressed="true"]'), `${row}: left on`)
            .toHaveCount(0);
        }
      });

// The deck's View panel was taller than the room below its button and slid up over View and
// Filters (MtgEngine#1089).
for (const [width, height] of [
  [1280, 800],
  [1280, 720],
  [1366, 768],
  [1024, 768],
] as const)
  for (const scale of [1, 2] as const)
    test(`View's panel stays under its button at ${width}x${height}, ${scale * 100}%`, async ({
      page,
      context,
    }, info) => {
      test.skip(info.project.name !== 'desktop-1280');
      await open(page, context, width, height);
      await textScale(page, scale);
      await settle(page);
      await view(page).click();
      const panel = page.locator('.view-panel');
      await settle(page);
      const button = (await view(page).boundingBox())!;
      const box = (await panel.boundingBox())!;
      expect.soft(box.y, 'panel top').toBeGreaterThanOrEqual(button.y + button.height);
      expect.soft(box.y + box.height, 'panel foot').toBeLessThanOrEqual(height);
      await expect.soft(view(page)).toBeInViewport({ ratio: 1 });
      const done = panel.getByRole('button', { name: 'Done' });
      const last = panel.getByRole('button', { name: 'Reset view' });
      await last.scrollIntoViewIfNeeded();
      // A fraction of a pixel of the last control can stay under the panel's padding.
      await expect.soft(last).toBeInViewport({ ratio: 0.98 });
      // The head stays with the panel scrolled to its end.
      await expect.soft(done).toBeInViewport({ ratio: 1 });
      await done.click({ timeout: 2000 });
      await expect(panel).toBeHidden();
    });

// The commonest laptop screen shows the whole panel: it was some pixels short (MtgEngine#1089).
for (const where of ['deck', 'binder'] as const)
  for (const face of ['system', 'dejavu'] as const)
    test(`the ${where}'s View panel does not scroll at 1280x800, ${face}`, async ({
      page,
      context,
    }, info) => {
      test.skip(info.project.name !== 'desktop-1280');
      if (face === 'dejavu') await fonts(page, face);
      if (where === 'deck') await open(page, context, 1280, 800);
      else {
        await resize(page, { width: 1280, height: 800 });
        await openScreen(page, context, 'binder');
      }
      await view(page).click();
      await settle(page);
      const short = await page
        .locator('.view-panel')
        .evaluate((el) => el.scrollHeight - el.clientHeight);
      expect(short, 'pixels of the panel out of sight').toBe(0);
    });

// At 200% the Stacks icon stood above its label, beside the two-line "Free arrange".
test("View's layout icons sit on their label's first line", async ({ page, context }, info) => {
  test.skip(info.project.name !== 'desktop-1280');
  await fonts(page, 'dejavu');
  await open(page, context, 744, 800);
  await textScale(page, 2);
  await view(page).click();
  await settle(page);
  const off = await page.locator('.view-panel .layout-grid > button').evaluateAll((buttons) =>
    buttons.map((button) => {
      const icon = button.querySelector('i')!.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(
        Array.from(button.childNodes).find((n) => n.nodeType === 3 && n.textContent!.trim())!,
      );
      const line = Array.from(range.getClientRects()).find((r) => r.width > 8)!;
      return Math.round(Math.abs(icon.y + icon.height / 2 - line.y - line.height / 2));
    }),
  );
  expect(off).toHaveLength(4);
  for (const px of off) expect(px, `icons off their line: ${off}`).toBeLessThanOrEqual(3);
});

// The panel's place was stored once, at opening (MtgEngine#1089).
for (const [name, button, panel] of [
  ['Filters', '.filters-trigger', '.binder-panel'],
  ['View', '.view-trigger', '.view-panel'],
] as const)
  test(`${name}'s panel follows its button after a resize and a turned iPad`, async ({
    page,
    context,
  }, info) => {
    test.skip(info.project.name !== 'desktop-1280');
    await open(page, context, 1280, 800);
    await page.locator(button).click();
    for (const [width, height] of [
      [964, 800],
      [744, 1133],
      [1133, 744],
    ] as const) {
      await resize(page, { width, height });
      await settle(page);
      const at = (await page.locator(button).boundingBox())!;
      expect
        .soft((await page.locator(panel).boundingBox())!.y, `${width}x${height}: panel top`)
        .toBeCloseTo(at.y + at.height + 8, 0);
    }
  });

// The first pick brings "Clear all" and "N of N cards" into the head. They wrapped to a line
// more, and every choice under it dropped, on the phone sheet too (MtgEngine#1083).
for (const where of ['binder', 'deck'] as const)
  for (const width of [320, 375, 744, 1280])
    for (const scale of [1, 2] as const)
      test(`a pick leaves the first row where it was, ${where} at ${width}px, ${scale * 100}%`, async ({
        page,
        context,
      }, info) => {
        test.skip(info.project.name !== 'desktop-1280');
        await fonts(page, 'dejavu');
        if (where === 'deck') await open(page, context, width, 800);
        // Six digits at the narrowest width: the count takes a line more there.
        else await openFewChoices(page, context, width, 800, width === 320 ? 123456 : 12345);
        await textScale(page, scale);
        await settle(page);
        await page.locator('.filters-trigger:visible').first().click();
        const panel = page.getByRole('dialog', { name: 'Filters' });
        const chip = panel.locator('[data-chips="colors"] button').first();
        await chip.scrollIntoViewIfNeeded();
        await settle(page);
        const place = async () => ({
          head: Math.round((await panel.locator('header').boundingBox())!.height),
          row: (await chip.boundingBox())!.y,
        });
        const before = await place();
        await chip.click();
        await expect(panel.locator('header .clear')).toBeVisible();
        await settle(page);
        const after = await place();
        expect.soft(after.head, 'head height').toBe(before.head);
        expect.soft(Math.abs(after.row - before.row), 'first row moved').toBeLessThanOrEqual(3);
      });

// The first pick gave up the height held since "Loading choices…", and the sheet, which stands on
// the bottom edge, dropped every row (MtgEngine#1083).
test('a pick on a first opening with slow choices leaves the first row where it was', async ({
  page,
  context,
}, info) => {
  test.skip(!['se-375', 'desktop-1280'].includes(info.project.name));
  await openFewChoices(page, context, 390, 844, 12345);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/api/collections/*/filter-choices', async (r) => {
    await gate;
    await r.fallback();
  });
  await page.locator('.filters-trigger:visible').first().click();
  const panel = page.getByRole('dialog', { name: 'Filters' });
  await expect(panel.locator('.choices-status')).toHaveText('Loading choices…');
  release();
  const chip = panel.locator('[data-chips="colors"] button').first();
  await expect(chip).toBeVisible();
  await settle(page);
  const before = (await chip.boundingBox())!.y;
  await chip.click();
  await expect(panel.locator('header .clear')).toBeVisible();
  await settle(page);
  expect(Math.abs((await chip.boundingBox())!.y - before), 'first row moved').toBeLessThanOrEqual(
    3,
  );
});

// The sheet stood 88dvh high to hold its rows still, half of it blank under few choices. It is as
// high as its content, with room for the colour mode row at its end until that row comes.
for (const choices of ['few', 'many'] as const)
  for (const width of [320, 375, 390])
    for (const scale of [1, 2] as const)
      test(`the phone sheet fits ${choices} choices and holds still, ${width}px, ${scale * 100}%`, async ({
        page,
        context,
      }, info) => {
        test.skip(info.project.name !== 'desktop-1280');
        await fonts(page, 'dejavu');
        if (choices === 'few') await openFewChoices(page, context, width, 844, 2);
        else {
          await resize(page, { width, height: 844 });
          await openScreen(page, context, 'binder');
        }
        await textScale(page, scale);
        await settle(page);
        await page.locator('.filters-trigger:visible').first().click();
        const panel = page.getByRole('dialog', { name: 'Filters' });
        const colors = panel.locator('[data-chips="colors"] button');
        await expect(colors.first()).toBeVisible();
        await settle(page);
        const blank = () =>
          panel.evaluate((el) => {
            const under = Array.from(el.querySelectorAll('button, small, span, .same'))
              .filter((n) => !n.closest('.mode-room') && n.getClientRects().length)
              .map((n) => n.getBoundingClientRect().bottom);
            return {
              room: el.getBoundingClientRect().bottom - Math.max(...under),
              scrolls: el.scrollHeight > el.clientHeight,
              padding: parseFloat(getComputedStyle(el).paddingBottom),
            };
          });
        const before = await blank();
        for (const [i, press] of [0, 1, 1, 0].entries()) {
          const chip = colors.nth(press);
          await chip.scrollIntoViewIfNeeded();
          const at = async () => [
            (await colors.first().boundingBox())!.y,
            (await chip.boundingBox())!.y,
          ];
          const was = await at();
          await chip.click();
          await settle(page);
          const now = await at();
          expect.soft(Math.abs(now[0] - was[0]), `pick ${i + 1}: first row`).toBeLessThanOrEqual(3);
          expect.soft(Math.abs(now[1] - was[1]), `pick ${i + 1}: chip`).toBeLessThanOrEqual(3);
          if (i !== 0) continue;
          const radios = panel.getByRole('radio', { name: /^(Includes|Only|Exactly)$/ });
          await expect(radios).toHaveCount(3);
          const mode = await radios.evaluateAll((els) => ({
            rows: new Set(els.map((r) => Math.round(r.getBoundingClientRect().top))).size,
            cut: els.filter((r) => r.scrollWidth > r.clientWidth).length,
          }));
          expect.soft(mode.cut, 'cut labels').toBe(0);
          if (scale === 1) expect.soft(mode.rows, 'rows of the colour modes').toBe(1);
          const row = (await panel.locator('.colors app-color-mode').boundingBox())!.height;
          if (!before.scrolls)
            expect
              .soft(before.room, 'blank under the last line')
              .toBeLessThanOrEqual(row + before.padding + 12);
        }
      });

// Across 540 px of height the toolbar changes after the resize event, and the panel was placed
// under where its button had been.
for (const [name, button, panel] of [
  ['Filters', '.filters-trigger', '.binder-panel'],
  ['View', '.view-trigger', '.view-panel'],
] as const)
  test(`${name}'s panel follows its button across the short-screen height`, async ({
    page,
    context,
  }, info) => {
    test.skip(info.project.name !== 'desktop-1280');
    // 560, not 544: the header takes two lines at 1024 (MtgEngine#1098), and at 544 under
    // 240 px are left below the button, where a panel goes to the top of the screen by design.
    await open(page, context, 1024, 560);
    await page.locator(button).click();
    for (const height of [540, 560]) {
      await resize(page, { width: 1024, height });
      await settle(page);
      const at = (await page.locator(button).boundingBox())!;
      expect
        .soft((await page.locator(panel).boundingBox())!.y, `1024x${height}: panel top`)
        .toBeCloseTo(at.y + at.height + 8, 0);
    }
  });

/** A binder whose cards differ only in two colours and two rarities. */
async function openFewChoices(
  page: Page,
  context: BrowserContext,
  width: number,
  height: number,
  cards: number,
) {
  await resize(page, { width, height });
  await page.route('**/api/collections/*/query', (r) =>
    r.fulfill({
      json: {
        ...binder,
        pageData: {
          ...binder.pageData,
          total: cards,
          matchingCopies: cards,
          totalRows: cards,
          valuation: { ...binder.pageData.valuation, copies: cards },
        },
      },
    }),
  );
  await openScreen(page, context, 'binder');
  await page.route('**/api/collections/*/filter-choices', (r) =>
    r.fulfill({
      json: {
        types: ['Instant'],
        tags: [],
        colors: ['R', 'G'],
        cmc: ['1'],
        rarities: ['common', 'rare'],
        finish: ['nonfoil'],
        condition: [],
        language: ['en'],
        set: [{ code: 'm11', name: 'Magic 2011' }],
        location: [],
        hasNoLocation: true,
        duplicatesOnly: false,
        uniform: ['types', 'cmc', 'finish', 'language', 'set'],
      },
    }),
  );
}

// With Insights open the panel stood 38 px off both the field and the button (MtgEngine#1083).
for (const width of [900, 1280])
  test(`the Filters panel lines up beside Insights at ${width}px`, async ({
    page,
    context,
  }, info) => {
    test.skip(info.project.name !== 'desktop-1280');
    await open(page, context, width, 800);
    await page.locator('.deck-insights-btn').click();
    await expect(page.locator('.side-panel')).toBeVisible();
    await settle(page);
    const trigger = page.locator('.filters-trigger');
    await trigger.click();
    await settle(page);
    const panel = (await page.getByRole('dialog', { name: 'Filters' }).boundingBox())!;
    const field = (await page.locator('.groups-area app-binder-search input').boundingBox())!;
    const button = (await trigger.boundingBox())!;
    const off = Math.min(
      Math.abs(panel.x - field.x),
      Math.abs(panel.x + panel.width - button.x - button.width),
    );
    expect(off, JSON.stringify({ panel, field, button })).toBeLessThanOrEqual(1);
  });

// The panel narrowed to 528 px against its button, and "Missing" broke as "Missin / g".
test('the deck panel keeps its room at 900px, 200%', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'desktop-1280');
  await open(page, context, 900, 800);
  await textScale(page, 2);
  await pickDeckLayout(page, 'Stacks');
  await settle(page);
  await page.locator('.filters-trigger').click();
  const panel = page.getByRole('dialog', { name: 'Filters' });
  await settle(page);
  expect.soft((await panel.boundingBox())!.width).toBeCloseTo(616, 0);
  const lines = await panel.getByRole('radio', { name: 'Missing' }).evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    return new Set(Array.from(range.getClientRects(), (r) => Math.round(r.top))).size;
  });
  expect(lines, 'lines "Missing" takes').toBe(1);
});

// The board keeps scroll padding the width of the drawer, so focusing a toolbar button that stands
// right of the drawer's edge panned every card (MtgEngine#1158).
test('keyboard focus on Filters does not pan the board beside Insights', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'desktop-1280');
  await open(page, context, 900, 800);
  await page.locator('.deck-insights-btn').click();
  await expect(page.locator('.side-panel')).toBeVisible();
  await settle(page);
  const board = page.locator('.groups-area');
  await page.locator('.filters-trigger').evaluate((el: HTMLElement) => el.focus());
  await settle(page);
  expect(await board.evaluate((el) => el.scrollLeft)).toBe(0);
});
