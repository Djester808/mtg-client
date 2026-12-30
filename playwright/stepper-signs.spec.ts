import type { BrowserContext, Locator, Page } from '@playwright/test';
import deck from './fixtures/deck-detail.json';
import {
  capture,
  COMMANDER_ROUTE,
  expect,
  LIFE_TABLE,
  openRoute,
  openScreen,
  routeCommanderPage,
  routeFixtures,
  seedTable,
  settle,
  settleLayout,
  test,
  textScale,
} from './support/kit';

// MtgEngine#780: once buttons drew the body font, a typed − or + sat low in its button (3 px on the
// seat sheet, 4.5 px at 200% text). The steppers draw the icons instead. Each sign's drawn ink is
// compared with its button's centre.

/** Where the ink of `button`'s sign sits against the button's centre, in CSS px. */
async function signOffset(page: Page, button: Locator) {
  await button.scrollIntoViewIfNeeded();
  // A row's stepper shows on hover only; the sign is measured as drawn when it shows.
  await button.evaluate((el) => {
    // The buttons fade colour changes, and the blank shot below has to be blank at once.
    for (let n: HTMLElement | null = el as HTMLElement; n; n = n.parentElement) {
      n.style.setProperty('transition', 'none', 'important');
      if (getComputedStyle(n).opacity !== '1') n.style.setProperty('opacity', '1', 'important');
    }
  });
  await settle(page);
  const box = (await button.boundingBox())!;
  const x = Math.floor(box.x);
  const y = Math.floor(box.y);
  const clip = {
    x,
    y,
    width: Math.ceil(box.x + box.width) - x,
    height: Math.ceil(box.y + box.height) - y,
  };
  const shoot = async () => (await page.screenshot({ clip })).toString('base64');
  const drawn = await shoot();
  // The same button with no sign: what differs between the two is the sign's ink.
  await button.evaluate((el) =>
    (el as HTMLElement).style.setProperty('color', 'transparent', 'important'),
  );
  const blank = await shoot();
  await button.evaluate((el) => (el as HTMLElement).style.removeProperty('color'));
  const ink = await page.evaluate(
    async ([a, b, cssWidth]) => {
      const read = async (png: string) => {
        const img = new Image();
        img.src = 'data:image/png;base64,' + png;
        await img.decode();
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        const g = canvas.getContext('2d')!;
        g.drawImage(img, 0, 0);
        return g.getImageData(0, 0, img.width, img.height);
      };
      const [on, off] = [await read(a as string), await read(b as string)];
      let left = Infinity;
      let top = Infinity;
      let right = -1;
      let bottom = -1;
      for (let row = 0; row < on.height; row++)
        for (let col = 0; col < on.width; col++) {
          const i = (row * on.width + col) * 4;
          const diff = Math.max(
            Math.abs(on.data[i] - off.data[i]),
            Math.abs(on.data[i + 1] - off.data[i + 1]),
            Math.abs(on.data[i + 2] - off.data[i + 2]),
          );
          if (diff < 24) continue;
          left = Math.min(left, col);
          right = Math.max(right, col + 1);
          top = Math.min(top, row);
          bottom = Math.max(bottom, row + 1);
        }
      const ratio = on.width / (cssWidth as number);
      return right < 0 ? null : { x: (left + right) / 2 / ratio, y: (top + bottom) / 2 / ratio };
    },
    [drawn, blank, clip.width] as const,
  );
  expect(ink, 'the button draws a sign').not.toBeNull();
  return {
    dx: +(ink!.x - (box.x + box.width / 2 - x)).toFixed(2),
    dy: +(ink!.y - (box.y + box.height / 2 - y)).toFixed(2),
    width: +box.width.toFixed(2),
    height: +box.height.toFixed(2),
  };
}

/** Every button `buttons` finds draws its sign on its centre, at 100% and 200% text. The font's own
 * rounding on Linux moves a sign by up to 1.06 px, so a quarter pixel is allowed on top of one. */
async function centred(
  page: Page,
  buttons: Locator,
  where: string,
  count: number,
  scales: readonly (1 | 2)[] = [1, 2],
) {
  await expect(buttons.nth(count - 1), where).toBeAttached();
  for (const scale of scales) {
    await textScale(page, scale);
    await settleLayout(page);
    for (let i = 0; i < count; i++) {
      const at = await signOffset(page, buttons.nth(i));
      const name = `${where}, button ${i + 1}, ${scale * 100}% text`;
      expect.soft(Math.abs(at.dx), `${name}: off centre sideways`).toBeLessThanOrEqual(1.25);
      expect.soft(Math.abs(at.dy), `${name}: off centre up or down`).toBeLessThanOrEqual(1.25);
    }
    await capture(
      page,
      `${where.replaceAll(' ', '-')}-${scale * 100}`,
      buttons.first().locator('..'),
    );
  }
  await textScale(page, 1);
}

async function seatSheet(page: Page, context: BrowserContext) {
  await seedTable(context, 4);
  await openRoute(page, context, LIFE_TABLE);
  await page.locator('.seat-menu').first().click();
  await centred(page, page.locator('app-seat-sheet .step'), 'seat sheet', 2);
}

