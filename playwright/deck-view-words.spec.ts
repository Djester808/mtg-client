import type { BrowserContext, Locator, Page } from '@playwright/test';
import { deck100 } from './support/deck-100';
import { DECK } from './support/deck-layout-dialogs';
import { openDeckView, pickDeckLayout, viewTrigger } from './support/deck-view';
import {
  expect,
  fonts,
  resize,
  textScale,
  capture,
  sweep,
  settleLayout,
  openRoute,
  routeFixtures,
  settle,
  test,
} from './support/kit';

// The deck's headings and words as the approved mock-up has them (MtgEngine#847).

test.beforeEach(async ({ page, context }, info) => {
  const forced = info.tags.includes('@forced-colors');
  test.skip(
    forced
      ? info.project.name !== 'forced-colors'
      : !['se-375', 'desktop-1280', 'desktop-1920'].includes(info.project.name),
  );
  await fonts(page, 'dejavu');
  await routeFixtures(page);
  await openRoute(page, context, {
    id: 'deck',
    path: DECK,
    ready: '.detail-header .deck-more-btn',
    signedIn: true,
  });
});

test('a group heading pairs a bold name with a count pill over a rule', async ({ page }) => {
  for (const layout of ['Stacks', 'Grid', 'List', 'Free arrange'] as const) {
    await pickDeckLayout(page, layout);
    await settle(page);
    const header = page.locator('.group-header').first();
    const label = header.locator('.group-label');
    const pill = header.locator('.group-count');
    await expect.soft(header, layout).toHaveCSS('background-image', 'none');
    expect.soft(await header.evaluate((el) => getComputedStyle(el).borderBottomWidth)).toBe('1px');
    const compact = layout === 'Free arrange' && page.viewportSize()!.width === 375;
    await expect.soft(label).toHaveCSS('font-size', compact ? '14px' : '16px');
    await expect.soft(label, layout).toHaveCSS('text-transform', 'none');
    await expect.soft(header.locator('.group-count'), layout).toHaveCSS('border-top-width', '0px');
    // In Free arrange the inline count follows the last line of the name, or takes the next
    // line by itself when that one is full.
    const name = await label.evaluate((el) => Array.from(el.getClientRects()).pop()!.toJSON());
    const count = (await pill.boundingBox())!;
    const beside =
      layout === 'Free arrange'
        ? count.y < name.y + name.height / 2
        : (await header.boundingBox())!.width >= 176;
    if (beside) {
      expect.soft(count.x, layout).toBeGreaterThanOrEqual(name.x + name.width);
      expect
        .soft(Math.abs(count.y + count.height / 2 - name.y - name.height / 2), layout)
        .toBeLessThan(3);
    } else {
      expect.soft(count.y, layout).toBeGreaterThanOrEqual(name.y + name.height);
      expect.soft(count.x, layout).toBeCloseTo(name.x, 0);
    }
    await expect.soft(label).toHaveCSS('font-weight', '700');
    expect.soft(await pill.evaluate((el) => getComputedStyle(el).borderRadius)).toBe('999px');
    expect.soft(await page.locator('.group-price').count()).toBe(0);
  }
});

test('the deck says Mana value, and a phone button says View', async ({ page }) => {
  const phone = page.viewportSize()!.width < 640;
  const view = await openDeckView(page);
  await view.getByRole('combobox', { name: /^Group by/ }).click();
  await page.getByRole('option', { name: 'Mana value', exact: true }).click();
  await page.keyboard.press('Escape');
  await settle(page);
  await expect(page.locator('.group-label').first()).toHaveText(/^Mana value \d/);
  await expect(viewTrigger(page)).toHaveAccessibleName(/^View: \S.* · by Mana value$/);
  expect(await viewTrigger(page).innerText()).toMatch(phone ? /^\s*View\s*$/ : /by Mana value\s*$/);
});

