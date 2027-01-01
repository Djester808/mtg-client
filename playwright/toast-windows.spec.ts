import type { BrowserContext, Locator, Page } from '@playwright/test';
import deck from './fixtures/deck-detail.json';
import { DECK_READY } from './support/deck-page';
import { openDeckDrawer } from './support/deck-page';
import { openDeckView } from './support/deck-view';
import {
  capture,
  expect,
  fonts,
  openDialog,
  openRoute,
  openScreen,
  resize,
  routeFixtures,
  settle,
  settleLayout,
  test,
  textScale,
} from './support/kit';

const OFFLINE = 'You’re offline. Changes won’t save until you reconnect.';

/** Puts the standing line up as the offline notice does. */
const goOffline = (page: Page) =>
  page.evaluate((message) => {
    type Container = { toastService: { setStatus(m: string): void } };
    const ng = (window as unknown as { ng: Record<string, (x: unknown) => unknown> }).ng;
    const host = ng['getComponent'](document.querySelector('app-toast-container')) as Container;
    host.toastService.setStatus(message);
    ng['applyChanges'](host);
  }, OFFLINE);

/** Whether the element is what a finger or an eye gets at its own centre. */
const onTop = (target: Locator) =>
  target.evaluate((el) => {
    const box = el.getBoundingClientRect();
    return el.contains(
      document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2) as Node,
    );
  });

const BAR_WINDOWS = {
  'New Deck': async (page: Page, context: BrowserContext) => {
    await openScreen(page, context, 'decks');
    const dialog = await openDialog(page, 'New Deck');
    return { close: dialog.getByRole('button', { name: 'Cancel' }), dialog };
  },
  'Import cards': async (page: Page, context: BrowserContext) => {
    await openScreen(page, context, 'binder');
    const dialog = await openDialog(page, 'Import cards');
    return { close: dialog.getByRole('button', { name: /^(Close|Cancel)/ }).first(), dialog };
  },
  'the card window': async (page: Page, context: BrowserContext) => {
    await openScreen(page, context, 'binder');
    const dialog = await openDialog(page, 'Card modal');
    return { close: dialog.getByRole('button', { name: /^Close/ }).first(), dialog };
  },
  'Build’s filters': async (page: Page, context: BrowserContext) => {
    await routeFixtures(page);
    await openRoute(page, context, {
      id: 'deck',
      path: '/deck/' + deck.id,
      ready: DECK_READY,
      signedIn: true,
    });
    await (await openDeckView(page)).getByRole('button', { name: 'Build' }).click();
    await page.locator('.workspace .filters').click();
    const dialog = page.locator('app-deck-build .sheet');
    await expect(dialog).toBeVisible();
    await settle(page);
    return { close: dialog.getByRole('button', { name: 'Done' }), dialog };
  },
};

// The line that says "offline" is read over any window's backdrop, and takes no window's Close.
for (const [name, openWindow] of Object.entries(BAR_WINDOWS)) {
  test(`${name}: the offline line stays readable and Close stays free`, async ({
    page,
    context,
  }, info) => {
    test.skip(!['se-375', 'desktop-1280'].includes(info.project.name), 'phone floor and desktop');
    const { close, dialog } = await openWindow(page, context);
    await goOffline(page);
    const line = page.locator('.status-line');
    await expect(line).toHaveText(OFFLINE);
    await settle(page);
    await capture(page, `bar-${name.split(' ').pop()}`);
    expect.soft(await onTop(line), 'the line is on top').toBe(true);
    expect.soft(await onTop(close), 'Close is on top').toBe(true);
    const title = dialog.locator('h2, header b').first();
    if (await title.count()) expect.soft(await onTop(title), 'the title is on top').toBe(true);
  });
}

