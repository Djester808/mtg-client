import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { noUnansweredApi, openRoute } from './support/open-route';
import { DEJAVU_200, setLook } from './support/look';

// The deck's text list (MtgEngine#586): the - / + buttons were 20 x 20 and sat at opacity 0
// until hover, so a phone had no visible control and a keyboard could not see the one it
// focused; row type was under the 12 px floor; at 200% text the name was crushed to "Asmo...".
// Touch is read from the project's `hasTouch`, never its name.

interface DeckCard {
  id: string;
  oracleId: string;
  quantity: number;
  cardDetails: { name: string; manaCost: string; oracleId: string };
}
const deck = JSON.parse(readFileSync(join(__dirname, 'fixtures', 'deck-detail.json'), 'utf8')) as {
  id: string;
  cards: DeckCard[];
};

// Real names, a long one and a seven-symbol cost: the worst a row has to hold.
const NAMES: [string, string][] = [
  ['Spellstutter Sprite', '{1}{U}'],
  ['Asmoranomardicadaistinaculdacar', '{B}{B}'],
  ['Elspeth, Sun’s Champion', '{4}{W}{W}{W}'],
  ['Jace, Vryn’s Prodigy // Jace, Telepath Unbound', '{1}{U}'],
  ['Progenitus', '{W}{W}{U}{U}{B}{B}{R}'],
];

async function openTextList(page: Page, context: BrowserContext) {
  const cards = NAMES.map(([name, manaCost], i) => {
    const base = structuredClone(deck.cards[0]);
    base.id = `f0000000-0000-4000-8000-0000000009${i}0`;
    base.oracleId = `0000bbbb-0000-4000-8000-0000000009${i}0`;
    base.quantity = i === 2 ? 12 : 1 + i;
    base.cardDetails = { ...base.cardDetails, name, manaCost, oracleId: base.oracleId };
    return base;
  });
  await page.route(`**/api/decks/${deck.id}`, (r) => r.fulfill({ json: { ...deck, cards } }));
  await page.route('**/api/collections/owned-oracle-ids', (r) => r.fulfill({ json: [] }));
  await page.route('**/api/preferences', (r) =>
    r.fulfill({ contentType: 'application/json', body: '{"deckLayout":"list"}' }),
  );
  const api = await openRoute(page, context, {
    id: 'deck-detail',
    path: '/deck/' + deck.id,
    ready: '.card-row',
    signedIn: true,
  });
  await page.evaluate(() => {
    const host = document.querySelector('app-deck-detail')!;
    const ng = (window as unknown as { ng: Record<string, (el: Element) => unknown> }).ng;
    (ng['getComponent'](host) as { setTextStyle(on: boolean): void }).setTextStyle(true);
    ng['applyChanges'](host);
  });
  await expect(page.locator('.card-row.list-row').first()).toBeVisible();
  // CI draws both font tokens in DejaVu Sans, about 18% wider than Segoe UI.
  await setLook(page, { font: "'DejaVu Sans'", scale: 1 });
  return api;
}

/** Opacity of an element as drawn: its own times every ancestor's. */
const drawnOpacity = (page: Page, selector: string) =>
  page
    .locator(selector)
    .first()
    .evaluate((el) => {
      let o = 1;
      for (let n: Element | null = el; n; n = n.parentElement) o *= +getComputedStyle(n).opacity;
      return o;
    });

test('by touch the - and + buttons are visible and --ctl-h square', async ({
  page,
  context,
}, info) => {
  const api = await openTextList(page, context);
  const { hasTouch, viewport } = info.project.use;
  const big = hasTouch || (viewport?.width ?? 1280) < 640;
  const ctl = await page.evaluate(() =>
    parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ctl-h')),
  );
  expect(ctl).toBe(big ? 44 : 36);
  const boxes = await page.locator('.list-row .list-btn').evaluateAll((els) =>
    // Layout size: the rows animate in (a scale), which a bounding box would include.
    els.map((e) => ({ w: (e as HTMLElement).offsetWidth, h: (e as HTMLElement).offsetHeight })),
  );
  expect(boxes.length).toBeGreaterThan(0);
  for (const b of boxes) {
    expect(b.w, 'button width').toBe(ctl);
    expect(b.h, 'button height').toBe(ctl);
  }
  if (hasTouch) {
    // Polled: the rows fade in (card-tile-in), and the drawn opacity counts the row's own.
    await expect
      .poll(() => drawnOpacity(page, '.list-row .list-btn'), { message: 'drawn at rest on touch' })
      .toBe(1);
  } else {
    await page.mouse.move(0, 0);
    expect(await drawnOpacity(page, '.list-row .list-btn'), 'a mouse shows them on hover').toBe(0);
    await page.locator('.list-row').first().hover();
    await expect.poll(() => drawnOpacity(page, '.list-row .list-btn')).toBe(1);
  }
  noUnansweredApi(api);
});

