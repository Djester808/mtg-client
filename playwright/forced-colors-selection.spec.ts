import { ROUTES } from './routes';
import { COMMANDER_ROUTE, routeCommanderPage } from './support/commander-page';
import { FORUM_POST } from './support/forum-post';
import deck from './fixtures/deck-detail.json';
import { resize, sweepFixtures, textScale } from './support/kit';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { openDialog, openScreen } from './support/dialogs';
import { fonts } from './support/look';
import { openFirstCard } from './support/open-card-modal';
import { noUnansweredApi, openRoute } from './support/open-route';
import { routeFixtures } from './support/route-fixtures';
import { settle } from './support/settle';

// MtgEngine#567. In Windows High Contrast the browser replaces every author colour with a
// system one, so a one-of-N control that marks its choice with an accent fill and a text colour
// shows no choice at all: the scanner's Finish control drew Regular, Foil and Etched alike. The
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

for (const [id, path] of [
  ['account', '/account'],
  ['security', '/account/security'],
  ['settings', '/settings'],
] as const) {
  test(`account tabs underline only ${path} without changing height`, async ({ page, context }) => {
    await routeFixtures(page);
    await sweepFixtures(page, id);
    const api = await openRoute(page, context, {
      id,
      path,
      ready: 'app-account-nav nav',
      signedIn: true,
    });
    const nav = page.locator('app-account-nav nav');
    await expect(nav.locator('a.is-active')).toHaveAttribute('href', path);
    const height = () => nav.evaluate((el) => el.getBoundingClientRect().height);
    for (const [width, scale] of [
      [375, 1],
      [1280, 1],
      [320, 2],
    ] as const) {
      await resize(page, { width, height: width === 1280 ? 800 : 667 });
      await textScale(page, scale);
      await expectUnderlineShows(nav, `account tabs ${id} ${width}`);
      expect(
        await nav.locator('a:not(.is-active)').evaluateAll((links) =>
          links.map((link) => {
            const style = getComputedStyle(link);
            return [style.borderBottomWidth, style.paddingBottom];
          }),
        ),
      ).toEqual([
        ['0px', '12px'],
        ['0px', '12px'],
      ]);
      const forced = await height();
      await page.emulateMedia({ forcedColors: 'none' });
      expect(await height()).toBe(forced);
      await page.emulateMedia({ forcedColors: 'active' });
    }
    noUnansweredApi(api);
  });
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
  const groups = page.locator('.side-panel app-chart-type-toggle').getByRole('radiogroup');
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
  await expectChoiceShows(panel.getByRole('radiogroup', { name: 'Layout' }), 'layout');
  await expectChoiceShows(panel.getByRole('radiogroup', { name: 'Show' }), 'show');
  noUnansweredApi(api);
});