/** Sets fields on a component and draws it: for a window the fixtures give no short way to. */
const poke = (page: Page, selector: string, fields: Record<string, unknown>) =>
  page.evaluate(
    ([at, values]) => {
      const ng = (window as unknown as { ng: Record<string, (x: unknown) => unknown> }).ng;
      const host = ng['getComponent'](document.querySelector(at as string)) as Record<
        string,
        unknown
      >;
      for (const [key, value] of Object.entries(values as object)) {
        const field = host[key] as { set?: (v: unknown) => void } | undefined;
        if (typeof field?.set === 'function') field.set(value);
        else host[key] = value;
      }
      ng['applyChanges'](host);
    },
    [selector, fields] as const,
  );

async function openDeckPage(page: Page, context: BrowserContext) {
  await routeFixtures(page);
  await openRoute(page, context, {
    id: 'deck',
    path: '/deck/' + deck.id,
    ready: DECK_READY,
    signedIn: true,
  });
}

async function openSeatSheet(page: Page, context: BrowserContext) {
  await openRoute(page, context, { id: 'life', path: '/tools/life-counter', ready: '.setup' });
  await page.locator('.setup .primary-btn').click();
  await page.locator('.seat-menu').first().click();
  return page.locator('app-seat-sheet .sheet');
}

/** Every window with a backdrop that the bar windows above do not cover. */
const WINDOWS_UNDER_LINE: Record<
  string,
  (page: Page, context: BrowserContext) => Promise<Locator>
> = {
  'Import cards': async (page, context) =>
    (await BAR_WINDOWS['Import cards'](page, context)).dialog,
  'the card window': async (page, context) =>
    (await BAR_WINDOWS['the card window'](page, context)).dialog,
  'Import Deck': async (page, context) => {
    await openScreen(page, context, 'decks');
    return openDialog(page, 'Import Deck');
  },
  'Build’s filters': async (page, context) =>
    (await BAR_WINDOWS['Build’s filters'](page, context)).dialog,
  'Find Commander’s filters': async (page, context) => {
    await routeFixtures(page);
    // The fixture deck is not a commander deck, and only one has the drawer.
    await page.route('**/api/decks/' + deck.id, (r) =>
      r.fulfill({ json: { ...deck, format: 'commander' } }),
    );
    await openRoute(page, context, {
      id: 'deck',
      path: '/deck/' + deck.id,
      ready: DECK_READY,
      signedIn: true,
    });
    await openDeckDrawer(page, 'commander');
    await page.locator('.cp-portrait-wrap :is(.change, button.cp-portrait)').click();
    await page.locator('.find-commander .filters').click();
    return page.locator('app-card-search-panel .sheet');
  },
  'the keyword sheet': async (page, context) => {
    await openScreen(page, context, 'binder');
    await poke(page, 'app-keyword-sheet', { loadingName: 'Flying' });
    return page.locator('.kws-panel');
  },
  'the seat sheet': openSeatSheet,
  'the background picker': async (page, context) => {
    await openSeatSheet(page, context);
    await poke(page, 'app-seat-sheet', { pickingArt: true });
    return page.locator('app-background-picker .picker');
  },
  'Publish to Forum': async (page, context) => {
    await openDeckPage(page, context);
    await poke(page, 'app-deck-detail', { showPublishModal: true });
    return page.locator('.publish-modal');
  },
  'more suggestions': async (page, context) => {
    await openDeckPage(page, context);
    await openDeckDrawer(page, 'suggest');
    await poke(page, 'app-deck-suggestions-panel', {
      moreCategory: { key: 'latestSet', label: 'Latest set', icon: 'bi-star', accent: '#fff' },
    });
    return page.locator('.sugg-more-modal');
  },
  'Explore’s Add to a deck': async (page, context) => {
    await routeFixtures(page);
    await page.route('**/api/explore/commanders*', (r) => r.fulfill({ json: { commanders: [] } }));
    await openRoute(page, context, {
      id: 'explore',
      path: '/community/explore',
      ready: '.explore-page',
      signedIn: true,
    });
    await poke(page, 'app-explore', { pending: { name: 'Arcane Signet' } });
    return page.locator('.explore-dialog');
  },
};