test('tags do not move header actions and the overflow opens the full editor', async ({
  page,
  context,
}, info) => {
  const deck = deck100();
  deck.cards.forEach((c) => {
    c.cardDetails['cardId'] = c.oracleId;
  });
  let tags: string[] = [];
  await page.route('**/api/decks/' + deck.id, (r) => {
    expect(r.request().method()).toBe('GET');
    return r.fulfill({
      json: {
        ...deck,
        name: 'Layout check',
        tags,
        format: 'commander',
        commanderOracleId: deck.cards[0].oracleId,
        legality: { isLegal: false, cardCount: 100, issues: ['IneligibleCommander'], cards: [] },
      },
    });
  });
  test.slow();
  const phone = info.project.use.hasTouch;
  const baselines = new Map<number, unknown>();
  for (const n of [0, 1, 8, 30, 40]) {
    tags = n === 40 ? ['W'.repeat(40)] : Array.from({ length: n }, (_, i) => 'Budget ' + i);
    await openRoute(page, context, {
      id: 'deck',
      path: DECK,
      ready: '.deck-status-btn',
      signedIn: true,
    });
    for (const width of phone ? [375] : [1280, 1920]) {
      await resize(page, { width, height: phone ? 667 : width === 1280 ? 800 : 1080 });
      await settle(page);
      const header = page.locator('.detail-header');
      const boxes = await header
        .locator('button')
        .evaluateAll((bs) => bs.map((b) => b.getBoundingClientRect().toJSON()));
      expect(boxes.length).toBeGreaterThan(3);
      if (!n) baselines.set(width, boxes);
      expect.soft(boxes, width + ' with ' + n).toEqual(baselines.get(width));
      expect.soft((await header.boundingBox())!.height).toBe(phone ? 171 : 81);
      await expect(header.locator('.deck-status-btn')).toHaveText('Commander · 1 to fix');
      const status = (await header.locator('.deck-status-btn').boundingBox())!;
      const commander = header.getByRole('button', { name: 'Commander: ' });
      const cmdr = (await commander.boundingBox())!;
      expect.soft(cmdr.y).toBe(status.y);
      if (phone) {
        expect.soft(cmdr.x - status.x - status.width).toBeCloseTo(6, 0);
        const line = (await header.locator('.deck-line--facts').boundingBox())!;
        expect.soft([cmdr.width, cmdr.height]).toEqual([44, 44]);
        expect.soft(status.x).toBeCloseTo(line.x, 0);
        expect.soft(cmdr.x + cmdr.width).toBeCloseTo(line.x + line.width, 0);
      } else {
        // One group at the right, so the only wide gap is after the title block.
        const insights = (await header.locator('.deck-insights-btn').boundingBox())!;
        const add = (await header.locator('.header-add-btn').boundingBox())!;
        expect.soft(status.x - cmdr.x - cmdr.width, width + ' commander to status').toBe(8);
        expect.soft(insights.x - status.x - status.width, width + ' status to Insights').toBe(8);
        const title = (await header.locator('.deck-identity').boundingBox())!;
        // The header's own 12 px: the title block and its tags take all the other room.
        expect.soft(cmdr.x - title.x - title.width, width + ' title to group').toBe(12);
        const right = await header.evaluate(
          (h) => h.getBoundingClientRect().right - parseFloat(getComputedStyle(h).paddingRight),
        );
        expect.soft(add.x + add.width).toBeCloseTo(right, 0);
      }
      if (!phone) {
        const summary = header.locator('.deck-tag-summary');
        const visible = await summary.locator('.deck-tag:visible').count();
        const hidden = tags.length - visible;
        if (n === 30) expect(visible).toBeGreaterThan(0);
        if (n === 1) expect(visible).toBe(1);
        await expect(summary.locator('.tag-more:visible')).toHaveText(
          hidden ? '+' + hidden + (hidden === 1 ? ' tag' : ' tags') : '+ tag',
        );
        if (n === 30) {
          await summary.press('Enter');
          await expect(page.locator('.side-panel.is-open .deck-tag')).toHaveCount(30);
          await expect(page.locator('.side-panel-close')).toBeFocused();
          await page.keyboard.press('Escape');
          await expect(summary).toBeFocused();
          await settle(page);
        }
      }
    }
  }
});

// Use text fragments, since a label's box can cover several lines of unequal length.
async function checkHeadings(page: Page, size: 14 | 16, system: boolean, renamed = false) {
  const rows = await page.locator('.free-col').evaluateAll((cols) =>
    cols.map((col) => {
      const box = (s: string) => col.querySelector(s)!.getBoundingClientRect();
      const text = col.querySelector('.free-col-label')!.firstChild!;
      const range = document.createRange();
      range.selectNodeContents(text);
      const lines = Array.from(range.getClientRects());
      const first = lines[0],
        last = lines[lines.length - 1];
      const button = box('.col-options'),
        count = box('.group-count');
      // The dots' ink, not their box: the glyph is centred in the box that paints behind it.
      const icon = col.querySelector('.bi-three-dots')!;
      const glyph = getComputedStyle(icon, '::before');
      const ctx = document.createElement('canvas').getContext('2d')!;
      ctx.font = glyph.fontSize + ' ' + glyph.fontFamily;
      const ink = ctx.measureText(glyph.content.slice(1, -1));
      const face = icon.getBoundingClientRect();
      const glyphLeft = face.left + face.width / 2 - ink.width / 2;
      const dots = glyphLeft - ink.actualBoundingBoxLeft;
      // The name and the count may run to 4px before the dots, under the clear press area.
      const room = dots - 4 - first.left;
      const under =
        count.right > button.left + 1
          ? !!document
              .elementFromPoint(count.right - 1, count.y + count.height / 2)
              ?.closest('.col-options')
          : null;
      const split: string[] = [];
      for (const word of text.textContent!.matchAll(/\S+/g)) {
        range.setStart(text, word.index!);
        range.setEnd(text, word.index! + word[0].length);
        const parts = Array.from(range.getClientRects());
        if (parts.length > 1 && parts.reduce((sum, r) => sum + r.width, 0) <= room)
          split.push(word[0]);
      }
      const mid = (r: DOMRect) => r.y + r.height / 2;
      return {
        name: text.textContent,
        size: getComputedStyle(text.parentElement!).fontSize,
        lines: lines.length,
        split,
        room,
        offset: mid(first) - mid(button),
        edge: box('.free-card').right - (glyphLeft + ink.actualBoundingBoxRight),
        gap: count.left - last.right,
        next: count.left - first.left,
        down: mid(count) - mid(last),
        remaining: first.left + room - last.right - count.width,
        past: Math.max(count.right, ...lines.map((r) => r.right)) - (dots - 4),
        under,
        card: box('.free-card').top,
      };
    }),
  );
  expect(rows.length).toBeGreaterThan(3);
  expect.soft(new Set(rows.map((r) => r.card)).size).toBe(1);
  for (const row of rows) {
    const where = JSON.stringify(row);
    expect.soft(row.size, where).toBe(size + 'px');
    // In the app's own font every default heading with its two-digit count is one row.
    // The wider DejaVu may wrap the count of "7+" at 1280px, never the name.
    if (!renamed) {
      expect.soft(row.lines, where).toBe(1);
      if (system && process.platform === 'win32') expect.soft(row.down, where).toBeLessThan(3);
    }
    expect.soft(row.past, where).toBeLessThanOrEqual(0.5);
    // A count under the clear part of the press area gives its press to the button.
    if (row.under !== null) expect.soft(row.under, where).toBe(true);
    expect.soft(row.split, where).toEqual([]);
    expect.soft(Math.abs(row.offset), where).toBeLessThanOrEqual(1);
    expect.soft(Math.abs(row.edge), where).toBeLessThanOrEqual(2);
    if (Math.abs(row.down) <= 2) {
      expect.soft(row.gap, where).toBeGreaterThan(0);
      expect.soft(row.gap, where).toBeLessThanOrEqual(6);
    } else {
      expect.soft(row.down, where).toBeGreaterThan(10);
      expect.soft(row.next, where).toBeCloseTo(0, 0);
      expect.soft(row.remaining, where).toBeLessThan(6);
    }
  }
}

