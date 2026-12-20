import { expect, test, type Locator, type Page } from '@playwright/test';
import { DEJAVU_200, setLook, type Look } from './support/look';
import { openRoute } from './support/open-route';
import { settle } from './support/settle';
import { resize } from './support/sweep';

// The deck list's New Deck and Import Deck dialogs (MtgEngine#554). Their Cancel and Create
// buttons drew an 11 px uppercase display-face label on hard-coded purples, 37 px tall, in a
// dialog whose Format and Import tabs were already on the control vocabulary. They are
// `ctl-button`s now, in the Cancel / confirm pair every small dialog uses (`dialog-actions-pair`,
// MtgEngine#544): the controls' label, `--ctl-h` tall (36 px with a mouse, 44 px on touch or at
// phone width), and at 200% text in a wide face, on lines of their own rather than a label on two.
// Touch is read from the project's `hasTouch`, never from its name. Every project runs it.

const route = { id: 'deck', path: '/deck', ready: '.deck-card', signedIn: true };
const LOOKS: Look[] = [{ font: '', scale: 1 }, { font: DEJAVU_200.font, scale: 1 }, DEJAVU_200];

/** `--ctl-h`: 44 px on touch or below $bp-phone (640 px), 36 px with a mouse. */
function wantHeight(info: {
  project: { use: { hasTouch?: boolean; viewport?: { width: number } | null } };
}) {
  const { hasTouch, viewport } = info.project.use;
  return hasTouch || (viewport?.width ?? 1280) < 640 ? 44 : 36;
}

/**
 * The control vocabulary, read from the controls the same dialog already wore: its Format
 * options (`dialog-action-btn`, the controls' label) and the root's `--ctl-radius`. The two
 * action buttons must draw the same label and the same corner.
 */
async function controlLabel(dialog: Locator) {
  return dialog
    .locator('.format-opt')
    .first()
    .evaluate((n) => {
      const s = getComputedStyle(n);
      const probe = document.createElement('span');
      probe.style.borderRadius = 'var(--ctl-radius)';
      document.body.append(probe);
      const radius = getComputedStyle(probe).borderRadius;
      probe.remove();
      return {
        family: s.fontFamily,
        weight: s.fontWeight,
        spacing: s.letterSpacing,
        radius,
        fontSize: parseFloat(s.fontSize),
      };
    });
}

async function expectPair(dialog: Locator, names: [string, string], want: number, at: string) {
  const [cancel, confirm] = names.map((name) => dialog.getByRole('button', { name, exact: true }));
  const label = await controlLabel(dialog);
  const box = await dialog.evaluate((n) => n.getBoundingClientRect().toJSON());
  for (const [button, kind] of [
    [cancel, 'secondary'],
    [confirm, 'primary'],
  ] as const) {
    const where = `${at}, ${kind}`;
    const read = await button.evaluate((n) => {
      const s = getComputedStyle(n);
      const r = n.getBoundingClientRect();
      return {
        height: r.height,
        left: r.left,
        right: r.right,
        family: s.fontFamily,
        weight: s.fontWeight,
        transform: s.textTransform,
        spacing: s.letterSpacing,
        radius: s.borderRadius,
        fontSize: parseFloat(s.fontSize),
        clipped: n.scrollWidth > n.clientWidth + 1,
      };
    });
    expect(read.height, `${where}: height`).toBeCloseTo(want, 0);
    expect(read.transform, `${where}: sentence case`).toBe('none');
    expect(read.spacing, `${where}: letter spacing`).toBe(label.spacing);
    expect(read.family, `${where}: face`).toBe(label.family);
    expect(read.weight, `${where}: weight`).toBe(label.weight);
    expect(read.radius, `${where}: radius`).toBe(label.radius);
    expect(read.fontSize, `${where}: size`).toBeCloseTo(label.fontSize, 1);
    expect(read.clipped, `${where}: label fits`).toBe(false);
    expect(read.left, `${where}: inside the dialog`).toBeGreaterThanOrEqual(box.left - 0.5);
    expect(read.right, `${where}: inside the dialog`).toBeLessThanOrEqual(box.right + 0.5);
  }
  // The primary is the accent's fill, the secondary is not: two buttons, two roles.
  const fills = await Promise.all(
    [cancel, confirm].map((b) => b.evaluate((n) => getComputedStyle(n).backgroundColor)),
  );
  // Forced colours repaint every fill in the one system colour, so there is nothing to tell apart.
  const forced = await dialog.evaluate(() => matchMedia('(forced-colors: active)').matches);
  if (!forced) expect(fills[0], `${at}: Cancel is not the accent`).not.toBe(fills[1]);
  // The row's last button is the primary, as in every other dialog.
  const [a, b] = await Promise.all([cancel.boundingBox(), confirm.boundingBox()]);
  expect(a!.y < b!.y || a!.x < b!.x, `${at}: Cancel first, the primary last`).toBe(true);
}

