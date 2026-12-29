import type { BrowserContext, CDPSession, Page } from '@playwright/test';
import deck from './fixtures/deck-detail.json';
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
/**
 * The fastest the drawer may move, in px per ms of animation time (the document timeline,
 * which SLOW scales, so it does not depend on how late a frame is drawn). It travels 300 px in
 * 300 ms: 1 px/ms on average, and `--ease-drawer` peaks at 4.2 on the close and on the reversed
 * open alike, on every run, loaded or not. The drawer is 300 px wide at every width it slides
 * at, so that peak is the same on desktop-1280 and desktop-1920. 5 leaves 19% over it and is
 * still far below a snap, which covers 100 px or more in one frame.
 */
const MAX_PX_PER_MS = 5;
/** Sub-pixel rounding between two reads. */
const STEP_SLACK_PX = 2;
/** At or above this width the drawer is a column beside the board; below it, a phone sheet. */
const BP_NAV = 900;

const TABS = [
  { name: 'Stats', open: '.deck-insights-btn' },
  { name: 'Commander', open: '.tool-btn--cmdr' },
] as const;

interface Frame {
  /** The document timeline's time when the frame was read, in ms of animation time. */
  t: number;
  /** The drawer's border box, transform included. */
  drawer: { left: number; right: number; width: number };
  close: { left: number; right: number; top: number; bottom: number };
  header: { top: number; bottom: number };
  /** The board's right edge: it moves when the drawer takes or gives back its room. */
  boardRight: number;
  /** The drawer draws (computed visibility), whether or not it is on screen. */
  shown: boolean;
  /** Focus is on something inside the drawer. */
  focusIn: boolean;
  /** The body's content height: it changes when the text rewraps at another width. */
  bodyHeight: number;
  /** Every property a running transition in the drawer interpolates (duration over 0). */
  tweened: string[];
  /** The longest of those durations, in ms of animation time. */
  longest: number;
}

async function openDeck(page: Page, context: BrowserContext): Promise<CDPSession> {
  await routeFixtures(page);
  // Only a Commander deck has a header button for the Commander drawer (MtgEngine#848).
  await page.route('**/api/decks/' + DECK, (r) =>
    r.fulfill({ json: { ...deck, format: 'commander' } }),
  );
  await fonts(page, 'dejavu');
  await openRoute(page, context, {
    id: 'deck-detail',
    path: '/deck/' + DECK,
    ready: '.deck-more-btn',
    signedIn: true,
  });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Animation.enable');
  return cdp;
}

/**
 * Clicks `selector` in the page (null: reads the drawer as it is) and records the drawer on
 * every animation frame until nothing in it is running. The click is in the same task as the
 * first frame request, so no frame of the transition is missed. With `then`, the second
 * click lands on the first frame the drawer's left edge reaches `then.left`, in the middle of
 * the first transition whatever the frame rate.
 */
