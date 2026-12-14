import type { Page } from '@playwright/test';

/**
 * Paints the whole page once more, from its settled state, so a route is photographed the
 * same way on every run (MtgEngine#215).
 *
 * Chromium rasterizes a tile when it is first needed and keeps it until something on it
 * changes. On a route like commanders those first rasters happen mid-transition: under the
 * intro's fade, before the card images are decoded, before the viewport has grown. What
 * the tile ends up holding at an anti-aliased edge (a rounded card corner over an image, a
 * mana pip's shadow) depends on which of those states it was drawn in, so it differs from
 * run to run by a few levels, and nothing paints it again. Playwright's stable-screenshot
 * check cannot see this: two shots of the same stale tile are identical. Hiding and showing
 * the document invalidates every tile, so each one is drawn from the final page.
 *
 * The hidden state is photographed before it is undone. Animation frames alone do not prove
 * Chromium drew it: on a busy machine the hide and the show can land in one commit, which
 * changes nothing and so invalidates nothing. A screenshot waits for a frame that shows it.
 *
 * Nothing on screen changes: `visibility` does not affect layout, and the root's inline
 * value is put back.
 */
export async function repaintPage(page: Page): Promise<void> {
  const inline = await page.evaluate(async () => {
    // A broken image rejects; the page is repainted all the same.
    await Promise.all(Array.from(document.images, (img) => img.decode().catch(() => null)));
    const root = document.documentElement;
    const before = root.style.visibility;
    root.style.visibility = 'hidden';
    return before;
  });
  await page.screenshot({ scale: 'css' });
  await page.evaluate((before) => {
    document.documentElement.style.visibility = before;
  }, inline);
}
