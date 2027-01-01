import type { BrowserContext, Page } from '@playwright/test';
import {
  capture,
  ctlHeight,
  expect,
  fonts,
  noHorizontalScroll,
  openRoute,
  openScreen,
  resize,
  settleLayout,
  sweep,
  test,
} from './support/kit';
import { ROUTES } from './routes';

// MtgEngine#890: Home and Add cards draw one set picker, on the shared dropdown.

const SETS = [
  { code: 'ltc', name: 'The Lord of the Rings: Tales of Middle-earth Commander', cardCount: 1234 },
  { code: 'pafr', name: 'Adventures in the Forgotten Realms Promos', cardCount: 1 },
  ...[
    'Alpha',
    'Bloomburrow',
    'Dominaria United',
    'Duskmourn: House of Horror',
    'Foundations',
    'Kaldheim',
    'Lorwyn',
    'Mirrodin',
    'Onslaught',
    'Tempest',
    'Zendikar Rising',
  ].map((name, i) => ({ code: 's' + (i + 10), name, cardCount: 100 + i })),
].map((s) => ({ ...s, releasedAt: null }));

const HOSTS = ['home', 'add'] as const;
const scopeOf = (host: string) =>
  host === 'home' ? 'app-home' : 'app-card-search-panel.is-open .panel-filters';

const PROJECTS = ['desktop-1280', 'se-375', 'fold-344', 'phone-landscape', 'ipad-744'];

test.beforeEach(({}, info) => {
  test.skip(!PROJECTS.includes(info.project.name));
});

async function open(page: Page, context: BrowserContext, host: string, fail = 0) {
  let failures = fail;
  if (host === 'add') await openScreen(page, context, 'binder');
  await page.route('**/api/cards/sets*', (r) =>
    failures-- > 0 ? r.fulfill({ status: 500, json: {} }) : r.fulfill({ json: SETS }),
  );
  await page.route('**/api/cards/search*', (r) => r.fulfill({ json: [] }));
  await fonts(page, 'dejavu');
  if (host === 'home') await openRoute(page, context, ROUTES.find((r) => r.id === 'home')!);
  else await page.locator('.header-actions .add-btn').click();
  await reveal(page, host);
  await settleSets(page);
}

/** The set list is read 350 ms after a change, by a clock the kit has stopped (#1108). */
async function settleSets(page: Page) {
  const read = page.waitForResponse('**/api/cards/sets*', { timeout: 10_000 }).catch(() => null);
  await page.clock.setFixedTime((await page.evaluate(() => Date.now())) + 5000);
  await read;
}

/** A phone keeps the Add cards filters behind their pill. */
async function reveal(page: Page, host: string) {
  const picker = page.locator(
    scopeOf(host) + ' app-set-picker, ' + scopeOf(host) + ' .set-trigger',
  );
  if (!(await picker.first().isVisible())) {
    const toggle = page.locator(scopeOf(host) + ' .fx-toggle[aria-expanded=false]');
    if (await toggle.isVisible()) await toggle.click();
  }
  await settleLayout(page);
}

const button = (page: Page, host: string) =>
  page.locator(scopeOf(host)).getByRole('combobox', { name: /^Set: / });

