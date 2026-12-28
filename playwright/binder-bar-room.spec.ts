import type { Page } from '@playwright/test';
import {
  capture,
  expect,
  fonts,
  noClippedControls,
  noCutText,
  openScreen,
  sweep,
  test,
  type Face,
  type TextScale,
} from './support/kit';

// MtgEngine#646: the binder bar's narrow state (Filters without its funnel and its badge under
// the word, Select without its check) was keyed on the whole bar's width. In the header rail of
// a landscape phone the bar is narrow, but Filters and Select each have half a row to
// themselves, room enough for the icon, the word and the badge on one line; both still dropped
// their icons. At 932 x 430 the three shared a row instead and View's "Name" broke inside the
// word. Each control now decides from the box it has.

const RAIL = [
  { width: 667, height: 375 },
  { width: 844, height: 390 },
  { width: 932, height: 430 },
];
const PORTRAIT = [
  { width: 320, height: 568 },
  { width: 375, height: 667 },
];
const SCALES: TextScale[] = [1, 1.6, 2];
const FACES: Face[] = ['dejavu', 'system'];
const BAR = 'app-collection-detail app-card-grid-filters';

/** Filters, Select and View as drawn: icons shown, and each text node's lines. */
function controls(page: Page) {
  return page.evaluate((bar) => {
    const root = document.querySelector(bar)!;
    const read = (selector: string) => {
      const el = root.querySelector(selector)!;
      const icon = el.querySelector('i');
      const texts = Array.from(el.childNodes)
        .concat(Array.from(el.querySelectorAll('span')).flatMap((s) => Array.from(s.childNodes)))
        .filter((n) => n.nodeType === Node.TEXT_NODE && n.textContent!.trim());
      const middles: number[] = [];
      const lines = texts.map((n) => {
        const range = document.createRange();
        range.selectNodeContents(n);
        const rects = Array.from(range.getClientRects()).filter((r) => r.width > 0);
        rects.forEach((r) => middles.push(r.top + r.height / 2));
        // A line per distinct top: a word broken over two lines draws two.
        return {
          text: n.textContent!.trim(),
          lines: new Set(rects.map((r) => Math.round(r.top))).size,
        };
      });
      for (const part of [icon, el.querySelector('.badge-count')]) {
        if (!part || getComputedStyle(part).display === 'none') continue;
        const r = part.getBoundingClientRect();
        middles.push(r.top + r.height / 2);
      }
      const parts = middles;
      return {
        icon: !!icon && getComputedStyle(icon).display !== 'none',
        lines,
        // The icon, the word and the badge on one line: their middles within a few px.
        oneLine: Math.max(...parts) - Math.min(...parts) <= 4,
        box: Math.round(el.getBoundingClientRect().width),
      };
    };
    // The word is a text node of the button itself; the badge is its own span.
    return {
      filters: read('.filters-trigger'),
      select: read('.collection-select'),
      view: read('.view-trigger'),
      row: Math.round(root.querySelector('.cgf-row')!.getBoundingClientRect().width),
    };
  }, BAR);
}

/** The bar with one filter on, so Filters draws its count badge. */
async function openBinder(page: Page, context: Parameters<typeof openScreen>[1]) {
  await openScreen(page, context, 'binder');
  await page
    .getByRole('button', { name: /^Filters/ })
    .first()
    .click();
  await page.locator('.binder-panel [data-chips="types"] button').first().click();
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.locator(`${BAR} .filters-trigger .badge-count`)).toHaveText('1');
}

/** No control's word breaks over two lines, and nothing in the bar is cut or clipped. */
async function labelsWhole(page: Page, where: string) {
  const c = await controls(page);
  for (const [name, control] of [
    ['Filters', c.filters],
    ['Select', c.select],
    ['View', c.view],
  ] as const)
    for (const t of control.lines.filter((l) => l.lines > 0))
      expect.soft(t.lines, `${name}'s "${t.text}" drawn on one line ${where}`).toBe(1);
  // The active-filter row under the bar is not one of its controls, and it pans on a phone
  // (its edge cue and "Clear all" are MtgEngine#459 and #461).
  const skip = ['.filter-tokens'];
  await noCutText(page, BAR, { where, skip });
  await noClippedControls(page, BAR, { where, skip });
  return c;
}

