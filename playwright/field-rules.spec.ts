// MtgEngine#888. Opens every text field, dropdown and list on the main screens at 375 and 1280
// and measures the rules in CLAUDE.md § "Text fields, dropdowns and lists". A control that is
// still old is named in tools/baselines/fields.json, which only shrinks: each screen's findings
// must equal its entries. FIELD_OUT=<dir> writes what was found.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserContext, Locator, Page, TestInfo } from '@playwright/test';
import baseline from '../tools/baselines/fields.json';
import collections from './fixtures/collections.json';
import deck from './fixtures/deck-detail.json';
import { ROUTES, type SnapshotRoute } from './routes';
import { openDeckDrawer, pickMore } from './support/deck-page';
import {
  COMMANDER_ROUTE,
  ctlHeight,
  dialogScreen,
  expect,
  fonts,
  noCutText,
  openDialog,
  openRoute,
  openScreen,
  resize,
  routeFixtures,
  settle,
  sweepFixtures,
  test,
  textScale,
  wideFace,
  type DialogName,
} from './support/kit';
import { brokenWords } from './support/insights';

const PROJECTS = ['se-375', 'desktop-1280'];
const FIELDS = [
  'input:not([type=checkbox],[type=radio],[type=file],[type=range],[type=color]' +
    ',[type=hidden],[type=button],[type=submit],[type=reset],[type=image])',
  'select',
  'app-select-menu button.asm-btn',
].join();

// A wide touch screen stacks the tile's cover over its words, so the rename field is looked at there.
const TOUCH_WIDE = 'on a wide touch screen the rename field is drawn whole over the cover';

test.beforeEach(async ({ page }, info) => {
  test.skip(
    info.title === TOUCH_WIDE
      ? info.project.name !== 'ipad-744'
      : !PROJECTS.includes(info.project.name),
    'measured at 375 and 1280, the wide touch rename at 744',
  );
  // Nothing measured here moves, and waiting for each list to slide in doubles the run.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  // The history lists open only when there is something to show.
  await page.addInitScript(() => {
    localStorage.setItem('mtg-search-history', JSON.stringify(['Sol Ring', 'Arcane Signet']));
    localStorage.setItem('mtg-tag-history', JSON.stringify(['ramp', 'card draw']));
  });
});

/** A suggestion list: the app's listboxes and the older `.app-menu` lists. */
const LISTS = '[role=listbox]:visible, .app-menu:visible';

/** Width, row height and name-to-details gap of one open suggestion list under `input`. */
async function suggestionRules(menu: Locator, input: Locator, info: TestInfo): Promise<string[]> {
  const width = input.page().viewportSize()!.width;
  const field = (await input.boundingBox())!.width;
  const height = ctlHeight(!!info.project.use.hasTouch, width);
  return menu.evaluate(
    (el, { width, field, height }) => {
      const rules: string[] = [];
      const box = el.getBoundingClientRect().width;
      const rows = Array.from(el.querySelectorAll('[role=option], .app-menu-item'));
      if (rows.some((r) => Math.abs(r.getBoundingClientRect().height - height) > 0.5))
        rules.push('row-height');
      if (width < 640) {
        if (Math.abs(box - field) > 1) rules.push('list-not-field-width');
        return rules;
      }
      if (box < 279.5 || box > 420.5) rules.push('list-width');
      // The row with the longest printed name decides the width.
      const gaps = rows.map((row) => {
        const text = document.createRange();
        text.selectNodeContents(row.querySelector('.name') ?? row);
        const detail = row.querySelector('app-mana-cost, .asm-detail');
        const end = detail
          ? detail.getBoundingClientRect().left
          : row.getBoundingClientRect().right - parseFloat(getComputedStyle(row).paddingRight);
        return end - text.getBoundingClientRect().right;
      });
      if (box > 281 && Math.min(...gaps) > 24.5) rules.push('list-too-wide');
      return rules;
    },
    { width, field, height },
  );
}

interface Measured {
  name: string;
  kind: 'input' | 'select' | 'dropdown';
  rules: string[];
}

/** The control's name in the baseline, and how it looks at rest. */
function look(control: Locator, expected: number): Promise<Measured> {
  return control.evaluate((el, expected) => {
    const dropdown = el.matches('.asm-btn');
    const kind = dropdown ? 'dropdown' : el.tagName === 'SELECT' ? 'select' : 'input';
    const label = dropdown
      ? (el.getAttribute('aria-label') ?? el.getAttribute('title'))?.split(':')[0]
      : el.getAttribute('name') ||
        el.id ||
        el.getAttribute('aria-label') ||
        el.closest('label')?.childNodes[0]?.textContent?.trim() ||
        el.getAttribute('placeholder') ||
        el.classList[0];
    const rgba = (color: string) => {
      const [r, g, b, a = 1] = color.match(/[\d.]+/g)!.map(Number);
      return [r, g, b, a];
    };
    const over = (top: number[], under: number[]) =>
      [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3]));
    const luminance = (c: number[]) =>
      [0, 1, 2].reduce((sum, i) => {
        const v = c[i] / 255;
        const linear = v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
        return sum + [0.2126, 0.7152, 0.0722][i] * linear;
      }, 0);
    const fill = (node: Element | null): number[] => {
      if (!node) return [0, 0, 0];
      const color = rgba(getComputedStyle(node).backgroundColor);
      return color[3] === 1 ? color : over(color, fill(node.parentElement));
    };
    const rules: string[] = [];
    const style = getComputedStyle(el);
    // A dropdown whose words wrap keeps 8 px round them, so it grows past the control height.
    const words = dropdown ? el.querySelector('.asm-label') : null;
    const wraps =
      !!words &&
      words.getBoundingClientRect().height > 1.5 * parseFloat(getComputedStyle(words).lineHeight);
    const height = el.getBoundingClientRect().height;
    if (wraps ? height < expected : Math.abs(height - expected) > 0.5) rules.push('height');
    const inside = fill(el);
    const edge = over(rgba(style.borderTopColor), inside);
    const [dark, light] = [luminance(edge), luminance(inside)].sort((a, b) => a - b);
    if (!parseFloat(style.borderTopWidth) || (light + 0.05) / (dark + 0.05) < 3)
      rules.push('border-contrast');
    return { name: kind + ' ' + label, kind, rules };
  }, expected);
}

/** A field in use has one 2 px accent border on the fill it had at rest. */
function inUse(control: Locator): Promise<string[]> {
  return control.evaluate(async (el: HTMLElement) => {
    const rules: string[] = [];
    const rest = getComputedStyle(el).backgroundColor;
    el.focus({ preventScroll: true });
    await Promise.all(el.getAnimations().map((a) => a.finished.catch(() => undefined)));
    const used = getComputedStyle(el);
    const ring = used.outlineStyle === 'none' ? 0 : parseFloat(used.outlineWidth);
    const probe = document.body.appendChild(document.createElement('i'));
    probe.style.color = 'var(--accent)';
    const accent = getComputedStyle(probe).color;
    probe.remove();
    // A ring must lie on the border, not beside it.
    const one =
      (ring || parseFloat(used.borderTopWidth)) === 2 &&
      (!ring || parseFloat(used.outlineOffset) === -ring) &&
      (ring ? used.outlineColor : used.borderTopColor) === accent &&
      used.boxShadow === 'none';
    if (!one) rules.push('one-border-in-use');
    if (used.backgroundColor !== rest) rules.push('fill-changes-in-use');
    el.blur();
    return rules;
  });
}

/** A click alone must not open a list of suggestions; a list that does open is measured. */
async function clickRules(page: Page, input: Locator, info: TestInfo): Promise<string[]> {
  const lists = page.locator(LISTS);
  // Focusing the field for its in-use look may have opened its list; they close on a timer.
  await input.blur();
  await expect(lists).toHaveCount(0);
  await input.click({ timeout: 3000 });
  await settle(page);
  const rules: string[] = [];
  if (await lists.count()) {
    const faults = await suggestionRules(lists.first(), input, info);
    rules.push('opens-on-click', ...faults.map((rule) => rule + ' in its list'));
  }
  await input.blur();
  await expect(lists).toHaveCount(0);
  return rules;
}

