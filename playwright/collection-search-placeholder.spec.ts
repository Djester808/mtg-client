import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { textScale } from './support/kit';
import { openAddCardsPanel } from './support/add-cards-panel';
import { DECK_READY } from './support/deck-page';
import { forumPost } from './support/forum-post';
import { openRoute } from './support/open-route';
import { settleLayout } from './support/settle';
import { openDialog, openScreen } from './support/dialogs';
import { fonts } from './support/look';
import { resize, sweep } from './support/sweep';

// MtgEngine#514: with the Add Cards panel open at 1280 px and 200% text, the collection search
// field was 213 px wide and its placeholder was cut to "Se…" (DejaVu Sans, CI's system font) or
// "Sear…", while the row held the field, Filters, View and Select on one line. The field's
// placeholder is measured against its content box, so a font or text size that changes the
// width of the words changes the verdict, not a hard-coded pixel count.

const DEJAVU = '"DejaVu Sans", sans-serif';
const WIDTHS = [1024, 1100, 1200, 1280, 1366, 1440, 1551, 1920];

/** The search field's placeholder against its text room, and the toolbar's edges. */
function measure(page: Page) {
  return page.evaluate(() => {
    const bar = document.querySelector('app-card-grid-filters')!;
    const input = bar.querySelector<HTMLInputElement>('app-binder-search .filter-input')!;
    const style = getComputedStyle(input);
    const canvas = document.createElement('canvas').getContext('2d')!;
    // The placeholder is drawn at weight 400, not the field's own.
    canvas.font = `400 ${style.fontSize} ${style.fontFamily}`;
    const box = input.getBoundingClientRect();
    const room =
      box.width -
      ['paddingLeft', 'paddingRight', 'borderLeftWidth', 'borderRightWidth']
        .map((side) => parseFloat(style[side as 'paddingLeft']))
        .reduce((sum, px) => sum + px, 0);
    const toggles = Array.from(bar.querySelectorAll<HTMLElement>('app-binder-search .search-mode'))
      .map((t) => t.getBoundingClientRect())
      .filter((r) => r.width > 0);
    const controls = Array.from(
      bar.querySelectorAll<HTMLElement>('.filters-trigger, .collection-select'),
    ).map((c) => c.getBoundingClientRect());
    return {
      placeholder: input.placeholder,
      full: canvas.measureText('Search this collection').width,
      text: canvas.measureText(input.placeholder).width,
      room,
      fieldRight: box.right,
      togglesRight: Math.max(...toggles.map((t) => t.right)),
      toggleCount: toggles.length,
      controlsRight: Math.max(...controls.map((c) => c.right)),
      barRight: bar.getBoundingClientRect().right,
      overflow: document.documentElement.scrollWidth - window.innerWidth,
    };
  });
}

type Reading = Awaited<ReturnType<typeof measure>>;

function expectRead(m: Reading, where: string) {
  expect.soft(m.placeholder, where).toBe(m.full <= m.room ? 'Search this collection' : 'Search');
  expect.soft(m.toggleCount, `search toggles drawn ${where}`).toBe(3);
  expect
    .soft(m.text, `"${m.placeholder}" needs ${m.text}px, the field has ${m.room}px ${where}`)
    .toBeLessThanOrEqual(m.room);
  expect
    .soft(m.togglesRight, `toggles inside the field ${where}`)
    .toBeLessThanOrEqual(m.fieldRight);
  expect.soft(m.controlsRight, `controls inside the bar ${where}`).toBeLessThanOrEqual(m.barRight);
  expect.soft(m.overflow, `horizontal overflow ${where}`).toBeLessThanOrEqual(0);
}

for (const [label, font, scale] of [
  ['DejaVu Sans at 200% text', DEJAVU, '2'],
  ['the system font at 200% text', null, '2'],
  ['DejaVu Sans at 100% text', DEJAVU, '1'],
  ['the system font at 100% text', null, '1'],
] as const) {
  test(`the collection search placeholder is read in full beside the Add Cards panel at 1280 px (${label})`, async ({
    page,
    context,
  }, info) => {
    test.skip(info.project.name !== 'desktop-1280', 'one project owns the 1280 px claim');
    await openAddCardsPanel(page, context, { font, scale });
    await settleLayout(page);
    expectRead(await measure(page), 'with the panel open at 1280');
  });

  test(`the collection search placeholder is read in full from 1024 to 1920 px (${label})`, async ({
    page,
    context,
  }, info) => {
    test.skip(info.project.name !== 'desktop-1280', 'one project sweeps the widths itself');
    await openAddCardsPanel(page, context, { font, scale });
    await page.getByRole('button', { name: 'Close', exact: true }).first().click();
    await expect(page.locator('app-card-search-panel.is-open')).toHaveCount(0);
    for (const width of WIDTHS) {
      await resize(page, { width, height: 800 });
      await settleLayout(page);
      expectRead(await measure(page), `at ${width}`);
    }
  });
}

