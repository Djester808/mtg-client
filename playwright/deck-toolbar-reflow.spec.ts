import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { capture, fonts, sweep as sweepSettled, textScale, type TextScale } from './support/kit';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEJAVU_200, setLook } from './support/look';
import { openRoute } from './support/open-route';
import { settle } from './support/settle';
import { resize } from './support/sweep';

// The deck page's board switch and drawer buttons (MtgEngine#510), and the same board switch on
// the forum post (MtgEngine#530). At 200% text the deck's tabs and buttons shared one line and
// overlapped: Sideboard and Maybeboard drew under Stats at 1280, and at 375 the Commander
// button sat over Stats and took its clicks. They must reflow instead, at every width from 320
// to 1920, at both text sizes, in the system font and in DejaVu Sans (CI's font, about 18% wider
// than Segoe UI). Every project runs it: touch styles differ from mouse ones.
// CAPTURE_DIR, when set, also saves the header and board row at 320, 375 and 1280 in DejaVu Sans.

const DECK = '/deck/d0000000-0000-4000-8000-000000000103';
const FORUM_POST = 'f0000000-0000-4000-8000-000000000001';

const WIDTHS = Array.from({ length: (1920 - 320) / 20 + 1 }, (_, i) => 320 + i * 20);
/** `$bp-nav` in src/styles/_breakpoints.scss: below it the workspace is tap-sized (`$tap-min`). */
const BP_NAV = 900;
const SCALES = [1, 2] as const;
/** '' leaves the app's own system stack in place. */
const FONTS = ['', "'DejaVu Sans'"];

/** All three boards with three-digit counts: the widest the switch's labels get. */
function threeBoards(): unknown[] {
  const deck = JSON.parse(readFileSync(join(__dirname, 'fixtures', 'deck-detail.json'), 'utf8'));
  const card = deck.cards[0];
  // Three digits, the widest count a board shows in practice; 999 copies drew 3,000 tiles.
  return ['main', 'side', 'maybe'].map((board, i) => ({
    ...card,
    id: `${card.id.slice(0, -1)}${i}`,
    board,
    quantity: 100,
  }));
}

async function openDeck(page: Page, context: Parameters<typeof openRoute>[1]): Promise<void> {
  await page.route(/\/api\/decks\/[^/]+$/, async (r) => {
    const deck = JSON.parse(readFileSync(join(__dirname, 'fixtures', 'deck-detail.json'), 'utf8'));
    await r.fulfill({ json: { ...deck, cards: threeBoards() } });
  });
  await openRoute(page, context, { id: 'deck', path: DECK, ready: '.tool-btn', signedIn: true });
}

async function openPost(page: Page, context: Parameters<typeof openRoute>[1]): Promise<void> {
  await page.route(`**/api/forum/${FORUM_POST}*`, (r) =>
    r.fulfill({
      json: {
        id: FORUM_POST,
        deckId: 'd0000000-0000-4000-8000-000000000101',
        authorUsername: 'stax-enjoyer',
        deckName: 'Orb and Chill',
        deckCoverUri: null,
        deckFormat: 'commander',
        commanderOracleId: null,
        commanderImageUri: null,
        commanderName: null,
        description: 'Prison that actually wins.',
        colorIdentity: ['W', 'U'],
        publishedAt: '2026-06-12T18:00:00Z',
        updatedAt: '2026-06-12T18:00:00Z',
        cards: threeBoards(),
        comments: [],
      },
    }),
  );
  await page.route('**/api/preferences', (r) => r.fulfill({ json: {} }));
  await openRoute(page, context, {
    id: 'forum-post',
    path: `/forum/${FORUM_POST}`,
    ready: '.board-tab',
    signedIn: true,
  });
}

/**
 * Both fonts at the current text size and width, measured in one pass: a layout read forces a
 * synchronous reflow, so each look is laid out before it is measured. Returns one line per
 * defect, prefixed with where it was seen.
 */