test('the headings of a board share one arrangement and their tops', async ({
  page,
  context,
}, info) => {
  test.skip(!!info.project.use.hasTouch);
  test.slow();
  const deck = deck100();
  // Every heading of the owner's board: mana values 1 to 7+ and the lands.
  deck.cards.forEach((c, i) => {
    c.cardDetails['cardId'] = c.oracleId;
    c.cardDetails['manaValue'] = (i % 8) + 1;
    c.cardDetails['cardTypes'] = [i % 8 === 7 ? 'Land' : 'Creature'];
    c.cardDetails['prices'] = { usd: 1.25 };
  });
  await page.route('**/api/decks/' + deck.id, (r) => r.fulfill({ json: deck }));
  await openRoute(page, context, {
    id: 'deck',
    path: DECK,
    ready: '.view-trigger',
    signedIn: true,
  });
  const tops = () =>
    page.locator('.group-header').evaluateAll((headers) => {
      const rows = headers.map((h) => {
        const box = (s: string) => h.querySelector(s)?.getBoundingClientRect();
        const name = box('.group-label')!;
        // Measure the text itself, independent of the shared row height.
        const words = document.createRange();
        words.selectNodeContents(h.querySelector('.group-label')!);
        return {
          text: h.querySelector('.group-label')!.textContent!.trim(),
          lines: new Set(Array.from(words.getClientRects(), (r) => Math.round(r.top))).size,
          name: Math.round(name.top),
          count: Math.round(box('.group-count')!.top),
          price: Math.round(box('.group-price')?.top ?? -1),
        };
      });
      const distinct = (k: 'name' | 'count' | 'price') =>
        [...new Set(rows.map((r) => r[k]))].length;
      return {
        headers: rows.length,
        name: distinct('name'),
        count: distinct('count'),
        price: distinct('price'),
        priced: rows.every((r) => r.price >= 0),
        broken: rows.filter((r) => r.lines > 1).map((r) => r.text),
        // Headings of one line, count beside the name: all their counts stand level.
        level: new Set(rows.filter((r) => r.count - r.name < 10).map((r) => r.count)).size,
      };
    });
  for (const layout of ['Stacks', 'Free arrange'] as const) {
    await pickDeckLayout(page, layout);
    for (const prices of [false, true]) {
      const view = await openDeckView(page);
      const show = view.getByRole('switch', { name: 'Show prices' });
      if ((await show.getAttribute('aria-checked')) !== String(prices)) await show.click();
      await view.getByRole('button', { name: 'Done' }).click();
      for (const [width, height] of [
        [1280, 800],
        [1920, 1080],
      ]) {
        await resize(page, { width, height });
        await settle(page);
        const where = `${layout} ${width} prices ${prices}`;
        const got = await tops();
        expect(got.headers, where).toBeGreaterThan(3);
        expect.soft(got, where).toMatchObject({ name: 1, price: 1, priced: prices, broken: [] });
        // A narrow Stacks column has every count under its name: nothing to hold level there.
        if (layout === 'Stacks') expect.soft(got.level, where).toBeLessThanOrEqual(1);
        else expect.soft(got.level, where).toBe(1);
        if (layout === 'Stacks' || width === 1920) expect.soft(got.count, where).toBe(1);
        if (layout === 'Free arrange') {
          const size = width === 1280 ? 14 : 16;
          await checkHeadings(page, size, false);
          await fonts(page, 'system');
          await settle(page);
          await checkHeadings(page, size, true);
          await fonts(page, 'dejavu');
          await settle(page);
        }
      }
    }
  }
  // Counts follow their own labels. Prices stay level below the tallest one.
  await resize(page, { width: 1280, height: 800 });
  await page.locator('.col-options').first().click();
  await page.getByRole('menuitem', { name: 'Rename' }).click();
  await page.locator('.col-label-input').fill('Late game counterspells');
  await page.locator('.col-label-input').press('Enter');
  await settle(page);
  expect(await tops()).toMatchObject({
    name: 1,
    level: 1,
    price: 1,
    broken: ['Late game counterspells'],
  });
});

test('the Rules panel labels its format choice', async ({ page }) => {
  await page.locator('.deck-status-btn').click();
  const panel = page.locator('.side-panel.is-open');
  const label = panel.getByText('Format', { exact: true });
  await expect(label).toBeVisible();
  await settle(page);
  const word = (await label.boundingBox())!;
  const choice = (await panel.locator('.format-btn').boundingBox())!;
  expect(word.x + word.width).toBeLessThan(choice.x);
  expect(word.y + word.height / 2).toBeCloseTo(choice.y + choice.height / 2, 0);
});

