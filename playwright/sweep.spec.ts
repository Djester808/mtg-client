import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test as unit, type Locator } from '@playwright/test';
import deck from './fixtures/deck-detail.json';
import { ROUTES, type SnapshotRoute } from './routes';
import { FORUM_POST } from './support/forum-post';
import {
  capture,
  COMMANDER_ROUTE,
  DIALOG_NAMES,
  dialogScreen,
  expect,
  findContrast,
  findHorizontalScroll,
  findInteractions,
  findSmallText,
  findTextLayout,
  fonts,
  openDialog,
  openRoute,
  openScreen,
  routeFixtures,
  settle,
  sweepFixtures,
  test,
  textScale,
  type DialogName,
} from './support/kit';
import { KNOWN, type Check, type Known, type Size } from './sweep-known';

const routes: SnapshotRoute[] = [
  ...ROUTES,
  {
    id: 'deck-detail',
    path: '/deck/' + deck.id,
    ready: '.detail-header .back-btn',
    signedIn: true,
  },
  {
    id: 'deck-violations',
    path: '/deck/' + deck.id,
    ready: '.detail-header .deck-status-btn',
    signedIn: true,
  },
  COMMANDER_ROUTE,
  { id: 'forum-post', path: '/forum/' + FORUM_POST, ready: '.copy-deck-btn', signedIn: true },
  { id: 'explore', path: '/community/explore', ready: 'app-explore .explore-search' },
  { id: 'account', path: '/account', ready: '.pe-input', signedIn: true },
  { id: 'profile', path: '/u/other-player', ready: '.up-tabs', signedIn: true },
  { id: 'security', path: '/account/security', ready: '#deck-privacy', signedIn: true },
  { id: 'builder', path: '/deck/build', ready: '.ab-color', signedIn: true },
  { id: 'not-found', path: '/missing-page', ready: 'app-not-found' },
];
interface Screen {
  id: string;
  route?: SnapshotRoute;
  dialog?: DialogName;
  panel?: { trigger: string; scope: string };
}
/** The shared deck's controls menu, in rows. The deck page has the View panel instead. */
async function checkPanelRows(labels: Locator, size: Size) {
  const groups = await labels.evaluateAll((nodes) =>
    nodes.map((label) => {
      const controls = Array.from(
        label.parentElement!.querySelectorAll(
          '.sort-group,.build-toggle,.set-filter-menu .asm-btn,.zoom-group,.sort-select-menu .asm-btn',
        ),
      );
      return {
        name: label.textContent ?? '',
        y: label.getBoundingClientRect().top,
        font: getComputedStyle(label).fontFamily,
        controls: controls.map((n) => ({
          height: n.getBoundingClientRect().height,
          font: getComputedStyle(n).fontFamily,
        })),
      };
    }),
  );
  const target = size === '375' ? 44 : 36;
  const rows =
    size === '375' ? groups.map((g) => [g.name]) : [['Group by', 'Layout', 'Set'], ['Zoom']];
  // A phone drops one of the four.
  expect(groups.length).toBe(4 - (size === '375' ? 1 : 0));
  for (const row of rows) {
    const columns = groups.filter((g) => row.includes(g.name));
    expect(columns).toHaveLength(row.length);
    for (const column of columns) {
      expect.soft(Math.abs(column.y - columns[0].y)).toBeLessThanOrEqual(0.5);
      expect(column.controls.length).toBeGreaterThan(0);
      expect.soft(column.font).toBe('"DejaVu Sans"');
      for (const control of column.controls) {
        expect.soft(control.height, column.name).toBe(target);
        expect.soft(control.font).toBe('"DejaVu Sans"');
      }
    }
  }
}

const gridPanel = { trigger: '.cgf-menu-btn', scope: '.cgf-clusters' };
const screens: Screen[] = [
  ...routes.map((route) => ({ id: route.id, route })),
  ...routes
    .filter((r) => r.id === 'forum-post')
    .map((route) => ({ id: 'shared deck filters', route, panel: gridPanel })),
  ...routes
    .filter((r) => r.id === 'deck-detail')
    .map((route) => ({
      id: 'deck filters',
      route,
      panel: { trigger: '.view-trigger', scope: '.view-panel' },
    })),
  // What a phone header keeps behind More (MtgEngine#848).
  ...routes
    .filter((r) => r.id === 'deck-detail')
    .map((route) => ({
      id: 'deck more',
      route,
      panel: { trigger: '.deck-more-btn', scope: '.tile-menu' },
    })),
  // The checks, problems and card marks of a deck that breaks its rules (MtgEngine#848).
  ...routes
    .filter((r) => r.id === 'deck-violations')
    .map((route) => ({
      id: 'deck rules',
      route,
      panel: { trigger: '.deck-status-btn', scope: '.side-panel.is-open' },
    })),
  { id: 'binder' },
  { id: 'Insights', panel: { trigger: '.insights-btn', scope: '.collection-insights' } },
  { id: 'Add cards', panel: { trigger: '.add-btn', scope: 'app-card-search-panel.is-open' } },
  ...DIALOG_NAMES.map((dialog) => ({ id: dialog, dialog })),
];
const sizes: Record<string, Size> = { 'se-375': '375', 'desktop-1280': '1280' };

