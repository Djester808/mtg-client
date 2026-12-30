import type { Page } from '@playwright/test';
import { deck100 } from './deck-100';
import { expect, fonts, routeFixtures } from './kit';

/** Synthetic verdict, with deliberately contradictory catalogue data. */
export async function ruleDeck(page: Page) {
  await fonts(page, 'dejavu');
  await routeFixtures(page);
  const deck = deck100();
  const cards = deck.cards;
  // Keep the same two large nonland stacks with or without the optional local art.
  const order = [0, 64, 1, 65, 66, 3, 4, 67, 7, 68, 69, 8, 10, 9, 11, 12];
  cards.forEach((row, i) => (row.cardDetails['manaValue'] = order.includes(i) ? 2 : 5));
  if (process.env['ART_857']) {
    await page.route('https://cards.scryfall.io/**', (r) => {
      const i = order.findIndex((index) => r.request().url().includes(cards[index].scryfallId));
      return i < 0
        ? r.fallback()
        : r.fulfill({ path: process.env['ART_857'] + '/' + i + '.png', contentType: 'image/png' });
    });
  }

  for (const row of cards)
    Object.assign(row.cardDetails, { cardId: row.oracleId, legalities: { modern: 'banned' } });
  const legality = {
    isLegal: false,
    isComplete: true,
    cardCount: 100,
    minCards: 60,
    maxCards: null,
    issues: [],
    sideboardCount: 0,
    sideboardLimit: 15,
    checked: ['DeckSize', 'SideboardSize', 'NotLegal', 'Banned', 'TooManyCopies', 'Restricted'],
    cards: cards.slice(0, 40).map(({ oracleId, cardDetails }) => ({
      oracleId,
      name: cardDetails['name'],
      copies: 1,
      issues: ['NotLegal'],
      outsideColors: [],
      limit: null,
    })),
  };
  const modern = {
    ...deck,
    name: 'Modern test deck',
    format: 'modern',
    commanderOracleId: null,
    secondaryCommanderOracleId: null,
    legality,
  };
  return modern;
}

export async function measureVerdict(page: Page, release: () => Promise<void>) {
  // Start between frames and include the first paint with marks. Measure consecutive
  // animation timestamps, including the interval after the DOM update.
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame((start) => {
          const frames: number[] = [];
          let last = start;
          let painted = false;
          function frame(now: number) {
            frames.push(now - last);
            last = now;
            if (!painted && frames.length < 120) {
              painted = !!document.querySelector('.rule-mark');
              requestAnimationFrame(frame);
            }
          }
          Object.assign(window, { frames857: frames });
          requestAnimationFrame(frame);
          resolve();
        }),
      ),
  );
  await release();
  await page.locator('.rule-mark').first().waitFor();
  const frames = await page.evaluate(async () => {
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    return (window as Window & { frames857?: number[] }).frames857 ?? [];
  });
  expect(frames.length).toBeGreaterThan(1);
  console.log('857 frames', Math.max(...frames), frames);
}