type Option = { value: string; label: string; detail?: string };
const SHORT: Option[] = [{ value: 'a', label: 'Ab' }];
const LONG: Option[] = Array.from({ length: 30 }, (_, i) => ({
  value: 'o' + i,
  label: i ? 'Binder ' + i : 'Commander staples and trade wants',
  detail: '1234',
}));

/**
 * Give one app-select-menu these options, open it, measure the list and close it. `change`
 * spoils the open list first, for the test of the rule itself.
 */
async function list(
  page: Page,
  button: Locator,
  options: Option[],
  info: TestInfo,
  change?: (menu: Locator) => Promise<unknown>,
) {
  const host = button.locator('xpath=ancestor::app-select-menu[1]');
  await host.evaluate((el, options) => {
    const ng = (window as unknown as { ng: Record<string, (x: unknown) => unknown> }).ng;
    const menu = ng['getComponent'](el) as object;
    // A host that rebinds its own options must not take these back.
    Object.defineProperty(menu, 'options', { configurable: true, get: () => options, set() {} });
    ng['applyChanges'](menu);
  }, options);
  const trigger = (await button.boundingBox())!;
  await button.click({ timeout: 3000 });
  const menu = page.locator('.asm-menu');
  await expect(menu.getByRole('option')).toHaveCount(options.length);
  await settle(page);
  await change?.(menu);
  const height = ctlHeight(!!info.project.use.hasTouch, page.viewportSize()!.width);
  const phone = page.viewportSize()!.width < 640;
  const rules = await menu.evaluate(
    (el, { height, min, phone }) => {
      const rules: string[] = [];
      // The first option is the longest name.
      const row = el.querySelector('[role=option]')!;
      const tall = row.getBoundingClientRect().height;
      if (tall < height - 0.5 || (phone ? false : tall > height + 0.5)) rules.push('row-height');
      // The sheet is as wide as the phone by design.
      if (phone) return rules;
      const width = el.getBoundingClientRect().width;
      if (width < min - 0.5) rules.push('list-narrower-than-button');
      // A find field may hold the list wider than the button: by what it needs, at most 260 px.
      let widest = min;
      const find = el.querySelector<HTMLInputElement>('.find input');
      if (find) {
        const drawn = find.getBoundingClientRect().width;
        find.style.width = 'auto';
        const needs = Math.min(find.getBoundingClientRect().width, 260);
        find.style.width = '';
        widest = Math.max(min, needs + width - drawn);
      }
      if (width > widest + 1) {
        const name = row.querySelector('.name')!;
        const text = document.createRange();
        text.selectNodeContents(name);
        const detail = row.querySelector('.asm-detail');
        const end = detail
          ? detail.getBoundingClientRect().left
          : row.getBoundingClientRect().right - parseFloat(getComputedStyle(row).paddingRight);
        if (end - text.getBoundingClientRect().right > 24.5) rules.push('list-too-wide');
      }
      return rules;
    },
    { height, min: trigger.width, phone },
  );
  await host.evaluate((el) => {
    const ng = (window as unknown as { ng: Record<string, (x: unknown) => unknown> }).ng;
    const menu = ng['getComponent'](el) as { dismiss(): void };
    menu.dismiss();
    ng['applyChanges'](menu);
  });
  await expect(menu).toHaveCount(0);
  return rules;
}

/** Measures every field and dropdown in `scope`; `seen` counts them. */
async function measure(page: Page, scope: Locator, info: TestInfo) {
  const height = ctlHeight(!!info.project.use.hasTouch, page.viewportSize()!.width);
  const controls = scope.locator(FIELDS).filter({ visible: true });
  const count = await controls.count();
  const found: string[] = [];
  for (let i = 0; i < count; i++) {
    const control = controls.nth(i);
    const { name, kind, rules } = await look(control, height);
    // A dropdown shows that it is open, not that it is in use (check-open-state covers that).
    if (kind !== 'dropdown' && (await control.isEnabled())) rules.push(...(await inUse(control)));
    // The dropdown's own find field sits in its list; the list is measured with the dropdown.
    if (kind === 'input' && (await control.isEditable()))
      rules.push(...(await clickRules(page, control, info)));
    if (kind === 'dropdown' && (await control.isEnabled())) {
      for (const [size, options] of [
        ['one short option', SHORT],
        ['many long options', LONG],
      ] as const) {
        const faults = await list(page, control, options, info);
        rules.push(...faults.map((rule) => rule + ' with ' + size));
      }
    }
    found.push(...rules.map((rule) => name + ': ' + rule));
  }
  return { found, seen: count };
}

function check(info: TestInfo, screen: string, found: string[]) {
  const project = info.project.name as 'se-375';
  // Not de-duplicated: a second bad field with the same name is one more fault.
  const sorted = [...found].sort();
  expect(baseline.screens, 'list the screen in tools/baselines/fields.json').toContain(screen);
  const out = process.env['FIELD_OUT'];
  if (out) {
    mkdirSync(join(out, project), { recursive: true });
    writeFileSync(join(out, project, screen + '.json'), JSON.stringify(sorted));
  }
  const known = (baseline.browser as Record<string, Record<string, string[]>>)[project]?.[screen];
  expect(
    sorted,
    screen +
      ': a new finding is a broken rule; a missing one must leave tools/baselines/fields.json',
  ).toEqual([...(known ?? [])].sort());
}

const route = (id: string) => ROUTES.find((r) => r.id === id)!;
const SCREENS: SnapshotRoute[] = [
  route('home'),
  route('login'),
  route('register'),
  route('settings'),
  { id: 'account', path: '/account', ready: '.pe-input', signedIn: true },
  { id: 'security', path: '/account/security', ready: '#deck-privacy', signedIn: true },
  { id: 'recovery', path: '/recover-account', ready: '#recovery-email' },
  { id: 'explore', path: '/community/explore', ready: 'app-explore .explore-search' },
  route('commanders'),
  COMMANDER_ROUTE,
  { id: 'builder', path: '/deck/build', ready: '.ab-color', signedIn: true },
  {
    id: 'deck-detail',
    path: '/deck/' + deck.id,
    ready: '.detail-header .back-btn',
    signedIn: true,
  },
];

for (const screen of SCREENS) {
  test('fields and lists follow the rules on ' + screen.id, async ({ page, context }, info) => {
    await fonts(page, 'dejavu');
    await routeFixtures(page);
    await sweepFixtures(page, screen.id);
    await openRoute(page, context, screen);
    const { found, seen } = await measure(page, page.locator('body'), info);
    expect(seen, 'controls on ' + screen.id).toBeGreaterThan(0);
    // The deck's tag field is in the Tags panel: a phone opens it from More, a desktop from the
    // tags in the header.
    if (screen.id === 'deck-detail') {
      if (page.viewportSize()!.width < 640) await pickMore(page, 'Tags');
      else await page.locator('.deck-tag-summary').click();
      await settle(page);
      const tags = await measure(page, page.locator('.cp-panel--tags'), info);
      expect(tags.seen, 'controls in Tags').toBeGreaterThan(0);
      found.push(...tags.found);
    }
    check(info, screen.id, found);
  });
}

const DIALOGS = {
  binder: ['Filters', 'Card modal', 'Import cards'],
  binders: ['New Collection'],
  decks: ['New Deck', 'Import Deck'],
} satisfies Record<string, DialogName[]>;