function sweepWidth(page: Page, scale: TextScale, selector: string): Promise<string[]> {
  return page.evaluate(
    async ({ fonts, scale, selector }) => {
      // One frame, so anything that answers a resize from script has run.
      await new Promise((r) => requestAnimationFrame(r));
      // The intro plays on every load and covers the whole page, so a reload mid-sweep (a dev
      // server rebuilding after a saved edit) reads as every control covered. Say so instead.
      if (document.querySelector('.brand-intro'))
        return [`${innerWidth}px: the intro is on screen again; the page reloaded mid-sweep`];
      const root = document.documentElement.style;
      const name = (el: HTMLElement) => el.title || el.textContent!.trim().replace(/\s+/g, ' ');
      const found: string[] = [];
      const revealTool = (el: HTMLElement, at: string) => {
        const strip = el.closest('.board-row .vbar-panel-btns');
        if (!strip || strip.scrollWidth <= strip.clientWidth) return;
        el.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'instant' });
        const bounds = strip.getBoundingClientRect();
        const button = el.getBoundingClientRect();
        if (button.left < bounds.left - 1 || button.right > bounds.right + 1)
          found.push(`${at}: ${name(el)} cannot scroll fully into view`);
      };
      for (const font of fonts) {
        for (const prop of ['--font-body', '--font-display']) {
          if (font) root.setProperty(prop, font);
          else root.removeProperty(prop);
        }
        const at = `${innerWidth}px ${scale * 100}% ${font ? 'dejavu' : 'system'}`;
        const els = Array.from(document.querySelectorAll<HTMLElement>(selector));
        const boxes = els.map((el) => ({ el, r: el.getBoundingClientRect() }));
        for (let i = 0; i < boxes.length; i++)
          for (let j = i + 1; j < boxes.length; j++) {
            const a = boxes[i].r;
            const b = boxes[j].r;
            const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
            const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
            if (w > 0.5 && h > 0.5)
              found.push(`${at}: ${name(boxes[i].el)} overlaps ${name(boxes[j].el)}`);
          }
        for (const { el } of boxes) {
          revealTool(el, at);
          const r = el.getBoundingClientRect();
          if (r.left < -0.5 || r.right > innerWidth + 0.5)
            found.push(`${at}: ${name(el)} off screen`);
          // The label fits its control: nothing clipped or spilling past the edge.
          if (el.scrollWidth > el.clientWidth + 1) found.push(`${at}: ${name(el)} label spills`);
          // A finger or a mouse at the centre of a control must land on that control. Large
          // text can push a control below the fold, or an earlier scroll can leave it under
          // the fixed navbar; the user scrolls to it, so the sweep does too before judging.
          // What is on top at the control's centre: null when the control itself is.
          const cover = () => {
            const b = el.getBoundingClientRect();
            const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
            if (hit && el.contains(hit)) return null;
            return hit ? `${hit.tagName.toLowerCase()}.${hit.classList[0] ?? ''}` : 'nothing';
          };
          if (cover()) {
            el.scrollIntoView({ block: 'center' });
            const by = cover();
            if (by) found.push(`${at}: ${name(el)} covered by ${by}`);
          }
        }
        const wider = document.documentElement.scrollWidth - innerWidth;
        if (wider > 0) found.push(`${at}: page ${wider}px wider than the screen`);
      }
      return found;
    },
    { fonts: FONTS, scale, selector },
  );
}

/** Sweeps 320-1920 px in 20 px steps, every look at each, and expects no defect. */
async function sweep(page: Page, info: TestInfo, selector: string, count: number): Promise<void> {
  await expect(page.locator(selector)).toHaveCount(count);
  // Load DejaVu Sans once, so no frame below is measured in a fallback face.
  await setLook(page, DEJAVU_200);
  const height = info.project.use.viewport?.height ?? 800;
  const failures: string[] = [];
  for (const width of WIDTHS) {
    await resize(page, { width, height });
    for (const scale of SCALES) {
      await textScale(page, scale);
      failures.push(...(await sweepWidth(page, scale, selector)));
    }
  }
  expect(failures).toEqual([]);
}

/** Where the deck puts its board switch and drawer buttons: the board row above the cards, or
 * the header rail on a short landscape screen (MtgEngine#555). */
