import {
  readInk,
  noCutText,
  capture,
  expect,
  fonts,
  noHorizontalScroll,
  openRoute,
  openScreen,
  resize,
  settleLayout,
  test,
  textScale,
  tokenDump,
} from './support/kit';

const cases = [
  ['-t:land', 'A minus is not supported here.'],
  ['(a+)+$', 'This pattern is too slow. Try a simpler one.'],
  ['t:landc:r', 'Put a space before each filter.'],
  ['[a', 'This pattern is not valid. Check its brackets and symbols.'],
] as const;

for (const screen of ['home', 'add', 'explore', 'backdrop']) {
  test(
    screen + ' explains refused searches without offering retry',
    async ({ page, context }, info) => {
      // The sentence's layout: the phone floor (with large text) and one desktop.
      test.skip(!['se-375', 'desktop-1280'].includes(info.project.name), 'phone and desktop only');
      await fonts(page, 'dejavu');
      const explore = screen === 'explore';
      const backdrop = screen === 'backdrop';
      const field = page.locator(
        explore
          ? '.explore-search input'
          : backdrop
            ? 'app-background-picker input.si-input'
            : screen === 'add'
              ? 'app-card-search-panel.is-open .search-input'
              : 'app-home .search-input',
      );
      if (screen === 'add') {
        await openScreen(page, context, 'binder');
        await page.locator('.header-actions .add-btn').click();
      } else if (backdrop) {
        await openRoute(page, context, {
          id: 'life',
          path: '/tools/life-counter',
          ready: '.setup',
          signedIn: true,
        });
        await page.locator('.setup .primary-btn').click();
        await page.locator('.seat-menu').first().click();
        await page.locator('.sheet-tab', { hasText: 'Seat' }).click();
        await page.locator('.art-text .link-btn').click();
      } else if (explore) {
        await page.route('**/api/explore/commanders', (r) =>
          r.fulfill({ json: { commanders: [], fetchedAt: '2026-06-15T17:00:00Z' } }),
        );
        await openRoute(page, context, {
          id: 'explore',
          path: '/explore',
          ready: '.explore-search',
          signedIn: true,
        });
        await page.locator('.explore-search .asm-btn').click();
        await page.getByRole('option', { name: 'Cards', exact: true }).click();
        await expect(page.locator('.explore-search .asm-btn')).toHaveText('Cards');
      } else
        await openRoute(page, context, {
          id: 'home',
          path: '/',
          ready: 'app-home .search-input',
          signedIn: true,
        });
      const calls: string[] = [];
      const query = (q: string) => (explore || backdrop ? q : `(name:"${q}" or o:"${q}")`);
      // Exercise the response contract independently of which query dialect the field supports.
      await page.route(explore ? '**/api/explore/search?*' : '**/api/cards/search?*', (r) => {
        const p = new URL(r.request().url()).searchParams;
        const q = p.get('q')!;
        calls.push(q);
        const problem = cases.find(([text]) => query(text) === q);
        if (!problem) return r.fulfill({ json: [] });
        return r.fulfill({
          status: 400,
          contentType: 'application/problem+json',
          json: { status: 400, detail: problem[1] },
        });
      });
      const error = page.locator('app-load-error:visible');
      const reason = error.locator('.le-text');
      async function check(name: string, detail: string) {
        await expect(reason).toHaveText(detail);
        await capture(page, name);
        await expect(error.locator('button')).toHaveCount(0);
        // Not 1: "nearest" scrolls by whole pixels and can leave a fraction of one outside.
        await expect(reason).toBeInViewport({ ratio: 0.99 });
        // The app's header is not drawn over the field the words go in.
        const uncovered = () =>
          field.evaluate((el) => {
            const box = el.getBoundingClientRect();
            const top = document.elementFromPoint(box.x + box.width / 2, box.y + 1);
            return !!top && !top.closest('app-navbar');
          });
        await expect
          .poll(uncovered, { message: name + ': the field is under the header' })
          .toBe(true);
        await noHorizontalScroll(page, name);
        await expect(field).toBeFocused();
        await noCutText(page, 'app-load-error .le-text', { where: name });
        const { inks, unread } = await readInk(page, 'app-load-error .le-text');
        expect(unread).toEqual([]);
        expect(inks).toHaveLength(1);
        expect(inks[0].ratio).toBeGreaterThanOrEqual(4.5);
        await tokenDump(error.locator('*:visible'), name);
      }
      for (const [i, [text, detail]] of cases.entries()) {
        await field.fill(text);
        if (explore && i % 2 === 0) await field.press('Enter');
        await page.clock.setFixedTime((await page.evaluate(() => Date.now())) + 5000);
        await check(screen + '-' + i, detail);
        // Explore asks twice when Enter comes after the suggestion pause: once for the
        // list, once for the submit. Karma holds the request count with a faked clock.
        expect(explore ? [...new Set(calls)] : calls).toEqual(
          cases.slice(0, i + 1).map(([t]) => query(t)),
        );
      }
      if (info.project.use.hasTouch) {
        await field.fill('');
        await expect(error).toHaveCount(0);
        await resize(page, { width: 320, height: 568 });
        await textScale(page, 2);
        await field.fill(cases[3][0]);
        await page.clock.setFixedTime((await page.evaluate(() => Date.now())) + 5000);
        await check(screen + '-320-large', cases[3][1]);
      }
      await field.fill('');
      await expect(error).toHaveCount(0);
    },
  );
}

test('binder Build panes hold still while a refused search is edited', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'se-375', 'the panes share the height only on a phone');
  await openScreen(page, context, 'binder');
  await page.getByRole('button', { name: /^View:/ }).click();
  await page.getByRole('dialog', { name: 'View' }).getByRole('button', { name: 'Build' }).click();
  await page.route('**/api/cards/search?*', (r) =>
    new URL(r.request().url()).searchParams.get('q')!.includes('t:landc:')
      ? r.fulfill({
          status: 400,
          contentType: 'application/problem+json',
          json: { status: 400, detail: 'Put a space before each filter.' },
        })
      : r.fulfill({ json: [] }),
  );
  const field = page.locator('app-card-search-panel .search-input');
  const reason = page.locator('app-card-search-panel app-load-error .le-text');
  // openScreen freezes Date: move it past the pause before the sentence is shown.
  const pause = async () => page.clock.setFixedTime((await page.evaluate(() => Date.now())) + 5000);
  await field.fill('t:landc:r');
  await pause();
  await expect(reason).toBeVisible();
  await settleLayout(page);
  await page.evaluate(() => {
    const seen = new Set<string>();
    const frame = () => {
      seen.add(
        ['app-card-search-panel', 'app-card-side-list']
          .map((pane) => document.querySelector(pane)!.getBoundingClientRect().height)
          .join(),
      );
      requestAnimationFrame(frame);
    };
    frame();
    Object.assign(window, { seen });
  });
  await field.press('End');
  await field.press('g');
  // The sentence goes with the key and comes back with the new answer.
  await expect(reason).toHaveCount(0);
  await pause();
  await expect(reason).toBeVisible();
  const heights = await page.evaluate(() => [...(window as unknown as { seen: Set<string> }).seen]);
  expect(heights).toHaveLength(1);
});