const SIZES = [
  [375, 667, 1],
  [667, 375, 1],
  [320, 568, 2],
  [1280, 800, 1],
] as const;

// MtgEngine#1098: the line lies over every window, so each window starts under it.
for (const [name, openWindow] of Object.entries(WINDOWS_UNDER_LINE)) {
  for (const [width, height, scale] of SIZES) {
    test(`${name} at ${width}x${height}, ${scale}x: title, Close and tabs are below the offline line`, async ({
      page,
      context,
    }, info) => {
      test.skip(info.project.name !== 'se-375', 'the sizes are set here');
      await resize(page, { width, height });
      const window = await openWindow(page, context);
      await expect(window).toBeVisible();
      await textScale(page, scale);
      await goOffline(page);
      const line = page.locator('.status-line');
      await expect(line).toHaveText(OFFLINE);
      // The line's height reaches the windows once its ResizeObserver has run.
      await page.waitForFunction(
        () =>
          parseFloat(document.documentElement.style.getPropertyValue('--status-h')) ===
          document.querySelector('.status-line')!.getBoundingClientRect().height,
      );
      await settle(page);
      await capture(page, `under-line-${name.split(' ').pop()}-${width}-${scale}x`);
      const found = await window.evaluate((el) => {
        const bar = document.querySelector('.status-line')!.getBoundingClientRect();
        const parts = Array.from(
          el.querySelectorAll(
            'h2, header b, .sugg-more-total,[role=tab], button[aria-label^="Close"], .close-btn, .modal-close-btn',
          ),
        ).filter((part) => part.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }));
        return {
          parts: parts.length,
          under: parts
            .filter((part) => {
              const box = part.getBoundingClientRect();
              return box.top < bar.bottom - 0.5 && box.bottom > bar.top + 0.5;
            })
            .map((part) => part.getAttribute('aria-label') ?? part.textContent!.trim()),
        };
      });
      expect(found.parts, 'a title, Close or tab is measured').toBeGreaterThan(0);
      expect(found.under).toEqual([]);
      // Nor is a button squeezed until its own text is cut to make that room.
      const squeezed = await window.evaluate((el) =>
        Array.from(el.querySelectorAll<HTMLElement>('button, label.upload'))
          .filter((b) => b.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }))
          .filter((b) => b.clientHeight > 0 && b.scrollHeight > b.clientHeight + 1)
          .map((b) => b.textContent!.replace(/\s+/g, ' ').trim()),
      );
      expect(squeezed).toEqual([]);
      // Where the window takes the whole screen, navbar included, no band is left over the line.
      // A window whose backdrop covers the navbar starts lower, so its own top does not tell.
      const whole = await window.evaluate((el) => {
        const box = el.getBoundingClientRect();
        if (box.top <= 0.5) return true;
        const navbar = document.elementFromPoint(10, 10)?.closest('app-navbar');
        return box.width >= innerWidth - 0.5 && box.bottom >= innerHeight - 0.5 && !navbar;
      });
      if (whole) expect((await line.boundingBox())!.y, 'the line is at the top').toBe(0);
    });
  }
}

test('the bar’s menu drops over the offline line', async ({ page, context }, info) => {
  test.skip(!['se-375', 'desktop-1280'].includes(info.project.name), 'phone floor and desktop');
  const phone = info.project.name === 'se-375';
  await openScreen(page, context, 'decks');
  await goOffline(page);
  await page.locator(phone ? '.nav-toggle' : '[aria-controls="account-menu"]').click();
  const menu = page.locator(phone ? '#mobile-nav' : '#account-menu');
  await expect(menu).toBeVisible();
  await settle(page);
  await capture(page, 'bar-account-menu');
  const over = await menu.evaluate((el) => {
    const line = document.querySelector('.status-line')!.getBoundingClientRect();
    const box = el.getBoundingClientRect();
    const y = (Math.max(line.top, box.top) + Math.min(line.bottom, box.bottom)) / 2;
    return {
      overlap: Math.min(line.bottom, box.bottom) - Math.max(line.top, box.top),
      menu: el.contains(document.elementFromPoint(box.x + box.width / 2, y)),
    };
  });
  // The phone's menu starts where the page does, under the line; the computer's hangs over it.
  if (phone) expect(over.overlap).toBeLessThanOrEqual(0.5);
  else {
    expect(over.overlap).toBeGreaterThan(0);
    expect(over.menu).toBe(true);
  }
});

