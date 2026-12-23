import type { Locator, Page } from '@playwright/test';
import { DECK, openUnsavedDialog, type LayoutDialog } from './support/deck-layout-dialogs';
import {
  capture,
  expect,
  fonts,
  noClippedControls,
  noCutText,
  noHorizontalScroll,
  openRoute,
  routeFixtures,
  settle,
  sweep,
  test,
} from './support/kit';

// The deck page's Reset Layout? and Unsaved Layout alertdialogs wear the shared dialog
// (MtgEngine#719). They drew their own panel and buttons: 30.7 px tall (a control is 44 px on
// touch or at phone width and 36 px with a mouse), labels at 10 px (the floor is 12 px, and it
// scales with the reader's text size), a 12 px panel, and literal colours. Every claim is read
// in the page, in the face CI draws, at the four sizes the app is judged at, at 100 % and 200 %
// text. The `forced-colors` project reads the same dialogs under the system palette.

/** What a control is tall: 44 px on touch or below $bp-phone (640 px), 36 px with a mouse. */
const CONTROL_H = (touch: boolean, width: number) => (touch || width < 640 ? 44 : 36);
const FONT_FLOOR = 12;
const DIALOGS: LayoutDialog[] = ['Reset Layout?', 'Unsaved Layout'];
const SIZES = [
  { width: 320, height: 568 },
  { width: 375, height: 667 },
  { width: 667, height: 375 },
  { width: 1280, height: 800 },
];
const PROJECTS = ['se-375', 'phone-landscape', 'desktop-1280', 'forced-colors'];

test.beforeEach(async ({ page }, info) => {
  test.skip(
    !PROJECTS.includes(info.project.name),
    'the sweep visits every width itself; a touch phone, a held phone, a mouse and forced colours',
  );
  await fonts(page, 'dejavu');
  await routeFixtures(page);
});

async function open(page: Page, context: Parameters<typeof openRoute>[1], which: LayoutDialog) {
  await openRoute(page, context, { id: 'deck', path: DECK, ready: '.tool-btn', signedIn: true });
  return openUnsavedDialog(page, which);
}

