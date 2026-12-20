import { expect, test, type Page } from '@playwright/test';
import { openRoute } from './support/open-route';
import { resize } from './support/sweep';

// MtgEngine#536: at 1280 px and 200% text the bar's Rules link ran 12 px under the settings
// gear, and the account name was cut to "Fixtur…" with no way to read the rest. The bar folds
// into its menu button by a media query on the window, which knows nothing of the text size,
// so a larger text size or a wider font overran it. These sweeps set the text size and the
// font, then measure every control the bar draws at each width: CI's Linux runner draws the
// system font as DejaVu Sans, about 18% wider than Segoe UI.

const DEJAVU = '"DejaVu Sans", sans-serif';
// 320 .. 1920 in 20 px steps, and 1180 .. 1220 in 2 px steps across $bp-wide, where the bar
// changes its spacing.
const WIDTHS = [
  ...new Set([
    ...Array.from({ length: 81 }, (_, i) => 320 + i * 20),
    ...Array.from({ length: 21 }, (_, i) => 1180 + i * 2),
  ]),
].sort((a, b) => a - b);
const SCALES = ['1', '1.5', '2'];

async function setType(page: Page, font: string | null, scale: string) {
  await page.evaluate(
    ([f, s]) => {
      const root = document.documentElement.style;
      if (f) {
        root.setProperty('--font-body', f);
        root.setProperty('--font-display', f);
      }
      root.setProperty('--text-scale', s);
    },
    [font, scale] as const,
  );
}

/**
 * Every control the bar draws, checked against the others and against the bar. Returns one
 * line per defect: two controls that overlap, a control outside the bar or the window, text
 * cut off with no title to read it by, a control whose centre lands on something else, and a
 * page wider than the window.
 */
function audit(page: Page, where: string): Promise<string[]> {
  return page.evaluate((at) => {
    const defects: string[] = [];
    const bar = document.querySelector<HTMLElement>('.top-bar')!;
    const edge = bar.getBoundingClientRect();
    const name = (el: Element) =>
      el.getAttribute('aria-label') || el.textContent?.trim() || el.className;
    const controls = Array.from(bar.querySelectorAll<HTMLElement>('a, button'))
      .map((el) => ({ el, box: el.getBoundingClientRect(), label: name(el) }))
      .filter(({ box }) => box.width > 0 && box.height > 0);

    controls.forEach((a, i) => {
      for (const b of controls.slice(i + 1)) {
        const w = Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left);
        const h = Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top);
        if (w > 0.5 && h > 0.5) {
          defects.push(`${at}: "${a.label}" and "${b.label}" overlap by ${w.toFixed(1)} px`);
        }
      }
      const { box } = a;
      if (
        box.left < -0.5 ||
        box.right > innerWidth + 0.5 ||
        box.top < edge.top - 0.5 ||
        box.bottom > edge.bottom + 0.5
      ) {
        defects.push(
          `${at}: "${a.label}" runs outside the bar (${box.left.toFixed(1)}–${box.right.toFixed(1)})`,
        );
      }
      for (const node of [a.el, ...Array.from(a.el.querySelectorAll<HTMLElement>('*'))]) {
        const text = node.textContent?.trim() ?? '';
        if (!text || node.clientWidth === 0 || node.scrollWidth <= node.clientWidth + 1) continue;
        if (node.closest('[title]')?.getAttribute('title') === text) continue;
        defects.push(
          `${at}: "${text}" is cut to ${node.clientWidth} of ${node.scrollWidth} px with no title`,
        );
      }
      const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      if (!hit || !a.el.contains(hit)) {
        defects.push(`${at}: the centre of "${a.label}" lands on ${hit ? name(hit) : 'nothing'}`);
      }
    });
    const overflow = document.documentElement.scrollWidth - innerWidth;
    if (overflow > 0) defects.push(`${at}: the page is ${overflow} px wider than the window`);
    return defects;
  }, where);
}