// MtgEngine#681: the Import Deck dialog's Paste List / From URL tabs marked the open one with an
// author fill alone, so forced colours drew both alike. Both modes are looked at, at the phone
// floor and at desktop width, in CI's face (DejaVu on both font tokens).
for (const [label, size] of [
  ['375', { width: 375, height: 667 }],
  ['1280', { width: 1280, height: 800 }],
] as const) {
  test(`the Import Deck mode tabs show the chosen mode at ${label}`, async ({ page, context }) => {
    await page.setViewportSize(size);
    await openScreen(page, context, 'decks');
    await fonts(page, 'dejavu');
    const dialog = await openDialog(page, 'Import Deck');
    const tabs = dialog.getByRole('tablist', { name: 'Import from' });
    await expect(tabs).toBeVisible();
    await settle(page);
    await expectChoiceShows(tabs, `import mode text ${label}`);
    await tabs.getByRole('tab', { name: 'From URL' }).click();
    await expect(tabs.getByRole('tab', { name: 'From URL' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await page.mouse.move(0, 0);
    await settle(page);
    await expectChoiceShows(tabs, `import mode url ${label}`);
  });
}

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
  const finish = scanner.getByRole('radiogroup', { name: 'Finish' });
  await expect(finish).toBeVisible({ timeout: 15000 });
  await finish.scrollIntoViewIfNeeded();
  await expectChoiceShows(finish, 'finish');
  noUnansweredApi(api);
});

// MtgEngine#588 review: these two drew the checked option with an author tint and text colour
// only, so forced colours painted it like the rest.
test('the collection value range shows the chosen range', async ({ page, context }) => {
  await routeFixtures(page);
  await page.route('**/value-history*', (r) => r.fulfill({ json: [] }));
  const api = await openRoute(page, context, {
    id: 'collection-detail',
    path: '/collection/' + binder.id,
    ready: '.card-wrap',
    signedIn: true,
  });
  await page.getByRole('button', { name: 'Insights' }).click();
  const group = page.getByRole('radiogroup', { name: 'Value history range' });
  await expect(group).toBeVisible();
  await settle(page);
  await expectChoiceShows(group, 'value range');
  noUnansweredApi(api);
});

test('the commander hub period shows the chosen period', async ({ page, context }) => {
  await openRoute(page, context, {
    id: 'commanders',
    path: '/community/commanders',
    ready: '.commander-card',
  });
  await page.locator('.clf-menu-btn').click();
  const group = page.getByRole('radiogroup', { name: 'Period' });
  await expect(group).toBeVisible();
  await settle(page);
  await expectChoiceShows(group, 'period');
  await group.getByRole('radio', { name: '2Y' }).click();
  await settle(page);
  await expectChoiceShows(group, 'changed period');
});

test('the life counter bar toggle, seat tabs and partner pair show the choice', async ({
  page,
  context,
}) => {
  await openRoute(page, context, { id: 'lc', path: '/tools/life-counter', ready: '.setup' });
  await page.getByRole('button', { name: 'Start' }).click();
  const toggle = page.getByRole('switch', { name: 'Face across' });
  if ((await toggle.getAttribute('aria-checked')) !== 'true') await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await page.mouse.move(0, 0);
  // The bar holds two pairs (MtgEngine#627): the toggle's pair is its row.
  await expectChoiceShows(page.locator('.lc-bar .bar-group').filter({ has: toggle }), 'bar toggle');

  await page
    .getByRole('button', { name: /^Options for / })
    .first()
    .click();
  const sheet = page.getByRole('dialog');
  await expect(sheet).toBeVisible();
  await settle(page);
  await expectUnderlineShows(sheet.locator('.sheet-tabs'), 'seat tabs');
  await sheet.getByRole('tab', { name: /commander/i }).click();
  await settle(page);
  await expectChoiceShows(sheet.locator('.segmented'), 'partner pair');
});

test('the profile tabs show the chosen tab', async ({ page, context }) => {
  // The caller's own profile fixture carries the public profile the page reads.
  const { profile } = JSON.parse(
    readFileSync(join(__dirname, 'fixtures', 'my-profile.json'), 'utf8'),
  );
  await page.route('**/api/users/fixture-planeswalker', (r) => r.fulfill({ json: profile }));
  await page.route('**/api/users/fixture-planeswalker/comments**', (r) =>
    r.fulfill({ json: { items: [], total: 0 } }),
  );
  await page.route('**/api/safety/blocks', (r) => r.fulfill({ json: [] }));
  await openRoute(page, context, {
    id: 'profile',
    path: '/u/fixture-planeswalker',
    ready: '.up-tabs',
    signedIn: true,
  });
  await expectUnderlineShows(page.locator('.up-tabs'), 'profile tabs');
});

test('the commander card type and sort choices show', async ({ page, context }) => {
  await routeFixtures(page);
  await routeCommanderPage(page);
  await openRoute(page, context, COMMANDER_ROUTE);
  await expectChoiceShows(page.locator('.cd-type-tabs'), 'commander card type');
  await expectChoiceShows(page.locator('.cd-sort-options'), 'commander sort');
});

test('the rules reference shows the chosen list', async ({ page, context }) => {
  await openRoute(page, context, { id: 'rules', path: '/kb', ready: '.kb-tabs' });
  await expectChoiceShows(page.locator('.kb-tabs'), 'reference tabs');
});

/**
 * A saved Build with AI draft at the review step: three cards, one per tab, and `extra` more,
 * spread over the tabs, when a test needs the list to be taller than the screen.
 */
function reviewDraft(extra = 0) {
  const card = (n: number, typeLine: string) => ({
    oracleId: `oracle-${n}`,
    name: `Card ${n}`,
    scryfallId: null,
    manaCost: '{1}{G}',
    typeLine,
    imageUriArtCrop: null,
    board: 'main',
    quantity: 1,
  });
  return {
    version: 1,
    brief: 'elves',
    colors: ['G'],
    bracket: 2,
    ownedOnly: false,
    step: 'plan',
    suggestions: [],
    picked: null,
    plan: {
      commanderOracleId: 'oracle-cmd',
      commanderName: 'Ezuri',
      cards: [
        card(1, 'Basic Land — Forest'),
        card(2, 'Creature — Elf'),
        card(3, 'Instant'),
        ...Array.from({ length: extra }, (_, i) =>
          card(10 + i, ['Basic Land — Forest', 'Creature — Elf', 'Instant'][i % 3]),
        ),
      ],
      mainTarget: 99,
      mainShortfall: 96,
      cardsSkipped: 0,
      skippedByReason: {},
      assessment: {
        verdict: 'Three cards.',
        findings: [],
        facts: {
          lands: 1,
          ramp: 0,
          draw: 0,
          interaction: 0,
          interactionOnCreatures: 0,
          manaSources: 1,
          averageManaValue: 2,
          creaturePercentOfNonland: 50,
          colorSources: [],
        },
      },
    },
    saveAttemptDeckId: null,
    stageLabel: '',
    stageStep: 0,
  };
}

test('the Build with AI review tabs show the chosen tab, its count included', async ({
  page,
  context,
}) => {
  await context.addInitScript((draft) => {
    localStorage.setItem(
      'compleat.draft.v1.fixture-planeswalker.builder.current',
      JSON.stringify(draft),
    );
  }, reviewDraft());
  const api = await openRoute(page, context, {
    id: 'build',
    path: '/deck/build',
    ready: '.ab-review-tabs',
    signedIn: true,
  });
  const tabs = page.locator('.ab-review-tabs');
  await expectChoiceShows(tabs, 'review tabs');
  // The opt-out is inherited: the count inside the chosen tab must not keep its own tint.
  const count = tabs.locator('.is-active span');
  await expect(count).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  noUnansweredApi(api);
});

/**
 * The chosen option opts out of forced colours, so its ring would be the author's --focus
 * (white): invisible on a light Canvas. Focused from the keyboard, it must be a 2 px ring in
 * the text colour, which differs from Canvas in either theme.
 */
async function expectRingShows(option: Locator, what: string): Promise<void> {
  await option.focus();
  await option.page().keyboard.press('Shift');
  const seen = await option.evaluate((el) => {
    const probe = document.createElement('i');
    document.body.append(probe);
    probe.style.color = 'CanvasText';
    const canvasText = getComputedStyle(probe).color;
    probe.style.color = 'Canvas';
    const canvas = getComputedStyle(probe).color;
    probe.remove();
    const s = getComputedStyle(el);
    return {
      focused: el.matches(':focus-visible'),
      ring: `${s.outlineStyle} ${s.outlineWidth} ${s.outlineColor}`,
      canvasText,
      canvas,
    };
  });
  expect(seen.focused, `${what}: keyboard focus`).toBe(true);
  expect(seen.canvasText, `${what}: the theme has two colours`).not.toBe(seen.canvas);
  expect(seen.ring, `${what}: ring`).toBe(`solid 2px ${seen.canvasText}`);
}

for (const scheme of ['light', 'dark'] as const)
  test(`the chosen option's focus ring shows on a ${scheme} high-contrast page`, async ({
    page,
    context,
  }) => {
    await page.emulateMedia({ forcedColors: 'active', colorScheme: scheme });
    await openRoute(page, context, {
      id: 'deck-detail',
      path: DECK,
      ready: '.tool-btn',
      signedIn: true,
    });
    // A segmented option (its label opts out) ...
    await expectRingShows(
      page.locator('.board-tabs').first().locator('[aria-pressed="true"], [aria-checked="true"]'),
      'board switch',
    );
    // ... and a filled chosen control (ctl-chosen-forced).
    await openRoute(page, context, { id: 'lc', path: '/tools/life-counter', ready: '.setup' });
    await expectRingShows(page.locator('.chip-row .pick.active').first(), 'player count');
  });

/**
 * MtgEngine#576. A bar that sticks over scrolling content must paint an opaque system fill in
 * forced colours: the mode drops every `background-image`, so a gradient fade leaves the bar
 * clear and the list shows through its buttons. It also gets an edge in the text colour, the
 * cue that marks where the content ends and needs no colour of its own.
 */
async function expectBarPaintsCanvas(bar: Locator, edge: 'top' | 'bottom' | null, what: string) {
  const seen = await bar.evaluate((el, side) => {
    const system = (keyword: string) => {
      const probe = document.createElement('i');
      probe.style.color = keyword;
      el.append(probe);
      const rgb = getComputedStyle(probe).color;
      probe.remove();
      return rgb;
    };
    const s = getComputedStyle(el);
    const line =
      side === 'top'
        ? [s.borderTopStyle, s.borderTopWidth, s.borderTopColor]
        : [s.borderBottomStyle, s.borderBottomWidth, s.borderBottomColor];
    // A bar that pins under another one has no edge of its own to draw.
    return {
      fill: s.backgroundColor,
      image: s.backgroundImage,
      line: line.join(' '),
      canvas: system('Canvas'),
      canvasText: system('CanvasText'),
    };
  }, edge);
  expect.soft(seen.fill, `${what}: opaque Canvas fill`).toBe(seen.canvas);
  expect.soft(seen.image, `${what}: no image fill`).toBe('none');
  if (edge)
    expect
      .soft(seen.line, `${what}: ${edge} edge in the text colour`)
      .toBe(`solid 1px ${seen.canvasText}`);
}

type Clip = { x: number; y: number; width: number; height: number };

/** How many pixels of a screenshot of `clip` are not the colour `rgb`. */
async function pixelsNot(page: Page, clip: Clip, rgb: string): Promise<number> {
  const png = (await page.screenshot({ clip })).toString('base64');
  return page.evaluate(
    async ([data, want]) => {
      const img = new Image();
      img.src = `data:image/png;base64,${data}`;
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const g = canvas.getContext('2d')!;
      g.drawImage(img, 0, 0);
      const [r, gr, b] = want.match(/\d+/g)!.map(Number);
      const px = g.getImageData(0, 0, img.width, img.height).data;
      let off = 0;
      for (let i = 0; i < px.length; i += 4)
        if (px[i] !== r || px[i + 1] !== gr || px[i + 2] !== b) off++;
      return off;
    },
    [png, rgb] as const,
  );
}

for (const scheme of ['light', 'dark'] as const)
  test(`the Build with AI accept bar hides the list under it on a ${scheme} high-contrast page`, async ({
    page,
    context,
  }) => {
    await page.emulateMedia({ forcedColors: 'active', colorScheme: scheme });
    await context.addInitScript((draft) => {
      localStorage.setItem(
        'compleat.draft.v1.fixture-planeswalker.builder.current',
        JSON.stringify(draft),
      );
    }, reviewDraft(60));
    const api = await openRoute(page, context, {
      id: 'build',
      path: '/deck/build',
      ready: '.ab-accept',
      signedIn: true,
    });
    await settle(page);
    const bar = page.locator('.ab-accept');
    const dir = process.env['CAPTURE_DIR'];
    if (dir) await page.screenshot({ path: `${dir}/accept-bar-${scheme}.png` });
    await expectBarPaintsCanvas(bar, 'top', 'accept bar');

    // The list runs on under the bar (else this proves nothing), and none of it shows: with
    // the buttons hidden, every pixel inside the bar below its edge is the page's Canvas.
    const { clip, canvas, listUnder } = await bar.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const edge = parseFloat(getComputedStyle(el).borderTopWidth);
      const probe = document.createElement('i');
      probe.style.color = 'Canvas';
      el.append(probe);
      const rgb = getComputedStyle(probe).color;
      probe.remove();
      const under = document
        .elementsFromPoint(r.left + 4, r.top + r.height / 2)
        .some((e) => !el.contains(e) && e.closest('.ab-list'));
      el.querySelectorAll('button').forEach((b) => (b.style.visibility = 'hidden'));
      return {
        clip: { x: r.left, y: r.top + edge, width: r.width, height: r.height - edge },
        canvas: rgb,
        listUnder: under,
      };
    });
    expect(listUnder, 'the review list scrolls under the bar').toBe(true);
    expect(await pixelsNot(page, clip, canvas), 'pixels in the bar that are not Canvas').toBe(0);
    noUnansweredApi(api);
  });