// MtgEngine#522 and #525: the bar's field is already a full row on a phone, so a placeholder
// that is cut there is copy too long for the room, not a layout that can be widened. Swept in
// 20 px steps, because the cut was not a phone-only fault: at 200% text in DejaVu Sans the
// collection's placeholder was cut in any bar up to 500 px wide (568 px with the Add Cards
// panel open). The accessible name keeps the full words the short placeholder drops.

const SWEEP = Array.from({ length: 34 }, (_, i) => 320 + i * 20); // 320 .. 980
const FORUM_POST_ID = 'f0000000-0000-4000-8000-000000000001';

interface Host {
  name: string;
  /** What the field's accessible name must say, in full. */
  accessibleName: string;
  open(
    page: Page,
    context: BrowserContext,
    type: { font: string | null; scale: '1' | '2' },
  ): Promise<void>;
}

async function setType(page: Page, { font, scale }: { font: string | null; scale: '1' | '2' }) {
  if (font)
    await page.evaluate((f) => document.documentElement.style.setProperty('--font-body', f), font);
  await textScale(page, scale === '2' ? 2 : 1);
}

const HOSTS: Host[] = [
  {
    name: 'collection',
    accessibleName: 'Search this collection by name',
    async open(page, context, t) {
      await openAddCardsPanel(page, context, t);
      await page.getByRole('button', { name: 'Close', exact: true }).first().click();
      await expect(page.locator('app-card-search-panel.is-open')).toHaveCount(0);
    },
  },
  {
    name: 'collection with the Add Cards panel open',
    accessibleName: 'Search this collection by name',
    async open(page, context, t) {
      await openAddCardsPanel(page, context, t);
    },
  },
  {
    name: 'deck',
    accessibleName: 'Search cards in this deck',
    async open(page, context, t) {
      await openRoute(page, context, {
        id: 'deck-detail',
        path: '/deck/d0000000-0000-4000-8000-000000000103',
        ready: DECK_READY,
        signedIn: true,
      });
      await setType(page, t);
    },
  },
  {
    name: 'forum',
    accessibleName: 'Filter cards in this deck',
    async open(page, context, t) {
      await page.route(`**/api/forum/${FORUM_POST_ID}*`, (r) =>
        r.fulfill({ contentType: 'application/json', body: forumPost() }),
      );
      await openRoute(page, context, {
        id: 'forum-post',
        path: `/forum/${FORUM_POST_ID}`,
        ready: '.copy-deck-btn',
        signedIn: true,
      });
      await setType(page, t);
    },
  },
];

/** The bar's search field: what it says, what it is called, and the room its text has. */
function field(page: Page) {
  return page.evaluate(() => {
    const input = Array.from(
      document.querySelectorAll<HTMLInputElement>('app-card-grid-filters .filter-input'),
    ).find((i) => i.getBoundingClientRect().width > 0)!;
    const style = getComputedStyle(input);
    const canvas = document.createElement('canvas').getContext('2d')!;
    canvas.font = `400 ${style.fontSize} ${style.fontFamily}`;
    const room =
      input.getBoundingClientRect().width -
      ['paddingLeft', 'paddingRight', 'borderLeftWidth', 'borderRightWidth']
        .map((side) => parseFloat(style[side as 'paddingLeft']))
        .reduce((sum, px) => sum + px, 0);
    return {
      placeholder: input.placeholder,
      name: input.getAttribute('aria-label'),
      text: canvas.measureText(input.placeholder).width,
      room,
    };
  });
}

for (const host of HOSTS) {
  for (const [label, font, scale] of [
    ['DejaVu Sans at 200% text', DEJAVU, '2'],
    ['the system font at 200% text', null, '2'],
    ['DejaVu Sans at 100% text', DEJAVU, '1'],
    ['the system font at 100% text', null, '1'],
  ] as const) {
    test(`the ${host.name} search placeholder is read in full from 320 to 980 px (${label})`, async ({
      page,
      context,
    }, info) => {
      test.skip(info.project.name !== 'desktop-1280', 'one project sweeps the widths itself');
      await host.open(page, context, { font, scale });
      const first = await field(page);
      expect.soft(first.name, `${host.name} field's accessible name`).toBe(host.accessibleName);
      for (const width of SWEEP) {
        await resize(page, { width, height: 800 });
        await settleLayout(page);
        const m = await field(page);
        expect
          .soft(
            m.text,
            `"${m.placeholder}" needs ${m.text}px, the ${host.name} field has ${m.room}px at ${width}`,
          )
          .toBeLessThanOrEqual(m.room);
      }
    });
  }
}

// MtgEngine#523: with the Add Cards panel open, the bar's last control (Select) ended exactly on
// the panel's left edge, because the open panel took the bar's right padding to 0 to match the
// cards. The gap is the shared 8 px space step (--space-2), read here through a probe element so
// the spec follows the token, and it must hold wherever the panel sits beside the bar.

const PANEL_SWEEP = Array.from({ length: 65 }, (_, i) => 640 + i * 20); // 640 .. 1920

