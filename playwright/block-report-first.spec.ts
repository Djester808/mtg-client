import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { FORUM_POST, forumPost } from './support/forum-post';
import {
  capture,
  ctlHeight,
  expect,
  fonts,
  noCutText,
  noHorizontalScroll,
  openRoute,
  resize,
  settle,
  test,
  textScale,
} from './support/kit';

// MtgEngine#994: the block question says that the player's comments leave the reader's decks for
// everyone, and, opened from a comment, offers to report that comment first.

const OTHER = 'mono-green-mike';

async function answer(page: Page): Promise<void> {
  const post = JSON.parse(forumPost()) as { comments: unknown[] };
  post.comments = [
    {
      id: 'c1',
      authorUsername: OTHER,
      content: 'Orb into Static is the whole plan.',
      createdAt: '2026-06-12T19:00:00Z',
      updatedAt: '2026-06-12T19:00:00Z',
    },
  ];
  const { profile } = JSON.parse(
    readFileSync(join(__dirname, 'fixtures', 'my-profile.json'), 'utf8'),
  ) as { profile: Record<string, unknown> };
  await page.route('**/api/preferences', (r) => r.fulfill({ json: {} }));
  await page.route(`**/api/forum/${FORUM_POST}*`, (r) => r.fulfill({ json: post }));
  await page.route(`**/api/users/${OTHER}`, (r) =>
    r.fulfill({ json: { ...profile, username: OTHER, displayName: null } }),
  );
  await page.route(`**/api/users/${OTHER}/comments**`, (r) =>
    r.fulfill({ json: { items: [], total: 0 } }),
  );
  await page.route('**/api/safety/blocks', (r) => r.fulfill({ json: [] }));
}

test.beforeEach(({}, info) => {
  test.skip(!['se-375', 'desktop-1280'].includes(info.project.name), 'one phone and one desktop');
});

test('the block question from a comment: report first, Escape steps back, Back leaves', async ({
  page,
  context,
}, info) => {
  const touch = !!info.project.use.hasTouch;
  const width = page.viewportSize()!.width;
  await answer(page);
  await fonts(page, 'dejavu');
  // A page to go Back to.
  await openRoute(page, context, {
    id: 'settings',
    path: '/settings',
    ready: 'app-settings',
    signedIn: true,
  });
  await page.evaluate((path) => {
    history.pushState({}, '', path);
    dispatchEvent(new PopStateEvent('popstate'));
  }, `/forum/${FORUM_POST}`);

  const trigger = page.locator('.comment-menu .content-menu-btn');
  const question = page.getByRole('alertdialog');
  const report = page.getByRole('dialog', { name: 'Report comment' });
  const link = question.getByRole('button', { name: 'Report this comment first' });
  const cancel = question.getByRole('button', { name: 'Cancel' });
  const block = question.getByRole('button', { name: 'Block' });
  // The post has arrived and stopped moving before its menu is opened.
  await expect(trigger).toBeVisible();
  await page.waitForLoadState('networkidle');
  await settle(page);
  const ask = async () => {
    await trigger.click();
    await page.getByRole('menuitem', { name: `Block ${OTHER}` }).click();
    await settle(page);
  };

  for (const scale of width < 640 ? ([1, 2] as const) : ([1] as const)) {
    await textScale(page, scale);
    await ask();
    await expect(question).toContainText("They can't comment on your decks");
    await expect(question).toContainText('their comments there are hidden from everyone');
    await expect(cancel).toBeFocused();
    // MtgEngine#1084: three controls, one a link; a click on the words keeps focus among them.
    await question.locator('.confirm-lead').first().click();
    for (const next of [block, cancel, link, block]) {
      await page.keyboard.press('Shift+Tab');
      await expect(next, 'Shift+Tab after a click on the words').toBeFocused();
    }
    await question.locator('.confirm-lead').first().click();
    for (const next of [link, cancel, block, link]) {
      await page.keyboard.press('Tab');
      await expect(next, 'Tab after a click on the words').toBeFocused();
    }
    await cancel.focus();
    await noHorizontalScroll(page, `${scale}x`);
    await noCutText(page, '.confirm-modal', { where: `${scale}x` });
    await capture(page, `block-comment-${width}-${scale}x`);
    // Its words start on the message's left edge, and it is a full control to hit.
    const edges = await question.evaluate((el) => {
      const left = (selector: string) => {
        const range = document.createRange();
        range.selectNodeContents(el.querySelector(selector)!);
        return range.getBoundingClientRect().left;
      };
      return { lead: left('.confirm-lead'), link: left('.confirm-link') };
    });
    expect(Math.abs(edges.link - edges.lead), `left edges at ${scale}x`).toBeLessThanOrEqual(1);
    if (scale === 1)
      expect((await link.boundingBox())!.height).toBeCloseTo(ctlHeight(touch, width), 0);
    await page.keyboard.press('Escape');
    await expect(question).toHaveCount(0);
    await expect(trigger).toBeFocused();
  }
  await textScale(page, 1);

  await ask();
  await link.click();
  await settle(page);
  await expect(question).toHaveCount(0);
  await expect(report).toBeVisible();
  await expect(report.locator('.report-subject')).toHaveText(OTHER);
  await capture(page, `block-report-first-${width}`);
  await page.keyboard.press('Escape');
  await expect(report).toHaveCount(0);
  await expect(link).toBeFocused();
  await settle(page);
  await capture(page, `block-back-on-question-${width}`);
  await page.keyboard.press('Escape');
  await expect(question).toHaveCount(0);
  await expect(trigger).toBeFocused();

  await ask();
  await page.goBack();
  await expect(page).toHaveURL(/\/settings$/);
  await expect(page.locator('.confirm-overlay')).toHaveCount(0);
});