/**
 * Whether the bar is folded (its menu button is drawn), and the least room any control it
 * draws has above or below it inside the bar.
 */
function shape(page: Page): Promise<{ folded: boolean; room: number }> {
  return page.evaluate(() => {
    const bar = document.querySelector<HTMLElement>('.top-bar')!.getBoundingClientRect();
    const boxes = Array.from(document.querySelectorAll<HTMLElement>('.top-bar a, .top-bar button'))
      .map((el) => el.getBoundingClientRect())
      .filter((box) => box.width > 0 && box.height > 0);
    return {
      folded: document.querySelector<HTMLElement>('.nav-toggle')!.getBoundingClientRect().width > 0,
      room: Math.min(...boxes.map((box) => Math.min(box.top - bar.top, bar.bottom - box.bottom))),
    };
  });
}

for (const signedIn of [false, true]) {
  for (const [fontLabel, font] of [
    ['the system font', null],
    ['DejaVu Sans', DEJAVU],
  ] as const) {
    const who = signedIn ? 'signed in' : 'signed out';
    test(`navbar: no control overlaps, clips or hides another from 320 to 1920 px at 100%, 150% and 200% text (${who}, ${fontLabel})`, async ({
      page,
      context,
    }) => {
      test.setTimeout(180_000);
      await openRoute(page, context, {
        id: 'tools',
        path: '/tools',
        ready: '.tool-card',
        signedIn,
      });
      // The bar cross-fades between its two shapes over 160 ms; the sweep measures where
      // each shape settles, not the frames in between.
      await page.addStyleTag({
        content:
          '*, *::before, *::after { transition: none !important; animation: none !important; }',
      });
      const height = page.viewportSize()!.height;
      const defects: string[] = [];
      // The least room the 100% bar leaves its controls, folded and unfolded (MtgEngine#561).
      const roomAt100 = new Map<boolean, number>();
      for (const scale of SCALES) {
        await setType(page, font, scale);
        let unfoldedAt: number | null = null;
        for (const width of WIDTHS) {
          await resize(page, { width, height });
          const at = `${width} px, ${Number(scale) * 100}% text`;
          defects.push(...(await audit(page, at)));
          const { folded, room } = await shape(page);
          // Widening the window can only unfold the bar (MtgEngine#536: it folded again from
          // 1200 to 1280 px at 150% text).
          if (!folded) unfoldedAt ??= width;
          else if (unfoldedAt !== null)
            defects.push(`${at}: folds again after unfolding at ${unfoldedAt} px`);
          // Larger text grows the bar with its controls, so none ends up closer to the bar's
          // edge than in the same shape at 100%.
          const least = roomAt100.get(folded) ?? Infinity;
          if (scale === '1') roomAt100.set(folded, Math.min(room, least));
          else if (room < least - 0.5) {
            defects.push(
              `${at}: a control is ${room.toFixed(1)} px from the bar's edge, ${least.toFixed(1)} px at 100%`,
            );
          }
        }
      }
      expect(defects).toEqual([]);
    });
  }
}

test('navbar: folded at 1280 px by 200% text, the menu button opens every destination', async ({
  page,
  context,
}) => {
  await openRoute(page, context, {
    id: 'tools',
    path: '/tools',
    ready: '.tool-card',
    signedIn: true,
  });
  await resize(page, { width: 1280, height: 800 });
  await setType(page, DEJAVU, '2');
  const toggle = page.getByRole('button', { name: 'Menu', exact: true });
  await expect(toggle).toBeVisible();
  await expect(page.locator('.top-bar .nav-links')).toBeHidden();
  await toggle.click();
  const drawer = page.getByRole('navigation', { name: 'Menu' });
  for (const label of ['Home', 'Collection', 'Decks', 'Community', 'Tools', 'Rules', 'Settings']) {
    await expect(drawer.getByRole('link', { name: label, exact: true })).toBeInViewport();
  }
  await expect(drawer.getByText('Fixture Planeswalker', { exact: true })).toBeVisible();
});
