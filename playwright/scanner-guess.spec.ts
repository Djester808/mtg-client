import { join } from 'node:path';
import type { BrowserContext, Page } from '@playwright/test';
import { repaintPage } from './support/repaint-page';
import { fakeCamera } from './support/fake-camera';
import {
  capture,
  ctlHeight,
  expect,
  faintInks,
  fonts,
  noClippedControls,
  noCutText,
  noHorizontalScroll,
  noOverlappingText,
  noSmallText,
  openScreen,
  readInk,
  resize,
  settle,
  settleLayout,
  tokenDump,
  test,
  textScale,
} from './support/kit';

const printing = 'e768c957-3a1f-42f5-853a-96942f645df5';
const oracleId = '4457ed35-7c10-48c8-9776-456485fdf070';
const art = `https://cards.scryfall.io/normal/front/e/7/${printing}.jpg`;
const bolt = {
  oracleId,
  cardId: oracleId,
  name: 'Lightning Bolt',
  cardTypes: ['Instant'],
  manaCost: '{R}',
  setCode: 'm11',
  imageUriSmall: art,
  imageUriNormal: art,
};
// A full page of alternatives, including cards with no image.
const lightning = [
  ['Angel', 'Creature', '2be85439-4606-4e1e-8be7-56d9e31f77c4'],
  ['Axe', 'Instant', '81b90905-fbc0-426a-a084-c3300533abb4'],
  ['Berserker', 'Creature', '1e474772-3fe4-46be-8c5f-6e477b9fd74e'],
  ['Blast', 'Instant', '91fd731c-e076-4f2d-9f22-872880c3cc3d'],
  ['Blow', 'Instant', '6b7bbdb7-bdd5-4eb1-912e-f2f810772ac8'],
  ['Bolt', 'Instant', '4457ed35-7c10-48c8-9776-456485fdf070'],
  ['Bolt // Lightning Bolt', 'Card', '2b93787d-47ea-4b8b-912d-ffc5d5440171'],
  ['Cloud', 'Enchantment', '4a574140-0657-4f49-b497-331447f17b29'],
  ['Coils', 'Artifact', 'bbb16f23-fdb1-444b-bef8-ce3e177c2678'],
  ['Colt', 'Creature', '93bc4e17-bd0e-4516-af6f-09a25712a323'],
  ['Crafter', 'Creature', 'd0f81e9c-b890-4fa1-9f7e-868dff33b6a7'],
  ['Dart', 'Instant', '7bc53740-86e7-4e9d-aab6-b5ae62a42133'],
].map(([name, type, id]) =>
  id === oracleId
    ? bolt
    : {
        name: 'Lightning ' + name,
        cardTypes: [type],
        oracleId: id,
        cardId: id,
        imageUriSmall: null,
        imageUriNormal: null,
      },
);
const read = 'Lightnig Bolt';
const miss = 'Lghtnig Bxxlt';