for (const host of HOSTS) {
  test(
    host + ': the set picker is the shared dropdown, with find, symbols and counts',
    async ({ page, context }, info) => {
      await open(page, context, host);
      const set = button(page, host);
      await expect(set).toHaveAccessibleName('Set: All sets');
      const phone = page.viewportSize()!.width < 640;
      expect((await set.boundingBox())!.height).toBeCloseTo(
        ctlHeight(info.project.use.hasTouch, page.viewportSize()!.width),
        0,
      );
      await capture(page, host + '-closed');

      await set.press('Enter');
      const menu = page.locator('.asm-menu');
      const rows = menu.getByRole('option');
      await expect(rows).toHaveCount(SETS.length + 1);
      await expect(rows.first()).toHaveAccessibleName(/All sets/);
      await expect(rows.nth(1).locator('app-set-icon img')).toHaveCount(1);
      await expect(rows.nth(1).locator('.asm-detail')).toHaveText('1,234');
      await expect(menu.getByRole('combobox', { name: 'Find an option' })).toBeVisible();
      if (phone) {
        await expect(page.getByRole('dialog', { name: 'Set' })).toBeVisible();
        await expect(menu.getByRole('button', { name: 'Close sets' })).toBeVisible();
      }
      await settleLayout(page);
      await capture(page, host + '-open');

      const find = menu.getByRole('combobox', { name: 'Find an option' });
      await find.fill('pafr');
      await expect(rows).toHaveCount(1);
      await find.press('Enter');
      await expect(menu).toHaveCount(0);
      await expect(set).toBeFocused();
      await expect(set).toHaveAccessibleName(
        'Set: PAFR · Adventures in the Forgotten Realms Promos',
      );
      await capture(page, host + '-chosen');

      const clear = page.locator(scopeOf(host)).getByRole('button', { name: 'Clear set filter' });
      const box = (await clear.boundingBox())!;
      const size = ctlHeight(info.project.use.hasTouch, page.viewportSize()!.width);
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(size - 0.5);
      await clear.press('Enter');
      await expect(set).toHaveAccessibleName('Set: All sets');
      await expect(set).toBeFocused();
      await expect(clear).toHaveCount(0);
    },
  );

  test(
    host + ': a failed set list says so in the list and Try again reads it',
    async ({ page, context }) => {
      await open(page, context, host, 1);
      await button(page, host).click();
      const menu = page.locator('.asm-menu');
      await expect(menu).toContainText("Sets didn't load");
      await expect(menu.getByRole('option')).toHaveCount(0);
      await capture(page, host + '-failed');
      await menu.getByRole('button', { name: 'Try again' }).click();
      await expect(menu.getByRole('option')).toHaveCount(SETS.length + 1);
    },
  );

  test(
    host + ': the keyboard alone reaches Try again in the set list',
    async ({ page, context }) => {
      await open(page, context, host, 1);
      const menu = page.locator('.asm-menu');
      const retry = menu.getByRole('button', { name: 'Try again' });
      await button(page, host).focus();
      await page.keyboard.press('Enter');
      await expect(menu).toContainText("Sets didn't load");
      // A sheet holds Close before it.
      for (let i = 0; i < 4 && !(await retry.evaluate((e) => e === document.activeElement)); i++)
        await page.keyboard.press('Tab');
      await expect(retry).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(menu.getByRole('option')).toHaveCount(SETS.length + 1);
    },
  );

  test(
    host + ': a long name judged too tall stays the code after a search',
    async ({ page, context }) => {
      await open(page, context, host);
      await resize(page, { width: 320, height: 667 });
      await reveal(page, host);
      const set = button(page, host);
      await set.click();
      await page.locator('.asm-menu [role=option]').nth(1).click();
      const label = set.locator('.asm-label');
      await expect(label).toHaveText('LTC');
      // Each search hands the picker a new list of the same sets.
      const read = page.waitForResponse('**/api/cards/search*');
      if (host === 'home') await page.locator('app-home .search-input').fill('elf');
      else
        await page
          .locator(scopeOf(host) + ' .rarity-badge')
          .first()
          .click();
      await page.clock.setFixedTime((await page.evaluate(() => Date.now())) + 5000);
      await read;
      await settleLayout(page);
      await expect(label).toHaveText('LTC', { timeout: 2000 });
    },
  );

  test(host + ': a one-word name is never split', async ({ page, context }) => {
    test.setTimeout(180_000);
    await open(page, context, host);
    await button(page, host).click();
    await page.locator('.asm-menu [role=option]', { hasText: 'Bloomburrow' }).click();
    await sweep(page, {
      widths: [320, 375, { width: 667, height: 375 }, 700, 768, 1280],
      scales: [1, 2],
      each: async ({ where }) => {
        await reveal(page, host);
        const label = button(page, host).locator('.asm-label');
        await expect.soft(label, where).toHaveText(/^(Bloomburrow|S11)$/, { timeout: 2000 });
        await expect
          .poll(
            () =>
              label.evaluate((el) => {
                const range = document.createRange();
                range.selectNodeContents(el);
                return new Set(Array.from(range.getClientRects(), (r) => Math.round(r.top))).size;
              }),
            { message: where, timeout: 2000 },
          )
          .toBe(1);
        await capture(page, host + '-word-' + where);
      },
    });
  });

  test(
    host + ': the list and the chosen set fit every width and text size',
    async ({ page, context }) => {
      test.setTimeout(240_000);
      await open(page, context, host);
      await sweep(page, {
        widths: [320, 375, { width: 667, height: 375 }, 768, 1280, 1920],
        scales: [1, 2],
        each: async ({ where }) => {
          await reveal(page, host);
          const set = button(page, host);
          await set.scrollIntoViewIfNeeded();
          await set.click();
          const menu = page.locator('.asm-menu');
          await expect(menu.getByRole('option').first()).toBeVisible();
          await settleLayout(page);
          await capture(page, host + '-open-' + where);
          const out = await menu.locator('section').evaluate((el) => {
            const box = el.getBoundingClientRect();
            return [
              -box.left,
              box.right - innerWidth,
              -box.top,
              box.bottom - innerHeight,
              ...Array.from(
                el.querySelectorAll('.choices, .name, .asm-detail'),
                (item) => item.scrollWidth - item.clientWidth,
              ),
            ];
          });
          expect.soft(Math.max(...out), where + ' list').toBeLessThanOrEqual(0.5);
          await menu.getByRole('option').nth(1).click();
          await expect(menu).toHaveCount(0);
          await expect(set).toHaveAccessibleName(/LTC/);
          await settleLayout(page);
          await capture(page, host + '-chosen-' + where);
          await noHorizontalScroll(page, where, true);
          // The longest name: symbol and code on one line for large text on a phone, else
          // the name in at most three. Clear stands on the field's row either way.
          const shape = await set.evaluate((el) => {
            const label = el.querySelector<HTMLElement>('.asm-label')!;
            const clear = el.closest('app-set-picker')!.querySelector('.set-clear')!;
            const a = el.getBoundingClientRect();
            const b = clear.getBoundingClientRect();
            const line = parseFloat(getComputedStyle(label).lineHeight);
            // The field and clear, and whatever else stands on their line.
            const row = el.closest('.panel-filters, .filter-row')!;
            const middle = row.getBoundingClientRect();
            const alone = !Array.from(row.querySelectorAll('.fx-cmc, .fx-rarities')).some((e) => {
              const r = e.getBoundingClientRect();
              return r.height > 0 && r.top < a.bottom && r.bottom > a.top;
            });
            const scale = Number(getComputedStyle(el).getPropertyValue('--text-scale') || 1);
            return {
              off: alone ? Math.abs((a.left + b.right) / 2 - (middle.left + middle.right) / 2) : 0,
              over: a.width - 240 * scale,
              text: label.textContent!.trim(),
              lines: Math.round(label.offsetHeight / line),
              oneRow: b.left >= a.right && b.top < a.bottom && b.bottom > a.top,
              large: document.documentElement.hasAttribute('data-large-text'),
              phone: innerWidth < 640,
            };
          });
          expect.soft(shape.oneRow, where + ' clear on the row').toBe(true);
          expect.soft(shape.over, where + ' wider than 240 px').toBeLessThanOrEqual(0.5);
          if (host === 'add') expect.soft(shape.off, where + ' off centre').toBeLessThanOrEqual(2);
          if (shape.large && shape.phone) {
            expect.soft(shape.text, where).toBe('LTC');
            expect.soft(shape.lines, where).toBe(1);
          } else expect.soft(shape.lines, where + ' ' + shape.text).toBeLessThanOrEqual(3);
          await page
            .locator(scopeOf(host))
            .getByRole('button', { name: 'Clear set filter' })
            .click();
        },
      });
    },
  );
}

test('Home draws the set before Sort, as Add cards does', async ({ page, context }) => {
  await open(page, context, 'home');
  const order = await page.evaluate(() => {
    const set = document.querySelector('app-home app-set-picker, app-home .set-dropdown-wrap')!;
    const sort = document.querySelector('app-home .sort-radios')!;
    return !!(set.compareDocumentPosition(sort) & Node.DOCUMENT_POSITION_FOLLOWING);
  });
  expect(order).toBe(true);
});