// MtgEngine#1078: on a phone the toast lay over a window's action buttons, and at large text
// over its fields. It may cover the window's plain text; its buttons, fields and title stay free.

const LONGEST = 'Could not save layout. Allow site storage or free up space and try again.';

/** Raises the app's own toast through the component's service, which the dev build exposes. */
const raise = (page: Page) =>
  page.evaluate((message) => {
    type Container = { toastService: { show(m: string, k: string, ms: number): void } };
    const ng = (window as unknown as { ng: Record<string, (x: unknown) => unknown> }).ng;
    const host = ng['getComponent'](document.querySelector('app-toast-container')) as Container;
    host.toastService.show(message, 'error', 0);
    ng['applyChanges'](host);
  }, LONGEST);

const WINDOWS = {
  'Import cards': (page: Page) => openDialog(page, 'Import cards'),
  'Edit selected': async (page: Page): Promise<Locator> => {
    await page.locator('.collection-select').press('Enter');
    await page.locator('.tile-select').first().press('Space');
    await page.locator('.select-edit-btn').press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Edit 1 card' });
    // At large text the tabs are one dropdown (MtgEngine#1207).
    const act = dialog.getByRole('combobox', { name: /^Edit action/ });
    if (await act.isVisible()) {
      await act.click();
      await page.getByRole('option', { name: 'Set location' }).click();
    } else await dialog.getByRole('tab', { name: 'Set location' }).click();
    await settle(page);
    return dialog;
  },
};

/** The dialog's buttons, fields and title that the toast is drawn over. */
const under = (dialog: Locator) =>
  dialog.evaluate((el) => {
    const toast = document.querySelector('.toast:not(.is-queued)')!.getBoundingClientRect();
    return Array.from(
      el.querySelectorAll('h2, button, input:not([type=file]), select, label.import-file'),
    )
      .filter((control) => {
        const box = control.getBoundingClientRect();
        const across = Math.min(box.right, toast.right) - Math.max(box.left, toast.left);
        const down = Math.min(box.bottom, toast.bottom) - Math.max(box.top, toast.top);
        return across > 1 && down > 1;
      })
      .map((c) => c.getAttribute('aria-label') ?? c.textContent!.replace(/\s+/g, ' ').trim());
  });

const open = async (
  page: Page,
  context: BrowserContext,
  name: keyof typeof WINDOWS,
  size: { width: number; height: number },
  scale: 1 | 2,
) => {
  await fonts(page, 'dejavu');
  await resize(page, size);
  await openScreen(page, context, 'binder');
  await textScale(page, scale);
  return WINDOWS[name](page);
};

// Where the window is all buttons and fields and no place is as tall as the toast: what it may
// lie on there. At 375 and 667 the action row and title stay free; at 320 x 568 and 200% text
// the toast is 200 px of a 568 px screen, and Close and Remove stay free. At 375 x 667 with
// Linux's fonts the message takes five lines, 192 px, and 178 px are free between "Remove tag"
// and Cancel: it lies on the foot of "Remove tag", which scrolls with the window's body.
const NO_ROOM: Record<string, RegExp> = {
  'Edit selected 320x2': /^(Edit 1 |Remove tag|Set |Location|Cancel)/,
  'Edit selected 375x2': /^(Remove tag|Set condition|Set location$|Location)/,
  'Edit selected 667x2': /^(Add tag|Remove tag|Set condition|Set location$|Location)/,
};