for (const [screen, names] of Object.entries(DIALOGS)) {
  test('fields and lists follow the rules on ' + screen, async ({ page, context }, info) => {
    await fonts(page, 'dejavu');
    await openScreen(page, context, screen as keyof typeof DIALOGS);
    const all = await measure(page, page.locator('body'), info);
    // The Collections page has fields only in its window; the other two always show their search.
    if (screen !== 'binders') expect(all.seen, 'controls on ' + screen).toBeGreaterThan(0);
    for (const name of names) {
      const dialog = await openDialog(page, name);
      if (name === 'Card modal') await dialog.getByRole('tab', { name: 'Owned details' }).click();
      await settle(page);
      const { found, seen } = await measure(page, dialog, info);
      expect(seen, 'controls in ' + name).toBeGreaterThan(0);
      all.found.push(...found.map((f) => name + ' / ' + f));
      // Measuring blurred the focused control, and the dialog hears Escape only inside it.
      await dialog.locator('button:visible').first().focus();
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      await settle(page);
    }
    check(info, screen, all.found);
  });
}

// MtgEngine#889: the collection screens' fields, each as wide as what goes in it.
const wide = async (control: Locator) => Math.round((await control.boundingBox())!.width);

/** The width of the line a field stands in: its parent without the padding. */
const line = (control: Locator) =>
  control.evaluate((el) => {
    const parent = el.parentElement!;
    const style = getComputedStyle(parent);
    return Math.round(
      parent.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight),
    );
  });

/** A longer text field: labelled, in use as any field, 13 px type and 16 px on touch. */
async function textRules(area: Locator, info: TestInfo) {
  expect(await inUse(area)).toEqual([]);
  const touch = !!info.project.use.hasTouch;
  await expect(area).toHaveCSS('font-size', touch ? '16px' : '13px');
  await expect(area).toHaveCSS('border-radius', '8px');
  expect(await area.evaluate((el: HTMLTextAreaElement) => el.labels!.length)).toBe(1);
  expect(await wide(area)).toBe(await line(area));
}

const LOCATIONS = [
  { id: '1', name: 'Red binder' },
  { id: '2', name: 'Long box under the desk, second row from the window' },
];

test('New Collection and rename follow the field rules', async ({ page, context }, info) => {
  await fonts(page, 'dejavu');
  await openScreen(page, context, 'binders');
  const phone = page.viewportSize()!.width < 640;
  const dialog = await openDialog(page, 'New Collection');
  const name = dialog.locator('#create-collection-name');
  expect(await wide(name)).toBe(phone ? await line(name) : 260);
  await textRules(dialog.locator('textarea'), info);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  await page.locator('.menu-btn').first().click();
  await page.getByRole('menuitem', { name: 'Rename' }).click();
  const rename = page.locator('.rename-input');
  const height = ctlHeight(!!info.project.use.hasTouch, page.viewportSize()!.width);
  // The field takes the name's place and stops 4 px short of the tile's menu button, at 1280 too,
  // where that is under 260 px.
  const menu = await rect(page.locator('.menu-btn').first());
  expect(menu.left - (await rect(rename)).right).toBe(4);
  const { kind, rules } = await look(rename, height);
  expect([kind, ...rules]).toEqual(['input']);
});

test('copy details and locations follow the field rules', async ({ page, context }, info) => {
  await fonts(page, 'dejavu');
  await page.route('**/api/storage-locations', (r) => r.fulfill({ json: LOCATIONS }));
  await openScreen(page, context, 'binder');
  const phone = page.viewportSize()!.width < 640;
  const height = ctlHeight(!!info.project.use.hasTouch, page.viewportSize()!.width);
  const card = await openDialog(page, 'Card modal');
  await card.getByRole('tab', { name: 'Owned details' }).click();
  const meta = card.locator('app-collection-metadata');
  await textRules(card.locator('.modal-notes-input'), info);

  expect(await wide(meta.locator('input[name=purchasePrice]'))).toBe(120);
  expect(await wide(meta.locator('input[name=currency]'))).toBe(88);
  const tag = meta.locator('input[name=tagDraft]');
  const add = meta.getByRole('button', { name: 'Add', exact: true });
  expect(await wide(tag)).toBe(phone ? (await line(tag)) - 8 - (await wide(add)) : 260);

  // The picker's own search is the shared dropdown's.
  await meta.getByRole('button', { name: /^Location/ }).click();
  const search = page.locator('.asm-menu .find input');
  expect((await search.boundingBox())!.height).toBe(height);
  await page.keyboard.press('Escape');
  await expect(page.locator('.asm-menu')).toHaveCount(0);

  await meta.locator('.cm-manage').click();
  const manager = page.locator('app-location-manager, .lm-overlay').last();
  const find = manager.getByRole('textbox', { name: 'Find a location' });
  const first = await measure(page, manager, info);
  expect([first.seen, ...first.found]).toEqual([1]);
  await find.fill('red');
  await expect(manager.getByRole('button', { name: 'Clear search' })).toBeVisible();
  await find.fill('');

  await manager.getByRole('button', { name: 'Rename Red binder' }).click();
  const renamed = manager.getByRole('textbox', { name: 'New name for Red binder' });
  expect(await wide(renamed)).toBe(phone ? await line(renamed) : 260);
  const second = await measure(page, manager.locator('.lm-rename'), info);
  expect([second.seen, ...second.found]).toEqual([1]);
});

test('the location rename keeps Cancel and Save name whole on a narrow screen at 200% text', async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await fonts(page, 'dejavu');
  await page.route('**/api/storage-locations', (r) => r.fulfill({ json: LOCATIONS }));
  await openScreen(page, context, 'binder');
  await textScale(page, 2);
  const card = await openDialog(page, 'Card modal');
  await card.getByRole('tab', { name: 'Owned details' }).click();
  await card.locator('.cm-manage').click();
  const manager = page.locator('app-location-manager, .lm-overlay').last();
  await manager.getByRole('button', { name: 'Rename Red binder' }).click();
  await settle(page);
  const form = await rect(manager.locator('.lm-rename'));
  for (const name of ['Cancel', 'Save name']) {
    const button = await rect(manager.getByRole('button', { name, exact: true }));
    expect(button.left, name).toBeGreaterThanOrEqual(form.left);
    expect(button.right, name).toBeLessThanOrEqual(form.right);
  }
});

const rect = async (target: Locator) => {
  const { x, y, width, height } = (await target.boundingBox())!;
  const [left, top] = [Math.round(x), Math.round(y)];
  return { left, top, right: Math.round(x + width), bottom: Math.round(y + height) };
};

test('renaming a collection moves nothing in its tile', async ({ page, context }) => {
  await fonts(page, 'dejavu');
  await openScreen(page, context, 'binders');
  await settle(page);
  const tile = page.locator('.collection-card').first();
  const parts = async () => ({
    tile: await rect(tile),
    count: await rect(tile.locator('.card-count')),
    menu: await rect(tile.locator('.menu-btn')),
  });
  const before = await parts();
  const name = await rect(tile.locator('.col-link'));
  await tile.locator('.menu-btn').click();
  await page.getByRole('menuitem', { name: 'Rename' }).click();
  const field = tile.locator('.rename-input');
  await expect(field).toBeFocused();
  await settle(page);
  expect(await parts()).toEqual(before);
  const at = await rect(field);
  expect(at.left).toBe(name.left);
  // The field ends just short of the menu button (MtgEngine#889).
  expect(before.menu.left - at.right).toBe(4);
  expect(at.top).toBeGreaterThanOrEqual(before.tile.top);
  expect(at.top).toBeLessThan(name.bottom);
  // The field stops short of the description under it.
  expect(at.bottom).toBeLessThanOrEqual((await rect(tile.locator('.col-desc'))).top);
  await page.keyboard.press('Escape');
  await expect(field).toHaveCount(0);
  await settle(page);
  expect(await parts()).toEqual(before);
});

