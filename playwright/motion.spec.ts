import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  capture,
  openDialog,
  openRoute,
  openScreen,
  resize,
  routeFixtures,
  settle,
  textScale,
} from './support/kit';
import { DECK } from './support/deck-layout-dialogs';
import { DECK_READY } from './support/deck-page';
import { openDeckView } from './support/deck-view';
import { FORUM_POST, forumPost } from './support/forum-post';

for (const menu of [false, true]) {
  for (const preference of ['system', 'class'] as const) {
    test(
      'motion of ' + (menu ? 'tile menu' : 'New Deck') + ' with ' + preference,
      async ({ page, context }, info) => {
        const media = info.project.use.reducedMotion === 'reduce';
        test.skip(
          media && preference === 'class',
          'Check the app setting independently of the media query',
        );
        const reduced = media || preference === 'class';
        await openScreen(page, context, 'decks');
        const trigger = menu
          ? page.locator('.deck-card .menu-btn').first()
          : page.getByRole('button', { name: /New Deck/ }).first();
        await trigger.focus();
        // Read both ends in the insertion microtask. A round trip to the driver can
        // easily outlast a menu, particularly on a busy CI worker.
        const ease = await page.evaluate(
          ({ menu, preference }) => {
            if (preference === 'class') document.documentElement.classList.add('reduce-motion');
            const read = (node: Element, closing: boolean) => {
              const s = getComputedStyle(node);
              const animation = node
                .getAnimations()
                .find((a) => a instanceof CSSAnimation && a.animationName === s.animationName);
              const frames = (animation?.effect as KeyframeEffect | undefined)?.getKeyframes();
              const edge = frames?.at(closing ? -1 : 0);
              return [
                s.animationDuration,
                s.animationTimingFunction,
                edge?.['opacity'],
                edge?.['transform'],
              ];
            };
            const observer = new MutationObserver(() => {
              const root = document.querySelector('[data-leaving]');
              const panel = root
                ? (root.querySelector('[data-panel]') ?? root)
                : document.querySelector(menu ? '.tile-menu[role=menu]' : '.modal[role=dialog]');
              if (!panel) return;
              const key = root ? 'exit' : 'entry';
              if (document.body.dataset[key]) return;
              document.body.dataset[key] = JSON.stringify({
                panel: read(panel, !!root),
                backdrop: read(panel.parentElement!, !!root),
                value: panel.querySelector('input')?.value,
                hit: getComputedStyle(panel).pointerEvents,
                name: getComputedStyle(panel).animationName,
              });
              if (root) observer.disconnect();
            });
            observer.observe(document.body, { subtree: true, childList: true });
            return getComputedStyle(document.documentElement).getPropertyValue('--ease-out').trim();
          },
          { menu, preference },
        );
        await trigger.click();
        const live = page.getByRole(menu ? 'menu' : 'dialog');
        await expect(live).toBeVisible();
        await settle(page);
        if (!menu) await live.locator('#create-deck-name').fill('Autumn brew');
        if (preference === 'system') await capture(page, menu ? 'motion-menu' : 'motion-new-deck');
        await page.keyboard.press('Escape');
        await expect(live).toHaveCount(0);
        await expect(trigger).toBeFocused();
        const [entry, exit] = await page.evaluate(() =>
          ['entry', 'exit'].map((key) => JSON.parse(document.body.dataset[key] ?? 'null')),
        );
        expect(entry).toBeTruthy();
        if (reduced) {
          expect(entry.name).toBe('none');
          expect(exit).toBeNull();
        } else {
          const edge = [ease, '0', menu ? 'scale(0.98)' : 'translateY(8px) scale(0.97)'];
          expect(entry.panel).toEqual([menu ? '0.15s' : '0.2s', ...edge]);
          expect(exit?.panel).toEqual([menu ? '0.1s' : '0.2s', ...edge]);
          expect(exit.hit).toBe('none');
          if (!menu) {
            expect(exit.value).toBe('Autumn brew');
            for (const phase of [entry, exit])
              expect(phase.backdrop).toEqual(['0.2s', 'linear', '0', null]);
          }
        }
        await expect(page.locator('[data-leaving]')).toHaveCount(0);
      },
    );
  }
}

