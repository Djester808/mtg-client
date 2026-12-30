import { join } from 'node:path';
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
  if (process.env['CAPTURE_DIR']) {
    const dir = process.env['SCAN_ART_DIR'];
    await page.route(art, (r) =>
      dir ? r.fulfill({ path: join(dir, printing + '.jpg') }) : r.continue(),
    );
  }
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
      if (width !== page.viewportSize()!.width) await resize(page, { ...size, width });
      for (const scale of [1, 2] as const) {
        await textScale(page, scale);
        await settle(page);
        const where = `${state}-${width}-x${scale}`;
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
          await dialog.focus();
          for (let i = 0; i < 6 && !(await use.evaluate((el) => el.matches(':focus'))); i++)
            await page.keyboard.press('Tab');
          await expect(use).toBeFocused();
          await expect(use).toBeInViewport({ ratio: 1 });
          await capture(page, `${where}-focused`);
          await dialog.evaluate((el) => (el.scrollTop = 0));
          await dialog.focus();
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
  await expect(dialog).not.toContainText('Identified');
  // By keyboard: a pointer press this soon after taking a card is ignored.
  await button('Scan again').press('Enter');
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
