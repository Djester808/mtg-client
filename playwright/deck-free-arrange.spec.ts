import deck from './fixtures/deck-detail.json';
import { DECK } from './support/deck-layout-dialogs';
import {
  capture,
  expect,
  fonts,
  openRoute,
  routeFixtures,
  settle,
  test,
  textScale,
} from './support/kit';

test.use({ launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] } });

for (const [width, height, scale] of [
  [375, 667, 1],
  [320, 667, 1],
  [667, 375, 1],
  [320, 667, 2],
  [375, 667, 2],
  [667, 375, 2],
  [1240, 800, 1],
  [1366, 640, 1],
  [1280, 800, 1],
  [1280, 800, 2],
  [1920, 1080, 1],
] as const) {
  test(
    'Free arrange keeps controls reachable at ' + width + ' x' + scale,
    async ({ page, context }, info) => {
      test.skip(info.project.name !== (width >= 1000 ? 'desktop-1280' : 'se-375'));
      await page.setViewportSize({ width, height });
      await fonts(page, 'dejavu');
      await routeFixtures(page);
      if (width === 1366) {
        await page.route('**/api/decks/' + deck.id, (route) =>
          route.fulfill({
            json: {
              ...deck,
              name: 'Commander Faeries',
              format: 'commander',
              commanderOracleId: '0000bbbb-0000-4000-8000-000000000004',
              cards: [
                ...deck.cards,
                {
                  ...deck.cards[0],
                  id: '0000cccc-0000-4000-8000-000000000004',
                  oracleId: '0000bbbb-0000-4000-8000-000000000004',
                  quantity: 1,
                },
              ],
            },
          }),
        );
      }
      await openRoute(page, context, {
        id: 'deck',
        path: DECK,
        ready: '.tool-btn',
        signedIn: true,
      });
      if (width === 1366) await expect(page.locator('.validation-bar')).toBeVisible();
      await textScale(page, scale);
      const menu = page.locator('.cgf-menu-btn');
      const free = page.getByTitle('Free arrange');
      if (!(await free.isVisible())) await menu.click();
      await free.click();
      await settle(page);
      const board = page.locator('.groups-list.is-free');
      await expect(board).toBeVisible();
      if (width === 1240) {
        await page.locator('.tool-btn[title="Stats"]:visible').first().click();
        await expect(page.locator('.side-panel-close:visible')).toBeVisible();
        await settle(page);
      }
      const cols = board.locator('.free-col');
      const group = page.locator('app-select-menu.sort-select-menu button').first();
      if (!(await group.isVisible())) await menu.click();
      await settle(page);
      await page
        .locator('.free-save-btn')
        .evaluate((el) => el.scrollIntoView({ block: 'nearest' }));
      await settle(page);
      await capture(page, 'free-' + width + '-' + scale);
      const positions = () =>
        page.locator('.groups-area').evaluate((area) => {
          const rect = area.getBoundingClientRect();
          const inset = parseFloat(getComputedStyle(area).paddingLeft);
          const controls = area.querySelectorAll<HTMLElement>(
            ':is(.board-row,.filter-bar) :is(button,input,select,.cgf-label,.sort-label,.zoom-label)',
          );
          return Array.from(controls)
            .filter((el) => el.offsetWidth && el.checkVisibility())
            .map((el) => {
              const strip = el.closest('.board-row .vbar-panel-btns');
              if (strip && strip.scrollWidth > strip.clientWidth)
                el.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'instant' });
              const bounds = strip?.getBoundingClientRect() ?? rect;
              const r = el.getBoundingClientRect();
              return {
                name: el.title || el.innerText || el.className,
                left: r.left - Math.max(rect.left + inset, bounds.left),
                right: Math.min(rect.left + area.clientWidth - inset, bounds.right) - r.right,
                clipped:
                  el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1,
              };
            });
        });
      const controls = await positions();
      expect(controls.map((c) => c.name)).toEqual(
        expect.arrayContaining([
          'List view',
          'Visual view',
          'Free arrange',
          'Full card',
          'Half card',
          'Zoom out',
          'Zoom in',
        ]),
      );
      await expect(page.locator('.layout-line app-build-toggle button')).toBeVisible();
      expect.soft(controls.filter((c) => c.left < -1 || c.right < -1 || c.clipped)).toEqual([]);
      await expect(page.locator('.free-save-btn')).toHaveAccessibleName('Save Layout');
      await expect(page.locator('.free-reset-btn')).toHaveAccessibleName('Reset');
      if (width < 1000) {
        for (const button of await page.locator('.free-save-btn,.free-reset-btn').all()) {
          await expect.soft(button).toHaveCSS('font-size', '0px', { timeout: 500 });
          await expect(button.locator('i')).toBeVisible();
        }
      }
      expect.soft(await page.locator('.detail-body').evaluate((b) => b.scrollLeft)).toBe(0);
      await expect(cols).toHaveCount(2);
      if (width < 1000) {
        // The outer area retains vertical scrolling, including the space below the last card.
        expect
          .soft(
            await board.evaluate((b) =>
              Array.from(b.querySelectorAll('.free-col')).every(
                (c) => c.getBoundingClientRect().bottom <= b.getBoundingClientRect().bottom,
              ),
            ),
          )
          .toBe(true);
      }
      if (width === 1240) {
        for (const btn of await page.locator('.free-save-btn,.free-reset-btn').all())
          expect
            .soft(await btn.evaluate((e) => parseFloat(getComputedStyle(e).fontSize)))
            .toBeGreaterThan(0);
        await expect
          .soft(page.locator('.free-save-btn'))
          .toHaveAttribute('title', 'Save Layout', { timeout: 500 });
      }
      const arrange = page.locator('.free-toolbar');
      expect.soft(await arrange.evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(0);
      await group.click();
      await expect(page.locator('.asm-menu')).toBeVisible();
      await page.keyboard.press('Escape');
      if ((await group.isVisible()) && (await menu.isVisible())) await menu.click();
      await settle(page);
      if (scale === 1 && width !== 1920) {
        await cols.evaluateAll((items) =>
          items.forEach((item) => {
            (item as HTMLElement).style.minWidth = '65%';
            if (innerWidth >= 1000) (item as HTMLElement).style.minHeight = '1200px';
          }),
        );
        await board.evaluate((b) => b.scrollIntoView({ block: 'end' }));
        await settle(page);
        await capture(page, 'board-scroll-' + width);
        expect.soft(await board.evaluate((b) => b.scrollWidth > b.clientWidth)).toBe(true);
        if (width >= 1000) {
          expect(await board.evaluate((b) => b.scrollHeight > b.clientHeight)).toBe(true);
          expect
            .soft(
              await board.evaluate((b) => [
                getComputedStyle(b, '::-webkit-scrollbar').height,
                (b as HTMLElement).offsetHeight - b.clientHeight,
              ]),
            )
            .toEqual(['6px', 6]);
          // Where the two bars meet: unstyled, Chromium paints a white square. Its computed
          // style reads transparent either way, so the painted pixel is what is measured.
          const box = (await board.boundingBox())!;
          const corner = await page.screenshot({
            clip: { x: box.x + box.width - 3, y: box.y + box.height - 3, width: 1, height: 1 },
          });
          const painted = await page.evaluate(async (png) => {
            const img = new Image();
            img.src = 'data:image/png;base64,' + png;
            await img.decode();
            const ctx = document.createElement('canvas').getContext('2d')!;
            ctx.drawImage(img, 0, 0);
            return Array.from(ctx.getImageData(0, 0, 1, 1).data.slice(0, 3));
          }, corner.toString('base64'));
          expect.soft(Math.max(...painted), `scrollbar corner is rgb(${painted})`).toBeLessThan(64);
          expect
            .soft(
              await page.locator('.groups-area').evaluate((e) => e.scrollHeight - e.clientHeight),
            )
            .toBe(0);
          if (width === 1240 || width === 1366) return;
        }
        await cols.evaluateAll((items) =>
          items.forEach((item) => {
            (item as HTMLElement).style.minWidth = '';
            (item as HTMLElement).style.minHeight = '';
          }),
        );
        await settle(page);
      }
      const start = await positions();
      const drag = async (from: number, to: number) => {
        const source = cols.nth(from).locator('.free-card').first();
        const target = cols.nth(to);
        const count = await target.locator('.free-card').count();
        const a = (await source.boundingBox())!;
        const b = (await target.boundingBox())!;
        await page.mouse.move(a.x + a.width / 2, a.y + 8);
        await page.mouse.down();
        await page.mouse.move(b.x + b.width / 2, a.y + 8, { steps: 8 });
        await page.mouse.up();
        await expect(target.locator('.free-card')).toHaveCount(count + 1);
        await settle(page);
      };
      if (width >= 1000) {
        const area = page.locator('.groups-area.is-free');
        if (scale === 1) {
          expect(await area.evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(0);
        } else {
          for (const viewport of [
            { width: 1024, height: 700 },
            { width, height },
          ]) {
            await page.setViewportSize(viewport);
            await settle(page);
            await area.evaluate((el) => (el.scrollTop = el.scrollHeight));
            await settle(page);
            const bounds = (await board.boundingBox())!;
            expect
              .soft(bounds.height, String(viewport.width))
              .toBeGreaterThanOrEqual((await area.evaluate((el) => el.clientHeight)) / 2);
            await expect(board).toBeInViewport({ ratio: 0.99 });
            expect.soft(bounds.y + bounds.height).toBeCloseTo(viewport.height, 0);
          }
        }
        const toolbar = await page.locator('.filter-bar').boundingBox();
        await board.evaluate((b) => (b.scrollTop = 32));
        await settle(page);
        await drag(0, 1);
        await drag(1, 0);
        await cols.evaluateAll((items) =>
          items.forEach((item) => {
            (item as HTMLElement).style.minWidth = '65%';
            (item as HTMLElement).style.minHeight = '1200px';
          }),
        );
        const box = (await board.boundingBox())!;
        expect.soft(box.y + box.height).toBeCloseTo(height, 0);
        expect(await board.evaluate((b) => b.scrollWidth - b.clientWidth)).toBeGreaterThan(100);
        await board.evaluate((b) => b.scrollTo(100, 100));
        await settle(page);
        expect.soft(await board.evaluate((b) => [b.scrollLeft, b.scrollTop])).toEqual([100, 100]);
        expect.soft(await page.locator('.filter-bar').boundingBox()).toEqual(toolbar);
        await board.evaluate((b) => b.scrollTo(0, 0));
        await page.mouse.move(box.x + 8, box.y + box.height / 2);
        await page.mouse.down();
        await page.mouse.move(box.x + 150, box.y + box.height - 6, { steps: 6 });
        await expect
          .poll(() => board.evaluate((b) => b.scrollTop), { timeout: 3000 })
          .toBeGreaterThan(40);
        await page.mouse.up();
        await expect(cols.first().locator('.is-selected-card').first()).toBeAttached();
        await expect(cols.last().locator('.is-selected-card')).toHaveCount(0);
        expect(await page.locator('.filter-bar').boundingBox()).toEqual(toolbar);
      } else {
        // On a short screen the toolbar scrolls away vertically to reveal the board.
        await board.evaluate((b) => b.scrollIntoView({ block: 'start', inline: 'nearest' }));
        await settle(page);
        await expect(board).toHaveClass(/can-scroll-right/);

        await drag(0, 1);
        // A drag to column two can already pan the first header over the starting gutter.
        await board.evaluate((b) => (b.scrollLeft = 0));
        await settle(page);
        // Hold the pointer at the right edge during a rubber band, then pan partway
        // back so both columns are visible for the return drag.
        const box = (await board.boundingBox())!;
        const header = (await cols.first().locator('.free-col-header').boundingBox())!;
        await page.mouse.move(box.x + 8, header.y + 4);
        await page.mouse.down();
        await page.mouse.move(box.x + box.width - 5, header.y + 18, { steps: 6 });
        await expect.poll(() => board.evaluate((b) => b.scrollLeft)).toBeGreaterThan(40);
        await page.mouse.up();
        await page.keyboard.press('Escape');
        await board.evaluate((b) => (b.scrollLeft = 40));
        await settle(page);
        await drag(1, 0);
        // At large text the Add Column button can push the last header's left edge offscreen.
        await cols
          .last()
          .evaluate((c) => (c.parentElement!.scrollLeft = (c as HTMLElement).offsetLeft - 90));
        await expect(board).toHaveClass(/can-scroll-left/);
        await settle(page);
        const h = (await cols.last().locator('.free-col-header').boundingBox())!;
        const c = (await cols.last().boundingBox())!;
        await page.mouse.move(c.x - 6, h.y + 4);
        await page.mouse.down();
        await page.mouse.move(c.x + 60, h.y + 18, { steps: 5 });
        await page.mouse.up();
        await expect(cols.last()).toHaveClass(/is-selected-col/);
        await expect(cols.first()).not.toHaveClass(/is-selected-col/);
      }
      await board.evaluate((b) => (b.scrollLeft = b.scrollWidth));
      await settle(page);
      expect(await positions()).toEqual(start);
      expect(await board.evaluate((b) => b.scrollLeft)).toBeGreaterThan(0);
      await expect(cols.last()).toBeInViewport();
    },
  );
}