function framesOf(
  page: Page,
  selector: string | null,
  then?: { left: number; click: string },
): Promise<Frame[]> {
  return page.evaluate(
    async ([sel, then]) => {
      const drawer = document.querySelector<HTMLElement>('app-deck-detail .side-panel')!;
      const board = document.querySelector<HTMLElement>('app-deck-detail .groups-area')!;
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
          t: Number(document.timeline.currentTime),
          drawer: { left: d.left, right: d.right, width: d.width },
          close: { left: c.left, right: c.right, top: c.top, bottom: c.bottom },
          header: { top: h.top, bottom: h.bottom },
          boardRight: board.getBoundingClientRect().right,
          shown: getComputedStyle(drawer).visibility === 'visible',
          focusIn: drawer.contains(document.activeElement),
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
      let turned = -1;
      for (;;) {
        if (performance.now() > deadline) throw new Error('the drawer still moves after 10 s');
        if (then && turned < 0 && frames.at(-1)!.drawer.left >= then.left) {
          turned = frames.length;
          document.querySelector<HTMLElement>(then.click)!.click();
          // Read again in the same task: no animation time has passed since the last read, so
          // the drawer must stand where it was. This catches a snap to the open or closed
          // position however late the next frame comes (MtgEngine#688).
          if (!drawer.classList.contains('is-open'))
            throw new Error('the second click did not open the drawer in its own task');
          frames.push(read());
        }
        await frame();
        frames.push(read());
        const busy = drawer.getAnimations().some((a) => a.playState === 'running' || a.pending);
        if (!busy) break;
      }
      if (then && turned < 0) throw new Error(`the drawer never reached x ${then.left}`);
      return frames;
    },
    [selector, then ?? null] as const,
  );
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
      expect(new Set(frames.map((f) => f.boardRight)), 'board right edges seen').toEqual(
        new Set([rest.boardRight]),
      );
    });

  // The close is the open played back, and the board takes its room back as it starts: no
  // empty column is left beside the board while the drawer slides away, and nothing moves
  // once it has gone.
  test('closing gives the board its room back on the click and slides out over it', async ({
    page,
    context,
  }) => {
    const cdp = await openDeck(page, context);
    const full = await page.evaluate(
      () => document.querySelector('app-deck-detail .groups-area')!.getBoundingClientRect().right,
    );
    const rest = await openAtRest(page, '.deck-insights-btn');
    expect(rest.boardRight, 'open, the board gives the drawer its room').toBe(
      full - rest.drawer.width,
    );
    await page.locator('.deck-insights-btn').click();
    await settle(page.locator('app-deck-detail .side-panel'));

    await slow(cdp, SLOW);
    const close = await framesOf(page, 'app-deck-detail .side-panel-close');
    await slow(cdp, 1);
    expect(
      close.filter((f) => f.shown && f.drawer.left < full - 0.5).length,
      'frames where the drawer is still sliding out',
    ).toBeGreaterThan(20);
    expect(new Set(close.map((f) => f.boardRight)), 'board right edges seen').toEqual(
      new Set([full]),
    );
    // Its right edge stays on the screen's while it leaves: the slide, not a shrink.
    const lefts = close.map((f) => f.drawer.left);
    expect(lefts, 'the drawer only moves right').toEqual([...lefts].sort((a, b) => a - b));
    expect(close.at(-1)!.shown, 'closed, the drawer is hidden').toBe(false);
  });

  // Re-opening while it slides out turns the drawer round where it is: no frame jumps to the
  // closed or the open position, and it never disappears on the way.
  test('opening mid-close reverses the slide from where the drawer is', async ({
    page,
    context,
  }) => {
    const cdp = await openDeck(page, context);
    const rest = await openAtRest(page, '.deck-insights-btn');
    await page.locator('.deck-insights-btn').click();
    await settle(page.locator('app-deck-detail .side-panel'));

    await slow(cdp, SLOW);
    // Re-open once the drawer is half way out.
    const half = rest.drawer.left + rest.drawer.width / 2;
    const frames = await framesOf(page, 'app-deck-detail .side-panel-close', {
      left: half,
      click: '.deck-insights-btn',
    });
    await slow(cdp, 1);
    const far = Math.max(...frames.map((f) => f.drawer.left));
    expect(far, 'the drawer turned round part way out').toBeLessThan(rest.drawer.right - 10);
    expect(
      frames.every((f) => f.shown),
      'drawn on every frame',
    ).toBe(true);
    // Each move is judged against the animation time that passed since the last read, not the
    // frame index: under load a frame comes late and covers more of the slide without the
    // drawer jumping (MtgEngine#688). A snap to the closed or open position moves far more
    // than that time allows, and the read taken in the click's own task, with no time passed,
    // allows only the slack.
    const tooFast = frames.slice(1).flatMap((f, i) => {
      const step = Math.abs(f.drawer.left - frames[i].drawer.left);
      const allowed = (f.t - frames[i].t) * MAX_PX_PER_MS + STEP_SLACK_PX;
      return step > allowed ? [{ frame: i + 1, step, allowed }] : [];
    });
    expect(
      tooFast,
      'moves between two frames beyond what the elapsed animation time allows (px)',
    ).toEqual([]);
    expect(frames.at(-1)!.drawer.left, 'at rest again').toBe(rest.drawer.left);
    expect(frames.at(-1)!.boardRight, 'the board beside it again').toBe(rest.boardRight);
  });

  // A closing drawer is still drawn for 300 ms. Focus must not stay in it or get back into it
  // with Tab while it leaves.
  test('focus leaves the drawer on close and Tab cannot reach it while it slides out', async ({
    page,
    context,
  }) => {
    const cdp = await openDeck(page, context);
    await page.locator('.deck-insights-btn').click();
    const drawer = page.locator('app-deck-detail .side-panel');
    await settle(drawer);
    await page.locator('app-deck-detail .side-panel-close').focus();

    await slow(cdp, SLOW);
    await page.keyboard.press('Enter');
    const seen: { shown: string; inDrawer: boolean }[] = [];
    for (const key of ['', 'Shift+Tab', 'Tab', 'Tab', 'Tab']) {
      if (key) await page.keyboard.press(key);
      seen.push(
        await drawer.evaluate((d) => ({
          shown: getComputedStyle(d).visibility,
          inDrawer: d.contains(document.activeElement),
        })),
      );
    }
    await slow(cdp, 1);
    expect(seen[seen.length - 1].shown, 'the drawer was still drawn on the last key').toBe(
      'visible',
    );
    expect(
      seen.map((s) => s.inDrawer),
      'focus in the drawer after each key',
    ).toEqual(seen.map(() => false));
  });

  test('opening and closing animate transform and opacity only, in 300 ms or less', async ({
    page,
    context,
  }) => {
    const cdp = await openDeck(page, context);
    await slow(cdp, SLOW);
    const open = await framesOf(page, '.deck-insights-btn');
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
    // Closed, the drawer leaves the tab order.
    await expect(page.locator('app-deck-detail .side-panel')).toHaveCSS('visibility', 'hidden');
  });

  // Reduced motion is the app's Reduce motion setting, the `reduce-motion` class on the root.
  // It follows the system's setting until the user picks their own, so both ways are tried.
  for (const how of ['system setting', 'app setting'] as const)
    test(`under reduced motion (${how}) the drawer does not slide`, async ({ page, context }) => {
      if (how === 'system setting') await page.emulateMedia({ reducedMotion: 'reduce' });
      const cdp = await openDeck(page, context);
      if (how === 'app setting')
        await page.evaluate(() => document.documentElement.classList.add('reduce-motion'));
      const rest = await openAtRest(page, '.deck-insights-btn');

      await slow(cdp, SLOW);
      const open = await framesOf(page, '.deck-insights-btn');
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
      const lefts = new Set(open.filter((f) => f.shown).map((f) => f.drawer.left));
      expect([...lefts], 'drawer left on every frame of the open').toEqual([rest.drawer.left]);
    });
});

test.describe('the deck side drawer on a phone', () => {
  test.beforeEach(({}, info) => {
    test.skip((info.project.use.viewport?.width ?? 0) >= BP_NAV, 'a column beside the board');
  });

  // Below 900 px the drawer is a full-screen sheet that opens and closes at once. Closing must
  // not leave a 300 px column beside the board while a desktop slide would play out.
  test('the sheet opens and closes at once, never as a column beside the board', async ({
    page,
    context,
  }) => {
    const cdp = await openDeck(page, context);
    await slow(cdp, SLOW);
    const open = await framesOf(page, '.deck-insights-btn');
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
    const full = page.viewportSize()!.width;
    expect(
      close.map((f) => f.boardRight),
      'board right edge on every frame after close',
    ).toEqual(close.map(() => full));
    expect(
      close.map((f) => f.shown),
      'drawer drawn on a frame after close',
    ).toEqual(close.map(() => false));
  });
});
