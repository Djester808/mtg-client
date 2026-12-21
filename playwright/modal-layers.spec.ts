import type { BrowserContext, Locator, Page } from '@playwright/test';
import { capture, expect, fonts, openRoute, routeFixtures, settle, test } from './support/kit';
import { openFirstCard } from './support/open-card-modal';

// Every modal dims and blocks the navbar, and what opens from inside a modal draws above it
// (MtgEngine#706). The desktop card modal sat at z 300 and the deck page's Reset Layout and
// Unsaved Layout alertdialogs at 200, under the navbar's 1000: `aria-modal="true"`, yet the bar
// stayed lit and took clicks above the dimmer. The layers now come from one scale,
// `src/styles/_layers.scss`. Each check is a hit test, so it fails for the reason a reader sees:
// the navbar, or the page, is what a tap at that point lands on.
// Every project runs it: the card modal changes form at `$bp-nav`, and touch styles differ.
// CAPTURE_DIR, when set, saves each open modal over the bar in DejaVu Sans.

const DECK = '/deck/d0000000-0000-4000-8000-000000000103';

/** The element a tap at the centre of `target`'s box lands on, as a short selector path. */
async function hitAtCentre(page: Page, target: Locator) {
  const box = await target.boundingBox();
  if (!box) throw new Error('the element to hit-test is not on screen');
  return page.evaluate(
    ({ x, y }) => {
      const el = document.elementFromPoint(x, y);
      const path = (n: Element | null): string =>
        n
          ? `${n.tagName.toLowerCase()}${n.classList.length ? '.' + Array.from(n.classList).join('.') : ''}`
          : 'nothing';
      return {
        what: path(el),
        inNavbar: !!el?.closest('app-navbar'),
        inCardModal: !!el?.closest('app-card-modal'),
        inUnsaved: !!el?.closest('.unsaved-backdrop'),
        inMenu: !!el?.closest('.asm-menu'),
        inToast: !!el?.closest('.toast'),
        inPlaceSheet: !!el?.closest('.place-overlay'),
      };
    },
    { x: box.x + box.width / 2, y: box.y + box.height / 2 },
  );
}

/** The navbar's bar: what a modal must cover. The phone menu button sits in it at every width. */
const navBar = (page: Page) => page.locator('app-navbar .top-bar');

/** The binder's first card in the card modal, with what the modal asks for once open answered. */
async function openCard(page: Page, context: BrowserContext) {
  await routeFixtures(page);
  await openFirstCard(page, context, 'collection');
}