test('the page scrolls and Home works during a dialog exit', async ({ page, context }, info) => {
  test.skip(info.project.use.reducedMotion === 'reduce', 'No exit interval under reduced motion');
  await page.setViewportSize({ width: 320, height: 667 });
  await page.emulateMedia({ forcedColors: 'active' });
  await openScreen(page, context, 'decks');
  await textScale(page, 2);
  await page.locator('.list-header .create-btn').click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await settle(page);
  await capture(page, 'motion-320-double-text');
  // Hit-test before another frame can remove the snapshot, then navigate away
  // while it still owns its animation and fallback.
  await page.evaluate(() => {
    const observer = new MutationObserver(() => {
      const copy = document.querySelector('[data-leaving="dialog"]');
      if (!copy) return;
      observer.disconnect();
      const list = document.querySelector<HTMLElement>('.list-content')!;
      const home = document.querySelector<HTMLElement>('.nav-logo')!;
      const box = home.getBoundingClientRect();
      const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
      list.scrollTop = 0;
      list.scrollTop = 1;
      document.body.dataset['usable'] = String(home.contains(hit) && list.scrollTop === 1);
      if (home.contains(hit)) home.click();
    });
    observer.observe(document.body, { childList: true });
  });
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await page.evaluate(() => document.body.dataset['usable'])).toBe('true');
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator('[data-leaving]')).toHaveCount(0);
});

// The confirm dialog's component goes with its last instance. The copy must keep its look.
test('a leaving dialog keeps its own styles', async ({ page, context }, info) => {
  test.skip(info.project.use.reducedMotion === 'reduce', 'No leaving copy');
  await openScreen(page, context, 'binders');
  await openDialog(page, 'Delete binder');
  const look = (selector: string) =>
    page.evaluate((selector) => {
      const panel = document.querySelector(selector)!;
      const style = getComputedStyle(panel);
      return [style.backgroundColor, style.borderRadius, panel.getBoundingClientRect().width];
    }, selector);
  const live = await look('.confirm-modal');
  await page.evaluate(() => {
    new MutationObserver((_, observer) => {
      const copy = document.querySelector<HTMLElement>('[data-leaving="dialog"]');
      if (!copy) return;
      observer.disconnect();
      copy.remove = () => undefined;
      copy.getAnimations({ subtree: true }).forEach((animation) => {
        animation.pause();
        animation.currentTime = 0;
      });
    }).observe(document.body, { childList: true });
  });
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-leaving="dialog"]')).toHaveCount(1);
  expect(await look('[data-leaving="dialog"] .confirm-modal')).toEqual(live);
});

test('binder filter bar stays put during quantity sheet exit', async ({ page, context }, info) => {
  test.skip(info.project.use.reducedMotion === 'reduce', 'No leaving copy');
  await openScreen(page, context, 'binder');
  await page
    .locator('.ct-art')
    .first()
    .evaluate((art) =>
      art.dispatchEvent(new PointerEvent('click', { pointerType: 'touch', bubbles: true })),
    );
  await expect(page.locator('.qty-sheet-title')).toBeVisible();
  await settle(page);
  const view = page.locator('app-card-grid-filters .view-trigger');
  await expect(view).toBeVisible();
  const snapshot = await view.evaluateHandle((button) => {
    const bar = button.closest('app-card-grid-filters')!.querySelector('.cgf-row')!;
    const measure = () => ({
      bar: bar.getBoundingClientRect().toJSON(),
      view: button.getBoundingClientRect().toJSON(),
      label: (button as HTMLElement).innerText,
    });
    const result = {
      measure,
      duringExit: null as ReturnType<typeof measure> | null,
      pausedCount: 0,
    };
    new MutationObserver((_, observer) => {
      const copy = document.querySelector('[data-leaving="sheet"]');
      if (!copy) return;
      observer.disconnect();
      const animations = copy.getAnimations({ subtree: true });
      animations.forEach((animation) => animation.pause());
      result.pausedCount = animations.length;
      result.duringExit = measure();
    }).observe(document.body, { childList: true });
    return result;
  });
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-leaving]')).toHaveCount(0);
  const { duringExit, pausedCount, after } = await snapshot.evaluate(
    ({ measure, duringExit, pausedCount }) => ({ duringExit, pausedCount, after: measure() }),
  );
  expect(pausedCount).toBeGreaterThan(0);
  expect(duringExit).toEqual(after);
});

