import type { Locator, Page } from '@playwright/test';
import { join } from 'node:path';
import {
  capture,
  COMMANDER_PAGE,
  COMMANDER_ROUTE,
  expect,
  fonts,
  openRoute,
  openScreen,
  resize,
  routeCommanderPage,
  routeFixtures,
  settleLayout,
  test,
  textScale,
} from './support/kit';
import { fakeCamera } from './support/fake-camera';
import { FORUM_POST, forumPost } from './support/forum-post';
import binder from './fixtures/collection-detail.json';

const name = 'Meren of Clan Nel Toth';
// Only local requests, served from the kit or from matching scans for review captures.
const base = '/test-pictures/';
const { profile, cards, similar, suggestions } = COMMANDER_PAGE;
const commander = {
  ...profile,
  name,
  imageUri: base + 'face.jpg',
  imageUriArtCrop: base + 'crop.jpg',
};
const card = {
  ...binder.cards[0].cardDetails,
  name,
  oracleId: profile.oracleId,
  cardId: profile.oracleId,
  imageUriNormal: commander.imageUri,
  imageUriSmall: base + 'small.jpg',
  imageUriArtCrop: commander.imageUriArtCrop,
};
const entry = { name, card, rank: 1, decks: 12, quantity: 1, kind: 'commander' };
const directory = {
  fetchedAt: '2026-06-01T00:00:00Z',
  commanders: [
    entry,
    {
      ...entry,
      name: 'Ghave',
      decks: 3,
      card: {
        ...card,
        name: 'Ghave',
        oracleId: similar[0].oracleId,
        cardId: similar[0].oracleId,
        imageUriSmall: null,
        imageUriNormal: null,
        imageUriArtCrop: null,
      },
    },
  ],
  total: 2,
  page: 1,
  pageSize: 40,
  window: 'all',
};

