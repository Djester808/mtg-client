import type { BrowserContext, CDPSession, Page } from '@playwright/test';
import { expect, fonts, openRoute, routeFixtures, settle, test } from './support/kit';

// MtgEngine#645: the deck's side drawer (Stats and Commander) opened by animating `width` from
// 0 to 300 px. Every frame laid its header and body out again at the drawer's current width,
// so the body wrapped into a column a few px wide and the close button sat outside the drawer,
// past the screen's edge. The drawer now keeps its open width and slides on `transform`; the
// board beside it resizes once. Each claim is measured on every frame of a transition slowed
// through CDP `Animation.setPlaybackRate`, in DejaVu Sans (the face CI draws).

const DECK = 'd0000000-0000-4000-8000-000000000103';
/** 300 ms of transition takes 3 s of wall time, so a rAF loop sees about 180 frames of it. */
const SLOW = 0.1;
/** At or above this width the drawer is a column beside the board; below it, a phone sheet. */
const BP_NAV = 900;

const TABS = [
  { name: 'Stats', open: '.tool-btn[title="Stats"]' },
  { name: 'Commander', open: '.tool-btn--cmdr' },
] as const;

interface Frame {
  /** The drawer's border box, transform included. */
  drawer: { left: number; right: number; width: number };
  close: { left: number; right: number; top: number; bottom: number };
  header: { top: number; bottom: number };
  /** The drawer's layout width, transform excluded: what the board beside it gives up. */
  layoutWidth: number;
  /** The body's content height: it changes when the text rewraps at another width. */
  bodyHeight: number;
  /** Every property a running transition in the drawer interpolates (duration over 0). */
  tweened: string[];
  /** The longest of those durations, in ms of animation time. */
  longest: number;
}

async function openDeck(page: Page, context: BrowserContext): Promise<CDPSession> {
  await routeFixtures(page);
  await fonts(page, 'dejavu');
  await openRoute(page, context, {
    id: 'deck-detail',
    path: '/deck/' + DECK,
    ready: '.tool-btn',
    signedIn: true,
  });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Animation.enable');
  return cdp;
}

/**
 * Clicks `selector` in the page (null: reads the drawer as it is) and records the drawer on
 * every animation frame until nothing in it is running. The click is in the same task as the
 * first frame request, so no frame of the transition is missed.
 */
function framesOf(page: Page, selector: string | null): Promise<Frame[]> {
  return page.evaluate(async (sel) => {
    const drawer = document.querySelector<HTMLElement>('app-deck-detail .side-panel')!;
    const box = (el: Element) => el.getBoundingClientRect();
    const read = (): Frame => {
      const d = box(drawer);
      const c = box(drawer.querySelector('.side-panel-close')!);
      const h = box(drawer.querySelector('.side-panel-header')!);
      const body = drawer.querySelector<HTMLElement>('.side-panel-body');
      // The drawer's own motion. What its content plays as it appears (the Stats bars growing
      // in) is that content's, and runs the same whatever the drawer does.
      const running = drawer
        .getAnimations()
        .filter((a) => a.playState === 'running')
        .map((a) => ({
          prop: (a as CSSTransition).transitionProperty ?? (a as CSSAnimation).animationName,
          ms: Number(a.effect!.getComputedTiming().duration),
        }))
        .filter((a) => a.ms > 0);
      return {
        drawer: { left: d.left, right: d.right, width: d.width },
        close: { left: c.left, right: c.right, top: c.top, bottom: c.bottom },
        header: { top: h.top, bottom: h.bottom },
        layoutWidth: drawer.offsetWidth,
        bodyHeight: body ? body.scrollHeight : 0,
        tweened: running.map((a) => a.prop),
        longest: Math.max(0, ...running.map((a) => a.ms)),
      };
    };
    const frame = () => new Promise((r) => requestAnimationFrame(r));
    if (sel) document.querySelector<HTMLElement>(sel)!.click();
    const frames: Frame[] = [];
    // Two frames for the class change to reach the style, then until the drawer is still.
    for (let i = 0; i < 2; i++) {
      await frame();
      frames.push(read());
    }
    const deadline = performance.now() + 10_000;
    while (performance.now() < deadline) {
      await frame();
      frames.push(read());
      const busy = drawer.getAnimations().some((a) => a.playState === 'running' || a.pending);
      if (!busy) break;
    }
    return frames;
  }, selector);
}

/** Opens the drawer at full speed, reads it at rest, and closes it again. */
async function openAtRest(page: Page, open: string): Promise<Frame> {
  const drawer = page.locator('app-deck-detail .side-panel');
  await page.locator(open).click();
  await settle(drawer);
  const rest = (await framesOf(page, null)).at(-1)!;
  await page.locator('app-deck-detail .side-panel-close').click();
  await settle(drawer);
  return rest;
}

const slow = (cdp: CDPSession, rate: number) =>
  cdp.send('Animation.setPlaybackRate', { playbackRate: rate });