test('a key reaches the - and + buttons and they are drawn while focused', async ({
  page,
  context,
}) => {
  await openTextList(page, context);
  await page.mouse.move(0, 0);
  await page.locator('.list-row [class*="card-open"], .list-row > button').first().focus();
  let seen = false;
  for (let i = 0; i < 6 && !seen; i++) {
    await page.keyboard.press('Tab');
    seen = await page.evaluate(() => !!document.activeElement?.matches('.list-row .list-btn'));
  }
  expect(seen, 'Tab reaches a - / + button').toBe(true);
  await expect
    .poll(() =>
      page.evaluate(() => {
        let o = 1;
        for (let n: Element | null = document.activeElement; n; n = n.parentElement)
          o *= +getComputedStyle(n).opacity;
        return o;
      }),
    )
    .toBe(1);
});

// A seven-symbol cost (Progenitus) at 375 px pushed the - / + onto a line of their own, a 44 px
// row holding nothing else. The cost and the buttons wrap as one, so the buttons keep company.
test('the - and + buttons never sit alone on a line', async ({ page, context }) => {
  await openTextList(page, context);
  const rows = await page.locator('.list-row').evaluateAll((els) =>
    els.map((row) => {
      const actions = row.querySelector('.list-actions')!.getBoundingClientRect();
      const others = ['.list-qty', '.list-name', '.list-mana']
        .map((s) => row.querySelector(s)?.getBoundingClientRect())
        .filter((b): b is DOMRect => !!b);
      return {
        text: row.querySelector('.list-name')!.textContent!.trim(),
        shared: others.some((b) => b.top < actions.bottom && b.bottom > actions.top),
      };
    }),
  );
  expect(rows.length).toBeGreaterThan(0);
  for (const r of rows) expect(r.shared, r.text + ' buttons share a line').toBe(true);
});

test('row type is at least 12 px', async ({ page, context }) => {
  await openTextList(page, context);
  const sizes = await page
    .locator('.list-row')
    .first()
    .evaluate((row) =>
      [row, ...Array.from(row.querySelectorAll('*'))]
        .filter((el) =>
          Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent!.trim()),
        )
        .map((el) => ({
          cls: el.className.toString(),
          px: parseFloat(getComputedStyle(el).fontSize),
        })),
    );
  expect(sizes.length).toBeGreaterThan(0);
  for (const s of sizes) expect(s.px, s.cls).toBeGreaterThanOrEqual(12);
});

test('at 200% text a name keeps eight characters, whole, inside the row', async ({
  page,
  context,
}) => {
  await openTextList(page, context);
  await setLook(page, DEJAVU_200);
  const rows = await page.locator('.list-row').evaluateAll((els) =>
    els.map((row) => {
      const name = row.querySelector('.list-name') as HTMLElement;
      const probe = document.createElement('span');
      probe.style.cssText = 'display:inline-block;width:8ch;visibility:hidden';
      name.appendChild(probe);
      const eightCh = probe.getBoundingClientRect().width;
      probe.remove();
      return {
        text: name.textContent!.trim(),
        width: name.getBoundingClientRect().width,
        eightCh,
        clipped: name.scrollWidth > name.clientWidth + 1,
        rowOverflow: row.scrollWidth > row.clientWidth + 1,
        rowRight: row.getBoundingClientRect().right,
        viewport: window.innerWidth,
      };
    }),
  );
  for (const r of rows) {
    expect(r.width, r.text + ' width').toBeGreaterThanOrEqual(r.eightCh);
    expect(r.clipped, r.text + ' is not cut off').toBe(false);
    expect(r.rowOverflow, r.text + ' row overflow').toBe(false);
    expect(r.rowRight, r.text + ' row on screen').toBeLessThanOrEqual(r.viewport);
  }
});
