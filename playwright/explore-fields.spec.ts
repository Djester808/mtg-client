import { type Locator, type Page } from '@playwright/test';
import {
  test,
  expect,
  openRoute,
  fonts,
  sweep,
  findTextLayout,
  noHorizontalScroll,
  capture,
  settleLayout,
  ctlHeight,
} from './support/kit';
import binder from './fixtures/collection-detail.json';
import decks from './fixtures/decks.json';
import commanders from './fixtures/commanders.json';

const path = '/community/explore';
const filters =
  'q=Ring&section=artifact&sort=mv&view=grid&dir=asc&group=rarity&color=U&type=Artifact&rarity=rare&with=Ring&without=Lotus&limit=3';
const directory =
  'd_q=Atraxa&d_identity=WUBG&d_mode=exact&d_window=all&d_sort=rank&d_dir=asc&d_page=2&d_pageSize=20';
const unknown = (query: string) => query.replace(/=[^&]+/g, '=unknown');
const subject = commanders[0];
const entry = {
  name: subject.name,
  card: { ...subject, cardId: subject.oracleId },
  kind: 'commander',
  quantity: 1,
  synergy: null,
  decks: null,
  potential: null,
  inclusion: null,
  trend: null,
};
const details = '/explore/commanders/' + subject.oracleId;
const fetchedAt = '2026-06-12T00:00:00Z';

