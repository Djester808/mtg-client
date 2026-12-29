import { expect, test, type Page } from '@playwright/test';
import { textScale } from './support/kit';
import { FORUM_POST, forumPost } from './support/forum-post';
import { ctlHeight } from './support/look';
import { noUnansweredApi, openRoute } from './support/open-route';
import { settle } from './support/settle';
import { resize } from './support/sweep';

// The shared confirm dialog's buttons are controls like any other (MtgEngine#541): `--ctl-h`
// tall, 44 px on touch or at phone width and 36 px with a mouse. They were a fixed 44 px, so
// a mouse saw taller buttons here than on every other control. Touch is read from the
// project's `hasTouch`, never from its name. The component is shared, so each caller is
// opened and measured: Delete collection, Delete post and Delete comment.

const json = (body: string) => ({ contentType: 'application/json', body });
type Context = Parameters<typeof openRoute>[1];

/** The control height at the project's own pointer and width. */
function wantHeight(info: {
  project: { use: { hasTouch?: boolean; viewport?: { width: number } | null } };
}) {
  const { hasTouch, viewport } = info.project.use;
  return ctlHeight(hasTouch, viewport?.width ?? 1280);
}

async function expectActionHeights(page: Page, want: number) {
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toBeVisible();
  await settle(page);
  const heights = await dialog
    .locator('.confirm-cancel, .confirm-ok')
    .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height));
  // Cancel and the confirm button, both, and the same.
  expect(heights).toEqual([want, want]);
}

async function openPost(page: Page, context: Context, post: string) {
  await page.route(`**/api/forum/${FORUM_POST}*`, (r) => r.fulfill(json(post)));
  await page.route('**/api/preferences', (r) => r.fulfill(json('{}')));
  return openRoute(page, context, {
    id: 'forum-post',
    path: `/forum/${FORUM_POST}`,
    ready: '.copy-deck-btn',
    signedIn: true,
  });
}

test('Delete collection: the dialog buttons are control height', async ({
  page,
  context,
}, info) => {
  await openRoute(page, context, {
    id: 'collection-list',
    path: '/collection',
    ready: '[aria-label^="Options for "]',
    signedIn: true,
  });
  await page.locator('[aria-label^="Options for "]').first().click();
  await page.getByRole('menuitem', { name: /Delete/ }).click();
  await expectActionHeights(page, wantHeight(info));
});

test('Delete post: the dialog buttons are control height', async ({ page, context }, info) => {
  const api = await openPost(page, context, forumPost('fixture-planeswalker'));
  await page.getByRole('button', { name: /More actions for your deck/ }).click();
  await page.getByRole('menuitem', { name: 'Delete post' }).click();
  await expectActionHeights(page, wantHeight(info));
  noUnansweredApi(api);
});

test('Delete comment: the dialog buttons are control height', async ({ page, context }, info) => {
  const post = JSON.parse(forumPost('stax-enjoyer')) as { comments: unknown[] };
  post.comments = [
    {
      id: 'c0000000-0000-4000-8000-000000000001',
      authorUsername: 'fixture-planeswalker',
      content: 'Rule of law is the best card in the list.',
      createdAt: '2026-06-12T19:00:00Z',
      updatedAt: '2026-06-12T19:00:00Z',
    },
  ];
  await openPost(page, context, JSON.stringify(post));
  await page
    .locator('.comment-actions')
    .getByRole('button', { name: 'Delete', exact: true })
    .click();
  await expectActionHeights(page, wantHeight(info));
});

// MtgEngine#544: at 200% text in DejaVu Sans (CI's face, about 18% wider than Segoe UI) the
// two buttons shrank side by side and a two-word label broke one word per line ("Delete /
// post"). The row now wraps when they do not fit, and each button then fills its own line. The
// labels swapped in are the longest the app asks with: the others are the dialog's own.
const LABELS = ['Delete', 'Delete location', 'Remove commander'];
const SWEEP = [320, 375, 1280];

