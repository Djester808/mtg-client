import type { Locator } from '@playwright/test';
import {
  capture,
  expect,
  fonts,
  openRoute,
  openScreen,
  noCutText,
  resize,
  routeFixtures,
  settle,
  sweep,
  textScale,
  test,
  tokenDump,
} from './support/kit';
import { openFirstCard } from './support/open-card-modal';
import { FORUM_POST, forumPost } from './support/forum-post';
import { ROUTES } from './routes';
import decks from './fixtures/decks.json';
import collections from './fixtures/collections.json';
import deck from './fixtures/deck-detail.json';
import binder from './fixtures/collection-detail.json';
import profile from './fixtures/my-profile.json';
import posts from './fixtures/forum-posts.json';

const host = 'https://cards.scryfall.io/';
const scan = host + 'normal/front/a/b/normal.jpg?123';
const crop = host + 'art_crop/front/a/b/normal.jpg?123';

// A local scan has magenta frame/text bands. The corresponding crop is solid green.
// Borderless and full-art scans have ink over the picture, right up to the edge.
const shapes = [
  ['normal', 63, 88, 5, 10, 53, 39],
  ['borderless', 63, 88, 0, 9, 63, 45],
  ['full-art', 63, 88, 0, 7, 63, 75],
  ['double-faced', 63, 88, 4, 11, 55, 37],
  ['sideways', 88, 63, 10, 3, 42, 57],
  ['pair', 63, 88, 5, 10, 53, 39],
] as const;