test(TOUCH_WIDE, async ({ page, context }) => {
  await fonts(page, 'dejavu');
  await openScreen(page, context, 'binders');
  for (const size of [
    { width: 744, height: 1133 },
    { width: 667, height: 375 },
  ]) {
    await resize(page, size);
    await settle(page);
    const tile = page.locator('.collection-card').first();
    await tile.locator('.menu-btn').click();
    await page.getByRole('menuitem', { name: 'Rename' }).click();
    const field = tile.locator('.rename-input');
    await expect(field).toBeFocused();
    await settle(page);
    // What is drawn on top along the field's top and bottom edges is the field itself.
    await field.scrollIntoViewIfNeeded();
    const onTop = await field.evaluate((el) => {
      // The cover lets clicks through, so a hit test skips it unless it is asked to answer one.
      const cover = el.closest('.collection-card')!.querySelector<HTMLElement>('.col-cover')!;
      cover.style.pointerEvents = 'auto';
      const box = el.getBoundingClientRect();
      const hits = [box.top + 1, box.bottom - 1].flatMap((y) =>
        [box.left + 12, box.left + box.width / 2, box.right - 12].map(
          (x) => document.elementFromPoint(x, y) === el,
        ),
      );
      cover.style.pointerEvents = '';
      return hits;
    });
    expect(onTop, `${size.width}x${size.height}`).toEqual(Array(6).fill(true));
    await field.press('Escape');
    await expect(field).toHaveCount(0);
  }
});

test('a collection tile opens from its cover, its description and its count', async ({
  page,
  context,
}) => {
  await openScreen(page, context, 'binders');
  await settle(page);
  for (const part of ['.col-cover', '.col-desc', '.card-count']) {
    const at = await rect(page.locator('.collection-card').first().locator(part));
    // The point, not the part: the link's own layer is what has to take the click.
    await page.mouse.click((at.left + at.right) / 2, (at.top + at.bottom) / 2);
    await expect(page, part).toHaveURL(/\/collection\/[^/]+$/);
    // Back, not a reload: a reload draws the start-up splash over the list.
    await page.goBack();
    await settle(page);
  }
});

for (const scale of [1, 2] as const) {
  test(`a refused rename of a long name says why under its field at ${scale * 100}% text`, async ({
    page,
    context,
  }) => {
    await fonts(page, 'dejavu');
    await openScreen(page, context, 'binders');
    const name = 'Trade binder with every spare card from the last three sets and more';
    await page.route('**/api/collections', async (r) => {
      const [first, ...rest] = collections;
      await r.fulfill({ json: [{ ...first, name }, ...rest] });
    });
    await page.route('**/api/collections/*', (r) =>
      r.request().method() === 'PUT'
        ? r.fulfill({ status: 400, json: { detail: 'That name is taken.' } })
        : r.fallback(),
    );
    await page.reload();
    await settle(page);
    // After the load: the app writes its own text size as it boots.
    await textScale(page, scale);
    const tile = page.locator('.collection-card').first();
    const title = await rect(tile.locator('.col-name'));
    const before = await rect(tile);
    await tile.locator('.menu-btn').click();
    await page.getByRole('menuitem', { name: 'Rename' }).click();
    const field = tile.locator('.rename-input');
    await settle(page);
    // A long name keeps its lines, so the tile keeps its size (focus may scroll the page).
    const size = (box: Awaited<ReturnType<typeof rect>>) => [
      box.right - box.left,
      box.bottom - box.top,
    ];
    expect(size(await rect(tile))).toEqual(size(before));
    await field.fill('Taken');
    await field.press('Enter');
    const reason = tile.locator('.save-error');
    await expect(reason).toBeVisible();
    await settle(page);
    const [box, said] = [await rect(field), await rect(reason)];
    expect(said.top - box.bottom).toBeGreaterThanOrEqual(0);
    expect(said.top - box.bottom).toBeLessThanOrEqual(8);
    // The sentence uses the room the name held: the tile grows only past it.
    const room = title.bottom - said.top;
    const grew = size(await rect(tile))[1] - size(before)[1];
    expect(grew).toBeLessThanOrEqual(Math.max(0, said.bottom - said.top - room) + 2);

    // A narrower window wraps the name anew; the field stays at the name's first line.
    await page.setViewportSize({ width: page.viewportSize()!.width - 55, height: 700 });
    await settle(page);
    const narrow = [await rect(field), await rect(tile.locator('.col-name'))];
    expect(narrow[0].bottom - narrow[1].top).toBeLessThanOrEqual(45);
    expect(narrow[0].bottom - narrow[1].top).toBeGreaterThanOrEqual(20);
  });
}

test('copy details stand in lines, and the notes grow with their text', async ({
  page,
  context,
}) => {
  await fonts(page, 'dejavu');
  await page.route('**/api/storage-locations', (r) => r.fulfill({ json: LOCATIONS }));
  await openScreen(page, context, 'binder');
  const card = await openDialog(page, 'Card modal');
  await card.getByRole('tab', { name: 'Owned details' }).click();
  await settle(page);
  const meta = card.locator('app-collection-metadata');

  const notes = card.locator('.modal-notes-input');
  const lines = () =>
    notes.evaluate((el) => {
      const style = getComputedStyle(el);
      const inside =
        el.getBoundingClientRect().height -
        parseFloat(style.paddingTop) -
        parseFloat(style.paddingBottom) -
        2 * parseFloat(style.borderTopWidth);
      return Math.round(inside / parseFloat(style.lineHeight));
    });
  expect(await lines()).toBe(3);
  await notes.fill('a\nb\nc\nd\ne');
  expect(await lines()).toBe(5);
  await notes.fill(Array.from({ length: 20 }, (_, i) => 'line ' + i).join('\n'));
  expect(await lines()).toBe(8);
  // Back to the stored (empty) text, so leaving the field saves nothing.
  await notes.fill('');
  expect(await lines()).toBe(3);

  const button = (name: string) => meta.locator(`button.asm-btn[aria-label^="${name}"]`);
  if (page.viewportSize()!.width >= 640) {
    const top = (await rect(button('Finish'))).top;
    expect((await rect(button('Language of these copies'))).top).toBe(top);
    expect((await rect(button('Condition'))).top).toBe(top);
  }
  const price = meta.locator('input[name=purchasePrice]');
  const currency = meta.locator('input[name=currency]');
  await price.scrollIntoViewIfNeeded();
  expect((await rect(currency)).top).toBe((await rect(price)).top);
  const apart = async () => {
    const [p, c] = [await rect(price), await rect(currency)];
    return [c.left - p.left, c.top - p.top];
  };
  const rest = await apart();
  await price.fill('1.234');
  await currency.fill('US');
  // Each sentence is under its own field, and neither field has moved the other.
  expect(await apart()).toEqual(rest);
  const errors = meta.locator('.cm-field-error');
  await expect(errors).toHaveCount(2);
  for (const [i, field] of [price, currency].entries()) {
    const [said, own] = [await rect(errors.nth(i)), await rect(field)];
    expect(said.left).toBe(own.left);
    expect(said.top).toBeGreaterThanOrEqual(own.bottom);
    if (i === 0) expect(said.right).toBeLessThan((await rect(currency)).left);
  }
});

test('the cover search follows the field rules', async ({ page, context }, info) => {
  await fonts(page, 'dejavu');
  await openScreen(page, context, 'binders');
  await page.locator('.menu-btn').first().click();
  await page.getByRole('menuitem', { name: 'Set Cover Image' }).click();
  const picker = page.locator('app-cover-picker-modal');
  const search = picker.getByRole('textbox', { name: 'Search any card by name' });
  await expect(search).toBeFocused();
  await settle(page);
  const first = await measure(page, picker, info);
  expect([first.seen, ...first.found]).toEqual([1]);
  const phone = page.viewportSize()!.width < 640;
  expect(await wide(search)).toBe(phone ? await line(picker.locator('.cp-search')) : 480);
  await search.fill('Acorn');
  await expect(picker.getByRole('button', { name: 'Clear search' })).toBeVisible();
});