async function checkMenuInteraction(page: Page, trigger: Locator, host: string, reduced: boolean) {
  if (host === 'route') {
    await page.evaluate(() => {
      history.pushState({}, '', '/deck');
      dispatchEvent(new PopStateEvent('popstate'));
    });
    await expect(page.locator('.deck-card').first()).toBeVisible();
    await expect(page.locator('.asm-menu,[data-leaving="menu"]')).toHaveCount(0);
    return true;
  }
  if (host === 'choose' || host === 'reopen') {
    const result = await trigger.evaluate(async (button, choose) => {
      const option = document.querySelector<HTMLElement>('.asm-menu [aria-selected=false]')!;
      const label = option.innerText.trim();
      if (choose) option.click();
      else (button as HTMLElement).click();
      await new Promise(requestAnimationFrame);
      const fading = document
        .querySelector('.asm-menu[data-leaving=menu], .asm-menu[data-leaving=sheet] > [data-panel]')
        ?.getAnimations()[0]?.playState;
      if (!choose) (button as HTMLElement).click();
      await new Promise(requestAnimationFrame);
      return {
        label,
        fading,
        copies: document.querySelectorAll('.asm-menu[data-leaving]').length,
        menus: document.querySelectorAll('.asm-menu:not([data-leaving])').length,
      };
    }, host === 'choose');
    expect(result.fading).toBe(reduced ? undefined : 'running');
    // Awaited: on a slow runner the button can still show the old name a frame after the click.
    if (host === 'choose')
      await expect(trigger.locator('.asm-label')).toHaveText(result.label, { useInnerText: true });
    else expect(result.copies).toBe(0);
    expect(result.menus).toBe(host === 'choose' ? 0 : 1);
    return true;
  }
  return false;
}

function menuExit(panel: string, width: number) {
  return panel === '.asm-menu' && width < 640
    ? { duration: 300, end: 'translateY(100%)' }
    : { duration: 100, end: 'scale(0.98)' };
}