test('a deck without a commander gives the status its whole phone row', async ({
  page,
  context,
}, info) => {
  test.skip(!info.project.use.hasTouch);
  const deck = deck100();
  await page.route('**/api/decks/' + deck.id, (r) =>
    r.fulfill({ json: { ...deck, format: 'modern' } }),
  );
  await openRoute(page, context, {
    id: 'deck',
    path: DECK,
    ready: '.deck-status-btn',
    signedIn: true,
  });
  await settle(page);
  const line = (await page.locator('.detail-header .deck-line--facts').boundingBox())!;
  const status = (await page.locator('.deck-status-btn').boundingBox())!;
  expect(status.width).toBeCloseTo(line.width, 0);
});

test('a long Free arrange name leaves room for a whole price and column options', async ({
  page,
  context,
}) => {
  const deck = deck100();
  const cards = deck.cards.slice(0, 3);
  cards.forEach((c, i) => {
    c.cardDetails['cardId'] = c.oracleId;
    c.cardDetails['prices'] = { usd: i ? null : 1234.56 };
    c.cardDetails['manaValue'] = i === 2 ? 3 : 2;
    c.cardDetails['cardTypes'] = ['Creature'];
  });
  await page.route('**/api/decks/' + deck.id, (r) => {
    expect(r.request().method()).toBe('GET');
    return r.fulfill({ json: { ...deck, cards, format: null, legality: null } });
  });
  await openRoute(page, context, {
    id: 'deck',
    path: DECK,
    ready: '.view-trigger',
    signedIn: true,
  });
  const v = await openDeckView(page);
  await v.getByRole('switch', { name: 'Show prices' }).click();
  await v.getByRole('button', { name: 'Done' }).click();
  await page.reload();
  await pickDeckLayout(page, 'Free arrange');
  const h = page.locator('.free-col-header').filter({ hasText: '$1,234.56+' }).first();
  await h.locator('.col-options').click();
  await page.getByRole('menuitem', { name: 'Rename' }).click();
  const title = 'Long column for late game counterspells';
  await page.locator('.col-label-input').fill(title);
  await page.locator('.col-label-input').press('Enter');
  for (const scale of [1, 2] as const) {
    await textScale(page, scale);
    await expect(h.locator('.group-label')).toHaveText(title);
    await expect(h.locator('.group-price')).toHaveCSS('white-space', 'nowrap');
    const box = (await h.boundingBox())!;
    const price = (await h.locator('.group-price').boundingBox())!;
    expect(price.x + price.width).toBeCloseTo(box.x + box.width, 0);
    for (const selector of ['.group-label', '.group-count', '.col-options']) {
      const b = (await h.locator(selector).boundingBox())!;
      // Nothing lies over the price: each is above it, below it or to its left.
      expect(
        b.y + b.height <= price.y + 0.5 ||
          b.y >= price.y + price.height - 0.5 ||
          b.x + b.width <= price.x + 0.5,
        `${selector} at ${scale}: ${JSON.stringify({ b, price, box })}`,
      ).toBe(true);
    }
  }
});

test(
  'Forced colors keep the count outlined and the price switch visibly on or off',
  { tag: '@forced-colors' },
  async ({ page }) => {
    const pill = page.locator('.group-count').first();
    await expect.soft(pill).toHaveCSS('outline-style', 'solid', { timeout: 1000 });
    const view = await openDeckView(page);
    const prices = view.getByRole('switch', { name: 'Show prices' });
    const knob = prices.locator('.ctl-switch-knob');
    for (const checked of [false, true]) {
      if (checked) await prices.press('Space');
      await settle(page);
      await expect(prices).toHaveAttribute('aria-checked', String(checked));
      await expect.soft(knob).toHaveCSS('outline-width', '2px', { timeout: 1000 });
      await expect.soft(knob).toHaveCSS('outline-style', 'solid', { timeout: 1000 });
      const track = (await prices.locator('.ctl-switch-track').boundingBox())!;
      const thumb = (await knob.boundingBox())!;
      expect(thumb.x - track.x).toBeCloseTo(checked ? 19 : 3, 0);
    }
  },
);