test('only the find field may hold a list wider than its button', async ({
  page,
  context,
}, info) => {
  test.skip(page.viewportSize()!.width < 640, 'a phone shows the list as a sheet');
  await fonts(page, 'dejavu');
  await openScreen(page, context, 'binder');
  const dialog = await openDialog(page, 'Filters');
  const button = (name: string) => dialog.locator(`button.asm-btn[aria-label^="${name}"]`);
  const wider = (menu: Locator) =>
    menu.evaluate((el) => (el.style.width = el.getBoundingClientRect().width + 40 + 'px'));
  // Tag has a find field, Language has none.
  expect(await list(page, button('Tag'), SHORT, info)).toEqual([]);
  expect(await list(page, button('Tag'), SHORT, info, wider)).toEqual(['list-too-wide']);
  expect(await list(page, button('Language'), SHORT, info, wider)).toEqual(['list-too-wide']);
  // A find field that asks for more than 260 px widens nothing past that.
  const long = (menu: Locator) =>
    menu.locator('.find input').evaluate((el: HTMLInputElement) => (el.size = 60));
  expect(await list(page, button('Tag'), SHORT, info, long)).toEqual(['list-too-wide']);
});

// Fields behind a button on their screen.
for (const panel of [
  { screen: 'add-cards', scope: 'app-card-search-panel' },
  { screen: 'deck-suggest', scope: 'app-deck-suggestions-panel' },
]) {
  test('fields and lists follow the rules on ' + panel.screen, async ({ page, context }, info) => {
    await fonts(page, 'dejavu');
    if (panel.screen === 'add-cards') await openScreen(page, context, 'binder');
    else {
      await routeFixtures(page);
      // The focus field shows only for a deck with a commander.
      await page.route('**/api/decks/' + deck.id, (r) =>
        r.fulfill({
          json: { ...deck, format: 'commander', commanderOracleId: deck.cards[0].oracleId },
        }),
      );
      await openRoute(page, context, SCREENS.find((s) => s.id === 'deck-detail')!);
    }
    // The binder has its own button; the deck keeps Suggest in More.
    if (panel.screen === 'add-cards')
      await page.locator('button:has-text("Add cards")').first().click();
    else await openDeckDrawer(page, 'suggest');
    await settle(page);
    const { found, seen } = await measure(page, page.locator(panel.scope), info);
    expect(seen, 'controls on ' + panel.screen).toBeGreaterThan(0);
    check(info, panel.screen, found);
  });
}

for (const [kind, count, title] of [
  ['one short', 1, 'Atog'],
  // The list shows 8 at most.
  ['many long', 8, 'Atog, Keeper of Forgotten Lands'],
] as const) {
  test(
    'the collection search suggestions follow the rules with ' + kind + ' names',
    async ({ page, context }, info) => {
      await fonts(page, 'dejavu');
      const data = JSON.parse(
        readFileSync(join(__dirname, 'fixtures', 'collection-detail.json'), 'utf8'),
      );
      const card = data.cards[1];
      data.cards = Array.from({ length: count }, (_, i) => ({
        ...card,
        id: card.id.slice(0, -2) + String(10 + i),
        cardDetails: { ...card.cardDetails, name: i ? title + ' ' + i : title, manaCost: '{W}' },
      }));
      await page.route('**/api/collections/*/query', (r) => r.fulfill({ json: data }));
      await openScreen(page, context, 'binder');
      const input = page.locator('app-binder-search:visible input');
      await input.fill('A');
      const menu = page.locator('app-binder-search [role=listbox]');
      await expect(menu.getByRole('option')).toHaveCount(count);
      await settle(page);
      const found = await suggestionRules(menu, input, info);
      check(
        info,
        'suggestions-' + count,
        found.map((rule) => 'suggestions collection search: ' + rule),
      );
    },
  );
}

// MtgEngine#889, second slice: the bulk tools and the Move window.
const TAG_NAMES = ['Ramp', 'Rampage', 'Rat', 'Trade', 'Card draw with the commander out'];

/** Answers a tag lookup as the server does (names that start with the text), and not at once. */
const answerTags = (page: Page, saved: () => string[] | null) =>
  page.route('**/api/collections/*/filter-choices', async (r) => {
    const prefix = String(r.request().postDataJSON().tagPrefix ?? '').toLowerCase();
    await new Promise((done) => setTimeout(done, 400));
    const names = saved();
    return names
      ? r.fulfill({
          json: {
            types: ['Creature'],
            tags: names.filter((t) => t.toLowerCase().startsWith(prefix)),
          },
        })
      : r.fulfill({ status: 500, json: {} });
  });

/** Selects the first card and opens the bulk editor. */
const openBulk = async (page: Page) => {
  await page.locator('.collection-select').press('Enter');
  await page.locator('.tile-select').first().press('Space');
  await page.locator('.select-edit-btn').press('Enter');
  const dialog = page.locator('.bulk-panel');
  await expect(dialog).toBeVisible();
  await settle(page);
  return dialog;
};

/** The press in the middle of a button reaches it: nothing lies over it. */
const uncovered = (button: Locator) =>
  button.evaluate((el) => {
    const box = el.getBoundingClientRect();
    const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
    // What lies there instead, so a failure names it.
    return el.contains(hit) || `${hit?.tagName} ${hit?.className} at ${Math.round(box.y)}`;
  });

test('the tag list keeps up with a slow answer', async ({ page, context }) => {
  await fonts(page, 'dejavu');
  await openScreen(page, context, 'binder');
  let saved: string[] | null = TAG_NAMES;
  await answerTags(page, () => saved);
  const sent: Record<string, unknown>[] = [];
  await page.route('**/api/collections/*/cards/bulk', (r) => {
    sent.push(r.request().postDataJSON());
    return r.fulfill({ status: 500, json: {} });
  });
  const dialog = await openBulk(page);
  const tag = dialog.locator('input[name="tag"]');
  const list = page.getByRole('listbox', { name: 'Saved tags' });
  const add = dialog.locator('.bulk-apply');
  const answered = () => page.waitForResponse('**/api/collections/*/filter-choices');

  // Nothing to offer, before the answer and after it: no list over the buttons.
  let answer = answered();
  await tag.pressSequentially('qq');
  // Read once, while the answer is still on its way: a wait would pass when the list went.
  expect(await list.count()).toBe(0);
  expect(await uncovered(add)).toBe(true);
  await answer;
  await expect(list).toHaveCount(0);
  // Escape while the answer is on its way leaves the window and the words.
  await tag.fill('zz');
  await tag.press('Escape');
  await expect(dialog).toBeVisible();
  await expect(tag).toHaveValue('zz');
  // The only match is what is typed.
  answer = answered();
  await tag.fill('Rat');
  await answer;
  await expect(list).toHaveCount(0);

  // The marked name goes with the answer: the next Enter saves nothing.
  answer = answered();
  await tag.fill('r');
  await answer;
  await expect(list.getByRole('option')).toHaveText(['Ramp', 'Rampage', 'Rat']);
  saved = ['Ramp', 'Rat'];
  answer = answered();
  await tag.press('a');
  await tag.press('ArrowDown');
  await tag.press('ArrowDown');
  await expect(list.getByRole('option', { selected: true })).toHaveText('Rampage');
  await answer;
  await expect(list.getByRole('option')).toHaveText(['Ramp', 'Rat']);
  await expect(list.getByRole('option', { selected: true })).toHaveCount(0);
  await tag.press('Enter');
  await settle(page);
  expect(sent).toEqual([]);
  await tag.press('Enter');
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0]['tag']).toBe('ra');

  // No saved name starts so: one line under the field says what to do, over no button.
  await tag.fill('zebra');
  const line = dialog.locator('app-suggest-field .line');
  await expect(line).toHaveText('No saved tag. Add tag makes it.');
  expect((await rect(line)).top).toBeGreaterThanOrEqual((await rect(tag)).bottom);
  expect((await rect(line)).bottom).toBeLessThanOrEqual((await rect(add)).top);
  expect(await uncovered(add)).toBe(true);

  // A failed load: one line under the field, there while more is typed.
  saved = null;
  await tag.fill('x');
  const failed = line.filter({ hasText: 'Could not load tags.' });
  await expect(failed).toBeVisible();
  expect(await uncovered(add)).toBe(true);
  expect((await rect(failed)).top).toBeGreaterThanOrEqual((await rect(tag)).bottom);
  await tag.press('y');
  expect(await failed.count()).toBe(1);
});