/** Every other bar that sticks or is fixed over content that scrolls under it. */
for (const scheme of ['light', 'dark'] as const)
  test(`the other pinned bars paint Canvas on a ${scheme} high-contrast page`, async ({
    page,
    context,
  }) => {
    await page.emulateMedia({ forcedColors: 'active', colorScheme: scheme });
    for (const [url, json] of [
      ['**/api/preferences', {}],
      ['**/api/collections/owned', []],
      ['**/api/collections/*/filter-choices', { types: [], tags: [] }],
      ['**/api/storage-locations', []],
      ['**/api/cards/*/printings', []],
    ] as const)
      await page.route(url, (r) => r.fulfill({ json }));
    // The navbar and the community tab row, pinned over every page and the forum.
    await openRoute(page, context, {
      id: 'forum',
      path: '/community/forum',
      ready: 'app-forum-list .post-card, app-forum-list .post-row',
    });
    await expectBarPaintsCanvas(page.locator('.top-bar'), 'bottom', 'navbar');
    await expectBarPaintsCanvas(page.locator('.community-tabs'), 'bottom', 'community tabs');
    // The deck's board row and filter bar.
    await openRoute(page, context, {
      id: 'deck-detail',
      path: DECK,
      ready: '.tool-btn',
      signedIn: true,
    });
    await expectBarPaintsCanvas(page.locator('.board-row').first(), null, 'board row');
    await expectBarPaintsCanvas(
      page.locator('app-card-grid-filters').first(),
      null,
      'deck filters',
    );
    // The collection's selection dock.
    await openRoute(page, context, {
      id: 'collection-detail',
      path: '/collection/' + binder.id,
      ready: '.card-wrap',
      signedIn: true,
    });
    await expectBarPaintsCanvas(
      page.locator('app-card-grid-filters').first(),
      null,
      'binder filters',
    );
    await page.locator('.collection-select').press('Enter');
    await expectBarPaintsCanvas(page.locator('app-collection-select-bar'), null, 'selection dock');
    // The account page's save bar, fixed to the bottom once a field changes.
    await openRoute(page, context, {
      id: 'account',
      path: '/account',
      ready: '.pe-input',
      signedIn: true,
    });
    await page.locator('.pe-input').first().fill('Changed name');
    await expectBarPaintsCanvas(page.locator('.pe-savebar'), 'top', 'account save bar');
  });