test.describe('the deck side drawer beside the board', () => {
  test.beforeEach(({}, info) => {
    test.skip((info.project.use.viewport?.width ?? 0) < BP_NAV, 'a phone opens a sheet');
  });

  for (const tab of TABS)
    test(`${tab.name}: the drawer slides in at its open width, its close button inside it on every frame`, async ({
      page,
      context,
    }) => {
      const cdp = await openDeck(page, context);
      // The open layout, measured once at rest: the width and body height every frame keeps.
      const rest = await openAtRest(page, tab.open);

      await slow(cdp, SLOW);
      const frames = await framesOf(page, tab.open);
      await slow(cdp, 1);
      const moving = frames.filter((f) => f.drawer.left > rest.drawer.left + 0.5);
      expect(moving.length, 'frames where the drawer is still sliding in').toBeGreaterThan(20);

      const off: string[] = [];
      for (const [i, f] of frames.entries()) {
        const at = `frame ${i} (drawer ${f.drawer.left.toFixed(1)}-${f.drawer.right.toFixed(1)})`;
        if (Math.abs(f.drawer.width - rest.drawer.width) > 0.5)
          off.push(
            `${at}: drawer ${f.drawer.width.toFixed(1)} px wide, open is ${rest.drawer.width}`,
          );
        if (f.close.left < f.drawer.left - 0.5 || f.close.right > f.drawer.right + 0.5)
          off.push(`${at}: close button at ${f.close.left.toFixed(1)}-${f.close.right.toFixed(1)}`);
        if (f.close.top < f.header.top - 0.5 || f.close.bottom > f.header.bottom + 0.5)
          off.push(`${at}: close button out of the header`);
        if (Math.abs(f.bodyHeight - rest.bodyHeight) > 0.5)
          off.push(`${at}: body ${f.bodyHeight} px tall, open is ${rest.bodyHeight} (rewrapped)`);
      }
      expect(off).toEqual([]);
      // The board gave up the drawer's room once, before the slide, not a pixel per frame.
      expect(new Set(frames.map((f) => f.layoutWidth)), 'layout widths seen').toEqual(
        new Set([rest.layoutWidth]),
      );
    });

  test('opening and closing animate transform and opacity only, in 300 ms or less', async ({
    page,
    context,
  }) => {
    const cdp = await openDeck(page, context);
    await slow(cdp, SLOW);
    const open = await framesOf(page, '.tool-btn[title="Stats"]');
    const close = await framesOf(page, 'app-deck-detail .side-panel-close');
    await slow(cdp, 1);
    for (const [name, frames] of [
      ['open', open],
      ['close', close],
    ] as const) {
      const props = new Set(frames.flatMap((f) => f.tweened));
      expect([...props], `${name}: properties that tween`).toEqual(['transform']);
      expect(Math.max(...frames.map((f) => f.longest)), `${name}: duration`).toBeLessThanOrEqual(
        300,
      );
    }
    // Closed, the drawer gives the board its room back and leaves the tab order.
    await expect(page.locator('app-deck-detail .side-panel')).toHaveCSS('visibility', 'hidden');
    expect(close.at(-1)!.layoutWidth, 'closed drawer width').toBe(0);
  });

  // Reduced motion is the app's Reduce motion setting, the `reduce-motion` class on the root.
  // It follows the system's setting until the user picks their own, so both ways are tried.
  for (const how of ['system setting', 'app setting'] as const)
    test(`under reduced motion (${how}) the drawer does not slide`, async ({ page, context }) => {
      if (how === 'system setting') await page.emulateMedia({ reducedMotion: 'reduce' });
      const cdp = await openDeck(page, context);
      if (how === 'app setting')
        await page.evaluate(() => document.documentElement.classList.add('reduce-motion'));
      const rest = await openAtRest(page, '.tool-btn[title="Stats"]');

      await slow(cdp, SLOW);
      const open = await framesOf(page, '.tool-btn[title="Stats"]');
      const close = await framesOf(page, 'app-deck-detail .side-panel-close');
      await slow(cdp, 1);
      for (const [name, frames] of [
        ['open', open],
        ['close', close],
      ] as const) {
        const props = frames.flatMap((f) => f.tweened).filter((p) => p !== 'opacity');
        expect(props, `${name}: properties that tween besides opacity`).toEqual([]);
      }
      // Shown, it stands where it rests from its first frame: no slide in.
      const lefts = new Set(open.filter((f) => f.layoutWidth > 0).map((f) => f.drawer.left));
      expect([...lefts], 'drawer left on every frame of the open').toEqual([rest.drawer.left]);
    });
});

test.describe('the deck side drawer on a phone', () => {
  test.beforeEach(({}, info) => {
    test.skip((info.project.use.viewport?.width ?? 0) >= BP_NAV, 'a column beside the board');
  });

  // Below 900 px the drawer is a full-screen sheet that opens and closes at once. Closing must
  // not leave a 300 px column in the page's flow while a desktop slide would play out.
  test('the sheet opens and closes at once, never as a column beside the board', async ({
    page,
    context,
  }) => {
    const cdp = await openDeck(page, context);
    await slow(cdp, SLOW);
    const open = await framesOf(page, '.tool-btn[title="Stats"]');
    const close = await framesOf(page, 'app-deck-detail .side-panel-close');
    await slow(cdp, 1);
    const sheet = open.at(-1)!;
    expect(sheet.drawer.width, 'the sheet spans the screen').toBe(page.viewportSize()!.width);
    for (const [name, frames] of [
      ['open', open],
      ['close', close],
    ] as const)
      expect(
        frames.flatMap((f) => f.tweened),
        `${name}: properties that tween`,
      ).toEqual([]);
    expect(
      close.map((f) => f.layoutWidth),
      'drawer width in the page flow on every frame after close',
    ).toEqual(close.map(() => 0));
  });
});