test('the moved controls work from the keyboard and give focus back', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'desktop-1280');
  let deck = { ...deck100(), tags: ['budget', 'combo', 'foil'], isPublished: false };
  deck.cards.forEach((c) => {
    c.cardDetails['prices'] = { usd: 1.25 };
  });
  const sent: object[] = [];
  await page.route('**/api/decks/' + deck.id, (r) => {
    const request = r.request();
    if (request.method() !== 'GET') {
      sent.push(request.postDataJSON());
      deck = { ...deck, ...request.postDataJSON() };
    }
    return r.fulfill({ json: deck });
  });
  await page.route('**/api/preferences', (r) => {
    if (r.request().method() !== 'GET') sent.push(r.request().postDataJSON());
    return r.fulfill({ json: {} });
  });
  const open = () =>
    openRoute(page, context, {
      id: 'deck',
      path: DECK,
      ready: '.deck-status-btn',
      signedIn: true,
    });
  await open();
  const more = page.locator('.deck-more-btn');

  // Publish is in More; leaving its window gives More the focus back.
  await more.press('Enter');
  await page.getByRole('menuitem', { name: 'Publish' }).press('Enter');
  await expect(page.locator('.publish-modal')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.publish-modal')).toBeHidden();
  await expect(more).toBeFocused();

  // A removed tag's button hands focus to the next one, and the last to the field.
  await page.locator('.deck-tag-summary').press('Enter');
  const panel = page.locator('.side-panel.is-open');
  await settle(page);
  await panel.getByRole('button', { name: 'Remove tag combo' }).press('Enter');
  await expect(panel.getByRole('button', { name: 'Remove tag foil' })).toBeFocused();
  await panel.getByRole('button', { name: 'Remove tag foil' }).press('Enter');
  await expect(panel.getByRole('button', { name: 'Remove tag budget' })).toBeFocused();
  await panel.getByRole('button', { name: 'Remove tag budget' }).press('Enter');
  await expect(panel.getByRole('textbox', { name: 'Add a tag' })).toBeFocused();
  await page.locator('.side-panel-close').press('Enter');
  await expect(page.locator('.deck-tag-summary')).toBeFocused();

  // Two presses change the format, and the focus stays on the choice.
  await settle(page);
  // The keyboard alone: into the panel on Close, on to Format, and Escape back out.
  const statusButton = page.locator('.deck-status-btn');
  await statusButton.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.side-panel-close')).toBeFocused();
  await page.keyboard.press('Tab');
  const format = panel.locator('.format-btn');
  await expect(format).toBeFocused();
  await page.keyboard.press('Enter');
  await page.getByRole('menuitemradio', { name: 'Modern', exact: true }).press('Enter');
  await expect(format).toBeFocused();
  await expect(statusButton).toContainText('Modern');
  await page.keyboard.press('Escape');
  await expect(statusButton).toBeFocused();
  await page.keyboard.press('Enter');

  // "Show prices" stays on this device after a reload and is never sent to the account.
  await page.keyboard.press('Escape');
  await settle(page);
  const view = await openDeckView(page);
  await view.getByRole('switch', { name: 'Show prices' }).press('Space');
  await expect(view.getByRole('switch', { name: 'Show prices' })).toBeFocused();
  await view.getByRole('button', { name: 'Done' }).press('Enter');
  await expect(viewTrigger(page)).toBeFocused();
  await open();
  await expect(page.locator('.group-price').first()).toBeVisible();
  expect(JSON.stringify(sent)).not.toMatch(/price/i);

  // A published deck's link is in More too.
  deck = { ...deck, isPublished: true };
  await open();
  await more.press('Enter');
  await expect(page.getByRole('menuitem', { name: /^Publish$/ })).toHaveCount(0);
  await page.getByRole('menuitem', { name: 'Published' }).press('Enter');
  await expect(page).toHaveURL(/\/community\/forum/);
});

const LONG_NAME = 'The Grand Archive of Forgotten Ink, Trades and Wants, Vol. 2';

async function openNamed(page: Page, context: BrowserContext, name: string, tags: string[]) {
  const deck = deck100();
  await page.route('**/api/decks/' + deck.id, (r) =>
    r.fulfill({ json: { ...deck, name, tags, format: 'commander' } }),
  );
  await openRoute(page, context, {
    id: 'deck',
    path: DECK,
    ready: '.deck-status-btn',
    signedIn: true,
  });
}

test('a small phone at large text reaches Add cards and the first card', async ({
  page,
  context,
}, info) => {
  await resize(page, { width: 320, height: 568 });
  await openNamed(page, context, LONG_NAME, []);
  await textScale(page, 2);
  await settle(page);
  // Scrolled by the wheel alone: a locator's own click would also scroll a clipping shell,
  // which no finger can.
  const reach = async (target: Locator) => {
    for (let turn = 0; turn < 20; turn++) {
      const box = (await target.boundingBox())!;
      const x = box.x + box.width / 2;
      const y = box.y + Math.min(box.height / 2, 20);
      const hit = await target.evaluate(
        (el, at) => el.contains(document.elementFromPoint(at.x, at.y)),
        { x, y },
      );
      if (hit) return { x, y };
      await page.mouse.move(160, 300);
      await page.mouse.wheel(0, y > 300 ? 120 : -120);
      await settle(page);
    }
    throw new Error('not reachable by scrolling');
  };
  const at = await reach(page.locator('.groups-area .ct-art').first());
  // One swipe brings the board up whole: not a sliver that scrolls inside the page.
  expect((await page.locator('.detail-body').boundingBox())!.height).toBeGreaterThanOrEqual(480);
  // A finger's tap raises the tile's sheet; a mouse opens the card with a double click.
  if (info.project.use.hasTouch) {
    await page.touchscreen.tap(at.x, at.y);
    await expect(page.locator('.qty-sheet')).toBeVisible();
    await page.locator('.qty-sheet-close').click();
    await expect(page.locator('.qty-sheet')).toBeHidden();
  } else {
    await page.mouse.dblclick(at.x, at.y);
    await expect(page.locator('.card-modal')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('.card-modal')).toBeHidden();
  }
  const add = await reach(page.locator('.header-add-btn'));
  await page.mouse.click(add.x, add.y);
  await expect(page.locator('app-card-search-panel.is-open')).toBeVisible();
});

test('Rename and the tags have their own hit areas', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'desktop-1280', 'Rename is on the title line when wide');
  for (const [width, tags] of [
    [1280, []],
    [1280, ['Budget', 'Tokens']],
    [1920, Array.from({ length: 30 }, (_, i) => 'Tag number ' + i)],
  ] as const) {
    await resize(page, { width, height: 800 });
    await openNamed(page, context, 'Layout check deck', [...tags]);
    await settle(page);
    const rename = (await page.locator('.detail-header .rename-btn').boundingBox())!;
    const row = page.locator('.detail-header :is(.deck-tag-summary, .deck-tag-input)');
    for (const control of await row.filter({ visible: true }).all()) {
      const box = (await control.boundingBox())!;
      const apart =
        box.y >= rename.y + rename.height - 0.5 ||
        box.x >= rename.x + rename.width - 0.5 ||
        box.x + box.width <= rename.x + 0.5;
      expect(apart, `${width}: ${JSON.stringify({ rename, box })}`).toBe(true);
    }
    expect((await page.locator('.detail-header').boundingBox())!.height).toBeCloseTo(81, 0);
  }
});