const DECK_HOME = 'app-deck-detail :is(.board-row, .detail-header)';
const DECK_CONTROLS = `${DECK_HOME} :is(.board-tab, .tool-btn)`;

test('deck page: no board or drawer button overlaps another, 320-1920 px, 100% and 200% text', async ({
  page,
  context,
}, info) => {
  test.setTimeout(180_000);
  await openDeck(page, context);
  await sweep(page, info, DECK_CONTROLS, 8);

  const dir = process.env['CAPTURE_DIR'];
  if (dir)
    for (const width of [320, 375, 1280])
      for (const scale of SCALES) {
        await resize(page, { width, height: info.project.use.viewport?.height ?? 800 });
        await textScale(page, scale);
        const name = `${dir}/${info.project.name}-${width}-${scale * 100}pct-dejavu`;
        await page
          .locator('app-deck-detail .detail-header')
          .screenshot({ path: `${name}-header.png` });
        await page.locator('app-deck-detail .board-row').screenshot({ path: `${name}-row.png` });
        // The whole screen too: the taller buttons must not push the pinned bands over the cards.
        await page.screenshot({ path: `${name}-page.png` });
      }
});

// A short upright phone, or a desktop window at 400% zoom: at 200% text the header alone is most
// of the screen, so it must scroll away (MtgEngine#844). The wheel only: scrollIntoView also
// moves boxes a reader cannot, and passed controls that no scroll could bring on screen.
test('deck page: on a short narrow screen a scroll over the header brings every board and drawer control on screen', async ({
  page,
  context,
}) => {
  await openDeck(page, context);
  await setLook(page, DEJAVU_200);
  const controls = page.locator(DECK_CONTROLS);
  for (const width of [320, 340, 360]) {
    await resize(page, { width, height: 375 });
    await page.locator('app-deck-detail .vbar-panel-btns').evaluate((el) => (el.scrollLeft = 0));
    await page.locator('app-deck-detail .detail-shell').evaluate((el) => (el.scrollTop = 0));
    await settle(page);
    await page.mouse.move(width / 2, 200);
    await page.mouse.wheel(0, 2000);
    await expect(controls).toHaveCount(8);
    const all = await controls.all();
    for (const control of all.slice(0, 3))
      await expect(control, `${width}px`).toBeInViewport({ ratio: 1 });
    // The five drawer buttons are a strip that pans sideways: wheel along it to each in turn.
    await all[3].hover();
    for (const control of all.slice(3))
      await expect(async () => {
        try {
          // 0.99: the strip's last button stops a fraction of a pixel short of whole.
          await expect(control, `${width}px`).toBeInViewport({ ratio: 0.99, timeout: 100 });
        } catch (notYet) {
          await page.mouse.wheel(20, 0);
          throw notYet;
        }
      }).toPass({ intervals: [100], timeout: 10_000 });
  }
});

// The drawer buttons are one control height (MtgEngine#545): 36 px with a mouse, 44 px on a
// touch screen or below the nav breakpoint (BP_NAV, where the workspace is tap-sized). They
// were 27-29 px with a mouse.
// Only the unpinned phone strip needs extra height at 200% for the icon above its label.
test('deck page: drawer buttons fit the control or the enlarged phone icon and label', async ({
  page,
  context,
}, info) => {
  test.setTimeout(180_000);
  await openDeck(page, context);
  await setLook(page, DEJAVU_200);
  const touch = info.project.use.hasTouch === true;
  const height = info.project.use.viewport?.height ?? 800;
  const failures: string[] = [];
  for (const scale of SCALES) {
    await textScale(page, scale);
    for (const width of WIDTHS) {
      await resize(page, { width, height });
      const expected = touch || width < BP_NAV ? 44 : 36;
      const found = await page.evaluate(
        async ({ fonts, scale, expected, home }) => {
          await new Promise((r) => requestAnimationFrame(r));
          const root = document.documentElement.style;
          const out: string[] = [];
          for (const font of fonts) {
            for (const prop of ['--font-body', '--font-display']) {
              if (font) root.setProperty(prop, font);
              else root.removeProperty(prop);
            }
            const buttons = Array.from(document.querySelectorAll<HTMLElement>(`${home} .tool-btn`));
            for (const el of buttons) {
              const h = el.getBoundingClientRect().height;
              const target = innerWidth < 640 && scale === 2 ? 58 : expected;
              if (Math.abs(h - target) > 0.5)
                out.push(
                  `${innerWidth}px ${scale * 100}% ${font ? 'dejavu' : 'system'}: ${el.title} is ${h}px, not ${target}`,
                );
            }
          }
          return out;
        },
        { fonts: FONTS, scale, expected, home: DECK_HOME },
      );
      failures.push(...found);
    }
  }
  expect(failures).toEqual([]);
});