// CLAUDE.md "After 8 and a half rows it scrolls": the half row says there are more.
test('the tag list shows eight and a half rows before it scrolls', async ({
  page,
  context,
}, info) => {
  test.skip(page.viewportSize()!.width < 640, 'a phone list also stops short of the keyboard');
  await openScreen(page, context, 'binder');
  await answerTags(page, () => Array.from({ length: 12 }, (_, i) => 'Ramp ' + i));
  const dialog = await openBulk(page);
  await dialog.locator('input[name="tag"]').press('r');
  const list = page.getByRole('listbox', { name: 'Saved tags' });
  await expect(list.getByRole('option')).toHaveCount(12);
  await settle(page);
  // What shows under the list's top padding, in rows.
  const shown = await list.evaluate(
    (el) => el.clientHeight - parseFloat(getComputedStyle(el).paddingTop),
  );
  expect(shown / ctlHeight(!!info.project.use.hasTouch, page.viewportSize()!.width)).toBeCloseTo(
    8.5,
    1,
  );
});

test('a count the Move window cannot send says what to enter', async ({ page, context }) => {
  await fonts(page, 'dejavu');
  await openScreen(page, context, 'binder');
  const card = await openDialog(page, 'Card modal');
  await card.locator('.modal-title-btn').click();
  const dialog = page.getByRole('dialog', { name: 'Move Card' });
  await expect(dialog).toBeVisible();
  await settle(page);
  let writes = 0;
  page.on('request', (r) => {
    if (r.url().includes('/api/') && r.method() !== 'GET') writes++;
  });
  await dialog.getByLabel('New collection').fill('Trade');
  const count = dialog.getByRole('spinbutton', { name: 'Regular, 1 available' });
  const move = dialog.locator('.picker-confirm');
  for (const typed of ['5', '0', '']) {
    await count.fill(typed);
    await move.click();
    await expect(count, typed).toHaveAttribute('aria-invalid', 'true');
    await expect(count, typed).toBeFocused();
    await expect(count, typed).toHaveAccessibleDescription('Enter 1.');
    const line = dialog.locator('.picker-count-error');
    await expect(line, typed).toBeInViewport({ ratio: 1 });
    // One size for every error line: the shared save error's.
    await expect(line, typed).toHaveCSS('font-size', '13px');
    expect((await rect(line)).top).toBeGreaterThanOrEqual((await rect(count)).bottom);
    expect(await count.evaluate((el) => getComputedStyle(el).borderTopColor)).toBe(
      await line.evaluate((el) => getComputedStyle(el).color),
    );
  }
  expect(writes).toBe(0);
  await count.fill('1');
  await expect(count).not.toHaveAttribute('aria-invalid', 'true');
  await expect(dialog.locator('.picker-count-error')).toHaveCount(0);
});

test('the bulk tools follow the field rules', async ({ page, context }, info) => {
  await fonts(page, 'dejavu');
  await openScreen(page, context, 'binder');
  await answerTags(page, () => TAG_NAMES);
  const sent: Record<string, unknown>[] = [];
  await page.route('**/api/collections/*/cards/bulk', (r) => {
    sent.push(r.request().postDataJSON());
    return r.fulfill({ status: 500, json: {} });
  });
  await page.locator('.collection-select').press('Enter');
  await page.locator('.tile-select').first().press('Space');
  await page.locator('.select-edit-btn').press('Enter');
  const dialog = page.locator('.bulk-panel');
  await expect(dialog).toBeVisible();
  await settle(page);

  const tag = dialog.locator('input[name="tag"]');
  await expect(dialog.locator('datalist')).toHaveCount(0);
  const add = await measure(page, dialog, info);
  expect(add.found).toEqual([]);
  expect(add.seen).toBe(1);
  // OWNER 2027-01-01, this window only (MtgEngine#1207): the field is as wide as the tabs.
  const chooser = dialog.locator('.actions, .bulk-act').filter({ visible: true });
  expect(await wide(tag)).toBe(await wide(chooser));

  // Suggestions open on what is typed, and only then.
  const list = page.getByRole('listbox', { name: 'Saved tags' });
  await tag.click();
  await expect(list).toHaveCount(0);
  await tag.press('r');
  await expect(list.getByRole('option')).toHaveText(['Ramp', 'Rampage', 'Rat']);
  // The same exception: the list is exactly the field's width, past the 420 px list rule.
  expect(await wide(list)).toBe(await wide(tag));
  const listRules = await suggestionRules(list, tag, info);
  expect(listRules.filter((rule) => !['list-width', 'list-too-wide'].includes(rule))).toEqual([]);
  await tag.press('ArrowDown');
  await tag.press('Enter');
  await expect(tag).toHaveValue('Ramp');
  await expect(list).toHaveCount(0);
  expect(sent, 'Enter on a suggestion takes it and sends nothing').toEqual([]);
  // Escape closes the list alone and keeps the text.
  await tag.press('ArrowDown');
  await expect(list).toBeVisible();
  await tag.press('Escape');
  await expect(list).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await expect(tag).toHaveValue('Ramp');
  // A click takes a suggestion, and Enter with the list shut saves as before.
  await tag.fill('tra');
  await list.getByRole('option', { name: 'Trade' }).click();
  await expect(tag).toHaveValue('Trade');
  await expect(tag).toBeFocused();
  await tag.press('Enter');
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0]['tag']).toBe('Trade');

  await dialog.getByRole('tab', { name: 'Set condition' }).click();
  await settle(page);
  const condition = await measure(page, dialog, info);
  expect(condition.found).toEqual([]);
  expect(condition.seen).toBe(1);
  await expect(dialog.locator('select')).toHaveCount(0);
  // Measuring gave the dropdown its own options: open the tab again for the real ones.
  await dialog.getByRole('tab', { name: 'Add tag' }).click();
  await dialog.getByRole('tab', { name: 'Set condition' }).click();
  await dialog.getByRole('combobox', { name: 'Condition: Near mint' }).click();
  await page.getByRole('option', { name: 'Lightly played' }).click();
  await dialog.locator('.bulk-apply').click();
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1]['condition']).toBe('LP');
  // Escape in the dropdown closes the dropdown alone.
  await dialog.getByRole('combobox', { name: 'Condition: Lightly played' }).press('ArrowDown');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('option')).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await dialog.locator('.bulk-cancel').click();
  await expect(dialog).toBeHidden();
});

test('the Move Card window follows the field rules', async ({ page, context }, info) => {
  await fonts(page, 'dejavu');
  await openScreen(page, context, 'binder');
  const card = await openDialog(page, 'Card modal');
  await card.locator('.modal-title-btn').click();
  const dialog = page.getByRole('dialog', { name: 'Move Card' });
  await expect(dialog).toBeVisible();
  await settle(page);
  const phone = page.viewportSize()!.width < 640;
  const name = dialog.getByLabel('New collection');
  const counts = dialog.locator('input[type=number]');
  const found = await measure(page, dialog, info);
  expect(found.found).toEqual([]);
  expect(found.seen).toBe(1 + (await counts.count()));
  expect(await wide(name)).toBe(phone ? await line(name) : 260);
  for (const count of await counts.all()) expect(await wide(count)).toBe(88);
  await expect(name).toHaveAttribute('placeholder', /^e\.g\. /);
});

/** The widths a count or a condition is looked at: a phone's two, or a desktop. */
const narrowWidths = (info: TestInfo) => (info.project.name === 'se-375' ? [375, 320] : [1280]);

/** One line of text, measured on the words themselves. */
const textLines = (target: Locator) =>
  target.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    return new Set(Array.from(range.getClientRects(), (r) => Math.round(r.top))).size;
  });