test.describe('modal layers (MtgEngine#706)', () => {
  test.beforeEach(async ({ page }) => fonts(page, 'dejavu'));

  test('the card modal dims and blocks the navbar', async ({ page, context }) => {
    await openCard(page, context);
    await capture(page, 'card-modal-over-navbar');
    const hit = await hitAtCentre(page, navBar(page));
    expect(hit.inNavbar, `a tap on the bar lands on ${hit.what}`).toBe(false);
    expect(hit.inCardModal, `a tap on the bar lands on ${hit.what}`).toBe(true);
  });

  test('a menu opened inside the card modal draws above it', async ({ page, context }) => {
    await openCard(page, context);
    const trigger = page.locator('app-card-modal app-select-menu button').first();
    await trigger.click();
    const option = page.locator('.asm-menu [role="option"]').first();
    await expect(option).toBeVisible();
    await settle(page);
    await capture(page, 'card-modal-menu');
    const hit = await hitAtCentre(page, option);
    expect(hit.inMenu, `a tap on the menu's first option lands on ${hit.what}`).toBe(true);
  });

  test('a toast raised inside the card modal draws above it', async ({ page, context }) => {
    // The step fails at the server, so the collection says so in a toast.
    await page.route('**/api/collections/*/cards/*', (r) =>
      r.request().method() === 'PUT'
        ? r.fulfill({ status: 500, json: { title: 'Server error' } })
        : r.fallback(),
    );
    await openCard(page, context);
    await page.locator('app-card-modal .fc-inc').first().click();
    const toast = page.locator('.toast').first();
    await expect(toast).toBeVisible();
    await settle(page);
    await capture(page, 'card-modal-toast');
    // A passing toast lets taps through (`pointer-events: none`), which hides it from a hit
    // test. Taking taps for the test leaves the paint order, which is what is measured.
    await toast.evaluate((el) => (el.style.pointerEvents = 'auto'));
    const hit = await hitAtCentre(page, toast);
    expect(hit.inToast, `a tap on the toast lands on ${hit.what}`).toBe(true);
  });

  test('the phone menu drops over an open sheet, which stays under the navbar', async ({
    page,
    context,
  }) => {
    // The scale keeps drawers under the bar on purpose: a phone sheet is inset under it, and
    // the menu has to open over the sheet. A drawer raised over the bar would hide the menu.
    await routeFixtures(page);
    await openRoute(page, context, { id: 'deck', path: DECK, ready: '.tool-btn', signedIn: true });
    const toggle = page.locator('app-navbar [aria-controls="mobile-nav"]');
    test.skip(!(await toggle.isVisible()), 'the bar has no menu button at this width');
    await page.getByRole('button', { name: /Mana$/ }).first().click();
    await expect(page.locator('.mana-panel-wrap.is-open')).toBeVisible();
    await settle(page);
    const onToggle = await hitAtCentre(page, toggle);
    expect(onToggle.inNavbar, `a tap on the menu button lands on ${onToggle.what}`).toBe(true);
    await toggle.click();
    const item = page.locator('.mobile-nav a').first();
    await expect(item).toBeVisible();
    await settle(page);
    await capture(page, 'phone-menu-over-sheet');
    // The open menu makes the page inert, and an inert page is skipped by a hit test whatever
    // it paints. Lifting it for the test leaves the paint order, which is what is measured.
    await page.locator('main.app-content').evaluate((m) => m.removeAttribute('inert'));
    const onItem = await hitAtCentre(page, item);
    expect(onItem.inNavbar, `a tap on the menu's first link lands on ${onItem.what}`).toBe(true);
  });

  for (const which of ['Reset Layout?', 'Unsaved Layout'] as const) {
    test(`the deck page's "${which}" dialog covers the navbar, centred on the screen`, async ({
      page,
      context,
    }) => {
      await routeFixtures(page);
      await openRoute(page, context, {
        id: 'deck',
        path: DECK,
        ready: '.tool-btn',
        signedIn: true,
      });
      const dialog = await openUnsavedDialog(page, which);
      await capture(page, `deck-${which === 'Reset Layout?' ? 'reset' : 'unsaved'}-over-navbar`);
      const hit = await hitAtCentre(page, navBar(page));
      expect(hit.inNavbar, `a tap on the bar lands on ${hit.what}`).toBe(false);
      expect(hit.inUnsaved, `a tap on the bar lands on ${hit.what}`).toBe(true);

      // Centred on the screen, not on the page box under the bar.
      const box = (await dialog.boundingBox())!;
      const vp = page.viewportSize()!;
      expect(Math.abs(box.x + box.width / 2 - vp.width / 2), 'horizontal centre').toBeLessThan(2);
      expect(Math.abs(box.y + box.height / 2 - vp.height / 2), 'vertical centre').toBeLessThan(2);

      // It wears the shared centred-dialog overlay: the motion table's backdrop fade and the
      // panel's pop-in, like every other alertdialog (they used to appear in one frame).
      const motion = await page
        .locator('.unsaved-backdrop')
        .evaluate((b) => [
          getComputedStyle(b).animationName,
          getComputedStyle(b.firstElementChild!).animationName,
        ]);
      expect(motion, 'backdrop and panel animations').toEqual([
        'dialog-fade-in',
        'dialog-panel-in',
      ]);
    });
  }
});

/**
 * Opens one of the deck's two layout alertdialogs the way a reader does: Free arrange, then a
 * new Group By (Reset Layout?); confirming it leaves the layout unsaved, so going back to the
 * list view asks to save it (Unsaved Layout).
 */
async function openUnsavedDialog(page: Page, which: 'Reset Layout?' | 'Unsaved Layout') {
  const reveal = async (control: Locator) => {
    // Below the bar's breakpoint the controls fold into the sliders panel.
    if (!(await control.isVisible())) await page.locator('.cgf-menu-btn').click();
    await expect(control).toBeVisible();
  };
  const free = page.getByTitle('Free arrange');
  await reveal(free);
  await free.click();
  await settle(page);
  const groupBy = page.locator('app-select-menu.sort-select-menu button').first();
  await reveal(groupBy);
  // From the keyboard: on a phone the free board pans the toolbar with it, and the picker can
  // sit partly under the page header (MtgEngine#718). The dialog is what is measured.
  await groupBy.focus();
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('.asm-menu')).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  let dialog = page.getByRole('alertdialog', { name: 'Reset Layout?' });
  await expect(dialog).toBeVisible();
  if (which === 'Unsaved Layout') {
    // From the keyboard too: under the bar (the defect measured below) a tap can miss it.
    await dialog.getByRole('button', { name: 'Reset & Sort' }).focus();
    await page.keyboard.press('Enter');
    const list = page.getByTitle('List view');
    await expect(dialog).toHaveCount(0);
    // The dialog hands focus back as it closes; let it, or it takes focus off List view.
    await settle(page);
    await reveal(list);
    await list.focus();
    await expect(list).toBeFocused();
    await page.keyboard.press('Enter');
    dialog = page.getByRole('alertdialog', { name: 'Unsaved Layout' });
    await expect(dialog).toBeVisible();
  }
  await settle(page);
  return dialog;
}
