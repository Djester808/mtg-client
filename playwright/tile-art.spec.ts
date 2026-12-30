import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import {
  capture,
  fonts,
  noHorizontalScroll,
  sweep,
  test as libraryTest,
  textScale,
} from './support/kit';
import decks from './fixtures/decks.json';
import { ROUTES } from './routes';
import { openRoute } from './support/open-route';
import { closeDeckView, openDeckView } from './support/deck-view';

libraryTest(
  'deck tiles show chosen or automatic art, and say when there is none',
  async ({ page, context }, info) => {
    libraryTest.skip(!['se-375', 'desktop-1280', 'forced-colors'].includes(info.project.name));
    await fonts(page, 'dejavu');
    const names = [
      'Winter Orb',
      'Sol Ring Ramp',
      'New deck',
      'Acidic Slime',
      'Jeskai Control',
      'The last expedition to the sunken city',
      'Friday Night',
      'Golgari Elves',
      'Artifacts',
      '海の秘密',
      'Supercalifragilisticexpialidociousantidisestablishmentarians',
      'Sultai Midrange',
    ];
    const rows = names.map((name, i) => {
      const empty = i === 2 || i === 9;
      const chosen = [0, 4, 7].includes(i);
      const uri = 'https://cards.scryfall.io/art_crop/front/a/b/' + i + '.jpg';
      return {
        ...decks[1],
        id: decks[1].id.slice(0, -2) + String(i).padStart(2, '0'),
        name,
        format: empty ? null : i % 2 ? 'commander' : 'modern',
        cardCount: empty ? 0 : i === 6 ? 1 : i % 2 ? 100 : 60,
        priceUsd: empty ? null : i === 6 ? 1 : 132.43,
        coverUri: chosen ? uri : null,
        autoCoverUri: chosen || empty ? null : uri,
      };
    });
    await page.route('**/api/decks', (r) => r.fulfill({ json: rows }));
    await page.route('https://cards.scryfall.io/**', (r) => {
      if (r.request().url() === rows[3].autoCoverUri) return r.abort('failed');
      const cache = process.env['PICTURE_ART'];
      if (!cache) return r.fallback();
      // A folder of art-0.jpg to art-7.jpg, for the captures a person looks at.
      const n = Number.parseInt(r.request().url().split('/').pop()!, 10);
      return r.fulfill({ path: join(cache, 'art-' + (n % 8) + '.jpg') });
    });
    await openRoute(page, context, ROUTES.find((r) => r.id === 'deck')!);
    const tiles = page.locator('.deck-card');
    await expect(tiles).toHaveCount(rows.length);
    const tile = (i: number) => page.locator('[data-deck-id="' + rows[i].id + '"]');
    await expect(tile(0).locator('img')).toHaveAttribute('src', rows[0].coverUri!);
    await expect(tile(1).locator('img')).toHaveAttribute('src', rows[1].autoCoverUri!);
    await expect
      .poll(() =>
        tile(1)
          .locator('img')
          .evaluate((img) => (img as HTMLImageElement).naturalWidth),
      )
      .toBeGreaterThan(0);
    await expect(tile(2).locator('img')).toHaveCount(0);
    await expect(tile(3).locator('.no-cover-icon')).toBeVisible();
    await expect(tile(1).getByRole('link', { name: rows[1].name })).toBeVisible();
    for (const i of [0, 1]) {
      const trigger = tile(i).getByRole('button', { name: 'Options for ' + rows[i].name });
      await trigger.press('Enter');
      await page.getByRole('menuitem', { name: 'Set Cover Image' }).press('Enter');
      const dialog = page.getByRole('dialog', { name: 'Set Cover Image' });
      await expect(dialog).toBeVisible();
      await expect(dialog.getByRole('button', { name: 'Remove cover' })).toHaveCount(
        i === 0 ? 1 : 0,
      );
      await page.keyboard.press('Escape');
      await expect(trigger).toBeFocused();
    }
    await expect(tile(2).locator('.deck-cover')).toHaveAttribute('aria-hidden', 'true');
    // From 640 px, My order's drag handle makes the menu corner its widest: measure with it.
    if (info.project.name === 'desktop-1280') {
      await page.getByRole('combobox', { name: /Sort decks/ }).click();
      await page.getByRole('option', { name: 'My order' }).click();
      await expect(tile(0).locator('.drag-handle')).toBeAttached();
    }
    await sweep(page, {
      widths: info.project.name === 'desktop-1280' ? [744, 1280, 1920] : [375, 320],
      scales: [1, 2],
      each: async ({ width, scale, where }) => {
        await noHorizontalScroll(page, where);
        await capture(page, 'automatic-' + width + '-' + scale);
        const drawn = await tiles.evaluateAll((all) =>
          all.map((el) => {
            const box = (node: Element) => node.getBoundingClientRect();
            const cover = el.querySelector('.deck-cover')!;
            const name = el.querySelector('.deck-name')!;
            const words = el.querySelector('.no-art');
            // Each word of the name sits on one line, unless it is wider than the line alone.
            const text = name.querySelector('a')!.firstChild!;
            const broken: string[] = [];
            for (const match of Array.from((text.textContent ?? '').matchAll(/\S+/g))) {
              const range = document.createRange();
              range.setStart(text, match.index!);
              range.setEnd(text, match.index! + match[0].length);
              if (match[0].length < 20 && range.getClientRects().length > 1) broken.push(match[0]);
            }
            return {
              direction: getComputedStyle(el).flexDirection,
              top: Math.round(box(el).top),
              height: box(el).height,
              cover: [box(cover).width, box(cover).height],
              facts: box(el.querySelector('.deck-facts')!).height,
              // Lines of the name that run under the menu button.
              under: (() => {
                const range = document.createRange();
                range.selectNodeContents(text);
                const menu = box(el.querySelector('.menu-btn')!);
                return Array.from(range.getClientRects()).filter(
                  (l) =>
                    l.right > menu.left + 0.5 && l.top < menu.bottom - 0.5 && l.bottom > menu.top,
                ).length;
              })(),
              fill: words ? getComputedStyle(cover).backgroundColor : null,
              cut: name.scrollHeight - name.clientHeight,
              out: Math.round(box(name.querySelector('a')!).right - box(el).right),
              broken,
              wordsShown: !!words && getComputedStyle(words).display !== 'none',
              wordsOut: words ? words.scrollWidth - words.clientWidth : 0,
            };
          }),
        );
        expect(drawn.length, where).toBe(rows.length);
        for (const t of drawn) {
          // Art on top from 640 px, as on Collections; a phone keeps the row.
          expect(t.direction, where).toBe(width < 640 ? 'row' : 'column');
          if (width >= 640) expect(t.cover[1], where).toBe(120);
          else expect(t.cover[0], where).toBe(drawn[0].cover[0]);
          expect(t.cut, where).toBeLessThanOrEqual(0);
          expect(t.out, where).toBeLessThanOrEqual(0);
          expect(t.broken, where).toEqual([]);
          expect(t.wordsOut, where).toBeLessThanOrEqual(0);
          // Format, count and price on one line.
          if (width === 1280 && scale === 1) expect(t.facts, where).toBeLessThan(30);
          expect(t.under, where).toBe(0);
          // Clear, whatever colour forced colours gives the clear fill.
          if (t.fill !== null) expect(t.fill, where).toMatch(/, 0\)$/);
          for (const other of drawn.filter((o) => o.top === t.top))
            expect(other.height, where).toBe(t.height);
        }
        // Words where a whole word fits the art column, the small icon where it does not.
        if (scale === 1) expect(drawn[2].wordsShown, where).toBe(true);
        if (width < 640 && scale === 2) expect(drawn[2].wordsShown, where).toBe(false);
        await expect(
          tile(2).locator(drawn[2].wordsShown ? '.no-art' : '.no-art-icon'),
        ).toBeVisible();
      },
    });
  },
);

