import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Locator } from '@playwright/test';
import { openFirstCard } from './support/open-card-modal';
import { noUnansweredApi, openRoute } from './support/open-route';
import { settle } from './support/settle';

// MtgEngine#567. In Windows High Contrast the browser replaces every author colour with a
// system one, so a one-of-N control that marks its choice with an accent fill and a text colour
// shows no choice at all: the scanner's Finish control drew Nonfoil, Foil and Etched alike. The
// `forced-colors` project runs the real controls with the mode on and asks of each: does the
// chosen option differ from every other, through a system colour pair (Highlight and
// HighlightText) and not an author colour? Run only there; the other projects skip.

const DECK = '/deck/d0000000-0000-4000-8000-000000000103';
const binder = JSON.parse(
  readFileSync(join(__dirname, 'fixtures', 'collection-detail.json'), 'utf8'),
);

test.beforeEach(({}, info) => {
  test.skip(info.project.name !== 'forced-colors', 'forced colours are only on in one project');
});

interface Look {
  /** What the browser paints for the option: text, fill, edge. */
  chosen: string[];
  others: string[][];
  highlight: string;
  highlightText: string;
  hasThumb: boolean;
  keepsOwnColours: boolean;
}

/**
 * What a chosen option and its siblings paint. A segmented control paints its choice with a
 * thumb element under the options; the thumb's fill and edge count for the option it sits on.
 */
async function look(group: Locator): Promise<Look> {
  return group.evaluate((host) => {
    const paint = (text: Element, fill: Element) => {
      const t = getComputedStyle(text);
      const f = getComputedStyle(fill);
      return [t.color, f.backgroundColor, f.borderTopColor, f.borderTopWidth];
    };
    const system = (keyword: string) => {
      const probe = document.createElement('i');
      probe.style.color = keyword;
      host.append(probe);
      const rgb = getComputedStyle(probe).color;
      probe.remove();
      return rgb;
    };
    const options = Array.from(host.querySelectorAll<HTMLElement>(':scope > button, :scope > a'));
    const isChosen = (b: HTMLElement) =>
      b.matches('.active, .is-active') ||
      ['aria-pressed', 'aria-selected', 'aria-checked'].some((a) => b.getAttribute(a) === 'true');
    const chosenOption = options.find(isChosen)!;
    const thumb = host.querySelector<HTMLElement>(':scope > .ctl-seg-thumb');
    const under = (b: HTMLElement) => {
      const t = thumb!.getBoundingClientRect();
      const r = b.getBoundingClientRect();
      const x = (t.left + t.right) / 2;
      const y = (t.top + t.bottom) / 2;
      return x > r.left && x < r.right && y > r.top && y < r.bottom;
    };
    // A thumb sits under exactly one option, and that one wears its paint.
    const worn = (b: HTMLElement) => paint(b, thumb && under(b) ? thumb : b);
    return {
      keepsOwnColours: getComputedStyle(chosenOption).forcedColorAdjust === 'none',
      hasThumb: !!thumb,
      chosen: worn(chosenOption),
      others: options.filter((b) => b !== chosenOption).map(worn),
      highlight: system('Highlight'),
      highlightText: system('HighlightText'),
    };
  });
}

async function expectChoiceShows(group: Locator, what: string): Promise<void> {
  // CAPTURE_DIR, when set, saves what the run looked at.
  const dir = process.env['CAPTURE_DIR'];
  if (dir) await group.screenshot({ path: `${dir}/${what.replace(/\W+/g, '-')}.png` });
  const { chosen, others, highlight, highlightText, hasThumb, keepsOwnColours } = await look(group);
  // Without this the browser draws a Canvas backplate behind the label (white on white).
  expect(keepsOwnColours, `${what}: label keeps its system colours, no backplate`).toBe(true);
  expect(others.length, `${what}: has other options`).toBeGreaterThan(0);
  for (const other of others)
    expect(chosen, `${what}: chosen differs from an option`).not.toEqual(other);
  // A system pair, not an author colour that forced colours would have taken away.
  expect(chosen.slice(0, 2), `${what}: chosen option paints HighlightText on Highlight`).toEqual([
    highlightText,
    highlight,
  ]);
  if (hasThumb) {
    // A segmented thumb also wears a 2 px edge in the text colour: the cue that needs no colour.
    expect(chosen.slice(2), `${what}: thumb edge`).toEqual([highlightText, '2px']);
  }
}

