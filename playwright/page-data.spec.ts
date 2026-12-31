import type { Page } from '@playwright/test';
import {
  capture,
  expect,
  findClippedControls,
  findHorizontalScroll,
  findInteractions,
  findTextLayout,
  resize,
  settle,
  settleLayout,
  test,
  textScale,
} from './support/kit';
import {
  openPage,
  pageData,
  screens,
  names,
  columnNames,
  locationNames,
  type Screen,
  type Size,
  type Name,
} from './support/page-data';
import { pickDeckLayout } from './support/deck-view';
import { repaintPage } from './support/repaint-page';

async function controlOverlaps(page: Page) {
  return page.locator('main.app-content').evaluate((main) => {
    const selector =
      'button,a[href],input:not([type=hidden]),select,textarea,[role=button],[role=radio],[role=combobox],[role=switch],[role=checkbox]';
    const controls = Array.from(main.querySelectorAll(selector))
      .filter(
        (e) =>
          !e.closest('[inert],.sr-only,app-card-search-panel:not(.is-open)') &&
          e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }),
      )
      .map((el) => ({ el, r: el.getBoundingClientRect() }))
      .filter(({ r }) => r.width > 1 && r.height > 1)
      .sort((a, b) => a.r.top - b.r.top);
    const hits: string[] = [];
    const name = (el: Element) => [el.localName, ...Array.from(el.classList)].join('.');
    for (const [i, a] of controls.entries()) {
      for (let j = i + 1; j < controls.length && controls[j].r.top < a.r.bottom; j++) {
        const b = controls[j];
        // The search switches occupy reserved input padding. Each stack deliberately fans its art.
        if (
          a.el.matches('.filter-input') &&
          b.el.matches('.search-mode') &&
          b.r.left >= a.r.right - parseFloat(getComputedStyle(a.el).paddingRight)
        )
          continue;
        if (
          a.el.matches('.card-open') &&
          b.el.matches('.card-open') &&
          a.el.closest('.visual-stack') &&
          a.el.closest('.visual-stack') === b.el.closest('.visual-stack')
        )
          continue;
        if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
        const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
        const h = Math.min(a.r.bottom, b.r.bottom) - b.r.top;
        if (w > 0 && h > 0)
          hits.push(name(a.el) + ' and ' + name(b.el) + ' overlap ' + w + ' x ' + h + ' px');
      }
    }
    return hits;
  });
}
async function geometry(page: Page, screen: Screen) {
  return page.evaluate(({ header, item }) => {
    const host = document.querySelector(header)!;
    const controls = Array.from(host.querySelectorAll('button,a[href],[role=button]')).filter((e) =>
      e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }),
    );
    const boxes: Record<string, number> = { 'header height': host.getBoundingClientRect().height };
    const first = document.querySelector(item);
    if (first) boxes['first card top'] = first.getBoundingClientRect().top;
    for (const [i, el] of controls.entries()) {
      const { x, y, width, height } = el.getBoundingClientRect();
      const key =
        i +
        ' ' +
        (Array.from(el.classList)
          .filter((c) => c.endsWith('-btn') || c.startsWith('tool-btn'))
          .pop() ||
          el.classList[0] ||
          el.getAttribute('aria-label') ||
          el.localName);
      for (const [axis, n] of Object.entries({ x, y, width, height })) boxes[key + ' ' + axis] = n;
    }
    return boxes;
  }, screens[screen]);
}

// What each header must offer, by the name a screen reader says. A control that is gone in
// every size of data would pass the comparisons, so each one is asked for here.
const controls: Record<Screen, (string | RegExp)[]> = {
  deck: [
    'Back to decks',
    'Set a cover image',
    /^Commander ·/,
    /^Commander:/,
    'Insights',
    'More',
    'Add cards',
  ],
  binder: ['Collections', 'Set a cover image', 'Insights', 'Import', 'Export', 'Scan', 'Add cards'],
  decks: ['Home', 'Import', 'Build with AI', 'New Deck'],
  collections: ['Home', 'New Collection'],
};

async function expectControls(page: Page, screen: Screen) {
  const header = page.locator(screens[screen].header);
  const wide = screen === 'deck' && page.viewportSize()!.width >= 1280;
  for (const name of [...controls[screen], ...(wide ? ['Rename deck'] : [])]) {
    const options = { name, exact: true };
    await expect(
      header.getByRole('button', options).or(header.getByRole('link', options)),
      screen + ' header control ' + name,
    ).toBeVisible();
  }
}

const projects = ['se-375', 'ipad-744', 'desktop-1280', 'desktop-1920'];
const variants: Name[] = ['words', 'solid'];