test('forum post: the three boards stay readable and apart, 320-1920 px, 100% and 200% text', async ({
  page,
  context,
}, info) => {
  test.setTimeout(180_000);
  await openPost(page, context);
  await sweep(page, info, '.board-tab', 3);
});

/**
 * Sweeps 320-1920 px in 20 px steps, every look at each, and expects every board option to
 * keep its name and count together (#562) except when a compact phone option needs a second
 * line (#842). The options must always be equally tall and hold their complete text.
 */
async function sweepFit(
  page: Page,
  info: TestInfo,
  selector: string,
  count?: string,
): Promise<void> {
  await expect(page.locator(selector)).toHaveCount(3);
  // A count the fixture would need thousands of tiles to reach: written into the label, which
  // is all the switch reads. The widest a count plausibly gets is four digits.
  if (count)
    await page
      .locator(`${selector} .board-tab-count`)
      .evaluateAll((els, text) => els.forEach((el) => (el.textContent = text)), `(${count})`);
  await setLook(page, DEJAVU_200);
  const height = info.project.use.viewport?.height ?? 800;
  const failures: string[] = [];
  for (const scale of SCALES) {
    await textScale(page, scale);
    for (const width of WIDTHS) {
      await resize(page, { width, height });
      failures.push(
        ...(await page.evaluate(
          async ({ fonts, scale, selector }) => {
            await new Promise((r) => requestAnimationFrame(r));
            const root = document.documentElement.style;
            const found: string[] = [];
            // Only the compact deck switch may put the count below the name, and only
            // when keeping both on one line would overrun the option.
            const fitsLines = (tab: HTMLElement, lines: number) => {
              if (lines === 1) return true;
              if (lines !== 2 || !tab.closest('.board-row') || innerWidth >= 640) return false;
              const style = getComputedStyle(tab);
              const space =
                tab.clientWidth -
                parseFloat(style.paddingInlineStart) -
                parseFloat(style.paddingInlineEnd);
              const before = tab.style.whiteSpace;
              tab.style.whiteSpace = 'nowrap';
              const range = document.createRange();
              range.selectNodeContents(tab);
              const needed = range.getBoundingClientRect().width;
              tab.style.whiteSpace = before;
              return needed >= space - 1;
            };
            for (const font of fonts) {
              for (const prop of ['--font-body', '--font-display']) {
                if (font) root.setProperty(prop, font);
                else root.removeProperty(prop);
              }
              const at = `${innerWidth}px ${scale * 100}% ${font ? 'dejavu' : 'system'}`;
              const tabs = Array.from(document.querySelectorAll<HTMLElement>(selector));
              const heights = new Set<number>();
              for (const tab of tabs) {
                const name = tab.title || tab.textContent!.trim();
                // The lines the drawn text sits on: a text node the step hides (font size 0) has
                // no width, so it draws nothing and cannot make a line.
                const tops: number[] = [];
                const walk = document.createTreeWalker(tab, NodeFilter.SHOW_TEXT);
                for (let n = walk.nextNode(); n; n = walk.nextNode()) {
                  if (!n.textContent!.trim()) continue;
                  const range = document.createRange();
                  range.selectNodeContents(n);
                  for (const r of Array.from(range.getClientRects()))
                    if (r.width > 0.5 && !tops.some((t) => Math.abs(t - r.top) < r.height / 2))
                      tops.push(r.top);
                }
                if (!fitsLines(tab, tops.length))
                  found.push(`${at}: ${name} is split over ${tops.length} lines`);
                if (
                  tab.scrollWidth > tab.clientWidth + 1 ||
                  tab.scrollHeight > tab.clientHeight + 1
                )
                  found.push(`${at}: ${name} is clipped`);
                const box = tab.getBoundingClientRect();
                const frame = tab.parentElement!.getBoundingClientRect();
                if (
                  box.left < frame.left - 0.5 ||
                  box.right > frame.right + 0.5 ||
                  box.top < frame.top - 0.5 ||
                  box.bottom > frame.bottom + 0.5
                )
                  found.push(`${at}: ${name} spills out of the switch`);
                heights.add(Math.round(box.height));
              }
              if (heights.size > 1)
                found.push(`${at}: the options are ${Array.from(heights).join(' and ')} px tall`);
            }
            return found;
          },
          { fonts: FONTS, scale, selector },
        )),
      );
    }
  }
  expect(failures).toEqual([]);
}

