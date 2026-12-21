import type { Page } from '@playwright/test';
import {
  capture,
  expect,
  fonts,
  LIFE_TABLE,
  openRoute,
  seedTable,
  test,
  textScale,
} from './support/kit';

// MtgEngine#683. The − and + on a player panel are the only thing on screen that says which half
// takes life and which gives it. They drew in `--text-dim` at `opacity: 0.5`: 2.36:1 against the
// panel, under the floor.
//
// Which floor? WCAG 1.4.11 (3:1), not 1.4.3 (4.5:1). The glyphs are `aria-hidden` and carry no
// words: each stands for an operation, the way an icon does, and the two tap halves hold the real
// names ("Lose 1 life", "Gain 1 life"). That is a graphical object needed to understand the
// control. They are drawn as font characters, so the ratio is measured the way text is: the
// colour the browser computes, through every opacity above it, over the pixels behind it.
const UI_CUE_MIN = 3;

/** The two panels' hints, at the seat hues of `life-counter.service.ts` (SEAT_HUES), four to a table. */
const HUES = [
  [42, 205, 145, 0],
  [275, 25, 320, 180],
];

const panel = (n: number) => `app-player-panel:nth-of-type(${n})`;

interface Seen {
  where: string;
  ratio: number;
}

/** WCAG relative luminance and contrast ratio of two opaque sRGB colours. */
function ratio(a: number[], b: number[]): number {
  const lum = (c: number[]) => {
    const [r, g, bl] = c.map((v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Every hint on screen: its box, its computed colour, and every opacity above it multiplied. */
const hintsOnScreen = (page: Page) =>
  page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>('app-player-panel .tap-hint'))
      .filter((el) => getComputedStyle(el).display !== 'none')
      .map((el) => {
        const r = el.getBoundingClientRect();
        let opacity = 1;
        for (let n: Element | null = el; n; n = n.parentElement)
          opacity *= parseFloat(getComputedStyle(n).opacity);
        const [cr, cg, cb] = getComputedStyle(el)
          .color.match(/[\d.]+/g)!
          .map(Number);
        return {
          seat: Array.from(document.querySelectorAll('app-player-panel')).indexOf(
            el.closest('app-player-panel')!,
          ),
          which: el.classList.contains('hint-down') ? '−' : '+',
          out: !!el.closest('.is-out'),
          art: !!el.closest('.panel')!.querySelector('.panel-art'),
          rect: { x: r.x, y: r.y, w: r.width, h: r.height },
          color: [cr, cg, cb],
          opacity,
        };
      }),
  );

type Hint = Awaited<ReturnType<typeof hintsOnScreen>>[number];

/**
 * The per-channel median of the pixels in each box, from a screenshot with every hint hidden:
 * what is really behind the glyph, wash, backdrop art, border and all.
 */
async function behind(page: Page, hints: Hint[]): Promise<number[][]> {
  const style = await page.addStyleTag({ content: '.tap-hint { visibility: hidden !important; }' });
  const shot = (await page.screenshot()).toString('base64');
  await style.evaluate((el) => (el as Element).remove());
  return page.evaluate(
    async ({ shot, boxes }) => {
      const bytes = Uint8Array.from(atob(shot), (c) => c.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(bitmap, 0, 0);
      // The screenshot is in device pixels; the boxes are in CSS pixels.
      const k = bitmap.width / window.innerWidth;
      return boxes.map((b) => {
        const x = Math.floor(b.x * k);
        const y = Math.floor(b.y * k);
        const w = Math.max(1, Math.floor(b.w * k));
        const h = Math.max(1, Math.floor(b.h * k));
        const { data } = ctx.getImageData(x, y, w, h);
        return [0, 1, 2].map((ch) => {
          const v: number[] = [];
          for (let i = ch; i < data.length; i += 4) v.push(data[i]);
          return v.sort((p, q) => p - q)[Math.floor(v.length / 2)];
        });
      });
    },
    { shot, boxes: hints.map((h) => h.rect) },
  );
}

/** The ink's colour: the computed colour laid over the background at the opacity left above it. */
const ink = (h: Hint, bg: number[]) =>
  h.color.map((c, i) => c * h.opacity + bg[i] * (1 - h.opacity));

/** Contrast of every shown hint against what is behind it, named by where it is. */
async function measure(page: Page, where: string): Promise<Seen[]> {
  const hints = await hintsOnScreen(page);
  const backs = await behind(page, hints);
  return hints.map((h, i) => ({
    where:
      `${where}: seat ${h.seat + 1} ${h.which}` +
      `${h.out ? ' (out)' : ''}${h.art ? ' (art)' : ''}`,
    ratio: ratio(ink(h, backs[i]), backs[i]),
  }));
}

/**
 * How much of its box a hint inks: the pixels at least half way from the background to its ink.
 * The hints are drawn in one colour at full opacity while they are photographed, so only the
 * glyph's shape and size count. A threshold relative to each state's own ink is not enough:
 * the rasteriser's gamma and contrast tuning anti-aliases a bright glyph wider than a dim one,
 * and on master's colour-only pressed state the + inked 58 px against 46 px at rest.
 */
async function inkArea(page: Page, h: Hint, bg: number[]): Promise<number> {
  const pin = await page.addStyleTag({
    content: '.tap-hint { color: rgb(255 255 255) !important; opacity: 1 !important; }',
  });
  // Forced colours repaint the pinned colour too, so the ink is read back, not assumed.
  const pinned = (await hintsOnScreen(page)).find((x) => x.seat === h.seat && x.which === h.which)!;
  const fg = ink(pinned, bg);
  const reach = fg.reduce((sum, c, i) => sum + Math.abs(c - bg[i]), 0);
  const shot = (
    await page.screenshot({
      clip: { x: h.rect.x - 4, y: h.rect.y - 4, width: h.rect.w + 8, height: h.rect.h + 8 },
    })
  ).toString('base64');
  await pin.evaluate((el) => (el as Element).remove());
  return page.evaluate(
    async ({ shot, bg, reach }) => {
      const bytes = Uint8Array.from(atob(shot), (c) => c.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(bitmap, 0, 0);
      const { data } = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
      let n = 0;
      for (let i = 0; i < data.length; i += 4) {
        const away =
          Math.abs(data[i] - bg[0]) + Math.abs(data[i + 1] - bg[1]) + Math.abs(data[i + 2] - bg[2]);
        if (away >= reach / 2) n++;
      }
      return n;
    },
    { shot, bg, reach },
  );
}

for (const [i, hues] of HUES.entries()) {
  for (const rich of [true, false]) {
    test(`the − and + hints keep ${UI_CUE_MIN}:1 on every seat colour, ${rich ? 'rich' : 'lean'} table, hues ${hues.join('/')}, with backdrop art on seats 2 and 4, at 100% and 200% text`, async ({
      page,
      context,
    }, info) => {
      test.skip(
        !['se-375', 'desktop-1280', 'forced-colors'].includes(info.project.name),
        'the 375 floor, 1280 and forced colours',
      );
      test.setTimeout(120_000);
      await seedTable(context, 4, rich, { hues, art: [2, 4] });
      await openRoute(page, context, LIFE_TABLE);
      await fonts(page, 'dejavu');
      await expect(page.locator('app-player-panel')).toHaveCount(4);
      await expect(page.locator('app-player-panel .panel-art')).toHaveCount(2);

      const failures: string[] = [];
      const check = async (where: string, expectShown: boolean) => {
        const seen = await measure(page, where);
        if (expectShown) expect(seen, `hints shown ${where}`).toHaveLength(8);
        for (const s of seen)
          if (s.ratio < UI_CUE_MIN) failures.push(`${s.where} draws at ${s.ratio.toFixed(2)}:1`);
      };

      await check('100% text', true);
      await capture(page, `life-counter-hints-${rich ? 'rich' : 'lean'}-${i}-x1`);
      // The issue measured 2.41:1 at 200% text as well; a hint left out there is not measured.
      await textScale(page, 2);
      await check('200% text', false);
      await capture(page, `life-counter-hints-${rich ? 'rich' : 'lean'}-${i}-x2`);
      await textScale(page, 1);

      // The high-contrast preference restates the text tokens; the hints must follow them.
      await page.evaluate(() => document.documentElement.classList.add('high-contrast'));
      await check('high contrast', true);
      expect(failures.join('\n')).toBe('');
    });
  }
}

// The hint under a held finger is the one thing that says "this half is counting". It was
// told apart from the resting hint by colour and opacity alone, and a colour that forced colours
// flattens (both are CanvasText there) is no cue. The pressed hint also has to draw more ink.
for (const which of ['down', 'up'] as const) {
  test(`the ${which === 'down' ? '−' : '+'} hint under a held press draws bolder than at rest, not only in another colour`, async ({
    page,
    context,
  }, info) => {
    test.skip(
      !['se-375', 'desktop-1280', 'forced-colors'].includes(info.project.name),
      'the 375 floor, 1280 and forced colours',
    );
    await seedTable(context, 2, false);
    await openRoute(page, context, LIFE_TABLE);
    await fonts(page, 'dejavu');
    const hintsAt = async () => {
      const all = await hintsOnScreen(page);
      const h = all.find((x) => x.seat === 0 && x.which === (which === 'down' ? '−' : '+'));
      expect(h, 'the hint is shown on seat 1').toBeDefined();
      return { h: h!, bg: (await behind(page, [h!]))[0] };
    };

    // How far the hint reaches under the seat menu (area, px²): a pressed + must not reach further.
    const underMenu = () =>
      page.evaluate((root) => {
        const plus = document.querySelector(`${root} .hint-up`);
        const menu = document.querySelector(`${root} .seat-menu`);
        if (!plus || !menu) return 0;
        const a = plus.getBoundingClientRect();
        const b = menu.getBoundingClientRect();
        const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        return w > 0 && h > 0 ? w * h : 0;
      }, panel(1));
    const rest = await hintsAt();
    const overlapAtRest = await underMenu();
    const resting = await inkArea(page, rest.h, rest.bg);
    expect(resting, 'the resting hint draws something').toBeGreaterThan(0);

    const box = rest.h.rect;
    await page.mouse.move(box.x + box.w / 2, box.y + box.h / 2);
    await page.mouse.down();
    try {
      const zone = page.locator(`${panel(1)} .tap-${which}`);
      expect(await zone.evaluate((el) => el.matches(':active')), 'the press reached the half').toBe(
        true,
      );
      const held = await hintsAt();
      const pressed = await inkArea(page, held.h, held.bg);
      await capture(page, `life-counter-hint-pressed-${which}`);
      expect(
        pressed,
        `pressed ink ${pressed} px against resting ${resting} px: a change of colour alone is no cue`,
      ).toBeGreaterThanOrEqual(resting * 1.1);
      expect(
        await underMenu(),
        'a pressed hint reaches no further under the seat menu',
      ).toBeLessThanOrEqual(overlapAtRest);
      const ratioHeld = ratio(ink(held.h, held.bg), held.bg);
      expect(ratioHeld, 'the pressed hint keeps the floor').toBeGreaterThanOrEqual(UI_CUE_MIN);
    } finally {
      await page.mouse.up();
    }
  });
}
