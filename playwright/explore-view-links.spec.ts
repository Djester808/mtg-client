import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { expectAtLeastPx } from './support/min-size';
import { noUnansweredApi, openRoute } from './support/open-route';

// MtgEngine#520: the Recommendations / Average deck pair marked the current view by a
// background colour only, and announced both links the same way.
const binder = JSON.parse(
  readFileSync(join(__dirname, 'fixtures', 'collection-detail.json'), 'utf8'),
);
const subject = binder.cards[0].cardDetails;

const pageFor = (kind: 'commander' | 'average') => ({
  charts: [],
  hasPage: true,
  source: 'edhrec',
  fetchedAt: '2026-06-01T00:00:00Z',
  kind,
  subject,
  variant: '',
  deckCount: 100,
  potentialDecks: null,
  rank: 1,
  salt: null,
  sections: [],
  variants: [{ key: '', label: 'Any budget', decks: 100 }],
  similar: [],
  commanders: [],
});

test('the current explore view is announced and marked by a bar, not colour alone', async ({
  page,
  context,
}, info) => {
  test.skip(
    info.project.name !== 'se-375' && info.project.name !== 'desktop-1280',
    'One phone and one desktop cover the widths',
  );
  await page.route('**/api/explore/commanders/*/average*', (r) =>
    r.fulfill({ json: pageFor('average') }),
  );
  await page.route('**/api/explore/commanders/*', (r) => r.fulfill({ json: pageFor('commander') }));
  const api = await openRoute(page, context, {
    id: 'explore-commander',
    path: '/explore/commanders/' + subject.oracleId,
    ready: 'nav[aria-label="Explore views"]',
  });
  const views = page.getByRole('navigation', { name: 'Explore views' });
  const recommendations = views.getByRole('link', { name: 'Recommendations' });
  const average = views.getByRole('link', { name: 'Average deck' });

  await expect(recommendations).toHaveAttribute('aria-current', 'page');
  await expect(average).not.toHaveAttribute('aria-current', /.+/);

  // The mark is a 2 px bar painted under the current link only: a shape a reader who cannot
  // tell the two backgrounds apart still sees.
  const bar = (link: typeof average) =>
    link.evaluate((el) => {
      const style = getComputedStyle(el);
      return {
        width: parseFloat(style.borderBottomWidth),
        painted: style.borderBottomColor !== 'rgba(0, 0, 0, 0)',
        decoration: style.textDecorationLine,
      };
    });
  expect(await bar(recommendations)).toMatchObject({ width: 2, painted: true });
  expect((await bar(average)).painted).toBe(false);

  for (const link of [recommendations, average]) {
    expectAtLeastPx((await link.boundingBox())!.height, 44, 'a view link is a 44 px target');
  }

  await average.click();
  await expect(average).toHaveAttribute('aria-current', 'page');
  await expect(recommendations).not.toHaveAttribute('aria-current', /.+/);
  expect(await bar(average)).toMatchObject({ width: 2, painted: true });
  expect((await bar(recommendations)).painted).toBe(false);
  noUnansweredApi(api);
});