test('the tags have a tall hit area under a drawn line that keeps its height', async ({
  page,
  context,
}, info) => {
  const tall = info.project.name === 'se-375' ? 44 : 36;
  for (const [width, height] of [
    [1024, 768],
    [1133, 744],
  ]) {
    await resize(page, { width, height });
    await openNamed(page, context, 'Layout check deck', ['Budget', 'Tokens']);
    await settle(page);
    const tags = page.locator('.deck-tag-summary');
    const box = (await tags.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(tall);
    const rename = (await page.locator('.rename-btn').boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(rename.y + rename.height - 0.5);
    const head = (await page.locator('.detail-header').boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(head.y + head.height);
    expect(
      await tags.evaluate((n) => {
        const b = n.getBoundingClientRect();
        return n.contains(document.elementFromPoint(b.x + 10, b.bottom - 2));
      }),
    ).toBe(true);
  }
});

test("the tags' hit area leaves the header's buttons whole", async ({ page, context }) => {
  for (const [width, height] of [
    [1024, 768],
    [1133, 744],
  ]) {
    await resize(page, { width, height });
    await openNamed(page, context, 'Layout check deck', [
      'Budget',
      'Tokens',
      'Combo',
      'Graveyard',
      'Sacrifice',
    ]);
    await settle(page);
    const covered = await page
      .locator('.detail-header .deck-controls button')
      .evaluateAll((buttons) =>
        Array.from(buttons, (b) => {
          const box = b.getBoundingClientRect();
          const hit = document.elementFromPoint(box.x + box.width / 2, box.y + 2);
          return b.contains(hit) ? '' : b.className + ' under ' + hit?.className;
        }),
      );
    expect(covered.length, `${width}`).toBeGreaterThanOrEqual(5);
    expect
      .soft(
        covered.filter((c) => c),
        `${width}`,
      )
      .toEqual([]);
    // The tags' own drawn line still takes the press.
    await page.locator('.deck-tag-summary .deck-tag:visible').first().click();
    await expect(page.locator('.side-panel.is-open .deck-tag')).toHaveCount(5);
  }
});

const commanders = {
  choose: [],
  short: ['Isamaru'],
  word: ['Asmoranomardicadaistinaculdacar'],
  pair: ['Atraxa, Grand Unifier of the Praetors', 'Thrasios, Triton Hero of the Deep Sea'],
  faces: ['Esika, God of the Tree // The Prismatic Bridge'],
};

type CommanderCase = keyof typeof commanders;

// Deliver successive deck reads to the same header, including the one before a choice.
function commanderDeck(page: Page, name: string) {
  const names = Object.values(commanders).flat();
  const deck = deck100();
  deck.cards.forEach(({ oracleId, cardDetails }, i) => {
    cardDetails['cardId'] = oracleId;
    if (names[i]) cardDetails['name'] = names[i];
  });
  return async (key: CommanderCase) => {
    const [first, second] = commanders[key].map((n) => deck.cards[names.indexOf(n)].oracleId);
    await page.evaluate(
      (deck) => {
        const { ng } = window as unknown as {
          ng: {
            getComponent(el: Element): { store: { dispatch(action: object): void } };
            applyChanges(component: object): void;
          };
        };
        const component = ng.getComponent(document.querySelector('app-deck-detail')!);
        component.store.dispatch({ type: '[Deck] Load Deck Success', deck });
        ng.applyChanges(component);
      },
      {
        ...deck,
        format: 'commander',
        name,
        commanderOracleId: first ?? null,
        secondaryCommanderOracleId: second ?? null,
      },
    );
    await settleLayout(page);
  };
}

async function commanderLayout(page: Page, key: CommanderCase, where: string) {
  const button = page.locator('.tool-btn--cmdr');
  const name = commanders[key].join(' + ');
  await expect(button).toHaveAccessibleName('Commander: ' + (name || 'none chosen'));
  await expect.soft(button).toHaveAccessibleDescription('', { timeout: 100 });
  const hint = button.locator('[aria-hidden="true"][title]');
  await expect
    .soft(hint)
    .toHaveAttribute('title', 'Commander: ' + (name || 'none chosen'), { timeout: 100 });
  const result = await button.evaluate((el) => {
    const words = el.querySelector<HTMLElement>('.deck-cmdr-name:not([hidden])')!;
    const w = words.getBoundingClientRect();
    const b = el.getBoundingClientRect();
    const slot = words.parentElement!.getBoundingClientRect();
    const rect = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(words);
    const lines = Array.from(range.getClientRects());
    const shown = words.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true });
    const fixed = Array.from(
      document.querySelectorAll(
        '.detail-header button:not(.tool-btn--cmdr, .deck-tag-summary), .header-name',
      ),
      (node) => node.getBoundingClientRect().toJSON(),
    );
    return {
      fixed: [...fixed, rect('.detail-body').top],
      gaps: [
        w.top + parseFloat(getComputedStyle(words).paddingTop) - b.top,
        b.bottom - w.bottom + parseFloat(getComputedStyle(words).paddingBottom),
      ],
      hint: [b.left + 2, b.right - 2].every((x) =>
        [b.top + 2, b.bottom - 2].every(
          (y) =>
            document.elementFromPoint(x, y)?.closest('[aria-hidden="true"][title]')
              ?.parentElement === el,
        ),
      ),
      shown,
      text: words.textContent?.trim(),
      height: b.height,
      fits: w.width <= slot.width && w.height <= slot.height,
      row: ['.deck-status-btn', '.deck-insights-btn', '.deck-more-btn', '.header-add-btn'].map(
        (s) => [rect(s).top, rect(s).height],
      ),
      top: b.top,
      font: parseFloat(getComputedStyle(words).fontSize),
      overflow: [words.scrollWidth - words.clientWidth, words.scrollHeight - words.clientHeight],
      lines: lines.length,
      // How much wider the words' box is than its longest line.
      slack:
        w.width - (Math.max(...lines.map((r) => r.right)) - Math.min(...lines.map((r) => r.left))),
      inside: lines.every(
        (r) =>
          r.left >= Math.max(w.left, b.left, slot.left) - 0.5 &&
          r.right <= Math.min(w.right, b.right, slot.right) + 0.5 &&
          r.top >= Math.max(w.top, b.top, slot.top) - 0.5 &&
          r.bottom <= Math.min(w.bottom, b.bottom, slot.bottom) + 0.5,
      ),
      icon: el
        .querySelector('i')!
        .checkVisibility({ checkVisibilityCSS: true, checkOpacity: true }),
    };
  });
  const at = where + ' ' + key;
  expect.soft(result.icon, at).toBe(true);
  expect.soft(result.hint, at).toBe(true);
  if (page.viewportSize()!.width >= 1280) {
    expect.soft(result.shown, at).toBe(result.fits);
    expect.soft(result.row, at).toEqual(Array(4).fill([result.top, result.height]));
  }
  if (result.shown) {
    if (key === 'faces') expect.soft([name, 'Esika, God of the Tree'], at).toContain(result.text);
    else expect.soft(result.text, at).toBe(name || 'Choose commander');
    expect.soft(result.overflow, at).toEqual([0, 0]);
    expect.soft(result.inside, at).toBe(true);
    expect.soft(result.slack, at).toBeLessThan(1.5);
    expect.soft(result.font, at).toBeGreaterThanOrEqual(12);
    if (result.lines === 2)
      for (const gap of result.gaps) expect.soft(gap, at).toBeGreaterThanOrEqual(4);
    expect.soft(result.lines, at).toBeGreaterThan(0);
    expect.soft(result.lines, at).toBeLessThanOrEqual(key === 'word' ? 1 : 2);
  }
  return result;
}

for (const face of ['system', 'dejavu'] as const) {
  test(`commander name fits without moving the header in ${face}`, async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop-1280');
    test.setTimeout(120000);
    await fonts(page, face);
    const show = commanderDeck(
      page,
      'The very long tale of two commanders and their unlikely allies',
    );
    await sweep(page, {
      widths: [1600, 1920, 2560],
      height: 900,
      scales: [1, 1.25, 1.5, 2],
      each: async ({ width, scale, where }) => {
        let before;
        for (const key of Object.keys(commanders) as CommanderCase[]) {
          await show(key);
          if (scale === 1 || scale === 2)
            await capture(page, `${face}-${width}-${scale}-${key}`, page.locator('.detail-header'));
          const layout = await commanderLayout(page, key, where);
          if (width === 2560 || (width === 1920 && scale === 1))
            expect.soft(layout.shown, where + key).toBe(true);
          before ??= layout;
          expect.soft(layout.fixed, where + key).toEqual(before.fixed);
          expect.soft(layout.height, where + key).toBe(before.height);
        }
      },
    });
  });
}