/**
 * An underlined tab row: the chosen tab's underline is Highlight, 2 px, where the others' is
 * not drawn in that colour, so one tab carries a line the rest lack.
 */
async function expectUnderlineShows(group: Locator, what: string): Promise<void> {
  const dir = process.env['CAPTURE_DIR'];
  if (dir) await group.screenshot({ path: `${dir}/${what.replace(/\W+/g, '-')}.png` });
  const seen = await group.evaluate((host) => {
    const probe = document.createElement('i');
    probe.style.color = 'Highlight';
    host.append(probe);
    const highlight = getComputedStyle(probe).color;
    probe.remove();
    const edge = (el: Element) => {
      const s = getComputedStyle(el);
      return `${s.borderBottomColor} ${s.borderBottomWidth} ${s.textDecorationLine}`;
    };
    const tabs = Array.from(host.querySelectorAll(':scope > button, :scope > a'));
    const chosen = tabs.find((t) => t.matches('.active, .is-active'))!;
    return {
      chosen: edge(chosen),
      others: tabs.filter((t) => t !== chosen).map(edge),
      highlight,
    };
  });
  // Highlight edge, and the label underlined: a cue that does not rest on colour.
  expect(seen.chosen, `${what}: chosen underline`).toBe(`${seen.highlight} 2px underline`);
  for (const other of seen.others)
    expect(other, `${what}: other tabs are not underlined`).not.toContain('underline');
}

test('community tabs show the chosen tab', async ({ page, context }) => {
  await openRoute(page, context, {
    id: 'forum',
    path: '/community/forum',
    ready: 'app-forum-list .post-card, app-forum-list .post-row',
  });
  await expectUnderlineShows(page.locator('.community-tabs'), 'community tabs');
});

test('the card modal info tabs show the chosen tab', async ({ page, context }) => {
  await openFirstCard(page, context, 'collection');
  await expectUnderlineShows(page.locator('.modal-info-tabs'), 'card modal tabs');
});

test('the life counter player-count chips show the chosen count', async ({ page, context }) => {
  await openRoute(page, context, { id: 'lc', path: '/tools/life-counter', ready: '.setup' });
  await expectChoiceShows(page.locator('.chip-row').first(), 'player count');
});

test('chart type toggles show the chosen chart', async ({ page, context }) => {
  await openRoute(page, context, {
    id: 'deck-detail',
    path: DECK,
    ready: '.tool-btn',
    signedIn: true,
  });
  await page.locator('.tool-btn[title="Stats"]').first().click();
  const groups = page.locator('.side-panel app-chart-type-toggle').getByRole('group');
  await expect(groups.first()).toBeVisible();
  await settle(page);
  await expectChoiceShows(groups.first(), 'chart type');
});

test('the board switch shows the chosen board', async ({ page, context }) => {
  await openRoute(page, context, {
    id: 'deck-detail',
    path: DECK,
    ready: '.tool-btn',
    signedIn: true,
  });
  await expectChoiceShows(page.locator('.board-tabs').first(), 'board switch');
});

test('the collection View panel shows the chosen layout and the chosen Show option', async ({
  page,
  context,
}) => {
  await page.route('**/api/preferences', (r) => r.fulfill({ json: {} }));
  await page.route('**/api/collections/*/filter-choices', (r) =>
    r.fulfill({ json: { types: ['Creature'], tags: [] } }),
  );
  for (const card of binder.cards)
    await page.route(`**/api/cards/${card.oracleId}/printings`, (r) => r.fulfill({ json: [] }));
  const api = await openRoute(page, context, {
    id: 'collection-detail',
    path: '/collection/' + binder.id,
    ready: '.card-wrap',
    signedIn: true,
  });
  await page.getByRole('button', { name: /^View:/ }).click();
  const panel = page.getByRole('dialog', { name: 'View', exact: true });
  await expect(panel).toBeVisible();
  await settle(page);
  await expectChoiceShows(panel.getByRole('group', { name: 'Layout' }), 'layout');
  await expectChoiceShows(panel.getByRole('group', { name: 'Show' }), 'show');
  noUnansweredApi(api);
});