/**
 * The title bar's Close (MtgEngine#466): a square control, `--ctl-h` on each side (it was
 * 28x26), inside the dialog, and still the only way out the dialog names.
 */
async function expectClose(dialog: Locator, want: number, at: string) {
  const close = dialog.getByRole('button', { name: 'Close', exact: true }).first();
  const box = await close.boundingBox();
  const frame = await dialog.boundingBox();
  expect(box!.width, `${at}: close width`).toBeCloseTo(want, 0);
  expect(box!.height, `${at}: close height`).toBeCloseTo(want, 0);
  expect(box!.x, `${at}: close inside the dialog`).toBeGreaterThanOrEqual(frame!.x - 0.5);
  expect(box!.x + box!.width, `${at}: close inside the dialog`).toBeLessThanOrEqual(
    frame!.x + frame!.width + 0.5,
  );
}

test('New Deck: Cancel and Create are control buttons in the dialog pair', async ({
  page,
  context,
}, info) => {
  await openRoute(page, context, route);
  await page.locator('.create-btn').first().click();
  const dialog = page.getByRole('dialog', { name: 'New Deck' });
  await expect(dialog).toBeVisible();
  await settle(page);
  // Create needs a name; the button is still a button while disabled.
  for (const look of LOOKS) {
    await setLook(page, look);
    const at = `${look.scale * 100}% ${look.font ? 'dejavu' : 'system'}`;
    await expectPair(dialog, ['Cancel', 'Create'], wantHeight(info), at);
    await expectClose(dialog, wantHeight(info), at);
  }
  await capture(page, dialog, info.project.name, 'new');
});

/** CAPTURE_DIR, when set, saves the dialog at 320, 375 and 1280 px, 100% and 200% text, in DejaVu. */
async function capture(page: Page, dialog: Locator, project: string, what: string) {
  const dir = process.env['CAPTURE_DIR'];
  if (!dir) return;
  for (const width of [320, 375, 1280])
    for (const scale of [1, 2]) {
      await resize(page, { width, height: 800 });
      await setLook(page, { font: DEJAVU_200.font, scale });
      await settle(page);
      await dialog.screenshot({ path: `${dir}/${project}-${what}-${width}-${scale * 100}pct.png` });
      // A dialog taller than the screen scrolls inside its overlay: also the screen with the
      // dialog scrolled to its foot, which is where the buttons are.
      await dialog.evaluate((n) => n.scrollTo(0, n.scrollHeight));
      await page.screenshot({
        path: `${dir}/${project}-${what}-${width}-${scale * 100}pct-foot.png`,
      });
      await dialog.evaluate((n) => n.scrollTo(0, 0));
    }
}

