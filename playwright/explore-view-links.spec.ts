import { fonts, sweep, noHorizontalScroll, capture } from './support/kit';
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
}) => {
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

  // The mark is a 2 px bar whose colour differs from the other link's bar: a shape a reader who
  // cannot tell the two backgrounds apart still sees. Compared, not tested against transparent,
  // because forced colours repaint a transparent border and both links would look marked.
  const bar = (link: typeof average) =>
    link.evaluate((el) => {
      const style = getComputedStyle(el);
      return { width: parseFloat(style.borderBottomWidth), color: style.borderBottomColor };
    });
  const marked = async (current: typeof average, other: typeof average) => {
    const [on, off] = [await bar(current), await bar(other)];
    expect(on.width).toBe(2);
    expect(on.color).not.toBe(off.color);
  };
  await marked(recommendations, average);

  for (const link of [recommendations, average]) {
    expectAtLeastPx((await link.boundingBox())!.height, 44, 'a view link is a 44 px target');
  }

  await average.click();
  await expect(average).toHaveAttribute('aria-current', 'page');
  await expect(recommendations).not.toHaveAttribute('aria-current', /.+/);
  await marked(average, recommendations);
  await fonts(page, 'dejavu');
  await sweep(page, {
    widths: [320, 375, 1280],
    scales: [1, 2],
    each: async ({ where, width, scale }) => {
      const box = (await recommendations.boundingBox())!;
      await capture(page, 'average-' + width + '-' + scale, views);
      expect.soft(box.x + box.width, where).toBeLessThanOrEqual(width);
      await noHorizontalScroll(page, where, true);
    },
  });
  noUnansweredApi(api);
});