test('filter proof menu and chosen sort and CMC', async ({ page, context }) => {
  await routeFixtures(page);
  await openRoute(page, context, ROUTES.find((r) => r.id === 'home')!);
  const toggle = page.locator('.nav-toggle');
  const bar = toggle.locator('.nav-toggle-bar').first();
  for (const color of ['ButtonText', 'HighlightText']) {
    await settle(toggle);
    expect
      .soft(await bar.evaluate((e) => getComputedStyle(e).backgroundColor))
      .toBe(await systemColor(page, color));
    await toggle.click();
  }
  await page.locator('.fx-toggle').click();
  await expectChoiceShows(page.getByRole('radiogroup', { name: 'Sort' }), 'sort');
  await page.locator('.fx-cmc button').first().click();
  await settle(page.locator('.fx-cmc'));
  await expectChoiceShows(page.locator('.fx-cmc .chip-row'), 'CMC');
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(page.locator('.nav-btn')).toHaveCSS('border-top-width', '1px');
});
async function systemColor(page: Page, color: string) {
  return page.evaluate((c) => {
    const probe = document.createElement('i');
    probe.style.color = c;
    document.body.append(probe);
    const value = getComputedStyle(probe).color;
    probe.remove();
    return value;
  }, color);
}
test('filter proof filled action edges and inactive tabs', async ({ page, context }) => {
  await openScreen(page, context, 'binders');
  const create = page.locator('.create-btn').first();
  await expect.soft(create).toHaveCSS('border-top-width', '1px', { timeout: 500 });
  await expect
    .soft(create)
    .toHaveCSS('border-top-color', await systemColor(page, 'ButtonText'), { timeout: 500 });
  const dialog = await openDialog(page, 'New Collection');
  await expect(dialog.locator('.submit-btn')).toHaveCSS('border-top-width', '1px');
  await openScreen(page, context, 'decks');
  await expect(page.locator('.create-btn').first()).toHaveCSS('border-top-width', '1px');
  await openRoute(page, context, { ...ROUTES.find((r) => r.id === 'forum')!, signedIn: true });
  await expect(page.locator('.publish-btn').first()).toHaveCSS('border-top-width', '1px');
  await expect
    .soft(page.locator('.community-tab:not(.active)').first())
    .toHaveCSS('border-bottom-width', '0px', { timeout: 500 });
  await expect(page.locator('.community-tab.active')).toHaveCSS(
    'border-bottom-color',
    await systemColor(page, 'Highlight'),
  );
  await expect(page.locator('.community-tab.active')).toHaveCSS('border-bottom-width', '2px');
  await openRoute(page, context, ROUTES.find((r) => r.id === 'life-counter')!);
  await expect(page.locator('.primary-btn').first()).toHaveCSS('border-top-width', '1px');
});