test('Import Deck: Cancel and Import are control buttons in the dialog pair', async ({
  page,
  context,
}, info) => {
  await openRoute(page, context, route);
  await page.locator('button.import-btn').click();
  const dialog = page.getByRole('dialog', { name: 'Import Deck' });
  await expect(dialog).toBeVisible();
  await settle(page);
  for (const look of LOOKS) {
    await setLook(page, look);
    const at = `${look.scale * 100}% ${look.font ? 'dejavu' : 'system'}`;
    await expectPair(dialog, ['Cancel', 'Import'], wantHeight(info), at);
    await expectClose(dialog, wantHeight(info), at);
  }
  await capture(page, dialog, info.project.name, 'import');
});

test('Set Format: Cancel and Save are control buttons in the dialog pair', async ({
  page,
  context,
}, info) => {
  await openRoute(page, context, route);
  await page.locator('.menu-btn').first().click();
  await page.getByRole('menuitem', { name: 'Set Format' }).click();
  const dialog = page.getByRole('dialog', { name: 'Set Format' });
  await expect(dialog).toBeVisible();
  await settle(page);
  for (const look of LOOKS) {
    await setLook(page, look);
    const at = `${look.scale * 100}% ${look.font ? 'dejavu' : 'system'}`;
    await expectPair(dialog, ['Cancel', 'Save'], wantHeight(info), at);
    await expectClose(dialog, wantHeight(info), at);
  }
  await capture(page, dialog, info.project.name, 'format');
});

// At 375 px and 200% text the Import dialog is taller than the screen. It scrolls inside its
// overlay, so Cancel and Import must be reachable: scrolled to, they sit inside the viewport.
test('Import Deck: Cancel and Import can be scrolled into view at 375 px, 200% text', async ({
  page,
  context,
}) => {
  await openRoute(page, context, route);
  await page.locator('button.import-btn').click();
  const dialog = page.getByRole('dialog', { name: 'Import Deck' });
  await expect(dialog).toBeVisible();
  await resize(page, { width: 375, height: 667 });
  await setLook(page, DEJAVU_200);
  await settle(page);
  const import_ = dialog.getByRole('button', { name: 'Import', exact: true });
  await import_.scrollIntoViewIfNeeded();
  const box = await import_.boundingBox();
  const view = page.viewportSize()!;
  expect(box!.y, 'Import starts on screen').toBeGreaterThanOrEqual(0);
  expect(box!.y + box!.height, 'Import ends on screen').toBeLessThanOrEqual(view.height);
  expect(box!.x + box!.width, 'Import is not past the right edge').toBeLessThanOrEqual(view.width);
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).scrollIntoViewIfNeeded();
  const cancel = await dialog.getByRole('button', { name: 'Cancel', exact: true }).boundingBox();
  expect(cancel!.y + cancel!.height, 'Cancel ends on screen').toBeLessThanOrEqual(view.height);
  expect(cancel!.y, 'Cancel starts on screen').toBeGreaterThanOrEqual(0);
  // Reachable by pointer: the point on its centre hits the button, not a bar or the overlay.
  const hit = await import_.evaluate((n) => {
    const r = n.getBoundingClientRect();
    return n.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
  });
  expect(hit, 'nothing covers Import').toBe(true);

  // And back at the top, the title bar's Close is not under the site's navigation bar.
  await dialog.evaluate((n) => n.scrollTo(0, 0));
  const close = dialog.getByRole('button', { name: 'Close', exact: true });
  const closeBox = await close.boundingBox();
  const covered = await close.evaluate((n) => {
    const r = n.getBoundingClientRect();
    return !n.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
  });
  expect(covered, `Close at y ${closeBox!.y} is covered`).toBe(false);
  // The whole title is readable too: the dialog sits above the navigation bar, as every shared
  // dialog does, so its top edge is not under it (the bar hid the first line of "Import Deck").
  const title = await dialog.getByRole('heading', { name: 'Import Deck' }).evaluate((n) => {
    const r = n.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + 4, r.top + 2);
    return { top: r.top, covered: !n.contains(hit) };
  });
  expect(title.covered, `title top at y ${title.top} is covered`).toBe(false);
});