test('a guess needs confirmation, a miss allows correction and a failed search can retry', async ({
  page,
  context,
}, info) => {
  test.skip(
    !['se-375', 'phone-landscape', 'desktop-1280', 'forced-colors'].includes(info.project.name),
  );
  await page.addInitScript(fakeCamera);
  await fonts(page, 'dejavu');
  await page.route('**/api/storage-locations', (r) => r.fulfill({ json: [] }));
  await openScreen(page, context, 'binder');
  const dir = process.env['SCAN_ART_DIR'];
  if (dir) await page.route(art, (r) => r.fulfill({ path: join(dir, printing + '.jpg') }));
  const uploads: string[] = [];
  const requests: string[] = [];
  await page.route('**/api/vision/identify-card', (r) => {
    const request = r.request();
    expect(request.method()).toBe('POST');
    expect(request.postDataJSON()).toEqual({ imageBase64: expect.stringMatching(/^\/9j\//) });
    const cardName = uploads.length ? miss : read;
    uploads.push(cardName);
    return r.fulfill({
      json: {
        cardName,
        verified: false,
        collectorNumber: '149',
        setName: null,
        setCode: null,
        oracleId: null,
        scryfallId: null,
        error: null,
      },
    });
  });
  await page.route('**/api/cards/by-name*', (r) => {
    const url = new URL(r.request().url());
    requests.push(url.pathname + url.search);
    return url.searchParams.get('name') === read
      ? r.fulfill({ json: bolt })
      : r.fulfill({ status: 404 });
  });
  let failed = false;
  await page.route('**/api/cards/search*', (r) => {
    const url = new URL(r.request().url());
    requests.push(url.pathname + url.search);
    const q = url.searchParams.get('q');
    if (q === 'Lightning') return r.fulfill({ json: lightning });
    if (q === bolt.name && !failed) {
      failed = true;
      return r.fulfill({ status: 503 });
    }
    return r.fulfill({ json: q === bolt.name ? [bolt] : [] });
  });
  await page.getByRole('button', { name: 'Scan', exact: true }).click();
  const scope = '.scanner-modal';
  const dialog = page.getByRole('dialog', { name: 'Scan Card' });
  const button = (name: string) => dialog.getByRole('button', { name });
  const field = dialog.getByRole('textbox', { name: 'Card name' });
  await button('Open Camera').click();
  const size = page.viewportSize()!;
  const check = async (state: string, name: string, said: string, value = name) => {
    await expect(dialog.getByRole('status')).toHaveText(said);
    await expect(dialog).toContainText(`Read as “${name}”`);
    await expect(dialog).not.toContainText('Identified');
    await expect(field).toHaveValue(value);
    await expect(button('Add to Collection')).toHaveCount(0);
    // The guess's art is in before anything is measured or photographed.
    await expect
      .poll(() =>
        dialog
          .locator('.guess-card img')
          .evaluateAll((all: HTMLImageElement[]) =>
            all.every((i) => i.complete && i.naturalWidth > 0),
          ),
      )
      .toBe(true);
    for (const width of size.width === 375 ? [375, 320] : [size.width]) {
      if (width !== page.viewportSize()!.width)
        await resize(page, { width, height: width === 320 ? 568 : size.height });
      for (const scale of [1, 2] as const) {
        await textScale(page, scale);
        await settle(page);
        const where = `${state}-${width}-x${scale}`;
        if (size.width === 1280 && process.env['CAPTURE_DIR']) await repaintPage(page);
        await capture(page, where);
        await noHorizontalScroll(page, where);
        expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
        // A name in a one-line field scrolls sideways, as in every search field.
        await noCutText(page, scope, { where, skip: ['.si-input'] });
        await noClippedControls(page, scope, { where });
        await noOverlappingText(page, scope, { where });
        await noSmallText(page, scope, { where });
        if (info.project.name !== 'forced-colors') {
          const { inks, unread } = await readInk(page, '.guess-body');
          expect(inks.length).toBeGreaterThan(0);
          expect(unread).toEqual([]);
          expect(faintInks(inks)).toEqual([]);
        }
        const controls = await dialog.locator('.guess-body button, .guess-body input').all();
        expect(controls.length).toBeGreaterThanOrEqual(3);
        for (const control of controls) {
          const box = (await control.boundingBox())!;
          const min = ctlHeight(!!info.project.use.hasTouch, width);
          expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(min);
          await expect(control).toHaveCSS('border-radius', '8px');
        }
        if (state === 'guess' && width === 375) {
          await expect(button('Use this card')).toBeInViewport({ ratio: 1 });
          expect(await dialog.evaluate((el) => el.scrollTop)).toBe(0);
          await button('Use this card').click({ trial: true });
        }
        // A sideways phone at 200% starts above the button: the dialog scrolls, and the
        // keyboard brings the button into view.
        if (state === 'guess' && width === 667) {
          const use = button('Use this card');
          for (let i = 0; i < 6 && !(await use.evaluate((el) => el.matches(':focus'))); i++)
            await page.keyboard.press('Tab');
          await expect(use).toBeFocused();
          await expect(use).toBeInViewport({ ratio: 1 });
          await capture(page, `${where}-focused`);
          // Leave the button so the next text size gets a real Tab into it too.
          if (scale === 1) await page.keyboard.press('Shift+Tab');
        }
      }
    }
    if (size.width !== page.viewportSize()!.width) await resize(page, size);
    await textScale(page, 1);
  };
  const use = button('Use this card');
  await check('guess', read, `Read as “${read}”. Best guess: Lightning Bolt`);
  await expect(dialog.getByText('Best guess', { exact: true })).toBeVisible();
  await use.press('Enter');
  await expect(button('Add to Collection')).toBeVisible();
  await expect(dialog).toBeFocused();
  expect(await dialog.evaluate((el) => el.scrollTop)).toBe(0);
  await expect(dialog).not.toContainText('Identified');
  await button('Scan again').click();
  await check(
    'nothing-found',
    miss,
    `Read as “${miss}”. No card is called “${miss}”. Correct the name and search.`,
  );
  await field.fill(bolt.name);
  await field.press('Enter');
  await check('failed', miss, 'The search failed.', bolt.name);
  await button('Try again').click();
  const others = dialog.locator('.guess-options button');
  await expect(others).toHaveCount(1);
  await expect(dialog.getByRole('status')).toHaveText('1 card found');
  await expect(use).toHaveCount(0);
  await button('Clear search').click();
  await expect(field).toBeFocused();
  await expect(others).toHaveCount(0);
  await field.fill('Lightning');
  await dialog.getByRole('button', { name: 'Search', exact: true }).click();
  await check('choices', miss, '12 cards found', 'Lightning');
  await expect(use).toHaveCount(0);
  await expect(dialog).not.toContainText('Best guess');
  await expect(others).toHaveCount(12);
  await others.last().scrollIntoViewIfNeeded();
  await capture(page, 'other-matches');
  await dialog.getByRole('button', { name: /^Lightning Bolt\s+Instant$/ }).press('Enter');
  await expect(dialog.locator('.result-name')).toHaveText(bolt.name);
  await expect(button('Add to Collection')).toBeVisible();
  await expect(dialog).toBeFocused();
  await expect(dialog).not.toContainText('Identified');
  const search = (q: string) =>
    '/api/cards/search?q=' +
    encodeURIComponent(q) +
    '&limit=13&offset=0&sortBy=name&sortDir=asc&matchCase=false&matchWord=false&useRegex=false';
  expect(requests).toEqual([
    search(read),
    '/api/cards/by-name?name=Lightnig%20Bolt',
    search(miss),
    '/api/cards/by-name?name=Lghtnig%20Bxxlt',
    search(bolt.name),
    search(bolt.name),
    search('Lightning'),
  ]);
  expect(uploads).toEqual([read, miss]);
});

const doubleName = 'Invasion of New Capenna // Holy Frazzle-Cannon';
const longBox = 'Long box under the desk, second shelf, binder of trade stock';

for (const failed of [false, true]) {
  test(
    'scan review keeps both actions reachable with ' +
      (failed ? 'a failed two-faced picture' : 'art and offline'),
    async ({ page, context }, info) => {
      test.skip(
        !['se-375', 'phone-landscape', 'desktop-1280', 'forced-colors'].includes(info.project.name),
      );
      await page.addInitScript(fakeCamera);
      await fonts(page, 'dejavu');
      await page.route('**/api/storage-locations', (r) =>
        r.fulfill({ json: [{ id: '10000000-0000-4000-8000-000000000000', name: longBox }] }),
      );
      await openScreen(page, context, 'binder');
      const name = failed ? doubleName : bolt.name;
      const image = '/test-pictures/scan.jpg';
      const dir = process.env['SCAN_ART_DIR'];
      let release!: () => void;
      const pending = new Promise<void>((resolve) => (release = resolve));
      await page.route('**' + image, async (r) => {
        await pending;
        return failed
          ? r.abort()
          : r.fulfill({
              path: dir
                ? join(dir, printing + '.jpg')
                : join(__dirname, 'fixtures', 'placeholder.png'),
            });
      });
      const edition = {
        setCode: failed ? 'mom' : 'm11',
        setName: failed ? 'March of the Machine' : 'Magic 2011',
        collectorNumber: failed ? '238' : '149',
        scryfallId: printing,
      };
      await page.route('**/api/vision/identify-card', (r) => {
        expect(r.request().method()).toBe('POST');
        expect(r.request().postDataJSON()).toEqual({
          imageBase64: expect.stringMatching(/^\/9j\//),
        });
        return r.fulfill({
          json: { ...edition, cardName: name, oracleId, verified: true, error: null },
        });
      });
      const face = {
        ...bolt,
        ...edition,
        name,
        imageUriNormal: image,
        imageUriSmall: image,
        ...(failed
          ? { cardTypes: ['Battle'], manaCost: '{W}{B}' }
          : { oracleText: 'Lightning Bolt deals 3 damage to any target.' }),
      };
      await page.route('**/api/cards/' + oracleId, (r) => r.fulfill({ json: face }));
      await page.route('**/api/cards/' + oracleId + '/printings', (r) =>
        r.fulfill({ json: [face] }),
      );
      await page.getByRole('button', { name: 'Scan', exact: true }).click();
      await page.getByRole('button', { name: 'Open Camera' }).click();
      const modal = page.locator('.scanner-modal');
      const bar = modal.locator('.result-actions');
      const buttons = bar.locator('button');
      await expect(modal.locator('.result-name')).toHaveText(name);
      await expect(modal.locator('.printing-thumb')).toBeChecked();
      const touch = !!info.project.use.hasTouch;
      const size = page.viewportSize()!;
      // Scroll offsets snap to pixels, while flex content can end between pixels.
      const barBox = () =>
        bar.evaluate((el) => {
          const { x, y, width, height } = el.getBoundingClientRect();
          return { x, y: Math.round(y), width, height };
        });
      const box = await barBox();
      release();
      if (failed) await expect(modal.locator('.result-img')).toHaveClass(/no-cover/);
      else await modal.locator('.result-img img').evaluate((img: HTMLImageElement) => img.decode());
      await settle(page);
      expect.soft(await barBox()).toEqual(box);
      expect.soft(await modal.evaluate((el) => el.scrollTop)).toBe(0);
      const cdp = await context.newCDPSession(page);
      const swipe = async () => {
        const { height } = page.viewportSize()!;
        const at = (y: number) => [{ x: 22, y }];
        await cdp.send('Input.dispatchTouchEvent', {
          type: 'touchStart',
          touchPoints: at(height - 130),
        });
        for (let i = 1; i <= 5; i++)
          await cdp.send('Input.dispatchTouchEvent', {
            type: 'touchMove',
            touchPoints: at(height - 130 - (i * (height - 180)) / 5),
          });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      };
      // `large` is 320 px at 200% text, where the actions are in the flow. `enlarged` is the app's
      // largest text setting, where they still stay in view.
      const check = async (state: string, large = false, enlarged = false) => {
        const id = 'review-' + state + (large ? '-320' : enlarged ? '-text' : '');
        await settleLayout(page);
        if (!touch && process.env['CAPTURE_DIR']) await repaintPage(page);
        await capture(page, id);
        await tokenDump(buttons, id);
        await noHorizontalScroll(page, id);
        await noCutText(page, '.result-name-row', { where: id });
        if (touch && !large && !enlarged) {
          const picture = (await modal.locator('.result-img').boundingBox())!;
          expect.soft(picture.width).toBe(84);
          expect
            .soft((await modal.locator('.result-info').boundingBox())!.x)
            .toBeGreaterThan(picture.x + picture.width);
        }
        await expect(buttons).toHaveCount(2);
        const hit = () =>
          buttons.evaluateAll((items) =>
            items.map((el) => {
              const b = el.getBoundingClientRect();
              return (
                b.top >= 0 &&
                b.bottom <= innerHeight &&
                el.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2))
              );
            }),
          );
        const first = await barBox();
        if (!large) expect.soft(await hit(), id).toEqual([true, true]);
        expect.soft(await modal.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
        if (!touch) return;
        // In the flow, the actions start below the window.
        if (large) expect.soft(first.y, id).toBeGreaterThan(page.viewportSize()!.height);
        const remaining = () =>
          modal.evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop);
        for (let i = 0; i < 6 && (await remaining()) > 1; i++) {
          await swipe();
          await page.waitForTimeout(200);
        }
        expect.soft(await remaining()).toBeLessThanOrEqual(1);
        await capture(page, id + '-end');
        await tokenDump(buttons, id + '-end');
        expect.soft(await hit(), id + ' end').toEqual([true, true]);
        if (!large) expect.soft(await barBox()).toEqual(first);
        const finish = (await modal.locator('.finish-options').boundingBox())!;
        expect.soft(finish.y + finish.height).toBeLessThanOrEqual((await barBox())!.y);
      };
      const state = failed ? 'failed-long' : 'certain';
      await check(state);
      if (touch) {
        const foil = modal.getByRole('radio', { name: 'Foil', exact: true });
        await foil.click();
        await expect(foil).toBeChecked();
        await settleLayout(page);
        expect.soft(await barBox()).toEqual(box);
        // 125% is where the app starts to call text large, and 160% is as far as its setting goes.
        for (const scale of [1.25, 1.6] as const) {
          await textScale(page, scale);
          await check(state + '-' + scale * 100, false, true);
        }
        await textScale(page, 1);
        await settleLayout(page);
      }
      const large = async (label: string) => {
        await resize(page, { width: 320, height: 568 });
        await textScale(page, 2);
        await check(label, true);
        await textScale(page, 1);
        await resize(page, size);
      };
      if (size.width === 375) {
        await large(state);
        await page.evaluate(() =>
          document.documentElement.style.setProperty('--safe-bottom', '34px'),
        );
        await settleLayout(page);
        expect.soft((await barBox()).y).toBe(box.y - 34);
        await page.evaluate(() => document.documentElement.style.removeProperty('--safe-bottom'));
      }
      if (!failed) {
        if (touch) {
          await modal.getByRole('button', { name: /Filing into/ }).click();
          await page.getByRole('option', { name: longBox }).click();
          await expect(
            modal.getByRole('button', { name: 'Filing into: ' + longBox }),
          ).toBeVisible();
          await settleLayout(page);
          expect.soft(await barBox()).toEqual(box);
        }
        await context.setOffline(true);
        await expect(modal.getByRole('button', { name: /Filing into/ })).toBeDisabled();
        await check('offline');
        if (size.width === 375) await large('offline');
      }
    },
  );
}

/** The binder, with a camera that reads Lightning Bolt as the last of twelve printings. */
async function binderWithPrintings(page: Page, context: BrowserContext) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(fakeCamera);
  await fonts(page, 'dejavu');
  await page.route('**/api/storage-locations', (r) => r.fulfill({ json: [] }));
  await openScreen(page, context, 'binder');
  const list = Array.from({ length: 12 }, (_, i) => ({
    ...bolt,
    setName: 'Magic 2011',
    collectorNumber: String(138 + i),
    scryfallId: i === 11 ? printing : printing.slice(0, -2) + String(10 + i),
  }));
  await page.route('**/api/vision/identify-card', (r) => {
    expect(r.request().method()).toBe('POST');
    expect(r.request().postDataJSON()).toEqual({ imageBase64: expect.stringMatching(/^\/9j\//) });
    return r.fulfill({
      json: {
        verified: true,
        cardName: bolt.name,
        collectorNumber: '149',
        oracleId,
        scryfallId: printing,
        setCode: 'm11',
        setName: 'Magic 2011',
        error: null,
      },
    });
  });
  await page.route('**/api/cards/' + oracleId, (r) => r.fulfill({ json: bolt }));
  await page.route('**/api/cards/' + oracleId + '/printings', (r) => r.fulfill({ json: list }));
}

test('a tap on a half-visible printing brings all of it into view, sideways only', async ({
  page,
  context,
}, info) => {
  test.skip(!['se-375', 'phone-landscape', 'desktop-1280'].includes(info.project.name));
  await binderWithPrintings(page, context);
  const own = page.viewportSize()!;
  const dialog = page.getByRole('dialog', { name: 'Scan Card' });
  const prints = dialog.locator('.printing-thumb');
  const strip = dialog.locator('.printing-strip');
  const sizes = own.width === 375 ? [own, { width: 320, height: 568 }] : [own];
  for (const size of sizes) {
    if (size !== own) await resize(page, size);
    await page.getByRole('button', { name: 'Scan', exact: true }).click();
    await dialog.getByRole('button', { name: 'Open Camera' }).click();
    await expect(prints.last()).toBeChecked();
    await settleLayout(page);
    // Near enough the start that even the widest strip can pan it to the edge.
    const thumb = prints.nth(1);
    // The reader pans until only 22 px of this one show at the row's left edge, and on a
    // sideways phone first scrolls the row up from under the actions.
    await thumb.evaluate((el) => {
      const row = el.parentElement!;
      const modal = el.closest('.scanner-modal')!;
      const actions = modal.querySelector('.result-actions')!.getBoundingClientRect();
      modal.scrollTop += Math.max(0, el.getBoundingClientRect().bottom - actions.top);
      row.scrollLeft += el.getBoundingClientRect().right - row.getBoundingClientRect().left - 22;
    });
    const row = (await strip.boundingBox())!;
    const box = (await thumb.boundingBox())!;
    expect(box.x + box.width - row.x).toBeCloseTo(22, 0);
    const top = await dialog.evaluate((el) => el.scrollTop);
    // A real finger or mouse: a locator's click would scroll the thumb into view by itself.
    const at = [row.x + 11, box.y + 15] as const;
    if (info.project.use.hasTouch) await page.touchscreen.tap(...at);
    else await page.mouse.click(...at);
    await expect(thumb).toBeChecked();
    await expect
      .poll(() =>
        thumb.evaluate((el) => {
          const b = el.getBoundingClientRect();
          const r = el.parentElement!.getBoundingClientRect();
          return b.left >= r.left - 0.5 && b.right <= r.right + 0.5;
        }),
      )
      .toBe(true);
    expect(await dialog.evaluate((el) => el.scrollTop)).toBe(top);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  }
});

test('a scan opens at the top with the last printing in view and keyboard choices clear of the actions', async ({
  page,
  context,
}, info) => {
  test.skip(
    !['se-375', 'phone-landscape', 'desktop-1280', 'forced-colors'].includes(info.project.name),
  );
  await binderWithPrintings(page, context);
  const dialog = page.getByRole('dialog', { name: 'Scan Card' });
  const press = (key: string) => page.keyboard.press(key);
  for (const scale of [1, 1.25, 1.6, 2] as const) {
    await textScale(page, scale);
    await page.getByRole('button', { name: 'Scan', exact: true }).click();
    await dialog.getByRole('button', { name: 'Open Camera' }).click();
    const prints = dialog.locator('.printing-thumb');
    await expect(prints).toHaveCount(12);
    await expect(prints.last()).toBeChecked();
    await settleLayout(page);
    // A reduced-motion reveal is complete on layout, including the last thumb.
    const strip = dialog.locator('.printing-strip');
    expect
      .soft(await strip.evaluate((el) => el.scrollWidth - el.clientWidth - el.scrollLeft))
      .toBeLessThanOrEqual(1);
    expect.soft(await dialog.evaluate((el) => el.scrollTop), String(scale)).toBe(0);
    for (const selector of ['.scanner-title', '.scanner-close', '.scanner-session'])
      await expect.soft(dialog.locator(selector)).toBeInViewport({ ratio: 1, timeout: 500 });
    // Each radio group has one Tab stop. Walk all its choices with the arrows.
    for (let i = 0; i < 6 && !(await prints.last().evaluate((el) => el.matches(':focus'))); i++)
      await press('Tab');
    for (const group of [prints, dialog.locator('.finish-options button')]) {
      const count = await group.count();
      expect(count).toBe(group === prints ? 12 : 3);
      for (let i = 0; i < count; i++) {
        if (i) await press('ArrowRight');
        const option = group.nth(group === prints ? (i + 11) % 12 : i);
        await expect(option).toBeFocused();
        await expect(option).toBeChecked();
        const clear = await option.evaluate((el) => {
          const modal = el.closest('.scanner-modal')!;
          const actions = modal.querySelector('.result-actions')!.getBoundingClientRect();
          const box = el.getBoundingClientRect();
          const bounds = modal.getBoundingClientRect();
          const row = el.parentElement!.getBoundingClientRect();
          return (
            box.top >= bounds.top &&
            box.bottom <= Math.min(actions.top, bounds.bottom) &&
            box.left >= row.left - 1 &&
            box.right <= row.right + 1
          );
        });
        expect.soft(clear, `${scale} ${group === prints ? 'printing' : 'finish'} ${i}`).toBe(true);
      }
      await press('Tab');
    }
    await press('Escape');
    await expect(dialog).toHaveCount(0);
  }
});