// Minimum measured text and exercised controls inside each screen, excluding the shell.
// Keep some room for fixture changes. A new screen needs an explicit pair, even for zero controls.
function minimums(size: Size): Record<string, [minText: number, minControls: number]> {
  const phone = size === '375';
  return {
    'deck filters': [6, 6],
    'deck rules': [8, 3],
    'deck more': phone ? [6, 6] : [4, 4],
    'shared deck filters': [6, 6],
    home: phone ? [10, 8] : [29, 32],
    login: [9, 4],
    register: [15, 6],
    settings: phone ? [13, 7] : [26, 11],
    kb: phone ? [16, 8] : [19, 8],
    forum: phone ? [20, 9] : [32, 24],
    commanders: phone ? [16, 7] : [22, 16],
    players: [24, 9],
    tools: [5, 1],
    'life-counter': [18, 12],
    collection: [8, 5],
    deck: [10, 7],
    // A phone header keeps Publish, tags and the other tools behind More (MtgEngine#848).
    'deck-detail': phone ? [16, 13] : [22, 16],
    'deck-violations': phone ? [15, 13] : [27, 19],
    'commander-detail': [160, 38],
    'forum-post': [40, 10],
    explore: [28, 19],
    account: [26, 7],
    profile: [26, 3],
    security: [32, 12],
    builder: [12, 8],
    'not-found': [3, 1],
    binder: phone ? [15, 11] : [19, 15],
    Insights: [5, 3],
    'Add cards': phone ? [11, 9] : [35, 36],
    'Import cards': [8, 3],
    'Export collection': [20, 7],
    Filters: [34, 28],
    View: [21, 14],
    'Card modal': [44, 15],
    'Delete binder': [4, 2],
    'New Collection': [5, 3],
    'New Deck': [6, 4],
    'Import Deck': [10, 7],
  };
}

