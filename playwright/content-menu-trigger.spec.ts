import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { FORUM_POST, forumPost } from './support/forum-post';
import {
  capture,
  ctlHeight,
  expect,
  fonts,
  noClippedControls,
  noHorizontalScroll,
  openRoute,
  settle,
  sweep,
  test,
  type SweepStep,
} from './support/kit';

// MtgEngine#732: the More menu's trigger (`app-content-menu`) was a fixed 44 x 44 everywhere, so
// with a mouse it stood 8 px taller than the 36 px buttons beside it. It is now the `--ctl-h`
// square, 36 px with a mouse and 44 px on touch and below the 640 px phone breakpoint, on each
// page that draws it. The forum post's header row is measured in forum-post-more-row.spec.ts;
// this spec takes the other two: a comment's header and a player's profile.

const json = (body: string) => ({ contentType: 'application/json', body });
const OTHER = 'mono-green-mike';
const SIZES = [320, 375, 1280];

async function expectCtlSquare(trigger: Locator, want: number, where: string) {
  const box = (await trigger.boundingBox())!;
  expect(box.width, `More width at ${where}`).toBeCloseTo(want, 1);
  expect(box.height, `More height at ${where}`).toBeCloseTo(want, 1);
  return box;
}

/** The ring a keyboard user sees on the trigger, in every colour mode. */
async function expectFocusRing(page: Page, trigger: Locator, where: string) {
  await page.keyboard.press('Shift');
  await trigger.focus();
  const ring = await trigger.evaluate((el) => {
    const s = getComputedStyle(el);
    return { visible: el.matches(':focus-visible'), style: s.outlineStyle, width: s.outlineWidth };
  });
  expect(ring.visible, `focus-visible at ${where}`).toBe(true);
  expect(ring.style, `focus ring at ${where}`).not.toBe('none');
  expect(parseFloat(ring.width), `focus ring width at ${where}`).toBeGreaterThanOrEqual(2);
  await trigger.blur();
}

const fill = (trigger: Locator) => trigger.evaluate((el) => getComputedStyle(el).backgroundColor);

/**
 * The trigger stays lit while its menu is open, and goes back when Escape closes it. A tap must
 * not leave it lit: a touch screen has no hover to end. The mouse is moved off it, so hover is
 * not what lights it. Forced colours replaces every fill with the system's, so there it shows
 * nothing but the open menu.
 */
async function expectLitWhileOpen(page: Page, trigger: Locator, touch: boolean, where: string) {
  const forced = await page.evaluate(() => matchMedia('(forced-colors: active)').matches);
  const rest = await fill(trigger);
  if (touch) await trigger.tap();
  else {
    await trigger.click();
    await page.mouse.move(0, 0);
  }
  await expect(page.getByRole('menu')).toBeVisible();
  await settle(page);
  await capture(page, `open-${where.replace(/\W+/g, '-')}`);
  if (!forced) expect(await fill(trigger), `More's fill while open at ${where}`).not.toBe(rest);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await settle(page);
  expect(await fill(trigger), `More's fill once closed at ${where}`).toBe(rest);
}

const comment = (id: string, authorUsername: string) => ({
  id,
  authorUsername,
  content: 'Orb into Static is the whole plan.',
  createdAt: '2026-06-12T19:00:00Z',
  updatedAt: '2026-06-12T19:00:00Z',
});