test('Confirm buttons keep each label on one line at 200% text in DejaVu Sans', async ({
  page,
  context,
}, info) => {
  await openPost(page, context, forumPost('fixture-planeswalker'));
  await page.evaluate(() => {
    document.documentElement.style.setProperty('--font-body', '"DejaVu Sans", sans-serif');
  });
  await textScale(page, 2);
  await page.getByRole('button', { name: /More actions for your deck/ }).click();
  await page.getByRole('menuitem', { name: 'Delete post' }).click();
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toBeVisible();
  const widths = info.project.name === 'se-375' ? SWEEP : [page.viewportSize()!.width];

  for (const width of widths) {
    await resize(page, { width, height: page.viewportSize()!.height });
    for (const label of LABELS) {
      await dialog.locator('.confirm-ok').evaluate((el, text) => (el.textContent = text), label);
      await settle(page);
      const m = await dialog.evaluate((root) => {
        const lines = (el: Element) => {
          const range = document.createRange();
          range.selectNodeContents(el);
          return new Set(Array.from(range.getClientRects()).map((r) => Math.round(r.top))).size;
        };
        const box = (el: Element) => el.getBoundingClientRect();
        const cancel = root.querySelector('.confirm-cancel')!;
        const ok = root.querySelector('.confirm-ok')!;
        const row = box(root.querySelector('.confirm-actions')!);
        const modal = box(root);
        // The button's width with its label on one line: the text, both paddings, both borders.
        const natural = (el: Element) => {
          const s = getComputedStyle(el);
          const ctx = document.createElement('canvas').getContext('2d')!;
          ctx.font = `${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
          const chrome = ['paddingLeft', 'paddingRight', 'borderLeftWidth', 'borderRightWidth']
            .map((k) => parseFloat(s[k as 'paddingLeft']))
            .reduce((a, b) => a + b, 0);
          return ctx.measureText(el.textContent!.trim()).width + chrome;
        };
        return {
          fits: natural(cancel) <= row.width && natural(ok) <= row.width,
          cancelLines: lines(cancel),
          okLines: lines(ok),
          sideBySide: Math.abs(box(cancel).top - box(ok).top) < 1,
          cancelWidth: box(cancel).width,
          okWidth: box(ok).width,
          rowWidth: row.width,
          inside: [cancel, ok].every(
            (el) => box(el).left >= modal.left && box(el).right <= modal.right,
          ),
        };
      });
      const at = `${label} at ${width}`;
      // A label that fits the dialog on one line is drawn on one line. One wider than the
      // screen has to wrap, at its space and no further.
      const most = m.fits ? 1 : 2;
      expect(m.cancelLines, `Cancel lines, ${at}`).toBe(1);
      expect(m.okLines, `confirm lines, ${at}`).toBeLessThanOrEqual(most);
      expect(m.inside, `buttons inside the dialog, ${at}`).toBe(true);
      if (!m.sideBySide) {
        // Stacked: each button fills the row's whole width.
        expect(m.cancelWidth, `stacked Cancel fills the row, ${at}`).toBeCloseTo(m.rowWidth, 0);
        expect(m.okWidth, `stacked confirm fills the row, ${at}`).toBeCloseTo(m.rowWidth, 0);
      }
    }
  }
});

// MtgEngine#1084: the accent button wrapped "Save & Continue" against its own edges, because
// only the red buttons had room above and below a wrapped label.
test('every label keeps clear of its button edges at 320x568 and 200% text', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'se-375', 'it sizes the window itself');
  await openPost(page, context, forumPost('fixture-planeswalker'));
  await page.evaluate(() => {
    document.documentElement.style.setProperty('--font-body', '"DejaVu Sans", sans-serif');
  });
  await resize(page, { width: 320, height: 568 });
  await textScale(page, 2);
  await page.getByRole('button', { name: /More actions for your deck/ }).click();
  await page.getByRole('menuitem', { name: 'Delete post' }).click();
  const ok = page.getByRole('alertdialog').locator('.confirm-ok');
  // Each label the app asks with, on the button its tone draws.
  const red = ['Delete', 'Delete location', 'Delete deck', 'Delete post', 'Delete comment'];
  const counted = ['Remove commander', 'Remove column', 'Remove 3 copies of 1 card', 'Block'];
  const accent = ['Save & Continue', 'Reset & Group', 'Reset', 'Sort', 'Move', 'Merge'];
  for (const label of [...red, ...counted, ...accent]) {
    const m = await ok.evaluate(
      (el, [text, primary]) => {
        el.textContent = text as string;
        el.classList.toggle('is-primary', primary as boolean);
        const range = document.createRange();
        range.selectNodeContents(el);
        const lines = Array.from(range.getClientRects());
        const box = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        return {
          padding: [style.paddingTop, style.paddingBottom],
          above: Math.min(...lines.map((r) => r.top)) - box.top,
          below: box.bottom - Math.max(...lines.map((r) => r.bottom)),
        };
      },
      [label, accent.includes(label)] as const,
    );
    expect(m.padding, `${label}: padding`).toEqual(['4px', '4px']);
    // The letters' own box stands 2 px proud of its line at this size, so half the padding
    // is left; with none, the words run onto the edge.
    expect(Math.min(m.above, m.below), `${label}: room to the edges`).toBeGreaterThanOrEqual(1.5);
  }
});
