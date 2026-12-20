import { expect, type Page } from '@playwright/test';

/**
 * Nothing may overflow the document (CLAUDE.md, "Mobile is the baseline"): the page never
 * scrolls sideways. `soft` records the failure and lets a sweep go on to the next width.
 *
 * Two scrollers count: the document, and the shell's `main.app-content`, which is what scrolls
 * every page here (the root is `overflow: hidden`, so a page that pans sideways moves
 * `.app-content`, not the document). Each is measured against its own clientWidth, not
 * innerWidth: on a touch project Chromium widens the layout viewport to the content, so a bare
 * page 5 px too wide reports an innerWidth 5 px wider and `scrollWidth - innerWidth` reads 0.
 */
export async function noHorizontalScroll(page: Page, where = '', soft = false): Promise<void> {
  const overflow = await page.evaluate(() =>
    Math.max(
      ...[document.documentElement, document.querySelector('main.app-content')]
        .filter((el): el is Element => el !== null)
        .map((el) => el.scrollWidth - el.clientWidth),
    ),
  );
  (soft ? expect.soft : expect)(
    overflow,
    `px the page scrolls sideways ${where}`,
  ).toBeLessThanOrEqual(0);
}

/**
 * Every control in `scope` whose label is cut or whose box leaves the screen, described for a
 * failure message. A control is cut when it, or anything inside it that clips (overflow other
 * than visible), is narrower than its own content. Controls inside a `skip` selector are not
 * measured (card tiles are content, a drawer parked off screen is closed). The probe of
 * mtg-client#193's header-controls-clipping spec, for any screen.
 */
function clippedControls(page: Page, scope: string, skip: string[] = []): Promise<string[]> {
  return page.evaluate(
    ([root, ignore]) => {
      const found: string[] = [];
      const controls = document.querySelectorAll<HTMLElement>(
        `${root} :is(button, a[href], [role="button"], [role="combobox"], select)`,
      );
      for (const el of Array.from(controls)) {
        if (ignore.some((sel) => el.closest(sel))) continue;
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        const label = (el.getAttribute('aria-label') || el.textContent || '')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 30);
        if (r.left < 0 || r.right > window.innerWidth)
          found.push(
            `"${label}" box ${Math.round(r.left)}..${Math.round(r.right)} leaves the screen`,
          );
        for (const n of [el, ...Array.from(el.querySelectorAll<HTMLElement>('*'))]) {
          if (getComputedStyle(n).overflowX !== 'visible' && n.scrollWidth > n.clientWidth)
            found.push(
              `"${label}" ${n === el ? 'itself' : n.className} content ${n.scrollWidth} > box ${n.clientWidth}`,
            );
        }
      }
      return found;
    },
    [scope, skip] as const,
  );
}

/** No control in `scope` is cut or off screen; the message lists each one that is. */
export async function noClippedControls(
  page: Page,
  scope: string,
  options: { where?: string; skip?: string[] } = {},
): Promise<void> {
  expect(
    await clippedControls(page, scope, options.skip),
    `clipped controls ${options.where ?? ''}`,
  ).toEqual([]);
}