test('deck page: board counts wrap only when needed on phones, 320-1920 px, 100% and 200% text', async ({
  page,
  context,
}, info) => {
  test.setTimeout(180_000);
  await openDeck(page, context);
  await sweepFit(page, info, `${DECK_HOME} .board-tab`);
});

test('deck page: four-digit counts fit each option, 320-1920 px, 100% and 200% text', async ({
  page,
  context,
}, info) => {
  test.setTimeout(180_000);
  await openDeck(page, context);
  await sweepFit(page, info, `${DECK_HOME} .board-tab`, '9999');
});

test('forum post: four-digit counts still keep each option whole, 320-1920 px, 100% and 200% text', async ({
  page,
  context,
}, info) => {
  test.setTimeout(180_000);
  await openPost(page, context);
  await sweepFit(page, info, '.board-tab', '9999');
});

test('forum post: no board option splits its name from its count, 320-1920 px, 100% and 200% text', async ({
  page,
  context,
}, info) => {
  test.setTimeout(180_000);
  await openPost(page, context);
  await sweepFit(page, info, '.board-tab');

  // CAPTURE_DIR, when set, also saves the switch at 320, 375 and 1280 in DejaVu Sans.
  const dir = process.env['CAPTURE_DIR'];
  if (dir)
    for (const width of [320, 375, 1280])
      for (const scale of SCALES) {
        await resize(page, { width, height: info.project.use.viewport?.height ?? 800 });
        await textScale(page, scale);
        await page
          .locator('.board-tabs')
          .screenshot({ path: `${dir}/${info.project.name}-forum-${width}-${scale * 100}pct.png` });
      }
});

// The switch's three steps, each at a width that lands in it in DejaVu Sans at 100% text: full
// names in a row, short names in a row, short names at large text. In each the thumb sits under
// the board pressed, and every button keeps its full name for a screen reader.
const STEPS = [
  { step: 'full names in a row', width: 1280, scale: 1, shown: 'Sideboard' },
  { step: 'short names in a row', width: 414, scale: 1, shown: 'Side' },
  { step: 'short names at large text', width: 375, scale: 2, shown: 'Side' },
];

