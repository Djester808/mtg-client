import type { BrowserContext, Page } from '@playwright/test';
import {
  expect,
  fonts,
  noCutText,
  noHorizontalScroll,
  noOverlappingText,
  openRoute,
  routeFixtures,
  sweep,
  test,
} from './support/kit';
import { FORUM_POST, forumPost } from './support/forum-post';

// The forum post's Card Types chart reads every label whole (MtgEngine#666). `.sc-label` was a
// 78 px column that ended its text in an ellipsis: at 200% text "Creatures" drew as "Creat…" while
// the bar beside it had room. The label column now takes its longest label and lets the bar have
// the rest, and a label past a share of the row wraps instead of being cut.

const TYPES = [
  'Creature',
  'Instant',
  'Sorcery',
  'Enchantment',
  'Artifact',
  'Planeswalker',
  'Land',
] as const;

const CHART = '.side-panel > .panel-block:nth-child(2) app-stats-chart';

async function openPost(page: Page, context: BrowserContext) {
  await routeFixtures(page);
  const body = JSON.parse(forumPost()) as { cards: { cardDetails: Record<string, unknown> }[] };
  const [first] = body.cards;
  // One card of each type the chart lists, so every label draws. The lands are a three-digit
  // count: the count column was 22 px wide, and "120" at 200% text ran 24 px past the chart.
  body.cards = TYPES.map((type, i) => ({
    ...first,
    id: `f0000000-0000-4000-8000-00000000066${i}`,
    oracleId: `0000aaaa-0000-4000-8000-00000000066${i}`,
    board: 'main',
    quantity: type === 'Land' ? 120 : i + 1,
    cardDetails: { ...first.cardDetails, name: `Probe ${type}`, cardTypes: [type] },
  }));
  await page.route(`**/api/forum/${FORUM_POST}*`, (r) => r.fulfill({ json: body }));
  // CI draws both font tokens in DejaVu Sans, about 18% wider than Segoe UI.
  await fonts(page, 'dejavu');
  await openRoute(page, context, {
    id: 'forum-post',
    path: `/forum/${FORUM_POST}`,
    ready: '.sc-bar-row',
    signedIn: true,
  });
}

test('forum post: every Card Types label and count is read whole at 320, 375, 667 x 375 and 1280, text 100%, 160% and 200%', async ({
  page,
  context,
}) => {
  test.setTimeout(120_000);
  await openPost(page, context);
  expect(await page.locator(`${CHART} .sc-label`).allTextContents()).toHaveLength(TYPES.length);
  await sweep(page, {
    widths: [320, 375, { width: 667, height: 375 }, 1280],
    scales: [1, 1.6, 2],
    each: async ({ where }) => {
      // noCutText passes an ellipsis whose box carries a `title`; the label has one, so also
      // require that no label is narrower than its own text.
      const clipped = await page
        .locator(`${CHART} .sc-label`)
        .evaluateAll((els) =>
          els
            .filter((el) => el.scrollWidth > el.clientWidth + 1)
            .map(
              (el) =>
                `${el.textContent!.trim()}: text ${el.scrollWidth} px in ${el.clientWidth} px`,
            ),
        );
      expect(clipped, `${where}: labels cut short`).toEqual([]);
      await noCutText(page, CHART, { where });
      await noOverlappingText(page, CHART, { where });
      await noHorizontalScroll(page, where);
    },
  });
});

test('forum post: the Card Types bars start at one left edge and their counts end at one right edge', async ({
  page,
  context,
}) => {
  await openPost(page, context);
  await sweep(page, {
    widths: [320, 1280],
    scales: [1, 2],
    each: async ({ where }) => {
      const edges = await page.locator(`${CHART} .sc-bar-row`).evaluateAll((rows) => ({
        trackLeft: rows.map((r) =>
          Math.round(r.querySelector('.sc-track')!.getBoundingClientRect().left),
        ),
        valRight: rows.map((r) =>
          Math.round(r.querySelector('.sc-val')!.getBoundingClientRect().right),
        ),
      }));
      expect(new Set(edges.trackLeft).size, `${where}: bar left edges ${edges.trackLeft}`).toBe(1);
      expect(new Set(edges.valRight).size, `${where}: count right edges ${edges.valRight}`).toBe(1);
    },
  });
});

// Beside a 200% label and a three-digit count, the 320 px sidebar's bars were 28 px: a row of
// dots, not a chart. Where the row is that narrow the label goes on its own line above its bar.
test('forum post: every Card Types bar keeps a third of the chart, the label going above it where the row is narrow', async ({
  page,
  context,
}) => {
  test.setTimeout(120_000);
  await openPost(page, context);
  await sweep(page, {
    widths: [320, 375, { width: 667, height: 375 }, 1280],
    scales: [1, 1.6, 2],
    each: async ({ where }) => {
      const chart = (await page.locator(CHART).boundingBox())!.width;
      const bars = await page
        .locator(`${CHART} .sc-track`)
        .evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().width)));
      expect(
        Math.min(...bars),
        `${where}: bars ${bars} in a ${chart} px chart`,
      ).toBeGreaterThanOrEqual(chart / 3);
    },
  });
});