function sizesFor(project: string) {
  if (project === 'phone-landscape') return [...RAIL, ...PORTRAIT];
  if (project === 'forced-colors') return [PORTRAIT[1], RAIL[0]];
  return [{ width: 1280, height: 800 }];
}

for (const face of FACES) {
  test(`each of the binder bar's controls keeps its icon while its own box holds it (${face})`, async ({
    page,
    context,
  }, info) => {
    test.skip(
      !['phone-landscape', 'forced-colors', 'desktop-1280'].includes(info.project.name),
      'these projects cover the rail, the portrait phone, forced colours and the desktop',
    );
    await openBinder(page, context);
    await fonts(page, face);
    await sweep(page, {
      widths: sizesFor(info.project.name),
      scales: SCALES,
      each: async (step) => {
        const where = `${step.where} in ${face}`;
        await capture(page, `binder-bar-${face}-${step.width}x${step.height}-${step.scale! * 100}`);
        const c = await labelsWhole(page, where);
        const rail = RAIL.some((r) => r.width === step.width && r.height === step.height);
        // The rail at default text: each half holds the icon, the word and the badge.
        // A portrait phone at default text and the desktop at every size held them already.
        const roomy =
          (rail && step.scale === 1) ||
          step.width === 1280 ||
          (step.width === 375 && step.scale === 1);
        // In the rail View has a row of its own, and fills it.
        if (rail) expect.soft(c.view.box, `View across the rail at ${where}`).toBe(c.row);
        if (roomy) {
          expect.soft(c.filters.icon, `Filters' funnel at ${where}`).toBe(true);
          expect.soft(c.filters.oneLine, `Filters on one line at ${where}`).toBe(true);
          expect.soft(c.select.icon, `Select's check at ${where}`).toBe(true);
        }
        // Where the three share a row, the bar still decides: at 320 px in DejaVu Sans,
        // Filters and Select give View their icons' room.
        if (step.width === 320 && step.scale === 1 && face === 'dejavu') {
          expect.soft(c.filters.icon, `Filters' funnel gives way at ${where}`).toBe(false);
          expect.soft(c.select.icon, `Select's check gives way at ${where}`).toBe(false);
        }
        // At 200% text a rail half (147 px at 667) cannot hold Filters whole: it narrows,
        // and labelsWhole has checked that nothing is cut.
        if (rail && step.width === 667 && step.scale === 2)
          expect.soft(c.filters.icon, `Filters narrows at ${where}`).toBe(false);
        // Whole or narrow, never an icon without its word's line.
        if (c.filters.icon) expect.soft(c.filters.oneLine, `Filters whole at ${where}`).toBe(true);
      },
    });
  });
}

// MtgEngine#674: the phone block's `padding-inline: 5px` on Filters lost to the shared
// `button:not(...)` rule and drew 12 px, while Select and View on the same row drew 6 px.
// Filters now takes the tight inset through the token the shared rule reads.
test("Filters' inset on a phone is the tight one Select and View wear, and the desktop keeps its own", async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'desktop-1280', 'the sweep sets every width itself');
  await openBinder(page, context);
  await fonts(page, 'dejavu');
  await sweep(page, {
    widths: [320, 375, 639, 640, 1280],
    scales: SCALES,
    each: async (step) => {
      const pads = await page.evaluate((bar) => {
        const root = document.querySelector(bar)!;
        const read = (selector: string) => {
          const cs = getComputedStyle(root.querySelector(selector)!);
          return { start: cs.paddingInlineStart, end: cs.paddingInlineEnd, self: cs.justifySelf };
        };
        return { filters: read('.filters-trigger'), select: read('.collection-select') };
      }, BAR);
      const phone = step.width < 640;
      const inset = phone ? '6px' : '12px';
      expect.soft(pads.filters.start, `Filters' start inset at ${step.where}`).toBe(inset);
      expect.soft(pads.filters.end, `Filters' end inset at ${step.where}`).toBe(inset);
      // Select's own phone rule is the sibling to match; from 640 px both wear the shared 12 px.
      if (phone)
        expect
          .soft(pads.filters.start, `Filters beside Select at ${step.where}`)
          .toBe(pads.select.start);
      // The phone block's other declaration: Filters stretches across its cell.
      if (phone)
        expect.soft(pads.filters.self, `Filters' justify-self at ${step.where}`).toBe('stretch');
      await labelsWhole(page, `${step.where} in dejavu`);
    },
  });
});