test('the Move Card window keeps each count and its total on one line', async ({
  page,
  context,
}, info) => {
  await fonts(page, 'dejavu');
  await openScreen(page, context, 'binder');
  const card = await openDialog(page, 'Card modal');
  await card.locator('.modal-title-btn').click();
  const dialog = page.getByRole('dialog', { name: 'Move Card' });
  await expect(dialog).toBeVisible();
  const held = (quantity: number, quantityFoil: number) =>
    dialog.evaluate(
      (el, counts) => {
        const ng = (
          window as unknown as {
            ng: {
              getOwningComponent(el: Element): Record<string, unknown>;
              applyChanges(c: object): void;
            };
          }
        ).ng;
        const c = ng.getOwningComponent(el);
        Object.assign(c, {
          quantities: counts,
          normal: counts.quantity,
          foil: counts.quantityFoil,
        });
        ng.applyChanges(c);
      },
      { quantity, quantityFoil },
    );

  await held(12, 3);
  for (const width of narrowWidths(info)) {
    for (const scale of [1, 2] as const) {
      const where = `${width} at ${scale * 100}%`;
      await resize(page, { width, height: 700 });
      await textScale(page, scale);
      await settle(page);
      // The example in the new collection's field fits too.
      await noCutText(page, '.picker-field:has(.picker-name)', { where });
      const blocks: { left: number; top: number }[] = [];
      for (const [finish, count] of [
        ['Regular', 12],
        ['Foil', 3],
      ] as const) {
        const name = `${finish}, ${count} available`;
        const field = dialog.getByRole('spinbutton', { name });
        await expect(field, where).toBeVisible();
        const label = dialog.locator('.picker-count', {
          has: page.getByRole('spinbutton', { name }),
        });
        expect(await textLines(label.locator('.picker-count-name')), where).toBe(1);
        const total = label.locator('.picker-count-total');
        await expect(total, where).toHaveText(`of ${count}`);
        const [f, t] = [await rect(field), await rect(total)];
        expect(t.left - f.right, where).toBe(8);
        expect(Math.abs(t.top + t.bottom - f.top - f.bottom), where).toBeLessThanOrEqual(2);
        blocks.push(await rect(label));
      }
      // Side by side, or one under the other: never staggered.
      const [a, b] = blocks;
      expect(a.top === b.top || a.left === b.left, where).toBe(true);
    }
  }

  // No foil copy to move: no foil field, as with etched.
  await held(12, 0);
  await expect(dialog.getByRole('spinbutton', { name: /^Foil/ })).toHaveCount(0);
  await expect(dialog.getByRole('spinbutton', { name: 'Regular, 12 available' })).toBeVisible();
});

// OWNER 2027-01-01 (MtgEngine#1207): in this window a dropdown is as wide as the tabs.
test('the condition dropdown is as wide as the field and says its words on one line', async ({
  page,
  context,
}, info) => {
  await fonts(page, 'dejavu');
  await openScreen(page, context, 'binder');
  await page.locator('.collection-select').press('Enter');
  await page.locator('.tile-select').first().press('Space');
  await page.locator('.select-edit-btn').press('Enter');
  const dialog = page.locator('.bulk-panel');
  await dialog.getByRole('tab', { name: 'Set condition' }).click();
  const button = dialog.getByRole('combobox', { name: /^Condition/ });
  for (const width of info.project.name === 'se-375' ? [375] : [1280]) {
    for (const scale of [1, 2] as const) {
      await resize(page, { width, height: 667 });
      await textScale(page, scale);
      await settle(page);
      expect(await textLines(button.locator('.asm-label')), `${scale}`).toBe(1);
      expect(await wide(button), `${scale}`).toBe(await wide(dialog.locator('.bulk-field')));
    }
  }
});

test('a long Move window searches with the shared field', async ({ page, context }, info) => {
  await fonts(page, 'dejavu');
  await openScreen(page, context, 'binder');
  const rows = collections as unknown as Record<string, unknown>[];
  await page.route('**/api/collections', (r) =>
    r.fulfill({
      json: Array.from({ length: 10 }, (_, i) => ({
        ...rows[0],
        id: i ? 'extra-' + i : rows[0]['id'],
        name: 'Binder ' + i,
      })),
    }),
  );
  await page.reload();
  await page.locator('.intro-skip').press('Enter');
  await page.locator('.collection-select').press('Enter');
  await page.locator('.tile-select').first().press('Space');
  await page.locator('.select-move-btn').press('Enter');
  const dialog = page.locator('.picker-modal');
  const search = dialog.getByRole('textbox', { name: 'Search collections' });
  await expect(search).toBeFocused();
  await settle(page);
  const found = await measure(page, dialog, info);
  expect(found.found).toEqual([]);
  const phone = page.viewportSize()!.width < 640;
  if (phone) expect(await wide(search)).toBe(await line(search));
  else expect(await wide(search)).toBeLessThanOrEqual(480);
  await search.fill('Binder 3');
  await expect(dialog.getByRole('radio')).toHaveCount(1);
  await dialog.getByRole('button', { name: 'Clear search' }).click();
  await expect(search).toHaveValue('');
  await expect(search).toBeFocused();
  await expect(dialog.getByRole('radio')).toHaveCount(9);
  await dialog.locator('.picker-cancel').click();
  await expect(dialog).toBeHidden();
});

// MtgEngine#889, second slice: the import window's card name and its dropdowns.
test('the import window follows the field rules', async ({ page, context }, info) => {
  await fonts(page, 'dejavu');
  await openScreen(page, context, 'binder');
  const card = (set: string, number: string, setName: string) => ({
    scryfallId: `${set}-${number}`,
    oracleId: 'bolt',
    name: 'Lightning Bolt',
    setCode: set,
    setName,
    collectorNumber: number,
    imageUriSmall: null,
    finishes: ['nonfoil', 'foil'],
    owned: { nonfoil: 0, foil: 0, etched: 0 },
  });
  const printings = [card('m11', '149', 'Magic 2011'), card('sld', '84', 'Secret Lair Drop')];
  const row = (line: number, name: string, status: string, candidates: object[]) => ({
    line,
    status,
    reason: 'Choose which printing.',
    name,
    finish: 'nonfoil',
    quantity: 1,
    language: 'en',
    oracleId: status === 'unmatched' ? null : 'bolt',
    match: null,
    candidates,
    board: 'main',
  });
  const rows = [
    row(1, 'Lightning Bolt', 'ambiguous', printings),
    row(2, 'Lightnig Bolt', 'unmatched', []),
  ];
  await page.route(/\/api\/collections\/[^/]+\/import\/preview/, (r) =>
    r.fulfill({ json: { source: 'text', rows, newLocations: [] } }),
  );
  await page.route(/\/api\/cards\/by-name/, (r) =>
    r.fulfill({ json: { oracleId: 'bolt', name: 'Lightning Bolt' } }),
  );
  await page.route(/\/api\/cards\/bolt\/printings/, (r) => r.fulfill({ json: printings }));

  const dialog = await openDialog(page, 'Import cards');
  await dialog
    .locator('input[type=file]')
    .setInputFiles({ name: 'list.txt', mimeType: 'text/plain', buffer: Buffer.from('1 Bolt') });
  await dialog.getByRole('button', { name: 'Preview import' }).click();
  await dialog.getByRole('button', { name: 'Fix Lightnig Bolt' }).click();
  const name = dialog.getByLabel('Card name');
  await settle(page);
  const phone = page.viewportSize()!.width < 640;
  const found = await measure(page, dialog, info);
  expect(found.found).toEqual([]);
  expect(found.seen).toBe(2);
  if (phone) expect(await wide(name)).toBe(await line(name));
  else expect(await wide(name)).toBe(260);
  // Enter looks the typed name up, as before, and its printings arrive under it.
  await name.fill('Lightning Bolt');
  await name.press('Enter');
  await expect(dialog.getByRole('combobox', { name: /^Printing/ })).toHaveCount(2);
  await settle(page);
  expect((await measure(page, dialog, info)).found).toEqual([]);
});