/** The × on the seat sheet and on its backdrop picker. */
async function closeSigns(page: Page, context: BrowserContext) {
  await seedTable(context, 4);
  await openRoute(page, context, LIFE_TABLE);
  await page.locator('.seat-menu').first().click();
  await centred(page, page.locator('.sheet-close'), 'seat sheet close', 1);
  await page.getByRole('tab', { name: 'Seat' }).click();
  await page
    .locator('app-seat-sheet .sheet-body button')
    .filter({ hasText: /backdrop|picture|art|image/i })
    .first()
    .click();
  await centred(page, page.locator('.picker-close'), 'backdrop picker close', 1);
}

async function homeSortArrow(page: Page, context: BrowserContext) {
  await routeFixtures(page);
  await openRoute(page, context, { id: 'home', path: '/', ready: 'app-home', signedIn: true });
  await centred(page, page.locator('.sort-dir-btn'), 'home sort arrow', 1);
}

async function commanderZoom(page: Page, context: BrowserContext) {
  await routeFixtures(page);
  await routeCommanderPage(page);
  await openRoute(page, context, { ...COMMANDER_ROUTE, ready: '.cd-hero' });
  await centred(page, page.locator('.cd-zoom-btn'), 'commander zoom', 2);
}

async function openDeck(page: Page, context: BrowserContext, preferences: object) {
  await routeFixtures(page);
  await page.route(`**/api/decks/${deck.id}`, (r) => r.fulfill({ json: deck }));
  await page.route('**/api/collections/owned-oracle-ids', (r) => r.fulfill({ json: [] }));
  await page.route('**/api/preferences', (r) => r.fulfill({ json: preferences }));
  await openRoute(page, context, {
    id: 'deck-detail',
    path: '/deck/' + deck.id,
    ready: 'app-deck-detail',
    signedIn: true,
  });
}

async function deckZoom(page: Page, context: BrowserContext) {
  await openDeck(page, context, {});
  // The deck's zoom is in its View panel (MtgEngine#847).
  await expect(page.locator('.ctrl-row').first()).toBeAttached();
  await page.getByRole('button', { name: /^View:/ }).click();
  await centred(
    page,
    page.getByRole('dialog', { name: 'View', exact: true }).locator('.zoom-btn'),
    'deck zoom',
    2,
  );
}

async function deckList(page: Page, context: BrowserContext) {
  await openDeck(page, context, { deckLayout: 'list' });
  await page.evaluate(() => {
    const host = document.querySelector('app-deck-detail')!;
    const ng = (window as unknown as { ng: Record<string, (el: Element) => unknown> }).ng;
    (ng['getComponent'](host) as { setTextStyle(on: boolean): void }).setTextStyle(true);
    ng['applyChanges'](host);
  });
  await centred(page, page.locator('.card-row.list-row .list-btn'), 'deck list', 2);
}

/** The strip on a deck tile, shown under the pointer. */
async function deckTile(page: Page, context: BrowserContext) {
  await openDeck(page, context, {});
  // The last tile: the tiles of a column overlap, and only the last shows its whole foot.
  const tile = page.locator('app-card-tile').last();
  await tile.hover();
  await centred(page, tile.locator('.ctrl-btn'), 'deck tile', 2);
}

/** Build swaps the binder into the side list, whose rows carry their own steppers. */
async function binderSideList(page: Page, context: BrowserContext) {
  await openScreen(page, context, 'binder');
  await page.getByRole('button', { name: /^View:/ }).click();
  const view = page.getByRole('dialog', { name: 'View', exact: true });
  await view.getByRole('button', { name: 'Build', exact: true }).click();
  // A phone at 200% text has no room for the pair beside the name: only the sheet is left.
  const fingers = await page.evaluate(() => matchMedia('(pointer: coarse)').matches);
  const buttons = page.locator('app-card-side-list .row-btn');
  await centred(page, buttons, 'side list', 2, fingers ? [1] : [1, 2]);
  if (!fingers) return;
  await textScale(page, 2);
  await expect(buttons.first()).toBeHidden();
}

async function binderViewZoom(page: Page, context: BrowserContext) {
  await openScreen(page, context, 'binder');
  await page.getByRole('button', { name: /^View:/ }).click();
  await centred(
    page,
    page.getByRole('dialog', { name: 'View', exact: true }).locator('.zoom-btn'),
    'binder view zoom',
    2,
  );
}

for (const [name, surface] of [
  ['seat sheet', seatSheet],
  ['commander zoom', commanderZoom],
  ['deck zoom', deckZoom],
  ['deck list steppers', deckList],
  ['binder view zoom', binderViewZoom],
  ['deck tile steppers', deckTile],
  ['side list steppers', binderSideList],
  ['close signs', closeSigns],
  ['home sort arrow', homeSortArrow],
] as const)
  test(`${name}: each sign is centred in its button`, async ({ page, context }, info) => {
    test.skip(!['se-375', 'desktop-1280'].includes(info.project.name), 'one phone and one desktop');
    await surface(page, context);
  });