test('filter proof deck and forum actions retain their edges', async ({ page, context }) => {
  await routeFixtures(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  const edge = async (selector: string) => {
    const button = page.locator(selector).first();
    await expect(button).toBeVisible();
    expect
      .soft(await button.evaluate((e) => getComputedStyle(e).borderTop))
      .toBe('1px solid ' + (await systemColor(page, 'ButtonText')));
  };
  await page.route('**/api/decks/' + deck.id, (r) =>
    r.fulfill({
      json: {
        ...deck,
        format: 'commander',
        commanderOracleId: deck.cards[0].oracleId,
        isPublished: false,
      },
    }),
  );
  await openRoute(page, context, {
    id: 'deck-detail',
    path: DECK,
    ready: '.vbar-add-btn',
    signedIn: true,
  });
  await edge('.vbar-add-btn');
  expect
    .soft(await page.locator('.vbar-add-btn').evaluate((e) => getComputedStyle(e).padding))
    .toBe('6px 13px');
  await page.locator('.publish-btn').first().click({ timeout: 3000 });
  await edge('.publish-modal-submit');
  await sweepFixtures(page, 'forum-post');
  await openRoute(page, context, {
    id: 'forum-post',
    path: '/forum/' + FORUM_POST,
    ready: '.copy-deck-btn',
    signedIn: true,
  });
  await page.locator('.comment-form textarea').fill('Test comment');
  await edge('.comment-form .comment-submit-btn');
});

test('filter proof Add Cards sort uses the system pair', async ({ page, context }) => {
  await openScreen(page, context, 'binder');
  await page.locator('.header-actions .add-btn').click();
  await expectChoiceShows(page.locator('.panel-filters [data-chips=sort] .chip-row'), 'add-sort');
});