for (const [host, selector, panel] of [
  ['content', '.post-menu .content-menu-btn', '[role=menu]'],
  ['export', '.export-btn', '[role=menu]'],
  ['format', '.format-btn', '.format-menu'],
  ['view', '[popover] .asm-btn', '.asm-menu'],
  ['select', '.sort-select-menu .asm-btn', '.asm-menu'],
  ['instant', '.account-btn', '#account-menu'],
  ['choose', '[popover] .asm-btn', '.asm-menu'],
  ['reopen', '[popover] .asm-btn', '.asm-menu'],
  ['route', '.sort-select-menu .asm-btn', '.asm-menu'],
  ['account', '.account-btn', '#account-menu'],
  ['tile', '.deck-card .menu-btn', '.tile-menu[role=menu]'],
]) {
  test('menu exit ' + host, async ({ page, context }, info) => {
    const reduced = info.project.use.reducedMotion === 'reduce';
    if (host === 'content') {
      await routeFixtures(page);
      await page.route('**/api/forum/' + FORUM_POST + '*', (r) =>
        r.fulfill({ contentType: 'application/json', body: forumPost('fixture-planeswalker') }),
      );
      await openRoute(page, context, {
        id: 'forum-post',
        path: '/forum/' + FORUM_POST,
        ready: selector,
        signedIn: true,
      });
    } else if (['format', 'select', 'route'].includes(host)) {
      await routeFixtures(page);
      await openRoute(page, context, {
        id: 'deck',
        path: DECK,
        ready: DECK_READY,
        signedIn: true,
      });
      if (host === 'format') await page.locator('.deck-status-btn').click();
      else await openDeckView(page);
    } else if (['view', 'choose', 'reopen'].includes(host)) {
      await openScreen(page, context, 'binder');
      await page.getByRole('button', { name: /^View:/ }).click();
      await settle(page);
    } else await openScreen(page, context, host === 'export' ? 'binder' : 'decks');
    const trigger = ['view', 'choose', 'reopen'].includes(host)
      ? page
          .getByRole('dialog', { name: 'View', exact: true })
          .getByRole('combobox', { name: /^Sort by:/ })
      : page.locator(selector).first();
    if (['account', 'instant'].includes(host) && !(await trigger.isVisible()))
      await page.setViewportSize({ width: 1280, height: 800 });
    const freezeEntrance = host === 'instant' && !reduced;
    if (freezeEntrance)
      await page.addStyleTag({
        content:
          '@keyframes test-in {from{transform:scale(.96)}to{transform:scale(1)}} #account-menu {animation:test-in 1s linear -500ms paused !important}',
      });
    await trigger.click({ timeout: 4000 });
    const live = page.locator(panel + ':not([data-leaving])');
    await expect(live).toBeVisible();

    if (await checkMenuInteraction(page, trigger, host, reduced)) return;
    // The navbar can still be moving after the resize. settle skips the paused
    // entrance, so instant still closes the menu halfway through it.
    await settle(page);
    if (['account', 'format'].includes(host)) {
      const { width, height } = page.viewportSize()!;
      await resize(page, { width: width - 32, height });
      await settle(page);
    }
    const navbarLayer = ['account', 'instant'].includes(host)
      ? await page.locator('.top-bar').evaluate((el) => getComputedStyle(el).zIndex)
      : null;
    const rect = freezeEntrance
      ? await live.evaluate((el) => {
          const animation = el.getAnimations()[0];
          animation.currentTime = 1000;
          const { x, y, width, height } = el.getBoundingClientRect();
          animation.currentTime = 0;
          return { x, y, width, height };
        })
      : await live.boundingBox();
    await live.evaluate((menu) => {
      const parent = menu.parentElement;
      const observer = new MutationObserver(() => {
        const copy = document.querySelector<HTMLElement>(
          menu.matches('.sheet') ? '.asm-menu[data-leaving=sheet]' : '[data-leaving=menu]',
        );
        if (!copy) return;
        observer.disconnect();
        const animation = (copy.querySelector('[data-panel]') ?? copy).getAnimations()[0];
        if (animation) {
          animation.pause();
          animation.currentTime = 0;
        }
        const { x, y, width, height } = copy.getBoundingClientRect();
        document.body.dataset['exitMenu'] = JSON.stringify({
          x,
          y,
          width,
          height,
          duration: animation?.effect?.getTiming().duration,
          end: (animation?.effect as KeyframeEffect)?.getKeyframes().at(-1)?.['transform'],
          pointer: getComputedStyle(copy).pointerEvents,
          inert: copy.inert,
          hidden: copy.ariaHidden,
          // On the deck page the copy rides in a host element of the page's, for its styles.
          sameParent: parent?.matches('[popover]')
            ? (copy.parentElement!.matches('app-deck-detail')
                ? copy.parentElement!.parentElement
                : copy.parentElement) === parent
            : null,
          navbarLayer: copy.matches('.account-dropdown') ? getComputedStyle(copy).zIndex : null,
        });
        animation?.play();
      });
      observer.observe(document.body, { childList: true, subtree: true });
    });
    await page.keyboard.press('Escape');
    await expect(live).toHaveCount(0);
    await expect(trigger).toBeFocused();
    const result = await page.evaluate(() =>
      JSON.parse(document.body.dataset['exitMenu'] ?? 'null'),
    );
    expect(result).toEqual(
      reduced
        ? null
        : {
            ...rect,
            ...menuExit(panel, page.viewportSize()!.width),
            pointer: 'none',
            inert: true,
            hidden: 'true',
            sameParent: ['view', 'select'].includes(host) ? true : null,
            navbarLayer,
          },
    );
    await expect(page.locator('[data-leaving="menu"],.asm-menu[data-leaving]')).toHaveCount(0);
  });
}