for (const { step, width, scale, shown } of STEPS)
  test(`board switch, ${step}: the thumb sits under the board pressed`, async ({
    page,
    context,
  }, info) => {
    test.skip(info.project.name !== 'se-375', 'the steps follow the width, set here');
    await openDeck(page, context);
    await resize(page, { width, height: 800 });
    await setLook(page, { font: DEJAVU_200.font, scale });
    const side = page.getByRole('radio', { name: 'Sideboard (100)', exact: true });
    await side.click();
    await expect(side).toHaveAttribute('aria-checked', 'true');
    await settle(page);

    const state = await page.locator('.board-tabs').evaluate((group) => {
      const box = (n: Element) => {
        const r = n.getBoundingClientRect();
        return [r.left, r.top, r.width, r.height].map(Math.round);
      };
      const on = group.querySelector<HTMLElement>('[aria-checked="true"]')!;
      const name = on.querySelector('.board-tab-name')!;
      return {
        thumb: box(group.querySelector('.ctl-seg-thumb')!),
        on: box(on),
        // What a sighted user reads: the suffix is clipped to nothing in the short step.
        seen: name.getBoundingClientRect().width,
        nameText: name.textContent,
      };
    });
    const nameWidth = await page.evaluate(
      ({ text }) => {
        const probe = document.createElement('span');
        probe.textContent = text;
        document.querySelector('.board-tab-name')!.after(probe);
        const w = probe.getBoundingClientRect().width;
        probe.remove();
        return w;
      },
      { text: shown },
    );
    expect(state.thumb).toEqual(state.on);
    expect(state.nameText).toBe('Sideboard');
    expect(Math.abs(state.seen - nameWidth)).toBeLessThan(1);
    await expect(page.getByRole('radiogroup', { name: 'Board' }).getByRole('radio')).toHaveText([
      /^Mainboard\s*\(100\)$/,
      /^Sideboard\s*\(100\)$/,
      /^Maybeboard\s*\(100\)$/,
    ]);
  });

/**
 * Scrolls the board until the row and the bar pin, and measures both as the next painted frame
 * draws them: inside the first ResizeObserver delivery for the row. The row's own
 * HeightVarDirective observer is older, and observers are notified in the order they were made,
 * so by then it has written `--deck-head-h` for this layout; the frame paints after both.
 * Counting frames was not enough: on CI the row had wrapped to 118.6 px and `--deck-head-h`
 * still said 74 px two frames later, and it caught up only after the measurement
 * (MtgEngine#620). Returns the row's height and the offset beside the gap, so a failure says
 * which of the two was wrong.
 */
function pinnedBands(page: Page): Promise<{ row: number; offset: string; gap: number }> {
  return page.evaluate(() => {
    const area = document.querySelector<HTMLElement>('.groups-area')!;
    const row = document.querySelector<HTMLElement>('.board-row')!;
    // Enough board to scroll the bands to their pinned places.
    area.style.paddingBottom = '3000px';
    area.scrollTop = 800;
    return new Promise((done, fail) => {
      const observer = new ResizeObserver(() => {
        clearTimeout(timer);
        observer.disconnect();
        const box = row.getBoundingClientRect();
        const bar = document.querySelector('app-card-grid-filters')!.getBoundingClientRect();
        const offset = row.parentElement!.style.getPropertyValue('--deck-head-h') || 'unset';
        area.scrollTop = 0;
        area.style.paddingBottom = '';
        done({ row: box.height, offset, gap: bar.top - box.bottom });
      });
      const timer = setTimeout(() => {
        observer.disconnect();
        fail(new Error('the board row got no ResizeObserver delivery in 5 s'));
      }, 5_000);
      observer.observe(row);
    });
  });
}

// From $bp-nav up the row and the filter bar both pin while the board scrolls. The bar's offset
// is the row's measured height, so a row wrapped by large text is never slid under the bar.
test('deck page: scrolled, the pinned filter bar sits below the pinned board row', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'desktop-1280', 'the pinned layout is a desktop one');
  await openDeck(page, context);
  const failures: string[] = [];
  for (const face of ['system', 'dejavu'] as const) {
    await fonts(page, face);
    await sweepSettled(page, {
      widths: [900, 1100, 1280, 1920],
      scales: [1, 2],
      height: 800,
      each: async ({ where }) => {
        const { row, offset, gap } = await pinnedBands(page);
        if (gap < -0.5)
          failures.push(
            `${where}, ${face}: bar ${-gap}px over the row (row ${row}px, --deck-head-h ${offset})`,
          );
      },
    });
  }
  expect(failures).toEqual([]);
});