async function show(
  page: Page,
  screen: Screen,
  size: Size,
  variant: Name = 'words',
  tagged = true,
) {
  await pageData(page, size, variant, tagged);
  await openPage(page, screen, size);
  await settle(page);
  await settleLayout(page);
  await expectControls(page, screen);
  const boxes = await geometry(page, screen);
  if (size === 'empty') await expect(page.locator(screens[screen].item)).toHaveCount(0);
  else expect(boxes['first card top'], screen + ' first item').toBeDefined();
  return boxes;
}

function compare(normal: Record<string, number>, full: Record<string, number>, label: string) {
  const keys = new Set([...Object.keys(normal), ...Object.keys(full)]);
  const diff = Array.from(keys)
    .filter((k) => !(Math.abs(normal[k] - full[k]) <= 1))
    .map((k) => k + ' ' + normal[k] + ' -> ' + full[k]);
  expect.soft(diff, label + ' (px)').toEqual([]);
}

async function check(page: Page, screen: Screen, size: Size, variant: Name) {
  const label = screen + ' ' + size + ' ' + variant;
  const boxes = await show(page, screen, size, variant);
  const detail = screen === 'deck' || screen === 'binder';
  if (size === 'full') {
    await capture(page, screen + '-' + variant);
    if (detail) await expect(page.locator('.detail-header h1')).toHaveText(names[variant]);
    else {
      const tiles = page.locator(screens[screen].item);
      await expect(tiles.locator('app-tile-art img')).toHaveCount(100);
      await expect(tiles.locator('app-no-art')).toHaveCount(100);
    }
    if (screen === 'binder')
      await expect(page.locator('.collection-paging')).toContainText('Page 1 of 100');
    if (screen === 'deck') {
      await expect(page.locator('.deck-status-btn')).toContainText('5 to fix');
      await expect(page.locator('.deck-count')).toContainText('250/100 cards');
      if (page.viewportSize()!.width >= 1280) {
        const summary = page.locator('.deck-tag-summary');
        await expect(summary).toBeVisible();
        await expect(summary.locator('.deck-tag')).toHaveCount(30);
        const lines = await summary.evaluate((e) =>
          Array.from(
            new Set(
              Array.from(e.children)
                .filter((c) => c.checkVisibility({ checkVisibilityCSS: true }))
                .map((c) => {
                  const r = c.getBoundingClientRect();
                  return Math.round(r.top + r.height / 2);
                }),
            ),
          ),
        );
        expect.soft(lines, 'tag summary line centres (px)').toHaveLength(1);
      }
    }
  }

  const scope = 'main.app-content';
  const toggle = page.locator('.name-toggle');
  const clamped = screen === 'binder' && (await toggle.isVisible());
  // A clamp is readable only if the control really reveals the entire name.
  const { cut, overlap } = await findTextLayout(
    page,
    scope,
    clamped ? ['.header-title .header-name'] : [],
  );
  // Known fault, MtgEngine#1186: from 1600 px the header cuts a long commander name. A title
  // is no way to read a name; only this one entry is let through until #1186 is fixed. The
  // hover text must still not lose either commander.
  const commanderCut = screen === 'deck' && size === 'full' && page.viewportSize()!.width >= 1600;
  if (commanderCut)
    await expect(page.locator('.detail-header .tool-btn--cmdr')).toHaveAttribute(
      'title',
      'Brinelin, the Moon Kraken + Tormod, the Desecrator',
    );
  const clipped = (
    await findClippedControls(page, scope, ['[inert]', 'app-card-search-panel:not(.is-open)'])
  ).filter((entry) => !(commanderCut && entry.includes(' deck-cmdr-name content ')));
  const hits = await controlOverlaps(page);
  const scroll = await findHorizontalScroll(page, scope);
  for (const [kind, list] of Object.entries({ cut, overlap, clipped, scroll, hits }))
    expect.soft(list, label + ' ' + kind).toEqual([]);
  if (clamped) {
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await settle(page);
    expect
      .soft(await findTextLayout(page, scope), label + ' expanded')
      .toEqual({ cut: [], overlap: [] });
    await toggle.click();
    await settle(page);
  }
  // Hover and focus header actions. Only open the inline Insights disclosure here.
  const actions = await findInteractions(page, screens[screen].header, undefined, [], {
    minControls: 1,
    skipControls: ':is([aria-expanded],[aria-haspopup],[aria-pressed]):not(.insights-btn)',
  });
  expect.soft(actions, label).toEqual({ cut: [], scrollbar: [], samestate: [] });
  return boxes;
}