const SIZES = [
  { width: 375, height: 667 },
  { width: 320, height: 568 },
  { width: 667, height: 375 },
  { width: 1280, height: 800 },
];

test('the block question arrives with its answers on screen at every size', async ({
  page,
  context,
}) => {
  // Four sizes at two text sizes.
  test.setTimeout(90_000);
  await answer(page);
  await fonts(page, 'dejavu');
  await openRoute(page, context, {
    id: 'forum-post',
    path: `/forum/${FORUM_POST}`,
    ready: '.comment-menu .content-menu-btn',
    signedIn: true,
  });
  await page.waitForLoadState('networkidle');
  const question = page.getByRole('alertdialog');
  const cancel = question.getByRole('button', { name: 'Cancel' });
  const block = question.getByRole('button', { name: 'Block' });
  const link = question.getByRole('button', { name: 'Report this comment first' });

  for (const size of SIZES) {
    for (const scale of [1, 2] as const) {
      const at = `${size.width}x${size.height} at ${scale}x`;
      await resize(page, size);
      await textScale(page, scale);
      await settle(page);
      await page.locator('.comment-menu .content-menu-btn').click();
      await page.getByRole('menuitem', { name: `Block ${OTHER}` }).click();
      await settle(page);
      await capture(page, `arrive-${size.width}x${size.height}-${scale}x`);
      await expect(cancel, at).toBeFocused();
      await expect.soft(cancel, `Cancel, ${at}`).toBeInViewport({ ratio: 1 });
      await expect.soft(block, `Block, ${at}`).toBeInViewport({ ratio: 1 });
      const shown = await question.evaluate((el) => {
        const box = el.querySelector('.confirm-body')!.getBoundingClientRect();
        const top = Math.max(box.top, 0);
        const bottom = Math.min(box.bottom, innerHeight);
        let lines = 0;
        for (const p of Array.from(el.querySelectorAll('.confirm-lead'))) {
          const range = document.createRange();
          range.selectNodeContents(p);
          for (const r of Array.from(range.getClientRects()))
            if (r.top >= top - 1 && r.bottom <= bottom + 1) lines++;
        }
        const a = el.querySelector('.confirm-link')!.getBoundingClientRect();
        return {
          lines,
          linkWhole: a.top >= top - 1 && a.bottom <= bottom + 1,
          fades: el.querySelector('.confirm-body')!.classList.contains('can-scroll-down'),
        };
      });
      expect.soft(shown.lines, `lines of text, ${at}`).toBeGreaterThanOrEqual(3);
      expect.soft(shown.linkWhole || shown.fades, `link seen or cut off, ${at}`).toBe(true);
      // Back from the report dialog, the link has focus and is on screen.
      await link.click();
      await page.keyboard.press('Escape');
      await expect(link, at).toBeFocused();
      await settle(page);
      await expect.soft(link, `focused link, ${at}`).toBeInViewport({ ratio: 1 });
      await page.keyboard.press('Escape');
      await expect(question).toHaveCount(0);
    }
  }
});

test('the block question from a profile gives the advice with no report button', async ({
  page,
  context,
}) => {
  const width = page.viewportSize()!.width;
  await answer(page);
  await fonts(page, 'dejavu');
  await openRoute(page, context, {
    id: 'profile',
    path: `/u/${OTHER}`,
    ready: '.up-menu .content-menu-btn',
    signedIn: true,
  });
  for (const scale of width < 640 ? ([1, 2] as const) : ([1] as const)) {
    await textScale(page, scale);
    await page.locator('.up-menu .content-menu-btn').click();
    await page.getByRole('menuitem', { name: `Block ${OTHER}` }).click();
    await settle(page);
    const question = page.getByRole('alertdialog');
    await expect(question).toContainText('Report a comment of theirs first');
    await expect(question.locator('.confirm-link')).toHaveCount(0);
    await noCutText(page, '.confirm-modal', { where: `${scale}x` });
    await capture(page, `block-profile-${width}-${scale}x`);
    await page.keyboard.press('Escape');
    await expect(question).toHaveCount(0);
  }
});

test('the account page and a blocked profile say it in short', async ({ page, context }) => {
  const width = page.viewportSize()!.width;
  await answer(page);
  const blocked = [{ username: OTHER, blockedAt: '2026-06-01T00:00:00Z' }];
  await page.route('**/api/safety/blocks', (r) => r.fulfill({ json: blocked }));
  await page.route('**/api/safety/hidden', (r) => r.fulfill({ json: [] }));
  await page.route('**/api/account/sessions', (r) => r.fulfill({ json: [] }));
  await page.route('**/api/account/deck-privacy', (r) =>
    r.fulfill({ json: { hideProfileDecks: false } }),
  );
  await fonts(page, 'dejavu');
  await openRoute(page, context, {
    id: 'security',
    path: '/account/security',
    ready: '.safety-row',
    signedIn: true,
  });
  const safety = page.locator('section[aria-labelledby="account-safety-heading"]');
  await expect(safety).toContainText('Their comments leave your decks for everyone');
  await safety.scrollIntoViewIfNeeded();
  await noHorizontalScroll(page, 'account');
  await capture(page, `account-safety-${width}`, safety);

  await page.goto(`/u/${OTHER}`);
  await page.locator('.intro-skip').press('Enter');
  await expect(page.locator('.brand-intro')).toHaveCount(0);
  const line = page.locator('.up-blocked');
  await expect(line).toContainText('their comments are off your decks for everyone');
  await noHorizontalScroll(page, 'profile');
  await capture(page, `profile-blocked-${width}`);
});