async function open(page: Page, id: string, found: object = card) {
  const context = page.context();
  const answer = (url: string, json: unknown) =>
    page.route('**/api/' + url, (r) => r.fulfill({ json }));
  const search = (q: string) =>
    page.route('**/api/cards/search?*', (r) =>
      r.fulfill({ json: new URL(r.request().url()).searchParams.get('q') === q ? [found] : [] }),
    );
  const visit = (path: string, ready: string) =>
    openRoute(page, context, { id, path, ready, signedIn: true });
  if (id.startsWith('scan')) {
    await page.addInitScript(fakeCamera);
    await answer('storage-locations', []);
    await openScreen(page, context, 'binder');
    await page.route('**/api/vision/identify-card', (r) => {
      expect(r.request().method()).toBe('POST');
      expect(r.request().postDataJSON()).toEqual({ imageBase64: expect.stringMatching(/^\/9j\//) });
      return r.fulfill({
        json: {
          cardName: 'Meren',
          verified: false,
          oracleId: null,
          scryfallId: null,
          setName: null,
          setCode: null,
          collectorNumber: null,
          error: null,
        },
      });
    });
    await search('Meren');
    await answer('cards/' + card.oracleId + '/printings', [
      {
        ...card,
        scryfallId: binder.cards[0].scryfallId,
        setName: 'Commander Masters',
        setCode: 'cmm',
        collectorNumber: '1',
      },
    ]);
    await page.getByRole('button', { name: 'Scan', exact: true }).click();
    await page.getByRole('button', { name: 'Open Camera' }).click();
    const use = page.getByRole('button', { name: 'Use this card' });
    await use.waitFor();
    if (id === 'scan-option') await page.getByRole('textbox', { name: 'Card name' }).press('Enter');
    if (id === 'scan-result') await use.press('Enter');
    return;
  }
  await routeFixtures(page);
  if (id === 'hub') {
    await answer('commanders?*', [commander]);
    return visit('/community/commanders', '.commander-card');
  }
  if (id === 'home') {
    await search('(name:"Meren" or o:"Meren")');
    await visit('/', 'app-home .search-input');
    await page.locator('app-home .search-input').fill('Meren');
    return page.clock.setFixedTime(await page.evaluate(() => Date.now() + 5000));
  }
  if (id === 'forum') {
    const post = JSON.parse(forumPost());
    await answer('preferences', { forumLayout: 'visual' });
    await answer('forum/' + FORUM_POST + '*', {
      ...post,
      commanderName: name,
      commanderImageUri: card.imageUriNormal,
      commanderOracleId: card.oracleId,
      deckCoverUri: card.imageUriArtCrop,
      cards: [{ ...post.cards[0], oracleId: card.oracleId, cardDetails: card }],
    });
    return visit('/forum/' + FORUM_POST, '.detail-header');
  }
  if (id.startsWith('explore')) {
    await answer('explore/commanders', directory);
    await answer('explore/directory', directory);
    if (id === 'explore-subject') {
      await answer('explore/commanders/' + card.oracleId + '?variant=', {
        ...directory,
        kind: 'commander',
        subject: card,
        sections: [],
        similar: [],
        variants: [],
        charts: [],
        hasPage: true,
        source: 'edhrec',
        variant: '',
      });
      return visit('/explore/commanders/' + card.oracleId, '.explore-hero');
    }
    await visit('/community/explore', '.explore-hero');
    await page.getByText('Browse the full commander directory').press('Enter');
    return;
  }
  await routeCommanderPage(page, {
    profile: commander,
    similar: [{ ...similar[0], name, imageUri: card.imageUriNormal }],
    cards: { ...cards, cards: [{ ...cards.cards[0], card }] },
    suggestions: { ...suggestions, topSynergy: [{ ...suggestions.topSynergy[0], name, card }] },
  });
  await openRoute(page, context, COMMANDER_ROUTE);
  await page.locator('.ai-suggest-btn').press('Enter');
}

async function fallback(art: Locator, id: string, kind: string) {
  await expect(art, id).toHaveClass(/no-cover/);
  const thumb = kind === 'icon' || (kind === 'face' && (await art.boundingBox())!.width < 90);
  if (thumb) {
    await expect(art.locator('.bi-image')).toBeVisible();
    await expect(art.locator('b')).not.toBeVisible();
    // Bootstrap's glyph is one em. It needs room inside both edges of the outline.
    const room = await art.locator('.bi-image').evaluate((el) => {
      const { width, height } = el.getBoundingClientRect();
      return Math.min(width, height) - parseFloat(getComputedStyle(el, '::before').fontSize);
    });
    expect(room, id).toBeGreaterThanOrEqual(2);
  } else if (kind === 'face') {
    await expect(art.locator('b')).toHaveText(name);
    await expect(art.locator('b')).toBeVisible();
    expect(await art.evaluate((el) => el.scrollHeight - el.clientHeight), id).toBeLessThanOrEqual(
      1,
    );
  } else {
    await expect(art).toBeEmpty();
    await expect(art).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await expect(art).toHaveCSS('outline-style', 'none');
  }
}

// One visit per screen. Scroll through the same slots while offline and again on recovery.
type Slot = [
  id: string,
  host: string,
  kind: 'icon' | 'face' | 'banner',
  control?: string,
  label?: string,
];
const screens: Record<string, Slot[]> = {
  hub: [['hub', '.commander-card-img-wrap', 'face', '.commander-card']],
  suggestion: [
    ['profile', '.cd-card-wrap', 'face', '.cd-card-wrap'],
    ['profile-banner', '.cd-hero-bg', 'banner'],
    ['suggestion', '.suggest-card-img-wrap', 'icon', '.suggest-card'],
    ['community', '.cd-card-art-wrap', 'icon', '.cd-card-row'],
    ['decks', '.cd-deck-img-wrap', 'icon', '.cd-deck-card', 'Atraxa Bracket'],
    ['similar', '.similar-img-wrap', 'icon', '.similar-card'],
  ],
  'explore-directory': [
    ['explore-directory', '.directory-rows a', 'icon', '.directory-rows a'],
    ['explore-daily', '.explore-hero', 'icon', '.explore-hero a'],
    ['explore-row', '.card-preview', 'icon', '.card-preview'],
  ],
  'explore-subject': [['explore-subject', '.explore-hero', 'icon']],
  forum: [
    ['forum-commander', '.fd-commander-wrap', 'face', '.fd-commander-wrap'],
    ['forum-banner', '.detail-header', 'banner'],
    ['forum-grid', '.visual-card-img', 'face', '.visual-card-img .card-open'],
  ],
  home: [['home', '.card-tile', 'face', '.card-tile']],
  'scan-guess': [['scan-guess', '.guess-card', 'face']],
  'scan-option': [['scan-option', '.guess-thumb', 'icon', '.guess-options button']],
  'scan-result': [
    ['scan-result', '.result-row', 'face'],
    ['scan-printing', '.printing-thumb', 'icon', '.printing-thumb', 'CMM'],
  ],
};
for (const [screen, slots] of Object.entries(screens)) {
  test(screen + ' keeps its place and recovers its picture', async ({ page }, info) => {
    test.skip(!['se-375', 'desktop-1280'].includes(info.project.name));
    await fonts(page, 'dejavu');
    let blocked = true;
    await page.route('**' + base + '*', (r) => {
      if (blocked) return r.abort();
      const dir = process.env['PICTURE_ART_DIR'];
      return r.fulfill({
        path: dir
          ? join(dir, new URL(r.request().url()).pathname.split('/').pop()!)
          : join(__dirname, 'fixtures', 'placeholder.png'),
      });
    });
    await open(page, screen);

    const boxes = new Map<string, number[]>();
    const phone = !!info.project.use.hasTouch;
    for (const state of phone ? ['large', 'failed', 'good'] : ['failed', 'good']) {
      if (phone && state !== 'good') {
        const large = state === 'large';
        await resize(page, large ? { width: 320, height: 568 } : { width: 375, height: 667 });
        await textScale(page, large ? 2 : 1);
        // With enlarged text, expanding Filters lets Home scroll its header away.
        if (screen === 'home')
          await page
            .getByRole('button', { name: /Filters/ })
            .first()
            .press('Enter');
      }
      if (state === 'good') {
        blocked = false;
        // Leave Home to recover on the queue timer without an online notification.
        if (screen !== 'home') await page.evaluate(() => window.dispatchEvent(new Event('online')));
      }
      for (const [id, slot, kind, control, label = name] of slots) {
        const box = page.locator(slot).first();
        await box.waitFor();
        const art = box.locator('app-tile-art').first();
        const focus = state === 'large' ? art : box;
        await focus.evaluate(
          (el, end) => el.scrollIntoView({ block: end ? 'end' : 'center', inline: 'nearest' }),
          state === 'large' && id === 'hub',
        );
        await settleLayout(page);
        if (state !== 'good') {
          await fallback(art, id, kind);
          if (state === 'large' && (id === 'profile' || id === 'forum-commander')) {
            await expect(art.getByText("Picture didn't load")).toHaveCSS('display', 'none', {
              timeout: 1500,
            });
          }
          if (id === 'forum-grid')
            expect((await art.locator('b').boundingBox())!.y).toBeGreaterThan(
              await page
                .locator('.visual-qty-badge')
                .first()
                .evaluate((el) => el.getBoundingClientRect().bottom),
            );
        } else {
          const img = art.locator('img');
          await expect(img).toBeVisible();
          await img.evaluate((el) => (el as HTMLImageElement).decode());
          await expect(art).not.toHaveClass(/no-cover/);
        }
        if (control)
          await expect(page.locator(control).first()).toHaveAccessibleName(
            new RegExp('^(?!.*' + label + '.*' + label + ').*' + label),
            { timeout: 1500 },
          );

        const values = Object.values((await art.boundingBox())!);
        if (state === 'failed') boxes.set(id, values);
        else if (state === 'good')
          values.forEach((v, i) =>
            expect.soft(Math.abs(v - boxes.get(id)![i]), id).toBeLessThanOrEqual(1),
          );
        await capture(page, id + '-' + state);
      }
    }
  });
}

const RULES = Array(6)
  .fill('Whenever another creature you control dies, you get an experience counter.')
  .join('\n');

/** Local pictures that load, for the tests about layout and keys. */
const pictures = (page: Page) =>
  page.route('**' + base + '*', (r) =>
    r.fulfill({ path: join(__dirname, 'fixtures', 'placeholder.png') }),
  );

async function openCommander(page: Page) {
  await pictures(page);
  await routeFixtures(page);
  await routeCommanderPage(page, { profile: { ...commander, oracleText: RULES } });
  await openRoute(page, page.context(), COMMANDER_ROUTE);
}

async function openPost(page: Page, commanderImageUri: string | null) {
  await pictures(page);
  await routeFixtures(page);
  const post = JSON.parse(forumPost());
  await page.route('**/api/forum/' + FORUM_POST + '*', (r) =>
    r.fulfill({ json: { ...post, commanderName: name, commanderImageUri } }),
  );
  await openRoute(page, page.context(), {
    id: 'forum',
    path: '/forum/' + FORUM_POST,
    ready: '.detail-header',
    signedIn: true,
  });
}

test('the commander’s card starts level with the text beside it', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop-1280');
  await fonts(page, 'dejavu');
  await openCommander(page);
  const wrap = (await page.locator('.cd-card-wrap').boundingBox())!;
  const art = (await page.locator('.cd-card-wrap app-tile-art').boundingBox())!;
  const column = (await page.locator('.cd-hero-info').boundingBox())!;
  await capture(page, 'commander-top');
  expect(column.height).toBeGreaterThan(art.height);
  expect(Math.abs(art.y - column.y)).toBeLessThanOrEqual(1);
  expect(Math.abs(wrap.height - art.height)).toBeLessThanOrEqual(1);
});

test('the commander’s card and a shared deck’s show keyboard focus', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop-1280');
  await openCommander(page);
  const shows = async (wrap: string, hint: string) => {
    await page.locator(wrap).focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expect(page.locator(wrap)).toBeFocused();
    await expect(page.locator(wrap)).toHaveCSS('outline-style', 'solid');
    await expect(page.locator(wrap)).toHaveCSS('outline-width', '2px');
    await expect(page.locator(wrap)).toHaveCSS('outline-offset', '2px');
    await expect(page.locator(hint)).toHaveCSS('opacity', '1');
  };
  await shows('.cd-card-wrap', '.cd-card-hover-hint');
  await openPost(page, card.imageUriNormal);
  await shows('.fd-commander-wrap', '.fd-commander-hint');
});

for (const [deck, picture] of [
  ['with a commander picture', card.imageUriNormal],
  ['without a commander picture', null],
] as const) {
  test('a shared deck ' + deck + ' stacks its header when narrow', async ({ page }, info) => {
    test.skip(info.project.name !== 'se-375');
    await fonts(page, 'dejavu');
    await openPost(page, picture);
    const art = page.locator('.fd-commander-wrap');
    const text = page.locator('.header-text');
    // At 375 and normal text the column is wide enough to stay beside the card.
    const beside = (await art.boundingBox())!;
    expect((await text.boundingBox())!.x).toBeGreaterThan(beside.x + beside.width);

    await resize(page, { width: 320, height: 568 });
    await textScale(page, 2);
    await settleLayout(page);
    const cardBox = (await art.boundingBox())!;
    const column = (await text.boundingBox())!;
    expect(column.y).toBeGreaterThanOrEqual(cardBox.y + cardBox.height);
    const copy = page.locator('.copy-deck-btn');
    expect(await copy.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    const lines = await page.locator('.header-desc').evaluate((el) => {
      const node = el.firstChild!;
      const range = document.createRange();
      const start = node.textContent!.indexOf('actually');
      range.setStart(node, start);
      range.setEnd(node, start + 'actually'.length);
      return range.getClientRects().length;
    });
    expect(lines).toBe(1);
    const author = (await page.locator('.author-link').boundingBox())!;
    expect(author.x + author.width).toBeLessThanOrEqual(320 - 16);
  });
}

test('a Home tile reads its card to a screen reader and takes each key once', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop-1280');
  await pictures(page);
  await open(page, 'home', {
    ...card,
    imageUriNormal: null,
    imageUriNormalBack: card.imageUriNormal,
    oracleText: 'Flying',
  });
  const tile = page.locator('app-home .card-tile');
  await expect(tile).not.toHaveAttribute('role');
  await expect(tile).not.toHaveAttribute('aria-label');
  const modal = page.locator('app-card-modal');
  await page.getByRole('button', { name: 'Flip card' }).press('Enter');
  await expect(tile.locator('.card-flip-btn')).toHaveAttribute('aria-pressed', 'true');
  await expect(modal).toHaveCount(0);
  const opener = tile.getByRole('button', { name, exact: true });
  await expect(opener).toHaveAttribute('aria-haspopup', 'dialog');
  // One ring: the white one on the open button. The lifted tile keeps only its shadow.
  await opener.focus();
  await expect(opener).toHaveCSS('outline-width', '2px');
  await expect(tile).toHaveCSS('box-shadow', 'rgba(0, 0, 0, 0.6) 0px 8px 32px 0px');
  await opener.press('Enter');
  await expect(modal).toHaveCount(1);
});

test('a Home card with no picture shows its rules from 180 px wide', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop-1280');
  await fonts(page, 'dejavu');
  await pictures(page);
  await open(page, 'home', { ...card, imageUriNormal: null, oracleText: 'Flying' });
  const tile = page.locator('app-home .card-tile');
  const art = tile.locator('app-tile-art');
  const face = tile.locator('.card-text-face');
  const width = (px: number) =>
    page.addStyleTag({
      content: `app-home .card-grid { grid-template-columns: ${px}px !important; }`,
    });
  await width(179);
  await expect(art).toBeVisible();
  await expect(face).not.toBeVisible();
  await width(181);
  await expect(face).toBeVisible();
  await expect(art).not.toBeVisible();
  await capture(page, 'home-rules-181', tile);
  for (const part of ['.ctf-name', '.ctf-type', '.ctf-oracle', 'app-mana-cost']) {
    const size = await face
      .locator(part)
      .evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
    expect(size, part).toBeGreaterThanOrEqual(12);
  }
});

test('an Explore header’s picture keeps its width beside long text', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop-1280');
  await pictures(page);
  await open(page, 'explore-subject');
  const art = page.locator('.explore-hero app-tile-art');
  expect((await art.boundingBox())!.width).toBeCloseTo(220, 0);
  await page
    .locator('.explore-hero h1')
    .evaluate((el) => (el.textContent = 'Keeper of the very long and winding title '.repeat(5)));
  expect((await art.boundingBox())!.width).toBeCloseTo(220, 0);
});