/** Every action button of the dialog, with the size and the lines it draws. */
function actions(dialog: Locator) {
  return dialog.getByRole('button').evaluateAll((buttons) =>
    buttons.map((b) => {
      const range = document.createRange();
      range.selectNodeContents(b);
      const lines = new Set(Array.from(range.getClientRects()).map((r) => Math.round(r.top)));
      const box = b.getBoundingClientRect();
      const s = getComputedStyle(b);
      // The label on one line, with the button's padding and border, against the row it sits in.
      const ctx = document.createElement('canvas').getContext('2d')!;
      ctx.font = `${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
      const chrome = ['paddingLeft', 'paddingRight', 'borderLeftWidth', 'borderRightWidth']
        .map((k) => parseFloat(s[k as 'paddingLeft']))
        .reduce((a, c) => a + c, 0);
      const natural = ctx.measureText((b.textContent ?? '').trim()).width + chrome;
      return {
        name: (b.textContent ?? '').replace(/\s+/g, ' ').trim(),
        height: box.height,
        // One edge for every answer: Discard drew the browser's 2 px outset bevel.
        edge: `${s.borderTopWidth} ${s.borderTopStyle}`,
        font: parseFloat(s.fontSize),
        lines: lines.size,
        // A label that fits the row is drawn on one line; a wider one wraps at its spaces.
        fits: natural <= b.parentElement!.getBoundingClientRect().width,
      };
    }),
  );
}

/** The size of every piece of text the dialog draws. */
function textSizes(dialog: Locator) {
  return dialog.evaluate((root) =>
    [root, ...Array.from(root.querySelectorAll('*'))]
      .filter((el) =>
        Array.from(el.childNodes).some(
          (n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim(),
        ),
      )
      .map((el) => ({
        text: Array.from(el.childNodes)
          .filter((n) => n.nodeType === Node.TEXT_NODE)
          .map((n) => n.textContent!.trim())
          .join(' ')
          .trim(),
        px: parseFloat(getComputedStyle(el).fontSize),
      })),
  );
}

for (const which of DIALOGS) {
  test(`"${which}": control-height buttons, 12 px labels, nothing cut, at every size and text size`, async ({
    page,
    context,
  }, info) => {
    const touch = info.project.use.hasTouch === true;
    const dialog = await open(page, context, which);
    const expected = which === 'Reset Layout?' ? 2 : 3;
    await sweep(page, {
      widths: SIZES,
      scales: [1, 2],
      each: async ({ width, height, scale, where }) => {
        await settle(page);
        await capture(
          page,
          `deck-layout-${which === 'Reset Layout?' ? 'reset' : 'unsaved'}-${width}x${height}-${scale}`,
        );
        const buttons = await actions(dialog);
        expect(buttons, `buttons ${where}`).toHaveLength(expected);
        for (const b of buttons) {
          expect(b.edge, `"${b.name}" edge ${where}`).toBe('1px solid');
          expect(b.height, `"${b.name}" tall ${where}`).toBeGreaterThanOrEqual(
            CONTROL_H(touch, width),
          );
          expect(b.font, `"${b.name}" label ${where}`).toBeGreaterThanOrEqual(
            FONT_FLOOR * (scale ?? 1),
          );
          expect(b.lines, `"${b.name}" lines ${where}`).toBeLessThanOrEqual(b.fits ? 1 : 2);
        }
        for (const t of await textSizes(dialog)) {
          expect(t.px, `"${t.text}" ${where}`).toBeGreaterThanOrEqual(FONT_FLOOR * (scale ?? 1));
        }
        await noCutText(page, '[role="alertdialog"]', { where });
        await noClippedControls(page, '[role="alertdialog"]', { where });
        await noHorizontalScroll(page, where);
      },
    });
  });

  test(`"${which}" is the shared dialog panel: its corners and its h2 heading`, async ({
    page,
    context,
  }) => {
    const dialog = await open(page, context, which);
    // The shared panel: 14 px corners, a header row holding an h2.
    expect(await dialog.evaluate((n) => getComputedStyle(n).borderTopLeftRadius)).toBe('14px');
    await expect(dialog.getByRole('heading', { level: 2, name: which })).toBeVisible();
  });

  test(`"${which}" keeps focus inside, closes on Escape and gives focus back`, async ({
    page,
    context,
  }) => {
    const dialog = await open(page, context, which);
    // Focus is inside on arrival, and Tab walks the buttons and wraps instead of leaving.
    const inside = () => dialog.evaluate((n) => n.contains(document.activeElement));
    expect(await inside(), 'focus on arrival').toBe(true);
    const count = await dialog.getByRole('button').count();
    for (let i = 0; i < count + 1; i++) {
      await page.keyboard.press('Tab');
      expect(await inside(), `after Tab ${i + 1}`).toBe(true);
    }
    await page.keyboard.press('Shift+Tab');
    expect(await inside(), 'after Shift+Tab').toBe(true);

    // Escape cancels: nothing is reset, the dialog is gone and focus left the page behind it.
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await settle(page);
    const where = await page.evaluate(
      () => document.activeElement?.closest('[role="alertdialog"]') === null,
    );
    expect(where, 'focus left the dialog').toBe(true);
    // Back on the control that opened it. Below the toolbar's breakpoint that control sits in
    // the bar's folded menu, which has closed, so the menu button takes focus instead of the
    // page body (MtgEngine#734).
    const opener =
      which === 'Reset Layout?'
        ? page.locator('app-select-menu.sort-select-menu button').first()
        : page.getByTitle('List view');
    const menu = page.locator('.cgf-menu-btn');
    await expect((await opener.isVisible()) ? opener : menu).toBeFocused();
    expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe('BODY');
  });
}

test('forced colours: each action keeps its edge and a focus ring', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'forced-colors', 'the forced-colors project');
  for (const which of DIALOGS) {
    const dialog = await open(page, context, which);
    expect(await page.evaluate(() => matchMedia('(forced-colors: active)').matches)).toBe(true);
    await page.keyboard.press('Tab');
    for (const button of await dialog.getByRole('button').all()) {
      await button.focus();
      const s = await button.evaluate((n) => {
        const c = getComputedStyle(n);
        return { border: parseFloat(c.borderTopWidth), outline: c.outlineStyle };
      });
      expect(s.border, `"${await button.innerText()}" edge`).toBeGreaterThan(0);
      expect(s.outline, `"${await button.innerText()}" focus ring`).not.toBe('none');
    }
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await page.reload();
  }
});