interface Finding {
  check: Check;
  key: string;
  detail: string;
}
function findings(check: Check, lines: string[]): Finding[] {
  return lines.map((line) => {
    const at = line.indexOf('\t');
    // Tailwind utility classes can contain literal sizes. Leave those out of the key.
    const key = line.slice(0, at).replace(/\.[^\s."]*\[[^\]]*px[^\]]*\]/g, '');
    return { check, key: check + ' ' + key, detail: line.slice(at + 1) };
  });
}

function screensOf({ screen }: Known) {
  return typeof screen === 'string' ? [screen] : screen;
}

function errors(screen: string, size: Size, found: Finding[], list: Known[]) {
  const entries = list.filter(
    (e) => screensOf(e).includes(screen) && (!e.sizes || e.sizes.includes(size)),
  );
  const matched = new Set<Known>();
  const errors: string[] = [];
  for (const f of found) {
    const hits = entries.filter(
      (e) =>
        e.check === f.check &&
        (typeof e.match === 'string' ? f.key.includes(e.match) : f.key.search(e.match) !== -1),
    );
    if (!hits.length) errors.push(f.key + ' — ' + f.detail);
    for (const hit of hits) matched.add(hit);
  }
  for (const entry of entries)
    if (!matched.has(entry))
      errors.push(`fixed: remove it from the list — #${entry.issue} ${entry.check} ${entry.match}`);
  return errors;
}

const rails = ['.token-rail', '.modal-compact-name', '.modal-drag-name', '.up-rail'];
const pictures = [
  { host: '.cd-hero', layer: '.cd-hero-bg', grey: 255 },
  { host: '.post-cover', layer: ':scope', grey: 255 },
  { host: '.card-tile', layer: '.ct-art', grey: 255 },
  { host: '.modal-art', layer: '.modal-card-img', grey: 255 },
  { host: '.chip-thumb', layer: ':scope', grey: 255 },
];

test.use({ trace: 'off' });
test.describe('main screen sweep', () => {
  test.skip(({}) => !sizes[test.info().project.name], 'one phone and one desktop');

  unit('every known failure names a screen and an issue', () => {
    const ids = screens.map((s) => s.id);
    expect(new Set(ids.map((id) => id.toLowerCase())).size).toBe(ids.length);
    for (const entry of KNOWN) {
      expect(screensOf(entry).length).toBeGreaterThan(0);
      for (const screen of screensOf(entry)) expect(ids).toContain(screen);
      expect(Number.isInteger(entry.issue) && entry.issue > 0).toBe(true);
      if (entry.sizes) expect(entry.sizes.length).toBeGreaterThan(0);
    }
  });
  unit('shared entries require a hit on each listed screen independently', () => {
    const list: Known[] = [
      {
        screen: ['home', 'login'],
        check: 'small',
        match: 'a.nav-link "',
        issue: 797,
        sizes: ['1280'],
      },
    ];
    const found = findings('small', ['a.nav-link "Home"\t11 px']);
    expect(errors('home', '1280', found, list)).toEqual([]);
    expect(errors('login', '1280', [], list)).toEqual([
      'fixed: remove it from the list — #797 small a.nav-link "',
    ]);
    for (const [screen, size] of [
      ['login', '375'],
      ['deck', '1280'],
    ] as const)
      expect(errors(screen, size, found, list)).toEqual(['small a.nav-link "Home" — 11 px']);
  });

  unit('the format exception covers its own label and menu rows only', () => {
    const menu = 'button.format-btn.has-format "PAU: Pauper format" open ';
    const rows = findings('cut', [
      menu + 'button.format-menu-item "No Format" past edge\t449',
      menu + 'button.format-menu-item-extra "New" past edge\t449',
    ]);
    const menuEntries: Known[] = [
      {
        screen: 'deck-detail',
        check: 'cut',
        issue: 803,
        match: 'cut ' + menu + 'button.format-menu-item "',
      },
    ];
    const unexpected = errors('deck-detail', '375', rows, menuEntries).filter(
      (s) => !s.startsWith('fixed:'),
    );
    expect(unexpected).toEqual([
      'cut ' + menu + 'button.format-menu-item-extra "New" past edge — 449',
    ]);
    expect(
      errors(
        'deck-detail',
        '1280',
        findings('small', ['button.format-btn.has-format "PAU"\t11 px']),
        [
          {
            screen: 'deck-detail',
            check: 'small',
            issue: 785,
            match: 'small button.format-btn.has-format "',
          },
        ],
      ),
    ).toEqual([]);
  });

  unit('only keys match, and a fix is due on each listed size', () => {
    const found = findings('small', ['p "Name"\t11 px']);
    const entry: Known = { screen: 'home', check: 'small', match: /Name/, issue: 771 };
    const list: Known[] = [entry, { ...entry, match: '11 px', sizes: ['375'] }];
    expect(errors('home', '375', found, list)).toEqual([
      'fixed: remove it from the list — #771 small 11 px',
    ]);
    expect(errors('home', '1280', found, list)).toEqual([]);
    expect(errors('login', '375', found, list)).toEqual(['small p "Name" — 11 px']);
    expect(errors('home', '375', found, [{ ...entry, match: 'p "Name"' }])).toEqual([]);
  });

  unit('interaction discovery includes controls revealed by the next render', async ({ page }) => {
    await page.setContent(`<main style="opacity:0">
      <button class="insights-btn">Insights</button><button disabled>Export</button>
    </main>`);
    await expect(page.locator('.insights-btn')).toBeVisible();
    await page.evaluate(() => {
      document.addEventListener('focusin', (event) => {
        if (event.target instanceof HTMLButtonElement) event.target.dataset['visited'] = 'true';
      });
      const main = document.querySelector('main')!;
      const loading = main.animate([{ opacity: 0 }, { opacity: 0 }], 150);
      void loading.finished.then(() =>
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            main.style.opacity = '1';
            main.querySelector('button:disabled')!.removeAttribute('disabled');
          }),
        ),
      );
    });
    await findInteractions(page, 'main');
    expect(await page.locator('[data-visited]').allTextContents()).toEqual(['Insights', 'Export']);
  });

  for (const { id, route, dialog, panel } of screens) {
    test(id, async ({ page, context }, info) => {
      const size = sizes[info.project.name];
      const [minText, minControls] = minimums(size)[id];
      const scope = panel?.scope ?? (dialog ? '[data-sweep-dialog]' : 'body');
      await fonts(page, 'dejavu');
      if (route) await routeFixtures(page);
      await sweepFixtures(page, route?.id ?? id);
      const open = async () => {
        // Build in the View sheet persists a different landing layout. A replay
        // needs the same empty store as the first visit (signIn seeds it again).
        if (page.url() !== 'about:blank')
          await page.evaluate(() => {
            localStorage.clear();
            sessionStorage.clear();
          });
        if (route) await openRoute(page, context, route);
        else await openScreen(page, context, dialog ? dialogScreen(dialog) : 'binder');
        await textScale(page, 1);
        if (panel) {
          await page.locator(panel.trigger).press('Enter');
          await page.locator(scope).waitFor();
        }
        if (dialog) {
          const modal = await openDialog(page, dialog);
          await modal.evaluate((el) => el.setAttribute('data-sweep-dialog', ''));
          if (dialog === 'Card modal')
            await modal
              .locator('.modal-card-img')
              .evaluate((img: HTMLImageElement) => img.decode());
        }
        if (id === 'binder') await expect(page.locator('.insights-btn')).toBeVisible();
        await page.mouse.move(-1, -1);
        await settle(page);
      };
      await open();
      if (panel === gridPanel) {
        const labels = page.locator(scope + ' .cgf-label:visible');
        await capture(page, id);

        await checkPanelRows(labels, size);
        await expect(labels.first()).toHaveText('Group by');
        await expect(page.locator(scope + ' .zoom-label')).toHaveCSS('font-size', '12px');
        // CLAUDE.md, "Text fields, dropdowns and lists": 13 px, and 16 px on touch.
        await expect(page.locator(scope + ' .sort-select-menu .asm-label')).toHaveCSS(
          'font-size',
          info.project.use.hasTouch ? '16px' : '13px',
        );
        const styles = await labels.evaluateAll((nodes) =>
          nodes.map((n) => {
            const s = getComputedStyle(n);
            return [s.fontSize, s.textTransform, s.letterSpacing];
          }),
        );
        for (const [font, transform, spacing] of styles) {
          expect(font).toBe('12px');
          if (size === '375') expect([transform, spacing]).toEqual(['none', 'normal']);
        }
        // DejaVu content heights before #826. Allow the larger labels, less than one extra row.
        const previous = { 375: 272, 1280: 243 };
        expect(await page.locator(scope).evaluate((n) => n.scrollHeight)).toBeLessThanOrEqual(
          previous[size] + 12,
        );
      }
      const { cut, overlap } = await findTextLayout(page, scope, rails);
      const found = [
        ...findings('small', await findSmallText(page, scope)),
        ...findings(
          'faint',
          await findContrast(page, scope, {
            minText,
            pictures,
            skip: ['.empty-icon', '.no-cover-icon'],
          }),
        ),
        ...findings('cut', cut),
        ...findings('overlap', overlap),
        ...findings(
          'sideways',
          await findHorizontalScroll(page, dialog || panel ? scope : undefined, rails),
        ),
      ];
      // We measure settled states. Run transitions faster without changing the
      // motion preference, skipping events or bypassing the kit's settle checks.
      const cdp = await context.newCDPSession(page);
      await cdp.send('Animation.enable');
      await cdp.send('Animation.setPlaybackRate', { playbackRate: 20 });
      const interactions = await findInteractions(page, scope, open, rails, {
        // Exercise the two navbar variants once each, including their menus.
        minControls,
        skipControls: id === 'home' || id === 'collection' ? undefined : 'app-navbar',
        bodyCuts: scope === 'body' ? cut : undefined,
      });
      for (const check of ['scrollbar', 'samestate', 'cut'] as const)
        found.push(...findings(check, interactions[check]));
      const report = process.env['SWEEP_REPORT'];
      if (report) {
        const dir = join(report, info.project.name);
        mkdirSync(dir, { recursive: true });
        writeFileSync(join(dir, id + '.json'), JSON.stringify(found, null, 2) + '\n');
      }
      expect(errors(id, size, found, KNOWN), id + ' at ' + size).toEqual([]);
    });
  }
});

test('the Rules background leaves no scroll range on the shell', async ({ page, context }) => {
  await openRoute(page, context, ROUTES.find((route) => route.id === 'kb')!);
  await capture(page, 'rules');
  const offset = await page.locator('app-kb > :has(> .kb-bg)').evaluate((shell) => {
    shell.scrollLeft = 10000;
    shell.scrollTop = 10000;
    return { left: shell.scrollLeft, top: shell.scrollTop };
  });
  expect(offset).toEqual({ left: 0, top: 0 });
});
