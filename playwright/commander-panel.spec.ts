import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { noUnansweredApi, openRoute } from './support/open-route';
import { settle } from './support/settle';
import { resize, sweep } from './support/sweep';

// The deck page's Commander panel (MtgEngine#521). Its labels were 10 px, uppercase and tracked,
// and its blocks started at three different x positions: the commander's buttons flush with the
// panel, the second commander and the notes 16 px in. Every claim reads the page's own computed
// styles, never a typed colour. Run on every project: the panel is a drawer at 1280 and a
// full-screen sheet on a phone.

const DECK = 'd0000000-0000-4000-8000-000000000150';
const json = (body: string) => ({ contentType: 'application/json', body });

/** A commander deck: one commander, a partner to pick, and a few other cards. */
function commanderDeck(): string {
  const base = JSON.parse(
    readFileSync(join(__dirname, 'fixtures', 'deck-detail.json'), 'utf8'),
  ) as { cards: { oracleId: string; cardDetails: Record<string, unknown> }[] };
  const [first, second] = base.cards;
  const legendary = (c: typeof first, name: string, oracleId: string) => ({
    ...c,
    oracleId,
    cardDetails: {
      ...c.cardDetails,
      name,
      oracleId,
      supertypes: ['Legendary'],
      imageUriLarge: 'https://cards.scryfall.io/large/front/commander.jpg',
      legalities: { commander: 'legal' },
    },
  });
  const commander = legendary(first, 'Tymna the Weaver', '0000cccc-0000-4000-8000-000000000001');
  const partner = {
    ...legendary(second, 'Thrasios, Triton Hero', '0000cccc-0000-4000-8000-000000000002'),
    id: 'f0000000-0000-4000-8000-000000000099',
  };
  return JSON.stringify({
    ...base,
    id: DECK,
    name: 'Tymna and Thrasios',
    format: 'commander',
    commanderOracleId: commander.oracleId,
    secondaryCommanderOracleId: null,
    notes: 'Partner value.',
    cards: [commander, partner],
  });
}