/** The bar's right-most control against the open panel's left edge, and the --space-2 step. */
function gapToPanel(page: Page) {
  return page.evaluate(() => {
    const bar = document.querySelector('app-card-grid-filters')!;
    const panelEl = document.querySelector('app-card-search-panel.is-open')!;
    const panel = panelEl.getBoundingClientRect();
    const controls = Array.from(
      bar.querySelectorAll<HTMLElement>('button, input, select, [role="button"]'),
    )
      .map((c) => c.getBoundingClientRect())
      .filter((r) => r.width > 0 && r.height > 0);
    const probe = document.createElement('div');
    probe.style.paddingLeft = 'var(--space-2)';
    document.body.append(probe);
    const space = parseFloat(getComputedStyle(probe).paddingLeft) || 0;
    probe.remove();
    return {
      // Below the nav breakpoint the panel is a fixed drawer over the page, not a neighbour.
      beside: getComputedStyle(panelEl).position !== 'fixed',
      gap: panel.left - Math.max(...controls.map((r) => r.right)),
      panelLeft: panel.left,
      space,
    };
  });
}

for (const [label, font, scale] of [
  ['DejaVu Sans at 200% text', DEJAVU, '2'],
  ['the system font at 200% text', null, '2'],
  ['DejaVu Sans at 100% text', DEJAVU, '1'],
  ['the system font at 100% text', null, '1'],
] as const) {
  test(`the collection bar ends a --space-2 step before the open Add Cards panel from 640 to 1920 px (${label})`, async ({
    page,
    context,
  }, info) => {
    test.skip(info.project.name !== 'desktop-1280', 'one project sweeps the widths itself');
    await openAddCardsPanel(page, context, { font, scale });
    let beside = 0;
    for (const width of PANEL_SWEEP) {
      await resize(page, { width, height: 800 });
      await settleLayout(page);
      const m = await gapToPanel(page);
      if (m.beside) {
        beside++;
        expect.soft(m.space, `--space-2 resolves to a step at ${width}`).toBeGreaterThan(0);
        expect
          .soft(
            m.gap,
            `bar to panel edge (${m.panelLeft}) is ${m.gap}px, needs ${m.space} at ${width}`,
          )
          .toBeGreaterThanOrEqual(m.space);
      }
      // The #514 / #522 claim still holds with the room the gap takes.
      expectRead(await measure(page), `with the panel open at ${width}`);
    }
    // 900 .. 1920 in 20 px steps: the sweep must reach the layout it is about.
    expect(beside, 'widths at which the panel sits beside the bar').toBe(52);
  });
}

// MtgEngine#647: the short landscape rail must fit the placeholder even at 200% text.
// On touch the toggles move to Filters to leave room for the query and Clear search.
// The accessible name keeps the full words.
const RAIL_SIZES = [
  { width: 640, height: 375 },
  { width: 667, height: 375 },
  { width: 844, height: 390 },
  { width: 932, height: 430 },
];

for (const face of ['dejavu', 'system'] as const) {
  test(`the collection search placeholder is read in full in the landscape rail (${face})`, async ({
    page,
    context,
  }, info) => {
    test.skip(info.project.name !== 'phone-landscape', 'one project sweeps the rail sizes');
    await openScreen(page, context, 'binder');
    await fonts(page, face);
    await sweep(page, {
      widths: RAIL_SIZES,
      scales: [1, 1.6, 2],
      each: async ({ where }) => {
        const m = await measure(page);
        expect
          .soft(m.placeholder, where)
          .toBe(m.full <= m.room ? 'Search this collection' : 'Search');
        expect
          .soft(
            m.text,
            `"${m.placeholder}" needs ${m.text}px, the field has ${m.room}px at ${where}`,
          )
          .toBeLessThanOrEqual(m.room);
        expect.soft(m.toggleCount, `search toggles drawn at ${where}`).toBe(0);
        expect
          .soft((await field(page)).name, `the field's accessible name at ${where}`)
          .toBe('Search this collection by name');
      },
    });
  });
}

test('typed binder search has 120px beside Clear search and one set of match controls', async ({
  page,
  context,
}, info) => {
  test.skip(!['se-375', 'desktop-1280', 'phone-landscape'].includes(info.project.name));
  await fonts(page, 'dejavu');
  await openScreen(page, context, 'binder');
  await page.locator('app-binder-search:visible input').fill('Bolt');
  await expect(page.locator('app-binder-search app-search-clear')).toBeVisible();
  await settleLayout(page);
  expect.soft((await measure(page)).room).toBeGreaterThanOrEqual(120);

  const checkModes = async (inline: boolean) => {
    expect.soft((await measure(page)).toggleCount).toBe(inline ? 3 : 0);
    const panel = await openDialog(page, 'Filters');
    await expect
      .soft(panel.locator('.phone-options [role=switch]:visible'))
      .toHaveCount(inline ? 0 : 3);
    await panel.getByRole('button', { name: 'Done' }).click();
  };
  await checkModes(info.project.name === 'desktop-1280');
  if (info.project.name === 'desktop-1280') {
    await resize(page, { width: 667, height: 375 });
    await settleLayout(page);
    await checkModes(true);
  }
});
