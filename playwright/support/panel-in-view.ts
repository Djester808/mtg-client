import type { Page, TestInfo } from '@playwright/test';
import { capture } from './capture';
import { expect, resize, textScale } from './kit';

/** A phone on its side also covers the narrowest and widest short landscape screens. */
const LANDSCAPE = [
  { width: 667, height: 375 },
  { width: 640, height: 375 },
  { width: 900, height: 375 },
];

/**
 * A page that did not load says so on its first screen, with its button. At 200% text the
 * message is on the first screen, and the button where the whole panel fits on one.
 */
export async function panelInView(page: Page, info: TestInfo, name: string, button: string) {
  const panel = page.locator('app-load-error:visible');
  const sizes = info.project.name === 'phone-landscape' ? LANDSCAPE : [page.viewportSize()!];
  for (const size of sizes) {
    await resize(page, size);
    for (const scale of [1, 2] as const) {
      await textScale(page, scale);
      await page.evaluate(() => {
        document.querySelectorAll('*').forEach((el) => (el.scrollTop = 0));
        scrollTo(0, 0);
      });
      const where = `${name} ${size.width}x${size.height} ${scale * 100}%`;
      await capture(page, `${name}-${size.width}x${size.height}-${scale * 100}`);
      const action = panel.getByRole('button', { name: button });
      await expect(panel.locator('.empty-title'), where).toBeInViewport({ ratio: 1 });
      {
        // The decks list says it all in its heading.
        const sub = panel.locator('.empty-sub');
        if (await sub.count()) await expect(sub, where).toBeInViewport({ ratio: 1 });
        await expect(action, where).toBeInViewport({ ratio: 1 });
      }
      // Sideways, a detail page's header is a rail: it still reaches the screen's bottom.
      const rail = page.locator(
        'app-deck-detail .detail-header, app-collection-detail .detail-header',
      );
      if (info.project.name === 'phone-landscape' && (await rail.count())) {
        const box = (await rail.boundingBox())!;
        expect(box.y + box.height, where + ': rail bottom').toBeGreaterThanOrEqual(size.height - 1);
      }
      // Gaps: 8 px from heading to sentence, 16 px to the button, 12 px in a short window.
      // Sideways, the panel stands in the middle of its area, or starts 12 px under its top.
      const { gaps, centre } = await panel.evaluate((el) => {
        const box = (s: string) => el.querySelector(s)?.getBoundingClientRect();
        const title = box('.empty-title')!;
        const sub = box('.empty-sub');
        const text = box('.le-text')!;
        const actions = box('.le-actions')!;
        const icon = box('.empty-icon');
        const top = icon?.height ? icon.top : text.top;
        const rail = document
          .querySelector('.detail-shell > .detail-header')
          ?.getBoundingClientRect();
        const areaTop = el.closest('.list-content, .detail-shell')!.getBoundingClientRect().top;
        const areaLeft = rail && rail.right < actions.left ? rail.right : 0;
        const fits = actions.bottom - top + 24 <= innerHeight - areaTop;
        return {
          gaps: [sub ? sub.top - title.bottom : 8, actions.top - text.bottom].map(Math.round),
          centre: fits
            ? [
                (actions.left + actions.right) / 2 -
                  (areaLeft + document.documentElement.clientWidth) / 2,
                (top + actions.bottom) / 2 - (areaTop + innerHeight) / 2,
              ]
            : [0, top - areaTop - 12],
        };
      });
      expect(gaps, where + ': gaps').toEqual([8, size.height <= 540 ? 12 : 16]);
      if (info.project.name === 'phone-landscape') {
        expect(Math.abs(centre[0]), where + ': off centre across').toBeLessThanOrEqual(2);
        expect(Math.abs(centre[1]), where + ': off centre down').toBeLessThanOrEqual(2);
      }
      await action.scrollIntoViewIfNeeded();
      await expect(action, where).toBeInViewport({ ratio: 1 });
    }
  }
}