test.beforeEach(async ({ page }, info) => {
  test.skip(!['se-375', 'desktop-1280'].includes(info.project.name));
  await fonts(page, 'dejavu');
  await page.route(host + '**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    const shape = shapes.find(([name]) => path.endsWith('/' + name + '.jpg'));
    if (!shape) return route.fallback();
    const [, w, h, x, y, width, height] = shape;
    const art = path.startsWith('/art_crop/');
    const box = art ? [x, y, width, height] : [0, 0, w, h];
    await route.fulfill({
      contentType: 'image/svg+xml',
      body: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box.join(' ')}" width="${box[2] * 10}" height="${box[3] * 10}">
        <rect width="100%" height="100%" fill="magenta"/>
        <rect x="${x}" y="${y}" width="${width}" height="${height}" fill="lime"/>
      </svg>`,
    });
  });
});

async function checkCover(box: Locator, name: string) {
  await expect(box).toBeVisible();
  // The pixels below are the picture's only once it has loaded.
  await expect
    .poll(
      () =>
        box.evaluate((el) => {
          const pictures = Array.from(el.querySelectorAll('img'));
          return pictures.length > 0 && pictures.every((i) => i.complete && i.naturalWidth > 0);
        }),
      { message: name + ' picture loaded' },
    )
    .toBe(true);
  await settle(box);
  await tokenDump(box, name);
  const png = await box.screenshot();
  const counts = await box.page().evaluate(async (data) => {
    const img = new Image();
    img.src = 'data:image/png;base64,' + data;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    const pixels = ctx.getImageData(0, 0, img.width, img.height).data;
    let frame = 0,
      art = 0;
    // The forum and profile place a translucent scrim above the cover.
    for (let i = 0; i < pixels.length; i += 4) {
      const [r, g, b] = pixels.subarray(i, i + 3);
      // Magenta has equal red and blue. The scrim adds at most 10 green and
      // a one-level blue tint. Purple format badges are not part of the frame.
      if (Math.min(r, b) > g + 32 && g <= 10 && Math.abs(r - b) <= 2) frame++;
      if (g > Math.max(r, b) + 32) art++;
    }
    return { frame, art };
  }, png.toString('base64'));
  expect.soft(counts.frame, name + ' frame pixels').toBe(0);
  expect.soft(counts.art, name + ' visible art pixels').toBeGreaterThan(100);
}

test('Decks shows only art for saved scans, automatic covers and a commander pair', async ({
  page,
  context,
}) => {
  const rows = shapes.map(([name], i) => {
    const url =
      host + 'normal/' + (name === 'double-faced' ? 'back' : 'front') + '/a/b/' + name + '.jpg?123';
    const auto = i % 2 === 1;
    return {
      ...decks[0],
      id: decks[0].id.slice(0, -1) + i,
      name,
      coverUri: auto ? null : url,
      autoCoverUri: auto ? url : null,
      secondaryCommanderOracleId: name === 'pair' ? binder.cards[0].oracleId : null,
    };
  });
  await page.route('**/api/decks', (r) => r.fulfill({ json: rows }));
  await openScreen(page, context, 'decks');
  await capture(page, 'decks');
  for (const row of rows) {
    await checkCover(page.locator(`[data-deck-id="${row.id}"] .deck-cover`), row.name);
  }
});

test('Collections shows art for saved scans and preserves a good crop', async ({
  page,
  context,
}) => {
  await page.route('**/api/collections', (r) =>
    r.fulfill({ json: collections.map((c, i) => ({ ...c, coverUri: i ? crop : scan })) }),
  );
  await openScreen(page, context, 'binders');
  await capture(page, 'collections');
  const covers = page.locator('.col-cover');
  await expect(covers).toHaveCount(2);
  await checkCover(covers.first(), 'saved');
  await checkCover(covers.last(), 'good');
});

for (const screen of ['deck', 'binder'] as const) {
  test(screen + ' header shows art for an existing scan', async ({ page, context }) => {
    await routeFixtures(page);
    if (screen === 'deck') {
      await page.route('**/api/decks/' + deck.id, (r) =>
        r.fulfill({ json: { ...deck, coverUri: scan } }),
      );
      await openRoute(page, context, {
        id: screen,
        path: '/deck/' + deck.id,
        signedIn: true,
        ready: '.deck-more-btn',
      });
    } else {
      await page.route('**/api/collections/*/query', (r) =>
        r.fulfill({ json: { ...binder, coverUri: scan } }),
      );
      await openScreen(page, context, 'binder');
    }
    await capture(page, screen);
    await checkCover(page.locator('.header-cover-art'), screen + '-header');
  });
}

test('cover search previews art for a result with only a scan', async ({ page, context }) => {
  await openScreen(page, context, 'binder');
  const card = binder.cards[0].cardDetails;
  await page.route('**/api/cards/search*', (r) => {
    const params = new URL(r.request().url()).searchParams;
    expect(Object.fromEntries(params)).toEqual({
      q: 'name:"Acorn"',
      limit: '40',
      offset: '0',
      sortBy: 'name',
      sortDir: 'asc',
      matchCase: 'false',
      matchWord: 'false',
      useRegex: 'false',
    });
    return r.fulfill({ json: [{ ...card, imageUriNormal: scan, imageUriArtCrop: null }] });
  });
  await page.locator('.header-cover').click();
  await page.locator('.cp-search input').fill('Acorn');
  await page.clock.setFixedTime(await page.evaluate(() => Date.now() + 5000));
  await checkCover(page.locator('.cp-thumb app-tile-art'), 'preview');
});

test('each cover choice has the art shape and its whole name under it', async ({
  page,
  context,
}, info) => {
  const names = [
    'Ulvenwald Captive // Ulvenwald Abomination',
    'Asmoranomardicadaistinaculdacar',
    'Sol Ring',
    'Okina, Temple to the Grandfathers',
  ];
  await openScreen(page, context, 'binder');
  const card = binder.cards[0].cardDetails;
  await page.route('**/api/cards/search*', (r) =>
    r.fulfill({
      json: names.map((name, i) => ({
        ...card,
        name,
        oracleId: 'choice-' + i,
        scryfallId: 'choice-' + i,
        imageUriNormal: scan,
        imageUriArtCrop: null,
      })),
    }),
  );
  await page.locator('.header-cover').click();
  await page.locator('.cp-search input').fill('Acorn');
  await page.clock.setFixedTime(await page.evaluate(() => Date.now() + 5000));
  const dialog = page.getByRole('dialog', { name: 'Set Cover Image' });
  const choices = dialog.getByRole('radio');
  await expect(choices).toHaveCount(names.length);
  for (const [i, name] of names.entries()) {
    await expect.soft(choices.nth(i)).toHaveAccessibleName(name);
    await expect.soft(choices.nth(i)).toHaveAccessibleDescription('');
  }
  const phone = info.project.name === 'se-375';
  await sweep(page, {
    widths: phone ? [320, 375] : [1280],
    scales: [1, 2],
    each: async ({ width, scale, where }) => {
      await noCutText(page, '.cp-grid', { where });
      const drawn = await choices.evaluateAll((all) =>
        all.map((el) => {
          const art = el.querySelector('app-tile-art')!.getBoundingClientRect();
          const words = el.querySelector('.cp-name')!;
          const name = words.getBoundingClientRect();
          return {
            ratio: art.width / art.height,
            under: name.top >= art.bottom - 0.5,
            seen: words.checkVisibility() && name.height > 0,
            left: el.getBoundingClientRect().left,
            height: el.getBoundingClientRect().height,
          };
        }),
      );
      for (const choice of drawn) {
        expect.soft(choice.ratio, 'art shape ' + where).toBeCloseTo(626 / 457, 1);
        expect
          .soft([choice.under, choice.seen], 'name under the art ' + where)
          .toEqual([true, true]);
        expect.soft(choice.height, 'tap target ' + where).toBeGreaterThanOrEqual(44);
      }
      const columns = new Set(drawn.map((c) => Math.round(c.left))).size;
      if (width === 1280 && scale === 1) expect.soft(columns, where).toBeGreaterThan(2);
      else if (scale === 1) expect.soft(columns, where).toBe(2);
    },
  });
  if (!phone) return;
  // The smallest screen with the largest text: a whole choice with a short name, and the button
  // that writes it. A longer name wraps and is scrolled to.
  await resize(page, { width: 320, height: 568 });
  await textScale(page, 2);
  const results = (await dialog.locator('.cp-body').boundingBox())!;
  const short = (await choices.nth(names.indexOf('Sol Ring')).boundingBox())!;
  expect.soft(short.height, 'a whole choice fits the results').toBeLessThanOrEqual(results.height);
  await expect.soft(dialog.getByRole('button', { name: 'Set cover' })).toBeInViewport({ ratio: 1 });
});

test('the collection picker shows only the destination artwork', async ({ page, context }) => {
  await routeFixtures(page);
  await page.route('**/api/collections', (r) =>
    r.fulfill({ json: collections.map((c) => ({ ...c, coverUri: scan })) }),
  );
  await openFirstCard(page, context, 'collection');
  await page.getByRole('button', { name: /Move to/ }).click();
  await checkCover(page.locator('.picker-target-cover app-tile-art').first(), 'destination');
});

test('recent and published profile decks both show art', async ({ page, context }) => {
  const user = profile.profile;
  const post = { ...posts[0], authorUsername: user.username, deckCoverUri: scan };
  const active = {
    ...decks[0],
    name: post.deckName,
    deckId: post.deckId,
    forumPostId: post.id,
    coverUri: scan,
  };
  await page.route('**/api/users/' + user.username, (r) =>
    r.fulfill({ json: { ...user, recentlyActive: [active], publishedDecks: [post] } }),
  );
  await openRoute(page, context, {
    id: 'profile',
    path: '/u/' + user.username,
    ready: '.up-active-cover',
  });
  await checkCover(page.locator('.up-active-cover'), 'recent');
  await checkCover(page.locator('.up-deck-cover'), 'published');
});

for (const mode of ['grid', 'list'] as const) {
  test('forum ' + mode + ' shows only art', async ({ page, context }) => {
    await page.addInitScript((view) => localStorage.setItem('forum-list-view', view), mode);
    await page.route('**/api/forum?*', (r) =>
      r.fulfill({ json: [{ ...posts[0], deckCoverUri: scan }] }),
    );
    await openRoute(page, context, ROUTES.find((r) => r.id === 'forum')!);
    await checkCover(page.locator(mode === 'grid' ? '.post-cover' : '.pr-cover'), 'forum-' + mode);
  });
}

test('the forum post background shows only art', async ({ page, context }) => {
  await page.route('**/api/forum/' + FORUM_POST + '*', (r) =>
    r.fulfill({ json: { ...JSON.parse(forumPost()), deckCoverUri: scan } }),
  );
  await openRoute(page, context, {
    id: 'post',
    path: '/forum/' + FORUM_POST,
    ready: '.header-art',
  });
  await checkCover(page.locator('.header-art'), 'post');
});
test('a missing crop leaves the icon and never retries the full scan', async ({
  page,
  context,
}) => {
  const requested: string[] = [];
  await page.route(host + '**', (r) => {
    requested.push(r.request().url());
    return r.request().url() === crop ? r.fulfill({ status: 404 }) : r.fallback();
  });
  await page.route('**/api/decks', (r) => r.fulfill({ json: [{ ...decks[0], coverUri: scan }] }));
  await openScreen(page, context, 'decks');
  expect(requested.length).toBeGreaterThan(0);
  expect([...new Set(requested)]).toEqual([crop]);
  await expect(page.locator('.deck-cover .no-cover-icon')).toBeVisible();
});
