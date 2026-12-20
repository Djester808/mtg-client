import type { Page } from '@playwright/test';
import { ROUTES } from './routes';
import {
  capture,
  expect,
  fonts,
  noClippedControls,
  openRoute,
  sweep,
  test,
  textScale,
  type TextScale,
} from './support/kit';

// MtgEngine#607: at 1280 px and 200% text the TOOLS and RULES links were drawn under the
// account menu ("Fixture Planeswalker"). The rule is reflow, not squeeze: wherever the links
// and the account controls do not fit beside the logo at the reader's text size, the bar is in
// its folded shape (logo and menu button), and no frame on the way there draws the row that
// does not fit. The sweep is CI's face (DejaVu Sans), every 40 px from 768 to 1920 px, at
// 100%, 160% (the largest size Settings offers) and 200%, signed in and out.

const tools = ROUTES.find((r) => r.id === 'tools')!;
// 768 .. 1888 every 40 px, then 1920; and 1280, the width the issue was found at.
const WIDTHS = [...Array.from({ length: 29 }, (_, i) => 768 + i * 40), 1280, 1920].sort(
  (a, b) => a - b,
);
const SCALES: TextScale[] = [1, 1.6, 2];

/**
 * Every pair of bar controls a reader can see (a box, and an opacity above zero once its
 * ancestors' opacity is counted) that overlap. The account menu counts as one box. When
 * `toScale` is given, the text size changes first and every animation it starts is frozen
 * half-way, so the pairs are the ones drawn in the middle of the change.
 */
function overlaps(page: Page, toScale?: TextScale): Promise<string[]> {
  return page.evaluate((scale) => {
    if (scale !== undefined) {
      // Written as `textScale` writes it, but here in the same task as the freeze: the kit's
      // `textScale` settles, which would play the change to its end before anything is seen.
      document.documentElement.style.setProperty('--text-scale', String(scale));
      document.documentElement.toggleAttribute('data-large-text', scale >= 1.25);
      // `getAnimations` brings style up to date first, so it lists what the change started.
      // An endless animation has no half-way, and `settle` does not wait on one either.
      for (const a of document.getAnimations()) {
        const end = Number(a.effect?.getComputedTiming().endTime);
        if (!Number.isFinite(end)) continue;
        a.pause();
        a.currentTime = end / 2;
      }
    }
    const drawn = (el: Element) => {
      const box = el.getBoundingClientRect();
      let opacity = 1;
      for (let n: Element | null = el; n; n = n.parentElement)
        opacity *= Number(getComputedStyle(n).opacity);
      return box.width > 0 && box.height > 0 && opacity > 0.01 ? box : null;
    };
    const parts: { label: string; box: DOMRect }[] = [];
    for (const el of Array.from(
      document.querySelectorAll('.top-bar > a, .top-bar .nav-link, .top-bar > button'),
    )) {
      if (el.closest('.account-menu')) continue;
      const box = drawn(el);
      const label = el.getAttribute('aria-label') || el.textContent!.trim() || 'logo';
      if (box) parts.push({ label, box });
    }
    const account = Array.from(document.querySelectorAll('.top-bar .account-menu > :is(a, button)'))
      .map(drawn)
      .filter((b): b is DOMRect => b !== null);
    if (account.length) {
      const left = Math.min(...account.map((b) => b.left));
      const right = Math.max(...account.map((b) => b.right));
      parts.push({ label: 'the account menu', box: new DOMRect(left, 0, right - left, 1e4) });
    }
    const found: string[] = [];
    parts.forEach((a, i) => {
      for (const b of parts.slice(i + 1)) {
        const w = Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left);
        const h = Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top);
        if (w > 0.5 && h > 0.5) found.push(`"${a.label}" and "${b.label}" by ${w.toFixed(1)} px`);
      }
    });
    return found;
  }, toScale);
}

/** Ends every animation the frozen change left, and puts the text size back, settled. */
async function restore(page: Page, scale: TextScale) {
  await page.evaluate(() => {
    for (const a of document.getAnimations())
      if (a.playState === 'paused' && Number.isFinite(a.effect?.getComputedTiming().endTime))
        a.finish();
  });
  await textScale(page, scale);
}

/** The bar's shape at rest: whether the menu button is drawn, and how many links are. */
const shape = (page: Page) =>
  page.evaluate(() => ({
    folded: document.querySelector('.top-bar .nav-toggle')!.getBoundingClientRect().width > 0,
    links: Array.from(document.querySelectorAll('.top-bar .nav-links .nav-link')).filter(
      (el) => el.getBoundingClientRect().width > 0,
    ).length,
    account: document.querySelector('.top-bar .account-menu')!.getBoundingClientRect().width > 0,
  }));

for (const signedIn of [false, true]) {
  const who = signedIn ? 'signed in' : 'signed out';
  test(`navbar: no link overlaps the account menu from 768 to 1920 px at 100%, 160% and 200% text, at rest or while the text size changes (${who})`, async ({
    page,
    context,
  }) => {
    test.setTimeout(300_000);
    await fonts(page, 'dejavu');
    await openRoute(page, context, { ...tools, signedIn });
    const defects: string[] = [];
    await sweep(page, {
      widths: WIDTHS,
      scales: SCALES,
      each: async ({ where, width, scale }) => {
        const { folded, links, account } = await shape(page);
        // Folded is the compact bar, logo and menu button; unfolded draws every link and the
        // account menu. Nothing in between.
        if (folded ? links > 0 || account : links !== 6 || !account)
          defects.push(`${where}: folded ${folded} with ${links} links, account menu ${account}`);
        for (const pair of await overlaps(page)) defects.push(`${where}: ${pair} overlap`);
        await noClippedControls(page, '.top-bar', { where }).catch((e: Error) =>
          defects.push(`${where}: ${e.message.split('\n')[0]}`),
        );
        // The reader changes the text size in Settings at this width: no frame of the change
        // draws two controls over each other.
        for (const to of SCALES.filter((s) => s !== scale)) {
          for (const pair of await overlaps(page, to))
            defects.push(`${where}, half-way to ${to * 100}%: ${pair} overlap`);
          await restore(page, scale!);
        }
        if (width === 1280 || width === 1920)
          await capture(page, `navbar-${signedIn ? 'in' : 'out'}-${width}-${scale! * 100}`);
      },
    });
    expect(defects).toEqual([]);
  });
}