test.beforeEach(({}, info) => {
  test.skip(!projects.includes(info.project.name));
});
for (const screen of Object.keys(screens) as Screen[]) {
  for (const size of ['empty', 'normal', 'full'] as const) {
    test(screen + ' ' + size, async ({ page }) => {
      const errors: string[] = [];
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(m.location().url + ' ' + m.text());
      });
      page.on('pageerror', (e) => errors.push(e.message));
      const detail = screen === 'deck' || screen === 'binder';
      const normal = !detail && size === 'full' ? await show(page, screen, 'normal') : null;
      const full = await check(page, screen, size, 'words');
      if (normal) compare(normal, full, screen + ' normal to full');
      if (detail && size === 'full') await check(page, screen, size, 'solid');
      expect(errors, screen + ' ' + size + ' console').toEqual([]);
    });
  }
}

/** The name's own box, and whether any of it is cut. */
async function deckName(page: Page, variant: Name) {
  const h1 = page.locator('.detail-header h1');
  await expect(h1).toHaveText(names[variant]);
  return h1.evaluate((e) => ({
    height: e.getBoundingClientRect().height,
    cut: e.scrollWidth > e.clientWidth || e.scrollHeight > e.clientHeight,
  }));
}

// Tags never add height. A long name may take more lines and push what is under it
// down by that much, and no more (decided for MtgEngine#1163). It is never cut.
test('deck header grows for a long name only, never for tags', async ({ page }) => {
  test.setTimeout(150000);
  // The tag summary is as wide as its tags, and the commander button as its commander.
  const fixed = (boxes: Record<string, number>) =>
    Object.fromEntries(
      Object.entries(boxes).filter(
        ([k]) => !/(deck-tag-summary|tool-btn--cmdr) (x|width)$/.test(k),
      ),
    );
  const normal = await show(page, 'deck', 'normal');
  const plain = await show(page, 'deck', 'full', 'short', false);
  const tagged = await show(page, 'deck', 'full', 'short');
  // Under the same name: header height, button places and the first card, as on the lists.
  // A phone has its own case below: a high price takes a line of its own there.
  if (page.viewportSize()!.width >= 640) {
    // The commander button is as wide as its name (up to a cap). In the wide header its group
    // is at the right, so the status button before it starts that much further left (148 px at
    // 1920). Exactly that much, and nothing else.
    const key = (end: string) => Object.keys(tagged).find((k) => k.endsWith(end))!;
    const cmdr = key('tool-btn--cmdr width');
    const wider = page.viewportSize()!.width >= 1280 ? tagged[cmdr] - normal[cmdr] : 0;
    const status = key('deck-status-btn x');
    compare(
      fixed(normal),
      fixed({ ...tagged, [status]: tagged[status] + wider }),
      'deck normal to full',
    );
  }
  compare(fixed(plain), fixed(tagged), 'deck 0 to 30 tags');
  const short = await deckName(page, 'short');
  for (const variant of variants) {
    const long = await show(page, 'deck', 'full', variant);
    const name = await deckName(page, variant);
    expect(name.cut, variant + ' name is cut').toBe(false);
    const allowed = name.height - short.height + 1;
    for (const key of ['header height', 'first card top']) {
      const grown = long[key] - tagged[key];
      expect.soft(grown, variant + ' ' + key + ' growth (px)').toBeLessThanOrEqual(allowed);
      expect.soft(grown, variant + ' ' + key + ' growth (px)').toBeGreaterThanOrEqual(-1);
    }
  }
});

// On a phone "250/100 cards" and a six-figure price take two lines: the header is 12 px
// higher than with normal data. A fault in the app, filed as MtgEngine#1191.
test.fixme('deck header keeps its height on a phone with a high price', async ({ page }, info) => {
  test.skip(info.project.name !== 'se-375');
  const normal = await show(page, 'deck', 'normal');
  compare(normal, await show(page, 'deck', 'full', 'short'), 'deck normal to full');
});

// The binder's long name and description move its actions and first card (MtgEngine#1170).
test.fixme('binder keeps header and first card geometry with full data', async ({ page }) => {
  const normal = await show(page, 'binder', 'normal');
  for (const variant of variants)
    compare(
      normal,
      await show(page, 'binder', 'full', variant),
      'binder normal to full ' + variant,
    );
});

test('deck actions remain readable at 320 px with double text', async ({ page }, info) => {
  test.skip(info.project.name !== 'se-375');
  await show(page, 'deck', 'full');
  await resize(page, { width: 320, height: 568 });
  await textScale(page, 2);
  expect.soft(await findTextLayout(page, 'main.app-content')).toEqual({ cut: [], overlap: [] });
  expect(
    await page.locator('.detail-body').evaluate((e) => e.clientHeight),
    'deck body height (px)',
  ).toBeGreaterThan(0);
});

// Collections clips 120 px of description to 80 px at double text (MtgEngine#1170).
test.fixme('Collections shows the description at 320 px with double text', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'se-375');
  await show(page, 'collections', 'full');
  await resize(page, { width: 320, height: 568 });
  await textScale(page, 2);
  expect(await findTextLayout(page, 'main.app-content')).toEqual({ cut: [], overlap: [] });
});