test('the Edit dialog shows the chosen action', async ({ page, context }) => {
  for (const [url, json] of [
    ['**/api/preferences', {}],
    ['**/api/collections/owned', []],
    ['**/api/collections/*/filter-choices', { types: [], tags: [] }],
    ['**/api/storage-locations', []],
    ['**/api/cards/*/printings', []],
  ] as const)
    await page.route(url, (r) => r.fulfill({ json }));
  const api = await openRoute(page, context, {
    id: 'collection-detail',
    path: '/collection/' + binder.id,
    ready: '.card-wrap',
    signedIn: true,
  });
  await page.locator('.collection-select').press('Enter');
  const checks = page.locator('.tile-select');
  await expect(checks).toHaveCount(binder.cards.length);
  for (const tile of await checks.all()) await tile.press('Space');
  await page.getByRole('button', { name: /^Edit/ }).first().click();
  const tabs = page.getByRole('tablist', { name: 'Edit action' });
  await expect(tabs).toBeVisible();
  await settle(page);
  await expectChoiceShows(tabs, 'edit action');
  noUnansweredApi(api);
});

test('the scanner Finish control shows the chosen finish', async ({ page, context }) => {
  await page.addInitScript(() => {
    const camera = () => {
      const c = document.createElement('canvas');
      c.width = 640;
      c.height = 360;
      const g = c.getContext('2d')!;
      const draw = () => {
        g.fillStyle = '#101010';
        g.fillRect(0, 0, c.width, c.height);
        g.fillStyle = '#f4f0e6';
        g.fillRect(250, 50, 140, 196);
      };
      draw();
      setInterval(draw, 100);
      return Promise.resolve(c.captureStream(30));
    };
    Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: camera } });
  });
  const bolt = {
    oracleId: 'oracle-bolt',
    name: 'Lightning Bolt',
    manaCost: '{R}',
    manaValue: 1,
    cardTypes: ['Instant'],
    subtypes: [],
    supertypes: [],
    oracleText: 'Lightning Bolt deals 3 damage to any target.',
    colors: ['R'],
    colorIdentity: ['R'],
    keywords: [],
    imageUriNormal: null,
    setCode: 'm11',
  };
  const identified = {
    cardName: 'Lightning Bolt',
    collectorNumber: '149',
    setName: 'Magic 2011',
    setCode: 'm11',
    oracleId: 'oracle-bolt',
    scryfallId: 'scry-m11',
    verified: true,
    error: null,
  };
  const printings = [
    { scryfallId: 'scry-m11', setCode: 'm11', setName: 'Magic 2011', collectorNumber: '149' },
  ];
  for (const [url, json] of [
    ['**/api/preferences', {}],
    ['**/api/collections/owned', []],
    ['**/api/collections/*/filter-choices', { types: [], tags: [] }],
    ['**/api/storage-locations', []],
    ['**/api/cards/*/printings', printings],
    ['**/api/cards/oracle-bolt', bolt],
    ['**/api/vision/identify-card', identified],
  ] as const)
    await page.route(url, (r) => r.fulfill({ json }));
  const api = await openRoute(page, context, {
    id: 'collection-detail',
    path: '/collection/' + binder.id,
    ready: '.card-wrap',
    signedIn: true,
  });
  await page.getByRole('button', { name: 'Scan', exact: true }).click();
  const scanner = page.getByRole('dialog', { name: 'Scan Card' });
  await scanner.getByRole('button', { name: 'Open Camera' }).click();
  const finish = scanner.getByRole('group', { name: 'Finish' });
  await expect(finish).toBeVisible({ timeout: 15000 });
  await finish.scrollIntoViewIfNeeded();
  await expectChoiceShows(finish, 'finish');
  noUnansweredApi(api);
});
