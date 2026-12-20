import { expect, test, type Locator, type Page } from '@playwright/test';
import { openFirstCard } from './support/open-card-modal';

// MtgEngine#463: the card modal's printings are reachable and usable from the keyboard, and
// no chip is cut off at a phone's width, at large text or in a wider font.

/** Twelve printings of the fixture card: the owned one first, the fourth double-faced. */
const twelve = (own: Record<string, unknown>) =>
  Array.from({ length: 12 }, (_, i) =>
    i === 0
      ? own
      : {
          ...own,
          scryfallId: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
          setCode: ['m21', 'plst', 'sld', 'mh3'][i % 4],
          setName: `Fixture Set ${i}`,
          collectorNumber: String(100 + i),
          imageUriNormalBack: i === 3 ? own['imageUriNormal'] : null,
        },
  );

// At a 375 px tall touch phone the collection page has no card to open (MtgEngine#534), so
// the keyboard tests cannot reach a modal there. The edge test covers the phone widths.
test.skip(
  ({ hasTouch, viewport }) => hasTouch && (viewport?.height ?? 0) < 400,
  'MtgEngine#534: no card on the collection page at a landscape phone',
);

const strip = (page: Page) => page.locator('app-card-printings');
/** The printings themselves ("PLST #101, Fixture Set 1"), not their flips ("Flip MH3 #103"). */
const chips = (page: Page) =>
  strip(page).getByRole('list', { name: 'Printings' }).getByRole('button', { name: /,/ });
const isFocused = (l: Locator) => l.evaluate((el) => el === document.activeElement);

async function tabTo(page: Page, target: Locator, limit = 80) {
  for (let i = 0; i < limit; i++) {
    if (await isFocused(target)) return;
    await page.keyboard.press('Tab');
  }
  throw new Error('Tab never reached the target');
}

test('Tab reaches the printings, Enter and Space view one, and the viewed one is current', async ({
  page,
  context,
}) => {
  await openFirstCard(page, context, 'collection', twelve);
  const first = chips(page).first();
  await expect(first).toHaveAttribute('aria-current', 'true');
  const scrollBefore = await page.evaluate(() => document.scrollingElement!.scrollTop);

  await tabTo(page, first);
  // Visible focus: the shared ring, and the chip scrolled into its scroller's view.
  expect(await first.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe('solid');
  const inView = await first.evaluate((el) => {
    const r = el.getBoundingClientRect();
    let p = el.parentElement;
    while (p && !/(auto|scroll)/.test(getComputedStyle(p).overflowY)) p = p.parentElement;
    const s = (p ?? document.documentElement).getBoundingClientRect();
    return r.top >= s.top - 1 && r.bottom <= s.bottom + 1 && r.bottom <= innerHeight + 1;
  });
  expect(inView, 'focused chip in its scroller and on screen').toBe(true);
  expect(await page.evaluate(() => document.scrollingElement!.scrollTop), 'page unmoved').toBe(
    scrollBefore,
  );

  const second = chips(page).nth(1);
  await tabTo(page, second);
  await page.keyboard.press('Enter');
  await expect(second).toHaveAttribute('aria-current', 'true');
  await expect(first).not.toHaveAttribute('aria-current', /.*/);
  await expect(second).toHaveAccessibleName(/^PLST #101, Fixture Set 1$/);

  // Every printing a page shows is one Tab away, then Space views it.
  const count = await chips(page).count();
  const last = chips(page).nth(count - 1);
  await tabTo(page, last, count + 4);
  await page.keyboard.press(' ');
  await expect(last).toHaveAttribute('aria-current', 'true');
});

test('a double-faced printing has its own named flip, outside the chip', async ({
  page,
  context,
  hasTouch,
}) => {
  await openFirstCard(page, context, 'collection', twelve);
  const next = strip(page).getByRole('button', { name: 'Next printings' });
  // The fourth printing is double-faced; bring its page in from the keyboard.
  const flip = strip(page).getByRole('button', { name: 'Flip MH3 #103' });
  for (let i = 0; i < 4 && !(await flip.count()); i++) await next.press('Enter');
  await expect(flip).toHaveAttribute('aria-pressed', 'false');
  // A control's size, not the 24 px badge's: 36 px with a mouse, 44 px on touch. Every
  // corner of that box is the flip's, not the chip's under it.
  await flip.scrollIntoViewIfNeeded();
  const box = await flip.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const ours = [
      [r.left + 1, r.top + 1],
      [r.right - 1, r.top + 1],
      [r.left + 1, r.bottom - 1],
      [r.right - 1, r.bottom - 1],
    ].every(([x, y]) => el.contains(document.elementFromPoint(x, y)));
    return { side: Math.min(r.width, r.height), ours };
  });
  expect(box.side, 'flip target side').toBeGreaterThanOrEqual(hasTouch ? 44 : 36);
  expect(box.ours, 'the whole target hits the flip').toBe(true);
  await flip.press('Enter');
  await expect(flip).toHaveAttribute('aria-pressed', 'true');
  await expect(strip(page).locator('[aria-current="true"]')).toHaveAccessibleName(/^MH3 #103,/);
  expect(
    await flip.evaluate((el) => el.parentElement!.closest('button') === null),
    'the flip is not inside a chip button',
  ).toBe(true);
});

test('an arrow at the end of the list keeps focus and says why it does nothing', async ({
  page,
  context,
}) => {
  await openFirstCard(page, context, 'collection', twelve);
  const next = strip(page).getByRole('button', { name: 'Next printings' });
  await next.focus();
  for (let i = 0; i < 12; i++) await page.keyboard.press('Enter');
  await expect(next).toHaveAttribute('aria-disabled', 'true');
  await expect(next).toHaveAttribute('title', 'Showing the last printings');
  expect(await isFocused(next), 'focus stays on the spent arrow').toBe(true);
  await expect(strip(page).locator('.carousel-page-label')).toHaveText(/–12 of 12/);
});

for (const width of [320, 375, 414]) {
  test(`no printing is cut off at ${width} px, at 100 and 200 % text, in either font`, async ({
    page,
    context,
  }, info) => {
    test.skip(info.project.name !== 'se-375', 'One phone drives the three widths');
    await page.setViewportSize({ width, height: 800 });
    await openFirstCard(page, context, 'collection', twelve);
    for (const font of [null, '"DejaVu Sans"']) {
      for (const scale of ['1', '2']) {
        await page.evaluate(
          ([f, s]) => {
            const root = document.documentElement.style;
            if (f) root.setProperty('--font-body', f);
            root.setProperty('--text-scale', s!);
          },
          [font, scale],
        );
        await page.evaluate(() => document.fonts.ready);
        // The page size follows a measurement, a frame after the text changed.
        await expect
          .poll(
            async () => {
              // Each chip inside the row that holds it (which clipped them), the window and the screen.
              const boxes = await strip(page)
                .locator('.modal-printing-chip')
                .evaluateAll((items) => {
                  const list = items[0].parentElement!.getBoundingClientRect();
                  const modal = document.querySelector('.card-modal')!.getBoundingClientRect();
                  return items.map((b) => {
                    const r = b.getBoundingClientRect();
                    return Math.max(
                      list.left - r.left,
                      r.right - list.right,
                      modal.left - r.left,
                      r.right - modal.right,
                      -r.left,
                      r.right - innerWidth,
                    );
                  });
                });
              return Math.max(...boxes);
            },
            `chips past an edge, font ${font ?? 'default'}, text ${scale}`,
          )
          .toBeLessThanOrEqual(0.5);
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
          'no sideways page scroll',
        ).toBeLessThanOrEqual(0);
      }
    }
  });
}
