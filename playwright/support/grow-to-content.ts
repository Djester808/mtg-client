import type { Page } from '@playwright/test';

/**
 * Makes the screen tall enough to show what the page hides below the fold, so one
 * screenshot holds all of it.
 *
 * `fullPage` alone photographs a single screen here: the document never scrolls. The shell
 * is a 100dvh column whose `.app-content` scrolls, and some pages (collection, deck list)
 * scroll a column of their own inside that. Growing the viewport shows what a phone that
 * tall would show, with no stylesheet patched; a page that already fits is left as it was.
 *
 * Only page columns count (at least half the screen tall, the same test e2e/shoot.js uses
 * to tell a page from a strip); a chip row or a panel list that scrolls is the design.
 * It grows once, by what was hidden at the project's own size: a page with a 100vh
 * minimum would otherwise chase its own tail, one screen taller every pass.
 */
export async function growToContent(page: Page): Promise<void> {
  const viewport = page.viewportSize();
  if (!viewport) return;
  const hidden = await page.evaluate(() => {
    let most = 0;
    for (const el of Array.from(document.querySelectorAll<HTMLElement>('body *'))) {
      const overflowY = getComputedStyle(el).overflowY;
      if (overflowY !== 'auto' && overflowY !== 'scroll') continue;
      if (el.clientHeight < window.innerHeight / 2) continue;
      most = Math.max(most, el.scrollHeight - el.clientHeight);
    }
    return most;
  });
  if (hidden <= 0) return;
  await page.setViewportSize({ width: viewport.width, height: viewport.height + hidden });
  await page.waitForLoadState('networkidle');
  // Lazy images the taller screen brought into view.
  await page.evaluate(() =>
    Promise.all(
      Array.from(document.images, (img) =>
        img.complete ? null : new Promise((done) => (img.onload = img.onerror = done)),
      ),
    ),
  );
}