for (const name of Object.keys(WINDOWS) as (keyof typeof WINDOWS)[]) {
  for (const [width, height] of [
    [320, 568],
    [375, 667],
    [667, 375],
  ]) {
    for (const scale of [1, 2] as const) {
      test(`${name} at ${width}x${height}, ${scale}x: a toast leaves the controls free`, async ({
        page,
        context,
      }, info) => {
        test.skip(info.project.name !== 'se-375', 'the sizes are set here');
        const dialog = await open(page, context, name, { width, height }, scale);
        await raise(page);
        await settle(page);
        await capture(page, `toast-${name.split(' ')[0]}-${width}-${scale}x`);
        const allowed = NO_ROOM[`${name} ${width}x${scale}`];
        const covered = await under(dialog);
        expect(covered.filter((control) => !allowed?.test(control))).toEqual([]);
      });
    }
  }
}

// MtgEngine#1104: no place in Import Deck is as tall as the message. The foot of the long list
// box is the least harm: not the list's first lines, and not the Format field under it.
test('Import Deck at 375x667: a toast lies on the list’s foot, not on a field', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'se-375', 'the size is set here');
  await fonts(page, 'dejavu');
  await resize(page, { width: 375, height: 667 });
  await openScreen(page, context, 'decks');
  const dialog = await openDialog(page, 'Import Deck');
  await raise(page);
  await settle(page);
  await capture(page, 'toast-Import-Deck-375-1x');
  expect(await under(dialog)).toEqual([]);
  const toast = (await page.locator('.toast').boundingBox())!;
  const list = (await dialog.locator('textarea').boundingBox())!;
  expect(toast.y).toBeGreaterThanOrEqual(list.y + 96);
});

// Turned sideways the list's first lines are the least harm: the other place is on a button.
test('Import Deck at 667x375: a toast leaves the buttons free', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'se-375', 'the size is set here');
  await fonts(page, 'dejavu');
  await resize(page, { width: 667, height: 375 });
  await openScreen(page, context, 'decks');
  const dialog = await openDialog(page, 'Import Deck');
  await raise(page);
  await settle(page);
  await capture(page, 'toast-Import-Deck-667-1x');
  expect(await under(dialog)).toEqual([]);
});

// MtgEngine#1104: placement measures the navbar with a temporary node. Another raise
// on that mutation used to keep the browser in the observer's microtask queue forever.
test('a toast in a modal stays put when the page behind it changes', async ({ page, context }) => {
  await openScreen(page, context, 'decks');
  await page.evaluate(() => {
    const dialog = document.body.appendChild(document.createElement('dialog'));
    dialog.setAttribute('aria-modal', 'true');
    dialog.showModal();
  });
  await settleLayout(page);
  const counts = await page.evaluate(async (message) => {
    type Container = {
      toastService: { show(m: string, k: string, ms: number): void };
      place(first: boolean): void;
    };
    const ng = (window as unknown as { ng: Record<string, (x: unknown) => unknown> }).ng;
    const host = ng['getComponent'](document.querySelector('app-toast-container')) as Container;
    const layer = document.querySelector<HTMLElement>('.toast-layer')!;
    const counts = { raises: 0, placements: 0 };
    layer.addEventListener('beforetoggle', (event) => {
      if ((event as ToggleEvent).newState === 'open') counts.raises++;
    });
    const place = host.place.bind(host);
    host.place = (first) => {
      // Stop feeding the loop once it has failed, so the timer still gets a turn.
      if (++counts.placements <= 2) place(first);
    };
    host.toastService.show(message, 'error', 0);
    ng['applyChanges'](host);
    document.body.appendChild(document.createElement('div')).remove();
    await new Promise((resolve) => setTimeout(resolve, 2000));
    return counts;
  }, LONGEST);
  await expect(
    page.locator('dialog:modal[aria-modal="true"] .toast-layer:popover-open .toast'),
  ).toBeVisible();
  expect(counts).toEqual({ raises: 1, placements: 1 });
});