test('deck page: Stats opens with one click at 200% text in DejaVu Sans', async ({
  page,
  context,
}) => {
  await openDeck(page, context);
  await setLook(page, DEJAVU_200);
  // A covering button would take this click; a short timeout turns that into a failure
  // here instead of a 60 s actionability wait.
  await page.locator('.tool-btn[title="Stats"]').click({ timeout: 2_000 });
  await expect(page.locator('.side-panel .chart-type-group').first()).toBeVisible();
  await settle(page);
  await expect(page.locator('.tool-btn[title="Stats"]')).toHaveClass(/is-active/);
});

// The swap view's side list stacks its header in a column. The switch's host grows along a
// row from a basis in ch, which a column reads as a height: 340px of empty list opened under
// the switch, before the deck's first card.
test('deck swap view: the board switch is only as tall as its options', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'desktop-1280', 'the side list is the same at every width');
  await openDeck(page, context);
  // Build sits among the filter bar's controls, which fold into its menu on a narrow bar.
  const build = page.locator('app-card-grid-filters app-build-toggle button');
  if (!(await build.isVisible()))
    await page.getByRole('button', { name: 'View', exact: true }).click();
  await build.click();
  const host = page.locator('app-board-switch.swap-board-switch');
  await expect(host).toBeVisible();
  for (const scale of SCALES) {
    await setLook(page, { font: DEJAVU_200.font, scale });
    const [hostH, groupH] = await host.evaluate((el) => [
      el.getBoundingClientRect().height,
      el.querySelector('.board-tabs')!.getBoundingClientRect().height,
    ]);
    expect(hostH, `${scale * 100}% text`).toBeCloseTo(groupH, 0);
  }
});

// The overlap as MtgEngine#736 filed it: a guard, since later layout work had already cured it.
test('Free arrange with an unsaved layout at 1280 and 200% text overlaps no control', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'desktop-1280');
  await fonts(page, 'dejavu');
  await openDeck(page, context);
  await setLook(page, DEJAVU_200);
  // Both views fold their view switch and controls into the menu, which stays open over the
  // board: close it to add a column, then measure with it open.
  const menu = page.locator('.cgf-menu-btn');
  await menu.click();
  await page.getByTitle('Free arrange').click();
  await menu.click();
  const columns = page.locator('.free-col');
  const count = await columns.count();
  await page.getByRole('button', { name: '+ Column' }).click();
  await expect(columns).toHaveCount(count + 1);
  await menu.click();
  await expect(page.locator('.free-save-btn')).toHaveAccessibleName('Save Layout');
  // Adding a column scrolls the pane, which slides the toolbar under the header, out of sight.
  await page.evaluate(() =>
    document.querySelectorAll('*').forEach((el) => {
      if (el.scrollTop) el.scrollTop = 0;
    }),
  );
  await settle(page);
  await capture(page, 'free-unsaved-1280-200');
  const found = await page.evaluate(() => {
    const boxes = Array.from(
      document.querySelectorAll<HTMLElement>(
        ':is(.detail-header, .filter-bar) :is(button, input, select, .cgf-label, .zoom-label)',
      ),
    )
      .filter((el) => el.checkVisibility({ checkVisibilityCSS: true }))
      .map((el) => ({
        el,
        r: el.getBoundingClientRect(),
        name: el.title || el.innerText.trim() || el.className,
      }))
      .filter(({ r }) => r.width > 0 && r.height > 0);
    const overlaps: string[] = [];
    boxes.forEach((a, i) =>
      boxes.slice(i + 1).forEach((b) => {
        if (a.el.contains(b.el) || b.el.contains(a.el)) return;
        // The search field draws its option buttons inside its own box, clear of the text.
        const field = a.el.closest('.filter-wrap');
        if (field && field === b.el.closest('.filter-wrap')) {
          if (a.el.matches('input') || b.el.matches('input')) return;
        }
        const x = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
        const y = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
        if (x > 1 && y > 1) overlaps.push(`${a.name} / ${b.name}: ${x} x ${y}`);
      }),
    );
    return { names: boxes.map((b) => b.name), overlaps };
  });
  expect(found.names).toEqual(
    expect.arrayContaining(['Save Layout', 'Zoom in', 'Zoom out', 'Free arrange']),
  );
  expect(found.overlaps).toEqual([]);
});