for (const id of ['collection', 'deck'] as const) {
  test(`unavailable ${id} art leaves the cover and cards identifiable`, async ({
    page,
    context,
  }, info) => {
    test.skip(!['se-375', 'desktop-1280'].includes(info.project.name));
    const blocked: string[] = [];
    const collection = id === 'collection';
    const longName = 'Jin-Gitaxias, Progress Tyrant';
    if (!collection) {
      const deck = JSON.parse(readFileSync(join(__dirname, 'fixtures/deck-detail.json'), 'utf8'));
      deck.cards[0].cardDetails.name = longName;
      await page.route(/\/api\/decks\/[a-f0-9-]+$/, (route) => route.fulfill({ json: deck }));
    } else {
      const binders = JSON.parse(
        readFileSync(join(__dirname, 'fixtures/collections.json'), 'utf8'),
      );
      const id = binders[1].id.slice(0, -1) + '9';
      binders.push({ ...binders[1], id, name: 'Wishlist', cardCount: 0 });
      await page.route('**/api/collections', (route) => route.fulfill({ json: binders }));
    }
    await page.route('https://cards.scryfall.io/**', (route) => {
      blocked.push(route.request().url());
      return route.abort('internetdisconnected');
    });
    const list = ROUTES.find((route) => route.id === id)!;
    await openRoute(page, context, list);
    expect(blocked.some((url) => url.includes('/art_crop/'))).toBe(true);
    // No cover is said in words, by decks and binders alike; the icon is for art that failed.
    await expect(page.locator('.no-cover-icon')).toHaveCount(1);
    await expect(page.locator('.no-art')).toHaveText(
      collection ? ['No cover', 'No cards yet'] : ['No cover'],
    );
    if (info.project.name === 'se-375') {
      // At 200% a phone shows both icons, and they are one size.
      await textScale(page, 2);
      const size = (icon: string) =>
        page
          .locator(icon)
          .first()
          .evaluate((el) => getComputedStyle(el).fontSize);
      await expect(page.locator('.no-art-icon').first()).toBeVisible();
      expect(await size('.no-art-icon')).toBe(await size('.no-cover-icon'));
      await textScale(page, 1);
    }

    await page.getByRole('link', { name: collection ? 'Binder' : 'Pauper Faeries' }).click();
    const names = page.locator('.ct-placeholder');
    await expect(names.first()).toContainText(collection ? 'Acorn Stash' : longName);
    await expect(names.last()).toContainText(collection ? 'Acornelia' : 'Island');
    expect(blocked.some((url) => url.includes('/normal/'))).toBe(true);
    async function expectSeparateNames() {
      if (collection || info.project.name !== 'desktop-1280') return;
      const stack = page.locator('.visual-stack').first().locator('.ct-placeholder');
      const first = (await stack.first().boundingBox())!;
      const next = (await stack.nth(1).boundingBox())!;
      expect(next.y).toBeGreaterThanOrEqual(first.y + first.height - 1);
    }
    await expectSeparateNames();

    if (collection) {
      await page.getByRole('button', { name: /^View: / }).click();
      const view = page.getByRole('dialog', { name: 'View' });
      const name = view.getByRole('radio', { name: 'Name', exact: true });
      await name.click();
      await expect(name).toHaveAttribute('aria-checked', 'true');
      await view.getByRole('button', { name: 'Done' }).click();
      await expect(view).toBeHidden();
    } else {
      const view = await openDeckView(page);
      await view
        .getByRole('radiogroup', { name: 'Show' })
        .getByRole('radio', { name: 'Name', exact: true })
        .click();
      await closeDeckView(page);
    }
    await textScale(page, 1.6);
    await expect
      .poll(() =>
        names.evaluateAll(
          (labels) =>
            labels.length > 0 &&
            labels.every((label) => {
              const box = label.getBoundingClientRect();
              const frame = label.closest('.ct-art')!;
              const art = frame.getBoundingClientRect();
              // The collection's count tab sits on the cell's corner, above the name.
              const quantity = frame
                .closest('.count-tab-cell')
                ?.querySelector('app-count-tab')
                ?.getBoundingClientRect();
              const icon = label.querySelector('span')!.getBoundingClientRect();
              return (
                (!quantity || quantity.bottom <= icon.top + 1) &&
                box.top >= art.top - 1 &&
                box.bottom <= art.bottom + 1 &&
                box.left >= art.left - 1 &&
                box.right <= art.right + 1
              );
            }),
        ),
      )
      .toBe(true);
    await expectSeparateNames();
  });
}
