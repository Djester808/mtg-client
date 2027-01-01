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
      await action.scrollIntoViewIfNeeded();
      await expect(action, where).toBeInViewport({ ratio: 1 });
    }
  }
}
