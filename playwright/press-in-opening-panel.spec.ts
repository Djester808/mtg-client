// A press that lands while its panel is still opening (MtgEngine#1198). The tests hold the
// panel's own entrance at a chosen moment, so no run depends on the speed of the machine.
import type { BrowserContext, Page } from '@playwright/test';
import deck from './fixtures/deck-detail.json';
import { DECK } from './support/deck-layout-dialogs';
import { DECK_READY } from './support/deck-page';
import {
  expect,
  fonts,
  openRoute,
  resize,
  routeFixtures,
  settle,
  test,
  textScale,
} from './support/kit';

async function openDeck(page: Page, context: BrowserContext) {
  await fonts(page, 'dejavu');
  await routeFixtures(page);
  await page.addInitScript((id) => localStorage.setItem('deck-layout-free-' + id, '1'), deck.id);
  await openRoute(page, context, { id: 'deck', path: DECK, ready: DECK_READY, signedIn: true });
}

/** Where the list stands, measured from its button. */
const listFromButton = (page: Page) =>
  page.evaluate(() => {
    const list = document.querySelector('.asm-menu:not([data-leaving])')!.getBoundingClientRect();
    const button = document.querySelector('.view-panel .asm-btn')!.getBoundingClientRect();
    return [list.left - button.left, list.top - button.top, list.width, list.height].map(
      Math.round,
    );
  });

for (const scale of [1, 2] as const)
  for (const scroll of ['before', 'none', 'after'] as const)
    test(`Group by pressed in an opening View panel, ${scale * 100}% text, scroll ${scroll}`, async ({
      page,
      context,
    }, info) => {
      test.skip(info.project.name !== 'desktop-1280', 'A phone draws the list as a sheet');
      await openDeck(page, context);
      await textScale(page, scale);
      // Short enough that the panel scrolls at both text sizes.
      await resize(page, { width: 1280, height: 480 });
      await settle(page);
      const scrolled = await page.evaluate(async (scroll) => {
        document.querySelector<HTMLElement>('app-collection-view .view-trigger')!.click();
        const panel = document.querySelector<HTMLElement>('.view-panel')!;
        const [entrance] = panel.getAnimations();
        entrance.pause();
        entrance.currentTime = 10;
        const top = panel.scrollTop;
        // As the driver (or a reader's last swipe) leaves it: scrolled, the event not yet sent.
        if (scroll === 'before') panel.scrollTop += 8;
        panel.querySelector<HTMLButtonElement>('.asm-btn')!.click();
        if (scroll === 'after') panel.scrollTop += 8;
        entrance.currentTime = 90;
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        entrance.play();
        return panel.scrollTop - top;
      }, scroll);
      expect(scrolled).toBe(scroll === 'none' ? 0 : 8);
      await settle(page);
      const list = page.locator('.asm-menu:not([data-leaving])');
      // A scroll made under the open list still closes it.
      if (scroll === 'after') return expect(list).toHaveCount(0);
      await expect(list).toBeVisible();
      const pressedEarly = await listFromButton(page);
      // The same press in the panel once it is open: the list stands where it does then.
      await page.keyboard.press('Escape');
      await expect(page.locator('.asm-menu')).toHaveCount(0);
      await page.locator('.view-panel .asm-btn').first().dispatchEvent('click');
      await settle(page);
      expect(pressedEarly).toEqual(await listFromButton(page));
    });

/** Opens the rules drawer and puts the pointer down on Format while it still slides in. */
async function pressFormatWhileSliding(page: Page) {
  await page.locator('.deck-status-btn').click();
  const drawer = page.locator('.side-panel');
  // Slow enough that the pointer is on the button when it goes down.
  await drawer.evaluate((el) => {
    const [slide] = el.getAnimations();
    slide.pause();
    slide.currentTime = 60;
    slide.playbackRate = 0.01;
    slide.play();
  });
  const box = (await page.locator('.format-btn').first().boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await drawer.evaluate((el) => el.getAnimations().forEach((a) => (a.playbackRate = 1)));
  return drawer;
}

test('a press on Format holds the sliding rules drawer until it is let go', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'desktop-1280', 'The drawer slides from 900 px');
  await openDeck(page, context);
  const drawer = await pressFormatWhileSliding(page);
  // Longer than the slide: a drawer that was not held is fully open by now.
  await page.waitForTimeout(600);
  await page.mouse.up();
  await expect(page.locator('.format-menu')).toBeVisible();
  // Let go, the drawer finishes its way in.
  await settle(page);
  expect(await drawer.evaluate((el) => el.getBoundingClientRect().right)).toBeCloseTo(1280, 0);
});

test('a drawer closed while a press holds it does not run in again at the release', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'desktop-1280', 'The drawer slides from 900 px');
  await openDeck(page, context);
  const drawer = await pressFormatWhileSliding(page);
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
  await settle(page);
  await page.mouse.up();
  const after = await drawer.evaluate((el) => ({
    moving: el.getAnimations().length,
    left: Math.round(el.getBoundingClientRect().left),
  }));
  expect(after).toEqual({ moving: 0, left: 1280 });
});