async function requests(page: Page) {
  const calls: string[] = [];
  await page.route('**/api/explore/**', (r) => {
    const { pathname, search, searchParams } = new URL(r.request().url());
    calls.push(pathname + search);
    const invalid = () =>
      r.fulfill({ status: 400, json: { status: 400, detail: 'Choose valid filters.' } });
    if (
      searchParams.get('variant') === 'unknown' ||
      /[^CWUBRG]/i.test(searchParams.get('identity') ?? '') ||
      (searchParams.has('window') && searchParams.get('window') !== 'all')
    )
      return invalid();
    if (pathname.endsWith('/search')) {
      if (
        !['card', 'commander'].includes(searchParams.get('kind') ?? '') ||
        (searchParams.get('q')?.length ?? 0) > 200
      )
        return invalid();
      return r.fulfill({ json: search === '?q=At&kind=commander' ? [entry] : [] });
    }
    if (pathname.endsWith(subject.oracleId))
      return r.fulfill({
        json: {
          subject,
          kind: 'commander',
          variant: searchParams.get('variant'),
          hasPage: true,
          fetchedAt,
          source: 'edhrec',
          sections: [
            {
              tag: 'artifact',
              title: 'Artifacts',
              cards: [
                {
                  ...entry,
                  kind: 'card',
                  card: binder.cards[0].cardDetails,
                  name: binder.cards[0].cardDetails.name,
                },
              ],
            },
          ],
          similar: [],
          charts: [],
          commanders: [],
          variants: [
            { key: '', label: 'All decks', decks: null },
            { key: 'budget', label: 'Budget', decks: null },
            { key: 'expensive', label: 'Expensive', decks: null },
            ...Array.from({ length: 5 }, (_, i) => ({
              key: 'bracket-' + (i + 1),
              label: 'Bracket ' + (i + 1),
              decks: null,
            })),
            ...['Tokens', 'Counters', 'Artifacts', 'Legendary creatures and planeswalkers'].map(
              (label) => ({
                key: 'theme-' + label.toLowerCase().replaceAll(' ', '-'),
                label,
                decks: 12345,
              }),
            ),
          ],
          rank: null,
          salt: null,
          deckCount: null,
          potentialDecks: null,
        },
      });
    return r.fulfill({
      json: {
        commanders: [],
        fetchedAt,
        total: 0,
        page: 1,
        pageSize: Number(searchParams.get('pageSize')) || 40,
        window: 'all',
      },
    });
  });
  return calls;
}
test.beforeEach(async ({}, info) =>
  test.skip(
    !['desktop-1280', 'se-375', 'forced-colors'].includes(info.project.name),
    'Two pointer types and forced colors',
  ),
);
/** Where the Filters sheet stands in for the row of fields (MtgEngine#1195). */
const compact = (page: Page) => {
  const { width, height } = page.viewportSize()!;
  return width < 640 || (height <= 540 && width > height);
};
const openFilters = (scope: Page | Locator) => scope.locator('.filters-trigger').first().click();
for (const bad of [false, true]) {
  test(
    'shared links retain Explore and directory requests ' +
      (bad ? 'with unknown values' : 'with every filter'),
    async ({ page, context }) => {
      const calls = await requests(page);
      const query = filters + '&' + directory;
      await openRoute(page, context, {
        id: 'explore',
        path: path + '?' + (bad ? unknown(query) : query),
        ready: '.explore-search',
      });
      await page.locator('app-explore summary').click();
      await expect(
        page.locator(bad ? 'app-commander-directory app-load-error' : '.directory-rows'),
      ).toBeVisible();

      expect(calls).toEqual([
        '/api/explore/commanders',
        '/api/explore/directory?' +
          (bad
            ? 'q=unknown&identity=unknown&mode=unknown&sort=unknown&dir=unknown&page=unknown&pageSize=unknown'
            : 'q=Atraxa&identity=WUBG&mode=exact&sort=rank&dir=asc&page=2&pageSize=20'),
      ]);
      await expect(page.locator('app-commander-directory app-search-input input')).toHaveValue(
        bad ? 'unknown' : 'Atraxa',
      );
      const native = await page.locator('app-explore select').count();
      await openRoute(page, context, {
        id: 'details',
        path:
          details +
          '?' +
          (bad ? unknown(filters + '&variant=budget') : filters + '&variant=budget'),
        ready: bad ? 'app-explore app-load-error' : '.variant-label',
      });

      expect(calls.slice(2)).toEqual([
        '/api' + details + '?variant=' + (bad ? 'unknown' : 'budget'),
      ]);
      expect(native).toBe(0);
      await expect(page.locator('app-explore select')).toHaveCount(0);
      if (!bad) {
        if (compact(page)) {
          // A phone shows Sort on the page and holds the rest in the Filters sheet.
          await expect(page.locator('.sheet-sort .asm-label')).toHaveText('Sort Mana value');
          await openFilters(page);
          await expect(page.locator('.sheet-fields .asm-label')).toHaveText([
            'Artifacts',
            'Blue',
            'Rare',
            'Artifact',
            'Ascending',
            'Cards',
            'Rarity',
          ]);
        } else {
          await expect(page.locator('.explore-filters .asm-label')).toHaveText([
            'Artifacts',
            'Mana value',
            'Ascending',
            'Cards',
            'Rarity',
            'Blue',
            'Rare',
            'Artifact',
          ]);
        }
        await expect(page.getByLabel('Filter cards', { exact: true })).toHaveValue('Ring');
        await expect(page.getByLabel('WITH cards', { exact: true })).toHaveValue('Ring');
        await expect(page.getByLabel('WITHOUT cards', { exact: true })).toHaveValue('Lotus');
      }
    },
  );
}
test('the names hint stands directly under WITH and WITHOUT and describes both', async ({
  page,
  context,
}) => {
  await requests(page);
  await openRoute(page, context, { id: 'explore', path, ready: '.explore-search' });
  if (compact(page)) {
    await openFilters(page);
    // The sheet still slides in; boxes taken on the way disagree by a fraction.
    await settleLayout(page);
  }
  const hint = page.locator('#card-filter-hint');
  const fields = ['WITH cards', 'WITHOUT cards'].map((name) =>
    page.getByLabel(name, { exact: true }),
  );
  const boxes = await Promise.all(fields.map((field) => field.boundingBox()));
  const lowest = Math.max(...boxes.map((box) => box!.y + box!.height));
  const top = (await hint.boundingBox())!.y;
  expect(top - lowest).toBeGreaterThanOrEqual(0);
  expect(top - lowest).toBeLessThanOrEqual(8);
  expect((await hint.boundingBox())!.x).toBe(boxes[0]!.x);
  for (const field of fields)
    await expect(field).toHaveAttribute('aria-describedby', 'card-filter-hint');
  await capture(page, 'explore-card-pair', page.locator('.card-pair'));
});
test('a menu with nothing beside it fits its own choice, not the longest one', async ({
  page,
  context,
}, info) => {
  await requests(page);
  await openRoute(page, context, {
    id: 'explore',
    path: details,
    ready: '.add-card',
    signedIn: true,
  });
  await page.route('**/api/decks', (r) =>
    r.fulfill({
      json: [{ ...decks[0], name: 'The longest deck name a player has ever typed for Krenko' }],
    }),
  );
  const height = ctlHeight(!!info.project.use.hasTouch, page.viewportSize()!.width);
  const variant = page.locator('.variant-label .asm-btn');
  expect((await variant.boundingBox())!.height).toBeCloseTo(height, 0);
  expect((await variant.boundingBox())!.width).toBeLessThan(160);
  await page.locator('.add-card').first().click();
  const destination = page.getByRole('combobox', { name: /^Destination:/ });
  await expect(destination).toHaveText('Choose a deck');
  // The dialog still scales in; a box measured on the way is a little too small.
  await settleLayout(page);
  await capture(page, 'explore-destination-closed', page.locator('.explore-dialog'));
  expect((await destination.boundingBox())!.height).toBeCloseTo(height, 0);
  expect((await destination.boundingBox())!.width).toBeLessThan(200);
});
test('keyboard choice and Escape leave focus and neighboring controls in place', async ({
  page,
  context,
}) => {
  const calls = await requests(page);
  await openRoute(page, context, { id: 'explore', path, ready: '.explore-search' });
  const button = page.locator('.explore-search .asm-btn');
  await expect(button).toHaveCount(1, { timeout: 1000 });
  const border = () => button.evaluate((e) => getComputedStyle(e).borderColor);
  // At rest, before focus: a focused button may already wear the accent.
  const resting = await border();
  for (let i = 0; i < 40 && !(await button.evaluate((el) => el === document.activeElement)); i++)
    await page.keyboard.press('Tab');
  await expect(button).toBeFocused();
  const boxes = () =>
    page
      .locator('.explore-search button,.explore-search input,app-explore summary')
      .evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON()));
  const before = await boxes();
  for (const key of ['Escape', 'Enter']) {
    await page.keyboard.press('Enter');
    const selected = page.getByRole('option', { selected: true });
    await expect(selected).toHaveText('Commanders');
    await expect(selected.locator('.bi-check-lg')).toBeVisible();
    await settleLayout(page);
    await expect(button).toHaveAttribute('aria-expanded', 'true');
    if (!(await page.evaluate(() => matchMedia('(forced-colors: active)').matches)))
      await expect.poll(border).not.toBe(resting);
    await page.keyboard.press('ArrowDown');
    await expect(page.locator('.is-key-active')).toHaveText('Cards');
    await capture(page, 'explore-keyboard-' + key);
    await page.keyboard.press(key);
    await expect(button).toBeFocused();
    await expect(button).toHaveText(key === 'Escape' ? 'Commanders' : 'Cards');
    expect(await boxes()).toEqual(before);
  }
  await page.keyboard.press('Tab');
  await page.keyboard.type('Ring');
  await page.keyboard.press('Enter');
  await expect.poll(() => calls.at(-1)).toBe('/api/explore/search?q=Ring&kind=card');
});
test('field rows, short and long choices fit with both fonts', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'desktop-1280');
  test.setTimeout(120000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await requests(page);
  for (const detail of [false, true]) {
    await openRoute(page, context, {
      id: 'explore',
      path: detail ? details : path,
      ready: detail ? '.variant-label' : '.explore-search',
    });
    if (!detail) await page.locator('app-explore summary').click();
    await expect(page.locator('app-explore .asm-btn')).toHaveCount(detail ? 9 : 12, {
      timeout: 2000,
    });
    for (const face of ['system', 'dejavu'] as const) {
      await fonts(page, face);
      await sweep(page, {
        // The rows change at 640 px only, the page stops at 1200, and DejaVu is the wider face.
        widths: face === 'dejavu' ? [320, { width: 667, height: 375 }, 1280] : [320],
        scales: face === 'dejavu' ? [1, 2] : [2],
        each: async ({ where }) => {
          const description = face + ' ' + where;
          await noHorizontalScroll(page, description, true);
          // 240 px at 100% text. The cap grows with the text, as the deck format menu's does.
          const widest = await page
            .locator('app-explore .asm-btn')
            .evaluateAll((els) => Math.max(...els.map((e) => e.getBoundingClientRect().width)));
          const cap = await page.evaluate(
            () =>
              240 * Number(getComputedStyle(document.body).getPropertyValue('--text-scale') || 1),
          );
          expect.soft(widest, description + ' widest button').toBeLessThanOrEqual(cap + 0.5);
          const narrow = compact(page);
          for (const scope of [
            detail ? '.variant-label' : '.explore-search',
            ...(narrow
              ? ['.sheet-tools']
              : detail
                ? ['.explore-filters']
                : ['.directory-controls', '.explore-filters']),
          ]) {
            expect
              .soft(await findTextLayout(page, scope), description + scope)
              .toEqual({ cut: [], overlap: [] });
          }
          // A phone's fields are in the sheets, which have to be open to be measured.
          if (narrow) {
            for (const owner of detail
              ? ['app-explore']
              : ['app-commander-directory', 'app-explore']) {
              const trigger = page.locator(owner + ' .filters-trigger').first();
              await trigger.click();
              await settleLayout(page);
              const fields = '.binder-panel:popover-open .sheet-fields';
              expect
                .soft(await findTextLayout(page, fields), description + fields)
                .toEqual({ cut: [], overlap: [] });
              await page.keyboard.press('Escape');
              await expect(trigger).toBeFocused();
            }
          }
          // The directory's two-choice menu is on the page, or in its sheet on a phone.
          const sheet = !detail && narrow;
          if (sheet) await openFilters(page.locator('app-commander-directory'));
          const trigger = page
            .locator(detail ? '.variant-label .asm-btn' : '.directory-controls .asm-btn')
            .first();
          await trigger.click();
          const options = page.getByRole('option');
          await expect(options).toHaveCount(detail ? 12 : 2);
          for (const row of [options.first(), options.last()]) {
            await row.scrollIntoViewIfNeeded();
            await expect(row).toBeInViewport();
            expect
              .soft(await row.evaluate((el) => el.scrollWidth - el.clientWidth), description)
              .toBeLessThanOrEqual(1);
          }
          await page.keyboard.press('Escape');
          await expect(trigger).toBeFocused();
          if (sheet) {
            await page.keyboard.press('Escape');
            await expect(page.locator('app-commander-directory .filters-trigger')).toBeFocused();
          }
        },
      });
    }
  }
});
test('a variant request keeps the menu and the selected value in place', async ({
  page,
  context,
}) => {
  await requests(page);
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/api/explore/commanders/*?variant=budget', async (r) => {
    await held;
    await r.fallback();
  });
  await openRoute(page, context, { id: 'explore', path: details, ready: '.variant-label' });
  const button = page.locator('.variant-label .asm-btn');
  const place = ({ x, y, height }: { x: number; y: number; height: number }) => ({ x, y, height });
  await button.scrollIntoViewIfNeeded();
  const before = await button.boundingBox();
  await button.click();
  await page.getByRole('option', { name: 'Budget', exact: true }).click();
  try {
    await expect(page.locator('app-explore [role=status]:visible')).toContainText('Loading');
    await expect(button).toBeFocused({ timeout: 1000 });
    await expect(button).toHaveText('Budget', { timeout: 1000 });
    // The button fits its own choice, so only its width follows the new words.
    expect(await button.boundingBox()).toMatchObject(place(before!));
  } finally {
    release();
  }
  // The closed Filters sheet keeps a count of its own, unseen.
  await expect(page.locator('app-explore [role=status]:visible')).toHaveCount(0);
  await expect(button).toBeFocused();
  await expect(button).toHaveText('Budget');
  expect(await button.boundingBox()).toMatchObject(place(before!));
});
test('suggestions leave the form still and Escape returns to the typed name', async ({
  page,
  context,
}) => {
  const calls = await requests(page);
  await openRoute(page, context, { id: 'explore', path, ready: '.explore-search' });
  const input = page.getByLabel('Card name', { exact: true });
  await input.fill('At');
  const summary = page.locator('app-explore summary');
  const before = await summary.boundingBox();
  const link = page.getByRole('link', { name: subject.name, exact: true });
  await expect(link).toBeInViewport({ ratio: 0.99 });
  expect(calls).toEqual(['/api/explore/commanders', '/api/explore/search?q=At&kind=commander']);
  expect(await summary.boundingBox()).toEqual(before);
  await page.keyboard.press('ArrowDown');
  await expect(link).toBeFocused({ timeout: 1000 });
  await page.keyboard.press('Escape');
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('At');
  await expect(link).toHaveCount(0);
  await page.getByRole('button', { name: 'Clear search' }).click();
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('');
});
test('changing the kind closes the suggestions and asks for none', async ({ page, context }) => {
  await requests(page);
  const asked: string[] = [];
  // Both kinds have an answer, so a second request would open the list again.
  await page.route('**/api/explore/search?*', (r) => {
    asked.push(new URL(r.request().url()).search);
    return r.fulfill({ json: [entry] });
  });
  await openRoute(page, context, { id: 'explore', path, ready: '.explore-search' });
  await page.getByLabel('Card name', { exact: true }).fill('At');
  const list = page.locator('.suggestions');
  await expect(list).toBeVisible();
  const kind = page.locator('.explore-search .asm-btn');
  await kind.click();
  await page.getByRole('option', { name: 'Cards', exact: true }).click();
  await expect(kind).toHaveText('Cards');
  // Longer than the 200 ms a suggestion request waits.
  await page.waitForTimeout(500);
  await expect(list).toHaveCount(0);
  expect(asked).toEqual(['?q=At&kind=commander']);
});
test('pressing a suggestion keeps the field focused and its row plain', async ({
  page,
  context,
}) => {
  await requests(page);
  await openRoute(page, context, { id: 'explore', path, ready: '.explore-search' });
  const input = page.getByLabel('Card name', { exact: true });
  await input.fill('At');
  const link = page.locator('.suggestions a');
  await expect.soft(link).toHaveCSS('text-decoration-line', 'none');
  await link.hover();
  await page.mouse.down();
  // Safari gives a pressed link no focus, so the field must keep it.
  await expect(input).toBeFocused({ timeout: 1000 });
  await expect(link).toBeVisible();
  await page.mouse.up();
  await expect(page).toHaveURL(new RegExp(subject.oracleId));
});
test('Destination closes inside Add and preserves the chosen deck and copy bounds', async ({
  page,
  context,
}) => {
  await requests(page);
  await openRoute(page, context, {
    id: 'explore',
    path: details,
    ready: '.add-card',
    signedIn: true,
  });
  await page.locator('.add-card').first().click();
  const dialog = page.locator('.explore-dialog');
  const button = dialog.getByRole('combobox', { name: /^Destination:/ });
  await expect(dialog.locator('select')).toHaveCount(0);
  await expect(dialog.getByText('No decks available.', { exact: false })).toHaveCount(0);
  await button.click();
  await page.keyboard.press('Escape');
  await expect(button).toBeFocused();
  await button.click();
  await page.getByRole('option', { name: 'Goblin Avalanche' }).click();
  await expect(button).toBeFocused();
  await expect(button).toHaveText('Goblin Avalanche');
  const copies = dialog.getByRole('spinbutton', { name: 'Copies' });
  for (const value of ['0', '1000', '1.5']) {
    await copies.fill(value);
    expect(await copies.evaluate((el) => (el as HTMLInputElement).validity.valid)).toBe(false);
  }
  await copies.fill('999');
  expect(await copies.evaluate((el) => (el as HTMLInputElement).validity.valid)).toBe(true);
  await capture(page, 'explore-destination', dialog);
});