test("a comment by someone else: More is the control height, on the time's line, ending where your own Delete does", async ({
  page,
  context,
}, info) => {
  const touch = !!info.project.use.hasTouch;
  const post = JSON.parse(forumPost()) as { comments: unknown[] };
  // Yours first (inline Edit and Delete, MtgEngine#733), then one with the More menu.
  post.comments = [comment('c1', 'fixture-planeswalker'), comment('c2', OTHER)];
  await page.route('**/api/preferences', (r) => r.fulfill(json('{}')));
  await page.route(`**/api/forum/${FORUM_POST}*`, (r) => r.fulfill(json(JSON.stringify(post))));
  await fonts(page, 'dejavu');
  await openRoute(page, context, {
    id: 'forum-post',
    path: `/forum/${FORUM_POST}`,
    ready: '.comment-menu .content-menu-btn',
    signedIn: true,
  });
  const own = page.locator('.comment').nth(0);
  const other = page.locator('.comment').nth(1);
  const trigger = other.locator('.comment-menu .content-menu-btn');

  await sweep(page, {
    widths: SIZES,
    scales: [1, 2],
    height: 900,
    each: async ({ width, where }: SweepStep) => {
      await other.scrollIntoViewIfNeeded();
      await capture(
        page,
        `comment-more-${where.replace(/\W+/g, '-')}`,
        page.locator('.comments-list'),
      );
      const want = ctlHeight(touch, width);
      const box = await expectCtlSquare(trigger, want, where);
      // The author's own Edit and Delete are the same control height.
      const edit = (await own.getByRole('button', { name: 'Edit' }).boundingBox())!;
      expect(edit.height, `Edit height at ${where}`).toBeCloseTo(want, 1);
      // Centred on the line it shares with the comment's time (the name's line, until a long
      // name at large text wraps it), and its right edge is the comment's, where your own
      // comment's Delete ends.
      const time = (await other.locator('.comment-time').boundingBox())!;
      expect(
        Math.abs(box.y + box.height / 2 - (time.y + time.height / 2)),
        `More centred on the time's line at ${where}`,
      ).toBeLessThanOrEqual(1);
      const card = (await other.boundingBox())!;
      const del = (await own.getByRole('button', { name: 'Delete' }).boundingBox())!;
      expect(box.x + box.width, `More's right edge at ${where}`).toBeCloseTo(
        card.x + card.width,
        0,
      );
      expect(box.x + box.width, `More ends where Delete does at ${where}`).toBeCloseTo(
        del.x + del.width,
        0,
      );
      await noClippedControls(page, '.comments-list', { where });
      await noHorizontalScroll(page, where);
    },
  });
  await expectFocusRing(page, trigger, 'a comment');
  await expectLitWhileOpen(page, trigger, touch, 'a comment');
});

test("a player's profile: More is the control height, at the top of the hero, inside it", async ({
  page,
  context,
}, info) => {
  const touch = !!info.project.use.hasTouch;
  const { profile } = JSON.parse(
    readFileSync(join(__dirname, 'fixtures', 'my-profile.json'), 'utf8'),
  ) as { profile: Record<string, unknown> };
  await page.route('**/api/preferences', (r) => r.fulfill(json('{}')));
  await page.route(`**/api/users/${OTHER}`, (r) =>
    r.fulfill({ json: { ...profile, username: OTHER, displayName: null } }),
  );
  await page.route(`**/api/users/${OTHER}/comments**`, (r) =>
    r.fulfill({ json: { items: [], total: 0 } }),
  );
  await page.route('**/api/safety/blocks', (r) => r.fulfill({ json: [] }));
  await fonts(page, 'dejavu');
  await openRoute(page, context, {
    id: 'profile',
    path: `/u/${OTHER}`,
    ready: '.up-menu .content-menu-btn',
    signedIn: true,
  });
  const trigger = page.locator('.up-menu .content-menu-btn');

  await sweep(page, {
    widths: SIZES,
    scales: [1, 2],
    height: 900,
    each: async ({ width, where }: SweepStep) => {
      await capture(page, `profile-more-${where.replace(/\W+/g, '-')}`, page.locator('.up-hero'));
      const box = await expectCtlSquare(trigger, ctlHeight(touch, width), where);
      const hero = (await page.locator('.up-hero').boundingBox())!;
      expect(
        Math.abs(box.y - hero.y),
        `More at the top of the hero at ${where}`,
      ).toBeLessThanOrEqual(1);
      expect(box.x + box.width, `More inside the hero at ${where}`).toBeLessThanOrEqual(
        hero.x + hero.width + 0.5,
      );
      await noClippedControls(page, '.up-hero', { where });
      // The hero itself stays on the screen. (The tab row under it is wider than a 320 px
      // screen at 200% text, before and after this change: MtgEngine#738.)
      expect(hero.x + hero.width, `the hero inside the screen at ${where}`).toBeLessThanOrEqual(
        width,
      );
    },
  });
  await expectFocusRing(page, trigger, 'a profile');
  await expectLitWhileOpen(page, trigger, touch, 'a profile');
});