// MtgEngine#889, last slice: the Filters and View panels. The Filters panel hides a dropdown
// with one value, so a binder with several of each is answered here, as the server names them.
const CHOICES = {
  types: ['Creature', 'Instant'],
  colors: ['W', 'U'],
  cmc: ['1', '2'],
  rarities: ['common', 'rare'],
  finish: ['nonfoil', 'foil'],
  condition: ['NM', 'LP'],
  language: ['en', 'ja'],
  set: [
    { code: 'm11', name: 'Magic 2011' },
    { code: 'ltr', name: 'The Lord of the Rings: Tales of Middle-earth Commander' },
  ],
  location: LOCATIONS,
  hasNoLocation: true,
  duplicatesOnly: true,
  uniform: [],
};

async function openRichBinder(page: Page, context: BrowserContext) {
  await fonts(page, 'dejavu');
  await page.route('**/api/storage-locations', (r) => r.fulfill({ json: LOCATIONS }));
  await openScreen(page, context, 'binder');
  await page.route('**/api/collections/*/filter-choices', (r) => {
    const prefix = String(r.request().postDataJSON().tagPrefix ?? '').toLowerCase();
    const tags = TAG_NAMES.filter((t) => t.toLowerCase().startsWith(prefix));
    return r.fulfill({ json: { ...CHOICES, tags } });
  });
}

test('the Filters panel dropdowns follow the field rules', async ({ page, context }, info) => {
  await openRichBinder(page, context);
  const dialog = await openDialog(page, 'Filters');
  const { found, seen } = await measure(page, dialog, info);
  expect(found).toEqual([]);
  // Set, Location, Language and Tag; sorting is the View panel's on a collection.
  expect(seen).toBe(4);
});

test('the View panel dropdowns follow the field rules', async ({ page, context }, info) => {
  await openRichBinder(page, context);
  const view = await openDialog(page, 'View');
  const { found, seen } = await measure(page, view, info);
  expect(found).toEqual([]);
  expect(seen).toBe(2);
});

/** The widest dropdown button drawn in `scope`. */
const widestSelect = (scope: Locator) =>
  scope
    .locator('.asm-btn')
    .evaluateAll((els) =>
      Math.max(
        0,
        ...els.filter((e) => e.checkVisibility()).map((e) => e.getBoundingClientRect().width),
      ),
    );

// CLAUDE.md "The button fits the chosen text up to 240 px, then wraps": at every text size.
test('a long filter value stops at 240 px and wraps, at every text size', async ({
  page,
  context,
}) => {
  await openRichBinder(page, context);
  const dialog = await openDialog(page, 'Filters');
  const button = dialog.getByRole('combobox', { name: /^Location/ });
  await button.click();
  await page.getByRole('option', { name: LOCATIONS[1].name }).click();
  for (const scale of [1, 2] as const) {
    await textScale(page, scale);
    await settle(page);
    const box = await rect(button);
    expect(box.right - box.left, `${scale}`).toBeCloseTo(240, 0);
    expect(await textLines(button.locator('.asm-label')), `${scale}`).toBeGreaterThan(1);
    expect(await widestSelect(dialog), `${scale}`).toBeLessThanOrEqual(240.5);
  }
});

// ui-strict: 8 px round the text of a wrapped control; at large text the arrow and the sides give
// their room to the words.
test('at 200% on a phone a wrapped dropdown keeps 8 px and its words whole', async ({
  page,
  context,
}) => {
  test.skip(page.viewportSize()!.width >= 640, 'a phone');
  await openRichBinder(page, context);
  await fonts(page, 'system');
  test.skip(await wideFace(page), 'the wide face breaks "Moderately" and "Commanders"');
  const filters = await openDialog(page, 'Filters');
  await filters.getByRole('combobox', { name: /^Location/ }).click();
  await page.getByRole('option', { name: LOCATIONS[1].name }).click();
  await textScale(page, 2);
  await settle(page);
  const location = filters.getByRole('combobox', { name: /^Location/ });
  const room = await location.evaluate((el) => {
    const words = el.querySelector('.asm-label')!.getBoundingClientRect();
    const box = el.getBoundingClientRect();
    return Math.min(words.top - box.top, box.bottom - words.bottom);
  });
  expect(room).toBeGreaterThanOrEqual(8);
  expect(await brokenWords(filters.getByRole('combobox', { name: /^Language/ }))).toEqual([]);
  await textScale(page, 1);
  await filters.getByRole('button', { name: 'Done' }).click();
  const bulk = await openBulk(page);
  await bulk.getByRole('tab', { name: 'Set condition' }).click();
  await bulk.getByRole('combobox', { name: /^Condition/ }).click();
  await page.getByRole('option', { name: 'Moderately played' }).click();
  await textScale(page, 2);
  await settle(page);
  expect(await brokenWords(bulk.getByRole('combobox', { name: /^Condition/ }))).toEqual([]);
});

for (const name of ['View', 'New Deck', 'Import cards'] as const) {
  test(`no dropdown button in ${name} passes 240 px at 200% text`, async ({ page, context }) => {
    await fonts(page, 'dejavu');
    await openScreen(page, context, dialogScreen(name));
    const dialog = await openDialog(page, name);
    await textScale(page, 2);
    await settle(page);
    const widest = await widestSelect(dialog);
    expect(widest).toBeGreaterThan(0);
    expect(widest).toBeLessThanOrEqual(240.5);
  });
}

// OWNER 2027-01-01, the bulk editor only (MtgEngine#1207): its dropdowns are as wide as its
// fields. Every other window keeps 240 px (the tests above).
test('the bulk editor alone has full-width dropdowns', async ({ page, context }) => {
  await openRichBinder(page, context);
  const dialog = await openBulk(page);
  for (const scale of [1, 2] as const) {
    await textScale(page, scale);
    for (const [tab, name, option] of [
      ['Set condition', /^Condition/, 'Moderately played'],
      ['Set location', /^Location/, LOCATIONS[1].name],
    ] as const) {
      // At large text the four tabs are one dropdown.
      const act = dialog.getByRole('combobox', { name: /^Edit action/ });
      if (await act.isVisible()) {
        await act.click();
        await page.getByRole('option', { name: tab }).click();
      } else await dialog.getByRole('tab', { name: tab }).click();
      await dialog.getByRole('combobox', { name }).or(dialog.getByRole('button', { name })).click();
      await page.getByRole('option', { name: option }).click();
      await settle(page);
      const field = await wide(dialog.locator('.bulk-field'));
      expect(await wide(dialog.locator('.bulk-field .asm-btn')), `${tab} ${scale}`).toBe(field);
    }
  }
});

/**
 * Group by and Sort by stay inside 240 px, with the direction button beside Sort by. A desktop
 * says each choice on one line; a phone's larger words may take two.
 */
async function viewSelectsFit(page: Page, view: Locator) {
  const most = page.viewportSize()!.width < 640 ? 2 : 1;
  for (const label of ['Group by', 'Sort by']) {
    const button = view.getByRole('combobox', { name: new RegExp('^' + label) });
    expect(await textLines(button.locator('.asm-label')), label).toBeLessThanOrEqual(most);
    const box = await rect(button);
    expect(box.right - box.left, label).toBeLessThanOrEqual(240);
  }
  const sort = await rect(view.getByRole('combobox', { name: /^Sort by/ }));
  const direction = await rect(view.locator('.direction'));
  expect(direction.left - sort.right).toBe(8);
}

for (const screen of ['binder', 'deck'] as const) {
  test(`the ${screen}'s View panel keeps each choice inside its button at 200% text`, async ({
    page,
    context,
  }) => {
    if (screen === 'binder') await openRichBinder(page, context);
    else {
      await fonts(page, 'dejavu');
      await routeFixtures(page);
      await openRoute(page, context, SCREENS.find((s) => s.id === 'deck-detail')!);
    }
    await textScale(page, 2);
    await page
      .getByRole('button', { name: /^View:/ })
      .first()
      .click();
    const view = page.getByRole('dialog', { name: 'View', exact: true });
    await expect(view).toBeVisible();
    await settle(page);
    await viewSelectsFit(page, view);
  });
}
