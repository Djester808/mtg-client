import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { noUnansweredApi, openRoute } from './support/open-route';

const fixture = (name: string) =>
  JSON.parse(readFileSync(join(__dirname, 'fixtures', name + '.json'), 'utf8'));

// A group heading is the shared `.col-group-header`: Type, Set, Colour and Location all
// draw it. A location name is text the user typed, so it must read as typed.
test('group headings keep the name as typed, at 12 px or more, and fit at 320 px', async ({
  page,
  context,
}, info) => {
  test.skip(!['se-375', 'desktop-1280'].includes(info.project.name), 'phone and desktop');
  const detail = fixture('collection-detail');
  const long = 'The very long Binder name for the Trade binder on the left shelf';
  const names = [long, '日本語のカードボックス'];
  const locations = names.map((name, i) => ({
    id: 'c0000000-0000-4000-8000-0000000000e' + i,
    name,
  }));
  detail.cards.forEach((c: { storageLocationId?: string }, i: number) => {
    c.storageLocationId = locations[i].id;
  });
  await page.route('**/api/storage-locations', (r) => r.fulfill({ json: locations }));
  await page.route('**/api/collections/*/query', (r) => r.fulfill({ json: detail }));
  await page.route('**/api/preferences', (r) => r.fulfill({ json: {} }));
  await page.route('**/api/cards/*/printings', (r) => r.fulfill({ json: [] }));
  await page.route('**/api/collections/*/filter-choices', (r) =>
    r.fulfill({ json: { types: [], tags: [] } }),
  );
  const api = await openRoute(page, context, {
    id: 'collection-detail',
    path: '/collection/' + detail.id,
    ready: '.card-wrap',
    signedIn: true,
  });
  if (info.project.name === 'se-375') {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.evaluate(() => document.documentElement.style.setProperty('--text-scale', '2'));
  }
  await page.locator('.view-trigger').click();
  await page.getByRole('combobox', { name: /^Group by:/ }).click();
  await page.getByRole('option', { name: 'Location', exact: true }).click();
  await page.keyboard.press('Escape');

  await expect(page.locator('.col-group-label')).toHaveText(names);
  const style = await page.locator('.col-group-header').evaluateAll((headers) =>
    headers.map((h) => {
      const label = getComputedStyle(h.querySelector('.col-group-label')!);
      const count = getComputedStyle(h.querySelector('.col-group-count')!);
      const scale =
        parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--text-scale')) ||
        1;
      return {
        transform: label.textTransform,
        spacing: label.letterSpacing,
        color: label.color,
        ink: getComputedStyle(document.body).color,
        labelPx: parseFloat(label.fontSize) / scale,
        countPx: parseFloat(count.fontSize) / scale,
        figures: count.fontVariantNumeric,
        overflow: h.scrollWidth - h.clientWidth,
      };
    }),
  );
  for (const s of style) {
    expect(s.transform).toBe('none');
    expect(s.spacing).toBe('normal');
    expect(s.color).toBe(s.ink);
    expect(s.labelPx).toBeGreaterThanOrEqual(12);
    expect(s.countPx).toBeGreaterThanOrEqual(12);
    expect(s.figures).toContain('tabular-nums');
    expect(s.overflow).toBe(0);
  }
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(0);
  noUnansweredApi(api);
});