async function openPanel(page: Page, context: Parameters<typeof openRoute>[1]) {
  await page.route(`**/api/decks/${DECK}`, (r) => r.fulfill(json(commanderDeck())));
  // What a commander deck asks for beyond the fixtures every route shares.
  await page.route('**/api/collections/owned-oracle-ids', (r) => r.fulfill(json('[]')));
  await page.route('**/api/preferences', (r) => r.fulfill(json('{}')));
  await page.route('**/api/cards/by-name*', (r) => r.fulfill({ status: 404, body: '' }));
  const api = await openRoute(page, context, {
    id: 'commander-panel',
    path: `/deck/${DECK}`,
    ready: '.tool-btn--cmdr',
    signedIn: true,
  });
  await page.locator('.tool-btn--cmdr').click();
  await expect(page.locator('.cp-panel')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  return api;
}

// Every text the panel draws as a label or a button caption.
const LABELS = [
  '.cp-portrait-actions button',
  'app-secondary-commander .label',
  '.cp-notes-label',
  '.cp-bracket',
];

// The first element of each block, which is what draws that block's left edge.
const BLOCKS = [
  '.cp-portrait-actions button:first-child',
  'app-secondary-commander .label',
  'app-secondary-commander app-select-menu',
  '.cp-notes-label',
  '.cp-notes-textarea',
  '.cp-bracket',
];

test('every label in the Commander panel is at least 12 px, sentence case and untracked', async ({
  page,
  context,
}) => {
  const api = await openPanel(page, context);
  const looks = await page.evaluate((selectors) => {
    const out: { sel: string; size: number; transform: string; tracking: string }[] = [];
    for (const sel of selectors)
      for (const el of Array.from(document.querySelectorAll(sel))) {
        const s = getComputedStyle(el);
        out.push({
          sel,
          size: parseFloat(s.fontSize),
          transform: s.textTransform,
          tracking: s.letterSpacing,
        });
      }
    return out;
  }, LABELS);
  expect(looks.length, 'labels found').toBeGreaterThanOrEqual(LABELS.length + 2);
  for (const look of looks) {
    expect(look.size, `${look.sel} size`).toBeGreaterThanOrEqual(12);
    expect(look.transform, `${look.sel} case`).toBe('none');
    expect(look.tracking, `${look.sel} tracking`).toBe('normal');
  }
  noUnansweredApi(api);
});

test('every block in the Commander panel starts at one left edge', async ({ page, context }) => {
  const api = await openPanel(page, context);
  const edges = await page.evaluate((selectors) => {
    // The drawer's own 1 px border is outside the inset.
    const drawer = document.querySelector('.side-panel.is-open')!;
    const panel = drawer.getBoundingClientRect().left + drawer.clientLeft;
    return {
      panel,
      lefts: selectors.map((sel) => ({
        sel,
        left: document.querySelector(sel)!.getBoundingClientRect().left - panel,
      })),
    };
  }, BLOCKS);
  const first = edges.lefts[0].left;
  // Layout arithmetic in floats can give 15.99993896484375; 0.05 px of slack still fails a 1 px shift.
  expect(first, 'the one left edge is the 16 px inset').toBeCloseTo(16, 1);
  for (const { sel, left } of edges.lefts) expect(left, `${sel} left edge`).toBeCloseTo(first, 1);
  noUnansweredApi(api);
});

// MtgEngine#533: the drawer title and the first caption both said "Commander". A screen reader
// heard the word twice, and the title was a bare span, so it heard no heading at all.
test('the panel is one heading named Commander, then the labelled fields', async ({
  page,
  context,
}) => {
  const api = await openPanel(page, context);
  const panel = page.locator('.side-panel.is-open');

  const heading = panel.getByRole('heading', { name: 'Commander', exact: true });
  await expect(heading, 'one heading names the panel').toHaveCount(1);
  expect(await heading.evaluate((el) => el.tagName), 'a real h2, level under the deck h1').toBe(
    'H2',
  );

  // The word "Commander" is drawn once as a title. No second element repeats it as a caption.
  const repeats = await panel.getByText('Commander', { exact: true }).count();
  expect(repeats, 'elements whose whole text is "Commander"').toBe(1);

  // The first slot is the commander itself: the heading names its group of actions.
  const group = panel.getByRole('group', { name: 'Commander', exact: true });
  await expect(group.getByRole('button', { name: 'Change' })).toBeVisible();
  await expect(group.getByRole('button', { name: 'Remove' })).toBeVisible();

  // With the caption gone the card sits one 8 px gap under the drawer header, not against it.
  const gap = await page.evaluate(
    () =>
      document.querySelector('.cp-portrait-wrap')!.getBoundingClientRect().top -
      document.querySelector('.side-panel.is-open .side-panel-header')!.getBoundingClientRect()
        .bottom,
  );
  expect(gap, 'header to card').toBe(8);

  // The fields below carry their own names.
  await expect(panel.getByText('Second commander', { exact: true })).toHaveCount(1);
  await expect(panel.getByText('Notes', { exact: true })).toHaveCount(1);

  // Outline: the page's h1, then this h2, and no level skipped on the way down.
  const levels = await page.evaluate(() =>
    Array.from(document.querySelectorAll('h1, h2, h3, h4, h5, h6'))
      .filter((el) => (el as HTMLElement).offsetParent !== null || el.closest('.side-panel'))
      .map((el) => Number(el.tagName[1])),
  );
  for (let i = 1; i < levels.length; i++)
    expect(levels[i] - levels[i - 1], `heading ${i} follows ${levels[i - 1]}`).toBeLessThanOrEqual(
      1,
    );
  expect(levels[0], 'the outline opens on the deck h1').toBe(1);
  noUnansweredApi(api);
});

// The drawer is always in the DOM, so a closed one would put its h2 in the outline and its
// fields in the tab order. One tab's title shows at a time, and a closed drawer shows none.
test('the outline holds the drawer heading only while the drawer shows that tab', async ({
  page,
  context,
}) => {
  const api = await openPanel(page, context);
  const headings = page.getByRole('heading', { level: 2 });

  await expect(headings, 'Commander tab: one h2').toHaveText(['Commander']);

  // Close it (a phone sheet covers the toolbar), then open Stats from the toolbar.
  await page.locator('.side-panel.is-open .side-panel-close').click();
  await expect(page.locator('.side-panel.is-open')).toHaveCount(0);
  await expect(headings, 'closed drawer: no h2, no Stats heading').toHaveCount(0);
  await expect(
    page.getByRole('button', { name: 'Close stats' }),
    'closed: out of the tab order',
  ).toHaveCount(0);

  await page.locator('.tool-btn:has-text("Stats")').click();
  await expect(headings, 'Stats tab: one h2').toHaveText(['Stats']);
  const levels = await page.evaluate(() =>
    Array.from(
      document.querySelectorAll(
        '.side-panel.is-open h1, .side-panel.is-open h2, .side-panel.is-open h3',
      ),
    ).map((el) => Number(el.tagName[1])),
  );
  expect(levels[0], 'the Stats drawer opens on its h2').toBe(2);
  for (let i = 1; i < levels.length; i++) expect(levels[i] - levels[i - 1]).toBeLessThanOrEqual(1);
  noUnansweredApi(api);
});

/** Puts the font and text size on the root, as a user's settings would. '' keeps the app's font. */
function setLook(page: Page, font: string, scale: number): Promise<void> {
  return page.evaluate(
    async ({ font, scale }) => {
      const root = document.documentElement.style;
      for (const prop of ['--font-body', '--font-display']) {
        if (font) root.setProperty(prop, font);
        else root.removeProperty(prop);
      }
      root.setProperty('--text-scale', String(scale));
      await document.fonts.ready;
    },
    { font, scale },
  );
}

const DEJAVU = "'DejaVu Sans'";

// MtgEngine#547: the whole drawer scrolled, header included, so once the body ran past the fold
// the title and the close button went with it. At 200% text in DejaVu Sans every project's drawer
// is taller than its screen, so both tabs have to scroll here.
for (const tab of ['Commander', 'Stats'] as const)
  test(`${tab}: the header and its close button stay on screen while the body scrolls`, async ({
    page,
    context,
  }) => {
    const api = await openPanel(page, context);
    if (tab === 'Stats') {
      await page.locator('.side-panel.is-open .side-panel-close').click();
      await page.locator('.tool-btn[title="Stats"]').click();
      await expect(page.locator('.side-panel.is-open .stats-section').first()).toBeVisible();
    }
    await setLook(page, DEJAVU, 2);
    // The drawer opens by growing its width over 0.3 s, and the text-size change runs font-size
    // transitions. Until both end, the header is laid out in a drawer only a few px wide, so the
    // close button sits past the screen's right edge and no point of it can be hit. On CI the
    // width transition had barely started 250 ms after the click (MtgEngine#612).
    await settle(page);
    const last = page.locator('.side-panel.is-open .side-panel-body > *').last();
    await last.evaluate((el) => el.scrollIntoView({ block: 'end' }));

    const seen = await page.evaluate(() => {
      const drawer = document.querySelector<HTMLElement>('.side-panel.is-open')!;
      const header = drawer.querySelector('.side-panel-header')!.getBoundingClientRect();
      const close = drawer.querySelector('.side-panel-close')!;
      const c = close.getBoundingClientRect();
      const hit = document.elementFromPoint(c.left + c.width / 2, c.top + c.height / 2);
      // How far the drawer's content moved: whichever box inside it scrolled.
      const scrolled = Math.max(
        drawer.scrollTop,
        ...Array.from(drawer.querySelectorAll<HTMLElement>('*')).map((el) => el.scrollTop),
      );
      return {
        scrolled,
        headerTop: header.top - drawer.getBoundingClientRect().top - drawer.clientTop,
        closeOnTop: !!hit && close.contains(hit),
      };
    });
    expect(seen.scrolled, 'the body ran past the screen and scrolled').toBeGreaterThan(0);
    expect(seen.headerTop, 'header at the top of the drawer').toBe(0);
    expect(seen.closeOnTop, 'the close button is the element at its own centre').toBe(true);
    await expect(page.getByRole('heading', { level: 2, name: tab })).toBeInViewport();

    await page.locator('.side-panel.is-open .side-panel-close').click({ timeout: 2_000 });
    await expect(page.locator('.side-panel.is-open')).toHaveCount(0);
    noUnansweredApi(api);
  });

// MtgEngine#547: Change and Remove shared a row in two fixed columns, and a label that did not fit
// its column ran out of the button. At every width from 320 to 1920, at 100% and 200% text, in
// the system font and in DejaVu Sans (CI's, about 18% wider), each label stays inside its button.
// When the pair does not fit side by side it stacks, each button the full width of the panel.
test('Change and Remove keep their labels inside their buttons, 320-1920 px', async ({
  page,
  context,
}, info) => {
  test.setTimeout(180_000);
  const api = await openPanel(page, context);
  await setLook(page, DEJAVU, 2);
  const failures: string[] = [];
  let stacked = 0;
  // Each width through the kit's bounded resize, settled (MtgEngine#611).
  const widths = Array.from({ length: 81 }, (_, i) => 320 + i * 20);
  await sweep(page, {
    widths,
    height: info.project.use.viewport?.height ?? 800,
    each: async () => {
      const found = await page.evaluate(
        (fonts) => {
          const root = document.documentElement.style;
          const out: { lines: string[]; stacked: number } = { lines: [], stacked: 0 };
          for (const font of fonts)
            for (const scale of [1, 2]) {
              for (const prop of ['--font-body', '--font-display'])
                if (font) root.setProperty(prop, font);
                else root.removeProperty(prop);
              root.setProperty('--text-scale', String(scale));
              const at = `${innerWidth}px ${scale * 100}% ${font ? 'dejavu' : 'system'}`;
              const row = document.querySelector('.cp-portrait-actions')!.getBoundingClientRect();
              const pair = ['.cp-search-btn', '.cp-clear-btn-overlay'].map(
                (sel) => document.querySelector<HTMLElement>(sel)!,
              );
              const boxes = pair.map((el) => el.getBoundingClientRect());
              for (const el of pair) {
                const name = el.textContent!.trim();
                const b = el.getBoundingClientRect();
                if (el.scrollWidth > el.clientWidth + 1)
                  out.lines.push(`${at}: ${name} label spills`);
                // The icon and the words each sit inside the button, and apart.
                const range = document.createRange();
                range.selectNodeContents(el);
                const parts = [el.querySelector('i')!.getBoundingClientRect()].concat(
                  Array.from(range.getClientRects()).filter((r) => r.width > 0),
                );
                for (const p of parts)
                  if (p.left < b.left - 0.5 || p.right > b.right + 0.5)
                    out.lines.push(`${at}: ${name} content outside its button`);
              }
              const [a, b] = boxes;
              const overlapW = Math.min(a.right, b.right) - Math.max(a.left, b.left);
              const overlapH = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
              if (overlapW > 0.5 && overlapH > 0.5) out.lines.push(`${at}: Change overlaps Remove`);
              if (Math.abs(a.top - b.top) > 0.5) {
                // Stacked whole: each takes the row's full width, never one short button alone.
                out.stacked++;
                for (const [i, box] of boxes.entries())
                  if (Math.abs(box.width - row.width) > 0.5)
                    out.lines.push(`${at}: stacked ${i ? 'Remove' : 'Change'} is not full width`);
              } else if (Math.abs(a.left - row.left) > 0.5 || Math.abs(b.right - row.right) > 0.5)
                // Side by side the pair fills the row between them: equal halves while both
                // labels fit in one, the wider label's own width just before they stack.
                out.lines.push(`${at}: side by side but not across the row`);
            }
          return out;
        },
        ['', DEJAVU],
      );
      failures.push(...found.lines);
      stacked += found.stacked;
    },
  });
  expect(failures).toEqual([]);
  // The large-text cases that used to spill are the ones that now stack.
  expect(stacked, 'looks where the pair stacked').toBeGreaterThan(0);
  noUnansweredApi(api);
});

// The Stats tab's land-subtype rows are buttons, and a button keeps the browser's 13.33 px face
// unless told otherwise: at 200% text they stayed the size they were at 100% (MtgEngine#547).
test('the Stats rows that open a card follow the text setting, like the stat rows', async ({
  page,
  context,
}) => {
  const api = await openPanel(page, context);
  await page.locator('.side-panel.is-open .side-panel-close').click();
  await page.locator('.tool-btn[title="Stats"]').click();
  await expect(page.locator('.side-panel.is-open .stats-extra-row').first()).toBeVisible();
  const sizes = async (scale: number) => {
    await setLook(page, DEJAVU, scale);
    return page.evaluate(() => {
      const row = getComputedStyle(document.querySelector('.stats-extra-row')!);
      const label = getComputedStyle(document.querySelector('.stat-label')!);
      return {
        row: parseFloat(row.fontSize),
        label: parseFloat(label.fontSize),
        rowFont: row.fontFamily,
        labelFont: label.fontFamily,
      };
    });
  };
  const plain = await sizes(1);
  const large = await sizes(2);
  expect(plain.row, 'row size at 100% matches the stat label').toBe(plain.label);
  expect(large.row, 'row size at 200% is twice that').toBe(2 * plain.row);
  expect(large.rowFont, 'row face is the body face').toBe(large.labelFont);
  noUnansweredApi(api);
});

// MtgEngine#560: the drawers draw their titles with one shared mixin, which cut a title that did
// not fit to "Commande…" and gave no way to read the rest. At every width from 320 to 1920, at
// 85%, 100% and 200% text, in the system font and in DejaVu Sans, each of the five drawers shows
// its whole title: nothing clipped, nothing spilling out of the header, no word broken.
const DRAWERS = [
  { name: 'Commander', open: '.tool-btn--cmdr', title: '.side-panel.is-open .side-panel-title' },
  {
    name: 'Stats',
    open: '.tool-btn[title="Stats"]',
    title: '.side-panel.is-open .side-panel-title',
  },
  { name: 'Mana', open: '.tool-btn--mana', title: '.mana-title' },
  { name: 'Suggest', open: '.tool-btn--suggest', title: '.sugg-title' },
  { name: 'Refine', open: '.tool-btn--refine', title: '.rf-title' },
] as const;

for (const drawer of DRAWERS)
  test(`${drawer.name}: the drawer title is shown whole, 320-1920 px at 85-200% text`, async ({
    page,
    context,
  }, info) => {
    test.setTimeout(180_000);
    await openPanel(page, context);
    // openPanel leaves the Commander drawer open; every drawer starts from a closed board.
    await page.locator('.side-panel.is-open .side-panel-close').click();
    await page.locator(drawer.open).click();
    await expect(page.locator(drawer.title)).toBeVisible();
    const height = info.project.use.viewport?.height ?? 800;
    const failures: string[] = [];
    for (let width = 320; width <= 1920; width += 40) {
      await resize(page, { width, height });
      const found = await page.evaluate(
        async ({ sel, fonts }) => {
          await new Promise((r) => requestAnimationFrame(r));
          const root = document.documentElement.style;
          const lines: string[] = [];
          for (const font of fonts)
            for (const scale of [0.85, 1, 2]) {
              for (const prop of ['--font-body', '--font-display'])
                if (font) root.setProperty(prop, font);
                else root.removeProperty(prop);
              root.setProperty('--text-scale', String(scale));
              await document.fonts.ready;
              await new Promise((r) => requestAnimationFrame(r));
              const at = `${innerWidth}px ${scale * 100}% ${font ? 'dejavu' : 'system'}`;
              const title = document.querySelector<HTMLElement>(sel)!;
              const box = title.getBoundingClientRect();
              if (title.scrollWidth > title.clientWidth + 1)
                lines.push(`${at}: title is clipped (${title.scrollWidth} > ${title.clientWidth})`);
              const range = document.createRange();
              range.selectNodeContents(title);
              for (const r of Array.from(range.getClientRects()))
                if (r.width > 0 && (r.left < box.left - 0.5 || r.right > box.right + 0.5))
                  lines.push(`${at}: title text spills out of its box`);
              // The header is the title's parent; the close button is its last child.
              const close = title.parentElement!.lastElementChild!.getBoundingClientRect();
              if (
                box.right > close.left + 0.5 &&
                box.bottom > close.top + 0.5 &&
                box.top < close.bottom - 0.5
              )
                lines.push(`${at}: title runs under the close button`);
            }
          return lines;
        },
        { sel: drawer.title, fonts: ['', DEJAVU] },
      );
      failures.push(...found);
    }
    expect(failures).toEqual([]);
  });

test('the captions over a field share one colour', async ({ page, context }) => {
  const api = await openPanel(page, context);
  const colours = await page.evaluate(() =>
    ['app-secondary-commander .label', '.cp-notes-label'].map(
      (sel) => getComputedStyle(document.querySelector(sel)!).color,
    ),
  );
  expect(colours[1], 'Notes caption colour matches Second commander').toBe(colours[0]);
  noUnansweredApi(api);
});