test('commander name fits across the icon switch', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop-1280');
  test.setTimeout(120000);
  const show = commanderDeck(page, 'Partners');
  await show('pair');
  let named = false;
  await sweep(page, {
    widths: [...Array.from({ length: 65 }, (_, i) => 1280 + 20 * i), 1599, 1601].sort(
      (a, b) => a - b,
    ),
    each: async ({ where, width }) => {
      const layout = await commanderLayout(page, 'pair', where);
      if (width === 1280) expect.soft(layout.shown, where).toBe(false);
      if (named || width >= 1599) expect.soft(layout.shown, where).toBe(true);
      named = layout.shown;
      if (width === 1280 || Math.abs(width - 1600) <= 20) {
        await show('short');
        const short = await commanderLayout(page, 'short', where);
        expect.soft(short.shown, where).toBe(true);
        expect.soft(short.fixed, where).toEqual(layout.fixed);
        await show('pair');
      }
    },
  });
});

test('the count, the price and the tags stand on one baseline', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'desktop-1280', 'the tags are beside the facts when wide');
  for (const [width, scale] of [
    [1280, 1],
    [1920, 1],
    [1280, 2],
    [1920, 2],
  ] as const) {
    await resize(page, { width, height: 800 });
    await openNamed(page, context, 'Layout check deck', ['Budget', 'Tokens']);
    await textScale(page, scale);
    await settle(page);
    const baselines = await page.locator('.detail-header .deck-meta-line').evaluate((line) => {
      const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
      const texts: Text[] = [];
      for (let t = walker.nextNode(); t; t = walker.nextNode()) {
        const el = t.parentElement!;
        if (!t.textContent!.trim() || el.closest('.sr-only, .is-spare')) continue;
        if (getComputedStyle(el).visibility === 'visible') texts.push(t as Text);
      }
      return texts.map((text) => {
        // An empty inline block sits with its foot on the baseline of the line it joins.
        const box = document.createElement('span');
        const probe = document.createElement('span');
        probe.style.cssText = 'display:inline-block;width:0;height:0';
        text.replaceWith(box);
        box.append(text, probe);
        return { text: text.textContent!.trim(), at: probe.getBoundingClientRect().top };
      });
    });
    expect(baselines.length).toBeGreaterThanOrEqual(4);
    const at = baselines.map((b) => b.at);
    expect(Math.max(...at) - Math.min(...at), JSON.stringify(baselines)).toBeLessThanOrEqual(1);
  }
});

