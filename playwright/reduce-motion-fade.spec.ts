import type { Locator, Page } from '@playwright/test';
import { DECK_READY, openInsights } from './support/deck-page';
import {
  expect,
  fonts,
  openRoute,
  openDialog,
  openScreen,
  routeFixtures,
  settle,
  test,
} from './support/kit';

// MtgEngine#659: the `html.reduce-motion` rule in styles/global.scss forced every transition to
// 0.12 s. The motion table (mtg-client/CLAUDE.md "Controls, motion and card assets", mtg-client#92)
// allows a fade of 100 ms or less under reduced motion (`--dur-reduced-fade`). The app's Reduce
// motion setting is the `reduce-motion` class on <html>; it follows the system setting until the
// user picks their own, so the system setting turns it on here. One sheet, one modal, the deck's
// side drawer and a toast are each read for what the rule leaves them: which properties transition
// and for how long.

test.use({ reducedMotion: 'reduce' });

/** The longest fade the motion table allows under reduced motion, in seconds (100 ms). */
const MAX_FADE_S = 0.1;
const DECK = 'd0000000-0000-4000-8000-000000000103';

interface Fade {
  properties: string[];
  durations: number[];
}

/** What an element's computed style says about its transitions, durations in seconds. */
function fadeOf(target: Locator): Promise<Fade> {
  return target.evaluate((el) => {
    const style = getComputedStyle(el);
    return {
      properties: style.transitionProperty.split(',').map((p) => p.trim()),
      durations: style.transitionDuration.split(',').map((d) => {
        const n = parseFloat(d);
        return d.trim().endsWith('ms') ? n / 1000 : n;
      }),
    };
  });
}

async function expectOnlyShortOpacity(name: string, target: Locator) {
  const { properties, durations } = await fadeOf(target);
  expect(properties, `${name}: properties that transition`).toEqual(['opacity']);
  expect(durations.length, `${name}: durations read`).toBeGreaterThan(0);
  for (const d of durations)
    expect(d, `${name}: transition duration (s)`).toBeLessThanOrEqual(MAX_FADE_S);
}

async function expectReduceMotionOn(page: Page) {
  await expect(page.locator('html'), 'the Reduce motion setting is on').toHaveClass(
    /(^|\s)reduce-motion(\s|$)/,
  );
}

test('a sheet fades for 100 ms or less and tweens only opacity', async ({ page, context }) => {
  await openScreen(page, context, 'binder');
  const sheet = await openDialog(page, 'Filters');
  await expectReduceMotionOn(page);
  await expectOnlyShortOpacity('Filters sheet', sheet);
});

test('a modal fades for 100 ms or less and tweens only opacity', async ({ page, context }) => {
  await openScreen(page, context, 'binder');
  const modal = await openDialog(page, 'Card modal');
  await expectReduceMotionOn(page);
  await expectOnlyShortOpacity('card modal', modal);
  await expectOnlyShortOpacity('card modal backdrop', modal.locator('xpath=..'));
});

test('the deck side drawer fades for 100 ms or less and tweens only opacity', async ({
  page,
  context,
}) => {
  await routeFixtures(page);
  await fonts(page, 'dejavu');
  await openRoute(page, context, {
    id: 'deck-detail',
    path: '/deck/' + DECK,
    ready: DECK_READY,
    signedIn: true,
  });
  await openInsights(page);
  const drawer = page.locator('app-deck-detail .side-panel');
  await settle(drawer);
  await expectReduceMotionOn(page);
  await expectOnlyShortOpacity('side drawer', drawer);
});

test('a toast fades for 100 ms or less and tweens only opacity', async ({ page, context }) => {
  await openScreen(page, context, 'binder');
  // No screen reached from here raises a toast without a write; the dev build exposes the
  // component's service, so the toast is the app's own.
  await page.evaluate(() => {
    const host = document.querySelector('app-toast-container')!;
    const ng = (
      window as unknown as {
        ng: { getComponent(el: Element): { toastService: { show(m: string, k: string): void } } };
      }
    ).ng;
    ng.getComponent(host).toastService.show('Reduced motion toast', 'success');
  });
  const toast = page.locator('.toast', { hasText: 'Reduced motion toast' });
  await expect(toast).toBeVisible();
  await expectReduceMotionOn(page);
  await expectOnlyShortOpacity('toast', toast);
});

test('no entrance animation waits to start, so a staggered list is not held hidden', async ({
  page,
  context,
}) => {
  await routeFixtures(page);
  await fonts(page, 'dejavu');
  await openRoute(page, context, {
    id: 'deck-detail',
    path: '/deck/' + DECK,
    ready: DECK_READY,
    signedIn: true,
  });
  await expectReduceMotionOn(page);
  // An entrance keyframe with `both` fill holds its first frame (opacity 0) for its delay, so
  // a stagger of up to 600 ms hides the later tiles; under Reduce motion each starts at once.
  const { animated, waiting } = await page.evaluate(() => {
    const seconds = (v: string) => (v.endsWith('ms') ? parseFloat(v) / 1000 : parseFloat(v));
    let animated = 0;
    const waiting: string[] = [];
    for (const el of Array.from(document.querySelectorAll('*'))) {
      const style = getComputedStyle(el);
      if (style.animationName === 'none') continue;
      animated++;
      if (style.animationDelay.split(',').some((d) => seconds(d.trim()) > 0))
        waiting.push(el.tagName.toLowerCase() + '.' + String(el.className));
    }
    return { animated, waiting };
  });
  expect(animated, 'elements that carry an entrance animation').toBeGreaterThan(0);
  expect(waiting, 'elements whose animation waits before it starts').toEqual([]);
});