/** The shown name is whole and nothing is drawn over it. Found by its words, not by classes. */
function nameFaults(page: Page, labels: string[]) {
  return page.locator('main.app-content').evaluate((main, labels) => {
    const faults: string[] = [];
    const shown = (el: Element) => el.checkVisibility({ checkVisibilityCSS: true });
    const linesOf = (node: Node) => {
      const range = document.createRange();
      range.selectNodeContents(node);
      return Array.from(range.getClientRects()).filter((r) => r.width > 1 && r.height > 1);
    };
    const texts: Text[] = [];
    const walker = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const el = n.parentElement!;
      if (n.textContent!.trim() && shown(el) && !el.closest('[inert],.sr-only'))
        texts.push(n as Text);
    }
    const controls = Array.from(
      main.querySelectorAll('button,input,select,[role=button],[draggable=true]'),
    ).filter((el) => shown(el) && !el.closest('[inert]'));
    const hit = (a: DOMRect, b: DOMRect) =>
      Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
      Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
    // An icon button at rest with no words and no fill may reach under a name: only its icon shows.
    const painted = (c: Element) => {
      const icon = c.textContent!.trim() ? null : c.querySelector('i');
      const clear = /^(transparent|rgba\(.*, 0\))$/.test(getComputedStyle(c).backgroundColor);
      return (icon && clear ? icon : c).getBoundingClientRect();
    };
    for (const label of labels) {
      const found = texts.filter((t) => t.textContent!.trim() === label);
      if (found.length !== 1) {
        faults.push(label + ': shown ' + found.length + ' times');
        continue;
      }
      const [text] = found;
      const lines = linesOf(text);
      // Inside every box that hides what runs past it, up to the board, which scrolls.
      for (let a = text.parentElement; a && a !== main; a = a.parentElement) {
        const style = getComputedStyle(a);
        if (style.overflowX === 'visible' && style.overflowY === 'visible') continue;
        if (/auto|scroll/.test(style.overflowX + style.overflowY)) break;
        const box = a.getBoundingClientRect();
        // An ellipsis shortens the text's own rectangles, so ask the box what it holds too.
        if (
          a.scrollWidth > a.clientWidth + 1 ||
          a.scrollHeight > a.clientHeight + 1 ||
          lines.some(
            (r) =>
              r.left < box.left - 1 ||
              r.right > box.right + 1 ||
              r.top < box.top - 1 ||
              r.bottom > box.bottom + 1,
          )
        )
          faults.push(label + ': cut by ' + a.className);
      }
      const over = [
        ...texts.filter((t) => t !== text && linesOf(t).some((r) => lines.some((l) => hit(l, r)))),
        ...controls.filter((c) => !c.contains(text) && lines.some((l) => hit(l, painted(c)))),
      ];
      for (const o of over)
        faults.push(label + ': overlaps ' + (o.textContent?.trim() || o.nodeName).slice(0, 30));
    }
    return faults;
  }, labels);
}

test('deck full shows all 12 long column names in Free arrange', async ({ page }) => {
  await show(page, 'deck', 'full');
  await pickDeckLayout(page, 'Free arrange');
  await settle(page);
  await settleLayout(page);
  expect(await nameFaults(page, columnNames)).toEqual([]);
});

test('binder full offers all 12 storage locations, each name whole', async ({ page }) => {
  await show(page, 'binder', 'full');
  await page.locator('.filters-trigger').click();
  await page.getByRole('combobox', { name: /^Location:/ }).click();
  // "Location" in a phone's sheet, "Locations" in the desktop list.
  const list = page.getByRole('listbox', { name: /^Locations?$/ });
  for (const location of locationNames) {
    const option = list.getByRole('option', { name: location, exact: true });
    await option.scrollIntoViewIfNeeded();
    await expect(option).toBeInViewport({ ratio: 0.99 });
  }
  expect(await findTextLayout(page, '[role=listbox]')).toEqual({ cut: [], overlap: [] });
});

// The full size of each page as it opens: the first screen, not all 100 or 200 entries.
for (const [screen, picture] of [
  ['deck', 'deck-full-stacks'],
  ['binder', 'binder-full-page-one'],
  ['decks', 'decks-mixed-covers'],
  ['collections', 'collections-mixed-covers'],
] as const) {
  test(picture + ' matches its baseline', async ({ page }) => {
    await show(page, screen, 'full');
    // Decks loads its covers lazily: repaintPage would wait for ever on the ones below.
    if (screen !== 'decks') await repaintPage(page);
    await expect(page).toHaveScreenshot(picture + '.png');
  });
}