test('the headings stand at least 16 px under the search row', async ({ page, context }) => {
  await openNamed(page, context, 'Layout check deck', []);
  for (const prices of [false, true]) {
    if (prices) {
      await resize(page, { width: 1280, height: 800 });
      const view = await openDeckView(page);
      await view.getByRole('switch', { name: 'Show prices' }).click();
      await view.getByRole('button', { name: 'Done' }).click();
    }
    for (const [width, height] of [
      [375, 667],
      [744, 1133],
      [1280, 800],
      [1920, 1080],
    ]) {
      await resize(page, { width, height });
      await settle(page);
      const row = (await viewTrigger(page).boundingBox())!;
      const head = (await page.locator('.groups-area .group-header').first().boundingBox())!;
      expect
        .soft(head.y - row.y - row.height, `${width}, prices ${prices}`)
        .toBeGreaterThanOrEqual(15.5);
    }
  }
});

test('the rail and a small phone at large text leave no button alone on a row', async ({
  page,
  context,
}) => {
  const box = async (selector: string) =>
    (await page.locator('.detail-header ' + selector).boundingBox())!;
  await resize(page, { width: 667, height: 375 });
  await openNamed(page, context, 'Layout check deck', []);
  await settle(page);
  const status = await box('.deck-status-btn');
  const icon = await box('.tool-btn--cmdr');
  const insights = await box('.deck-insights-btn');
  const add = await box('.header-add-btn');
  expect.soft(icon.y).toBeGreaterThanOrEqual(status.y + status.height);
  expect.soft(icon.y + icon.height / 2).toBeCloseTo(insights.y + insights.height / 2, 0);
  expect.soft(add.y).toBeGreaterThanOrEqual(insights.y + insights.height);
  expect.soft(add.width).toBeCloseTo(status.width, 0);
  expect.soft(add.height).toBeLessThan(48);

  await resize(page, { width: 320, height: 568 });
  await textScale(page, 2);
  await settle(page);
  const small = await box('.tool-btn--cmdr');
  const beside = await Promise.all(['.deck-insights-btn', '.deck-more-btn'].map(box));
  expect(
    beside.some((b) => Math.abs(b.y + b.height / 2 - small.y - small.height / 2) < 1),
    JSON.stringify({ small, beside }),
  ).toBe(true);
});

test('Free arrange columns stay level under names of one, two and three lines', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'desktop-1280', 'three lines need a narrow wide-screen column');
  const deck = deck100();
  deck.cards.forEach((c, i) => {
    c.cardDetails['manaValue'] = (i % 8) + 1;
    c.cardDetails['prices'] = { usd: 1.25 };
  });
  await page.route('**/api/decks/' + deck.id, (r) =>
    r.fulfill({ json: { ...deck, format: 'commander' } }),
  );
  await openRoute(page, context, {
    id: 'deck',
    path: DECK,
    ready: '.view-trigger',
    signedIn: true,
  });
  const view = await openDeckView(page);
  await view.getByRole('switch', { name: 'Show prices' }).click();
  await view.getByRole('button', { name: 'Done' }).click();
  await pickDeckLayout(page, 'Free arrange');
  const names = [
    'Ramp',
    'Late game',
    'Late game answers',
    'Answers for opponents and late game cuts',
  ];
  for (const [i, name] of names.entries()) {
    await page.locator('.col-options').nth(i).click();
    await page.getByRole('menuitem', { name: 'Rename' }).click();
    await page.locator('.col-label-input').fill(name);
    await page.locator('.col-label-input').press('Enter');
  }
  await settle(page);
  await checkHeadings(page, 14, false, true);
  const columns = await page.locator('.free-col').evaluateAll((cols) =>
    cols.slice(0, 4).map((col) => {
      const top = (selector: string) =>
        Math.round(col.querySelector(selector)!.getBoundingClientRect().top);
      const words = document.createRange();
      words.selectNodeContents(col.querySelector('.free-col-label')!);
      return {
        lines: new Set(Array.from(words.getClientRects(), (r) => Math.round(r.top))).size,
        first: Math.round(words.getClientRects()[0].top),
        price: top('.group-price'),
        card: top('.free-card'),
      };
    }),
  );
  expect(columns.map((c) => c.lines)).toEqual([1, 1, 2, 3]);
  for (const key of ['first', 'price', 'card'] as const)
    expect.soft(new Set(columns.map((c) => c[key])).size, JSON.stringify(columns)).toBe(1);

  // Renaming the tallest name moves no card, in its own column or in the others.
  const cards = () =>
    page
      .locator('.free-card')
      .evaluateAll((all) => Array.from(all, (c) => Math.round(c.getBoundingClientRect().top)));
  const still = await cards();
  await page.locator('.col-options').nth(3).click();
  await page.getByRole('menuitem', { name: 'Rename' }).click();
  await expect(page.locator('.col-label-input')).toBeFocused();
  await settle(page);
  expect(await cards()).toEqual(still);
  await page.keyboard.press('Escape');
  await expect(page.locator('.col-label-input')).toHaveCount(0);
  await expect(page.locator('.col-options').nth(3)).toBeFocused();
  await settle(page);
  expect(await cards()).toEqual(still);

  // The field takes focus as it opens: the keys alone rename the column.
  await page.locator('.col-options').first().focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menuitem', { name: 'Rename' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('.col-label-input')).toBeFocused();
  await page.keyboard.type('Draw');
  await page.keyboard.press('Enter');
  await expect(page.locator('.free-col-label').first()).toHaveText('Draw');
});
